// Gunung kerucut lebar + model longsor. Modul murni (tanpa DOM/THREE) supaya mudah diuji.
// Detail alur dan punggungan erosi diambil dari peta ketinggian GLB (DEM), bentuk besarnya dibuat kerucut.
export const TG = { N: 240, SIZE: 150, GZC: -52, CX: 0, CZ: -30, R: 50, HP: 48 };   // grid 150x150 berpusat di z=-52; puncak utama di (CX,CZ)
// Rangkaian gunung: puncak utama + puncak-puncak di belakang + bukit di kiri-kanan kaki (x, z, jari-jari kaki, tinggi, fase punggungan)
export const PEAKS = [
  [0, -30, 50, 48, 0], [-40, -66, 36, 37, 1.7], [41, -74, 38, 41, 3.1], [-4, -98, 28, 34, 4.4], [-54, -26, 22, 17, 2.2], [55, -24, 22, 19, 5.0],
];
export const SL = { ZS: -24, LP: 40 };            // awal jalur longsor (z) dan panjangnya

const cl = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const sstep = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const hash = (ix, iy) => { const v = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453; return v - Math.floor(v); };
export const vnoise = (px, py) => {
  const ix = Math.floor(px), iy = Math.floor(py), fx = px - ix, fy = py - iy, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  return (hash(ix, iy) * (1 - sx) + hash(ix + 1, iy) * sx) * (1 - sy) + (hash(ix, iy + 1) * (1 - sx) + hash(ix + 1, iy + 1) * sx) * sy;
};
export const fbm = (x, y) => vnoise(x, y) * .5 + vnoise(x * 2, y * 2) * .25 + vnoise(x * 4, y * 4) * .15 + vnoise(x * 8, y * 8) * .1;

export const gridX = (i) => -TG.SIZE / 2 + i * (TG.SIZE / (TG.N - 1));
export const gridZ = (j) => TG.GZC - TG.SIZE / 2 + j * (TG.SIZE / (TG.N - 1));

function blur(src, N, r) {
  const tmp = new Float32Array(N * N), out = new Float32Array(N * N), w = 2 * r + 1, c = (i) => (i < 0 ? 0 : i >= N ? N - 1 : i);
  for (let j = 0; j < N; j++) { let acc = 0; for (let i = -r; i <= r; i++) acc += src[j * N + c(i)]; for (let i = 0; i < N; i++) { tmp[j * N + i] = acc / w; acc += src[j * N + c(i + r + 1)] - src[j * N + c(i - r)]; } }
  for (let i = 0; i < N; i++) { let acc = 0; for (let j = -r; j <= r; j++) acc += tmp[c(j) * N + i]; for (let j = 0; j < N; j++) { out[j * N + i] = acc / w; acc += tmp[c(j + r + 1) * N + i] - tmp[c(j - r) * N + i]; } }
  return out;
}

// Detail erosi ternormalisasi (kira-kira -3..3). dem = tinggi GLB (N*N) atau null -> pakai noise.
export function makeDetail(dem) {
  const { N } = TG, d = new Float32Array(N * N);
  if (dem && dem.length === N * N) {
    const lo = blur(blur(dem, N, 8), N, 8); let m = 0;
    for (let i = 0; i < d.length; i++) { d[i] = dem[i] - lo[i]; m += d[i] * d[i]; }
    const sd = Math.sqrt(m / d.length) || 1;
    for (let i = 0; i < d.length; i++) d[i] = cl(d[i] / sd, -3, 3);
  } else {
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) d[j * N + i] = cl((fbm(i * .09, j * .09) - .5) * 5 + (fbm(i * .3 + 9, j * .3) - .5) * 2.4, -3, 3);
  }
  return d;
}

export function detailFromB64(b64) {
  const bin = atob(b64), d = new Float32Array(bin.length);
  for (let i = 0; i < d.length; i++) d[i] = ((bin.charCodeAt(i) << 24) >> 24) / 40;
  return d;
}

export function buildHeights(detail) {
  const { N, SIZE } = TG, h = new Float32Array(N * N), K = .5, hs = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const wx = gridX(i), wz = gridZ(j);
    hs.length = 0; let top = 0;
    for (const [px, pz, R, HP, ph] of PEAKS) {
      const x = wx - px, z = wz - pz, r = Math.hypot(x, z), th = Math.atan2(z, x), soft = R * .05;
      const reff = r * (1 + .085 * Math.sin(7 * th + 1.3 + ph) + .05 * Math.sin(13 * th + .4 + ph) + .03 * Math.sin(23 * th + 2.1) + .06 * (fbm(wx * .03 + ph, wz * .03) - .5));
      const rr = Math.sqrt(reff * reff + soft * soft) - soft, t = cl(1 - rr / R), hp = HP * Math.pow(t, 1.55);
      hs.push(hp); if (hp > top) top = hp;
    }
    // gabungan halus antar puncak (lembah/pelana alami), tanpa menaikkan dataran
    let acc = 1; for (const hp of hs) if (hp < top) acc += sstep(0, 3, hp) * Math.exp(K * (hp - top));
    let hb = top + Math.log(acc) / K * sstep(0, 3, top);
    // landai ke nol di tepi grid supaya tidak ada tebing
    const ed = Math.min(i, j, N - 1 - i, N - 1 - j) * (SIZE / (N - 1)); hb *= sstep(0, 16, ed);
    const A = 1.3 * sstep(.4, 9, hb) * (1 - .5 * sstep(.8, 1, hb / TG.HP));
    h[j * N + i] = Math.max(0, hb + detail[j * N + i] * A);
  }
  return h;
}

// ---- warna dasar gunung (sRGB -> linear) ----
const hex = (v) => [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const P = { grass: hex(0x71903f), fA: hex(0x2f5b2a), fB: hex(0x437534), fC: hex(0x234826), light: hex(0x6a923c), scrub: hex(0x6d7843), rock: hex(0x80786a), rockD: hex(0x5d564a), ash: hex(0x938d82) };
export function terrainColors(h, detail, hb) {
  const { N, SIZE, HP } = TG, step = SIZE / (N - 1), out = new Float32Array(N * N * 3);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const idx = j * N + i, hh = h[idx], ab = hb[idx], rel = ab / HP, x = gridX(i), z = gridZ(j);
    const gx = (hb[j * N + Math.min(i + 1, N - 1)] - hb[j * N + Math.max(i - 1, 0)]) / (2 * step), gz = (hb[Math.min(j + 1, N - 1) * N + i] - hb[Math.max(j - 1, 0) * N + i]) / (2 * step);
    const slope = Math.hypot(gx, gz), d = detail[idx], n1 = vnoise(x * .35, z * .35), n2 = vnoise(x * .09 + 7, z * .09);
    let f = mix(P.fA, P.fB, n1);
    f = mix(f, P.fC, cl(-d * .22 + .1) * .8); f = mix(f, P.light, sstep(.6, .8, n2) * .5);
    let c = mix(P.grass, f, sstep(0, 3, ab));
    c = mix(c, P.scrub, sstep(20, 29, ab + (n2 - .5) * 6));
    c = mix(c, P.rock, sstep(28, 37, ab + (n1 - .5) * 5) * .95);
    c = mix(c, P.ash, sstep(39, 47, ab) * .7);
    c = mix(c, P.rockD, sstep(.95, 1.7, slope + d * .1) * .7 * sstep(8, 22, ab));
    c = mix(c, P.rock, sstep(.6, .8, fbm(x * .12 + 11, z * .12)) * .55 * sstep(16, 30, ab));        // singkapan batuan berpita di punggungan
    const m = 1 + cl(d, -2, 2) * .07;
    out[idx * 3] = Math.pow(c[0] * m, 2.2); out[idx * 3 + 1] = Math.pow(c[1] * m, 2.2); out[idx * 3 + 2] = Math.pow(c[2] * m, 2.2);
  }
  return out;
}

// ---- longsor ----
// Volume longsor ±2x versi awal: lebar x1,4 dan tebal x1,45 (panjang jalur tetap). Faktor ada di VOL.
export const VOL = { w: 1.4, h: 1.45 };
export const slideXc = (p) => 3 * Math.sin(p * .1 + .5);          // jalur sedikit berkelok
const sat = (x) => 1 - Math.exp(-x);
export const slideOut = { dh: 0, scar: 0, mud: 0, dep: 0, crack: 0, sweep: 0 };
// s = kemajuan longsor 0..1, c = retakan 0..1, t = waktu (detik) untuk riak aliran.
export function slideAt(x, z, s, c, t) {
  const o = slideOut; o.dh = o.scar = o.mud = o.dep = o.crack = o.sweep = 0;
  const p = z - SL.ZS;
  if (p < -5 || p > SL.LP + 6) return o;
  const q = x - slideXc(p), aq = Math.abs(q);
  if (aq > 24 * VOL.w + 1) return o;
  const LP = SL.LP;
  // 1) cekungan sumber + mahkota longsor (tebing curam)
  const wS = 8.4 * VOL.w, latS = Math.exp(-Math.pow(aq / wS, 2.6));
  const depth = 5.4 * VOL.h * sstep(-.2, .8, p) * (1 - sstep(4.5, 12.5, p));
  const f1 = sstep(0, .15, s);
  let dh = -depth * latS * f1;
  // retakan busur sebelum runtuh
  if (c > 0 && s < .3) {
    dh -= .42 * VOL.h * c * latS * sstep(-2.5, .5, p) * (1 - sstep(5, 12, p)) * (1 - f1);
    const arc = .035 / (VOL.w * VOL.w) * q * q; let ck = 0;
    for (let k = 0; k < 3; k++) { const e = (p - (-.9 - k * 1.25 - arc)) / .2; ck += Math.exp(-e * e); }
    o.crack = cl(ck) * c * Math.exp(-Math.pow(aq / (10.5 * VOL.w), 3)) * (1 - f1) * (.55 + .45 * fbm(x * .8, z * .8));
  }
  o.scar = f1 * Math.pow(latS, .6) * sstep(-.3, .6, p) * (1 - sstep(10.5, 15, p) * .6);
  // 2) alur erosi di tengah jalur
  const f2 = sstep(.06, .45, s), latC = Math.exp(-Math.pow(aq / (4.4 * VOL.w), 3));
  dh -= .9 * VOL.h * f2 * latC * sstep(10, 13.5, p) * (1 - sstep(26, 33, p));
  // 3) aliran: kepala longsor melaju dan melambat, lalu membentuk timbunan kipas
  const pf = 3 + (LP - 3) * (1 - Math.pow(1 - s, 1.8)), Lm = 9 + 7 * s, d = pf - p;
  const wf = (4.4 + 6.6 * sstep(8, LP, p)) * VOL.w, latF = Math.exp(-Math.pow(aq / wf, 3));
  const Fmax = 5.1 * VOL.h * sstep(0, .22, s) * (1 - .3 * sstep(.6, 1, s));
  let moving = 0;
  if (d > -1.5 && s > .01) {
    moving = Fmax * sstep(-1.5, 1.5, d) * (1 - sstep(.3 * Lm, Lm, d)) + .55 * sstep(Lm, Lm + 3, d) * sstep(4, 10, p) * sat(s * 6);
    moving *= latF;
    if (s < .985) moving += .2 * Math.sin(p * 1.1 - t * 4.2 + q * .5) * Math.min(1, moving) * sstep(.02, .15, s);
  }
  const b = sstep(.68, 1, s);
  const fin = 5.2 * VOL.h * sstep(17, 25, p) * (1 - sstep(36, LP + 3, p)) * latF + .5 * VOL.h * sstep(10, 17, p) * (1 - sstep(30, 40, p)) * latF;
  const levee = .75 * VOL.h * b * Math.exp(-Math.pow((aq - wf) / (1.3 * VOL.w), 2)) * sstep(17, 25, p) * (1 - sstep(36, LP + 3, p));
  const dep = Math.max(0, (1 - b) * moving + b * fin + levee);
  dh += dep;
  o.dh = dh; o.dep = dep;
  o.mud = cl(dep * .55 + f2 * latC * .5 * sstep(8, 14, p));
  o.sweep = Math.max(latS * sstep(-1, 1.5, p) * (1 - sstep(11, 14, p)), Math.exp(-Math.pow(aq / (5.8 * VOL.w), 3)) * sstep(11, 14, p) * (1 - sstep(pf - 1, pf + 3, p))) * sstep(.05, .2, s);
  return o;
}
export const slideFront = (s) => SL.ZS + 3 + (SL.LP - 3) * (1 - Math.pow(1 - s, 1.8));
