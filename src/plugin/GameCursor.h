// SkyrimSongs - play the lute and flute in Skyrim.
// Copyright (C) 2026 evodube. GPL-3.0 (LICENSE.txt).
// (The same as Hearthsworn's GameCursor: the songbook shows the cursor the ledger does.)

#pragma once

// The cursor the game itself shows, for the Magelight songbook: read from the Interface\cursormenu.swf the game loads (a
// cursor mod's loose file; MO2's virtual Data folder included). A cursor drawn from pictures (most cursor mods) is
// put together and saved as two PNGs under Data\Magelight\SkyrimSongs\img: the arrow, and the pointer over something
// clickable (its overlay pieces, a glow or a gem, fully lit; half lit on the arrow). Nothing is copied into the mod's
// download: each player's own cursor is read on their own machine. The vanilla cursor (vector art in the game's BSA)
// isn't read: the page ships a drawing of it.
namespace GameCursor
{
	struct Found
	{
		std::string arrow, pointer;  // paths for Magelight, relative to Data\Magelight\SkyrimSongs\ ("img/...")
		float       hotX = 0.0f, hotY = 0.0f;  // the pointing pixel, in image pixels
		float       height = 0.0f;             // drawn height at 1080p, as the game draws it
	};

	// Main thread or any: false when there's no loose cursormenu.swf, or it draws its cursor some other way.
	bool Read(Found& a_out);
}
