/* The layout and animation editor. One screen, two modes:
   Layout moves a thing for good: its place in the layout, and every keyframe it has, by the same amount.
   Animation changes it at one moment, by setting a keyframe there. */
(() => {
const A = WC.app, E = WC.edit, { $, el, FPS } = A, sec = f => f / FPS, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
let k = null, mode = 'layout', sel = null, key = null, hide = new Set(), openRows = new Set(), win = [0, 1], undo = [], redo = [], still = false, R = null, P = null, rows = [], keys = [], geo = null, hold = null, also = new Set(), mine = new Set(), auto = null, marks = [], tap = null, lift = null, last = null, curves = new Set(), muted = new Set(), ranges = new Map();
const doc = () => A.doc, scene = () => doc().scenes[k], total = () => scene().startLen + scene().loopLen, node = (n = sel) => scene().layout.panes.find(p => p.name === n), images = () => Object.fromEntries(doc().files[k].filter(f => f.shown).map(f => [f.path, f.shown]));

// What can be changed about a layer. unit: how much of the file's number one shown unit is. times: in Layout mode, change by proportion instead of by adding.
const PROPS = [
  { name: 'Position', kind: 'RLPA', parts: [[0, 'X'], [1, 'Y']], unit: 1 },
  { name: 'Scale', kind: 'RLPA', parts: [[6, 'Width %'], [7, 'Height %']], unit: .01, times: true },
  { name: 'Rotation', kind: 'RLPA', parts: [[5, 'Degrees']], unit: 1 },
  { name: 'Size', kind: 'RLPA', parts: [[8, 'Width'], [9, 'Height']], unit: 1, times: true },
  { name: 'Opacity', kind: 'RLVC', parts: [[16, 'Percent']], unit: 2.55, times: true, max: 255 },
  { name: 'Visible', kind: 'RLVI', parts: [[0, 'Visible']], unit: 1 },
  { name: 'Tilt', kind: 'RLPA', parts: [[3, 'Back'], [4, 'Sideways']], unit: 1, sec: 'More' }];
/* Colours. Flash is added on top: black does nothing, white makes the whole picture white. Tint multiplies: white does nothing.
   Which of the file's numbers do that depends on how the material mixes: Brawl's own flash uses the corner colours, plain pictures have a colour for their dark end. */
const RGB = [0, 1, 2], CORNERS = [0, 4, 8, 12].flatMap(c => RGB.map(i => [c + i, '']));
function coloursOf(n) {
  const m = /^(pic1|txt1|wnd1)$/.test(n.type) && scene().layout.mats[n.mat]; if (!m) return []; const list = m.maps.length || n.type === 'txt1' ? mainColours(m) : m.tev.length ? [] : fillColours(m); return [...list, ...otherColours(n, m, list)];
}
const asColour = p => ({ unit: 1, max: 255, colour: true, sec: 'Colours', ...p }), asPart = p => ({ unit: 2.55, max: 255, times: true, sec: 'Colours', ...p });
// Without a picture, a layer is a box of one colour
const fillColours = m => [asColour({ name: 'Fill', kind: 'RLMC', parts: [[8, ''], [9, ''], [10, '']] }), ...(m.matSrc[0] ? [asColour({ name: 'Tint', kind: 'RLVC', parts: CORNERS })] : []), asPart({ name: 'Fill opacity', kind: 'RLMC', parts: [[11, 'Percent']] })];
// Which of its colours a material looks at, by the numbers animations use for them
function readsOf(m) {
  const out = new Set(), rgb = c => RGB.forEach(i => out.add(c + i)); if (!m.matSrc[0]) rgb(0); if (!m.matSrc[1]) out.add(3); if (!m.tev.length) { rgb(8); out.add(11); if (m.maps.length) { rgb(4); out.add(7); } for (let i = 1; i < m.maps.length; i++) out.add(27 + i); return out; }
  const over = new Set(), fixed = x => { if (x >= 16) out.add(16 + 4 * (x & 3) + (x - 16 >> 2)); else if (x >= 12) rgb(16 + 4 * (x & 3)); }; // over: written by an earlier step, so what the layout says no longer counts
  for (const t of m.tev) { for (const x of [t[4] & 15, t[4] >> 4, t[5] & 15, t[5] >> 4]) if (x >= 2 && x < 8) { const c = 4 * (x >> 1), one = x & 1; if (!over.has(c + one)) { if (one) out.add(c + 3); else rgb(c); } } else if (x === 14) fixed(t[7] >> 3); for (const x of [t[8] & 15, t[8] >> 4, t[9] & 15, t[9] >> 4]) if ((x & 7) >= 1 && (x & 7) < 4) { if (!over.has(4 * (x & 7) + 1)) out.add(4 * (x & 7) + 3); } else if ((x & 7) === 6) fixed(t[11] >> 3); over.add(4 * (t[7] >> 1 & 3)).add(4 * (t[11] >> 1 & 3) + 1); }
  return out;
}
// Whatever else the material mixes in, or the animation changes, that isn't in the list yet
function otherColours(n, m, list) {
  const S = scene(), reads = readsOf(m), have = (kind, i) => list.some(p => p.kind === kind && p.parts.some(q => q[0] === i)), corner = new Set(); for (const t of [S.start, S.loop].flatMap(a => a?.tracks || [])) if (t.kind === 'RLMC' && t.id === 'm:' + m.name) reads.add(t.target); else if (t.kind === 'RLVC' && t.id === 'p:' + n.name) corner.add(t.target);
  const plain = !m.tev.length && m.maps.length, out = []; for (let c = 0; c < 8; c++) { const name = c === 0 ? 'Base colour' : c === 1 && plain ? 'Dark parts' : `Colour ${c}`; if (RGB.some(i => reads.has(4 * c + i)) && !have('RLMC', 4 * c)) out.push(asColour({ name, kind: 'RLMC', parts: RGB.map(i => [4 * c + i, '']) })); if (reads.has(4 * c + 3) && !have('RLMC', 4 * c + 3)) out.push(asPart({ name: c === 1 && plain ? 'Empty parts opacity' : name + ' opacity', kind: 'RLMC', parts: [[4 * c + 3, 'Percent']] })); }
  if (!have('RLVC', 0) && [...corner].some(i => i < 16 && i % 4 < 3)) out.push(asColour({ name: 'Corner colours', kind: 'RLVC', parts: CORNERS })); if (m.matSrc[1] || [...corner].some(i => i < 16 && i % 4 === 3)) out.push(asPart({ name: 'Corner opacity', kind: 'RLVC', parts: CORNER.map((c, i) => [4 * i + 3, c[0].toUpperCase() + c.slice(1)]), wide: true }));
  return out.map(p => ({ ...p, sec: 'Other colours' }));
}
const CORNER = ['top left', 'top right', 'bottom left', 'bottom right'];
function mainColours(m) {
  const corners = m.matSrc[0], add = corners && m.tev.some(t => t[1] === 4 && (t[4] & 15) === 10 && t[4] >> 4 === 12), times = corners && (!m.tev.length || m.tev.some(t => t[1] === 4 && (t[5] & 15) === 10)), dark = !m.tev.length || (m.tev[0][4] === 66 && (m.tev[0][5] & 15) === 8);
  const tev = m.tev[0], base = dark && (!tev || (tev[8] === 33 && (tev[9] & 7) === 4)); return [...(add ? [{ name: 'Flash', kind: 'RLVC', parts: CORNERS }] : dark ? [{ name: 'Flash', kind: 'RLMC', parts: [[4, ''], [5, ''], [6, '']] }] : []), ...(times && !add ? [{ name: 'Tint', kind: 'RLVC', parts: CORNERS }] : []), ...(dark ? [{ name: 'Light parts', kind: 'RLMC', parts: [[8, ''], [9, ''], [10, '']] }] : [])].map(p => ({ ...p, unit: 1, max: 255, colour: true, sec: 'Colours' })).concat(base ? [{ name: 'Picture opacity', kind: 'RLMC', parts: [[11, 'Percent']], unit: 2.55, max: 255, times: true, sec: 'Colours' }] : []);
}
// Where a layer's pictures sit inside it. The second one is a shine or a mask.
function secondOf(n) { const m = n?.type === 'pic1' && scene().layout.mats[n.mat]; if (!m || m.maps.length < 2) return null; const t = m.tev.find(t => t[2] === 1); return !t ? 'Second picture' : (t[9] & 7) === 4 ? 'Mask' : 'Shine'; }
function picturesOf(n) {
  const m = n.type === 'pic1' && scene().layout.mats[n.mat]; if (!m) return []; return m.maps.slice(0, 4).flatMap((_, j) => { const w = nth(n, j), c = 32 * j; return [...(m.srts.length > j ? [{ name: w + ' position', kind: 'RLTS', parts: [[c, 'Right %', -.01], [c + 1, 'Up %', .01]], unit: .01, sec: w }, { name: w + ' repeats', kind: 'RLTS', parts: [[c + 3, 'Across'], [c + 4, 'Down']], unit: 1, times: true, sec: w }, { name: w + ' rotation', kind: 'RLTS', parts: [[c + 2, 'Degrees']], unit: 1, sec: w }] : []), { name: w + ' swaps', label: 'Which picture', kind: 'RLTP', parts: [[c, '']], unit: 1, sec: w }]; });
}
const nth = (n, j) => ['Picture', secondOf(n), 'Third picture', 'Fourth picture'][j];
const propsOf = n => [...PROPS.filter(p => !(p.name === 'Size' && n.type === 'pan1')), ...coloursOf(n), ...picturesOf(n)], ofMat = kind => /^RL(MC|TS|TP)$/.test(kind), tid = (n, kind) => ofMat(kind) ? 'm:' + scene().layout.mats[n.mat].name : 'p:' + n.name;
const groupOf = (t, n) => (n && propsOf(n).find(p => p.kind === t.kind && p.parts.some(([i]) => i === (t.index << 5 | t.target)))?.name) || (t.kind === 'RLPA' ? t.target < 3 ? 'Position' : t.target < 6 ? 'Rotation' : t.target < 8 ? 'Scale' : 'Size' : t.kind === 'RLVC' ? t.target === 16 ? 'Opacity' : 'Corner colours' : { RLVI: 'Visible', RLMC: 'Colours', RLTS: 'Texture movement', RLTP: 'Picture swaps', RLIM: 'Distortion' }[t.kind] || t.kind);
const rest = (n, kind, i) => kind === 'RLPA' ? n.srt[i] : kind === 'RLVI' ? n.flag & 1 : kind === 'RLMC' ? regOf(scene().layout.mats[n.mat], i) : kind === 'RLTP' ? scene().layout.tex[scene().layout.mats[n.mat].maps[i >> 5].tex] : kind === 'RLTS' ? scene().layout.mats[n.mat].srts[i >> 5][i & 31] : i < 16 ? n.vtx[i] : n.alpha;
const regOf = (m, i) => i < 4 ? m.matCol[i] : i < 16 ? m.regs[i - 4] : m.k[i - 16];
// Change a property's resting value in the layout
const settle = (d, n, kind, i, v) => { d.lay = kind === 'RLMC' ? E.setMaterial(d.lay, n.mat, { [i]: v }) : kind === 'RLTP' ? E.setMap(d.lay, n.mat, i >> 5, v) : kind === 'RLTS' ? E.setTexture(d.lay, n.mat, { [i]: v }) : E.setPane(d.lay, n.sec, kind === 'RLPA' ? { srt: { [i]: v } } : kind === 'RLVI' ? { visible: !!v } : i < 16 ? { corners: { [i]: v } } : { alpha: v }); };
const now = (n, kind, i, f = frame()) => WC.layoutValues(scene(), f, !P.playing).get(tid(n, kind))?.[`${kind}${i >> 5}.${i & 31}`] ?? rest(n, kind, i);
// Swapped pictures are names everywhere here, but an animation file keeps a list of names and says which one
const num = (a, kind, v) => { if (kind !== 'RLTP' || v === null) return v; const i = a.files.findIndex(x => x.toLowerCase() === v.toLowerCase()); return i < 0 ? a.files.push(v) - 1 : i; };
const picturesIn = a => new Set(a?.tracks.filter(t => t.kind === 'RLTP').flatMap(t => t.keys.map(q => q[1])) || []);
const steps_ = kind => /^RL(VI|TP)$/.test(kind);
// Does it change over time? A value that's only set, and the same in the intro and the loop, doesn't.
const moves = (S, n, p) => p.parts.some(([i]) => { const T = tracksOf(S, tid(n, p.kind), p.kind, i), v = t => p.kind === 'RLTP' ? (S.start?.tracks.includes(t) ? S.start : S.loop).files[t.keys[0][1]] : t.keys[0][1]; return T.some(t => !E.flat(t)) || (T.length > 1 && v(T[0]) !== v(T[1])); });
const tracksOf = (S, id, kind, i) => [S.start, S.loop].filter(Boolean).map(a => E.track(a, id, kind, i)).filter(Boolean);
function frame() { const f = P.now() * FPS; return P.playing ? f : clamp(Math.round(f), 0, total()); }
const where = f => f < scene().startLen ? ['start', f] : ['loop', f - scene().startLen];
function seek(f) { P.seek(clamp(f, 0, total()) / FPS); }

// ---------- changing things ----------
const motion = f => f.kind === 'layout' || f.kind === 'animation', take = () => ({ list: doc().files[k], data: new Map(doc().files[k].filter(motion).map(f => [f, f.data])), sel });
function rebuild(pictures) { const d = doc(), S = WC.makeScene(d.files[k], k); d.scenes[k] = S; d.checks[k] = WC.checkScene(S); if (pictures) R.setScene(S, images()); else R.S = S; }
function put(s, quiet) { const pictures = s.list !== doc().files[k]; doc().files[k] = s.list; for (const [f, d] of s.data) f.data = d; if (!quiet) sel = s.sel; rebuild(pictures); }
// Run one change. d has the parsed animations (say d.touch('loop') after changing one), the layout's bytes, and the file list.
function step(fn) {
  const S = scene(), touched = new Set(), files = doc().files[k], d = { S, start: S.start, loop: S.loop, lay: S.layoutFile.data, files, touch: a => touched.add(a) }, had = { start: picturesIn(S.start), loop: picturesIn(S.loop) }; fn(d);
  for (const s of touched) { const a = d[s], used = picturesIn(a), gone = i => had[s].has(i) && !used.has(i); if (![...had[s]].some(gone)) continue; const at = a.files.map((_, i) => i).filter(i => !gone(i)); for (const t of a.tracks) if (t.kind === 'RLTP') for (const q of t.keys) q[1] = at.indexOf(q[1]); a.files = at.map(i => a.files[i]); } // pictures the animation no longer asks for
  if (touched.has('start')) S.startFile.data = E.writeAnim(S.startFile.data, d.start); if (touched.has('loop')) S.loopFile.data = E.writeAnim(S.loopFile.data, d.loop);
  S.layoutFile.data = d.lay; doc().files[k] = d.files; rebuild(d.files !== files);
}
// from: a drag's starting point, which every move of the drag starts over from
function edit(fns, from) {
  const back = from || take(); if (from) put(from, true); else { undo.push(back); redo = []; }
  try { for (const fn of [fns].flat()) step(fn); A.clear(); } catch (e) { put(back, true); if (!from) undo.pop(); A.fail(e); refresh(); return false; } refresh(); return true;
}
function travel(a, b) { const s = a.pop(); if (!s) return; b.push(take()); put(s); if (sel && !node()) sel = null; also.clear(); key = null; refresh(); }
function refresh() { tree(); panel(); lengths(); timeline(); buttons(); A.sizes(); P.draw(); }
const segment = (d, s) => { d.touch(s); return d[s]; };
function change(prop, i, to, from) {
  const n = node(); if (!n) return () => {}; const { kind, max } = prop; if (mode === 'animation') mine.add(n.name + '|' + prop.name); if (max) to = clamp(to, 0, max); const f = frame();
  if (mode === 'animation') { const was = from ? from.was[i] : now(n, kind, i, f), [s, x] = where(f); const id = tid(n, kind); return d => { const a = segment(d, s), old = num(a, kind, was); E.setValue(a, id, kind, i, x, num(a, kind, to), old); }; }
  return d => {
    const L = d.S.layout.panes.find(p => p.name === n.name), old = now(L, kind, i, f), times = prop.times && Math.abs(old) > 1e-3, go = v => { v = times ? v * to / old : v + to - old; return max ? clamp(v, 0, max) : v; };
    for (const s of ['start', 'loop']) { const t = d[s] && E.track(d[s], tid(n, kind), kind, i); if (!t) continue; if (steps_(kind) || prop.colour) { if (E.flat(t)) { d.touch(s); const v = num(d[s], kind, to); t.keys = t.keys.map(q => [q[0], v, 0]); } continue; } d.touch(s); t.keys = t.keys.map(([x, v, m]) => [x, go(v), times ? m * to / old : m]); }
    settle(d, L, kind, i, steps_(kind) ? to : go(rest(L, kind, i)));
  };
}
const INTRO = 120; // frames, two seconds
const addIntro = d => { d.files = A.withIntro(k, E.introFor(d.S, INTRO), d.S.loopFile.data); }, dropIntro = d => { d.files = A.withIntro(k, null, E.withoutIntro(d.S)); };

// ---------- effects: they only write ordinary keyframes ----------
const into = (kind, i, list) => ({ enter: true, make: (cur, n) => list(cur(kind, i), n).map(([t, v]) => [kind, i, t, v]) });
const far = () => k === 'banner' ? [650, 480] : [140, 100], wave = (kind, i, size) => ({ make: (cur, L, turns) => { const c = cur(kind, i), o = []; for (let j = 0; j < turns; j++) o.push([kind, i, j * L / turns, c], [kind, i, (j + .5) * L / turns, size(c)]); return [...o, [kind, i, L, c]]; } });
const EFFECTS = {
  'Paint in': { ...into('RLTS', 32, (c, n) => [[0, 1], [n, -1]]), second: 'Mask', how: 'out' },
  'Shine across': { enter: true, out: true, second: 'Shine', how: 'linear', make: (cur, n) => [['RLTS', 32, 0, 1], ['RLTS', 32, n, -1]] },
  'Flash white': { enter: true, out: true, flash: true, len: 12, how: 'linear', make: (cur, n, turns, L) => coloursOf(L).find(p => p.name === 'Flash').parts.flatMap(([i]) => { const { kind } = coloursOf(L).find(p => p.name === 'Flash'), c = cur(kind, i); return [[kind, i, -1, c], [kind, i, 0, 255], [kind, i, n, c]]; }) },
  'Fade in': into('RLVC', 16, (c, n) => [[0, 0], [n, c || 255]]), 'Fade out': { enter: true, out: true, make: (cur, n) => [['RLVC', 16, 0, cur('RLVC', 16)], ['RLVC', 16, n, 0]] },
  'Slide in from the left': into('RLPA', 0, (c, n) => [[0, c - far()[0]], [n, c]]), 'Slide in from the right': into('RLPA', 0, (c, n) => [[0, c + far()[0]], [n, c]]), 'Slide in from the top': into('RLPA', 1, (c, n) => [[0, c + far()[1]], [n, c]]), 'Slide in from the bottom': into('RLPA', 1, (c, n) => [[0, c - far()[1]], [n, c]]),
  'Pop in': { enter: true, make: (cur, n) => [6, 7].flatMap(i => { const c = cur('RLPA', i) || 1; return [['RLPA', i, 0, 0], ['RLPA', i, n * .7, c * 1.12], ['RLPA', i, n, c]]; }) },
  'Bob, over and over': wave('RLPA', 1, c => c + (k === 'banner' ? 8 : 3)), 'Pulse, over and over': { make: (...a) => [...wave('RLPA', 6, c => c * 1.06).make(...a), ...wave('RLPA', 7, c => c * 1.06).make(...a)] },
  'Spin, over and over': { how: 'linear', times: () => 1, make: (cur, L, turns) => [['RLPA', 5, 0, cur('RLPA', 5)], ['RLPA', 5, L, cur('RLPA', 5) + 360 * turns]] } };
// last: the effect that was just added, so that its times can still be changed. span: its first and last frame, counted from the start of the intro.
function effect(name) {
  const n = node(), fx = EFFECTS[name]; if (!n || !fx) return; last = { name, fx, n, fresh: fx.enter && !fx.out && k === 'banner' && !scene().startFile, second: fx.second && !secondOf(n), f: Math.round(frame()), span: null, turns: 0, from: take() };
  undo.push(last.from); redo = []; if (!runEffect(last)) { undo.pop(); last = null; panel(); return; } openRows.add(n.name); if (auto === n.name) auto = null; show_(last.span[0]); P.play();
}
function runEffect(l) {
  const { fx, n, fresh } = l, steps = []; if (l.second) steps.push(giveSecond(n, fx.second)); if (fresh) steps.push(addIntro);
  steps.push(d => {
    const { S } = d, all = S.startLen + S.loopLen; let s = 'loop', at = 0, len = S.loopLen;
    if (l.span) { const [a, b] = l.span; s = S.start && a < S.startLen ? 'start' : 'loop'; const off = s === 'start' ? 0 : S.startLen, end = s === 'start' ? S.startLen - 1 : S.loopLen; at = clamp(a - off, 0, end - 2); len = clamp(b - off, at + 2, end) - at; }
    else if (fx.enter) { [s, at] = fresh ? ['start', 0] : where(Math.min(l.f, all - 1)); if (S.start && !fx.out && s === 'loop') [s, at] = ['start', 0]; const end = s === 'start' ? S.startLen - 1 : S.loopLen; len = Math.min(fx.len || 30, end); at = Math.min(at, end - len); }
    if (!l.turns) l.turns = fx.times ? fx.times() : Math.max(1, Math.round(len / 120)); const off = s === 'start' ? 0 : S.startLen, until = off + at + (fx.enter && !fx.out ? len : 0), cur = (kind, i) => now(n, kind, i, until), by = new Map(); l.span = [off + at, off + at + len]; l.part = s;
    for (const [kind, i, t, v] of fx.make(cur, len, l.turns, n)) { const id = kind + i; if (!by.has(id)) by.set(id, [kind, i, []]); const list = by.get(id)[2], x = at + Math.round(t); if (x >= 0 && (!list.length || x > list[list.length - 1][0])) list.push([x, v]); }
    for (const [kind, i, list] of by.values()) E.ramp(segment(d, s), tid(n, kind), kind, i, list, fx.how);
  });
  return edit(steps, l.from);
}
// The times of the effect that was just added. They go away once anything else is changed.
function effectBox() {
  const l = last; if (!l || undo[undo.length - 1] !== l.from || l.n.name !== sel || mode !== 'animation') return []; const part = !scene().startFile ? 'the end' : l.part === 'start' ? 'the end of the intro' : 'the end of the loop';
  const again = () => { if (P.playing) P.pause(); key = null; runEffect(l); show_(l.span[0]); P.play(); }, field = (text, value, fn, more = {}) => { const x = el('input', { type: 'number', min: 0, step: 'any', value, ...more, onchange: e => { const v = parseFloat(e.target.value); if (!Number.isFinite(v)) return panel(); fn(v); again(); } }); x.setAttribute('aria-label', `${l.name}: ${text.toLowerCase()}`); return el('label', {}, x, el('small', { textContent: text })); };
  return [el('div', { className: 'fxbox' }, el('b', { textContent: l.name }), el('div', { className: 'vals', title: `It can last until ${part}.` }, field('From, s', +sec(l.span[0]).toFixed(2), v => { const len = l.fx.enter ? l.span[1] - l.span[0] : 0, a = Math.round(v * FPS); l.span = [a, len ? a + len : l.span[1]]; }), field('To, s', +sec(l.span[1]).toFixed(2), v => { l.span[1] = Math.round(v * FPS); }), ...(l.fx.enter ? [] : [field('Times', l.turns, v => { l.turns = clamp(Math.round(v), 1, 200); }, { min: 1, step: 1 })])))];
}
function show_(f) { seek(f); fit(f); timeline(); }

// ---------- layers ----------
const texOf = n => { const S = scene(), m = S.layout.mats[n.mat], t = m?.maps[0] && S.layout.tex[m.maps[0].tex]; return t && doc().files[k].find(f => f.kind === 'picture' && f.name.toLowerCase() === t.toLowerCase()); };
const KIND = { pan1: 'Group', pic1: 'Picture', txt1: 'Text', wnd1: 'Window', bnd1: 'Area' };
function tree() {
  const list = [], walk = (n, deep) => { list.push([n, deep]); for (const c of [...n.kids].reverse()) walk(c, deep + 1); }; const S = scene(), at = $('stree').scrollTop; if (S.layout.root) walk(S.layout.root, 0);
  $('stree').replaceChildren(...list.map(([n, deep]) => {
    const f = texOf(n), pic = el('span', { className: 'mini' }); if (f?.shown) { const q = Math.min(1, 56 / Math.max(f.shown.w, f.shown.h)), c = el('canvas', { width: Math.max(1, f.shown.w * q), height: Math.max(1, f.shown.h * q) }), full = f.mini || (f.mini = new Map()); let src = full.get(f.shown); if (!src) { full.clear(); src = el('canvas', { width: f.shown.w, height: f.shown.h }); src.getContext('2d').putImageData(new ImageData(f.shown.data, f.shown.w, f.shown.h), 0, 0); full.set(f.shown, src); } c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); pic.append(c); }
    const b = el('button', { className: 'layer', title: 'Drag it between others to move it, or onto another to group them. Shift-click to pick several. Double-click to rename.', onclick: e => { const again = !e.shiftKey && tap?.layer === n.name && e.timeStamp - tap.t < 450; tap = { layer: n.name, t: e.timeStamp }; select(n.name, e.shiftKey); if (again && $('sname')) { $('sname').focus(); $('sname').select(); } } }, ...(/^(pan1|bnd1)$/.test(n.type) ? [] : [pic]), el('span', { className: 'lname', textContent: n.name }), ...(n.type === 'pic1' ? [] : [el('small', { textContent: KIND[n.type] })])); b.style.paddingLeft = 6 + deep * 14 + 'px'; b.setAttribute('aria-pressed', n.name === sel || also.has(n.name));
    const off = hide.has(n.name), eye = el('button', { className: 'eye' + (off ? ' off' : ''), title: off ? 'Show again' : 'Hide while editing. The channel itself doesn’t change.', textContent: off ? '○' : '●', onclick: () => { if (off) hide.delete(n.name); else hide.add(n.name); tree(); P.draw(); } }); eye.setAttribute('aria-label', `${off ? 'Show' : 'Hide'} ${n.name} while editing`); const li = el('li', {}, b, eye); li.dataset.name = n.name; return li;
  })); $('stree').scrollTop = at;
}
function select(name, more) {
  if (more && sel && name !== sel) { if (also.has(name)) also.delete(name); else also.add(name); } else { also.clear(); if (name !== sel) key = null; sel = name; if (auto) openRows.delete(auto); auto = name && !openRows.has(name) ? name : null; if (name) openRows.add(name); }
  tree(); panel(); timeline(); P.draw(); for (const x of [$('slane'), $('stl').querySelector('.tlayer.on')]) x?.scrollIntoView({ block: 'nearest' }); $('stree').querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' }); }

// ---------- the selected layer ----------
let fields = [], folds = new Set(); // folds: which parts of the panel are open
const hex = v => '#' + v.map(x => clamp(Math.round(x), 0, 255).toString(16).padStart(2, '0')).join('');
function colourBox(p, n, moving, corner) {
  const x = el('input', { type: 'color', title: p.name === 'Flash' ? 'Added on top. Black: nothing. White: the whole picture turns white.' : p.sec === 'Other colours' ? 'One of the colours this layer is mixed from.' : p.name === 'Fill' ? 'The colour of the box.' : p.name === 'Light parts' ? 'What the picture’s white turns into. White: nothing changes. Black: the picture goes dark.' : 'White: nothing changes. Anything else colours the picture.', disabled: mode === 'layout' && moving, onchange: e => { const v = RGB.map(i => parseInt(e.target.value.slice(1 + 2 * i, 3 + 2 * i), 16)), fns = (corner === undefined ? p.parts : p.parts.slice(3 * corner, 3 * corner + 3)).map(([i], j) => change(p, i, v[j % 3])); edit(d => { for (const f of fns) f(d); }); } }); x.setAttribute('aria-label', corner === undefined ? p.name : `${p.name}: ${CORNER[corner]}`); fields.push({ x, p, n, colour: true, corner }); return x;
}
function pictureBox(p, n, moving) {
  const [[i]] = p.parts, off = mode === 'layout' && moving, x = el('select', { disabled: off, onchange: e => edit(change(p, i, e.target.value)) }); x.setAttribute('aria-label', p.name); fields.push({ x, p, i, n, pic: true });
  return el('div', { className: 'which' }, x, ...(off ? [] : [A.pickFile('New picture', async file => { const part = k, name = n.name, f = await A.newPicture(k, file); if (!f || k !== part || sel !== name) return; f.part = k; const set = change(p, i, f.name); edit(d => { d.files = [...d.files, f]; set(d); }); }, { accept: 'image/*', label: `${p.name}: use a new picture`, title: mode === 'layout' ? 'Show another picture here. This one stays in the list of pictures.' : 'Change to a new picture at this moment' })]));
}
function panel() {
  const n = node(), S = scene(), box = $('sprops'); fields = []; if (!n) { box.replaceChildren(el('p', { className: 'note', textContent: mode === 'layout' ? 'Click something in the picture, or pick a layer.' : 'Click something in the picture, or pick a layer. Then move it, and it gets a keyframe at this moment.' })); return; }
  if (also.size) { const why = noGroup(), b = el('button', { className: 'small', textContent: 'Group', onclick: group, disabled: !!why }); box.replaceChildren(el('h3', { textContent: `${also.size + 1} layers` }), el('p', { className: 'note', textContent: why || 'Group them to move and animate them as one.' }), el('div', { className: 'links' }, b)); return; }
  const f = texOf(n), root = n === S.layout.root, list = propsOf(n).map(p => {
    const moving = moves(S, n, p), inputs = p.colour ? [colourBox(p, n, moving)] : p.kind === 'RLTP' ? [pictureBox(p, n, moving)] : p.parts.map(([i, text, unit = p.unit]) => {
      const box = p.kind === 'RLVI', x = el('input', box ? { type: 'checkbox', onchange: e => edit(change(p, i, e.target.checked ? 1 : 0)) } : { type: 'number', step: 'any', onchange: e => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) edit(change(p, i, v * unit)); else sync(); } }); if (box && mode === 'layout' && moving) x.disabled = true;
      x.setAttribute('aria-label', p.parts.length > 1 ? `${p.name}: ${text}` : p.name); fields.push({ x, p, i, n, box, unit }); return box ? x : el('label', {}, x, el('small', { textContent: text }));
    });
    const mark = el('button', { className: 'kf', onclick: () => toggleKey(n.name, p) }); fields.push({ mark, p, n });
    const four = p.colour && p.parts.length > 3 ? [el('div', { className: 'four', title: 'One colour for each corner' }, el('small', { textContent: 'Corners' }), ...[0, 1, 2, 3].map(c => colourBox(p, n, moving, c)))] : [];
    const row = el('div', { className: 'prop' }, ...(mode === 'animation' ? [mark] : []), el('b', { textContent: p.label || (p.kind === 'RLTS') ? p.label || p.name[p.sec.length + 1].toUpperCase() + p.name.slice(p.sec.length + 2) : p.name }), el('div', { className: 'vals' + (p.wide ? ' grid' : '') }, ...inputs), ...(mode === 'layout' && moving ? [el('small', { className: 'moves', textContent: steps_(p.kind) || p.colour ? 'Set by its keyframes' : 'Its keyframes move with it' })] : []), ...four); return { row, sec: p.sec };
  });
  const small = (text, onclick, title = '', disabled = false) => el('button', { className: 'small', textContent: text, onclick, title, disabled }), acts = [];
  if (mode === 'animation') acts.push(el('label', { className: 'field' }, 'Add effect', el('select', { id: 'sfx', onchange: e => { const v = e.target.value; e.target.value = ''; effect(v); } }, el('option', { value: '', textContent: 'Choose…' }), ...Object.keys(EFFECTS).filter(x => (!EFFECTS[x].flash || coloursOf(n).some(p => p.name === 'Flash')) && (!EFFECTS[x].second || (n.type === 'pic1' && (secondOf(n) ? secondOf(n) === EFFECTS[x].second : S.layout.mats[n.mat]?.maps.length === 1)))).map(x => el('option', { textContent: x })))));
  const fold = (name, ...body) => { const d = el('details', { className: 'fold', open: folds.has(name), ontoggle: () => { if (d.open) folds.add(name); else folds.delete(name); } }, el('summary', { textContent: name }), ...body); d.dataset.fold = name; return d; }, rowsOf = s => list.filter(x => x.sec === s).map(x => x.row), extra = mode === 'layout' && !root ? looks(n) : {};
  const parts = ['Colours', 'Picture', secondOf(n) || 'Shine or mask', 'Third picture', 'Fourth picture', 'Other colours', 'More'].map(s => { const L = [...rowsOf(s), ...(extra[s] || [])]; return L.length ? fold(s, ...L) : null; }).filter(Boolean);
  const links = []; if (f) links.push(A.pickFile('Replace picture', x => A.replace(f, x), { accept: 'image/*', label: 'Replace this picture' }));
  if (mode === 'layout' && !root) { const kids = n.parent?.kids || [], i = kids.indexOf(n), move = by => edit(d => { const r = E.movePane(d.lay, n.sec, by); if (r) d.lay = r.data; }); links.push(small('Forward', () => move(1), 'In front of the next layer', i === kids.length - 1), small('Back', () => move(-1), 'Behind the layer before it', i === 0), small('Duplicate', copy, 'A copy just in front of it, with its animation', n.type !== 'pic1'), small('Delete layer', remove)); if (n.type === 'pan1') { const why = noUngroup(n); links.push(small('Ungroup', ungroup, why || 'Take the group away and keep what’s in it', !!why)); } }
  const title = root ? el('h3', { textContent: n.name }) : el('input', { id: 'sname', value: n.name, maxLength: 16, title: 'Rename', autocomplete: 'off', spellcheck: false, onchange: e => rename(e.target.value), onkeydown: e => { if (e.key === 'Enter') e.target.blur(); } }); if (!root) title.setAttribute('aria-label', 'Name');
  const inner = new Set(), dig = p => { inner.add(p.name); p.kids.forEach(dig); }; dig(n); const homes = S.layout.panes.filter(p => p.type === 'pan1' && !inner.has(p.name)), inside = mode === 'layout' && !root && homes.length > 1 ? [el('label', { className: 'field' }, 'Inside', el('select', { id: 'shome', onchange: e => relocate([n.name], e.target.value, 'into') }, ...homes.map(p => el('option', { value: p.name, textContent: p === S.layout.root ? 'Nothing, on its own' : p.name, selected: p === n.parent }))))] : [];
  box.replaceChildren(title, ...(mode === 'animation' ? [el('p', { className: 'note', id: 'skf' })] : []), ...rowsOf(undefined), ...parts, ...inside, ...acts, ...effectBox(), el('div', { className: 'links' }, ...links), el('p', { className: 'note', id: 'snote' })); sync();
}
/* What can be set for good, but not animated */
const pick = (label, list, value, fn) => { const s = el('select', { onchange: e => fn(e.target.value) }, ...list.map(([v, t]) => el('option', { value: v, textContent: t, disabled: v === 'odd' }))); s.value = value; return el('label', { className: 'field' }, label, s); };
const tick = (label, on, fn) => el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: on, onchange: e => fn(e.target.checked) }), label);
const EDGE = [[0, 'Stop at the edge'], [1, 'Repeat'], [2, 'Repeat, mirrored']], SPOTS = ['Top left', 'Top', 'Top right', 'Left', 'Middle', 'Right', 'Bottom left', 'Bottom', 'Bottom right'];
function looks(n) {
  const m = n.type === 'pic1' && scene().layout.mats[n.mat], out = { More: [] }, setFlag = (bit, on) => edit(d => { d.lay = E.setPane(d.lay, n.sec, { flags: { [bit]: on } }); });
  if (m) {
    const b = m.blend, how = !b || b.slice(0, 3).join() === '1,4,5' ? 'over' : b.slice(0, 3).join() === '1,4,1' ? 'add' : 'odd'; out.Colours = [pick('Drawn', [['over', 'Normally'], ['add', 'As light, brightening what’s behind'], ...(how === 'odd' ? [['odd', 'As in the file']] : [])], how, v => edit(d => { d.lay = E.setBlend(d.lay, n.mat, v === 'add'); }))];
    m.maps.slice(0, 4).forEach((x, j) => { const w = nth(n, j), set = (s, t) => edit(d => { for (const f of evenSize(d, S1(n, j), s || t)) d.files = f; d.lay = E.setWrap(d.lay, n.mat, j, s, t); }); out[w] = [el('div', { className: 'pair' }, pick('Past the sides', EDGE, x.s, v => set(+v, x.t)), pick('Past top and bottom', EDGE, x.t, v => set(x.s, +v))), ...(n.uv[j] ? [el('details', {}, el('summary', { textContent: 'Which part of the picture is shown' }), ...CORNER.map((c, q) => el('div', { className: 'prop' }, el('b', { textContent: c[0].toUpperCase() + c.slice(1) }), el('div', { className: 'vals' }, ...[0, 1].map(a => { const i = el('input', { type: 'number', step: 'any', value: +(n.uv[j][2 * q + a] * 100).toFixed(2), onchange: e => { const v = parseFloat(e.target.value); if (!Number.isFinite(v)) return panel(); edit(d => { const sets = n.uv.map(u => [...u]); sets[j][2 * q + a] = v / 100; d.lay = E.setCorners(d.lay, n.sec, sets); }); } }); i.setAttribute('aria-label', `${w}, ${c}: ${a ? 'down' : 'across'} %`); return el('label', {}, i, el('small', { textContent: a ? 'Down %' : 'Across %' })); })))))] : [])]; });
    const two = secondOf(n); if (two) { const f = S1(n, 1); out[two].push(el('div', { className: 'links' }, ...(f ? [A.pickFile(`Replace ${two.toLowerCase()} picture`, x => A.replace(f, x), { accept: 'image/*' })] : []), el('button', { className: 'small', textContent: `Remove ${two === 'Second picture' ? 'it' : two.toLowerCase()}`, onclick: () => edit(dropSecond(n)) }))); }
    else if (m.maps.length === 1) out['Shine or mask'] = [el('p', { className: 'note', textContent: 'A shine is light that moves across the picture. A mask shows only part of it, and can paint it in.' }), el('div', { className: 'links' }, el('button', { className: 'small', textContent: 'Add shine', onclick: () => second('Shine') }), el('button', { className: 'small', textContent: 'Add mask', onclick: () => second('Mask') }))];
    out.More.push(pick('Grows and turns around its', SPOTS.map((t, i) => [i, t.toLowerCase()]), n.origin, v => anchor(n, +v)));
  }
  if (n.type === 'pan1') out.More.push(tick('Opacity fades everything in it', !!(n.flag & 2), on => setFlag(2, on))); out.More.push(tick('Keep its shape on 16:9 TVs', !!(n.flag & 4), on => setFlag(4, on))); return out;
}
const S1 = (n, j) => { const S = scene(), t = S.layout.tex[S.layout.mats[n.mat].maps[j]?.tex]; return t && doc().files[k].find(f => f.kind === 'picture' && f.name.toLowerCase() === t.toLowerCase()); };
// The Wii can only repeat pictures whose sides are 32, 64, 128... long. Gives the new file list when one had to be resized.
function evenSize(d, f, repeats) {
  const pow = x => 2 ** clamp(Math.round(Math.log2(x)), 2, 10); if (!repeats || !f?.shown) return []; const { w, h } = f.shown, W = pow(w), H = pow(h); if (W === w && H === h) return [];
  const c = el('canvas', { width: w, height: h }), g = el('canvas', { width: W, height: H }).getContext('2d'); c.getContext('2d').putImageData(new ImageData(f.shown.data, w, h), 0, 0); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, W, H); const fmt = WC.tpl.writable.includes(f.shown.f) ? f.shown.f : 5, data = WC.tpl.encode({ w: W, h: H, data: g.getImageData(0, 0, W, H).data }, fmt, f.data);
  const shown = WC.tpl.decode(data), x = { ...f, data, shown, img: undefined, mini: undefined, was: f.was && { ...f.was, w: W, h: H } }; return [d.files.map(y => y === f ? x : y)];
}
// The spot a layer grows and turns around. The layer itself stays where it is.
function anchor(n, to_) {
  const b = R.placed.get(n.sec), w = now(n, 'RLPA', 8), h = now(n, 'RLPA', 9), at = o => [w * (o % 3) / 2, -h * (o / 3 | 0) / 2], [x0, y0] = at(n.origin), [x1, y1] = at(to_), q = b && back(b.parent, ...to(b.m, x1 - x0, y1 - y0)); edit(d => { if (q) remap(d, n.name, [[0, 1, q[0] - now(n, 'RLPA', 0)], [1, 1, q[1] - now(n, 'RLPA', 1)]]); d.lay = E.setPane(d.lay, n.sec, { origin: to_ }); });
}
/* Ready-made second pictures. The shine is a soft slanted band. The mask is white on the left and black on the right, with the edge between them like brush strokes. */
function readyMade(kind) {
  const w = 64, h = kind === 'Shine' ? 64 : 32, o = new Uint8ClampedArray(4 * w * h); let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let y = 0; y < h; y++) { let v = 1, x0 = w * (.2 + .16 * rnd()), fall = 1 / (w * (.35 + .25 * rnd())); for (let x = 0; x < w; x++) { if (kind === 'Shine') { const u = Math.abs((x + (y - h / 2) * .35 - w / 2) / (w * .24)); v = u < 1 ? (1 - u * u) ** 2 : 0; } else if (x > x0) v = Math.max(0, v - fall * (rnd() < .3 ? 2.6 : rnd() < .5 ? .2 : 1)); if (x > w - 3 && kind === 'Mask') v = 0; const p = 4 * (y * w + x); o[p] = o[p + 1] = o[p + 2] = 255 * v; o[p + 3] = 255; } } return WC.tpl.encode({ w, h, data: o }, 1);
}
// Steps for edit(). A shine starts out of sight and a mask starts fully open, so nothing changes until it's moved.
const giveSecond = (n, kind) => d => {
  const name = kind === 'Shine' ? 'shine.tpl' : 'brush.tpl', dir = (d.files.find(f => f.kind === 'picture')?.path || '/arc/timg/x').replace(/[^/]*$/, ''); if (!d.files.some(f => f.name.toLowerCase() === name)) d.files = [...d.files, { ...A.entry(dir + name, readyMade(kind)), orig: null, was: null, format: 1, fit: 'own', part: k }];
  d.lay = E.addSecond(d.lay, d.S.layout.panes.find(p => p.name === n.name).sec, name, kind, [-1, 0, 0, 1, 1], kind === 'Mask' ? [0, 1] : [0, 0]);
};
function second(kind) { const n = node(); folds.add(kind); edit(giveSecond(n, kind)); }
const dropSecond = n => d => { const id = tid(n, 'RLTS'); d.lay = E.removeSecond(d.lay, n.sec); for (const s of ['start', 'loop']) if (d[s]?.tracks.some(t => t.id === id && /^RLT[SP]$/.test(t.kind) && t.index === 1)) { d.touch(s); d[s].tracks = d[s].tracks.filter(t => !(t.id === id && /^RLT[SP]$/.test(t.kind) && t.index === 1)); } };
function copy() {
  const n = node(), m = scene().layout.mats[n.mat].name; let name; edit(d => { const r = E.duplicate(d.lay, n.sec); d.lay = r.data; name = r.name; for (const s of ['start', 'loop']) { const more = (d[s]?.tracks || []).filter(t => t.id === 'p:' + n.name || t.id === 'm:' + m).map(t => ({ ...structuredClone(t), id: t.id[0] + ':' + name })); if (more.length) { d.touch(s); d[s].tracks.push(...more); } } }); if (name) select(name);
}
function sync() {
  if (!fields.length) return; const S = scene(), f = frame(), [s, x] = where(f), V = WC.layoutValues(S, f, !P.playing);
  for (const { x: input, mark, p, i, n, box, colour, corner, unit, pic } of fields) {
    if (pic) { const v = String(now(n, p.kind, i, f)), L = doc().files[k].filter(q => q.kind === 'picture').map(q => q.name), at = L.find(q => q.toLowerCase() === v.toLowerCase()), all = at ? L : [v, ...L]; if (input.length !== all.length) input.replaceChildren(...all.map(q => el('option', { value: q, textContent: q.replace(/\.tpl$/i, ''), disabled: q === v && !at }))); input.value = at || v; continue; }
    if (colour) { if (document.activeElement !== input) input.value = hex(p.parts.slice(3 * (corner || 0), 3 * (corner || 0) + 3).map(([i]) => now(n, p.kind, i, f))); continue; }
    if (mark) { const on = hasKey(n.name, p, f); mark.classList.toggle('on', !!on); mark.setAttribute('aria-label', on ? `Remove the ${p.name.toLowerCase()} keyframe here` : `Add a ${p.name.toLowerCase()} keyframe here`); mark.title = on ? 'Remove this keyframe' : 'Add a keyframe here'; continue; }
    const v = V.get(tid(n, p.kind))?.[`${p.kind}${i >> 5}.${i & 31}`] ?? rest(n, p.kind, i); if (box) input.checked = !!v; else if (document.activeElement !== input) input.value = +(v / unit).toFixed(p.unit === 2.55 ? 0 : p.kind === 'RLTS' ? 2 : 1) + 0;
  }
  if ($('skf')) $('skf').textContent = `◇ adds a keyframe at ${A.fmt(sec(f))}. ◆ removes it.`;
  const note = $('snote'); if (note) note.textContent = !R.placed.has(node()?.sec) && !hide.has(sel) ? 'It isn’t showing at this moment.' : '';
}
// ---------- keyframes, by hand ----------
const hasKey = (name, p, f) => { const [s, x] = where(f), a = scene()[s], n = node(name); return !!a && !!n && p.parts.some(([i]) => { const t = E.track(a, tid(n, p.kind), p.kind, i); return t && E.points(t).some(E.sameFrame(x)); }); };
// Give properties a keyframe at a frame, with the value they already have there
function addKeys(name, props, f) {
  const n = node(name), [s, x] = where(f), vals = props.map(p => p.parts.map(([i]) => now(n, p.kind, i, f))); for (const p of props) mine.add(name + '|' + p.name); key = { id: [name, props.length > 1 ? '' : props[0].name, s, x].join('|') };
  edit(d => { const a = segment(d, s); props.forEach((p, q) => p.parts.forEach(([i], j) => { const id = tid(n, p.kind), t = E.track(a, id, p.kind, i); if (t?.hermite) E.addPoint(t, x); else E.setValue(a, id, p.kind, i, x, num(a, p.kind, vals[q][j])); })); });
}
function toggleKey(name, p) {
  const f = frame(), [s, x] = where(f); if (!hasKey(name, p, f)) return addKeys(name, [p], f); key = null; mine.add(name + '|' + p.name); const id = tid(node(name), p.kind);
  edit(d => { const a = segment(d, s); for (const [i] of p.parts) { const t = E.track(a, id, p.kind, i); if (t) E.removePoint(a, t, x); } });
}
// Stop animating a property. It stays the way it looks right now.
function dropLane(name, p) {
  const f = frame(), n = node(name), vals = p.parts.map(([i]) => now(n, p.kind, i, f)), id = tid(n, p.kind); key = null; mine.delete(name + '|' + p.name);
  edit(d => { for (const s of ['start', 'loop']) { const gone = d[s]?.tracks.filter(t => t.id === id && groupOf(t, n) === p.name) || []; if (gone.length) { d.touch(s); d[s].tracks = d[s].tracks.filter(t => !gone.includes(t)); } } p.parts.forEach(([i], j) => settle(d, n, p.kind, i, vals[j])); });
}

// ---------- groups ----------
const picked = () => [sel, ...also].map(x => node(x)).filter(Boolean);
function noGroup() { const L = picked(); return L.some(n => !n.parent) ? 'The outermost layer can’t go in a group.' : L.some(n => n.parent !== L[0].parent) ? 'These sit in different groups. Pick layers that are side by side in the list.' : ''; }
// Move a layer's place and all its place keyframes: x becomes x * times + plus. The same for its scale.
function remap(d, name, by) {
  const L = WC.parseLayout(d.lay).panes.find(p => p.name === name), srt = {}; for (const [i, times, plus] of by) { srt[i] = L.srt[i] * times + plus; for (const s of ['start', 'loop']) { const t = d[s] && E.track(d[s], 'p:' + name, 'RLPA', i); if (t) { d.touch(s); t.keys = t.keys.map(([f, v, m]) => [f, v * times + plus, m * times]); } } } d.lay = E.setPane(d.lay, L.sec, { srt });
}
// An empty one to drag things into, or around everything that's picked
function newGroup() { if (also.size && !noGroup()) return group(); let made; edit(d => { const g = E.groupPanes(d.lay, [], { x: 0, y: 0, w: 100, h: 100 }); d.lay = g.data; made = g.name; }); if (made) { also.clear(); select(made); $('sname')?.focus(); $('sname')?.select(); } }
// Dropping a layer on one that isn't in a group makes a group of the two
function groupWith(names, target) {
  const n = undo.length; relocate(names, target, 'front'); if (undo.length === n) return; sel = target; also = new Set(names); group(); if (undo.length > n + 1) undo.length = n + 1; // one step to undo
}
function group() {
  const L = picked(); if (L.length < 2 || noGroup()) return; const at = L.flatMap(n => { const b = R.placed.get(n.sec); return b ? corners(b).map(c => back(b.parent, ...c)).filter(Boolean) : [[n.srt[0], n.srt[1]]]; }), xs = at.map(p => p[0]), ys = at.map(p => p[1]), l = Math.min(...xs), r = Math.max(...xs), b = Math.min(...ys), t = Math.max(...ys), x = Math.round((l + r) / 2), y = Math.round((b + t) / 2); let made;
  edit(d => { for (const n of L) remap(d, n.name, [[0, 1, -x], [1, 1, -y]]); const g = E.groupPanes(d.lay, L.map(n => n.sec), { x, y, w: Math.max(1, r - l), h: Math.max(1, t - b) }); d.lay = g.data; made = g.name; }); if (made) select(made);
}
// Put layers somewhere else in the list. They stay where they are on the screen: their place and size are worked out again for the new group.
function relocate(names, target, how) {
  const S = scene(), T = node(target), L = names.map(x => node(x)).filter(n => n && n.parent && n !== T), within = (n, g) => { for (let p = n; p; p = p.parent) if (p === g) return true; return false; }; if (!T || (how !== 'into' && !T.parent)) return;
  const list = L.filter(n => !within(T, n) && !L.some(o => o !== n && within(n, o))).sort((a, b) => how === 'front' ? b.sec - a.sec : a.sec - b.sec), home = how === 'into' ? T : T.parent, H = R.placed.get(home.sec)?.m; if (!list.length) return;
  const by = new Map(list.map(n => { const P0 = R.placed.get(n.sec)?.parent; if (!P0 || !H || n.parent === home) return [n.name, null]; const o = back(H, P0[3], P0[7]), u = back(H, P0[3] + P0[0], P0[7] + P0[4]), v = back(H, P0[3] + P0[1], P0[7] + P0[5]); if (!o || !u || !v) return [n.name, null];
    const a = u[0] - o[0], c = u[1] - o[1], b = v[0] - o[0], e = v[1] - o[1], w = Math.hypot(a, c), turn = Math.atan2(c, a) * 180 / Math.PI, h = (a * e - b * c) / (w || 1), x = now(n, 'RLPA', 0), y = now(n, 'RLPA', 1), straight = Math.abs(turn) < 1e-3; // turned groups: right at this moment, and its movement keeps its own direction
    return [n.name, [...(straight ? [[0, a, o[0]], [1, e, o[1]]] : [[0, 1, a * x + b * y + o[0] - x], [1, 1, c * x + e * y + o[1] - y]]), ...(straight ? [] : [[5, 1, turn]]), [6, w, 0], [7, h, 0]].filter(([, t, p]) => Math.abs(t - 1) > 1e-6 || Math.abs(p) > 1e-6)]; }));
  edit(d => { for (const n of list) { const f = by.get(n.name); if (f?.length) remap(d, n.name, f); const L = WC.parseLayout(d.lay), at = x => L.panes.find(p => p.name === x).sec, r = E.placePane(d.lay, at(n.name), at(target), how); if (r) d.lay = r; } });
}
function rename(to) {
  const n = node(), old = n.name; to = to.replace(/[^\x20-\x7e]/g, '').trim().slice(0, 16); if (!to || to === old) return panel(); if (scene().layout.panes.some(p => p.name === to)) { panel(); return A.fail(new Error(`There’s already a layer called ${to}.`)); }
  sel = to; key = null; for (const s of [openRows, hide, also]) if (s.delete(old)) s.add(to); if (auto === old) auto = to; for (const s of [mine, curves, muted]) for (const m of [...s]) if (m.startsWith(old + '|')) s.add(to + m.slice(old.length));
  edit(d => { d.lay = E.renamePane(d.lay, n.sec, to); for (const s of ['start', 'loop']) for (const t of d[s]?.tracks || []) if (t.id === 'p:' + old) { d.touch(s); t.id = 'p:' + to; } });
}
function noUngroup(n) {
  const S = scene(), flat = tracksAll(S, n.name).every(E.flat); return !n.kids.length ? 'There’s nothing in it' : S.layout.groups.some(g => g.panes.includes(n.name)) ? 'The Wii uses this group to pick a language' : !flat ? 'It has its own animation, which would be lost. Remove that first.' : now(n, 'RLPA', 5) % 360 || now(n, 'RLPA', 3) || now(n, 'RLPA', 4) || n.flag & 4 || !now(n, 'RLVI', 0) || (n.flag & 2 && now(n, 'RLVC', 16) < 255) ? 'It’s turned, hidden or see-through, so taking it away would change how things look' : '';
}
const tracksAll = (S, name) => [S.start, S.loop].filter(Boolean).flatMap(a => a.tracks.filter(t => t.id === 'p:' + name));
function ungroup() {
  const n = node(); if (!n || noUngroup(n)) return; const [x, y, w, h] = [0, 1, 6, 7].map(i => now(n, 'RLPA', i)), kids = n.kids.map(c => c.name);
  edit(d => { for (const c of kids) remap(d, c, [[0, w, x], [1, h, y], [6, w, 0], [7, h, 0]]); d.lay = E.ungroup(d.lay, n.sec); for (const s of ['start', 'loop']) if (d[s]?.tracks.some(t => t.id === 'p:' + n.name)) { d.touch(s); d[s].tracks = d[s].tracks.filter(t => t.id !== 'p:' + n.name); } sel = null; }); select(kids[kids.length - 1]);
}
function remove() {
  const n = node(); if (!n || n === scene().layout.root) return; sel = null; key = null;
  edit(d => { const r = E.removePane(d.lay, n.sec), gone = new Set(r.names.map(x => 'p:' + x)); d.lay = r.data; for (const s of ['start', 'loop']) if (d[s]?.tracks.some(t => gone.has(t.id))) { d.touch(s); d[s].tracks = d[s].tracks.filter(t => !gone.has(t.id)); } });
}
// f: a picture that's already a file here
function place(f) {
  const [w, h] = k === 'banner' ? [400, 300] : [110, 80], z = Math.min(1, w / f.shown.w, h / f.shown.h); let name;
  edit(d => { if (!d.files.includes(f)) d.files = [...d.files, f]; const r = E.addPicture(d.lay, f.name, Math.round(f.shown.w * z), Math.round(f.shown.h * z)); d.lay = r.data; name = r.name; }); if (name) select(name);
}
async function addFile(file) { const part = k, f = await A.newPicture(k, file); if (f && k === part) { f.part = k; place(f); } }

// ---------- the picture, and dragging things in it ----------
function size() {
  const box = $('sstage'), W = box.clientWidth, H = box.clientHeight; if (!W || !H) return; const wide = $('studio').classList.contains('wide'), ratio = k === 'banner' ? wide ? 16 / 9 : 4 / 3 : wide ? 534 / 292 : 516 / 390, pad = 26, w = Math.min(W - 2 * pad, (H - 2 * pad) * ratio), h = w / ratio, fr = $('sframe'), dpr = devicePixelRatio || 1;
  Object.assign(fr.style, { width: w + 'px', height: h + 'px', left: (W - w) / 2 + 'px', top: (H - h) / 2 + 'px' }); const c = $('scanvas'), o = $('sover'), cw = Math.round(w * dpr), ch = Math.round(h * dpr); if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; } if (o.width !== Math.round(W * dpr) || o.height !== Math.round(H * dpr)) { o.width = Math.round(W * dpr); o.height = Math.round(H * dpr); }
  const v = A.viewOf(k); geo = { dpr, px: (x, y) => [(W - w) / 2 + (x / v.w + .5) * w, (H - h) / 2 + (.5 - y / v.h) * h], units: (X, Y) => [((X - (W - w) / 2) / w - .5) * v.w, (.5 - (Y - (H - h) / 2) / h) * v.h] };
}
const to = (m, x, y) => [m[0] * x + m[1] * y + m[3], m[4] * x + m[5] * y + m[7]], corners = b => [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y - b.h], [b.x, b.y - b.h]].map(p => to(b.m, ...p));
const back = (m, x, y) => { const D = m[0] * m[5] - m[1] * m[4]; if (Math.abs(D) < 1e-9) return null; x -= m[3]; y -= m[7]; return [(m[5] * x - m[1] * y) / D, (m[0] * y - m[4] * x) / D]; };
function handles() {
  const n = node(), b = n && R.placed.get(n.sec); if (!b) return null; const C = corners(b).map(p => geo.px(...p)), O = geo.px(b.m[3], b.m[7]), mid = [(C[0][0] + C[1][0]) / 2, (C[0][1] + C[1][1]) / 2], low = [(C[2][0] + C[3][0]) / 2, (C[2][1] + C[3][1]) / 2], l = Math.hypot(mid[0] - low[0], mid[1] - low[1]) || 1; return { b, C, O, spin: [mid[0] + (mid[0] - low[0]) / l * 22, mid[1] + (mid[1] - low[1]) / l * 22 - (l === 1 ? 22 : 0)], mid };
}
function overlay() {
  const o = $('sover'), g = o.getContext('2d'); g.setTransform(geo.dpr, 0, 0, geo.dpr, 0, 0); g.clearRect(0, 0, o.width, o.height); if (P.playing) return; const H = handles(); if (!H) return; const line = (pts, shut) => { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); if (shut) g.closePath(); g.stroke(); };
  for (const [c, w] of [['#000a', 4], ['#34beed', 2]]) { g.strokeStyle = c; g.lineWidth = w; line(H.C, true); line([H.mid, H.spin]); line([[H.O[0] - 6, H.O[1]], [H.O[0] + 6, H.O[1]]]); line([[H.O[0], H.O[1] - 6], [H.O[0], H.O[1] + 6]]); }
  g.fillStyle = '#fff'; g.strokeStyle = '#ff4800'; g.lineWidth = 2; for (const [x, y] of H.C) { g.beginPath(); g.rect(x - 5, y - 5, 10, 10); g.fill(); g.stroke(); } g.beginPath(); g.arc(...H.spin, 6, 0, 7); g.fill(); g.stroke();
}
// Everything under a spot, front to back. See-through parts of pictures don't count.
function under(x, y) {
  const S = scene(), hit = []; for (const b of [...R.placed.values()].reverse()) {
    const q = b.n.type !== 'pan1' && b.n.type !== 'bnd1' && b.a > 0 && b.w && b.h && back(b.m, x, y); if (!q) continue; const u = (q[0] - b.x) / b.w, v = (b.y - q[1]) / b.h; if (u < 0 || u > 1 || v < 0 || v > 1) continue;
    const m = S.layout.mats[b.n.mat], moves = m && R.V.get('m:' + m.name) || {}; if (m && !m.tev.length && (moves['RLMC0.11'] ?? m.regs[7]) <= 0) continue; const uv = b.n.uv?.[0], img = b.n.type === 'pic1' && uv && texOf(b.n)?.shown;
    if (img && m.maps.length === 1 && !Object.keys(moves).some(x => x.startsWith('RLTS'))) { const mix = o => (uv[o] * (1 - u) + uv[o + 2] * u) * (1 - v) + (uv[o + 4] * (1 - u) + uv[o + 6] * u) * v, X = clamp(mix(0) * img.w | 0, 0, img.w - 1), Y = clamp(mix(1) * img.h | 0, 0, img.h - 1); if (img.data[4 * (Y * img.w + X) + 3] < 16) continue; } hit.push(b.n.name);
  } return hit;
}
const inside = (b, x, y) => { const q = b && back(b.m, x, y); return q && q[0] >= b.x && q[0] <= b.x + b.w && q[1] <= b.y && q[1] >= b.y - b.h; }, prop = n => PROPS.find(p => p.name === n);
function dragStart(e) {
  if (e.button) return; if (P.playing) { P.pause(); P.draw(); } const r = $('sover').getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top, H = handles(), near = p => Math.hypot(p[0] - X, p[1] - Y) < 12, u = geo.units(X, Y); let how = 'move', fresh = false; $('sover').focus({ preventScroll: true });
  if (H && near(H.spin)) how = 'spin'; else if (H && H.C.some(p => near(p) && Math.hypot(p[0] - H.O[0], p[1] - H.O[1]) > 6)) how = 'scale'; else if (!H || !inside(H.b, ...u)) { const v = A.viewOf(k), top = Math.abs(u[0]) <= v.w / 2 && Math.abs(u[1]) <= v.h / 2 && under(...u)[0]; if (!top) { select(null); return; } select(top); fresh = true; }
  const n = node(), b = R.placed.get(n.sec); if (!b) return; $('sover').setPointerCapture(e.pointerId); hold = { how, fresh, X, Y, u, b, n, from: take(), was: { 0: now(n, 'RLPA', 0), 1: now(n, 'RLPA', 1), 5: now(n, 'RLPA', 5), 6: now(n, 'RLPA', 6), 7: now(n, 'RLPA', 7) }, moved: false };
}
function dragMove(e) {
  const h = hold; if (!h?.how) return; const r = $('sover').getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top; if (!h.moved) { if (Math.hypot(X - h.X, Y - h.Y) < 4) return; h.moved = true; undo.push(h.from); redo = []; }
  const [x, y] = geo.units(X, Y), O = [h.b.m[3], h.b.m[7]], w = h.was, go = (name, pairs) => { put(h.from, true); const from = { was: w }; edit(pairs.map(([i, v]) => d => change(prop(name), i, v, from)(d)), h.from); };
  if (h.how === 'move') { let dx = x - h.u[0], dy = y - h.u[1]; if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; } const p = h.b.parent, a = back(p, dx + p[3], dy + p[7]); if (a) go('Position', [[0, Math.round((w[0] + a[0]) * 10) / 10], [1, Math.round((w[1] + a[1]) * 10) / 10]]); }
  if (h.how === 'spin') { let d = (Math.atan2(y - O[1], x - O[0]) - Math.atan2(h.u[1] - O[1], h.u[0] - O[0])) * 180 / Math.PI; d = ((d + 540) % 360) - 180; let v = w[5] + d; v = e.shiftKey ? Math.round(v / 15) * 15 : Math.round(v * 10) / 10; go('Rotation', [[5, v]]); }
  if (h.how === 'scale') { const a = back(h.b.m, ...h.u), q = back(h.b.m, x, y); if (!a || !q) return; const both = Math.hypot(x - O[0], y - O[1]) / Math.max(1e-6, Math.hypot(h.u[0] - O[0], h.u[1] - O[1])), z = i => Math.max(.01, e.shiftKey ? Math.abs(a[i]) > 1e-3 ? q[i] / a[i] : 1 : both); go('Scale', [[6, w[6] * z(0)], [7, w[7] * z(1)]]); }
}
function dragEnd(e) { if (e.type === 'pointerup') dragMove(e); const h = hold; hold = null; if (!h?.how) return; if (!h.moved && !h.fresh) { const L = under(...h.u), i = L.indexOf(sel); if (L.length) select(L[(i + 1) % L.length]); } else sync(); } // clicking again picks what's behind
function nudge(e) {
  const d = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [1, 1], ArrowDown: [1, -1] }[e.key], n = node(); if (!d || !n || P.playing) return; e.preventDefault(); e.stopPropagation(); edit(change(prop('Position'), d[0], now(n, 'RLPA', d[0]) + d[1] * (e.shiftKey ? 10 : 1)));
}

// ---------- the timeline ----------
function lengths() {
  const S = scene(), len = (name, s, v) => { const x = el('input', { type: 'number', min: .1, max: 300, step: 'any', value: +sec(v).toFixed(2), onchange: e => { const n = clamp(Math.round(parseFloat(e.target.value) * FPS) || v, 6, 18000); edit(d => E.setLength(segment(d, s), n)); fit(frame()); timeline(); } }); return el('label', { className: 'len' }, name, x, 's'); };
  const bad = E.jumps(S), names = [...new Set(bad.map(t => t.id.slice(2)))]; $('slens').replaceChildren(...(S.startFile ? [len('Intro', 'start', S.startLen)] : []), len(S.startFile ? 'Loop' : S.loops ? 'Loop' : 'Length', 'loop', S.loopLen), ...(k === 'banner' && S.loopFile ? [el('button', { className: 'small', textContent: S.startFile ? 'Remove intro' : 'Add intro', title: S.startFile ? 'Keep only the loop' : 'A part that plays once, before the loop', onclick: () => { key = null; edit(S.startFile ? dropIntro : addIntro); show_(0); } })] : []));
  $('sjump').hidden = !names.length; $('sjump').replaceChildren(`${names.join(', ')} jump${names.length > 1 ? '' : 's'} when the loop starts over.`, el('button', { className: 'small', textContent: 'Match ends', title: 'Bring them back to where the loop starts', onclick: () => edit(d => { segment(d, 'loop'); for (const t of E.jumps(d.S)) E.matchEnds(d.S, t); }) }));
}
const sig = t => [t.id, t.kind, t.index, t.target].join();
function gather() {
  const S = scene(), segs = [['start', S.start, 0], ['loop', S.loop, S.startLen]].filter(x => x[1]), left = new Set(segs.flatMap(([s, a]) => a.tracks.map(sig))), out = [];
  const add = (name, ids) => {
    const groups = new Map(); for (const [s, a, off] of segs) for (const t of a.tracks) if (ids.includes(t.id) && left.has(sig(t))) { const g = groupOf(t, node(name)); if (!groups.has(g)) groups.set(g, []); groups.get(g).push({ s, t, off }); }
    for (const g of groups.values()) for (const x of g) left.delete(sig(x.t)); const G = [...groups].filter(([g, l]) => still || name === sel || mine.has(name + '|' + g) || l.some(x => !E.flat(x.t))); if (G.length || name === sel) out.push({ name, groups: G });
  };
  for (const n of [...S.layout.panes].reverse()) add(n.name, ['p:' + n.name, ...(S.layout.mats[n.mat] ? ['m:' + S.layout.mats[n.mat].name] : [])]);
  const more = [...left].map(x => x.split(',')[0]); if (more.length) add('Other', more); for (const r of out) { const order = node(r.name) ? propsOf(node(r.name)).map(p => p.name) : [], at = g => { const i = order.indexOf(g[0]); return i < 0 ? 99 : i; }; r.groups.sort((a, b) => at(a) - at(b)); } return out;
}
// One row's keyframes: every track in it that has a point on a frame, together
function keysOf(row, label, list) { const m = new Map(); for (const { s, t, off } of list) for (const p of E.points(t)) { const f = Math.round(p.f); if (f < 0 || f > (s === 'start' ? scene().startLen : scene().loopLen)) continue; const id = [row, label, s, f].join('|'); if (!m.has(id)) m.set(id, { id, row, label, s, f, off, tracks: [] }); m.get(id).tracks.push(t); } return [...m.values()].sort((a, b) => a.off + a.f - b.off - b.f); }
const pct = f => (f - win[0]) / (win[1] - win[0]) * 100;
function timeline() {
  if (mode !== 'animation') return; const S = scene(), T = total(), focus = document.activeElement?.dataset?.key; if (!hold?.fence) win[1] = Math.min(win[1], Math.max(T, win[0] + 1)); rows = gather(); keys = [];
  marks = []; const line = (row, label, list, cls) => {
    const K = keysOf(row, label, list), cell = el('div', { className: 'tcell' }), bars = []; cell.dataset.row = row; cell.dataset.label = label;
    for (const s of ['start', 'loop']) { const L = K.filter(x => x.s === s); for (let i = 0; i + 1 < L.length; i++) { const a = L[i], b = L[i + 1], x = clamp(pct(a.off + a.f), 0, 100), y = clamp(pct(b.off + b.f), 0, 100); if (y > x && list.some(q => q.s === s && Math.abs(WC.sampleTrack(q.t, a.f) - WC.sampleTrack(q.t, b.f - .01)) + Math.abs(WC.sampleTrack(q.t, a.f) - WC.sampleTrack(q.t, (a.f + b.f) / 2)) > 1e-3)) { const bar = el('i', { className: 'tbar' }); bar.style.left = x + '%'; bar.style.width = y - x + '%'; bars.push(bar); } } }
    cell.append(...bars, ...K.filter(x => x.off + x.f >= win[0] - .01 && x.off + x.f <= win[1] + .01).map(x => { const b = el('button', { className: 'tkey' + (key?.id === x.id ? ' on' : '') }); b.dataset.key = keys.push(x) - 1; b.dataset.id = x.id; b.style.left = pct(x.off + x.f) + '%'; b.setAttribute('aria-label', `${row}, ${label || 'everything'}, ${sec(x.off + x.f).toFixed(2)} seconds`); return b; })); return [el('div', { className: 'tname ' + cls }), cell];
  };
  $('studio').classList.toggle('curves', rows.some(r => openRows.has(r.name) && r.groups.some(g => curves.has(r.name + '|' + g[0]))));
  const body = []; for (const r of rows) {
    const open = openRows.has(r.name), [n, c] = line(r.name, '', r.groups.flatMap(g => g[1]), 'tlayer' + (r.name === sel ? ' on' : '')), tw = el('button', { className: 'twist', textContent: open ? '▾' : '▸', onclick: () => { if (open) openRows.delete(r.name); else openRows.add(r.name); timeline(); } }); tw.setAttribute('aria-label', `${open ? 'Close' : 'Open'} ${r.name}`); tw.setAttribute('aria-expanded', open); n.append(tw, el('button', { textContent: r.name, onclick: () => { if (node(r.name)) select(r.name); } })); body.push(n, c);
    if (open) for (const [label, list] of r.groups) { const [n, c] = line(r.name, label, list, 'tsub'), p = node(r.name) && propsOf(node(r.name)).find(p => p.name === label); if (p) { const m = el('button', { className: 'kf', onclick: () => toggleKey(r.name, p) }), x = el('button', { className: 'tdrop', textContent: '×', title: `Stop animating ${label.toLowerCase()}. It stays the way it looks now.`, onclick: () => dropLane(r.name, p) }); x.setAttribute('aria-label', `Remove the ${label.toLowerCase()} animation`); marks.push({ m, p, name: r.name }); n.append(m, el('span', { textContent: label, title: label }), ...(steps_(p.kind) ? [] : [curveButton(r.name, label)]), x); } else n.append(el('span', { className: 'fixed', textContent: label, title: 'Its keyframes can be moved and deleted, but not added yet' })); body.push(n, c); if (p && !steps_(p.kind) && curves.has(r.name + '|' + label)) body.push(...graph(r.name, label, list, p)); }
    if (open && r.name === sel) { const has = new Set(r.groups.map(g => g[0])), left = propsOf(node()).filter(p => !has.has(p.name)); if (left.length) body.push(el('div', { className: 'tname tsub' }, el('select', { id: 'slane', onchange: e => { const p = propsOf(node()).find(p => p.name === e.target.value); if (p) addKeys(sel, [p], frame()); } }, el('option', { value: '', textContent: '+ Add animation' }), ...left.map(p => el('option', { textContent: p.name })))), el('div', { className: 'tcell thint', textContent: r.groups.length ? '' : 'Pick what should change. Then go to another moment and change it there.' })); }
  }
  const step = [.1, .25, .5, 1, 2, 5, 10, 20, 30, 60].find(s => (win[1] - win[0]) / FPS / s <= 14) || 60, ruler = el('div', { className: 'tcell truler' }); for (let i = Math.ceil(sec(win[0]) / step - 1e-6); i * step <= sec(win[1]); i++) { const t = el('span', { textContent: `${+(i * step).toFixed(2)} s` }); t.style.left = pct(i * step * FPS) + '%'; ruler.append(t); }
  const zone = (cls, a, b, text) => { const x = clamp(pct(a), 0, 100), y = clamp(pct(b), 0, 100), z = el('div', { className: 'tzone ' + cls }); if (y - x > 6) { const t = el('b', { className: cls, textContent: text }); t.style.left = x + '%'; ruler.append(t); } z.style.left = x + '%'; z.style.width = y - x + '%'; if (b > win[1] + .5) z.style.borderRight = 0; if (a < win[0] - .5) z.style.borderLeft = 0; return z; };
  for (const { s, f, text } of fences()) if (f >= win[0] && f <= win[1] + .01) { const g = el('i', { className: 'tgrip ' + s, title: text }); g.style.left = pct(f) + '%'; ruler.append(g); }
  const over = el('div', { className: 'tover' }, ...(S.startLen ? [zone('intro', 0, S.startLen, 'Intro, plays once')] : []), zone('loop', S.startLen, T, S.loops ? 'Loop, repeats' : 'Plays once'), el('div', { className: 'thead', id: 'shead' }));
  $('stl').replaceChildren(over, el('div', { className: 'tname tcorner' }), ruler, ...body); if (!rows.length) $('stl').append(el('p', { className: 'note tnone', textContent: 'Nothing moves yet. Pick a layer to animate it.' }));
  const v = $('sview'); v.hidden = win[1] - win[0] >= T - 1; v.firstElementChild.style.left = win[0] / T * 100 + '%'; v.firstElementChild.style.width = (win[1] - win[0]) / T * 100 + '%'; const z = Math.round(sec(win[1] - win[0])); for (const b of $('szoom').children) { const w = +b.dataset.v; b.hidden = w && w * FPS > T * .95; b.setAttribute('aria-pressed', w ? w === z : win[1] - win[0] >= T - 1); }
  tools(); if (focus !== undefined && key) $('stl').querySelector(`[data-id="${CSS.escape(key.id)}"]`)?.focus({ preventScroll: true }); playhead(frame());
}
function tools() {
  const K = key && keys.find(x => x.id === key.id); if (key && !K) { const [row, label] = key.id.split('|'); if (!rows.some(r => r.name === row && (!label || openRows.has(row)))) key = null; } const box = $('skey'); box.hidden = !K; $('shint').hidden = !!K || !rows.length; if (!K) return; key = K;
  const E1 = new Set(K.tracks.filter(t => t.hermite).map(t => E.easeAt(structuredClone(t), K.f)).filter(e => e && e !== 'still')), one = E1.size === 1 ? [...E1][0] : 'custom', next = K.tracks.some(t => t.hermite && E.easeAt(structuredClone(t), K.f) !== null), s = el('select', { id: 'sease', disabled: !next, onchange: e => edit(d => { const a = segment(d, K.s); for (const t of K.tracks) { const x = E.track(a, t.id, t.kind, t.target, t.index); if (x?.hermite) E.easeAt(x, K.f, e.target.value); } }) }, ...[['smooth', 'Smooth'], ['linear', 'Steady'], ['out', 'Fast, then slow'], ['in', 'Slow, then fast'], ['hold', 'Hold, then jump'], ...(one === 'custom' ? [['custom', E1.size ? 'Its own curve' : 'Doesn’t change']] : [])].map(([v, x]) => el('option', { value: v, textContent: x, disabled: v === 'custom' }))); s.value = one;
  box.replaceChildren(el('label', {}, 'To the next keyframe ', s), el('button', { className: 'small', textContent: 'Delete keyframe', onclick: removeKey }));
}
function removeKey() { const K = key; if (!K) return; key = null; edit(d => { const a = segment(d, K.s); for (const t of K.tracks) { const x = E.track(a, t.id, t.kind, t.target, t.index); if (x) E.removePoint(a, x, K.f); } }); }
function slide(K, to, from, v) { // retime a keyframe, but never past the ones beside it. v: its new value, on a curve
  let lo = 0, hi = K.s === 'start' ? scene().startLen - 1 : scene().loopLen; for (const t of K.tracks) { const P = E.points(t), i = P.findIndex(E.sameFrame(K.f)); if (i > 0) lo = Math.max(lo, P[i - 1].f + 1); if (P[i + 1]) hi = Math.min(hi, P[i + 1].f - 1); } to = clamp(Math.round(to), lo, Math.max(lo, hi));
  key = { ...K, f: to, id: idOf(K, to) }; edit(d => { const a = segment(d, K.s); for (const t of K.tracks) { const x = E.track(a, t.id, t.kind, t.target, t.index); if (!x) continue; E.movePoint(x, K.f, to); if (v !== undefined) E.setValue({ tracks: [x] }, x.id, x.kind, x.index << 5 | x.target, to, v); } }, from); return to;
}
const idOf = (K, f) => [K.row, K.label, K.s, f, ...(K.line === undefined ? [] : [K.line])].join('|');
/* A lane's curves: its values drawn over time, right under its keyframes. Each number gets a line, and the four corners of a colour share one while they're the same.
   A point on a line is a keyframe of only that line. Dragging it changes its moment and its value, and the handles beside it change the slope. */
const TALL = 150, HUES = ['#ffd23e', '#5fd0ff', '#ff9ed2', '#b7f08a'], RED = ['#ff8a7a', '#8fe07a', '#86b8ff', '#ddd'];
function curveButton(row, label) {
  const id = row + '|' + label, on = curves.has(id), b = el('button', { className: 'curve', title: on ? 'Hide the curve' : 'Show the curve, to change values and slopes by dragging', innerHTML: '<svg viewBox="0 0 16 16"><path d="M1 13C8 13 7 3 15 3"/></svg>', onclick: () => { if (on) { curves.delete(id); if (key?.line !== undefined) key = null; } else curves.add(id); timeline(); $('stl').querySelector(`.tcell.graph[data-row="${CSS.escape(row)}"][data-label="${CSS.escape(label)}"]`)?.scrollIntoView({ block: 'nearest' }); } }); b.setAttribute('aria-label', `Curve of ${row}, ${label.toLowerCase()}`); b.setAttribute('aria-pressed', on); return b;
}
function linesOf(row, list, p) {
  const n = node(row), out = [], seen = new Map(); p.parts.forEach(([i, text, unit = p.unit], j) => {
    const mine = {}; for (const { s, t } of list) if ((t.index << 5 | t.target) === i) mine[s] = t; if (!mine.start && !mine.loop) return; const base = rest(n, p.kind, i), same = p.colour && [i % 4, mine.start?.keys, mine.loop?.keys, base].map(x => JSON.stringify(x)).join(), old = same && seen.get(same); if (old) { for (const s in mine) old.tracks[s].push(mine[s]); return; }
    const l = { j, unit, hue: p.colour ? RED[i % 4] : HUES[j % 4], text: p.colour ? ['Red', 'Green', 'Blue'][i % 4] : text, corner: j / 3 | 0, tracks: { start: mine.start ? [mine.start] : [], loop: mine.loop ? [mine.loop] : [] } }, L = scene().startLen;
    l.at = f => (f < L && scene().start ? mine.start ? WC.sampleTrack(mine.start, f) : base : mine.loop ? WC.sampleTrack(mine.loop, f - L) : mine.start ? WC.sampleTrack(mine.start, L) : base) / unit; out.push(l); if (same) seen.set(same, l);
  });
  if (p.colour && out.length > 3) for (const l of out) l.text += ', ' + CORNER[l.corner]; return out;
}
function graph(row, label, list, p) {
  const id = row + '|' + label, S = scene(), T = total(), lines = linesOf(row, list, p), seen = lines.filter(l => !muted.has(id + '|' + l.j)), cell = el('div', { className: 'tcell graph' }), name = el('div', { className: 'tname tsub graph' }); cell.dataset.row = row; cell.dataset.label = label;
  name.append(...lines.map(l => { const q = id + '|' + l.j, on = !muted.has(q), b = el('button', { className: 'line', title: on ? 'Hide this line' : 'Show this line', onclick: () => { if (on) muted.add(q); else muted.delete(q); timeline(); } }, el('i'), l.text); b.style.setProperty('--hue', l.hue); b.setAttribute('aria-pressed', on); return b; }));
  const dots = seen.flatMap(l => ['start', 'loop'].flatMap(s => { const t = l.tracks[s][0], off = s === 'start' ? 0 : S.startLen, end = s === 'start' ? S.startLen : S.loopLen; return !t ? [] : E.points(t).map((q, i, P) => ({ q, a: P[i - 1], b: P[i + 1], l, s, off, f: Math.round(q.f) })).filter(x => x.f >= 0 && x.f <= end); }));
  // what fits: everything the lines do from start to end. It stays put during a drag, so that the point stays under the pointer.
  let R0 = hold?.moved && (hold.side || hold.K?.line !== undefined) && ranges.get(id); if (!R0) { let lo = Infinity, hi = -Infinity; const see = v => { lo = Math.min(lo, v); hi = Math.max(hi, v); }; for (const l of seen) for (let i = 0; i <= 400; i++) see(l.at(i * T / 400)); for (const { q, l } of dots) { see(q.v / l.unit); see(q.vi / l.unit); } if (!seen.length) lo = hi = 0; const mid = (lo + hi) / 2, half = Math.max((hi - lo) / 2, Math.abs(mid) * .02, .5) * 1.28; ranges.set(id, R0 = [mid - half, mid + half]); }
  const [lo, hi] = R0, y = v => (hi - v) / (hi - lo) * TALL, per = (hi - lo) / TALL, X = f => pct(f) * 10, nice = 10 ** Math.floor(Math.log10((hi - lo) / 3)), gap = [1, 2, 5, 10].map(z => z * nice).find(z => (hi - lo) / z <= 4) || 10 * nice; let art = '';
  for (let i = Math.ceil(lo / gap); i * gap <= hi; i++) { const v = i * gap; art += `<path class="grid" d="M0 ${y(v)}H1000"/>`; const t = el('small', { className: 'tval', textContent: +v.toFixed(3) }); t.style.top = y(v) + 'px'; cell.append(t); }
  for (const l of seen) { const at = []; for (let i = 0; i <= 300; i++) at.push(win[0] + (win[1] - win[0]) * i / 300); for (const x of dots) if (x.l === l && x.off + x.f > win[0] && x.off + x.f < win[1]) at.push(x.off + x.q.f - .001, x.off + x.q.f); art += `<path d="M${at.sort((a, b) => a - b).map(f => `${X(f).toFixed(2)} ${y(l.at(Math.min(f, T))).toFixed(2)}`).join('L')}" stroke="${l.hue}"/>`; }
  const wide = (win[1] - win[0]) / Math.max(100, $('stl').clientWidth - 200), buttons = [], place = (b, f, v) => { b.style.left = pct(f) + '%'; b.style.top = y(v) + 'px'; buttons.push(b); };
  for (const { q, a, b, l, s, off, f } of dots) {
    if (off + f < win[0] - .01 || off + f > win[1] + .01) continue; const K = { row, label, s, f, off, line: l.j, tracks: l.tracks[s], unit: l.unit, v: q.v / l.unit, vi: q.vi / l.unit, lo, hi, per, max: p.max && p.max / l.unit }; K.id = idOf(K, f); const on = key?.id === K.id, d = el('button', { className: 'tkey tdot' + (on ? ' on' : '') }); d.dataset.key = keys.push(K) - 1; d.dataset.id = K.id; d.style.setProperty('--hue', l.hue); d.setAttribute('aria-label', `${row}, ${label}, ${l.text}: ${+K.v.toFixed(2)} at ${sec(off + f).toFixed(2)} seconds`); place(d, off + f, K.v);
    if (!on) continue; const say = el('small', { className: 'tsay' + (y(K.v) < 34 ? ' low' : ''), textContent: +K.v.toFixed(2) }); place(say, off + f, K.v);
    for (const [side, other, slope, v] of [['in', a, q.si, K.vi], ['out', b, q.s, K.v]]) { if (!other || E.ease(...(side === 'in' ? [other, q] : [q, other])) === 'hold') continue; let reach = Math.max(Math.abs(other.f - q.f) / 3, 28 * wide); const dir = side === 'in' ? -1 : 1, rise = dir * reach * slope / l.unit, room = rise > 0 ? hi - v : v - lo; if (Math.abs(rise) > room) reach *= room / Math.abs(rise); const F = off + f + dir * reach, V = v + dir * reach * slope / l.unit; if (F < win[0] || F > win[1]) continue; art += `<path class="arm" d="M${X(off + f)} ${y(v)}L${X(F)} ${y(V)}"/>`; const h = el('button', { className: 'thandle', tabIndex: -1, title: 'Drag to change the slope. Hold Alt to bend only this side.' }); h.dataset.side = side; h.setAttribute('aria-label', side === 'in' ? 'Slope before' : 'Slope after'); place(h, F, V); }
  }
  cell.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 1000 ${TALL}" preserveAspectRatio="none">${art}</svg>`); cell.append(...buttons); return [name, cell];
}
// Values land on round numbers, about as fine as the screen can show
const snap = (K, v) => { const u = 10 ** Math.floor(Math.log10(K.per * 1.5)); v = Math.round(v / u) * u; return (K.max ? clamp(v, 0, K.max) : v) * K.unit; };
function bend(h, e) { // dragging a handle
  const { K, side } = h; if (!h.moved) { if (Math.hypot(h.at - h.x0, h.y - h.y0) < 3) return; h.moved = true; undo.push(h.from); redo = []; } const dir = side === 'in' ? -1 : 1, v0 = side === 'in' ? K.vi : K.v, v = K.hi - (h.y - h.top) * K.per, run = Math.max(1, dir * (h.f() - K.off - K.f)), s = Math.abs(v - v0) < 4 * K.per ? 0 : dir * (v - v0) / run * K.unit;
  edit(d => { const a = segment(d, K.s); for (const t of K.tracks) { const x = E.track(a, t.id, t.kind, t.target, t.index); if (x) E.setSlope(x, K.f, side, s, e.altKey); } }, h.from);
}
function playhead(f) { const h = $('shead'); if (!h) return; if (!P.playing) for (const { m, p, name } of marks) { const on = hasKey(name, p, f), t = `${on ? 'Remove the' : 'Add a'} ${p.name.toLowerCase()} keyframe at ${A.fmt(sec(f))}`; m.classList.toggle('on', on); m.title = t; m.setAttribute('aria-label', t); } const x = pct(f); h.hidden = x < -.01 || x > 100.01; h.style.left = x + '%'; }
function fit(f) { const T = total(), w = Math.min(T, win[1] - win[0]); if (f < win[0] || f > win[1]) win[0] = clamp(Math.floor(f / w) * w, 0, T - w); win[0] = clamp(win[0], 0, Math.max(0, T - w)); win[1] = win[0] + w; }
function zoom(w, mid = frame()) { const T = total(); w = clamp(w, 12, T); const r = clamp((mid - win[0]) / (win[1] - win[0]), 0, 1); win[0] = clamp(mid - w * r, 0, T - w); win[1] = win[0] + w; timeline(); }
// The lines where the intro and the loop end. Dragging one changes how long that part is.
const fences = () => { const S = scene(); return [...(S.startFile ? [{ s: 'start', f: S.startLen, text: 'Drag to change how long the intro is' }] : []), { s: 'loop', f: total(), text: S.loops ? 'Drag to change how long the loop is' : 'Drag to change how long it is' }]; };
function fenceAt(e) { if (e.target.closest('.tkey') || !e.target.closest('.tcell, .tgrip')) return null; const c = $('stl').querySelector('.tcell').getBoundingClientRect(), x = f => c.left + pct(f) / 100 * c.width; return fences().filter(q => q.f <= win[1] + .01).map(q => ({ ...q, d: Math.abs(x(q.f) - e.clientX), px: (win[1] - win[0]) / c.width })).filter(q => q.d < (e.target.closest('.tgrip') ? 10 : 6)).sort((a, b) => a.d - b.d)[0] || null; }
function fenceMove(h) {
  if (!h.moved) { if (Math.abs(h.at - h.x0) < 3) return; h.moved = true; undo.push(h.from); redo = []; }
  const { s, px } = h.fence, n = clamp(Math.round(h.len + (h.at - h.x0) * px), 6, 18000); edit(d => { d.S = scene(); E.setLength(segment(d, s), n); }, h.from); win = [h.win[0], Math.max(h.win[1], total())]; seek(Math.min(h.play, total())); timeline();
}
// Points on a curve can sit closer together than they're wide. The one closest to the pointer counts, not the one on top.
function nearest(e) { const b = e.target.closest('.tkey'); if (!b?.classList.contains('tdot')) return b; const far = d => { const r = d.getBoundingClientRect(); return Math.hypot(r.x + r.width / 2 - e.clientX, r.y + r.height / 2 - e.clientY); }; return [...b.parentNode.querySelectorAll('.tdot')].reduce((a, d) => far(d) < far(a) - .01 ? d : a, b); }
function timeDown(e) {
  if (e.button || !e.target.closest('.tcell, .tkey')) return; const arm = e.target.closest('.thandle'), F = !arm && fenceAt(e); if (F) { if (P.playing) P.pause(); e.preventDefault(); $('stl').setPointerCapture(e.pointerId); hold = { f: () => 0, fence: F, at: e.clientX, x0: e.clientX, len: F.s === 'start' ? scene().startLen : scene().loopLen, win: [...win], play: frame(), from: take(), moved: false }; tap = null; return; }
  const b = nearest(e), K = b && keys[b.dataset.key], cell = $('stl').querySelector('.tcell').getBoundingClientRect(), f = () => win[0] + clamp((hold.at - cell.left) / cell.width, 0, 1) * (win[1] - win[0]); if (P.playing) P.pause(); e.preventDefault(); const c = e.target.closest('.tcell'), two = !K && !arm && c?.dataset.row !== undefined && tap && tap.row === c.dataset.row && tap.label === c.dataset.label && e.timeStamp - tap.t < 400 && Math.abs(e.clientX - tap.x) < 6; tap = !K && !two && c?.dataset.row !== undefined ? { row: c.dataset.row, label: c.dataset.label, t: e.timeStamp, x: e.clientX } : null;
  if (two) { const r = rows.find(r => r.name === c.dataset.row), L = node(c.dataset.row) ? propsOf(node(c.dataset.row)).filter(p => c.dataset.label ? p.name === c.dataset.label : r.groups.some(g => g[0] === p.name)) : []; if (L.length) addKeys(c.dataset.row, L, frame()); return; }
  $('stl').setPointerCapture(e.pointerId); hold = { at: e.clientX, x0: e.clientX, y: e.clientY, y0: e.clientY, f, K, from: take(), moved: false }; if (arm) { Object.assign(hold, { K: key, side: arm.dataset.side, top: c.getBoundingClientRect().top }); tap = null; return; }
  if (K) { key = K; if (node(K.row) && sel !== K.row) { also.clear(); sel = K.row; if (auto) openRows.delete(auto); auto = openRows.has(sel) ? null : sel; openRows.add(sel); } seek(Math.min(K.off + K.f, K.s === 'start' ? scene().startLen - 1 : total())); tree(); panel(); timeline(); $('stl').querySelector(`[data-id="${CSS.escape(K.id)}"]`)?.focus({ preventScroll: true }); } else seek(f());
}
function timeMove(e) { const h = hold; if (!h?.f) { $('stl').classList.toggle('onfence', !!fenceAt(e)); return; } h.at = e.clientX; h.y = e.clientY; if (h.side) return bend(h, e); if (h.fence) return fenceMove(h); if (!h.K) return seek(h.f()); const dx = Math.abs(h.at - h.x0), dy = h.K.line === undefined ? 0 : Math.abs(h.y - h.y0); if (!h.moved) { if (Math.max(dx, dy) < 4) return; h.moved = true; undo.push(h.from); redo = []; }
  if (dx >= 4) h.across = true; if (dy >= 4) h.up = true; const one = e.shiftKey && h.K.line !== undefined, to = slide(h.K, h.across && !(one && dy > dx) ? h.f() - h.K.off : h.K.f, h.from, h.up && !(one && dx >= dy) ? snap(h.K, h.K.v - (h.y - h.y0) * h.K.per) : undefined); seek(h.K.off + to);
}

// ---------- opening, closing, keys ----------
function buttons() { $('sundo').disabled = !undo.length; $('sredo').disabled = !redo.length; const p = P.playing; $('splay').setAttribute('aria-label', p ? 'Pause' : 'Play'); if ($('splay').dataset.on !== String(p)) { $('splay').dataset.on = p; $('splay').innerHTML = p ? '<svg viewBox="0 0 16 16"><path d="M3 2h4v12H3zM9 2h4v12H9z"/></svg>' : '<svg viewBox="0 0 16 16"><path d="M4 2l10 6-10 6z"/></svg>'; } }
function draw() {
  if (!k) return; size(); if (!geo) return; let f = frame(); if (P.playing) f = WC.wrapFrame(scene(), f); R.draw(f, { ...A.viewOf(k), hide, exact: !P.playing }); overlay(); $('stime').textContent = A.fmt(sec(f)); buttons();
  if (mode === 'animation') { if ((f < win[0] - .5 || f > win[1] + .5) && !hold) { fit(f); timeline(); } playhead(f); } if (!P.playing) sync();
}
function setMode(m) { mode = m; $('studio').dataset.mode = m; for (const b of $('smode').children) b.setAttribute('aria-pressed', b.dataset.v === m); if (m === 'layout') { if (P.playing) P.pause(); if (P.at < .02 && scene().startLen) P.at = Math.min(scene().startLen, Math.max(busy(), 60)) / FPS; } key = null; panel(); timeline(); P.draw(); }
// Where to look first: the timeline around the movement, the layout once everything has arrived
function busy() { const S = scene(); let last = 0; for (const [a, off] of [[S.start, 0], [S.loop, S.startLen]]) for (const t of a?.tracks || []) if (!E.flat(t) && !t.id.startsWith('m:')) last = Math.max(last, ...E.points(t).map(p => off + p.f)); return last; }
function open(part, m, picture) {
  if (k) close(); k = part; P = part === 'banner' ? A.banner : A.icon; A.banner.pause(); A.icon.pause(); undo = []; redo = []; hide = new Set(); openRows = new Set(); also = new Set(); mine = new Set(); curves = new Set(); muted = new Set(); auto = tap = last = null; sel = key = hold = null; $('editor').hidden = true; $('studio').hidden = false; $('studio').dataset.part = k; $('sframe').className = k === 'banner' ? 'sframe' : 'sframe tile'; $('stitle').textContent = k === 'banner' ? 'Banner' : 'Icon';
  try { R = R || new WC.Renderer($('scanvas')); } catch (e) { k = null; $('studio').hidden = true; $('editor').hidden = false; return A.fail(e); } P.takeover = draw;
  const S = scene(); if (!S.loopFile) doc().files[k] = [...doc().files[k], A.named(`${A.animDir(k)}${k}.brlan`, WC.stillAnim(S.layout.root.name, 240))]; rebuild(true); const T = total(), b = busy(), w = [5, 15, 60].map(s => Math.round(s * FPS)).find(s => s >= b && s < T) || T; win = [0, w]; if (P.now() * FPS > T) P.at = WC.wrapFrame(scene(), P.now() * FPS) / FPS;
  setMode(m); refresh(); if (picture) place(doc().files[k].find(f => f.path === picture.path)); $('sdone').focus({ preventScroll: true });
}
function close() { if (!k) return; const part = k; P.pause(); delete P.takeover; k = null; $('studio').hidden = true; $('editor').hidden = false; A.restructure(part, doc().files[part]); (part === 'banner' ? A.banner : A.icon).seek(0); A.playIcon(); }
$('sdone').onclick = () => { const part = k; close(); $('p-' + part).querySelector('.motion button')?.focus({ preventScroll: true }); }; $('sundo').onclick = () => travel(undo, redo); $('sredo').onclick = () => travel(redo, undo); $('smode').onclick = e => { if (e.target.dataset.v) setMode(e.target.dataset.v); };
$('splay').onclick = () => { if (P.playing) { P.pause(); P.at = WC.wrapFrame(scene(), P.at * FPS) / FPS; P.draw(); } else { if (P.now() * FPS >= total() - 1) P.at = 0; P.play(); } buttons(); }; $('srestart').onclick = () => { seek(0); };
$('sover').onpointerdown = dragStart; $('sover').onpointermove = dragMove; $('sover').onpointerup = $('sover').onpointercancel = dragEnd; $('sover').onkeydown = nudge;
// Dragging in the layer list. Pointer events, because a real drag and drop would look like a file being dropped on the page.
const dropAt = e => { const li = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('#stree li'); if (!li) return null; const n = node(li.dataset.name), r = li.getBoundingClientRect(), y = (e.clientY - r.top) / r.height; return { li, name: n.name, how: !n.parent ? 'into' : n.type === 'pan1' ? y < .2 ? 'front' : 'into' : n.parent.parent ? y < .5 ? 'front' : 'behind' : y < .2 ? 'front' : y > .8 ? 'behind' : 'with' }; }, unmark = () => { for (const x of $('stree').querySelectorAll('.front, .behind, .into, .with, .lifted')) x.classList.remove('front', 'behind', 'into', 'with', 'lifted'); };
// The layer follows the pointer while it's dragged
function ghost(l) {
  const g = el('div', { id: 'sghost' }); for (const name of l.names.slice(0, 4)) { const b = $('stree').querySelector(`li[data-name="${CSS.escape(name)}"] .layer`); if (!b) continue; const c = b.cloneNode(true); c.style.paddingLeft = '6px'; b.querySelectorAll('canvas').forEach((x, i) => c.querySelectorAll('canvas')[i].getContext('2d').drawImage(x, 0, 0)); g.append(c); }
  g.append(el('small', { className: 'say' })); if (l.names.length > 4) g.append(el('small', { textContent: `and ${l.names.length - 4} more` })); g.setAttribute('aria-hidden', 'true'); g.style.width = $('stree').clientWidth * .8 + 'px'; document.body.append(g); return g;
}
const drop = () => { lift?.ghost?.remove(); lift = null; unmark(); };
$('stree').onpointerdown = e => { const b = e.target.closest('.layer'); if (b && !e.button) lift = { name: b.parentNode.dataset.name, x: e.clientX, y: e.clientY }; };
$('stree').onpointermove = e => { if (!lift) return; if (!lift.on) { if (Math.hypot(e.clientX - lift.x, e.clientY - lift.y) < 6) return; lift.on = true; $('stree').setPointerCapture(e.pointerId); lift.names = lift.name === sel || also.has(lift.name) ? [sel, ...also] : [lift.name]; lift.ghost = ghost(lift); } lift.ghost.style.transform = `translate(${e.clientX + 10}px,${e.clientY - 14}px)`; { const r = $('stree').getBoundingClientRect(); if (e.clientY < r.top + 24) $('stree').scrollTop -= 8; else if (e.clientY > r.bottom - 24) $('stree').scrollTop += 8; } unmark(); for (const li of $('stree').children) if (lift.names.includes(li.dataset.name)) li.classList.add('lifted'); const t = dropAt(e), ok = t && !lift.names.includes(t.name); if (ok) t.li.classList.add(t.how); lift.ghost.querySelector('.say').textContent = !ok ? '' : t.how === 'into' ? node(t.name).parent ? `Put in ${t.name}` : 'Take out of its group' : t.how === 'with' ? `Group with ${t.name}` : `${t.how === 'front' ? 'In front of' : 'Behind'} ${t.name}`; };
$('stree').onpointerup = e => { const l = lift, t = l?.on && dropAt(e); drop(); if (t && !l.names.includes(t.name)) { if (!l.names.includes(sel)) { also.clear(); sel = l.name; key = null; } if (t.how === 'with') groupWith(l.names, t.name); else relocate(l.names, t.name, t.how); } }; $('stree').onpointercancel = drop;
$('stl').onpointerdown = timeDown; $('stl').onpointermove = timeMove; $('stl').onpointerup = $('stl').onpointercancel = e => { if (e.type === 'pointerup') timeMove(e); if (hold?.f) { const { fence, moved } = hold; hold = null; if (moved) { if (fence) fit(frame()); timeline(); } } };
$('stl').onkeydown = e => { const u = { ArrowUp: 1, ArrowDown: -1 }[e.key]; if (u && key?.line !== undefined && e.target.closest('.tdot')) { e.preventDefault(); e.stopPropagation(); const K = key, s = take(), v = snap(K, K.v + u * (e.shiftKey ? 10 : 1) * Math.max(K.per, 10 ** Math.floor(Math.log10(K.per * 1.5)))); undo.push(s); redo = []; slide(K, K.f, s, v); return; } const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d || !key || !e.target.closest('.tkey')) return; e.preventDefault(); e.stopPropagation(); const K = key, s = take(); undo.push(s); redo = []; const to = slide(K, K.f + d * (e.shiftKey ? 10 : 1), s); if (to === K.f) undo.pop(); seek(K.off + to); };
$('stl').addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); const c = $('stl').querySelector('.tcell').getBoundingClientRect(); zoom((win[1] - win[0]) * Math.exp(e.deltaY * .01), win[0] + clamp((e.clientX - c.left) / c.width, 0, 1) * (win[1] - win[0])); } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { e.preventDefault(); const w = win[1] - win[0]; win[0] = clamp(win[0] + e.deltaX / 800 * w, 0, total() - w); win[1] = win[0] + w; timeline(); } }, { passive: false });
{ const v = $('sview'), go = e => { const r = v.getBoundingClientRect(), w = win[1] - win[0]; win[0] = clamp((e.clientX - r.left) / r.width * total() - w / 2, 0, total() - w); win[1] = win[0] + w; timeline(); }; let on = false; v.onpointerdown = e => { on = true; if (P.playing) $('splay').click(); v.setPointerCapture(e.pointerId); go(e); }; v.onpointermove = e => { if (on) go(e); }; v.onpointerup = v.onpointercancel = () => { on = false; }; }
$('szoom').onclick = e => { const v = e.target.dataset.v; if (v !== undefined) zoom(+v * FPS || total()); }; $('sstill').onchange = e => { still = e.target.checked; timeline(); }; $('sshell').onchange = e => { $('sshellimg').hidden = !e.target.checked; };
$('sadd').replaceChildren(el('button', { className: 'small', id: 'sgroup', textContent: 'New group', title: 'An empty group to drag layers into, or a group of the layers you picked', onclick: newGroup }), A.pickFile('Add picture', addFile, { accept: 'image/*', label: 'Add a picture to the layout' })); A.accept($('sstage'), 'image/', addFile);
addEventListener('keydown', e => {
  if (!k) return; const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'checkbox'; if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); if (e.shiftKey) travel(redo, undo); else travel(undo, redo); return; } if (typing) return;
  if (e.key === ' ' && !/^(BUTTON|SUMMARY)$/.test(e.target.tagName) && mode === 'animation') { e.preventDefault(); $('splay').click(); } else if ((e.key === 'Delete' || e.key === 'Backspace') && mode === 'animation' && key) { e.preventDefault(); removeKey(); } else if ((e.key === 'Delete' || e.key === 'Backspace') && mode === 'layout' && sel) { e.preventDefault(); remove(); } else if (e.key === 'Escape' && sel) select(null);
  else if (/^Arrow(Left|Right)$/.test(e.key) && mode === 'animation' && !P.playing) { e.preventDefault(); seek(frame() + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1)); }
});
new ResizeObserver(() => { if (k) P.draw(); }).observe($('sstage'));
WC.studio = { open, close, get part() { return k; }, picture: f => { if (k && f.part === k) { R.setTexture(f.name, f.shown); tree(); P.draw(); } }, get state() { return { mode, sel, key: key?.id, frame: k && frame(), win, undo: undo.length }; } };
})();
