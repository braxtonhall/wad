/* The Wii's fonts: reads .brfnt and .brfna, works out where each letter of a text goes, and stands in for the Wii's own two fonts when they aren't there.
   A font, whichever kind, has
     w, h      the size its letters count as: a text layer's letter size, divided by this, is how far they're stretched
     asc, lf   from the top of a line to the line the letters stand on, and from one line to the next
     base, ch  the same line in a letter's cell, and how tall a cell is
     tone      whether its sheets have one number for each spot, which is both light and opacity
     has(c)    whether it has a letter
     at(c)     {left, width, next, sheet, x, y}: the gap before it, its picture's width, how far to go on, and where the picture is
     sheet(i)  {w, h, data}: a picture full of letters
     version   goes up when a sheet changes, which only stand-ins do */
(() => {
const { view, cstr } = WC;
// Sheets in a .brfna are packed one by one: a length, then a code for each byte, more common ones shorter. The bits come in little-endian words, unlike everything else.
function unpack(d, at, end) {
  const v = view(d), size = d[at + 1] | d[at + 2] << 8 | d[at + 3] << 16, tree = at + 4, bad = new Error('This font is damaged.'); let p = tree + 2 * (d[tree] + 1), word = 0, bits = 0, n = 1; if (d[at] !== 0x28 || size > 1 << 22) throw bad; const out = new Uint8Array(size), top = p;
  for (let i = 0; i < size;) { if (!bits) { if (p + 4 > end) throw bad; word = v.getUint32(p, true); p += 4; bits = 32; } bits--; const bit = word >>> bits & 1, x = d[tree + n], next = (n & ~1) + 2 * (x & 63) + 2 + bit; if (tree + next >= top) throw bad; if (x & 0x80 >> bit) { out[i++] = d[tree + next]; n = 1; } else n = next; }
  return out;
}
const BITS = { 0: 4, 1: 8, 2: 8, 3: 16, 4: 16, 5: 16, 6: 32, 14: 4 };
function parse(d) {
  const kind = d.length > 32 && cstr(d, 0, 4), v = view(d), no = new Error('This isn’t a Wii font.'); if (kind !== 'RFNT' && kind !== 'RFNA') throw no;
  const F = { version: 0 }, codes = new Map(), widths = []; let p = v.getUint16(12), T = null, alter = 0, plain = [0, 0, 0]; const s8 = i => d[i] << 24 >> 24, three = q => [s8(q), d[q + 1], d[q + 2]];
  try {
    for (let i = v.getUint16(14); i-- && p + 8 <= d.length;) {
      const tag = cstr(d, p, 4), z = v.getUint32(p + 4), b = p + 8; if (z < 8 || p + z > d.length) throw no; const u = i => v.getUint16(b + i);
      if (tag === 'FINF') { alter = u(2); plain = three(b + 4); Object.assign(F, { lf: s8(b + 1), h: d[b + 20], w: d[b + 21], asc: d[b + 22] }); }
      else if (tag === 'TGLP') { T = { cw: d[b], size: v.getUint32(b + 4), n: u(8), format: u(10) & 0x7fff, packed: u(10) >> 15, row: u(12), rows: u(14), w: u(16), h: u(18), at: v.getUint32(b + 20) }; Object.assign(F, { ch: d[b + 1], base: s8(b + 2) }); }
      else if (tag === 'CWDH') { const a = u(0), n = u(2) - a + 1; if (b + 8 + 3 * n > p + z + 3) throw no; widths.push([a, n, b + 8]); }
      else if (tag === 'CMAP') {
        const a = u(0), e = u(2), how = u(4), put = (c, g) => { if (g !== 0xffff && !codes.has(c)) codes.set(c, g); };
        if (how === 0) for (let c = a; c <= e; c++) put(c, u(12) + c - a); else if (how === 1) for (let c = a; c <= e; c++) put(c, u(12 + 2 * (c - a))); else for (let j = 0, n = u(12); j < n; j++) put(u(14 + 4 * j), u(16 + 4 * j));
      } p += z;
    }
  } catch { throw no; }
  if (!T || !F.h || !F.w || !T.row || !T.rows || !(T.format in BITS) || !T.w || !T.h || T.w > 1024 || T.h > 1024) throw no; const per = T.row * T.rows, len = T.w * T.h * BITS[T.format] / 8, spots = []; let q = T.at;
  for (let i = 0; i < T.n; i++) { const n = T.packed ? q + 4 <= d.length ? v.getUint32(q) : 1e9 : len; if (T.packed) q += 4; if (q + n > d.length) throw new Error('This font is cut off.'); spots.push([q, n]); q += T.packed ? n : T.size; }
  const find = g => { for (const [a, n, at] of widths) if (g >= a && g < a + n) return three(at + 3 * (g - a)); return plain; };
  return Object.assign(F, { real: true, chars: codes, tone: T.format < 2, has: c => codes.has(c), at(c) { const g = codes.get(c) ?? alter, i = g % per, [left, width, next] = find(g); return { left, width, next, sheet: g / per | 0, x: i % T.row * (T.cw + 1) + 1, y: (i / T.row | 0) * (F.ch + 1) + 1 }; },
    sheet(i) { const [at, n] = spots[i] || spots[0], raw = T.packed ? unpack(d, at, at + n) : d.subarray(at, at + n); if (raw.length < len) throw new Error('This font is damaged.'); return WC.tpl.pixels(raw, T.w, T.h, T.format); } });
}

// ---------- where the letters go ----------
/* As the layout library does it (TextWriterBase, TextBox::GetTextDrawRect). t: {text, font: [letter width, height], space: [between letters, between lines], textOrigin: one of nine places}. w and h: the layer's size.
   A line breaks at any letter that doesn't fit any more, not between words. Returns {letters: [{c, x, y, w, h, ...}], lines}, from the layer's top left corner, downwards. broken: how many lines were broken that way. */
function setText(F, t, w, h) {
  const sx = t.font[0] / F.w, sy = t.font[1] / F.h, high = t.space[1] + sy * F.lf, L = [{ x: 0, list: [] }]; let l = L[0], gap = false, any = false, broken = 0; const next = () => { L.push(l = { x: 0, list: [] }); gap = any = false; };
  for (let i = 0; i < t.text.length; i++) {
    const c = t.text.charCodeAt(i); if (c === 10) { next(); continue; }
    if (c === 9) { const tab = 4 * t.font[0], x = tab > 0 ? tab * (Math.floor(l.x / tab) + 1) : l.x; if (any && x > w) { broken++; next(); i--; continue; } l.x = x; gap = false; any = true; continue; } if (c < 32) { any = true; continue; }
    const g = F.at(c), dx = (gap ? t.space[0] : 0) + g.next * sx; if (any && l.x + dx > w) { broken++; next(); i--; continue; } l.list.push({ c, x: l.x + (gap ? t.space[0] : 0) + g.left * sx, w: g.width * sx, h: F.ch * sy, g }); l.x += dx; l.low = Math.min(l.low || 0, l.x); l.top = Math.max(l.top || 0, l.x); gap = any = true;
  }
  const lo = Math.min(0, ...L.map(l => l.low || 0)), hi = Math.max(0, ...L.map(l => Math.max(l.top || 0, l.x))), n = L.length - 1, a = Math.min(0, high), H = Math.max(0, high, n ? n * high + sy * F.h : 0) - a, side = t.textOrigin % 3, W = hi - lo, all = Math.min(lo + hi, w), x0 = (w - W) * side / 2, y0 = (h - H) * (t.textOrigin / 3 | 0) / 2;
  return { broken, w: W, h: H, lines: L.length, letters: L.flatMap((l, i) => l.list.map(q => ({ ...q, x: q.x + x0 + (all - ((l.top || 0) - (l.low || 0))) * side / 2, y: y0 + i * high + (F.asc - F.base) * sy }))) };
}

// ---------- stand-ins ----------
/* Free fonts, joined and spaced so that their letters are as wide as the Wii's own (docs of the project say how). They're only loaded when a text needs them: from a script, because browsers refuse font files on pages opened from a disk.
   Letters are drawn as small as the Wii's, so that they get as soft when they're enlarged. */
const KINDS = { wbf1: { file: 'banner-sans', family: 'Banner Sans', w: 32, h: 38, asc: 31, lf: 38, base: 30, wide: 29, tight: -.45, more: '"Hiragino Kaku Gothic ProN","Yu Gothic","Noto Sans CJK JP","Noto Sans JP",sans-serif' }, wbf2: { file: 'banner-serif', family: 'Banner Serif', w: 34, h: 37, asc: 29, lf: 37, base: 27, wide: 30, tight: -.6, more: '"Hiragino Mincho ProN","Yu Mincho","Noto Serif CJK JP","Noto Serif JP",serif' } };
const CELL = 48, PAD = 6, SHEET = 1008, PER = SHEET / CELL, own = c => c >= 0xe000 && c < 0xf900, WEST = '‘’‚“”„†‡•…‰‹›–—€™', full = c => (c >= 0x400 && c < 0x500) || (c >= 0x2000 && (c < 0xff61 || c > 0xffdc) && !WEST.includes(String.fromCharCode(c))) || '§±¶×÷'.includes(String.fromCharCode(c)); // full: as wide as a Japanese letter
function standIn(kind) {
  const K = KINDS[kind], F = { ...K, version: 0, standIn: true, tone: true, base: K.base + PAD, ch: CELL, has: wiiHas }, cells = new Map(), sheets = [], font = `${K.h}px "${K.family}",${K.more}`;
  const pen = () => { const g = Object.assign(document.createElement('canvas'), { width: SHEET, height: SHEET }).getContext('2d', { willReadFrequently: true }); g.font = font; g.fontKerning = 'none'; g.fillStyle = g.strokeStyle = '#fff'; g.lineWidth = 2; return g; };
  F.at = c => { let x = cells.get(c); if (x) return x; const n = cells.size, sheet = n / (PER * PER) | 0, i = n % (PER * PER), g = sheets[sheet] ||= pen(), s = String.fromCharCode(c), next = full(c) ? K.wide : g.measureText(s).width + (NUDGE[kind][s] || (c < 0x250 && c > 57 ? K.tight : 0)), X = i % PER * CELL, Y = (i / PER | 0) * CELL, wide = g.measureText(s).width;
    g.save(); g.beginPath(); g.rect(X, Y, CELL, CELL); g.clip(); if (own(c)) g.strokeRect(X + PAD + 4, Y + PAD + 8, K.wide - 8, K.wide - 8); else g.fillText(s, X + PAD + (next - wide) / 2, Y + F.base); g.restore(); F.version++;
    cells.set(c, x = { left: -PAD, width: CELL, next, sheet, x: X, y: Y }); return x; };
  F.sheet = i => { const { data } = sheets[i].getImageData(0, 0, SHEET, SHEET); for (let p = 0; p < data.length; p += 4) data[p] = data[p + 1] = data[p + 2] = data[p + 3]; return { w: SHEET, h: SHEET, data }; }; return F;
}
// Signs whose width the stand-in gets wrong by enough to see, measured on lines of the real thing
const NUDGE = { wbf1: { '!': 5, '"': 2, "'": 2, '(': 2, ')': 2, '*': 5, '+': 2, ',': 2, '-': 2, '.': 3, '/': 1, ':': 5, ';': 4, '<': 3, '=': 2, '>': 3, '?': 4, '[': 2, ']': 2, '¡': 4, '¿': 4, '–': 3, '…': 4 }, wbf2: { '!': 3, "'": 4, '%': 4, '(': 2, ')': 2, '*': 4, '+': 1, ',': 4, '-': 7, '.': 1, '/': 3, ':': 2, ';': 2, '=': 2, '?': 5, '¿': 5, '‘': 6, '’': 6, '“': 5, '”': 5, '…': 3 } };
// The letters in the Wii's own fonts, as far as is known without them: Japan's standard set (JIS X 0208), and those of western Europe
let known = null; function wiiHas(c) {
  if (!known) { known = new Set(); const D = new TextDecoder('euc-jp', { fatal: true }), add = (a, b) => { for (let i = a; i <= b; i++) known.add(i); }; add(32, 126); add(0xa0, 0xff); add(0xe000, 0xe06b); add(0xff61, 0xff9f); for (const x of 'ŒœŠšŸŽž€‚„…†‡‰‹›•–—™\u037e\u0387·΄΅ΆΈΉΊΌΎΏΐΪΫάέήίΰςϊϋόύώͺ￤＂＇ⅰⅱⅲⅳⅴⅵⅶⅷⅸⅹ') known.add(x.charCodeAt(0)); for (let r = 0xa1; r < 0xf5; r++) for (let q = 0xa1; q < 0xff; q++) try { const s = D.decode(Uint8Array.of(r, q)); if (s.length === 1) known.add(s.charCodeAt(0)); } catch {} } return known.has(c);
}
const data = {}, waits = {}; let tell = () => {};
// The scripts with the fonts in them call this
function give(file, base64) { data[file] = Uint8Array.from(atob(base64), c => c.charCodeAt(0)); }
function load(kind) {
  return waits[kind] ||= (async () => { const K = KINDS[kind]; try { if (!data[K.file]) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = `fonts/${K.file}.js`; s.onload = ok; s.onerror = no; document.head.append(s); }); const f = new FontFace(K.family, data[K.file]); await f.load(); document.fonts.add(f); } catch (e) { console.warn('The stand-in font couldn’t be loaded', e); } delete data[K.file]; const F = standIn(kind); stand[kind] = F; tell(); return F; })();
}
const stand = {}, added = {}, read = new WeakMap();
// Which of the Wii's two fonts a name means. The Wii Menu's own names for the same two are in its oldest channels. Anything else gets the plain one.
const kindOf = name => /^(wbf2|RevoIpl_Utrillo)/i.test(name) ? 'wbf2' : 'wbf1', isSystem = name => /^(wbf[12]\.brfna|RevoIpl_)/i.test(name);
/* The font for a name in a layout: from the channel itself, or one that was added, or a stand-in. {font, how: 'channel', 'added' or 'standin', kind, system}. font is null while a stand-in is still loading, or when the channel's own can't be read (error). */
let started = Promise.resolve();
function look(S, name = '') {
  const f = name && S.files.find(f => /\/font\//i.test(f.path) && f.path.replace(/^.*\//, '').toLowerCase() === name.toLowerCase()), kind = kindOf(name), system = isSystem(name), o = { name, kind, system };
  if (f) { if (!read.has(f.data)) { let r; try { r = { font: parse(f.data) }; } catch (e) { r = { error: e.message }; } read.set(f.data, r); } const r = read.get(f.data); if (r.font) return { ...o, font: r.font, how: 'channel' }; o.broken = r.error; }
  return added[kind] && (system || !f) ? { ...o, font: added[kind], how: 'added' } : { ...o, font: stand[kind] || null, how: 'standin' };
}
function fontFor(S, name) { const r = look(S, name); if (!r.font) started.then(() => { if (!added[r.kind]) load(r.kind); }); return r; }
// Which of the Wii's own fonts a layout's texts need and don't have
const missing = S => [...new Set(S.layout.panes.filter(n => n.type === 'txt1' && n.text).map(n => look(S, S.layout.fonts[n.fontIdx])).filter(r => r.how === 'standin' && r.system).map(r => r.kind))];
// The letters of a text that a font doesn't have. The Wii shows another sign for those
const lacking = (F, text) => [...new Set([...text].filter(s => s >= ' ' && (s.length > 1 || !F.has(s.charCodeAt(0)))))];
WC.font = { parse, setText, fontFor, look, missing, lacking, give, load, kindOf, isSystem, wiiHas, added, onchange(fn) { tell = fn; }, change() { tell(); }, wait(p) { started = p; } };
})();
