/* The layout and animation editor. One screen, two modes:
   Layout moves a thing for good: its place in the layout, and every keyframe it has, by the same amount.
   Animation changes it at one moment, by setting a keyframe there.
   Layout has a moment of its own to look at: once everything has arrived. Animation gets its own time back afterwards. */
(() => {
const A = WC.app, E = WC.edit, { $, el, FPS } = A, sec = f => f / FPS, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
let k = null, mode = 'layout', hide = new Set(), openRows = new Set(), win = [0, 1], undo = [], redo = [], listing = 'moving', R = null, P = null, rows = [], keys = [], geo = null, hold = null, mine = new Set(), quiet = new Set(), auto = null, marks = [], tap = null, lift = null, last = null, curves = new Set(), muted = new Set(), ranges = new Map(), calm = 0, away = null, point = null, began = null, seen = null, pz = { k: 1, x: .5, y: .5 }; // pz: how far the picture is zoomed in, and which spot of it is in the middle, 0 to 1. point: the layer whose row the pointer is on. quiet: layers whose jump is to be left alone. listing: which rows the timeline has, 'moving', 'selected' or 'all'. seen: the frame that was drawn last
/* What's picked. Only pickLayers and pickKeys change it.
   layers: names of layers, in Animation also the layers that the picked keyframes are on.
   keys: picked keyframes, each one point on one track: {s, f, id, kind, index, target}, which is what edit.js takes. Its key in the map is aid(). A diamond on a layer's row stands for several of those, and is lit when all of them are picked. So does a bar, which is a run of keyframes too close together to tell apart (run: all of them).
   To read: sel is the first layer, the one the values panel shows, and also has the others. key is the diamond that was clicked last. It has the curve's handles, and the time follows it.
   chosen: made by timeline(), for each diamond on a layer's row with something picked: its row, the diamond, whether all of it is picked, and which lanes. */
const pick = { layers: [], keys: new Map() }; let sel = null, also = new Set(), key = null, chosen = [], clip = null; // clip: the copied keyframes, for any part or channel
const aid = (s, f, t) => [s, f, sig(t)].join('|'), atoms = K => K.run ? K.run.flatMap(atoms) : K.tracks.map(({ id, kind, index, target }) => ({ s: K.s, f: K.f, id, kind, index, target }));
function pickLayers(...names) { pick.layers = [...new Set(names)]; sel = pick.layers[0] ?? null; also = new Set(pick.layers.slice(1)); }
function pickKeys(list, main = null) { pick.keys = new Map(list.map(q => [aid(q.s, q.f, q), q])); key = pick.keys.size ? main : null; }
const dropKeys = () => pickKeys([]), allPicked = () => [...pick.keys.values()], picked = () => chosen.reduce((n, c) => n + (c.all ? 1 : c.lanes.length), 0);
const lit = K => { if (!pick.keys.size) return ''; const L = atoms(K), n = L.filter(q => pick.keys.has(aid(q.s, q.f, q))).length; return !n ? '' : n < L.length ? ' some' : ' on'; };
const byPart = L => ['start', 'loop'].map(s => [s, L.filter(q => q.s === s)]).filter(x => x[1].length);
const kept = new WeakMap(); // for each channel, what an editor that was closed goes back to
const doc = () => A.doc, scene = () => doc().scenes[k], total = () => scene().startLen + scene().loopLen, node = (n = sel) => scene().layout.panes.find(p => p.name === n), images = () => Object.fromEntries(doc().files[k].filter(f => f.shown).map(f => [f.path, f.shown]));

/* Ids. A property's id says what it moves in the file: its kind, the picture if it's about one, and its first number ('RLPA.0', 'RLMC.8', 'RLTS1.0'). Labels are only for people and may change.
   A lane is a layer and a property, 'Brawl|RLPA.6'. A keyframe is that, then the part it's in and its frame, 'Brawl|RLPA.6|start|46', and on a curve also the number of its line, 'Brawl|RLPA.6|start|46|7'.
   Without a property, 'Brawl||start|46', it's everything the layer has on that frame. */
const pid = (kind, i) => kind + (/^RL(TS|TP|IM)$/.test(kind) ? i >> 5 : '') + '.' + (i & 31), withId = p => ({ id: pid(p.kind, p.parts[0][0]) + (p.slot ? '@' + p.slot : ''), ...p }), POSITION = 'RLPA.0', VISIBLE = 'RLVI.0', OPACITY = 'RLVC.16', PICTURE_OPACITY = 'RLMC.11';
const esc = name => name.replace(/[%|]/g, encodeURIComponent), laneId = (row, prop) => esc(row) + '|' + prop, keyId = (row, prop, s, f, line) => [laneId(row, prop), s, f, ...(line === undefined ? [] : [line])].join('|');
const parseId = id => { const [row, prop, s, f, line] = id.split('|'); return { row: decodeURIComponent(row), prop, s, f: +f, line: line === undefined ? line : +line }; };
const LOOSE = '(not part of a layer)'; // the row for keyframes of things no layer has. Too long to be a layer's name

// What can be changed about a layer. unit: how much of the file's number one shown unit is. times: in Layout mode, change by proportion instead of by adding.
// sec: its section in the values panel. card: its box in there, and more: folded away in that box. slot: which of the layer's materials it's about, when that isn't the first.
const PROPS = [
  { name: 'Position', kind: 'RLPA', parts: [[0, 'X'], [1, 'Y']], unit: 1, sec: 'Place' },
  { name: 'Scale', kind: 'RLPA', parts: [[6, 'Width %'], [7, 'Height %']], unit: .01, times: true, sec: 'Place' },
  { name: 'Rotation', kind: 'RLPA', parts: [[5, 'Degrees']], unit: 1, sec: 'Place' },
  { name: 'Size', kind: 'RLPA', parts: [[8, 'Width'], [9, 'Height']], unit: 1, times: true, sec: 'Place' },
  { name: 'Tilt', kind: 'RLPA', parts: [[3, 'Back'], [4, 'Sideways']], unit: 1, sec: 'Place' },
  { name: 'Visible', kind: 'RLVI', parts: [[0, 'Visible']], unit: 1, sec: 'Showing' },
  { name: 'Opacity', kind: 'RLVC', parts: [[16, 'Percent']], unit: 2.55, times: true, max: 255, sec: 'Showing' }].map(withId);
/* Colours. Flash is added on top: black does nothing, white makes the whole picture white. Tint multiplies: white does nothing.
   Which of the file's numbers do that depends on how the material mixes: Brawl's own flash uses the corner colours, plain pictures have a colour for their dark end. */
/* A layer's materials, by slot: 0 is its own, and a window has one more for each piece of its frame. Whatever is about a material takes the slot, and means the layer's own without it. */
const matAt = (n, slot = 0) => slot ? n.frames?.[slot - 1]?.mat : n.mat, matIn = (n, slot) => scene().layout.mats[matAt(n, slot)], inSlot = slot => p => slot ? { ...p, slot } : p;
const RGB = [0, 1, 2], CORNERS = [0, 4, 8, 12].flatMap(c => RGB.map(i => [c + i, '']));
function coloursOf(n, slot = 0) {
  const m = draws(n) && matIn(n, slot); if (!m) return []; if (n.type === 'txt1') return textColours(n, m); const list = mainColours(n, m, slot); return [...list, ...otherColours(n, m, list, slot)].map(inSlot(slot)).map(withId);
}
/* Text. The library ignores what its material does, except for its dark and light end, and draws each letter from the top colour to the bottom one. The light end is the letters themselves, the dark end what's around them, which only shows as a soft edge.
   Opacity of the two ends: the letters' own is always there, the rest only when the file uses it. */
function textColours(n, m) {
  const S = scene(), T = [S.start, S.loop].flatMap(a => a?.tracks || []), moved = (kind, L) => T.some(t => t.kind === kind && L.includes(t.target) && t.id === (kind === 'RLVC' ? 'p:' + n.name : 'm:' + m.name)), three = c => RGB.map(i => [c + i, '']), at = { card: 'Colours' }, solid = m.regs.slice(0, 4).every((v, i) => v === (i < 3 ? m.regs[4 + i] : 0));
  return [asColour({ name: 'Top colour', kind: 'RLVC', parts: three(0), sec: 'Text' }), asColour({ name: 'Bottom colour', kind: 'RLVC', parts: three(8), sec: 'Text' }), asColour({ name: 'Letters', kind: 'RLMC', parts: three(8), role: 'letters', ...at }), ...(solid && !moved('RLMC', [4, 5, 6]) ? [] : [asColour({ name: 'Edges of letters', kind: 'RLMC', parts: three(4), role: 'rim', ...at })]), asPart({ name: 'Letters opacity', kind: 'RLMC', parts: [[11, 'Percent']], ...at }),
    ...(m.regs[3] || moved('RLMC', [7]) ? [asPart({ name: 'Around the letters', kind: 'RLMC', parts: [[7, 'Percent']], ...at })] : []), ...(n.vtx[3] < 255 || n.vtx[11] < 255 || moved('RLVC', [3, 11]) ? [asPart({ name: 'Fade', kind: 'RLVC', parts: [[3, 'Top'], [11, 'Bottom']], ...at })] : [])].map(withId);
}
/* What a material does, as a look (looks.js), or null when it's its own mix. Text is drawn like a plain picture of its letters.
   ROLES: the pictures a look can have besides the main one. mainMap: the number of the main one. */
const looked = new WeakMap(), LETTERS_ = { ...WC.looks.readLook({ maps: [{}], tev: [] }) }, ROLES = { Shine: 'shine', Mask: 'mask' };
function lookOf(n, slot) { if (n.type === 'txt1') return LETTERS_; const m = matIn(n, slot); if (!m) return null; if (!looked.has(m)) looked.set(m, WC.looks.readLook(m)); return looked.get(m); }
const mainMap = (n, slot) => draws(n) && lookOf(n, slot)?.base?.map || 0, OWN = 'Its own mix';
// What the first card in Looks is called
const baseOf = (n, slot) => matIn(n, slot).maps.length ? 'Picture' : n.type === 'txt1' ? 'Colours' : 'Fill';
const asColour = p => ({ unit: 1, max: 255, colour: true, sec: 'Looks', ...p }), asPart = p => ({ unit: 2.55, max: 255, times: true, sec: 'Looks', ...p });
/* Which of its colours a material looks at, by the numbers animations use for them. corners and see: whether it looks at the corner colours and at their opacity. (When the base colour stands in for those it's in the list instead.) */
function readsOf(m) {
  const out = new Set(), rgb = c => RGB.forEach(i => out.add(c + i)), over = new Set(), fixed = x => { if (x >= 16) out.add(16 + 4 * (x & 3) + (x - 16 >> 2)); else if (x >= 12) rgb(16 + 4 * (x & 3)); }; // over: written by an earlier step, so what the layout says no longer counts
  const tint = () => { if (m.matSrc[0]) out.corners = true; else rgb(0); }, fade = () => { if (m.matSrc[1]) out.see = true; else out.add(3); };
  for (const t of WC.mixSteps(m)) { const lit = t[1] <= 4 && !(t[1] & 1); for (const x of [t[4] & 15, t[4] >> 4, t[5] & 15, t[5] >> 4]) if (x >= 2 && x < 8) { const c = 4 * (x >> 1), one = x & 1; if (!over.has(c + one)) { if (one) out.add(c + 3); else rgb(c); } } else if (x === 14) fixed(t[7] >> 3); else if (lit && x === 10) tint(); else if (lit && x === 11) fade(); for (const x of [t[8] & 7, t[8] >> 4 & 7, t[9] & 7, t[9] >> 4 & 7]) if (x >= 1 && x < 4) { if (!over.has(4 * x + 1)) out.add(4 * x + 3); } else if (x === 6) fixed(t[11] >> 3); else if (lit && x === 5) fade(); over.add(4 * (t[7] >> 1 & 3)).add(4 * (t[11] >> 1 & 3) + 1); }
  return out;
}
// Whatever else the material mixes in, or the animation changes, that isn't in the list yet
function otherColours(n, m, list, slot) {
  const S = scene(), reads = readsOf(m), have = (kind, i) => list.some(p => p.kind === kind && p.parts.some(q => q[0] === i)), corner = new Set(); for (const t of [S.start, S.loop].flatMap(a => a?.tracks || [])) if (t.kind === 'RLMC' && t.id === 'm:' + m.name) reads.add(t.target); else if (!slot && t.kind === 'RLVC' && t.id === 'p:' + n.name) corner.add(t.target);
  if (slot) reads.corners = reads.see = false; const known = lookOf(n, slot), plain = known && known.base, out = []; for (let c = 0; c < 8; c++) { const name = c === 0 ? 'Base colour' : c === 1 && plain ? 'Dark parts' : `Colour ${c}`; if (RGB.some(i => reads.has(4 * c + i)) && !have('RLMC', 4 * c)) out.push(asColour({ name, kind: 'RLMC', parts: RGB.map(i => [4 * c + i, '']) })); if (reads.has(4 * c + 3) && !have('RLMC', 4 * c + 3)) out.push(asPart({ name: c === 1 && plain ? 'Empty parts opacity' : name + ' opacity', kind: 'RLMC', parts: [[4 * c + 3, 'Percent']] })); }
  if (!have('RLVC', 0) && (reads.corners || [...corner].some(i => i < 16 && i % 4 < 3))) out.push(asColour({ name: 'Corner colours', kind: 'RLVC', parts: CORNERS })); if (reads.see || [...corner].some(i => i < 16 && i % 4 === 3)) out.push(asPart({ name: 'Corner opacity', kind: 'RLVC', parts: CORNER.map((c, i) => [4 * i + 3, c[0].toUpperCase() + c.slice(1)]), wide: true }));
  return out.map(p => ({ ...p, card: known ? OTHER : OWN }));
}
const OTHER = 'Other colours', EDGES = 'Corners', CORNER = ['top left', 'top right', 'bottom left', 'bottom right'];
// The colours that belong to a look, in its own cards. Which of the file's numbers a tint or flash is depends on where the material gets its corner colours from: the corners, or one base colour for all four.
function mainColours(n, m, slot) {
  const l = lookOf(n, slot); if (!l) return []; const { tone, see } = l.kept, card = baseOf(n, slot), own = (name, c, more) => asColour({ name, kind: 'RLMC', parts: RGB.map(i => [c + i, '']), card, ...more }), corner = (name, more) => m.matSrc[0] ? slot ? null : asColour({ name, kind: 'RLVC', parts: CORNERS, ...more }) : own(name, 0, more), out = [], flash = l.corners === 'flash';
  if (!l.base && card === 'Fill') out.push(own('Fill', 8, { role: 'fill' })); else if (l.colour === 'one') out.push(own('One colour', 8, { role: 'one' })); else { if (l.colour === 'corners') out.push(corner('Corner colours', { card })); if (l.colour === 'corners' ? tone === 'between' : !tone) out.push(l.colour === 'corners' || flash ? own('Dark parts', 4) : own('Flash', 4, { role: 'flash' })); if (l.colour === 'corners' ? tone === 'between' : tone !== 'raw') out.push(own('Light parts', 8)); }
  if (!/^(raw|none)$/.test(see)) out.push(asPart({ name: l.base ? 'Picture opacity' : 'Fill opacity', kind: 'RLMC', parts: [[11, 'Percent']], card })); if (l.corners !== 'none') out.push(corner(flash ? 'Flash' : 'Tint', { card: EDGES, ...(flash ? { role: 'flash' } : {}) })); return out.filter(Boolean); // (the frame of a window has no corner colours of its own)
}
/* Ripples: a noise picture that bends the others (looks.js). usesIn: everything a material does with its pictures, with the card each is in: {name, map, gen}. The main picture comes first. */
const pictured = n => n.type === 'pic1' || n.type === 'wnd1', RIPPLES = ['Ripple', 'Second ripple', 'Third ripple', 'Fourth ripple'], ripplesOf = (n, slot) => { const m = pictured(n) && matIn(n, slot); return m ? WC.looks.ripples(m).slice(0, 4) : []; };
const usesIn = (n, slot) => { const l = lookOf(n, slot); return [{ name: 'Picture', ...(l?.base || { map: 0, gen: 0 }) }, ...Object.keys(ROLES).filter(r => l?.[ROLES[r]]).map(r => ({ name: r, ...l[ROLES[r]] })), ...ripplesOf(n, slot).map((r, i) => ({ ...r, name: RIPPLES[i], ripple: r }))]; };
// Which of a material's placements a use of a picture has
const srtAt = (n, u, slot) => { const g = u && matIn(n, slot).gens[u.gen]; return g ? (g.mtx - 30) / 3 : -1; }, srtOf = (n, role) => srtAt(n, usesIn(n).find(u => u.name === role));
// Where a layer's pictures sit inside it, and what each is called. Besides the main one they can be a shine, a mask or the noise of a ripple.
function picturesOf(n, slot = 0) {
  const m = pictured(n) && matIn(n, slot); if (!m) return []; const maps = m.maps.slice(0, 4).map((_, j) => nth(n, j, slot)), U = usesIn(n, slot), places = m.srts.slice(0, 4).map((_, s) => (U.find(u => srtAt(n, u, slot) === s) || {}).name), names = [...new Set([...maps, ...U.map(u => u.name)])]; places.forEach((x, s) => { if (!x && maps[s] && !places.includes(maps[s])) places[s] = maps[s]; }); // (a placement that nothing uses goes with the picture of the same number)
  return names.flatMap(w => { const j = maps.indexOf(w), s = places.indexOf(w), c = 32 * s, ripple = U.find(u => u.name === w)?.ripple, x = ripple?.moves && m.isrts[ripple.mtx] ? 32 * ripple.mtx : -1, at = { card: w, sec: 'Looks', more: w === 'Picture' }, where_ = ripple ? 'Noise' : 'Position'; return [
    ...(x >= 0 ? [{ name: w + ' strength', label: 'Strength', kind: 'RLIM', parts: [[x + 3, 'Sideways %'], [x + 4, 'Up and down %']], unit: .01, times: true, ...at }, { name: w + ' direction', label: 'Direction', kind: 'RLIM', parts: [[x + 2, 'Degrees']], unit: 1, ...at }, ...(m.isrts[ripple.mtx][0] || m.isrts[ripple.mtx][1] || drifts(m, ripple.mtx) ? [{ name: w + ' push', label: 'Push by its green', kind: 'RLIM', parts: [[x, 'Right %'], [x + 1, 'Down %']], unit: .01, ...at }] : [])] : []),
    ...(j >= 0 ? [{ name: w + ' swaps', label: 'Which picture', kind: 'RLTP', parts: [[32 * j, '']], unit: 1, ...at, more: true }] : []), ...(s >= 0 ? [{ name: w + ' position', label: where_, kind: 'RLTS', parts: [[c, 'Right %', -.01], [c + 1, 'Up %', .01]], unit: .01, ...at }, { name: w + ' repeats', label: 'Repeats', kind: 'RLTS', parts: [[c + 3, 'Across'], [c + 4, 'Down']], unit: 1, times: true, ...at, more: true }, { name: w + ' rotation', label: 'Rotation', kind: 'RLTS', parts: [[c + 2, 'Degrees']], unit: 1, ...at, ...(ripple ? { more: true } : {}) }] : [])]; }).map(inSlot(slot)).map(withId);
}
// Is the part of a ripple that hardly any file uses moved by an animation?
const drifts = (m, i) => [scene().start, scene().loop].some(a => a?.tracks.some(t => t.kind === 'RLIM' && t.id === 'm:' + m.name && t.index === i && t.target < 2));
const nth = (n, j, slot) => usesIn(n, slot).find(u => u.map === j)?.name || ['First', 'Second', 'Third', 'Fourth'][j] + ' picture';
/* A window's pieces, by slot: 0 is the middle, and the rest are its frame in the file's order. With one picture that's the whole frame. piece: which one of each window the panel shows. */
const PARTS = ['Middle', 'Top left', 'Top right', 'Bottom left', 'Bottom right', 'Left', 'Right', 'Top', 'Bottom'], piece = new Map(), pieceName = (n, s) => s && n.frames.length === 1 ? 'Frame' : PARTS[s] || `Piece ${s}`, slotsOf = n => [0, ...(n.frames || []).map((_, i) => i + 1)], partOf = n => slotsOf(n).includes(piece.get(n.name)) ? piece.get(n.name) : 0;
const pieces = n => slotsOf(n).flatMap(s => [...coloursOf(n, s), ...picturesOf(n, s)].map(p => s ? { ...p, label: p.label || p.name, name: `${pieceName(n, s)}: ${p.name}` } : p));
const propsOf = n => [...PROPS.filter(p => !(p.id === 'RLPA.8' && n.type === 'pan1')), ...pieces(n).filter(p => mode === 'layout' || !ofMat(p.kind) || owns(n, p.slot))], ofMat = kind => /^RL(MC|TS|TP|IM)$/.test(kind), matName = (n, slot) => matIn(n, slot)?.name;
// Two layers can share a material. A keyframe for it only reaches the first of them, so the others have none.
const firstWith = (n, slot) => scene().owner.get(matName(n, slot))?.n, owns = (n, slot = 0) => { const o = scene().owner.get(matName(n, slot)); return o?.n.name === n.name && o.slot === slot; }, tid = (n, kind, slot) => !ofMat(kind) ? 'p:' + n.name : owns(n, slot) ? 'm:' + matName(n, slot) : '';
// The lane a track belongs in. What isn't in the list of properties gets one by its kind.
const flashOf = n => coloursOf(n).find(p => p.role === 'flash'), KINDS = { RLVI: 'Visible', RLMC: 'Colours', RLTS: 'Texture movement', RLTP: 'Picture swaps', RLIM: 'Ripple that isn’t used' };
const slotFor = t => t.id[0] === 'm' && scene().owner.get(t.id.slice(2))?.slot || 0;
function laneOf(t, n) {
  const at = slotFor(t), p = n && propsOf(n).find(p => p.kind === t.kind && (p.slot || 0) === at && p.parts.some(([i]) => i === (t.index << 5 | t.target))); if (p) return p;
  const [id, name] = t.kind === 'RLPA' ? t.target < 3 ? [POSITION, 'Position'] : t.target < 6 ? ['RLPA.5', 'Rotation'] : t.target < 8 ? ['RLPA.6', 'Scale'] : ['RLPA.8', 'Size'] : t.kind === 'RLVC' ? t.target === 16 ? [OPACITY, 'Opacity'] : ['RLVC', 'Corner colours'] : [t.kind + (at ? '@' + at : ''), (at && n ? pieceName(n, at) + ': ' : '') + (KINDS[t.kind] || t.kind)]; return { id, name };
}
const rest = (n, kind, i, slot) => kind === 'RLPA' ? n.srt[i] : kind === 'RLVI' ? n.flag & 1 : kind === 'RLMC' ? regOf(matIn(n, slot), i) : kind === 'RLTP' ? scene().layout.tex[matIn(n, slot).maps[i >> 5].tex] : kind === 'RLTS' ? matIn(n, slot).srts[i >> 5][i & 31] : kind === 'RLIM' ? matIn(n, slot).isrts[i >> 5][i & 31] : i < 16 ? n.vtx[i] : n.alpha;
const regOf = (m, i) => i < 4 ? m.matCol[i] : i < 16 ? m.regs[i - 4] : m.k[i - 16];
// Change a property's resting value in the layout
const settle = (d, n, kind, i, v, slot) => { d.lay = kind === 'RLMC' ? E.setMaterial(d.lay, matAt(n, slot), { [i]: v }) : kind === 'RLTP' ? E.setMap(d.lay, matAt(n, slot), i >> 5, v) : kind === 'RLTS' ? E.setTexture(d.lay, matAt(n, slot), { [i]: v }) : kind === 'RLIM' ? E.setRipple(d.lay, matAt(n, slot), { [i]: v }) : E.setPane(d.lay, n.sec, kind === 'RLPA' ? { srt: { [i]: v } } : kind === 'RLVI' ? { visible: !!v } : i < 16 ? { corners: { [i]: v } } : { alpha: v }); };
const now = (n, kind, i, f = frame(), slot) => WC.layoutValues(scene(), f, !P.playing).get(tid(n, kind, slot))?.[`${kind}${i >> 5}.${i & 31}`] ?? rest(n, kind, i, slot);
// Swapped pictures are names everywhere here, but an animation file keeps a list of names and says which one
const num = (a, kind, v) => { if (kind !== 'RLTP' || v === null) return v; const i = a.files.findIndex(x => x.toLowerCase() === v.toLowerCase()); return i < 0 ? a.files.push(v) - 1 : i; };
const steps_ = kind => /^RL(VI|TP)$/.test(kind);
// Does it change over time? A value that's only set, and the same in the intro and the loop, doesn't.
const moves = (S, n, p) => p.parts.some(([i]) => { const T = tracksOf(S, tid(n, p.kind, p.slot), p.kind, i), v = t => p.kind === 'RLTP' ? (S.start?.tracks.includes(t) ? S.start : S.loop).files[t.keys[0][1]] : t.keys[0][1]; return T.some(t => !E.flat(t)) || (T.length > 1 && v(T[0]) !== v(T[1])); });
// Has keyframes that do something, or that were made here
const alive = (n, p, S = scene()) => moves(S, n, p) || (mine.has(laneId(n.name, p.id)) && p.parts.some(([i]) => tracksOf(S, tid(n, p.kind, p.slot), p.kind, i).length));
const tracksOf = (S, id, kind, i) => [S.start, S.loop].filter(Boolean).map(a => E.track(a, id, kind, i)).filter(Boolean);
function frame() { const f = P.now() * FPS; return P.playing ? f : clamp(Math.round(f), 0, total()); }
const where = f => f < scene().startLen ? ['start', f] : ['loop', f - scene().startLen];
function seek(f) { P.seek(clamp(f, 0, total()) / FPS); }

// ---------- changing things ----------
const motion = f => f.kind === 'layout' || f.kind === 'animation', take = () => ({ list: doc().files[k], data: new Map(doc().files[k].filter(motion).map(f => [f, f.data])), layers: pick.layers, keys: pick.keys, key });
function rebuild(pictures) { const d = doc(), S = WC.makeScene(d.files[k], k); d.scenes[k] = S; d.checks[k] = WC.checkScene(S); if (pictures) R.setScene(S, images()); else R.S = S; }
function put(s, quiet) { const pictures = s.list !== doc().files[k]; doc().files[k] = s.list; for (const [f, d] of s.data) f.data = d; rebuild(pictures); if (!quiet) { pickLayers(...s.layers.filter(x => node(x))); pick.keys = mode === 'animation' ? s.keys : new Map(); key = pick.keys.size ? s.key : null; } }
// Run one change. d has the parsed animations (say d.touch('loop') after changing one), the layout's bytes, and the file list.
function step(fn) {
  const S = scene(), touched = new Set(), files = doc().files[k], d = { S, start: S.start, loop: S.loop, lay: S.layoutFile.data, files, touch: a => touched.add(a) }, had = { start: E.usedPictures(S.start), loop: E.usedPictures(S.loop) }; fn(d);
  for (const s of touched) E.dropPictures(d[s], had[s]); if (d.data) { if (S.startFile) S.startFile.data = d.data.start; S.loopFile.data = d.data.loop; } // data: whole files, already written
  if (touched.has('start')) S.startFile.data = E.writeAnim(S.startFile.data, d.start); if (touched.has('loop')) S.loopFile.data = E.writeAnim(S.loopFile.data, d.loop);
  S.layoutFile.data = d.lay; doc().files[k] = d.files; rebuild(d.files !== files);
}
// Some channels have more animations than the one shown here. Nothing may break those: they go by layer and material names, and are never rewritten.
const broken = name => new Error(`That would break this channel’s other animations. ${name ? `They use ${name} too` : 'Things would end up somewhere else in them'}, and they can’t be edited here yet.`), refuse = ids => { const name = E.uses(scene(), ids); if (name) A.fail(broken(name)); return !!name; };
// from: a drag's starting point, which every move of the drag starts over from. still: this isn't supposed to change how anything looks
function edit(fns, from, still) {
  began = null; const back = from || take(); if (from) put(from, true); else { undo.push(back); redo = []; } const S = scene();
  try { for (const fn of [fns].flat()) step(fn); if (S.others.length) { const name = E.clash(S, scene()); if (name || (still && E.shifts(S, scene()))) throw broken(name); } A.clear(); } catch (e) { put(back, true); if (!from) undo.pop(); A.fail(e); refresh(); return false; } refresh(); if (began) tell(`${began.who} had no ${began.what} keyframe there yet, so the old value got one at the start${began.s === 'loop' && scene().startLen ? ' of the loop' : ''} too.`); return true;
}
function travel(a, b) { const s = a.pop(); if (!s) return; b.push(take()); put(s); refresh(); }
// An edit that may turn out to change nothing. Then there's nothing to undo either.
const untouched = b => doc().files[k] === b.list && [...b.data].every(([f, d]) => f.data === d);
function tryEdit(fns) { const later = redo; if (!edit(fns)) return false; if (!untouched(undo[undo.length - 1])) return true; undo.pop(); redo = later; buttons(); return false; }
function refresh() { tell(''); keep(() => { tree(); lengths(); timeline(); panel(); }); buttons(); A.sizes(); P.draw(); }
// Everything is made anew after each change. This gives the keyboard's place back to whatever took over from the control that had it.
const BOXES = '#ssteps, #stree, #sacts, #sprops, #stl, #slens, #skey, #slist', idIn = x => x.dataset.id || x.getAttribute('aria-label') || x.labels?.[0]?.textContent || x.textContent, alike = (box, id) => [...box.querySelectorAll('button, input, select, textarea, summary')].filter(x => idIn(x) === id);
const placeOf = a => { const box = a?.closest(BOXES), id = box && idIn(a); return box && [box, id, alike(box, id).indexOf(a)]; }, goBack = at => alike(at[0], at[1])[at[2]]?.focus({ preventScroll: true });
function keep(fn) { const a = document.activeElement, at = a?.matches(':focus-visible') && placeOf(a); fn(); if (at && !a.isConnected) goBack(at); }
const segment = (d, s) => { d.touch(s); return d[s]; };
// n: which layer. from: a drag's starting values
function change(prop, i, to, from, n = node()) {
  if (!n) return () => {}; const { kind, max, slot } = prop; if (prop.role === 'letters') return both_(n, prop, i, to, from); if (mode === 'animation') mine.add(laneId(n.name, prop.id)); if (max) to = clamp(to, 0, max); const f = frame();
  if (mode === 'animation') { const was = from ? from.was[i] : now(n, kind, i, f, slot), [s, x] = where(f); const id = tid(n, kind, slot); return d => { const a = segment(d, s), old = num(a, kind, was), v = num(a, kind, to); if (x > 0 && Math.abs(v - old) > 1e-4 && !prop.parts.some(([j]) => E.track(a, id, kind, j))) began ||= { who: n.name, what: prop.name.toLowerCase(), s }; E.setValue(a, id, kind, i, x, v, old); }; }
  return d => {
    const L = d.S.layout.panes.find(p => p.name === n.name), old = now(L, kind, i, f, slot), times = prop.times && Math.abs(old) > 1e-3, go = v => { v = times ? v * to / old : v + to - old; return max ? clamp(v, 0, max) : v; };
    for (const s of ['start', 'loop']) { const t = d[s] && E.track(d[s], tid(n, kind, slot), kind, i); if (!t) continue; if (steps_(kind) || prop.colour) { if (E.flat(t)) { d.touch(s); const v = num(d[s], kind, to); t.keys = t.keys.map(q => [q[0], v, 0]); } continue; } d.touch(s); t.keys = t.keys.map(([x, v, m]) => [x, go(v), times ? m * to / old : m]); }
    settle(d, L, kind, i, steps_(kind) ? to : go(rest(L, kind, i, slot)), slot);
  };
}
// Letters and their edges stay one colour when they are one, or when they still are what the Wii takes for one colour: see-through black and solid white
function both_(n, p, i, to, from) {
  const c = i - 8, f = frame(), V = [4, 8].map(b => [0, 1, 2, 3].map(j => now(n, 'RLMC', b + j, f))), one = RGB.every(j => V[0][j] === V[1][j]), raw = V.flat().every((v, j) => v === (j < 4 ? 0 : 255)), own = { ...p, role: '' }, F = [change(own, i, to, from, n)]; if (one) F.push(change({ ...own, id: 'RLMC.4', parts: RGB.map(j => [4 + j, '']) }, 4 + c, to, from, n));
  return d => { for (const f of F) f(d); if (raw) d.white = [...(d.white || []), [n, c, to]]; if (raw && d.white.length === 3) for (const [, j, v] of d.white) if (mode === 'animation') { const [s, x] = where(f); E.setValue(segment(d, s), tid(n, 'RLMC'), 'RLMC', 4 + j, x, v, 0); } else settle(d, n, 'RLMC', 4 + j, v); };
}
// The same change for several layers, as one step for edit()
const changeAll = (ns, prop, i, to) => { const F = ns.map(n => change(prop, i, to, null, n)); return d => { for (const f of F) f(d); }; };
const INTRO = 120; // frames, two seconds
const addIntro = d => { d.files = A.withIntro(k, E.introFor(d.S, INTRO), d.S.loopFile.data); }, dropIntro = d => { d.files = A.withIntro(k, null, E.withoutIntro(d.S)); };

// ---------- effects: they only write ordinary keyframes ----------
const into = (kind, i, list) => ({ enter: true, make: (cur, n) => list(cur(kind, i), n).map(([t, v]) => [kind, i, t, v]) });
const far = () => k === 'banner' ? [650, 480] : [140, 100], wave = (kind, i, size) => ({ make: (cur, L, turns) => { const c = cur(kind, i), o = []; for (let j = 0; j < turns; j++) o.push([kind, i, j * L / turns, c], [kind, i, (j + .5) * L / turns, size(c)]); return [...o, [kind, i, L, c]]; } });
const EFFECTS = {
  'Paint in': { ...into('RLTS', 32, (c, n) => [[0, 1], [n, -1]]), second: 'Mask', how: 'out' },
  'Shine across': { enter: true, out: true, second: 'Shine', how: 'linear', make: (cur, n) => [['RLTS', 32, 0, 1], ['RLTS', 32, n, -1]] },
  'Flash white': { enter: true, out: true, flash: true, len: 12, how: 'linear', make: (cur, n, turns, L) => flashOf(L).parts.flatMap(([i]) => { const { kind } = flashOf(L), c = cur(kind, i); return [[kind, i, -1, c], [kind, i, 0, 255], [kind, i, n, c]]; }) },
  'Fade in': into('RLVC', 16, (c, n) => [[0, 0], [n, c || 255]]), 'Fade out': { enter: true, out: true, make: (cur, n) => [['RLVC', 16, 0, cur('RLVC', 16)], ['RLVC', 16, n, 0]] },
  'Slide in from the left': into('RLPA', 0, (c, n) => [[0, c - far()[0]], [n, c]]), 'Slide in from the right': into('RLPA', 0, (c, n) => [[0, c + far()[0]], [n, c]]), 'Slide in from the top': into('RLPA', 1, (c, n) => [[0, c + far()[1]], [n, c]]), 'Slide in from the bottom': into('RLPA', 1, (c, n) => [[0, c - far()[1]], [n, c]]),
  'Pop in': { enter: true, make: (cur, n) => [6, 7].flatMap(i => { const c = cur('RLPA', i) || 1; return [['RLPA', i, 0, 0], ['RLPA', i, n * .7, c * 1.12], ['RLPA', i, n, c]]; }) },
  'Bob, over and over': wave('RLPA', 1, c => c + (k === 'banner' ? 8 : 3)), 'Pulse, over and over': { make: (...a) => [...wave('RLPA', 6, c => c * 1.06).make(...a), ...wave('RLPA', 7, c => c * 1.06).make(...a)] },
  'Spin, over and over': { how: 'linear', times: () => 1, make: (cur, L, turns) => [['RLPA', 5, 0, cur('RLPA', 5)], ['RLPA', 5, L, cur('RLPA', 5) + 360 * turns]] } };
// last: the effect that was just added, so that its times can still be changed. span: its first and last frame, counted from the start of the intro.
function effect(name) {
  const ns = pickedLayers(), fx = EFFECTS[name]; if (!ns.length || !fx) return; last = { flash: fx.flash ? ns.filter(n => !flashOf(n)) : [], name, fx, ns, fresh: fx.enter && !fx.out && k === 'banner' && !scene().startFile && !scene().others.length, second: fx.second ? ns.filter(n => !lookOf(n)?.[ROLES[fx.second]]) : [], f: Math.round(frame()), span: null, turns: 0, from: take() };
  undo.push(last.from); redo = []; if (!runEffect(last)) { undo.pop(); last = null; panel(); return; } for (const n of ns) { openRows.add(n.name); if (auto === n.name) auto = null; } show_(last.span[0]); P.play(); $('sprops').querySelector('.fxbox')?.scrollIntoView({ block: 'nearest' });
}
function runEffect(l) {
  const { fx, ns, fresh } = l, steps = [...l.second.map(n => giveSecond(n, fx.second)), ...l.flash.map(n => relook(n, 0, l => { l.corners = 'flash'; }))]; if (fresh) steps.push(addIntro);
  steps.push(d => {
    const { S } = d, all = S.startLen + S.loopLen; let s = 'loop', at = 0, len = S.loopLen;
    if (l.span) { const [a, b] = l.span; s = S.start && a < S.startLen ? 'start' : 'loop'; const off = s === 'start' ? 0 : S.startLen, end = s === 'start' ? S.startLen - 1 : S.loopLen; at = clamp(a - off, 0, end - 2); len = clamp(b - off, at + 2, end) - at; }
    else if (fx.enter) { [s, at] = fresh ? ['start', 0] : where(Math.min(l.f, all - 1)); if (S.start && !fx.out && s === 'loop') [s, at] = ['start', 0]; const end = s === 'start' ? S.startLen - 1 : S.loopLen; len = Math.min(fx.len || 30, end); at = Math.min(at, end - len); }
    if (!l.turns) l.turns = fx.times ? fx.times() : Math.max(1, Math.round(len / 120)); const off = s === 'start' ? 0 : S.startLen, until = off + at + (fx.enter && !fx.out ? len : 0); l.span = [off + at, off + at + len]; l.part = s;
    for (const n of ns) { const off2 = fx.second ? 32 * (srtOf(n, fx.second) - 1) : 0, at_ = (kind, i) => kind === 'RLTS' ? i + off2 : i, cur = (kind, i) => now(n, kind, at_(kind, i), until), by = new Map(); // (a shine or mask isn't always the second picture)
    for (const [kind, i, t, v] of fx.make(cur, len, l.turns, n)) { const id = kind + i; if (!by.has(id)) by.set(id, [kind, i, []]); const list = by.get(id)[2], x = at + Math.round(t); if (x >= 0 && (!list.length || x > list[list.length - 1][0])) list.push([x, v]); }
    for (const [kind, i, list] of by.values()) E.ramp(segment(d, s), tid(n, kind), kind, at_(kind, i), list, fx.how); }
  });
  return edit(steps, l.from);
}
// The times of the effect that was just added. They go away once anything else is changed.
function effectBox() {
  const l = last; if (!l || undo[undo.length - 1] !== l.from || l.ns.map(n => n.name).join() !== pick.layers.join() || mode !== 'animation') return []; const part = !scene().startFile ? 'the end' : l.part === 'start' ? 'the end of the intro' : 'the end of the loop';
  const again = () => { if (P.playing) P.pause(); dropKeys(); runEffect(l); show_(l.span[0]); P.play(); }, field = (text, x) => boxed(labelled(x, `${l.name}: ${text.toLowerCase()}`), text.replace(/, s$/, '')), when = (text, f, fn) => field(text, timeBox('', f, v => { fn(Math.max(0, v)); again(); }));
  return [el('div', { className: 'fxbox' }, el('b', { textContent: l.name }), el('div', { className: 'vals', title: `It can last until ${part}.` }, when('From, s', l.span[0], a => { const len = l.fx.enter ? l.span[1] - l.span[0] : 0; l.span = [a, len ? a + len : l.span[1]]; }), when('To, s', l.span[1], b => { l.span[1] = b; }), ...(l.fx.enter ? [] : [field('Times', typed('', l.turns, v => { l.turns = clamp(Math.round(v), 1, 200); again(); }, { min: 1, step: 1 }))])))];
}
function show_(f) { seek(f); fit(f); timeline(); }

// ---------- layers ----------
const texOf = (n, j = mainMap(n), slot = 0) => { const x = matIn(n, slot)?.maps[j], t = x && scene().layout.tex[x.tex]; return t && doc().files[k].find(f => f.kind === 'picture' && f.name.toLowerCase() === t.toLowerCase()); };
const KIND = { pan1: 'Group', pic1: 'Picture', txt1: 'Text', wnd1: 'Window', bnd1: 'Area' };
// Every layer the way both lists show them, front to back and a group before what's in it: [layer, how deep]
const order = () => { const L = scene().layout, out = [], walk = (n, deep) => { out.push([n, deep]); for (const c of [...n.kids].reverse()) walk(c, deep + 1); }; if (L.root) walk(L.root, 0); return out; }, hidden = n => line(n).some(p => hide.has(p.name));
// A file's picture, small
function mini(f) {
  const pic = el('span', { className: 'mini' }); if (f?.shown) { const q = Math.min(1, 56 / Math.max(f.shown.w, f.shown.h)), c = el('canvas', { width: Math.max(1, f.shown.w * q), height: Math.max(1, f.shown.h * q) }), had = f.mini || (f.mini = new Map()); let src = had.get(f.shown); if (!src) { had.clear(); src = el('canvas', { width: f.shown.w, height: f.shown.h }); src.getContext('2d').putImageData(new ImageData(f.shown.data, f.shown.w, f.shown.h), 0, 0); had.set(f.shown, src); } c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); pic.append(c); } return pic;
}
const tongue = n => { const L = langsOf(n); return L.length > 1 ? `${L.length} languages` : langName(L[0]); };
function tree() {
  const S = scene(), at = $('stree').scrollTop;
  $('stree').replaceChildren(...order().map(([n, deep]) => {
    const pic = mini(texOf(n) || (n.type === 'wnd1' ? texOf(n, 0, 1) : null)), no = foreign(n);
    const b = el('button', { className: 'layer', title: 'Drag it between others to move it, or onto another to group them. Shift-click to pick several. Double-click to rename.', onclick: e => { const more = e.shiftKey || e.metaKey || e.ctrlKey, again = !more && tap?.layer === n.name && e.timeStamp - tap.t < 450; tap = { layer: n.name, t: e.timeStamp }; select(n.name, more); if (again && $('sname')) { $('sname').focus(); $('sname').select(); } } }, ...(/^(pan1|bnd1)$/.test(n.type) ? [] : [pic]), el('span', { className: 'lname', textContent: n.name }), ...(no ? [el('small', { className: 'tongue', textContent: tongue(no) })] : n.type === 'pic1' ? [] : [el('small', { textContent: KIND[n.type] })])); if (no) b.title = `Not shown in the language you’re looking at: ${no === n ? 'it' : no.name} is only for ${list_(langsOf(no).map(langName))}. ${b.title}`; b.style.paddingLeft = 6 + deep * 12 + 'px'; b.dataset.id = n.name; b.setAttribute('aria-pressed', n.name === sel || also.has(n.name));
    const off = hide.has(n.name), eye = el('button', { className: 'eye' + (off ? ' off' : ''), title: off ? 'Show again' : 'Hide while editing. The channel itself doesn’t change.', textContent: off ? '○' : '●', onclick: () => { for (const x of pick.layers.includes(n.name) ? pick.layers : [n.name]) if (off) hide.delete(x); else hide.add(x); keep(() => { tree(); timeline(); panel(); }); P.draw(); } }); eye.dataset.id = 'eye:' + n.name; eye.setAttribute('aria-label', `${off ? 'Show' : 'Hide'} ${n.name} while editing`); const li = el('li', { className: (n.name === point ? 'pointed' : '') + (no ? ' foreign' : '') }, b, eye); li.dataset.name = n.name; return li;
  })); $('stree').scrollTop = at; $('sothers').textContent = WC.othersNote(S); $('sothers').hidden = !S.others.length; layerActs();
}
// What can be done with the picked layers, under the list
function layerActs() {
  const ns = pickedLayers(), many = ns.length > 1, root = scene().layout.root, some = ns.some(n => n !== root), no = !ns.some(copies), b = (id, text, name, onclick, title, disabled) => labelled(el('button', { className: 'small', id, textContent: text, onclick, title, disabled: !!disabled }), name), why = many ? noGroup() : ns[0]?.type === 'pan1' && some ? noUngroup(ns[0]) : '';
  $('sacts').replaceChildren(...(many ? [b('sjoin', 'Group', 'Group', group, why || 'Move and animate them as one', why)] : ns[0]?.type === 'pan1' && some ? [b('sungroup', 'Ungroup', 'Ungroup', ungroup, why || 'Take the group away and keep what’s in it', why)] : []),
    el('div', {}, b('sforward', 'Forward', 'Forward', () => restack(1), 'In front of the next layer', !restack(1, true)), b('sback', 'Back', 'Back', () => restack(-1), 'Behind the layer before it', !restack(-1, true)), b('scopy', 'Copy', many ? 'Copy layers' : 'Copy layer', copy, no ? noCopy : `A copy just in front of ${many ? 'each' : 'it'}, with what’s in it and its animation (${MOD}D)`, no), b('sdelete', 'Delete', many ? 'Delete layers' : 'Delete layer', remove, `Delete ${many ? 'these layers' : 'this layer'} and what’s in ${many ? 'them' : 'it'}, with all keyframes`, !some)));
}
function select(name, more) {
  if (more || name !== sel || picked() > 1) dropKeys(); if (more && sel && (name !== sel || also.size)) pickLayers(...also.has(name) ? pick.layers.filter(x => x !== name) : [...pick.layers, name]); else { pickLayers(...name ? [name] : []); if (auto) openRows.delete(auto); auto = name && !openRows.has(name) ? name : null; if (name) openRows.add(name); }
  keep(() => { tree(); timeline(); panel(); }); P.draw(); for (const x of [$('slane'), $('stl').querySelector('.tlayer.on')]) x?.scrollIntoView({ block: 'nearest' }); reveal(); }
const reveal = () => $('stree').querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
// Pointing at a row in either list marks the layer in the other one, and on the picture
function pointAt(name) { if (point === name || hold || lift?.on) return; point = name; for (const x of [...$('stree').children, ...$('stl').querySelectorAll('.tlayer')]) x.classList.toggle('pointed', (x.dataset.name ?? x.dataset.row) === name); if (k && geo) overlay(); }

// ---------- the values panel ----------
/* Sections, always in this order. One with nothing in it for a layer isn't there. What a section holds says so itself: the properties (sec, in PROPS, coloursOf and picturesOf) and what can't be animated (setsOf).
   fields: what sync() keeps up to date. folds: which sections, and which folded parts of cards, are open. */
const SECTIONS = ['Place', 'Showing', 'Text', 'Window', 'Looks', 'Effects']; let fields = [], folds = new Set(SECTIONS);
// The letter inside a field. The whole word is in its tooltip, and what a screen reader says
const LETTERS = { 'Width %': 'W', 'Height %': 'H', Width: 'W', Height: 'H', Degrees: '°', Percent: '%', Back: '↕', Sideways: '↔', 'Right %': '→', 'Up %': '↑', Across: '→', 'Across %': '→', Down: '↓', 'Down %': '↓', 'Sideways %': '↔', 'Up and down %': '↕', 'Top left': '↖', 'Top right': '↗', 'Bottom left': '↙', 'Bottom right': '↘', Before: '◂', After: '▸', Letters: '↔', Lines: '↕', Left: '←', Right: '→', Top: '↑', Bottom: '↓' };
const boxed = (x, text) => { const t = LETTERS[text] || text; return el('label', { className: 'num' + (t.length > 1 ? ' long' : ''), title: text }, el('i', { textContent: t, ariaHidden: 'true' }), x); };
const hex = v => '#' + v.map(x => clamp(Math.round(x), 0, 255).toString(16).padStart(2, '0')).join('');
function colourBox(p, ns, moving, corner) {
  const x = el('input', { type: 'color', title: p.role === 'flash' ? 'Added on top. Black: nothing. White: the whole picture turns white.' : p.card === OTHER ? 'One of the colours this layer is mixed from.' : p.sec === 'Text' ? 'Each letter goes from the top colour to the bottom one.' : p.role === 'letters' ? 'Colours all letters, on top of their top and bottom colour. White: nothing changes.' : p.role === 'rim' ? 'The soft edge around each letter.' : p.role === 'fill' ? 'The colour of the box.' : p.role === 'one' ? 'The whole shape gets this colour.' : p.id === 'RLMC.8' ? 'What the picture’s white turns into. White: nothing changes. Black: the picture goes dark.' : 'White: nothing changes. Anything else colours the picture.', disabled: mode === 'layout' && moving, onchange: e => { const v = RGB.map(i => parseInt(e.target.value.slice(1 + 2 * i, 3 + 2 * i), 16)), fns = (corner === undefined ? p.parts : p.parts.slice(3 * corner, 3 * corner + 3)).map(([i], j) => changeAll(ns, p, i, v[j % 3])); edit(d => { for (const f of fns) f(d); }); } }); x.setAttribute('aria-label', corner === undefined ? p.name : `${p.name}: ${CORNER[corner]}`); x.dataset.id = p.id + (corner === undefined ? '' : ':' + CORNER[corner]); fields.push({ x, p, ns, colour: true, corner }); return x;
}
function pictureBox(p, ns, moving) {
  const [[i]] = p.parts, off = mode === 'layout' && moving, x = el('select', { disabled: off, onchange: e => edit(changeAll(ns, p, i, e.target.value)) }); x.setAttribute('aria-label', p.name); x.dataset.id = p.id; fields.push({ x, p, i, ns, pic: true });
  return el('div', { className: 'which' }, x, ...(off ? [] : [A.pickFile('New', async file => { const part = k, who = pick.layers.join('|'), f = await A.newPicture(k, file); if (!f || k !== part || pick.layers.join('|') !== who) return; f.part = k; const set = changeAll(ns, p, i, f.name); edit(d => { d.files = [...d.files, f]; set(d); }); }, { accept: 'image/*', label: `${p.name}: use a new picture`, title: mode === 'layout' ? 'Show another picture here. This one stays in the list of pictures.' : 'Change to a new picture at this moment' })]));
}
// What the picked layers have in common. For one layer that's everything it has.
const shared = ns => propsOf(ns[0]).filter(p => ns.slice(1).every(n => propsOf(n).some(q => q.id === p.id && q.name === p.name))), names_ = (L, max = 6) => L.slice(0, max).join(', ') + (L.length > max ? ` and ${L.length - max} more` : '');
// A property's row: its diamond, its name and its fields
function propRow(p, ns) {
  const S = scene(), many = ns.length > 1, on = ns.filter(n => moves(S, n, p)), moving = on.length > 0, inputs = p.colour ? [colourBox(p, ns, moving)] : p.kind === 'RLTP' ? [pictureBox(p, ns, moving)] : p.parts.map(([i, text, unit = p.unit]) => {
    const box = p.kind === 'RLVI', x = el('input', box ? { type: 'checkbox', onchange: e => edit(changeAll(ns, p, i, e.target.checked ? 1 : 0)) } : { type: 'number', step: 'any', onchange: e => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) edit(changeAll(ns, p, i, v * unit)); else sync(); } }); if (box && mode === 'layout' && moving) x.disabled = true;
    x.setAttribute('aria-label', p.parts.length > 1 ? `${p.name}: ${text}` : p.name); x.dataset.id = p.id + ':' + i; fields.push({ x, p, i, ns, box, unit }); return box ? x : boxed(x, text);
  });
  const mark = el('button', { className: 'kf', onclick: () => toggleKey(pick.layers, p) }); mark.dataset.id = 'key:' + p.id; fields.push({ mark, p, ns });
  const four = p.colour && p.parts.length > 3 ? [el('div', { className: 'four', title: 'One colour for each corner' }, el('small', { textContent: 'Corners' }), ...[0, 1, 2, 3].map(c => colourBox(p, ns, moving, c)))] : [], dull = p.id === OPACITY ? ns.filter(n => !fades(n)) : [];
  const notes = [...(mode === 'layout' && moving ? [saying(p, on)] : []), ...(dull.length ? [el('small', { className: 'moves', textContent: many ? `Does little or nothing for ${names_(dull.map(n => n.name), 3)}` : ns[0].type === 'pan1' ? 'Does nothing while “Opacity fades everything in it” is off' : 'This look ignores it, except that 0 hides the layer' })] : !many && (p.id === OPACITY || p.id === PICTURE_OPACITY) && draws(ns[0]) ? [clashing(p, ns)] : [])];
  return el('div', { className: 'prop' + (dull.length === ns.length ? ' dull' : '') }, ...(mode === 'animation' ? [mark] : []), el('b', { textContent: p.label || p.name }), el('div', { className: 'vals' + (p.wide ? ' grid' : '') }, ...inputs), ...notes, ...four);
}
// A layer has two opacities, and either can hide it. The row of the one that doesn't says so.
const clashing = (p, ns) => { const clash = el('small', { className: 'moves' }); fields.push({ clash, p, ns }); return clash; };
function otherOpacity(n, p, read, V) {
  const own = read(n, prop(OPACITY), 16) > .5, L = propsOf(n).find(q => q.id === PICTURE_OPACITY), pic = faint(n, V) > .002, no = name => `${name} is 0, so it doesn’t show`; return p.id === OPACITY ? own && !pic ? no(L?.name || 'Picture opacity') : '' : pic && !own ? no('Opacity') : '';
}
/* A part of the panel that opens and closes. sum: what its heading says while it's closed (always: also when it's open), made by sync(). Its name is what the tests and the keyboard know it by. */
function fold(name, body, { label = name, sum, always } = {}) {
  const say = el('span', { className: 'sum' + (always ? ' always' : '') }), head = el('summary', {}, el('span', { textContent: label }), say), d = el('details', { className: 'fold', open: folds.has(name), ontoggle: () => { if (d.open) folds.add(name); else folds.delete(name); } }, head, el('div', { className: 'inner' }, ...body)); head.dataset.id = 'fold:' + name; d.dataset.fold = name; if (sum) fields.push({ sum: say, say: sum }); return d;
}
// The headings of closed parts. A ◇ says that something in there moves.
const anyAlive = (ns, L) => mode === 'animation' && L.some(p => ns.some(n => alive(n, p))) ? '◇ ' : '';
function sumOf(sec, ns, list) {
  const n = ns[0], one = (read, id, i, pc = 1) => { const p = list.find(p => p.id === id), V = ns.map(n => read(n, p, i)); return V.every(v => Math.abs(v - V[0]) < 1e-3) ? String(+(V[0] / pc).toFixed(pc === 1 ? 1 : 0) + 0) : '…'; }, has = id => list.some(p => p.id === id), move = anyAlive(ns, list);
  return sec === 'Place' ? read => `${move}X ${one(read, POSITION, 0)}, Y ${one(read, POSITION, 1)}${has('RLPA.8') ? ` · ${one(read, 'RLPA.8', 8)} × ${one(read, 'RLPA.8', 9)}` : ''}` : sec === 'Text' ? () => move + (ns.length > 1 ? '' : n.text.replace(/\s+/g, ' ')) : sec === 'Showing' ? read => { const V = ns.map(n => !!read(n, prop(VISIBLE), 0)); return move + (V.every(v => !v) ? 'not visible' : V.some(v => !v) ? 'some not visible' : n.type === 'pan1' && ns.length === 1 && !fades(n) ? 'visible' : one(read, OPACITY, 16, 2.55) + '%'); } : null;
}
function panel() { values(); steps?.render(); }
function values() {
  const ns = pickedLayers(), n = ns[0], many = ns.length > 1, S = scene(), box = $('sprops'); fields = []; asking(); if (chosen.length && mode === 'animation' && (!n || picked() > 1 || chosen[0].r.name !== sel)) return keyPanel(box); if (!n) { box.replaceChildren(el('p', { className: 'note', textContent: mode === 'layout' ? 'Click something in the picture, or pick a layer.' : 'Click something in the picture, or pick a layer. Then move it, and it gets a keyframe at this moment.' })); return; }
  const root = n === S.layout.root, slot = many ? 0 : partOf(n), props = shared(ns).filter(p => !ofMat(p.kind) && !p.slot ? !(slot && p.sec === 'Looks') : (p.slot || 0) === slot), sets = mode === 'layout' ? sharedSets(ns, slot) : [], items = props.map(p => ({ id: p.id, sec: p.sec, card: p.card, more: p.more, row: propRow(p, ns) })); for (const x of sets) { const at = x.main ? items.findIndex(q => q.card === x.card) : x.before ? items.findIndex(q => q.id === x.before) : -1, it = { id: x.id, sec: x.sec, card: x.card, more: x.more, head: x.head, row: setRow(x, ns) }; if (at < 0) items.push(it); else items.splice(at, 0, it); }
  const BODY = {
    Place: rows => [...(many ? [moveBox()] : []), ...rows, ...insideBox(ns)],
    Looks: () => [...(many ? [] : partBox(n, slot)), ...looks(ns, props, items, slot)],
    Window: rows => [...rows, ...windowNotes(ns)],
    Effects: () => mode === 'animation' ? [effectRow(ns), ...effectBox()] : [] };
  const parts = SECTIONS.map(sec => { const L = items.filter(x => x.sec === sec).map(x => x.row), body = BODY[sec] ? BODY[sec](L) : L; return body.length ? fold(sec, body, sec === 'Looks' ? { ...(n.frames?.length && !many ? { label: `Looks of: ${pieceName(n, slot).toLowerCase()}` } : {}), sum: read => looksName(ns, props, slot, read), always: true } : { sum: sumOf(sec, ns, props.filter(p => p.sec === sec)) }) : null; }).filter(Boolean);
  const title = many ? el('h3', { textContent: `${ns.length} layers` }) : root ? el('h3', { textContent: n.name }) : el('input', { id: 'sname', value: n.name, maxLength: 16, title: 'Rename', autocomplete: 'off', spellcheck: false, onchange: e => rename(e.target.value), onkeydown: e => { if (e.key === 'Enter') e.target.blur(); } }); if (!root && !many) title.setAttribute('aria-label', 'Name');
  const mark = (cls, text) => [el('i', { className: 'kf ' + cls, ariaHidden: 'true' }), text], still = !props.some(p => ns.some(n => moves(S, n, p)));
  box.replaceChildren(el('div', { className: 'ptitle' }, title, ...(many ? [] : [el('small', { textContent: KIND[n.type] })])), ...(many ? [el('p', { className: 'note', textContent: `${names_(pick.layers)}. A value you type here goes to all of them.` })] : []), el('p', { className: 'note', id: 'snote', hidden: true }),
    mode === 'animation' ? el('p', { className: 'note', id: 'skf' }, ...mark('on', 'here'), ...mark('live', 'moves'), ...mark('', 'still')) : el('p', { className: 'note', textContent: still ? 'Changes are for good.' : many ? 'Their keyframes move with them.' : 'Its keyframes move with it.' }), ...(mode === 'animation' && chosen.length ? [keyBox()] : []), ...parts); sync();
}
// Which group they sit in
function insideBox(ns) {
  const S = scene(), n = ns[0], inner = new Set(), dig = p => { inner.add(p.name); p.kids.forEach(dig); }; ns.forEach(dig); const homes = S.layout.panes.filter(p => p.type === 'pan1' && !inner.has(p.name)), one = ns.every(m => m.parent === n.parent); if (mode !== 'layout' || inner.has(S.layout.root?.name) || homes.length < 2) return [];
  return [choice('Inside', [...(one ? [] : [['', 'Several']]), ...homes.map(p => [p.name, p === S.layout.root ? 'Nothing, on its own' : p.name])], one ? n.parent.name : '', v => relocate(pick.layers, v, 'into'), 'shome')];
}
function effectRow(ns) {
  const fits = (x, n) => (!(EFFECTS[x].flash || EFFECTS[x].second) || owns(n)) && (!EFFECTS[x].flash || flashOf(n) || canAdd(n, 'flash')) && (!EFFECTS[x].second || (n.type === 'pic1' && (lookOf(n)?.[ROLES[EFFECTS[x].second]] || canAdd(n, ROLES[EFFECTS[x].second])))); return choice('Add effect', [['', 'Choose…'], ...Object.keys(EFFECTS).filter(x => ns.every(n => fits(x, n))).map(x => [x, x])], '', effect, 'sfx');
}
/* Looks: a card for the base, which is the picture or the fill, and one for each other picture. What a card hardly ever needs is folded away in it, and colours that belong to none come last.
   slot: which of the layer's materials. */
const cardsOf = (ns, props, slot) => {
  const n = ns[0], m = matIn(n, slot), l = ns.length < 2 && m && draws(n) && lookOf(n, slot), out = props.filter(p => p.sec === 'Looks').map(p => p.card).filter(x => x !== OTHER); if (l === false || !m || !draws(n) || ns.length > 1) return [...new Set(out)].map(name => ({ name }));
  const pics = pictured(n) ? m.maps.slice(0, 4).map((_, j) => ({ name: nth(n, j, slot), j })) : [], first = l ? [] : [{ name: OWN }], main = pics.find(x => x.name === 'Picture') || (l ? { name: baseOf(n, slot), j: 0 } : null), rest = pics.filter(x => x !== main), role = r => rest.filter(x => x.name === r); return [...first, ...(main ? [main] : []), ...ripplesOf(n, slot).map((_, i) => rest.find(x => x.name === RIPPLES[i]) || { name: RIPPLES[i] }), ...role('Shine'), ...role('Mask'), ...rest.filter(x => !ROLES[x.name] && !RIPPLES.includes(x.name)), ...(l && l.corners !== 'none' && n.type !== 'txt1' && !(slot && m.matSrc[0]) || out.includes(EDGES) ? [{ name: EDGES }] : [])];
};
// A white tint and a black flash do nothing, so they're only mentioned when they move
const looksName = (ns, props, slot, read) => cardsOf(ns, props, slot).map(x => x.name).filter(x => { const p = x === EDGES && props.find(p => p.card === EDGES); return !p || ns.some(n => moves(scene(), n, p) || p.parts.some(([i]) => Math.abs(read(n, p, i) - (p.role === 'flash' ? 0 : 255)) > .5)); }).join(' + ');
// Who else has the same material
const sharers = (n, slot) => { const all = E.usersOf(scene().layout, matAt(n, slot)); return [...new Set(all.map(u => u.n.name))].filter(x => x !== n.name || all.filter(u => u.n.name === x).length > 1).map(x => x === n.name ? 'another part of it' : x); };
function looks(ns, props, items, slot = 0) {
  const n = ns[0], many = ns.length > 1, mat = !many && draws(n) && matIn(n, slot), l = mat && lookOf(n, slot), still = mode === 'layout', mine_ = items.filter(x => x.sec === 'Looks'), poor = mode === 'animation' ? ns.filter(n => matName(n, slot) && !owns(n, slot)) : [], out = [];
  if (asking()) out.push(el('div', { className: 'ask', role: 'alert' }, el('span', { textContent: ask.text }), press('Remove', () => { const { step } = ask; ask = null; edit(step); }, 'Undo brings all of it back'), press('Leave it', () => { ask = null; panel(); })));
  const with_ = mat ? sharers(n, slot) : []; if (poor.length && many) out.push(el('p', { className: 'note', textContent: `${names_(poor.map(n => n.name), 3)} can’t have keyframes for colours and pictures, because another layer shares them.` }));
  if (with_.length && (still || poor.length)) out.push(el('div', { className: 'shares' }, el('p', { className: 'note', textContent: still ? `Also changes ${names_(with_, 3)}.` : `Its colours and pictures are shared with ${firstWith(n, slot)?.name}. Keyframes for them only work on that layer.` }), ...[press('Make its own copy', () => ownCopy(n, slot), 'From then on its colours, pictures and looks are its own')]));
  cardsOf(ns, props, slot).forEach(({ name, j }) => {
    const main = name === 'Picture' || name === 'Fill' || name === 'Colours', L = mine_.filter(x => x.card === name), f = mat && j !== undefined && texOf(n, j, slot), more = L.filter(x => x.more).map(x => x.row), low = name.replace(/ picture$/, '').toLowerCase(), P = props.filter(p => p.card === name && p.more), wave = RIPPLES.indexOf(name), spare = l && !main && j !== undefined && !ROLES[name] && wave < 0, what = name === EDGES ? 'corner colours' : spare ? `${low} picture` : low;
    const tools = [...L.filter(x => x.head).map(x => x.row), ...(f ? [mini(f), A.pickFile('Replace', x => A.replace(f, x), { accept: 'image/*', label: main ? 'Replace this picture' : `Replace ${low} picture`, title: `Another picture in place of ${f.name.replace(/\.tpl$/i, '')}, wherever it’s used` })] : []), ...(l && still && (ROLES[name] || spare || wave >= 0 || name === EDGES) ? [labelled(press('×', () => careful(name === EDGES ? flashName(l) : name, name === EDGES ? relook(n, slot, l => { l.corners = 'none'; }) : wave >= 0 ? dropRipple(n, wave) : dropSecond(n, j)), `Remove the ${what}`), `Remove ${what}`)] : [])], rows = L.filter(x => !x.more && !x.head).map(x => x.row), head = tools.length || name !== EDGES, noise = wave >= 0 && mat && ripplesOf(n, slot)[wave];
    if (name === OWN) rows.unshift(el('p', { className: 'note', textContent: 'No look gives this, so it’s kept exactly as it was made. These are the colours it uses.' })); if (noise && j === undefined) rows.push(el('p', { className: 'note', textContent: 'It uses a picture that’s also drawn on this layer as its noise. For another one, remove the ripple and add it again.' })); if (noise && !noise.moves) rows.unshift(el('p', { className: 'note', textContent: 'This one bends more towards one side. How strongly is kept from the file.' })); if (tools.length || rows.length || more.length) out.push(el('div', { className: 'card' }, ...(head ? [el('div', { className: 'prop chead' }, el('b', { textContent: name }), ...tools)] : []), ...rows, ...(name === OWN && still ? [recipes(n, slot)] : []), ...(more.length ? [fold(name, more, { label: main ? 'Placement' : j === undefined ? 'Placement' : 'Picture and edges', sum: read => anyAlive(ns, P) + (mat ? main ? placed(n, P, read, slot) : j === undefined ? '' : fileName(texOf(n, j, slot), read(n, P[0], 32 * j)) : '') })] : [])));
  });
  out.push(...mine_.filter(x => !x.card).map(x => x.row)); if (still) { const L = ADD.filter(([v]) => ns.every(n => canAdd(n, v, slot))); if (L.length) out.push(choice('Add a look', [['', 'Choose…'], ...L.map(([v, t]) => [v, t])], '', v => addLook(ns, v, slot), 'slook')); } if (mat && steps) { const c = WC.mixSteps(mat).length, b = press(`${n.type === 'txt1' ? 'Its' : c} step${c === 1 && n.type !== 'txt1' ? '' : 's'}…`, () => steps.toggle(!steps.open), 'How its colours are mixed, step by step', 'sopensteps'); b.setAttribute('aria-expanded', steps.open); const add = out.at(-1)?.querySelector?.('#slook') && out.pop(); out.push(add ? el('div', { className: 'addrow' }, add, b) : b); }
  const kept_ = l ? WC.looks.keptWords(l) : []; if (kept_.length) out.push(el('p', { className: 'note', id: 'skept', textContent: `Kept from the file: ${kept_.join('; ')}.` }));
  const other = mine_.filter(x => x.card === OTHER).map(x => x.row); if (other.length) out.push(fold(OTHER, other, { sum: () => anyAlive(ns, props.filter(p => p.card === OTHER)) + other.length })); return out;
}
const flashName = l => l.corners === 'flash' ? 'Flash' : 'Tint';
// ---------- changing a look ----------
// What can be added. canAdd: whether a layer has a look that this fits in
const ADD = [['shine', 'Shine'], ['mask', 'Mask'], ['ripple', 'Ripple'], ['tint', 'Corner tint'], ['flash', 'Corner flash'], ['one', 'One colour'], ['corners', 'Corner colours'], ['cut', 'Hide below']];
function canAdd(n, what, slot = 0) {
  const l = pictured(n) && lookOf(n, slot), m = matIn(n, slot); if (!m || (slot && !m.maps.length)) return false; if (what === 'cut') return WC.looks.readCut(m) === 0; if (!pictured(n)) return false; if (slot && m.matSrc[0] && /^(corners|tint|flash)$/.test(what)) return false; if (!l) return false; if (what === 'one' || what === 'corners') return !!l.base && l.colour === 'picture'; if (what === 'tint' || what === 'flash') return l.corners === 'none' && l.colour !== 'corners';
  return !!l.base && !l[what] && !(what === 'ripple' && ripplesOf(n, slot).length) && m.maps.length < 4 && m.gens.length > 0 && m.gens.length < 8 && Math.max(...E.usersOf(scene().layout, matAt(n, slot)).map(u => E.hasCorners(u) ? u.n.uv.length : 9)) < 4;
}
function addLook(ns, what, slot) {
  const F = ns.map(n => what === 'cut' ? d => { d.lay = E.setCut(d.lay, matAt(n, slot), 26); } : ROLE_OF[what] ? giveSecond(n, ROLE_OF[what]) : what === 'ripple' ? giveRipple(n) : relook(n, slot, l => { if (what === 'one' || what === 'corners') l.colour = what; else l.corners = what; })), all = d => { for (const f of F) f(d); }; if (ROLE_OF[what] || what === 'ripple') edit(F); else careful('This', all);
}
const ROLE_OF = { shine: 'Shine', mask: 'Mask' };
const layerIn = (d, n) => WC.parseLayout(d.lay).panes.find(p => p.name === n.name);
/* A step for edit(): change a layer's look, by changing l. Colours that it doesn't use any more stay in the file, but their keyframes go, since nobody would see them.
   Corner colours that do nothing in the old look also do nothing in the new one: white for a tint, black for a flash. */
const relook = (n, slot, fn) => d => {
  const L = WC.parseLayout(d.lay), p = L.panes.find(x => x.name === n.name), mat = matAt(p, slot), m = L.mats[mat], old = WC.looks.readLook(m), l = structuredClone(old), reads = readsOf(m); if (!l) return; fn(l); if (JSON.stringify(l) === JSON.stringify(old)) return;
  if (l.colour !== old.colour) { delete l.kept.tone; delete l.kept.early; if (l.colour === 'corners') l.corners = 'none'; } if (l.bright === 1) delete l.kept.first; if (l.mask?.by === 'opacity') delete l.kept.by;
  if (l.corners !== old.corners && l.corners !== 'none') { const to = l.corners === 'flash' ? 0 : 255, C = m.matSrc[0] ? p.vtx.filter((_, i) => i % 4 < 3) : m.matCol.slice(0, 3); if (C.every(v => v === C[0]) && (C[0] === 0 || C[0] === 255)) d.lay = m.matSrc[0] ? E.setPane(d.lay, p.sec, { corners: Object.fromEntries(CORNERS.map(([i]) => [i, to])) }) : E.setMaterial(d.lay, mat, { 0: to, 1: to, 2: to }); }
  d.lay = E.setLook(d.lay, mat, l); unread(d, n, slot, m, reads);
};
// Keyframes for what a material used to look at (reads), and doesn't any more
function unread(d, n, slot, was, reads) {
  const now_ = readsOf(WC.parseLayout(d.lay).mats[matAt(n, slot)]), id = owns(n, slot) && 'm:' + was.name, gone = t => t.kind === 'RLMC' && t.id === id ? reads.has(t.target) && !now_.has(t.target) : !slot && t.kind === 'RLVC' && t.id === 'p:' + n.name && t.target < 16 && (t.target % 4 < 3 ? reads.corners && !now_.corners : reads.see && !now_.see);
  for (const s of ['start', 'loop']) if (d[s]?.tracks.some(gone)) { d.touch(s); d[s].tracks = d[s].tracks.filter(t => !gone(t)); }
}
// Changes that would take keyframes along ask first. ask: the question, until something else is picked or changed
let ask = null; const asking = () => { if (ask && !(ask.undo === undo.length && ask.who === pick.layers.join('|') && ask.k === k && ask.mode === mode)) ask = null; return ask; };
function careful(what, step) {
  const S = scene(), copy = a => a && { ...a, files: [...a.files], tracks: a.tracks.map(t => ({ ...t })) }, d = { S, start: copy(S.start), loop: copy(S.loop), lay: S.layoutFile.data, files: doc().files[k], touch() {} }; try { step(d); } catch (e) { return A.fail(e); }
  const lost = new Map(); for (const s of ['start', 'loop']) { const left = new Set(d[s]?.tracks.map(t => t.keys)); for (const t of S[s]?.tracks || []) if (!left.has(t.keys)) { const n = t.id[0] === 'm' ? S.owner.get(t.id.slice(2))?.n : node(t.id.slice(2)), id = s + laneOf(t, n).id; if (!lost.has(id)) lost.set(id, new Set()); for (const p of E.points(t)) lost.get(id).add(Math.round(p.f)); } }
  const c = [...lost.values()].reduce((sum, f) => sum + f.size, 0); if (!c) return edit(step); ask = { text: `${what} has ${some(c)}. ${c > 1 ? 'They go' : 'It goes'} too.`, step, undo: undo.length, who: pick.layers.join('|'), k, mode }; panel(); const b = $('sprops').querySelector('.ask button'); b.scrollIntoView({ block: 'nearest' }); b.focus({ preventScroll: true });
}
// Its own mix can only be replaced as a whole. The other pictures stay, and can be taken away one by one.
const RECIPES = [['picture', 'The plain picture'], ['one', 'One colour, in its shape'], ['corners', 'Corner colours, in its shape']];
function recipes(n, slot) {
  const m = matIn(n, slot), x = choice('Start over from', [['', 'Choose…'], ...(m.maps.length ? RECIPES : [['fill', 'A plain colour']])], '', v => careful(OWN, d => { const reads = readsOf(m); d.lay = E.setLook(d.lay, matAt(n, slot), { base: v === 'fill' ? null : WC.looks.use(0), colour: v === 'fill' ? 'one' : v, shine: null, mask: null, corners: v === 'corners' ? 'none' : 'tint', bright: 1, kept: {} }); unread(d, n, slot, m, reads); }), 'sfresh'); x.title = 'The only way to replace how this layer is mixed'; return x;
}
// A layer that shares its material gets one of its own, and keeps moving the way it did
const ownCopy = (n, slot) => edit(d => { const old = 'm:' + matName(n, slot), mine_ = owns(n, slot), r = E.ownMaterial(d.lay, layerIn(d, n).sec, slot); d.lay = r.data; if (mine_) for (const s of ['start', 'loop']) for (const t of d[s]?.tracks || []) if (t.id === old) { d.touch(s); t.id = 'm:' + r.name; } }, null, true);
const fileName = (f, t) => String(f?.name.toLowerCase() === String(t).toLowerCase() ? f.name : t).replace(/\.tpl$/i, '');
// Where the main picture sits in its layer, in a word
function placed(n, P, read, slot) {
  const at = i => { const p = P.find(p => p.kind === 'RLTS' && p.parts.some(q => q[0] === i)); return p ? read(n, p, i) : i > 2 ? 1 : 0; }, uv = n.uv?.[0], off = (a, b) => Math.abs(a - b) > 1e-3; return [...(off(at(0), 0) || off(at(1), 0) ? ['moved'] : []), ...(off(at(3), 1) || off(at(4), 1) ? ['repeated'] : []), ...(off(at(2) % 360, 0) ? ['turned'] : []), ...(!slot && uv && uv.some((v, i) => off(v, [0, 0, 1, 0, 0, 1, 1, 1][i])) ? ['part of it'] : [])].join(', ') || 'all of it';
}
// Dragging several layers, but typed
function moveBox() {
  const box = i => labelled(el('input', { type: 'number', step: 'any', value: 0, onchange: e => { const v = parseFloat(e.target.value); if (v) moveBy(i ? 0 : v, i ? v : 0); panel(); } }), `Move all by: ${'XY'[i]}`), mark = mode === 'animation' ? [el('span', { className: 'kf none' })] : []; return el('div', { className: 'prop' }, ...mark, el('b', { textContent: 'Move all by' }), el('div', { className: 'vals' }, boxed(box(0), 'X'), boxed(box(1), 'Y')));
}
// ---------- what can be set for good, but not animated ----------
const MENUS = ['sfx', 'slook', 'sfresh']; // lists that do something and then show their first line again
const choice = (label, list, value, fn, id) => { const s = el('select', { onchange: e => { const v = e.target.value; if (MENUS.includes(id)) e.target.value = ''; fn(v); } }, ...list.map(([v, t]) => el('option', { value: v, textContent: t, disabled: v === 'odd' || (v === '' && !MENUS.includes(id)) }))); if (id) s.id = id; s.value = value; s.setAttribute('aria-label', label); return el('label', { className: 'prop' }, el('b', { textContent: label }), s); };
const EDGE = [[0, 'Stop'], [1, 'Repeat'], [2, 'Repeat, mirrored']], SPOTS = ['Top left', 'Top', 'Top right', 'Left', 'Middle', 'Right', 'Bottom left', 'Bottom', 'Bottom right'];
/* Like PROPS, for these. id, label, and sec, card and more as there. kinds: which layers have it. control: 'choice' or 'row' (with a list), 'percent', 'tick', 'spots' (the nine places in a box) or 'corners' (across and down for each corner).
   read(n) gives its value and write(d, n, v) changes it. still: that isn't supposed to change how things look. before: the property it comes before. one: not for several layers at once. head: goes on the card's first line. look: the change is one of look (what it's called in a question, and how to change it), which write can't do. */
const isText = n => n.type === 'txt1', flag = bit => ({ control: 'tick', read: n => !!(n.flag & bit), write: (d, n, on) => { d.lay = E.setPane(d.lay, n.sec, { flags: { [bit]: on } }); } });
const SETS = [
  { id: 'origin', sec: 'Place', label: 'Turns and grows around', kinds: n => draws(n), control: 'spots', before: 'RLPA.3', read: n => n.origin, write: (d, n, v) => anchor(d, n, v), still: true },
  { id: 'passes', sec: 'Showing', label: 'Opacity fades everything in it', kinds: n => n.type === 'pan1' || n.kids.length > 0, ...flag(2) },
  { id: 'langs', sec: 'Showing', label: 'Shown in', kinds: () => scene().langs.length > 1, control: 'langs', read: n => langsOf(n).join(), write: (d, n, v) => { d.lay = E.setLanguages(d.lay, n.name, v); } },
  { id: 'words', sec: 'Text', label: 'Words', kinds: isText, one: true, control: 'words', before: 'RLVC.0', read: n => n.text },
  { id: 'font', sec: 'Text', label: 'Font', kinds: isText, control: 'font', before: 'RLVC.0', read: n => fontOf(n).toLowerCase(), write: (d, n, v) => text_(d, n, { font: fonts().find(x => x.toLowerCase() === v) }) },
  { id: 'letters', sec: 'Text', label: 'Letter size', kinds: isText, control: 'pair', parts: ['Width', 'Height'], min: .1, before: 'RLVC.0', read: n => n.font, write: (d, n, v) => text_(d, n, { size: v }) },
  { id: 'space', sec: 'Text', label: 'Space between', kinds: isText, control: 'pair', parts: ['Letters', 'Lines'], before: 'RLVC.0', read: n => n.space, write: (d, n, v) => text_(d, n, { space: v }) },
  { id: 'align', sec: 'Text', label: 'Where in its box', kinds: isText, control: 'spots', before: 'RLVC.0', read: n => n.textOrigin, write: (d, n, v) => text_(d, n, { origin: v }) },
  { id: 'frame', sec: 'Window', label: 'Frame', kinds: n => n.type === 'wnd1', control: 'choice', list: [['0', 'None'], ['1', 'One, mirrored'], ['4', 'One per corner'], ['8', 'Corners and sides'], ['odd', 'As in the file']], read: n => { const k = n.frames.length; return !k || (k === 1 && !texOf(n, 0, 1)) ? '0' : /^[148]$/.test(k) ? String(k) : 'odd'; }, write: (d, n, v) => framed(d, n, +v), ask: 'The frame' },
  { id: 'reach', sec: 'Window', label: 'Middle reaches out', kinds: n => n.type === 'wnd1', control: 'pair', grid: true, title: 'How far the middle goes on under the frame. Below 0 leaves a gap.', parts: ['Left', 'Right', 'Top', 'Bottom'], read: n => n.inflate, write: (d, n, v) => { d.lay = E.setWindow(d.lay, layerIn(d, n).sec, w => { w.inflate = v; }); } },
  { id: 'shape', sec: 'Showing', label: 'Keep its shape on 16:9 TVs', kinds: () => true, ...flag(4) }];
// ---------- text ----------
// The fonts to choose from: the Wii's own two, those in the channel, and whatever the layout names already. The older names mean the same two fonts.
const fontOf = n => scene().layout.fonts[n.fontIdx] || '', text_ = (d, n, x) => { d.lay = E.setText(d.lay, layerIn(d, n).sec, x); };
const fonts = () => { const L = ['wbf1.brfna', 'wbf2.brfna', ...scene().files.filter(f => /\.brfn[ta]$/i.test(f.path)).map(f => f.path.replace(/^.*\//, '')), ...scene().layout.fonts]; return L.filter((x, i) => L.findIndex(y => y.toLowerCase() === x.toLowerCase()) === i); };
const fontName = x => /^wbf1/i.test(x) ? 'The Wii’s plain font' : /^wbf2/i.test(x) ? 'The Wii’s serif font' : WC.font.isSystem(x) ? `The Wii Menu’s ${WC.font.kindOf(x) === 'wbf1' ? 'plain' : 'serif'} font` : x.replace(/\.brfn[ta]$/i, '');
// Typing shows in the picture straight away. It's one change once the field is left.
function wordsBox(n) {
  const x = el('textarea', { value: n.text, rows: Math.min(6, Math.max(2, n.text.split('\n').length)), spellcheck: false, oninput: e => { n.text = e.target.value; notes(); P.draw(); }, onchange: e => { const text = e.target.value; edit(d => text_(d, n, { text })); } }), say = el('div', { className: 'textsay' }); x.setAttribute('aria-label', 'Words'); say.setAttribute('role', 'status'); const notes = () => say.replaceChildren(...textNotes(n)); notes(); return el('div', { className: 'words' }, x, say);
}
// What's worth knowing about a layer's words
function textNotes(n) {
  const r = WC.font.look(scene(), fontOf(n)), out = [], note = t => out.push(el('p', { className: 'note', textContent: t })), F = r.font; if (!F) return out; const no = WC.font.lacking(F, n.text), { broken, h } = WC.font.setText(F, n, now(n, 'RLPA', 8), now(n, 'RLPA', 9));
  if (no.length) note(`${F.standIn ? 'The Wii’s font probably doesn’t have' : 'This font doesn’t have'} ${no.slice(0, 8).join(' ')}${no.length > 8 ? ` and ${no.length - 8} more` : ''}. The Wii shows another sign instead.`);
  if (broken) note('Too wide for the layer, so the Wii breaks the line wherever it’s full, also inside a word. Start new lines yourself, make the letters smaller, or make the layer wider.'); if (r.broken) note(`The channel’s own font can’t be read: ${r.broken}`); else if (r.how === 'standin' && !r.system) note('This font isn’t in the channel and isn’t one of the Wii’s. Choose another one.'); return out;
}
function fontRow(x, ns) {
  const V = ns.map(x.read), same = V.every(v => v === V[0]), row = choice(x.label, [...(same ? [] : [['', 'Several']]), ...fonts().map(f => [f.toLowerCase(), fontName(f)])], same ? V[0] : '', v => edit(d => { for (const n of ns) x.write(d, n, v); })), lost = [...new Set(ns.map(n => WC.font.look(scene(), fontOf(n))).filter(r => r.how === 'standin' && r.system).map(r => r.kind))]; return lost.length ? el('div', { className: 'fontrow' }, row, A.fontNote(lost)) : row;
}
const light = () => { const c = el('canvas', { width: 1, height: 1 }).getContext('2d'); c.drawImage($('scanvas'), 0, 0, 1, 1); const [r, g, b] = c.getImageData(0, 0, 1, 1).data; return r * .3 + g * .6 + b * .1 >= 128; };
function addText() {
  setMode('layout'); let made; const big = k === 'banner', colour = light() ? [0, 0, 0] : [255, 255, 255]; // (so that it shows on what's there)
  if (!edit(d => { const t = E.addText(d.lay, { text: 'Text', font: scene().layout.fonts.find(x => /^wbf1/i.test(x)) || 'wbf1.brfna', colour, ...(big ? { size: [32, 38], w: 400, h: 60 } : { size: [16, 19], w: 120, h: 30 }) }); d.lay = t.data; made = t.name; })) return; select(made); const x = $('sprops').querySelector('textarea'); unfold(x)?.focus(); x?.select();
}
// ---------- windows ----------
const TURNS = [[0, 'As it is'], [1, 'Mirrored'], [2, 'Upside down'], [3, 'Turned right'], [4, 'Turned around'], [5, 'Turned left']];
// Which part of the window the looks below are about, and what only a part of the frame has: how its picture is turned
function partBox(n, slot) {
  if (n.type !== 'wnd1' || !n.frames.length) return []; const go = s => () => { piece.set(n.name, s); keep(panel); }, one = n.frames.length === 1, still = mode === 'layout', b = s => { const x = labelled(el('button', { title: pieceName(n, s), textContent: one ? pieceName(n, s) : '', onclick: go(s) }), `Part: ${pieceName(n, s).toLowerCase()}`); x.setAttribute('aria-pressed', s === slot); return x; }, box = one ? el('div', { className: 'seg', role: 'group' }, b(1), b(0)) : el('div', { className: 'spots', role: 'group' }, ...[1, 7, 2, 5, 0, 6, 3, 8, 4].map(s => s > n.frames.length ? el('span') : b(s))); box.setAttribute('aria-label', 'Part of the window');
  const out = [el('div', { className: 'prop', id: 'sparts' }, el('b', { textContent: 'Part' }), box)]; if (!slot) return out; const pic = matIn(n, slot).maps.length, set = name => d => { d.lay = E.setFramePicture(d.lay, matAt(n, slot), name); };
  if (still && !one) out.push(choice('Picture is', TURNS.map(([v, t]) => [String(v), t]), String(n.frames[slot - 1].flip), v => edit(d => { d.lay = E.setWindow(d.lay, layerIn(d, n).sec, w => { w.frames[slot - 1].flip = +v; }); }), 'sturn'));
  if (!pic) out.push(el('p', { className: 'note', textContent: 'This part has no picture, so the Wii doesn’t draw it.' }), ...(still ? [A.pickFile('Choose a picture', async file => { const at = k, f = await A.newPicture(k, file); if (!f || k !== at) return; f.part = k; edit(d => { d.files = [...d.files, f]; set(f.name)(d); }); }, { accept: 'image/*' })] : [])); return out;
}
function windowNotes(ns) {
  if (ns.length > 1 || mode !== 'layout' || ns[0].type !== 'wnd1') return []; const n = ns[0], size = i => { const t = texOf(n, 0, i + 1)?.shown; return t ? [t.w, t.h] : [0, 0]; }, W = now(n, 'RLPA', 8), H = now(n, 'RLPA', 9), k_ = n.frames.length, a = k_ ? size(0) : [0, 0], b = k_ > 3 ? size(3) : a; return a[0] + b[0] > W || a[1] + b[1] > H ? [el('p', { className: 'note', textContent: `The frame needs at least ${a[0] + b[0]} × ${a[1] + b[1]}. In a smaller window its pieces overlap.` })] : [];
}
/* A step for edit(): give a window's frame this many pictures. A frame that had none starts with a round corner. The sides, which corners otherwise fill by going on past their edge, get narrow pictures of just that edge, so nothing looks different. */
function framed(d, n, count) {
  const sec = () => layerIn(d, n).sec, L = () => WC.parseLayout(d.lay), had = layerIn(d, n).frames.length, picOf = i => { const l = L(), m = l.mats[layerIn(d, n).frames[i].mat].maps[0], t = m && l.tex[m.tex]; return t && d.files.find(f => f.kind === 'picture' && f.name.toLowerCase() === t.toLowerCase()); };
  if (count && !had) d.lay = E.setFrames(d.lay, sec(), 1, { tex: giveFile(d, 'Corner') }); else if (count && !L().mats[layerIn(d, n).frames[0].mat].maps.length) d.lay = E.setFramePicture(d.lay, layerIn(d, n).frames[0].mat, giveFile(d, 'Corner'));
  if (count === 8 && layerIn(d, n).frames.length < 4) d.lay = E.setFrames(d.lay, sec(), 4); let sides; if (count === 8 && had < 8) sides = [[2, 'L'], [1, 'R'], [0, 'T'], [3, 'B']].map(([c, end], i) => { const f = picOf(c); return f?.shown ? giveSide(d, f, c, layerIn(d, n).frames[c].flip, i < 2, end) : f?.name; });
  d.lay = E.setFrames(d.lay, sec(), count, { sides }); for (const [name, o] of d.S.owner) if (o.n.name === n.name && o.slot > count) for (const s of ['start', 'loop']) if (d[s]?.tracks.some(t => t.id === 'm:' + name)) { d.touch(s); d[s].tracks = d[s].tracks.filter(t => t.id !== 'm:' + name); }
}
// The edge that a corner's picture (c: which corner) goes on with, as a picture of its own
function giveSide(d, f, c, flip, tall, end) {
  const { w, h, data } = f.shown, W = tall ? w : 8, H = tall ? 8 : h, o = new Uint8ClampedArray(4 * W * H), uv = WC.cornerUv(c, tall ? [w, 1e5] : [1e5, h], [w, h], flip); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const fx = tall ? (x + .5) / W : c & 1 ? 0 : 1, fy = tall ? c >> 1 ? 0 : 1 : (y + .5) / H, [u, v] = [0, 1].map(a => (uv[a] * (1 - fx) + uv[2 + a] * fx) * (1 - fy) + (uv[4 + a] * (1 - fx) + uv[6 + a] * fx) * fy), p = 4 * (clamp(Math.floor(v * h), 0, h - 1) * w + clamp(Math.floor(u * w), 0, w - 1)); o.set(data.subarray(p, p + 4), 4 * (y * W + x)); }
  const base = f.name.replace(/\.tpl$/i, ''), taken = new Set(d.files.map(x => x.name.toLowerCase())); let name = `${base}_${end}.tpl`; for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base}_${end}${i}.tpl`; const format = WC.tpl.writable.includes(f.shown.f) ? f.shown.f : 5; d.files = [...d.files, { ...A.entry(f.path.replace(/[^/]*$/, '') + name, WC.tpl.encode({ w: W, h: H, data: o }, format)), orig: null, was: null, format, fit: 'own', part: k }]; return name;
}
function addWindow() {
  setMode('layout'); let made; const [w, h] = k === 'banner' ? [300, 120] : [100, 50]; if (!edit(d => { const x = E.addWindow(d.lay, { w, h, tex: giveFile(d, 'Corner'), colour: back_() }); d.lay = x.data; made = x.name; })) return; select(made); $('sname')?.focus(); $('sname')?.select();
}
// White, or grey on something light, so that a new window shows
const back_ = () => light() ? [190, 190, 190] : [255, 255, 255];
// Those about a material: how it's drawn, and for each of its pictures what's past the edges and which part of it shows
const lookSet = (slot, x) => ({ sec: 'Looks', control: 'choice', ...x, kinds: n => { const l = lookOf(n, slot); return !!l && (!x.when || x.when(l, n)); }, read: n => x.of(lookOf(n, slot)), look: true, slot });
/* Ways to go over what's behind: [value, name, what the file has]. All others are 'mix', with a share for the layer itself and one for what's behind it, or 'bits'. own_: layers where someone chose to set the shares, even if they still are those of a known way. */
const MODES = [['over', 'Normally', [1, 4, 5, 3]], ['add', 'As light', [1, 4, 1, 3]], ['cover', 'Covering, never see-through', [0, 4, 5, 3]], ['times', 'As coloured glass', [1, 0, 2, 3]], ['screen', 'As soft light', [1, 1, 3, 3]], ['less', 'Taking light away', [3, 1, 1, 3]], ['swap', 'Turning colours around', [1, 3, 3, 3]]], own_ = new Set(), who_ = (n, slot) => [k, n.name, slot].join('|'), blendOf = m => m.blend || [1, 4, 5, 3];
const modeOf = (m, who) => { const b = blendOf(m); return b[0] === 2 ? 'bits' : who && own_.has(who) ? 'mix' : MODES.find(([, , x]) => x[0] === b[0] && (b[0] !== 1 || (x[1] === b[1] && x[2] === b[2])))?.[0] || 'mix'; };
const share = c => ['Nothing', 'All of it', c, `${c}, inverted`, 'By this layer’s opacity', 'By its opacity, inverted', 'By the opacity behind', 'By that, inverted'], SELF = share('By the colours behind'), BEHIND = share('By this layer’s colours');
const BITS = ['All off', 'And', 'And not behind', 'This layer’s', 'Behind and not this', 'What’s behind', 'Either, not both', 'Or', 'Neither', 'Both the same', 'Behind, inverted', 'This, or not behind', 'This, inverted', 'Behind, or not this', 'Not both', 'All on'];
const RULE = ['Never', 'Below', 'Exactly', 'Up to', 'Above', 'Anything but', 'From', 'Always'], TOGETHER = ['and', 'or', 'or, but not both', 'both or neither'];
// Which opacities show, as two comparisons. Hide below is the usual one, this has all of them.
function ruleBox(x, ns) {
  const n = ns[0], R = x.read(n), set = (i, v) => edit(d => x.write(d, n, R.map((w, j) => j === i ? v : w))), one = (i, name) => el('div', { className: 'prop rule' }, choice(name, RULE.map((t, v) => [String(v), t]), String(R[i]), v => set(i, +v)).lastChild, el('div', { className: 'vals' }, boxed(Object.assign(typed(`${name}: opacity`, +(R[i + 3] / 2.55).toFixed(1), v => set(i + 3, Math.round(clamp(v, 0, 100) * 2.55)), { min: 0, max: 100 }), { disabled: R[i] === 0 || R[i] === 7 }), 'Percent')));
  return fold('Another cut-off', [el('p', { className: 'note', textContent: 'A spot shows when its opacity is:' }), one(0, 'First rule'), choice('Together', TOGETHER.map((t, v) => [String(v), t]), String(R[2] & 3), v => set(2, +v)), one(1, 'Second rule')], { sum: () => WC.looks.readCut(matIn(n, x.slot)) === null ? 'set' : '' });
}
const rippled = l => WC.looks.bent(l);
const matSets = slot => [
  lookSet(slot, { id: 'colour', label: 'Colours', main: true, list: [['picture', 'From the picture'], ['one', 'One colour'], ['corners', 'Corner colours']], when: l => l.base && l.colour !== 'picture', of: l => l.colour, to: (l, v) => { l.colour = v; } }),
  lookSet(slot, { id: 'by', label: 'Hides by', card: 'Mask', list: [['opacity', 'Its opacity'], ['light', 'Light and dark'], ['both', 'Both']], when: l => l.mask, of: l => l.mask.by, to: (l, v) => { l.mask.by = v; } }),
  lookSet(slot, { id: 'bends', label: 'Bends', card: RIPPLES[0], list: [['base', 'The picture'], ['mask', 'The mask'], ['both', 'Both']], when: l => l.mask && rippled(l).length && !rippled(l).includes('shine') && new Set(rippled(l).map(x => l[x].ind.join())).size === 1, of: l => rippled(l).length > 1 ? 'both' : rippled(l)[0], to: (l, v) => { const { ind } = l[rippled(l)[0]]; for (const x of ['base', 'mask']) l[x].ind = [...v === x || v === 'both' ? ind : WC.looks.DIRECT]; } }),
  lookSet(slot, { id: 'edge', label: 'Corner colours are', card: EDGES, head: true, list: [['tint', 'Tint'], ['flash', 'Flash']], when: (l, n) => l.corners !== 'none' && !(slot && matIn(n, slot).matSrc[0]), of: l => l.corners, to: (l, v) => { l.corners = v; } }),
  lookSet(slot, { id: 'bright', label: 'Brightness', control: 'row', list: [[1, '×1'], [2, '×2'], [4, '×4']], of: l => l.bright, to: (l, v) => { l.bright = v; } }),
  { id: 'drawn', sec: 'Looks', label: 'Drawn', kinds: () => true, control: 'choice', list: [...MODES.map(([v, t]) => [v, t]), ['bits', 'With bitwise sums'], ['mix', 'Its own way']], read: n => modeOf(matIn(n, slot), who_(n, slot)), write: (d, n, v) => { const now_ = blendOf(matIn(n, slot)); d.lay = E.setBlend(d.lay, matAt(n, slot), v === 'bits' ? [2, 4, 5, 6] : v === 'mix' ? [1, now_[1], now_[2], 3] : MODES.find(m => m[0] === v)[2]); if (v === 'mix') own_.add(who_(n, slot)); else own_.delete(who_(n, slot)); } },
  ...[['srcs', 'Itself', 1, SELF], ['dsts', 'What’s behind', 2, BEHIND]].map(([id, label, i, list]) => ({ id, sec: 'Looks', label, kinds: n => modeOf(matIn(n, slot), who_(n, slot)) === 'mix', control: 'choice', list: list.map((t, v) => [String(v), t]), read: n => String(blendOf(matIn(n, slot))[i] & 7), write: (d, n, v) => { const b = [...blendOf(matIn(n, slot))]; b[i] = +v; own_.add(who_(n, slot)); d.lay = E.setBlend(d.lay, matAt(n, slot), b); } })),
  { id: 'bits', sec: 'Looks', label: 'Each bit', note: n => [0, 3, 5].includes(blendOf(matIn(n, slot))[3] & 15) ? '' : 'The preview can’t show this one, and draws the layer as if it covered everything. Try it in Dolphin or on a Wii.', kinds: n => blendOf(matIn(n, slot))[0] === 2, control: 'choice', list: BITS.map((t, v) => [String(v), t]), read: n => String(blendOf(matIn(n, slot))[3] & 15), write: (d, n, v) => { d.lay = E.setBlend(d.lay, matAt(n, slot), [2, 4, 5, +v]); } },
  { id: 'cut', sec: 'Looks', label: 'Hide below', kinds: n => WC.looks.readCut(matIn(n, slot)) !== 0, control: 'percent', title: 'Parts whose opacity is below this don’t show at all, also while the layer fades. 0: everything shows.', read: n => WC.looks.readCut(matIn(n, slot)), write: (d, n, v) => { d.lay = E.setCut(d.lay, matAt(n, slot), v); } },
  { id: 'rule', sec: 'Looks', label: 'Another cut-off', kinds: n => WC.looks.readCut(matIn(n, slot)) !== 0, control: 'rule', one: true, slot, read: n => matIn(n, slot).alphaTest || [7, 7, 0, 0, 0], write: (d, n, v) => { d.lay = E.setTest(d.lay, matAt(n, slot), v); } },
  ...[0, 1, 2, 3].flatMap(j => {
    const of = n => matIn(n, slot).maps[j], set = n => { const g = matIn(n, slot).gens, i = usesIn(n, slot).find(u => u.map === j)?.gen ?? j, s = (g[i]?.src ?? i + 4) - 4; return g.slice(0, i).some(x => x.src === s + 4) ? -1 : s; }, edge = (id, label, key) => ({ id: id + j, label, control: 'choice', list: EDGE, read: n => of(n)[key], write: (d, n, v) => { const { s, t } = { ...of(n), [key]: +v }; for (const f of evenSize(d, texOf(n, j, slot), s || t)) d.files = f; d.lay = E.setWrap(d.lay, matAt(n, slot), j, s, t); } });
    return [edge('sides', 'Past the sides', 's'), edge('ends', 'Past top and bottom', 't'), { id: 'part' + j, label: 'Which part shows', control: 'corners', one: true, read: n => n.uv[set(n)], write: (d, n, uv) => { d.lay = E.setCorners(d.lay, n.sec, n.uv.map((u, i) => i === set(n) ? uv : u)); } }].map(x => ({ ...x, sec: 'Looks', more: true, picture: j, kinds: n => !!of(n) && (x.control !== 'corners' || (!slot && !!n.uv[set(n)])) }));
  })].map(x => ({ ...x, kinds: n => (pictured(n) || (n.type === 'txt1' && /^(drawn|srcs|dsts|bits|cut|rule)$/.test(x.id))) && !!matIn(n, slot) && x.kinds(n) }));
/* The languages a layer shows in, by number. In none of the layout's lists it shows in all of them. foreign: the layers that the language in the bar hides, by themselves or with their group. */
const langsOf = n => { const S = scene(), L = S.langs.filter(l => S.langGroups.some(g => WC.LANG_GROUPS[g.name] === l && g.panes.includes(n.name))); return L.length ? L : [...S.langs]; }, langName = l => WC.LANGS[l] || 'Chinese', foreign = n => { const F = WC.foreign(scene(), A.viewOf(k).lang); return line(n).find(p => F.has(p.name)); };
// One tick for each language. The last one can't go: that would be the same as all of them.
function langRow(x, ns) {
  const V = ns.map(langsOf), up = ns.length === 1 && line(ns[0].parent).find(p => langsOf(p).length < scene().langs.length); return el('div', { className: 'prop' }, el('b', { textContent: x.label }), el('div', { className: 'langs', role: 'group', ariaLabel: x.label }, ...scene().langs.map(l => {
    const n = V.filter(L => L.includes(l)).length, i = labelled(el('input', { type: 'checkbox', checked: n === V.length, indeterminate: n > 0 && n < V.length, onchange: e => { const on = e.target.checked, to = V.map(L => on ? [...L, l] : L.filter(y => y !== l)); if (to.some(L => !L.length)) { panel(); return tell('A layer has to show in one language at least. To hide it everywhere, turn off Visible.'); } edit(d => ns.forEach((n, j) => { if (V[j].includes(l) !== on) x.write(d, n, to[j]); })); } }), `Shown in ${langName(l)}`); return el('label', {}, i, langName(l)); })),
    ...(up ? [el('small', { className: 'moves', textContent: `It’s in ${up.name}, which only shows in ${list_(langsOf(up).map(langName))}.` })] : []));
}
const setsOf = (n, slot = 0) => [...SETS, ...matSets(slot)].filter(x => x.kinds(n)).map(x => x.main ? { ...x, card: baseOf(n, slot) } : x.picture === undefined ? x : { ...x, card: nth(n, x.picture, slot) }), sharedSets = (ns, slot) => setsOf(ns[0], slot).filter(x => ns.length === 1 || (!x.one && ns.slice(1).every(n => setsOf(n, slot).some(q => q.id === x.id && q.card === x.card))));
function setRow(x, ns) {
  const V = ns.map(x.read), same = x.one || V.every(v => v === V[0]), set = v => { if (x.ask) return careful(x.ask, d => { for (const n of ns) x.write(d, n, v); }); if (!x.look) return edit(d => { for (const n of ns) x.write(d, n, v); }, null, x.still); const F = ns.map(n => relook(n, x.slot, l => x.to(l, v))); careful(x.id === 'colour' ? 'This' : 'It', d => { for (const f of F) f(d); }); }, { label } = x;
  if (x.control === 'words') return wordsBox(ns[0]); if (x.control === 'rule') return ruleBox(x, ns); if (x.note) { const t = x.note(ns[0]); return el('div', {}, choice(label, [...(same ? [] : [['', 'Several']]), ...x.list], same ? V[0] : '', set), ...(t ? [el('p', { className: 'note', textContent: t })] : [])); } if (x.control === 'font') return fontRow(x, ns); if (x.control === 'pair') return el('div', { className: 'prop', title: x.title || '' }, el('b', { textContent: label }), el('div', { className: 'vals' + (x.grid ? ' grid' : '') }, ...x.parts.map((t, i) => { const v = V[0][i], one = V.every(w => Math.abs(w[i] - v) < 1e-3); return boxed(labelled(typed('', one ? +v.toFixed(2) : '', to => edit(d => { for (const n of ns) x.write(d, n, x.read(n).map((w, j) => j === i ? Math.max(to, x.min ?? -Infinity) : w)); }), { placeholder: one ? '' : 'Several' }), `${label}: ${t.toLowerCase()}`), t); })));
  if (x.control === 'langs') return langRow(x, ns); if (x.head) return choice(label, x.list, same ? V[0] : '', set).lastChild;
  if (x.control === 'choice') return choice(label, [...(same ? [] : [['', 'Several']]), ...x.list.filter(([v]) => v !== 'odd' || V.includes(v))], same ? V[0] : '', set);
  if (x.control === 'row') { const g = el('div', { className: 'seg', role: 'group' }, ...x.list.map(([v, t]) => { const b = press(t, () => { if (!same || V[0] !== v) set(v); }); b.className = ''; b.dataset.id = x.id + v; b.setAttribute('aria-pressed', same && V[0] === v); return b; })); g.setAttribute('aria-label', label); return el('div', { className: 'prop' }, el('b', { textContent: label }), g); }
  if (x.control === 'percent') return el('div', { className: 'prop', title: x.title }, el('b', { textContent: label }), el('div', { className: 'vals' }, boxed(labelled(typed('', same && V[0] !== null ? +(V[0] / 2.55).toFixed(1) : '', v => set(Math.round(clamp(v, 0, 100) * 2.55)), { min: 0, max: 100, placeholder: V.includes(null) ? 'As in file' : 'Several' }), label), 'Percent')));
  if (x.control === 'tick') { const i = labelled(el('input', { type: 'checkbox', checked: same && V[0], indeterminate: !same, onchange: e => set(e.target.checked) }), label); return el('label', { className: 'prop' }, el('b', { textContent: label }), i); }
  if (x.control === 'spots') { const g = el('div', { className: 'spots', role: 'group' }, ...SPOTS.map((t, i) => { const b = labelled(el('button', { title: t, onclick: () => set(i) }), t); b.setAttribute('aria-pressed', same && V[0] === i); return b; })); g.setAttribute('aria-label', label); return el('div', { className: 'prop' }, el('b', { textContent: label }), g); }
  const w = x.card, uv = V[0]; return fold(w + ' part', CORNER.map((c, q) => line_(c[0].toUpperCase() + c.slice(1), ...[0, 1].map(a => boxed(typed(`${w}, ${c}: ${a ? 'down' : 'across'} %`, +(uv[2 * q + a] * 100).toFixed(2), v => set(uv.map((u, i) => i === 2 * q + a ? v / 100 : u))), a ? 'Down %' : 'Across %')))), { label });
}
// The Wii can only repeat pictures whose sides are 32, 64, 128... long. Gives the new file list when one had to be resized.
function evenSize(d, f, repeats) {
  const pow = x => 2 ** clamp(Math.round(Math.log2(x)), 2, 10); if (!repeats || !f?.shown) return []; const { w, h } = f.shown, W = pow(w), H = pow(h); if (W === w && H === h) return [];
  const c = el('canvas', { width: w, height: h }), g = el('canvas', { width: W, height: H }).getContext('2d'); c.getContext('2d').putImageData(new ImageData(f.shown.data, w, h), 0, 0); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, W, H); const fmt = WC.tpl.writable.includes(f.shown.f) ? f.shown.f : 5, data = WC.tpl.encode({ w: W, h: H, data: g.getImageData(0, 0, W, H).data }, fmt, f.data);
  const shown = WC.tpl.decode(data), x = { ...f, data, shown, img: undefined, mini: undefined, was: f.was && { ...f.was, w: W, h: H } }; return [d.files.map(y => y === f ? x : y)];
}
// The picked layers that a move is for. What's inside another picked one goes along with that.
const movers = () => { const L = pickedLayers(); return L.filter(n => !line(n.parent).some(p => L.includes(p))); };
// A distance on the screen, in the units of what a layer sits in. Without a place on the screen it's taken as it is.
const inParent = (p, dx, dy) => p && back(p, dx + p[3], dy + p[7]) || [dx, dy];
// Move the picked layers by some units of the first one's. On the screen the others go equally far.
function moveBy(dx, dy) {
  const L = movers(), at = n => R.placed.get(n.sec)?.parent; if (!L.length) return; const p = at(L[0]), sx = p ? p[0] * dx + p[1] * dy : dx, sy = p ? p[4] * dx + p[5] * dy : dy, tidyUp = v => Math.round(v * 1e3) / 1e3;
  const F = L.flatMap(n => { const a = n.parent === L[0].parent ? [dx, dy] : inParent(at(n), sx, sy).map(tidyUp); return [0, 1].filter(i => a[i]).map(i => change(prop(POSITION), i, now(n, 'RLPA', i) + a[i], null, n)); }); edit(d => { for (const f of F) f(d); });
}
// The spot a layer grows and turns around. The layer itself stays where it is.
function anchor(d, n, to_) {
  const b = R.placed.get(n.sec), w = now(n, 'RLPA', 8), h = now(n, 'RLPA', 9), at = o => [w * (o % 3) / 2, -h * (o / 3 | 0) / 2], [x0, y0] = at(n.origin), [x1, y1] = at(to_), q = b && back(b.parent, ...to(b.m, x1 - x0, y1 - y0)); if (q) remap(d, n.name, [[0, 1, q[0] - now(n, 'RLPA', 0)], [1, 1, q[1] - now(n, 'RLPA', 1)]]); d.lay = E.setPane(d.lay, n.sec, { origin: to_ });
}
// The noise for a ripple: soft bumps that go on past every edge, others in its opacity (sideways) than in its light (up and down), both around half
function noise() {
  const z = 32, o = new Uint8ClampedArray(4 * z * z), W = [[1, 2, 0], [2, -1, 1], [-1, 1, 2], [3, 1, 4], [1, -3, 5]], at = (x, y, p) => W.reduce((s, [a, b, q], i) => s + Math.sin(2 * Math.PI * (a * x + b * y) / z + q * (1 + p) + 2 * p) / (1 + i * .4), 0) / 3.2;
  for (let y = 0; y < z; y++) for (let x = 0; x < z; x++) { const p = 4 * (y * z + x); o[p] = o[p + 1] = o[p + 2] = 128 + 127 * at(x, y, 0); o[p + 3] = 128 + 127 * at(y, x, 1.7); } return WC.tpl.encode({ w: z, h: z, data: o }, 3);
}
/* Ready-made second pictures. The shine is a soft slanted band. The corner is round, for a window's frame. The mask is white on the left and black on the right, with the edge between them like brush strokes. */
function readyMade(kind) {
  if (kind === 'Ripple') return noise(); if (kind === 'Corner') { const z = 16, o = new Uint8ClampedArray(4 * z * z).fill(255); for (let y = 0; y < z; y++) for (let x = 0; x < z; x++) o[4 * (y * z + x) + 3] = 255 * clamp(z + .5 - Math.hypot(z - x - .5, z - y - .5), 0, 1); return WC.tpl.encode({ w: z, h: z, data: o }, 3); }
  const w = 64, h = kind === 'Shine' ? 64 : 32, o = new Uint8ClampedArray(4 * w * h); let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let y = 0; y < h; y++) { let v = 1, x0 = w * (.2 + .16 * rnd()), fall = 1 / (w * (.35 + .25 * rnd())); for (let x = 0; x < w; x++) { if (kind === 'Shine') { const u = Math.abs((x + (y - h / 2) * .35 - w / 2) / (w * .24)); v = u < 1 ? (1 - u * u) ** 2 : 0; } else if (x > x0) v = Math.max(0, v - fall * (rnd() < .3 ? 2.6 : rnd() < .5 ? .2 : 1)); if (x > w - 3 && kind === 'Mask') v = 0; const p = 4 * (y * w + x); o[p] = o[p + 1] = o[p + 2] = 255 * v; o[p + 3] = 255; } } return WC.tpl.encode({ w, h, data: o }, 1);
}
const READY = { Shine: ['shine.tpl', 1], Mask: ['brush.tpl', 1], Ripple: ['noise.tpl', 3], Corner: ['corner.tpl', 3] };
function giveFile(d, kind) { const [name, format] = READY[kind], dir = (d.files.find(f => f.kind === 'picture')?.path || '/arc/timg/x').replace(/[^/]*$/, ''); if (!d.files.some(f => f.name.toLowerCase() === name)) d.files = [...d.files, { ...A.entry(dir + name, readyMade(kind)), orig: null, was: null, format, fit: 'own', part: k }]; return name; }
// Steps for edit(). A shine starts out of sight and a mask starts fully open, so nothing changes until it's moved. A ripple shows straight away, bending by about a fiftieth of the picture.
const giveSecond = (n, kind) => d => { d.lay = E.addSecond(d.lay, layerIn(d, n).sec, giveFile(d, kind), kind, [-1, 0, 0, 1, 1], kind === 'Mask' ? [0, 1] : [0, 0]); };
const giveRipple = n => d => {
  const id = 'm:' + matName(n), pic = texOf(n)?.shown, all = [d.S.start, d.S.loop, ...d.S.others.map(o => o.anim)].flatMap(a => a?.tracks || []), r = E.addRipple(d.lay, layerIn(d, n).sec, giveFile(d, 'Ripple'), clamp(Math.round(Math.min(pic?.w || 128, pic?.h || 128) / 25) / 100, .01, .1), all.filter(t => t.kind === 'RLIM' && t.id === id).map(t => t.index)); d.lay = r.data;
  for (const s of ['start', 'loop']) { const old = d[s]?.tracks.filter(t => t.kind === 'RLIM' && t.id === id && t.index === r.mtx) || []; if (old.length) { d.touch(s); d[s].tracks = d[s].tracks.filter(t => !old.includes(t)); } } // (leftovers that did nothing until now)
};
// Run functions that take pictures or ripples away one after the other, with everything that moved those
const dropUses = (n, F) => d => {
  const id = 'm:' + matName(n); for (const fn of F(lookOf(n))) { const p = layerIn(d, n), r = fn(d.lay, p.sec, WC.looks.readLook(WC.parseLayout(d.lay).mats[p.mat])); if (d.S.others.some(o => o.anim.tracks.some(t => { const i = t.id === id ? E.goneFrom(t, r) : -1; return i >= 0 && t.index >= i; }))) throw broken(matName(n)); d.lay = r.data; for (const s of ['start', 'loop']) if (d[s] && E.dropTracks(d[s], id, r)) d.touch(s); }
};
const dropRipple = (n, i) => dropUses(n, () => [(lay, sec) => E.dropRipple(lay, sec, i)]);
// A shine or mask, or a picture that nothing uses. A ripple that only bends this one goes along.
const dropSecond = (n, j) => dropUses(n, l => {
  const role = Object.values(ROLES).find(r => l[r]?.map === j); if (!role) return [(lay, sec) => E.dropPicture(lay, sec, j)]; const R = ripplesOf(n).map((r, i) => [i, WC.looks.bent(l, r)]).filter(([, b]) => b.length === 1 && b[0] === role); return [...R.map(([i]) => (lay, sec) => E.dropRipple(lay, sec, i)), (lay, sec, l) => E.dropPicture(lay, sec, l[role].map)];
});
// Copies of the picked layers with everything in them, each just in front of its own
const copies = n => !!n.parent && n.type !== 'bnd1', noCopy = 'The outermost layer and areas can’t be copied by themselves';
function copy() {
  const all = movers(), L = all.filter(copies), left = all.filter(n => !copies(n)).map(n => n.name), made = [], inner = n => [n, ...n.kids.flatMap(inner)]; if (!L.length) return all.length ? tell(`${noCopy}.`) : undefined;
  if (refuse([...new Set(L.flatMap(inner))].flatMap(n => ['p:' + n.name, ...[n.mat, ...(n.frames || []).map(f => f.mat)].map(m => 'm:' + scene().layout.mats[m]?.name)]))) return;
  const ok = edit(d => { for (const n of L) {
    const mine_ = new Set(inner(n).map(x => x.name)), r = E.duplicate(d.lay, layerIn(d, n).sec), to = new Map([...[...r.panes].map(([a, b]) => ['p:' + a, 'p:' + b]), ...[...r.mats].filter(([a]) => mine_.has(d.S.owner.get(a)?.n.name)).map(([a, b]) => ['m:' + a, 'm:' + b])]); d.lay = r.data; made.push(r.name); // (a material that moves for a layer outside doesn't move for the copy either)
    for (const s of ['start', 'loop']) { const more = (d[s]?.tracks || []).filter(t => to.has(t.id)).map(t => ({ ...structuredClone(t), id: to.get(t.id) })); if (more.length) { d.touch(s); d[s].tracks.push(...more); } }
  } }); if (!ok) return; if (made.length === 1) select(made[0]); else { dropKeys(); pickLayers(...made); repick(); reveal(); } if (left.length) tell(`${noCopy}: ${left.join(', ')}.`);
}
// Bring the picked layers forward (1) or send them back (-1) past the next one beside them. Picked ones that are side by side stay in order. ask: only say whether any of them can
function restack(by, ask) {
  const L = pickedLayers().sort((a, b) => by * (b.sec - a.sec)), stuck = new Set(), go = L.filter(n => { const kids = n.parent?.kids || [], next = kids[kids.indexOf(n) + by]; if (next && !stuck.has(next)) return true; stuck.add(n); return false; }); if (ask) return go.length > 0; if (!go.length) return;
  edit(d => { for (const n of go) { const r = E.movePane(d.lay, WC.parseLayout(d.lay).panes.find(p => p.name === n.name).sec, by); if (r) d.lay = r.data; } });
}
function sync() {
  if (!fields.length) return; const S = scene(), f = frame(), [s, x] = where(f), V = WC.layoutValues(S, f, !P.playing);
  const read = (n, p, i) => V.get(tid(n, p.kind, p.slot))?.[`${p.kind}${i >> 5}.${i & 31}`] ?? rest(n, p.kind, i, p.slot), alike = L => L.every(v => typeof v === 'number' ? Math.abs(v - L[0]) < 1e-3 : v === L[0]); // (when layers differ a field is empty)
  for (const { x: input, mark, say, sum, clash, p, i, ns, box, colour, corner, unit, pic } of fields) {
    if (sum) { sum.textContent = say(read); continue; } if (clash) { clash.textContent = otherOpacity(ns[0], p, read, V); continue; }
    if (say) { const L = [...new Set(ns.map(n => both(p, n, f)))]; say.textContent = L.length === 1 ? L[0] : L.some(t => /in the end/.test(t)) ? 'Some have another value in the end. That will change too.' : L.some(Boolean) ? 'Some are set by their keyframes' : ''; continue; }
    if (pic) { const W = ns.map(n => String(read(n, p, i))), same = alike(W.map(v => v.toLowerCase())), v = W[0], L = doc().files[k].filter(q => q.kind === 'picture').map(q => q.name), at = L.find(q => q.toLowerCase() === v.toLowerCase()), all = !same ? ['', ...L] : at ? L : [v, ...L]; if (input.length !== all.length || !same) input.replaceChildren(...all.map(q => el('option', { value: q, textContent: q.replace(/\.tpl$/i, '') || 'Several', disabled: !q || (q === v && !at) }))); input.value = same ? at || v : ''; continue; }
    if (colour) { const C = ns.map(n => hex(p.parts.slice(3 * (corner || 0), 3 * (corner || 0) + 3).map(([i]) => read(n, p, i)))), same = alike(C); input.classList.toggle('differ', !same); if (!same) input.title = 'They have different colours now'; if (!input.dataset.typed) input.value = C[0]; continue; }
    if (mark) { const H = ns.filter(n => hasKey(n.name, p, f)).length, on = H === ns.length; mark.classList.toggle('on', on); mark.classList.toggle('live', ns.some(n => alive(n, p, S))); mark.setAttribute('aria-label', on ? `Remove the ${p.name.toLowerCase()} keyframe here` : `Add a ${p.name.toLowerCase()} keyframe here`); mark.title = on ? 'Remove this keyframe' : ns.length > 1 && H ? `Add a keyframe here. ${H} of ${ns.length} have one.` : 'Add a keyframe here'; continue; }
    const W = ns.map(n => read(n, p, i)), same = alike(W), v = W[0]; if (box) { input.checked = same && !!v; input.indeterminate = !same; } else if (!input.dataset.typed) { input.placeholder = same ? '' : 'Several'; const text = !same ? '' : String(+(v / unit).toFixed(p.unit === 2.55 ? 0 : /^RL(TS|IM)$/.test(p.kind) ? 2 : 1) + 0); if (input.value === text) continue; input.value = text; if (document.activeElement === input) { input.blur(); input.focus({ preventScroll: true }); } } // (or typing the old number again wouldn’t count as a change)
  }
  if ($('skf')) $('skf').title = `Press a mark to add a keyframe at ${A.fmt(sec(f))}, or to remove the one that’s there.`;
  why(f);
}
// What a change in Layout does to the keyframes. With other values now than in the end, that's easy to get wrong.
const saying = (p, ns) => { const say = el('small', { className: 'moves' }); fields.push({ say, p, ns }); return say; };
function both(p, n, f) {
  if (steps_(p.kind) || p.colour) return 'Set by its keyframes'; const at = f => p.parts.map(([i, , unit = p.unit]) => +(now(n, p.kind, i, f, p.slot) / unit).toFixed(1) + 0), a = at(f), b = at(calm), L = p.parts.map((q, j) => j).filter(j => Math.abs(a[j] - b[j]) > .05); if (!L.length) return '';
  const pc = p.unit === 2.55 || p.unit === .01 ? '%' : '', one = v => L.every(j => v[j] === v[L[0]]), same = one(a) && one(b) && L.length === p.parts.length, list = (v, named) => same ? v[L[0]] + pc : L.map(j => `${named ? p.parts[j][1].replace(/ ?%$/, '') + ' ' : ''}${v[j]}${pc}`).join(', '); return `${list(a, true)} now, ${list(b, L.length > 1)} in the end. Both will change.`;
}

// ---------- why a layer can't be seen ----------
// Does the layer's own opacity get as far as the picture? Follows it through the mixing steps.
function fades(n) {
  const m = /^(pic1|txt1|wnd1)$/.test(n.type) && scene().layout.mats[n.mat]; if (!m) return n.type !== 'pan1' || !!(n.flag & 2); const b = m.blend, clear = !b || (b[0] === 1 && [b[1], b[2]].some(x => x === 4 || x === 5)); if (!m.tev.length) return clear;
  const c = [0, 0, 0, 0], a = [0, 0, 0, 0]; for (const t of m.tev) { // c, a: whether each of the chip's four stores carries it, in its colour and in its opacity
    const on = t[1] <= 4, rgb = i => i < 8 ? (i & 1 ? a : c)[i >> 1] : i === 11 && on, al = i => i < 4 ? a[i] : i === 5 && on, mix = (A, B, C, D, zero, one, get, op) => get(D) || (C === zero ? (op & 15) < 8 && get(A) : C === one ? (op & 15) < 8 ? get(B) : get(A) || get(B) : (A === zero && B === zero ? false : get(A) || get(B) || get(C)));
    const x = mix(t[4] & 15, t[4] >> 4, t[5] & 15, t[5] >> 4, 15, 12, rgb, t[6]), y = mix(t[8] & 7, t[8] >> 4 & 7, t[9] & 7, t[9] >> 4 & 7, 7, -1, al, t[10]); c[t[7] >> 1 & 3] = x; a[t[11] >> 1 & 3] = y;
  } return !!(c[0] || (clear && a[0]));
}
const line = n => { const L = []; for (; n; n = n.parent) L.push(n); return L; }, draws = n => /^(pic1|txt1|wnd1)$/.test(n.type);
// How much of each layer shows at a moment, 0 to 1: its opacity, times how much of it is inside the picture. Layers that never show aren't in it. `cover` has how much of the picture each one takes up.
function showing(f, hidden) {
  const S = scene(), v = A.viewOf(k), V = WC.layoutValues(S, f, true), out = new Map(); out.cover = new Map(); WC.placePanes(S.layout, V, v.wide, hidden, b => { if (!draws(b.n)) return; const C = corners(b), span = (i, half, all) => { const L = C.map(c => c[i]), lo = Math.min(...L), hi = Math.max(...L); return Math.max(0, Math.min(hi, half) - Math.max(lo, -half)) / (all ? 2 * half : Math.min(hi - lo || 1, 2 * half)); }; out.cover.set(b.n.name, span(0, v.w / 2, true) * span(1, v.h / 2, true)); out.set(b.n.name, Math.min(1, span(0, v.w / 2)) * Math.min(1, span(1, v.h / 2)) * b.a * faint(b.n, V)); }); return out;
}
// The opacity of a layer's picture, when its look has that
function faint(n, V) { if (n.type === 'wnd1' && n.frames.some((_, i) => texOf(n, 0, i + 1))) return 1; const m = scene().layout.mats[n.mat], l = m && draws(n) && lookOf(n), old = m && !l && m.tev[0]?.[8] === 33 && (m.tev[0][9] & 7) === 4; if (!m || (l ? /^(raw|none)$/.test(l.kept.see) : !old)) return 1; const M = owns(n) && V.get('m:' + m.name) || {}, at = i => clamp((M['RLMC0.' + i] ?? m.regs[i - 4]) / 255, 0, 1); return Math.max(at(11), m.maps.length && !l?.kept.see ? at(7) : 0); }
// Moments worth looking at: the keyframes, and halfway between them
function moments(ids) {
  const S = scene(), F = new Set([0, total()]); for (const [a, off, end] of [[S.start, 0, S.startLen], [S.loop, S.startLen, S.loopLen]]) for (const t of a?.tracks || []) if (!ids || ids.has(t.id)) for (const q of t.keys) if (q[0] >= 0 && q[0] <= end) F.add(off + Math.round(q[0]));
  const L = [...F].sort((a, b) => a - b), all = L.flatMap((f, i) => i ? [Math.round((f + L[i - 1]) / 2), f] : [f]), gap = Math.max(1, all.length / 160); return Array.from({ length: Math.ceil(all.length / gap) }, (_, i) => all[i * gap | 0]);
}
function usualColours(F) { // what each colour that changes is for most of the time
  const S = scene(), out = new Map(), ids = new Set([S.start, S.loop].flatMap(a => (a?.tracks || []).filter(t => /^RL(MC|VC)$/.test(t.kind) && t.target % 4 < 3 && t.target !== 16 && !E.flat(t)).map(t => [t.id, `${t.kind}${t.index}.${t.target}`].join('\n')))); if (!ids.size) return out; const all = F.map(f => WC.layoutValues(S, f, true));
  for (const x of ids) { const [id, key] = x.split('\n'), L = F.map((f, i) => [clamp(all[i].get(id)?.[key] ?? 0, 0, 255), (F[i + 1] ?? f) - (F[i - 1] ?? f)]).sort((a, b) => a[0] - b[0]); let half = L.reduce((s, q) => s + q[1], 0) / 2; out.set(id + key, L.find(q => (half -= q[1]) <= 0)[0]); } return out;
}
/* The moment Layout opens on: the last keyframe of the intro. Without an intro, or when things have left again by then, the first moment when the most layers show.
   A layer counts for as much of the time as it shows, or a flash that covers everything would win. One that shows for less than a tenth of the time also takes away what it covers. Large ones count for more, or a swarm of bubbles would beat the title. In the middle of a change of colour it counts for less. */
function arrived() {
  const S = scene(); if (!S.moves) return clamp(Math.round(P.at * FPS), 0, total()); const F = moments(), usual = usualColours(F), calmly = f => { const V = WC.layoutValues(S, f, true), L = showing(f); for (const [n, v] of L) { const p = node(n), off = [['p:' + n, V.get('p:' + n)], ...(owns(p) ? [['m:' + matName(p), V.get('m:' + matName(p))]] : [])].flatMap(([id, o]) => Object.entries(o || {}).map(([key, x]) => usual.has(id + key) ? Math.abs(clamp(x, 0, 255) - usual.get(id + key)) / 255 : 0)); L.set(n, v * (1 - Math.max(0, ...off))); } return L; }, seen = F.map(calmly), sum = new Map(); F.forEach((f, i) => { const len = (F[i + 1] ?? f) - (F[i - 1] ?? f); for (const [n, v] of seen[i]) sum.set(n, (sum.get(n) || 0) + v * len); });
  const score = L => { let s = 0, clear = 1; for (const [n, v] of L) { s += v * sum.get(n) * Math.sqrt(L.cover.get(n)); if (sum.get(n) < brief) clear *= 1 - v * L.cover.get(n); } return s * clear; }, brief = .2 * total() /* sum has every stretch twice */, all = seen.map(score), top = Math.max(...all), last = S.start ? Math.min(S.startLen, busy(S.start)) : 0; if (last && score(calmly(last)) >= .9 * top) return last; return F[Math.max(0, all.findIndex(s => s >= .98 * top))];
}
// The first moment when a layer shows as well as it ever does. null: never
const whens = new WeakMap();
function whenSeen(n) { const S = scene(), M = whens.get(S) || new Map(); whens.set(S, M); if (!M.has(n.name)) M.set(n.name, findSeen(n)); return M.get(n.name); }
function findSeen(n) { const kin = line(n), under = new Set(), dig = p => { under.add(p.name); p.kids.forEach(dig); }; dig(n); const ids = new Set(kin.flatMap(p => ['p:' + p.name, ...(matName(p) ? ['m:' + matName(p)] : [])])); if (!draws(n)) for (const x of under) ids.add('p:' + x); let best = 0, at = null; for (const f of moments(ids)) { let s = 0; for (const [x, v] of showing(f)) if (under.has(x)) s = Math.max(s, v); if (s > best + .02) { best = s; at = f; } } return at; }
/* Everything that keeps a layer from showing at a moment: [what to say, what to do about it]. Empty when nothing does, as far as the numbers say. */
function reasons(n, f) {
  const out = [], V = WC.layoutValues(scene(), f, true), v = A.viewOf(k), g = (p, key, d) => V.get('p:' + p.name)?.[key] ?? d, on = p => p === n ? '' : ` on ${p.name}`, go = (p, id) => () => show(p.name, id); let b = null; WC.placePanes(scene().layout, V, v.wide, null, x => { if (x.n === n) b = x; });
  for (const p of line(n)) {
    if (hide.has(p.name)) out.push([p === n ? 'you hid it with the dot in the list' : `you hid ${p.name} with the dot in the list`, () => { hide.delete(p.name); tree(); timeline(); P.draw(); }]); else if (WC.foreign(scene(), v.lang).has(p.name)) out.push([`it’s for another language${on(p)}`, () => { $('lang').value = langsOf(p)[0]; $('lang').dispatchEvent(new Event('change')); }]); if (!g(p, 'RLVI0.0', p.flag & 1)) out.push([`Visible is off${on(p)}`, go(p, VISIBLE)]);
    if (g(p, 'RLVC0.16', p.alpha) <= .5 && (p === n ? draws(n) || n.flag & 2 : p.flag & 2)) out.push([`Opacity is 0${on(p)}`, go(p, OPACITY)]); if ([6, 7].some(i => Math.abs(g(p, 'RLPA0.' + i, p.srt[i])) < 1e-3)) out.push([`Scale is 0${on(p)}`, go(p, 'RLPA.6')]);
  }
  if (!draws(n)) return out; if ([8, 9].some(i => Math.abs(g(n, 'RLPA0.' + i, n.srt[i])) < 1e-3)) out.push(['Size is 0', go(n, 'RLPA.8')]); if (faint(n, V) <= .002) { const name = propsOf(n).find(p => p.id === PICTURE_OPACITY)?.name || 'Picture opacity'; out.push([`${name} is 0`, go(n, PICTURE_OPACITY)]); }
  if (b && ![...b.m].some(Number.isNaN) && !out.length) { const C = corners(b); if ([0, 1].some(i => [1, -1].some(s => C.every(c => c[i] * s >= [v.w, v.h][i] / 2)))) out.push(['it’s outside the picture', go(n, POSITION)]); }
  const pic = n.type === 'pic1' && texOf(n)?.shown; if (pic && blankPic(pic)) out.push(['its picture is empty', () => { select(n.name); unfold($('sprops').querySelector('[aria-label="Replace this picture"]'))?.focus(); }]); if (n.type === 'txt1' && !n.text.trim()) out.push(['it has no words']); return out;
}
const blanks = new WeakMap(), blankPic = p => { if (!blanks.has(p)) { let e = true; for (let i = 3; i < p.data.length && e; i += 4) e = p.data[i] < 2; blanks.set(p, e); } return blanks.get(p); };
const unfold = x => { for (let d = x?.closest('.fold'); d; d = d.parentNode.closest('.fold')) { d.open = true; folds.add(d.dataset.fold); } return x; };
// Go to a value of a layer
function show(name, id) { const n = node(name), at = +id.split('@')[1] || 0; if (n?.frames && /^RL(MC|TS|TP|IM)/.test(id) && partOf(n) !== at) { piece.set(name, at); if (sel === name) panel(); } if (sel !== name || also.size) select(name); const x = fields.find(q => q.p?.id === id && q.x)?.x; if (!x) return; unfold(x); x.focus({ preventScroll: true }); x.scrollIntoView({ block: 'nearest' }); x.select?.(); }
let later = 0;
// The line under the name. What the numbers can't tell, like something in front of it, is looked for in the picture a little later.
function why(f) {
  const n = also.size ? null : node(), note = $('snote'); clearTimeout(later); if (!note) return; const say = (L, slow = '') => { note.dataset.slow = slow; const key = [n?.name, f, ...L.map(x => x[0])].join('|'); if (note.dataset.key === key) return; note.dataset.key = key; note.hidden = !L.length; if (!L.length) return note.replaceChildren(); const at = hold ? null : whenSeen(n);
    note.replaceChildren('It isn’t showing at this moment: ', ...L.flatMap(([text, fn], i) => [...(i ? [i === L.length - 1 ? ' and ' : ', '] : []), fn ? el('button', { className: 'cause', textContent: text, onclick: fn }) : text]), '. ', ...(at !== null && at !== f ? [el('button', { className: 'small', id: 'swhen', textContent: 'Go to when it shows', onclick: () => seek(at) })] : [])); };
  if (!n || P.playing || n.type === 'bnd1' || (!draws(n) && !line(n).some(p => p.kids.length))) return say([]); const L = reasons(n, f); if (L.length || !(draws(n) || n.kids.length)) return say(L); if (!note.dataset.slow || note.dataset.key.split('|')[0] !== n.name) say([]); const S = scene();
  later = setTimeout(() => { if (!k || scene() !== S || node() !== n || P.playing || hold || frame() !== f) return; const x = R.look(n); say(x === 'covered' ? [['something in front covers it']] : x === 'clear' ? [[n.type === 'pan1' ? 'nothing in it shows' : 'its look makes it see-through']] : [], x === 'seen' ? '' : 'yes'); }, 150);
}
// ---------- keyframes, by hand ----------
const hasKey = (name, p, f) => { const [s, x] = where(f), a = scene()[s], n = node(name); return !!a && !!n && p.parts.some(([i]) => { const t = E.track(a, tid(n, p.kind, p.slot), p.kind, i); return t && E.points(t).some(E.sameFrame(x)); }); };
// Give properties a keyframe at a frame, with the value they already have there
function addKeys(names, props, f) {
  names = [names].flat(); const [s, x] = where(f), prop = props.length > 1 ? '' : props[0].id, jobs = names.map(name => { const n = node(name); for (const p of props) mine.add(laneId(name, p.id)); return { name, n, vals: props.map(p => p.parts.map(([i]) => now(n, p.kind, i, f, p.slot))) }; });
  edit(d => { const a = segment(d, s); for (const { n, vals } of jobs) props.forEach((p, q) => p.parts.forEach(([i], j) => { const id = tid(n, p.kind, p.slot), t = E.track(a, id, p.kind, i); if (t?.hermite) E.addPoint(t, x); else E.setValue(a, id, p.kind, i, x, num(a, p.kind, vals[q][j])); })); if (names.length > 1) return dropKeys();
    const [{ name, n }] = jobs, K = { id: keyId(name, prop, s, x), row: name, prop, s, f: x, off: f - x, tracks: props.flatMap(p => p.parts.map(([i]) => ({ id: tid(n, p.kind, p.slot), kind: p.kind, index: i >> 5, target: i & 31 }))) }; pickKeys(atoms(K), K); });
}
// For several layers: one for those that have none here, or else none for all of them
function toggleKey(names, p) {
  names = [names].flat(); const f = frame(), [s, x] = where(f), none = names.filter(n => !hasKey(n, p, f)); if (none.length) return addKeys(none, [p], f); for (const n of names) mine.add(laneId(n, p.id));
  edit(d => { const a = segment(d, s); for (const name of names) for (const [i] of p.parts) { const t = E.track(a, tid(node(name), p.kind, p.slot), p.kind, i); if (t) E.removePoint(a, t, x); } });
}
// Stop animating a property. It stays the way it looks right now.
function dropLane(name, p) {
  const f = frame(), n = node(name), vals = p.parts.map(([i]) => now(n, p.kind, i, f, p.slot)), id = tid(n, p.kind, p.slot); mine.delete(laneId(name, p.id));
  edit(d => { for (const s of ['start', 'loop']) { const gone = d[s]?.tracks.filter(t => t.id === id && laneOf(t, n).id === p.id) || []; if (gone.length) { d.touch(s); d[s].tracks = d[s].tracks.filter(t => !gone.includes(t)); } } p.parts.forEach(([i], j) => settle(d, n, p.kind, i, vals[j], p.slot)); }, null, true);
}

// ---------- groups ----------
const pickedLayers = () => pick.layers.map(x => node(x)).filter(Boolean);
function noGroup() { const L = pickedLayers(); return L.some(n => !n.parent) ? 'The outermost layer can’t go in a group.' : L.some(n => n.parent !== L[0].parent) ? 'These sit in different groups. Pick layers that are side by side in the list.' : ''; }
// Move a layer's place and all its place keyframes: x becomes x * times + plus. The same for its scale.
function remap(d, name, by) {
  const L = WC.parseLayout(d.lay).panes.find(p => p.name === name), srt = {}; for (const [i, times, plus] of by) { srt[i] = L.srt[i] * times + plus; for (const s of ['start', 'loop']) { const t = d[s] && E.track(d[s], 'p:' + name, 'RLPA', i); if (t) { d.touch(s); t.keys = t.keys.map(([f, v, m]) => [f, v * times + plus, m * times]); } } } d.lay = E.setPane(d.lay, L.sec, { srt });
}
// An empty one to drag things into, or around everything that's picked
function newGroup() { if (also.size && !noGroup()) return group(); let made; const ok = edit(d => { const g = E.groupPanes(d.lay, [], { x: 0, y: 0, w: 100, h: 100 }); d.lay = g.data; made = g.name; }); if (ok) { select(made); $('sname')?.focus(); $('sname')?.select(); } }
// Dropping a layer on one that isn't in a group makes a group of the two
function groupWith(names, target) {
  const n = undo.length; relocate(names, target, 'front'); if (undo.length === n) return; pickLayers(target, ...names); const ok = group(); if (undo.length > n + 1) undo.length = n + 1; if (!ok) travel(undo, []); // one step to undo
}
function group() {
  const L = pickedLayers(); if (L.length < 2 || noGroup()) return; const at = L.flatMap(n => { const b = R.placed.get(n.sec); return b ? corners(b).map(c => back(b.parent, ...c)).filter(Boolean) : [[n.srt[0], n.srt[1]]]; }), xs = at.map(p => p[0]), ys = at.map(p => p[1]), l = Math.min(...xs), r = Math.max(...xs), b = Math.min(...ys), t = Math.max(...ys), x = Math.round((l + r) / 2), y = Math.round((b + t) / 2); let made;
  const ok = edit(d => { for (const n of L) remap(d, n.name, [[0, 1, -x], [1, 1, -y]]); const g = E.groupPanes(d.lay, L.map(n => n.sec), { x, y, w: Math.max(1, r - l), h: Math.max(1, t - b) }); d.lay = g.data; made = g.name; }, null, true); if (ok) select(made); return ok;
}
// Put layers somewhere else in the list. They stay where they are on the screen: their place and size are worked out again for the new group.
function relocate(names, target, how) {
  const S = scene(), T = node(target), L = names.map(x => node(x)).filter(n => n && n.parent && n !== T), within = (n, g) => { for (let p = n; p; p = p.parent) if (p === g) return true; return false; }; if (!T || (how !== 'into' && !T.parent)) return;
  const list = L.filter(n => !within(T, n) && !L.some(o => o !== n && within(n, o))).sort((a, b) => how === 'front' ? b.sec - a.sec : a.sec - b.sec), home = how === 'into' ? T : T.parent, H = R.placed.get(home.sec)?.m; if (!list.length) return;
  const by = new Map(list.map(n => { const P0 = R.placed.get(n.sec)?.parent; if (!P0 || !H || n.parent === home) return [n.name, null]; const o = back(H, P0[3], P0[7]), u = back(H, P0[3] + P0[0], P0[7] + P0[4]), v = back(H, P0[3] + P0[1], P0[7] + P0[5]); if (!o || !u || !v) return [n.name, null];
    const a = u[0] - o[0], c = u[1] - o[1], b = v[0] - o[0], e = v[1] - o[1], w = Math.hypot(a, c), turn = Math.atan2(c, a) * 180 / Math.PI, h = (a * e - b * c) / (w || 1), x = now(n, 'RLPA', 0), y = now(n, 'RLPA', 1), straight = Math.abs(turn) < 1e-3; // turned groups: right at this moment, and its movement keeps its own direction
    return [n.name, [...(straight ? [[0, a, o[0]], [1, e, o[1]]] : [[0, 1, a * x + b * y + o[0] - x], [1, 1, c * x + e * y + o[1] - y]]), ...(straight ? [] : [[5, 1, turn]]), [6, w, 0], [7, h, 0]].filter(([, t, p]) => Math.abs(t - 1) > 1e-6 || Math.abs(p) > 1e-6)]; }));
  edit(d => { for (const n of list) { const f = by.get(n.name); if (f?.length) remap(d, n.name, f); const L = WC.parseLayout(d.lay), at = x => L.panes.find(p => p.name === x).sec, r = E.placePane(d.lay, at(n.name), at(target), how); if (r) d.lay = r; } }, null, true);
}
function rename(to) {
  const n = node(), old = n.name; to = to.replace(/[^\x20-\x7e]/g, '').trim().slice(0, 16); if (!to || to === old) return panel(); if (scene().layout.panes.some(p => p.name === to)) { panel(); return A.fail(new Error(`There’s already a layer called ${to}.`)); } if (refuse(['p:' + old, 'p:' + to])) return panel();
  pickLayers(...pick.layers.map(x => x === old ? to : x)); dropKeys(); for (const s of [openRows, hide]) if (s.delete(old)) s.add(to); if (auto === old) auto = to; for (const s of [mine, curves, muted]) for (const m of [...s]) if (m.startsWith(laneId(old, ''))) s.add(laneId(to, '') + m.slice(laneId(old, '').length));
  edit(d => { d.lay = E.renamePane(d.lay, n.sec, to); for (const s of ['start', 'loop']) for (const t of d[s]?.tracks || []) if (t.id === 'p:' + old) { d.touch(s); t.id = 'p:' + to; } });
}
function noUngroup(n) {
  const S = scene(), flat = tracksAll(S, n.name).every(E.flat); return !n.kids.length ? 'There’s nothing in it' : S.layout.groups.some(g => g.panes.includes(n.name)) ? 'The Wii uses this group to pick a language' : !flat ? 'It has its own animation, which would be lost. Remove that first.' : now(n, 'RLPA', 5) % 360 || now(n, 'RLPA', 3) || now(n, 'RLPA', 4) || n.flag & 4 || !now(n, 'RLVI', 0) || (n.flag & 2 && now(n, 'RLVC', 16) < 255) ? 'It’s turned, hidden or see-through, so taking it away would change how things look' : '';
}
const tracksAll = (S, name) => [S.start, S.loop].filter(Boolean).flatMap(a => a.tracks.filter(t => t.id === 'p:' + name));
function ungroup() {
  const n = node(); if (!n || noUngroup(n)) return; const [x, y, w, h] = [0, 1, 6, 7].map(i => now(n, 'RLPA', i)), kids = n.kids.map(c => c.name);
  const ok = edit(d => { for (const c of kids) remap(d, c, [[0, w, x], [1, h, y], [6, w, 0], [7, h, 0]]); d.lay = E.ungroup(d.lay, n.sec); for (const s of ['start', 'loop']) if (d[s]?.tracks.some(t => t.id === 'p:' + n.name)) { d.touch(s); d[s].tracks = d[s].tracks.filter(t => t.id !== 'p:' + n.name); } pickLayers(); }, null, true); if (ok) select(kids[kids.length - 1]);
}
function remove() {
  const S = scene(), L = movers().filter(n => n !== S.layout.root); if (!L.length) return; const inner = new Set(), dig = p => { inner.add(p); p.kids.forEach(dig); }; L.forEach(dig); const gone = new Set([...[...inner].map(p => 'p:' + p.name), ...[...S.owner].filter(([, o]) => inner.has(o.n)).map(([name]) => 'm:' + name)]); if (refuse([...gone])) return; pickLayers(); dropKeys();
  edit(d => { for (const n of L) d.lay = E.removePane(d.lay, WC.parseLayout(d.lay).panes.find(p => p.name === n.name).sec).data; for (const s of ['start', 'loop']) if (d[s]?.tracks.some(t => gone.has(t.id))) { d.touch(s); d[s].tracks = d[s].tracks.filter(t => !gone.has(t.id)); } });
}
// f: a picture that's already a file here
function place(f) {
  const [w, h] = k === 'banner' ? [400, 300] : [110, 80], z = Math.min(1, w / f.shown.w, h / f.shown.h); let name;
  edit(d => { if (!d.files.includes(f)) d.files = [...d.files, f]; const r = E.addPicture(d.lay, f.name, Math.round(f.shown.w * z), Math.round(f.shown.h * z)); d.lay = r.data; name = r.name; }); if (node(name)) select(name);
}
async function addFile(file) { const part = k, f = await A.newPicture(k, file); if (f && k === part) { f.part = k; place(f); } }

// ---------- the picture, and dragging things in it ----------
/* Zoomed in, the frame is larger than its box and shifted, and the canvas only covers what can be seen of it, so that it stays sharp without growing. part: which piece of the whole picture that is, for the renderer. */
function size() {
  const box = $('sstage'), W = box.clientWidth, H = box.clientHeight; if (!W || !H) return; const wide = $('studio').classList.contains('wide'), ratio = k === 'banner' ? wide ? 16 / 9 : 4 / 3 : wide ? 534 / 292 : 516 / 390, pad = 18, fit = Math.min(W - 2 * pad, (H - 2 * pad) * ratio), dpr = devicePixelRatio || 1, top = Math.max(1, Math.min(16, R.gl.getParameter(R.gl.MAX_VIEWPORT_DIMS)[0] / fit / dpr));
  pz.k = clamp(pz.k, .25, top); for (const a of ['x', 'y']) pz[a] = pz.k > 1 ? clamp(pz[a], 0, 1) : .5; const w = fit * pz.k, h = w / ratio, l = W / 2 - pz.x * w, t = H / 2 - pz.y * h, px = v => v + 'px'; Object.assign($('sframe').style, { width: px(w), height: px(h), left: px(l), top: px(t) });
  const c = $('scanvas'), o = $('sover'), cut = pz.k > 1, FW = Math.round(w * dpr), FH = Math.round(h * dpr), side = (at, len, room, all) => cut ? [clamp(Math.floor(-at * dpr), 0, all - 1), clamp(Math.ceil((room - at) * dpr), 1, all)] : [0, all], [x0, x1] = side(l, w, W, FW), [y0, y1] = side(t, h, H, FH), cw = Math.max(1, x1 - x0), ch = Math.max(1, y1 - y0);
  Object.assign(c.style, cut ? { position: 'absolute', left: px(x0 / dpr), top: px(y0 / dpr), width: px(cw / dpr), height: px(ch / dpr), maskSize: `${w}px ${h}px`, maskPosition: `${-x0 / dpr}px ${-y0 / dpr}px` } : { position: '', left: '', top: '', width: '', height: '', maskSize: '', maskPosition: '' });
  if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; } if (o.width !== Math.round(W * dpr) || o.height !== Math.round(H * dpr)) { o.width = Math.round(W * dpr); o.height = Math.round(H * dpr); }
  const v = A.viewOf(k), text = pz.k === 1 ? 'Fit' : Math.round(pz.k * 100) + '%'; geo = { dpr, W, H, l, t, w, h, top, part: cut ? [x0, FH - y1, FW, FH] : null, px: (x, y) => [l + (x / v.w + .5) * w, t + (.5 - y / v.h) * h], units: (X, Y) => [((X - l) / w - .5) * v.w, (.5 - (Y - t) / h) * v.h] };
  if ($('spzfit').textContent !== text) $('spzfit').textContent = text; $('spzfit').setAttribute('aria-label', pz.k === 1 ? 'The whole picture is shown' : `The picture is at ${text}. Show the whole picture`); $('spzout').disabled = pz.k <= .25; $('spzin').disabled = pz.k >= top;
}
// Zoom so that a spot of the box, in its pixels, keeps showing what it does. Without one: the picked layer when it's in view, or else the middle
const PZ = [.25, .5, .75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16];
function zoomPic(z, X, Y) {
  if (!geo) return; if (X === undefined) { const q = !also.size && outline(node()), c = q && [0, 1].map(i => (q[0][i] + q[2][i]) / 2); [X, Y] = c && c[0] > 0 && c[0] < geo.W && c[1] > 0 && c[1] < geo.H ? c : [geo.W / 2, geo.H / 2]; }
  z = clamp(z, .25, geo.top); if (Math.abs(z - 1) < .03) z = 1; const by = z / pz.k; Object.assign(pz, { k: z, x: (geo.W / 2 - X + (X - geo.l) * by) / (geo.w * by), y: (geo.H / 2 - Y + (Y - geo.t) * by) / (geo.h * by) }); P.draw();
}
const stepPic = by => zoomPic(by > 0 ? PZ.find(z => z > pz.k * 1.01) ?? 16 : PZ.findLast(z => z < pz.k * .99) ?? .25), fitPic = () => { pz.k = 1; P.draw(); };
// Move what's seen by some pixels
function pan(dx, dy) { if (!geo || pz.k <= 1) return; pz.x += dx / geo.w; pz.y += dy / geo.h; P.draw(); }
const to = (m, x, y) => [m[0] * x + m[1] * y + m[3], m[4] * x + m[5] * y + m[7]], corners = b => [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y - b.h], [b.x, b.y - b.h]].map(p => to(b.m, ...p));
const back = (m, x, y) => { const D = m[0] * m[5] - m[1] * m[4]; if (Math.abs(D) < 1e-9) return null; x -= m[3]; y -= m[7]; return [(m[5] * x - m[1] * y) / D, (m[0] * y - m[4] * x) / D]; };
function handles() {
  const n = node(), b = n && R.placed.get(n.sec); if (!b) return null; const C = corners(b).map(p => geo.px(...p)), O = geo.px(b.m[3], b.m[7]), mid = [(C[0][0] + C[1][0]) / 2, (C[0][1] + C[1][1]) / 2], low = [(C[2][0] + C[3][0]) / 2, (C[2][1] + C[3][1]) / 2], l = Math.hypot(mid[0] - low[0], mid[1] - low[1]) || 1, spin = [mid[0] + (mid[0] - low[0]) / l * 22, mid[1] + (mid[1] - low[1]) / l * 22 - (l === 1 ? 22 : 0)], { W, H } = geo;
  if (mid[0] > 0 && mid[0] < W && mid[1] > 0 && mid[1] < H) { spin[0] = clamp(spin[0], 9, W - 9); spin[1] = clamp(spin[1], 9, H - 9); } return { b, C, O, spin, mid }; // (it stays within reach when the layer is as large as the picture)
}
function overlay() {
  const o = $('sover'), g = o.getContext('2d'); g.setTransform(geo.dpr, 0, 0, geo.dpr, 0, 0); g.clearRect(0, 0, o.width, o.height); if (P.playing) return; const H = also.size ? null : handles(), line = (pts, shut) => { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); if (shut) g.closePath(); g.stroke(); };
  if (also.size) for (const n of pickedLayers()) { const q = outline(n); if (q) for (const [c, w] of [['#000a', 4], ['#34beed', 2]]) { g.strokeStyle = c; g.lineWidth = w; line(q, true); } }
  const q = point && !pick.layers.includes(point) && outline(node(point)); if (q) { for (const [c, w] of [['#000a', 4], ['#b5b6f7', 2]]) { g.strokeStyle = c; g.lineWidth = w; line(q, true); } } if (!H) return;
  for (const [c, w] of [['#000a', 4], ['#34beed', 2]]) { g.strokeStyle = c; g.lineWidth = w; line(H.C, true); line([H.mid, H.spin]); line([[H.O[0] - 6, H.O[1]], [H.O[0] + 6, H.O[1]]]); line([[H.O[0], H.O[1] - 6], [H.O[0], H.O[1] + 6]]); }
  g.fillStyle = '#fff'; g.strokeStyle = '#ff4800'; g.lineWidth = 2; for (const [x, y] of H.C) { g.beginPath(); g.rect(x - 5, y - 5, 10, 10); g.fill(); g.stroke(); } g.beginPath(); g.arc(...H.spin, 6, 0, 7); g.fill(); g.stroke();
}
// Around a layer, or around everything in a group
function outline(n) {
  if (!n) return null; const b = R.placed.get(n.sec), box = b => corners(b).map(p => geo.px(...p)); if (draws(n) || !n.kids.length) return b ? box(b) : null; const at = [], dig = p => { const b = draws(p) && R.placed.get(p.sec); if (b) at.push(...box(b)); p.kids.forEach(dig); }; dig(n); if (!at.length) return null;
  const xs = at.map(p => p[0]), ys = at.map(p => p[1]), l = Math.min(...xs), r = Math.max(...xs), t = Math.min(...ys), u = Math.max(...ys); return [[l, t], [r, t], [r, u], [l, u]];
}
// Everything under a spot, front to back. See-through parts of pictures don't count.
function under(x, y) {
  const hit = []; for (const b of [...R.placed.values()].reverse()) { // (text counts as a whole, not letter by letter)
    const q = b.n.type !== 'pan1' && b.n.type !== 'bnd1' && b.a > 0 && b.w && b.h && back(b.m, x, y); if (!q) continue; const u = (q[0] - b.x) / b.w, v = (b.y - q[1]) / b.h; if (u < 0 || u > 1 || v < 0 || v > 1) continue;
    if (b.n.type === 'txt1' ? faint(b.n, R.V) <= 0 : !R.marks(b, x, y)) continue; hit.push(b.n.name);
  } return hit;
}
const inside = (b, x, y) => { const q = b && back(b.m, x, y); return q && q[0] >= b.x && q[0] <= b.x + b.w && q[1] <= b.y && q[1] >= b.y - b.h; }, prop = id => PROPS.find(p => p.id === id);
function dragStart(e) {
  if (e.button === 1 || (!e.button && e.altKey && pz.k > 1)) { $('sover').setPointerCapture(e.pointerId); $('sover').style.cursor = 'grabbing'; hold = { how: 'pan', X: e.clientX, Y: e.clientY }; return; } if (e.button) return; if (P.playing) { P.pause(); P.draw(); } const r = $('sover').getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top, H = also.size ? null : handles(), near = p => Math.hypot(p[0] - X, p[1] - Y) < 12, u = geo.units(X, Y); let how = 'move', fresh = false, more = null; $('sover').focus({ preventScroll: true });
  if (H && near(H.spin)) how = 'spin'; else if (H && H.C.some(p => near(p) && Math.hypot(p[0] - H.O[0], p[1] - H.O[1]) > 6)) how = 'scale'; else {
    const v = A.viewOf(k), top = Math.abs(u[0]) <= v.w / 2 && Math.abs(u[1]) <= v.h / 2 && under(...u)[0], on = pickedLayers().some(n => inside(R.placed.get(n.sec), ...u)); if (e.shiftKey || e.metaKey) { if (on) more = top; else { if (!top) return; select(top, true); fresh = true; } } // more: Shift-click inside what's picked adds or takes away, but holding Shift can also be the start of a straight drag
    else if (!on) { if (!top) { select(null); return; } select(top); fresh = true; } }
  const n = node(), L = movers(), b = n && R.placed.get(n.sec); if (!n || (how === 'move' ? !L.some(n => R.placed.get(n.sec)) : !b)) return; $('sover').setPointerCapture(e.pointerId); hold = { how, fresh, more, X, Y, u, b, n, all: L.map(n => ({ name: n.name, p: R.placed.get(n.sec)?.parent, was: { 0: now(n, 'RLPA', 0), 1: now(n, 'RLPA', 1) } })), from: take(), was: { 5: now(n, 'RLPA', 5), 6: now(n, 'RLPA', 6), 7: now(n, 'RLPA', 7) }, moved: false };
}
function dragMove(e) {
  const h = hold; if (!h?.how) return; if (h.how === 'pan') { pan(h.X - e.clientX, h.Y - e.clientY); h.X = e.clientX; h.Y = e.clientY; return; } const r = $('sover').getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top; if (!h.moved) { if (Math.hypot(X - h.X, Y - h.Y) < 4) return; h.moved = true; undo.push(h.from); redo = []; }
  const [x, y] = geo.units(X, Y), O = h.b && [h.b.m[3], h.b.m[7]], w = h.was, go = (id, pairs) => { put(h.from, true); const from = { was: w }; edit(pairs.map(([i, v]) => d => change(prop(id), i, v, from)(d)), h.from); };
  if (h.how === 'move') { let dx = x - h.u[0], dy = y - h.u[1]; if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; } put(h.from, true); edit(d => { for (const q of h.all) inParent(q.p, dx, dy).forEach((a, i) => change(prop(POSITION), i, Math.round((q.was[i] + a) * 10) / 10, q, node(q.name))(d)); }, h.from); }
  if (h.how === 'spin') { let d = (Math.atan2(y - O[1], x - O[0]) - Math.atan2(h.u[1] - O[1], h.u[0] - O[0])) * 180 / Math.PI; d = ((d + 540) % 360) - 180; let v = w[5] + d; v = e.shiftKey ? Math.round(v / 15) * 15 : Math.round(v * 10) / 10; go('RLPA.5', [[5, v]]); }
  if (h.how === 'scale') { const a = back(h.b.m, ...h.u), q = back(h.b.m, x, y); if (!a || !q) return; const both = Math.hypot(x - O[0], y - O[1]) / Math.max(1e-6, Math.hypot(h.u[0] - O[0], h.u[1] - O[1])), z = i => Math.max(.01, e.shiftKey ? Math.abs(a[i]) > 1e-3 ? q[i] / a[i] : 1 : both); go('RLPA.6', [[6, w[6] * z(0)], [7, w[7] * z(1)]]); }
}
function dragEnd(e) { if (e.type === 'pointerup') dragMove(e); const h = hold; hold = null; if (!h?.how) return; if (h.how === 'pan') { $('sover').style.cursor = ''; return; } if (!h.moved && h.more !== null) { if (h.more) select(h.more, true); } else if (!h.moved && !h.fresh) { const L = under(...h.u), i = L.indexOf(sel); if (L.length) select(also.size ? L.find(x => pick.layers.includes(x)) || L[0] : L[(i + 1) % L.length]); } else sync(); } // clicking again picks what's behind

// ---------- the timeline ----------
// The one button for lengths sits left of the ruler (timeline makes it). This is what it opens.
function lengths() {
  const S = scene(), len = (name, s, v) => el('label', { className: 'len' }, el('span', { textContent: name + ', s' }), timeBox(name, v, f => setLen(s, clamp(f || v, 6, 18000)))), can = k === 'banner' && S.loopFile;
  $('slens').replaceChildren(...(S.startFile ? [len('Intro', 'start', S.startLen)] : []), len(S.loops ? 'Loop' : S.startFile ? 'The rest' : 'Length', 'loop', S.loopLen), ...(can ? [el('button', { className: 'small', textContent: S.startFile ? 'Remove intro' : 'Add intro', title: S.startFile ? 'Keep only the loop' : 'A part that plays once, before the loop', onclick: () => { if (S.others.length) return A.fail(new Error('This channel’s own program looks for its animations by file name, so an intro can’t be added or removed here.')); dropKeys(); edit(S.startFile ? dropIntro : addIntro); show_(0); } })] : []), el('p', { className: 'note', textContent: `${S.startFile ? 'The intro plays once, then the loop repeats.' : can ? 'An intro is a part that plays once, before the loop.' : 'An icon only has this one part.'} You can also drag the ${S.startFile ? 'coloured ends' : 'end'} in the ruler.` }));
  warn();
}
const lengthsText = () => { const S = scene(), t = f => `${secs(f)} s`; return S.startFile ? [['intro', `Intro ${t(S.startLen)}`], ['', ' · '], ['loop', `${S.loops ? 'Loop' : 'Then'} ${t(S.loopLen)}`]] : [['loop', `${S.loops ? 'Loop' : 'Plays once,'} ${t(S.loopLen)}`]]; };
// Keyframes that a new length cuts off are gone, so say so. until: the part's new length, or null to count from the old one
const cutBy = (s, until) => rows.flatMap(marksOf).filter(x => x.s === s && x.f > until).length, sayCut = n => { if (n && $('alert').hidden) tell(`${some(n)} ${n > 1 ? 'are' : 'is'} cut off. Undo brings ${n > 1 ? 'them' : 'it'} back.`); };
function setLen(s, f) { const n = cutBy(s, f); if (edit(d => E.setLength(segment(d, s), f))) { fit(frame()); timeline(); sayCut(n); } }
/* What jumps when the loop starts over, and what to do about it. That depends on why. A layer that can't be seen at the loop's first frame, and stays somewhere in view later, is coming in: it belongs in the intro.
   One message at a time: entrances first. Layers that are to be left alone stay so until the editor closes. */
const list_ = L => L.length > 3 ? `${L.slice(0, 2).join(', ')} and ${L.length - 2} more` : L.length > 1 ? `${L.slice(0, -1).join(', ')} and ${L[L.length - 1]}` : L[0];
function entering(names, bad) {
  const S = scene(), at = [S.startLen, total()].map(f => showing(f)), most = (V, n) => Math.max(V.get(n.name) || 0, ...n.kids.map(c => most(V, c))); return names.filter(x => { const n = node(x); return most(at[0], n) <= .02 && most(at[1], n) > .02 && bad.every(t => t.id !== 'p:' + x || E.settles(t, S.loopLen)); });
}
function warn() {
  const S = scene(), bad = E.jumps(S).filter(t => node(t.id.slice(2)) && !quiet.has(t.id.slice(2))), all = [...new Set(bad.map(t => t.id.slice(2)))], come = bad.length ? entering(all, bad) : [], L = come.length ? come : all, one = L.length === 1, box = $('sjump'), own = k === 'banner' && !(S.others.length && !S.startFile);
  const text = !L.length ? '' : !come.length ? `${list_(L)} jump${one ? 's' : ''} when the loop starts over.` : own ? `${list_(L)} come${one ? 's' : ''} in again each time round.` : k === 'icon' ? `An icon has no intro, so ${list_(L)} come${one ? 's' : ''} in each time round. Brawl’s does too.` : `${list_(L)} come${one ? 's' : ''} in again each time round, and this channel can’t get an intro.`; box.hidden = !text; if (box.title === text) return; box.title = text; // (said once, not after every change)
  const b = (textContent, title, onclick) => el('button', { className: 'small', textContent, title, onclick }), match = b('Match ends', `Bring ${one ? 'it' : 'them'} back to where the loop starts`, () => edit(d => { segment(d, 'loop'); for (const t of E.jumps(d.S)) if (L.includes(t.id.slice(2))) E.matchEnds(d.S, t); })), leave = b('Leave it', 'It’s meant to be like this. Nothing changes, and this message stays away until the editor is closed.', () => { for (const x of L) quiet.add(x); warn(); });
  box.replaceChildren(el('span', { textContent: text }), ...(!come.length ? [match, leave] : own ? [b('Make it the intro', `${one ? 'It comes' : 'They come'} in once, before the loop. The loop starts with ${one ? 'it' : 'them'} in place.`, () => toIntro(L)), leave] : [leave, match]));
}
function toIntro(names) {
  dropKeys(); if (!edit(d => { const r = E.entranceToIntro(d.S, names.map(x => { const n = node(x); return ['p:' + x, ...(matName(n) && owns(n) ? ['m:' + matName(n)] : [])]; })); if (!r) throw new Error('There’s nothing here that comes in and then stays.'); if (d.S.startFile) d.data = r; else d.files = A.withIntro(k, r.start, r.loop); })) return; show_(0); tell(`${list_(names)} now come${names.length > 1 ? '' : 's'} in once, in the intro.`);
}
const sig = t => [t.id, t.kind, t.index, t.target].join();
function gather() {
  const S = scene(), segs = [['start', S.start, 0], ['loop', S.loop, S.startLen]].filter(x => x[1]), left = new Set(segs.flatMap(([s, a]) => a.tracks.map(sig))), out = [];
  const add = (name, ids) => {
    const n = node(name), lanes = new Map(); for (const [s, a, off] of segs) for (const t of a.tracks) if (ids.includes(t.id) && left.has(sig(t))) { const { id, name } = laneOf(t, n); if (!lanes.has(id)) lanes.set(id, { id, name, list: [] }); lanes.get(id).list.push({ s, t, off }); }
    for (const g of lanes.values()) for (const x of g.list) left.delete(sig(x.t)); const G = [...lanes.values()].filter(g => listing === 'all' || pick.layers.includes(name) || mine.has(laneId(name, g.id)) || g.list.some(x => !E.flat(x.t))); if ((G.length || pick.layers.includes(name) || (n && listing === 'all')) && (listing !== 'selected' || pick.layers.includes(name))) out.push({ name, label: n ? name : 'Other', groups: G });
  };
  for (const [n] of order()) add(n.name, ['p:' + n.name, ...(S.layout.mats[n.mat] && owns(n) ? ['m:' + matName(n)] : [])]);
  const more = [...left].map(x => x.split(',')[0]); if (more.length) add(LOOSE, more); const listed = new Set(out.map(r => r.name));
  for (const r of out) { const n = node(r.name), ids = n ? propsOf(n).map(p => p.id) : [], at = g => { const i = ids.indexOf(g.id); return i < 0 ? 99 : i; }; r.groups.sort((a, b) => at(a) - at(b)); r.deep = n ? Math.min(4, line(n).slice(1).filter(p => listed.has(p.name)).length) : 0; r.dim = !!n && (hidden(n) || !!foreign(n)); } return out;
}
// One row's keyframes: every track in it that has a point on a frame, together
function keysOf(row, prop, list) { const m = new Map(); for (const { s, t, off } of list) for (const p of E.points(t)) { const f = Math.round(p.f); if (f < 0 || f > (s === 'start' ? scene().startLen : scene().loopLen)) continue; const id = keyId(row, prop, s, f); if (!m.has(id)) m.set(id, { id, row, prop, s, f, off, tracks: [] }); m.get(id).tracks.push(t); } return [...m.values()].sort((a, b) => a.off + a.f - b.off - b.f); }
// Keyframes on every frame or so, closer together than they're wide, are shown as one bar. per: how many pixels a frame is
const runs = (K, per) => { const out = []; for (const x of K) { const r = out[out.length - 1], z = r?.[r.length - 1]; if (z && z.s === x.s && x.f - z.f <= 3 && (x.f - z.f) * per < 9) r.push(x); else out.push([x]); } return out.flatMap(r => r.length < 5 ? r : [{ ...r[0], run: r }]); };
const pct = f => (f - win[0]) / (win[1] - win[0]) * 100;
const lay = (x, r, prop) => { x.dataset.row = r.name; x.dataset.prop = prop; x.classList.toggle('dim', r.dim); x.style.setProperty('--deep', r.deep); };
function timeline() {
  if (mode !== 'animation') return; const S = scene(), T = total(), focus = document.activeElement?.dataset?.key; if (!hold?.fence) win[1] = Math.min(win[1], Math.max(T, win[0] + 1)); rows = gather(); keys = []; chosen = []; const wide = geometry().width, per = wide / (win[1] - win[0]);
  marks = []; const line = (r, lane, list, cls) => { // lane: null for the layer's own row
    const prop = lane?.id || '', K = keysOf(r.name, prop, list), name = el('div', { className: 'tname ' + cls }), cell = el('div', { className: 'tcell ' + cls }), bars = []; for (const x of [name, cell]) lay(x, r, prop); const shown_ = runs(K, per);
    if (!lane && pick.keys.size) for (const x of K) { const l = lit(x); if (l) chosen.push({ r, K: x, all: l === ' on', lanes: r.groups.filter(g => g.list.some(q => q.s === x.s && x.tracks.includes(q.t) && pick.keys.has(aid(x.s, x.f, q.t)))) }); }
    for (const s of ['start', 'loop']) { const L = K.filter(x => x.s === s); for (let i = 0; i + 1 < L.length; i++) { const a = L[i], b = L[i + 1], x = clamp(pct(a.off + a.f), 0, 100), y = clamp(pct(b.off + b.f), 0, 100); if (y > x && list.some(q => q.s === s && Math.abs(WC.sampleTrack(q.t, a.f) - WC.sampleTrack(q.t, b.f - .01)) + Math.abs(WC.sampleTrack(q.t, a.f) - WC.sampleTrack(q.t, (a.f + b.f) / 2)) > 1e-3)) { const bar = el('i', { className: 'tbar' }); bar.style.left = x + '%'; bar.style.width = y - x + '%'; bars.push(bar); } } }
    const what = `${r.label}, ${lane?.name || 'everything'}`; cell.append(...bars, ...shown_.filter(x => (x.run ? x.run[x.run.length - 1] : x).f + x.off >= win[0] - .01 && x.off + x.f <= win[1] + .01).map(x => {
      const b = el('button', { className: 'tkey' + (x.run ? ' trun' : '') + lit(x) }), a = x.off + x.f, z = x.run && x.off + x.run[x.run.length - 1].f; b.dataset.key = keys.push(x) - 1; b.dataset.id = x.id; b.style.left = Math.max(0, pct(a)) + '%'; if (x.run) b.style.width = `calc(${Math.min(100, pct(z)) - Math.max(0, pct(a))}% + 12px)`;
      b.setAttribute('aria-label', x.run ? `${what}, ${x.run.length} keyframes from ${secs(a)} to ${secs(z)} seconds` : `${what}, ${secs(a)} seconds`); b.title = x.run ? `${x.run.length} keyframes close together, ${secs(a)} to ${secs(z)} s. Zoom in to see each one.` : `${secs(a)} s, frame ${a}`; return b; })); return [name, cell];
  };
  const body = []; for (const r of rows) {
    const open = openRows.has(r.name), L = node(r.name), P1 = L ? propsOf(L) : [], [n, c] = line(r, null, r.groups.flatMap(g => g.list), 'tlayer' + (pick.layers.includes(r.name) ? ' on' : '') + (r.name === point ? ' pointed' : '')), tw = el('button', { className: 'twist', textContent: open ? '▾' : '▸', onclick: () => { if (open) openRows.delete(r.name); else openRows.add(r.name); keep(timeline); } }); tw.dataset.id = 'open:' + r.name; tw.setAttribute('aria-label', `${open ? 'Close' : 'Open'} ${r.label}`); tw.setAttribute('aria-expanded', open); n.append(tw, el('button', { textContent: r.label, title: r.label, onclick: e => { if (L) steady(r.name, () => select(r.name, e.shiftKey || e.metaKey || e.ctrlKey)); } })); body.push(n, c);
    if (open) for (const g of r.groups) {
      const [n, c] = line(r, g, g.list, 'tsub'), p = P1.find(p => p.id === g.id), curve = p && !steps_(p.kind), low = g.name.toLowerCase(); body.push(n, c); if (!p) { n.append(el('span', { className: 'fixed', textContent: g.name, title: 'Its keyframes can be moved and deleted, but not added yet' })); continue; }
      const m = el('button', { className: 'kf', onclick: () => toggleKey(r.name, p) }), x = el('button', { className: 'tdrop', textContent: '×', title: `Stop animating ${low}. It stays the way it looks now.`, onclick: () => dropLane(r.name, p) }); m.dataset.id = 'key:' + laneId(r.name, p.id); x.setAttribute('aria-label', `Remove the ${low} animation`); marks.push({ m, p, name: r.name }); n.append(m, el('span', { textContent: g.name, title: g.name }), ...(curve ? [curveButton(r, g)] : []), x); if (curve && curves.has(laneId(r.name, g.id))) body.push(...graph(r, g, p));
    }
    if (open && L && r.name === sel) { const has = new Set(r.groups.map(g => g.id)), left = P1.filter(p => !has.has(p.id)); if (left.length) { const n = el('div', { className: 'tname tsub' }, el('select', { id: 'slane', onchange: e => { const p = P1.find(p => p.id === e.target.value); if (p) addKeys(sel, [p], frame()); } }, el('option', { value: '', textContent: '+ Add animation' }), ...left.map(p => el('option', { value: p.id, textContent: p.name })))); n.style.setProperty('--deep', r.deep); body.push(n, el('div', { className: 'tcell tsub thint', textContent: r.groups.length ? '' : 'Pick what should change. Then go to another moment and change it there.' })); } }
  }
  const step = [.1, .25, .5, 1, 2, 5, 10, 20, 30, 60].find(s => (win[1] - win[0]) / FPS / s <= clamp(wide / 55, 3, 14)) || 60, ruler = el('div', { className: 'tcell truler' }); for (let i = Math.ceil(sec(win[0]) / step - 1e-6); i * step <= sec(win[1]); i++) { const t = el('span', { textContent: `${+(i * step).toFixed(2)} s` }); t.style.left = pct(i * step * FPS) + '%'; ruler.append(t); }
  const zone = (cls, a, b) => { if (a >= win[1] || b <= win[0]) return ''; const x = clamp(pct(a), 0, 100), y = clamp(pct(b), 0, 100), z = el('div', { className: 'tzone ' + cls }); z.style.left = x + '%'; z.style.width = y - x + '%'; if (b > win[1] + .5) z.style.borderRight = 0; if (a < win[0] - .5) z.style.borderLeft = 0; return z; };
  for (const { s, f, text } of fences()) if (f >= win[0] && f <= win[1] + .01) { const g = el('i', { className: 'tgrip ' + s, title: text }); g.style.left = pct(f) + '%'; ruler.append(g); }
  const over = el('div', { className: 'tover' }, ...(S.startLen ? [zone('intro', 0, S.startLen)] : []), zone('loop', S.startLen, T), el('div', { className: 'thead', id: 'shead' }));
  const corner = el('div', { className: 'tname tcorner' }), lb = el('button', { id: 'slenat', title: 'How long the parts are, and the intro' }, ...lengthsText().map(([cls, t]) => cls ? el('b', { className: cls, textContent: t }) : t), ' ▾'); lb.dataset.pop = 'slens'; lb.setAttribute('aria-expanded', popped?.box.id === 'slens'); lb.setAttribute('aria-label', 'Lengths: ' + lengthsText().map(x => x[1]).join('')); corner.append(lb);
  $('stl').replaceChildren(over, corner, ruler, ...waveRow(wide), ...body); drawWave(); if (!rows.length) $('stl').append(el('p', { className: 'note tnone', textContent: listing === 'selected' ? 'Pick a layer to see its keyframes.' : 'Nothing moves yet. Pick a layer to animate it.' }));
  const v = $('sview'); v.classList.toggle('whole', win[1] - win[0] >= T - 1); v.firstElementChild.style.left = win[0] / T * 100 + '%'; v.firstElementChild.style.width = (win[1] - win[0]) / T * 100 + '%'; const z = Math.round(sec(win[1] - win[0])); for (const b of $('szoom').querySelectorAll('[data-fit]')) if (b.dataset.fit === 'pick') b.disabled = !pick.keys.size; else b.hidden = !S.startFile; for (const b of $('slist').children) b.setAttribute('aria-pressed', b.dataset.v === listing); for (const b of $('szoom').querySelectorAll('[data-v]')) { const w = +b.dataset.v; b.hidden = w && w * FPS > T * .95; b.setAttribute('aria-pressed', w ? w === z : win[1] - win[0] >= T - 1); }
  if (pick.keys.size) { // what isn't there any more, or isn't listed, isn't picked either
    pick.keys = new Map(chosen.flatMap(c => atoms(c.K).map(q => [aid(q.s, q.f, q), q])).filter(([x]) => pick.keys.has(x))); key = pick.keys.size ? key && keys.find(x => x.id === key.id) || (key && lit(key) ? key : chosen[0].K) : null; }
  tools(); if (focus !== undefined && key) $('stl').querySelector(`[data-id="${CSS.escape(key.id)}"]`)?.focus({ preventScroll: true }); playhead(frame());
}
/* The banner's music, right under the ruler, so that movement can be matched to it. It's drawn for the first time round: after that the animation's loop and the music's each go on by themselves. */
let tune = null;
function waveRow(wide) {
  tune = k === 'banner' && A.music(); if (!tune) return []; const name = el('div', { className: 'tname twave' }), cell = el('div', { className: 'tcell twave', title: 'The music, as it goes with the animation the first time round. Click or drag here to go to a moment.' }), v = $('volume'), vol = el('input', { type: 'range', min: 0, max: 1, step: .01, value: v.value, title: 'How loud it plays here', oninput: e => { v.value = e.target.value; v.dispatchEvent(new Event('input')); } }); vol.setAttribute('aria-label', 'Volume'); vol.dataset.id = 'volume'; name.append(el('span', { textContent: tune.silent ? 'No music' : 'Music' }), vol); tune.canvas = el('canvas', { ariaHidden: 'true' }); tune.wide = wide; cell.append(tune.canvas);
  for (const [f, text, cls] of tuneMarks()) if (f >= win[0] - .01 && f <= win[1] + .01) { const m = el('i', { className: 'tmark ' + cls, title: text }); m.dataset.f = f.toFixed(2); m.style.left = pct(f) + '%'; if (pct(f) > 85) m.classList.add('left'); m.append(el('small', { textContent: { from: 'starts', end: 'ends', into: 'loop begins', again: 'goes back' }[cls] })); cell.append(m); } return [name, cell];
}
// Where the music starts, where its loop begins, and each time it goes back there, in frames: [frame, what it says, its class]
function tuneMarks() {
  const { from, loopAt, len, silent } = tune, out = [], end = sec(total()), at = s => `${s.toFixed(2)} s`; if (silent) return out; out.push([from * FPS, `The music starts at ${at(from)}`, 'from']); if (loopAt === null) { out.push([(from + len) * FPS, `The music ends at ${at(from + len)}`, 'end']); return out.filter(x => x[0] <= total()); }
  if (loopAt > .01) out.push([(from + loopAt) * FPS, `The music’s loop begins here, at ${at(from + loopAt)}`, 'into']); for (let t = from + len, i = 0; t <= end && i < 200; t += Math.max(.05, len - loopAt), i++) out.push([t * FPS, `The music is over at ${at(t)} and goes back to ${at(from + loopAt)}`, 'again']); return out.filter(x => x[0] <= total());
}
function drawWave() {
  const c = tune?.canvas; if (!c?.isConnected || !tune.wide) return; const { from, loopAt, len, loud, wide } = tune, dpr = devicePixelRatio || 1, w = Math.round(wide), h = c.parentNode.clientHeight; c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); const g = c.getContext('2d'), per = sec(win[1] - win[0]) / c.width, round = loopAt === null ? 0 : len - loopAt; g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--music').trim() || '#ff9ed2';
  for (let x = 0; x < c.width; x++) { let t = sec(win[0]) + x * per - from; if (t + per <= 0) continue; t = Math.max(0, t); g.globalAlpha = 1; if (t >= len) { if (!(round > .001)) break; t = loopAt + (t - len) % round; g.globalAlpha = .6; } const v = loud(t, t + per) * c.height; g.fillRect(x, (c.height - v) / 2, 1, Math.max(1, v)); }
}
// ---------- picked keyframes ----------
const tell = text => { const x = $('stold'); x.hidden = !text; x.textContent = x.title = text; }, some = n => n === 1 ? '1 keyframe' : `${n} keyframes`, secs = f => sec(f).toFixed(2), partName = s => s === 'start' ? 'the intro' : scene().loops ? 'the loop' : 'the animation';
const repick = () => { keep(() => { tree(); timeline(); panel(); }); P.draw(); }, focusKey = () => { if (key) $('stl').querySelector(`[data-id="${CSS.escape(key.id)}"]`)?.focus({ preventScroll: true }); };
// The time at a keyframe. The intro's last frame is already the loop's first.
const keyAt = K => Math.min(K.off + K.f, K.s === 'start' ? scene().startLen - 1 : total());
// The layers that the picked keyframes are on get picked too
function pickTheirLayers() { const has = new Set(allPicked().map(q => q.s + sig(q))), names = rows.filter(r => node(r.name) && r.groups.some(g => g.list.some(x => has.has(x.s + sig(x.t))))).map(r => r.name); if (names.length) pickLayers(...names.includes(sel) ? [sel] : [], ...names); }
const EASES = [['smooth', 'Smooth'], ['linear', 'Steady'], ['out', 'Fast, then slow'], ['in', 'Slow, then fast'], ['hold', 'Hold, then jump'], ['auto', 'Auto, through its neighbours'], ['overshoot', 'Overshoot'], ['bounce', 'Bounce']];
function easing(more) { // the choice of easing for whatever is picked
  const L = allPicked(), all = byPart(L).flatMap(([s, l]) => E.easesOf(scene()[s], l)), E1 = new Set(all.filter(e => e !== 'still')), one = E1.size === 1 ? [...E1][0] : E1.size ? 'several' : 'custom';
  const s = el('select', { ...more, disabled: !all.length, onchange: e => { const how = e.target.value; if (!tryEdit(d => { for (const [s, l] of byPart(L)) E.easeKeys(segment(d, s), l, how); }) && $('alert').hidden) { tools(); panel(); if (/^(ov|bo)/.test(how)) tell('For this the value has to change until the next keyframe, and that has to be 4 frames away or more.'); } } }, ...(L.length ? [...EASES, ...(one === 'several' ? [[one, 'Several']] : one === 'custom' ? [[one, E1.size ? 'Its own curve' : 'Doesn’t change']] : [])] : [['custom', 'Pick a keyframe']]).map(([v, x]) => el('option', { value: v, textContent: x, disabled: /^(custom|several)$/.test(v) }))); s.value = one; return s;
}
function tools() { // (the same controls whether or not a keyframe is picked, so that picking one moves nothing)
  const n = picked(); $('shint').hidden = !!n || !rows.length; $('smore').querySelector('[value=paste]').disabled = !clip?.items;
  $('skey').replaceChildren(el('label', { title: 'How it gets from each picked keyframe to the next' }, el('span', { textContent: 'Easing' }), easing({ id: 'sease' })), el('button', { className: 'small', id: 'skeydel', textContent: 'Delete', title: n > 1 ? 'Delete the picked keyframes (Delete)' : 'Delete the picked keyframe (Delete)', ariaLabel: n > 1 ? 'Delete keyframes' : 'Delete keyframe', disabled: !n, onclick: removePicked }));
}
function removePicked() { const L = allPicked(); if (L.length) edit(d => { for (const [s, l] of byPart(L)) E.removeKeys(segment(d, s), l); }); }
/* Move keyframes by some frames, as far as what's beside them allows. main: the one that key goes along with. from: a drag's starting point.
   end: 'first' or 'last' stretches them instead. v: gives them this value too, on a curve. */
function shift(list, main, by, from, { end, v } = {}) {
  let r = { by: 0, list }; const i = main ? list.findIndex(q => aid(q.s, q.f, q) === aid(main.s, main.f, main.tracks[0])) : -1, fns = [d => { r = E.moveKeys(d.S, list, { by, end }); if (r.data) d.data = r.data; const q = r.list[i]; pickKeys(r.list, q ? { ...main, s: q.s, f: q.f, off: q.s === 'start' ? 0 : d.S.startLen, id: keyId(main.row, main.prop, q.s, q.f, main.line) } : null); }];
  if (v !== undefined) fns.push(d => { for (const [s, l] of byPart(r.list)) E.setKeys(segment(d, s), l, v); }); const ok = from ? edit(fns, from) : tryEdit(fns); return { ...r, by: ok ? r.by : 0 };
}
// The same as dragging, by the keyboard or typed
function nudgeKeys(by, end) {
  if (!by || !pick.keys.size) return panel(); if (P.playing) P.pause(); const follow = key && frame() === keyAt(key), n = picked(), r = shift(allPicked(), key, by, null, { end }); if (follow && key) seek(keyAt(key)); if (r.by === by) return; panel();
  const it = n > 1 ? 'They' : 'It', who = r.stop && (r.stop.id[0] === 'p' ? r.stop.id.slice(2) : scene().owner.get(r.stop.id.slice(2))?.n.name || r.stop.id.slice(2)), far = Math.abs(r.by); if (!$('alert').hidden) return;
  tell(`${it} ${r.by ? `moved ${far} frame${far > 1 ? 's' : ''}, as far as ${n > 1 ? 'they' : 'it'} can` : 'can’t move that way'}: ${who ? `a keyframe of ${who} at ${secs(r.stop.frame)} s is in the way` : end ? 'two would end up on one frame, or something is in the way' : 'that’s where this part ends, or keyframes are on both sides of the line'}.`);
}
const marksOf = r => keysOf(r.name, '', r.groups.flatMap(g => g.list)), pickMarks = K => { if (P.playing) P.pause(); pickKeys(K.flatMap(atoms), K[0]); pickTheirLayers(); repick(); };
function pickAll() { const K = rows.filter(r => !pick.layers.length || pick.layers.includes(r.name)).flatMap(marksOf); pickMarks(K); tell(K.length ? `${some(picked())} picked.` : 'There are no keyframes here yet.'); }
// Up to the end of the part. The loop's own start has to stay where it is, or nothing could move.
function pickAfter() { if (P.playing) P.pause(); const f = frame(), [s] = where(f), K = rows.flatMap(marksOf).filter(x => x.s === s && x.off + x.f >= f); if (!K.length) return tell(`${partName(s)[0].toUpperCase()}${partName(s).slice(1)} has no keyframes from here on.`); pickMarks(K); tell(`${some(picked())} picked, from here to the end of ${partName(s)}.`); }
function copyOf(list) { const c = E.copyKeys(scene(), list), at = new Map(rows.flatMap(r => r.groups.flatMap(g => g.list.map(x => [sig(x.t), { row: r.name, what: g.name }])))); for (const t of c.items) Object.assign(t, at.get(sig(t))); return { ...c, part: k, rows: [...new Set(c.items.map(t => t.row))] }; }
function copyPicked() { if (!pick.keys.size) return tell('Pick keyframes to copy them.'); clip = copyOf(allPicked()); const n = picked(); repick(); tell(`${some(n)} copied. Go to another moment${clip.rows.length === 1 ? ' or layer' : ''} and paste.`); }
const pasteLabel = f => `Paste at ${A.fmt(sec(f))}`;
// Put copies down, the first one at a moment. From one layer they go on whatever layers are picked, from several each goes back on its own.
function paste(at, c = clip, own) {
  if (!c?.items) return; if (P.playing) P.pause(); at ??= frame(); const S = scene(), [s, x] = where(at), end = s === 'start' ? S.startLen : S.loopLen; if (x + c.length > end) return tell(`These keyframes take ${secs(c.length)} s, and there’s only ${secs(end - x)} s left in ${partName(s)}. Go to an earlier moment first.`);
  const one = !own && c.rows.length === 1 && c.rows[0] !== LOOSE && pick.layers.length, jobs = [], left = new Set(), on = new Set(), without = new Set(), gone = new Set(), there = t => [S.start, S.loop].some(a => a && E.track(a, t.id, t.kind, t.target, t.index)), have = v => doc().files[k].some(f => f.kind === 'picture' && f.name.toLowerCase() === v.toLowerCase());
  for (const t of c.items) for (const name of one ? pick.layers : [t.row]) {
    const n = node(name), p = n && propsOf(n).find(p => p.kind === t.kind && (p.slot || 0) === (t.slot ?? slotFor(t)) && p.parts.some(([i]) => i === (t.index << 5 | t.target))), id = p ? tid(n, t.kind, p.slot) : (name === t.row && (n || name === LOOSE) && there(t)) ? t.id : ''; if (!n && name !== LOOSE) { gone.add(name); continue; }
    if (!id || (t.kind === 'RLTP' && !t.points.every(q => have(q.v)))) { left.add(t.what); without.add(name); continue; } jobs.push({ ...t, id }); on.add(name); if (p) mine.add(laneId(name, p.id));
  }
  if (jobs.length) edit(d => { E.pasteKeys(segment(d, s), jobs, x); pickKeys(jobs.flatMap(t => t.points.map(q => ({ s, f: Math.round(x + q.f), id: t.id, kind: t.kind, index: t.index, target: t.target })))); const L = [...on].filter(n => node(n)); if (L.length) pickLayers(...L); });
  const and = L => [...L].join(', '), no = [...(left.size ? [`${and(without)} can’t have: ${and(left)}`] : []), ...(gone.size ? [`there’s no layer called ${and(gone)} here`] : [])].join(', and '); if (no && $('alert').hidden) tell(`${jobs.length ? 'Pasted, but some were left out' : 'Nothing was pasted'}: ${no}.`);
}
// A copy at this moment, or right behind them when this moment is among them
function copyAfter() { const L = allPicked(), at = chosen.map(c => c.K.off + c.K.f), a = Math.min(...at), z = Math.max(...at), f = frame(); paste(f < a || f > z ? f : z + 1, copyOf(L), true); }
function reversePicked() { const L = allPicked(), parts = byPart(L); if (parts.length > 1) return tell('These are in the intro and in the loop. Pick only one side to reverse them.'); const [[s]] = parts; if (!tryEdit(d => { const list = E.reverseKeys(d[s], L); if (list) { d.touch(s); pickKeys(list); } }) && $('alert').hidden) tell('There are keyframes in between that aren’t picked. Pick those too, then reverse them.'); }
// ---------- picked keyframes in the values panel: everything a drag can do, to type ----------
/* A time to type: seconds, also with minutes (1:05.5), or frames with an f (46f). fn gets frames. */
const framesOf = t => { const m = /^(?:(\d+):)?([-+]?[\d.]+) ?(f|frames?|s)?$/i.exec(t.trim().replace(',', '.')), v = m ? +m[2] : NaN; return !Number.isFinite(v) ? NaN : /^f/i.test(m[3] || '') ? Math.round(v) : Math.round(((m[1] || 0) * 60 + v) * FPS); }, asFrames = f => `Frame ${Math.round(f)}. Type seconds, or frames like 46f.`;
const timeBox = (text, f, fn, more) => { const x = el('input', { className: 'time', inputMode: 'decimal', autocomplete: 'off', spellcheck: false, value: secs(f), title: asFrames(f), ...more, onchange: e => { const v = framesOf(e.target.value); if (Number.isFinite(v)) fn(v); else { e.target.value = secs(f); panel(); } } }); if (text) x.setAttribute('aria-label', text); return x; };
const labelled = (x, text) => { x.setAttribute('aria-label', text); return x; }, line_ = (text, ...vals) => el('div', { className: 'prop' }, el('b', { textContent: text }), el('div', { className: 'vals' }, ...vals));
const typed = (text, value, fn, more) => labelled(el('input', { type: 'number', step: 'any', value, ...more, onchange: e => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) fn(v); else panel(); } }), text), press = (text, onclick, title = '', id) => { const b = el('button', { className: 'small', textContent: text, onclick, title }); if (id) b.id = id; return b; };
const ones = () => [labelled(press('−1', () => nudgeKeys(-1), 'One frame earlier'), 'One frame earlier'), labelled(press('+1', () => nudgeKeys(1), 'One frame later'), 'One frame later')];
const clipboard = () => [press('Copy', copyPicked, '⌘C or Ctrl+C'), ...(clip?.items ? [press(pasteLabel(frame()), () => paste(), 'With the first one at this moment, in place of what those layers have during that time. ⌘V or Ctrl+V', 'spaste')] : [])];
function keyBox() { const { K } = chosen[0], at = K.off + K.f; return el('div', { className: 'kset kone' }, line_('Keyframe at, s', ones()[0], timeBox('Keyframe at, s', at, v => nudgeKeys(v - at)), ones()[1]), ...slopes(), el('div', { className: 'links' }, ...clipboard())); }
// The handles of a point on a curve, to type: how fast the value changes on each side of it
function slopes() {
  if (key?.line === undefined || pick.keys.size !== key.tracks.length) return []; const K = key, a = scene()[K.s], t = E.track(a, K.tracks[0].id, K.tracks[0].kind, K.tracks[0].target, K.tracks[0].index), P = t ? E.points(t) : [], i = P.findIndex(E.sameFrame(K.f)); if (i < 0) return [];
  const box = (side, text, v, other) => boxed(typed(`Slope ${text}`, +(v * FPS / K.unit).toFixed(2) + 0, v => edit(d => { const a = segment(d, K.s); for (const t of K.tracks) { const x = E.track(a, t.id, t.kind, t.target, t.index); if (x) E.setSlope(x, K.f, side, v * K.unit / FPS); } }), { disabled: !other }), text[0].toUpperCase() + text.slice(1)); return [line_('Change per second', box('in', 'before', P[i].si, P[i - 1]), box('out', 'after', P[i].s, P[i + 1]))];
}
function keyPanel(box) {
  const L = allPicked(), n = picked(), names = [...new Set(chosen.map(c => c.r.label))], at = chosen.map(c => c.K.off + c.K.f), a = Math.min(...at), z = Math.max(...at), part = (title, ...x) => el('div', { className: 'kset' }, el('h4', { textContent: title }), ...x), [less, more] = ones();
  const lanes = new Map(chosen.flatMap(c => c.lanes.map(g => [laneId(c.r.name, g.id), [c.r.name, g]]))), [row, g] = [...lanes.values()][0], N = node(row), p = lanes.size === 1 && N && propsOf(N).find(p => p.id === g.id);
  if (!box.querySelector('.kall')) box.scrollTop = 0; box.replaceChildren(el('h3', { className: 'kall', textContent: names.length > 1 ? `${some(n)}, ${names.length} layers` : `${some(n)}, ${names[0]}` }), el('p', { className: 'note', textContent: `${names.length > 1 ? names.slice(0, 6).join(', ') + (names.length > 6 ? ` and ${names.length - 6} more` : '') + ' · ' : ''}${A.fmt(sec(a))}${z > a ? ` to ${A.fmt(sec(z))}` : ''}` }),
    part('Time', line_('First at, s', timeBox('First at, s', a, v => nudgeKeys(v - a))), line_('Last at, s', timeBox('Last at, s', z, v => nudgeKeys(v - z, 'last'), { disabled: a === z })), line_('Move by, frames', less, typed('Move by, frames', 0, v => nudgeKeys(Math.round(v))), more), el('p', { className: 'note', textContent: '“First at” moves them all. “Last at” stretches them, like holding Alt while dragging the first or last one.' })),
    part('To the next keyframe', line_('How it moves', labelled(easing({}), 'How it moves'))),
    part('Value', ...(p ? [line_(p.name, ...valueBoxes(p, L))] : [el('p', { className: 'note', textContent: lanes.size > 1 ? 'Pick keyframes of one lane to type a value.' : 'These can be moved and deleted, but not given another value yet.' })])),
    el('div', { className: 'links' }, ...clipboard(), press('Reverse', reversePicked, 'Play them backwards'), press('Delete', removePicked, 'Delete the picked keyframes')));
}
// One value for all of them. A field is empty while they differ.
function valueBoxes(p, L) {
  const of = i => L.filter(q => q.kind === p.kind && (q.index << 5 | q.target) === i), read = i => byPart(of(i)).flatMap(([s, l]) => { const out = [], a = scene()[s]; E.eachPicked(a, l, (t, P, on) => on.forEach((x, j) => { if (x) out.push(p.kind === 'RLTP' ? a.files[P[j].v] : P[j].v); })); return out; });
  const set = pairs => edit(d => { for (const [i, v] of pairs) for (const [s, l] of byPart(of(i))) E.setKeys(segment(d, s), l, num(d[s], p.kind, v)); }), parts = p.parts.filter(([i]) => of(i).length), same = V => V.every(v => Math.abs(v - V[0]) < 1e-4), name = text => `All of them: ${text || p.name}`;
  if (p.colour) return [labelled(el('input', { type: 'color', value: hex(RGB.map(c => { const q = p.parts.find(([i]) => i % 4 === c && of(i).length); return q ? read(q[0])[0] : 0; })), title: parts.every(([i]) => same(read(i))) ? '' : 'They have different colours now', onchange: e => { const v = RGB.map(i => parseInt(e.target.value.slice(1 + 2 * i, 3 + 2 * i), 16)); set(parts.map(([i]) => [i, v[i % 4]])); } }), name())];
  if (p.kind === 'RLTP') { const [[i]] = parts, V = read(i), one = new Set(V.map(v => v.toLowerCase())).size === 1, all = doc().files[k].filter(f => f.kind === 'picture').map(f => f.name), s = labelled(el('select', { onchange: e => set([[i, e.target.value]]) }, ...(one ? [] : [el('option', { value: '', textContent: 'Several', disabled: true })]), ...all.map(x => el('option', { value: x, textContent: x.replace(/\.tpl$/i, '') }))), name()); s.value = one ? all.find(x => x.toLowerCase() === V[0].toLowerCase()) || '' : ''; return [s]; }
  return parts.map(([i, text, unit = p.unit]) => { const V = read(i), one = same(V); if (p.kind === 'RLVI') return labelled(el('input', { type: 'checkbox', checked: one && !!V[0], indeterminate: !one, onchange: e => set([[i, e.target.checked ? 1 : 0]]) }), name()); return boxed(typed(name(p.parts.length > 1 ? `${p.name}, ${text}` : ''), one ? String(+(V[0] / unit).toFixed(/^RL(TS|IM)$/.test(p.kind) ? 2 : 1) + 0) : '', v => set([[i, p.max ? clamp(v * unit, 0, p.max) : v * unit]]), { placeholder: one ? '' : 'Several' }), text); });
}
const idOf = (K, f) => keyId(K.row, K.prop, K.s, f, K.line);
/* A lane's curves: its values drawn over time, right under its keyframes. Each number gets a line, and the four corners of a colour share one while they're the same.
   A point on a line is a keyframe of only that line. Dragging it changes its moment and its value, and the handles beside it change the slope. */
const HUES = ['#ffd23e', '#5fd0ff', '#ff9ed2', '#b7f08a'], RED = ['#ff8a7a', '#8fe07a', '#86b8ff', '#ddd'];
function curveButton(r, g) {
  const id = laneId(r.name, g.id), on = curves.has(id), b = el('button', { className: 'curve', title: on ? 'Hide the curve' : 'Show the curve, to change values and slopes by dragging', innerHTML: '<svg viewBox="0 0 16 16"><path d="M1 13C8 13 7 3 15 3"/></svg>', onclick: () => { if (on) { curves.delete(id); if (key?.line !== undefined) { dropKeys(); panel(); } } else curves.add(id); keep(timeline); $('stl').querySelector(`.tcell.graph[data-row="${CSS.escape(r.name)}"][data-prop="${g.id}"]`)?.scrollIntoView({ block: 'nearest' }); } }); b.setAttribute('aria-label', `Curve of ${r.label}, ${g.name.toLowerCase()}`); b.setAttribute('aria-pressed', on); return b;
}
function linesOf(row, list, p) {
  const n = node(row), out = [], seen = new Map(); p.parts.forEach(([i, text, unit = p.unit], j) => {
    const mine = {}; for (const { s, t } of list) if ((t.index << 5 | t.target) === i) mine[s] = t; if (!mine.start && !mine.loop) return; const base = rest(n, p.kind, i, p.slot), same = p.colour && [i % 4, mine.start?.keys, mine.loop?.keys, base].map(x => JSON.stringify(x)).join(), old = same && seen.get(same); if (old) { for (const s in mine) old.tracks[s].push(mine[s]); return; }
    const l = { id: i & 31, unit, hue: p.colour ? RED[i % 4] : HUES[j % 4], text: p.colour ? ['Red', 'Green', 'Blue'][i % 4] : text, corner: j / 3 | 0, tracks: { start: mine.start ? [mine.start] : [], loop: mine.loop ? [mine.loop] : [] } }, L = scene().startLen;
    l.at = f => (f < L && scene().start ? mine.start ? WC.sampleTrack(mine.start, f) : base : mine.loop ? WC.sampleTrack(mine.loop, f - L) : mine.start ? WC.sampleTrack(mine.start, L) : base) / unit; out.push(l); if (same) seen.set(same, l);
  });
  if (p.colour && out.length > 3) for (const l of out) l.text += ', ' + CORNER[l.corner]; return out;
}
function graph(r, g, p) {
  const { name: row, label: who } = r, id = laneId(row, g.id), { graph: tall, width } = geometry(), S = scene(), T = total(), lines = linesOf(row, g.list, p), seen = lines.filter(l => !muted.has(id + '|' + l.id)), cell = el('div', { className: 'tcell tsub graph' }), name = el('div', { className: 'tname tsub graph' }); for (const x of [name, cell]) lay(x, r, g.id);
  name.append(...lines.map(l => { const q = id + '|' + l.id, on = !muted.has(q), b = el('button', { className: 'line', title: on ? 'Hide this line' : 'Show this line', onclick: () => { if (on) muted.add(q); else muted.delete(q); keep(timeline); } }, el('i'), l.text); b.style.setProperty('--hue', l.hue); b.setAttribute('aria-pressed', on); return b; }));
  const dots = seen.flatMap(l => ['start', 'loop'].flatMap(s => { const t = l.tracks[s][0], off = s === 'start' ? 0 : S.startLen, end = s === 'start' ? S.startLen : S.loopLen; return !t ? [] : E.points(t).map((q, i, P) => ({ q, a: P[i - 1], b: P[i + 1], l, s, off, f: Math.round(q.f) })).filter(x => x.f >= 0 && x.f <= end); }));
  // what fits: everything the lines do from start to end. It stays put during a drag, so that the point stays under the pointer.
  let R0 = hold?.moved && (hold.side || hold.K?.line !== undefined) && ranges.get(id); if (!R0) { let lo = Infinity, hi = -Infinity; const see = v => { lo = Math.min(lo, v); hi = Math.max(hi, v); }; for (const l of seen) for (let i = 0; i <= 400; i++) see(l.at(i * T / 400)); for (const { q, l } of dots) { see(q.v / l.unit); see(q.vi / l.unit); } if (!seen.length) lo = hi = 0; const mid = (lo + hi) / 2, half = Math.max((hi - lo) / 2, Math.abs(mid) * .02, .5) * 1.28; ranges.set(id, R0 = [mid - half, mid + half]); }
  const [lo, hi] = R0, y = v => (hi - v) / (hi - lo) * tall, per = (hi - lo) / tall, X = f => pct(f) * 10, nice = 10 ** Math.floor(Math.log10((hi - lo) / 3)), gap = [1, 2, 5, 10].map(z => z * nice).find(z => (hi - lo) / z <= 4) || 10 * nice; let art = '';
  for (let i = Math.ceil(lo / gap); i * gap <= hi; i++) { const v = i * gap; art += `<path class="grid" d="M0 ${y(v)}H1000"/>`; const t = el('small', { className: 'tval', textContent: +v.toFixed(3) }); t.style.top = y(v) + 'px'; cell.append(t); }
  for (const l of seen) { const at = []; for (let i = 0; i <= 300; i++) at.push(win[0] + (win[1] - win[0]) * i / 300); for (const x of dots) if (x.l === l && x.off + x.f > win[0] && x.off + x.f < win[1]) at.push(x.off + x.q.f - .001, x.off + x.q.f); art += `<path d="M${at.sort((a, b) => a - b).map(f => `${X(f).toFixed(2)} ${y(l.at(Math.min(f, T))).toFixed(2)}`).join('L')}" stroke="${l.hue}"/>`; }
  const wide = (win[1] - win[0]) / Math.max(100, width), buttons = [], place = (b, f, v) => { b.style.left = pct(f) + '%'; b.style.top = y(v) + 'px'; buttons.push(b); };
  for (const { q, a, b, l, s, off, f } of dots) {
    if (off + f < win[0] - .01 || off + f > win[1] + .01) continue; const K = { row, prop: g.id, s, f, off, line: l.id, tracks: l.tracks[s], unit: l.unit, v: q.v / l.unit, vi: q.vi / l.unit, lo, hi, per, max: p.max && p.max / l.unit }; K.id = idOf(K, f); const on = key?.id === K.id && pick.keys.size === K.tracks.length, d = el('button', { className: 'tkey tdot' + lit(K) }); d.dataset.key = keys.push(K) - 1; d.dataset.id = K.id; d.style.setProperty('--hue', l.hue); d.setAttribute('aria-label', `${who}, ${g.name}, ${l.text}: ${+K.v.toFixed(2)} at ${sec(off + f).toFixed(2)} seconds`); place(d, off + f, K.v);
    if (!on) continue; const say = el('small', { className: 'tsay' + (y(K.v) < 34 ? ' low' : ''), textContent: +K.v.toFixed(2) }); place(say, off + f, K.v);
    for (const [side, other, slope, v] of [['in', a, q.si, K.vi], ['out', b, q.s, K.v]]) { if (!other || E.ease(...(side === 'in' ? [other, q] : [q, other])) === 'hold') continue; let reach = Math.max(Math.abs(other.f - q.f) / 3, 28 * wide); const dir = side === 'in' ? -1 : 1, rise = dir * reach * slope / l.unit, room = rise > 0 ? hi - v : v - lo; if (Math.abs(rise) > room) reach *= room / Math.abs(rise); const F = off + f + dir * reach, V = v + dir * reach * slope / l.unit; if (F < win[0] || F > win[1]) continue; art += `<path class="arm" d="M${X(off + f)} ${y(v)}L${X(F)} ${y(V)}"/>`; const h = el('button', { className: 'thandle', tabIndex: -1, title: 'Drag to change the slope. Hold Alt to bend only this side.' }); h.dataset.side = side; h.setAttribute('aria-label', side === 'in' ? 'Slope before' : 'Slope after'); place(h, F, V); }
  }
  cell.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 1000 ${tall}" preserveAspectRatio="none">${art}</svg>`); cell.append(...buttons); return [name, cell];
}
// Values land on round numbers, about as fine as the screen can show
const snap = (K, v) => { const u = 10 ** Math.floor(Math.log10(K.per * 1.5)); v = Math.round(v / u) * u; return (K.max ? clamp(v, 0, K.max) : v) * K.unit; };
function bend(h, e) { // dragging a handle
  const { K, side } = h; if (!h.moved) { if (Math.hypot(h.at - h.x0, h.y - h.y0) < 3) return; h.moved = true; undo.push(h.from); redo = []; } const dir = side === 'in' ? -1 : 1, v0 = side === 'in' ? K.vi : K.v, v = K.hi - (h.y - h.top) * K.per, run = Math.max(1, dir * (h.f() - K.off - K.f)), s = Math.abs(v - v0) < 4 * K.per ? 0 : dir * (v - v0) / run * K.unit;
  edit(d => { const a = segment(d, K.s); for (const t of K.tracks) { const x = E.track(a, t.id, t.kind, t.target, t.index); if (x) E.setSlope(x, K.f, side, s, e.altKey); } }, h.from);
}
// Where the lanes are: their left edge on the page and their width, and how tall an open curve is. The numbers themselves are in style.css.
function geometry() { const c = getComputedStyle($('studio')), px = v => parseFloat(c.getPropertyValue(v)), r = $('stl').getBoundingClientRect(), before = px('--names') + px('--before'); return { left: r.left + before, width: r.width - before - px('--after'), graph: px('--graph') }; }
// The frame at a spot on the page
const frameAt = (x, { left, width } = geometry()) => win[0] + clamp((x - left) / width, 0, 1) * (win[1] - win[0]);
function playhead(f) { const h = $('shead'); if (!h) return; if (!P.playing) for (const { m, p, name } of marks) { const on = hasKey(name, p, f), t = `${on ? 'Remove the' : 'Add a'} ${p.name.toLowerCase()} keyframe at ${A.fmt(sec(f))}`; m.classList.toggle('on', on); m.classList.toggle('live', alive(node(name), p)); m.title = t; m.setAttribute('aria-label', t); } const x = pct(f); h.hidden = x < -.01 || x > 100.01; h.style.left = x + '%'; }
// Show from one frame to another, with a little room around it
function view(a, b, room = 0) { const T = total(), w = clamp((b - a) * (1 + 2 * room), 12, T); win[0] = clamp((a + b - w) / 2, 0, T - w); win[1] = win[0] + w; timeline(); }
const spanOf = K => { const at = K.map(x => x.off + x.f); return [Math.min(...at), Math.max(...at)]; };
const FITS = { start: () => view(0, scene().startLen), loop: () => view(scene().startLen, total()), join: () => { const L = scene().startLen, w = Math.min(60, L, scene().loopLen); view(L - w, L + w); }, pick: () => view(...spanOf(chosen.map(c => c.K)), .1), all: () => view(0, total()) };
// Everything that's picked: keyframes, or else the picked layers' keyframes. With nothing picked, or when that's what is shown already, all of it
function fitPicked() { const was = [...win], K = chosen.length ? chosen.map(c => c.K) : rows.filter(r => pick.layers.includes(r.name)).flatMap(marksOf); if (K.length) view(...spanOf(K), .1); if (!K.length || win.every((x, i) => Math.abs(x - was[i]) < .5)) FITS.all(); }
// To the next (1) or the last (-1) keyframe of the picked layers, or of all of them
function hop(by) {
  if (P.playing) P.pause(); const f = frame(), L = (mode === 'animation' ? rows : gather()).filter(r => !pick.layers.length || pick.layers.includes(r.name)), at = [...new Set(L.flatMap(marksOf).map(keyAt))].filter(x => (x - f) * by > 0); if (at.length) { tell(''); seek(by > 0 ? Math.min(...at) : Math.max(...at)); } else tell(`${pick.layers.length ? names_(pick.layers, 2) + (pick.layers.length > 1 ? ' have' : ' has') : 'There are'} no keyframes ${by > 0 ? 'after' : 'before'} this moment.`);
}
function fit(f) { const T = total(), w = Math.min(T, win[1] - win[0]); if (f < win[0] || f > win[1]) win[0] = clamp(Math.floor(f / w) * w, 0, T - w); win[0] = clamp(win[0], 0, Math.max(0, T - w)); win[1] = win[0] + w; }
function zoom(w, mid = frame()) { const T = total(); w = clamp(w, 12, T); const r = clamp((mid - win[0]) / (win[1] - win[0]), 0, 1); win[0] = clamp(mid - w * r, 0, T - w); win[1] = win[0] + w; timeline(); }
// The lines where the intro and the loop end. Dragging one changes how long that part is.
const fences = () => { const S = scene(); return [...(S.startFile ? [{ s: 'start', f: S.startLen, text: 'Drag to change how long the intro is' }] : []), { s: 'loop', f: total(), text: S.loops ? 'Drag to change how long the loop is' : 'Drag to change how long it is' }]; };
function fenceAt(e) { if (e.target.closest('.tkey') || !e.target.closest('.tcell, .tgrip')) return null; const c = geometry(), x = f => c.left + pct(f) / 100 * c.width; return fences().filter(q => q.f <= win[1] + .01).map(q => ({ ...q, d: Math.abs(x(q.f) - e.clientX), px: (win[1] - win[0]) / c.width })).filter(q => q.d < (e.target.closest('.tgrip') ? 10 : 6)).sort((a, b) => a.d - b.d)[0] || null; }
function fenceMove(h) {
  if (!h.moved) { if (Math.abs(h.at - h.x0) < 3) return; h.moved = true; undo.push(h.from); redo = []; }
  const { s, px } = h.fence, n = clamp(Math.round(h.len + (h.at - h.x0) * px), 6, 18000); edit(d => { d.S = scene(); E.setLength(segment(d, s), n); }, h.from); win = [h.win[0], Math.max(h.win[1], total())]; seek(Math.min(h.play, total())); timeline();
}
// Points on a curve can sit closer together than they're wide. The one closest to the pointer counts, not the one on top.
function nearest(e) { const b = e.target.closest('.tkey'); if (!b?.classList.contains('tdot')) return b; const far = d => { const r = d.getBoundingClientRect(); return Math.hypot(r.x + r.width / 2 - e.clientX, r.y + r.height / 2 - e.clientY); }; return [...b.parentNode.querySelectorAll('.tdot')].reduce((a, d) => far(d) < far(a) - .01 || (Math.abs(far(d) - far(a)) <= .01 && !a.classList.contains('on')) ? d : a, b); }
function timeDown(e) { // (takes the keyboard too, so that the arrow keys are the timeline's from here on, not the picture's)
  if (e.button || !(e.target.closest('.tcell, .tkey') || e.target === $('stl'))) return; tell(''); $('stl').focus({ preventScroll: true }); const arm = e.target.closest('.thandle'), F = !arm && fenceAt(e); if (F) { if (P.playing) P.pause(); e.preventDefault(); $('stl').setPointerCapture(e.pointerId); hold = { f: () => 0, fence: F, marks: rows.flatMap(marksOf), at: e.clientX, x0: e.clientX, len: F.s === 'start' ? scene().startLen : scene().loopLen, win: [...win], play: frame(), from: take(), moved: false }; tap = null; return; }
  const b = nearest(e), K = b && keys[b.dataset.key], lanes = geometry(), f = () => frameAt(hold.at, lanes), more = e.shiftKey || e.metaKey || e.ctrlKey; if (P.playing) P.pause(); e.preventDefault(); const c = e.target.closest('.tcell'), two = !K && !arm && !more && c?.dataset.row !== undefined && tap && tap.row === c.dataset.row && tap.prop === c.dataset.prop && e.timeStamp - tap.t < 400 && Math.abs(e.clientX - tap.x) < 6; tap = !K && !two && c?.dataset.row !== undefined ? { row: c.dataset.row, prop: c.dataset.prop, t: e.timeStamp, x: e.clientX } : null;
  if (two) { const r = rows.find(r => r.name === c.dataset.row), L = node(c.dataset.row) ? propsOf(node(c.dataset.row)).filter(p => c.dataset.prop ? p.id === c.dataset.prop : r.groups.some(g => g.id === p.id)) : []; if (L.length) addKeys(c.dataset.row, L, frame()); return; }
  $('stl').setPointerCapture(e.pointerId); hold = { at: e.clientX, x0: e.clientX, y: e.clientY, y0: e.clientY, f, K, moved: false }; if (arm) { Object.assign(hold, { K: key, from: take(), side: arm.dataset.side, top: c.getBoundingClientRect().top }); tap = null; return; }
  if (!K) { if (c?.matches('.truler, .twave')) { hold.time = true; seek(f()); return; } const r = $('stl').getBoundingClientRect(); hold.box = { x: e.clientX - r.left, y: e.clientY - r.top, more, add: more ? allPicked() : [] }; return; } // an empty lane: a box around keyframes, or, without dragging, another moment
  if (pickMark(K, more, true)) { hold = null; P.draw(); return; } const wide = K.run && Math.abs(keyX(K, 1) - e.clientX) < Math.abs(keyX(K) - e.clientX);
  const list = allPicked(), G = q => q.f + (q.s === 'start' ? 0 : scene().startLen), at = list.map(G), lo = Math.min(...at), hi = Math.max(...at), me = K.off + (wide ? K.run[K.run.length - 1].f : K.f); Object.assign(hold, { list, main: key, from: take(), end: lo === hi ? undefined : me === lo ? 'first' : me === hi ? 'last' : undefined });
}
const keyX = (K, last) => { const c = geometry(); return c.left + pct(K.off + (last ? K.run[K.run.length - 1].f : K.f)) / 100 * c.width; };
// Pick a diamond or a bar. more: add it to what's picked, or take it away again (then the answer is true). drag: it may be the start of a drag
function pickMark(K, more, drag) {
  const own = atoms(K), on = lit(K) === ' on';
  if (more) { const ids = new Set(own.map(q => aid(q.s, q.f, q))), left = allPicked().filter(q => !ids.has(aid(q.s, q.f, q))); pickKeys(on ? left : [...left, ...own], on ? null : K); pickTheirLayers(); }
  else if (drag && on && pick.keys.size > own.length) { key = K; hold.only = K; } // dragging it moves them all. Without dragging, it's the only one picked afterwards
  else { pickKeys(own, K); if (node(K.row)) { if (sel !== K.row) { if (auto) openRows.delete(auto); auto = openRows.has(K.row) ? null : K.row; openRows.add(K.row); } pickLayers(K.row); } }
  if (!more) seek(keyAt(K)); steady(K.row, () => { tree(); timeline(); panel(); }); reveal(); focusKey(); return more && on;
}
// Picking a layer opens its row and can close another. What was clicked stays under the pointer.
function steady(row, fn) { const at = () => $('stl').querySelector(`.tlayer[data-row="${CSS.escape(row)}"]`)?.getBoundingClientRect().top, y = at(); fn(); const z = at(); if (y !== undefined && z !== undefined) $('stl').parentNode.scrollTop += z - y; }
function timeMove(e) {
  const h = hold; if (!h?.f) { $('stl').classList.toggle('onfence', !!fenceAt(e)); return; } h.at = e.clientX; h.y = e.clientY; if (h.side) return bend(h, e); if (h.fence) return fenceMove(h); if (h.time) return seek(h.f()); if (h.box) return boxMove(h);
  const curve = h.K.line !== undefined && h.list.length === h.K.tracks.length, dx = Math.abs(h.at - h.x0), dy = curve ? Math.abs(h.y - h.y0) : 0; if (!h.moved) { if (Math.max(dx, dy) < 4) return; h.moved = true; undo.push(h.from); redo = []; }
  if (dx >= 4) h.across = true; if (dy >= 4) h.up = true; const one = e.shiftKey && curve, c = geometry(), by = h.across && !(one && dy > dx) ? Math.round((clamp(h.at, c.left, c.left + c.width) - h.x0) / c.width * (win[1] - win[0])) : 0;
  shift(h.list, h.main, by, h.from, { end: e.altKey ? h.end : undefined, v: h.up && !(one && dx >= dy) ? snap(h.K, h.K.v - (h.y - h.y0) * h.K.per) : undefined }); if (key) seek(keyAt(key));
}
// Drawing a box over the lanes. It's measured from the top of the list, so that it stays put when that scrolls.
const SAID = 'studio-said-box'; let said = false;
function boxMove(h) {
  const stl = $('stl'), pane = stl.parentNode, top = () => stl.getBoundingClientRect(), B = h.box; if (!h.moved) {
    if (Math.hypot(h.at - h.x0, h.y - h.y0) < 4) return; h.moved = true; tap = null; const r = top(); B.marks = [...stl.querySelectorAll('.tkey')].map(b => { const q = b.getBoundingClientRect(); const K = keys[b.dataset.key], y = q.y + q.height / 2 - r.top; return K.run ? K.run.map(K => ({ b, K, x: keyX(K) - r.left, y })) : { b, K, x: q.x + q.width / 2 - r.left, y }; }).flat(); stl.append(B.el = el('div', { id: 'sbox' }));
    try { said ||= !!localStorage.getItem(SAID); localStorage.setItem(SAID, 1); } catch {} if (!said) { said = true; tell('Dragging here picks keyframes. To move the time, drag the ruler or the white line’s handle.'); }
  }
  const p = pane.getBoundingClientRect(); if (h.y < p.top + 34) pane.scrollTop -= 8; else if (h.y > p.bottom - 10) pane.scrollTop += 8; const r = top(), x = clamp(h.at - r.left, 0, r.width), y = clamp(h.y - r.top, 0, r.height), l = Math.min(x, B.x), t = Math.min(y, B.y), w = Math.abs(x - B.x), z = Math.abs(y - B.y);
  Object.assign(B.el.style, { left: l + 'px', top: t + 'px', width: w + 'px', height: z + 'px' }); const got = B.marks.filter(m => m.x > l - 4 && m.x < l + w + 4 && m.y > t - 4 && m.y < t + z + 4); pickKeys([...B.add, ...got.flatMap(m => atoms(m.K))], got[0]?.K); for (const m of B.marks) { const v = lit(keys[m.b.dataset.key]); m.b.classList.toggle('on', v === ' on'); m.b.classList.toggle('some', v === ' some'); }
}
function timeUp(e) {
  if (e.type === 'pointerup') timeMove(e); const h = hold; if (!h?.f) return; hold = null;
  if (h.box) { h.box.el?.remove(); if (h.moved) { pickTheirLayers(); repick(); } else if (e.type === 'pointerup' && !h.box.more) { if (pick.keys.size) { dropKeys(); repick(); } seek(frameAt(h.at)); } return; }
  if (h.moved) { if (h.fence) { fit(frame()); const { s } = h.fence, now_ = scene()[s].frames, had = h.marks.filter(x => x.s === s && x.f > now_).length; timeline(); return sayCut(had); } if (untouched(h.from)) { undo.pop(); buttons(); } timeline(); if (!h.side || key) panel(); } else if (h.only && e.type === 'pointerup') { pickKeys(atoms(h.only), h.only); if (node(h.only.row)) pickLayers(h.only.row); repick(); focusKey(); }
}

// ---------- opening, closing, keys ----------
function buttons() { $('sundo').disabled = !undo.length; $('sredo').disabled = !redo.length; const p = P.playing; $('splay').setAttribute('aria-label', p ? 'Pause' : 'Play'); $('splay').title = `${p ? 'Pause' : 'Play'} (Space)`; if ($('splay').dataset.on !== String(p)) { $('splay').dataset.on = p; $('splay').innerHTML = p ? '<svg viewBox="0 0 16 16"><path d="M3 2h4v12H3zM9 2h4v12H9z"/></svg>' : '<svg viewBox="0 0 16 16"><path d="M4 2l10 6-10 6z"/></svg>'; } }
let shotAt = null, stepsWere = false; // which moment the small pictures of the steps are of
function draw() {
  if (!k) return; size(); if (!geo) return; let f = frame(); if (P.playing) f = WC.wrapFrame(scene(), f); R.draw(f, { ...A.viewOf(k), hide, exact: !P.playing, part: geo.part }); overlay(); if (steps?.open && !P.playing && (f !== shotAt || stepsWere)) { shotAt = f; steps.later(); } stepsWere = P.playing; if (!$('stime').dataset.typed) $('stime').value = A.fmt(sec(f)); $('stime').title = asFrames(f); if ($('spaste')) $('spaste').textContent = pasteLabel(f); buttons(); moment(f);
  if (mode === 'animation') { if (f !== seen && (f < win[0] - .5 || f > win[1] + .5) && !hold) { fit(f); timeline(); } playhead(f); } seen = f; if (!P.playing) sync();
}
// What the picture's edge says, and Layout's own clock
function moment(f) {
  $('stag').textContent = mode === 'layout' ? 'Layout: changes are for good' : `${A.fmt(sec(f))} · changes set a keyframe`; const box = $('smoment'), at = $('smomentat'); box.hidden = mode !== 'layout' || !scene().moves; if (box.hidden) return;
  $('sshow').textContent = A.fmt(sec(f)); at.max = total(); at.value = Math.round(f); at.setAttribute('aria-valuetext', `${sec(f).toFixed(2)} seconds`); $('sarrived').setAttribute('aria-pressed', Math.round(f) === calm);
}
function setMode(m) { const was = mode; mode = m; $('studio').dataset.mode = m; for (const b of $('smode').children) b.setAttribute('aria-pressed', b.dataset.v === m); if (P.playing && was !== m) P.pause(); if (m === 'layout' && was !== m) { away = P.at; calm = arrived(); P.at = calm / FPS; } else if (m !== was && away !== null) { P.at = Math.min(away, total() / FPS); away = null; } dropKeys(); tell(''); unpop(); if (m === 'layout' && area === 'time') give('stage'); timeline(); panel(); P.draw(); }
// Where to look first: the timeline around the movement. only: in just one of the animations
function busy(only) { const S = scene(); let last = 0; for (const [a, off] of [[S.start, 0], [S.loop, S.startLen]]) if (!only || a === only) for (const t of a?.tracks || []) if (!E.flat(t) && !t.id.startsWith('m:')) last = Math.max(last, ...E.points(t).map(p => off + p.f)); return last; }
$('lang').addEventListener('change', () => { if (k) { keep(() => { tree(); timeline(); panel(); }); P.draw(); } });
function open(part, m, picture) {
  if (k) close(); const was = kept.get(doc())?.[part], again = was && same(was.files, filesOf(part)) ? was : null; k = part; P = part === 'banner' ? A.banner : A.icon; A.banner.pause(); A.icon.pause(); auto = tap = last = point = null; hold = seen = null; quiet.clear(); unpop(); dropKeys(); pickLayers(...again?.layers || []);
  ({ undo, redo, hide, openRows, mine, curves, muted } = again || { undo: [], redo: [], hide: new Set(), openRows: new Set(), mine: new Set(), curves: new Set(), muted: new Set() });
  $('editor').hidden = true; $('studio').hidden = false; $('studio').dataset.part = k; $('sframe').className = k === 'banner' ? 'sframe' : 'sframe tile'; $('stitle').textContent = k === 'banner' ? 'Banner' : 'Icon'; A.languages(k); borrow(true);
  try { R = R || new WC.Renderer($('scanvas')); } catch (e) { k = null; borrow(false); $('studio').hidden = true; $('editor').hidden = false; return A.fail(e); } P.takeover = draw;
  const S = scene(); if (!S.loopFile) doc().files[k] = [...doc().files[k], A.named(`${A.animDir(k)}${k}.brlan`, WC.stillAnim(S.layout.root.name, 240))]; rebuild(true); const T = total(), b = busy(), w = [5, 15, 60].map(s => Math.round(s * FPS)).find(s => s >= b && s < T) || T; win = again ? [...again.win] : [0, w]; pz = again?.pz || { k: 1, x: .5, y: .5 }; if (again && !(k === 'banner' && P.at)) P.at = again.at; // (a moment looked up in the preview goes first)
  if (P.now() * FPS > T) P.at = WC.wrapFrame(scene(), P.now() * FPS) / FPS;
  steps.toggle(false); mode = away = null; give(m === 'animation' ? 'time' : 'stage'); setMode(m); refresh(); $('skeysay').hidden = true; setStops(); if (picture) place(doc().files[k].find(f => f.path === picture.path)); $('sdone').focus({ preventScroll: true });
}
// Closing keeps the history and the view. They're used again as long as the part's files are still exactly these.
const filesOf = part => doc().files[part].flatMap(f => [f, f.data]), same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
// While it's open, the bar has some of the page's own controls in it: where errors go, the language, and saving
const LENT = [['alert', 'smsg'], ['langbox', 'sbarend'], ['saveproject', 'sbarend']]; let homes = null;
function borrow(on) { document.body.classList.toggle('studio', on); if (on && !homes) homes = LENT.map(([id, to]) => { const x = $(id), home = [x, x.parentNode, x.nextSibling]; $(to).append(x); return home; }); else if (!on && homes) { for (const [x, box, next] of homes.reverse()) box.insertBefore(x, next); homes = null; } }
function close() { if (!k) return; steps.toggle(false); const part = k; P.pause(); clearTimeout(later); delete P.takeover; pointAt(null); kept.set(doc(), { ...kept.get(doc()), [part]: { files: filesOf(part), undo, redo, layers: pick.layers, hide, openRows, mine, curves, muted, win, pz, at: away ?? P.at } }); borrow(false); k = null; $('studio').hidden = true; $('editor').hidden = false; A.restructure(part, doc().files[part]); (part === 'banner' ? A.banner : A.icon).seek(0); A.playIcon(); }
$('sdone').onclick = () => { const part = k; close(); $('p-' + part).querySelector('.motion button')?.focus({ preventScroll: true }); }; $('sundo').onclick = () => travel(undo, redo); $('sredo').onclick = () => travel(redo, undo); $('smode').onclick = e => { if (e.target.dataset.v) setMode(e.target.dataset.v); };
$('splay').onclick = () => { if (P.playing) { P.pause(); P.at = WC.wrapFrame(scene(), P.at * FPS) / FPS; P.draw(); } else { if (P.now() * FPS >= total() - 1) P.at = 0; P.play(); } buttons(); }; $('srestart').onclick = () => { seek(0); }; $('smomentat').oninput = e => seek(+e.target.value); $('sarrived').onclick = () => seek(calm);
$('sstage').addEventListener('wheel', e => { // (a pinch on a trackpad arrives as Ctrl and scroll)
  const px = e.deltaMode === 1 ? 16 : e.deltaMode ? 300 : 1; let [x, y] = [e.deltaX * px, e.deltaY * px]; if (e.ctrlKey || e.metaKey) { e.preventDefault(); const r = $('sstage').getBoundingClientRect(); zoomPic(pz.k * Math.exp(-clamp(y, -30, 30) * .01), e.clientX - r.left, e.clientY - r.top); } else if (pz.k > 1) { e.preventDefault(); if (e.shiftKey && !x) [x, y] = [y, 0]; pan(x, y); }
}, { passive: false }); $('sover').onmousedown = e => { if (e.button === 1) e.preventDefault(); }; $('spzin').onclick = () => stepPic(1); $('spzout').onclick = () => stepPic(-1); $('spzfit').onclick = fitPic;
$('sover').onpointerdown = dragStart; $('sover').onpointermove = dragMove; $('sover').onpointerup = $('sover').onpointercancel = dragEnd; 
// Dragging in the layer list. Pointer events, because a real drag and drop would look like a file being dropped on the page.
const dropAt = e => { const li = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('#stree li'); if (!li) return null; const n = node(li.dataset.name), r = li.getBoundingClientRect(), y = (e.clientY - r.top) / r.height; return { li, name: n.name, how: !n.parent ? 'into' : n.type === 'pan1' ? y < .2 ? 'front' : 'into' : n.parent.parent ? y < .5 ? 'front' : 'behind' : y < .2 ? 'front' : y > .8 ? 'behind' : 'with' }; }, unmark = () => { for (const x of $('stree').querySelectorAll('.front, .behind, .into, .with, .lifted')) x.classList.remove('front', 'behind', 'into', 'with', 'lifted'); };
// The layer follows the pointer while it's dragged
function ghost(l) {
  const g = el('div', { id: 'sghost' }); for (const name of l.names.slice(0, 4)) { const b = $('stree').querySelector(`li[data-name="${CSS.escape(name)}"] .layer`); if (!b) continue; const c = b.cloneNode(true); c.style.paddingLeft = '6px'; b.querySelectorAll('canvas').forEach((x, i) => c.querySelectorAll('canvas')[i].getContext('2d').drawImage(x, 0, 0)); g.append(c); }
  g.append(el('small', { className: 'say' })); if (l.names.length > 4) g.append(el('small', { textContent: `and ${l.names.length - 4} more` })); g.setAttribute('aria-hidden', 'true'); g.style.width = $('stree').clientWidth * .8 + 'px'; document.body.append(g); return g;
}
const drop = () => { lift?.ghost?.remove(); lift = null; unmark(); };
$('stree').onpointerdown = e => { const b = e.target.closest('.layer'); if (b && !e.button) lift = { name: b.parentNode.dataset.name, x: e.clientX, y: e.clientY }; };
$('stree').onpointermove = e => { if (!lift) return; if (!lift.on) { if (Math.hypot(e.clientX - lift.x, e.clientY - lift.y) < 6) return; lift.on = true; $('stree').setPointerCapture(e.pointerId); lift.names = pick.layers.includes(lift.name) ? pick.layers : [lift.name]; lift.ghost = ghost(lift); } lift.ghost.style.transform = `translate(${e.clientX + 10}px,${e.clientY - 14}px)`; { const r = $('stree').getBoundingClientRect(); if (e.clientY < r.top + 24) $('stree').scrollTop -= 8; else if (e.clientY > r.bottom - 24) $('stree').scrollTop += 8; } unmark(); for (const li of $('stree').children) if (lift.names.includes(li.dataset.name)) li.classList.add('lifted'); const t = dropAt(e), ok = t && !lift.names.includes(t.name); if (ok) t.li.classList.add(t.how); lift.ghost.querySelector('.say').textContent = !ok ? '' : t.how === 'into' ? node(t.name).parent ? `Put in ${t.name}` : 'Take out of its group' : t.how === 'with' ? `Group with ${t.name}` : `${t.how === 'front' ? 'In front of' : 'Behind'} ${t.name}`; };
$('stree').onpointerup = e => { const l = lift, t = l?.on && dropAt(e); drop(); if (t && !l.names.includes(t.name)) { if (!l.names.includes(sel)) { pickLayers(l.name); dropKeys(); } if (t.how === 'with') groupWith(l.names, t.name); else relocate(l.names, t.name, t.how); } }; $('stree').onpointercancel = drop;
$('stl').onpointerdown = timeDown; $('stl').onpointermove = timeMove; $('stl').onpointerup = $('stl').onpointercancel = timeUp;
$('stl').addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom((win[1] - win[0]) * Math.exp(e.deltaY * .01), frameAt(e.clientX)); } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { e.preventDefault(); const w = win[1] - win[0]; win[0] = clamp(win[0] + e.deltaX / 800 * w, 0, total() - w); win[1] = win[0] + w; timeline(); } }, { passive: false });
{ const v = $('sview'), go = e => { const r = v.getBoundingClientRect(), w = win[1] - win[0]; win[0] = clamp((e.clientX - r.left) / r.width * total() - w / 2, 0, total() - w); win[1] = win[0] + w; timeline(); }; let on = false; v.onpointerdown = e => { on = true; if (P.playing) $('splay').click(); v.setPointerCapture(e.pointerId); go(e); }; v.onpointermove = e => { if (on) go(e); }; v.onpointerup = v.onpointercancel = () => { on = false; }; }
$('szoom').onclick = e => { const { v, fit } = e.target.dataset; if (v) zoom(+v * FPS || total()); else if (fit) FITS[fit](); else return; unpop(true); }; $('szoomin').onclick = () => zoom((win[1] - win[0]) / 2, midst()); $('szoomout').onclick = () => zoom((win[1] - win[0]) * 2, midst());
$('sprev').onclick = () => hop(-1); $('snext').onclick = () => hop(1); $('stime').onchange = e => { const f = framesOf(e.target.value); if (Number.isFinite(f)) seek(f); else P.draw(); }; $('smore').onchange = e => { const v = e.target.value; e.target.value = ''; $('stl').focus({ preventScroll: true }); ({ after: pickAfter, all: pickAll, paste: () => paste() })[v]?.(); }; $('slist').onclick = e => { if (e.target.dataset.v) { listing = e.target.dataset.v; timeline(); panel(); } }; $('sshell').onchange = e => { $('sshellimg').hidden = !e.target.checked; };
$('sadd').setAttribute('role', 'group'); $('sadd').setAttribute('aria-label', 'Add a layer'); $('sadd').replaceChildren(el('i', { textContent: '+', ariaHidden: 'true' }), el('button', { className: 'small', id: 'sgroup', textContent: 'Group', title: 'An empty group to drag layers into, or a group of the layers you picked', onclick: newGroup }), A.pickFile('Picture', addFile, { accept: 'image/*', label: 'Add a picture to the layout' }), el('button', { className: 'small', id: 'stext', textContent: 'Text', title: 'Words, drawn by the Wii with one of its fonts', onclick: addText }), el('button', { className: 'small', id: 'swindow', textContent: 'Window', title: 'A box with a frame that keeps its corners at any size', onclick: addWindow })); A.accept($('sstage'), 'image/', addFile);

// ---------- what opens under a button: the lengths, Fit and the list of shortcuts ----------
// One at a time. The button says which one with data-pop. Clicking elsewhere or Escape closes it.
let popped = null; const midst = () => { const f = frame(); return f >= win[0] && f <= win[1] ? f : (win[0] + win[1]) / 2; }, opener = id => $('studio').querySelector(`[data-pop="${id}"]`);
function unpop(back) { if (!popped) return; const { box } = popped; popped = null; box.hidden = true; opener(box.id)?.setAttribute('aria-expanded', false); if (back) opener(box.id)?.focus({ preventScroll: true }); }
function pop(id, from = opener(id)) {
  const box = $(id), again = popped?.box === box; unpop(); if (again || !from) return; box.hidden = false; popped = { box }; from.setAttribute('aria-expanded', true); const r = from.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight, below = r.bottom + 6; box.style.left = clamp(r.left, 8, Math.max(8, innerWidth - w - 8)) + 'px'; box.style.top = (below + h < innerHeight - 8 ? below : Math.max(8, r.top - h - 6)) + 'px';
  box.querySelector('button:enabled:not([hidden]), input')?.focus({ preventScroll: true });
}
$('studio').addEventListener('click', e => { const b = e.target.closest('[data-pop]'); if (b) pop(b.dataset.pop, b); }); addEventListener('pointerdown', e => { if (popped && !popped.box.contains(e.target) && e.target.closest?.('[data-pop]')?.dataset.pop !== popped.box.id) unpop(); }, true); addEventListener('resize', () => unpop());

// ---------- keys ----------
/* The area that was clicked last has the keys, and a white line around it. area: 'stage' (the picture), 'layers' or 'time'. The first two do the same.
   The first few times the bar says what the arrows do there. */
const AREAS = { layers: '.slayers', stage: '.sstage', time: '.stimeline', steps: '#ssteps' }, areaOf = x => Object.keys(AREAS).find(a => x.closest?.(AREAS[a])), TOLD = 'studio-said-keys', MOD = /Mac|iP/.test(navigator.platform) ? '⌘' : 'Ctrl+'; let area = 'time', toldKeys = {}; try { toldKeys = JSON.parse(localStorage.getItem(TOLD)) || {}; } catch {}
function give(a) { area = a; for (const x in AREAS) $('studio').querySelector(AREAS[x]).classList.toggle('keys', x === a); }
function sayKeys(changed) {
  const x = $('skeysay'); if (area === 'steps') { x.hidden = true; return; } const on = area === 'time' ? 'time' : 'layers', what = on === 'time' ? pick.keys.size ? `← → move the picked keyframe${picked() > 1 ? 's' : ''}. The , and . keys move the time.` : '← → move the time' : pick.layers.length ? `← → ↑ ↓ move ${list_(movers().map(n => n.name))}${mode === 'animation' ? '. The , and . keys move the time.' : ''}` : ''; x.hidden = !changed || !what || (toldKeys[on] || 0) >= 3; if (x.hidden) return; x.textContent = what;
  toldKeys[on] = (toldKeys[on] || 0) + 1; try { localStorage.setItem(TOLD, JSON.stringify(toldKeys)); } catch {}
}
let before = null; $('studio').addEventListener('pointerdown', e => { const a = areaOf(e.target); before = area; if (a) give(a); }, true); $('studio').addEventListener('focusin', e => { const a = areaOf(e.target); if (a) give(a); });
$('studio').addEventListener('click', e => { if (!k) return; if (!$('skeysay').hidden || before !== area) sayKeys(before !== area); before = area; const a = document.activeElement; if (e.detail && a?.tagName === 'BUTTON' && !a.matches(':focus-visible') && !a.closest('.ask')) a.blur(); }); // (a button that was clicked doesn't keep Space for itself)

// One Tab stop for each list and each row of buttons. While the ring is in one, the arrow keys go through it.
const STOPS = ['.sbar', '.slayers .phead', '#stree', '#sacts', '#spzoom', '.spots', '.stimeline .transport', '#stl', '#ssbar', '#sslist'], ring = () => { const a = document.activeElement; return a?.matches(':focus-visible') ? a : null; }, lastStop = new Map();
const stopsIn = box => [...box.querySelectorAll('button:not(.thandle), input:not([type=range]), select')].filter(x => !x.disabled && (/^st/.test(box.id) || x.offsetParent));
function setStops() {
  for (const q of STOPS) for (const box of $('studio').querySelectorAll(q)) { const L = stopsIn(box), a = document.activeElement, id = lastStop.get(q), at = L.includes(a) ? a : (/^(#stree|#sslist|\.spots)$/.test(q) && box.querySelector('[aria-pressed=true]')) || (q === '#stl' && (box.querySelector('.tkey.on') || box.querySelector('.tlayer.on button:not(.twist)'))) || L.find(x => idIn(x) === id) || L[0]; for (const x of L) x.tabIndex = x === at ? 0 : -1; }
}
$('studio').addEventListener('focusin', e => { const q = STOPS.find(q => e.target.closest(q)); if (q) lastStop.set(q, idIn(e.target)); });
function walk(e) {
  if (ring()?.type === 'range') return false; const a = ring(), q = a && STOPS.find(q => a.closest(q)), d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1], Home: [-1e9, 0], End: [1e9, 0] }[e.key]; if (!q || !d || e.metaKey || e.ctrlKey || e.altKey) return false; const box = a.closest(q), list = /^#st/.test(q), spots = q === '.spots'; if (a.matches('.tkey') && pick.keys.size) return false;
  if (a.tagName === 'SELECT' && d[1]) return false; if (a.matches('input:not([type=checkbox], [type=file])')) { const [x, y] = [a.selectionStart, a.selectionEnd]; if (x !== y || (d[0] < 0 ? x : x < a.value.length) || d[1]) return false; }
  let to; if (spots && stopsIn(box).length === 9) { const L = stopsIn(box), i = L.indexOf(a), x = i % 3 + d[0]; to = x < 0 || x > 2 ? a : L[i + d[0] + 3 * d[1]]; } else if (!list) { if (d[1]) return false; const L = stopsIn(box); to = L[clamp(L.indexOf(a) + d[0], 0, L.length - 1)]; } else {
    const rows_ = q === '#stree' ? [...box.children].map(stopsIn) : [...box.querySelectorAll('.tname')].map(n => [...stopsIn(n), ...(n.nextElementSibling?.matches('.tcell') ? stopsIn(n.nextElementSibling) : [])]), R_ = rows_.filter(r => r.length), i = R_.findIndex(r => r.includes(a)), j = R_[i].indexOf(a);
    if (d[0]) to = R_[i][clamp(j + d[0], 0, R_[i].length - 1)]; else { const r = R_[clamp(i + d[1], 0, R_.length - 1)]; to = a.matches('.tkey') ? r.filter(x => x.matches('.tkey')).sort((x, y) => Math.abs(x.offsetLeft - a.offsetLeft) - Math.abs(y.offsetLeft - a.offsetLeft))[0] || r[r.length - 1] : r[Math.min(j, r.length - 1)]; }
  } if (to && to !== a) { to.focus({ preventScroll: true }); to.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } return true;
}
// Layers are copied by name, so that what's pasted has everything they have by then
const copyLayers = () => { if (!pick.layers.length) return tell('Pick layers to copy them.'); clip = { layers: pick.layers, part: k, doc: doc() }; tell(`${pick.layers.length > 1 ? `${pick.layers.length} layers` : sel} copied. ${MOD}V puts ${pick.layers.length > 1 ? 'copies' : 'a copy'} in front.`); };
function pasteLayers() { const L = clip.doc === doc() && clip.part === k ? clip.layers.filter(x => node(x)) : []; if (!L.length) return tell(clip.doc === doc() && clip.part === k ? 'The copied layers aren’t there any more.' : 'Layers can only be pasted in the banner or icon they were copied from.'); dropKeys(); pickLayers(...L); repick(); copy(); }
const EDITS = { a: () => { if (area === 'time') pickAll(); else { dropKeys(); pickLayers(...order().map(([n]) => n.name).filter(x => x !== scene().layout.root.name)); repick(); } }, c: () => area === 'time' ? copyPicked() : copyLayers(), v: () => !clip ? tell('Nothing has been copied yet.') : clip.layers ? pasteLayers() : mode === 'animation' ? paste() : tell('Those are keyframes. Paste them in Animation.'), d: () => area !== 'time' ? copy() : pick.keys.size ? copyAfter() : tell('Pick keyframes to copy them.') };
function arrow(x, y, n) { // what an arrow key does in the area that has the keys
  if (P.playing) return false; if (area !== 'time') { if (!pick.layers.length) return false; moveBy(x * n, y * n); return true; }
  if (y) { if (key?.line === undefined || pick.keys.size !== key.tracks.length) return false; const K = key, s = take(), v = snap(K, K.v + y * n * Math.max(K.per, 10 ** Math.floor(Math.log10(K.per * 1.5)))); undo.push(s); redo = []; shift(atoms(K), K, 0, s, { v }); return true; }
  if (pick.keys.size) nudgeKeys(x * n); else seek(frame() + x * n); return true;
}
addEventListener('keydown', e => {
  if (!k) return; if (e.key === 'Tab') return setStops(); if (e.key === 'Escape' && popped) { e.preventDefault(); return unpop(true); } if (popped?.box.contains(e.target)) { const d = { ArrowUp: -1, ArrowDown: 1 }[e.key], L = [...popped.box.querySelectorAll('button')].filter(x => !x.disabled && x.offsetParent), i = L.indexOf(e.target); if (d && i >= 0) { e.preventDefault(); L[clamp(i + d, 0, L.length - 1)].focus(); } if (e.key !== '?') return; }
  if (walk(e)) return e.preventDefault(); const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'checkbox', cmd = e.metaKey || e.ctrlKey, low = e.key.toLowerCase(), run = fn => { e.preventDefault(); fn(); };
  if (cmd && low === 'z' && !(typing && e.target.dataset.typed)) return run(() => e.shiftKey ? travel(redo, undo) : travel(undo, redo)); if (cmd && !e.shiftKey && !e.altKey && (!typing || e.target.tagName === 'SELECT') && EDITS[low]) { if (area === 'steps' && steps.open) return low === 'd' ? run(steps.acts.copy) : undefined; if (low === 'c' && String(getSelection())) return; return run(EDITS[low]); }
  if (typing && !(e.key === ' ' && e.target.matches('[type=number], .time'))) return; const mark = /^(Enter| )$/.test(e.key) && e.target.closest?.('.tkey'); if (mark) return run(() => { pickMark(keys[mark.dataset.key], e.shiftKey || cmd); P.draw(); });
  if (e.key === ' ') { if (!/^(BUTTON|SUMMARY)$/.test(e.target.tagName) && mode === 'animation') run(() => $('splay').click()); return; }
  if (area === 'steps' && steps.open) { const d = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (/^(Delete|Backspace)$/.test(e.key)) return run(steps.acts.drop); if (d && !cmd && !e.altKey) return run(() => e.shiftKey ? steps.acts.move(d) : steps.acts.to(d)); if (/^Arrow/.test(e.key) && !e.altKey) return; }
  if (/^(Delete|Backspace)$/.test(e.key)) { if (mode === 'animation' ? pick.keys.size : sel) run(mode === 'animation' ? removePicked : remove); return; }
  if (e.key === 'Escape') { if (pick.keys.size) { dropKeys(); repick(); } else if (sel) select(null); return; } const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key], n = e.shiftKey ? 10 : 1; if (e.altKey && d && !cmd) return run(() => pan(d[0] * 40 * n, -d[1] * 40 * n)); if (cmd || e.altKey) return;
  if (d) { if (arrow(...d, n)) e.preventDefault(); return; }
  const t = /^[,<]$/.test(e.key) || (e.shiftKey && e.code === 'Comma') ? -1 : /^[.>]$/.test(e.key) || (e.shiftKey && e.code === 'Period') ? 1 : 0; if (t) return run(() => { if (P.playing) P.pause(); seek(frame() + t * n); });
  const near_ = { '+': 1, '=': 1, '-': -1, _: -1 }[e.key]; if (near_) return run(() => stepPic(near_)); if (e.key === '0') return run(fitPic); if (e.key === '?') run(() => pop('shelp')); else if (low === 'j' || low === 'k') run(() => hop(low === 'k' ? 1 : -1)); else if (low === 'f' && mode === 'animation') run(fitPicked);
});
const HELP = [['← →', 'Move the picked layers. In Animation this sets a keyframe', 'Move the picked keyframes by a frame. With none picked: move the time'], ['↑ ↓', 'Move the picked layers', 'On a curve: change the value'], [', .', 'Time, one frame'], ['Shift', 'Ten at once, with all of these'], ['J K', 'The keyframe before or after this moment, of what’s picked'], ['Delete', 'In Layout: the layers. In Animation: the picked keyframes', 'The picked keyframes'], [`${MOD}A`, 'Pick all layers', 'Pick all keyframes of the picked layers'], [`${MOD}C ${MOD}V`, 'Copy and paste layers', 'Copy and paste keyframes'], [`${MOD}D`, 'A copy of the picked layers', 'A copy of the picked keyframes'], ['Space', 'Play or pause, in Animation'], [`${MOD}Z`, 'Undo. With Shift: redo'], ['F', 'Fit what’s picked in the timeline, or everything'], ['+ −', 'Zoom the picture in or out'], ['0', 'Back to the whole picture'], ['Alt ← → ↑ ↓', 'Look at another part of the picture, when it’s zoomed in'], ['In the steps', `↑ ↓ pick another step, and with Shift move it. Delete takes it away, and ${MOD}D copies it`], ['Escape', 'Drop the picked keyframes first, then the layers'], ['Tab', 'Go to the next list or row of buttons. The arrow keys go through it while the ring is there, and Enter picks'], ['?', 'This list']];
const MOUSE = [['Shift-click', 'Pick several layers or keyframes'], ['Drag over empty rows', 'Pick all keyframes in the box'], ['Shift while dragging', 'Straight, in steps of 15°, or without keeping the shape'], ['Alt-drag the first or last picked keyframe', 'Stretch them'], ['Alt-drag a handle on a curve', 'Bend only that side'], ['Click or drag the ruler or the music', 'Go to a moment'], ['Double-click a row', 'Add a keyframe'], [`${MOD === '⌘' ? '⌘' : 'Ctrl'} and scroll, or pinch`, 'Zoom the picture or the timeline, whichever the pointer is on'], ['Scroll, or drag with Alt or the middle button', 'Look at another part of the picture, when it’s zoomed in']];
{ const tr = (...x) => el('tr', {}, ...x), th = t => el('th', { textContent: t }), td = (t, colSpan = 1) => el('td', { textContent: t, colSpan }); $('shelp').replaceChildren(el('h3', { textContent: 'Shortcuts' }), el('p', { className: 'note', textContent: 'The area you clicked last has the keys, and a white line around it.' }), el('table', {}, tr(th(''), th('On the picture or the layers'), th('On the timeline')), ...HELP.map(([key, a, b]) => tr(th(key), ...(b ? [td(a), td(b)] : [td(a, 2)])))), el('h4', { textContent: 'With the mouse' }), el('table', {}, ...MOUSE.map(([a, b]) => tr(th(a), td(b))))); for (const [id, t] of [['sundo', `${MOD}Z`], ['sredo', `Shift+${MOD}Z`]]) $(id).title = t; }
// ---------- the lower panel's height ----------
// A share of the window, remembered in this browser. Tall is a second height to switch to and back from.
const NORMAL = 40, TALL = 70, STORE = 'studio-lower-panel', lowEnds = () => [150, innerHeight - 240].map(px => px / innerHeight * 100); // (the same ends as in style.css)
let low = NORMAL, tall = false; try { const [a, b] = (localStorage.getItem(STORE) || '').split(' '); if (+a >= 10 && +a <= 90) low = +a; tall = b === 'tall'; } catch {}
const lowNow = () => { const [a, b] = lowEnds(); return clamp(tall ? TALL : low, a, Math.max(a, b)); };
function setLow(v, big = false) {
  if (v !== null) { const [a, b] = lowEnds(); low = +clamp(v, a, Math.max(a, b)).toFixed(1); } tall = big; $('studio').style.setProperty('--low', tall ? TALL : low); const e = $('sedge'), [a, b] = lowEnds(); for (const [n, x] of [['now', lowNow()], ['min', a], ['max', b]]) e.setAttribute('aria-value' + n, Math.round(x)); e.setAttribute('aria-valuetext', `${Math.round(lowNow())}% of the window`); $('stall').setAttribute('aria-pressed', tall); $('studio').classList.toggle('tall', tall);
}
const setLowFor = (...a) => { const was = tall; setLow(...a); if (k && tall !== was) { timeline(); $('stl').querySelector(`.tcell.graph[data-row="${CSS.escape(sel || '')}"]`)?.scrollIntoView({ block: 'nearest' }); } try { localStorage.setItem(STORE, `${low}${tall ? ' tall' : ''}`); } catch {} }, swapLow = () => setLowFor(null, !tall);
{ const e = $('sedge'); let from = null; e.onpointerdown = x => { if (x.button) return; from = { y: x.clientY, low: lowNow(), on: false }; e.setPointerCapture(x.pointerId); }; e.onpointermove = x => { if (!from) return; from.on ||= Math.abs(x.clientY - from.y) > 3; if (from.on) setLowFor(from.low + (from.y - x.clientY) / innerHeight * 100); }; e.onpointerup = e.onpointercancel = () => { from = null; }; e.ondblclick = $('stall').onclick = swapLow;
  e.onkeydown = x => { const d = { ArrowUp: 1, ArrowDown: -1 }[x.key]; if (x.key === 'Tab' || x.metaKey || x.ctrlKey) return; x.stopPropagation(); if (d) setLowFor(lowNow() + d * (x.shiftKey ? 10 : 2)); else if (x.key === 'Home') setLowFor(0); else if (x.key === 'End') setLowFor(100); else if (x.key === 'Enter') swapLow(); else return; x.preventDefault(); }; }
setLow(null, tall); addEventListener('resize', () => setLow(null, tall));

for (const [box, q, name] of [['stree', 'li', 'name'], ['stl', '.tname, .tcell', 'row']]) { $(box).addEventListener('pointerover', e => pointAt(e.target.closest(q)?.dataset[name] || null)); $(box).addEventListener('pointerleave', () => pointAt(null)); }
// A field that's being typed in keeps what's typed. Once that's done it follows the picture again, and Tab goes on to the next one.
$('studio').addEventListener('input', e => { e.target.dataset.typed = 1; }); for (const t of ['change', 'focusout']) $('studio').addEventListener(t, e => { delete e.target.dataset?.typed; }, true);
$('sprops').addEventListener('keydown', e => { if (e.key !== 'Tab' || !e.target.dataset.typed) return; const at = placeOf(e.target); e.target.blur(); if (at) goBack(at); });
new ResizeObserver(() => { if (!k) return; P.draw(); if (tune && mode === 'animation') { tune.wide = geometry().width; drawWave(); } }).observe($('sstage'));
// ---------- a material's steps (steps.js) ----------
const steps = WC.stepsPanel({ $, el, MOD, edit, tell, keep, press, labelled, typed, boxed, mini, texOf, matIn, matAt, partOf, pieceName, sharers, ownCopy, names: names_, many: () => pick.layers.length > 1, busy: () => !k || P.playing || !geo,
  layer: () => { const L = k ? pickedLayers() : []; return L.length === 1 && draws(L[0]) ? L[0] : null; }, lookName: (n, slot) => looksName([n], propsOf(n).filter(p => (p.slot || 0) === slot), slot, (n, p, i) => now(n, p.kind, i, frame(), p.slot)), recipes: (n, slot) => mode === 'layout' ? [recipes(n, slot)] : [],
  users: mat => E.usersOf(scene().layout, mat), pictures: () => doc().files[k].filter(f => f.kind === 'picture').map(f => f.name), fileOf: (n, slot, j) => { const t = scene().layout.tex[matIn(n, slot).maps[j].tex] || ''; return texOf(n, j, slot)?.name || t; }, replace: (f, what) => A.pickFile('Replace', x => A.replace(f, x), { accept: 'image/*', label: `Steps: replace ${what.toLowerCase()}`, title: `Another picture in place of ${f.name.replace(/\.tpl$/i, '')}, wherever it’s used` }),
  moves: (n, slot, kind, i) => { const id = 'm:' + matName(n, slot); return [scene().start, scene().loop].some(a => a?.tracks.some(t => t.id === id && t.kind === kind && t.index === i)); }, sizeOf: n => [8, 9].map(i => now(n, 'RLPA', i)), box: n => { const [w, h] = [8, 9].map(i => now(n, 'RLPA', i)); return w && h ? { x: -w * (n.origin % 3) / 2, y: -h * (n.origin / 3 | 0) / 2, w, h } : null; }, sample: (...a) => R.sample(...a),
  drop: (d, n, slot, kind, i) => { const id = 'm:' + matName(n, slot), r = E.dropPiece(d.lay, matAt(n, slot), kind, i); if (d.S.others.some(o => o.anim.tracks.some(t => { const i = t.id === id ? E.goneFrom(t, r) : -1; return i >= 0 && t.index >= i; }))) throw broken(matName(n, slot)); d.lay = r.data; for (const s of ['start', 'loop']) if (d[s] && E.dropTracks(d[s], id, r)) d.touch(s); },
  backName: () => mode === 'animation' ? 'Timeline' : scene().moves ? 'Moment' : 'Close', turned: on => { if (!k) return; if (on) give('steps'); else { if (area === 'steps') give(mode === 'animation' ? 'time' : 'stage'); timeline(); } keep(values); P.draw(); if (!on) $('sopensteps')?.focus({ preventScroll: true }); } });
WC.studio = { open, close, fonts: () => { const x = document.activeElement; if (x?.matches('#sprops textarea')) x.oninput({ target: x }); else keep(panel); P.draw(); }, // (not while someone types)
  get part() { return k; }, picture: f => { if (k && f.part === k) { R.setTexture(f.name, f.shown); tree(); P.draw(); } }, get state() { return { mode, sel, layers: pick.layers, key: key?.id, picked: picked(), keys: [...pick.keys.keys()], frame: k && frame(), win, undo: undo.length, zoom: { ...pz } }; } };
})();
