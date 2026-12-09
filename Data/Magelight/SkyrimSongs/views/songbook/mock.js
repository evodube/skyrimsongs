/* Skyrim Songs songbook: a sample book for looking at the page outside the game (a browser). In game the plugin's own
   state replaces it: this file does nothing when Magelight is there. Try ?college=1, ?empty=1, ?auto=1. */
(function () {
	if (window.__MAGELIGHT__) return;
	const q = new URLSearchParams(location.search);
	const songs = [
		{ title: "A Night at the Sleeping Giant", fav: true, len: "2:14", stars: 0, count: 412, played: 3 },
		{ title: "Greensleeves (lute arrangement)", fav: true, len: "2:31", stars: 0, count: 388, played: 9, sig: "- your song in Whiterun" },
		{ title: "Amazing Grace", fav: false, len: "1:48", stars: 0, count: 120, played: 0 },
		{ title: "Auld Lang Syne", fav: false, len: "1:22", stars: 0, count: 156, played: 1, sigTip: "Gone down well here 2 times (4 makes it your song in Whiterun)" },
		{ title: "Drunken Sailor", fav: false, len: "1:05", stars: 0, count: 210, played: 4 },
		{ title: "Ode to Joy", fav: false, len: "1:10", stars: 0, count: 96, played: 0 },
		{ title: "Scarborough Fair", fav: false, len: "2:02", stars: 0, count: 140, played: 2 },
		{ title: "The Whiterun Jig", fav: false, len: "1:36", stars: 0, count: 301, played: 5 },
		{ title: "Ragnar the Red (my own arrangement)", fav: false, err: "no notes in it" },
	];
	const S = {
		txt: {
			title: "Songbook", instrument: "Instrument", freePlay: "Free play", freePlayTip: "Play whatever you like. The room judges your rhythm, key and melody.",
			dontHave: "You don't have one", search: "Type to search...", clear: "Clear", sortBy: "Sort by", song: "Song", length: "Length", notes: "Notes",
			played: "Played", play: "Play", playTip: "The song plays itself on your instrument, every note of it, perfectly.\nThe crowd won't know.",
			favOn: "A favourite (click to unmark)", favOff: "Mark as a favourite: favourites come first",
			ownSongs: "Your own songs: put MIDI files (.mid) in Data\\SKSE\\Plugins\\SkyrimSongs\\Songs and open the songbook again.",
			noMatch: "No song matches \"{}\".", speed: "Song speed", speedTip: "How fast songs play (100% = as written). Changes a song that's playing, too.",
			volume: "Volume", hideHud: "Hide the interface while playing (Backspace)", back: "Back to playing", pause: "Pause (P)", carryOn: "Carry on (P)",
			moveTip: "Drag any empty spot to move the songbook.\nDouble-click here to put it back in the middle.", escBack: "Esc: back to playing",
			headSongs: "Songs", headSettings: "Settings", padBack: "back to playing", padPick: "pick", cantAfford: "You can't afford it.",
			refitTip: "A finer instrument rings fuller and sweeter, and rooms tip more for it and forgive more.",
			sorts: ["Name", "Length", "Notes", "Most played", "Newest"],
		},
		inst: 0, insts: [{ name: "Lute", owned: true }, { name: "Flute", owned: false }],
		tier: { text: "Your lute: fine", legend: false },
		fame: { text: "Whiterun: Admired", tip: "Your name here." },
		rank: q.get("college") === "1" ? { text: "Journeyman of the College", member: true, tip: "A member of the Bards College." } : { text: "Not of the College", member: false, tip: "Join the Bards College in Solitude." },
		refit: q.get("college") === "1" ? { label: "Have the College refit your lute (masterwork): 1500 septims (members' price)", can: true } : null,
		sort: 0, songs: q.get("empty") === "1" ? [] : songs, speed: 1, volume: 0.9, hideHud: false, auto: q.get("auto") === "1", paused: false,
		putAway: "Put the lute away", midi: "No MIDI keyboard found (plug it in before you take out your instrument).",
		hotkey: 43, x: 0.5, y: 0.45, scale: +(q.get("scale") || 0.7), pad: false,
	};
	window.ssMockBook = function () {
		document.body.style.background = "#2a2620 radial-gradient(ellipse at 50% 30%, #6b5a44 0%, #3a3127 45%, #14110d 100%)";
		window.ssBook(JSON.stringify(S));
		window.ssOpen("1");
	};
	window.ssMock = function (ch, o) {
		console.log("send", ch, JSON.stringify(o));
		if (o.k === "fav") { const s = S.songs.find((x) => x.title === o.t); if (s) s.fav = !s.fav; }
		if (o.k === "inst") S.inst = o.v;
		if (o.k === "sort") S.sort = o.v;
		if (o.k === "speed") S.speed = o.v;
		if (o.k === "volume") S.volume = o.v;
		if (o.k === "hideHud") S.hideHud = !!o.v;
		if (o.k === "move") { S.x = o.x; S.y = o.y; }
		setTimeout(() => window.ssBook(JSON.stringify(S)), 120);
	};
})();
