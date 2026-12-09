// SkyrimSongs - play the lute and flute in Skyrim.
// Copyright (C) 2026 evodube. GPL-3.0 (LICENSE.txt).
#pragma once

// The interface as HTML pages drawn by Magelight UI (an optional SKSE plugin: Data\SKSE\Plugins\Magelight.dll), in the
// Dear Diary look: Data\Magelight\SkyrimSongs\views\hud (what's on screen while you play: never takes input) and
// views\songbook (the songbook, with a cursor: Magelight's UI mode, the game not paused). Performance sends them its
// state as JSON and takes the songbook's clicks back (TakeActions). Without Magelight, or with [Display] Magelight=0,
// the ImGui interface draws them as before.
namespace WebUi
{
	void Startup();   // kDataLoaded: finds Magelight, makes both pages (hidden)
	bool HasHost();   // any thread: Magelight is there and a page was made (the setting aside)
	bool HudOn();     // any thread: the HUD is the Magelight page
	bool BookOn();    // any thread: the songbook is the Magelight page
	bool BookWanted();  // any thread: the Magelight songbook is open or asked for
	bool BookLive();  // any thread: the Magelight songbook holds UI mode (its input is Magelight's)

	bool OpenBook();   // main thread: ask for UI mode on the songbook (false: Magelight can't, use the ImGui one)
	void CloseBook();  // any thread
	void ShowHud(bool a_on);  // main thread
	void Tick();       // main thread, once a frame: an ask for UI mode that never came back is dropped

	// the pages' functions (main thread): window.ssHud, ssLive, ssChart on the HUD; ssBook on the songbook
	void SendHud(const char* a_fn, const std::string& a_json);
	void SendBook(const char* a_fn, const std::string& a_json);
	bool TakeHudResend();   // the HUD page (re)loaded: send it everything
	bool TakeBookResend();  // the same for the songbook

	// what the songbook page asked for: {k: what, t: text, v: number, x, y}
	using Action = std::unordered_map<std::string, std::string>;
	std::vector<Action> TakeActions();
	double Num(const Action& a_a, const char* a_key);
	std::string Text(const Action& a_a, const char* a_key);
}
