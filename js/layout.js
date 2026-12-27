// Banner layouts (.brlyt) and their animations (.brlan): parse, and work out every pane at a given moment.
(() => {
const { view, cstr } = WC;
const LANG_GROUPS = { JPN: 0, ENG: 1, GER: 2, FRA: 3, SPA: 4, ITA: 5, NED: 6, DUT: 6, KOR: 9, CHN: 7 };
function sections(d) { const v = view(d), r = []; let p = v.getUint16(12); while (p + 8 <= d.length) { const z = v.getUint32(p + 4); if (z < 8) break; r.push([cstr(d, p, 4), p, z]); p += z; } return r; }

function parseLayout(d) {
  const v = view(d), L = { w: 608, h: 456, tex: [], fonts: [], mats: [], root: null, groups: [], panes: [] }; let parent = null, last = null; const stack = [];
  const f = (p, n) => Array.from({ length: n }, (_, i) => v.getFloat32(p + 4 * i)), names = p => Array.from({ length: v.getUint16(p + 8) }, (_, i) => cstr(d, p + 12 + v.getUint32(p + 12 + 8 * i)));
  const uvs = (p, n) => Array.from({ length: n }, (_, i) => f(p + 32 * i, 8));
  for (const [sec, [t, p, z]] of sections(d).entries()) {
    if (t === 'lyt1') { L.w = v.getFloat32(p + 12); L.h = v.getFloat32(p + 16); }
    else if (t === 'txl1') L.tex = names(p);
    else if (t === 'fnl1') L.fonts = names(p);
    else if (t === 'mat1') for (let i = 0; i < v.getUint16(p + 8); i++) L.mats.push(material(d, v, p + v.getUint32(p + 12 + 4 * i)));
    else if (t === 'pas1') { stack.push(parent); parent = last; }
    else if (t === 'pae1') { last = parent; parent = stack.pop() || null; }
    else if (t === 'grp1') { const g = { name: cstr(d, p + 8, 16), panes: [] }; for (let i = 0; i < v.getUint16(p + 24); i++) g.panes.push(cstr(d, p + 28 + 16 * i, 16)); L.groups.push(g); }
    else if (/^(pan1|pic1|txt1|wnd1|bnd1)$/.test(t)) {
      const b = f(p + 36, 10), n = { type: t, name: cstr(d, p + 12, 16), flag: d[p + 8], origin: d[p + 9], alpha: d[p + 10], srt: b, kids: [], parent, sec };
      if (t === 'pic1') { n.vtx = Array.from(d.subarray(p + 76, p + 92)); n.mat = v.getUint16(p + 92); n.uv = uvs(p + 96, d[p + 94]); }
      if (t === 'txt1') {
        const so = v.getUint32(p + 88), bytes = Math.min(v.getUint16(p + 76), v.getUint16(p + 78)); let s = ''; for (let i = 0; i + 1 < bytes && so + i + 1 < z; i += 2) { const c = v.getUint16(p + so + i); if (!c) break; s += String.fromCharCode(c); }
        const top = Array.from(d.subarray(p + 92, p + 96)), bot = Array.from(d.subarray(p + 96, p + 100)); Object.assign(n, { text: s, mat: v.getUint16(p + 80), fontIdx: v.getUint16(p + 82), textOrigin: d[p + 84], align: d[p + 85], font: f(p + 100, 2), space: f(p + 108, 2), vtx: [...top, ...top, ...bot, ...bot] });
      }
      if (t === 'wnd1') {
        const co = p + v.getUint32(p + 96), fo = p + v.getUint32(p + 100); n.inflate = f(p + 76, 4); n.vtx = Array.from(d.subarray(co, co + 16)); n.mat = v.getUint16(co + 16); n.uv = uvs(co + 20, d[co + 18]);
        n.frames = Array.from({ length: d[p + 92] }, (_, i) => { const q = p + v.getUint32(fo + 4 * i); return { mat: v.getUint16(q), flip: d[q + 2] }; });
      }
      if (parent) parent.kids.push(n); else L.root = L.root || n; L.panes.push(n); last = n;
    }
  }
  return L;
}
function material(d, v, p) {
  const fl = v.getUint32(p + 60), n = (s, b) => fl >>> s & (1 << b) - 1, s16 = Array.from({ length: 12 }, (_, i) => v.getInt16(p + 20 + 2 * i));
  const m = { name: cstr(d, p, 20), regs: s16, k: Array.from(d.subarray(p + 44, p + 60)), matCol: [255, 255, 255, 255], matSrc: [1, 1] }; let q = p + 64; const take = (count, size, fn) => Array.from({ length: count }, () => { const r = fn(q); q += size; return r; });
  m.maps = take(n(0, 4), 4, q => ({ tex: v.getUint16(q), s: d[q + 2] & 3, t: d[q + 3] & 3 }));
  m.srts = take(n(4, 4), 20, q => Array.from({ length: 5 }, (_, i) => v.getFloat32(q + 4 * i)));
  m.gens = take(n(8, 4), 4, q => ({ type: d[q], src: d[q + 1], mtx: d[q + 2] }));
  if (n(25, 1)) { m.matSrc = [d[q], d[q + 1]]; q += 4; }
  if (n(27, 1)) { m.matCol = Array.from(d.subarray(q, q + 4)); q += 4; }
  if (n(12, 1)) { m.swap = Array.from(d.subarray(q, q + 4)); q += 4; }
  m.isrts = take(n(13, 2), 20, q => Array.from({ length: 5 }, (_, i) => v.getFloat32(q + 4 * i)));
  m.inds = take(n(15, 3), 4, q => ({ gen: d[q], map: d[q + 1], s: d[q + 2], t: d[q + 3] }));
  m.tev = take(n(18, 5), 16, q => Array.from(d.subarray(q, q + 16)));
  if (n(23, 1)) { m.alphaTest = [d[q] & 7, d[q] >> 4 & 7, d[q + 1], d[q + 2], d[q + 3]]; q += 4; }
  if (n(24, 1)) m.blend = Array.from(d.subarray(q, q + 4));
  return m;
}

/* The mixing steps of a material, 16 bytes each. One without any gets those the library makes for it (Material::SetupGX): its pictures mixed together, then dark end to light end, times the corner colours.
   k: which part of the constant colours each picture's share is. */
const step = (...x) => [...x, 0, 0, 0, 0], K_OF = [31, 27, 23, 19, 30, 26, 22, 18].map(k => k << 3 | 1);
function mixSteps(m) {
  if (m.tev.length) return m.tev; const n = Math.min(m.maps.length, 8), tint = step(255, 4, 255, 0, 15, 250, 0, 1, 7, 117, 0, 1); if (!n) return [step(255, 4, 255, 0, 79, 250, 0, 1, 39, 117, 0, 1)]; if (n === 1) return [step(0, 255, 0, 0, 66, 248, 0, 1, 33, 116, 0, 1), tint];
  const mix = n === 2 ? [step(0, 255, 0, 0, 255, 143, 0, 1, 119, 71, 0, 1), step(1, 255, 1, 0, 8, 254, 0, K_OF[0], 4, 118, 0, K_OF[0])] : K_OF.slice(0, n).map((k, i) => step(i, 255, i, 0, 143, i ? 14 : 254, 0, k, 71, i ? 6 : 118, 0, k)); return [...mix, step(255, 255, 255, 0, 66, 240, 0, 1, 33, 112, 0, 1), tint];
}

function parseAnim(d) {
  const v = view(d), A = { frames: 0, loop: false, tracks: [], files: [] }; if (!d.length) return A;
  for (const [t, p] of sections(d)) if (t === 'pai1') {
    A.frames = v.getUint16(p + 8); A.loop = !!d[p + 10]; const files = v.getUint16(p + 12), n = v.getUint16(p + 14), eo = v.getUint32(p + 16);
    A.files = Array.from({ length: files }, (_, i) => cstr(d, p + 20 + v.getUint32(p + 20 + 4 * i)));
    for (let j = 0; j < n; j++) {
      const a = p + v.getUint32(p + eo + 4 * j), name = cstr(d, a, 20), mat = d[a + 21] === 1;
      for (let g = 0; g < d[a + 20]; g++) {
        const q = a + v.getUint32(a + 24 + 4 * g), kind = cstr(d, q, 4);
        for (let e = 0; e < d[q + 4]; e++) {
          const c = q + v.getUint32(q + 8 + 4 * e), kn = v.getUint16(c + 4), ko = c + v.getUint32(c + 8), hermite = d[c + 2] === 2;
          A.tracks.push({ id: (mat ? 'm:' : 'p:') + name, kind, index: d[c], target: d[c + 1], curve: d[c + 2], hermite, keys: Array.from({ length: kn }, (_, i) => hermite ? [v.getFloat32(ko + 12 * i), v.getFloat32(ko + 12 * i + 4), v.getFloat32(ko + 12 * i + 8)] : [v.getFloat32(ko + 8 * i), v.getUint16(ko + 8 * i + 4)]) });
        }
      }
    }
  }
  return A;
}
function sample(t, x) {
  const K = t.keys, n = K.length; if (!n) return 0; if (x <= K[0][0]) return K[0][1]; if (x >= K[n - 1][0]) return K[n - 1][1];
  let i = 0; while (i + 1 < n && K[i + 1][0] <= x) i++;
  if (!t.hermite) return K[i][1];
  const [f0, v0, s0] = K[i], [f1, v1, s1] = K[i + 1], D = f1 - f0; if (!D) return v1; const y = (x - f0) / D, y2 = y * y, y3 = y2 * y;
  return v0 * (2 * y3 - 3 * y2 + 1) + v1 * (3 * y2 - 2 * y3) + D * (s0 * (y3 - 2 * y2 + y) + s1 * (y3 - y2));
}

const read = new WeakMap(), readAnim = d => { let a = read.get(d); if (!a) read.set(d, a = parseAnim(d)); return a; }; // only for animations that are never changed here
/* A scene is one part of the channel (banner or icon): its layout, textures, and one or two animations.
   Values set by the entrance stay set while the loop plays, unless the loop sets them too.
   others: more animations, which some channels have for their own program to pick from. They aren't shown.
   owner: an animation moves a material by its name, and only the first layer that has it gets the movement (AnimTransformBasic::Bind). slot: 0 for a layer's own, then one for each piece of a window's frame. */
function makeScene(files, part) {
  const get = re => files.find(f => re.test(f.path)), lay = get(/\.brlyt$/i); if (!lay) throw new Error(`The ${part} has no layout file.`);
  const S = { part, files, layout: parseLayout(lay.data), textures: files.filter(f => /\.tpl$/i.test(f.path)).map(f => ({ path: f.path, name: f.path.replace(/^.*\//, ''), data: f.data })) }, an = files.filter(f => /\.brlan$/i.test(f.path)), nm = re => an.find(f => re.test(f.path));
  const start = nm(/_(start|in)[^/]*$/i), loop = nm(/_loop[^/]*$/i) || an.find(f => f !== start);
  S.start = start && loop ? parseAnim(start.data) : null; S.loop = loop ? parseAnim(loop.data) : start ? parseAnim(start.data) : parseAnim(new Uint8Array(0));
  S.layoutFile = lay; S.startFile = start && loop ? start : null; S.loopFile = loop || start || null;
  S.others = an.filter(f => f !== S.startFile && f !== S.loopFile).map(f => ({ path: f.path, name: f.path.replace(/^.*\//, ''), anim: readAnim(f.data) }));
  S.owner = new Map(); for (const n of S.layout.panes) [n.mat, ...(n.frames || []).map(f => f.mat)].forEach((m, slot) => { const name = S.layout.mats[m]?.name; if (name !== undefined && !S.owner.has(name)) S.owner.set(name, { n, slot }); });
  if (!loop && start) S.loop.loop = false;
  S.startLen = S.start ? S.start.frames : 0; S.loopLen = Math.max(1, S.loop.frames); S.loops = S.loop.loop && S.loop.frames > 1; S.moves = [S.start, S.loop].some(a => a?.tracks.some(t => t.keys.some(k => k[1] !== t.keys[0][1] || (t.hermite && k[2]))));
  const all = S.layout.groups.filter(g => g.name in LANG_GROUPS), byLang = all.some(g => g.panes.length) ? all : []; S.langs = [...new Set(byLang.map(g => LANG_GROUPS[g.name]))]; S.langGroups = byLang; return S;
}
// The layers that a language hides. Without a group for it, English counts, or else the first one.
function foreign(S, lang) {
  if (S.langs.length < 2) return new Set(); if (!S.langs.includes(lang)) lang = S.langs.includes(1) ? 1 : S.langs[0]; const mine = new Set(S.langGroups.filter(g => LANG_GROUPS[g.name] === lang).flatMap(g => g.panes)); return new Set(S.langGroups.flatMap(g => g.panes).filter(p => !mine.has(p)));
}
const numbered = n => /_Rso\d+\.brlan$/i.test(n);
// What to say about the animations that aren't shown
function othersNote(S) {
  const n = S.others.length; if (!n) return ''; const first = numbered(S.loopFile.path); return `This channel’s own program ${first ? `picks between ${n + 1} animations here. You see the first.` : `has ${n > 1 ? `${n} more animations` : 'one more animation'} to pick from here, not shown.`} The other${n > 1 ? 's keep their' : ' keeps its'} own movement, and changes that would break ${n > 1 ? 'them' : 'it'} aren’t possible.`;
}
/* What would break on a Wii: pictures the layout or animation asks for that aren't there, or no animation. Animations for things that aren't in the layout are only worth a note: the Wii skips those.
   Returns {errors, notes}. */
function check(S) {
  const have = new Set(S.textures.map(t => t.name.toLowerCase())), anims = [S.start, S.loop].filter(Boolean), errors = [], notes = [], base = n => n.replace(/\.tpl$/i, '');
  const need = [...new Set([...S.layout.tex, ...[...anims, ...S.others.map(o => o.anim)].flatMap(a => a.files)])], missing = need.filter(n => !have.has(n.toLowerCase())); if (missing.length) errors.push(`The ${S.part} needs ${missing.length > 1 ? 'pictures' : 'a picture'} that ${missing.length > 1 ? 'aren’t' : 'isn’t'} there: ${missing.map(base).join(', ')}.`);
  const ids = new Set([...S.layout.panes.map(p => 'p:' + p.name), ...S.layout.mats.map(m => 'm:' + m.name)]), lost = [...new Set(anims.flatMap(a => a.tracks).filter(t => !ids.has(t.id)).map(t => t.id.slice(2)))]; if (lost.length) notes.push(`The ${S.part} animation also moves things that aren’t in its layout. The Wii skips them: ${lost.join(', ')}.`);
  const names = S.files.filter(f => /\.brlan$/i.test(f.path)).map(f => f.path.replace(/^.*\//, '')), ok = S.part === 'icon' ? /^icon\.brlan$/i : /^banner(_Start|_Loop)?\.brlan$/i; const odd = names.filter(n => !ok.test(n) && !numbered(n)); if (!names.length) errors.push(`The ${S.part} has no animation file.`); const has = r => names.some(n => r.test(n)); if (S.part === 'banner' && !names.some(numbered) && has(/_start/i) !== has(/_loop/i)) errors.push('The banner needs both banner_Start.brlan and banner_Loop.brlan, or a single banner.brlan instead.'); if (odd.length) notes.push(`The Wii Menu may ignore ${odd.join(', ')}: it looks for ${S.part === 'icon' ? 'icon.brlan' : 'banner.brlan, or banner_Start.brlan and banner_Loop.brlan'}.`);
  if (S.others.length) notes.push(othersNote(S));
  const pow = n => !(n & n - 1), odd2 = new Set(S.layout.mats.flatMap(m => m.maps.filter(x => x.s || x.t).map(x => ({ x, t: S.textures.find(t => t.name.toLowerCase() === S.layout.tex[x.tex]?.toLowerCase()) }))).filter(({ x, t }) => { if (!t) return false; try { const i = WC.tpl.info(t.data); return (x.s && !pow(i.w)) || (x.t && !pow(i.h)); } catch { return false; } }).map(({ t }) => base(t.name))); if (odd2.size) notes.push(`${[...odd2].join(', ')} repeat${odd2.size > 1 ? '' : 's'}, which only works on a Wii when the width and height are 32, 64, 128, 256, 512 or 1024.`);
  const used = new Set(need.map(n => n.toLowerCase())), spare = S.textures.filter(t => !used.has(t.name.toLowerCase())); if (spare.length) notes.push(`Not used by the ${S.part} layout: ${spare.map(t => base(t.name)).join(', ')}. Deleting ${spare.length > 1 ? 'them' : 'it'} saves space.`);
  S.spare = new Set(spare.map(t => t.path)); return { errors, notes };
}
// frame -> position on the timeline, after looping
function wrap(S, f) { return f < S.startLen ? f : S.loops ? S.startLen + (f - S.startLen) % S.loopLen : Math.min(f, S.startLen + S.loopLen - 1); }
const put = (V, A, x) => { for (const t of A.tracks) { let o = V.get(t.id); if (!o) V.set(t.id, o = {}); o[`${t.kind}${t.index}.${t.target}`] = t.kind === 'RLTP' ? A.files[sample(t, x)] : sample(t, x); } return V; };
// exact: don't loop, so the very last frame can be looked at
function values(S, frame, exact) {
  const f = exact ? Math.min(S.startLen + S.loopLen, Math.max(0, frame)) : wrap(S, Math.max(0, frame)), V = new Map();
  if (S.start) put(V, S.start, Math.min(f, S.startLen)); if (f >= S.startLen) put(V, S.loop, f - S.startLen); return V;
}
const mul = (a, b) => { const o = new Array(16).fill(0); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) o[r * 4 + c] += a[r * 4 + k] * b[k * 4 + c]; return o; };
function local(x, y, z, rx, ry, rz, sx, sy) {
  const D = Math.PI / 180, [a, b, c] = [rx * D, ry * D, rz * D], ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cc = Math.cos(c), sc = Math.sin(c);
  return [cc * cb * sx, (cc * sb * sa - sc * ca) * sy, cc * sb * ca + sc * sa, x, sc * cb * sx, (sc * sb * sa + cc * ca) * sy, sc * sb * ca - cc * sa, y, -sb * sx, cb * sa * sy, cb * ca, z, 0, 0, 0, 1];
}
const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
// Where every layer that isn't hidden ends up, back to front. V: the animation's values. a: its opacity, with the groups around it counted in. One whose opacity doesn't fade what's in it passes on what it was given (Pane::CalculateMtx).
function placePanes(L, V, wide, hidden, visit) {
  const walk = (n, M, ga, inherit) => {
    const A = V.get('p:' + n.name) || {}, g = (k, d) => A[k] ?? d, s = n.srt.map((v, i) => g('RLPA0.' + i, v)); if (!g('RLVI0.0', n.flag & 1) || hidden?.has(n.name)) return;
    const own = Math.max(0, Math.min(255, g('RLVC0.16', n.alpha))) / 255, a = inherit ? own * ga : own, adj = wide && n.flag & 4 ? 608 / 832 : 1, m = mul(M, local(s[0], s[1], s[2], s[3], s[4], s[5], s[6] * adj, s[7])), w = s[8], h = s[9];
    visit({ n, m, parent: M, x: -w * (n.origin % 3) / 2, y: h * (n.origin / 3 | 0) / 2, w, h, a }); const inh = inherit || !!(n.flag & 2); for (const k of n.kids) walk(k, m, n.flag & 2 ? a : ga, inh);
  }; if (L.root) walk(L.root, ID, 1, false);
}
/* A window: how its pieces lie in it, as the library has it (lyt_window.cpp). size(i): the width and height of piece i's picture, [0, 0] without one. W, H: the window's own size.
   Pieces in the file's order: the corners top left, top right, bottom left and bottom right, then left, right, top and bottom. The first and the fourth say how thick the frame is. With one to four, each corner's picture goes on along one side. With one, it's the same picture four times, mirrored.
   Returns {middle: [x, y, w, h], parts: [{i, at: [x, y, w, h], uv}]}, downwards from the top left corner, in the order they're drawn. */
const FLIPS = [[0, 0, 1, 0, 0, 1, 1, 1], [1, 0, 0, 0, 1, 1, 0, 1], [0, 1, 1, 1, 0, 0, 1, 0], [0, 1, 0, 0, 1, 1, 1, 0], [1, 1, 0, 1, 1, 0, 0, 0], [1, 0, 1, 1, 0, 0, 0, 1]].map((c, i) => ({ c, turned: i === 3 || i === 5 }));
// c: which corner the picture is lined up with. From there it goes on past its edges.
function cornerUv(c, [w, h], tex, flip) {
  const F = FLIPS[flip] || FLIPS[0], at = (q, a) => F.c[2 * q + a], x = F.turned ? 1 : 0, y = 1 - x, uv = new Array(8), go = (a, beside, d) => at(c, a) + d / ((at(beside, a) - at(c, a)) * tex[a]); for (let q = 0; q < 4; q++) { uv[2 * q + x] = (q & 1) === (c & 1) ? at(c, x) : go(x, c ^ 1, w); uv[2 * q + y] = q >> 1 === c >> 1 ? at(c, y) : go(y, c ^ 2, h); } return uv;
}
function windowParts(n, size, W, H) {
  const k = n.frames.length, [l, t] = [1, 4, 8].includes(k) ? size(0) : [0, 0], [r, b] = k === 1 ? [l, t] : k === 4 || k === 8 ? size(3) : [0, 0], [il, ir, it, ib] = n.inflate, middle = [l - il, t - it, W - l + il - r + ir, H - t + it - b + ib], part = (i, c, ...at) => { const s = size(i); return s[0] && s[1] ? [{ i, at, uv: cornerUv(c, [at[2], at[3]], s, k === 1 ? [0, 1, 2, 4][c] : n.frames[i].flip) }] : []; };
  const parts = k === 1 || k === 4 ? [[0, 0, 0, W - r, t], [1, W - r, 0, r, H - b], [3, l, H - b, W - l, b], [2, 0, t, l, H - t]].flatMap(([c, ...at]) => part(k === 1 ? 0 : c, c, ...at)) : k !== 8 ? [] : [[0, 0, 0, 0, l, t], [6, 0, l, 0, W - l - r, t], [1, 1, W - r, 0, r, t], [5, 1, W - r, t, r, H - t - b], [3, 3, W - r, H - b, r, b], [7, 3, l, H - b, W - l - r, b], [2, 2, 0, H - b, l, b], [4, 2, 0, t, l, H - t - b]].flatMap(x => part(...x)); return { middle, parts };
}
/* Where a use of a picture gets its coordinates from (GXSetTexCoordGen; Dolphin's VertexShaderGen.cpp): one of the layer's sets of corners, the spot in the layer, or red and green of the corner colours. The rest needs lights, normals or a third row that the library never sets, so it can't be drawn: null. */
const sourceOf = g => g.type === 10 ? g.src === 19 ? 'colour' : null : g.type === 1 || (g.type === 0 && g.mtx === 60 && g.src > 3) ? g.src === 0 ? 'spot' : g.src >= 4 && g.src < 12 ? g.src - 4 : null : null;
Object.assign(WC, { sourceOf, windowParts, cornerUv, parseLayout, mixSteps, parseAnim, sampleTrack: sample, checkScene: check, makeScene, layoutValues: values, animValues: (A, x) => put(new Map(), A, x), placePanes, foreign, othersNote, isNumbered: numbered, wrapFrame: wrap, LANG_GROUPS });
})();
