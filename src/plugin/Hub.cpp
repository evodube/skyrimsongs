// SkyrimSongs - play the lute and flute in Skyrim.
// Copyright (C) 2026 evodube. GPL-3.0 (LICENSE.txt).
#include "Hub.h"

#include "Config.h"
#include "Overlay.h"
#include "Performance.h"

#include "HearthhubAPI.h"

namespace Hub
{
	namespace
	{
		constexpr const char* kId = "SkyrimSongs.Instrument";  // never change: Hearthhub keeps the player's choice by it
		std::string           g_keyName;

		std::string KeyName()
		{
			const int  scan = Config::Get().hotkey;
			char       buf[64]{};
			const LONG lp = ((scan & 0x7F) << 16) | ((scan & 0x80) ? (1 << 24) : 0);
			std::string name = ::GetKeyNameTextA(lp, buf, sizeof(buf)) > 0 ? std::string(buf) : fmt::format("0x{:02X}", scan);
			if (const auto& pad = Config::Get().padHotkey; !pad.empty()) {
				name += " / " + pad;
			}
			return name;
		}
	}

	void Register()
	{
		const auto* hub = HearthhubAPI::Get();
		if (!hub) {
			spdlog::info("Hearthhub not installed: the hotkey takes the instrument out");
			return;
		}
		g_keyName = KeyName();
		HearthhubAPI::EntryV1 e{};
		e.id = kId;
		e.modName = "Skyrim Songs";
		e.label = "Take out your instrument";
		e.description = "Play the lute or the flute where you stand";
		e.nativeKey = g_keyName.c_str();
		e.accent = 0xC77B5A;
		e.Open = [](void*) {
			Performance::StartFromLauncher();
			return true;  // (if it can't, the game says why, as it does for the hotkey)
		};
		e.Close = [](void*) { Performance::PutAway(); };
		e.IsOpen = [](void*) { return Overlay::GetMode() != Overlay::Mode::Closed; };
		e.SetNativeKeyEnabled = [](void*, bool a_on) { Performance::SetHotkeyEnabled(a_on); };
		if (hub->RegisterEntry(&e)) {
			spdlog::info("Hearthhub: joined its launcher (hotkey {})", hub->IsManaged(kId) ? "handed to it" : "kept");
		} else {
			spdlog::warn("Hearthhub: joining failed; the hotkey works on its own");
		}
	}

	void KeyChanged()
	{
		if (const auto* hub = HearthhubAPI::Get()) {
			const auto name = KeyName();
			hub->SetNativeKey(kId, name.c_str());
		}
	}
}
