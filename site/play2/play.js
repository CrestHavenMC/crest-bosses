/* Runs beside the page: unpacks a place, works out its light and turns blocks into triangles, 16x16x16 at a time. */
const crestWorker = () => {
  let blocks, P, W, H, D, PW, PXZ, vox, light, N, mapA, occA, opA, job = 0;
  const unpack = async s => {
    const b = Uint8Array.from(atob(s), c => c.charCodeAt(0));
    return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  };
  const at = (x, y, z) => (y + 1) * PXZ + (z + 1) * PW + x + 1;

  const place = async (text, pick) => {
    const raw = await unpack(text), dv = new DataView(raw.buffer), n = dv.getUint32(0, true), h = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + n))), base = 4 + n;
    const part = r => raw.subarray(base + r[0], base + r[0] + r[1]);
    [W, H, D] = h.dim; PW = W + 2; PXZ = PW * (D + 2); N = PXZ * (H + 2);
    // local numbers: 0 is "never seen", counted as rock; the rest are h.pal + 1
    vox = new Uint16Array(N);
    const put = (r, x0, y0, z0, w, hh, d) => {
      const b = part(r), m = b.length / 2; let i = 0;
      for (let y = 0; y < hh; y++) for (let z = 0; z < d; z++) { let o = at(x0, y0 + y, z0 + z); for (let x = 0; x < w; x++, i++, o++) vox[o] = h.pal[b[i] | b[i + m] << 8] + 1 }
    };
    put(h.vox, 0, 0, 0, W, H, D);
    const rooms = {}; h.rooms.forEach(r => (rooms[r.room] ||= []).push(r)); h.now = [];
    for (const k in rooms) {
      // coral_reef: a block of its third stone hangs in the way of the first jump, which the test player never landed
      const l = rooms[k].filter(r => r.name != 'coral_reef'), r = l[Math.floor((pick[k] ?? Math.random()) * l.length) % l.length]; h.now.push(r.name);
      r.at.forEach((b, i) => put(r.vox[i], b[0] - h.box[0], b[1] - h.box[1], b[2] - h.box[2], b[3] - b[0] + 1, b[4] - b[1] + 1, b[5] - b[2] + 1));
    }
    const top = blocks.length + 1;           // open sky over the roof
    for (let i = (H + 1) * PXZ; i < N; i++) vox[i] = 1;
    const solid = new Uint8Array(N);         // for the page: 0 rock, else block number + 1 needs 16 bits, so the grid itself goes over
    light = new Uint8Array(N); lamps();
    const grid = vox.slice(), glow = light.slice(), rest = raw.slice(base);
    postMessage({ t: 'place', h, grid, glow, rest, dim: [W, H, D] }, [grid.buffer, glow.buffer, rest.buffer]);
    P = h; const me = ++job; mesh(me);
  };

  /** Light spreads from lamps (low half of each byte) and from the open sky (high half), one step weaker per block. */
  const lamps = () => {
    const q = new Int32Array(N), step = [1, -1, PW, -PW, PXZ, -PXZ];
    let a = 0, b = 0;
    for (let i = 0; i < N; i++) { const l = vox[i] && blocks[vox[i] - 1].l; if (l) { light[i] = l; q[b++] = i } }
    const run = (sh) => {
      while (a != b) {
        const i = q[a++]; if (a == N) a = 0; const l = light[i] >> sh & 15; if (l < 2) continue;
        for (const s of step) { const j = i + s; if (j < 0 || j >= N) continue; const v = vox[j]; if (!v) continue; const o = opA[v]; if (o > 14) continue;
          const k = l - (o > 1 ? o : 1); if (k > (light[j] >> sh & 15)) { light[j] = light[j] & ~(15 << sh) | k << sh; q[b++] = j; if (b == N) b = 0 } }
      }
    };
    run(0); a = b = 0;
    for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) for (let y = H; y >= 0; y--) { const i = at(x, y, z), v = vox[i]; if (!v || opA[v]) break; light[i] |= 240; q[b++] = i; if (b == N) b = 0 }
    for (let i = (H + 1) * PXZ; i < N; i++) light[i] |= 240;
    run(4);
  };

  // side: direction, how u and v run, which corner is first. Order: down up north south west east
  const DIR = [[0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1], [-1, 0, 0], [1, 0, 0]], U = [[1, 0, 0], [1, 0, 0], [-1, 0, 0], [1, 0, 0], [0, 0, 1], [0, 0, -1]], V = [[0, 0, -1], [0, 0, 1], [0, -1, 0], [0, -1, 0], [0, -1, 0], [0, -1, 0]];
  const SHADE = [.5, 1, .8, .8, .6, .6], O = 256;
  class Out {
    constructor() { this.n = 0; this.cap = 1024; this.b = new ArrayBuffer(this.cap * 16); this.u = new Uint16Array(this.b); this.c = new Uint8Array(this.b) }
    v(x, y, z, tex, bl, sk, sh, fl, u, v) {
      if (this.n == this.cap) { const o = this.c; this.cap *= 2; this.b = new ArrayBuffer(this.cap * 16); this.u = new Uint16Array(this.b); this.c = new Uint8Array(this.b); this.c.set(o) }
      const i = this.n * 8, j = this.n * 16; this.n++;
      this.u[i] = x * 256 + O; this.u[i + 1] = y * 256 + O; this.u[i + 2] = z * 256 + O; this.u[i + 3] = tex;
      this.c[j + 8] = bl; this.c[j + 9] = sk; this.c[j + 10] = sh * 255; this.c[j + 11] = fl; this.u[i + 6] = u * 1024 + 2048; this.u[i + 7] = v * 1024 + 2048;
    }
    done() { return this.n ? this.b.slice(0, this.n * 16) : null }
  }
  const key = new Int32Array(256), lit = new Int32Array(256 * 4), flat = new Uint8Array(256);
  const section = (sx, sy, sz) => {
    const out = [new Out(), new Out(), new Out()], x0 = sx * 16, y0 = sy * 16, z0 = sz * 16, x1 = Math.min(16, W - x0), y1 = Math.min(16, H - y0), z1 = Math.min(16, D - z0);
    let any = false, open = 0;
    for (let y = 0; y < y1; y++) for (let z = 0; z < z1; z++) for (let x = 0, i = at(x0, y0 + y, z0 + z); x < x1; x++, i++) { if (mapA[vox[i]]) any = true; if (!occA[vox[i]]) open++ }
    if (any) for (let d = 0; d < 6; d++) {
      const [dx, dy, dz] = DIR[d], u = U[d], v = V[d], sd = dx + dy * PXZ + dz * PW, su = u[0] + u[1] * PXZ + u[2] * PW, sv = v[0] + v[1] * PXZ + v[2] * PW, nu = u[0] ? x1 : u[2] ? z1 : y1, nv = v[0] ? x1 : v[2] ? z1 : y1, nd = dx ? x1 : dy ? y1 : z1;
      const ou = u[0] + u[1] + u[2] < 0 ? nu - 1 : 0, ov = v[0] + v[1] + v[2] < 0 ? nv - 1 : 0;
      // solid all through: only its outside can be seen, against the sections beside it
      for (let k = open || dx + dy + dz < 0 ? 0 : nd - 1; k < (open || dx + dy + dz > 0 ? nd : 1); k++) {
        let some = false;
        for (let b = 0; b < nv; b++) for (let a = 0; a < nu; a++) {
          const ca = ou ? ou - a : a, cb = ov ? ov - b : b, m = b * 16 + a; key[m] = 0;
          const x = x0 + (dx ? k : 0) + Math.abs(u[0]) * ca + Math.abs(v[0]) * cb, y = y0 + (dy ? k : 0) + Math.abs(v[1]) * cb, z = z0 + (dz ? k : 0) + Math.abs(u[2]) * ca + Math.abs(v[2]) * cb;
          const i = at(x, y, z), me = vox[i], cl = mapA[me]; if (!cl || cl > 3) continue;
          const j = i + sd, nb = vox[j]; if (occA[nb] || cl > 1 && (nb == me || cl == mapA[nb] && blocks[nb - 1].n == blocks[me - 1].n)) continue;
          const B = blocks[me - 1]; key[m] = 1 + (B.t[d] << 3 | (B.r && B.r[d] ? 4 : 0) | cl - 1); some = true;
          const l0 = light[j]; let same = true;
          for (let c = 0; c < 4; c++) {          // corners in drawing order: start, +v, +v+u, +u
            const pu = c > 1 ? su : -su, pv = c == 1 || c == 2 ? sv : -sv, A = j + pu, C = j + pv, E = A + pv, oa = occA[vox[A]], oc = occA[vox[C]], oe = oa && oc ? 1 : occA[vox[E]];
            const la = oa ? l0 : light[A], lc = oc ? l0 : light[C], le = oe ? l0 : light[E];
            const bl = (l0 & 15) + (la & 15) + (lc & 15) + (le & 15), sk = (l0 >> 4) + (la >> 4) + (lc >> 4) + (le >> 4), ao = oa + oc + oe;
            lit[m * 4 + c] = bl << 16 | sk << 8 | ao; if (c && lit[m * 4 + c] != lit[m * 4]) same = false;
          }
          flat[m] = same;
        }
        if (!some) continue;
        for (let b = 0; b < nv; b++) for (let a = 0; a < nu; a++) {
          const m = b * 16 + a, q = key[m]; if (!q) continue;
          let w = 1, h = 1;
          if (flat[m]) {
            const L = lit[m * 4], ok = o => key[o] == q && flat[o] && lit[o * 4] == L;
            while (a + w < nu && ok(m + w)) w++;
            grow: while (b + h < nv) { for (let e = 0; e < w; e++) if (!ok(m + h * 16 + e)) break grow; h++ }
          }
          for (let f = 0; f < h; f++) for (let e = 0; e < w; e++) key[m + f * 16 + e] = 0;
          const t = q - 1 >> 3, r = q - 1 & 4, cl = q - 1 & 3, o = out[cl];
          // the first corner in block units
          const sgn = (s, n, c) => s < 0 ? n - c : c, X = x0 + (dx ? k + (dx > 0) : u[0] ? sgn(u[0], nu, a) : sgn(v[0], nv, b)), Y = y0 + (dy ? k + (dy > 0) : sgn(v[1], nv, b)), Z = z0 + (dz ? k + (dz > 0) : u[2] ? sgn(u[2], nu, a) : sgn(v[2], nv, b));
          const g = [0, 1, 2, 3].map(c => lit[m * 4 + c]), br = c => (g[c] >> 16) / 60 + (g[c] >> 8 & 255) / 60 - (g[c] & 255) * .5, turn = br(0) + br(2) < br(1) + br(3) ? 1 : 0;
          const lap = !cl ? 1 / 128 : 0;     // full blocks reach a hair over their neighbours, or the sky glints through the seams
          for (let n = 0; n < 4; n++) {
            const c = n + turn & 3, iu = c > 1 ? w : 0, iv = c == 1 || c == 2 ? h : 0, l = g[c];
            const gu = iu + (iu ? lap : -lap), gv = iv + (iv ? lap : -lap);
            o.v(X + u[0] * gu + v[0] * gv, Y + v[1] * gv, Z + u[2] * gu + v[2] * gv, t, (l >> 16) * 4, (l >> 8 & 255) * 4, SHADE[d] * (1 - .2 * (l & 255)), 0, r ? iv : iu, r ? iu : iv);
          }
        }
      }
    }
    if (any) for (let y = 0; y < y1; y++) for (let z = 0; z < z1; z++) for (let x = 0, i = at(x0, y0 + y, z0 + z); x < x1; x++, i++) {
      const me = vox[i], cl = mapA[me]; if (cl < 4) continue; const B = blocks[me - 1], X = x0 + x, Y = y0 + y, Z = z0 + z;
      if (B.q) {
        let l = light[i]; if (!(l & 15) || !(l >> 4)) for (const s of [1, -1, PW, -PW, PXZ, -PXZ]) { const k = light[i + s]; if ((k & 15) - 1 > (l & 15)) l = l & 240 | (k & 15) - 1; if ((k >> 4) - 1 > l >> 4) l = l & 15 | (k >> 4) - 1 << 4 }
        for (const q of B.q) {
          if (q[2] < 6 && occA[vox[i + DIR[q[2]][0] + DIR[q[2]][1] * PXZ + DIR[q[2]][2] * PW]]) continue;
          let L = l; if (q[2] < 6) { const k = light[i + DIR[q[2]][0] + DIR[q[2]][1] * PXZ + DIR[q[2]][2] * PW]; L = Math.max(l & 15, k & 15) | Math.max(l >> 4, k >> 4) << 4 }
          const sh = q[1] == 6 ? 1 : SHADE[q[1]], glow = own.has(q[0]) ? 255 : 0, o = own.get(q[0]) == 3 ? out[2] : out[1];
          for (let s = 0; s < (q[3] ? 2 : 1); s++) for (let n = 0; n < 4; n++) { const e = 4 + (s ? 3 - n : n) * 5; o.v(X + q[e] / 16, Y + q[e + 1] / 16, Z + q[e + 2] / 16, q[0], glow == 255 && own.get(q[0]) != 3 ? 240 : (L & 15) * 16, (L >> 4) * 16, sh, 0, q[e + 3] / 16, q[e + 4] / 16) }
        }
      }
      if (B.w) fluid(out, B, i, X, Y, Z);
    }
    return { a: out[0].done(), b: out[1].done(), c: out[2].done(), vis: open && rooms(x0, y0, z0, x1, y1, z1, open) };
  };
  const wet = (i, w) => vox[i] && blocks[vox[i] - 1].w == w, high = (i, w) => { if (!wet(i, w)) return -1; if (wet(i + PXZ, w)) return 1; const h = blocks[vox[i] - 1].h; return h ? h / 9 : 8 / 9 };
  const fluid = (out, B, i, X, Y, Z) => {
    const w = B.w, o = w == 2 ? out[0] : out[2], tex = w == 2 ? P2.lava : P2.water, fl = w == 2 ? 2 : 1, up = wet(i + PXZ, w);
    const corner = (a, b) => { if (up) return 1; let s = 0, n = 0; for (const j of [i, i + a, i + b * PW, i + a + b * PW]) { const h = high(j, w); if (h == 1) return 1; if (h >= 0) { const k = h > .8 ? 10 : 1; s += h * k; n += k } } return s / n };
    const h = [corner(-1, -1), corner(-1, 1), corner(1, 1), corner(1, -1)], L = j => { const a = light[i], b = occA[vox[j]] ? 0 : light[j]; return [Math.max(a & 15, b & 15) * 16, Math.max(a >> 4, b >> 4) * 16] };
    if (!up) { const [b, s] = L(i + PXZ); [[0, 0, 0], [0, 1, 1], [1, 1, 2], [1, 0, 3]].forEach(([x, z, k]) => o.v(X + x, Y + h[k], Z + z, tex, b, s, 1, fl, x, z)); if (w == 1) [[1, 0, 3], [1, 1, 2], [0, 1, 1], [0, 0, 0]].forEach(([x, z, k]) => o.v(X + x, Y + h[k] - .002, Z + z, tex, b, s, 1, fl, x, z)) }
    if (!occA[vox[i - PXZ]] && !wet(i - PXZ, w)) { const [b, s] = L(i - PXZ);[[0, 1], [0, 0], [1, 0], [1, 1]].forEach(([x, z]) => o.v(X + x, Y + .001, Z + z, tex, b, s, .5, fl, x, 1 - z)) }
    for (const [dx, dz, a, b, sh] of [[0, -1, 3, 0, .8], [0, 1, 1, 2, .8], [-1, 0, 0, 1, .6], [1, 0, 2, 3, .6]]) {
      const j = i + dx + dz * PW; if (occA[vox[j]] || wet(j, w) || mapA[vox[j]] > 1 && mapA[vox[j]] < 4 && w == 1 && false) continue;
      const [bl, sk] = L(j), c = [[0, 0], [0, 1], [1, 1], [1, 0]], e = .001, p = c[a], q = c[b], ex = dx * -e, ez = dz * -e;
      const quad = [[p, h[a], 0, 1 - h[a]], [p, 0, 0, 1], [q, 0, 1, 1], [q, h[b], 1, 1 - h[b]]];
      quad.forEach(([k, y, u, v]) => o.v(X + k[0] + ex, Y + y, Z + k[1] + ez, tex, bl, sk, sh, fl, u, v));
      if (w == 1) [...quad].reverse().forEach(([k, y, u, v]) => o.v(X + k[0] + ex, Y + y, Z + k[1] + ez, tex, bl, sk, sh, fl, u, v));
    }
  };
  /** Which sides of a section can be seen from which others. 15 bits, one per pair. */
  const mark = new Int8Array(4096), stack = new Int32Array(4096);
  const rooms = (x0, y0, z0, w, h, d, open) => {
    if (open == w * h * d && w == 16 && h == 16 && d == 16) return 32767;
    mark.fill(0); let vis = 0;
    for (let y = 0; y < h; y++) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) mark[y << 8 | z << 4 | x] = occA[vox[at(x0 + x, y0 + y, z0 + z)]] ? 1 : 0;
    for (let s = 0; s < 4096; s++) {
      const sx = s & 15, sz = s >> 4 & 15, sy = s >> 8; if (mark[s] || sx >= w || sy >= h || sz >= d) continue;
      let n = 0, f = 0; stack[n++] = s; mark[s] = 1;
      while (n) { const c = stack[--n], x = c & 15, z = c >> 4 & 15, y = c >> 8;
        if (y == 0) f |= 1; if (y == h - 1) f |= 2; if (z == 0) f |= 4; if (z == d - 1) f |= 8; if (x == 0) f |= 16; if (x == w - 1) f |= 32;
        const go = (o, ok) => { if (ok && !mark[c + o]) { mark[c + o] = 1; stack[n++] = c + o } };
        go(-256, y > 0); go(256, y < h - 1); go(-16, z > 0); go(16, z < d - 1); go(-1, x > 0); go(1, x < w - 1) }
      let b = 0; for (let p = 0; p < 6; p++) for (let q = p + 1; q < 6; q++, b++) if (f >> p & 1 && f >> q & 1) vis |= 1 << b;
    }
    return vis;
  };
  let P2, own;
  const mesh = async me => {
    const nx = Math.ceil(W / 16), ny = Math.ceil(H / 16), nz = Math.ceil(D / 16), l = [], a = P.arrive.map((v, i) => (v - P.box[i]) / 16 - .5);
    for (let y = 0; y < ny; y++) for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) l.push([x, y, z, (x - a[0]) ** 2 + (y - a[1]) ** 2 + (z - a[2]) ** 2]);
    l.sort((p, q) => p[3] - q[3]);
    let t = performance.now(), bag = [], tr = [];
    for (let i = 0; i < l.length; i++) {
      const [x, y, z] = l[i], s = section(x, y, z); s.p = [x, y, z]; bag.push(s); for (const k of ['a', 'b', 'c']) if (s[k]) tr.push(s[k]);
      if (performance.now() - t > 30 || i == l.length - 1) {
        postMessage({ t: 'mesh', l: bag, done: (i + 1) / l.length }, tr); bag = []; tr = []; await new Promise(r => setTimeout(r)); t = performance.now(); if (me != job) return;
      }
    }
  };
  onmessage = async e => {
    try {
      const m = e.data;
      if (m.t == 'blocks') {
        const j = JSON.parse(new TextDecoder().decode(await unpack(m.b))); blocks = j.blocks;
        mapA = new Uint8Array(blocks.length + 2); occA = new Uint8Array(blocks.length + 2); opA = new Uint8Array(blocks.length + 2); occA[0] = 1; opA[0] = 15;
        blocks.forEach((b, i) => { mapA[i + 1] = b.c || (b.w ? 5 : 0); occA[i + 1] = b.c == 1 ? 1 : 0; opA[i + 1] = b.o });
        own = new Map(); j.tex.forEach((n, i) => { if (/^own_(fire|soulfire|flame)$/.test(n)) own.set(i, 1); if (/stained_glass$/.test(n)) own.set(i, 3) });
        P2 = { water: j.tex.indexOf('own_water'), lava: j.tex.indexOf('own_lava') };
        postMessage({ t: 'blocks', blocks, tex: j.tex });
      } else if (m.t == 'place') await place(m.b, m.pick || {});
      else if (m.t == 'stop') job++;
    } catch (x) { postMessage({ t: 'fail', m: String(x && x.stack || x) }) }
  };
};
/* The figures of the browser game: CrestMobs' mobs in the battle rooms, the bosses in their arenas, Wick, Maren and the lantern gate.
   Their pieces and movements come from the plugins (tools/mobs.py). main.js hands over what is needed to draw, move and speak. */
const crestMobs = env => {
  const { gl, prog, LIGHT, ibo, need, me, add, dust, noise, title, hint, soft, rel, flare, label, dots, sheet, mix, slerp, half, slim, touch, boxes, shape, cell, light, set } = env, TAU = Math.PI * 2, RAD = Math.PI / 180;
  const rnd = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => v < a ? a : v > b ? b : v, pickOf = l => l[Math.floor(Math.random() * l.length)], bell = () => Math.random() + Math.random() - 1;
  const mix2 = l => { for (let i = l.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [l[i], l[k]] = [l[k], l[i]] } return l };
  const BONES = 40;
  let G = null, D = null, now = 0, mobs = [], halls = [], boss = null, wick = null, maren = null, gate = null, prints = null, toldHit = false, first = true;

  // -------------------------------------------------------------- models on the graphics card, one buffer each
  const P = prog(`uniform mat4 m;uniform vec4 p[${BONES}],q[${BONES}];uniform vec2 lv;layout(location=0)in vec3 a;layout(location=1)in vec3 t;layout(location=2)in vec3 n;layout(location=3)in vec2 b;out vec3 uv;out vec3 col;out float far;${LIGHT}
vec3 r(vec4 q,vec3 v){return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v);}
void main(){int i=int(b.x+.5);vec3 w=p[i].xyz+r(q[i],a*p[i].w),k=r(q[i],n);k*=k*vec3(1,1,1);float s=k.x*.66+k.z*.82+k.y*(r(q[i],n).y>0.?1.:.58);uv=t;far=length(w);col=mix(lamp(lv)*s,vec3(1),b.y);gl_Position=m*vec4(w,1);}`,
    `uniform sampler2DArray tex;uniform vec3 fog;uniform vec2 fr;uniform vec4 tint;uniform float cut;in vec3 uv;in vec3 col;in float far;out vec4 o;void main(){vec4 c=texture(tex,uv);if(c.a<cut)discard;if(cut>.3)c.a=1.;vec3 r=mix(c.rgb*col,tint.rgb,tint.a);float f=clamp((far-fr.x)/(fr.y-fr.x),0.,1.);o=vec4(mix(r,fog,f*f),c.a);}`);
  const U = P.u;
  const CUBE = [[0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 1], [0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0], [1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0], [0, 1, 1, 0, 0, 1, 1, 0, 1, 1, 1, 1], [0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1], [1, 1, 1, 1, 0, 1, 1, 0, 0, 1, 1, 0]], UV = [[0, 0, 0, 1, 1, 1, 1, 0], [0, 1, 1, 1, 1, 0, 0, 0]];
  const turn = (q, v) => { const [a, b, c, w] = q, [x, y, z] = v, tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x); return [x + w * tx + b * tz - c * ty, y + w * ty + c * tx - a * tz, z + w * tz + a * ty - b * tx] };
  const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
  const about = (x, y, z, a) => { const s = Math.sin(a / 2); return [x * s, y * s, z * s, Math.cos(a / 2)] };
  const build = M => {
    const solid = [], glass = [];
    for (const [bone, id, cx, cy, cz, sx, sy, sz, a, b, c, w, r, bright] of M.parts) {
      const B = env.blocks[id], q = [a, b, c, w], out = B.c == 3 ? glass : solid;
      const face = (pts, uv, layer) => { const v = pts.map(p => { let o = [p[0] - .5, p[1] - .5, p[2] - .5]; if (r) o = turn(r, o); o = turn(q, [o[0] * sx, o[1] * sy, o[2] * sz]); return [o[0] + cx, o[1] + cy, o[2] + cz] }), e = [0, 1, 2].map(i => v[1][i] - v[0][i]), f = [0, 1, 2].map(i => v[3][i] - v[0][i]); let n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; const l = Math.hypot(...n); if (l < 1e-9) return; n = n.map(k => k / l); v.forEach((p, i) => out.push(...p, uv[i * 2], uv[i * 2 + 1], layer, ...n, bone, bright ? 1 : 0)) };
      if (B.t) for (let s = 0; s < 6; s++) face([0, 1, 2, 3].map(i => CUBE[s].slice(i * 3, i * 3 + 3)), UV[B.r && B.r[s] ? 1 : 0], B.t[s]);
      else for (const e of B.q || []) face([0, 1, 2, 3].map(i => [0, 1, 2].map(k => e[4 + i * 5 + k] / 16)), [0, 1, 2, 3].flatMap(i => [e[7 + i * 5] / 16, e[8 + i * 5] / 16]), e[0]);
    }
    const all = new Float32Array([...solid, ...glass]), vao = gl.createVertexArray(), vbo = gl.createBuffer(); need(all.length / 44); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, all, gl.STATIC_DRAW);
    [[3, 0], [3, 12], [3, 24], [2, 36]].forEach(([n, o], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 44, o) }); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo); gl.bindVertexArray(null);
    M.gl = { vao, vbo, solid: solid.length / 44, glass: glass.length / 44 };
  };
  const drop = M => { if (M && M.gl) { gl.deleteVertexArray(M.gl.vao); gl.deleteBuffer(M.gl.vbo); M.gl = null } };
  const unpack = async s => { const b = Uint8Array.from(atob(s), c => c.charCodeAt(0)), r = await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(), n = new DataView(r).getUint32(0, true); return { h: JSON.parse(new TextDecoder().decode(new Uint8Array(r, 4, n))), v: new DataView(r, 4 + n) } };
  // the rows of a movement: when it is told, how long it takes, place, turn, size
  const ready = (M, v) => { for (const k in M.anims) { const a = M.anims[k]; a[2] = a[2].map(([o, n]) => Array.from({ length: n }, (_, i) => { const p = o + i * 20; return [v.getUint16(p, true), v.getUint16(p + 2, true), half(v.getUint16(p + 4, true)), half(v.getUint16(p + 6, true)), half(v.getUint16(p + 8, true)), v.getInt16(p + 10, true) / 32767, v.getInt16(p + 12, true) / 32767, v.getInt16(p + 14, true) / 32767, v.getInt16(p + 16, true) / 32767, half(v.getUint16(p + 18, true))] })) } M.aura = (M.aura || []).map((l, i) => source(l, i, M)); build(M); return M };

  // -------------------------------------------------------------- one figure: a model, a place, and the movement it is in
  class Figure {
    constructor(M, x, y, z, yaw) { Object.assign(this, { M, x, y, z, px: x, py: y, pz: z, yaw, pyaw: yaw, grow: 1, red: 0, clock: Math.floor(Math.random() * 1000), was: [], up: [] }); this.p = new Float32Array(BONES * 4); this.q = new Float32Array(BONES * 4); this.lv = [1, 1]; this.b = M.bones.map(() => ({ a: null, b: null, s: 0, d: 0, i: 1 })); this.o = [0, 0, 0, 0, 0, 0, 0, 0]; if (M.anims) this.play('idle', 0) }
    play(n, glide = 4) { const A = this.M.anims[n]; if (!A) return; if (this.anim == n && A[1]) return; this.anim = n; this.len = A[0]; this.loop = A[1]; this.t0 = now; this.b.forEach((b, i) => { b.a = b.b ? this.at(b, now) : null; b.b = A[2][i][0]; b.s = now; b.d = b.a ? glide : 0; b.i = 1 }) }
    get t() { return now - this.t0 }
    at(b, t) { // where a piece is now, as a fresh row
      const B = b.b, A = b.a, f = b.d ? (t - b.s) / b.d : 1; if (!A || f >= 1) return B; if (f <= 0) return A; const o = [0, 0]; for (let k = 2; k < 10; k++) o[k] = A[k] + (B[k] - A[k]) * f; slerp([A[5], A[6], A[7], A[8]], [B[5], B[6], B[7], B[8]], f, this.o); for (let k = 0; k < 4; k++) o[5 + k] = this.o[k]; return o }
    run(t) { // hands out the rows that are due
      if (this.pose) return; if (this.loop && t - this.t0 >= this.len) { const n = Math.floor((t - this.t0) / this.len); this.t0 += n * this.len; for (const b of this.b) b.i = 1 }
      const A = this.M.anims[this.anim][2], e = t - this.t0; this.b.forEach((b, i) => { const r = A[i]; while (b.i < r.length && r[b.i][0] <= e) { const q = r[b.i++], s = this.t0 + q[0]; b.a = this.at(b, s); b.b = q; b.s = s; b.d = q[1] } }) }
    place(t, al) { // every piece seen from the player's eye
      this.run(t); const E = env.eye(), x = this.px + (this.x - this.px) * al - E[0], y = this.py + (this.y - this.py) * al - E[1], z = this.pz + (this.z - this.pz) * al - E[2], d = ((this.yaw - this.pyaw) % 360 + 540) % 360 - 180, a = (this.pyaw + d * al) * RAD, c = Math.cos(a), s = Math.sin(a), g = this.grow, Y = [0, Math.sin(-a / 2), 0, Math.cos(a / 2)];
      const T = this.pose ? this.pose(t) : this.b.map(b => this.at(b, t)); this.T = T;
      for (let i = 0; i < T.length; i++) { const r = T[i], o = i * 4, q = qmul(Y, [r[5], r[6], r[7], r[8]]); this.p[o] = x + (r[2] * c - r[4] * s) * g; this.p[o + 1] = y + r[3] * g; this.p[o + 2] = z + (r[2] * s + r[4] * c) * g; this.p[o + 3] = r[9] * g; this.q.set(q, o) } }
    // a point on a piece, or one seen from the way it looks (side, up, ahead), in the world
    spot(i, v) { const r = this.pose ? (this.T || this.pose(now))[i] : this.at(this.b[i], now), w = turn([r[5], r[6], r[7], r[8]], v); return this.out(r[2] + w[0] * r[9], r[3] + w[1] * r[9], r[4] + w[2] * r[9]) }
    out(x, y, z) { const a = this.yaw * RAD, c = Math.cos(a), s = Math.sin(a), g = this.grow; return [this.x + (x * c - z * s) * g, this.y + y * g, this.z + (x * s + z * c) * g] }
    keep() { this.px = this.x; this.py = this.y; this.pz = this.z; this.pyaw = this.yaw; if (this.red > 0) this.red--; this.clock++; if ((this.clock & 7) == 0) this.shine() }
    shine() { const h = this.M.h, a = light(this.x, this.y + h / 2, this.z), b = light(this.x, this.y + Math.min(1.2, h * .8), this.z); this.lv = [Math.max(a[0], b[0], (this.M.light || 0) / 15), Math.max(a[1], b[1])] }
    face(tx, tz, most) { const w = Math.atan2(-(tx - this.x), tz - this.z) / RAD, d = ((w - this.yaw) % 360 + 540) % 360 - 180; this.yaw += clamp(d, -most, most); return Math.abs(d) }
    get far() { return Math.hypot(this.x - me.x, this.y - me.y, this.z - me.z) }
  }

  // -------------------------------------------------------------- smoke, embers and frost that cling to them
  const LOOK = { // picture, colour, size, life, and how it moves
    flame: ['flame', 0xffa03a, .11, 22, { shrink: 1 }], small_flame: ['flame', 0xffb84a, .07, 20, { shrink: 1 }], lava: ['dot', 0xff8a2a, .1, 26, { g: .025, vy: .16 }], smoke: ['smoke', 0x4a4448, .13, 24, { glow: 0, a: .7, vy: .03 }], large_smoke: ['smoke', 0x3a3440, .26, 30, { glow: 0, a: .6, vy: .03 }], campfire_cosy_smoke: ['smoke', 0x9a9490, .3, 70, { glow: 0, a: .5, grow: .008, drag: 1, vy: .01 }], witch: ['spark', 0xb04aff, .1, 26, { vy: .02 }], snowflake: ['flake', 0xffffff, .09, 34, { g: .001 }], electric_spark: ['spark', 0xdff6ff, .1, 10, {}],
    cherry_leaves: ['petal', 0xffb4dc, .1, 90, { vy: -.02, drag: 1, sway: 1 }], tinted_leaves: ['petal', 0, .1, 80, { vy: -.02, drag: 1, sway: 1 }], bubble_pop: ['ring', 0xcfeaff, .1, 10, {}], bubble: ['ring', 0x9fd4ff, .07, 26, { vy: .03 }], end_rod: ['spark', 0xfffbe8, .09, 34, {}], note: ['note', 0x6ae04a, .17, 24, { vy: .02 }], cloud: ['smoke', 0xffffff, .2, 18, { glow: 0, a: .7 }], poof: ['smoke', 0xf2ecf4, .16, 16, { glow: 0, a: .7 }], reverse_portal: ['sq', 0xa64aff, .06, 30, {}], nautilus: ['ring', 0x8affea, .08, 26, {}], firefly: ['dot', 0xe6ff7a, .05, 60, { blink: 1, sway: 1 }], spore_blossom_air: ['dot', 0x9fe07a, .04, 90, { vy: -.006, drag: 1 }], heart: ['heart', 0xff4a5a, .2, 24, { vy: .03 }], soul: ['flame', 0x7fe8f2, .15, 30, { vy: .04 }], crit: ['spark', 0xffe9b0, .09, 12, {}],
    splash: ['dot', 0x8fc4ff, .07, 14, { g: .03, vy: .12 }], falling_lava: ['dot', 0xff8a2a, .06, 30, { g: .012 }], falling_water: ['dot', 0x6aa8ff, .05, 28, { g: .012 }], falling_honey: ['dot', 0xffb52a, .06, 34, { g: .008 }], falling_obsidian_tear: ['dot', 0xa04aff, .05, 30, { g: .008 }], block: ['sq', 0x6a6a72, .07, 18, { g: .03, vy: .12, glow: 0 }], dust: ['dot', 0, .08, 18, { shrink: 1 }], trail: ['dot', 0, .07, 20, { drag: 1, shrink: 1 }] };
  LOOK.fade = LOOK.dust;
  const puff = (name, x, y, z, vx = 0, vy = 0, vz = 0, o = {}) => { const L = LOOK[name] || LOOK.dust, q = L[4]; add(L[0], x, y, z, vx, vy + (q.vy || 0), vz, o.color ?? (L[1] || 0xffffff), L[2] * (o.size || 1), (o.time || L[3]) * rnd(.7, 1.25), { g: 0, ...q, ...(q.sway ? { sway: Math.random() * 9 } : {}) }) };
  const words = l => { const o = { bare: [] }; for (const s of l) { const i = s.indexOf('='); if (i < 0) o.bare.push(s); else { const k = s.slice(0, i), v = s.slice(i + 1); o[k] = /^-?[\d.]+$/.test(v) && k != 'color' && k != 'end' ? +v : v } } return o };
  const vec = s => s.split(',').map(Number), hex = s => s == null ? undefined : parseInt(s, 16);
  const source = (l, i, M) => { const w = l.trim().split(/\s+/), o = words(w.slice(5)), s = { what: w[0], bone: M.bones.indexOf(w[1]), a: [w[2], w[3], w[4]].map(Number), b: o.to && vec(o.to), every: o.every || 4, n: Math.min(o.n || 1, 9), spread: o.spread || 0, tall: o.tall ?? o.spread ?? 0, drift: o.drift || 0, fast: o.fast || 0, push: o.push ? vec(o.push) : [0, 0, 0], floor: o.bare.includes('floor'), step: o.bare.includes('step'), shift: i * 7, time: o.time, color: hex(o.color), size: o.size };
    if (o.breath) [s.on, s.of] = o.breath.split('/').map(Number); if (o.orbit) s.orbit = vec(o.orbit), s.arms = o.arms || 1; if (o.when) { const [n, t] = o.when.split(':'), [f, u] = (t || '0-999').split('-').map(Number); s.when = n; s.from = f; s.until = u } return s };
  const aura = f => {
    if (f.far > 34 || f.grow < .9) return; const t = f.t, slow = slim ? 2 : 1;
    f.M.aura.forEach((s, i) => {
      if (s.when ? f.anim != s.when || t < s.from || t > s.until : f.anim == 'death' && t > 25) { f.was[i] = null; return } const c = f.clock + s.shift, due = c % (s.every * slow) == 0 && (!s.of || c % s.of < s.on); if (!due && !s.step && !s.fast) return; if (s.bone < 0) return;
      const k = Math.random(), a = s.b ? s.a.map((v, j) => v + (s.b[j] - v) * k) : s.a, p = f.spot(s.bone, a);
      if (s.step) { const h = p[1] - f.y, down = f.up[i] && h < .32; if (h > .5) f.up[i] = 1; else if (down) f.up[i] = 0; if (!down) return }
      let times = 1; const old = f.was[i]; if (s.fast) { f.was[i] = p; const d = old ? Math.hypot(p[0] - old[0], p[1] - old[1], p[2] - old[2]) : 0; if (d < s.fast || d > 6 || !due) return; times = Math.min(3, 1 + Math.floor(d / .6)) }
      if (s.orbit) { const [r, lap, bob = 0] = s.orbit, w = TAU * (f.clock / lap + c / s.every % s.arms / s.arms); p[0] += Math.cos(w) * r; p[1] += Math.sin(w * .37) * bob; p[2] += Math.sin(w) * r }
      if (s.floor) p[1] = f.y + .12; const w = f.yaw * RAD, cs = Math.cos(w), sn = Math.sin(w), life = s.what == 'trail' ? s.time || 20 : 1;
      for (let j = 0; j < s.n * times; j++) { const q = [0, 1, 2].map(j => s.push[j] + bell() * s.drift), e = old && s.fast ? Math.random() : 0; puff(s.what, p[0] + (e && (old[0] - p[0]) * e) + bell() * s.spread, p[1] + (e && (old[1] - p[1]) * e) + bell() * s.tall, p[2] + (e && (old[2] - p[2]) * e) + bell() * s.spread, (q[0] * cs - q[2] * sn) / life, q[1] / life, (q[0] * sn + q[2] * cs) / life, s) }
    }) };
  // a line of a move: what is heard and seen at its moment. Nobody is ever hurt by it
  const steps = (f, list, t) => { for (const l of list) { const s = l.t ??= +l.s.split(' ')[0]; if (s == t) act(f, l) } }, lines = l => l.map(s => ({ s }));
  const act = (f, l) => {
    const w = l.s.split(' '), o = l.o ??= words(w.slice(2)), T = f.goal || [me.x, me.y, me.z], z = o.at == 'target' ? [T[0], T[1] + (o.up || 0), T[2]] : f.out(o.side || 0, o.up || 0, o.ahead || 0), R = o.r || 2;
    if (w[1] == 'sound') cry(w[2], [f.x, f.y + 1, f.z], o.volume ?? 1, o.pitch ?? 1);
    else if (w[1] == 'particles') { const n = Math.min(o.n || 1, slim ? 12 : 40), v = o.speed ?? 0; for (let i = 0; i < n; i++) puff(w[2], z[0] + bell() * (o.spread || 0), z[1] + bell() * (o.tall ?? o.spread ?? 0), z[2] + bell() * (o.spread || 0), bell() * v, bell() * v, bell() * v, { color: hex(o.color), size: o.size }) }
    else if (w[1] == 'shoot') { const a = f.out(0, o.from ?? f.M.h * .6, .4), n = Math.min(o.n || 6, 14), d = o.time || 8; for (let i = 0; i < n; i++) add('dot', a[0], a[1], a[2], (T[0] - a[0] + bell() * (o.spread ?? .3)) / d, (T[1] + (o.high ?? 1) - a[1]) / d, (T[2] - a[2] + bell() * (o.spread ?? .3)) / d, hex(o.color) ?? env.pal()[0], .11, d + i % 4, { drag: 1 }) }
    else if (w[1] == 'warn' || w[1] == 'ring' || w[1] == 'arc') { const line = w[2] == 'line', n = slim ? 18 : 34, half2 = (w[2] == 'cone' ? o.angle || 90 : 360) * RAD / 2, c = w[1] == 'warn' ? 0xff8a2a : env.pal()[0], y0 = f.y; for (let i = 0; i < n; i++) { let p; if (line) { const k = i / n * 2; p = f.out(((i & 1) * 2 - 1) * (o.w || 1) / 2, 0, k % 1 * R) } else { const a = -half2 + half2 * 2 * i / n; p = f.out(Math.sin(a) * R, 0, Math.cos(a) * R + (o.ahead || 0)); if (o.at == 'target') p = [T[0] + Math.sin(a) * R, T[1], T[2] + Math.cos(a) * R] } const y = floor(p[0], o.at == 'target' ? T[1] : y0, p[2]) ?? y0; add('dot', p[0], y + .08, p[2], 0, w[1] == 'warn' ? 0 : .06, 0, c, w[1] == 'warn' ? .1 : .16, o.time || 14, { shrink: 1 }) } }
    else if (w[1] == 'burst') for (let i = 0; i < (o.n || 8); i++) { const a = Math.random() * TAU, r = R / 12; puff('block', f.x, f.y + .5, f.z, Math.cos(a) * r, rnd(.05, .2), Math.sin(a) * r, { size: 2, color: env.pal()[Math.random() < .5 ? 0 : 2] }) }
    else if (w[1] == 'hit' && f.anim != 'death') { const c = o.at == 'target' ? T : f.out(0, 0, w[2] == 'circle' ? o.ahead || 0 : R / 2), d = Math.hypot(c[0] - me.x, c[2] - me.z); if (d < (w[2] == 'circle' ? R : R / 2) + .3 && Math.abs(me.y - f.y) < 3) env.ouch() }
  };
  const cry = (id, at, vol, pitch) => {
    const d = Math.hypot(at[0] - me.x, at[1] - me.y, at[2] - me.z), v = Math.min(1, vol) * clamp(1 - d / (16 * Math.max(1, vol)), 0, 1) * .8; if (v < .02) return;
    const k = /purr/.test(id) ? 'purr' : /fox\.sleep/.test(id) ? 'snore' : /sneeze|sniff/.test(id) ? 'sniff' : /fox|wolf|rabbit|parrot|bat|allay/.test(id) ? 'yip' : /explode|smash|impact|anvil\.land|sonic/.test(id) ? 'boom' : /glass|amethyst.*break|egg/.test(id) ? 'shatter' : /note_block\.(flute|chime|bell|harp)/.test(id) ? 'pling' : /sweep|flap|swoop|shoot|riptide|swim|takeoff|jump|step|fall|wool/.test(id) ? 'swish' : /hit|break|attack|death|place|strong|block\.wood|hurt/.test(id) && !/bell/.test(id) ? 'thud' : null;
    if (k) noise(k, v, pitch); else env.say(id, at, vol, pitch, 16 * Math.max(1, vol)) };

  // -------------------------------------------------------------- the ground under them
  const floor = (x, y, z, up = 1.1, down = 1.6) => { let t = null; for (const b of boxes(x - .05, y - down, z - .05, x + .05, y + up, z + .05)) if (b[4] <= y + up && (t == null || b[4] > t)) t = b[4]; return t };
  const open = (x, y, z, r = .25, h = 1.2) => !boxes(x - r, y + .3, z - r, x + r, y + h, z + r).length;
  /** Can something be seen or touched from here? */
  const clear = (a, b) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.ceil(d / .22); for (let i = 1; i < n; i++) { const f = i / n, x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f, z = a[2] + (b[2] - a[2]) * f; if (boxes(x - .01, y - .01, z - .01, x + .01, y + .01, z + .01).length) return false } return true };
  class Hall { // a battle room: where one can stand in it, the way to the player, and who is there
    constructor(r) { this.r = r; this.st = 0; const [x, y, z, a, b, c] = r.box; this.w = a - x + 1; this.h = b - y + 1; this.l = c - z + 1 }
    in(p, m = 0) { const b = this.r.box; return p.x >= b[0] - m && p.x < b[3] + 1 + m && p.y >= b[1] - m - 1 && p.y < b[4] + 1 + m && p.z >= b[2] - m && p.z < b[5] + 1 + m }
    map() { const { w, h, l } = this, [X, Y, Z] = this.r.box, g = this.g = new Float32Array(w * h * l).fill(-1); const top = (x, y, z) => { let t = 0; for (const b of shape(x, y, z)) t = Math.max(t, b[4]); return t };
      for (let z = 0; z < l; z++) for (let x = 0; x < w; x++) { let below = top(X + x, Y - 1, Z + z), here = top(X + x, Y, Z + z); for (let y = 0; y < h; y++) { const up = top(X + x, Y + y + 1, Z + z); if (here <= 8 && !up && (here || below == 16)) g[(y * l + z) * w + x] = here / 16; below = here; here = up } }
      this.d = new Int16Array(g.length) }
    id(x, y, z) { const [X, Y, Z] = this.r.box; x = Math.floor(x) - X; y = Math.floor(y + .01) - Y; z = Math.floor(z) - Z; if (x < 0 || z < 0 || x >= this.w || z >= this.l) return -1; for (let k = 1; k > -7; k--) { const q = y + k; if (q >= 0 && q < this.h && this.g[(q * this.l + z) * this.w + x] >= 0) return (q * this.l + z) * this.w + x } return -1 }
    next(i, dx, dz) { const x = i % this.w + dx, z = Math.floor(i / this.w) % this.l + dz, y = Math.floor(i / this.w / this.l); if (x < 0 || z < 0 || x >= this.w || z >= this.l) return -1; for (let k = 1; k > -4; k--) { const q = y + k; if (q >= 0 && q < this.h) { const j = (q * this.l + z) * this.w + x; if (this.g[j] >= 0) return j } } return -1 }
    aim() { const s = this.id(clamp(me.x, this.r.box[0], this.r.box[3] + .9), me.y, clamp(me.z, this.r.box[2], this.r.box[5] + .9)); if (s < 0 || s == this.goal) return; this.goal = s; const d = this.d.fill(-1), q = [s]; d[s] = 0; for (let n = 0; n < q.length; n++) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const j = this.next(q[n], a, b); if (j >= 0 && d[j] < 0) { d[j] = d[q[n]] + 1; q.push(j) } } }
    pos(i) { const [X, Y, Z] = this.r.box, y = Math.floor(i / this.w / this.l); return [X + i % this.w + .5, Y + y + this.g[i], Z + Math.floor(i / this.w) % this.l + .5] }
    toward(f) { // the next step from here
      const i = this.id(f.x, f.y, f.z); if (i < 0 || this.d[i] < 0) return null; if (this.d[i] < 2) return [me.x, me.y, me.z];
      let best = null, bd = this.d[i]; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const j = this.next(i, a, b); if (j < 0 || this.d[j] < 0) continue; if (a && b && (this.next(i, a, 0) < 0 || this.next(i, 0, b) < 0)) continue; const d = this.d[j] + (a && b ? -.4 : 0) + f.taste * ((j * 7919 & 15) / 40); if (d < bd) { bd = d; best = j } } return best == null ? null : this.pos(best) }
    start() { if (!G.told.has('mobs')) { G.told.add('mobs'); if (!toldHit) hint((touch ? 'Tap' : 'Click') + ' the mobs to defeat them. They cannot hurt you here.', 7); toldHit = true } const r = this.r; if (!this.g) this.map(); this.st = 1; const l = []; for (const [k, n] of pickOf(r.groups)) for (let i = 0; i < n; i++) l.push(k); if (D.rare.length && Math.random() < 1 / 8) l[Math.floor(Math.random() * l.length)] = D.rare[0]; const at = mix2(r.spawns.filter(s => Math.hypot(s[0] + .5 - me.x, s[2] + .5 - me.z) > 5)); this.left = l.length + (r.boss ? 1 : 0); this.queue = l.map((k, i) => ({ k, at: at[i % at.length], t: now + 6 + i * 5 })) }
    tick() {
      const inside = this.in(me); if (!this.st) { if (inside && !(env.busy())) this.start(); return inside }
      if (this.st == 1) { if (now % 6 == 0) this.aim();
        for (let i = this.queue.length - 1; i >= 0; i--) if (this.queue[i].t <= now) { const q = this.queue.splice(i, 1)[0]; mobs.push(new Mob(q.k, q.at, this, q.big)) }
        if (!this.queue.length && !mobs.some(m => m.hall == this && !m.dead)) {
          if (this.r.boss && !this.big) { this.big = 1; const [k, , n, role] = this.r.boss, p = mix2(this.r.spawns.slice()).sort((a, b) => Math.min(9, Math.hypot(b[0] - me.x, b[2] - me.z)) - Math.min(9, Math.hypot(a[0] - me.x, a[2] - me.z)))[0]; this.queue.push({ k, at: p, t: now + 36, big: 1 }); title(n, role, env.pal()); noise('gate', .5) }
          else if (this.left <= 0) { this.st = 2; title(this.r.name, this.r.boss ? 'All quiet again' : 'Cleared', env.pal()); noise('chime', .7); noise('chime', .5, 1.5) } } }
      return inside }
  }
  class Mob extends Figure {
    constructor(k, at, hall, big) { const M = D.models[k]; super(M, at[0] + .5 + rnd(-.3, .3), at[1], at[2] + .5 + rnd(-.3, .3), rnd(0, 360)); this.y = this.py = floor(this.x, at[1] + .2, this.z) ?? at[1]; this.hall = hall; this.big = big; this.grow = .05; this.r = M.r; this.taste = Math.random(); this.pace = M.speed ** 2 * 2.16; this.cool = {}; this.wait = 12 + Math.random() * 25; this.face(me.x, me.z, 360); this.pyaw = this.yaw; this.shine(); const c = env.pal(); for (let i = 0; i < (big ? 40 : 14); i++) puff('poof', this.x + bell() * M.r, this.y + rnd(0, M.h * .8), this.z + bell() * M.r, bell() * .03, .02, bell() * .03, { size: big ? 2.4 : 1.4, color: mix(c[0], 0xffffff, .5) }); cry(big ? 'boom' : 'poof wool', [this.x, this.y, this.z], big ? 2 : .5, big ? .6 : 1.2); (M.L ??= M.attacks.map(a => lines(a[4]))) }
    tick() {
      this.keep(); if (this.grow < 1) this.grow = Math.min(1, this.grow + .1); const M = this.M; aura(this);
      if (this.dead) { const t = this.t; steps(this, M.dl ??= lines(M.dying), t); if (t >= this.len + 2) { for (let i = 0; i < (this.big ? 40 : 12); i++) puff('poof', this.x + bell() * M.r, this.y + rnd(.1, M.h * .5), this.z + bell() * M.r, bell() * .04, .03, bell() * .04, { size: this.big ? 2.2 : 1.2 }); this.gone = 1 } return }
      const dx = me.x - this.x, dz = me.z - this.z, d = Math.hypot(dx, dz), near = this.hall.in(me, 3);
      if (this.move) { const a = this.move, t = this.t; if (t < a.hit) { this.face(me.x, me.z, 7); this.goal = [me.x, me.y, me.z] } steps(this, a.l, t); if (t >= this.len) { this.move = null; this.wait = 8 + Math.random() * 14; this.play('idle') } return }
      if (!near) { if (this.anim != 'idle') this.play('idle'); return } this.wait--;
      const level = Math.abs(me.y - this.y) < 3.5, stop = Math.max(this.r + .9, Math.min(M.reach * .75, 6));
      if (level && d < stop + .4 + (this.close ? .8 : 0)) { this.close = 1; const off = this.face(me.x, me.z, 12); if (this.anim != 'idle') this.play('idle');
        if (this.wait <= 0 && off < 25) { const l = M.attacks.map((a, i) => i).filter(i => d >= M.attacks[i][1] && d <= M.attacks[i][2] + .5 && !(this.cool[i] > now)); if (l.length) { const i = pickOf(l), a = M.attacks[i]; this.cool[i] = now + a[3] * 20; this.goal = [me.x, me.y, me.z]; const h = M.L[i].find(q => /^\d+ (hit|shoot)/.test(q.s)); this.move = { l: M.L[i], hit: h ? parseInt(h.s) - 4 : 10 }; this.play(a[0]) } else this.wait = 6 } }
      else { this.close = 0; if (!this.way || now % 5 == Math.floor(this.taste * 5)) this.way = this.hall.toward(this); const w = this.way; if (!w) { this.face(me.x, me.z, 10); if (this.anim != 'idle') this.play('idle'); } else { const ax = w[0] - this.x, az = w[2] - this.z, e = Math.hypot(ax, az); if (e < .15) this.way = null; else { this.step(this.x + ax / e * Math.min(e, this.pace), this.z + az / e * Math.min(e, this.pace)); this.face(w[0], w[2], 14); if (this.anim != 'walk') this.play('walk') } } }
      for (const o of mobs) if (o != this && !o.dead && o.hall == this.hall) { const x = this.x - o.x, z = this.z - o.z, q = Math.hypot(x, z) || .01, r = (this.r + o.r) * .85; if (q < r) this.step(this.x + x / q * Math.min(.06, r - q), this.z + z / q * Math.min(.06, r - q)) }
      if (d < this.r + .85 && level && d > .01) this.step(this.x - dx / d * .14, this.z - dz / d * .14) }
    step(x, z) { const i = this.hall.id(x, this.y, z); if (i < 0) return; const y = floor(x, this.y, z); if (y == null) return; this.x = x; this.z = z; this.y += clamp(y - this.y, -.45, .3) }
    hit() { if (this.dead) return; this.dead = 1; this.move = null; this.red = 8; this.play('death', 2); cry(this.M.hurt, [this.x, this.y + 1, this.z], 1.4, 1); noise('thud', .8, 1); for (let i = 0; i < (slim ? 6 : 12); i++) puff('crit', this.x + bell() * this.r, this.y + this.M.h * rnd(.3, .8), this.z + bell() * this.r, bell() * .2, rnd(0, .2), bell() * .2); this.hall.left--; }
  }

  // -------------------------------------------------------------- Wick. Nobody can hurt him, but he may be stroked
  const TROT = 5.5 / 20, RUN = 11 / 20, span = s => { const [a, b = a] = String(s).split('-').map(Number); return rnd(a, b) * 20 };
  class Wick extends Figure {
    constructor(M, p, yaw) { super(M, p[0], p[1], p[2], yaw); this.home = p.slice(0, 3); this.bag = []; this.next = now + 50; this.r = .55; this.stay = Infinity; this.wasN = false }
    begin(n) { const A = this.M.acts[n]; if (!A) return this.rest(); this.act = n; this.hold = null; this.steps = A.l ??= lines(A.steps || []); this.walk = null; this.play(n) }
    rest() { this.act = this.hold = null; this.next = now + span(this.M.friend.pause || '5-12'); this.stroll = now; this.play('idle') }
    done() { const n = this.act, A = this.M.acts[n]; this.act = null; if (n == 'ouch') { this.rest(); this.next += 60; const dx = this.x - me.x, dz = this.z - me.z, d = Math.hypot(dx, dz) || 1; if (d < 5) this.go(this.x + dx / d * 3, this.z + dz / d * 3); return }
      if (A.hold) { this.hold = { ...A.hold, then: A.then, end: now + span(A.hold.seconds || '4-6'), a: 0, turn: Math.random() < .5 ? .08 : -.08 }; const a = this.yaw * RAD, r = A.hold.laps || 0; this.hold.c = [this.x - Math.sin(a) * r, this.z + Math.cos(a) * r]; this.hold.a = Math.atan2(this.z - this.hold.c[1], this.x - this.hold.c[0]); this.play(A.hold.anim) } else if (A.then) this.begin(A.then); else this.rest() }
    go(x, z) { const hx = x - this.home[0], hz = z - this.home[2], f = Math.hypot(hx, hz), R = this.M.friend.roam || 6; if (f > R) { x = this.home[0] + hx / f * R; z = this.home[2] + hz / f * R } this.walk = [x, z, now + 100]; this.play('walk') }
    step(x, z) { const y = floor(x, this.y, z, .8, 1.2); if (y == null || !open(x, y, z)) return false; this.x = x; this.z = z; this.y += clamp(y - this.y, -.4, .3); return true }
    travel(way, pace, waits) { this.way = way.slice(); this.pace = pace; this.waits = waits; this.waiting = false; this.act = this.hold = this.walk = null; this.play('run') }
    tick() {
      this.keep(); const d = Math.hypot(me.x - this.x, me.z - this.z), here = d < (this.M.friend.near || 10) && Math.abs(me.y - this.y) < 6; if (this.far < 60) aura(this);
      if (this.way) { let left = this.pace, x = this.x, y = this.y, z = this.z; while (left > 0 && this.way.length) { const [a, b, c] = this.way[0], e = Math.hypot(a - x, b - y, c - z), k = e <= left ? 1 : left / e; x += (a - x) * k; y += (b - y) * k; z += (c - z) * k; left -= e; if (k == 1) this.way.shift() } if (Math.abs(x - this.x) + Math.abs(z - this.z) > .001) this.face(x, z, 30); this.x = x; this.y = y; this.z = z; if (!this.way.length) { this.way = null; this.home = [x, y, z]; this.waiting = this.waits; this.rest() } return }
      if (this.act) { steps(this, this.steps, this.t); if (this.t >= this.len) this.done(); return }
      if (this.hold) { const h = this.hold; let end = now >= h.end; if (h.laps && !end) { h.a += h.turn * 1.4; if (d < 10) { h.c[0] += (me.x - h.c[0]) * .06; h.c[1] += (me.z - h.c[1]) * .06 } const x = h.c[0] + Math.cos(h.a) * h.laps, z = h.c[1] + Math.sin(h.a) * h.laps; const e = Math.hypot(x - this.x, z - this.z), k = Math.min(1, .34 / (e || 1)); this.face(x, z, 40); if (!this.step(this.x + (x - this.x) * k, this.z + (z - this.z) * k)) end = true } else if (h['light-sleeper'] && me.run && d < 4) end = true; if (end) { this.hold = null; h.then ? this.begin(h.then) : this.rest() } return }
      if (this.walk) { const [x, z, t] = this.walk, e = Math.hypot(x - this.x, z - this.z); this.face(x, z, 24); if (e < .2 || now > t || !this.step(this.x + (x - this.x) / e * Math.min(e, .13), this.z + (z - this.z) / e * Math.min(e, .13))) { this.walk = null; this.stroll = now; this.play('idle') } return }
      if (here && !this.wasN) this.next = Math.max(this.next, now + 40); this.wasN = here; if (this.waiting) { if (d < 48) this.face(me.x, me.z, 10); return }
      if (!here) return; const off = this.face(me.x, me.z, d > .7 ? 10 : 0);
      if (now >= this.next) { if (off < 14 || now > this.next + 60) { if (!this.bag.length) this.bag = mix2(Object.keys(this.M.acts).filter(k => !this.M.acts[k].when)); this.begin(this.bag.pop()) } }
      else if (now > (this.stroll || 0) + 60 && this.next - now > 50 && Math.random() < .02) { const a = me.yaw * RAD + rnd(-.8, .8), r = rnd(2.5, 4); this.go(me.x - Math.sin(a) * r, me.z + Math.cos(a) * r) } }
    pet() { if (now < (this.again || 0)) return; this.again = now + 30; for (let i = 0; i < 3; i++) puff('heart', this.x + bell() * .5, this.y + 1.5 + bell() * .2, this.z + bell() * .5); cry('purr', [this.x, this.y, this.z], .8, 1.5); if (!this.act && !this.hold && !this.way) this.begin('joy') }
    ouch() { if (now < (this.sore || 0) || this.way) return; this.sore = now + 24; this.face(me.x, me.z, 180); this.begin('ouch') }
  }
  // the hub: he never stays in one place for long
  const roads = () => { const r = {}; for (const [a, b, l] of D.ways) { (r[a] ??= []).push([b, l]); (r[b] ??= []).push([a, l.slice().reverse()]) } return r };
  const route = (a, b) => { const by = {}, was = { [a]: a }, q = [a]; while (q.length && !was[b]) { const s = q.shift(); for (const [t, l] of D.roads[s] || []) if (!was[t]) { was[t] = s; by[t] = l; q.push(t) } } let o = []; for (let s = b; s != a; s = was[s]) { if (!s) return []; o = by[s].concat(o) } return o };
  const wander = w => { let to; do to = pickOf(D.spots); while (to == w.stop); w.travel(route(w.stop, to), TROT); w.stop = to; w.stay = now + 1200 + Math.random() * 900 };
  const wickInHub = w => {
    if (w.lead) { // the first time: past the player, prints of light behind him, and he waits at the top step
      if (w.lead == 1) { if (!env.playing() || env.busy() || me.z > 88 || me.z < 61 || me.y < 14) return; const z0 = Math.min(me.z + 5, 91), side = me.x > .5 ? -.9 : 1.9, l = [[.5, 17, z0]]; if (z0 > 81) l.push([-.6, 17, 80.5]); l.push([-.6, 17, Math.min(z0 - .5, 78.5)], [side, 17, Math.min(z0 - 2, 75)], [side, 17, 64], D.roads.top[0][1][0]);
        w.x = w.px = .5; w.y = w.py = 17; w.z = w.pz = z0; w.hidden = false; w.travel(l.slice(1), RUN, true); w.stop = 'top'; w.lead = 2; prints = track(l); cry('fox', [me.x, me.y, me.z], 1, 1.6); say2('There goes Wick! Follow his light, he knows the way down. I gave him that lantern one very cold night, and he has shared it ever since.'); return }
      if (me.z < 57 || me.y < 15 || !w.way && Math.hypot(w.x - me.x, w.z - me.z) < 4.5) { if (w.way) return; w.lead = 0; cry('fox', [w.x, w.y, w.z], 1, 1.8); prints.down = now; prints.end = now + 600; wander(w) }
      else if (!w.way && !w.act && now % 100 == 40) w.begin('joy'); return }
    if (now > w.stay && !w.way && !w.act && !w.hold) wander(w) };
  const say2 = s => hint('Maren: ' + s, 11);
  const track = way => { const l = []; let left = 1, gone = 0; for (let i = 1; i < way.length; i++) { const a = way[i - 1], b = way[i], dx = b[0] - a[0], dz = b[2] - a[2], d = Math.hypot(dx, dz) || 1, fx = dx / d, fz = dz / d; for (; left < d; left += 1.25) { const s = l.length % 2 ? -.17 : .17; l.push([a[0] + fx * left - fz * s, a[1], a[2] + fz * left + fx * s, fx, fz, (gone + left) / RUN]) } left -= d; gone += d } const steps = []; for (let s = 0; s < 10; s++) steps.push([.5 + (s % 2 ? -.17 : .17), 16 - s, 55.74 - s, 0, -1, s * 2]); return { l, steps, from: now, down: Infinity, end: Infinity } };
  const drawPrints = () => { if (!prints) return; if (now > prints.end) { prints = null; return } const a = clamp((prints.end - now) / 100, 0, 1) * 200, uv = dots.paw.uv ||= sheet(dots.paw); for (const [l, t0] of [[prints.l, prints.from], [prints.steps, prints.down]]) for (const [x, y, z, fx, fz, t] of l) { const g = clamp((now - t0 - t) / 4, 0, 1); if (!(g > 0) || Math.hypot(x - me.x, z - me.z) > 40) continue; const s = .2 * g, h = y + .03, rx = -fz * s, rz = fx * s, ux = fx * s, uz = fz * s; soft(rel([x - rx + ux, h, z - rz + uz, x - rx - ux, h, z - rz - uz, x + rx - ux, h, z + rz - uz, x + rx + ux, h, z + rz + uz]), uv, -2, 255, 205, 110, a) } };

  // -------------------------------------------------------------- Maren, the pedlar with the lanterns
  class Maren extends Figure {
    constructor(M, at) { super(M, at[0], at[1], at[2], at[3]); this.r = M.r; this.looks = 0; this.raised = 0; this.blink = 12; this.tap = 40; this.tapped = 0; this.shut = 0; this.warm = 1; this.T = this.pose(now) }
    tick() { this.keep(); if (--this.blink <= 0) { this.blink = Math.random() < .2 ? 8 : 50 + Math.random() * 80; this.shut = 3 } else if (this.shut > 0) this.shut--; if (--this.tap <= 0) { this.tap = 150 + Math.random() * 200; this.tapped = 6 } else if (this.tapped > 0 && --this.tapped == 0 && this.far < 8) noise('click', .12, .5);
      const d = Math.hypot(me.x - this.x, me.z - this.z), near = d < 7, w = wick && !wick.way && wick.stop == 'maren' ? wick : null, T = near ? me : w, t = now / 20; let want = .25 * Math.sin(t * .35); if (T) { const a = this.yaw * RAD, dx = T.x - this.x, dz = T.z - this.z; want = clamp(Math.atan2(dx * Math.cos(a) + dz * Math.sin(a), -dx * Math.sin(a) + dz * Math.cos(a)), -.9, .9) }
      this.nod = near || !w ? .04 : .32; this.looks += (want - this.looks) * .18; this.raised += ((near || w ? 1 : 0) - this.raised) * .16;
      if (near && !this.told && env.playing() && !(wick && wick.lead == 2)) { this.told = 1; say2('You are new here. ' + (touch ? 'Tap' : 'Click') + ' me, and I will tell you who sleeps behind those gates.') } }
    pose(n) { const M = this.M, t = n / 20, I = [0, 0, 0, 1], o = [], arm = M.pivots[M.bones.indexOf('a')], held = M.pivots[M.bones.indexOf('l4')], q = about(1, 0, 0, -.45 * this.raised), h = turn(q, held.map((v, i) => v - arm[i])), lift = h.map((v, i) => v + arm[i] - held[i]), breath = .007 + .007 * Math.sin(t * Math.PI / 2);
      M.bones.forEach((b, i) => { const p = M.pivots[i]; let r = I, d = [0, 0, 0], k = 1; if (b == 'h' || b == 'e') { r = qmul(about(0, 1, 0, this.looks), about(1, 0, 0, this.nod || .04)); d = [0, breath, 0]; if (b == 'e' && this.shut) k = .4 } else if (b == 'a') r = q; else if (b == 's') d = [0, this.tapped ? .09 * Math.sin(this.tapped / 6 * Math.PI) : 0, 0]; else if (b[0] == 'l') { const j = +b[1]; r = qmul(about(0, 0, 1, .08 * Math.sin(t * 1.9 + j * 1.3)), about(1, 0, 0, .05 * Math.sin(t * 1.4 + j * 2.1))); if (b == 'l4') d = lift } o.push([0, 0, p[0] + d[0], p[1] + d[1], p[2] + d[2], ...r, k]) }); this.lift = lift; return o }
    extras() { const d = this.far; if (d > 60) return; const M = this.M, t = now / 20; for (const k in M.lamps) { const l = M.lamps[k], i = M.bones.indexOf(k), r = this.T[i], p = M.pivots[i], v = turn([r[5], r[6], r[7], r[8]], l.at.map((c, j) => c - p[j])), w = this.out(r[2] + v[0], r[3] + v[1], r[4] + v[2]), f = 1 + .12 * Math.sin(t * 7 + i * 2) * Math.sin(t * 3.1 + i); flare(w[0], w[1], w[2], l.size * 1.15 * f, l.cold ? 0x5adfff : 0xffc45a, 120) }
      const l = M.lamps.l4.at, a = t * 1.7, r = .4 + .13 * Math.sin(t * .9), c = this.out(l[0] + this.lift[0] + Math.cos(a) * r, l[1] + this.lift[1] + .12 + .2 * Math.sin(t * 1.3), l[2] + this.lift[2] + Math.sin(a) * r), up = (now >> 1 & 1) ? .075 : -.02, x = Math.cos(a), z = Math.sin(a), wh = [255, 255, 255, 255]; if (d < 24) for (const s of [1, -1]) soft(rel([c[0], c[1], c[2], c[0] + x * s * .075, c[1] + up, c[2] + z * s * .075, c[0] + x * s * .075 - z * .07, c[1] + up, c[2] + z * s * .075 + x * .07, c[0] - z * .07, c[1], c[2] + x * .07]), UV[0], -1, 243, 227, 196, 255);
      if (d < 26) { label(D.name, this.x, this.y + 2.95, this.z, .22, 0xffb21a); label((touch ? 'Tap' : 'Click') + ' to talk', this.x, this.y + 2.68, this.z, .16, 0xd0d0d0) } }
  }

  // -------------------------------------------------------------- coming and going
  const load = async id => { await env.script('mobs_' + id); await env.script('wick'); const a = await unpack(CREST_PLAY['mobs_' + id]), w = load.wick ||= await unpack(CREST_PLAY.wick); return { a, w } };
  const leave = () => { if (D) { for (const k in D.models || {}) drop(D.models[k]); drop(D.maren); drop(D.arch) } D = G = null; mobs = []; halls = []; boss = wick = maren = gate = prints = null; foes('') };
  const enter = (id, g, { a, w }) => {
    G = g; D = a.h; now = env.ticks(); const WM = w.M ||= ready(w.h.models.wick, w.v); if (!WM.gl) build(WM);
    for (const k in D.models || {}) ready(D.models[k], a.v);
    if (id == 'hub') { D.roads = roads(); build(D.maren); build(D.arch); maren = new Maren(D.maren, D.at); gate = new Figure(D.arch, ...D.arch.at, 0); gate.pose = n => { const t = n / 20; return [[0, 0, 0, 0, 0, 0, 0, 0, 1, 1], [0, 0, 0, 5.5 + .06 * Math.sin(t * 2), 0, ...qmul(qmul(about(0, 1, 0, t * 2.5), about(1, 0, 0, .9553)), about(0, 0, 1, TAU / 8)), 1]] }; gate.shine(); maren.shine();
      const s = pickOf(D.spots); wick = new Wick(WM, D.roads[s][0][1][0], rnd(0, 360)); wick.stop = s; wick.stay = now + 600 + Math.random() * 900; if (first) { first = false; wick.lead = 1; wick.hidden = true } }
    else { halls = D.rooms.map(r => new Hall(r)); wick = new Wick(WM, D.wick, D.wick[3]); const b = D.boss, M = D.models[b.kind]; boss = new Figure(M, b.at[0], floor(b.at[0], b.at[1] + .4, b.at[2]) ?? b.at[1], b.at[2], 0); boss.r = M.r; boss.name = M.name; boss.py = boss.y; boss.shine() }
    if (wick) wick.shine() };
  let shown = ''; const foes = s => { if (s == shown) return; shown = s; const e = env.$('.foes'); e.textContent = s; e.hidden = !s };
  const tick = n => {
    now = n; if (!D) return; let s = ''; for (const h of halls) if (h.tick() && h.st == 1) s = h.r.name + ' · ' + (h.left == 1 && h.big ? h.r.boss[2] : h.left + (h.left == 1 ? ' enemy left' : ' enemies left')); foes(s);
    for (const m of mobs) m.tick(); if (mobs.some(m => m.gone)) mobs = mobs.filter(m => !m.gone);
    if (boss) { boss.keep(); if (boss.far < 60) { aura(boss); if (boss.far < 42 && Math.abs(me.y - boss.y) < 16) { const off = Math.abs(((Math.atan2(-(me.x - boss.x), me.z - boss.z) / RAD - boss.yaw) % 360 + 540) % 360 - 180); if (off > 12) boss.turning = 1; else if (off < 2) boss.turning = 0; if (boss.turning) boss.face(me.x, me.z, 1.6); if (!boss.told && boss.far < 30) { boss.told = 1; hint((touch ? 'Tap ' : 'Click ') + boss.name + ', to learn how to fight for real.', 8) } } } }
    if (wick) { if (!wick.hidden) wick.tick(); if (maren) wickInHub(wick) } if (maren) { maren.tick(); gate.clock++ }
    if (now % 3 == 0) { const t = touch ? null : target(); env.root.classList.toggle('point', !!t) } };
  const all = () => { const l = mobs.slice(); if (boss) l.push(boss); if (wick && !wick.hidden) l.push(wick); if (maren) l.push(maren, gate); return l };

  // -------------------------------------------------------------- drawing. pass 0: solid, pass 1: glass
  let list = [];
  const draw = (pass, m, fog, fr, t, al) => {
    if (!D) return 0; let n = 0; const E = env.eye(), V = env.view();
    if (!pass) list = all().filter(f => { const x = f.x - E[0], y = f.y + f.M.h / 2 - E[1], z = f.z - E[2], r = f.M.h + f.M.r + 1; f.dd = Math.hypot(x, y, z); if (f.dd > fr[1] + 6) return false; if (-(x * V[2] + y * V[6] + z * V[10]) < -r) return false; f.place(t, al); return true });
    if (!list.length) return 0; gl.useProgram(P.p); gl.uniformMatrix4fv(U.m, false, m); gl.uniform3fv(U.fog, fog); gl.uniform2fv(U.fr, fr); gl.uniform1f(U.gamma, set.gamma); gl.uniform1f(U.day, G.id == 'conservatory' ? 1 : .9); gl.uniform1f(U.cut, pass ? .02 : .5); gl.uniform1i(U.tex, 0);
    for (const f of list) { const g = f.M.gl, k = pass ? g.glass : g.solid; if (!k) continue; gl.uniform4fv(U['p[0]'], f.p); gl.uniform4fv(U['q[0]'], f.q); gl.uniform2f(U.lv, f.lv[0] * 240 / 255, f.lv[1] * 240 / 255); gl.uniform4f(U.tint, 1, .16, .12, f.red ? .5 : 0); gl.bindVertexArray(g.vao); gl.drawElements(gl.TRIANGLES, k * 6, gl.UNSIGNED_INT, pass ? g.solid * 24 : 0); n += k * 2 } gl.bindVertexArray(null); return n };
  const extras = () => { if (!D) return; if (maren) { maren.extras(); for (const [x, y, z, s, cold] of D.arch.lamps) { const w = gate.out(x, y, z); flare(w[0], w[1], w[2], s * 1.3, cold ? 0x5adfff : 0xffc45a, 110) } } drawPrints() };

  // -------------------------------------------------------------- what the player points at
  const target = dir => {
    if (!D) return null; const E = env.eye(), d = dir || env.look(); let best = null, bt = 1e9;
    for (const f of all()) { if (f == gate || f.dead || f.grow < .5) continue; const reach = f == boss ? 34 : f == maren ? 7 : touch ? 8 : 6.5, r = f == boss ? Math.min(f.r, 2.6) : f.r + .15, lo = [f.x - r, f.y - .1, f.z - r], hi = [f.x + r, f.y + f.M.h + .1, f.z + r]; let a = 0, b = reach, ok = true;
      for (let i = 0; i < 3 && ok; i++) { if (Math.abs(d[i]) < 1e-6) { ok = E[i] > lo[i] && E[i] < hi[i]; continue } let p = (lo[i] - E[i]) / d[i], q = (hi[i] - E[i]) / d[i]; if (p > q) [p, q] = [q, p]; a = Math.max(a, p); b = Math.min(b, q); if (a > b) ok = false }
      if (ok && a < bt) { const k = a + .01; if (a < .1 || clear(E, [E[0] + d[0] * k, E[1] + d[1] * k, E[2] + d[2] * k])) { bt = a; best = f } } }
    return best };
  /** use: the other mouse button, E, or a finger. True when something was there. */
  const click = (dir, use) => { const f = target(dir); if (!f) return false; if (f == boss) env.challenge(boss.name); else if (f == maren) env.book(D.book); else if (f == wick) use ? wick.pet() : wick.ouch(); else f.hit(); return true };
  return { load, enter, leave, tick, draw, extras, click, target, get mobs() { return mobs }, get halls() { return halls }, get boss() { return boss }, get wick() { return wick }, get maren() { return maren }, get book() { return D && D.book }, get prints() { return prints } };
};
/* The CrestHaven hub and dungeons, playable in a browser. No libraries. Start it with CrestPlay.open(element, {base: 'address of this folder/'}) */
(() => {
const NAMES = {
  hub: ['The Cosmic Anchor', 'The hub', '#8fd6ff'], conservatory: ['The Whispering Conservatory', 'the Verdant Matriarch', '#4fe07a'], kiln: ['The Slumbering Kiln', 'Ignis', '#ff8a3a'],
  barrow: ['The Silent Barrow', 'the Pale Sovereign', '#6ccbff'], cathedral: ['The Drowned Cathedral', 'Thalassor', '#22d3c5'], cradle: ["The Anchor's Cradle", 'the Dissonant Warden', '#b13cff'] };
const PAL = { conservatory: [0x4FE07A, 0xDDFFC8, 0x14492A, 0xFF7CC4, 'fireflies'], kiln: [0xFF7A1A, 0xFFE9A0, 0x4A0E02, 0xFF2A00, 'embers'], barrow: [0x6CCBFF, 0xF0FCFF, 0x143763, 0xA890FF, 'snow'], cathedral: [0x22D3C5, 0xD0FFF6, 0x04303C, 0x3F7BFF, 'bubbles'], cradle: [0x8FD6FF, 0xF4FBFF, 0x2A0C52, 0xB13CFF, 'dust'], hub: [0x8FD6FF, 0xF4FBFF, 0x2A0C52, 0xB13CFF, 'dust'] };
const HUES = { green: 0x4FE07A, orange: 0xFF7A1A, blue: 0x5AB8FF, cyan: 0x22E3D5, purple: 0xB13CFF, white: 0xF4FBFF, gold: 0xFFD25A, red: 0xFF3020, pink: 0xFF7CC4 };
const css = c => '#' + c.toString(16).padStart(6, '0'), clamp = (v, a, b) => v < a ? a : v > b ? b : v, rnd = (a, b) => a + Math.random() * (b - a), TAU = Math.PI * 2;

// ---------------------------------------------------------------- small maths. Matrices are column by column, as WebGL wants them
const mul = (a, b, o = new Float32Array(16)) => { for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[r + 4] * b[c * 4 + 1] + a[r + 8] * b[c * 4 + 2] + a[r + 12] * b[c * 4 + 3]; return o };
const lens = (fov, asp, n, f) => { const t = 1 / Math.tan(fov / 2), m = new Float32Array(16); m[0] = t / asp; m[5] = t; m[10] = (f + n) / (n - f); m[11] = -1; m[14] = 2 * f * n / (n - f); return m };
const slerp = (a, b, t, o) => { let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = 1; if (d < 0) { d = -d; s = -1 } let p = 1 - t, q = t * s; if (d < .9995) { const th = Math.acos(d), i = 1 / Math.sin(th); p = Math.sin((1 - t) * th) * i; q = Math.sin(t * th) * i * s } let n = 0; for (let k = 0; k < 4; k++) { o[k] = a[k] * p + b[k] * q; n += o[k] * o[k] } n = 1 / Math.sqrt(n || 1); for (let k = 0; k < 4; k++) o[k] *= n };
const half = h => { const s = h >> 15 ? -1 : 1, e = h >> 10 & 31, f = h & 1023; return e ? s * 2 ** (e - 15) * (1 + f / 1024) : s * 2 ** -14 * (f / 1024) };

const open = async (host, opt = {}) => {
  const base = opt.base ?? '', touch = opt.touch ?? matchMedia('(pointer: coarse)').matches, slim = touch;
  const root = document.createElement('div'); root.className = 'crest-play' + (touch ? ' touch' : ''); root.tabIndex = -1; root.innerHTML = HTML; host.append(root);
  const $ = s => root.querySelector(s), cv = $('canvas'), gl = cv.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  const stop = new AbortController(), on = (t, k, f, o = {}) => t.addEventListener(k, f, { signal: stop.signal, ...o });
  if (!gl) { opt.quit = () => root.remove(); $('.load').hidden = true; $('.start').hidden = false; $('.fade').classList.remove('on'); if (opt.onclose) { $('.x').hidden = false; $('.x').onclick = () => opt.onclose() } $('.start').innerHTML = '<h1>This browser cannot draw 3D</h1><p>Try a recent Chrome, Edge, Firefox or Safari.</p>'; return }
  const set = { gamma: .9, sound: .6, sens: 1, fov: 70, ...JSON.parse((() => { try { return localStorage.crestPlay || '{}' } catch { return '{}' } })()) }, keep = () => { try { localStorage.crestPlay = JSON.stringify(set) } catch {} };

  // -------------------------------------------------------------- loading
  const script = (f, tries = 3) => new Promise((ok, no) => { if (self.CREST_PLAY && CREST_PLAY[f]) return ok(); const s = document.createElement('script'); s.src = base + 'data/' + f + '.js'; s.onload = ok; s.onerror = () => { s.remove(); tries > 1 ? setTimeout(() => script(f, tries - 1).then(ok, no), 700) : no(new Error('Could not load ' + f)) }; document.head.append(s) });
  const worker = new Worker(URL.createObjectURL(new Blob(['(' + crestWorker + ')()'], { type: 'text/javascript' })));
  let blocks, TEX, waiting = {};
  const reply = t => new Promise(r => waiting[t] = r);
  worker.onmessage = e => { const m = e.data; if (m.t == 'mesh') return meshed(m); if (m.t == 'fail') return oops(m.m); waiting[m.t]?.(m) };
  const oops = m => { if (!alive) return; console.error('CrestPlay', m); $('.load b').textContent = 'Something went wrong. Reload the page to try again.' };

  // -------------------------------------------------------------- drawing
  const prog = (vs, fs) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const h = gl.createShader(t); gl.shaderSource(h, '#version 300 es\nprecision highp float;precision highp sampler2DArray;\n' + s); gl.compileShader(h); gl.attachShader(p, h) } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) + gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s))); const u = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const k = gl.getActiveUniform(p, i).name; u[k] = gl.getUniformLocation(p, k) } return { p, u } };
  const LIGHT = 'uniform float gamma,day;vec3 lamp(vec2 l){float b=l.x/(4.-3.*l.x),s=l.y/(4.-3.*l.y)*day;vec3 c=vec3(b,b*((b*.5+.5)*.5+.5),b*(b*b*.5+.5))*1.12+vec3(s);c=clamp(mix(c,vec3(.78,.8,.9),.11),0.,1.);vec3 d=1.-c;d=1.-d*d*d*d;return mix(c,d,gamma);}';
  const world = prog(`uniform mat4 m;uniform vec3 eye;uniform float time;layout(location=0)in vec4 a;layout(location=1)in vec4 l;layout(location=2)in vec2 t;out vec3 uv;out vec3 col;out float far;out vec2 sea;${LIGHT}
void main(){vec3 p=(a.xyz-256.)/256.;int f=int(l.w*255.+.5);uv=vec3((t-2048.)/1024.,a.w);sea=vec2(0);if(f>0){float s=f==2?.05:.11;uv.xy+=vec2(sin(time*.35+p.z*.25)*.18,time*s);sea=vec2(f,0);if(f==1)p.y-=.02+.018*sin(time*1.7+p.x*.9+p.z*1.3);}
vec3 q=p-eye;far=length(q);col=lamp(l.xy*255./240.)*l.z;gl_Position=m*vec4(q,1);}`,
    `uniform sampler2DArray tex;uniform vec3 fog;uniform vec2 fr;uniform float cut,time;in vec3 uv;in vec3 col;in float far;in vec2 sea;out vec4 o;void main(){vec4 c=texture(tex,uv);if(c.a<cut)discard;if(cut>0.)c.a=1.;vec3 r=c.rgb*col;if(sea.x>1.5)r=c.rgb*(1.02+.1*sin(time*1.3+uv.y*3.));float f=clamp((far-fr.x)/(fr.y-fr.x),0.,1.);o=vec4(mix(r,fog,f*f),c.a);}`);
  const fx = prog(`uniform mat4 m;layout(location=0)in vec3 p;layout(location=1)in vec4 c;layout(location=2)in vec3 t;out vec4 col;out vec3 uv;out float far;void main(){col=c;uv=t;far=length(p);gl_Position=m*vec4(p,1);}`,
    `uniform sampler2DArray tex;uniform sampler2D ink;uniform vec3 fog;uniform vec2 fr;in vec4 col;in vec3 uv;in float far;out vec4 o;void main(){vec4 c=col;if(uv.z>=0.)c*=texture(tex,uv);else if(uv.z<-1.5)c*=texture(ink,uv.xy);if(c.a<.02)discard;float f=clamp((far-fr.x)/(fr.y-fr.x),0.,1.);o=vec4(mix(c.rgb,fog,f*f),c.a);}`);
  const sky = prog(`out vec2 q;void main(){q=vec2(gl_VertexID&1,gl_VertexID>>1)*4.-1.;gl_Position=vec4(q,1,1);}`,
    `uniform mat4 inv;uniform vec3 lo,hi;uniform float night;in vec2 q;out vec4 o;float h(vec3 p){return fract(sin(dot(p,vec3(12.9,78.2,37.7)))*43758.5);}void main(){vec4 a=inv*vec4(q,1,1);vec3 d=normalize(a.xyz/a.w);float t=smoothstep(-.05,.55,d.y);vec3 c=mix(lo,hi,t);vec2 s=abs(d.xz)/max(d.y,.01);if(night<.5&&d.y>0.&&max(s.x,s.y)<.16)c=mix(c,vec3(1,.98,.86),.95);if(night>.5){vec3 g=floor(d*90.);float r=h(g);if(r>.9965)c+=vec3(.5,.55,.8)*(r-.9965)*280.;}o=vec4(c,1);}`);
  const texA = gl.createTexture(), ink = gl.createTexture();
  let sharp = 0;
  const pictures = async () => {
    const im = new Image(); im.src = 'data:image/png;base64,' + CREST_PLAY.tex; await im.decode();
    const c = document.createElement('canvas'), n = im.height / 16; c.width = 16; c.height = im.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0);
    const d = x.getImageData(0, 0, 16, im.height).data;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, texA); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 5, gl.RGBA8, 16, 16, n);
    // smaller copies by hand: colours of see-through dots stay out of the mean, and leaves keep their holes
    let s = 16, a = new Uint8Array(d);
    for (let l = 0; l < 5; l++) {
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, l, 0, 0, 0, s, s, n, gl.RGBA, gl.UNSIGNED_BYTE, a); if (s == 1) break;
      const h = s / 2, b = new Uint8Array(h * h * n * 4);
      for (let t = 0; t < n; t++) for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) { let r = 0, g = 0, u = 0, k = 0; for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const o = ((t * s + y * 2 + j) * s + x * 2 + i) * 4, w = a[o + 3]; r += a[o] * w; g += a[o + 1] * w; u += a[o + 2] * w; k += w } const o = ((t * h + y) * h + x) * 4; if (k) { b[o] = r / k; b[o + 1] = g / k; b[o + 2] = u / k } b[o + 3] = Math.min(255, k / 4 * 1.12) }
      a = b; s = h;
    }
    const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D_ARRAY, an.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  };
  // one sheet for words, runes, paintings and particles
  const SHEET = 2048, pad = document.createElement('canvas'); pad.width = pad.height = SHEET; const pen = pad.getContext('2d', { willReadFrequently: false });
  let shelf = [0, 0, 0], inkNew = false, words = new Map(), dots = {};
  const room = (w, h) => { if (shelf[0] + w + 2 > SHEET) shelf = [0, shelf[1] + shelf[2] + 2, 0]; const r = [shelf[0], shelf[1], w, h]; shelf[0] += w + 2; shelf[2] = Math.max(shelf[2], h); inkNew = true; return r };
  const wipe = () => {
    pen.clearRect(0, 0, SHEET, SHEET); shelf = [0, 0, 0]; words = new Map(); inkNew = true;
    const shape = { dot: ['.##.', '####', '####', '.##.'], sq: ['##', '##'], petal: ['.##.', '####', '.###', '..#.'], flame: ['..#..', '.##..', '.###.', '#####', '.###.'], smoke: ['..####..', '.######.', '########', '########', '########', '.######.', '..###...', '........'], flake: ['#.#.#', '.###.', '#####', '.###.', '#.#.#'], ring: ['.####.', '#....#', '#.#..#', '#....#', '#....#', '.####.'], spark: ['..#..', '..#..', '#####', '..#..', '..#..'], heart: ['.#.#.', '#####', '#####', '.###.', '..#..'], note: ['..##.', '..#.#', '..#..', '###..', '###..'], paw: ['.#.#.', '#.#.#', '.....', '.###.', '#####', '.###.'] };
    for (const k in shape) { const s = shape[k], r = room(s[0].length, s.length); pen.fillStyle = '#fff'; s.forEach((l, y) => [...l].forEach((c, x) => c == '#' && pen.fillRect(r[0] + x, r[1] + y, 1, 1))); dots[k] = r }
    const r = room(64, 64), g = pen.createRadialGradient(r[0] + 32, r[1] + 32, 0, r[0] + 32, r[1] + 32, 31); g.addColorStop(0, '#fff'); g.addColorStop(.35, '#ffffff88'); g.addColorStop(1, '#fff0'); pen.fillStyle = g; pen.fillRect(r[0], r[1], 64, 64); dots.soft = r;
  };
  const FONT = '600 34px "Pixelify Sans", Fredoka, "Trebuchet MS", sans-serif';
  const write = (s, rune) => {
    const k = (rune ? '~' : '') + s; if (words.has(k)) return words.get(k);
    pen.font = FONT; const w = rune ? 32 * s.length : Math.ceil(pen.measureText(s).width) + 4, r = room(w, 42); pen.fillStyle = pen.strokeStyle = '#fff'; pen.textBaseline = 'middle';
    if (rune) [...s].forEach((c, i) => { // our own runes: a few strokes chosen by the letter
      let q = c.charCodeAt(0) * 7919; const n = () => (q = q * 16807 % 2147483647) / 2147483647; pen.lineWidth = 4; pen.beginPath(); const x = r[0] + i * 32 + 16, y = r[1] + 21; pen.moveTo(x, y - 16); pen.lineTo(x, y + 16);
      for (let j = 0; j < 3; j++) { const a = Math.round(n() * 4) * 7 - 14, d = n() < .5 ? -10 : 10; pen.moveTo(x, y + a); pen.lineTo(x + d, y + a + (n() < .5 ? -7 : 7)) } pen.stroke() });
    else pen.fillText(s, r[0] + 2, r[1] + 22);
    words.set(k, r); return r;
  };

  // -------------------------------------------------------------- the place we are in
  let G = null;             // everything about it
  const ibo = gl.createBuffer(); let quads = 0;
  const need = n => { if (n <= quads) return; quads = Math.max(n, 65536); const a = new Uint32Array(quads * 6); for (let i = 0, k = 0; i < quads; i++) { const b = i * 4; a[k++] = b; a[k++] = b + 1; a[k++] = b + 2; a[k++] = b; a[k++] = b + 2; a[k++] = b + 3 } gl.bindVertexArray(null); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, a, gl.STATIC_DRAW) };
  const buffer = b => { const n = b.byteLength / 64; need(n); const vao = gl.createVertexArray(), vbo = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, b, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.UNSIGNED_SHORT, false, 16, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 16, 8); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.UNSIGNED_SHORT, false, 16, 12); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo); gl.bindVertexArray(null); return { vao, vbo, n: n * 6 } };
  const meshed = m => {
    if (!G) return;
    for (const s of m.l) { const [x, y, z] = s.p, c = G.sec[(y * G.nz + z) * G.nx + x]; c.vis = s.vis; c.ready = true; for (const k of ['a', 'b', 'c']) if (s[k]) c[k] = buffer(s[k]) }
    G.dirty = true; G.done = m.done; progress(.45 + .55 * m.done);
  };
  const free = () => { if (!G) return; for (const s of G.sec) for (const k of ['a', 'b', 'c']) if (s[k]) { gl.deleteVertexArray(s[k].vao); gl.deleteBuffer(s[k].vbo) } G = null };
  const progress = f => { $('.load i').style.width = Math.round(f * 100) + '%' };

  let busy = false;
  const go = async (id, where) => {
    if (busy) return; busy = true; keys.clear(); const n = NAMES[id];
    try {
      $('.fade').classList.add('on'); await new Promise(r => setTimeout(r, G ? 380 : 0));
      $('.load').hidden = false; $('.load b').textContent = n[0]; root.style.setProperty('--c', n[2]); progress(.04); worker.postMessage({ t: 'stop' }); free(); parts.length = 0; hint('');
      folk.leave(); await script(id); const people = await folk.load(id); progress(.2); const w = reply('place'); worker.postMessage({ t: 'place', b: CREST_PLAY[id], pick: opt.pick }); const m = await w;
      enter(id, m); folk.enter(id, G, people); warp(where || [m.h.arrive[0] + .5, m.h.arrive[1], m.h.arrive[2] + .5], id == 'kiln' ? 180 : 180);
      // the view round the player first, the rest while they look round
      while (G.done < (slim ? .45 : .3) && G.done < 1) await new Promise(r => setTimeout(r, 40));
      $('.load').hidden = true; $('.fade').classList.remove('on'); $('.start').hidden = true; music(id); rest = 0;
      if (id != 'hub') seen.add(id); if (id != 'hub' && !G.h.title?.some(t => near(t.at, 9))) title(n[0], '', PAL[id]);
    } catch (e) { oops(e.stack || e) }
    busy = false;
  };
  const seen = new Set();
  const enter = (id, m) => {
    const h = m.h, [W, H, D] = m.dim, now = new Set(h.now), O = h.box;
    G = { id, h, W, H, D, O, grid: m.grid, glow: m.glow, rest: m.rest, PW: W + 2, PXZ: (W + 2) * (D + 2), nx: Math.ceil(W / 16), ny: Math.ceil(H / 16), nz: Math.ceil(D / 16), sec: [], done: 0, dirty: true, list: [], pal: PAL[id], told: new Set(), sky: h.box && id == 'conservatory' };
    for (let y = 0; y < G.ny; y++) for (let z = 0; z < G.nz; z++) for (let x = 0; x < G.nx; x++) G.sec.push({ x, y, z, vis: 32767, seen: 0 });
    wipe(); const mine = l => (l || []).filter(q => !q.need || now.has(q.need));
    for (const k of ['title', 'motes', 'breath', 'sound', 'picture']) G[k] = mine(h[k]).map(q => ({ ...q, t: Math.random() * 8 }));
    G.fx = mine(h.fx).map(q => new Show(q));
    G.gates = h.gates.map(g => ({ ...g, open: 0, want: false })); G.signs = [...h.signs, ...h.rooms.filter(r => now.has(r.name)).flatMap(r => r.signs)].map(sign);
    const course = h.rooms.find(r => r.course && now.has(r.name));
    if (course) { const [x, y, z] = course.at[0]; G.trail = { at: -1, stones: course.course.map(c => [x + c[0] + c[3] / 2, y + c[1] + 1, z + c[2] + c[3] / 2, c[3] / 2]), posts: (course.post || []).map(p => [x + p[0], y + p[1], z + p[2]]), start: h.spot.start, land: h.spot.landing }; const l = G.trail.land; G.trail.stones.push([l[0] + .5, l[1], l[2] + .5, .7]); }
    for (const p of G.picture) paint(p);
    G.ways = (h.routes || []).map(([to, c]) => { const p = []; for (let i = 0; i + 5 < c.length; i += 3) { const n = Math.max(1, Math.round(Math.hypot(c[i + 3] - c[i], c[i + 4] - c[i + 1], c[i + 5] - c[i + 2]) * 2)); for (let k = i ? 1 : 0; k <= n; k++) p.push([0, 1, 2].map(j => c[i + j] + (c[i + 3 + j] - c[i + j]) * k / n)) } return { to, p } });
    menu();
  };
  const near = (a, r) => Math.hypot(a[0] + .5 - me.x, a[1] + .5 - me.y - 1, a[2] + .5 - me.z) < r;

  // -------------------------------------------------------------- walking, falling, swimming: the game's own numbers, twenty steps a second
  const me = { x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0, yaw: 180, pitch: 0, ground: false, eye: 1.62, peye: 1.62, sneak: false, run: false, wet: 0, hot: 0, walked: 0, safe: [] };
  const FULL = [[0, 0, 0, 16, 16, 16]], NOTHING = [];
  const cell = (x, y, z) => { x -= G.O[0]; y -= G.O[1]; z -= G.O[2]; if (x < -1 || z < -1 || y < -1 || x > G.W || z > G.D || y > G.H) return y > G.H ? 1 : 0; return G.grid[(y + 1) * G.PXZ + (z + 1) * G.PW + x + 1] };
  const block = (x, y, z) => { const v = cell(x, y, z); return v ? blocks[v - 1] : null };
  const shape = (x, y, z) => { const b = block(x, y, z); if (!b) return FULL; return b.k == 1 ? FULL : b.k || NOTHING };
  const boxes = (x0, y0, z0, x1, y1, z1) => {
    const l = []; for (let y = Math.floor(y0) - 1; y <= Math.floor(y1); y++) for (let z = Math.floor(z0); z <= Math.floor(z1); z++) for (let x = Math.floor(x0); x <= Math.floor(x1); x++) for (const b of shape(x, y, z)) { const q = [x + b[0] / 16, y + b[1] / 16, z + b[2] / 16, x + b[3] / 16, y + b[4] / 16, z + b[5] / 16]; if (q[0] < x1 && q[3] > x0 && q[1] < y1 && q[4] > y0 && q[2] < z1 && q[5] > z0) l.push(q) }
    for (const g of G.gates) if (g.open < .6) { const b = g.b; if (b[0] < x1 && b[3] + 1 > x0 && b[1] < y1 && b[4] + 1 > y0 && b[2] < z1 && b[5] + 1 > z0) l.push([b[0], b[1], b[2], b[3] + 1, b[4] + 1, b[5] + 1]) }
    return l;
  };
  const R = .3, tall = () => me.sneak ? 1.5 : 1.8, E = 1e-7;
  const slide = (l, ax, d, x, y, z, h) => { // how far a body can go along one axis
    const lo = [x - R, y, z - R], hi = [x + R, y + h, z + R], b = (ax + 1) % 3, c = (ax + 2) % 3;
    for (const q of l) { if (hi[b] <= q[b] + E || lo[b] >= q[b + 3] - E || hi[c] <= q[c] + E || lo[c] >= q[c + 3] - E) continue; if (d > 0 && hi[ax] <= q[ax] + E) d = Math.min(d, q[ax] - hi[ax]); else if (d < 0 && lo[ax] >= q[ax + 3] - E) d = Math.max(d, q[ax + 3] - lo[ax]) }
    return Math.abs(d) < E ? 0 : d;
  };
  const shove = (dx, dy, dz, x, y, z, h) => {
    const l = boxes(x - R + Math.min(dx, 0) - .01, y + Math.min(dy, 0) - .01, z - R + Math.min(dz, 0) - .01, x + R + Math.max(dx, 0) + .01, y + h + Math.max(dy, 0) + .01, z + R + Math.max(dz, 0) + .01);
    const ry = dy && slide(l, 1, dy, x, y, z, h); y += ry; let rx, rz; if (Math.abs(dx) >= Math.abs(dz)) { rx = dx && slide(l, 0, dx, x, y, z, h); rz = dz && slide(l, 2, dz, x + rx, y, z, h) } else { rz = dz && slide(l, 2, dz, x, y, z, h); rx = dx && slide(l, 0, dx, x, y, z + rz, h) } return [rx, ry, rz];
  };
  const fits = (x, y, z, h) => !boxes(x - R + .001, y + .001, z - R + .001, x + R - .001, y + h - .001, z + R - .001).length;
  const move = () => {
    let dx = me.vx, dy = me.vy, dz = me.vz; const h = tall();
    if (me.stuck) { dx *= me.stuck; dz *= me.stuck; dy *= me.stuck * .8; me.vx = me.vy = me.vz = 0; me.stuck = 0 }
    if (me.sneak && me.ground && dy <= 0) { const falls = (a, b) => !boxes(me.x + a - R, me.y - .6, me.z + b - R, me.x + a + R, me.y, me.z + b + R).length, st = v => Math.abs(v) < .05 ? 0 : v - Math.sign(v) * .05; while (dx && falls(dx, 0)) dx = st(dx); while (dz && falls(0, dz)) dz = st(dz); while (dx && dz && falls(dx, dz)) { dx = st(dx); dz = st(dz) } }
    let r = shove(dx, dy, dz, me.x, me.y, me.z, h);
    const hit = r[0] != dx || r[2] != dz, down = dy < 0 && r[1] != dy;
    if (hit && (me.ground || down)) { // up a step
      const up = shove(0, .6, 0, me.x, me.y, me.z, h)[1], a = shove(dx, 0, dz, me.x, me.y + up, me.z, h), dn = shove(0, -up, 0, me.x + a[0], me.y + up, me.z + a[2], h)[1];
      if (a[0] * a[0] + a[2] * a[2] > r[0] * r[0] + r[2] * r[2] + 1e-6) r = [a[0], up + dn, a[2]];
    }
    me.x += r[0]; me.y += r[1]; me.z += r[2]; const bump = Math.abs(r[0] - dx) > 1e-5 || Math.abs(r[2] - dz) > 1e-5;
    const was = me.ground, fell = me.vy; me.ground = down || dy < 0 && r[1] > dy; me.wall = bump;
    if (r[0] != dx) me.vx = 0; if (r[2] != dz) me.vz = 0;
    if (r[1] != dy) { const b = under(); if (b && b.i == 'slime_block' && !me.sneak && dy < -.1) { me.vy = -dy; me.ground = false } else me.vy = 0 }
    if (me.ground && !was && fell < -.35) { step(1); me.dip = Math.min(.25, -fell * .22) }
    if (me.ground && !me.wet) { me.walked += Math.hypot(r[0], r[2]) * .6; if (me.walked > 1) { me.walked = 0; if (!me.sneak) step(.55) } }
  };
  const under = () => block(Math.floor(me.x), Math.floor(me.y - .2), Math.floor(me.z)) || block(Math.floor(me.x), Math.floor(me.y - .5), Math.floor(me.z));
  const soak = w => { let m = 0; for (let y = Math.floor(me.y); y <= Math.floor(me.y + tall()); y++) for (const [a, b] of [[0, 0], [-.29, -.29], [.29, .29], [-.29, .29], [.29, -.29]]) { const q = block(Math.floor(me.x + a), y, Math.floor(me.z + b)); if (q && q.w == w) m = Math.max(m, y + (q.h ? q.h / 9 : .89) - me.y) } return m };
  const input = () => {
    const k = keys, f = (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0), s = (k.has('a') || k.has('arrowleft') ? 1 : 0) - (k.has('d') || k.has('arrowright') ? 1 : 0);
    return { f: f || stick.y, s: s || stick.x, jump: k.has(' ') || stick.jump, sneak: k.has('shift') || stick.sneak, run: k.has('control') || k.has('r') };
  };
  let last = 0, rest = 0;
  const tick = () => {
    me.px = me.x; me.py = me.y; me.pz = me.z; me.peye = me.eye; ticks++;
    const i = playing ? input() : { f: 0, s: 0 };
    const low = !fits(me.x, me.y, me.z, 1.8) && fits(me.x, me.y, me.z, 1.5); me.sneak = !!i.sneak && !me.wet || low; me.eye += ((me.sneak ? 1.27 : 1.62) - me.eye) * .5; me.dip = (me.dip || 0) * .7;
    if (i.run || stick.y > .92) me.run = true; if (i.f < .7 || me.sneak || me.wall && !me.wet) me.run = false;
    const w = soak(1), hot = soak(2); if (w > .4 && !me.wet) noise('splash', .5); me.wet = w; if (Math.abs(me.vx) < .003) me.vx = 0; if (Math.abs(me.vy) < .003) me.vy = 0; if (Math.abs(me.vz) < .003) me.vz = 0;
    const inside = block(Math.floor(me.x), Math.floor(me.y), Math.floor(me.z)), climb = inside && inside.z; if (inside && inside.i == 'powder_snow') me.stuck = .9;
    if (i.jump) { if (w > (me.ground ? .4 : 0) || hot > .4) me.vy += .04; else if (me.ground && !(me.wait > 0)) { const b = under(); me.vy = .42 * (b && b.i == 'honey_block' ? .5 : 1); if (me.run) { const a = me.yaw * Math.PI / 180; me.vx -= Math.sin(a) * .2; me.vz += Math.cos(a) * .2 } me.wait = 10; me.ground = false; me.hop = true } } else me.wait = 0; me.wait--;
    const n = Math.max(1, Math.hypot(i.f, i.s)), k = (me.sneak ? .3 : 1) * .98, f = i.f / n * k, s = i.s / n * k, a = me.yaw * Math.PI / 180, sn = Math.sin(a), cs = Math.cos(a), push = v => { me.vx += (s * cs - f * sn) * v; me.vz += (f * cs + s * sn) * v };
    if (w > 0) { push(.02 * (me.run ? 1.6 : 1.15)); if (i.sneak) me.vy -= .04; const y = me.y; move(); if (me.wall && climb) me.vy = .2; const d = me.run ? .88 : .82; me.vx *= d; me.vz *= d; me.vy = me.vy * .8 - .005; if (me.wall && fits(me.x + me.vx, me.y + .6 - me.y + y + me.vy, me.z + me.vz, 1.8)) me.vy = .3 }
    else if (hot > 0) { push(.02); move(); me.vx *= .5; me.vy = me.vy * .5 - .02; me.vz *= .5 }
    else {
      const b = under(), slip = me.ground ? b && b.f || .6 : 1, g = slip * .91, sp = b && me.ground && (b.i == 'honey_block' || b.i == 'soul_sand') ? .4 : 1; push(me.ground ? (me.run ? .13 : .1) * .216 / (slip * slip * slip) : me.run ? .026 : .02);
      if (climb) { me.vx = clamp(me.vx, -.15, .15); me.vz = clamp(me.vz, -.15, .15); me.vy = Math.max(me.vy, me.sneak ? 0 : -.15) }
      // phones: a small jump by itself in front of a block
      if (touch && me.ground && me.wall && f > .3 && !me.sneak && fits(me.x + me.vx * 2, me.y + 1.05, me.z + me.vz * 2, 1.8)) me.vy = .42;
      move(); if (climb && (me.wall || i.jump)) me.vy = .2;
      me.vy = (me.vy - .08) * .98; me.vx *= g * sp; me.vz *= g * sp;
    }
    if (me.vy > .5 && !me.ground && me.y > G.O[1] + G.H + 20) me.vy = 0;
    const bub = inside && inside.n == 'bubble_column'; if (bub) me.vy = Math.min(.7, me.vy + .06);
    // the last firm ground, for those who fall into fire or nothing
    if (me.ground && !hot && ticks % 10 == 0 && !strayed()) { me.safe.push([me.x, me.y, me.z]); if (me.safe.length > 4) me.safe.shift() }
    me.hot = hot > 0 ? me.hot + 1 : 0; if ((me.hot > 12 || me.y < G.O[1] - 12 || strayed() && ticks % 20 == 0) && !busy) { const p = me.safe[0] || G.start; if (me.hot) noise('hiss', .6); blink(() => warp(p)) }
    things(); folk.tick(ticks);
  };
  const strayed = () => (G.h.stray || []).some(b => me.x >= b[0] && me.x < b[3] + 1 && me.y >= b[1] && me.y < b[4] + 1 && me.z >= b[2] && me.z < b[5] + 1);
  const warp = (p, yaw) => { me.x = me.px = p[0]; me.y = me.py = p[1]; me.z = me.pz = p[2]; me.vx = me.vy = me.vz = me.hot = 0; if (yaw != null) { me.yaw = yaw; me.pitch = 0; me.safe = []; G.start = p } if (G) G.dirty = true };
  let blinking = false; const blink = f => { if (blinking) return; blinking = true; $('.fade').classList.add('on'); setTimeout(() => { f(); $('.fade').classList.remove('on'); blinking = false }, 260) };

  // -------------------------------------------------------------- what happens round the player
  const things = () => {
    const h = G.h;
    for (const [to, x0, y0, z0, x1, y1, z1, past] of h.doors) if (!busy && me.x >= x0 && me.x <= x1 + 1 && me.y >= y0 && me.y <= y1 + 1 && me.z >= z0 && me.z <= z1 + 1 && Math.abs(me.x - .5) + Math.abs(me.z - .5) >= past) { noise('gate', .8); return void go(to) }
    if (h.exit && !busy) { const d = Math.hypot(h.exit[0] + .5 - me.x, h.exit[2] + .5 - me.z), v = Math.abs(h.exit[1] - me.y); if (d < 30 && v < 12) for (let k = 0; k < 2; k++) dust(h.exit[0] + .5 + rnd(-.8, .8), h.exit[1] + rnd(0, 3), h.exit[2] + .5 + rnd(-.8, .8), HUES.gold, 0, .05, 0, 30, .06); if (d < 1.1 && v < 2) { noise('gate', .8); return void go('hub') } }
    for (const g of G.gates) {
      const b = g.b, d = Math.hypot(Math.max(b[0] - me.x, 0, me.x - b[3] - 1), Math.max(b[1] - me.y - 1, 0, me.y - b[4] - 1) * 2, Math.max(b[2] - me.z, 0, me.z - b[5] - 1));
      if (!g.want && d < 5) { g.want = true; noise('gate', .7) } g.was = g.open; if (g.want && g.open < 1) g.open = Math.min(1, g.open + .035);
    }
    for (const t of G.title) if (!G.told.has(t.nm) && near(t.at, t.r || 8)) { G.told.add(t.nm); title(t.main, t.sub, G.pal) }
    const T = G.trail;
    if (T) {
      if (T.at < 0 && Math.abs(me.y - T.start[1]) < 5 && Math.hypot(me.x - T.start[0], me.z - T.start[2]) < 9) { T.at = 0; hint('Jump from one glowing stone to the next. If you fall, ' + (touch ? 'tap' : 'click') + ' a button at the bottom.', 9) }
      if (T.at >= 0 && me.ground) for (let i = T.stones.length - 1; i >= T.at; i--) { const s = T.stones[i]; if (Math.abs(me.y - s[1]) < .3 && Math.abs(me.x - s[0]) < s[3] + .3 && Math.abs(me.z - s[2]) < s[3] + .3) { T.at = i + 1; noise('chime', .5, 1 + i * .04); if (T.at == T.stones.length) title('The far side', 'You made the jump', G.pal); break } }
      T.near = T.at >= 0 && T.at < T.stones.length && T.posts.find(p => Math.hypot(p[0] + .5 - me.x, p[1] - me.y, p[2] + .5 - me.z) < 4);
      if (T.near && !T.told) { T.told = 1 } root.classList.toggle('back', !!T.near);
    }
    for (const m of G.motes) if (ticks % 10 == 0 && near(m.at, Math.min(40, 24 + (m.r || 12)))) motes(m);
    for (const b of G.breath) { b.t += .05; const gap = b.every || 8; if (b.t > gap + 1.6) b.t = 0; else if (b.t > gap && near(b.at, 48)) puff(b); }
    for (const s of G.sound) { s.t -= .05; if (s.t < 0) { s.t = (s.every || 20) * rnd(.8, 1.2); if (near(s.at, s.r || 12)) say(s.id || 'amb', s.at, s.vol ?? .4, s.pitch ?? .7, s.r || 12) } }
    if (ticks % 2 == 0 && G.ways.length) spark();
    for (let i = parts.length - 1; i >= 0; i--) { const p = parts[i]; p.px = p.x; p.py = p.y; p.pz = p.z; if (++p.age >= p.life) { parts[i] = parts[parts.length - 1]; parts.pop(); continue } p.x += p.vx; p.y += p.vy; p.z += p.vz; p.vy -= p.g; p.vx *= p.drag; p.vy *= p.drag; p.vz *= p.drag; if (p.sway) { p.vx += Math.sin(p.age * .13 + p.sway) * .003; p.vz += Math.cos(p.age * .11 + p.sway) * .003 } }
  };
  /** at: where on the screen, if not in the middle. use: the other button, E or a finger */
  const press = (at, use) => { if (at) { const r = cv.getBoundingClientRect(), wide = r.width / r.height, k = Math.tan((wide < 1 ? Math.min(100, fovNow * 1.18) : fovNow) * Math.PI / 360), x = ((at[0] - r.left) / r.width * 2 - 1) * k * wide, y = (1 - (at[1] - r.top) / r.height * 2) * k, d = [0, 1, 2].map(i => view[i * 4] * x + view[i * 4 + 1] * y - view[i * 4 + 2]), n = Math.hypot(...d); at = d.map(v => v / n) } if (G && !busy && folk.click(at, use)) return; const T = G && G.trail; if (T && T.near) { noise('click', .6); const s = T.at ? T.stones[T.at - 1] : null, p = s ? [s[0], s[1], s[2]] : [T.start[0] + .5, T.start[1], T.start[2] + .5]; blink(() => warp(p)) } };
  // the spark that shows the way
  let sp = null;
  const spark = () => {
    let best = null, bd = 144; for (const w of G.ways) for (let i = 0; i < w.p.length; i++) { const p = w.p[i], d = (p[0] - me.x) ** 2 + ((p[1] - me.y) * 2.5) ** 2 + (p[2] - me.z) ** 2; if (d < bd - (sp && sp.w == w ? 6 : 0)) { bd = d - (sp && sp.w == w ? 6 : 0); best = { w, i } } }
    if (!best) { sp = null; return } if (!sp || sp.w != best.w || sp.s > best.i + 26 || sp.s < best.i + 3) sp = { w: best.w, s: best.i + 5 }; if (sp.s >= sp.w.p.length) { sp = null; return }
    const p = sp.w.p[sp.s], y = p[1] + 1.15 + .18 * Math.sin(sp.s * .45); dust(p[0], y, p[2], mix(G.pal[1], 0xffffff, .3), 0, 0, 0, 14, .06); dust(p[0] + rnd(-.1, .1), y + rnd(-.1, .1), p[2] + rnd(-.1, .1), G.pal[0], 0, 0, 0, 24, .035); sp.s++;
  };

  // -------------------------------------------------------------- particles
  const parts = [], mix = (a, b, f) => { let o = 0; for (const s of [16, 8, 0]) o |= Math.round((a >> s & 255) + ((b >> s & 255) - (a >> s & 255)) * f) << s; return o };
  const add = (pic, x, y, z, vx, vy, vz, col, size, life, q = {}) => { if (parts.length > (slim ? 500 : 1400)) return; parts.push({ pic, x, y, z, px: x, py: y, pz: z, vx, vy, vz, col, size, life, age: 0, g: 0, drag: .98, glow: 1, ...q }) };
  const dust = (x, y, z, c, vx = 0, vy = 0, vz = 0, life = 20, size = .1) => add('dot', x, y, z, vx, vy, vz, mix(c, Math.random() < .5 ? 0 : 0xffffff, rnd(0, .2)), size * rnd(.8, 1.2), life * rnd(.7, 1.3), { shrink: 1 });
  const KIND = {
    petals: (x, y, z) => add('petal', x, y, z, rnd(-.02, .02), -.03, rnd(-.02, .02), Math.random() < .5 ? 0xffc4e4 : 0xf59ccf, .11, 160, { drag: 1, sway: Math.random() * 9 }), ash: (x, y, z) => add('sq', x, y, z, rnd(-.01, .01), -.012, rnd(-.01, .01), 0xd8d4d0, .04, 90, { drag: 1 }), snow: (x, y, z) => add('flake', x, y, z, rnd(-.02, .02), -.02, rnd(-.02, .02), 0xffffff, .09, 90, { drag: 1 }), ice: (x, y, z) => add('flake', x, y, z, rnd(-.02, .02), -.02, rnd(-.02, .02), 0xd8f4ff, .08, 90),
    embers: (x, y, z) => add('flame', x, y, z, rnd(-.01, .01), .012, rnd(-.01, .01), Math.random() < .5 ? 0xffb54a : 0xff7a2a, .1, 40, { shrink: 1 }), bubbles: (x, y, z) => add('ring', x, y, z, 0, .02, 0, 0x9fd4ff, .07, 40), fireflies: (x, y, z) => add('dot', x, y, z, rnd(-.03, .03), rnd(-.01, .02), rnd(-.03, .03), 0xe6ff7a, .05, 120, { drag: 1, sway: Math.random() * 9, blink: 1 }),
    wisps: (x, y, z) => add('flame', x, y, z, 0, .02, 0, 0x7fe8f2, .14, 40), smoke: (x, y, z) => add('smoke', x, y, z, rnd(-.01, .01), .07, rnd(-.01, .01), 0x8a8480, .5, 90, { grow: .01, glow: 0, a: .5, drag: 1 }), dust: (x, y, z) => dust(x, y, z, Math.random() < .33 ? G.pal[3] : G.pal[1], 0, .003, 0, 40, .09) };
  const bell = () => (Math.random() + Math.random() + Math.random() - 1.5) * 1.15;
  const motes = m => {
    const r = m.r || 12, h = m.h || 6, k = m.kind || G.pal[4], n = slim ? Math.ceil((m.n || 6) / 2) : m.n || 6, [x, y, z] = m.at.map((v, i) => v + .5 + (m['xyz'[i]] || 0));
    if (m.pull == 1) { for (let i = 0; i < n / 2; i++) { const a = Math.random() * TAU, px = Math.cos(a) * r, pz = Math.sin(a) * r, py = rnd(-h, h) / 2; add('dot', x + px, y + py, z + pz, -px / 50, -py / 50, -pz / 50, HUES[m.color] || G.pal[1], .08, 50, { drag: 1 }) } return }
    if (k == 'smoke') { if (Math.random() < .5) KIND.smoke(x + rnd(-.1, .1), y, z + rnd(-.1, .1)); return }
    for (let i = 0; i < n; i++) (KIND[k] || KIND.dust)(x + bell() * r / 2.4, y + bell() * h / 2.4, z + bell() * r / 2.4);
  };
  const AIM = { up: [0, 1, 0], down: [0, -1, 0], north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0], southeast: [.7, 0, .7], northeast: [.7, 0, -.7], northwest: [-.7, 0, -.7], southwest: [-.7, 0, .7] };
  const puff = b => { const d = AIM[b.dir || 'up'], r = b.r || 3, k = .12 + .05 * r; if (ticks % 2) return; for (let i = 0; i < 4; i++) { const s = rnd(.6, 1.1) * k; add(Math.random() < .25 && G.id == 'kiln' ? 'flame' : 'smoke', b.at[0] + .5 + rnd(-1, 1) * r * .1, b.at[1] + .5 + rnd(-1, 1) * r * .1, b.at[2] + .5 + rnd(-1, 1) * r * .1, d[0] * s + rnd(-1, 1) * .035 * r, d[1] * s + rnd(-1, 1) * .035 * r, d[2] * s + rnd(-1, 1) * .035 * r, G.id == 'kiln' ? 0xb0a29a : 0xe6f2ff, .35, 45, { a: .4, grow: .012, drag: .93 }) } };
  const burst = (t, name, col, x, y, z, sx, sy, sz, v, n) => {
    const M = { large_smoke: ['smoke', 0x3a3440, .3, 30], squid_ink: ['smoke', 0x181020, .35, 40], cherry_leaves: ['petal', 0xffb4dc, .12, 90], lava: ['dot', 0xff9a3a, .14, 30], electric_spark: ['spark', 0xe8f8ff, .15, 14], flame: ['flame', 0xffa03a, .14, 24], snowflake: ['flake', 0xffffff, .1, 40], end_rod: ['spark', 0xffffff, .1, 50], splash: ['dot', 0x8fc4ff, .08, 18], cloud: ['smoke', 0xffffff, .3, 24], bubble_pop: ['ring', 0xbfe4ff, .12, 14], happy_villager: ['spark', 0x7aff8a, .12, 24], dripping_lava: ['dot', 0xff8a2a, .1, 40], dust: ['dot', col, .08, 22], trail: ['dot', col, .1, 40], flash: ['soft', 0xffffff, 5, 5] }[name]; if (!M) return;
    for (let i = 0; i < Math.min(n || 1, slim ? 16 : 60); i++) add(M[0], x + bell() * sx, y + bell() * sy, z + bell() * sz, bell() * v, bell() * v + (name == 'lava' ? .25 : 0), bell() * v, M[1], M[2], M[3] * rnd(.7, 1.3), { g: /lava|splash/.test(name) ? .03 : 0, drag: .95, a: /smoke|ink|cloud/.test(name) ? .6 : name == 'flash' ? .5 : 1 });
  };

  // -------------------------------------------------------------- the plugin's moving displays, as they were recorded
  let ticks = 0;
  class Show {
    constructor(h) {
      this.h = h; this.on = false; const v = G.rest, n = h.m.length; this.dv = new DataView(v.buffer, v.byteOffset, v.byteLength); this.p = h.m.map(m => ({ b: m[0], bill: m[1], lit: m[2], on: m[3], x: null, v: Array.from({ length: 6 }, () => null) }));
      this.gate = /^(jaws|ice|rose|boughs)$/.test(h.t); this.echo = h.t == 'echo'; if (this.echo && h.x) { let l = '', o = []; for (const w of h.x.reduce((a, b) => b[0].length > a.length ? b[0] : a, '').split(' ')) if ((l + ' ' + w).length > 30) { o.push(l); l = w } else l = l ? l + ' ' + w : w; this.line = [...o, l]; this.main = this.p.findIndex(p => p.b == -2) }
      this.back(0);
    }
    back(dur) { let o = this.h.f[0]; this.i = this.h.e[0]; this.t = 0; for (let k = 0; k < this.p.length; k++) o = this.read(o, dur, true); for (let k = 0; k < this.p.length; k++) this.p[k].on = this.h.m[k][3]; this.end = this.h.e[0] + this.h.e[1] }
    // one row: what a part is told to become, and how long it takes to get there
    read(o, force, first) {
      const d = this.dv, P = this.p[d.getUint16(o + 2, true)], m = d.getUint16(o + 4, true), du = d.getUint16(o + 6, true), now = this.clock || 0; let dur = force ?? (du & 255), md = force ?? du >> 8; o += 8;
      if (m & 256) { P.on = 1; md = 0; dur = 0; P.v.fill(null) } if (m & 512) P.on = 0;
      const to = (k, v, dur) => { const w = P.v[k]; if (!w || !dur) P.v[k] = { a: v, b: v, s: now, d: 0, c: v.slice() }; else { const a = this.val(w, now, k).slice(); w.a = a; w.b = v; w.s = now; w.d = dur } };
      if (m & 1) { to(0, [half(d.getUint16(o, true)), half(d.getUint16(o + 2, true)), half(d.getUint16(o + 4, true))], dur); o += 6 }
      if (m & 2) { to(1, [half(d.getUint16(o, true)), half(d.getUint16(o + 2, true)), half(d.getUint16(o + 4, true))], dur); o += 6 }
      for (const [b, k] of [[4, 2], [8, 3]]) if (m & b) { to(k, [0, 2, 4, 6].map(j => d.getInt16(o + j, true) / 32767), dur); o += 8 }
      if (m & 16) { const c = d.getUint32(o, true); to(4, [c >> 16 & 255, c >> 8 & 255, c & 255, c >>> 24], dur); o += 4 }
      if (m & 32) { P.x = this.h.x[d.getUint16(o, true)]; o += 2 }
      if (m & 64) { to(5, [d.getInt16(o, true) / 128, d.getInt16(o + 2, true) / 128, d.getInt16(o + 4, true) / 128, P.v[5] ? P.v[5].b[3] : 0], md); o += 6 }
      if (m & 128) { let y = d.getInt16(o, true) / 90; o += 2; const w = P.v[5]; if (w) { const c = w.b.slice(); while (y - w.a[3] > 180) y -= 360; while (y - w.a[3] < -180) y += 360; c[3] = y; w.b = c; if (!md) w.a = c; if (!(m & 64)) { w.a = this.val(w, now, 5).slice(); w.s = now; w.d = md } } }
      return o;
    }
    val(w, now, k) { const t = w.d ? (now - w.s) / w.d : 1; if (t >= 1) return w.b; if (t <= 0) return w.a; if (k == 2 || k == 3) slerp(w.a, w.b, t, w.c); else for (let i = 0; i < w.b.length; i++) w.c[i] = w.a[i] + (w.b[i] - w.a[i]) * t; return w.c }
    run(now) { // now: ticks, with fractions
      const h = this.h, d = Math.hypot(h.a[0] - me.x, h.a[1] - me.y - 1, h.a[2] - me.z); this.clock = now;
      if (!this.on) { this.on = true; this.from = now; if (h.sync && !this.gate) this.from = now - now % h.len; this.back(0) }
      if (h.look) { // eyes that follow the player: the nearest of fifteen recorded looks
        const a = AIM[h.dir || 'south'], dx = me.x - h.a[0], dy = me.y + 1.6 - h.a[1], dz = me.z - h.a[2], f = Math.max(.1, dx * a[0] + dz * a[2]), r = dx * a[2] - dz * a[0], k = (clamp(Math.round(dy / f / .6), -1, 1) + 1) * 5 + clamp(Math.round(r / f / .45), -2, 2) + 2; if (k != this.pose) { let o = h.look[k][0]; for (let i = 0; i < this.p.length; i++) o = this.read(o, this.pose == null ? 0 : 7); this.pose = k } return;
      }
      let t = now - this.from;
      if (this.gate) { const near = d < 7.5; if (near && this.st != 1) { this.st = 1; this.from = now - 20; this.i = h.e[0]; this.back(4); this.skip(20); noise('gate', .4) } else if (!near && this.st == 1 && t >= 58) { this.st = 2; this.from = now - 60 } t = now - this.from; if (this.st == 1) t = Math.min(t, 58); else if (this.st != 2) t = 0; else if (t > 118) { t = 118 } }
      if (this.echo) { const near = d < (h.r || 7) + 1; if (!near) { if (this.st) { this.st = 0; this.from = now } this.fade = Math.max(0, (this.fade || 0) - .04); this.back(0); return } this.st = 1; this.fade = Math.min(1, (this.fade || 0) + .03); if (t > h.len) this.from = now - 60; t = Math.max(30, t) }
      else if (t >= h.len && !this.gate) { this.from += h.len; if (now - this.from > h.len) this.from = now; this.back(20); t = now - this.from }
      while (this.i < this.end && this.dv.getInt16(this.i, true) <= t) this.i = this.read(this.i);
      if (h.pt) { this.a ??= 0; if (t < this.lt) this.a = 0; for (; this.a < h.pt.length && h.pt[this.a][0] <= t; this.a++) { const q = h.pt[this.a]; if (t - q[0] < 3 && d < 60) burst(this, q[1], this.tint(q[2]), h.a[0] + q[3], h.a[1] + q[4], h.a[2] + q[5], q[6], q[7], q[8], q[9], q[10]) } }
      if (h.snd) { this.b ??= 0; if (t < this.lt) this.b = 0; for (; this.b < h.snd.length && h.snd[this.b][0] <= t; this.b++) { const q = h.snd[this.b]; if (t - q[0] < 3) say(q[1], [h.a[0] + q[2], h.a[1] + q[3], h.a[2] + q[4]], q[5], q[6], 16 * Math.max(1, q[5])) } }
      this.lt = t;
    }
    skip(t) { while (this.i < this.end && this.dv.getInt16(this.i, true) < t) this.i = this.read(this.i, 0) }
    tint(s) { const m = /color=(-?\d+)/.exec(s || ''); return m ? m[1] & 0xffffff : G.pal[1] }
  }

  // -------------------------------------------------------------- painting the displays, signs, paintings and particles
  const VB = 4 * 28; let cap = 16384, fb = new ArrayBuffer(cap * VB), ff = new Float32Array(fb), fc = new Uint8Array(fb), fn = 0; const fvao = gl.createVertexArray(), fvbo = gl.createBuffer();
  let sort = [], solidN = 0;
  const quad = (p, uv, layer, r, g, b, a) => { if (fn >= cap) return; let i = fn * 28; for (let k = 0; k < 4; k++, i += 7) { ff[i] = p[k * 3]; ff[i + 1] = p[k * 3 + 1]; ff[i + 2] = p[k * 3 + 2]; const c = i * 4 + 12; fc[c] = r; fc[c + 1] = g; fc[c + 2] = b; fc[c + 3] = a; ff[i + 4] = uv[k * 2]; ff[i + 5] = uv[k * 2 + 1]; ff[i + 6] = layer } fn++ };
  const Q = new Float32Array(12), M = new Float32Array(12), UV = [0, 0, 0, 1, 1, 1, 1, 0], sheet = r => { const s = 1 / SHEET; return [r[0] * s, r[1] * s, r[0] * s, (r[1] + r[3]) * s, (r[0] + r[2]) * s, (r[1] + r[3]) * s, (r[0] + r[2]) * s, r[1] * s] };
  const spin = (q, x, y, z, o) => { const [a, b, c, w] = q, tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x); o[0] = x + w * tx + b * tz - c * ty; o[1] = y + w * ty + c * tx - a * tz; o[2] = z + w * tz + a * ty - b * tx };
  const CUBE = [[0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 1], [0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0], [1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0], [0, 1, 1, 0, 0, 1, 1, 0, 1, 1, 1, 1], [0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1], [1, 1, 1, 1, 0, 1, 1, 0, 0, 1, 1, 0]], SH = [.55, 1, .8, .8, .62, .62];
  const lampAt = (x, y, z) => { x = Math.floor(x) - G.O[0]; y = Math.floor(y) - G.O[1]; z = Math.floor(z) - G.O[2]; if (x < 0 || y < 0 || z < 0 || x >= G.W || y >= G.H || z >= G.D) return 1; const l = G.glow[(y + 1) * G.PXZ + (z + 1) * G.PW + x + 1], b = (l & 15) / 15, s = (l >> 4) / 15, f = v => v / (4 - 3 * v); let c = Math.min(1, Math.max(f(b), f(s)) + .06); return c + (1 - (1 - c) ** 4 - c) * set.gamma };
  /** the light of torches and of the sky at one spot, each from 0 to 1 */
  const lights = (x, y, z) => { x = Math.floor(x) - G.O[0]; y = Math.floor(y) - G.O[1]; z = Math.floor(z) - G.O[2]; if (x < 0 || y < 0 || z < 0 || x >= G.W || y >= G.H || z >= G.D) return [0, 1]; const l = G.glow[(y + 1) * G.PXZ + (z + 1) * G.PW + x + 1]; return [(l & 15) / 15, (l >> 4) / 15] };
  let eye = [0, 0, 0], late = [];
  /** glass and light are kept back and drawn from far to near */
  const soft = (p, uv, layer, r, g, b, a) => { const x = p[0] + p[6], y = p[1] + p[7], z = p[2] + p[8]; late.push([x * x + y * y + z * z, p.slice(), uv, layer, r, g, b, a]) };
  const box3 = (mat, B, k, al) => { // a block, or a display of one: mat turns block units into place
    const f = (v, i, o) => { for (let a = 0; a < 3; a++) o[i * 3 + a] = mat[a] * v[0] + mat[3 + a] * v[1] + mat[6 + a] * v[2] + mat[9 + a] }, glass = B.c == 3 || al < 1;
    for (let s = 0; s < 6; s++) { const c = CUBE[s]; for (let i = 0; i < 4; i++) f([c[i * 3], c[i * 3 + 1], c[i * 3 + 2]], i, Q); const l = Math.min(255, 255 * SH[s] * k);
      const nx = (Q[4] - Q[1]) * (Q[8] - Q[2]) - (Q[5] - Q[2]) * (Q[7] - Q[1]), ny = (Q[5] - Q[2]) * (Q[6] - Q[0]) - (Q[3] - Q[0]) * (Q[8] - Q[2]), nz = (Q[3] - Q[0]) * (Q[7] - Q[1]) - (Q[4] - Q[1]) * (Q[6] - Q[0]); if (nx * Q[0] + ny * Q[1] + nz * Q[2] > 0) continue;
      const tx = B.t ? B.t[s] : 0; glass ? soft(Q, UV, tx, l, l, l, 255 * al) : quad(Q, UV, tx, l, l, l, 255) }
  };
  const showParts = now => {
    const list = G.fx.filter(f => { const h = f.h, d = Math.hypot(h.a[0] - me.x, h.a[1] - me.y - 1, h.a[2] - me.z); f.d = d; const v = d < h.v + (f.on ? 4 : 0); if (!v) f.on = false; return v }).sort((a, b) => a.d - b.d);
    let left = slim ? 420 : 900; const o = [0, 0, 0], e = [0, 0, 0];
    for (const f of list) {
      const h = f.h; if (f.p.length > left && f.d > 8) { continue } left -= f.p.length; f.run(now); if (f.echo && !f.fade) continue;
      for (let n = 0; n < f.p.length; n++) {
        const P = f.p[n]; if (!P.on || !P.v[1]) continue; const [T, S, L, R0, C, X] = P.v.map((w, k) => w && f.val(w, now, k)); if (!X || !S[0] || !S[1]) continue;
        let bx = h.a[0] + X[0] - eye[0], by = h.a[1] + X[1] - eye[1], bz = h.a[2] + X[2] - eye[2]; const yaw = -X[3] * Math.PI / 180;
        if (P.b >= 0 || P.b < -1 || true) { const px = bx + T[0], pz = bz + T[2]; if (px * view[2] + (by + T[1]) * view[6] + pz * view[10] > 14 + Math.max(Math.abs(S[0]), Math.abs(S[1])) * .3) continue }
        let c = Math.cos(yaw), s = Math.sin(yaw), cx = 1, sx = 0;
        if (P.bill == 1 || P.bill == 3) { const a = (180 - me.yaw) * Math.PI / 180; c = Math.cos(a); s = Math.sin(a); if (P.bill == 3) { const b = -me.pitch * Math.PI / 180; cx = Math.cos(b); sx = Math.sin(b) } }
        const put = (x, y, z, q, i) => { spin(R0, x, y, z, o); spin(L, o[0] * S[0], o[1] * S[1], o[2] * S[2], e); let a = e[0] + T[0], b = e[1] + T[1], g = e[2] + T[2]; if (sx) { const t = b * cx - g * sx; g = b * sx + g * cx; b = t } q[i] = a * c + g * s + bx; q[i + 1] = b + by; q[i + 2] = -a * s + g * c + bz };
        if (P.b >= 0) { put(0, 0, 0, M, 9); put(1, 0, 0, M, 0); put(0, 1, 0, M, 3); put(0, 0, 1, M, 6); for (let k = 0; k < 9; k++) M[k] -= M[9 + k % 3]; box3(M, blocks[P.b], P.lit ? 1 : lampAt(h.a[0] + X[0] + T[0], h.a[1] + X[1] + T[1], h.a[2] + X[2] + T[2]), 1) }
        else if (P.x && (f.echo ? n == f.main : P.x[0].trim())) for (let li = 0, ls = f.echo ? f.line : [P.x[0]]; li < ls.length; li++) {
          const t = ls[li], up = (ls.length - 1 - li) * .27, r = write(t, P.x[2] && !f.echo), w = r[2] / 42 * .28, y0 = up - .02, y1 = up + .26, col = P.x[1] < 0 ? 0xffffff : f.echo ? G.pal[1] : P.x[1], al = f.echo ? f.fade * clamp(f.d / 1.2 - .5, 0, 1) : 1; put(-w / 2, y1, 0, Q, 0); put(-w / 2, y0, 0, Q, 3); put(w / 2, y0, 0, Q, 6); put(w / 2, y1, 0, Q, 9);
          if (C && C[3] > 8) soft(Q, UV, -1, C[0], C[1], C[2], C[3] * al); soft(Q, sheet(r), -2, col >> 16, col >> 8 & 255, col & 255, 255 * al);
        } else if (C && C[3] > 5 && P.b == -1) {
          put(-.05, .25, 0, Q, 0); put(-.05, 0, 0, Q, 3); put(.075, 0, 0, Q, 6); put(.075, .25, 0, Q, 9);
          const nx = (Q[4] - Q[1]) * (Q[8] - Q[2]) - (Q[5] - Q[2]) * (Q[7] - Q[1]), ny = (Q[5] - Q[2]) * (Q[6] - Q[0]) - (Q[3] - Q[0]) * (Q[8] - Q[2]), nz = (Q[3] - Q[0]) * (Q[7] - Q[1]) - (Q[4] - Q[1]) * (Q[6] - Q[0]); if (nx * Q[0] + ny * Q[1] + nz * Q[2] > 0) continue;
          let al = C[3]; if (f.echo) al *= f.fade; if (h.t == 'veil') { const d = Math.hypot(Q[0] + Q[6], (Q[1] + Q[7]) * .8 + 1, Q[2] + Q[8]) / 2; al *= clamp((d - 2.2) / 1.6, 0, 1); if (!al) continue }
          soft(Q, UV, -1, C[0], C[1], C[2], al);
        }
      }
    }
  };
  // signs
  const DYE = { white: '#fff', orange: '#ff9a3a', magenta: '#e66ae0', light_blue: '#8fd0ff', yellow: '#ffe45a', lime: '#a8f060', pink: '#ffa8cc', gray: '#8a8a92', light_gray: '#d0d0d4', cyan: '#4fd8d8', purple: '#c08aff', blue: '#7a9aff', brown: '#c89868', green: '#8ad05a', red: '#ff7a6a', black: '#17120e' };
  const sign = s => {
    const [x, y, z, rot, wall, dye, glow, ...t] = s, W = 192, H = 84, r = room(W, H); pen.font = '600 19px "Pixelify Sans", Fredoka, "Trebuchet MS", sans-serif'; pen.textBaseline = 'middle'; pen.fillStyle = DYE[dye] || '#17120e';
    t.forEach((l, i) => { const w = pen.measureText(l).width, k = Math.min(1, (W - 6) / w); pen.save(); pen.translate(r[0] + W / 2 - w * k / 2, r[1] + 11 + i * 20.5); pen.scale(k, 1); pen.fillText(l, 0, 0); pen.restore() });
    const a = rot * Math.PI / 8, c = Math.cos(a), n = Math.sin(a), d = wall ? -.38 : .058, mid = wall ? .53 : .83, p = (u, v) => [x + .5 + u * c - d * n, y + mid + v, z + .5 + u * n + d * c]; return { at: [x, y, z], q: [...p(-.48, .22), ...p(-.48, -.22), ...p(.48, -.22), ...p(.48, .22)], uv: sheet(r), glow };
  };
  const paint = p => { // a picture: 32 dots to the block, in map colours
    const w = p.w * 32, h = p.h * 32, r = room(w, h), im = pen.createImageData(w, h), b = G.rest.subarray(p.bin[0], p.bin[0] + p.bin[1]), M = G.h.mapcol; for (let i = 0; i < b.length; i++) if (b[i] > 3) { const c = M[b[i]]; im.data.set([c >> 16, c >> 8 & 255, c & 255, 255], i * 4) } pen.putImageData(im, r[0], r[1]);
    const a = AIM[p.dir || 'south'], sx = a[2], sz = -a[0], at = (u, v, d = .43) => [p.at[0] + .5 + sx * (u - .5) - a[0] * d, p.at[1] + v, p.at[2] + .5 + sz * (u - .5) - a[2] * d]; p.q = [...at(0, p.h), ...at(0, 0), ...at(p.w, 0), ...at(p.w, p.h)]; p.uv = sheet(r); p.mid = at(p.w / 2, p.h / 2);
    p.rim = [[-.09, -.09, p.w + .09, 0], [-.09, p.h, p.w + .09, p.h + .09], [-.09, 0, 0, p.h], [p.w, 0, p.w + .09, p.h]].map(([u, v, U, V]) => [...at(u, V, .4), ...at(u, v, .4), ...at(U, v, .4), ...at(U, V, .4)]); if (p.title) { const l = write(p.title), k = l[2] / 42 * .13, m = p.w / 2; p.cap = [[...at(m - k, -.14, .4), ...at(m - k, -.38, .4), ...at(m + k, -.38, .4), ...at(m + k, -.14, .4)], sheet(l)] }
  };
  const rel = (q, o = Q) => { for (let i = 0; i < 12; i++) o[i] = q[i] - eye[i % 3]; return o };
  const FRAME = { kiln: 0x6a4a2a, barrow: 0x54545c, cathedral: 0x4f9a84, conservatory: 0xd8ccc4, cradle: 0xa77ba7, hub: 0xa77ba7 };
  const extras = al => {
    for (const s of G.signs) { const d = Math.hypot(s.at[0] - me.x, s.at[1] - me.y, s.at[2] - me.z); if (d > 28) continue; const l = s.glow ? 255 : 255 * lampAt(...s.at); soft(rel(s.q), s.uv, -2, l, l, l, 255 * clamp((28 - d) / 6, 0, 1)) }
    for (const p of G.picture) { if (Math.hypot(p.mid[0] - me.x, p.mid[1] - me.y, p.mid[2] - me.z) > 48) continue; const c = FRAME[G.id]; for (const r of p.rim) quad(rel(r), UV, -1, c >> 16, c >> 8 & 255, c & 255, 255); quad(rel(p.q), p.uv, -2, 255, 255, 255, 255); if (p.cap) { soft(rel(p.cap[0]), UV, -1, 16, 12, 20, 170); soft(rel(p.cap[0]), p.cap[1], -2, 240, 235, 255, 255) } }
    for (const g of G.gates) { const o = (g.was ?? 0) + (g.open - (g.was ?? 0)) * al; if (o >= 1) continue; const b = g.b, B = blocks[g.t], k = lampAt((b[0] + b[3] + 1) / 2, b[1] + 1, (b[2] + b[5] + 1) / 2 + .01) || .5; for (let y = b[1]; y <= b[4]; y++) for (let z = b[2]; z <= b[5]; z++) for (let x = b[0]; x <= b[3]; x++) { const t = clamp(o * 1.9 - (y - b[1]) * .2, 0, 1), s = 1.002 - t, a = t * 1.4; if (s < .01) continue; const c = Math.cos(a) * s, n = Math.sin(a) * s; M.set([c, 0, -n, 0, s, 0, n, 0, c]); M[9] = x + .5 - eye[0] - (c + n) / 2; M[10] = y + .5 + t * 2.5 - eye[1] - s / 2; M[11] = z + .5 - eye[2] - (c - n) / 2; box3(M, B, Math.max(.35, k), 1) } }
    const T = G.trail;
    if (T && T.at >= 0 && T.at < T.stones.length) {
      const lc = mix(G.pal[1], 0xffffff, .4), rim = (s, w, a) => { const h = s[3] - .02, y = s[1] + .03; for (const [x0, z0, x1, z1] of [[-h, -h, h, -h + w], [-h, h - w, h, h], [-h, -h, -h + w, h], [h - w, -h, h, h]]) { soft(rel([s[0] + x0, y, s[2] + z0, s[0] + x0, y, s[2] + z1, s[0] + x1, y, s[2] + z1, s[0] + x1, y, s[2] + z0]), UV, -1, lc >> 16, lc >> 8 & 255, lc & 255, a) } for (const [x0, z0, x1, z1] of [[-h, -h, h, -h], [h, -h, h, h], [h, h, -h, h], [-h, h, -h, -h]]) soft(rel([s[0] + x0, y + .2, s[2] + z0, s[0] + x0, y, s[2] + z0, s[0] + x1, y, s[2] + z1, s[0] + x1, y + .2, s[2] + z1]), UV, -1, lc >> 16, lc >> 8 & 255, lc & 255, a * .8) };
      const s = T.stones[T.at], n = T.stones[T.at + 1]; rim(s, .12, 230); if (n) rim(n, .08, 100); const t = ticks + al, an = t * .08, tip = s[1] + 1.75 + .14 * Math.sin(t * .16);
      for (let i = 0; i < 2; i++) { const x = Math.cos(an + i * TAU / 4), z = Math.sin(an + i * TAU / 4); for (const m of [.42, -.42]) soft(rel([s[0], tip + .24, s[2], s[0], tip, s[2], s[0] + x * m, tip + .42, s[2] + z * m, s[0] + x * m, tip + .66, s[2] + z * m]), UV, -1, lc >> 16, lc >> 8 & 255, lc & 255, 240); soft(rel([s[0] - x * .08, s[1] + 7.8, s[2] - z * .08, s[0] - x * .08, s[1] + 2.8, s[2] - z * .08, s[0] + x * .08, s[1] + 2.8, s[2] + z * .08, s[0] + x * .08, s[1] + 7.8, s[2] + z * .08]), UV, -1, lc >> 16, lc >> 8 & 255, lc & 255, 56) }
      for (const p of T.posts) { const d = Math.hypot(p[0] - me.x, p[1] - me.y, p[2] - me.z); if (d < 26) label('Press to get back up', p[0] + .5, p[1] + .95, p[2] + .5, .34, 0xffffff) }
    }
    if (G.h.exit) { const x = G.h.exit, d = Math.hypot(x[0] - me.x, x[1] - me.y, x[2] - me.z); if (d < 60) { flare(x[0] + .5, x[1] + 1.4, x[2] + .5, 3.4, HUES.gold, 150); if (d < 24) label('Back to the hub', x[0] + .5, x[1] + 2.9, x[2] + .5, .45, 0xffe9a8) } }
    if (G.id == 'hub') for (const [to, x0, y0, z0, x1, y1, z1] of G.h.doors) { const x = (x0 + x1 + 1) / 2, z = (z0 + z1 + 1) / 2, k = to == 'cradle' ? 1 : .84, d = Math.hypot(x - me.x, y0 - me.y, z - me.z); if (d < 44 && d > 6) label(NAMES[to][0], x * k, y0 + (to == 'cradle' ? 7.6 : 8.6), z * k + (to == 'cradle' ? 4 : 0), .8, mix(PAL[to][0], 0xffffff, .35)) }
    const rx = view[0], ry = view[4], rz = view[8], ux = view[1], uy = view[5], uz = view[9];
    for (const p of parts) {
      const x = p.px + (p.x - p.px) * al - eye[0], y = p.py + (p.y - p.py) * al - eye[1], z = p.pz + (p.z - p.pz) * al - eye[2]; if (x * view[2] + y * view[6] + z * view[10] > 0) continue; const f = p.age / p.life; let s = (p.size + (p.grow || 0) * p.age) * (p.shrink ? 1 - f * f : 1), a = (p.a ?? 1) * Math.min(1, (1 - f) * 4, (p.age + 1) / 4); if (p.blink) a *= .5 + .5 * Math.sin(p.age * .2 + p.sway); if (s <= 0) continue;
      const k = p.glow ? 1 : Math.max(.25, lampAt(p.x, p.y, p.z)), c = p.col, d = dots[p.pic]; Q[0] = x - rx * s + ux * s; Q[1] = y - ry * s + uy * s; Q[2] = z - rz * s + uz * s; Q[3] = x - rx * s - ux * s; Q[4] = y - ry * s - uy * s; Q[5] = z - rz * s - uz * s; Q[6] = x + rx * s - ux * s; Q[7] = y + ry * s - uy * s; Q[8] = z + rz * s - uz * s; Q[9] = x + rx * s + ux * s; Q[10] = y + ry * s + uy * s; Q[11] = z + rz * s + uz * s;
      const uv = d.uv ||= sheet(d); (c >> 16) * k; soft(Q, uv, -2, (c >> 16) * k, (c >> 8 & 255) * k, (c & 255) * k, 255 * a);
    }
  };
  const facing = (x, y, z, w, h) => { const rx = view[0], rz = view[8], ry = view[4], ux = view[1], uy = view[5], uz = view[9]; x -= eye[0]; y -= eye[1]; z -= eye[2]; Q.set([x - rx * w + ux * h, y - ry * w + uy * h, z - rz * w + uz * h, x - rx * w - ux * h, y - ry * w - uy * h, z - rz * w - uz * h, x + rx * w - ux * h, y + ry * w - uy * h, z + rz * w - uz * h, x + rx * w + ux * h, y + ry * w + uy * h, z + rz * w + uz * h]); return Q };
  const label = (t, x, y, z, s, c) => { const r = write(t), w = r[2] / 42 * s / 2; facing(x, y, z, w + .05, s / 2); soft(Q, UV, -1, 10, 8, 18, 110); facing(x, y, z, w, s / 2); soft(Q, sheet(r), -2, c >> 16, c >> 8 & 255, c & 255, 255); late[late.length - 1][0] -= .01 };
  const flare = (x, y, z, s, c, a) => soft(facing(x, y, z, s, s), dots.soft.uv ||= sheet(dots.soft), -2, c >> 16, c >> 8 & 255, c & 255, a);

  // -------------------------------------------------------------- one picture
  let view = new Float32Array(16), scale = slim ? .8 : 1, slow = 0, lastSec = -1, stamp = 0, t0 = performance.now(), acc = 0, playing = false, alive = true, fps = 0;
  const PAIR = {}; { let b = 0; for (let p = 0; p < 6; p++) for (let q = p + 1; q < 6; q++, b++) PAIR[p * 6 + q] = PAIR[q * 6 + p] = 1 << b }
  let been = new Int32Array(0);
  /** Which sections can be seen from here through open air, whatever way the player looks. */
  const reach = () => {
    const sx = clamp(Math.floor((eye[0] - G.O[0]) / 16), 0, G.nx - 1), sy = clamp(Math.floor((eye[1] - G.O[1]) / 16), 0, G.ny - 1), sz = clamp(Math.floor((eye[2] - G.O[2]) / 16), 0, G.nz - 1), k = (sy * G.nz + sz) * G.nx + sx;
    if (k == lastSec && !G.dirty) return; lastSec = k; G.dirty = false; stamp++; const l = G.list = [], far = slim ? 10 : 18, { nx, ny, nz, sec } = G;
    const list = s => { if (s.seen != stamp) { s.seen = stamp; if (s.a || s.b || s.c) l.push(s) } }; list(sec[k]);
    // A look never turns back, so each of the eight ways between the axes is followed by itself. A section counts once for each side it is entered from:
    // from another side it can lead on to other places, and stopping at the first would leave holes in the walls
    for (let o = 0; o < 8; o++) {
      const go = [o & 1, 2 | o >> 1 & 1, 4 | o >> 2 & 1], q = [k * 8 + 7]; been.length < sec.length && (been = new Int32Array(sec.length)); been.fill(0);
      for (let i = 0; i < q.length; i++) {
        const j = q[i] >> 3, e = q[i] & 7, x = j % nx, z = Math.floor(j / nx) % nz, y = Math.floor(j / nx / nz), vis = sec[j].vis;
        for (let d3 = 0; d3 < 3; d3++) {
          const d = go[d3]; if (e < 3 && (e == d3 ? !(vis & PAIR[(d ^ 1) * 6 + d]) : !(vis & PAIR[(go[e] ^ 1) * 6 + d]))) continue;
          const a = x + (d == 5) - (d == 4), b = y + (d == 1) - (d == 0), c = z + (d == 3) - (d == 2); if (a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz || Math.max(Math.abs(a - sx), Math.abs(c - sz)) > far) continue;
          const n = (b * nz + c) * nx + a; if (been[n] >> d3 & 1) continue; been[n] |= 1 << d3; list(sec[n]); q.push(n * 8 + d3);
        }
      }
    }
  };
  const SKY = { conservatory: [[.72, .85, 1], [.42, .64, 1], 0], other: [[.03, .025, .07], [.015, .012, .045], 1] };
  const draw = (now, al) => {
    const dpr = Math.min(devicePixelRatio || 1, slim ? 2 : 1.5) * scale, w = Math.max(1, Math.round(cv.clientWidth * dpr)), h = Math.max(1, Math.round(cv.clientHeight * dpr)); if (cv.width != w || cv.height != h) { cv.width = w; cv.height = h }
    const bob = Math.sin(me.bobT || 0) * (me.bobA || 0); eye = [me.px + (me.x - me.px) * al, me.py + (me.y - me.py) * al + me.peye + (me.eye - me.peye) * al - (me.dip || 0) + Math.abs(bob) * -.05, me.pz + (me.z - me.pz) * al];
    if (cine) { const c = cine(now); eye = c.p; me.yaw = c.yaw; me.pitch = c.pitch; me.x = me.px = c.p[0]; me.y = me.py = c.p[1] - 1.62; me.z = me.pz = c.p[2] }
    const y = me.yaw * Math.PI / 180, p = me.pitch * Math.PI / 180, cy = Math.cos(y), sy = Math.sin(y), cp = Math.cos(p), sp = Math.sin(p);
    // yaw 0 looks south (+z), 90 west, as in the game
    const f = [-sy * cp, -sp, cy * cp], r = [-cy, 0, -sy], u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    view = new Float32Array([r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, 0, 0, 0, 1]);
    fovNow += ((set.fov * (me.run ? 1.1 : 1)) - fovNow) * .12; const wide = w / h, fv = (wide < 1 ? Math.min(100, fovNow * 1.18) : fovNow) * Math.PI / 180, proj = lens(fv, wide, .05, 420), m = mul(proj, view);
    const hb = block(Math.floor(eye[0]), Math.floor(eye[1]), Math.floor(eye[2])), sea = hb && hb.w && eye[1] % 1 >= 0 && (eye[1] - Math.floor(eye[1]) < (hb.h ? hb.h / 9 : .89) || wetAbove()) ? hb.w : 0, S = SKY[G.id] || SKY.other, near2 = G.id == 'conservatory' ? [120, 260] : [90, 230], fog = sea == 1 ? [.05, .17, .32] : sea == 2 ? [.6, .16, .02] : S[0], fr = sea == 1 ? [0, 34] : sea == 2 ? [0, 2] : (slim ? [70, 130] : near2).map(v => v * reachF);
    root.classList.toggle('sea', sea == 1);
    gl.viewport(0, 0, w, h); gl.disable(gl.BLEND); gl.depthMask(true); gl.clearColor(...fog, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!sea) { gl.disable(gl.DEPTH_TEST); gl.useProgram(sky.p); gl.uniformMatrix4fv(sky.u.inv, false, invert(m)); /* with a short view the sky is as plain as the haze, or far walls would look cut away */ const near = slim || reachF < 1; gl.uniform3fv(sky.u.lo, S[0]); gl.uniform3fv(sky.u.hi, near ? S[0] : S[1]); gl.uniform1f(sky.u.night, near ? .5 : S[2]); gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3) }
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.CULL_FACE); reach();
    const pl = [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1]].map(([i, s]) => { const a = [m[3] + s * m[i], m[7] + s * m[4 + i], m[11] + s * m[8 + i], m[15] + s * m[12 + i]]; const n = Math.hypot(a[0], a[1], a[2]); return a.map(v => v / n) }), list = [], ox = G.O[0] - eye[0] + 8, oy = G.O[1] - eye[1] + 8, oz = G.O[2] - eye[2] + 8;
    for (const s of G.list) { const x = s.x * 16 + ox, y = s.y * 16 + oy, z = s.z * 16 + oz, d = x * x + y * y + z * z; if (d > (fr[1] + 14) ** 2) continue; let ok = true; for (const q of pl) if (q[0] * x + q[1] * y + q[2] * z + q[3] < -8.2 * (Math.abs(q[0]) + Math.abs(q[1]) + Math.abs(q[2]))) { ok = false; break } if (ok) { s.d = d; list.push(s) } } list.sort((a, b) => a.d - b.d);
    gl.useProgram(world.p); const W = world.u; gl.uniformMatrix4fv(W.m, false, m); gl.uniform3f(W.eye, eye[0] - G.O[0], eye[1] - G.O[1], eye[2] - G.O[2]); gl.uniform1f(W.time, now / 20 % 3600); gl.uniform1f(W.gamma, set.gamma); gl.uniform1f(W.day, G.id == 'conservatory' ? 1 : .9); gl.uniform3fv(W.fog, fog); gl.uniform2fv(W.fr, fr); gl.uniform1f(W.cut, 0); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, texA); gl.uniform1i(W.tex, 0);
    let tri = 0; const pass = (l, k) => { for (const s of l) if (s[k]) { gl.bindVertexArray(s[k].vao); gl.drawElements(gl.TRIANGLES, s[k].n, gl.UNSIGNED_INT, 0); tri += s[k].n / 3 } }; pass(list, 'a'); gl.uniform1f(W.cut, .5); pass(list, 'b'); gl.disable(gl.CULL_FACE); tri += folk.draw(0, m, fog, fr, now, al);
    fn = 0; late.length = 0; showParts(now); extras(al); folk.extras(); solidN = fn; late.sort((a, b) => b[0] - a[0]); for (const q of late) quad(q[1], q[2], q[3], q[4], q[5], q[6], q[7]);
    if (inkNew) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, ink); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pad); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); inkNew = false }
    need(fn); gl.bindVertexArray(fvao); gl.bindBuffer(gl.ARRAY_BUFFER, fvbo); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(fb, 0, fn * VB), gl.DYNAMIC_DRAW);
    const F = () => { gl.useProgram(fx.p); gl.uniformMatrix4fv(fx.u.m, false, m); gl.uniform3fv(fx.u.fog, fog); gl.uniform2fv(fx.u.fr, fr); gl.uniform1i(fx.u.tex, 0); gl.uniform1i(fx.u.ink, 1); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, ink); gl.activeTexture(gl.TEXTURE0); gl.bindVertexArray(fvao) };
    gl.disable(gl.CULL_FACE); F(); if (solidN) gl.drawElements(gl.TRIANGLES, solidN * 6, gl.UNSIGNED_INT, 0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.enable(gl.CULL_FACE); gl.useProgram(world.p); gl.uniform1f(W.cut, 0); list.reverse(); pass(list, 'c');
    gl.disable(gl.CULL_FACE); folk.draw(1, m, fog, fr, now, al); if (fn > solidN) { F(); gl.drawElements(gl.TRIANGLES, (fn - solidN) * 6, gl.UNSIGNED_INT, solidN * 24) } gl.depthMask(true); stat = { tri: tri | 0, sections: list.length, quads: fn, scale };
  };
  let stat = {}, reachF = 1, fovNow = set.fov, cine = null; const empty = gl.createVertexArray();
  const wetAbove = () => { const b = block(Math.floor(eye[0]), Math.floor(eye[1]) + 1, Math.floor(eye[2])); return b && b.w };
  const invert = m => { const a = m, o = new Float32Array(16), b = []; for (const [i, j] of [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]]) b.push(a[i] * a[4 + j] - a[j] * a[4 + i]); for (const [i, j] of [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]]) b.push(a[8 + i] * a[12 + j] - a[8 + j] * a[12 + i]); const [b0, b1, b2, b3, b4, b5, b6, b7, b8, b9, bA, bB] = b, d = 1 / (b0 * bB - b1 * bA + b2 * b9 + b3 * b8 - b4 * b7 + b5 * b6);
    o[0] = (a[5] * bB - a[6] * bA + a[7] * b9) * d; o[1] = (a[2] * bA - a[1] * bB - a[3] * b9) * d; o[2] = (a[13] * b5 - a[14] * b4 + a[15] * b3) * d; o[3] = (a[10] * b4 - a[9] * b5 - a[11] * b3) * d; o[4] = (a[6] * b8 - a[4] * bB - a[7] * b7) * d; o[5] = (a[0] * bB - a[2] * b8 + a[3] * b7) * d; o[6] = (a[14] * b2 - a[12] * b5 - a[15] * b1) * d; o[7] = (a[8] * b5 - a[10] * b2 + a[11] * b1) * d; o[8] = (a[4] * bA - a[5] * b8 + a[7] * b6) * d; o[9] = (a[1] * b8 - a[0] * bA - a[3] * b6) * d; o[10] = (a[12] * b4 - a[13] * b2 + a[15] * b0) * d; o[11] = (a[9] * b2 - a[8] * b4 - a[11] * b0) * d; o[12] = (a[5] * b7 - a[4] * b9 - a[6] * b6) * d; o[13] = (a[0] * b9 - a[1] * b7 + a[2] * b6) * d; o[14] = (a[13] * b1 - a[12] * b3 - a[14] * b0) * d; o[15] = (a[8] * b3 - a[9] * b1 + a[10] * b0) * d; return o };
  gl.bindVertexArray(fvao); gl.bindBuffer(gl.ARRAY_BUFFER, fvbo); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 28, 12); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 28, 16); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo); gl.bindVertexArray(null);
  const frame = t => {
    if (!alive) return; requestAnimationFrame(frame); const dt = Math.min(250, t - t0); t0 = t; if (!G || api.still || document.hidden || cv.clientWidth < 2) return;
    acc += dt; let n = 0; while (acc >= 50) { acc -= 50; if (n++ < 5) { if (cine || !playing && !coast) { ticks++; if (cine || talking) { things(); folk.tick(ticks) } me.px = me.x; me.py = me.y; me.pz = me.z } else tick() } }
    if (!G) return; const sp = Math.hypot(me.x - me.px, me.z - me.pz); me.bobA = (me.bobA || 0) + ((me.ground ? Math.min(1, sp * 5) : 0) - (me.bobA || 0)) * .1; me.bobT = (me.bobT || 0) + sp * dt / 50 * 3; draw(ticks + acc / 50, acc / 50);
    // a slower device gets a coarser picture rather than a jerky one
    if (dt < 200 && G.done == 1) { slow = slow * .97 + dt * .03; if (++rest > 90) { if (slow > 26 && scale > .5) { scale = Math.max(.5, scale - .1); rest = 0 } else if (slow > 30 && reachF > .45) { reachF -= .1; rest = 0 } else if (slow < 17.4 && scale < 1) { scale = Math.min(1, scale + .05); rest = -200 } } }
  };
  const coast = touch;

  // -------------------------------------------------------------- sounds, all made on the spot
  let ac, out, bed = []; const noiseBuf = () => { const b = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b }; let nb;
  const wake = () => { if (ac) { ac.resume(); return } try { ac = new AudioContext(); out = ac.createGain(); out.gain.value = set.sound; const c = ac.createDynamicsCompressor(); out.connect(c); c.connect(ac.destination); nb = noiseBuf(); if (G) music(G.id) } catch {} };
  const hiss = (v, f, q, a, d, type = 'bandpass', to) => { const s = ac.createBufferSource(), g = ac.createGain(), b = ac.createBiquadFilter(), t = ac.currentTime; s.buffer = nb; s.loop = true; b.type = type; b.frequency.setValueAtTime(f, t); if (to) b.frequency.exponentialRampToValueAtTime(to, t + a + d); b.Q.value = q; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d); s.connect(b); b.connect(g); g.connect(out); s.start(t, Math.random()); s.stop(t + a + d + .05) };
  const tone = (v, f, a, d, type = 'sine', to, wait = 0) => { const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + wait; o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + a + d); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d); o.connect(g); g.connect(out); o.start(t); o.stop(t + a + d + .05) };
  const noise = (k, v = .5, p = 1) => { if (!ac || !set.sound) return; ({
    splash: () => hiss(v * .5, 900, .6, .02, .5, 'bandpass', 300), hiss: () => hiss(v * .5, 3000, .7, .03, .7, 'highpass'), click: () => { tone(v * .3, 900, .002, .05, 'square'); tone(v * .2, 700, .002, .05, 'square', 0, .07) }, chime: () => { for (const [f, w] of [[880, 0], [1320, .03], [1760, .07]]) tone(v * .16, f * p, .004, .7, 'sine', 0, w) },
    gate: () => { tone(v * .35, 70, .05, 1.4, 'sawtooth', 42); hiss(v * .35, 400, .8, .1, 1.4, 'lowpass', 120); tone(v * .1, 520, .2, 1.3, 'sine', 780) }, thunder: () => { hiss(v * .9, 240, .5, .02, 2.6, 'lowpass', 60); hiss(v * .4, 1800, .4, .005, .25) }, heart: () => { tone(v * .7, 58 * p, .01, .2, 'sine', 38); tone(v * .5, 52 * p, .01, .24, 'sine', 34, .24) }, low: () => tone(v * .4, 60 * p, .4, 2, 'triangle', 48), thud: () => { hiss(v * .5, 320 * p, .7, .004, .16, 'lowpass', 90); tone(v * .5, 130 * p, .004, .12, 'sine', 60) }, boom: () => { hiss(v * .7, 500 * p, .5, .006, .5, 'lowpass', 70); tone(v * .6, 90 * p, .006, .4, 'sine', 34) }, shatter: () => { hiss(v * .35, 5200, 1.5, .003, .22, 'highpass'); for (const [f, w] of [[2300, 0], [3100, .03], [2700, .07]]) tone(v * .1, f * p, .002, .16, 'sine', f * .8, w) }, swish: () => hiss(v * .35, 700 * p, .8, .05, .16, 'bandpass', 1900 * p), yip: () => { tone(v * .18, 520 * p, .012, .1, 'triangle', 820 * p); tone(v * .1, 1040 * p, .012, .08, 'sine', 1500 * p) }, purr: () => { for (let i = 0; i < 9; i++) tone(v * .22, 46 * p, .02, .05, 'triangle', 40, i * .07) }, snore: () => hiss(v * .22, 260 * p, 2, .35, .5, 'bandpass', 180), sniff: () => hiss(v * .3, 2600 * p, 1.2, .02, .09), pling: () => tone(v * .2, 740 * p, .006, .5, 'triangle'), page: () => { hiss(v * .4, 2400, .6, .03, .16, 'bandpass', 5200); hiss(v * .2, 900, .7, .08, .12) }, toll: () => { for (const [r, a] of [[1, .4], [2.76, .15], [5.4, .07]]) tone(v * a, 160 * p * r, .004, 2.4 / r + .4) } })[k]() };
  const say = (id, at, vol, pitch, r) => { if (!ac || !playing && !cine) return; const d = Math.hypot(at[0] - me.x, at[1] - me.y, at[2] - me.z), v = Math.min(1, vol) * clamp(1 - d / Math.max(8, r), 0, 1) * .8; if (v < .02) return; const k = /thunder/.test(id) ? 'thunder' : /heartbeat/.test(id) ? 'heart' : /amethyst|chime|note|orb|conduit/.test(id) ? 'chime' : /bell/.test(id) ? 'toll' : /extinguish|breeze|fire|lava/.test(id) ? 'hiss' : /splash|water|dolphin|bubble/.test(id) ? 'splash' : /ambient|anchor|warden|cave|beacon|wind/.test(id) ? 'low' : 'click'; noise(k, v, pitch) };
  const step = v => { if (!ac || !set.sound) return; const b = under(), k = b && b.s, [f, q, d, w] = { wood: [420, 1.2, .07, .5], grass: [1500, .5, .09, .3], snow: [2400, .5, .1, .26], glass: [2600, 3, .05, .25], metal: [1900, 5, .08, .35], stone: [900, .8, .055, .42] }[k || 'stone']; hiss(v * w * .55, f * rnd(.85, 1.15), q, .003, d); if (k == 'wood') tone(v * .1, 150 * rnd(.9, 1.1), .002, .05, 'triangle') };
  const music = id => { // a quiet bed of sound for each place
    if (!ac) return; const t = ac.currentTime; for (const [g, l] of bed) { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, .5); for (const o of l) o.stop(t + 3) } bed = []; const g = ac.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(.09, t, 2); g.connect(out);
    const c = { hub: [110, 1.5, 2.02], conservatory: [146.8, 1.26, 1.5], kiln: [65.4, 1.5, 1.19], barrow: [98, 1.498, 2.245], cathedral: [82.4, 1.2, 1.498], cradle: [73.4, 1.414, 1.06] }[id], l = [];
    [1, c[1], c[2], .5].forEach((r, i) => { const o = ac.createOscillator(), h = ac.createGain(), lf = ac.createOscillator(), lg = ac.createGain(); o.type = i == 3 ? 'triangle' : 'sine'; o.frequency.value = c[0] * r; o.detune.value = rnd(-6, 6); h.gain.value = [.35, .22, .16, .4][i]; lf.frequency.value = .05 + i * .031; lg.gain.value = h.gain.value * .7; lf.connect(lg); lg.connect(h.gain); o.connect(h); h.connect(g); o.start(); lf.start(); l.push(o, lf) });
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), n = ac.createGain(); s.buffer = nb; s.loop = true; f.type = 'lowpass'; f.frequency.value = { cathedral: 500, barrow: 700, conservatory: 420, kiln: 180 }[id] || 260; n.gain.value = { barrow: .5, cathedral: .5 }[id] || .3; s.connect(f); f.connect(n); n.connect(g); s.start(); l.push(s); bed.push([g, l]);
  };

  // -------------------------------------------------------------- words on the screen
  let tt; const title = (a, b, p) => { const e = $('.title'); e.innerHTML = '<b></b><span></span>'; e.firstChild.textContent = a; e.lastChild.textContent = b || ''; e.style.color = css(p[1]); e.lastChild.style.color = css(mix(p[0], 0xffffff, .5)); e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => e.classList.remove('on'), 5600); noise('low', .5, 2) };
  let ht; const hint = (s, secs = 6) => { const e = $('.hint'); e.textContent = s; e.classList.toggle('on', !!s); clearTimeout(ht); if (s) ht = setTimeout(() => e.classList.remove('on'), secs * 1000) };
  const STOP = (id, to, i, all) => { const n = { boss: 'Boss arena', parkour: 'Parkour' }[to]; if (n && to == 'boss') return [n, 1]; if (to == 'parkour') return ['Parkour room', 0]; if (/puzzle|gate_5/.test(to)) return ['Puzzle room', 0]; return ['Battle hall ' + (to.match(/\d/) || [i + 1])[0], 0] };
  const menu = () => {
    $('.places').innerHTML = Object.keys(NAMES).map(k => `<button data-go="${k}" style="--c:${NAMES[k][2]}"${G && G.id == k ? ' aria-current="true"' : ''}><b>${NAMES[k][0]}</b><span>${k == 'hub' ? 'Where everybody arrives' : 'Home of ' + NAMES[k][1]}</span></button>`).join('');
    const w = G ? G.ways : [], l = $('.stops'); l.innerHTML = ''; $('.jump').hidden = !w.length;
    w.forEach((r, i) => { const [n, end] = STOP(G.id, r.to, i), p = r.to == 'parkour' ? r.p[Math.max(0, r.p.length - 12)] : i == 0 ? r.p[0] : end ? r.p[Math.max(0, r.p.length - 18)] : inside(r); const b = document.createElement('button'); b.textContent = n; b.onclick = () => { close(); blink(() => { const q = r.p[Math.min(r.p.length - 1, r.p.indexOf(p) + 6)] || r.p[r.p.length - 1]; warp(p, Math.atan2(-(q[0] - p[0]), q[2] - p[2]) * 180 / Math.PI); }) }; l.append(b) });
  };
  // a few steps past the gate that leads into this hall
  const inside = r => r.p[Math.min(r.p.length - 1, 8)];

  // -------------------------------------------------------------- hands: keys, mouse, touch
  const keys = new Set(), stick = { x: 0, y: 0, jump: false, sneak: false }; let locked = false, drag = null;
  const MAP = { KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd', Space: ' ', ShiftLeft: 'shift', ShiftRight: 'shift', ControlLeft: 'control', ArrowUp: 'arrowup', ArrowDown: 'arrowdown', ArrowLeft: 'arrowleft', ArrowRight: 'arrowright', KeyR: 'r' };
  let tapW = 0, tapS = 0;
  on(window, 'keydown', e => {
    if (e.code == 'Escape' && !$('.menu').hidden && !e.repeat && !$('.start').hidden == false) { e.preventDefault(); return close() }
    if (!playing) return; const k = MAP[e.code]; if (e.code == 'KeyE' || e.code == 'KeyF') { if (!e.repeat) press(null, true); return } if (e.code == 'KeyM' || e.code == 'Escape' || e.code == 'KeyP') { e.preventDefault(); return pause() }
    if (!k) return; e.preventDefault(); if (k == 'w' && !e.repeat) { if (performance.now() - tapW < 300) me.run = true; tapW = performance.now() } keys.add(k);
  });
  on(window, 'keyup', e => keys.delete(MAP[e.code])); on(window, 'blur', () => { keys.clear(); stick.x = stick.y = 0 });
  const turn = (dx, dy, s = .15) => { me.yaw = (me.yaw + dx * s * set.sens) % 360; me.pitch = clamp(me.pitch + dy * s * set.sens, -90, 90) };
  let skipMove = 0;
  on(document, 'mousemove', e => { if (!playing || busy) return; if (locked) { if (Math.abs(e.movementX) > 400 || skipMove-- > 0) return; turn(e.movementX, e.movementY) } else if (drag && !touch) { turn(e.clientX - drag[0], e.clientY - drag[1], .25); drag[2] += Math.abs(e.clientX - drag[0]) + Math.abs(e.clientY - drag[1]); drag[0] = e.clientX; drag[1] = e.clientY } });
  const lock = async () => { if (touch) return; try { await cv.requestPointerLock?.() } catch { free2() } setTimeout(() => { if (!locked && playing) free2() }, 400) };
  let told2 = false; const free2 = () => { if (!told2 && !locked && playing) { told2 = true; hint('Hold the mouse button and move to look round. W A S D to walk, space to jump.', 9) } };
  on(document, 'pointerlockchange', () => { const n = (root.getRootNode().pointerLockElement ?? document.pointerLockElement) == cv; if (n) { skipMove = 2; told2 = true; if (!locked) hint('W A S D to walk, space to jump, shift to sneak, double W to run. Esc for the map.', 8) } else if (locked && playing) pause(); locked = n });
  on(cv, 'mousedown', e => { if (!playing || touch) return; e.preventDefault(); if (locked) return press(null, e.button == 2); drag = [e.clientX, e.clientY, 0, e.button == 2]; if (!noLock) lock() }); on(window, 'mouseup', () => { const d = drag; drag = null; if (d && d[2] < 5) press([d[0], d[1]], d[3]) }); on(cv, 'contextmenu', e => e.preventDefault());
  const noLock = opt.lock === false;
  // touch: left thumb walks, right thumb looks
  let walk = null, look = null; const pad2 = $('.stick');
  on(cv, 'touchstart', e => { if (!playing) return; e.preventDefault(); wake(); const r = cv.getBoundingClientRect(); for (const t of e.changedTouches) { const x = t.clientX - r.left; if (x < r.width * .45 && walk == null) { walk = [t.identifier, t.clientX, t.clientY, 0, performance.now()]; pad2.style.left = x + 'px'; pad2.style.top = t.clientY - r.top + 'px'; pad2.classList.add('on') } else if (look == null) look = [t.identifier, t.clientX, t.clientY, 0, performance.now()] } }, { passive: false });
  on(cv, 'touchmove', e => { e.preventDefault(); for (const t of e.changedTouches) { if (walk && t.identifier == walk[0]) { let x = (t.clientX - walk[1]) / 52, y = (t.clientY - walk[2]) / 52; const n = Math.max(1, Math.hypot(x, y)); if (Math.hypot(x, y) > .15) walk[3] = 1; x /= n; y /= n; stick.x = -x; stick.y = -y; pad2.firstElementChild.style.transform = `translate(${x * 40}px,${y * 40}px)` } else if (look && t.identifier == look[0]) { turn(t.clientX - look[1], t.clientY - look[2], .32); look[3] += Math.abs(t.clientX - look[1]) + Math.abs(t.clientY - look[2]); look[1] = t.clientX; look[2] = t.clientY } } }, { passive: false });
  const lift = e => { for (const t of e.changedTouches) { if (walk && t.identifier == walk[0]) { if (!walk[3] && performance.now() - walk[4] < 250) press([walk[1], walk[2]], true); walk = null; stick.x = stick.y = 0; pad2.classList.remove('on'); pad2.firstElementChild.style.transform = '' } if (look && t.identifier == look[0]) { if (look[3] < 8 && performance.now() - look[4] < 300) press([look[1], look[2]], true); look = null } } }; on(cv, 'touchend', lift); on(cv, 'touchcancel', lift);
  const hold = (s, k) => { const b = $(s); on(b, 'pointerdown', e => { e.preventDefault(); if (k == 'sneak') { stick.sneak = !stick.sneak; b.classList.toggle('on', stick.sneak) } else stick[k] = true }); if (k != 'sneak') for (const n of ['pointerup', 'pointercancel', 'pointerleave']) on(b, n, () => stick[k] = false); on(b, 'contextmenu', e => e.preventDefault()) }; hold('.jumpb', 'jump'); hold('.sneakb', 'sneak'); on($('.backb'), 'click', () => press());

  // Maren's book and the word about the bosses. The world goes on behind them, only the player stands still
  let book = null, talking = false;
  const talk = s => { talking = true; playing = false; keys.clear(); stick.x = stick.y = 0; root.classList.remove('play'); const e = $(s); e.hidden = false; if (root.getRootNode().pointerLockElement || document.pointerLockElement) document.exitPointerLock(); locked = false; $(s + ' [data-first]').focus({ preventScroll: true }) };
  const hush = () => { if (!talking) return; talking = false; $('.book').hidden = $('.dare').hidden = true; playing = true; root.classList.add('play'); if (!noLock) lock(); root.focus({ preventScroll: true }) };
  const openBook = (b, name = 'maren', at = 0) => { const again = !!book && talking; book = { b, name, at }; leaf(); if (!again) talk('.book'); noise('page', .8); if (!again) noise('chime', .3, .8) };
  const leaf = () => {
    const l = book.b[book.name], p = $('.book .page'), page = l[book.at]; p.textContent = ''; p.scrollTop = 0;
    const lines = [[]]; for (const [t, ...q] of page) t.split('\n').forEach((s, i) => { if (i) lines.push([]); if (s) lines[lines.length - 1].push([s, ...q]) });
    // the game centres a line by putting spaces in front of it
    const start = lines.map(l => l.map(q => q[0]).join('').search(/\S/)), centred = start.some(n => n > 3); if (!lines[lines.length - 1].length) lines.pop();
    lines.forEach((l, i) => { const row = document.createElement('div'), mid = centred && start[i] > 0; if (mid) row.className = 'mid'; let link = null, cut = mid; p.append(row);
      for (let [t, c, f, tip, go] of l) { if (cut) { t = t.trimStart(); if (!t) continue; cut = false } const e = document.createElement('span'); e.textContent = t.replace(/[\u2600-\u27bf]/g, '$&\ufe0e'); if (c) e.style.color = c; if (f & 1) e.style.fontWeight = 700; if (f & 2) e.style.fontStyle = 'italic'; if (f & 4) e.style.textDecoration = 'underline'; if (tip) e.title = tip;
        if (!go) { link = null; row.append(e); continue } if (!link || link.dataset.to != go) { link = document.createElement('a'); link.dataset.to = go; link.role = 'button'; link.tabIndex = 0; row.append(link) } link.append(e) } });
    $('.book .count').textContent = `Page ${book.at + 1} of ${l.length}`; $('.book .back').disabled = !book.at; $('.book .on').disabled = book.at >= l.length - 1; $('.book .home').hidden = book.name == 'maren'; $('.book .note').textContent = '' };
  const flip = d => { const l = book.b[book.name], n = clamp(book.at + d, 0, l.length - 1); if (n != book.at) { book.at = n; leaf(); noise('page', .7) } };
  const follow = to => { if (to[0] == 'p') { book.at = clamp(+to.slice(1) - 1, 0, book.b[book.name].length - 1); leaf(); noise('page', .7) } else if (to.startsWith('r/cv lore')) openBook(book.b, to.slice(5), 0); else { $('.book .note').textContent = 'This command works on the server: ' + to.slice(1).trim() } };
  on($('.book'), 'click', e => { const a = e.target.closest('a'); if (a) follow(a.dataset.to); else if (e.target.closest('.back')) flip(-1); else if (e.target.closest('.on')) flip(1); else if (e.target.closest('.home')) openBook(book.b); else if (e.target.closest('.shut') || e.target == $('.book')) hush() });
  const challenge = name => { $('.dare h2').textContent = 'Fight ' + name + ' in game'; $('.dare .copy').textContent = 'Click to copy'; $('.dare [role=status]').textContent = ''; talk('.dare'); noise('low', .6, 1.4) };
  on($('.dare'), 'click', async e => { if (e.target.closest('.shut') || e.target == $('.dare')) return hush(); if (!e.target.closest('.ip')) return; const s = 'cresthaven.world'; let ok = false; try { await navigator.clipboard.writeText(s); ok = true } catch { const i = document.createElement('textarea'); i.value = s; i.style.cssText = 'position:fixed;opacity:0'; $('.dare').append(i); i.select(); try { ok = document.execCommand('copy') } catch {} i.remove() } $('.dare .copy').textContent = ok ? 'Copied' : 'Copy it by hand'; $('.dare [role=status]').textContent = ok ? 'Now add it as a server in Minecraft.' : 'Your browser did not allow copying.'; if (ok) noise('chime', .5); clearTimeout(challenge.t); challenge.t = setTimeout(() => { $('.dare .copy').textContent = 'Click to copy' }, 2600) });
  on(window, 'keydown', e => { if (!talking) return; const b = !$('.book').hidden, a = e.target.closest?.('.book a'); if (e.code == 'Escape' || e.code == 'KeyE' && !e.repeat) { e.preventDefault(); e.stopPropagation(); hush() } else if (a && (e.code == 'Enter' || e.code == 'Space')) { e.preventDefault(); follow(a.dataset.to) } else if (b && (e.code == 'ArrowRight' || e.code == 'PageDown')) { e.preventDefault(); flip(1) } else if (b && (e.code == 'ArrowLeft' || e.code == 'PageUp')) { e.preventDefault(); flip(-1) } });
  let sting; const ouch = () => { const e = $('.sting'); e.classList.add('on'); clearTimeout(sting); sting = setTimeout(() => e.classList.remove('on'), 120) };

  const pause = () => { if (!playing) return; playing = false; keys.clear(); menu(); $('.menu').hidden = false; root.classList.remove('play'); if (document.pointerLockElement) document.exitPointerLock(); locked = false; $('.menu .go').focus({ preventScroll: true }) };
  const close = () => { $('.menu').hidden = true; cine = null; playing = true; root.classList.add('play'); wake(); if (!noLock) lock(); root.focus({ preventScroll: true }) };
  on($('.menub'), 'click', pause); on($('.menu .go'), 'click', close); on(root, 'click', e => { const b = e.target.closest('[data-go]'); if (!b) return; const id = b.dataset.go; close(); go(id) });
  for (const k of ['gamma', 'sound', 'sens', 'fov']) { const i = $(`[name=${k}]`); i.value = set[k]; on(i, 'input', () => { set[k] = +i.value; if (k == 'sound' && out) out.gain.value = set.sound; keep() }) }
  const full = $('.full'); if (!root.requestFullscreen) full.hidden = true; on(full, 'click', () => document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen().catch(() => { full.hidden = true }));
  const quit = () => { alive = false; stop.abort(); worker.terminate(); ac?.close(); free(); gl.getExtension('WEBGL_lose_context')?.loseContext(); root.remove() }; opt.quit = quit; if (opt.onclose) for (const b of root.querySelectorAll('.quit')) { b.hidden = false; on(b, 'click', () => opt.onclose()) }
  on(cv, 'webglcontextlost', e => { e.preventDefault(); alive = false; $('.load').hidden = false; $('.load b').textContent = 'The graphics stopped. Reload the page to go on.' });

  const folk = crestMobs({ gl, prog, LIGHT, ibo, need, me, add, dust, noise, say, title, hint, soft, rel, flare, label, dots, sheet, mix, slerp, half, slim, touch, boxes, shape, cell, set, $, root, script, ouch, challenge, book: openBook, light: lights, get blocks() { return blocks }, pal: () => G.pal, eye: () => eye, view: () => view, look: () => [-view[2], -view[6], -view[10]], ticks: () => ticks, playing: () => playing, busy: () => busy });

  // -------------------------------------------------------------- off we go: the hub behind the title, seen from the air
  await script('blocks'); const b = reply('blocks'); worker.postMessage({ t: 'blocks', b: CREST_PLAY.blocks }); const r = await b; blocks = r.blocks; TEX = r.tex; await pictures(); try { await Promise.race([Promise.all([document.fonts.load(FONT), document.fonts.load('600 40px Fredoka')]), new Promise(r => setTimeout(r, 1500))]) } catch {}
  wipe(); requestAnimationFrame(frame); const first = opt.start || 'hub';
  const api = { view: () => draw(ticks + .5, 1), snap: () => { draw(ticks + .5, .5); return cv.toDataURL('image/jpeg', .9) }, go, me, quit, get G() { return G }, get stat() { return stat }, set, warp, keys, tick, get ticks() { return ticks }, title, pause, close, set cine(f) { cine = f }, fits, block, folk, press, get talking() { return talking }, slow: () => slow };
  if (first == 'hub' && !opt.skip) {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    cine = t => { const a = Math.sin((calm ? 0 : t) * .006) * 5; return { p: [.5 + a, 20.6, 61.5], yaw: 180 - a * 1.1, pitch: -9 } };
  }
  const started = go(first); const play = $('.start .go'); play.disabled = true; await started; if (cine) $('.start').hidden = false; play.disabled = false; play.textContent = 'Play';
  const begin = id => { cine = null; $('.start').hidden = true; close(); if (id != 'hub' || !G) return go(id); warp([.5, 17, 88.5], 180); G.told.clear(); title(...NAMES.hub.slice(0, 1), 'Walk through a gate to enter a dungeon', PAL.hub) }; on(play, 'click', () => begin('hub')); if (opt.skip) close();
  api.begin = begin; return api;
};
const HTML = `<canvas></canvas><div class="fade on"></div><div class="aim"></div><div class="title" role="status"></div><div class="foes" hidden></div><div class="sting"></div><div class="hint" role="status"></div>
<div class="stick"><i></i></div><button class="pad jumpb" aria-label="Jump"><svg viewBox="0 0 24 24"><path d="M12 5 4 14h5v5h6v-5h5z"/></svg></button><button class="pad sneakb" aria-label="Sneak"><svg viewBox="0 0 24 24"><path d="m12 19 8-9h-5V5H9v5H4z"/></svg></button><button class="pad backb">Back up</button><button class="menub" aria-label="Map and settings"><svg viewBox="0 0 24 24"><path d="M4 6h16v2.4H4zm0 4.8h16v2.4H4zm0 4.8h16V18H4z"/></svg></button>
<div class="load"><b>Loading</b><div><i></i></div></div>
<button class="quit x" hidden>Back to the website</button>
<div class="start" hidden><h1>CrestHaven</h1><p>Walk through the real hub and all five dungeons, right here in your browser.</p><button class="go">Loading</button><p class="how"><span class="mouse"><kbd>W A S D</kbd> walk <kbd>Space</kbd> jump <kbd>Shift</kbd> sneak <kbd>Click</kbd> hit and talk <kbd>Esc</kbd> map</span><span class="thumb">Left thumb walks, right thumb looks, tap to hit and talk</span></p></div>
<div class="book" hidden role="dialog" aria-label="Maren's book"><div class="paper"><div class="count"></div><div class="page"></div><p class="note" role="status"></p><div class="turn"><button class="back" aria-label="Page before"><svg viewBox="0 0 24 24"><path d="M11 4 3 12l8 8v-5h10V9H11z"/></svg></button><button class="home">Maren's book</button><button class="shut" data-first>Close</button><button class="on" aria-label="Next page"><svg viewBox="0 0 24 24"><path d="m13 4 8 8-8 8v-5H3V9h10z"/></svg></button></div></div></div>
<div class="dare" hidden role="dialog" aria-label="Fight this boss in game"><div class="card"><h2></h2><p>Join the CrestHaven server and wake this giant for real. Server IP:</p><button class="ip" data-first><b>cresthaven.world</b><span class="copy">Click to copy</span></button><p role="status"></p><button class="shut">Keep exploring</button></div></div>
<div class="menu" hidden><div class="sheet"><div class="top"><button class="go">Keep playing</button><button class="full">Full screen</button><button class="quit" hidden>Leave</button></div><h2>Go to</h2><div class="places"></div><div class="jump" hidden><h2>In this dungeon</h2><div class="stops"></div></div>
<h2>Settings</h2><div class="set"><label>Brightness<input type="range" name="gamma" min="0" max="1" step=".05"></label><label>Sound<input type="range" name="sound" min="0" max="1" step=".05"></label><label>Look speed<input type="range" name="sens" min=".3" max="2.5" step=".1"></label><label>Field of view<input type="range" name="fov" min="55" max="100" step="1"></label></div><p class="note">Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft.</p></div></div>`;
self.CrestPlay = { open };
})();
