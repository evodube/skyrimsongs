// SkyrimSongs - play the lute and flute in Skyrim.
// Copyright (C) 2026 evodube. GPL-3.0 (LICENSE.txt).
#pragma once

// Hearthhub (evodube/hearthhub): one key opens a launcher listing the mods that joined. With it installed, "Take out
// your instrument" joins, and the hotkey (and the controller hotkey) stop taking the instrument out while Skyrim Songs is
// ticked in Hearthhub's settings; they still put it away. Memory only: SkyrimSongs.ini keeps them. Without Hearthhub
// nothing changes.
namespace Hub
{
	void Register();    // SKSE kPostLoad (every plugin is loaded by then)
	void KeyChanged();  // the settings were saved: Hearthhub's settings show the hotkey's name
}
