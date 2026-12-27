// Reading and writing channel WADs: hashes, AES, LZ77, U8 archives, and the WAD itself. No dependencies.
var WC = globalThis.WC || (globalThis.WC = {});
(() => {
const align = (n, a = 64) => Math.ceil(n / a) * a;
const view = b => new DataView(b.buffer, b.byteOffset, b.byteLength);
const concat = list => { let n = 0; for (const x of list) n += x.length; const o = new Uint8Array(n); n = 0; for (const x of list) { o.set(x, n); n += x.length; } return o; };
const padTo = (b, a = 64) => { const o = new Uint8Array(align(b.length, a)); o.set(b); return o; };
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const ascii = s => Uint8Array.from(s, c => c.charCodeAt(0) & 255);
const cstr = (b, at, max = b.length - at) => { let s = ''; for (let i = 0; i < max && b[at + i]; i++) s += String.fromCharCode(b[at + i]); return s; };
const indexOf = (b, tag) => { const t = ascii(tag); outer: for (let i = 0; i <= b.length - t.length; i++) { for (let j = 0; j < t.length; j++) if (b[i + j] !== t[j]) continue outer; return i; } return -1; };

// ---------- hashes ----------
function blocks(data, little) {
  const n = data.length, o = new Uint8Array(align(n + 9, 64)); o.set(data); o[n] = 0x80;
  const v = view(o), hi = Math.floor(n / 0x20000000), lo = (n << 3) >>> 0;
  if (little) { v.setUint32(o.length - 8, lo, true); v.setUint32(o.length - 4, hi, true); } else { v.setUint32(o.length - 8, hi); v.setUint32(o.length - 4, lo); }
  return v;
}
function sha1(data) {
  const v = blocks(data, false), w = new Int32Array(80); let h0 = 0x67452301, h1 = 0xefcdab89 | 0, h2 = 0x98badcfe | 0, h3 = 0x10325476, h4 = 0xc3d2e1f0 | 0;
  for (let p = 0; p < v.byteLength; p += 64) {
    for (let i = 0; i < 16; i++) w[i] = v.getInt32(p + 4 * i);
    for (let i = 16; i < 80; i++) { const x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]; w[i] = x << 1 | x >>> 31; }
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      const f = i < 20 ? (b & c | ~b & d) + 0x5a827999 : i < 40 ? (b ^ c ^ d) + 0x6ed9eba1 : i < 60 ? (b & c | b & d | c & d) + 0x8f1bbcdc : (b ^ c ^ d) + 0xca62c1d6;
      const t = (a << 5 | a >>> 27) + f + e + w[i] | 0; e = d; d = c; c = b << 30 | b >>> 2; b = a; a = t;
    }
    h0 = h0 + a | 0; h1 = h1 + b | 0; h2 = h2 + c | 0; h3 = h3 + d | 0; h4 = h4 + e | 0;
  }
  const o = new Uint8Array(20), r = view(o); [h0, h1, h2, h3, h4].forEach((x, i) => r.setInt32(4 * i, x)); return o;
}
const MD_K = Int32Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0);
const MD_S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
function md5(data) {
  const v = blocks(data, true); let A = 0x67452301, B = 0xefcdab89 | 0, C = 0x98badcfe | 0, D = 0x10325476;
  for (let p = 0; p < v.byteLength; p += 64) {
    let a = A, b = B, c = C, d = D;
    for (let i = 0; i < 64; i++) {
      const r = i >> 4; let f, g;
      if (r === 0) { f = b & c | ~b & d; g = i; } else if (r === 1) { f = d & b | ~d & c; g = 5 * i + 1 & 15; } else if (r === 2) { f = b ^ c ^ d; g = 3 * i + 5 & 15; } else { f = c ^ (b | ~d); g = 7 * i & 15; }
      f = f + a + MD_K[i] + v.getInt32(p + 4 * g, true) | 0; a = d; d = c; c = b; const s = MD_S[r * 4 + (i & 3)]; b = b + (f << s | f >>> 32 - s) | 0;
    }
    A = A + a | 0; B = B + b | 0; C = C + c | 0; D = D + d | 0;
  }
  const o = new Uint8Array(16), r = view(o); [A, B, C, D].forEach((x, i) => r.setInt32(4 * i, x, true)); return o;
}

// ---------- AES-128-CBC, no padding ----------
const S = new Uint8Array(256), SI = new Uint8Array(256), T = new Uint32Array(256), TI = new Uint32Array(256);
{
  const x2 = a => (a << 1) ^ (a & 128 ? 0x11b : 0); let p = 1, q = 1;
  do { p = p ^ x2(p) & 255; p &= 255; q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 255; if (q & 128) q ^= 9; const r = (q ^ (q << 1 | q >> 7) ^ (q << 2 | q >> 6) ^ (q << 3 | q >> 5) ^ (q << 4 | q >> 4)) & 255; S[p] = r ^ 0x63; } while (p !== 1);
  S[0] = 0x63; for (let i = 0; i < 256; i++) SI[S[i]] = i;
  const mul = (a, b) => { let r = 0; while (b) { if (b & 1) r ^= a; a = x2(a) & 255; b >>= 1; } return r; };
  for (let i = 0; i < 256; i++) { const s = S[i], t = SI[i]; T[i] = (mul(s, 2) << 24 | s << 16 | s << 8 | mul(s, 3)) >>> 0; TI[i] = (mul(t, 14) << 24 | mul(t, 9) << 16 | mul(t, 13) << 8 | mul(t, 11)) >>> 0; }
}
const ror = (x, n) => x >>> n | x << 32 - n;
function expand(key) {
  const w = new Int32Array(44), v = view(key); for (let i = 0; i < 4; i++) w[i] = v.getInt32(4 * i);
  let rc = 1;
  for (let i = 4; i < 44; i++) {
    let t = w[i - 1];
    if (i % 4 === 0) { t = S[t >> 16 & 255] << 24 | S[t >> 8 & 255] << 16 | S[t & 255] << 8 | S[t >>> 24]; t ^= rc << 24; rc = rc << 1 ^ (rc & 128 ? 0x11b : 0); }
    w[i] = w[i - 4] ^ t;
  }
  return w;
}
function aes(encrypt, data, key, iv) {
  if (data.length % 16) throw new Error('AES needs whole blocks');
  const w = expand(key), out = new Uint8Array(data.length), src = view(data), dst = view(out), ivv = view(iv); let c0 = ivv.getInt32(0), c1 = ivv.getInt32(4), c2 = ivv.getInt32(8), c3 = ivv.getInt32(12);
  if (!encrypt) for (let r = 4; r < 40; r++) { const x = w[r]; w[r] = TI[S[x >>> 24]] ^ ror(TI[S[x >> 16 & 255]], 8) ^ ror(TI[S[x >> 8 & 255]], 16) ^ ror(TI[S[x & 255]], 24); }
  for (let p = 0; p < data.length; p += 16) {
    const i0 = src.getInt32(p), i1 = src.getInt32(p + 4), i2 = src.getInt32(p + 8), i3 = src.getInt32(p + 12); let a, b, c, d, e, f, g, h;
    if (encrypt) {
      a = i0 ^ c0 ^ w[0]; b = i1 ^ c1 ^ w[1]; c = i2 ^ c2 ^ w[2]; d = i3 ^ c3 ^ w[3];
      for (let r = 4; r < 40; r += 4) {
        e = T[a >>> 24] ^ ror(T[b >> 16 & 255], 8) ^ ror(T[c >> 8 & 255], 16) ^ ror(T[d & 255], 24) ^ w[r];
        f = T[b >>> 24] ^ ror(T[c >> 16 & 255], 8) ^ ror(T[d >> 8 & 255], 16) ^ ror(T[a & 255], 24) ^ w[r + 1];
        g = T[c >>> 24] ^ ror(T[d >> 16 & 255], 8) ^ ror(T[a >> 8 & 255], 16) ^ ror(T[b & 255], 24) ^ w[r + 2];
        h = T[d >>> 24] ^ ror(T[a >> 16 & 255], 8) ^ ror(T[b >> 8 & 255], 16) ^ ror(T[c & 255], 24) ^ w[r + 3];
        a = e; b = f; c = g; d = h;
      }
      c0 = (S[a >>> 24] << 24 | S[b >> 16 & 255] << 16 | S[c >> 8 & 255] << 8 | S[d & 255]) ^ w[40];
      c1 = (S[b >>> 24] << 24 | S[c >> 16 & 255] << 16 | S[d >> 8 & 255] << 8 | S[a & 255]) ^ w[41];
      c2 = (S[c >>> 24] << 24 | S[d >> 16 & 255] << 16 | S[a >> 8 & 255] << 8 | S[b & 255]) ^ w[42];
      c3 = (S[d >>> 24] << 24 | S[a >> 16 & 255] << 16 | S[b >> 8 & 255] << 8 | S[c & 255]) ^ w[43];
      dst.setInt32(p, c0); dst.setInt32(p + 4, c1); dst.setInt32(p + 8, c2); dst.setInt32(p + 12, c3);
    } else {
      a = i0 ^ w[40]; b = i1 ^ w[41]; c = i2 ^ w[42]; d = i3 ^ w[43];
      for (let r = 36; r > 0; r -= 4) {
        e = TI[a >>> 24] ^ ror(TI[d >> 16 & 255], 8) ^ ror(TI[c >> 8 & 255], 16) ^ ror(TI[b & 255], 24) ^ w[r];
        f = TI[b >>> 24] ^ ror(TI[a >> 16 & 255], 8) ^ ror(TI[d >> 8 & 255], 16) ^ ror(TI[c & 255], 24) ^ w[r + 1];
        g = TI[c >>> 24] ^ ror(TI[b >> 16 & 255], 8) ^ ror(TI[a >> 8 & 255], 16) ^ ror(TI[d & 255], 24) ^ w[r + 2];
        h = TI[d >>> 24] ^ ror(TI[c >> 16 & 255], 8) ^ ror(TI[b >> 8 & 255], 16) ^ ror(TI[a & 255], 24) ^ w[r + 3];
        a = e; b = f; c = g; d = h;
      }
      dst.setInt32(p, (SI[a >>> 24] << 24 | SI[d >> 16 & 255] << 16 | SI[c >> 8 & 255] << 8 | SI[b & 255]) ^ w[0] ^ c0);
      dst.setInt32(p + 4, (SI[b >>> 24] << 24 | SI[a >> 16 & 255] << 16 | SI[d >> 8 & 255] << 8 | SI[c & 255]) ^ w[1] ^ c1);
      dst.setInt32(p + 8, (SI[c >>> 24] << 24 | SI[b >> 16 & 255] << 16 | SI[a >> 8 & 255] << 8 | SI[d & 255]) ^ w[2] ^ c2);
      dst.setInt32(p + 12, (SI[d >>> 24] << 24 | SI[c >> 16 & 255] << 16 | SI[b >> 8 & 255] << 8 | SI[a & 255]) ^ w[3] ^ c3);
      c0 = i0; c1 = i1; c2 = i2; c3 = i3;
    }
  }
  return out;
}

// ---------- LZ77 (the Wii Menu's flavour) ----------
function unlz77(d) {
  if (cstr(d, 0, 4) !== 'LZ77') return d;
  if (d[4] !== 0x10) throw new Error('Unknown compression in this banner');
  const n = d[5] | d[6] << 8 | d[7] << 16, o = new Uint8Array(n); let p = 8, q = 0;
  while (q < n) {
    if (p >= d.length) throw new Error('Compressed data ends early');
    const f = d[p++];
    for (let b = 128; b && q < n; b >>= 1) {
      if (f & b) { const v = d[p] << 8 | d[p + 1]; p += 2; const dist = (v & 4095) + 1; for (let k = (v >> 12) + 3; k-- && q < n; q++) o[q] = o[q - dist]; }
      else o[q++] = d[p++];
    }
  }
  return o;
}
function lz77(d) {
  const n = d.length, o = new Uint8Array(8 + n + (n >> 3) + 16), head = new Int32Array(65536).fill(-1), prev = new Int32Array(n);
  o.set(ascii('LZ77')); o[4] = 0x10; o[5] = n; o[6] = n >> 8; o[7] = n >> 16; let q = 8, p = 0;
  const hash = i => (d[i] * 506832829 + d[i + 1] * 2654435 + d[i + 2] * 40503) >>> 7 & 65535;
  const add = i => { if (i + 3 <= n) { const h = hash(i); prev[i] = head[h]; head[h] = i; } };
  while (p < n) {
    const fp = q++; o[fp] = 0;
    for (let b = 128; b && p < n; b >>= 1) {
      let best = 0, at = 0; const m = Math.min(18, n - p);
      if (m >= 3) for (let c = head[hash(p)], tries = 128; c >= 0 && p - c <= 4096 && tries--; c = prev[c]) {
        if (c === p - 1) continue; // distance 1 is unsafe for decompressors that write straight to video memory
        let l = 0; while (l < m && d[c + l] === d[p + l]) l++;
        if (l > best) { best = l; at = c; if (l === m) break; }
      }
      if (best >= 3) { o[fp] |= b; const v = best - 3 << 12 | p - at - 1; o[q++] = v >> 8; o[q++] = v; while (best--) add(p++); }
      else { o[q++] = d[p]; add(p++); }
    }
  }
  return o.slice(0, q);
}

// ---------- U8 archives ----------
function u8(d) {
  const v = view(d); if (v.getUint32(0) !== 0x55aa382d) throw new Error('Not a U8 archive');
  const root = v.getUint32(4), n = v.getUint32(root + 8), st = root + 12 * n, stack = [[n, '']], files = [];
  for (let i = 1; i < n; i++) {
    while (i >= stack[stack.length - 1][0]) stack.pop();
    const a = v.getUint32(root + 12 * i), off = v.getUint32(root + 12 * i + 4), size = v.getUint32(root + 12 * i + 8), path = stack[stack.length - 1][1] + '/' + cstr(d, st + (a & 0xffffff));
    if (a >>> 24) stack.push([size, path]); else files.push({ path, node: root + 12 * i, off, size, data: d.subarray(off, off + size) });
  }
  return files;
}
// Rebuild an archive with some files replaced (any length). Names, order and header stay as they were.
function u8Replace(d, swaps) {
  const files = u8(d), first = Math.min(...files.map(f => f.off)), head = d.slice(0, first), hv = view(head), body = []; let at = first;
  for (const f of [...files].sort((a, b) => a.off - b.off)) {
    const data = swaps[f.path] || f.data, start = align(at, 32); body.push(new Uint8Array(start - at), data);
    hv.setUint32(f.node + 4, start); hv.setUint32(f.node + 8, data.length); at = start + data.length;
  }
  return padTo(concat([head, ...body]), 32);
}
// Build an archive from scratch: list of {path, data}. Needed when files are added or removed.
function u8Build(list) {
  const tree = new Map(); for (const f of list) { const ps = f.path.split('/').filter(Boolean); let t = tree; for (const d of ps.slice(0, -1)) { if (!t.has(d)) t.set(d, new Map()); t = t.get(d); } t.set(ps[ps.length - 1], f.data); }
  const nodes = [[1, 0, 0, 0]], names = [0], blobs = [];
  const walk = (t, parent) => { for (const [k, v] of t) { const i = nodes.length, dir = v instanceof Map, n = [dir ? 1 : 0, names.length, parent, 0]; names.push(...ascii(k), 0); nodes.push(n); if (dir) { walk(v, i); n[3] = nodes.length; } else blobs.push([n, v]); } };
  walk(tree, 0); nodes[0][3] = nodes.length; const size = 12 * nodes.length + names.length, first = align(32 + size, 32), body = []; let at = first;
  for (const [n, d] of blobs) { const start = align(at, 32); body.push(new Uint8Array(start - at), d); n[2] = start; n[3] = d.length; at = start + d.length; }
  const head = new Uint8Array(first), v = view(head); v.setUint32(0, 0x55aa382d); v.setUint32(4, 32); v.setUint32(8, size); v.setUint32(12, first);
  nodes.forEach((n, i) => { v.setUint32(32 + 12 * i, (n[0] << 24 | n[1]) >>> 0); v.setUint32(36 + 12 * i, n[2]); v.setUint32(40 + 12 * i, n[3]); }); head.set(names, 32 + 12 * nodes.length);
  return padTo(concat([head, ...body]), 32);
}
// Put a list of files back into the archive they came from, changing as little as possible. null = nothing changed.
function u8Update(old, list) {
  const was = u8(old), now = new Map(list.map(f => [f.path, f.data])); if (was.length !== now.size || was.some(f => !now.has(f.path))) return u8Build(list);
  const ch = was.filter(f => !same(f.data, now.get(f.path))); return ch.length ? u8Replace(old, Object.fromEntries(ch.map(f => [f.path, now.get(f.path)]))) : null;
}
const unImd5 = b => cstr(b, 0, 4) === 'IMD5' ? b.subarray(32) : b;
function imd5(b) { b = padTo(b, 32); const h = new Uint8Array(32); h.set(ascii('IMD5')); view(h).setUint32(4, b.length); h.set(md5(b), 16); return concat([h, b]); }

// ---------- WAD ----------
const hex = s => Uint8Array.from(s.match(/../g), x => parseInt(x, 16));
const COMMON = [hex('ebe42a225e8593e448d9c5457381aaf7'), hex('63b82bb4f4614e2e13f2fefbba4c9b7e')]; // normal, Korean
const ivFor = i => { const b = new Uint8Array(16); b[0] = i >> 8; b[1] = i; return b; };
const tidIv = tid => { const b = new Uint8Array(16); b.set(tid); return b; };
const LANGS = ['Japanese', 'English', 'German', 'French', 'Spanish', 'Italian', 'Dutch', null, null, 'Korean'];
const ICON_LIMIT = 75000; // On a Wii, a 107 KB icon.bin hung the Wii Menu, 57 KB was fine

function parseWad(d) {
  const v = view(d); if (d.length < 64 || v.getUint32(0) !== 32) throw new Error('This isn’t a WAD file.');
  const type = cstr(d, 4, 2); if (type !== 'Is' && type !== 'ib') throw new Error('This isn’t an installable WAD.');
  const cs = v.getUint32(8), ts = v.getUint32(16), ms = v.getUint32(20), ds = v.getUint32(24); let p = 64;
  const w = { hdr: d.slice(0, 32) }; w.cert = d.slice(p, p + cs); p += align(cs); w.tik = d.slice(p, p + ts); p += align(ts); w.tmd = d.slice(p, p + ms); p += align(ms);
  if (w.tmd.length < 0x1e4 || w.tik.length < 0x2a4) throw new Error('This WAD is cut short.');
  w.footer = d.slice(p + align(ds)); w.tid = w.tik.slice(0x1dc, 0x1e4); w.contents = [];
  const t = view(w.tmd), n = t.getUint16(0x1de), all = [], read = [];
  for (let i = 0; i < n; i++) {
    const at = 0x1e4 + 36 * i, size = t.getUint32(at + 12), enc = d.subarray(p, p + align(size, 16)); p += align(size);
    if (enc.length < align(size, 16)) throw new Error('This WAD is cut short.');
    all.push({ cid: t.getUint32(at), index: t.getUint16(at + 4), type: t.getUint16(at + 6), size, enc, sha: w.tmd.slice(at + 16, at + 36) });
  }
  const order = [...new Set([COMMON[w.tik[0x1f1] === 1 ? 1 : 0], ...COMMON])];
  for (const ck of order) {
    w.key = aes(false, w.tik.slice(0x1bf, 0x1cf), ck, tidIv(w.tid)); read.length = 0;
    for (const c of all) { const data = aes(false, c.enc, w.key, ivFor(c.index)).slice(0, c.size); if (!same(sha1(data), c.sha)) break; read.push({ cid: c.cid, index: c.index, type: c.type, data }); }
    if (read.length === n) break;
  }
  if (read.length !== n) throw new Error('This WAD is damaged, or locked to one console (a checksum doesn’t match).');
  w.contents = read; w.boot = t.getUint16(0x1e0); w.ios = t.getUint32(0x188); w.id = cstr(w.tid, 4, 4); return w;
}
function fakesign(b, at) { // empty signature, then a spare number bumped until the hash starts with 00
  b = b.slice(); b.fill(0, 4, 0x104); const v = view(b);
  for (let i = 0; i < 65536; i++) { v.setUint16(at, i); if (sha1(b.subarray(0x140))[0] === 0) return b; }
  throw new Error('Signing failed');
}
function writeWad(w) {
  const tid = w.tid.slice(); tid.set(ascii(w.id), 4);
  let tik = w.tik.slice(); const changed = !same(tid, w.tik.slice(0x1dc, 0x1e4)) || tik[0x1f1];
  if (changed) { tik.set(tid, 0x1dc); tik[0x1f1] = 0; tik.fill(0, 0x1d8, 0x1dc); tik.set(aes(true, w.key, COMMON[0], tidIv(tid)), 0x1bf); tik = fakesign(tik, 0x262); }
  let tmd = new Uint8Array(0x1e4 + 36 * w.contents.length); tmd.set(w.tmd.subarray(0, 0x1e4)); const t = view(tmd);
  tmd.set(tid, 0x18c); t.setUint16(0x1de, w.contents.length); t.setUint16(0x1e0, w.boot);
  w.contents.forEach((c, i) => { const at = 0x1e4 + 36 * i; t.setUint32(at, c.cid); t.setUint16(at + 4, c.index); t.setUint16(at + 6, c.type); t.setUint32(at + 12, c.data.length); tmd.set(sha1(c.data), at + 16); });
  tmd = fakesign(tmd, 0x1e2);
  const data = concat(w.contents.map(c => padTo(aes(true, padTo(c.data, 16), w.key, ivFor(c.index))))), hdr = w.hdr.slice(), h = view(hdr);
  h.setUint32(20, tmd.length); h.setUint32(24, data.length);
  return concat([padTo(hdr), padTo(w.cert), padTo(tik), padTo(tmd), data, w.footer]);
}

// ---------- the banner content (content 0) ----------
// Get banner, icon or sound out of whatever someone has: a WAD, 00000000.app, opening.bnr, or banner.bin / icon.bin / sound.bin.
function partFrom(d, part) {
  const t = cstr(d, 0, 4); let inner = null;
  if (d.length > 64 && view(d).getUint32(0) === 32) { const z = parseWad(d).contents.find(c => c.index === 0); inner = z && parseApp(z.data).parts[part]?.inner; }
  else if (indexOf(d.subarray(0, 0x1000), 'IMET') >= 0) inner = parseApp(d).parts[part]?.inner;
  else inner = unlz77(t === 'IMD5' ? unImd5(d) : d);
  if (!inner) throw new Error(`There’s no ${part} in that file.`);
  if (part === 'sound') { if (!['BNS ', 'RIFF', 'FORM'].includes(cstr(inner, 0, 4))) throw new Error('There’s no channel sound in that file.'); }
  else { let ok = false; try { ok = u8(inner).some(f => new RegExp(`/${part}\\.brlyt$`, 'i').test(f.path)); } catch { /* not an archive */ } if (!ok) throw new Error(`There’s no ${part} in that file.`); }
  return inner.slice();
}
function parseApp(d, what = 'WAD') { // what: the kind of file, for the messages
  const im = indexOf(d.subarray(0, 0x1000), 'IMET'); if (im < 0) throw new Error(`This ${what} has no channel banner (it may be a system file or a game add-on).`);
  const base = im + 0x5c0, v = view(d), names = LANGS.map((_, k) => { let s = ''; for (let i = 0; i < 42; i++) { const c = v.getUint16(im + 0x1c + 84 * k + 2 * i); s += String.fromCharCode(c); } return s.replace(/\0+$/, '').replace(/\0+/g, ' '); });
  const old = d.slice(base - 16, base), sumFrom = [im - 0x40, 0, im].find(s => { if (s < 0) return false; const h = d.slice(s, base); h.fill(0, h.length - 16); return same(md5(h), old); });
  const app = { d, im, base, sumFrom: sumFrom ?? (im >= 0x40 ? im - 0x40 : 0), names, parts: {} };
  for (const f of u8(d.subarray(base))) { const m = /\/(banner|icon|sound)\.bin$/i.exec(f.path); if (m) { const inner = unlz77(unImd5(f.data)); app.parts[m[1].toLowerCase()] = { path: f.path, raw: f.data, inner }; } }
  if (!app.parts.banner || !app.parts.icon) throw new Error(`This ${what}’s banner is missing its picture files.`);
  return app;
}
// parts: {banner|icon|sound: new uncompressed contents}, missing or null = keep as is; names: 10 strings
function writeApp(app, { parts = {}, names = app.names }) {
  const swap = {}, head = app.d.slice(0, app.base), v = view(head);
  ['icon', 'banner', 'sound'].forEach((k, i) => {
    if (!parts[k]) return; const p = app.parts[k]; if (!p) throw new Error('This channel has no sound slot to replace.');
    const b = imd5(k === 'sound' ? parts[k] : lz77(parts[k])), at = app.im + 12 + 4 * i; swap[p.path] = b; v.setUint32(at, v.getUint32(at) + b.length - p.raw.length);
  });
  names.forEach((s, k) => { if (s === app.names[k]) return; for (let i = 0; i < 42; i++) v.setUint16(app.im + 0x1c + 84 * k + 2 * i, i < 41 && i < s.length ? s.charCodeAt(i) : 0); });
  head.fill(0, app.base - 16); head.set(md5(head.subarray(app.sumFrom)), app.base - 16);
  const body = app.d.subarray(app.base);
  return concat([head, Object.keys(swap).length ? u8Replace(body, swap) : body]);
}

// An icon that was already too big is left alone
function checkIcon(now, was) { const n = now.parts.icon.raw.length; if (n > ICON_LIMIT && n > was.parts.icon.raw.length) throw new Error(`The icon is ${Math.round(n / 1000)} KB. Over ${ICON_LIMIT / 1000} KB can hang the Wii Menu, so pick a smaller format for its pictures.`); }
/* A disc's opening.bnr: the banner content with IMET at 0x40. A WAD's content 0 usually has 0x40 more bytes in front, which are dropped.
   edit as for writeApp. */
function writeBnr(app, edit) {
  const full = writeApp(app, edit); checkIcon(parseApp(full), app);
  const cut = Math.max(0, app.im - 0x40), d = full.slice(cut), end = app.base - cut, sum = from => { const h = d.slice(from, end); h.fill(0, h.length - 16); return md5(h); };
  if (app.sumFrom < cut) d.set(sum(0), end - 16); // the checksum covered bytes that are gone now
  const back = parseApp(d); if (!same(sum(back.sumFrom), d.subarray(end - 16, end))) throw new Error('The finished .bnr didn’t read back correctly.');
  return d;
}

// ---------- what the channel starts ----------
const SLOT = 'FORWARDER-PATH:', ROOM = 1007, PATH = /^(?:(?:%s|[a-z]+\d?):)?(\/[^%:*?"<>|\\]+\.(?:dol|elf))$/i;
/* Does this program look like a forwarder? Ours keeps its paths in a marked slot; others usually have theirs as plain text somewhere inside.
   Returns null, or {own: true, path, steps, quiet, end} for ours, or {own: false, path} for others. Only for showing: other programs are never edited. */
function findForwarder(w) {
  for (const { index, data: d } of w.contents) if (index) {
    const own = indexOf(d, SLOT); if (own < 0) continue; const lines = cstr(d, own + 16, ROOM).split('\n').filter(Boolean), steps = lines.filter(s => s.includes('/')); return { own: true, path: steps[0], steps, quiet: lines.includes('quiet'), end: (lines.find(s => s.startsWith('end:')) || 'end:menu').slice(4) };
  }
  for (const { index, data: d } of w.contents) if (index) for (let i = 0; i < d.length; i++) {
    if (d[i] < 32 || d[i] > 126) continue; let e = i; while (e < d.length && d[e] >= 32 && d[e] <= 126) e++;
    if (d[e] === 0 && e - i > 6 && e - i < 240) { const s = cstr(d, i, e - i), k = s.search(/(?:%s|sd|usb\d?|fat):\/|\/apps\//i), m = k >= 0 && PATH.exec(s.slice(k)); if (m) return { own: false, path: m[1] }; } // (a stray printable byte can sit in front of a string)
    i = e;
  }
  return null;
}
// steps: 'sd:/x', 'usb:/x' or '/x' (SD, then USB), tried in order; quiet: skip the error text; end: 'menu', 'hbc', 'back' or 'off'
function bundledForwarder({ steps, quiet, end }) {
  const d = Uint8Array.from(atob(WC.FORWARDER_DOL), c => c.charCodeAt(0)), at = indexOf(d, SLOT) + 16, s = [...steps, ...(quiet ? ['quiet'] : []), 'end:' + end].join('\n');
  if (s.length > ROOM) throw new Error('Those paths are too long together.'); d.fill(0, at, at + ROOM + 1); d.set(ascii(s), at); return d;
}
function checkPath(p) {
  if (!p) return 'Enter the file this channel should start.';
  if (!/^\//.test(p)) return 'Start the path with a slash, like /apps/myapp/boot.dol.';
  if (!/^[\x20-\x7e]+$/.test(p)) return 'Use plain letters, numbers and symbols only.';
  if (/[%:*?"<>|\\]/.test(p)) return 'These can’t be used in a path: % : * ? " < > | \\';
  if (!/[^/]\.(dol|elf)$/i.test(p)) return 'The file must end in .dol or .elf.';
  if (p.length > 230) return 'That path is too long.';
  return '';
}

const checkSteps = steps => steps.length ? steps.map(s => checkPath(s.replace(/^(sd|usb):/, ''))).find(Boolean) || '' : 'Add at least one file for this channel to start.';
// Check a .dol and make it startable as a channel. The Wii starts a channel at 0x3400, while homebrew starts elsewhere,
// so add a one-instruction section there that branches to the program's own start.
function channelDol(d) {
  if (cstr(d, 0, 4) === '\x7fELF') throw new Error('That’s an .elf file. A channel needs the .dol version of the program.');
  const v = view(d), phys = a => a & 0x3fffffff, secs = [];
  if (d.length < 0x100) throw new Error('That isn’t a .dol program.');
  for (let i = 0; i < 18; i++) { const s = { i, off: v.getUint32(4 * i), addr: v.getUint32(0x48 + 4 * i), size: v.getUint32(0x90 + 4 * i) }; if (s.size) { if (s.off < 0x100 || s.off + s.size > d.length) throw new Error('That isn’t a .dol program, or the file is cut short.'); secs.push(s); } }
  const entry = v.getUint32(0xe0), has = a => secs.some(s => phys(a) >= phys(s.addr) && phys(a) < phys(s.addr) + s.size);
  if (!secs.length || !has(entry)) throw new Error('That isn’t a .dol program.');
  if (phys(entry) === 0x3400) return { data: d, hooked: false };
  const free = [0, 1, 2, 3, 4, 5, 6].find(i => !v.getUint32(0x90 + 4 * i)), jump = phys(entry) - 0x3400;
  if (free === undefined || jump <= 0 || jump >= 0x2000000 || secs.some(s => phys(s.addr) < 0x3420 && phys(s.addr) + s.size > 0x3400)) throw new Error('This program’s memory layout can’t be started from a channel.');
  const at = align(d.length, 32), o = new Uint8Array(at + 32), n = view(o); o.set(d);
  n.setUint32(at, (0x48000000 | jump) >>> 0); n.setUint32(4 * free, at); n.setUint32(0x48 + 4 * free, 0x80003400); n.setUint32(0x90 + 4 * free, 32); n.setUint32(0xe0, 0x80003400);
  return { data: o, hooked: true };
}

// The program inside a WAD: the biggest content that is a .dol (the others are usually a small loader and the banner).
function wadDol(w) {
  const ok = w.contents.filter(c => c.index).filter(c => { try { channelDol(c.data); return true; } catch { return false; } }).sort((a, b) => b.data.length - a.data.length); return ok.length ? ok[0].data : null;
}

/* The whole program of another channel: whatever it starts first, all its other files, and the IOS and hardware access they expect.
   Only its banner (content 0) is left out. */
function programFrom(w) {
  const contents = w.contents.filter(c => c.index), first = contents.find(c => c.index === w.boot); if (!first) throw new Error('There’s no program in that WAD.');
  try { channelDol(first.data); } catch { throw new Error('That WAD doesn’t start like a channel (it may be a system file or a game add-on).'); }
  return { contents, boot: w.boot, ios: w.ios, access: view(w.tmd).getUint32(0x1d8) };
}

/* Build the finished WAD. edit = {id, names, parts: {banner, icon, sound}, ios, program}.
   program = {mode: 'keep'}                          the WAD's own program, untouched
           | {mode: 'forwarder', steps, quiet, end}    this site's basic forwarder instead
           | {mode: 'custom', dol}                    the given .dol instead
           | {mode: 'channel', from}                  another channel's whole program, from programFrom() */
function build(w, app, edit) {
  if (!/^[A-Z0-9]{4}$/.test(edit.id) && edit.id !== w.id) throw new Error('The ID must be 4 letters or numbers.');
  const pr = edit.program, out = { ...w, id: edit.id, tid: w.tid.slice(), tmd: w.tmd.slice() }, zero = w.contents.find(c => c.index === 0);
  if (pr.mode === 'forwarder') { const bad = checkSteps(pr.steps); if (bad) throw new Error(bad); }
  const data0 = writeApp(app, edit); checkIcon(parseApp(data0), app);
  if (pr.mode === 'keep') out.contents = w.contents.map(c => c === zero ? { ...c, data: data0 } : c);
  else if (pr.mode === 'channel') {
    const { contents, boot, ios, access } = pr.from, t = view(out.tmd); let cid = zero.cid; while (contents.some(c => c.cid === cid)) cid++; // (file numbers must differ; the Wii finds the banner by its index, 0)
    out.contents = [{ ...zero, cid, data: data0 }, ...contents]; out.boot = boot; t.setUint32(0x184, 1); t.setUint32(0x188, ios); t.setUint32(0x1d8, access);
  } else {
    if (pr.mode === 'custom' && !pr.dol) throw new Error('Choose the .dol this channel should run.');
    const prog = pr.mode === 'custom' ? channelDol(pr.dol).data : bundledForwarder(pr);
    out.contents = [{ cid: 0, index: 0, type: 1, data: data0 }, { cid: 1, index: 1, type: 1, data: prog }]; out.boot = 1;
    const t = view(out.tmd); out.tid.set([0, 1, 0, 1]); // settings known to run on a real Wii
    t.setUint32(0x184, 1); t.setUint32(0x188, 58); t.setUint32(0x194, 1); t.setUint16(0x19c, 3); t.setUint32(0x1d8, 1);
  }
  if (edit.ios) view(out.tmd).setUint32(0x188, edit.ios);
  const bytes = writeWad(out), back = parseWad(bytes); parseApp(back.contents.find(c => c.index === 0).data); // read it back: every checksum must hold
  if (back.id !== edit.id || back.contents.some((c, i) => !same(c.data, out.contents[i].data))) throw new Error('The finished WAD didn’t read back correctly.');
  if (pr.mode === 'forwarder') { const f = findForwarder(back); if (!f || f.steps.join() !== pr.steps.join() || f.end !== pr.end) throw new Error('The finished WAD didn’t read back correctly.'); }
  return bytes;
}

Object.assign(WC, { align, view, concat, padTo, same, ascii, cstr, indexOf, sha1, md5, aes, lz77, unlz77, u8, u8Replace, u8Build, u8Update, partFrom, imd5, wadDol, parseWad, writeWad, parseApp, writeApp, writeBnr, findForwarder, checkPath, checkSteps, channelDol, programFrom, build, LANGS, ICON_LIMIT });
})();
