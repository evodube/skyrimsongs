// SkyrimSongs - play the lute and flute in Skyrim.
// Copyright (C) 2026 evodube. GPL-3.0 (LICENSE.txt).
#include "WebUi.h"

#include "Config.h"
#include "GameCursor.h"
#include "Overlay.h"

#include "MagelightUI_API.h"  // Magelight UI's public API (MIT, extern/magelight/LICENSE-MagelightUI.txt)

#include <charconv>

namespace WebUi
{
	namespace
	{
		namespace ML = MAGELIGHT_API;

		const ML::MagelightApi4* g_api = nullptr;
		ML::ModId                g_mod = 0;
		ML::ViewId               g_hud = 0;   // views\hud: over the game, never takes input
		ML::ViewId               g_book = 0;  // views\songbook: UI mode, a cursor, the game going on behind it
		std::atomic<bool>        g_hudDead{ false };
		std::atomic<bool>        g_bookDead{ false };
		std::atomic<bool>        g_bookOpen{ false };  // holds UI mode
		std::atomic<bool>        g_bookWant{ false };  // asked for it
		std::atomic<bool>        g_hudResend{ true };
		std::atomic<bool>        g_bookResend{ true };
		bool                     g_hudShown = false;
		std::atomic<std::int64_t> g_askedAt{ 0 };

		std::mutex          g_actMtx;
		std::vector<Action> g_acts;

		std::int64_t NowMs() { return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count(); }

		bool Host(std::uint32_t a_version) { return g_api && g_api->hostVersionNumber >= a_version; }

		// ---------------------------------------------------------------- JSON in (the pages' flat objects)
		Action ParseFlat(std::string_view a_s)
		{
			Action      out;
			std::size_t i = 0;
			auto        ws = [&] {
                while (i < a_s.size() && std::isspace(static_cast<unsigned char>(a_s[i]))) {
                    ++i;
                }
			};
			auto str = [&](std::string& a_out) -> bool {
				if (i >= a_s.size() || a_s[i] != '"') {
					return false;
				}
				++i;
				while (i < a_s.size() && a_s[i] != '"') {
					char c = a_s[i++];
					if (c != '\\' || i >= a_s.size()) {
						a_out += c;
						continue;
					}
					const char e = a_s[i++];
					if (e == 'u' && i + 4 <= a_s.size()) {
						unsigned cp = 0;
						std::from_chars(a_s.data() + i, a_s.data() + i + 4, cp, 16);
						i += 4;
						if (cp >= 0xD800 && cp < 0xDC00 && i + 6 <= a_s.size() && a_s[i] == '\\' && a_s[i + 1] == 'u') {
							unsigned lo = 0;
							std::from_chars(a_s.data() + i + 2, a_s.data() + i + 6, lo, 16);
							i += 6;
							cp = 0x10000 + ((cp - 0xD800) << 10) + (lo - 0xDC00);
						}
						if (cp < 0x80) {
							a_out += static_cast<char>(cp);
						} else if (cp < 0x800) {
							a_out += static_cast<char>(0xC0 | (cp >> 6));
							a_out += static_cast<char>(0x80 | (cp & 0x3F));
						} else if (cp < 0x10000) {
							a_out += static_cast<char>(0xE0 | (cp >> 12));
							a_out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
							a_out += static_cast<char>(0x80 | (cp & 0x3F));
						} else {
							a_out += static_cast<char>(0xF0 | (cp >> 18));
							a_out += static_cast<char>(0x80 | ((cp >> 12) & 0x3F));
							a_out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
							a_out += static_cast<char>(0x80 | (cp & 0x3F));
						}
					} else {
						a_out += e == 'n' ? '\n' : e == 't' ? '\t' : e == 'r' ? '\r' : e == 'b' ? '\b' : e == 'f' ? '\f' : e;
					}
				}
				++i;
				return true;
			};
			ws();
			if (i >= a_s.size() || a_s[i] != '{') {
				return out;
			}
			++i;
			while (true) {
				ws();
				std::string key, val;
				if (!str(key)) {
					break;
				}
				ws();
				if (i >= a_s.size() || a_s[i] != ':') {
					break;
				}
				++i;
				ws();
				if (i < a_s.size() && a_s[i] == '"') {
					str(val);
				} else {
					while (i < a_s.size() && a_s[i] != ',' && a_s[i] != '}') {
						val += a_s[i++];
					}
					while (!val.empty() && std::isspace(static_cast<unsigned char>(val.back()))) {
						val.pop_back();
					}
					if (val == "true") {
						val = "1";
					} else if (val == "false" || val == "null") {
						val = "0";
					}
				}
				out[key] = std::move(val);
				ws();
				if (i < a_s.size() && a_s[i] == ',') {
					++i;
					continue;
				}
				break;
			}
			return out;
		}

		// ---------------------------------------------------------------- from the pages (their thread: copy, queue)
		void OnHudMsg(ML::ViewId, const char* a_arg, void*)
		{
			const auto m = ParseFlat(a_arg ? a_arg : "");
			if (Text(m, "k") == "ready") {
				g_hudResend = true;
			}
		}

		void OnBookMsg(ML::ViewId, const char* a_arg, void*)
		{
			auto m = ParseFlat(a_arg ? a_arg : "");
			const auto k = Text(m, "k");
			if (k.empty()) {
				return;
			}
			if (k == "ready") {
				g_bookResend = true;
				return;
			}
			if (k == "close") {
				CloseBook();  // (the songbook's UIModeExited puts you back to playing)
				return;
			}
			std::lock_guard lk(g_actMtx);
			if (g_acts.size() < 64) {
				g_acts.push_back(std::move(m));
			}
		}

		void BookShown(bool a_on)
		{
			if (!g_api || !g_book) {
				return;
			}
			g_api->ShowView(g_book, a_on);
			g_api->InteropCall(g_book, "ssOpen", a_on ? "1" : "0");
		}

		// back to playing, if the songbook is what you were in (a refusal, Esc, the page closing itself)
		void BackToPlaying()
		{
			if (Overlay::GetMode() == Overlay::Mode::Book) {
				Overlay::SetMode(Overlay::Mode::Playing);
			}
		}

		void OnEvent(const ML::EventData* a_ev, void*)
		{
			if (!a_ev) {
				return;
			}
			const bool hud = g_hud && a_ev->view == g_hud;
			const bool book = g_book && a_ev->view == g_book;
			switch (a_ev->type) {
			case ML::Event::ViewDomReady:
			case ML::Event::ViewReloaded:
				if (hud) {
					g_hudResend = true;
				} else if (book) {
					g_bookResend = true;
				}
				break;
			case ML::Event::ViewLoadFailed:
				if (hud) {
					g_hudDead = true;
					spdlog::error("Magelight: the HUD page didn't load ({}); the classic one instead", a_ev->detail ? a_ev->detail : "");
				} else if (book) {
					g_bookDead = true;
					spdlog::error("Magelight: the songbook page didn't load ({}); the classic one instead", a_ev->detail ? a_ev->detail : "");
					if (g_bookWant || g_bookOpen) {
						g_bookWant = g_bookOpen = false;  // (the classic songbook opens in its place: the mode stays Book)
					}
				}
				break;
			case ML::Event::RenderDead:
				spdlog::error("Magelight turned its overlay off: the classic interface from now on");
				g_hudDead = g_bookDead = true;
				g_bookWant = g_bookOpen = false;  // (the classic songbook takes over if it was open)
				break;
			case ML::Event::UIModeEntered:
				if (book) {
					g_bookOpen = true;
					g_bookWant = false;
					g_bookResend = true;
					BookShown(true);
				}
				break;
			case ML::Event::UIModeExited:
			case ML::Event::UIModeRefused:
				if (book || a_ev->view == 0) {
					if (a_ev->type == ML::Event::UIModeRefused) {
						spdlog::info("Songbook page: Magelight didn't open it ({})", a_ev->detail ? a_ev->detail : "");
					}
					const bool wasOpen = g_bookOpen.exchange(false), wasWanted = g_bookWant.exchange(false);
					const bool was = wasOpen || wasWanted;
					BookShown(false);
					if (was) {
						BackToPlaying();
					}
				}
				break;
			case ML::Event::ConsoleMessage:
				if (a_ev->x >= 1) {
					spdlog::warn("{} page{} line {}: {}", hud ? "HUD" : book ? "Songbook" : "Magelight", a_ev->x >= 2 ? " error" : "", a_ev->y,
						a_ev->detail ? a_ev->detail : "");
				}
				break;
			default:
				break;
			}
		}

		void OnLog(int a_level, const char* a_msg, void*)
		{
			if (a_level >= 1) {
				spdlog::warn("Magelight: {}", a_msg ? a_msg : "");
			}
		}

		// Data\Magelight\SkyrimSongs\views\<view>\index.html, UTF-8 ("" if it isn't there)
		std::string PagePath(const wchar_t* a_view)
		{
			wchar_t buf[MAX_PATH]{};
			::GetModuleFileNameW(nullptr, buf, MAX_PATH);
			const auto p = std::filesystem::path(buf).parent_path() / L"Data" / L"Magelight" / L"SkyrimSongs" / L"views" / a_view / L"index.html";
			std::error_code ec;
			if (!std::filesystem::exists(p, ec)) {
				return {};
			}
			const auto u = p.u8string();
			return std::string(reinterpret_cast<const char*>(u.data()), u.size());
		}

		ML::ViewId MakeView(const char* a_name, const std::string& a_path, ML::Layer a_layer, bool a_clickThrough)
		{
			ML::ViewDesc vd{};
			vd.size = sizeof(vd);
			vd.name = a_name;
			vd.htmlPath = a_path.c_str();
			vd.anchor = ML::Anchor::TopLeft;
			vd.fullscreen = true;
			vd.clickThrough = a_clickThrough;
			vd.startVisible = false;
			vd.layer = a_layer;
			vd.uiScale = 0.0f;
			vd.onDomReady = nullptr;
			ML::ViewId v = 0;
			if (g_api->CreateViewEx(g_mod, &vd, &v) != ML::Result::Ok || !v) {
				spdlog::warn("Magelight: the {} page wasn't made ({}): the classic one", a_name, g_api->GetLastErrorMessage(g_mod));
				return 0;
			}
			return v;
		}
	}

	void Startup()
	{
		g_api = ML::RequestApi4();
		if (!g_api) {
			spdlog::info("Magelight UI isn't installed: the classic interface");
			return;
		}
		const std::string hudPage = PagePath(L"hud"), bookPage = PagePath(L"songbook");
		if (hudPage.empty() && bookPage.empty()) {
			spdlog::warn("Magelight UI {} is there, but Data\\Magelight\\SkyrimSongs\\views isn't: the classic interface", g_api->hostVersion);
			g_api = nullptr;
			return;
		}
		ML::ModDesc d{};
		d.size = sizeof(d);
		d.modId = "SkyrimSongs";
		d.displayName = "Skyrim Songs";
		d.modVersion = 0;
		d.minHostVersion = ML::PackVersion(1, 5, 0);
		d.callbackThread = ML::CallbackThread::GameThread;
		d.onEvent = &OnEvent;
		d.onLog = &OnLog;
		d.user = nullptr;
		d.sessionName = nullptr;
		if (const auto r = g_api->RegisterMod(&d, &g_mod); r != ML::Result::Ok) {
			spdlog::warn("Magelight UI {}: Skyrim Songs couldn't register (result {}; it needs 1.5.0 or newer): the classic interface", g_api->hostVersion,
				static_cast<int>(r));
			g_api = nullptr;
			return;
		}
		// the HUD: over the game while you play, never taking a click
		if (!hudPage.empty() && (g_hud = MakeView("hud", hudPage, ML::Layer::Hud, true)) != 0) {
			g_api->RegisterJSListenerEx(g_hud, "hud", &OnHudMsg, nullptr);
		}
		// the songbook: Magelight's UI mode (its cursor, the game's controls held), the world going on behind it
		if (!bookPage.empty() && (g_book = MakeView("songbook", bookPage, ML::Layer::Panel, false)) != 0) {
			g_api->RegisterJSListenerEx(g_book, "book", &OnBookMsg, nullptr);
			if (Host(3111)) {
				g_api->SetViewPrepaint(g_book, true);  // the first open is already painted
			}
			if (Host(2800)) {
				g_api->SetScrollStep(g_book, 120);
			}
			if (Host(2900)) {
				g_api->SetViewSounds(g_book, "UIJournalOpen", "UIJournalClose");  // a book's pages
			}
			// Hearthsworn's cursor: the one the game shows (its Interface\cursormenu.swf: a cursor mod's, read on the spot, or
			// the vanilla one the page ships a drawing of) instead of Magelight's arrow, as in the game's menus and
			// Hearthsworn's ledger; the I-beam stays over the search
			if (Host(3100) && g_api->QueryCapability("cursor") == 1) {
				GameCursor::Found gc;
				const bool        own = GameCursor::Read(gc);
				ML::CursorDesc    cd{};
				cd.size = sizeof(cd);
				cd.hotspotX = own ? gc.hotX : 1.0f;
				cd.hotspotY = own ? gc.hotY : 1.0f;
				cd.height = own ? gc.height : 58.0f;  // (vanilla: 42 px in a 640x480 movie, placed at 0.62)
				cd.pressShrink = true;
				for (const auto state : { ML::kCursorArrow, ML::kCursorPointer }) {
					cd.state = state;
					cd.imagePath = !own ? "img/cursor.png" : state == ML::kCursorPointer ? gc.pointer.c_str() : gc.arrow.c_str();
					if (g_api->SetViewCursor(g_book, &cd) != ML::Result::Ok) {
						spdlog::info("Songbook page: the cursor picture wasn't taken ({}): Magelight's arrow", g_api->GetLastErrorMessage(g_mod));
						break;
					}
				}
			}
			// a gamepad: the d-pad or left stick moves a selection between the songbook's controls, A picks, B closes
			if (Host(10600) && g_api->SetViewGamepad && g_api->QueryCapability("gamepad") == 1) {
				ML::GamepadConfig pad{};
				pad.size = sizeof(pad);
				pad.enabled = true;
				pad.style = ML::kGamepadStyleNavigation;
				pad.allowCursor = true;
				if (g_api->SetViewGamepad(g_book, &pad) != ML::Result::Ok) {
					spdlog::info("Songbook page: no gamepad ({})", g_api->GetLastErrorMessage(g_mod));
				}
			}
		}
		spdlog::info("Magelight UI {}: the HUD {}, the songbook {}{}", g_api->hostVersion, g_hud ? "is its page" : "is the classic one",
			g_book ? "is its page" : "is the classic one", Config::Get().magelight ? "" : " (switched off: [Display] Magelight = 0)");
	}

	bool HasHost() { return g_api && (g_hud || g_book); }
	bool HudOn() { return g_api && g_hud && !g_hudDead && Config::Get().magelight; }
	bool BookOn() { return g_api && g_book && !g_bookDead && Config::Get().magelight; }
	bool BookWanted() { return BookOn() && (g_bookOpen || g_bookWant); }
	bool BookLive() { return BookOn() && g_bookOpen; }

	bool OpenBook()
	{
		if (!BookOn()) {
			return false;
		}
		if (g_bookOpen || g_bookWant) {
			return true;
		}
		// not paused: the song and the room carry on while you turn the pages
		std::uint32_t flags = ML::kUIModeFlagNone;
		if (Host(10100)) {
			flags |= ML::kUIModeFlagReclaim;
		}
		g_bookWant = true;
		g_bookResend = true;  // (its state goes now, so it opens painted)
		g_askedAt = NowMs();
		if (const auto r = g_api->RequestUIMode(g_book, flags); r != ML::Result::Ok) {
			g_bookWant = false;
			spdlog::info("Songbook page: UI mode refused ({}: {}); the classic songbook", static_cast<int>(r), g_api->GetLastErrorMessage(g_mod));
			return false;
		}
		return true;
	}

	void CloseBook()
	{
		if (!g_api || !g_mod || !g_book) {
			return;
		}
		if (g_bookOpen) {
			g_api->ReleaseUIMode(g_mod);
		} else if (g_bookWant) {
			if (!(Host(10100) && g_api->CancelUIModeRequest(g_mod) == ML::Result::Ok)) {
				g_api->ReleaseUIMode(g_mod);
			}
			g_bookWant = false;
		}
	}

	void ShowHud(bool a_on)
	{
		if (!g_api || !g_hud || a_on == g_hudShown) {
			return;
		}
		g_hudShown = a_on;
		g_api->ShowView(g_hud, a_on);
		if (a_on) {
			g_hudResend = true;
		}
	}

	void Tick()
	{
		// an ask for UI mode that neither opened nor was refused: let it go, back to playing
		if (g_bookWant && !g_bookOpen && NowMs() - g_askedAt > 4000) {
			spdlog::info("Songbook page: UI mode never came ({} ms); the ask is dropped", NowMs() - g_askedAt.load());
			CloseBook();
			g_bookWant = false;
			BackToPlaying();
		}
	}

	void SendHud(const char* a_fn, const std::string& a_json)
	{
		if (g_api && g_hud) {
			g_api->InteropCall(g_hud, a_fn, a_json.c_str());
		}
	}

	void SendBook(const char* a_fn, const std::string& a_json)
	{
		if (g_api && g_book) {
			g_api->InteropCall(g_book, a_fn, a_json.c_str());
		}
	}

	bool TakeHudResend() { return g_hudResend.exchange(false); }
	bool TakeBookResend() { return g_bookResend.exchange(false); }

	std::vector<Action> TakeActions()
	{
		std::lock_guard     lk(g_actMtx);
		std::vector<Action> out;
		out.swap(g_acts);
		return out;
	}

	double Num(const Action& a_a, const char* a_key)
	{
		const auto it = a_a.find(a_key);
		if (it == a_a.end() || it->second.empty()) {
			return 0.0;
		}
		try {
			return std::stod(it->second);
		} catch (...) {
			return 0.0;
		}
	}

	std::string Text(const Action& a_a, const char* a_key)
	{
		const auto it = a_a.find(a_key);
		return it == a_a.end() ? std::string() : it->second;
	}
}
