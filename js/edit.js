// Changes to layouts (.brlyt) and animations (.brlan). Everything that isn't being changed is copied over byte for byte.
(() => {
const { view, concat, padTo, ascii, cstr, same } = WC, NEAR = 1e-4;
const u16 = (...x) => { const b = new Uint8Array(2 * x.length), v = view(b); x.forEach((n, i) => v.setUint16(2 * i, n)); return b; }, u32 = (...x) => { const b = new Uint8Array(4 * x.length), v = view(b); x.forEach((n, i) => v.setUint32(4 * i, n)); return b; };
const split = d => { const v = view(d), list = []; let p = v.getUint16(12); const head = d.slice(0, p); while (p + 8 <= d.length) { const z = v.getUint32(p + 4); if (z < 8) break; list.push(d.slice(p, p + z)); p += z; } return { head, list }; };
const join = ({ head, list }) => { const d = concat([head, ...list]), v = view(d); v.setUint32(8, d.length); v.setUint16(14, list.length); return d; };
const tag = s => cstr(s, 0, 4), isPane = s => /^(pan1|pic1|txt1|wnd1|bnd1)$/.test(tag(s));

// ---------- animations ----------
/* The file keeps [frame, value, slope] keys, and makes a corner or a jump out of two keys on one frame.
   A point is what a person sees as one keyframe: value and slope on the way in, and on the way out.
   raw: the keys it was read from. As long as only its frame changes, those are what's written again. */
function points(t) {
  const P = []; for (const k of t.keys) { const [f, v, s = 0] = k, q = P[P.length - 1]; if (q && Math.abs(q.f - f) < NEAR) { Object.assign(q, { v, s }); q.raw.push(k); } else P.push({ f, vi: v, si: s, v, s, raw: [k] }); } return P;
}
const asRead = ({ vi, si, v, s, raw }) => { if (!raw) return false; const [, a, b = 0] = raw[0], [, c, d = 0] = raw[raw.length - 1]; return Object.is(a, vi) && Object.is(b, si) && Object.is(c, v) && Object.is(d, s); };
const setPoints = (t, P) => { t.keys = P.flatMap(p => { const { f, vi, si, v, s, raw } = p; const keep = (raw || []).map(([x, ...more]) => [x + (f - raw[0][0]), ...more]); return asRead(p) ? keep : t.hermite && keep.length > 2 ? [[f, vi, si], ...keep.slice(1, -1), [f, v, s]] : !t.hermite ? [[f, v]] : Math.abs(vi - v) < NEAR && Math.abs(si - s) < 1e-7 ? [[f, v, s]] : [[f, vi, si], [f, v, s]]; }); };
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
const FIXED = /^(hold|linear|in|out)$/; // these depend on the distance between two points, so they're worked out again when that changes
const eases = P => P.slice(1).map((q, i) => ease(P[i], q)), restoreEases = (P, E) => E.forEach((e, i) => { if (P[i + 1] && FIXED.test(e) && ease(P[i], P[i + 1]) !== e) setEase(P[i], P[i + 1], e); });
// target: which number it moves. Materials can have several pictures, so for those it's 32 times the picture's number, plus which number.
const track = (A, id, kind, target, index = target >> 5) => A.tracks.find(t => t.id === id && t.kind === kind && t.target === (target & 31) && t.index === index);
const sameFrame = f => p => Math.round(p.f) === Math.round(f); // files can have frames like 46.5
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
// Move the point at a frame
function movePoint(t, from, to) { const P = points(t), p = P.find(sameFrame(from)); if (!p) return; const E = eases(P), i = P.indexOf(p); p.f = Math.max(i ? P[i - 1].f + 1 : 0, Math.min(P[i + 1] ? P[i + 1].f - 1 : Infinity, to)); restoreEases(P, E); setPoints(t, P); }
// ---------- many keyframes at once ----------
/* A picked keyframe is {s: 'start' or 'loop', f: its frame, rounded, id, kind, index, target}: one point on one track. Every function here takes a list of those, and leaves all other points as they are, byte for byte.
   fn gets each track that has any, its points, and which of them are picked. */
const sig = t => [t.id, t.kind, t.index, t.target].join();
function eachPicked(A, list, fn) { const by = new Map(); for (const q of list) { const x = sig(q); if (!by.has(x)) by.set(x, new Set()); by.get(x).add(q.f); } for (const t of [...A.tracks]) { const F = by.get(sig(t)); if (!F) continue; const P = points(t), on = P.map(p => F.has(Math.round(p.f))); if (on.includes(true)) fn(t, P, on); } }
// Two points that weren't beside each other before. how: the easing after the first one until now, was: the one before the second
function mend(a, b, how, was) { if (was === 'hold') { b.vi = b.v; b.si = 0; } if (FIXED.test(how)) setEase(a, b, how); else if (FIXED.test(was)) b.si = 0; }
const newFirst = p => { p.vi = p.v; p.si = p.s; }, newLast = p => { p.s = Math.abs(p.vi - p.v) < NEAR ? p.si : 0; };
// The slope before the first point and after the last one does nothing. When the other side was changed it goes along, so that they stay one key.
const oneKey = P => { const a = P[0], z = P[P.length - 1]; if (!asRead(a) && Math.abs(a.vi - a.v) < NEAR) a.si = a.s; if (!asRead(z) && Math.abs(z.vi - z.v) < NEAR) z.s = z.si; return P; };
/* Easings that depend on more than the two points, or add some. slopeAt: how steeply a curve goes through a point so that it's smooth and never goes past its neighbours. It's flat at the ends, at the top and the bottom, and where the value jumps. */
function slopeAt(P, i) { const a = P[i - 1], p = P[i], b = P[i + 1]; if (!a || !b || Math.abs(p.vi - p.v) > NEAR) return 0; const h = p.f - a.f, k = b.f - p.f, x = (p.vi - a.v) / h, y = (b.vi - p.v) / k; return x * y <= 0 ? 0 : 3 * (h + k) / ((2 * k + h) / x + (k + 2 * h) / y); }
const easeOf = (P, i) => { const e = ease(P[i], P[i + 1]), near = (a, b) => Math.abs(a - b) <= 1e-3 * Math.max(1e-4, Math.abs(a), Math.abs(b)); return e === 'custom' && near(P[i].s, slopeAt(P, i)) && near(P[i + 1].si, slopeAt(P, i + 1)) ? 'auto' : e; };
// The extra points between two: overshoot goes past the value, a little back and then to it. bounce falls to it and jumps up again, each time lower.
function extras(p, q, how, within) {
  const T = q.f - p.f, D = q.vi - p.v, at = x => Math.round(p.f + T * x), fits = L => L.filter((x, i) => x.f >= (i ? L[i - 1].f : p.f) + 1 && x.f <= q.f - 1); if (T < 4 || Math.abs(D) < NEAR) return [];
  if (how === 'overshoot') return fits([[.6, .12], [.82, -.04]].slice(0, T < 10 ? 1 : 2).map(([x, m]) => { const v = within(q.vi + D * m); return { f: at(x), vi: v, si: 0, v, s: 0 }; }));
  return fits([4, 8, 10].slice(0, T < 8 ? 1 : T < 22 ? 2 : 3).map(x => ({ f: at(x / 11), vi: q.vi, si: 0, v: q.vi, s: 0 })));
}
const BOUNCES = [.25, .0625, .015625];
// For colours and opacities, which mean something else, or nothing, past 0 and 255
const withinOf = t => /^RL(MC|VC)$/.test(t.kind) ? v => Math.max(0, Math.min(255, v)) : v => v;
function easeRun(t, P, on, how) {
  const go = on.map((x, i) => x && !!P[i + 1]), moved = (p, q) => Math.abs(q.vi - p.v) < NEAR ? q.v : q.vi; // (a jump at the end becomes a movement again)
  if (how === 'auto') { go.forEach((x, i) => { if (x) P[i + 1].vi = moved(P[i], P[i + 1]); }); const S = P.map((_, i) => slopeAt(P, i)); go.forEach((x, i) => { if (x) { P[i].s = S[i]; P[i + 1].si = S[i + 1]; } }); return; }
  for (let i = go.length; i--;) if (go[i]) { const p = P[i], q = P[i + 1], X = extras(p, { ...q, vi: moved(p, q) }, how, withinOf(t)); if (!X.length) continue; q.vi = moved(p, q); const D = q.vi - p.v, R = [p, ...X, q]; p.s = q.si = 0; if (how === 'bounce') R.slice(1).forEach((b, j) => { const a = R[j], w = b.f - a.f; if (!j) b.si = 2 * D / w; else { const h = 4 * D * BOUNCES[j - 1] / w; a.s = -h; b.si = h; } }); P.splice(i + 1, 0, ...X); }
}
// The easings from each of them to its next point
function easesOf(A, list) { const out = []; eachPicked(A, list, (t, P, on) => { if (t.hermite) on.forEach((x, i) => { if (x && P[i + 1]) out.push(easeOf(P, i)); }); }); return out; }
function easeKeys(A, list, how) { eachPicked(A, list, (t, P, on) => { if (!t.hermite) return; if (/^(auto|overshoot|bounce)$/.test(how)) easeRun(t, P, on, how); else on.forEach((x, i) => { if (x && P[i + 1]) setEase(P[i], P[i + 1], how); }); setPoints(t, oneKey(P)); }); }
function setKeys(A, list, v) { eachPicked(A, list, (t, P, on) => { const E = t.hermite ? eases(P) : []; P.forEach((p, i) => { if (!on[i]) return; if (Math.abs(p.vi - p.v) < NEAR) p.vi = v; p.v = v; }); restoreEases(P, E.map((e, i) => on[i] || on[i + 1] ? e : '')); setPoints(t, P); }); }
// A track with no points left goes away
function removeKeys(A, list) {
  eachPicked(A, list, (t, P, on) => {
    const left = P.map((_, i) => i).filter(i => !on[i]); if (!left.length) { A.tracks.splice(A.tracks.indexOf(t), 1); return; } const E = t.hermite ? eases(P) : [];
    if (t.hermite) { left.forEach((i, j) => { const n = left[j + 1]; if (n > i + 1) mend(P[i], P[n], E[i], E[n - 1]); }); if (on[0]) newFirst(P[left[0]]); if (on[P.length - 1]) newLast(P[left[left.length - 1]]); } setPoints(t, left.map(i => P[i]));
  });
}
const removePoint = (A, t, f) => removeKeys(A, [{ ...t, f: Math.round(f) }]);
/* Copies, with frames counted from the first one. pictures: swapped pictures by name, because each file numbers them its own way. */
function copyKeys(S, list) {
  const by = new Map(); for (const [s, off] of [['start', 0], ['loop', S.startLen]]) if (S[s]) eachPicked(S[s], list.filter(q => q.s === s), (t, P, on) => {
    const x = sig(t), { id, kind, index, target, curve, hermite } = t; if (!by.has(x)) by.set(x, { id, kind, index, target, curve, hermite, points: [] }); const to = by.get(x).points, z = off ? to[to.length - 1] : null; // z: the intro's last one. The loop's first can be on the same moment
    P.forEach(({ f, vi, si, v, s: out }, i) => { if (!on[i]) return; f += off; if (kind === 'RLTP') vi = v = S[s].files[v]; if (z && f - z.f < 1) Object.assign(z, { v, s: out }); else to.push({ f, vi, si, v, s: out }); });
  });
  const items = [...by.values()], all = items.flatMap(t => t.points.map(p => Math.round(p.f))), first = Math.min(...all); for (const t of items) for (const p of t.points) p.f -= first; return { items, length: Math.max(...all) - first };
}
// Put copies down with the first one at a frame. Each track's own points between its first and last copy make way for them.
function pasteKeys(A, items, at) {
  for (const { points: Q, id, kind, index, target, curve, hermite } of items) {
    const named = v => { let i = A.files.findIndex(x => x.toLowerCase() === v.toLowerCase()); return i < 0 ? A.files.push(v) - 1 : i; }, N = Q.map(p => ({ ...p, f: p.f + at, ...(kind === 'RLTP' ? { vi: named(p.v), v: named(p.v) } : {}) })), a = N[0], z = N[N.length - 1]; let t = track(A, id, kind, target, index);
    a.vi = a.v; a.si = z.s = 0; if (!t) A.tracks.push(t = { id, kind, index, target, curve, hermite, keys: [] }); else if (t.hermite) pinStart(t, a.f); const P = points(t), E = t.hermite ? eases(P) : [], i = P.filter(p => Math.round(p.f) < Math.round(a.f)).length, j = P.filter(p => Math.round(p.f) <= Math.round(z.f)).length, b = P[i - 1], c = P[j];
    if (t.hermite) { if (b) { if (i === P.length) b.s = 0; mend(b, a, E[i - 1]); } if (c) { if (!j) { c.vi = c.v; c.si = 0; } mend(z, c, E[j - 1], E[j - 1]); } } const all = [...P.slice(0, i), ...N, ...P.slice(j)]; setPoints(t, t.hermite ? oneKey(all) : all);
  }
}
// Play them backwards: the last one first. Only in one part at a time. Returns where they went, or null when points that aren't picked are in the way.
function reverseKeys(A, list) {
  let lo = Infinity, hi = -Infinity; eachPicked(A, list, (t, P, on) => P.forEach((p, i) => { if (on[i]) { lo = Math.min(lo, p.f); hi = Math.max(hi, p.f); } })); const flip = f => lo + hi - f, jobs = [], out = [];
  eachPicked(A, list, (t, P, on) => {
    const i = on.indexOf(true), j = on.lastIndexOf(true); if (on.slice(i, j + 1).includes(false) || (P[i - 1] && flip(P[j].f) < P[i - 1].f + 1) || (P[j + 1] && flip(P[i].f) > P[j + 1].f - 1)) { jobs.push(null); return; }
    const E = t.hermite ? eases(P) : [], N = []; for (let q = j; q >= i; q--) { const p = P[q], step = !t.hermite || (q > i && E[q - 1] === 'hold'); N.push({ f: flip(p.f), vi: p.v, si: -p.s || 0, v: step ? p.v : p.vi, s: step ? 0 : -p.si || 0 }); }
    for (let q = i; q < j; q++) if (E[q] === 'hold') setEase(N[j - q - 1], N[j - q], 'hold'); const a = N[0], z = N[N.length - 1]; a.vi = a.v; a.si = 0; z.v = P[i].v; z.s = 0; jobs.push(() => { if (t.hermite) { if (P[i - 1]) mend(P[i - 1], a, E[i - 1]); if (P[j + 1]) mend(z, P[j + 1], E[j], E[j]); } setPoints(t, [...P.slice(0, i), ...N, ...P.slice(j + 1)]); for (const p of N) out.push({ ...list[0], id: t.id, kind: t.kind, index: t.index, target: t.target, f: Math.round(p.f) }); });
  }); if (jobs.includes(null)) return null; for (const f of jobs) f(); return out;
}
/* Move them all by the same number of frames, or stretch them. They stop together at the first point that isn't picked, one frame before it, and at the ends of their part.
   All of them can also go across the line between the intro and the loop, when every one lands on the same side. A point right on that line, which most files have, doesn't block the way.
   by: how many frames. end: 'first' or 'last' moves only that end and spreads out the rest. Returns {by: how far it went, list: where they are now, data: the new files, stop: the point in the way, if that's what stopped them}.
   Moves in a row are always worked out from the files before the first of them (trail), so that moving things back gives exactly the bytes from before, also with frames like 30.1 and slopes that were made to fit. */
const trail = new WeakMap(), NONE = {};
function moveKeys(S, list, { by, end }) {
  const L = S.startLen, off = { start: 0, loop: L }, ends = { start: L, loop: S.loopLen }, now = { start: S.startFile?.data, loop: S.loopFile.data }, had = trail.get(now.start || NONE)?.get(now.loop), base = had?.base || { start: S.start, loop: S.loop, data: now }, parts = base.start ? ['start', 'loop'] : ['loop'];
  // every point: where it was (s0, track, i, p), and where it is now: its part, its frame on the whole timeline (x), and how much it was stretched
  const U = parts.flatMap(s0 => base[s0].tracks.flatMap((t, ti) => { const P = points(t); return P.map((p, i) => ({ s0, t, ti, i, p, P, key: [s0, ti, i].join(), s: s0, x: off[s0] + p.f, r: 1, ...had?.at.get([s0, ti, i].join()) })); }));
  // (a hair less than halves, which stretching often lands on, so that going back rounds the same way)
  const homeOf = u => off[u.s0] + u.p.f, at = (u, x = u.x) => u.p.f + (Math.round(x - homeOf(u) - 1e-6) + off[u.s0] - off[u.s]), asked = new Set(list.map(q => [q.s, q.f, sig(q)].join('|'))), idOf = u => [u.s, Math.round(Math.fround(at(u))), sig(u.t)].join('|'), find = (s, t) => { const i = base[s].tracks.findIndex(x => sig(x) === sig(t)); return s + '|' + (i < 0 ? sig(t) : i); }, lineOf = u => u.s === u.s0 ? u.s + '|' + u.ti : find(u.s, u.t);
  for (const u of U) { u.w = at(u); u.line = lineOf(u); } const on = new Set(U.filter(u => asked.has(idOf(u)))), lines = new Map(), sort = () => { lines.clear(); for (const u of U) { if (!lines.has(u.line)) lines.set(u.line, []); lines.get(u.line).push(u); } for (const l of lines.values()) l.sort((a, b) => a.w - b.w); }; sort();
  const where = () => { const m = new Map(); for (const u of on) m.set(u.was, { s: u.s, f: Math.round(Math.fround(u.w)), id: u.t.id, kind: u.t.kind, index: u.t.index, target: u.t.target }); return list.map(q => m.get([q.s, q.f, sig(q)].join('|'))).filter(Boolean); }; for (const u of on) u.was = idOf(u); const stay = { by: 0, list }; if (!on.size || !by) return stay;
  const span = () => { const o = { lo: -Infinity, hi: Infinity, low(v, why) { if (v > this.lo) { this.lo = v; this.loWhy = why; } }, high(v, why) { if (v < this.hi) { this.hi = v; this.hiWhy = why; } } }; return o; }, G = u => off[u.s] + u.w, up = x => Math.ceil(x - 1e-6), down = x => Math.floor(x + 1e-6);
  // how close two points may get, and how far out one may go: a frame apart and inside its part, or as the file had it
  const room = (a, b) => a.P === b.P && b.i === a.i + 1 ? Math.min(1, b.p.f - a.p.f) : 1, low = (u, s) => s === u.s0 ? Math.min(0, u.p.f) : 0, high = (u, s) => s === u.s0 ? Math.max(ends[s], u.p.f) : ends[s];
  const beside = (o, u) => { const l = lines.get(u.line), i = l.indexOf(u), a = l[i - 1], b = l[i + 1]; if (a && !on.has(a)) o.low(Math.min(0, up(a.w + room(a, u) - u.w)), a); if (b && !on.has(b)) o.high(Math.max(0, down(b.w - room(u, b) - u.w)), b); };
  let stop; if (!end) {
    // ways to go: everything stays in its part, or all of it lands in one. Or, on exactly the way back, everything returns to the part it came from. (The intro's end and the loop's start are one moment.)
    const P = [...on], same = f => { const d = f(P[0]); return P.every(u => Math.abs(f(u) - d) < 1e-6) && Math.round(d) === by; }, ways = []; if (base.start) { if (P.some(u => u.s !== u.s0) && same(u => homeOf(u) - u.x)) ways.push({ to: u => u.s0, pre: () => null, only: true }); if (P.every(u => u.pre) && same(u => u.pre.x - u.x)) ways.push({ to: u => u.pre.s, pre: u => u.pre.pre, only: true }); }
    ways.push({ to: u => u.s, pre: u => u.pre }); if (base.start) for (const T of parts) if (P.some(u => u.s !== T)) ways.push({ to: () => T, pre: u => ({ s: u.s, x: u.x, pre: u.pre }) }); let best = null, d = 0, first;
    for (const way of ways) {
      const o = span(); let ok = true; for (const u of on) {
        const T = way.to(u); if (T === u.s) { o.low(Math.min(0, up(low(u, T) - u.w))); o.high(Math.max(0, down(high(u, T) - u.w))); beside(o, u); continue; }
        o.low(up(off[T] + low(u, T) - G(u))); o.high(down(off[T] + high(u, T) - G(u))); const mine = lines.get(u.line), i = mine.indexOf(u), there = lines.get(find(T, u.t)) || [], other = there[0]?.t || base[T].tracks.find(t => sig(t) === sig(u.t)); if (other && other.hermite !== u.t.hermite) ok = false;
        if (T === 'loop' ? mine.slice(i + 1).some(v => !on.has(v) && Math.round(v.w) < L) : mine.slice(0, i).some(v => !on.has(v) && Math.round(v.w) > 0)) ok = false; // something is between it and the line
        for (const v of there) if (on.has(v)) { if (way.to(v) === T && Math.abs(G(v) - G(u)) < 1) ok = false; } else if (T === 'loop' ? Math.round(v.w) <= 0 : Math.round(v.w) < L) o.low(up(off[T] + v.w + room(v, u) - G(u)), v); else o.high(down(off[T] + v.w - room(u, v) - G(u)), v);
      } if (!ok || o.lo > o.hi || (way.only && (o.lo > by || o.hi < by))) continue; first ||= o; const c = Math.max(o.lo, Math.min(o.hi, by)); if (c * by <= 0 || Math.abs(c) > Math.abs(by)) continue; if (Math.abs(c) > Math.abs(d)) { best = way; first = o; d = c; }
    }
    if (d !== by) { const v = by > 0 ? first?.hiWhy : first?.loWhy; stop = v && { id: v.t.id, frame: Math.round(G(v)) }; } if (!d) return { ...stay, stop }; by = d; for (const u of on) { const s = best.to(u), pre = best.pre(u); u.x += d; u.s = s; u.pre = pre; }
  } else {
    const X = [...on].map(u => u.x), lo = Math.min(...X), hi = Math.max(...X), fix = end === 'last' ? lo : hi, tip = end === 'last' ? hi : lo, old = new Map([...on].map(u => [u, u.x])); if (hi - lo < .5) return stay;
    const put = n => { const r = (tip + n - fix) / (tip - fix); for (const u of on) u.w2 = at(u, fix + (old.get(u) - fix) * r); return r; }, fits = n => { if (put(n) <= 0) return false; const w = u => on.has(u) ? u.w2 : u.w; for (const u of on) if (w(u) !== u.w && (w(u) < low(u, u.s) - 1e-6 || w(u) > high(u, u.s) + 1e-6)) return false; for (const l of touched) for (let i = 1; i < l.length; i++) if ((on.has(l[i]) || on.has(l[i - 1])) && w(l[i]) - w(l[i - 1]) < Math.min(room(l[i - 1], l[i]), l[i].w - l[i - 1].w) - 1e-6) return false; return true; }, touched = [...new Set([...on].map(u => lines.get(u.line)))];
    if (!fits(by)) { let good = 0, bad = by; while (Math.abs(bad - good) > 1) { const m = Math.trunc((good + bad) / 2); if (fits(m)) good = m; else bad = m; } by = good; } if (!by) return stay; const r = put(by); for (const u of on) { u.x = fix + (old.get(u) - fix) * r; u.r *= r; }
  }
  for (const u of U) { u.w = at(u); u.line = lineOf(u); } sort(); const gone = u => u.s !== u.s0 || u.w !== u.p.f, moved = U.filter(gone); let data = base.data;
  if (moved.length) {
    const changed = new Set(moved.flatMap(u => [u.line, u.s0 + '|' + u.ti])); data = { ...base.data }; for (const s of parts) {
      const A = { ...base[s], files: [...base[s].files] }, used = usedPictures(A); let any = false; const keysFor = (t, l) => {
        any = true; const Q = l.map(u => { const q = { ...u.p, f: u.w }; if (u.s !== u.s0 && t.kind === 'RLTP') { const name = base[u.s0].files[q.v]; let i = A.files.findIndex(x => x.toLowerCase() === name.toLowerCase()); if (i < 0) i = A.files.push(name) - 1; q.v = q.vi = i; q.raw = null; } return q; }), o = { ...t };
        if (t.hermite) { l.forEach((a, i) => { const b = l[i + 1]; if (!b) return; if (b.P === a.P && b.i === a.i + 1) { const was = b.p.f - a.p.f, is = b.w - a.w; if (Math.abs(was - is) > 1e-9 && (/^(linear|in|out)$/.test(ease(a.p, b.p)) || (a.r !== 1 && Math.abs(a.r - b.r) < 1e-9))) { Q[i].s *= was / is; Q[i + 1].si *= was / is; } } else mend(Q[i], Q[i + 1], a.P[a.i + 1] && ease(a.p, a.P[a.i + 1]), b.P[b.i - 1] && ease(b.P[b.i - 1], b.p)); }); if (l[0].i) newFirst(Q[0]); if (l[l.length - 1].i < l[l.length - 1].P.length - 1) newLast(Q[Q.length - 1]); }
        setPoints(o, t.hermite ? oneKey(Q) : Q); return o; };
      A.tracks = base[s].tracks.flatMap((t, i) => { const id = s + '|' + i; if (!changed.has(id)) return [t]; const l = lines.get(id); if (!l) { any = true; return []; } return [keysFor(t, l)]; }); for (const [id, l] of lines) if (id.startsWith(s + '|') && !base[s].tracks[+id.slice(s.length + 1)]) A.tracks.push(keysFor(l[0].t, l)); if (any) { dropPictures(A, used); data[s] = writeAnim(base.data[s], A); }
    }
    const k = data.start || NONE; if (!trail.has(k)) trail.set(k, new WeakMap()); trail.get(k).set(data.loop, { base, at: new Map(U.filter(u => gone(u) || Math.abs(u.x - homeOf(u)) > 1e-9 || u.r !== 1).map(u => [u.key, { s: u.s, x: u.x, r: u.r, pre: u.pre }])) });
  }
  return { by, list: where(), data, stop };
}
// Pictures that an animation doesn't ask for any more, since a change, leave its list
const usedPictures = A => new Set(A?.tracks.filter(t => t.kind === 'RLTP').flatMap(t => t.keys.map(q => q[1])) || []);
function dropPictures(A, had) { const used = usedPictures(A), gone = i => had.has(i) && !used.has(i); if (![...had].some(gone)) return; const at = A.files.map((_, i) => i).filter(i => !gone(i)); A.files = at.map(i => A.files[i]); for (const t of A.tracks) if (t.kind === 'RLTP') t.keys = t.keys.map(q => [q[0], at.indexOf(q[1]), ...q.slice(2)]); }
// The first point at or before a frame starts the segment there
function easeAt(t, f, how) { const P = points(t); let i = P.length - 1; while (i > 0 && Math.round(P[i].f) > f) i--; const p = P[i], q = P[i + 1]; if (!q || Math.round(p.f) > f) return null; if (how) { setEase(p, q, how); setPoints(t, P); } return ease(p, q); }
// Change how long an animation is. When it gets shorter, whatever is cut off is cut off cleanly.
function setLength(A, frames) { if (frames < A.frames) cutOff(A, frames); A.frames = frames; }
function cutOff(A, frames) { for (const t of A.tracks) { if (t.hermite && t.keys[t.keys.length - 1][0] > frames && t.keys[0][0] < frames) addPoint(t, frames); const k = t.keys.filter(k => k[0] <= frames); t.keys = k.length ? k : [t.keys[0]]; } }
/* Channels with more animations than the one that's shown. Those files are never written, so a change to the layout must not pull anything out from under them.
   uses: do any of them move one of these ('p:' and a layer's name, 'm:' and a material's)? */
const uses = (S, ids) => S.others.flatMap(o => o.anim.tracks).find(t => ids.includes(t.id))?.id.slice(2);
// The name of something they move that isn't the same thing in layout T any more, or that they didn't move before
function clash(S, T) {
  const has = (S, t) => { if (t.id[0] === 'p') return S.layout.panes.some(p => p.name === t.id.slice(2)) || null; const o = S.owner.get(t.id.slice(2)), n = o?.n, m = n && S.layout.mats[o.slot ? n.frames[o.slot - 1].mat : n.mat], list = { RLTS: 'srts', RLTP: 'maps', RLIM: 'isrts' }[t.kind]; return !m || (list && !m[list][t.index]) ? null : { n, slot: o.slot }; };
  return S.others.flatMap(o => o.anim.tracks).find(t => { const a = has(S, t), b = has(T, t); return !a !== !b || (a?.n && !(a.slot === b.slot && (a.n.name === b.n.name || a.n.sec === b.n.sec))); })?.id.slice(2);
}
// Would any of them look different with layout T? Compares every layer's corners, opacity and colours, at up to 60 moments.
function shifts(S, T) {
  const all = (S, V) => { const out = new Map(); WC.placePanes(S.layout, V, false, null, b => {
    const { n, m, x, y, w, h, a } = b, mat = S.layout.mats[n.mat]; if (!/^(pic1|txt1|wnd1)$/.test(n.type) || a <= 0) return; const P = V.get('p:' + n.name) || {}, o = S.owner.get(mat?.name), M = o?.n === n && !o.slot && V.get('m:' + mat.name) || {}, c = (k, l) => l.map((v, i) => (M[k + i] ?? v) / 255);
    out.set(n.name, { at: [[x, y], [x + w, y], [x, y - h]].flatMap(([x, y]) => [m[0] * x + m[1] * y + m[3], m[4] * x + m[5] * y + m[7]]), look: [a, ...n.vtx.map((v, i) => (P['RLVC0.' + i] ?? v) / 255), ...(mat ? [...c('RLMC0.', mat.matCol), ...mat.regs.map((v, i) => (M['RLMC0.' + (i + 4)] ?? v) / 255), ...mat.k.map((v, i) => (M['RLMC0.' + (i + 16)] ?? v) / 255), ...mat.srts.flatMap((s, j) => s.map((v, i) => M[`RLTS${j}.${i}`] ?? v)), ...mat.isrts.flatMap((s, j) => s.map((v, i) => M[`RLIM${j}.${i}`] ?? v))] : [])], pics: mat ? mat.maps.map((q, j) => (M[`RLTP${j}.0`] ?? S.layout.tex[q.tex] ?? '').toLowerCase()).join() : '' });
  }); return out; };
  const off = (a, b, e) => a.length !== b.length || a.some((v, i) => Math.abs(v - b[i]) > e);
  return S.others.some(({ anim: A }) => { const F = [...new Set([0, ...A.tracks.flatMap(t => t.keys.map(k => k[0])), A.frames])].filter(f => f >= 0 && f <= A.frames).sort((a, b) => a - b), at = F.flatMap((f, i) => i ? [(f + F[i - 1]) / 2, f] : [f]), step = Math.max(1, at.length / 60);
    for (let i = 0; i < at.length; i += step) { const V = WC.animValues(A, at[i | 0]), a = all(S, V), b = all(T, V); if (a.size !== b.size) return true; for (const [name, x] of a) { const y = b.get(name); if (!y || off(x.at, y.at, .05) || off(x.look, y.look, .004) || x.pics !== y.pics) return true; } } return false; });
}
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
/* Entrances. arrival: which of a track's points has it where it stays until the end, counted from 0, among those inside the animation. Something that still moves by then has arrived when it first has the value it ends on.
   0: it doesn't move. null: it never settles. */
const insideOf = (t, len) => { const c = { ...t, keys: [...t.keys] }; if (t.hermite) { if (c.keys[0][0] < 0) addPoint(c, 0); if (c.keys[c.keys.length - 1][0] > len && c.keys[0][0] < len) addPoint(c, len); } const P = points(c).filter(p => p.f >= 0 && p.f <= len); return P.length ? P : points(c).slice(-1).map(p => ({ ...p, f: 0 })); };
const lastMove = P => { let i = P.length - 1; while (i > 0 && ease(P[i - 1], P[i]) === 'still') i--; return i; };
function arrival(P, len) { const i = lastMove(P); if (!i || P[i].f < len - .5) return i; const v = P[P.length - 1].v, j = P.findIndex(p => Math.abs(p.v - v) < NEAR); return j > 0 && j < P.length - 1 ? j : null; }
const settles = (t, len) => arrival(insideOf(t, len), len) !== null;
/* Move how layers come in from the loop to the intro, so that they do it once. layers: for each one the ids of its tracks. What else a layer does before it has arrived goes along, like a flash.
   Without an intro it makes one, in which everything else holds still. Otherwise they come in at its end. It gets longer when it's too short, or when they still move in it.
   The loop starts with them in place. Its other tracks stay as they are. Returns {start, loop}: the two files, or null when there's nothing to move. */
function entranceToIntro(S, layers) {
  const len = S.loopLen, bad = new Set(jumps(S)), jobs = []; for (const ids of layers) {
    const T = S.loop.tracks.filter(t => ids.includes(t.id)).map(t => ({ t, P: insideOf(t, len) })), main = T.filter(x => bad.has(x.t)).map(x => ({ ...x, i: arrival(x.P, len) })); if (!main.length || main.some(x => x.i === null)) continue; const end = Math.max(...main.map(x => x.P[x.i].f));
    jobs.push(...main, ...T.filter(x => !bad.has(x.t)).map(x => ({ ...x, i: lastMove(x.P) })).filter(x => x.i && x.P[x.i].f <= end + 1e-6));
  } if (!jobs.length) return null;
  const long = Math.ceil(Math.max(...jobs.map(x => x.P[x.i].f))), old = S.startFile ? S.startFile.data : introFor(S, Math.max(6, long)), src = WC.parseAnim(old), had = usedPictures(src), I = { ...src, files: [...src.files] }, there = t => track(I, t.id, t.kind, t.target, t.index), busyUntil = t => { const q = there(t); if (!q || flat(q)) return 0; const P = insideOf(q, src.frames); return Math.ceil(P[lastMove(P)].f); };
  const off = S.startFile ? Math.max(0, src.frames - long, ...jobs.map(x => busyUntil(x.t))) : 0; if (off + long > I.frames) { cutOff(I, I.frames); I.frames = off + long; }
  const L = { ...S.loop, files: [...S.loop.files], tracks: [...S.loop.tracks] }, hadL = usedPictures(L); for (const { t, P, i } of jobs) {
    const name = v => { if (t.kind !== 'RLTP') return v; const n = S.loop.files[v], j = I.files.findIndex(x => x.toLowerCase() === n.toLowerCase()); return j < 0 ? I.files.push(n) - 1 : j; }, Q = P.slice(0, i + 1).map(p => ({ ...p, f: p.f + off, vi: name(p.vi), v: name(p.v), raw: null })), z = Q[Q.length - 1]; z.s = 0; Q[0].vi = Q[0].v; Q[0].si = 0; if (P[0].f > 0) Q.unshift({ f: off, vi: Q[0].v, si: 0, v: Q[0].v, s: 0 });
    let q = there(t); if (q && !flat(q)) { const B = points(q).filter(p => p.f < off - .5), at = points(q).find(sameFrame(off)), b = B[B.length - 1]; if (at) { Q[0].vi = at.vi; Q[0].si = at.si; } else if (b) { b.s = 0; Q[0].vi = b.v; } setPoints(q, [...B, ...Q]); } else { if (!q) I.tracks.push(q = { ...t }); setPoints(q, Q); }
    const { v } = P[i], stay = { f: 0, vi: v, si: 0, v, s: 0 }, c = { ...t }; setPoints(c, i < P.length - 1 && lastMove(P) > i ? [stay, { ...P[i], vi: v, si: 0, raw: null }, ...P.slice(i + 1)] : [stay]); L.tracks[S.loop.tracks.indexOf(t)] = c;
  } dropPictures(I, had); dropPictures(L, hadL); return { start: writeAnim(old, I), loop: writeAnim(S.loopFile.data, L) };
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
const floats = (...x) => { const b = new Uint8Array(4 * x.length); x.forEach((n, i) => view(b).setFloat32(4 * i, n)); return b; }, SQUARE = [0, 0, 1, 0, 0, 1, 1, 1];
// Where a picture sits inside its layer. values: {32 * picture + number: value}
const setTexture = (d, mat, values) => withMat(d, mat, M => { for (const [i, x] of Object.entries(values)) view(M.srts[i >> 5]).setFloat32(4 * (i & 31), x); });
// How far and which way a ripple bends: across, down, turned, sideways and up and down, counted like the placements
const setRipple = (d, mat, values) => withMat(d, mat, M => { for (const [i, x] of Object.entries(values)) view(M.isrts[i >> 5]).setFloat32(4 * (i & 31), x); });
// Which picture a material shows, by file name
const setMap = (d, mat, map, name) => withMat(d, mat, (M, f) => { const i = useTexture(f, name); M.maps[map][0] = i >> 8; M.maps[map][1] = i; });
// Past the edges: 0 keeps the edge's colour, 1 repeats, 2 repeats mirrored
const setWrap = (d, mat, map, s, t) => withMat(d, mat, M => { M.maps[map][2] = M.maps[map][2] & ~3 | s; M.maps[map][3] = M.maps[map][3] & ~3 | t; });
// How a material goes over what's behind it: [kind, how much of itself, how much of what's behind, which bitwise sum]. true and false: as light, and normally.
const setBlend = (d, mat, how) => withMat(d, mat, M => { M.blend = [Uint8Array.from(Array.isArray(how) ? how : [1, 4, how ? 1 : 5, 3])]; });
// The whole test that hides pixels: two comparisons with an opacity, and how they go together. [first, second, together, first opacity, second opacity]
const setTest = (d, mat, [a, b, op, x, y]) => withMat(d, mat, M => { M.test = [Uint8Array.of(a | b << 4, op, byte(x), byte(y))]; });
// Hide pixels whose opacity, 0 to 255, is below this. 0: hide none.
const setCut = (d, mat, x) => withMat(d, mat, M => { if (x || M.test.length) M.test = [x ? Uint8Array.of(118, 0, x, 0) : Uint8Array.of(119, 0, 0, 0)]; });
// Every layer that uses a material, and as which of its own: 0, or one for each piece of a window's frame
const usersOf = (L, mat) => L.panes.flatMap(n => [n.mat, ...(n.frames || []).map(f => f.mat)].flatMap((m, slot) => m === mat ? [{ n, slot }] : []));
// Give a material the steps that make a look (looks.js). Its colours and pictures stay as they are.
const wear = (M, look) => { M.tev = WC.looks.writeLook(look); if (!M.swap.length) M.swap = [new Uint8Array(4).fill(0xe4)]; }, setLook = (d, mat, look) => withMat(d, mat, M => wear(M, look));
// The same corner coordinates for everyone who uses a material. fn: a picture layer's sets, and what they become
const setAllCorners = (d, mat, fn) => { for (const { n } of usersOf(WC.parseLayout(d), mat)) d = setCorners(d, n.sec, fn(n.uv)); return d; };
// Can this use of a material have more pictures? Each needs corner coordinates, which pictures and the middle of a window have, but the frame of a window doesn't.
const hasCorners = ({ n, slot }) => n.type === 'pic1' || (n.type === 'wnd1' && !slot);
// Room for one more picture on a layer: where its material is, the look it has, and the numbers the new picture gets. role: what it's for, in words
function roomFor(d, sec, role) {
  const L = WC.parseLayout(d), { mat } = L.panes.find(p => p.sec === sec), m = L.mats[mat], look = WC.looks.readLook(m), all = usersOf(L, mat); if (!look?.base || look[role] || m.maps.length > 3 || m.srts.length > 9 || !m.gens.length || m.gens.length > 7 || all.some(u => !hasCorners(u))) throw new Error(`This layer’s pictures are set up in a way that a ${role} can’t be added to.`);
  const sets = Math.max(1, ...all.map(u => u.n.uv.length)); if (sets > 3) throw new Error('This layer has no room for another picture.'); return { mat, m, look, map: m.maps.length, gen: m.gens.length, sets };
}
// The picture itself, with a placement and corner coordinates of its own. fn: whatever else changes in the material
function addUse(d, { mat, sets }, tex, srt, wrap, fn) {
  d = withMat(d, mat, (M, f) => { const ti = useTexture(f, tex); M.maps.push(Uint8Array.of(ti >> 8, ti, ...wrap)); M.gens.push(Uint8Array.of(1, 4 + sets, 30 + 3 * M.srts.length, 0)); M.srts.push(floats(...srt)); fn(M); });
  return setAllCorners(d, mat, uv => [...Array.from({ length: sets }, (_, i) => uv[i] || SQUARE), SQUARE]);
}
// A second picture: 'Shine' brightens where it's light, 'Mask' hides where it's see-through
function addSecond(d, sec, tex, kind, srt = [0, 0, 0, 1, 1], wrap = [0, 0]) {
  const role = kind.toLowerCase(), r = roomFor(d, sec, role), { look, map, gen } = r; look[role] = { ...WC.looks.use(map), gen, ...(role === 'mask' ? { by: 'opacity' } : {}) }; return addUse(d, r, tex, srt, wrap, M => wear(M, look));
}
/* A ripple: a noise picture that bends the main one. Its opacity pushes sideways and its blue up and down, both from half: at strength 1 by up to 128 of the main picture's pixels.
   taken: matrices that some animation moves, which would move the ripple too. Returns {data, mtx}: the matrix it got. */
function addRipple(d, sec, tex, strength, taken = []) {
  const r = roomFor(d, sec, 'ripple'), { m, look, map, gen } = r; if (WC.looks.ripples(m).length) throw new Error('This layer has a ripple already.'); const mtx = [0, 1, 2].find(i => !taken.includes(i)) ?? 0, stage = m.inds.length < 4 ? m.inds.length : 0; look.base.ind = [stage, 7 | mtx + 1 << 3, 0, 0];
  return { mtx, data: addUse(d, r, tex, [0, 0, 0, 1, 1], [1, 1], M => { while (M.isrts.length <= mtx) M.isrts.push(floats(0, 0, 0, 1, 1)); M.isrts[mtx] = floats(0, 0, 0, strength, strength); M.inds[stage] = Uint8Array.of(gen, map, 0, 0); wear(M, look); }) };
}
/* Take away what a material's steps don't ask for any more, out of these: a picture, coordinates, a bending stage and its matrix. What comes after each of them moves up.
   Returns {data, map, srt, mtx}: which picture, placement and matrix are gone, or -1. Their tracks must go too, and those of the later ones move up (dropTracks). */
function sweep(d, mat, all, fn) {
  const gone = { map: -1, srt: -1, mtx: -1 }; let set = -1; const data = withMat(d, mat, M => {
    const { map = -1, gen = -1, stage = -1, mtx = -1, pictures = [] } = fn(M), way = t => t[13] >> 3 & 15, asks = t => WC.looks.bends(t.subarray(12)) || t[1] === 7 || t[1] === 8, dropStage = i => { M.inds.splice(i, 1); for (const t of M.tev) if (t[12] > i) t[12]--; };
    if (stage >= 0 && !M.tev.some(t => asks(t) && t[12] === stage)) dropStage(stage);
    if (mtx >= 0 && mtx < M.isrts.length && !M.tev.some(t => way(t) < 12 && (way(t) & 3) - 1 === mtx)) { M.isrts.splice(mtx, 1); gone.mtx = mtx; for (const t of M.tev) if (way(t) < 12 && (way(t) & 3) - 1 > mtx) t[13] -= 8; }
    for (let i = M.inds.length; i--;) if (M.inds[i][1] === map && !M.tev.some(t => asks(t) && t[12] === i)) dropStage(i);
    if (map >= 0 && !pictures.includes(map) && !M.inds.some(i => i[1] === map)) { gone.map = map; M.maps.splice(map, 1); for (const t of M.tev) { const x = t[2] | (t[3] & 1) << 8; if (x === map) t[0] = t[2] = 255; else if (x > map && x < 255) t[2]--; } for (const i of M.inds) if (i[1] > map) i[1]--; }
    if (gen < 0 || gen >= M.gens.length || M.tev.some(t => t[0] === gen) || M.inds.some(i => i[0] === gen)) return; const [, src, at] = M.gens.splice(gen, 1)[0]; for (const x of [...M.tev, ...M.inds]) if (x[0] > gen && x[0] < 255) x[0]--;
    const srt = (at - 30) / 3; if (Number.isInteger(srt) && srt >= 0 && srt < M.srts.length && !M.gens.some(g => g[2] === at)) { M.srts.splice(srt, 1); gone.srt = srt; for (const g of M.gens) if (g[2] > at && g[2] < 60) g[2] -= 3; }
    if (src >= 4 && src < 12 && !M.gens.some(g => g[1] === src) && all.every(u => hasCorners(u) && u.n.uv.length > src - 4)) { set = src - 4; for (const g of M.gens) if (g[1] > src && g[1] < 12) g[1]--; }
  }); return { data: set < 0 ? data : setAllCorners(data, mat, uv => uv.filter((_, i) => i !== set)), ...gone };
}
const ROLES = ['base', 'shine', 'mask'], picturesIn = look => ROLES.flatMap(r => look[r] ? [look[r].map] : []);
// Take one of a layer's other pictures away, with the look it makes, unless something else uses it too
function dropPicture(d, sec, map) {
  const L = WC.parseLayout(d), { mat } = L.panes.find(p => p.sec === sec), look = WC.looks.readLook(L.mats[mat]), role = ['shine', 'mask'].find(r => look?.[r]?.map === map); if (!look || look.base?.map === map) throw new Error('This picture can’t be taken away.');
  return sweep(d, mat, usersOf(L, mat), M => { let gen = map; if (role) { gen = look[role].gen; look[role] = null; if (role === 'mask') { delete look.kept.early; delete look.kept.by; } wear(M, look); } return { map, gen, pictures: picturesIn(look) }; });
}
// Take a ripple away, by its number in WC.looks.ripples. Its noise picture goes too, unless it's also drawn.
function dropRipple(d, sec, i = 0) {
  const L = WC.parseLayout(d), { mat } = L.panes.find(p => p.sec === sec), look = WC.looks.readLook(L.mats[mat]), r = WC.looks.ripples(L.mats[mat])[i]; if (!look || !r) throw new Error('This ripple can’t be taken away.');
  return sweep(d, mat, usersOf(L, mat), M => { for (const x of WC.looks.bent(look, r)) look[x].ind = [...WC.looks.DIRECT]; wear(M, look); return { ...r, pictures: picturesIn(look) }; });
}
/* A material's steps and what they use, one by one. A material without steps is mixed by the library's own, which depend on how many pictures it has, so those are written into it before anything else changes.
   LIMITS: what the chip and the library have room for. */
const LIMITS = { steps: 16, maps: 8, gens: 8, srts: 10, inds: 4, isrts: 3 }, NEW_STEP = [255, 255, 255, 0, 255, 15, 0, 249, 119, 7, 0, 249, 0, 0, 0, 0], SWAPS = [0xe4, 0xc0, 0xd5, 0xea]; // (a new step keeps the result as it is. SWAPS: the order of the channels when the file has none)
const matOf = (d, mat) => WC.parseLayout(d).mats[mat];
// fn gets the steps, as a list to change, and the rest of the material
function setSteps(d, mat, fn) {
  const m = matOf(d, mat); return withMat(d, mat, (M, f) => { if (!M.tev.length) M.tev = WC.mixSteps(m).map(t => Uint8Array.from(t)); fn(M.tev, M, f); if (!M.tev.length) throw new Error('A material needs at least one step. Without any, the Wii mixes its pictures in a way of its own.'); if (M.tev.length > LIMITS.steps) throw new Error(`The Wii mixes at most ${LIMITS.steps} steps.`); });
}
const full = (list, most, what) => { if (list.length >= most) throw new Error(`This material has ${most} ${what} already, and that’s all the Wii has room for.`); };
// One of the four orders that a step can put the red, green, blue and opacity of a colour in. to: which one is filled, from: with what
const setSwap = (d, mat, i, to, from) => setSteps(d, mat, (_, M) => { if (!M.swap.length) M.swap = [Uint8Array.from(SWAPS)]; M.swap[0][i] = M.swap[0][i] & ~(3 << 2 * to) | from << 2 * to; });
const pushMap = (d, mat, name) => setSteps(d, mat, (_, M, f) => { full(M.maps, LIMITS.maps, 'pictures'); const i = useTexture(f, name); M.maps.push(Uint8Array.of(i >> 8, i, 0, 0)); });
// Where coordinates come from: the layer's corners (0 to 7, a set each), 'spot' or 'colour' (render.js). mtx: which placement, 'new' for one of their own, or -1 for none
const SOURCE = from => from === 'spot' ? [1, 0] : from === 'colour' ? [10, 19] : [1, 4 + from];
function place(M, mtx, srt) { if (mtx === 'new') { full(M.srts, LIMITS.srts, 'placements'); M.srts.push(floats(...srt)); mtx = M.srts.length - 1; } return mtx < 0 ? 60 : 30 + 3 * mtx; }
const cornered = (d, mat) => { const all = usersOf(WC.parseLayout(d), mat); return all.every(hasCorners) && all.some(u => !u.n.uv.length) ? setAllCorners(d, mat, uv => uv.length ? uv : [SQUARE]) : d; };
const pushGen = (d, mat) => cornered(setSteps(d, mat, (_, M) => { full(M.gens, LIMITS.gens, 'sets of coordinates'); M.gens.push(Uint8Array.of(1, 4, place(M, M.srts.length < LIMITS.srts ? 'new' : -1, [0, 0, 0, 1, 1]), 0)); }), mat);
// size: the layer's, and where its middle is. A placement of their own then fits the picture into the layer once
function setGen(d, mat, i, { from, mtx }, size) {
  const m = matOf(d, mat), g = m.gens[i], old = WC.sourceOf(g), own = (g.mtx - 30) / 3, alone = Number.isInteger(own) && own >= 0 && own < m.srts.length && !m.gens.some((x, j) => j !== i && x.mtx === g.mtx), fit = from => from === 'spot' && size ? [-size.x / size.w - .5 + .5 / size.w, -size.y / size.h - .5 + .5 / size.h, 0, 1 / size.w, 1 / size.h] : [0, 0, 0, 1, 1];
  d = setSteps(d, mat, (_, M) => { const G = M.gens[i]; if (from !== undefined) { [G[0], G[1]] = SOURCE(from); if (from === 'colour') G[2] = 60; else if (old === 'colour') G[2] = place(M, M.srts.length < LIMITS.srts ? 'new' : -1, fit(from)); else if (alone && (old === 'spot') !== (from === 'spot')) M.srts[own] = floats(...fit(from)); } if (mtx !== undefined) G[2] = place(M, mtx, fit(old)); }); return cornered(d, mat);
}
// The noise a step can be bent by: a picture, its coordinates, and how many times smaller those count (0: as they are, 1: half, up to 8)
const pushNoise = (d, mat) => setSteps(d, mat, (_, M) => { full(M.inds, LIMITS.inds, 'noises'); if (!M.maps.length || !M.gens.length) throw new Error('A noise reads a picture with a set of coordinates. Add those first.'); M.inds.push(Uint8Array.of(M.gens.length - 1, M.maps.length - 1, 0, 0)); }), setNoise = (d, mat, i, j, v) => setSteps(d, mat, (_, M) => { M.inds[i][j] = v; });
const pushMatrix = (d, mat) => setSteps(d, mat, (_, M) => { full(M.isrts, LIMITS.isrts, 'matrices'); M.isrts.push(floats(0, 0, 0, .05, .05)); });
const PIECE = { maps: 'map', gens: 'gen', inds: 'stage', isrts: 'mtx' }, bendsBy = t => WC.looks.bends(t.slice(12)) || t[1] === 7 || t[1] === 8;
// What still uses a picture, set of coordinates, noise or matrix, in words, or '' when nothing does
function usedBy(m, kind, i) {
  const by = { maps: t => (t[2] | (t[3] & 1) << 8) === i, gens: t => t[0] === i, inds: t => bendsBy(t) && t[12] === i, isrts: t => (t[13] >> 3 & 15) < 12 && (t[13] >> 3 & 3) - 1 === i }[kind], S = WC.mixSteps(m).flatMap((t, j) => by(t) ? [j + 1] : []), N = kind === 'maps' || kind === 'gens' ? m.inds.flatMap((x, j) => x[PIECE[kind]] === i ? [`noise ${j + 1}`] : []) : [];
  return [...(S.length ? [`step${S.length > 1 ? 's' : ''} ${S.join(', ')}`] : []), ...N].join(' and ');
}
// Take one of those away. Returns the same as sweep(), for dropTracks
function dropPiece(d, mat, kind, i) {
  const by = usedBy(matOf(d, mat), kind, i); if (by) throw new Error(`It’s still used by ${by}.`); d = setSteps(d, mat, () => {}); return sweep(d, mat, usersOf(WC.parseLayout(d), mat), () => ({ [PIECE[kind]]: i }));
}
// Which list each kind of track about pictures counts in
const goneFrom = (t, gone) => ({ RLTP: gone.map, RLTS: gone.srt, RLIM: gone.mtx })[t.kind] ?? -1;
// The same for an animation: what moved the picture goes, and the rest keeps moving the picture it did. Says whether anything changed.
function dropTracks(A, id, gone) { let any = false; A.tracks = A.tracks.flatMap(t => { const i = t.id === id ? goneFrom(t, gone) : -1; if (i < 0 || t.index < i) return [t]; any = true; return t.index === i ? [] : [{ ...t, index: t.index - 1 }]; }); return any; }
// A material of its own for a layer that shares one. Returns the new file and the material's name.
function ownMaterial(d, sec, slot = 0) {
  const f = split(d), L = WC.parseLayout(d), n = L.panes.find(p => p.sec === sec), i = f.list.findIndex(s => tag(s) === 'mat1'), blobs = matBlobs(f.list[i]), m = blobs[slot ? n.frames[slot - 1].mat : n.mat].slice(), taken = new Set(L.mats.map(x => x.name)), name = taken.has(n.name) ? freshName(L, n.name) : n.name; m.fill(0, 0, 20); m.set(ascii(name)); blobs.push(m); f.list[i] = matList(blobs);
  const b = f.list[sec].slice(); view(b).setUint16({ pic1: 92, txt1: 80, wnd1: slot ? view(b).getUint32(view(b).getUint32(100) + 4 * (slot - 1)) : view(b).getUint32(96) + 16 }[n.type], blobs.length - 1); f.list[sec] = b; return { data: join(f), name };
}
// Which part of each picture goes to each corner of the layer: [across, down] for top left, top right, bottom left, bottom right, for each picture
function setCorners(d, sec, sets) { const f = split(d); if (tag(f.list[sec]) === 'wnd1') return setWindow(d, sec, w => { w.uv = sets; }); const b = f.list[sec].slice(0, 96), o = concat([b, floats(...sets.flat())]); o[94] = sets.length; view(o).setUint32(4, o.length); f.list[sec] = o; return join(f); }
/* A window's section, made anew: how far its middle reaches into the frame (left, right, top, bottom), the middle's colours, material and corner coordinates, and for each piece of the frame its material and how its picture is turned. */
function windowOf(head, { inflate, vtx, mat, uv, frames }) {
  const mid = 104, table = mid + 20 + 32 * uv.length, at = table + 4 * frames.length, count = new Uint8Array(12), v = view(count); count[0] = frames.length; v.setUint32(4, mid); v.setUint32(8, table);
  return WC.layoutParts.section('wnd1', head.slice(8, 76), floats(...inflate), count, Uint8Array.from(vtx, byte), u16(mat), Uint8Array.of(uv.length, 0), floats(...uv.flat()), u32(...frames.map((_, i) => at + 4 * i)), ...frames.map(f => concat([u16(f.mat), Uint8Array.of(f.flip, 0)])));
}
// Change a window. fn gets what windowOf takes, and changes it
function setWindow(d, sec, fn) { const f = split(d), n = WC.parseLayout(d).panes.find(p => p.sec === sec), w = { inflate: [...n.inflate], vtx: [...n.vtx], mat: n.mat, uv: n.uv, frames: n.frames.map(x => ({ ...x })) }; fn(w, f); f.list[sec] = windowOf(f.list[sec], w); return join(f); }
/* How many pictures a window's frame has: 0, 1, 4 or 8. From one to four nothing looks different: the same picture is mirrored for each corner, with a material of its own. From four to eight each corner's picture gets smaller, so the sides need their own (sides: names of pictures, for left, right, top and bottom). tex: the picture for a frame that had none. */
function setFrames(d, sec, count, { tex, sides } = {}) {
  const L = WC.parseLayout(d), n = L.panes.find(p => p.sec === sec), taken = new Set([...L.panes, ...L.mats].map(x => x.name)), end = ['LT', 'RT', 'LB', 'RB', 'L', 'R', 'T', 'B']; return setWindow(d, sec, (w, f) => {
    const i = f.list.findIndex(s => tag(s) === 'mat1'), blobs = matBlobs(f.list[i]), had = w.frames.length, add = (from, q, picture) => { const name = unused(taken, n.name.slice(0, 13) + end[q]); taken.add(name); const M = from === undefined ? null : openMat(blobs[from].slice()), m = M && M.maps.length ? shutMat(M) : WC.layoutParts.material({ name, i: 0 }); m.fill(0, 0, 20); m.set(ascii(name)); if (picture !== undefined) view(m).setUint16(64, picture); return blobs.push(m) - 1; };
    if (count < had) w.frames.length = count; else for (let q = had; q < count; q++) { const from = w.frames[q > 3 ? [2, 1, 0, 3][q - 4] : 0], pic = q > 3 ? sides?.[q - 4] : from ? undefined : tex; w.frames.push({ mat: add(from?.mat, q, pic === undefined ? undefined : useTexture(f, pic)), flip: q > 3 || had !== 1 ? 0 : [0, 1, 2, 4][q] }); if (had === 1 && !q) w.frames[0].flip = 0; }
    if (had === 1 && count > 1) w.frames[0].flip = 0; if (blobs.length > L.mats.length) f.list[f.list.findIndex(s => tag(s) === 'mat1')] = matList(blobs);
  });
}
// The picture of one piece of the frame. A piece whose material has none, which the Wii doesn't draw, gets a plain material with this one.
const setFramePicture = (d, mat, name) => { if (WC.parseLayout(d).mats[mat].maps.length) return setMap(d, mat, 0, name); const f = split(d), ti = useTexture(f, name), i = f.list.findIndex(s => tag(s) === 'mat1'), blobs = matBlobs(f.list[i]), old = blobs[mat], m = WC.layoutParts.material({ name: 'x', i: ti }); m.set(old.subarray(0, 60)); blobs[mat] = m; f.list[i] = matList(blobs); return join(f); };
const addWindow = (d, { w, h, tex, colour }) => addPane(d, 'window', (f, add, mat, name) => {
  const tint = m => { colour.forEach((x, i) => view(m).setInt16(28 + 2 * i, x)); return m; }, taken = new Set(WC.parseLayout(join(f)).mats.map(m => m.name)); add(tint(plainMaterial(name))); add(tint(WC.layoutParts.material({ name: unused(taken, name.slice(0, 13) + 'LT'), i: useTexture(f, tex) })));
  return windowOf(concat([new Uint8Array(8), WC.layoutParts.pane(0x0104ff00, name, w, h)]), { inflate: [0, 0, 0, 0], vtx: new Array(16).fill(255), mat, uv: [], frames: [{ mat: mat + 1, flip: 0 }] });
});
// The number of a picture in the layout's list of pictures, adding it if it's new. The same for its list of fonts.
const useTexture = (f, tex) => useName(f, 'txl1', ['lyt1'], tex), useFont = (f, name) => useName(f, 'fnl1', ['lyt1', 'txl1'], name);
function useName(f, kind, after, tex) {
  const i = f.list.findIndex(s => tag(s) === kind), s = f.list[i], names = i < 0 ? [] : Array.from({ length: view(s).getUint16(8) }, (_, j) => cstr(s, 12 + view(s).getUint32(12 + 8 * j))); let ti = names.findIndex(t => t.toLowerCase() === tex.toLowerCase()); if (ti >= 0) return ti;
  ti = names.length; const x = nameList(kind, [...names, tex]); if (i < 0) f.list.splice(1 + Math.max(...after.map(t => f.list.findIndex(s => tag(s) === t))), 0, x); else f.list[i] = x; return ti;
}
/* A copy of a layer and everything in it, just in front of it. Each gets a name and materials of its own, and is in the same lists of names (languages) as the one it was copied from. Layers that shared a material with each other still do.
   Returns {data, name, panes, mats}: panes and mats go from an old name to the new one, for the animations' tracks. */
function duplicate(d, sec) {
  const f = split(d), L = WC.parseLayout(d), [a, z] = extent(f.list, sec), i = f.list.findIndex(s => tag(s) === 'mat1'), blobs = matBlobs(f.list[i]), taken = new Set([...L.panes, ...L.mats].map(x => x.name)), panes = new Map(), mats = new Map(), at = new Map(), fresh = base => { const name = unused(taken, base); taken.add(name); return name; };
  const put = (s, p, len, name) => { s.fill(0, p, p + len); s.set(ascii(name), p); }, copy = (b, p, name) => { const v = view(b), old = v.getUint16(p); if (!L.mats[old]) return; if (!at.has(old)) { const m = blobs[old].slice(), to = name || fresh(L.mats[old].name); put(m, 0, 20, to); at.set(old, blobs.push(m) - 1); mats.set(L.mats[old].name, to); } v.setUint16(p, at.get(old)); };
  const made = f.list.slice(a, z).map((s, j) => {
    const n = isPane(s) && L.panes.find(p => p.sec === a + j); if (!n) return s; const b = s.slice(), v = view(b), name = fresh(n.name); put(b, 12, 16, name); panes.set(n.name, name); if (n.type === 'pic1') copy(b, 92, name); else if (n.type === 'txt1') copy(b, 80, name);
    else if (n.type === 'wnd1') { copy(b, v.getUint32(96) + 16, name); for (let q = 0; q < b[92]; q++) copy(b, v.getUint32(v.getUint32(100) + 4 * q)); } return b;
  }); if (blobs.length > L.mats.length) f.list[i] = matList(blobs); f.list.splice(z, 0, ...made); f.list = f.list.map(s => tag(s) === 'grp1' ? inList(s, N => N.flatMap(x => panes.has(x) ? [x, panes.get(x)] : [x])) : s); return { data: join(f), name: panes.get(L.panes.find(p => p.sec === sec).name), panes, mats };
}
const unused = (taken, base) => { let name = base.slice(0, 16); for (let i = 2; taken.has(name); i++) name = base.slice(0, 15 - String(i).length) + '_' + i; return name; }, freshName = (L, base) => unused(new Set([...L.panes, ...L.mats].map(x => x.name)), base);
// Change which layers a list of names has. fn gets the names and gives the new ones. A list that stays the same keeps its bytes.
function inList(s, fn) {
  const n = view(s).getUint16(24), old = Array.from({ length: n }, (_, i) => cstr(s, 28 + 16 * i, 16)), now = fn(old); if (now.length === n && now.every((x, i) => x === old[i])) return s;
  const o = concat([s.slice(0, 28), ...now.map(x => { const i = old.indexOf(x), b = new Uint8Array(16); if (i >= 0) return s.slice(28 + 16 * i, 44 + 16 * i); b.set(ascii(x).subarray(0, 16)); return b; })]); view(o).setUint32(4, o.length); view(o).setUint16(24, now.length); return o;
}
/* Show a layer in these languages only, by their numbers (WC.LANG_GROUPS). The lists are the layout's own. A layer in none of them shows in every language. */
function setLanguages(d, name, langs) {
  const f = split(d), done = new Set(); f.list = f.list.map(s => { const l = tag(s) === 'grp1' ? WC.LANG_GROUPS[cstr(s, 8, 16)] : undefined; if (l === undefined) return s; const on = langs.includes(l) && !done.has(l); done.add(l); return inList(s, N => on ? N.includes(name) ? N : [...N, name] : N.filter(x => x !== name)); }); return join(f);
}
// A pane's own section and everything inside it: [first, after last]
function extent(list, i) { let e = i + 1; if (list[e] && tag(list[e]) === 'pas1') { let deep = 0; do { deep += { pas1: 1, pae1: -1 }[tag(list[e])] || 0; e++; } while (deep && e < list.length); } return [i, e]; }
// A group that just lost its last pane doesn't need its brackets
const tidy = (list, at) => { if (list[at - 1] && list[at] && tag(list[at - 1]) === 'pas1' && tag(list[at]) === 'pae1') list.splice(at - 1, 2); };
function removePane(d, sec) {
  const f = split(d), [a, z] = extent(f.list, sec), gone = new Set(f.list.slice(a, z).filter(isPane).map(s => cstr(s, 12, 16))); f.list.splice(a, z - a); tidy(f.list, a);
  f.list = f.list.map(s => tag(s) === 'grp1' ? inList(s, N => N.filter(x => !gone.has(x))) : s);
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
// Put a layer in front of everything else. make(f, mat, name) gives its section, and may add to the lists of pictures and fonts (f). mat is the number its material will have. Returns the new file and the name the layer got.
function addPane(d, base, make) {
  const f = split(d), L = WC.parseLayout(d), name = freshName(L, base.replace(/[^\x21-\x7e]/g, '_') || 'layer'), find = t => f.list.findIndex(s => tag(s) === t), add = m => { const i = find('mat1'); if (i >= 0) f.list[i] = addMaterial(f.list[i], m); else f.list.splice(1 + Math.max(...['lyt1', 'txl1', 'fnl1'].map(find)), 0, addMaterial(null, m)); };
  const pane = make(f, add, L.mats.length, name), root = f.list.findIndex(isPane); if (root < 0) throw new Error('This layout has nothing to put a layer in.');
  const [, end] = extent(f.list, root); if (end > root + 1) f.list.splice(end - 1, 0, pane); else f.list.splice(root + 1, 0, ascii(OPEN), pane, ascii(SHUT)); return { data: join(f), name };
}
const addPicture = (d, tex, w, h) => addPane(d, tex.replace(/\.tpl$/i, ''), (f, add, mat, name) => { add(WC.layoutParts.material({ name, i: useTexture(f, tex) })); return WC.layoutParts.picture({ name, w, h, y: 0 }, mat); });
// A material without pictures. Its dark and light end are both white, one see-through, so that the layer's own colours show as they are
const plainMaterial = name => { const b = new Uint8Array(64), v = view(b); b.set(ascii(name).subarray(0, 20)); [255, 255, 255, 0, 255, 255, 255, 255, 255, 255, 255, 255].forEach((x, i) => v.setInt16(20 + 2 * i, x)); b.fill(255, 44, 60); return b; };
/* Text. Its section ends with the words, 2 bytes a letter, with a zero after them. Two numbers before that say how much room the Wii sets aside for them and how much is filled.
   Change any of {text, font: file name, size: [w, h], space: [between letters, between lines], origin: one of nine places}. */
const wordsOf = s => { const t = s.replace(/\r\n?/g, '\n') + '\0', b = new Uint8Array(2 * t.length), v = view(b); for (let i = 0; i < t.length; i++) v.setUint16(2 * i, t.charCodeAt(i)); return b; };
function setText(d, sec, { text, font, size, space, origin }) {
  const f = split(d), { name } = WC.parseLayout(d).panes.find(p => p.sec === sec), at = font === undefined ? 0 : useFont(f, font), i = f.list.findIndex(s => tag(s) === 'txt1' && cstr(s, 12, 16) === name); let b = f.list[i].slice(), v = view(b); if (font !== undefined) v.setUint16(82, at); if (origin !== undefined) b[84] = origin;
  if (size) size.forEach((x, i) => v.setFloat32(100 + 4 * i, x)); if (space) space.forEach((x, i) => v.setFloat32(108 + 4 * i, x));
  if (text !== undefined) { const w = wordsOf(text), room = v.getUint16(76), tight = room === v.getUint16(78), to = v.getUint32(88); if (w.length > 65534) throw new Error('That’s too much text for one layer.'); b = padTo(concat([b.slice(0, to), w]), 4); v = view(b); v.setUint32(4, b.length); v.setUint16(76, tight ? w.length : Math.max(room, w.length)); v.setUint16(78, w.length); }
  f.list[i] = b; return join(f);
}
const addText = (d, { text, font, size, w, h, colour = [0, 0, 0] }) => addPane(d, 'text', (f, add, mat, name) => {
  add(plainMaterial(name)); const words = wordsOf(text), head = new Uint8Array(32), v = view(head); v.setUint16(0, words.length); v.setUint16(2, words.length); v.setUint16(4, mat); v.setUint16(6, useFont(f, font)); head[8] = 4; v.setUint32(12, 116); head.set([...colour, 255, ...colour, 255], 16); v.setFloat32(24, size[0]); v.setFloat32(28, size[1]); return WC.layoutParts.section('txt1', WC.layoutParts.pane(0x0104ff00, name, w, h), head, new Uint8Array(8), words);
});
WC.edit = { points, setPoints, ease, easeAt, track, addPoint, setValue, ramp, movePoint, removePoint, eachPicked, easesOf, easeKeys, setKeys, removeKeys, copyKeys, pasteKeys, reverseKeys, moveKeys, usedPictures, dropPictures, setSlope, setLength, flat, writeAnim, introFor, withoutIntro, settles, entranceToIntro, jumps, matchEnds, setPane, setMaterial, setMap, setTexture, setRipple, setWrap, setBlend, setCut, setTest, setLook, setSteps, setSwap, pushMap, pushGen, setGen, pushNoise, setNoise, pushMatrix, usedBy, dropPiece, LIMITS, NEW_STEP, SWAPS, addSecond, addRipple, dropPicture, dropRipple, dropTracks, goneFrom, usersOf, ownMaterial, setCorners, duplicate, setLanguages, openMat, shutMat, matBlobs, removePane, movePane, groupPanes, ungroup, placePane, renamePane, addPicture, addText, setText, addWindow, setWindow, setFrames, setFramePicture, hasCorners, addPane, plainMaterial, useFont, sameFrame, uses, clash, shifts };
})();
