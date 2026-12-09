/* Skyrim Songs - what's on screen while you play (Magelight UI page). GPL-3.0, see LICENSE.txt.
   SkyrimSongs.dll calls window.ssHud(json) with the panel's state when it changes, window.ssLive(json) every frame
   ({n: its clock, t: the song's time, r: how fast that runs, lit: [[pitch, struck at]], st: the sheet music's judged
   notes}) and window.ssChart(json) with a song's sheet music. Times are the game's clock (seconds); between frames
   the page counts on from the last ones, so what moves moves smoothly. */
(function () {
	"use strict";
	const { esc } = DD;
	const $ = (id) => document.getElementById(id);
	const stage = $("stage");

	let S = null;              // the panel (ssHud)
	let L = null, Lat = 0;     // the last frame (ssLive) and when it came (performance.now)
	let C = null;              // the sheet music (ssChart)
	let ST = "";               // its notes' states: . waiting, p perfect, g good, m missed

	// the game's clock and the song's time, counted on from the last frame
	const clock = () => (L ? L.n + (performance.now() - Lat) / 1000 : 0);
	const songTime = () => (L ? L.t + ((performance.now() - Lat) / 1000) * (L.r || 0) : 0);

	// ------------------------------------------------------------ the keyboard as an instrument (src/music/Keymap.h)
	const WHITE = [0, 2, 4, 5, 7, 9, 11];
	const LETTERS = [["Z", "X", "C", "V", "B", "N", "M"], ["A", "S", "D", "F", "G", "H", "J"], ["Q", "W", "E", "R", "T", "Y", "U"]];
	const PAD = ["↓", "←", "↑", "→", "A", "X", "Y", "B"];  // round the D-pad, then round the buttons
	const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
	const noteName = (p) => NAMES[((p % 12) + 12) % 12] + (Math.floor(p / 12) - 1);
	function labelFor(pitch, base) {
		const rel = pitch - base;
		if (rel < 0 || rel > 36) return null;
		if (rel === 36) return { row: 2, col: 7, shift: false, letter: "I" };
		const row = Math.floor(rel / 12), pc = rel % 12;
		for (let c = 6; c >= 0; --c) {
			if (WHITE[c] === pc) return { row, col: c, shift: false, letter: LETTERS[row][c] };
			if (WHITE[c] === pc - 1) return { row, col: c, shift: true, letter: LETTERS[row][c] };
		}
		return null;
	}
	// where a pitch is on the instrument; notes outside the 37 are folded in by octaves
	function place(pitch, base) {
		let rel = pitch - base;
		while (rel < 0) rel += 12;
		while (rel > 36) rel -= 12;
		if (rel === 36) return { row: 2, col: 7, sharp: false };
		const l = labelFor(base + rel, base) || { row: 0, col: 0, shift: false };
		return { row: l.row, col: l.col, sharp: l.shift };
	}
	const padButton = (col) => (col === 7 ? PAD[7] : PAD[Math.max(0, Math.min(6, col))]);
	const padTrigger = (row, col) => (col === 7 || row === 2 ? "RT" : row === 0 ? "LT" : "");
	const pad = () => !!(S && S.pad);
	const keyName = (row, col) => (pad() ? padButton(col) : col === 7 ? "I" : LETTERS[row][col]);
	function keyText(row, col, sharp) {
		if (pad()) { const t = padTrigger(row, col); return (sharp ? "LB+" : "") + (t ? t + "+" : "") + padButton(col); }
		const k = keyName(row, col);
		return sharp ? "Shift+" + k : k;
	}

	// ------------------------------------------------------------ drawing helpers
	const FONT = '"Barlow Condensed", "Arial Narrow", sans-serif';
	const rgb = (r, g, b, a) => (a === undefined ? "rgb(" + r + "," + g + "," + b + ")" : "rgba(" + r + "," + g + "," + b + "," + a + ")");
	function mix(a, b, t) {  // [r,g,b,a?] colours
		t = Math.max(0, Math.min(1, t));
		const aa = a[3] === undefined ? 1 : a[3], ba = b[3] === undefined ? 1 : b[3];
		return rgb(Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t), +(aa + (ba - aa) * t).toFixed(3));
	}
	const mixA = (a, b, t) => { t = Math.max(0, Math.min(1, t)); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; };
	const css = (c, a) => rgb(Math.round(c[0]), Math.round(c[1]), Math.round(c[2]), a);
	function line(x, x0, y0, x1, y1, col, w) { x.strokeStyle = col; x.lineWidth = w; x.beginPath(); x.moveTo(x0, y0); x.lineTo(x1, y1); x.stroke(); }
	function circle(x, cx, cy, r, fill, stroke, w) {
		x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2);
		if (fill) { x.fillStyle = fill; x.fill(); }
		if (stroke) { x.strokeStyle = stroke; x.lineWidth = w || 1; x.stroke(); }
	}
	function rrect(x, x0, y0, x1, y1, r) {
		r = Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2);
		x.beginPath(); x.moveTo(x0 + r, y0); x.lineTo(x1 - r, y0); x.quadraticCurveTo(x1, y0, x1, y0 + r); x.lineTo(x1, y1 - r);
		x.quadraticCurveTo(x1, y1, x1 - r, y1); x.lineTo(x0 + r, y1); x.quadraticCurveTo(x0, y1, x0, y1 - r); x.lineTo(x0, y0 + r); x.quadraticCurveTo(x0, y0, x0 + r, y0); x.closePath();
	}
	function text(x, s, cx, cy, col, font, alignX, shadow, spacing) {
		x.font = font;
		x.textAlign = alignX === 0 ? "left" : alignX === 1 ? "right" : "center";
		x.textBaseline = "middle";
		if (spacing) { try { x.letterSpacing = spacing; } catch (e) {} }
		if (shadow !== false) { x.fillStyle = "rgba(0,0,0,0.6)"; x.fillText(s, cx + 1, cy + 1); }
		x.fillStyle = col; x.fillText(s, cx, cy);
		if (spacing) { try { x.letterSpacing = "0px"; } catch (e) {} }
	}
	// Dear Diary's lit thing: a dark-red glow
	function glow(x, cx, cy, r, strength) {
		if (strength <= 0.01) return;
		const g = x.createRadialGradient(cx, cy, r * 0.6, cx, cy, r * 2.6);
		g.addColorStop(0, "rgba(200,48,30," + (0.5 * strength).toFixed(3) + ")");
		g.addColorStop(1, "rgba(200,48,30,0)");
		x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r * 2.6, 0, Math.PI * 2); x.fill();
	}
	const litOf = (age) => Math.max(0, Math.min(1, 1 - age / 0.5));
	const RED = [184, 40, 28], RED_LO = [106, 19, 12], PEACH = [231, 200, 166], BRIGHT = [255, 240, 220], BRONZE = [138, 100, 70], BRONZE_HI = [196, 148, 106];

	// a canvas sized in CSS px, its backing store at the zoom's real pixels (sharp)
	function sizeCanvas(cv, w, h) {
		const z = (DD.ZOOM ? parseFloat(stage.style.zoom) || 1 : 1) * (window.devicePixelRatio || 1) * (DD.ZOOM ? 1 : K);
		const bw = Math.max(1, Math.round(w * z)), bh = Math.max(1, Math.round(h * z));
		if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
		cv.style.width = w + "px"; cv.style.height = h + "px";
		const x = cv.getContext("2d");
		x.setTransform(bw / w, 0, 0, bh / h, 0, 0);
		x.clearRect(0, 0, w, h);
		return x;
	}

	// ------------------------------------------------------------ the lute: its neck, frets, three courses of strings
	function drawLute(x, W, H, base, notes, now) {
		const yc = H * 0.54;
		const x0 = 14, x1 = W - 64;
		const hl = H * 0.38, hr = H * 0.44;
		const topY = (px) => yc - (hl + ((hr - hl) * (px - x0)) / (x1 - x0));
		const botY = (px) => yc + (hl + ((hr - hl) * (px - x0)) / (x1 - x0));
		const neck = (dx, dy) => { x.beginPath(); x.moveTo(x0 + dx, topY(x0) + dy); x.lineTo(x1 + dx, topY(x1) + dy); x.lineTo(x1 + dx, botY(x1) + dy); x.lineTo(x0 + dx, botY(x0) + dy); x.closePath(); };
		// its shadow, then the wood: lit from just above the middle
		neck(4, 6); x.fillStyle = "rgba(0,0,0,0.43)"; x.fill();
		const hm = (hl + hr) / 2;
		const g = x.createLinearGradient(0, yc - hm, 0, yc + hm);
		for (let i = 0; i <= 12; i++) { const t = i / 12, e = Math.pow(Math.abs(t - 0.42) / 0.58, 1.4); g.addColorStop(t, mix([132, 86, 48], [46, 28, 15], e)); }
		neck(0, 0); x.fillStyle = g; x.fill();
		// grain
		x.save(); neck(0, 0); x.clip();
		for (let gi = 0; gi < 16; gi++) {
			const t = (gi + 0.5) / 16;
			x.beginPath();
			for (let i = 0; i < 48; i++) {
				const px = x0 + ((x1 - x0) * i) / 47;
				const py = topY(px) + (botY(px) - topY(px)) * t + Math.sin(px * 0.013 + gi * 1.7) * 1.6 + Math.sin(px * 0.041 + gi) * 0.6;
				if (i) x.lineTo(px, py); else x.moveTo(px, py);
			}
			x.strokeStyle = gi % 2 ? "rgba(20,12,6,0.16)" : "rgba(190,140,90,0.09)"; x.lineWidth = gi % 3 === 0 ? 1.4 : 0.8; x.stroke();
		}
		x.restore();
		// ivory binding along both edges, the nut at the left
		line(x, x0, topY(x0), x1, topY(x1), "rgba(236,226,200,0.82)", 1.8);
		line(x, x0, botY(x0), x1, botY(x1), "rgba(236,226,200,0.63)", 1.8);
		rrect(x, x0 - 2, topY(x0) - 1, x0 + 6, botY(x0) + 1, 2); x.fillStyle = "rgb(236,226,200)"; x.fill();
		line(x, x0 + 6, topY(x0), x0 + 6, botY(x0), "rgba(120,100,70,0.78)", 1);
		// the end: a dark rosewood tie-block with an ivory saddle
		{
			const bx0 = x1 + 8, bx1 = x1 + 46, by0 = topY(x1) - 4, by1 = botY(x1) + 4;
			rrect(x, bx0 + 3, by0 + 6, bx1 + 3, by1 + 6, 10); x.fillStyle = "rgba(0,0,0,0.43)"; x.fill();
			const bg = x.createLinearGradient(0, by0, 0, by1);
			for (let i = 0; i <= 10; i++) { const t = i / 10; bg.addColorStop(t, mix([104, 52, 30], [34, 16, 9], Math.pow(Math.abs(t - 0.38) / 0.62, 1.3))); }
			rrect(x, bx0, by0, bx1, by1, 10); x.fillStyle = bg; x.fill(); x.strokeStyle = "rgba(20,10,5,0.86)"; x.lineWidth = 1.5; x.stroke();
			line(x, bx1 - 9, by0 + 8, bx1 - 9, by1 - 8, "rgba(150,86,50,0.6)", 1.2);
			rrect(x, bx0 + 2, by0 + 6, bx0 + 8, by1 - 6, 2); x.fillStyle = "rgb(236,226,200)"; x.fill();
			line(x, bx0 + 8, by0 + 6, bx0 + 8, by1 - 6, "rgba(120,100,70,0.78)", 1);
			for (const fy of [0.24, 0.76]) {  // a pair of small bronze rosettes
				const cx = bx1 - 20, cy = by0 + (by1 - by0) * fy;
				circle(x, cx, cy, 4, "rgb(168,122,82)"); circle(x, cx - 1, cy - 1, 1.6, "rgb(226,190,152)");
			}
		}
		// frets: eight places, each a little narrower than the last
		const xa = x0 + 10, xb = x1 - 8;
		const w = [], edges = [xa];
		let sum = 0;
		for (let k = 0; k < 8; k++) { w[k] = Math.pow(0.94, k); sum += w[k]; }
		for (let k = 0; k < 8; k++) edges[k + 1] = edges[k] + ((xb - xa) * w[k]) / sum;
		const slotX = (c) => (edges[c] + edges[c + 1]) / 2;
		for (let k = 1; k <= 8; k++) {
			const fx = edges[k];
			line(x, fx + 1.6, topY(fx) + 1, fx + 1.6, botY(fx) - 1, "rgba(0,0,0,0.47)", 2);
			line(x, fx, topY(fx) + 1, fx, botY(fx) - 1, "rgb(150,140,126)", 2.6);
			line(x, fx - 0.5, topY(fx) + 1, fx - 0.5, botY(fx) - 1, "rgba(240,236,226,0.86)", 1);
		}
		for (const c of [2, 4]) circle(x, slotX(c), yc, 3.2, "rgba(232,230,220,0.55)");  // mother-of-pearl
		circle(x, slotX(6), yc - H * 0.12, 3, "rgba(232,230,220,0.47)");
		circle(x, slotX(6), yc + H * 0.12, 3, "rgba(232,230,220,0.47)");
		// the note names, above
		const FRET = ["C", "D", "E", "F", "G", "A", "B", "C"];
		for (let c = 0; c < 8; c++) text(x, FRET[c], slotX(c), topY(slotX(c)) - 12, "rgba(184,152,122,0.95)", "400 14px " + FONT, 0.5, true);

		// the strings: three courses, bass (Z) lowest on screen, treble (Q) on top; the latest note on each shimmers
		const spacing = H * 0.25;
		const rowY = (r) => yc + (1 - r) * spacing;
		const last = [null, null, null], lastCell = [null, null, null];
		for (const n of notes) {
			const c = place(n.pitch, base);
			if (!last[c.row] || n.age < last[c.row].age) { last[c.row] = n; lastCell[c.row] = c; }
		}
		for (let r = 0; r < 3; r++) {
			const y = rowY(r);
			const thick = r === 0 ? 2.6 : r === 1 ? 1.9 : 1.4;
			const pair = r === 2 ? 1 : 2;  // the top course is a single string (the chanterelle)
			const gut = r === 0 ? [196, 168, 120] : [222, 204, 160];
			const vib = last[r] ? Math.exp(-last[r].age / 0.5) : 0;
			const fretX = last[r] ? edges[lastCell[r].col + (lastCell[r].sharp ? 1 : 0)] : xb;
			for (let k = 0; k < pair; k++) {
				const yy = y + (pair === 2 ? (k === 0 ? -2 : 2) : 0);
				line(x, x0, yy + 2.5, x1 + 26, yy + 2.5, "rgba(0,0,0,0.35)", thick);
				if (vib < 0.02) { line(x, x0, yy, x1 + 26, yy, css(gut), thick); continue; }
				line(x, x0, yy, fretX, yy, css(gut), thick);
				const amp = 4.5 * vib, tt = now * 2 * Math.PI;
				x.beginPath();
				for (let i = 0; i < 64; i++) {
					const u = i / 63, px = fretX + (x1 + 26 - fretX) * u;
					const d = amp * (Math.sin(Math.PI * u) * Math.sin(tt * 13 + k) + 0.35 * Math.sin(2 * Math.PI * u) * Math.sin(tt * 26 + 1.3));
					if (i) x.lineTo(px, yy + d); else x.moveTo(px, yy + d);
				}
				x.strokeStyle = "rgba(255,220,180," + (0.27 * vib).toFixed(3) + ")"; x.lineWidth = thick * 4; x.stroke();
				x.strokeStyle = css(mixA(gut, [251, 227, 198], vib)); x.lineWidth = thick; x.stroke();
			}
		}
		// the key letters on the frets: black studs in a bronze ring, lit dark red as their notes sound; a diamond on the
		// next fret for each sharp
		for (let r = 0; r < 3; r++) {
			const y = rowY(r);
			for (let c = 0; c < (r === 2 ? 8 : 7); c++) {
				let lit = 0, sharpGlow = 0, sharpLit = false;
				for (const n of notes) {
					const cell = place(n.pitch, base);
					if (cell.row === r && cell.col === c) {
						if (cell.sharp) { sharpGlow = Math.max(sharpGlow, litOf(n.age)); sharpLit = true; } else lit = Math.max(lit, litOf(n.age));
					}
				}
				const cx = slotX(c), rad = 13;
				glow(x, cx, y, rad, lit);
				circle(x, cx, y + 2, rad, "rgba(0,0,0,0.47)");
				if (lit > 0.01) {
					const fg = x.createRadialGradient(cx, y - 4, 2, cx, y, rad);
					fg.addColorStop(0, mix([11, 9, 9, 0.88], [214, 60, 40, 1], lit)); fg.addColorStop(1, mix([11, 9, 9, 0.88], RED_LO.concat(1), lit));
					circle(x, cx, y, rad, fg);
				} else circle(x, cx, y, rad, "rgba(11,9,9,0.88)");
				circle(x, cx, y, rad, null, mix(BRONZE, BRONZE_HI, lit), 1.4);
				text(x, keyName(r, c), cx, y + 0.5, mix(PEACH, BRIGHT, lit), "400 20px " + FONT, 0.5, true);
				// on a controller, the trigger that goes with the row, beside its first fret (and RT on the top C)
				if (pad() && (c === 0 || c === 7) && padTrigger(r, c)) text(x, padTrigger(r, c), cx - rad - 2, y - rad + 1, "rgba(184,152,122,0.9)", "400 13px " + FONT, 0.5, true);
				if (c < 7 && c !== 2 && c !== 6) {
					const dx = edges[c + 1], dy = y - 15, d = 4.2;
					glow(x, dx, dy, d, sharpGlow);
					x.beginPath(); x.moveTo(dx, dy - d); x.lineTo(dx + d, dy); x.lineTo(dx, dy + d); x.lineTo(dx - d, dy); x.closePath();
					x.fillStyle = sharpLit ? mix([231, 200, 166, 0.45], RED.concat(1), sharpGlow) : "rgba(231,200,166,0.38)"; x.fill();
				}
			}
		}
	}

	// ------------------------------------------------------------ the flute: a boxwood tube, seven tone holes and their sharps
	function drawFlute(x, W, H, base, notes, now) {
		const r = H * 0.13;
		const yc = r + 30;  // (room above for the note's tag)
		const xL = 70, xR = W - 18;
		let last = null;
		for (const n of notes) if (!last || n.age < last.age) last = n;
		const lastCell = last ? place(last.pitch, base) : { row: 0, col: 0, sharp: false };
		const breath = last ? Math.max(0, Math.min(1, 1 - last.age / 1.2)) : 0;

		// the tube: turned boxwood, honey-coloured, lit from above
		rrect(x, xL + 3, yc - r + 6, xR + 3, yc + r + 6, r); x.fillStyle = "rgba(0,0,0,0.43)"; x.fill();
		const g = x.createLinearGradient(0, yc - r, 0, yc + r);
		g.addColorStop(0, "rgb(120,74,34)"); g.addColorStop(0.25, "rgb(232,182,112)"); g.addColorStop(0.5, "rgb(190,132,70)");
		g.addColorStop(0.82, "rgb(126,78,36)"); g.addColorStop(1, "rgb(52,30,14)");
		x.fillStyle = g; x.fillRect(xL, yc - r, xR - xL, 2 * r);
		for (let gi = 0; gi < 9; gi++) {  // grain
			const t = (gi + 0.5) / 9;
			x.beginPath();
			for (let i = 0; i < 64; i++) {
				const px = xL + ((xR - xL) * i) / 63, py = yc - r + 2 * r * t + Math.sin(px * 0.011 + gi * 2.1) * 1.4 + Math.sin(px * 0.037 + gi) * 0.5;
				if (i) x.lineTo(px, py); else x.moveTo(px, py);
			}
			x.strokeStyle = gi % 2 ? "rgba(70,38,14,0.18)" : "rgba(255,220,160,0.09)"; x.lineWidth = gi % 3 === 0 ? 1.2 : 0.7; x.stroke();
		}
		line(x, xL + 10, yc - r * 0.52, xR - 10, yc - r * 0.52, "rgba(255,236,200,0.27)", 1.5);
		// horn rings at the ends and the joints, the cork end at the head
		const ring = (rx0, rx1, grow) => {
			const y0 = yc - r - grow, y1 = yc + r + grow;
			let rg = x.createLinearGradient(0, y0, 0, yc); rg.addColorStop(0, "rgb(60,40,26)"); rg.addColorStop(1, "rgb(150,118,84)");
			x.fillStyle = rg; x.fillRect(rx0, y0, rx1 - rx0, yc - y0);
			rg = x.createLinearGradient(0, yc, 0, y1); rg.addColorStop(0, "rgb(150,118,84)"); rg.addColorStop(1, "rgb(30,20,12)");
			x.fillStyle = rg; x.fillRect(rx0, yc, rx1 - rx0, y1 - yc);
			line(x, rx0, y0 + 1, rx0, y1 - 1, "rgba(240,220,190,0.35)", 1);
			line(x, rx1, y0 + 1, rx1, y1 - 1, "rgba(20,12,6,0.63)", 1);
		};
		rrect(x, xL - 9, yc - r * 0.7, xL + 2, yc + r * 0.7, 3); x.fillStyle = "rgb(150,112,70)"; x.fill();
		ring(xL, xL + 12, 1.5);
		ring(xR - 12, xR, 1.5);
		for (const jx of [xL + (xR - xL) * 0.25, xR - (xR - xL) * 0.13]) ring(jx - 6, jx + 6, 2);
		// the embouchure: an oval cut into the wood; the breath goes across it
		const lx = xL + 48, ly0 = yc;
		x.beginPath(); x.ellipse(lx, ly0 + 1, 12, 7, 0, 0, Math.PI * 2); x.fillStyle = "rgba(90,52,22,0.78)"; x.fill();
		x.beginPath(); x.ellipse(lx, ly0, 10, 5.8, 0, 0, Math.PI * 2); x.fillStyle = "rgb(16,9,4)"; x.fill();
		x.beginPath(); x.ellipse(lx, ly0, 10.5, 6.2, 0, 0, Math.PI * 2); x.strokeStyle = "rgba(255,222,170,0.43)"; x.lineWidth = 1; x.stroke();
		if (breath > 0) {  // wisps of air curling off the mouthpiece
			for (let i = 0; i < 7; i++) {
				const ph = (now * 0.9 + i / 7) % 1;
				circle(x, lx - 6 - ph * 34 + Math.sin(ph * 9 + i) * 4, ly0 - 10 - ph * 22, 2 + 5 * ph, "rgba(230,236,245," + ((60 * breath * (1 - ph)) / 255).toFixed(3) + ")");
			}
		}
		// seven finger holes, a small half-hole beside each for its sharp, the I hole at the foot
		const hx0 = xL + (xR - xL) * 0.34, hx1 = xR - (xR - xL) * 0.18;
		const holeX = (c) => hx0 + ((hx1 - hx0) * c) / 6;
		const ly = yc + r + 20;
		let tag = null;
		for (let c = 0; c <= 7; c++) {
			const trill = c === 7;
			const hx = trill ? xR - (xR - xL) * 0.06 : holeX(c);
			let lit = 0, sharpLit = 0;
			for (const n of notes) {
				const cell = place(n.pitch, base);
				if ((trill && cell.col === 7) || (!trill && cell.col === c && cell.col !== 7)) {
					if (cell.sharp) sharpLit = Math.max(sharpLit, litOf(n.age)); else lit = Math.max(lit, litOf(n.age));
				}
			}
			const hy = yc - r * 0.05, holeR = trill ? r * 0.36 : r * 0.52;
			glow(x, hx, hy, holeR, lit);
			circle(x, hx, hy, holeR + 3, "rgba(110,66,28,0.86)");
			circle(x, hx, hy + 1.2, holeR + 2, null, "rgba(255,222,160,0.47)", 1.2);
			circle(x, hx, hy, holeR, mix([18, 10, 4], RED, lit), "rgba(40,22,8,0.86)", 1.2);
			if (last && Math.max(lit, sharpLit) > 0 && (trill ? lastCell.col === 7 : lastCell.col === c)) {
				tag = { x: hx, a: Math.max(lit, sharpLit), t: noteName(last.pitch) + "   " + keyText(lastCell.row, lastCell.col, lastCell.sharp) };
			}
			if (!trill && c !== 2 && c !== 6) {  // the small hole that gives the sharp
				const sx = hx + holeR + 12, sy = hy + r * 0.25;
				glow(x, sx, sy, 4, sharpLit);
				circle(x, sx, sy, 5, "rgba(110,66,28,0.86)");
				circle(x, sx, sy, 3.4, mix([18, 10, 4], RED, sharpLit));
			}
			// the three letters for this hole, one per register: high, middle, low
			for (let row = 2; row >= 0; row--) {
				if (trill && row !== 2) continue;
				const active = last && breath > 0 && lastCell.row === row && (trill ? lastCell.col === 7 : lastCell.col === c);
				const yy = ly + (2 - row) * 21, on = active ? Math.max(lit, sharpLit) : 0;
				if (on > 0) {
					rrect(x, hx - 12, yy - 10, hx + 12, yy + 10, 2);
					x.fillStyle = "rgba(122,24,16," + (0.85 * on).toFixed(3) + ")"; x.fill();
					x.strokeStyle = "rgba(196,148,106," + on.toFixed(3) + ")"; x.lineWidth = 1; x.stroke();
				}
				text(x, keyName(row, trill ? 7 : c), hx, yy + 0.5, mix(row === 1 ? PEACH : [125, 103, 86], BRIGHT, on), "400 19px " + FONT, 0.5, true);
			}
		}
		// the note sounding and what plays it, on a small black tag over its hole
		if (tag) {
			x.font = "400 15px " + FONT;
			try { x.letterSpacing = "1px"; } catch (e) {}
			const tw = x.measureText(tag.t.toUpperCase()).width;
			try { x.letterSpacing = "0px"; } catch (e) {}
			const ty = yc - r - 16;
			rrect(x, tag.x - tw / 2 - 9, ty - 11, tag.x + tw / 2 + 9, ty + 11, 2);
			x.fillStyle = "rgba(11,9,9," + (0.9 * tag.a).toFixed(3) + ")"; x.fill();
			x.strokeStyle = "rgba(138,100,70," + tag.a.toFixed(3) + ")"; x.lineWidth = 1; x.stroke();
			text(x, tag.t.toUpperCase(), tag.x, ty + 0.5, "rgba(251,227,198," + tag.a.toFixed(3) + ")", "400 15px " + FONT, 0.5, false, "1px");
		}
		// the registers (on a controller, the trigger for each) and the breath gauge
		const reg = pad() ? ["LT", "—", "RT"] : (S && S.reg) || ["low", "mid", "high"];
		for (let row = 2; row >= 0; row--) {
			const on = last && breath > 0 && lastCell.row === row;
			text(x, String(reg[row]).toUpperCase(), 30, ly + (2 - row) * 21, on ? "rgb(251,227,198)" : "rgb(184,152,122)", "400 14px " + FONT, 0.5, true, "1.5px");
		}
		const g0x = 58, g0y = ly - 9, g1x = 64, g1y = ly + 2 * 21 + 9;
		x.fillStyle = "#050505"; x.fillRect(g0x, g0y, g1x - g0x, g1y - g0y);
		const gh = (g1y - g0y) * breath;
		if (gh > 0.5) {
			const bg = x.createLinearGradient(0, g1y - gh, 0, g1y); bg.addColorStop(0, "rgb(214,60,40)"); bg.addColorStop(1, "rgb(106,19,12)");
			x.fillStyle = bg; x.fillRect(g0x, g1y - gh, g1x - g0x, gh);
		}
		x.strokeStyle = "rgba(138,100,70,0.9)"; x.lineWidth = 1; x.strokeRect(g0x - 0.5, g0y - 0.5, g1x - g0x + 1, g1y - g0y + 1);
	}

	// ------------------------------------------------------------ the sheet music: notes slide to the line
	function drawLanes(x, W, now) {
		const laneH = 30, H = laneH * 3 + 4;
		const t = songTime();
		x.fillStyle = "rgba(0,0,0,0.42)"; x.fillRect(0, 0, W, H);
		x.strokeStyle = "rgba(160,118,84,0.35)"; x.lineWidth = 1; x.strokeRect(0.5, 0.5, W - 1, H - 1);
		for (let r = 1; r < 3; r++) line(x, 0, laneH * r + 0.5, W, laneH * r + 0.5, "rgba(160,118,84,0.16)", 1);
		const hitX = 90;
		const ahead = 3.2 / Math.max(0.5, (S && S.speed) || 1);
		const pps = (W - hitX) / ahead;
		const base = (S && S.base) || 36;
		x.save(); x.beginPath(); x.rect(0, 0, W, H); x.clip();
		const notes = (C && C.notes) || [];
		for (let i = 0; i < notes.length; i++) {
			const [pitch, start, dur] = notes[i];
			const xs = hitX + (start - t) * pps;
			if (xs > W + 10) break;
			const xe = Math.max(xs + 26, hitX + (start + dur - t) * pps);
			if (xe < 0) continue;
			const l = labelFor(pitch, base);
			const lane = l ? 2 - l.row : 1, ly = lane * laneH + 3;
			const st = ST[i] || ".";
			let fill = "rgba(11,9,9,0.9)", edge = "rgba(138,100,70,0.95)", col = "rgb(231,200,166)";
			if (st === "p") { fill = "rgba(76,187,76,0.3)"; edge = "rgb(76,187,76)"; col = "rgb(255,240,220)"; }
			else if (st === "g") { fill = "rgba(217,165,78,0.26)"; edge = "rgb(217,165,78)"; col = "rgb(251,227,198)"; }
			else if (st === "m") { fill = "rgba(200,73,58,0.18)"; edge = "rgb(106,42,32)"; col = "rgb(125,103,86)"; }
			rrect(x, xs, ly, xe, ly + laneH - 6, 2); x.fillStyle = fill; x.fill(); x.strokeStyle = edge; x.lineWidth = 1; x.stroke();
			// what to press: the key (a + for Shift), or on a controller the button (the lane is its trigger)
			const lab = !l ? noteName(pitch) : pad() ? padButton(l.col) + (l.shift ? "+" : "") : l.letter + (l.shift ? "+" : "");
			text(x, lab, xs + 7, ly + (laneH - 6) / 2 + 0.5, col, "400 18px " + FONT, 0, true);
		}
		x.restore();
		// the line to play on: Dear Diary's red
		x.shadowColor = "rgba(184,40,28,0.8)"; x.shadowBlur = 8;
		line(x, hitX, -2, hitX, H + 2, "rgb(184,40,28)", 2.5);
		x.shadowBlur = 0;
		if (pad()) {  // on a controller each lane is a trigger: RT the top, nothing the middle, LT the bottom
			text(x, "RT", 8, laneH * 0.5, "rgb(184,152,122)", "400 14px " + FONT, 0, true);
			text(x, "LT", 8, laneH * 2.5 + 2, "rgb(184,152,122)", "400 14px " + FONT, 0, true);
		}
		$("count").textContent = t < 0 ? String(Math.ceil(-t)) : "";
	}

	// ------------------------------------------------------------ the panel
	const FEED_SHOW = 7, FEED_GONE = 9;
	let K = 1, panelW = 980, guideDirty = true, lastInstrumentAt = -10;
	function fit() {
		K = DD.fit(stage, S ? S.scale : 1, { w: 1000, h: 620 });
		const sw = window.innerWidth / K;
		panelW = Math.min(980, sw * 0.92);
		$("hud").style.width = panelW + "px";
		guideDirty = true;
	}
	window.addEventListener("resize", fit);

	function barClass(v, lo, mid) { return v < lo ? "bad" : v < mid ? "warn" : "good"; }
	function fmtTime(s) { s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }

	function render() {
		if (!S) return;
		const b = document.body.classList;
		for (const a of ["free", "along", "auto"]) b.toggle("act-" + a, S.act === a);
		b.toggle("nokb", !S.keyboard);
		b.toggle("legend", !!S.legend);
		b.toggle("hide", !!S.hidden);
		$("inst").textContent = S.instName || "";
		$("what").textContent = S.what || "";
		$("fame").textContent = S.fame || "";
		$("moodText").textContent = S.moodText || "";
		const mb = $("moodBar");
		mb.className = S.listeners > 0 ? barClass(S.mood, 0.3, 0.55) : "";
		mb.style.width = S.listeners > 0 ? "calc(" + Math.round(S.mood * 100) + "% - 2px)" : "0";
		// "12 septims": the number large, the word as a label
		$("purse").innerHTML = esc(S.septims || "").replace(/(-?\d[\d,.\s]*)/, (m) => "<b>" + m.trim() + "</b>");
		// free play: what the room hears
		if (S.act === "free") {
			const silent = (S.judge || []).every((j) => !j[1]);
			b.toggle("silent", silent);
			$("judge").innerHTML = (S.judge || []).map((j) => '<div class="j"><span class="l">' + esc(j[0]) + '</span><span class="dd-bar"><b class="' + barClass(j[1], 0.35, 0.6) + '" style="width:calc(' + Math.round(j[1] * 100) + '% - 2px)"></b></span></div>').join("");
		}
		$("noise").textContent = S.noise || "";
		$("score").textContent = S.score || "";
		// the keys' help
		$("help").innerHTML = (S.help || []).map((h) => '<span class="h"><span class="dd-key">' + esc(h[0]) + '</span><span class="a">' + esc(h[1]) + "</span></span>").join("") +
			(S.octaveText ? '<span class="dd-chip">' + esc(S.octaveText.replace(/^\((.*)\)$/, "$1")) + "</span>" : "");
		$("hidden").textContent = S.hiddenText || "";
		renderFeed();
		guideDirty = true;
	}

	// what the room says: the newest at the bottom, fading after a while
	let feedKey = "";
	function renderFeed() {
		const now = clock();
		const items = (S && S.feed) || [];
		const shown = items.filter((f) => now - f[2] < FEED_GONE);
		const key = shown.map((f) => f[2] + f[0]).join("|");
		const el = $("feed");
		if (key !== feedKey) {
			feedKey = key;
			el.innerHTML = shown.map((f) => '<div class="f ' + esc(f[1]) + '" data-at="' + f[2] + '">' + esc(f[0]) + "</div>").join("");
		}
		for (const d of el.children) {
			const age = now - parseFloat(d.dataset.at);
			d.style.opacity = age < FEED_SHOW ? 1 : Math.max(0, 1 - (age - FEED_SHOW) / (FEED_GONE - FEED_SHOW));
		}
	}

	// what's sounding: [{pitch, age}]
	function sounding(now) {
		const out = [];
		for (const l of (L && L.lit) || []) { const age = now - l[1]; if (age >= 0 && age < 0.6) out.push({ pitch: l[0], age }); else if (age < 0 && age > -0.2) out.push({ pitch: l[0], age: 0 }); }
		return out;
	}

	function frame() {
		requestAnimationFrame(frame);
		if (!S) return;
		const now = clock();
		const hidden = !!S.hidden;
		// the hidden interface's note, for a moment after Backspace
		$("hidden").classList.toggle("on", hidden && !S.book && now - S.hiddenAt < 3);
		if (hidden) return;
		renderFeed();
		const notes = sounding(now);
		if (notes.length) lastInstrumentAt = now;
		// the instrument: drawn while something on it moves (a string shimmers, breath on the flute), and on a change
		if (S.keyboard && (guideDirty || now - lastInstrumentAt < 1.3)) {
			guideDirty = false;
			const W = panelW - 32, H = S.inst === "flute" ? 170 : 190;
			const x = sizeCanvas($("guide"), W, H);
			if (S.inst === "flute") drawFlute(x, W, H, S.base, notes, now); else drawLute(x, W, H, S.base, notes, now);
		}
		if (S.act === "along") drawLanes(sizeCanvas($("lanes"), panelW - 40, 94), panelW - 40, now);
		if (S.act === "auto") {
			const t = songTime(), len = Math.max(1, S.length || 1);
			$("songBar").style.width = "calc(" + (Math.max(0, Math.min(1, t / len)) * 100).toFixed(2) + "% - 2px)";
			$("songTime").textContent = fmtTime(t) + " / " + fmtTime(len);
		}
	}

	// ------------------------------------------------------------ from the plugin
	DD.on("ssHud", function (json) {
		const n = DD.parse(json);
		if (!n) return;
		const rescale = !S || S.scale !== n.scale;
		S = n;
		if (rescale) fit();
		render();
	});
	DD.on("ssLive", function (json) {
		const n = DD.parse(json);
		if (!n) return;
		L = n;
		Lat = performance.now();
		if (typeof n.st === "string") ST = n.st;
	});
	DD.on("ssChart", function (json) {
		const n = DD.parse(json);
		if (!n) return;
		C = n;
		ST = "";
	});

	DD.corners($("panel"));
	fit();
	if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { guideDirty = true; });
	requestAnimationFrame(frame);
	if (DD.IN_GAME) DD.send("hud", { k: "ready" });
	else if (window.ssMockHud) window.ssMockHud();
})();
