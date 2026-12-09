/* Skyrim Songs HUD: sample state for looking at the page outside the game (a browser). In game the plugin's own state
   replaces it: this file does nothing when Magelight is there. Try ?inst=flute, ?act=auto or ?act=along, ?pad=1,
   ?hide=1, ?scale=1.2. */
(function () {
	if (window.__MAGELIGHT__) return;
	const q = new URLSearchParams(location.search);
	const inst = q.get("inst") === "flute" ? "flute" : "lute";
	const act = ["free", "along", "auto"].indexOf(q.get("act")) >= 0 ? q.get("act") : "free";
	const pad = q.get("pad") === "1";
	const t0 = performance.now() / 1000;
	const now = () => performance.now() / 1000 - t0 + 100;
	window.ssMockHud = function () {
		document.body.style.background = "#2a2620 radial-gradient(ellipse at 50% 30%, #6b5a44 0%, #3a3127 45%, #14110d 100%)";
		const help = pad ?
			(act === "auto" ? [["RB", "pause"], ["Back", "songbook"], ["RS", "hide"], ["Start", "stop the song"]] :
				[["D-pad  A X Y B", "play"], ["LT / RT", "an octave down / up"], ["LB", "the sharp"], ["Back", "songbook"], ["RS", "hide"], ["Start", act === "free" ? "put away" : "stop the song"]]) :
			(act === "auto" ? [["P", "pause"], ["Tab", "songbook"], ["Backspace", "hide"], ["Esc", "stop the song"]] :
				[["Z-M  A-J  Q-I", "play"], ["Shift", "black keys"], ["Up / Down", "octave"], ["Tab", "songbook"], ["Backspace", "hide"], ["Esc", act === "free" ? "put away" : "stop the song"]]);
		const base = inst === "lute" ? 36 : 60;
		const state = {
			act, inst, instName: inst === "lute" ? "fine lute" : "Pantea's flute", legend: inst === "flute",
			what: act === "free" ? "Free play" : act === "along" ? "Playing along: Greensleeves" : "Playing: The Whiterun Jig",
			fame: "Whiterun: Admired", listeners: 4, mood: 0.68, moodText: "Enjoying it · 4 listening", septims: "37 septims",
			judge: [["Rhythm", 0.72], ["Melody", 0.64], ["Key", 0.81], ["Phrasing", 0.48], ["Harmony", 0.9], ["Ideas", 0.22]],
			noise: "", score: act === "along" ? "86%   streak 12" : "", length: 151, paused: false, speed: 1,
			keyboard: true, base, pad, octave: 0, octaveText: "", help,
			hidden: q.get("hide") === "1", hiddenAt: now() - 1, hiddenText: "Interface hidden  ·  Backspace to show it", book: false,
			scale: +(q.get("scale") || 0.7), reg: ["low", "mid", "high"],
			feed: [
				["You take out your lute.", "ink", now() - 6],
				["Hulda: \"Now that's a tune to drink to!\"", "good", now() - 4.5],
				["Ysolda tosses you 6 septims.", "gold", now() - 3],
				["Mikael: \"I've heard better from a skeever.\"", "bad", now() - 1.5],
			],
		};
		window.ssHud(JSON.stringify(state));
		if (act === "along") {
			const notes = [];
			const mel = [9, 12, 14, 16, 17, 16, 14, 11, 7, 9, 11, 12, 9, 9, 8, 9, 11, 8, 4];
			for (let i = 0; i < 60; i++) notes.push([base + 12 + mel[i % mel.length], i * 0.5, 0.4]);
			window.ssChart(JSON.stringify({ id: "1", notes }));
		}
		// notes struck now and then (a scale up and down), and the song's clock
		const lit = [];
		const scale = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 19, 24, 26, 13, 6];
		let i = 0;
		setInterval(() => { lit.push([base + 12 + scale[i++ % scale.length], now()]); while (lit.length > 4) lit.shift(); }, 380);
		const sT0 = now();
		let st = "";
		(function tick() {
			const n = now();
			const t = act === "free" ? 0 : n - sT0 - (act === "along" ? 3 : -40);
			if (act === "along") { st = ""; for (let k = 0; k < 60; k++) st += k * 0.5 < t - 0.2 ? "pgpppmgp"[k % 8] : "."; }
			window.ssLive(JSON.stringify({ n, t, r: act === "free" ? 0 : 1, lit: lit.filter((l) => n - l[1] < 0.6), st }));
			requestAnimationFrame(tick);
		})();
	};
})();
