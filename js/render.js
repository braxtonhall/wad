// Draw a scene with WebGL2, turning each material's TEV setup (the Wii's colour-mixing stages) into a small shader.
(() => {
const VS = `#version 300 es
layout(location=0) in vec2 pos; layout(location=1) in vec4 col; layout(location=2) in vec2 uv0; layout(location=3) in vec2 uv1; layout(location=4) in vec2 uv2; layout(location=5) in vec2 uv3;
uniform vec4 m0,m1; uniform vec2 screen; out vec4 vcol; out vec2 vuv[4];
void main(){ vec2 p=vec2(dot(m0,vec4(pos,0.,1.)),dot(m1,vec4(pos,0.,1.))); gl_Position=vec4(p/screen*2.,0.,1.); vcol=col; vuv[0]=uv0; vuv[1]=uv1; vuv[2]=uv2; vuv[3]=uv3; }`;
const CMP = ['false', 'A<R', 'A==R', 'A<=R', 'A>R', 'A!=R', 'A>=R', 'true'];
function fragment(m) {
  const swap = i => m.swap ? [0, 2, 4, 6].map(b => 'rgba'[m.swap[i] >> b & 3]).join('') : ['rgba', 'rrra', 'ggga', 'bbba'][i], N = m.maps.length;
  let s = `#version 300 es
precision highp float; in vec4 vcol; in vec2 vuv[4]; out vec4 o; uniform sampler2D tex[4]; uniform vec4 reg[4]; uniform vec4 K[4]; uniform vec3 tm[8]; uniform vec4 matCol; uniform float ga;
vec2 tc(int i){ vec3 p=vec3(i<4?vuv[i]:vuv[0],1.); return vec2(dot(tm[2*i],p),dot(tm[2*i+1],p)); }
void main(){ vec4 r0=reg[0],r1=reg[1],r2=reg[2],prev=vec4(0.),T=vec4(1.),R,ras=vec4(${m.matSrc[0] ? 'vcol.rgb' : 'matCol.rgb'},${m.matSrc[1] ? 'vcol.a' : 'matCol.a'}*ga); vec3 a,b,c,d,k; float aa,ab,ac,ad,ka;\n`;
  const tex = (map, gen) => { const g = m.gens[gen], id = g ? (g.src >= 4 && g.src < 8 ? g.src - 4 : 0) : gen; let srt = g ? (g.mtx - 30) / 3 : gen; if (!(srt >= 0 && srt < m.srts.length)) srt = 3; return `texture(tex[${Math.min(map, 3)}],vec2(dot(tm[${2 * Math.min(srt, 3)}],vec3(vuv[${id}],1.)),dot(tm[${2 * Math.min(srt, 3) + 1}],vec3(vuv[${id}],1.))))`; };
  if (!m.tev.length) {
    if (!N) s += `prev=r1*ras;`;
    else { s += `T=${tex(0, 0)};`; for (let i = 1; i < Math.min(N, 4); i++) s += `T=mix(T,${tex(i, i)},K[3][${i - 1}]);`; s += `prev=mix(r0,r1,T)*ras;`; }
  } else {
    const CA = ['prev.rgb', 'prev.aaa', 'r0.rgb', 'r0.aaa', 'r1.rgb', 'r1.aaa', 'r2.rgb', 'r2.aaa', 'T.rgb', 'T.aaa', 'R.rgb', 'R.aaa', 'vec3(1.)', 'vec3(.5)', 'k', 'vec3(0.)'], AA = ['prev.a', 'r0.a', 'r1.a', 'r2.a', 'T.a', 'R.a', 'ka', '0.'], REG = ['prev', 'r0', 'r1', 'r2'];
    const konst = (x, alpha) => x < 8 ? (alpha ? `${(8 - x) / 8}` : `vec3(${((8 - x) / 8).toFixed(3)})`).replace(/^1$/, '1.') : x >= 16 ? `K[${x & 3}].${alpha ? 'rgba'[x - 16 >> 2] : 'rgba'[x - 16 >> 2].repeat(3)}` : x >= 12 && !alpha ? `K[${x & 3}].rgb` : alpha ? '0.' : 'vec3(0.)';
    for (const t of m.tev) {
      const map = t[2] | (t[3] & 1) << 8, ras = t[1];
      s += `T=${map < N ? `(${tex(map, t[0] === 255 ? 0 : t[0])}).${swap(t[3] >> 3 & 3)}` : 'vec4(1.)'};R=${ras === 4 || ras < 4 ? `ras.${swap(t[3] >> 1 & 3)}` : 'vec4(0.)'};k=${konst(t[7] >> 3, false)};ka=${konst(t[11] >> 3, true)};\n`;
      const [ca, cb, cc, cd] = [t[4] & 15, t[4] >> 4, t[5] & 15, t[5] >> 4].map(i => CA[i]), [xa, xb, xc, xd] = [t[8] & 15, t[8] >> 4, t[9] & 15, t[9] >> 4].map(i => AA[i & 7]);
      s += `a=clamp(${ca},0.,1.);b=clamp(${cb},0.,1.);c=clamp(${cc},0.,1.);d=${cd};aa=clamp(${xa},0.,1.);ab=clamp(${xb},0.,1.);ac=clamp(${xc},0.,1.);ad=${xd};\n`;
      const mix = (op, a, b, c, d, one) => {
        const f = op & 15, bias = op >> 4 & 3, sc = [1, 2, 4, .5][op >> 6 & 3];
        if (f < 2) return `(${d}${f ? '-' : '+'}mix(${a},${b},${c})${['', '+.5', '-.5', ''][bias]})*${sc.toFixed(1)}`;
        const eq = f & 1, q = '1./255.', z = one ? '0.' : 'vec3(0.)', w = { 8: 1, 10: 2, 12: 3 }[f & 14]; if (w) { const val = v => `dot(floor(${v}.rgb*255.+.5),vec3(1.,${w > 1 ? '256.' : '0.'},${w > 2 ? '65536.' : '0.'}))`; return `${d}+((${val('a')}${eq ? '==' : '>'}${val('b')})?${c}:${z})`; }
        return one ? `${d}+((${eq ? `abs(${a}-${b})<${q}` : `${a}>${b}`})?${c}:0.)` : `${d}+${c}*${eq ? 'vec3(lessThan(abs(a-b),vec3(1./255.)))' : 'vec3(greaterThan(a,b))'}`;
      };
      const rc = REG[t[7] >> 1 & 3], ra = REG[t[11] >> 1 & 3]; s += `{vec3 nc=${mix(t[6], 'a', 'b', 'c', 'd', false)};float na=${mix(t[10], 'aa', 'ab', 'ac', 'ad', true)};${rc}.rgb=${t[7] & 1 ? 'clamp(nc,0.,1.)' : 'clamp(nc,-4.,4.)'};${ra}.a=${t[11] & 1 ? 'clamp(na,0.,1.)' : 'clamp(na,-4.,4.)'};}\n`;
    }
  }
  if (m.alphaTest) { const [c0, c1, op, r0, r1] = m.alphaTest, e = (c, r) => `(${CMP[c].replace('A', 'q').replace('R', r.toFixed(1))})`; s += `float q=floor(clamp(prev.a,0.,1.)*255.+.5);if(!(${[`${e(c0, r0)}&&${e(c1, r1)}`, `${e(c0, r0)}||${e(c1, r1)}`, `${e(c0, r0)}!=${e(c1, r1)}`, `${e(c0, r0)}==${e(c1, r1)}`][op & 3]}))discard;`; }
  return s + 'o=clamp(prev,0.,1.);}';
}

const mul = (a, b) => { const o = new Array(16).fill(0); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) o[r * 4 + c] += a[r * 4 + k] * b[k * 4 + c]; return o; };
function local(x, y, z, rx, ry, rz, sx, sy) {
  const D = Math.PI / 180, [a, b, c] = [rx * D, ry * D, rz * D], ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cc = Math.cos(c), sc = Math.sin(c);
  return [cc * cb * sx, (cc * sb * sa - sc * ca) * sy, cc * sb * ca + sc * sa, x, sc * cb * sx, (sc * sb * sa + cc * ca) * sy, sc * sb * ca - cc * sa, y, -sb * sx, cb * sa * sy, cb * ca, z, 0, 0, 0, 1];
}
const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

class Renderer {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext('webgl2', { alpha: false, antialias: true, preserveDrawingBuffer: true }); this.canvas = canvas; if (!gl) throw new Error('This browser can’t show the preview (it needs WebGL 2).');
    this.programs = new Map(); this.textures = new Map(); this.texts = new Map(); this.buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); [[0, 2, 0], [1, 4, 8], [2, 2, 24], [3, 2, 32], [4, 2, 40], [5, 2, 48]].forEach(([i, n, o]) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 56, o); });
    this.white = this.upload({ w: 1, h: 1, data: new Uint8ClampedArray([255, 255, 255, 255]) }); gl.enable(gl.BLEND);
  }
  upload(img) { const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, img.w, img.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength)); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); return { t, w: img.w, h: img.h }; }
  setScene(S, images) { const gl = this.gl; for (const x of [...this.textures.values(), ...this.texts.values()]) gl.deleteTexture(x.t); this.textures.clear(); this.texts.clear(); this.S = S; for (const t of S.textures) if (images[t.path]) this.textures.set(t.name.toLowerCase(), this.upload(images[t.path])); }
  setTexture(name, img) { const k = name.toLowerCase(), old = this.textures.get(k); if (old) this.gl.deleteTexture(old.t); this.textures.set(k, this.upload(img)); }
  program(m) {
    const src = fragment(m); let p = this.programs.get(src); if (p) return p; const gl = this.gl, pr = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, src]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) console.error(m.name, gl.getShaderInfoLog(h), s); gl.attachShader(pr, h); }
    gl.linkProgram(pr); p = { pr }; for (const u of ['m0', 'm1', 'screen', 'tex', 'reg', 'K', 'tm', 'matCol', 'ga']) p[u] = gl.getUniformLocation(pr, u); this.programs.set(src, p); return p;
  }
  text(n, w, h) {
    const key = n.name + n.text; let t = this.texts.get(key); if (t) return t; const k = 3, c = document.createElement('canvas'); c.width = Math.max(1, Math.min(2048, w * k)); c.height = Math.max(1, Math.min(2048, h * k)); const g = c.getContext('2d'); g.scale(k, k);
    const lines = n.text.split('\n'), size = n.font[1] || 20, line = size + n.space[1]; g.font = `500 ${size * .92}px "Hiragino Maru Gothic ProN","Arial Rounded MT Bold","Varela Round",sans-serif`; g.fillStyle = '#fff'; g.textBaseline = 'middle';
    const ho = n.textOrigin % 3, vo = n.textOrigin / 3 | 0, H = line * lines.length, y0 = vo === 0 ? 0 : vo === 1 ? (h - H) / 2 : h - H; g.textAlign = ['left', 'center', 'right'][ho]; lines.forEach((s, i) => g.fillText(s, [0, w / 2, w][ho], y0 + line * (i + .5)));
    t = this.upload({ w: c.width, h: c.height, data: g.getImageData(0, 0, c.width, c.height).data }); this.texts.set(key, t); return t;
  }
  // view = {w, h: layout units across the picture, wide, lang}
  draw(frame, view) {
    const gl = this.gl, S = this.S, V = WC.layoutValues(S, frame, view.exact); this.placed = new Map(); gl.viewport(0, 0, this.canvas.width, this.canvas.height); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); this.view = view; this.V = V;
    this.hidden = new Set(); if (S.langs.length > 1) { const mine = new Set(S.langGroups.filter(g => WC.LANG_GROUPS[g.name] === view.lang).flatMap(g => g.panes)); for (const g of S.langGroups) for (const p of g.panes) if (!mine.has(p)) this.hidden.add(p); }
    for (const n of view.hide || []) this.hidden.add(n);
    if (S.layout.root) this.pane(S.layout.root, ID, 1, false);
  }
  pane(n, M, ga, inherit) {
    const A = this.V.get('p:' + n.name) || {}, g = (k, d) => A[k] ?? d, s = n.srt.map((v, i) => g('RLPA0.' + i, v)); if (!g('RLVI0.0', n.flag & 1) || this.hidden.has(n.name)) return;
    const own = Math.max(0, Math.min(255, g('RLVC0.16', n.alpha))) / 255, a = inherit ? own * ga : own, adj = this.view.wide && n.flag & 4 ? 608 / 832 : 1, m = mul(M, local(s[0], s[1], s[2], s[3], s[4], s[5], s[6] * adj, s[7]));
    const w = s[8], h = s[9], x = -w * (n.origin % 3) / 2, y = h * (n.origin / 3 | 0) / 2; this.placed.set(n.sec, { n, m, parent: M, x, y, w, h, a }); // where things ended up, for the editor
    if (a > 0) {
      const vtx = n.vtx && n.vtx.map((v, i) => g('RLVC0.' + i, v) / 255), one = [0, 0, 1, 0, 0, 1, 1, 1];
      if (n.type === 'pic1') this.quad(n.mat, m, a, x, y, w, h, vtx, n.uv.length ? n.uv : [one]);
      if (n.type === 'txt1' && n.text) this.quad(n.mat, m, a, x, y, w, h, vtx, [one], this.text(n, w, h));
      if (n.type === 'wnd1') this.window(n, m, a, x, y, w, h, vtx);
    }
    const inh = inherit || !!(n.flag & 2); for (const k of n.kids) this.pane(k, m, inh ? a : 1, inh);
  }
  window(n, m, a, x, y, w, h, vtx) {
    const size = f => { const mt = this.S.layout.mats[f.mat], t = mt && mt.maps[0] && this.texOf(mt, 0); return t ? [t.w, t.h] : [0, 0]; }, F = n.frames, white = new Array(16).fill(1), all = F.map(size), c = i => all[i] || all[0] || [0, 0];
    const lt = c(0), rt = F.length > 1 ? c(1) : lt, lb = F.length > 2 ? c(2) : lt, rb = F.length > 3 ? c(3) : lt, [l, r, t, b] = n.inflate;
    this.quad(n.mat, m, a, x + (F.length ? lt[0] : 0) - l, y - (F.length ? lt[1] : 0) + t, w - (F.length ? lt[0] + rt[0] : 0) + l + r, h - (F.length ? lt[1] + lb[1] : 0) + t + b, vtx, n.uv.length ? n.uv : [[0, 0, 1, 0, 0, 1, 1, 1]]);
    if (!F.length || !lt[0]) return;
    // each corner texture stretches along one side: top-left covers the top, top-right the right, and so on around
    const one = F.length === 1, part = (i, z, X, Y, W, H, fx, fy) => { if (W <= 0 || H <= 0) return; const u = W / z[0], v = H / z[1], u0 = fx ? u : 0, u1 = fx ? 0 : u, v0 = fy ? v : 0, v1 = fy ? 0 : v; this.quad((F[i] || F[0]).mat, m, a, X, Y, W, H, white, [[u0, v0, u1, v0, u0, v1, u1, v1]]); };
    const fx = i => one ? i & 1 : (F[i] || F[0]).flip & 1, fy = i => one ? i >> 1 : (F[i] || F[0]).flip >> 1 & 1;
    part(0, lt, x, y, w - rt[0], lt[1], fx(0), fy(0)); part(1, rt, x + w - rt[0], y, rt[0], h - rb[1], fx(1), fy(1)); part(3, rb, x + lb[0], y - h + rb[1], w - lb[0], rb[1], fx(3), fy(3)); part(2, lb, x, y - lt[1], lb[0], h - lt[1], fx(2), fy(2));
  }
  texOf(m, i) { const A = this.V.get('m:' + m.name) || {}, mp = m.maps[i], name = A[`RLTP${i}.0`] ?? this.S.layout.tex[mp.tex]; return name && this.textures.get(name.toLowerCase()); }
  quad(mi, M, ga, x, y, w, h, vtx, uv, textTex) {
    let m = this.S.layout.mats[mi]; if (!m) return; const gl = this.gl, A = this.V.get('m:' + m.name) || {}; if (textTex && !m.maps.length) m = m.asText || (m.asText = { ...m, maps: [{ tex: 0, s: 0, t: 0 }], gens: [] });
    const p = this.program(m), c = (k, base) => A['RLMC0.' + k] ?? base; gl.useProgram(p.pr);
    const V = []; [[x, y], [x + w, y], [x, y - h], [x + w, y - h]].forEach(([X, Y], i) => { V.push(X, Y, ...vtx.slice(4 * i, 4 * i + 4)); for (let k = 0; k < 4; k++) { const u = uv[k] || uv[0]; V.push(u[2 * i], u[2 * i + 1]); } }); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(V), gl.STREAM_DRAW);
    gl.uniform4f(p.m0, M[0], M[1], M[2], M[3]); gl.uniform4f(p.m1, M[4], M[5], M[6], M[7]); gl.uniform2f(p.screen, this.view.w, this.view.h); gl.uniform1f(p.ga, ga);
    gl.uniform4fv(p.reg, [...m.regs.map((v, i) => c(4 + i, v) / 255), 0, 0, 0, 0]); gl.uniform4fv(p.K, m.k.map((v, i) => c(16 + i, v) / 255)); gl.uniform4fv(p.matCol, m.matCol.map((v, i) => c(i, v) / 255));
    const tm = []; for (let i = 0; i < 4; i++) { const b = i < 3 || m.srts[3] ? m.srts[i] : null; if (!b) { tm.push(1, 0, 0, 0, 1, 0); continue; } const [tx, ty, r, sx, sy] = b.map((v, k) => A[`RLTS${i}.${k}`] ?? v), R = r * Math.PI / 180, a = Math.cos(R) * sx, bb = -Math.sin(R) * sy, cc = Math.sin(R) * sx, d = Math.cos(R) * sy; tm.push(a, bb, tx + .5 - .5 * (a + bb), cc, d, ty + .5 - .5 * (cc + d)); }
    gl.uniform3fv(p.tm, tm); gl.uniform1iv(p.tex, [0, 1, 2, 3]);
    for (let i = 0; i < 4; i++) { const mp = m.maps[i], t = i === 0 && textTex || mp && this.texOf(m, i) || this.white; gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t.t); const W = [gl.CLAMP_TO_EDGE, gl.REPEAT, gl.MIRRORED_REPEAT, gl.CLAMP_TO_EDGE]; gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, W[mp ? mp.s : 0]); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, W[mp ? mp.t : 0]); }
    const b = m.blend || [1, 4, 5, 0], SF = [gl.ZERO, gl.ONE, gl.DST_COLOR, gl.ONE_MINUS_DST_COLOR, gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.DST_ALPHA, gl.ONE_MINUS_DST_ALPHA], DF = [gl.ZERO, gl.ONE, gl.SRC_COLOR, gl.ONE_MINUS_SRC_COLOR, ...SF.slice(4)];
    if (b[0] === 1) { gl.blendEquation(gl.FUNC_ADD); gl.blendFuncSeparate(SF[b[1] & 7], DF[b[2] & 7], gl.ZERO, gl.ONE); } else if (b[0] === 3) { gl.blendEquation(gl.FUNC_REVERSE_SUBTRACT); gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE); } else { gl.blendEquation(gl.FUNC_ADD); gl.blendFuncSeparate(gl.ONE, gl.ZERO, gl.ZERO, gl.ONE); }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
WC.Renderer = Renderer;
})();
