// Changes to layouts (.brlyt) and animations (.brlan). Everything that isn't being changed is copied over byte for byte.
(() => {
const { view, concat, padTo, ascii, cstr, same } = WC, NEAR = 1e-4;
const u16 = (...x) => { const b = new Uint8Array(2 * x.length), v = view(b); x.forEach((n, i) => v.setUint16(2 * i, n)); return b; }, u32 = (...x) => { const b = new Uint8Array(4 * x.length), v = view(b); x.forEach((n, i) => v.setUint32(4 * i, n)); return b; };
const split = d => { const v = view(d), list = []; let p = v.getUint16(12); const head = d.slice(0, p); while (p + 8 <= d.length) { const z = v.getUint32(p + 4); if (z < 8) break; list.push(d.slice(p, p + z)); p += z; } return { head, list }; };
const join = ({ head, list }) => { const d = concat([head, ...list]), v = view(d); v.setUint32(8, d.length); v.setUint16(14, list.length); return d; };
const tag = s => cstr(s, 0, 4), isPane = s => /^(pan1|pic1|txt1|wnd1|bnd1)$/.test(tag(s));

// ---------- animations ----------
/* The file keeps [frame, value, slope] keys, and makes a corner or a jump out of two keys on one frame.
   A point is what a person sees as one keyframe: value and slope on the way in, and on the way out. */
function points(t) {
  const P = []; for (const [f, v, s = 0] of t.keys) { const q = P[P.length - 1]; if (q && Math.abs(q.f - f) < NEAR) Object.assign(q, { v, s }); else P.push({ f, vi: v, si: s, v, s }); } return P;
}
const setPoints = (t, P) => { t.keys = P.flatMap(({ f, vi, si, v, s }) => !t.hermite ? [[f, v]] : Math.abs(vi - v) < NEAR && Math.abs(si - s) < 1e-7 ? [[f, v, s]] : [[f, vi, si], [f, v, s]]); };
const close = (a, b) => Math.abs(a - b) <= 1e-3 * Math.max(1e-3, Math.abs(a), Math.abs(b));
// How the value gets from one point to the next
function ease(p, q) {
  const d = (q.vi - p.v) / (q.f - p.f); if (Math.abs(q.vi - p.v) < NEAR && Math.abs(p.s) < 1e-7 && Math.abs(q.si) < 1e-7) return Math.abs(q.v - q.vi) < NEAR ? 'still' : 'hold';
  return Math.abs(p.s) < 1e-7 && Math.abs(q.si) < 1e-7 ? 'smooth' : close(p.s, d) && close(q.si, d) ? 'linear' : close(p.s, 2 * d) && Math.abs(q.si) < 1e-7 ? 'out' : close(q.si, 2 * d) && Math.abs(p.s) < 1e-7 ? 'in' : 'custom';
}
function setEase(p, q, how) {
  if (how === 'hold') { q.vi = p.v; p.s = q.si = 0; return; } if (!/^(smooth|linear|in|out)$/.test(how)) return;
  if (Math.abs(q.vi - p.v) < NEAR) q.vi = q.v; const d = (q.vi - p.v) / (q.f - p.f); p.s = { linear: d, out: 2 * d }[how] || 0; q.si = { linear: d, in: 2 * d }[how] || 0;
}
// Nothing plays before the first point or after the last, but files can have leftover slopes there. Clear them before a new point makes them count.
const tidyEnds = P => { P[0].si = P[P.length - 1].s = 0; return P; };
const eases = P => P.slice(1).map((q, i) => ease(P[i], q)), restoreEases = (P, E) => E.forEach((e, i) => { if (P[i + 1] && /^(hold|linear|in|out)$/.test(e)) setEase(P[i], P[i + 1], e); });
// target: which number it moves. Materials can have several pictures, so for those it's 32 times the picture's number, plus which number.
const track = (A, id, kind, target, index = target >> 5) => A.tracks.find(t => t.id === id && t.kind === kind && t.target === (target & 31) && t.index === index);
const sameFrame = f => p => Math.abs(p.f - f) < .5;
function slope(t, x) {
  const K = t.keys; let i = 0; while (i + 1 < K.length && K[i + 1][0] <= x) i++; if (!t.hermite || x < K[0][0] || i + 1 >= K.length) return 0;
  const [f0, v0, s0] = K[i], [f1, v1, s1] = K[i + 1], D = f1 - f0, y = (x - f0) / D; return (v0 - v1) * (6 * y * y - 6 * y) / D + s0 * (3 * y * y - 4 * y + 1) + s1 * (3 * y * y - 2 * y);
}
// Put a point on a track where there is none, without changing how it moves
function addPoint(t, f) { const P = tidyEnds(points(t)); if (P.some(sameFrame(f))) return; const v = WC.sampleTrack(t, f), s = slope(t, f); P.push({ f, vi: v, si: s, v, s }); P.sort((a, b) => a.f - b.f); setPoints(t, P); }
// Loops can have leftover points before their first frame. Pin the value at frame 0, so that a new point doesn't drift in from one of those.
const pinStart = (t, f) => { if (f > 0 && t.keys.length && t.keys[0][0] < 0 && !t.keys.some(k => k[0] >= 0 && k[0] < f)) addPoint(t, 0); };
/* Give a property a value at one frame. was: the value it has there now, or null to only pin it down.
   A property that didn't move yet gets its old value at the start too, so that the change is seen as movement. */
function setValue(A, id, kind, target, f, v, was = null) {
  let t = track(A, id, kind, target); const step = /^RL(VI|TP)$/.test(kind);
  if (!t) { t = { id, kind, index: target >> 5, target: target & 31, curve: step ? 1 : 2, hermite: !step, keys: [step ? [f, v] : [f, v, 0]] }; if (was !== null && f > 0 && Math.abs(was - v) > NEAR) t.keys.unshift(step ? [0, was] : [0, was, 0]); A.tracks.push(t); return; }
  if (t.hermite) pinStart(t, f); const P = tidyEnds(points(t)), E = eases(P); let p = P.find(sameFrame(f));
  if (p) { if (Math.abs(p.vi - p.v) < NEAR) p.vi = v; p.v = v; restoreEases(P, E); } else { const i = P.findIndex(q => q.f > f), lin = i > 0 && E[i - 1] === 'linear'; p = { f, vi: v, si: 0, v, s: 0 }; P.splice(i < 0 ? P.length : i, 0, p); if (lin) { setEase(P[i - 1], p, 'linear'); setEase(p, P[i + 1], 'linear'); } else if (i > 0 && E[i - 1] === 'hold') { setEase(P[i - 1], p, 'hold'); setEase(p, P[i + 1], 'hold'); } }
  setPoints(t, P);
}
// Lay down a run of points, [[frame, value]...], in place of whatever was there between the first and the last
function ramp(A, id, kind, target, list, how = 'smooth') {
  let t = track(A, id, kind, target); if (!t) A.tracks.push(t = { id, kind, index: target >> 5, target: target & 31, curve: 2, hermite: true, keys: [] }); pinStart(t, list[0][0]); const N = list.map(([f, v]) => ({ f, vi: v, si: 0, v, s: 0 })), P = (t.keys.length ? tidyEnds(points(t)) : []).filter(p => p.f < N[0].f - .5 || p.f > N[N.length - 1].f + .5);
  for (let i = 0; i + 1 < N.length; i++) setEase(N[i], N[i + 1], how); setPoints(t, [...P, ...N].sort((a, b) => a.f - b.f));
}
// How steeply the value arrives at a point ('in') or leaves it ('out'), per frame. When both were the same they stay the same, so that a smooth point stays smooth. alone: only this side
function setSlope(t, f, side, s, alone) {
  const P = points(t), i = P.findIndex(sameFrame(f)), p = P[i], a = P[i - 1], b = P[i + 1]; if (!p) return; const bends = (x, y) => x && y && !/^(hold|still)$/.test(ease(x, y)), both = !alone && Math.abs(p.vi - p.v) < NEAR && close(p.si, p.s) && bends(a, p) && bends(p, b); if (both || side === 'in') p.si = s; if (both || side === 'out') p.s = s; setPoints(t, P);
}
// Move or remove the point at a frame. A track with no points left goes away.
function movePoint(t, from, to) { const P = points(t), p = P.find(sameFrame(from)); if (!p) return; const E = eases(P), i = P.indexOf(p); p.f = Math.max(i ? P[i - 1].f + 1 : 0, Math.min(P[i + 1] ? P[i + 1].f - 1 : Infinity, to)); restoreEases(P, E); setPoints(t, P); }
function removePoint(A, t, f) { const P = points(t), i = P.findIndex(sameFrame(f)); if (i < 0) return; P.splice(i, 1); if (P.length) { P[0].vi = P[0].v; P[0].si = P[0].s; const z = P[P.length - 1]; z.v = z.vi; z.s = z.si; setPoints(t, P); } else A.tracks.splice(A.tracks.indexOf(t), 1); }
// The first point at or before a frame starts the segment there
function easeAt(t, f, how) { const P = points(t); let i = P.length - 1; while (i > 0 && P[i].f > f + .5) i--; const p = P[i], q = P[i + 1]; if (!q || p.f > f + .5) return null; if (how) { setEase(p, q, how); setPoints(t, P); } return ease(p, q); }
// Change how long an animation is. When it gets shorter, whatever is cut off is cut off cleanly.
function setLength(A, frames) { if (frames < A.frames) for (const t of A.tracks) { if (t.hermite && t.keys[t.keys.length - 1][0] > frames && t.keys[0][0] < frames) addPoint(t, frames); const k = t.keys.filter(k => k[0] <= frames); t.keys = k.length ? k : [t.keys[0]]; } A.frames = frames; }
const flat = t => t.keys.every(k => Math.abs(k[1] - t.keys[0][1]) < NEAR && !(t.hermite && Math.abs(k[2]) > 1e-7));

function animSection(A) {
  const names = A.files.map(n => ascii(n + '\0')); let at = 4 * names.length; const where = names.map(n => { const o = at; at += n.length; return o; }), files = padTo(concat([u32(...where), ...names]), 4), items = new Map();
  for (const t of A.tracks) { if (!items.has(t.id)) items.set(t.id, new Map()); const kinds = items.get(t.id); if (!kinds.has(t.kind)) kinds.set(t.kind, []); kinds.get(t.kind).push(t); }
  const table = (first, blobs) => { let o = first + 4 * blobs.length; return u32(...blobs.map(b => { const a = o; o += b.length; return a; })); };
  const curve = t => { const b = new Uint8Array(12 + t.keys.length * (t.hermite ? 12 : 8)), v = view(b); b.set([t.index, t.target, t.curve]); v.setUint16(4, t.keys.length); v.setUint32(8, 12); t.keys.forEach(([f, x, s], i) => { const p = 12 + i * (t.hermite ? 12 : 8); v.setFloat32(p, f); if (t.hermite) { v.setFloat32(p + 4, x); v.setFloat32(p + 8, s); } else v.setUint16(p + 4, x); }); return b; };
  const kind = ([k, list]) => { const c = list.map(curve); return concat([ascii(k), Uint8Array.of(list.length, 0, 0, 0), table(8, c), ...c]); };
  const blobs = [...items].map(([id, kinds]) => { const k = [...kinds].map(kind), name = new Uint8Array(20); name.set(ascii(id.slice(2)).subarray(0, 20)); return concat([name, Uint8Array.of(kinds.size, id[0] === 'm' ? 1 : 0, 0, 0), table(24, k), ...k]); });
  const start = 20 + files.length, body = concat([u16(A.frames), Uint8Array.of(A.loop ? 1 : 0, 0), u16(A.files.length, blobs.length), u32(start), files, table(start, blobs), ...blobs]); return concat([ascii('pai1'), u32(body.length + 8), body]);
}
// old: the file being changed, or null to make a new one
function writeAnim(old, A) {
  if (!old) return join({ head: concat([ascii('RLAN'), u16(0xfeff, 8), u32(0), u16(16, 0)]), list: [animSection(A)] });
  const f = split(old), i = f.list.findIndex(s => tag(s) === 'pai1'); if (i < 0) f.list.push(animSection(A)); else f.list[i] = animSection(A); return join(f);
}
/* The intro's file for a channel that only had a loop. It holds everything the loop moves where the loop will pick it up, so nothing jumps.
   And the way back: the loop, plus whatever the intro had left in place. */
const pin = (t, v) => ({ ...t, keys: [t.hermite ? [0, v, 0] : [0, v]] });
function introFor(S, frames) { const tracks = S.loop.tracks.map(t => pin(t, WC.sampleTrack(t, 0))); return writeAnim(null, { frames, loop: false, files: [...S.loop.files], tracks: tracks.length ? tracks : [pin({ id: 'p:' + S.layout.root.name, kind: 'RLPA', index: 0, target: 6, curve: 2, hermite: true }, S.layout.root.srt[6])] }); }
function withoutIntro(S) {
  const A = WC.parseAnim(S.loopFile.data), files = [...A.files], key = t => [t.id, t.kind, t.index, t.target].join(), have = new Set(A.tracks.map(key));
  for (const t of S.start.tracks) if (!have.has(key(t))) { let v = WC.sampleTrack(t, S.startLen); if (t.kind === 'RLTP') { const n = S.start.files[v]; v = files.indexOf(n); if (v < 0) v = files.push(n) - 1; } A.tracks.push(pin(t, v)); }
  return writeAnim(S.loopFile.data, { ...A, files });
}
/* Things that visibly jump when the loop starts over. Moving textures are left out: they wrap around on purpose. */
function jumps(S) {
  if (!S.loops) return []; return S.loop.tracks.filter(t => { if (!/^RL(PA|VC)$/.test(t.kind) || !t.hermite || flat(t)) return false; const a = WC.sampleTrack(t, 0), b = WC.sampleTrack(t, S.loopLen); let d = Math.abs(a - b); if (t.kind === 'RLPA' && t.target >= 3 && t.target <= 5) { d %= 360; d = Math.min(d, 360 - d); } return d > (t.kind === 'RLVC' ? 3 : t.target === 6 || t.target === 7 ? .02 : .75); });
}
const matchEnds = (S, t) => setValue({ tracks: [t] }, t.id, t.kind, t.target, S.loopLen, WC.sampleTrack(t, 0), WC.sampleTrack(t, S.loopLen));

// ---------- layouts ----------
// A pane's place, size, opacity and visibility sit at fixed spots, so only those bytes change. sec: which section it is (parseLayout's n.sec).
function setPane(d, sec, { srt = {}, alpha, visible, corners = {}, origin, flags = {} }) {
  const f = split(d), b = f.list[sec], v = view(b); const at = { pic1: i => 76 + i, wnd1: i => v.getUint32(96) + i, txt1: i => 92 + (i > 7 ? 4 : 0) + i % 4 }[tag(b)]; if (at) for (const [i, x] of Object.entries(corners)) b[at(+i)] = byte(x); for (const [i, x] of Object.entries(srt)) v.setFloat32(36 + 4 * i, x); if (alpha !== undefined) b[10] = Math.max(0, Math.min(255, Math.round(alpha))); if (visible !== undefined) b[8] = b[8] & ~1 | (visible ? 1 : 0); if (origin !== undefined) b[9] = origin; for (const [bit, on] of Object.entries(flags)) b[8] = b[8] & ~bit | (on ? +bit : 0); return join(f);
}
/* A material's colours, by the numbers animations use for them, each red, green, blue and opacity: 0 its base, 4 its dark end, 8 its light end, 12 one more, 16 to 31 four that never move by themselves */
function setMaterial(d, mat, colours) {
  const f = split(d), b = f.list.find(s => tag(s) === 'mat1'), v = view(b), at = v.getUint32(12 + 4 * mat), base = {}; for (const [i, x] of Object.entries(colours)) if (i < 4) base[i] = byte(x); else if (i < 16) v.setInt16(at + 20 + 2 * (i - 4), Math.round(x)); else b[at + 28 + +i] = byte(x);
  return Object.keys(base).length ? withMat(join(f), mat, M => { if (!M.col.length) M.col = [new Uint8Array(4).fill(255)]; Object.assign(M.col[0], base); }) : join(f);
}
const byte = x => Math.max(0, Math.min(255, Math.round(x)));
/* A material is a fixed start, then lists of whatever it uses. The number at 60 counts them.
   maps: which picture, and what happens past its edges. srts: where the picture sits. gens: which corners go with which picture. tev: the mixing steps, 16 bytes each. */
function openMat(b) {
  const fl = view(b).getUint32(60), n = (s, w) => fl >>> s & (1 << w) - 1; let q = 64; const take = (count, size) => Array.from({ length: count }, () => b.slice(q, q += size));
  const M = { head: b.slice(0, 60), other: fl & ~0x0bffffff, maps: take(n(0, 4), 4), srts: take(n(4, 4), 20), gens: take(n(8, 4), 4), chan: take(n(25, 1), 4), col: take(n(27, 1), 4), swap: take(n(12, 1), 4), isrts: take(n(13, 2), 20), inds: take(n(15, 3), 4), tev: take(n(18, 5), 16), test: take(n(23, 1), 4), blend: take(n(24, 1), 4) }; M.tail = b.slice(q); return M;
}
function shutMat(M) {
  const c = [[M.maps, 0], [M.srts, 4], [M.gens, 8], [M.swap, 12], [M.isrts, 13], [M.inds, 15], [M.tev, 18], [M.test, 23], [M.blend, 24], [M.chan, 25], [M.col, 27]].reduce((s, [l, at]) => s | l.length << at, M.other); return concat([M.head, u32(c >>> 0), ...M.maps, ...M.srts, ...M.gens, ...M.chan, ...M.col, ...M.swap, ...M.isrts, ...M.inds, ...M.tev, ...M.test, ...M.blend, M.tail]);
}
const matBlobs = s => { if (!s) return []; const n = view(s).getUint16(8), at = Array.from({ length: n }, (_, i) => view(s).getUint32(12 + 4 * i)), ends = [...at].sort((a, b) => a - b); return at.map(a => s.slice(a, ends[ends.indexOf(a) + 1] ?? s.length)); };
const matList = blobs => { let o = 12 + 4 * blobs.length; return WC.layoutParts.section('mat1', u16(blobs.length, 0), u32(...blobs.map(b => { const a = o; o += b.length; return a; })), ...blobs); };
function withMat(d, mat, fn) { const f = split(d), i = f.list.findIndex(s => tag(s) === 'mat1'), blobs = matBlobs(f.list[i]), M = openMat(blobs[mat]); fn(M, f); blobs[mat] = shutMat(M); f.list[i] = matList(blobs); return join(f); }
const floats = (...x) => { const b = new Uint8Array(4 * x.length); x.forEach((n, i) => view(b).setFloat32(4 * i, n)); return b; }, SQUARE = [0, 0, 1, 0, 0, 1, 1, 1], step = (...x) => Uint8Array.of(...x, 0, 0, 0, 0);
// Where a picture sits inside its layer. values: {32 * picture + number: value}
const setTexture = (d, mat, values) => withMat(d, mat, M => { for (const [i, x] of Object.entries(values)) view(M.srts[i >> 5]).setFloat32(4 * (i & 31), x); });
// Which picture a material shows, by file name
const setMap = (d, mat, map, name) => withMat(d, mat, (M, f) => { const i = useTexture(f, name); M.maps[map][0] = i >> 8; M.maps[map][1] = i; });
// Past the edges: 0 keeps the edge's colour, 1 repeats, 2 repeats mirrored
const setWrap = (d, mat, map, s, t) => withMat(d, mat, M => { M.maps[map][2] = M.maps[map][2] & ~3 | s; M.maps[map][3] = M.maps[map][3] & ~3 | t; });
const setBlend = (d, mat, add) => withMat(d, mat, M => { M.blend = [Uint8Array.of(1, 4, add ? 1 : 5, 3)]; });
/* A second picture on top of the first. Shine: brightens where it's light. Mask: shows the layer only where it's light. Both are how Brawl's logo does it.
   BASE and TINT are what a material without steps does by itself. */
const BASE = step(0, 255, 0, 0, 66, 248, 0, 248, 33, 116, 0, 248), TINT = step(255, 4, 255, 0, 15, 250, 0, 97, 7, 117, 0, 225), SHINE = step(1, 255, 1, 0, 143, 0, 0, 249, 119, 7, 0, 249), MASK = step(1, 255, 1, 0, 255, 15, 0, 249, 7, 116, 0, 249);
function addSecond(d, sec, tex, kind, srt = [0, 0, 0, 1, 1], wrap = [0, 0]) {
  const L = WC.parseLayout(d), n = L.panes.find(p => p.sec === sec), at = {}; d = withMat(d, n.mat, (M, f) => {
    if (M.maps.length !== 1 || M.srts.length !== 1 || M.gens.length !== 1) throw new Error('This layer’s picture is set up in a way that a second one can’t be added to.'); const ti = useTexture(f, tex);
    M.maps.push(Uint8Array.of(ti >> 8, ti, ...wrap)); M.srts.push(floats(...srt)); M.gens.push(Uint8Array.of(1, 5, 33, 0)); const s = kind === 'Mask' ? MASK : SHINE; if (M.tev.length) M.tev.splice(1, 0, s); else M.tev = [BASE, s, TINT]; if (!M.swap.length) M.swap = [new Uint8Array(4).fill(0xe4)];
  });
  return setCorners(d, WC.parseLayout(d).panes.find(p => p.name === n.name).sec, [n.uv[0] || SQUARE, SQUARE]);
}
function removeSecond(d, sec) {
  const n = WC.parseLayout(d).panes.find(p => p.sec === sec); d = withMat(d, n.mat, M => { for (const l of [M.maps, M.srts, M.gens]) l.splice(1, 1); M.tev = M.tev.filter(t => t[2] !== 1); if (M.tev.length && !M.tev.some(t => t[1] === 4)) M.tev.push(TINT); }); return setCorners(d, sec, n.uv.slice(0, 1));
}
// Which part of each picture goes to each corner of the layer: [across, down] for top left, top right, bottom left, bottom right, for each picture
function setCorners(d, sec, sets) { const f = split(d), b = f.list[sec].slice(0, 96), o = concat([b, floats(...sets.flat())]); o[94] = sets.length; view(o).setUint32(4, o.length); f.list[sec] = o; return join(f); }
// The number of a picture in the layout's list of pictures, adding it if it's new
function useTexture(f, tex) {
  const i = f.list.findIndex(s => tag(s) === 'txl1'), s = f.list[i], names = i < 0 ? [] : Array.from({ length: view(s).getUint16(8) }, (_, j) => cstr(s, 12 + view(s).getUint32(12 + 8 * j))); let ti = names.findIndex(t => t.toLowerCase() === tex.toLowerCase()); if (ti >= 0) return ti;
  ti = names.length; const x = nameList('txl1', [...names, tex]); if (i < 0) f.list.splice(1 + f.list.findIndex(s => tag(s) === 'lyt1'), 0, x); else f.list[i] = x; return ti;
}
// A copy of a picture layer, just in front of it, with a material of its own
function duplicate(d, sec) {
  const f = split(d), L = WC.parseLayout(d), n = L.panes.find(p => p.sec === sec), name = freshName(L, n.name), i = f.list.findIndex(s => tag(s) === 'mat1'), blobs = matBlobs(f.list[i]), m = blobs[n.mat].slice(), b = f.list[sec].slice(); m.fill(0, 0, 20); m.set(ascii(name)); blobs.push(m); f.list[i] = matList(blobs);
  b.fill(0, 12, 28); b.set(ascii(name), 12); view(b).setUint16(92, blobs.length - 1); f.list.splice(extent(f.list, sec)[1], 0, b); return { data: join(f), name };
}
const freshName = (L, base) => { const taken = new Set([...L.panes, ...L.mats].map(x => x.name)); let name = base.slice(0, 16); for (let i = 2; taken.has(name); i++) name = base.slice(0, 15 - String(i).length) + '_' + i; return name; };
// A pane's own section and everything inside it: [first, after last]
function extent(list, i) { let e = i + 1; if (list[e] && tag(list[e]) === 'pas1') { let deep = 0; do { deep += { pas1: 1, pae1: -1 }[tag(list[e])] || 0; e++; } while (deep && e < list.length); } return [i, e]; }
// A group that just lost its last pane doesn't need its brackets
const tidy = (list, at) => { if (list[at - 1] && list[at] && tag(list[at - 1]) === 'pas1' && tag(list[at]) === 'pae1') list.splice(at - 1, 2); };
function removePane(d, sec) {
  const f = split(d), [a, z] = extent(f.list, sec), gone = new Set(f.list.slice(a, z).filter(isPane).map(s => cstr(s, 12, 16))); f.list.splice(a, z - a); tidy(f.list, a);
  f.list = f.list.map(s => { if (tag(s) !== 'grp1') return s; const n = view(s).getUint16(24), keep = Array.from({ length: n }, (_, i) => s.slice(28 + 16 * i, 44 + 16 * i)).filter(x => !gone.has(cstr(x, 0, 16))); if (keep.length === n) return s; const o = concat([s.slice(0, 28), ...keep]); view(o).setUint32(4, o.length); view(o).setUint16(24, keep.length); return o; });
  return { data: join(f), names: [...gone] };
}
// Later is in front. by: 1 brings a pane forward past the next one beside it, -1 sends it back. null when it's already there.
function movePane(d, sec, by) {
  const f = split(d), n = WC.parseLayout(d).panes.find(p => p.sec === sec), kids = n?.parent?.kids || [], other = kids[kids.indexOf(n) + by]; if (!other) return null;
  const [lo, hi] = by > 0 ? [sec, other.sec] : [other.sec, sec], [a, b] = extent(f.list, lo), [c, e] = extent(f.list, hi); f.list.splice(a, e - a, ...f.list.slice(c, e), ...f.list.slice(b, c), ...f.list.slice(a, b)); return { data: join(f), sec: by > 0 ? a + (e - b) : a };
}
const OPEN = 'pas1\0\0\0\x08', SHUT = 'pae1\0\0\0\x08';
// Put panes that sit side by side into a new group, where the front one was. The group itself draws nothing.
function groupPanes(d, secs, { x, y, w, h }) { // opacity set on a new group counts for what's in it
  const f = split(d), taken = new Set(WC.parseLayout(d).panes.map(p => p.name)), parts = [...secs].sort((a, b) => a - b).map(s => extent(f.list, s)), inside = parts.flatMap(([a, z]) => f.list.slice(a, z)), last = parts[parts.length - 1]?.[0]; let i = 1; while (taken.has('Group_' + i)) i++; const name = 'Group_' + i;
  const g = WC.layoutParts.section('pan1', WC.layoutParts.pane(0x0304ff00, name, w, h, y)); view(g).setFloat32(36, x); if (!secs.length) { const root = f.list.findIndex(isPane), [, end] = extent(f.list, root); if (end > root + 1) f.list.splice(end - 1, 0, g); else f.list.splice(root + 1, 0, ascii(OPEN), g, ascii(SHUT)); return { data: join(f), name }; } f.list = f.list.flatMap((s, i) => i === last ? [g, ascii(OPEN), ...inside, ascii(SHUT)] : parts.some(([a, z]) => i >= a && i < z) ? [] : [s]); return { data: join(f), name };
}
// Take a group away and leave what was in it. The caller puts the group's own place and size into the panes first.
function ungroup(d, sec) { const f = split(d), [a, z] = extent(f.list, sec); f.list.splice(a, z - a, ...f.list.slice(a + 2, z - 1)); return join(f); }
// Move a pane, with everything in it, to just in front of another, just behind it, or into it. null when that would put it inside itself.
function placePane(d, sec, target, how) {
  const f = split(d), [a, z] = extent(f.list, sec); if (target >= a && target < z) return null; const to = f.list[target], me = f.list.splice(a, z - a); tidy(f.list, a); const [b, e] = extent(f.list, f.list.indexOf(to));
  if (how === 'behind') f.list.splice(b, 0, ...me); else if (how === 'front') f.list.splice(e, 0, ...me); else if (e > b + 1) f.list.splice(e - 1, 0, ...me); else f.list.splice(e, 0, ascii(OPEN), ...me, ascii(SHUT)); return join(f);
}
// The Wii finds panes by name, so the lists of names change too. (The animations' tracks are up to the caller.)
function renamePane(d, sec, name) {
  const f = split(d), old = cstr(f.list[sec], 12, 16), put = (s, at) => { s.fill(0, at, at + 16); s.set(ascii(name).subarray(0, 16), at); }; put(f.list[sec], 12); for (const s of f.list) if (tag(s) === 'grp1') for (let i = 0; i < view(s).getUint16(24); i++) if (cstr(s, 28 + 16 * i, 16) === old) put(s, 28 + 16 * i); return join(f);
}
const nameList = (kind, names) => { const s = names.map(n => ascii(n + '\0')); let at = 8 * names.length; return WC.layoutParts.section(kind, u16(names.length, 0), u32(...s.flatMap(x => { const o = at; at += x.length; return [o, 0]; })), ...s); };
const addMaterial = (s, m) => matList([...matBlobs(s), m]);
// Put a picture in front of everything else, in the middle. Returns the new file and the name the pane got.
function addPicture(d, tex, w, h) {
  const f = split(d), L = WC.parseLayout(d), name = freshName(L, tex.replace(/\.tpl$/i, '').replace(/[^\x21-\x7e]/g, '_') || 'picture');
  const find = t => f.list.findIndex(s => tag(s) === t), put = (t, s, after) => { const i = find(t); if (i >= 0) f.list[i] = s; else f.list.splice(1 + Math.max(...after.map(find)), 0, s); };
  const ti = useTexture(f, tex);
  put('mat1', addMaterial(f.list[find('mat1')], WC.layoutParts.material({ name, i: ti })), ['lyt1', 'txl1', 'fnl1']);
  const root = f.list.findIndex(isPane), pic = WC.layoutParts.picture({ name, w, h, y: 0 }, L.mats.length); if (root < 0) throw new Error('This layout has nothing to put a picture in.');
  const [, end] = extent(f.list, root); if (end > root + 1) f.list.splice(end - 1, 0, pic); else f.list.splice(root + 1, 0, ascii(OPEN), pic, ascii(SHUT)); return { data: join(f), name };
}
WC.edit = { points, setPoints, ease, easeAt, track, addPoint, setValue, ramp, movePoint, removePoint, setSlope, setLength, flat, writeAnim, introFor, withoutIntro, jumps, matchEnds, setPane, setMaterial, setMap, setTexture, setWrap, setBlend, addSecond, removeSecond, setCorners, duplicate, openMat, shutMat, matBlobs, removePane, movePane, groupPanes, ungroup, placePane, renamePane, addPicture, sameFrame };
})();
