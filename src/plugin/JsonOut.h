// SkyrimSongs - play the lute and flute in Skyrim.
// Copyright (C) 2026 evodube. GPL-3.0 (LICENSE.txt).
#pragma once

// A small JSON writer for what the Magelight pages are sent (the same one Hearthsworn uses).
namespace JsonOut
{
	// ---------------------------------------------------------------- JSON out
	class Json
	{
	public:
		std::string out;

		Json& Obj()
		{
			Sep();
			out += '{';
			m_first.push_back(true);
			return *this;
		}
		Json& EndObj()
		{
			out += '}';
			m_first.pop_back();
			return *this;
		}
		Json& Arr()
		{
			Sep();
			out += '[';
			m_first.push_back(true);
			return *this;
		}
		Json& EndArr()
		{
			out += ']';
			m_first.pop_back();
			return *this;
		}
		Json& K(std::string_view a_k)
		{
			Sep();
			Str(a_k);
			out += ':';
			m_afterKey = true;
			return *this;
		}
		Json& S(std::string_view a_s)
		{
			Sep();
			Str(a_s);
			return *this;
		}
		Json& I(long long a_i)
		{
			Sep();
			out += std::to_string(a_i);
			return *this;
		}
		Json& F(double a_f)
		{
			Sep();
			out += std::isfinite(a_f) ? fmt::format("{:.3f}", a_f) : std::string("0");
			return *this;
		}
		Json& B(bool a_b)
		{
			Sep();
			out += a_b ? "true" : "false";
			return *this;
		}
		Json& Raw(std::string_view a_json)  // a value that is JSON already (Phantasm's answers)
		{
			Sep();
			out += a_json.empty() ? std::string_view("null") : a_json;
			return *this;
		}
		Json& KS(std::string_view a_k, std::string_view a_v) { return K(a_k).S(a_v); }
		Json& KI(std::string_view a_k, long long a_v) { return K(a_k).I(a_v); }
		Json& KF(std::string_view a_k, double a_v) { return K(a_k).F(a_v); }
		Json& KB(std::string_view a_k, bool a_v) { return K(a_k).B(a_v); }

	private:
		std::vector<bool> m_first;
		bool              m_afterKey = false;

		void Sep()
		{
			if (m_afterKey) {
				m_afterKey = false;
				return;
			}
			if (!m_first.empty()) {
				if (!m_first.back()) {
					out += ',';
				}
				m_first.back() = false;
			}
		}
		void Str(std::string_view a_s)
		{
			out += '"';
			for (const char ch : a_s) {
				const auto c = static_cast<unsigned char>(ch);
				switch (c) {
				case '"':
					out += "\\\"";
					break;
				case '\\':
					out += "\\\\";
					break;
				case '\n':
					out += "\\n";
					break;
				case '\r':
					out += "\\r";
					break;
				case '\t':
					out += "\\t";
					break;
				default:
					if (c < 0x20) {
						out += fmt::format("\\u{:04x}", c);
					} else {
						out += ch;
					}
				}
			}
			out += '"';
		}
	};
}
