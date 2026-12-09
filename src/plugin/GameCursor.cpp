// SkyrimSongs - play the lute and flute in Skyrim.
// Copyright (C) 2026 evodube. GPL-3.0 (LICENSE.txt).
// (The same as Hearthsworn's GameCursor: the songbook shows the cursor the ledger does.)

#include "GameCursor.h"

#include <objbase.h>
#include <wincodec.h>
#include <zlib.h>

namespace GameCursor
{
	namespace
	{
		// ---------------------------------------------------------------- reading the SWF
		struct Bits
		{
			const std::uint8_t* b;
			std::size_t         n, p = 0;  // in bits
			std::uint32_t U(int a_bits)
			{
				std::uint32_t v = 0;
				for (int i = 0; i < a_bits; ++i, ++p) {
					const std::size_t byte = p >> 3;
					v = (v << 1) | (byte < n ? (b[byte] >> (7 - (p & 7))) & 1u : 0u);
				}
				return v;
			}
			std::int32_t S(int a_bits)
			{
				if (a_bits == 0) {
					return 0;
				}
				const std::uint32_t v = U(a_bits);
				return (v & (1u << (a_bits - 1))) ? static_cast<std::int32_t>(v | ~((1u << a_bits) - 1u)) : static_cast<std::int32_t>(v);
			}
			void          Align() { p = (p + 7) & ~std::size_t(7); }
			std::uint8_t  U8() { Align(); return static_cast<std::uint8_t>(U(8)); }
			std::uint16_t U16() { Align(); const auto lo = U(8); return static_cast<std::uint16_t>(lo | (U(8) << 8)); }
		};

		struct Matrix
		{
			float sx = 1, sy = 1, tx = 0, ty = 0;  // translate in pixels (no rotation: cursors don't turn)
		};

		Matrix ReadMatrix(Bits& r)
		{
			Matrix m;
			if (r.U(1)) {
				const int nb = static_cast<int>(r.U(5));
				m.sx = r.S(nb) / 65536.0f;
				m.sy = r.S(nb) / 65536.0f;
			}
			if (r.U(1)) {  // rotate/skew: read past it
				const int nb = static_cast<int>(r.U(5));
				r.S(nb);
				r.S(nb);
			}
			const int nb = static_cast<int>(r.U(5));
			m.tx = r.S(nb) / 20.0f;
			m.ty = r.S(nb) / 20.0f;
			r.Align();
			return m;
		}

		struct Bitmap
		{
			unsigned                  w = 0, h = 0;
			std::vector<std::uint8_t> argb;  // premultiplied, as stored
		};
		struct Shape
		{
			std::uint16_t bitmap = 0;
			Matrix        fill;  // the bitmap's matrix (its scale in twips per pixel / 20)
		};
		struct Place
		{
			std::uint16_t id = 0;
			Matrix        m;
		};

		struct Swf
		{
			float                                    stageH = 480.0f;
			std::map<std::uint16_t, Bitmap>          bitmaps;
			std::map<std::uint16_t, Shape>           shapes;
			std::map<std::uint16_t, std::vector<Place>> sprites;  // its first frame's pieces, in depth order
			std::vector<Place>                       root;
		};

		bool Inflate(const std::uint8_t* a_src, std::size_t a_n, std::vector<std::uint8_t>& a_out, std::size_t a_hint)
		{
			a_out.resize((std::max)(a_hint, std::size_t(64)));
			uLongf len = static_cast<uLongf>(a_out.size());
			if (uncompress(a_out.data(), &len, a_src, static_cast<uLong>(a_n)) != Z_OK) {
				return false;
			}
			a_out.resize(len);
			return true;
		}

		std::vector<Place> ReadPlaces(const std::uint8_t* a_tags, std::size_t a_n, bool a_firstFrame)
		{
			std::map<std::uint16_t, Place> byDepth;
			std::size_t                    p = 0;
			while (p + 2 <= a_n) {
				const std::uint16_t hdr = static_cast<std::uint16_t>(a_tags[p] | (a_tags[p + 1] << 8));
				p += 2;
				const unsigned code = hdr >> 6;
				std::size_t    len = hdr & 0x3f;
				if (len == 0x3f) {
					if (p + 4 > a_n) {
						break;
					}
					len = a_tags[p] | (a_tags[p + 1] << 8) | (a_tags[p + 2] << 16) | (static_cast<std::size_t>(a_tags[p + 3]) << 24);
					p += 4;
				}
				if (p + len > a_n || code == 0 || (code == 1 && a_firstFrame)) {
					break;
				}
				if (code == 26 && len >= 3) {  // PlaceObject2
					const std::uint8_t  fl = a_tags[p];
					const std::uint16_t depth = static_cast<std::uint16_t>(a_tags[p + 1] | (a_tags[p + 2] << 8));
					Bits                r{ a_tags + p, len, 3 * 8 };
					if ((fl & 2) && !(fl & 1)) {  // a new piece with its character
						Place pl;
						pl.id = r.U16();
						if (fl & 4) {
							pl.m = ReadMatrix(r);
						}
						byDepth[depth] = pl;
					}
				}
				p += len;
			}
			std::vector<Place> out;
			for (auto& [d, pl] : byDepth) {
				out.push_back(pl);
			}
			return out;
		}

		bool Parse(const std::vector<std::uint8_t>& a_file, Swf& a_swf)
		{
			if (a_file.size() < 8 || a_file[1] != 'W' || a_file[2] != 'S') {
				return false;
			}
			const std::size_t full = a_file[4] | (a_file[5] << 8) | (a_file[6] << 16) | (static_cast<std::size_t>(a_file[7]) << 24);
			std::vector<std::uint8_t> body;
			if (a_file[0] == 'C') {
				if (!Inflate(a_file.data() + 8, a_file.size() - 8, body, full)) {
					return false;
				}
			} else if (a_file[0] == 'F') {
				body.assign(a_file.begin() + 8, a_file.end());
			} else {
				return false;  // LZMA ('Z'): not read
			}
			Bits      r{ body.data(), body.size() };
			const int nb = static_cast<int>(r.U(5));
			r.S(nb);
			r.S(nb);
			r.S(nb);
			const float ymax = r.S(nb) / 20.0f;
			if (ymax > 1.0f) {
				a_swf.stageH = ymax;
			}
			r.Align();
			std::size_t p = (r.p >> 3) + 4;  // past the frame rate and count
			const std::size_t tagsAt = p;
			while (p + 2 <= body.size()) {
				const std::uint16_t hdr = static_cast<std::uint16_t>(body[p] | (body[p + 1] << 8));
				p += 2;
				const unsigned code = hdr >> 6;
				std::size_t    len = hdr & 0x3f;
				if (len == 0x3f) {
					len = body[p] | (body[p + 1] << 8) | (body[p + 2] << 16) | (static_cast<std::size_t>(body[p + 3]) << 24);
					p += 4;
				}
				if (p + len > body.size() || code == 0) {
					break;
				}
				const std::uint8_t* t = body.data() + p;
				if (code == 36 && len > 7 && t[2] == 5) {  // DefineBitsLossless2, 32-bit ARGB
					const std::uint16_t id = static_cast<std::uint16_t>(t[0] | (t[1] << 8));
					Bitmap              bm;
					bm.w = t[3] | (t[4] << 8);
					bm.h = t[5] | (t[6] << 8);
					if (bm.w && bm.h && bm.w <= 512 && bm.h <= 512 && Inflate(t + 7, len - 7, bm.argb, std::size_t(bm.w) * bm.h * 4) &&
						bm.argb.size() == std::size_t(bm.w) * bm.h * 4) {
						a_swf.bitmaps[id] = std::move(bm);
					}
				} else if ((code == 2 || code == 22 || code == 32) && len > 8) {  // DefineShape 1-3: its first fill, if a bitmap
					Bits                sr{ t, len };
					const std::uint16_t id = sr.U16();
					const int           rb = static_cast<int>(sr.U(5));
					sr.S(rb);
					sr.S(rb);
					sr.S(rb);
					sr.S(rb);
					std::uint16_t fills = sr.U8();
					if (fills == 0xff && code != 2) {
						fills = sr.U16();
					}
					if (fills >= 1) {
						const std::uint8_t type = sr.U8();
						if (type >= 0x40 && type <= 0x43) {
							Shape sh;
							sh.bitmap = sr.U16();
							sh.fill = ReadMatrix(sr);
							a_swf.shapes[id] = sh;
						}
					}
				} else if (code == 39 && len > 4) {  // DefineSprite
					const std::uint16_t id = static_cast<std::uint16_t>(t[0] | (t[1] << 8));
					a_swf.sprites[id] = ReadPlaces(t + 4, len - 4, true);
				}
				p += len;
			}
			a_swf.root = ReadPlaces(body.data() + tagsAt, body.size() - tagsAt, false);
			return true;
		}

		// ---------------------------------------------------------------- putting it together
		struct Layer
		{
			const Bitmap* bm;
			float         scale, x, y;  // stage pixels per bitmap pixel; the bitmap's top-left from the pointer
		};

		void Collect(const Swf& a_swf, std::uint16_t a_id, const Matrix& a_m, std::vector<Layer>& a_out, int a_depth)
		{
			if (a_depth > 4) {
				return;
			}
			if (const auto s = a_swf.shapes.find(a_id); s != a_swf.shapes.end()) {
				const auto b = a_swf.bitmaps.find(s->second.bitmap);
				if (b != a_swf.bitmaps.end()) {
					const float k = s->second.fill.sx / 20.0f;  // twips per bitmap pixel / 20
					a_out.push_back({ &b->second, a_m.sy * k, a_m.tx + a_m.sx * s->second.fill.tx, a_m.ty + a_m.sy * s->second.fill.ty });
				}
				return;
			}
			if (const auto sp = a_swf.sprites.find(a_id); sp != a_swf.sprites.end()) {
				for (const auto& pl : sp->second) {
					Matrix m;
					m.sx = a_m.sx * pl.m.sx;
					m.sy = a_m.sy * pl.m.sy;
					m.tx = a_m.tx + a_m.sx * pl.m.tx;
					m.ty = a_m.ty + a_m.sy * pl.m.ty;
					Collect(a_swf, pl.id, m, a_out, a_depth + 1);
				}
			}
		}

		bool SavePng(const std::filesystem::path& a_path, const std::vector<std::uint8_t>& a_bgra, unsigned a_w, unsigned a_h)
		{
			const HRESULT          co = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
			bool                   ok = false;
			IWICImagingFactory*    fac = nullptr;
			IWICStream*            st = nullptr;
			IWICBitmapEncoder*     enc = nullptr;
			IWICBitmapFrameEncode* fr = nullptr;
			do {
				if (FAILED(CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&fac))) || FAILED(fac->CreateStream(&st)) ||
					FAILED(st->InitializeFromFilename(a_path.c_str(), GENERIC_WRITE)) || FAILED(fac->CreateEncoder(GUID_ContainerFormatPng, nullptr, &enc)) ||
					FAILED(enc->Initialize(st, WICBitmapEncoderNoCache)) || FAILED(enc->CreateNewFrame(&fr, nullptr)) || FAILED(fr->Initialize(nullptr)) ||
					FAILED(fr->SetSize(a_w, a_h))) {
					break;
				}
				WICPixelFormatGUID fmt = GUID_WICPixelFormat32bppBGRA;
				if (FAILED(fr->SetPixelFormat(&fmt)) ||
					FAILED(fr->WritePixels(a_h, a_w * 4, static_cast<UINT>(a_bgra.size()), const_cast<BYTE*>(a_bgra.data()))) || FAILED(fr->Commit()) ||
					FAILED(enc->Commit())) {
					break;
				}
				ok = true;
			} while (false);
			for (IUnknown* u : std::initializer_list<IUnknown*>{ fr, enc, st, fac }) {
				if (u) {
					u->Release();
				}
			}
			if (SUCCEEDED(co)) {
				CoUninitialize();
			}
			return ok;
		}

		// The layers over the first one's pixels: the first as it is, the others (its glow, its gem) at a_over.
		std::vector<std::uint8_t> Compose(const std::vector<Layer>& a_layers, float a_over)
		{
			const Layer&              base = a_layers.front();
			const unsigned            w = base.bm->w, h = base.bm->h;
			std::vector<float>        acc(std::size_t(w) * h * 4, 0.0f);  // premultiplied RGBA
			for (std::size_t li = 0; li < a_layers.size(); ++li) {
				const Layer& L = a_layers[li];
				const float  op = li == 0 ? 1.0f : a_over;
				const float  rel = L.scale / base.scale;  // a layer's pixel in base pixels
				for (unsigned y = 0; y < h; ++y) {
					for (unsigned x = 0; x < w; ++x) {
						const float sx = (base.x + x * base.scale - L.x) / L.scale, sy = (base.y + y * base.scale - L.y) / L.scale;
						const int   ix = static_cast<int>(std::floor(sx)), iy = static_cast<int>(std::floor(sy));
						if (ix < 0 || iy < 0 || ix >= static_cast<int>(L.bm->w) || iy >= static_cast<int>(L.bm->h) || rel <= 0.0f) {
							continue;
						}
						const std::uint8_t* s = L.bm->argb.data() + (std::size_t(iy) * L.bm->w + ix) * 4;  // A R G B, premultiplied
						const float         a = s[0] / 255.0f * op, r = s[1] / 255.0f * op, g = s[2] / 255.0f * op, b = s[3] / 255.0f * op;
						float*              d = acc.data() + (std::size_t(y) * w + x) * 4;
						d[0] = r + d[0] * (1.0f - a);
						d[1] = g + d[1] * (1.0f - a);
						d[2] = b + d[2] * (1.0f - a);
						d[3] = a + d[3] * (1.0f - a);
					}
				}
			}
			std::vector<std::uint8_t> bgra(std::size_t(w) * h * 4);
			for (std::size_t i = 0; i < std::size_t(w) * h; ++i) {
				const float a = acc[i * 4 + 3];
				auto        un = [&](float c) { return static_cast<std::uint8_t>(std::clamp(a > 0.0f ? c / a : 0.0f, 0.0f, 1.0f) * 255.0f + 0.5f); };
				bgra[i * 4 + 0] = un(acc[i * 4 + 2]);
				bgra[i * 4 + 1] = un(acc[i * 4 + 1]);
				bgra[i * 4 + 2] = un(acc[i * 4 + 0]);
				bgra[i * 4 + 3] = static_cast<std::uint8_t>(std::clamp(a, 0.0f, 1.0f) * 255.0f + 0.5f);
			}
			return bgra;
		}
	}

	bool Read(Found& a_out)
	{
		std::error_code ec;
		const std::filesystem::path swfPath = "Data/Interface/cursormenu.swf";
		if (!std::filesystem::exists(swfPath, ec)) {
			spdlog::info("Cursor: no loose Interface\\cursormenu.swf - the vanilla cursor");
			return false;
		}
		std::vector<std::uint8_t> file;
		{
			std::ifstream in(swfPath, std::ios::binary);
			file.assign(std::istreambuf_iterator<char>(in), std::istreambuf_iterator<char>());
		}
		Swf swf;
		if (!Parse(file, swf)) {
			spdlog::info("Cursor: Interface\\cursormenu.swf ({} bytes) couldn't be read - the vanilla cursor", file.size());
			return false;
		}
		std::vector<Layer> layers;
		for (const auto& pl : swf.root) {
			Collect(swf, pl.id, Matrix{ pl.m.sx, pl.m.sy, 0.0f, 0.0f }, layers, 0);  // the root's own offset is where the pointer is
		}
		if (layers.empty()) {
			spdlog::info("Cursor: Interface\\cursormenu.swf draws its cursor as shapes - the vanilla cursor's drawing");
			return false;
		}
		const Layer& base = layers.front();
		const auto   dir = std::filesystem::path("Data/Magelight/SkyrimSongs/img");
		std::filesystem::create_directories(dir, ec);
		if (!SavePng(dir / "gamecursor.png", Compose(layers, 0.5f), base.bm->w, base.bm->h) ||
			!SavePng(dir / "gamecursor-pointer.png", Compose(layers, 1.0f), base.bm->w, base.bm->h)) {
			spdlog::warn("Cursor: the game's cursor couldn't be saved under {}", dir.string());
			return false;
		}
		a_out.arrow = "img/gamecursor.png";
		a_out.pointer = "img/gamecursor-pointer.png";
		// the pointing pixel: where the piece's origin (the mouse) falls in the picture; else its top-left-most pixel
		a_out.hotX = -base.x / base.scale;
		a_out.hotY = -base.y / base.scale;
		if (a_out.hotX < 0.0f || a_out.hotY < 0.0f || a_out.hotX >= base.bm->w || a_out.hotY >= base.bm->h) {
			float best = 1e9f;
			for (unsigned y = 0; y < base.bm->h; ++y) {
				for (unsigned x = 0; x < base.bm->w; ++x) {
					if (base.bm->argb[(std::size_t(y) * base.bm->w + x) * 4] > 128 && x + y < best) {
						best = static_cast<float>(x + y);
						a_out.hotX = static_cast<float>(x);
						a_out.hotY = static_cast<float>(y);
					}
				}
			}
		}
		a_out.height = std::clamp(base.bm->h * base.scale * 1080.0f / swf.stageH, 16.0f, 160.0f);
		spdlog::info("Cursor: the game's own from Interface\\cursormenu.swf ({} piece{}, {}x{}, drawn {:.0f} px tall at 1080p, points at {:.0f},{:.0f})",
			layers.size(), layers.size() == 1 ? "" : "s", base.bm->w, base.bm->h, a_out.height, a_out.hotX, a_out.hotY);
		return true;
	}
}
