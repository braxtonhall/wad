/* A material as a few choices instead of mixing steps. No page code.
   A look is {base, colour, shine, mask, corners, bright, kept}, and always goes in that order:
   base     the main picture, as a use of a picture (below), or null for a box without one
   colour   what the base gets its colour from: 'picture' (from the dark end to the light end), 'one' (the light end) or 'corners'. The last two take only their shape from the picture
   shine    a second picture that brightens: colour + colour x picture. Or null
   mask     a picture that hides, and by what: 'opacity', 'light' (light and dark) or 'both'. Or null
   corners  'tint' multiplies by the corner colours, 'flash' goes from them to white, or 'none'
   bright   1, 2 or 4 times, at the very end
   kept     small ways in which files differ from that. They're remembered, so that changing something else doesn't smooth them away: see KEPT
   A use of a picture is {map, gen, ind}: which one, with which coordinates, and the four bytes that say how it's bent. */
(() => {
const KEPT = {
  tone: { light: 'its dark colour isn’t used', raw: 'the picture keeps its own colours', between: 'the corner colours go from its dark to its light colour' },
  see: { light: 'the opacity of its dark parts isn’t used', raw: 'the picture opacity isn’t used', none: 'it’s solid where the picture is see-through', flat: 'only the picture opacity counts, not the picture’s own' },
  layer: { none: 'the layer’s Opacity isn’t used' }, early: { true: 'the mask works before the colours' }, by: { opacity: 'the mask darkens by its opacity' }, first: { true: 'Brightness comes before the rest' } };
const DIRECT = [0, 0, 0, 0], BLACK = [0, 0, 0, 0], WHITE = [255, 255, 255, 255];

// ---------- the sum the chip does ----------
/* What comes out of a material's steps, in whole numbers, the way Dolphin does it (Tev.cpp, PixelShaderGen.cpp).
   T: the colour of each picture. regs: the dark end, the light end and one more, 12 numbers. k: the four constants, 16 numbers. ras: the corner colour, with the layer's opacity in it. All 0 to 255. */
function mixed(m, { T, regs, k, ras }, steps = WC.mixSteps(m)) {
  const R = [BLACK, regs.slice(0, 4), regs.slice(4, 8), regs.slice(8, 12)].map(x => [...x]), swap = (c, i) => (m.swap ? [0, 2, 4, 6].map(b => m.swap[i] >> b & 3) : [[0, 1, 2, 3], [0, 0, 0, 3], [1, 1, 1, 3], [2, 2, 2, 3]][i]).map(j => c[j]);
  const konst = (x, i) => x < 8 ? Math.min(255, Math.round((8 - x) * 32 - .5)) : x >= 16 ? k[4 * (x & 3) + (x - 16 >> 2)] : x >= 12 && i < 3 ? k[4 * (x & 3) + i] : 0;
  for (const t of steps) {
    const map = t[2] | (t[3] & 1) << 8, tex = swap(map < m.maps.length && T[map] || WHITE, t[3] >> 3 & 3), c = swap(t[1] <= 4 && !(t[1] & 1) ? ras : BLACK, t[3] >> 1 & 3);
    const rgb = (x, i) => x < 8 ? R[x >> 1][x & 1 ? 3 : i] : [tex[i], tex[3], c[i], c[3], 255, 128, konst(t[7] >> 3, i), 0][x - 8], al = x => x < 4 ? R[x][3] : [tex[3], c[3], konst(t[11] >> 3, 3), 0][x - 4];
    const C = [t[4] & 15, t[4] >> 4, t[5] & 15, t[5] >> 4].map(x => [0, 1, 2].map(i => rgb(x, i))), A = [t[8] & 7, t[8] >> 4 & 7, t[9] & 7, t[9] >> 4 & 7].map(al), one = i => [0, 1, 2, 3].map(j => i < 3 ? C[j][i] : A[j]), low = x => x & 255;
    const sum = (op, i) => {
      const [a, b, c, d] = one(i).map((x, j) => j < 3 ? low(x) : x), f = op & 15; if (f >= 8) { const n = { 8: 1, 10: 2, 12: 3 }[f & 14], v = j => n ? C[j].slice(0, n).reduce((s, x, q) => s + (low(x) << 8 * q), 0) : [a, b][j], x = v(0), y = v(1); return d + ((f & 1 ? x === y : x > y) ? c : 0); }
      const up = [0, 1, 2, 0][op >> 6 & 3], half = op >> 6 === 3, mix = ((a << 8) + (b - a) * (c + (c >> 7)) << up) + (half ? 0 : f ? 127 : 128) >> 8, all = (d + [0, 128, -128, 0][op >> 4 & 3] << up) + (f ? -mix : mix); return half ? all >> 1 : all;
    };
    const cut = (x, on) => on ? Math.max(0, Math.min(255, x)) : Math.max(-1024, Math.min(1023, x)), out = [0, 1, 2].map(i => cut(sum(t[6], i), t[7] & 1)), a = cut(sum(t[10], 3), t[11] & 1); out.forEach((x, i) => { R[t[7] >> 1 & 3][i] = x; }); R[t[11] >> 1 & 3][3] = a;
  }
  return R[0].map(x => x & 255);
}

// ---------- from a look to steps ----------
function writeSteps(look) {
  const { base: b, colour, shine, mask, corners, bright } = look, { tone, see, layer, early, by, first } = look.kept || {}, out = [], at = (u, ras) => [u ? u.gen : 255, ras ? 4 : 255, u ? u.map : 255, 0], KEEP = [255, 15], SAME = [119, 7], scale = bright === 4 ? 128 : bright === 2 ? 64 : 0;
  const put = (u, ras, c, a, times = 0, solid) => out.push([...at(u, ras), ...c, times, 249, ...a, 0, solid ? 1 : 249, ...(u?.ind || DIRECT)]), solid = see === 'none', TONE = [66, 248], SEE = [33, 116];
  const c = colour === 'one' ? [255, 79] : colour === 'corners' ? tone === 'between' ? [66, 250] : [255, 175] : tone === 'light' ? [79, 248] : tone === 'raw' ? [255, 143] : TONE, a = see === 'light' ? [39, 116] : see === 'raw' ? [119, 71] : solid ? [119, 103] : see === 'flat' ? [119, 39] : SEE;
  const hide = () => put(mask, false, mask.by === 'opacity' ? KEEP : [15, by === 'opacity' ? 249 : 248], mask.by === 'light' ? SAME : [7, 116]);
  if (early && mask) { put(b, false, [255, 143], [119, 71]); hide(); put(null, colour === 'corners', c.map((x, i) => i && (x & 15) === 8 ? x & 240 : x), a.map((x, i) => i && (x & 7) === 4 ? x & 112 : x), first ? scale : 0, solid); } else put(b, colour === 'corners', c, a, first ? scale : 0, solid);
  if (shine) put(shine, false, [143, 0], SAME); if (mask && !early) hide();
  put(null, true, corners === 'tint' ? [15, 250] : corners === 'flash' ? [202, 240] : KEEP, layer === 'none' ? SAME : [7, 117], first ? 0 : scale); return out;
}

// ---------- and back ----------
// The test colours: 40 sets, always the same. Half of them are dark, or a brightness of 4 would hide everything else.
const TESTS = (() => { let seed = 11; const r = top => (seed = seed * 16807 % 2147483647) % (top + 1), list = (n, top) => Array.from({ length: n }, () => r(top)); return Array.from({ length: 40 }, (_, i) => { const top = i % 2 ? 90 : 255; return { T: [0, 1, 2, 3].map(() => [...list(3, top), r(255)]), regs: [0, 1, 2].flatMap(() => [...list(3, top), r(255)]), k: list(16, 255), ras: list(4, 255) }; }); })();
const close = (a, b, slack) => Math.abs(a - b) <= slack;
// Do two materials come out the same for every test colour? only: 'rgb' or 'a'
function alike(m, steps, slack = 3, only, want = TESTS.map(t => mixed(m, t))) { const P = only === 'rgb' ? [0, 1, 2] : only === 'a' ? [3] : [0, 1, 2, 3], clean = { maps: m.maps }; return TESTS.every((t, i) => { const got = mixed(clean, t, steps); return P.every(j => close(want[i][j], got[j], slack)); }); }
// Which pictures the steps use, with what coordinates and bending. null when one is used in two ways, or in a way that depends on another step.
function usesOf(m) {
  const U = new Map(); for (const t of WC.mixSteps(m)) {
    const C = [t[4] & 15, t[4] >> 4, t[5] & 15, t[5] >> 4], A = [t[8], t[8] >> 4, t[9], t[9] >> 4].map(x => x & 7), map = t[2] | (t[3] & 1) << 8, ras = C.some(x => x === 10 || x === 11) || A.includes(5); if (ras && (t[1] === 7 || t[1] === 8)) return null;
    if (!(C.some(x => x === 8 || x === 9) || A.includes(4)) || map >= m.maps.length) continue; const ind = [...t.slice(12, 16)], gen = t[0] === 255 ? 0 : t[0], old = U.get(map); if (ind[3] & 4 || map > 3 || (old && (old.gen !== gen || old.ind.join() !== ind.join()))) return null; U.set(map, { map, gen, ind });
  } return U;
}
const FLAT = { shine: null, mask: null, corners: 'none', bright: 1 };
// Every way to make the colour, and every way to make the opacity, simplest first
function* colours(M, box) {
  const others = b => [null, ...M.filter(x => x !== b)]; for (const base of box ? [null] : M) for (const [colour, tone] of box ? [['one']] : [['picture'], ['one'], ['corners'], ['picture', 'light'], ['picture', 'raw'], ['corners', 'between']]) for (const mask of others(base)) for (const by of mask ? [undefined, 'opacity'] : [undefined]) for (const early of mask && colour === 'picture' && !tone ? [undefined, true] : [undefined]) for (const shine of others(base)) if (!shine || shine !== mask) for (const corners of colour === 'corners' ? ['none'] : ['none', 'tint', 'flash']) for (const bright of [1, 2, 4]) for (const first of bright > 1 && (corners !== 'none' || mask) ? [undefined, true] : [undefined]) yield { base, colour, shine, mask: mask && { ...mask, by: 'light' }, corners, bright, kept: { tone, by, early, first } };
}
function* opacities(M, base) { for (const mask of [null, ...M.filter(x => x !== base)]) for (const see of base ? [undefined, 'light', 'raw', 'none', 'flat'] : ['flat', 'none']) for (const early of mask && !see ? [undefined, true] : [undefined]) for (const layer of [undefined, 'none']) yield { ...FLAT, base, colour: 'one', mask: mask && { ...mask, by: 'opacity' }, kept: { see, early, layer } }; }
const weight = l => (l.shine ? 1 : 0) + (l.mask ? 1 : 0) + (l.corners !== 'none' ? 1 : 0) + (l.bright > 1 ? 1 : 0) + (l.base?.map ? 3 : 0) + 2 * Object.values(l.kept).filter(Boolean).length;
function find(m) {
  const U = usesOf(m); if (!U || U.size > 3 || (m.swap && m.swap[0] !== 0xe4)) return null; const M = [...U.values()].sort((a, b) => a.map - b.map), box = !m.maps.length, want = TESTS.map(t => mixed(m, t)); if (!box && !M.length) return null;
  const C = [...colours(M, box)].sort((a, b) => weight(a) - weight(b)).filter(l => alike(m, writeSteps(l), 3 * l.bright, 'rgb', want));
  for (const c of C) for (const a of opacities(M, c.base)) {
    const both = c.mask && a.mask; if ((both && (c.mask.map !== a.mask.map || !!c.kept.early !== !!a.kept.early)) || (a.mask && a.mask.map === c.shine?.map) || !alike(m, writeSteps(a), 3, 'a', want)) continue;
    const mask = both ? { ...a.mask, by: 'both' } : a.mask || c.mask, look = { ...c, mask, kept: Object.fromEntries(Object.entries({ ...c.kept, see: a.kept.see, layer: a.kept.layer, early: c.kept.early || a.kept.early }).filter(x => x[1])) };
    if (box) delete look.kept.see; const done = M.every(u => [look.base, look.shine, mask].some(x => x?.map === u.map)); if (done && alike(m, writeSteps(whole(look)), 3 * look.bright, null, want)) return look;
  } return null;
}
// A box has no picture to be see-through
const whole = look => look.base ? look : { ...look, colour: 'one', kept: { ...look.kept, see: look.kept?.see || 'flat' } };
/* The look of a material, or null when no look gives the same result for every test colour. It then is its own mix.
   m: from parseLayout. What a look doesn't say, like the edges of pictures or the drawing mode, isn't looked at. */
const seen = new Map();
function readLook(m) {
  const id = JSON.stringify([m.maps.length, m.swap, m.tev.map(t => [...t])]); if (!seen.has(id)) { if (seen.size > 500) seen.clear(); seen.set(id, find(m)); } const l = seen.get(id); return l && structuredClone(l);
}
/* Ripples: a picture that is read as offsets, and bends the pictures that are drawn with it. One for each pair of a bending stage and a matrix that the steps use:
   {stage, way: how the step asks for the matrix, mtx: which matrix, from 0, moves: whether it's the matrix that says how far, map and gen: the noise picture and its coordinates, maps: the pictures it bends} */
const bends = ind => (ind[1] >> 3 & 3) > 0 && (ind[1] >> 3 & 15) < 12;
function ripples(m) {
  const all = new Map(); for (const t of m.tev) { const ind = t.slice(12, 16), map = t[2] | (t[3] & 1) << 8, way = ind[1] >> 3 & 15, i = m.inds[ind[0]]; if (!i || !bends(ind) || map >= m.maps.length) continue; const id = ind[0] + '|' + way; if (!all.has(id)) all.set(id, { stage: ind[0], way, mtx: (way & 3) - 1, moves: way < 4, map: i.map, gen: i.gen, maps: [] }); const { maps } = all.get(id); if (!maps.includes(map)) maps.push(map); }
  return [...all.values()];
}
// Which of a look's pictures bend, and whether one of them does with this ripple
const bent = (look, r) => ['base', 'shine', 'mask'].filter(x => look[x] && bends(look[x].ind) && (!r || (look[x].ind[0] === r.stage && (look[x].ind[1] >> 3 & 15) === r.way)));
// The steps that make a look, as bytes
const writeLook = look => writeSteps(whole(look)).map(t => Uint8Array.from(t));
const use = i => ({ map: i, gen: i, ind: [...DIRECT] });
// The small differences a file has, in words
const keptWords = look => Object.entries(look.kept || {}).map(([k, v]) => KEPT[k][v]);

/* Which opacity, 0 to 255, pixels must have to be drawn. 0: any. null when the material's test hides others than the ones below some opacity. */
function readCut(m) {
  if (!m.alphaTest) return 0; const [c0, c1, op, r0, r1] = m.alphaTest, is = (c, x, r) => [false, x < r, x === r, x <= r, x > r, x !== r, x >= r, true][c], shows = Array.from({ length: 256 }, (_, x) => { const a = is(c0, x, r0), b = is(c1, x, r1); return [a && b, a || b, a !== b, a === b][op & 3]; }), at = shows.indexOf(true); return at >= 0 && shows.every((s, x) => s === x >= at) ? at : null;
}

// ---------- a step in words ----------
const FROM = ['result so far', 'dark colour', 'light colour', 'third colour'], ALPHA = ['opacity so far', 'dark opacity', 'light opacity', 'third opacity'], TIMES = ['', ', twice as bright', ', four times as bright', ', half as bright'];
const part = i => ['the red', 'the green', 'the blue', 'the opacity'][i], fixed = (x, a) => x < 8 ? x ? `${8 - x}/8` : 'full' : x >= 16 ? `${part(x - 16 >> 2)} of constant ${(x & 3) + 1}` : x >= 12 && !a ? `constant ${(x & 3) + 1}` : 'nothing';
/* One mixing step as two sentences: {colour, opacity}. Both are the same sum: D, plus or minus a blend from A to B by C. */
function describeStep(t) {
  const n = (t[2] | (t[3] & 1) << 8) + 1, pic = n > 255 ? 'white' : `picture ${n}`, ras = t[1] === 7 || t[1] === 8 ? 'the bend' : t[1] <= 4 && !(t[1] & 1) ? null : 'nothing';
  const rgb = x => x < 8 ? x & 1 ? ALPHA[x >> 1] : FROM[x >> 1] : [pic, n > 255 ? 'white' : `opacity of ${pic}`, ras || 'corner colours', ras || 'corner opacity', 'full', 'half', fixed(t[7] >> 3), 'nothing'][x - 8], al = x => x < 4 ? ALPHA[x] : [n > 255 ? 'full' : `opacity of ${pic}`, ras || 'corner opacity', fixed(t[11] >> 3, true), 'nothing'][x - 4];
  const say = (a, b, c, d, op, out) => {
    const f = op & 15, none = 'nothing', end = `${['', ', plus half', ', minus half', ''][f < 8 ? op >> 4 & 3 : 0]}${f < 8 ? TIMES[op >> 6 & 3] : ''}${out ? `. Kept as the ${out}` : ''}`; let x;
    if (f >= 8) x = c === none ? none : `${c} where ${a} is ${f & 1 ? 'the same as' : 'more than'} ${b}`; else x = c === none || a === b ? a : c === 'full' ? b : a === none ? b === none ? none : b === 'full' ? c : `${b} × ${c}` : b === none ? `${a} × the opposite of ${c}` : `${a} to ${b}, by ${c}`;
    const all = x === none ? d : d === none ? (f & 7 && f < 8 ? `minus ${x}` : x) : `${d} ${f === 1 ? '−' : '+'} ${x}`; return all[0].toUpperCase() + all.slice(1) + end;
  };
  return { colour: say(...[t[4] & 15, t[4] >> 4, t[5] & 15, t[5] >> 4].map(rgb), t[6], (t[7] >> 1 & 3) && FROM[t[7] >> 1 & 3]), opacity: say(...[t[8] & 7, t[8] >> 4 & 7, t[9] & 7, t[9] >> 4 & 7].map(al), t[10], (t[11] >> 1 & 3) && ALPHA[t[11] >> 1 & 3]) };
}
WC.looks = { ripples, bent, bends, DIRECT, readLook, writeLook, describeStep, keptWords, readCut, use, mixed, alike, TESTS };
})();
