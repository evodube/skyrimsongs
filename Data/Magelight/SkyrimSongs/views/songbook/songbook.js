/* Skyrim Songs - the songbook (Magelight UI page). GPL-3.0, see LICENSE.txt.
   SkyrimSongs.dll calls window.ssBook(json) with the book (its words already in the player's language, the songs in
   the book's order) and window.ssOpen('1'/'0') as it opens and closes. The page answers with
   magelight.send('book', {k, t, v, x, y}): fav, play, inst, free, refit, sort, speed, volume, hideHud, pause, putAway,
   move and close. The search is the page's own. */
(function () {
	"use strict";
	const { esc, ML } = DD;
	const $ = (id) => document.getElementById(id);
	const stage = $("stage"), book = $("book");

	let S = null;                      // the book, from the plugin
	const U = { search: "", open: !DD.IN_GAME, openedAt: 0, drag: null, held: {}, pos: null };
	const T = (k) => (S && S.txt && S.txt[k]) || "";
	const send = (k, o) => DD.send("book", Object.assign({ k }, o || {}));
	// a setting the page has just changed, held against state sent before the game took it (until it shows, or 1.5 s)
	function hold(k, v) { U.held[k] = { v, until: performance.now() + 1500 }; }
	function held(k, v) {
		const h = U.held[k];
		if (!h) return v;
		if (performance.now() > h.until || Math.abs(+v - +h.v) < 1e-6 || v === h.v) { delete U.held[k]; return v; }
		return h.v;
	}

	const STAR = '<svg viewBox="0 0 24 24"><path d="M12 2.6 L14.7 8.9 L21.5 9.4 L16.3 13.8 L17.9 20.5 L12 16.9 L6.1 20.5 L7.7 13.8 L2.5 9.4 L9.3 8.9 Z"/></svg>';

	// ------------------------------------------------------------ the page
	let K = 1;
	function fit() {
		K = DD.fit(stage, S ? S.scale : 1, { w: 940, h: 800 });
		place();
	}
	window.addEventListener("resize", fit);

	// where the book sits: its middle at the share of the screen you left it at, kept on the screen
	function place() {
		const sw = window.innerWidth / K, sh = window.innerHeight / K;
		const w = book.offsetWidth || 940, h = book.offsetHeight || 800;
		const p = U.pos || { x: S ? S.x : 0.5, y: S ? S.y : 0.45 };
		book.style.left = Math.max(0, Math.min(sw - w, p.x * sw - w / 2)) + "px";
		book.style.top = Math.max(0, Math.min(sh - h, p.y * sh - h / 2)) + "px";
	}

	function render() {
		if (!S) return;
		document.body.classList.toggle("auto", !!S.auto);
		$("title").textContent = T("title");
		$("title").title = T("moveTip");
		setHead("hInst", T("instrument"));
		setHead("hSongs", T("headSongs"));
		setHead("hSet", T("headSettings"));
		// the instrument
		const inst = held("inst", S.inst);
		$("insts").innerHTML = (S.insts || []).map((it, i) =>
			'<button data-i="' + i + '" data-ml-id="inst' + i + '" data-ml-sound="click"' + (i === inst ? ' class="on"' : "") + (it.owned ? "" : ' disabled title="' + esc(T("dontHave")) + '"') + ">" + esc(it.name) + "</button>").join("");
		$("free").textContent = T("freePlay");
		$("free").title = T("freePlayTip");
		let st = "";
		if (S.tier) st += '<span class="dd-chip' + (S.tier.legend ? " legend" : "") + '"' + (S.tier.tip ? ' title="' + esc(S.tier.tip) + '"' : "") + ">" + esc(S.tier.text) + "</span>";
		if (S.fame) st += '<span class="dd-chip" title="' + esc(S.fame.tip) + '">' + esc(S.fame.text) + "</span>";
		if (S.rank) st += '<span class="dd-chip' + (S.rank.member ? " member" : "") + '" title="' + esc(S.rank.tip) + '">' + esc(S.rank.text) + "</span>";
		$("standing").innerHTML = st;
		$("refitRow").innerHTML = S.refit ? '<button class="dd-btn' + (S.refit.can ? "" : " off") + '" id="refit" data-ml-sound="click" title="' + esc(S.refit.can ? T("refitTip") : T("cantAfford")) + '">' + esc(S.refit.label) + "</button>" : "";
		// the songs' tools
		$("search").placeholder = T("search");
		$("clear").textContent = T("clear");
		$("sortBy").textContent = T("sortBy");
		const sort = held("sort", S.sort);
		$("sorts").innerHTML = ((S.txt && S.txt.sorts) || []).map((n, i) => '<button data-sort="' + i + '" data-ml-id="sort' + i + '" data-ml-sound="click"' + (i === sort ? ' class="on"' : "") + ">" + esc(n) + "</button>").join("");
		$("cols").innerHTML = "<span></span><span>" + esc(T("song")) + "</span><span>" + esc(T("length")) + "</span><span>" + esc(T("notes")) + "</span><span>" + esc(T("played")) + "</span><span></span>";
		renderList();
		// settings
		const sp = $("speed"), vo = $("volume");
		if (U.slide !== "speed") sp.value = Math.round(held("speed", S.speed) * 100);
		if (U.slide !== "volume") vo.value = Math.round(held("volume", S.volume) * 100);
		$("speedLab").textContent = T("speed");
		$("speedLab").parentNode.title = T("speedTip");
		$("volLab").textContent = T("volume");
		showSliders();
		$("hideHud").classList.toggle("on", !!held("hideHud", S.hideHud));
		$("hideLab").textContent = T("hideHud");
		$("midi").textContent = S.midi || "";
		// the foot
		$("back").textContent = T("back");
		$("pause").textContent = S.paused ? T("carryOn") : T("pause");
		$("putAway").textContent = S.putAway || "";
		renderKeys();
		if (!U.drag) place();
	}
	function setHead(id, text) {
		const h = $(id);
		if (h.firstChild && h.firstChild.nodeType === 3) h.firstChild.nodeValue = text; else h.prepend(document.createTextNode(text));
	}
	function showSliders() {
		$("speedVal").textContent = $("speed").value + "%";
		$("volVal").textContent = (+$("volume").value / 100).toFixed(2);
	}

	// the keys that work here (on a controller, its buttons)
	const PAD = ML && ML.gamepad && window.__MAGELIGHT__ && window.__MAGELIGHT__.capabilities && window.__MAGELIGHT__.capabilities.gamepad ? ML.gamepad : null;
	function prompt(a, def) { try { return (PAD && PAD.getPrompt(a).label) || def; } catch (e) { return def; } }
	function renderKeys() {
		const pad = PAD && S && S.pad;
		const k = (key, what) => '<span class="h"><span class="dd-key">' + esc(key) + "</span>" + esc(what) + "</span>";
		$("keys").innerHTML = pad ? k(prompt("accept", "A"), T("padPick")) + k(prompt("cancel", "B"), T("padBack")) : k("Tab", T("padBack"));
		$("close").title = T("back");
	}

	// the list: the songs the search matches, in the book's order
	let listKey = "";
	function renderList(force) {
		const q = U.search.trim().toLowerCase();
		document.body.classList.toggle("searching", !!U.search);
		const songs = (S.songs || []).filter((s) => !q || s.title.toLowerCase().indexOf(q) >= 0);
		const key = JSON.stringify(songs) + "|" + T("play");
		const all = (S.songs || []).length;
		$("count").textContent = q ? songs.length + " / " + all : String(all);
		if (key === listKey && !force) return;
		listKey = key;
		let h = "";
		for (const s of songs) {
			const id = esc(s.title);
			h += '<div class="row' + (s.err ? " bad" : "") + '">';
			h += '<button class="fav' + (s.fav ? " on" : "") + '" data-fav="' + id + '" data-ml-id="fav:' + id + '" data-ml-sound="click" title="' + esc(s.fav ? T("favOn") : T("favOff")) + '">' + STAR + "</button>";
			h += '<div class="t"' + (s.sigTip ? ' title="' + esc(s.sigTip) + '"' : "") + "><span>" + esc(s.title) + "</span>" +
				(s.sig ? '<span class="dd-chip red">' + esc(s.sig.replace(/^\s*[-–—]\s*/, "")) + "</span>" : "") + "</div>";
			if (s.err) {
				h += '<span class="err">' + esc(s.err) + "</span><span></span>";
			} else {
				h += '<span class="c">' + esc(s.len) + "</span>";
				h += '<span class="c">' + (s.stars > 0 ? '<span class="diff">' + [0, 1, 2, 3, 4].map((i) => "<i" + (i < s.stars ? ' class="on"' : "") + "></i>").join("") + "</span>" : esc(s.count)) + "</span>";
				h += '<span class="c">' + (s.played > 0 ? esc(s.played) : "–") + "</span>";
				h += '<button class="dd-btn play" data-play="' + id + '" data-ml-id="play:' + id + '" data-ml-sound="ok" title="' + esc(T("playTip")) + '">' + esc(T("play")) + "</button>";
			}
			h += "</div>";
		}
		if (!all) h = '<div class="empty">' + esc(T("ownSongs")) + "</div>";
		else if (!songs.length) h = '<div class="empty">' + esc(T("noMatch").replace("{}", U.search)) + "</div>";
		$("list").innerHTML = h;
	}

	// ------------------------------------------------------------ doing things
	function close() { if (DD.IN_GAME) send("close"); else window.ssOpen("0"); }
	document.addEventListener("click", (e) => {
		const t = e.target.closest("button");
		if (!t || t.disabled) return;
		if (t.dataset.fav != null) {
			const s = (S.songs || []).find((x) => x.title === t.dataset.fav);
			if (s) { s.fav = !s.fav; renderList(true); }
			send("fav", { t: t.dataset.fav });
		} else if (t.dataset.play != null) send("play", { t: t.dataset.play });
		else if (t.dataset.i != null) { hold("inst", +t.dataset.i); send("inst", { v: +t.dataset.i }); render(); }
		else if (t.dataset.sort != null) { hold("sort", +t.dataset.sort); send("sort", { v: +t.dataset.sort }); render(); }
		else if (t.id === "free") send("free");
		else if (t.id === "refit") { if (S.refit && S.refit.can) send("refit"); }
		else if (t.id === "clear") { U.search = ""; $("search").value = ""; renderList(); $("search").focus(); }
		else if (t.id === "hideHud") { const v = !$("hideHud").classList.contains("on"); hold("hideHud", v); send("hideHud", { v: v ? 1 : 0 }); $("hideHud").classList.toggle("on", v); }
		else if (t.id === "back" || t.id === "close") close();
		else if (t.id === "pause") send("pause");
		else if (t.id === "putAway") send("putAway");
	});
	$("hideLab").addEventListener("click", () => $("hideHud").click());
	$("search").addEventListener("input", (e) => { U.search = e.target.value; renderList(); });
	// the sliders: sent as they move (a few times a second), and once more where they're let go
	let slideSent = 0;
	function slide(id, final) {
		const el = $(id);
		showSliders();
		const now = performance.now();
		if (!final && now - slideSent < 60) return;
		slideSent = now;
		const v = +el.value / 100;
		hold(id, v);
		send(id, { v });
	}
	for (const id of ["speed", "volume"]) {
		$(id).addEventListener("input", () => { U.slide = id; slide(id, false); });
		$(id).addEventListener("change", () => { slide(id, true); U.slide = null; });
		$(id).addEventListener("mouseup", () => { U.slide = null; });
	}

	// the keys: Tab (or the instrument's hotkey) closes it, as it opened it; Esc is Magelight's (it closes UI mode)
	const DIK = { Escape: 1, Digit1: 2, Digit2: 3, Digit3: 4, Digit4: 5, Digit5: 6, Digit6: 7, Digit7: 8, Digit8: 9, Digit9: 10, Digit0: 11, Minus: 12, Equal: 13, Backspace: 14, Tab: 15, KeyQ: 16, KeyW: 17, KeyE: 18, KeyR: 19, KeyT: 20, KeyY: 21, KeyU: 22, KeyI: 23, KeyO: 24, KeyP: 25, BracketLeft: 26, BracketRight: 27, Enter: 28, ControlLeft: 29, KeyA: 30, KeyS: 31, KeyD: 32, KeyF: 33, KeyG: 34, KeyH: 35, KeyJ: 36, KeyK: 37, KeyL: 38, Semicolon: 39, Quote: 40, Backquote: 41, ShiftLeft: 42, Backslash: 43, KeyZ: 44, KeyX: 45, KeyC: 46, KeyV: 47, KeyB: 48, KeyN: 49, KeyM: 50, Comma: 51, Period: 52, Slash: 53, ShiftRight: 54, NumpadMultiply: 55, AltLeft: 56, Space: 57, CapsLock: 58, F1: 59, F2: 60, F3: 61, F4: 62, F5: 63, F6: 64, F7: 65, F8: 66, F9: 67, F10: 68, NumLock: 69, ScrollLock: 70, Numpad7: 71, Numpad8: 72, Numpad9: 73, NumpadSubtract: 74, Numpad4: 75, Numpad5: 76, Numpad6: 77, NumpadAdd: 78, Numpad1: 79, Numpad2: 80, Numpad3: 81, Numpad0: 82, NumpadDecimal: 83, IntlBackslash: 86, F11: 87, F12: 88, NumpadEnter: 156, ControlRight: 157, NumpadDivide: 181, AltRight: 184, Home: 199, ArrowUp: 200, PageUp: 201, ArrowLeft: 203, ArrowRight: 205, End: 207, ArrowDown: 208, PageDown: 209, Insert: 210, Delete: 211 };
	document.addEventListener("keydown", (e) => {
		if (!U.open || e.repeat || performance.now() - U.openedAt < 250) return;
		if (e.code === "Tab" || e.key === "Tab") { e.preventDefault(); close(); return; }
		if (!DD.IN_GAME && e.key === "Escape") { close(); return; }
		if (S && DIK[e.code] && DIK[e.code] === S.hotkey) {
			// (a letter or a digit typed into the search is typed, not the hotkey)
			const typing = document.activeElement === $("search") && /^(Key|Digit)/.test(e.code);
			if (!typing) { e.preventDefault(); close(); }
		}
	});

	// moving it: drag the head or any empty spot; double-click the title to put it back in the middle. (Mouse
	// positions are the window's; the stage is zoomed by K, so a move of the mouse is a move of the book / K.)
	book.addEventListener("mousedown", (e) => {
		if (e.button !== 0 || e.target.closest("button, input, .row, .list, label")) return;
		U.drag = { x: e.clientX, y: e.clientY, left: parseFloat(book.style.left) || 0, top: parseFloat(book.style.top) || 0 };
		e.preventDefault();
	});
	document.addEventListener("mousemove", (e) => {
		if (!U.drag) return;
		const sw = window.innerWidth / K, sh = window.innerHeight / K, w = book.offsetWidth, h = book.offsetHeight;
		const left = Math.max(0, Math.min(sw - w, U.drag.left + (e.clientX - U.drag.x) / K));
		const top = Math.max(0, Math.min(sh - h, U.drag.top + (e.clientY - U.drag.y) / K));
		book.style.left = left + "px";
		book.style.top = top + "px";
		U.pos = { x: (left + w / 2) / sw, y: (top + h / 2) / sh };
	});
	document.addEventListener("mouseup", () => {
		if (!U.drag) return;
		U.drag = null;
		if (U.pos) { send("move", U.pos); setTimeout(() => { U.pos = null; }, 1500); }
	});
	$("title").addEventListener("dblclick", () => { U.pos = { x: 0.5, y: 0.45 }; place(); send("move", U.pos); setTimeout(() => { U.pos = null; }, 1500); });

	// a gamepad: Magelight's navigation moves a selection between the controls, A picks, B goes back to playing
	if (PAD) {
		try {
			PAD.attachNavigation({
				root: book,
				initialFocus: () => book.querySelector(".play") || $("free"),
				onBack: () => { close(); },
			});
			if (PAD.onStateChange) PAD.onStateChange(renderKeys);
		} catch (e) { console.error("gamepad: " + e); }
	}

	// ------------------------------------------------------------ from the plugin
	DD.on("ssBook", function (json) {
		const n = DD.parse(json);
		if (!n) return;
		const rescale = !S || S.scale !== n.scale;
		S = n;
		if (rescale) fit();
		render();
	});
	DD.on("ssOpen", function (on) {
		U.open = on === "1" || on === 1 || on === true;
		document.body.classList.toggle("open", U.open);
		if (U.open) {
			U.openedAt = performance.now();
			fit();
			// just type to search (with a mouse and keyboard; on a controller the selection starts on a song)
			if (!(PAD && S && S.pad)) setTimeout(() => { const s = $("search"); s.focus(); s.select(); }, 0);
		} else U.drag = null;
	});

	DD.corners(book);
	fit();
	if (DD.IN_GAME) send("ready");
	else if (window.ssMockBook) window.ssMockBook();
	if (ML) ML.send("__prepaint", "1");
})();
