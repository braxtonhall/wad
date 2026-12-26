// .zip files, for saved projects. Writes them uncompressed; reads compressed ones too, in case someone unpacked a project and zipped it again.
(() => {
const { view, concat } = WC;
const T = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? n >>> 1 ^ 0xedb88320 : n >>> 1; return n; }), crc = d => { let c = -1; for (const b of d) c = T[(c ^ b) & 255] ^ c >>> 8; return ~c >>> 0; };
function zip(list) { // [[name, data]]
  const out = [], dir = []; let at = 0;
  for (const [name, data] of list) { const n = new TextEncoder().encode(name), h = new Uint8Array(30 + n.length), v = view(h), c = crc(data); v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x800, true); v.setUint16(12, 0x21, true); v.setUint32(14, c, true); v.setUint32(18, data.length, true); v.setUint32(22, data.length, true); v.setUint16(26, n.length, true); h.set(n, 30); const e = new Uint8Array(46 + n.length), w = view(e); w.setUint32(0, 0x02014b50, true); w.setUint16(4, 20, true); e.set(h.subarray(4, 30), 6); w.setUint32(42, at, true); e.set(n, 46); out.push(h, data); dir.push(e); at += h.length + data.length; }
  const d = concat(dir), z = new Uint8Array(22), v = view(z); v.setUint32(0, 0x06054b50, true); v.setUint16(8, dir.length, true); v.setUint16(10, dir.length, true); v.setUint32(12, d.length, true); v.setUint32(16, at, true); return concat([...out, d, z]);
}
const isZip = d => d[0] === 0x50 && d[1] === 0x4b && d[2] === 3 && d[3] === 4;
async function unzip(d) { // Map of name -> data
  const v = view(d), files = new Map(), bad = () => new Error('This .zip is damaged.'); let e = d.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw bad();
  try {
    for (let n = v.getUint16(e + 10, true), p = v.getUint32(e + 16, true); n--;) {
      if (v.getUint32(p, true) !== 0x02014b50) throw bad();
      const how = v.getUint16(p + 10, true), sum = v.getUint32(p + 16, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true), name = new TextDecoder().decode(d.subarray(p + 46, p + 46 + nl)).normalize(); p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
      if (name.endsWith('/')) continue; const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true); let data = d.subarray(from, from + size);
      if (how === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); else if (how) throw bad();
      if (crc(data) !== sum) throw bad(); files.set(name, data);
    }
  } catch { throw bad(); }
  return files;
}
Object.assign(WC, { zip, unzip, isZip });
})();
