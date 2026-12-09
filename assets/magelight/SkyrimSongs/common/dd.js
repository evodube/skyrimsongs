/* Skyrim Songs - helpers shared by its Magelight pages. GPL-3.0, see LICENSE.txt. */
(function () {
	"use strict";
	const ML = window.magelight || null;
	// the bracket corners of a Dear Diary page: an L in bronze, a dark-red line inside it and a dark-red dot at the bend
	const CORNER = '<svg viewBox="0 0 46 46"><path d="M2 44 V10 Q2 2 10 2 H44" fill="none" stroke="#9a7250" stroke-width="1.5"/>' +
		'<path d="M8 40 V14 Q8 8 14 8 H40" fill="none" stroke="#4a1810" stroke-width="3"/><circle cx="10" cy="10" r="2" fill="#a3241a"/></svg>';
	const ZOOM = !!(window.CSS && CSS.supports && CSS.supports("zoom", "2"));
	window.DD = {
		ML,
		IN_GAME: !!window.__MAGELIGHT__,
		ZOOM,
		esc: (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
		corners(el) {
			for (const c of ["tl", "tr", "bl", "br"]) {
				const d = document.createElement("span");
				d.className = "dd-corner " + c;
				d.innerHTML = CORNER;
				el.appendChild(d);
			}
		},
		// lay the stage out at 1080p's size times the interface size (Config UiScale), and zoom it to the window:
		// laid out at its real size with CSS zoom (sharp text), or a transform where the engine has no zoom
		// (box: the size the page needs, in stage px: the zoom is kept small enough for it to fit the window)
		fit(stage, scale, box) {
			// (a view not sized yet - a page painted before it's shown - would be zoomed to nothing, then jump)
			if (!(window.innerWidth > 0 && window.innerHeight > 0)) return stage._ddK || 1;
			const key = window.innerWidth + "x" + window.innerHeight + "@" + scale;
			if (stage._ddKey === key) return stage._ddK;
			let k = Math.max(0.6, window.innerHeight / 1080) * (scale > 0 ? scale : 1);
			if (box) k = Math.min(k, (window.innerWidth * 0.98) / box.w, (window.innerHeight * 0.98) / box.h);
			stage.style.width = window.innerWidth / k + "px";
			stage.style.height = window.innerHeight / k + "px";
			if (ZOOM) { stage.style.zoom = k; stage.style.transform = ""; }
			else { stage.style.zoom = ""; stage.style.transformOrigin = "0 0"; stage.style.transform = "scale(" + k + ")"; }
			stage._ddKey = key;
			stage._ddK = k;
			return k;
		},
		send(ch, obj) {
			const txt = JSON.stringify(obj || {});
			if (ML) ML.send(ch, txt); else if (window.ssMock) window.ssMock(ch, obj);
		},
		on(name, fn) { window[name] = fn; if (ML && ML.on) ML.on(name, fn); },
		parse(json) { try { return typeof json === "string" ? JSON.parse(json) : json; } catch (e) { console.error(e); return null; } },
	};
})();
