import * as THREE from "three";
import { TG, SL, detailFromB64, buildHeights, terrainColors, slideAt, slideXc, slideFront, VOL, sstep, fbm, gridX, gridZ } from "./terrain.js";
import DEM_DETAIL_B64 from "./demDetail.js";
import { BufferGeometryUtils } from "three/examples/jsm/utils/BufferGeometryUtils.js";
const mergeBufferGeometries = (list) => { const g = BufferGeometryUtils.mergeBufferGeometries(list); if (!g) throw new Error("Gabungan geometri gagal: atribut tidak seragam"); return g; };
import { STAGES as S } from "./stages.js";
import { buildOutskirts } from "./outskirts.js";

/**
 * Scene 3D lereng, dengan status dan pembacaan dari endpoint monitoring.
 * Urutan longsor tetap merupakan visualisasi yang dikendalikan oleh scroll.
 *
 * Perubahan dari versi awal (public/ews-longsor.js):
 * - three dari npm (bukan CDN), dimuat hanya di halaman landing.
 * - Progres scroll dihitung dari section ini saja (bukan seluruh halaman).
 * - Scroll halus lewat Lenis; kamera mengikuti spline Catmull-Rom (tidak berhenti di tiap tahap).
 * - Damping berbasis waktu (sama di layar 60/120 Hz), repaint terrain dibatasi ~30x/detik.
 * - Render berhenti saat section tidak terlihat; kualitas turun otomatis bila FPS rendah.
 */
export function initLongsorScene(root, opts = {}) {
  const { lenis = null, onReady = () => {}, onStage = () => {} } = opts;
  const $ = (k) => root.querySelector(`[data-ui="${k}"]`);
  const ui = {
    lvl: $("lvl"), rain: $("v-rain"), moisture: $("v-moist"), tilt: $("v-tilt"), vibration: $("v-vibration"),
    mode: $("mode"),
    ews: $("ews"), ewsText: $("ews-t"), status: $("stt"), time: $("tm"),
    tourLabel: $("tour-label"), tourDescription: $("tour-description"),
    tourTime: $("tour-time"), bar: $("bar"),
  };
  const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const mobile = matchMedia("(max-width: 820px)").matches;
  const N = S.length;
  const steps = [...root.querySelectorAll(".lg-step")];
  const stage = $("gl").parentElement;
  const panel = $("panel");
  const easeInOut = (t) => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const scrollToEl = (el) => {
    if (!lenis) return el.scrollIntoView({ behavior: RM ? "auto" : "smooth" });
    const dist = Math.abs(el.getBoundingClientRect().top) / Math.max(1, innerHeight);
    lenis.scrollTo(el, { duration: RM ? 0 : Math.min(3.4, 1.4 + dist * 0.55), easing: easeInOut, lock: true });
  };
  const setText = (el, v) => { if (el && el.textContent !== v) el.textContent = v; };

  const LV = [
    { key: "normal", label: "NORMAL", color: "#168a45" },
    { key: "waspada", label: "WASPADA", color: "#e5a900" },
    { key: "siaga", label: "SIAGA", color: "#e66b12" },
    { key: "bahaya", label: "BAHAYA", color: "#d82932" },
  ];
  const cl = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const levelIndex = (key) => Math.max(0, LV.findIndex((level) => level.key === key));
  let monitoring = null;

  /* ================= SCENE 3D ================= */
  const canvas = $("gl");
  let pr = Math.min(devicePixelRatio, mobile ? 1.5 : 1.75);
  const R = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  R.setPixelRatio(pr);
  R.outputEncoding = THREE.sRGBEncoding;
  R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(50, 1, .4, 1400);
  const lin = (hex) => new THREE.Color(hex).convertSRGBToLinear();
  const hemi = new THREE.HemisphereLight(0xdcecff, 0x6b7a4a, .95); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0d2, 1.3); sun.position.set(-45, 40, 5); sun.target.position.set(0, 0, -15); scene.add(sun.target);
  sun.castShadow = true; sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -85, right: 85, top: 80, bottom: -80, near: 1, far: 260 }); sun.shadow.camera.updateProjectionMatrix(); sun.shadow.bias = -.0006; sun.shadow.normalBias = .35; scene.add(sun);
  const fillLight = new THREE.DirectionalLight(0xfff4e0, .8); fillLight.position.set(30, 26, 70); scene.add(fillLight);
  scene.fog = new THREE.Fog(0xdfe8e8, 90, 640);

  const FLOOR_Y = 1.75;
  /* ---------- LANGIT: gradasi, matahari, awan, punggung bukit jauh ---------- */
  let sk = 4242; const sr = () => (sk = (sk * 16807) % 2147483647) / 2147483647;
  const SUN_DIR = new THREE.Vector3(-.5, .16, -.85).normalize();
  const SKY = { top: [lin(0x2b6cb6), lin(0x4a5460)], mid: [lin(0x7db4e2), lin(0x7b8690)], hor: [lin(0xe3ebe8), lin(0x9ba4aa)] };
  const skyU = { top: { value: SKY.top[0].clone() }, mid: { value: SKY.mid[0].clone() }, hor: { value: SKY.hor[0].clone() }, sunDir: { value: SUN_DIR }, sunAmt: { value: 1 } };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), new THREE.ShaderMaterial({
    uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: "varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: `varying vec3 vDir; uniform vec3 top, mid, hor, sunDir; uniform float sunAmt;
      void main(){
        vec3 d = normalize(vDir); float h = clamp(d.y, 0., 1.);
        vec3 c = mix(hor, mid, smoothstep(0., .22, h));
        c = mix(c, top, smoothstep(.18, .85, h));
        float sd = max(dot(d, sunDir), 0.);
        c += vec3(1., .78, .5) * pow(sd, 5.) * .16 * sunAmt;
        c += vec3(1., .88, .65) * pow(sd, 36.) * .38 * sunAmt;
        c = mix(c, vec3(4., 3.6, 2.6), smoothstep(.9993, .9997, sd) * sunAmt);
        c = mix(c, hor * .92, smoothstep(0., -.12, d.y));
        gl_FragColor = vec4(c, 1.);
        gl_FragColor = linearToOutputTexel(gl_FragColor);
      }`,
  }));
  dome.renderOrder = -10; dome.frustumCulled = false; scene.add(dome);

  // Awan kumulus: tiap awan = puluhan gumpalan ber-noise (tepi compang-camping, bukan lingkaran)
  // yang ditumpuk di kedalaman berbeda: dasar datar, puncak bergumpal, bawah lebih gelap.
  const makePuffTexture = (seed) => {
    const Z = 160, c = document.createElement("canvas"); c.width = c.height = Z; const x = c.getContext("2d"), img = x.createImageData(Z, Z);
    const h2 = (ix, iy) => { const v = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453; return v - Math.floor(v); };
    const vn = (px, py) => { const ix = Math.floor(px), iy = Math.floor(py), fx = px - ix, fy = py - iy, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      return (h2(ix, iy) * (1 - sx) + h2(ix + 1, iy) * sx) * (1 - sy) + (h2(ix, iy + 1) * (1 - sx) + h2(ix + 1, iy + 1) * sx) * sy; };
    const fbm = (px, py) => vn(px, py) * .5 + vn(px * 2, py * 2) * .25 + vn(px * 4, py * 4) * .15 + vn(px * 8, py * 8) * .1;
    for (let j = 0; j < Z; j++) for (let i = 0; i < Z; i++) {
      const dx = i / Z * 2 - 1, dy = j / Z * 2 - 1, r = Math.hypot(dx, dy), n = fbm(i / Z * 4, j / Z * 4);
      let al = cl((.95 - (r + (n - .5) * .95)) / .6); al = al * al * (3 - 2 * al);
      const l = cl(.55 - dx * .25 - dy * .55 + (n - .5) * .7), k = (j * Z + i) * 4;
      img.data[k] = 196 + 59 * l; img.data[k + 1] = 206 + 49 * l; img.data[k + 2] = 224 + 31 * l; img.data[k + 3] = 255 * al;
    }
    x.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  };
  const puffTex = [3, 8, 15, 21].map(makePuffTexture);
  // bahan dipakai bersama (tekstur x tingkat bayangan) supaya ringan; warna diubah per frame saat cuaca berubah
  const SHADE = [[.8, .84, .91], [.88, .91, .96], [.95, .96, 1], [.98, .99, 1], [1, 1, 1], [1, .99, .96]];
  const makeMats = () => puffTex.map((map) => SHADE.map(() => new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false })));
  const fairMats = makeMats(), stormMats = makeMats();
  const AZ_MAX = 1.5, clouds = [];
  const buildCloud = (S_, storm) => {
    const g = new THREE.Group(), mats = storm ? stormMats : fairMats, N_ = storm ? 22 : 28, H_ = S_ * (storm ? .22 : .34);
    const puff = (x, y, z, size, flat, bucket) => {
      const sp = new THREE.Sprite(mats[Math.floor(sr() * mats.length)][bucket]); sp.scale.set(size, size * flat, 1); sp.position.set(x, y + size * flat * .5, z); g.add(sp);
    };
    for (let k = 0; k < 8; k++) { const u = k / 7 * 2 - 1; puff(u * S_ * .42, 0, (sr() - .5) * S_ * .25, S_ * (.26 + .06 * sr()), .5, 0); }   // dasar datar
    for (let i = 0; i < N_; i++) {
      const u = sr() * 2 - 1, prof = Math.pow(Math.max(0, 1 - u * u), .6), y = Math.pow(sr(), .85) * H_ * prof, rel = prof > 0 ? y / (H_ * prof) : 0;
      const bucket = rel < .2 ? 0 : rel < .4 ? 1 : rel < .6 ? 2 : rel < .8 ? 3 : (u < -.1 ? 5 : 4);
      puff(u * S_ / 2, y, (sr() - .5) * S_ * .35, S_ * (.16 + .2 * sr()) * (.55 + .45 * prof), .8 + .2 * sr(), bucket);
    }
    scene.add(g); return g;
  };
  const addCloud = (storm) => {
    const S_ = storm ? 260 + sr() * 160 : 130 + sr() * 130;
    clouds.push({ g: buildCloud(S_, storm), storm, az: (sr() * 2 - 1) * AZ_MAX, el: storm ? .03 + sr() * .2 : .06 + sr() * .4, dist: 330 + sr() * 190, sp: .0035 + sr() * .006 });
  };
  for (let i = 0; i < 15; i++) addCloud(false);
  for (let i = 0; i < 6; i++) addCloud(true);
  let lastCloudKey = -1;
  const tintClouds = (cv) => {
    const key = Math.round(cv * 50); if (key === lastCloudKey) return; lastCloudKey = key;
    const dark = 1 - cv * .42;
    fairMats.forEach((row) => row.forEach((m, b) => { m.color.setRGB(SHADE[b][0] * dark, SHADE[b][1] * dark, SHADE[b][2] * dark * 1.02); m.opacity = .97 - cv * .3; }));
    stormMats.forEach((row) => row.forEach((m, b) => { m.color.setRGB(SHADE[b][0] * .45, SHADE[b][1] * .49, SHADE[b][2] * .55); m.opacity = cv * .92; }));
  };
  tintClouds(0);

  // punggung bukit jauh (3 lapis) supaya cakrawala tidak kosong
  const skyRig = new THREE.Group(); scene.add(skyRig);
  [[430, 0x6f8f8c, 40, 22], [510, 0x8aa5a8, 46, 26], [600, 0xa9bcc2, 54, 30]].forEach(([R_, hex, h0, amp], li) => {
    const M = 120, pos = [], idx = [];
    for (let j = 0; j <= M; j++) {
      const th = -2.1 + (4.2 * j) / M;
      const n = Math.sin(th * 7 + li * 2) * .5 + Math.sin(th * 17 + li) * .3 + Math.sin(th * 31 + li * 5) * .2;
      const x = R_ * Math.sin(th), z = -R_ * Math.cos(th);
      pos.push(x, FLOOR_Y + h0 + amp * (n * .5 + .5), z, x, FLOOR_Y - 30, z);
      if (j < M) { const a = j * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    skyRig.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: lin(hex), side: THREE.DoubleSide })));
  });
  /* ---------- GUNUNG: kerucut lebar, detail erosi dari GLB ---------- */
  // geometri gabungan berwarna (vertex color, sRGB -> linear) untuk rumah, pohon, dll.
  const part = (g, hex, x = 0, y = 0, z = 0) => {
    g.translate(x, y, z); const n = g.attributes.position.count, c = lin(hex), a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute("color", new THREE.BufferAttribute(a, 3)); return g.index ? g.toNonIndexed() : g;
  };
  const box = (w, h, d, hex, x, y, z) => part(new THREE.BoxGeometry(w, h, d), hex, x, y, z);
  const vcMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9 });
  const vcMatI = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9 });   // khusus InstancedMesh (semua wajib punya instanceColor; r128 tidak boleh berbagi material dengan yang tanpa)
  const whiteC = new THREE.Color(1, 1, 1), whiten = (im) => { for (let i = 0; i < im.count; i++) im.setColorAt(i, whiteC); };

  const NG = TG.N, GSTEP = TG.SIZE / (NG - 1), GZ_MIN = TG.GZC - TG.SIZE / 2;
  const demDetail = detailFromB64(DEM_DETAIL_B64);
  const hBase = buildHeights(demDetail), hFlat = buildHeights(new Float32Array(demDetail.length)), hCur = Float32Array.from(hBase);
  let terrainSettled = true;
  const baseAt = (arr, x, z) => {                                            // bilinear, relatif ke FLOOR_Y
    const gx = (x + TG.SIZE / 2) / GSTEP, gz = (z - GZ_MIN) / GSTEP;
    if (gx < 0 || gz < 0 || gx > NG - 1 || gz > NG - 1) return 0;
    const x0 = Math.min(NG - 2, Math.floor(gx)), z0 = Math.min(NG - 2, Math.floor(gz)), tx = gx - x0, tz = gz - z0;
    const a = arr[z0 * NG + x0], b = arr[z0 * NG + x0 + 1], c2 = arr[(z0 + 1) * NG + x0], d2 = arr[(z0 + 1) * NG + x0 + 1];
    return (a + (b - a) * tx) * (1 - tz) + (c2 + (d2 - c2) * tx) * tz;
  };
  const base = (x, z) => FLOOR_Y + baseAt(hBase, x, z);
  const H = (x, z, s, c) => base(x, z) + slideAt(x, z, s, c, 0).dh;
  const slopeAt = (x, z) => Math.hypot(baseAt(hBase, x + 1, z) - baseAt(hBase, x - 1, z), baseAt(hBase, x, z + 1) - baseAt(hBase, x, z - 1)) / 2;

  // Noise map berulang memberi detail tanah yang tetap ringan dan tajam.
  const texCanvas = document.createElement("canvas"); texCanvas.width = texCanvas.height = 256;
  const texCtx = texCanvas.getContext("2d"), texData = texCtx.createImageData(256, 256);
  for (let i = 0; i < texData.data.length; i += 4) {
    const noise = Math.random() * 54, grain = Math.random() < .08 ? -35 : 0;
    texData.data[i] = 232 + noise * .25 + grain * .35; texData.data[i + 1] = 226 + noise * .25 + grain * .35; texData.data[i + 2] = 212 + noise * .25 + grain * .35; texData.data[i + 3] = 255;
  }
  texCtx.putImageData(texData, 0, 0);
  const soilTexture = new THREE.CanvasTexture(texCanvas); soilTexture.wrapS = soilTexture.wrapT = THREE.RepeatWrapping; soilTexture.repeat.set(12, 9); soilTexture.encoding = THREE.sRGBEncoding; soilTexture.anisotropy = R.capabilities.getMaxAnisotropy();
  const makePatternTexture = (draw, repeatX = 1, repeatY = 1) => {
    const c = document.createElement("canvas"); c.width = c.height = 256; const ctx = c.getContext("2d"); draw(ctx, c.width, c.height);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeatX, repeatY); t.encoding = THREE.sRGBEncoding; t.anisotropy = R.capabilities.getMaxAnisotropy(); return t;
  };
  const groundDetailTexture = makePatternTexture((ctx, w, h) => {
    ctx.fillStyle = "#faf7ef"; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      const size = .4 + Math.random() * 2.2, tone = 70 + Math.random() * 80;
      ctx.fillStyle = `rgba(${tone},${tone * .78},${tone * .55},${.07 + Math.random() * .16})`;
      ctx.beginPath(); ctx.ellipse(Math.random() * w, Math.random() * h, size * 1.5, size, Math.random() * Math.PI, 0, Math.PI * 2); ctx.fill();
    }
    for (let i = 0; i < 34; i++) {
      const x = Math.random() * w, y = Math.random() * h;
      ctx.strokeStyle = "rgba(100,76,51,.14)"; ctx.lineWidth = .5 + Math.random(); ctx.beginPath(); ctx.moveTo(x, y);
      ctx.lineTo(x + (Math.random() - .5) * 24, y + 3 + Math.random() * 18); ctx.stroke();
    }
  }, 10, 8);
  const soilBumpTexture = makePatternTexture((ctx, w, h) => {
    const image = ctx.createImageData(w, h);
    for (let i = 0; i < image.data.length; i += 4) {
      const grain = Math.random() * 60, value = 98 + grain + (Math.random() < .04 ? -45 : 0);
      image.data[i] = image.data[i + 1] = image.data[i + 2] = value; image.data[i + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    for (let i = 0; i < 48; i++) {
      ctx.fillStyle = `rgba(235,235,235,${.2 + Math.random() * .4})`; ctx.beginPath();
      ctx.ellipse(Math.random() * w, Math.random() * h, 2 + Math.random() * 8, 1 + Math.random() * 5, Math.random() * Math.PI, 0, Math.PI * 2); ctx.fill();
    }
  }, 10, 8);
  const wallTexture = makePatternTexture((ctx, w, h) => {
    ctx.fillStyle = "#dfc99c"; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 1800; i++) { const v = 120 + Math.random() * 90; ctx.fillStyle = `rgba(${v},${v * .83},${v * .58},${Math.random() * .16})`; const s = 1 + Math.random() * 3; ctx.fillRect(Math.random() * w, Math.random() * h, s, s); }
  }, 2, 2);
  const roofTexture = makePatternTexture((ctx, w, h) => {
    ctx.fillStyle = "#873522"; ctx.fillRect(0, 0, w, h);
    for (let row = 0; row < 10; row++) for (let col = -1; col < 9; col++) {
      const x = col * 34 + (row % 2) * 17, y = row * 26;
      ctx.fillStyle = `hsl(${12 + Math.random() * 10},${48 + Math.random() * 18}%,${31 + Math.random() * 12}%)`;
      ctx.beginPath(); ctx.roundRect(x + 1, y + 1, 32, 24, [7, 7, 3, 3]); ctx.fill();
      ctx.strokeStyle = "rgba(255,205,155,.22)"; ctx.beginPath(); ctx.moveTo(x + 4, y + 4); ctx.lineTo(x + 29, y + 4); ctx.stroke();
    }
  });
  const leafTexture = makePatternTexture((ctx, w, h) => {
    ctx.fillStyle = "#315c2d"; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) { const light = Math.random() * 55; ctx.fillStyle = `rgba(${55 + light * .45},${95 + light},${42 + light * .35},${.25 + Math.random() * .55})`; ctx.beginPath(); ctx.ellipse(Math.random() * w, Math.random() * h, 2 + Math.random() * 7, 2 + Math.random() * 4, Math.random() * 3, 0, Math.PI * 2); ctx.fill(); }
  }, 2, 2);
  const grassTexture = makePatternTexture((ctx, w, h) => {
    ctx.fillStyle = "#7d8f52"; ctx.fillRect(0, 0, w, h);
    const pal = ["#6d8a45", "#8c9c58", "#a0a965", "#5f7c3c", "#93a05a"];
    for (let i = 0; i < 520; i++) { ctx.fillStyle = pal[i % pal.length]; ctx.globalAlpha = .08 + Math.random() * .2; ctx.beginPath(); ctx.ellipse(Math.random() * w, Math.random() * h, 6 + Math.random() * 26, 4 + Math.random() * 16, Math.random() * 3, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1;
    for (let i = 0; i < 1400; i++) { ctx.strokeStyle = `rgba(${60 + Math.random() * 50},${95 + Math.random() * 60},${40 + Math.random() * 30},.35)`; const x = Math.random() * w, y = Math.random() * h; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (Math.random() - .5) * 4, y - 3 - Math.random() * 5); ctx.stroke(); }
  }, 70, 70);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xc8d0b0, map: grassTexture, roughness: 1 }));
  floor.position.y = FLOOR_Y; floor.receiveShadow = true; scene.add(floor);

  /* ---------- mesh gunung (solid, opaque) ---------- */
  const tPos = new Float32Array(NG * NG * 3), tNrm = new Float32Array(NG * NG * 3), tUv = new Float32Array(NG * NG * 2), tCol = terrainColors(hBase, demDetail, hFlat), colArr = Float32Array.from(tCol);
  const setNormal = (i, j) => {
    const il = Math.max(i - 1, 0), ir = Math.min(i + 1, NG - 1), jl = Math.max(j - 1, 0), jr = Math.min(j + 1, NG - 1);
    const dx = (hCur[j * NG + ir] - hCur[j * NG + il]) / ((ir - il) * GSTEP), dz = (hCur[jr * NG + i] - hCur[jl * NG + i]) / ((jr - jl) * GSTEP), inv = 1 / Math.hypot(dx, 1, dz), k = (j * NG + i) * 3;
    tNrm[k] = -dx * inv; tNrm[k + 1] = inv; tNrm[k + 2] = -dz * inv;
  };
  for (let j = 0; j < NG; j++) for (let i = 0; i < NG; i++) {
    const idx = j * NG + i; tPos[idx * 3] = gridX(i); tPos[idx * 3 + 1] = FLOOR_Y + hBase[idx]; tPos[idx * 3 + 2] = gridZ(j);
    tUv[idx * 2] = i / (NG - 1); tUv[idx * 2 + 1] = j / (NG - 1); setNormal(i, j);
  }
  const tIdx = new Uint16Array((NG - 1) * (NG - 1) * 6); { let k = 0; for (let j = 0; j < NG - 1; j++) for (let i = 0; i < NG - 1; i++) { const a = j * NG + i, b = a + 1, c2 = a + NG, d2 = c2 + 1; tIdx[k++] = a; tIdx[k++] = c2; tIdx[k++] = b; tIdx[k++] = b; tIdx[k++] = c2; tIdx[k++] = d2; } }
  const tGeo = new THREE.BufferGeometry();
  tGeo.setAttribute("position", new THREE.BufferAttribute(tPos, 3)); tGeo.setAttribute("normal", new THREE.BufferAttribute(tNrm, 3));
  tGeo.setAttribute("uv", new THREE.BufferAttribute(tUv, 2)); tGeo.setAttribute("color", new THREE.BufferAttribute(colArr, 3)); tGeo.setIndex(new THREE.BufferAttribute(tIdx, 1));
  groundDetailTexture.repeat.set(26, 26);
  const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: groundDetailTexture, roughness: .94, metalness: 0 });
  const terrain = new THREE.Mesh(tGeo, terrainMat); terrain.castShadow = true; terrain.receiveShadow = true; terrain.frustumCulled = false; scene.add(terrain);
  // wilayah yang berubah saat longsor (hanya ini yang dihitung ulang tiap frame)
  const SW = 24 * VOL.w + 5;   // setengah lebar wilayah longsor (ikut volume)
  const RI0 = Math.max(0, Math.floor((-SW + TG.SIZE / 2) / GSTEP)), RI1 = Math.min(NG - 1, Math.ceil((SW + TG.SIZE / 2) / GSTEP));
  const RJ0 = Math.max(0, Math.floor((SL.ZS - 6 - GZ_MIN) / GSTEP)), RJ1 = Math.min(NG - 1, Math.ceil((SL.ZS + SL.LP + 7 - GZ_MIN) / GSTEP));
  const PAINT_ATTRS = [tGeo.attributes.position, tGeo.attributes.normal, tGeo.attributes.color];
  const cA_ = lin(0x8e5f3a), cB_ = lin(0xa98c66), cM_ = lin(0x6b4a30), cW_ = lin(0x45322a);
  function paintTerrain(s, c, t, wet) {
    for (let j = RJ0; j <= RJ1; j++) for (let i = RI0; i <= RI1; i++) {
      const idx = j * NG + i, x = gridX(i), z = gridZ(j), r = slideAt(x, z, s, c, t);
      hCur[idx] = hBase[idx] + r.dh; tPos[idx * 3 + 1] = FLOOR_Y + hCur[idx];
      let cr = tCol[idx * 3], cg = tCol[idx * 3 + 1], cb = tCol[idx * 3 + 2];
      const sc = r.scar * .92, mu = r.mud * .8;
      if (sc > .001) { const n = fbm(x * .7, z * .7); cr += (cA_.r + (cB_.r - cA_.r) * n - cr) * sc; cg += (cA_.g + (cB_.g - cA_.g) * n - cg) * sc; cb += (cA_.b + (cB_.b - cA_.b) * n - cb) * sc; }
      if (mu > .001) { const k = .85 + .3 * fbm(x * 1.3 + 5, z * 1.3), mr = (cM_.r + (cW_.r - cM_.r) * wet) * k, mg = (cM_.g + (cW_.g - cM_.g) * wet) * k, mb = (cM_.b + (cW_.b - cM_.b) * wet) * k; cr += (mr - cr) * mu; cg += (mg - cg) * mu; cb += (mb - cb) * mu; }
      if (r.crack > .01) { const k = 1 - r.crack * .82; cr *= k; cg *= k; cb *= k; }
      colArr[idx * 3] = cr; colArr[idx * 3 + 1] = cg; colArr[idx * 3 + 2] = cb;
    }
    for (let j = RJ0; j <= RJ1; j++) for (let i = RI0; i <= RI1; i++) setNormal(i, j);
    // Kirim ke GPU hanya baris grid yang berubah (wilayah longsor), bukan seluruh terrain: jauh lebih ringan.
    for (const a of PAINT_ATTRS) { a.updateRange.offset = RJ0 * NG * 3; a.updateRange.count = (RJ1 - RJ0 + 1) * NG * 3; a.needsUpdate = true; }
  }

  /* ---------- hutan di lereng: pohon berdaun lebar + cemara ---------- */
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  /* ---------- POHON BERDAUN NYATA ----------
     Daun digambar sebagai tekstur (atlas di canvas), lalu dipasang pada kartu kecil bertepi transparan
     (alphaTest). Satu atlas dipakai bersama oleh pohon rindang, cemara, dan pohon kelapa. */
  const AT = 1024;
  const ATLAS = { bark: [0, 0, 256, 512], core: [256, 0, 384, 128], bunch: [0, 512, 512, 1024], fir: [512, 0, 1024, 256], palm: [512, 256, 1024, 512] };
  const treeAtlas = (() => {
    const c = document.createElement("canvas"); c.width = c.height = AT; const x = c.getContext("2d"), tr = Math.random;
    // kulit kayu
    x.fillStyle = "#6b4a30"; x.fillRect(0, 0, 256, 512);
    for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(${40 + tr() * 60},${26 + tr() * 36},${14 + tr() * 22},${.25 + tr() * .35})`; x.fillRect(tr() * 256, tr() * 512, 2 + tr() * 7, 40 + tr() * 160); }
    // inti tajuk (padat dan gelap, menutup celah antar daun)
    x.fillStyle = "#2f5e2b"; x.fillRect(256, 0, 128, 128);
    for (let i = 0; i < 60; i++) { x.fillStyle = `hsla(${100 + tr() * 25},45%,${20 + tr() * 14}%,.6)`; x.beginPath(); x.ellipse(256 + tr() * 128, tr() * 128, 6 + tr() * 8, 3 + tr() * 4, tr() * 3, 0, 7); x.fill(); }
    // gerombol daun lebar: tiga lapis (gelap di belakang, terang di depan), tiap daun punya tulang tengah
    x.save(); x.beginPath(); x.rect(0, 512, 512, 512); x.clip();
    [{ n: 34, lo: 20, hi: 30 }, { n: 46, lo: 30, hi: 42 }, { n: 30, lo: 42, hi: 54 }].forEach(({ n, lo, hi }) => {
      for (let i = 0; i < n; i++) {
        const a = tr() * Math.PI * 2, r = Math.sqrt(tr()) * 160, cx = 256 + Math.cos(a) * r, cy = 768 + Math.sin(a) * r, ang = a + (tr() - .5) * 1.6, L = 54 + tr() * 28, W = 17 + tr() * 9;
        x.save(); x.translate(cx, cy); x.rotate(ang);
        x.fillStyle = `hsl(${95 + tr() * 30},${42 + tr() * 20}%,${lo + tr() * (hi - lo)}%)`;
        x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(L * .5, -W, L, 0); x.quadraticCurveTo(L * .5, W, 0, 0); x.fill();
        x.strokeStyle = "rgba(235,255,200,.26)"; x.lineWidth = 1.3; x.beginPath(); x.moveTo(1, 0); x.lineTo(L * .92, 0); x.stroke();
        x.restore();
      }
    });
    x.restore();
    // ranting cemara: batang tengah + jarum kiri-kanan, makin pendek ke ujung
    x.save(); x.beginPath(); x.rect(512, 0, 512, 256); x.clip();
    x.strokeStyle = "#4a3a22"; x.lineWidth = 5; x.lineCap = "round"; x.beginPath(); x.moveTo(516, 128); x.lineTo(1012, 128); x.stroke();
    x.lineWidth = 4;
    for (let px = 530; px < 1000; px += 6) {
      const t = (px - 530) / 470, len = 96 * (1 - t * .8) + 10;
      [-1, 1].forEach((sd) => { x.strokeStyle = `hsl(${135 + tr() * 15},${35 + tr() * 10}%,${20 + tr() * 14}%)`; x.beginPath(); x.moveTo(px, 128); x.lineTo(px + len * .55, 128 + sd * len * .85); x.stroke(); });
    }
    x.restore();
    // pelepah kelapa: tulang daun + helai daun menyirip
    x.save(); x.beginPath(); x.rect(512, 256, 512, 256); x.clip();
    x.lineCap = "round"; x.lineWidth = 6;
    for (let px = 540; px < 1000; px += 8) {
      const t = (px - 540) / 460, len = 118 * Math.sin(Math.PI * (t * .9 + .05));
      [-1, 1].forEach((sd) => { x.strokeStyle = `hsl(${95 + tr() * 18},${48 + tr() * 10}%,${26 + tr() * 14}%)`; x.beginPath(); x.moveTo(px, 384); x.lineTo(px + len * .6, 384 + sd * len); x.stroke(); });
    }
    x.strokeStyle = "#8a9a4a"; x.lineWidth = 4; x.beginPath(); x.moveTo(516, 384); x.lineTo(1010, 384); x.stroke();
    x.restore();
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = R.capabilities.getMaxAnisotropy(); return t;
  })();
  // petakan UV sebuah geometri ke bagian atlas (koordinat piksel: kiri, atas, kanan, bawah)
  const uvTo = (g, [x0, y0, x1, y1], pad = 2) => {
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) { const u = uv.getX(i), v = uv.getY(i); uv.setXY(i, (x0 + pad + u * (x1 - x0 - 2 * pad)) / AT, 1 - (y1 - pad - v * (y1 - y0 - 2 * pad)) / AT); }
    return g;
  };
  // bahan khusus pohon: dua sisi, tepi daun transparan, dan normal lembut (tidak dibalik di sisi belakang kartu)
  const treeMat = new THREE.MeshStandardMaterial({ map: treeAtlas, vertexColors: true, roughness: .92, alphaTest: .42, side: THREE.DoubleSide });
  treeMat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_begin>", THREE.ShaderChunk.normal_fragment_begin.replace("normal = normal * faceDirection;", "")); };
  treeMat.customProgramCacheKey = () => "geosiaga-tree";
  // kartu daun: normal mengarah keluar dari pusat tajuk (+ sedikit ke atas) supaya tajuk terlihat bulat dan lembut
  const leafCard = (g, tintHex, cx, cy, cz, up = .6) => {
    g.computeBoundingBox(); const bb = g.boundingBox;
    const n = new THREE.Vector3((bb.min.x + bb.max.x) / 2 - cx, (bb.min.y + bb.max.y) / 2 - cy, (bb.min.z + bb.max.z) / 2 - cz);
    if (n.lengthSq() < 1e-4) n.set(0, 1, 0);
    n.normalize().multiplyScalar(.85); n.y += up; n.normalize();
    const na = g.attributes.normal; for (let i = 0; i < na.count; i++) na.setXYZ(i, n.x, n.y, n.z);
    return part(g, tintHex);
  };
  const seeded = (a) => () => (a = (a * 16807) % 2147483647) / 2147483647;
  const broadGeo = (() => {
    const gr = seeded(4242), P = [], TINTS = [0xffffff, 0xe6f5cf, 0xf5ffe0, 0xd3ecb4];
    const trunk = new THREE.CylinderGeometry(.13, .27, 2.7, 6, 2, true); trunk.translate(0, 1.35, 0); P.push(part(uvTo(trunk, ATLAS.bark), 0xffffff));
    [[-.7, 0, 2.0], [.7, 2.1, 2.3], [-.55, 4.2, 2.5]].forEach(([rz, ry, y]) => { const br = new THREE.CylinderGeometry(.03, .08, 1.5, 4, 1, true); br.translate(0, .75, 0); br.rotateZ(rz); br.rotateY(ry); br.translate(0, y, 0); P.push(part(uvTo(br, ATLAS.bark), 0xffffff)); });
    const core = new THREE.IcosahedronGeometry(1.15, 0); core.scale(1, .85, 1); core.translate(0, 3.6, 0); P.push(part(uvTo(core, ATLAS.core), 0xffffff));
    for (let i = 0; i < 22; i++) {
      const a = gr() * Math.PI * 2, b = Math.acos(2 * gr() - 1), rr = .55 + gr() * .45, sz = 1.7 + gr() * .9;
      const g = new THREE.PlaneGeometry(sz, sz); uvTo(g, ATLAS.bunch);
      g.rotateX((gr() - .5) * 2.4); g.rotateY(gr() * Math.PI * 2); g.rotateZ((gr() - .5) * 1.6);
      g.translate(Math.sin(b) * Math.cos(a) * 2 * rr, 3.6 + Math.cos(b) * 1.55 * rr, Math.sin(b) * Math.sin(a) * 2 * rr);
      P.push(leafCard(g, TINTS[i % TINTS.length], 0, 3.5, 0));
    }
    return mergeBufferGeometries(P);
  })();
  const conifGeo = (() => {
    const gr = seeded(777), P = [], TIERS = 6;
    const trunk = new THREE.CylinderGeometry(.1, .2, 5.2, 6, 1, true); trunk.translate(0, 2.6, 0); P.push(part(uvTo(trunk, ATLAS.bark), 0xffffff));
    for (let t = 0; t < TIERS; t++) {
      const y = 1.2 + t * .7, Rr = 1.9 - t * .26, n = t < 4 ? 6 : 5;
      for (let k = 0; k < n; k++) {
        const g = new THREE.PlaneGeometry(Rr, Rr * .5); uvTo(g, ATLAS.fir);
        g.rotateX(-Math.PI / 2); g.translate(Rr / 2, 0, 0); g.rotateZ(-.32);                 // ranting layu ke bawah
        g.rotateY((k / n) * Math.PI * 2 + t * .9 + gr() * .3); g.translate(0, y, 0);
        P.push(leafCard(g, (t + k) % 2 ? 0xffffff : 0xe8f2e4, 0, y - 1.2, 0, .55));
      }
    }
    const top = new THREE.ConeGeometry(.28, 1.3, 5); top.translate(0, 1.2 + TIERS * .7 + .1, 0); P.push(part(uvTo(top, ATLAS.core), 0xffffff));
    return mergeBufferGeometries(P);
  })();
  const wantB = mobile ? 1000 : 2300, wantC = mobile ? 450 : 1100, broad = [], conif = [];
  for (let guard = 0; (broad.length < wantB || conif.length < wantC) && guard < 140000; guard++) {
    const x = (rnd() * 2 - 1) * (TG.SIZE / 2 - 4), z = TG.GZC + (rnd() * 2 - 1) * (TG.SIZE / 2 - 4), hh = baseAt(hBase, x, z);
    if (hh < .8 || hh > 31) continue;
    if (slopeAt(x, z) > 1.5) continue;
    if (fbm(x * .08 + 3, z * .08 + 3) < .32 + (hh / 48) * .28) continue;
    if (Math.hypot(x + 20, z + 4) < 3.5 || Math.hypot(x - 18, z + 2) < 3.5) continue;
    const kind = hh > 19 || rnd() < .14 ? conif : broad, want = kind === conif ? wantC : wantB;
    if (kind.length < want) kind.push({ x, z, r: rnd(), rel: hh / 48, sc: (.55 + rnd() * .45) * (1 - .25 * hh / 48) });
  }
  const forest = [[broad, broadGeo], [conif, conifGeo]].map(([list, geo]) => {
    const im = new THREE.InstancedMesh(geo, treeMat, list.length); im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pv = new THREE.Vector3(), sv = new THREE.Vector3(), tc = new THREE.Color();
    list.forEach((tr, i) => { e.set(0, tr.r * 40, 0); q.setFromEuler(e); pv.set(tr.x, FLOOR_Y + baseAt(hBase, tr.x, tr.z) - .1, tr.z); sv.setScalar(tr.sc); m.compose(pv, q, sv); im.setMatrixAt(i, m); im.setColorAt(i, tc.setRGB(.8 + tr.r * .4, .85 + tr.r * .3, .72 + tr.r * .35)); });
    scene.add(im); return { im, list };
  });
  // pohon di jalur longsor dicatat terpisah: ikut hanyut / miring / terkubur
  const dynTrees = [];
  forest.forEach(({ list }, k) => list.forEach((tr, i) => { const p = tr.z - SL.ZS; if (p > -7 && p < SL.LP + 7 && Math.abs(tr.x - slideXc(p)) < 24 * VOL.w + 1) dynTrees.push({ k, i, tr }); }));
  const tm = new THREE.Matrix4(), tq = new THREE.Quaternion(), te = new THREE.Euler(), tp = new THREE.Vector3(), ts = new THREE.Vector3();
  // Hanya pohon di jalur longsor yang bergerak: rentang indeksnya dicatat supaya upload ke GPU sekecil mungkin.
  const treeRange = [0, 1].map((k) => { const idx = dynTrees.filter((d) => d.k === k).map((d) => d.i); return idx.length ? [Math.min(...idx), Math.max(...idx)] : null; });
  let treesAtRest = false;
  function paintTrees(s, c, t) {
    const rest = s < .001 && c < .001;
    if (rest && treesAtRest) return;   // lereng diam: pohon tidak perlu dihitung ulang
    treesAtRest = rest;
    const pf = slideFront(s);
    for (const { k, i, tr } of dynTrees) {
      let x = tr.x, z = tr.z, tilt = 0, sc = tr.sc;
      const r = slideAt(x, z, s, c, t); const sweep = r.sweep;
      if (sweep > .22) {
        const p = z - SL.ZS, travel = Math.min(Math.max(0, pf - p) * .6, SL.LP - p) * sweep;
        x += slideXc(p + travel) - slideXc(p); z += travel; tilt = (.5 + tr.r * .9) * sweep; sc *= 1 - .25 * sweep;
      }
      const r2 = slideAt(x, z, s, c, t);
      sc *= 1 - sstep(1.7, 3.4, r2.dep) * sstep(.55, .85, s);
      te.set(tilt * .9, tr.r * 40, tilt * .7 * (tr.r - .4)); tq.setFromEuler(te);
      tp.set(x, FLOOR_Y + baseAt(hBase, x, z) + r2.dh - .1 - tilt * .5, z); ts.setScalar(Math.max(.001, sc)); tm.compose(tp, tq, ts); forest[k].im.setMatrixAt(i, tm);
    }
    treeRange.forEach((r, k) => { if (!r) return; const a = forest[k].im.instanceMatrix; a.updateRange.offset = r[0] * 16; a.updateRange.count = (r[1] - r[0] + 1) * 16; a.needsUpdate = true; });
  }

  const dm = new THREE.Object3D();

  /* ---------- DESA PADAT: jalan, lapangan, sungai, sawah, ~90 rumah, masjid, sekolah, pohon, tiang listrik ---------- */
  const vr = (() => { let a = 20260; return () => (a = (a * 16807) % 2147483647) / 2147483647; })();
  const GX0 = -100, GX1 = 100, GZ0 = -34, GZ1 = 64;
  const roadA = (x) => 32 + .8 * Math.sin(x * .06 + .5), roadB = (x) => 49.5 + .8 * Math.sin(x * .05 + 2), roadC = (x) => 18.2 + .7 * Math.sin(x * .07 + 1.4);
  const roadZ = roadA;
  const riverZ = (x) => 60.5 + 1.2 * Math.sin(x * .05 + 1.2);
  const PATH_X = -3, PLAZA = { x: 0, z: 27.3 }, LANES = [-31, 31], ASSEMBLY = { x: 77, z: 33 };
  // tipe rumah: [lebar, dalam, tinggi dinding, atap, warna dinding, warna atap, lantai atas]
  const HTYPE = {
    a: { w: 3.8, d: 3.2, h: 2.0, roof: "hip", wall: 0xf1e6c8, tile: 0xa8442c },
    b: { w: 4.6, d: 3.2, h: 2.1, roof: "gable", wall: 0xa9d3c9, tile: 0xb4502f },
    c: { w: 3.4, d: 3.4, h: 1.9, roof: "hip", wall: 0xe9d38a, tile: 0x7d8790 },
    d: { w: 4.8, d: 3.4, h: 2.1, roof: "gable", wall: 0xf6f1e6, tile: 0x9a3f28 },
    e: { w: 4.2, d: 3.6, h: 4.0, roof: "hip", wall: 0xe6b9a0, tile: 0x8d3a2a, up: true },
    f: { w: 3.6, d: 3.2, h: 2.0, roof: "gable", wall: 0xc6dba2, tile: 0x6b5a4c },
    s: { w: 12, d: 4.2, h: 2.3, roof: "gable", wall: 0xf0e0a6, tile: 0xb2452d },
  };
  const pickType = () => { const r = vr(); return r < .24 ? "a" : r < .46 ? "b" : r < .64 ? "c" : r < .78 ? "d" : r < .88 ? "e" : "f"; };
  const MOSQUE = { x: 46, z: 24.6 }, SCHOOL = { x: -47, z: 24.6 };
  const ROWS = [[22.3, -1], [27.2, 1], [38.9, -1], [44.2, 1], [54.6, -1]];
  const HOUSES = [];
  ROWS.forEach(([z0, face]) => {
    for (let x = -64; x <= 64; x += 6.2 + vr() * .7) {
      if (z0 < 31 && Math.abs(x - PLAZA.x) < 10) continue;
      if (z0 < 31 && x > 36 && x < 56) continue;
      if (z0 < 31 && x > -58 && x < -37) continue;
      if (LANES.some((l) => Math.abs(x - l) < 3.2)) continue;
      HOUSES.push({ x: x + (vr() - .5) * .8, z: z0 + (vr() - .5) * .6, ry: (face > 0 ? 0 : Math.PI) + (vr() - .5) * .08, t: pickType(), s: 1 + vr() * .22, face });
    }
  });
  HOUSES.push({ x: SCHOOL.x, z: SCHOOL.z, ry: 0, t: "s", s: 1.1, face: 1 });
  const FIELDS = [];
  const addFields = (xa, xb, za, zb) => { for (let z = za; z < zb - 3.5; ) { const d = 4.2 + vr() * 2.2; for (let x = xa; x < xb - 5; ) { const w = 7 + vr() * 5; if (x + w <= xb) FIELDS.push({ x0: x, x1: x + w, z0: z, z1: Math.min(z + d, zb), k: Math.floor(vr() * 5) }); x += w + .55; } z += d + .55; } };
  addFields(-100, -56, -30, 16); addFields(56, 100, -30, 16);                       // dataran di kiri-kanan kaki gunung
  addFields(-100, -68, 21, 30.2); addFields(66, 100, 21, 30.2);                    // ujung barat/timur, antara jalan C dan A (lapangan titik kumpul di timur dikecualikan di bawah)
  addFields(-100, -68, 34, 47.5); addFields(70, 100, 41, 47.5);
  addFields(-100, 100, 57.5, 59);                                                  // dummy (pita tipis) supaya sungai terlihat berbatas sawah
  for (let i = FIELDS.length - 1; i >= 0; i--) { const f = FIELDS[i]; if (f.x1 > 70 && f.x0 < 86 && f.z1 > 25 && f.z0 < 41) FIELDS.splice(i, 1); }   // area titik kumpul
  const nearHouse = (x, z, r) => HOUSES.some((h) => Math.hypot(x - h.x, z - h.z) < r) || Math.hypot(x - MOSQUE.x, z - MOSQUE.z) < r + 4 || Math.hypot(x - PLAZA.x, z - PLAZA.z) < 9.5;
  const inField = (x, z) => FIELDS.some((f) => x > f.x0 - 1 && x < f.x1 + 1 && z > f.z0 - 1 && z < f.z1 + 1);
  const onRoad = (x, z) => Math.abs(z - roadA(x)) < 3.4 || Math.abs(z - roadB(x)) < 3.4 || Math.abs(z - roadC(x)) < 3.4 || LANES.some((l) => Math.abs(x - l) < 2.2 && z > 16 && z < 52) || (Math.abs(x - PATH_X) < 2.4 && z > 10 && z < 34);

  // --- tekstur tanah desa (digambar dari data tata letak yang sama) ---
  const VX = 2048, VY = Math.round(2048 * (GZ1 - GZ0) / (GX1 - GX0)), kx = VX / (GX1 - GX0), kz = VY / (GZ1 - GZ0);
  const PX = (x) => (x - GX0) * kx, PY = (z) => (z - GZ0) * kz;
  const vc = document.createElement("canvas"); vc.width = VX; vc.height = VY; const g2 = vc.getContext("2d");
  g2.fillStyle = "#71903f"; g2.fillRect(0, 0, VX, VY);
  { const pal = ["#5d7d34", "#86a04c", "#a0ae5c", "#6a8638", "#7b9645"];
    for (let i = 0; i < 12000; i++) { g2.fillStyle = pal[i % pal.length]; g2.globalAlpha = .1 + vr() * .22; g2.beginPath(); g2.ellipse(vr() * VX, vr() * VY, 3 + vr() * 14, 2 + vr() * 8, vr() * 3, 0, Math.PI * 2); g2.fill(); }
    g2.globalAlpha = 1; }
  const stroke = (pts, wUnits, color) => { g2.strokeStyle = color; g2.lineWidth = wUnits * kx; g2.lineCap = "round"; g2.lineJoin = "round"; g2.beginPath(); pts.forEach(([x, z], i) => (i ? g2.lineTo(PX(x), PY(z)) : g2.moveTo(PX(x), PY(z)))); g2.stroke(); };
  const xs = []; for (let x = GX0; x <= GX1; x += 2) xs.push(x);
  stroke(xs.map((x) => [x, riverZ(x)]), 7, "#7c8b4f"); stroke(xs.map((x) => [x, riverZ(x)]), 4.6, "#5c7f84"); stroke(xs.map((x) => [x, riverZ(x) + .3]), 2.2, "#7ea3a6");
  const PADDY = [["#7fa64b", "#6a9139"], ["#5c8f3a", "#4c7f31"], ["#c4aa55", "#ad9444"], ["#a8935f", "#917d4d"], ["#6f8a6b", "#5f7a5c"]];
  FIELDS.forEach((f) => {
    const [c1, c2] = PADDY[f.k], x = PX(f.x0), y = PY(f.z0), w = (f.x1 - f.x0) * kx, h = (f.z1 - f.z0) * kz;
    g2.fillStyle = c1; g2.fillRect(x, y, w, h);
    g2.strokeStyle = c2; g2.lineWidth = 1.2; for (let ry = y + 4; ry < y + h; ry += 6) { g2.globalAlpha = .55; g2.beginPath(); g2.moveTo(x, ry); g2.lineTo(x + w, ry); g2.stroke(); }
    if (f.k === 4) { g2.globalAlpha = .35; g2.fillStyle = "#e8f1f4"; for (let i = 0; i < 5; i++) g2.fillRect(x + vr() * w * .8, y + vr() * h, w * .2, 2); }
    g2.globalAlpha = 1; g2.strokeStyle = "#c9b98a"; g2.lineWidth = .45 * kx; g2.strokeRect(x, y, w, h);
  });
  // lapangan desa (plaza) dan titik kumpul
  g2.fillStyle = "#b9b6a8"; g2.fillRect(PX(PLAZA.x - 9), PY(PLAZA.z - 3.4), 18 * kx, 6.8 * kz); g2.strokeStyle = "#8f8d82"; g2.lineWidth = .35 * kx; g2.strokeRect(PX(PLAZA.x - 9), PY(PLAZA.z - 3.4), 18 * kx, 6.8 * kz);
  g2.strokeStyle = "rgba(255,255,255,.35)"; g2.lineWidth = 1; for (let i = 1; i < 12; i++) { g2.beginPath(); g2.moveTo(PX(PLAZA.x - 9 + i * 1.5), PY(PLAZA.z - 3.4)); g2.lineTo(PX(PLAZA.x - 9 + i * 1.5), PY(PLAZA.z + 3.4)); g2.stroke(); }
  g2.fillStyle = "#7fae5b"; g2.fillRect(PX(ASSEMBLY.x - 7), PY(ASSEMBLY.z - 7), 14 * kx, 14 * kz); g2.strokeStyle = "#f2f2ea"; g2.lineWidth = .35 * kx; g2.strokeRect(PX(ASSEMBLY.x - 7), PY(ASSEMBLY.z - 7), 14 * kx, 14 * kz);
  g2.beginPath(); g2.arc(PX(ASSEMBLY.x), PY(ASSEMBLY.z), 3.2 * kx, 0, Math.PI * 2); g2.stroke();
  // halaman rumah + jalur ke jalan
  g2.shadowColor = "#a4ad6a"; g2.shadowBlur = 18;
  HOUSES.forEach((h) => { const T = HTYPE[h.t]; g2.fillStyle = "#a4ad6a"; g2.fillRect(PX(h.x - T.w * h.s / 2 - 1.4), PY(h.z - T.d * h.s / 2 - 1.2), (T.w * h.s + 2.8) * kx, (T.d * h.s + 2.8) * kz); });
  g2.shadowBlur = 0;
  const roadFor = (h, x) => { const zs = [roadC(x), roadA(x), roadB(x)]; return h.face < 0 ? Math.max(...zs.filter((z) => z < h.z)) : Math.min(...zs.filter((z) => z > h.z)); };
  HOUSES.forEach((h) => { const T = HTYPE[h.t], zf = h.z + h.face * (T.d * h.s / 2 + .5), rz = roadFor(h, h.x + .6); if (Number.isFinite(rz)) stroke([[h.x + .6, zf], [h.x + .6, rz]], 1.1, "#b3a47e"); });
  // jalan: C (kaki gunung), A (utama), B (selatan), gang antar blok, jalan setapak ke lereng
  [roadC, roadA, roadB].forEach((rf) => { stroke(xs.map((x) => [x, rf(x)]), 5, "#b7ae96"); stroke(xs.map((x) => [x, rf(x)]), 3.8, "#8d8c85"); });
  g2.setLineDash([2.2 * kx, 2.2 * kx]); stroke(xs.map((x) => [x, roadA(x)]), .16, "#e6e3d3"); g2.setLineDash([]);
  LANES.forEach((lx) => { stroke([[lx, roadC(lx)], [lx, roadB(lx)]], 3.4, "#b7ae96"); stroke([[lx, roadC(lx)], [lx, roadB(lx)]], 2.6, "#98968c"); });
  stroke([[PATH_X, roadA(PATH_X)], [PATH_X + .4, 22], [PATH_X - .6, 6]], 2.0, "#b59a6a");
  stroke([[MOSQUE.x, MOSQUE.z + 4], [MOSQUE.x, roadA(MOSQUE.x)]], 2, "#b8ae92");
  for (let i = 0; i < 3600; i++) { const x = GX0 + vr() * 200, z = roadA(x) + (vr() - .5) * 3.4; g2.fillStyle = vr() < .5 ? "rgba(70,70,66,.25)" : "rgba(190,186,170,.25)"; g2.fillRect(PX(x), PY(z), 2, 2); }
  g2.globalCompositeOperation = "destination-out";
  const fade = (x0, y0, x1, y1) => { const g = g2.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(1, "rgba(0,0,0,0)"); return g; };
  g2.fillStyle = fade(0, 0, 14 * kx, 0); g2.fillRect(0, 0, 14 * kx, VY);
  g2.fillStyle = fade(VX, 0, VX - 14 * kx, 0); g2.fillRect(VX - 14 * kx, 0, 14 * kx, VY);
  g2.fillStyle = fade(0, 0, 0, 6 * kz); g2.fillRect(0, 0, VX, 6 * kz);
  g2.fillStyle = fade(0, VY, 0, VY - 5 * kz); g2.fillRect(0, VY - 5 * kz, VX, 5 * kz);
  g2.globalCompositeOperation = "source-over";
  const villageTex = new THREE.CanvasTexture(vc); villageTex.encoding = THREE.sRGBEncoding; villageTex.anisotropy = R.capabilities.getMaxAnisotropy();
  const villageGround = new THREE.Mesh(new THREE.PlaneGeometry(GX1 - GX0, GZ1 - GZ0).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: villageTex, roughness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  villageGround.position.set(0, FLOOR_Y + .03, (GZ0 + GZ1) / 2); villageGround.receiveShadow = true; scene.add(villageGround);

  // --- rumah (instanced, 7 model) ---
  const buildHouse = (T) => {
    const P = [], ov = .35, roofH = T.roof === "hip" ? 1.35 : 1.25, y0 = .25;
    P.push(box(T.w + .3, .25, T.d + .3, 0x9a968a, 0, .12, 0));
    P.push(box(T.w, T.h, T.d, T.wall, 0, y0 + T.h / 2, 0));
    if (T.up) P.push(box(T.w + .5, .22, T.d + .5, 0xcfc9bb, 0, y0 + T.h / 2 + .1, 0));
    if (T.roof === "hip") {
      const r = new THREE.ConeGeometry(1, roofH, 4); r.rotateY(Math.PI / 4); r.scale((T.w + ov * 2) / 1.4142, 1, (T.d + ov * 2) / 1.4142); P.push(part(r, T.tile, 0, y0 + T.h + roofH / 2, 0));
    } else {
      const sh = new THREE.Shape(), hd = T.d / 2 + ov; sh.moveTo(-hd, 0); sh.lineTo(hd, 0); sh.lineTo(0, roofH); sh.closePath();
      const len = T.w + ov * 2, g = new THREE.ExtrudeGeometry(sh, { depth: len, bevelEnabled: false }); g.translate(0, 0, -len / 2); g.rotateY(Math.PI / 2);
      P.push(part(g, T.tile, 0, y0 + T.h, 0)); P.push(box(len + .05, .12, .22, 0x5a2a1c, 0, y0 + T.h + roofH, 0));
    }
    const zf = T.d / 2 + .02, nWin = Math.max(2, Math.round(T.w / 2.3)), rows = T.up ? [1.1, 3.2] : [1.1];
    P.push(box(.62, 1.3, .1, 0x6b4a30, T.w > 8 ? 0 : T.w * .18, y0 + .65, zf));
    rows.forEach((wy) => { for (let k = 0; k < nWin; k++) { const wx = (-T.w / 2) + T.w * (k + .5) / nWin; if (Math.abs(wx - (T.w > 8 ? 0 : T.w * .18)) < .8 && wy < 2) continue; P.push(box(.78, .7, .08, 0xf4f1e8, wx, y0 + wy, zf)); P.push(box(.6, .52, .1, 0x8cc3d6, wx, y0 + wy, zf + .02)); } });
    P.push(box(Math.min(T.w * .62, 5), .12, 1.0, 0xb8b3a4, T.w > 8 ? 0 : T.w * .1, .22, T.d / 2 + .55));
    [-1, 1].forEach((sg) => P.push(box(.1, 1.7, .1, 0xf4f1e8, (T.w > 8 ? 0 : T.w * .1) + sg * Math.min(T.w * .3, 2.4), 1.05, T.d / 2 + 1)));
    P.push(box(Math.min(T.w * .66, 5.4), .1, 1.15, T.tile, T.w > 8 ? 0 : T.w * .1, 1.95, T.d / 2 + .58));
    return mergeBufferGeometries(P);
  };
  const dm2 = new THREE.Object3D(), tint = new THREE.Color();
  Object.keys(HTYPE).forEach((k) => {
    const list = HOUSES.filter((h) => h.t === k); if (!list.length) return;
    const im = new THREE.InstancedMesh(buildHouse(HTYPE[k]), vcMatI, list.length); im.castShadow = true; im.receiveShadow = true;
    list.forEach((h, i) => { h.im = im; h.idx = i; h.tone = .88 + vr() * .12; dm2.position.set(h.x, FLOOR_Y, h.z); dm2.rotation.set(0, h.ry, 0); dm2.scale.setScalar(h.s); dm2.updateMatrix(); im.setMatrixAt(i, dm2.matrix); im.setColorAt(i, tint.setScalar(h.tone)); });
    scene.add(im);
  });

  // masjid desa
  { const P = [];
    P.push(box(9.2, .4, 6.9, 0x9d998d, 0, .2, 0)); P.push(box(8.4, 3.6, 6.0, 0xf3eddb, 0, 2.2, 0)); P.push(box(8.8, .4, 6.4, 0x2d8a58, 0, 4.2, 0));
    P.push(part(new THREE.CylinderGeometry(2.1, 2.3, .9, 20), 0xf7f2e4, 0, 4.85, 0));
    P.push(part(new THREE.SphereGeometry(2.1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), 0x2e9a63, 0, 5.3, 0));
    P.push(part(new THREE.CylinderGeometry(.06, .06, 1.3, 6), 0xd9a92c, 0, 7.8, 0)); P.push(part(new THREE.SphereGeometry(.2, 8, 8), 0xd9a92c, 0, 8.5, 0));
    P.push(part(new THREE.CylinderGeometry(.55, .7, 8.5, 10), 0xf3eddb, 5.3, 4.6, -2)); P.push(part(new THREE.CylinderGeometry(.8, .8, .35, 10), 0x2d8a58, 5.3, 8.8, -2));
    P.push(part(new THREE.SphereGeometry(.7, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0x2e9a63, 5.3, 9, -2)); P.push(part(new THREE.CylinderGeometry(.04, .04, 1, 6), 0xd9a92c, 5.3, 10, -2));
    for (let i = -2; i <= 2; i++) P.push(box(.7, 1.7, .1, 0x2f6f66, i * 1.5, 2.1, 3.05));
    P.push(box(1.3, 2.2, .12, 0x6b4a30, 0, 1.5, 3.06));
    const m = new THREE.Mesh(mergeBufferGeometries(P), vcMat); m.position.set(MOSQUE.x, FLOOR_Y, MOSQUE.z); m.castShadow = true; m.receiveShadow = true; scene.add(m); }
  // tiang bendera sekolah + titik kumpul (tenda + bendera hijau)
  { const P = [part(new THREE.CylinderGeometry(.07, .09, 7, 6), 0xdadada, SCHOOL.x + 8, 3.5, SCHOOL.z + 3), box(1.5, .9, .05, 0xd11a2a, SCHOOL.x + 8.8, 6.4, SCHOOL.z + 3), box(1.5, .45, .06, 0xf5f5f5, SCHOOL.x + 8.8, 5.75, SCHOOL.z + 3)];
    P.push(part(new THREE.CylinderGeometry(.09, .11, 8.5, 6), 0xdadada, ASSEMBLY.x - 5, 4.25, ASSEMBLY.z - 4.5)); P.push(box(2.6, 1.5, .06, 0x18a957, ASSEMBLY.x - 3.7, 7.5, ASSEMBLY.z - 4.5));
    [[-3, 2], [2, 3.5], [3.5, -2]].forEach(([dx, dz]) => { P.push(box(3.6, .12, 2.8, 0xf4f1e8, ASSEMBLY.x + dx, 2.6, ASSEMBLY.z + dz)); const r = new THREE.ConeGeometry(2.6, 1.0, 4); r.rotateY(Math.PI / 4); r.scale(1, 1, .8); P.push(part(r, 0x1f8f5c, ASSEMBLY.x + dx, 3.15, ASSEMBLY.z + dz)); [[-1.6, -1.2], [1.6, -1.2], [-1.6, 1.2], [1.6, 1.2]].forEach(([px, pz]) => P.push(box(.1, 2.6, .1, 0x8a8a86, ASSEMBLY.x + dx + px, 1.3, ASSEMBLY.z + dz + pz))); });
    const m = new THREE.Mesh(mergeBufferGeometries(P), vcMat); m.position.set(0, FLOOR_Y, 0); m.castShadow = true; m.receiveShadow = true; scene.add(m); }

  // pohon kelapa + pohon rindang di sekitar rumah dan pematang
  const makePalm = () => {
    const P = []; const tr = new THREE.CylinderGeometry(.14, .24, 7, 6, 4); tr.translate(0, 3.5, 0);
    const pa = tr.attributes.position; for (let i = 0; i < pa.count; i++) { const t = pa.getY(i) / 7; pa.setX(i, pa.getX(i) + t * t * .9); }
    P.push(part(uvTo(tr, ATLAS.bark), 0xffffff));
    for (let i = 0; i < 10; i++) {                                                    // pelepah menyirip, melengkung ke bawah
      const L = 3.5 + (i % 3) * .25, g = new THREE.PlaneGeometry(L, 1.7, 6, 1); uvTo(g, ATLAS.palm);
      g.rotateX(-Math.PI / 2); g.translate(L / 2, 0, 0);
      const pp = g.attributes.position; for (let v = 0; v < pp.count; v++) { const t = pp.getX(v) / L; pp.setY(v, pp.getY(v) + L * (.3 * t - .55 * t * t)); }
      g.rotateY((i / 10) * Math.PI * 2 + (i % 2) * .3); g.translate(.9, 6.95, 0);
      P.push(leafCard(g, i % 2 ? 0xffffff : 0xe9f6d4, .9, 6.5, 0, .5));
    }
    [[.9, 6.7, .25], [1.15, 6.75, -.2], [.7, 6.7, -.3]].forEach(([x, y, z]) => P.push(part(uvTo(new THREE.SphereGeometry(.2, 6, 6), ATLAS.bark), 0xe0d0b0, x, y, z)));
    return mergeBufferGeometries(P);
  };
  { const spots = []; let guard = 0;
    while (spots.length < (mobile ? 200 : 360) && guard++ < 9000) {
      const x = GX0 + 4 + vr() * 192, z = -28 + vr() * 88;
      if (onRoad(x, z) || nearHouse(x, z, 4.6) || inField(x, z) || z > riverZ(x) - 3.5 || (x > 68 && x < 88 && z > 24 && z < 42)) continue;
      if (Math.hypot(x - TG.CX, z - TG.CZ) < TG.R * .98) continue;                // bukan di badan gunung
      spots.push([x, z, vr()]);
    }
    const palms = spots.filter((s) => s[2] < .42), leafy = spots.filter((s) => s[2] >= .42);
    [[makePalm(), palms], [broadGeo.clone(), leafy]].forEach(([g, list]) => {
      const im = new THREE.InstancedMesh(g, treeMat, list.length); im.castShadow = true; im.receiveShadow = true;
      list.forEach(([x, z, r], i) => { dm2.position.set(x, FLOOR_Y, z); dm2.rotation.set(0, r * 40, 0); dm2.scale.setScalar(.6 + r * .5); dm2.updateMatrix(); im.setMatrixAt(i, dm2.matrix); });
      whiten(im); scene.add(im);
    }); }

  // tiang listrik + kabel di sisi jalan A dan B
  { const P = [], wires = []; const poleG = mergeBufferGeometries([part(new THREE.CylinderGeometry(.09, .13, 6.4, 6), 0x7b6a55, 0, 3.2, 0), box(1.8, .1, .1, 0x5a4a3a, 0, 6.1, 0)]);
    [[roadA, -2.7], [roadB, -2.7]].forEach(([rf, off]) => { const pts = []; for (let x = -92; x <= 92; x += 14) pts.push(x); pts.forEach((x, i) => { P.push([x, rf(x) + off]); if (i < pts.length - 1) { const x2 = pts[i + 1], z2 = rf(x2) + off; [-.8, 0, .8].forEach((o) => wires.push(x + o, FLOOR_Y + 6.1, rf(x) + off, x2 + o, FLOOR_Y + 6.1, z2)); } }); });
    const pm = new THREE.InstancedMesh(poleG, vcMatI, P.length); pm.castShadow = true;
    P.forEach(([x, z], i) => { dm2.position.set(x, FLOOR_Y, z); dm2.rotation.set(0, 0, 0); dm2.scale.setScalar(1); dm2.updateMatrix(); pm.setMatrixAt(i, dm2.matrix); });
    whiten(pm); scene.add(pm);
    const wg = new THREE.BufferGeometry(); wg.setAttribute("position", new THREE.Float32BufferAttribute(wires, 3));
    scene.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x2a2f33, transparent: true, opacity: .7 }))); }

  // permukiman di kanan, pantai di kiri, dan dusun di belakang gunung (dekorasi, bukan data)
  const outskirts = buildOutskirts({ scene, FLOOR_Y, mobile, R, HTYPE, buildHouse, vcMatI, treeMat, broadGeo, makePalm, box, mergeBufferGeometries, roadA, roadB, roadC });

  const glowTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d"); const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(.35, "rgba(255,255,255,.45)"); g.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();

  // sensor
  const pole = (color, big) => {
    const g = new THREE.Group();
    const p = new THREE.Mesh(new THREE.CylinderGeometry(.07, .09, 2.2, 8), new THREE.MeshLambertMaterial({ color: 0x888e99 })); p.position.y = 1.1; p.castShadow = true; g.add(p);
    const head = new THREE.Mesh(big ? new THREE.CylinderGeometry(.5, .25, .5, 12) : new THREE.SphereGeometry(.28, 12, 12), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: .6 })); head.position.y = 2.35; g.add(head);
    g.userData.head = head; g.scale.setScalar(2.3); scene.add(g); return g;
  };
  const sRain = pole(0x38bdf8, true), sSoil = pole(0x84cc16), sTilt = pole(0xf59e0b), sVibration = pole(0x8b5cf6);
  const S_SOIL = [slideXc(12) + 1.5, -12], S_TILT = [slideXc(1.5) + 1, -22.5];
  sRain.position.set(-20, base(-20, -4), -4); sVibration.position.set(18, base(18, -2), -2);
  // sensor di jalur longsor ikut hanyut bersama tanah
  function placeCarried(g, x0, z0, s, c, t, roll) {
    const r = slideAt(x0, z0, s, c, t), pf = slideFront(s); let x = x0, z = z0, tilt = 0;
    if (r.sweep > .22) { const p = z0 - SL.ZS, travel = Math.min(Math.max(0, pf - p) * .6, SL.LP - p) * r.sweep; x += slideXc(p + travel) - slideXc(p); z += travel; tilt = r.sweep; }
    const r2 = slideAt(x, z, s, c, t);
    g.position.set(x, FLOOR_Y + baseAt(hBase, x, z) + r2.dh, z); g.rotation.set(tilt * roll + c * .12, 0, tilt * roll * .6 + c * .22);
  }

  // ---- sirine EWS di lapangan desa: tiang, 4 pengeras suara berputar, lampu, gelombang suara ----
  const siren = new THREE.Group(); siren.position.set(PLAZA.x, FLOOR_Y, PLAZA.z);
  { const P = [part(new THREE.CylinderGeometry(1.1, 1.3, .5, 12), 0x9a968a, 0, .25, 0), part(new THREE.CylinderGeometry(.18, .26, 9.4, 8), 0xb9bfc6, 0, 5, 0), box(1.2, 1.4, .6, 0xdfe3e6, 0, 1.5, .6), box(.5, .9, .05, 0x1d3a5a, 0, 5.8, .32)];
    const m = new THREE.Mesh(mergeBufferGeometries(P), vcMat); m.castShadow = true; siren.add(m); }
  const horns = new THREE.Group(); horns.position.y = 9.6; siren.add(horns);
  { const P = [box(.5, .4, .5, 0x8b9299, 0, 0, 0)];
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2, h = new THREE.CylinderGeometry(.22, .62, 1.3, 12); h.rotateZ(-Math.PI / 2); h.translate(1.2, 0, 0); h.rotateY(a); P.push(part(h, 0xe8e6df)); const t = new THREE.CylinderGeometry(.1, .1, .6, 8); t.rotateZ(-Math.PI / 2); t.translate(.5, 0, 0); t.rotateY(a); P.push(part(t, 0x6f767d)); }
    const m = new THREE.Mesh(mergeBufferGeometries(P), vcMat); m.castShadow = true; horns.add(m); }
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(.5, .5, .8, 16), new THREE.MeshStandardMaterial({ color: 0x7f1d1d, emissive: 0xdc2626, emissiveIntensity: 0 })); lamp.position.y = 10.6; siren.add(lamp);
  const lampCap = new THREE.Mesh(new THREE.SphereGeometry(.5, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3a3f45, roughness: .6 })); lampCap.position.y = 11; siren.add(lampCap);
  const sLight = new THREE.PointLight(0xff3a2a, 0, 70); sLight.position.y = 10.6; siren.add(sLight);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xff3b2f, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); halo.position.y = 10.6; halo.scale.setScalar(14); siren.add(halo);
  const rings = [0, 1, 2].map(() => { const m = new THREE.Mesh(new THREE.RingGeometry(.9, 1, 48), new THREE.MeshBasicMaterial({ color: 0xff3b3b, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })); m.position.y = 9.6; m.rotation.x = -Math.PI / 2; siren.add(m); return m; });
  scene.add(siren);

  // ---- jalur evakuasi (panah hijau bergerak) + warga berjalan ke titik kumpul ----
  const route = []; for (let x = -62; x <= ASSEMBLY.x - 6; x += 1) route.push([x, roadA(x)]);
  const chevTex = (() => { const c = document.createElement("canvas"); c.width = 128; c.height = 64; const x = c.getContext("2d"); x.strokeStyle = "#fff"; x.lineWidth = 9; x.lineCap = "round"; x.lineJoin = "round"; [26, 78].forEach((ox) => { x.beginPath(); x.moveTo(ox, 12); x.lineTo(ox + 26, 32); x.lineTo(ox, 52); x.stroke(); }); const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding; return t; })();
  const evacMat = new THREE.MeshBasicMaterial({ map: chevTex, color: 0x3ddc84, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  { const pos = [], uv = [], idx = []; let dist = 0;
    route.forEach(([x, z], i) => { if (i) dist += Math.hypot(x - route[i - 1][0], z - route[i - 1][1]); pos.push(x, FLOOR_Y + .1, z - 1, x, FLOOR_Y + .1, z + 1); uv.push(dist / 2, 0, dist / 2, 1); if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } });
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(g, evacMat); m.frustumCulled = false; m.renderOrder = 2; scene.add(m); }
  // Warga bergaya minifigure Lego: kepala silinder + kancing, badan dan kaki kotak, tangan kuning, wajah tercetak.
  // Ubah warna/gaya di PEOPLE_STYLES (satu baris = satu model, masing-masing PEOPLE_N orang).
  // Opsi: hair (warna rambut), long (rambut panjang), hat "peci" | "helm" + hatColor, hijab (warna), pack (warna tas), vest (rompi relawan).
  const LEGO_SKIN = 0xf7c948, LEGO_LEG = 0x2f4f9e, LEGO_INK = 0x1c1c1c;
  const PEOPLE_N = 5, people = [], PEOPLE_STYLES = [
    { shirt: 0xe4572e, hair: 0x1c1c1c, pack: 0x2f4f9e },
    { shirt: 0x2e86de, hat: "peci", hatColor: 0x1c1c1c },
    { shirt: 0xf2b134, hijab: 0x2e9a63 },
    { shirt: 0x58b368, hair: 0x6b4328, long: true },
    { shirt: 0xf28c1c, hat: "helm", hatColor: 0xffffff, vest: true },
    { shirt: 0x8b5cf6, hijab: 0xf4a6c0 },
    { shirt: 0x14b8a6, hair: 0xe3b04b, pack: 0xd9482c },
    { shirt: 0xd7dde2, hat: "peci", hatColor: 0x1c1c1c },
  ];
  function buildMinifig(st) {
    const R = 12, P = [];
    const cyl = (rt, rb, h, c, x, y, z) => part(new THREE.CylinderGeometry(rt, rb, h, R), c, x, y, z);
    P.push(box(.27, .5, .3, LEGO_LEG, -.15, .25, 0), box(.27, .5, .3, LEGO_LEG, .15, .25, 0));       // kaki
    P.push(box(.62, .18, .34, LEGO_LEG, 0, .59, 0));                                                  // pinggul
    P.push(box(.66, .62, .36, st.shirt, 0, .99, 0));                                                  // badan
    if (st.vest) P.push(box(.68, .08, .38, 0xf5f5f5, 0, .86, 0));                                     // strip rompi
    P.push(box(.17, .52, .22, st.shirt, -.42, 1.0, 0), box(.17, .52, .22, st.shirt, .42, 1.0, 0));    // lengan
    P.push(box(.16, .14, .18, LEGO_SKIN, -.42, .68, 0), box(.16, .14, .18, LEGO_SKIN, .42, .68, 0));  // tangan
    if (st.pack) P.push(box(.42, .5, .16, st.pack, 0, 1.0, -.26));                                    // tas punggung
    let fz = .222;                                                                                    // posisi muka di depan kepala
    if (st.hijab) {
      P.push(cyl(.25, .26, .4, st.hijab, 0, 1.5, 0), box(.76, .12, .42, st.hijab, 0, 1.3, 0));
      P.push(box(.3, .26, .03, LEGO_SKIN, 0, 1.5, .245)); fz = .26;
    } else {
      P.push(cyl(.21, .22, .34, LEGO_SKIN, 0, 1.5, 0));
      if (st.hair) {
        P.push(cyl(.225, .225, .12, st.hair, 0, 1.64, 0), box(.44, st.long ? .5 : .3, .1, st.hair, 0, st.long ? 1.42 : 1.52, -.18));
        P.push(cyl(.09, .09, .08, st.hair, 0, 1.73, 0));
      } else if (st.hat === "peci") {
        P.push(cyl(.23, .22, .15, st.hatColor, 0, 1.68, 0));
      } else if (st.hat === "helm") {
        P.push(part(new THREE.SphereGeometry(.25, R, 8, 0, Math.PI * 2, 0, Math.PI / 2), st.hatColor, 0, 1.6, 0), box(.32, .04, .14, st.hatColor, 0, 1.61, .27));
      } else P.push(cyl(.09, .09, .08, LEGO_SKIN, 0, 1.71, 0));
    }
    P.push(box(.05, .07, .02, LEGO_INK, -.08, 1.54, fz), box(.05, .07, .02, LEGO_INK, .08, 1.54, fz), box(.14, .03, .02, LEGO_INK, 0, 1.44, fz));  // mata + senyum
    return mergeBufferGeometries(P);
  }
  const peopleMeshes = PEOPLE_STYLES.map((st) => {
    const im = new THREE.InstancedMesh(buildMinifig(st), vcMatI, PEOPLE_N); im.castShadow = true; im.frustumCulled = false; whiten(im); scene.add(im);
    for (let i = 0; i < PEOPLE_N; i++) people.push({ im, i, u: vr() * route.length, off: (vr() - .5) * 1.4, sp: .8 + vr() * .5, ph: vr() * 6, yaw: 0 });
    return im;
  });
  let evacAmt = 0;
  const peopleDummy = new THREE.Object3D();
  function stepEvac(dt, now, lvl) {                                    // lvl 0 mati, 1 jalan cepat (siaga), 2 lari (bahaya)
    evacAmt += ((lvl > 0 ? 1 : 0) - evacAmt) * (1 - Math.exp(-dt * 2.5));
    evacMat.opacity = .85 * evacAmt; chevTex.offset.x -= dt * (lvl === 2 ? 1.6 : .8);
    const spd = lvl === 2 ? 5.2 : 2.6;
    people.forEach((p) => {
      p.u += spd * p.sp * dt * (lvl > 0 ? 1 : 0); if (p.u >= route.length - 1) p.u = 0;
      const i0 = Math.floor(p.u), f = p.u - i0, a = route[i0], b = route[Math.min(i0 + 1, route.length - 1)];
      const x = a[0] + (b[0] - a[0]) * f, z = a[1] + (b[1] - a[1]) * f + p.off;
      peopleDummy.position.set(x, FLOOR_Y + Math.abs(Math.sin(now / (lvl === 2 ? 110 : 190) + p.ph)) * (lvl === 2 ? .3 : .12), z);
      if (Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]) > 1e-4) p.yaw = Math.atan2(b[0] - a[0], b[1] - a[1]); peopleDummy.rotation.set(0, p.yaw, lvl > 0 ? Math.sin(now / (lvl === 2 ? 110 : 190) + p.ph) * .07 : 0); peopleDummy.scale.setScalar(Math.max(.001, evacAmt * 1.5)); peopleDummy.updateMatrix(); p.im.setMatrixAt(p.i, peopleDummy.matrix);
    });
    peopleMeshes.forEach((im) => { im.instanceMatrix.needsUpdate = true; });
  }
  const assemblyAnchor = new THREE.Object3D(); assemblyAnchor.position.set(ASSEMBLY.x, FLOOR_Y, ASSEMBLY.z); scene.add(assemblyAnchor);

  // hujan: kotak hujan mengikuti titik pandang kamera
  const RN = mobile ? 1400 : 2600, rp = new Float32Array(RN * 6), RSPAN = 55, RTOP = 60;
  const rs = (i, init) => { const x = (rnd() * 2 - 1) * RSPAN, y = init ? rnd() * RTOP : RTOP, z = (rnd() * 2 - 1) * RSPAN; rp.set([x, y, z, x + .3, y - 1.6, z + .3], i * 6); };
  for (let i = 0; i < RN; i++) rs(i, true);
  const rg = new THREE.BufferGeometry(); rg.setAttribute("position", new THREE.BufferAttribute(rp, 3));
  const rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xcfe3ff, transparent: true, opacity: .5 })); rain.frustumCulled = false; scene.add(rain);

  // bongkahan tanah & batu yang menggelinding saat longsor
  const CN = mobile ? 100 : 170, clodMesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(.4, 1), new THREE.MeshStandardMaterial({ color: 0x7a5538, map: groundDetailTexture, bumpMap: soilBumpTexture, bumpScale: .16, roughness: 1 }), CN); clodMesh.castShadow = true; clodMesh.receiveShadow = true; clodMesh.frustumCulled = false; scene.add(clodMesh);
  const cd = Array.from({ length: CN }, () => ({ on: false, x: 0, z: 0, vx: 0, vz: 0, r: .3, slow: 0, rot: 0 }));
  const hideM = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < CN; i++) clodMesh.setMatrixAt(i, hideM);
  function stepClods(dt, now, s, c, active) {
    const growth = sstep(0, .25, s);
    cd.forEach((d, i) => {
      if ((!d.on || d.slow > 1.4) && active && Math.random() < dt * 30 * growth) { const p = 1 + Math.random() * 9; d.on = true; d.x = slideXc(p) + (Math.random() - .5) * 13 * VOL.w; d.z = SL.ZS + p; d.vx = (Math.random() - .5) * 1.5; d.vz = .8 + Math.random() * 3; d.r = (.3 + Math.random() * .55) * 1.2; d.slow = 0; }
      if (s < .005) d.on = false;
      if (!d.on) { clodMesh.setMatrixAt(i, hideM); return; }
      const gx = H(d.x + .6, d.z, s, c) - H(d.x - .6, d.z, s, c), gz = H(d.x, d.z + .6, s, c) - H(d.x, d.z - .6, s, c);
      d.vx += -gx * 6 * dt; d.vz += -gz * 6 * dt; const f = 1 - 1.3 * dt; d.vx *= f; d.vz *= f;
      d.x += d.vx * dt; d.z += d.vz * dt;
      const sp = Math.hypot(d.vx, d.vz); d.slow = sp < .35 ? d.slow + dt : 0; d.rot += sp * dt * 2;
      const size = d.r * (.3 + .7 * growth);
      dm.position.set(d.x, H(d.x, d.z, s, c) + size * .75 + Math.abs(Math.sin(now / 90 + i)) * .35 * Math.min(sp, 1), d.z);
      dm.rotation.set(d.rot, d.rot * .7, 0); dm.scale.setScalar(size / .4); dm.updateMatrix(); clodMesh.setMatrixAt(i, dm.matrix);
    }); clodMesh.instanceMatrix.needsUpdate = true;
  }

  // debu longsor: awan debu mengepul di kepala longsoran dan mahkota
  const DN = mobile ? 160 : 280, dp = new Float32Array(DN * 3).fill(-999), dv = new Float32Array(DN * 3), dl = new Float32Array(DN);
  const dg = new THREE.BufferGeometry(); dg.setAttribute("position", new THREE.BufferAttribute(dp, 3));
  const dust = new THREE.Points(dg, new THREE.PointsMaterial({ map: glowTex, size: 9, color: 0xb9a589, transparent: true, opacity: .34, depthWrite: false })); dust.frustumCulled = false; scene.add(dust);
  function stepDust(dt, s, c, active) {
    const growth = sstep(0, .25, s), pf = slideFront(s);
    for (let i = 0; i < DN; i++) {
      if (dl[i] <= 0 && active && Math.random() < dt * 60 * growth) {
        const atFront = Math.random() < .65, z = atFront ? pf - Math.random() * 4 : SL.ZS + 1 + Math.random() * 8, p = z - SL.ZS, x = slideXc(p) + (Math.random() - .5) * (atFront ? 12 : 9) * VOL.w;
        dp.set([x, H(x, z, s, c) + .6 + Math.random() * 1.5, z], i * 3); dv.set([(Math.random() - .5) * 2, .7 + Math.random() * 1.6, (.4 + Math.random() * 1.8) * (atFront ? 1 : .4)], i * 3); dl[i] = 1.8 + Math.random() * 2;
      }
      if (dl[i] > 0) { dl[i] -= dt; for (let k = 0; k < 3; k++) dp[i * 3 + k] += dv[i * 3 + k] * dt; if (dl[i] <= 0) dp[i * 3 + 1] = -999; }
    }
    dg.attributes.position.needsUpdate = true;
  }

  /* ---------- DAMPAK LONGSOR: batu besar menggelinding ke permukiman, rumah tertimpa lalu hancur, puing beterbangan ---------- */
  const corridor = HOUSES.filter((h) => h.z < 32 && Math.abs(h.x - 1) < 22 * VOL.w && h.t !== "s").sort((a, b) => Math.abs(a.x - 1) - Math.abs(b.x - 1));
  const NR = 16, NT = 13, rocks = [];   // 16 batu, 13 di antaranya menimpa rumah (longsor lebih besar)
  const rockMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: 0x5f554b, map: groundDetailTexture, bumpMap: soilBumpTexture, bumpScale: .4, roughness: 1, flatShading: true }), NR); rockMesh.castShadow = true; rockMesh.receiveShadow = true; rockMesh.frustumCulled = false; scene.add(rockMesh);
  for (let i = 0; i < NR; i++) {
    const tg = i < NT ? corridor[i] : null, s0 = .14 + i * .02, dur = .3, p0 = 2 + vr() * 7, q0 = (vr() - .5) * 10 * VOL.w;
    const rk = { s0, dur, p0, q0, r: (1.3 + vr() * 1.1) * 1.2, tg, spin: vr() * 6, ax: .8 + vr() * .5, ay: .65 + vr() * .4, az: .8 + vr() * .5 };
    if (tg) { tg.ruinAt = s0 + dur; tg.tiltX = (vr() - .5) * .5; tg.tiltZ = (vr() - .5) * .6; rk.tx = tg.x + (vr() - .5) * 1.4; rk.tz = tg.z - tg.face * 1.2; }
    else { rk.tx = slideXc(30) + (vr() - .5) * 18 * VOL.w; rk.tz = SL.ZS + 36 + vr() * 5; }
    rocks.push(rk);
  }
  const ruined = corridor.slice(0, NT).filter((h) => h.ruinAt !== undefined);
  const NP = 14, rubbleMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(.7, .5, .6), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .95 }), ruined.length * NP); rubbleMesh.castShadow = true; rubbleMesh.frustumCulled = false; scene.add(rubbleMesh);
  const rubble = []; { const cols = [0xa8442c, 0xb4502f, 0xf1e6c8, 0xcdbf9a, 0x6b5a4c, 0x8a8a84], cc = new THREE.Color();
    ruined.forEach((h, hi) => { for (let m = 0; m < NP; m++) { const a = vr() * Math.PI * 2; rubble.push({ h, dx: Math.cos(a), dz: Math.sin(a), d: 1.5 + vr() * 5.5, up: 2 + vr() * 3.5, sz: .5 + vr() * 1.1, rot: vr() * 6 }); rubbleMesh.setColorAt(hi * NP + m, cc.setHex(cols[Math.floor(vr() * cols.length)])); } }); }
  const hideI = new THREE.Matrix4().makeScale(0, 0, 0);
  const impactDummy = new THREE.Object3D(), houseTint = new THREE.Color(); let lastImpactS = 0;
  const burstDust = (x, z, n) => { let c = 0; for (let i = 0; i < DN && c < n; i++) if (dl[i] <= 0) { dp.set([x + (Math.random() - .5) * 4, FLOOR_Y + .5 + Math.random() * 1.5, z + (Math.random() - .5) * 4], i * 3); dv.set([(Math.random() - .5) * 4, 1 + Math.random() * 2.2, (Math.random() - .5) * 4], i * 3); dl[i] = 1.6 + Math.random() * 1.6; c++; } };
  function stepImpact(s, c, now) {
    // batu: posisi ditentukan langsung oleh kemajuan longsor (bisa maju-mundur mengikuti s)
    rocks.forEach((rk, i) => {
      const u = cl((s - rk.s0) / rk.dur);
      if (u <= 0) { rockMesh.setMatrixAt(i, hideI); return; }
      const sx = slideXc(rk.p0) + rk.q0, sz = SL.ZS + rk.p0, mx = slideXc(25) + rk.q0 * .6, mz = SL.ZS + 25;
      let x, z; if (u < .45) { const f = Math.pow(u / .45, 1.6); x = sx + (mx - sx) * f; z = sz + (mz - sz) * f; } else { const f = 1 - Math.pow(1 - (u - .45) / .55, 2); x = mx + (rk.tx - mx) * f; z = mz + (rk.tz - mz) * f; }
      const ground = H(x, z, s, c), air = u < 1 ? Math.abs(Math.sin(u * 22 + rk.spin)) * (1 - u) * 1.6 : 0;
      impactDummy.position.set(x, ground + rk.r * (u < 1 ? .85 : .5) + air, z); impactDummy.rotation.set(u * 16 / rk.r + rk.spin, u * 9, u * 5); { const g = rk.r * (.8 + .2 * Math.min(1, u * 3)); impactDummy.scale.set(g * rk.ax, g * rk.ay, g * rk.az); } impactDummy.updateMatrix(); rockMesh.setMatrixAt(i, impactDummy.matrix);
    }); rockMesh.instanceMatrix.needsUpdate = true;
    // rumah yang tertimpa: ambruk (rata, miring, gelap) + puing berhamburan
    ruined.forEach((h) => {
      const k = sstep(0, .045, s - h.ruinAt);
      if (lastImpactS < h.ruinAt && s >= h.ruinAt) burstDust(h.x, h.z, 22);
      if (k === h.k) return; h.k = k;
      impactDummy.position.set(h.x, FLOOR_Y - .3 * k, h.z); impactDummy.rotation.set((h.tiltX || 0) * k, h.ry, (h.tiltZ || 0) * k);
      impactDummy.scale.set(h.s * (1 + .12 * k), h.s * (1 - .78 * k), h.s * (1 + .12 * k)); impactDummy.updateMatrix(); h.im.setMatrixAt(h.idx, impactDummy.matrix); h.im.setColorAt(h.idx, houseTint.setScalar(h.tone * (1 - .5 * k))); h.im.instanceMatrix.needsUpdate = true; h.im.instanceColor.needsUpdate = true;
    });
    lastImpactS = s;
    rubble.forEach((pc, idx) => {
      const q = sstep(0, .05, s - pc.h.ruinAt);
      if (q <= 0) { rubbleMesh.setMatrixAt(idx, hideI); return; }
      const e = 1 - Math.pow(1 - q, 2.2);
      impactDummy.position.set(pc.h.x + pc.dx * pc.d * e, FLOOR_Y + .3 + Math.sin(Math.PI * Math.min(1, q * 1.15)) * pc.up, pc.h.z + pc.dz * pc.d * e);
      impactDummy.rotation.set(pc.rot + e * 5, pc.rot * 2 + e * 3, 0); impactDummy.scale.setScalar(pc.sz * q); impactDummy.updateMatrix(); rubbleMesh.setMatrixAt(idx, impactDummy.matrix);
    }); rubbleMesh.instanceMatrix.needsUpdate = true; if (rubbleMesh.instanceColor) rubbleMesh.instanceColor.needsUpdate = true;
  }
  // kilau kecil di permukaan basah, intensitas mengikuti hujan dan kelembapan
  const GN = 120, gp = new Float32Array(GN * 3), glintData = Array.from({ length: GN }, () => ({ phase: Math.random() * Math.PI * 2, rate: .7 + Math.random() * 1.8 }));
  for (let i = 0; i < GN; i++) { const x = Math.random() * 70 - 35, z = Math.random() * 50 - 50; gp.set([x, base(x, z) + .12, z], i * 3); }
  const gg = new THREE.BufferGeometry(); gg.setAttribute("position", new THREE.BufferAttribute(gp, 3));
  const glints = new THREE.Points(gg, new THREE.PointsMaterial({ map: glowTex, size: 1.8, color: 0xd9f5ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true })); glints.frustumCulled = false; scene.add(glints);

  // label HTML
  const LBL = [[sRain, "Curah hujan", "#38bdf8", 8], [sSoil, "Kelembapan tanah", "#84cc16", 8], [sTilt, "Kemiringan", "#f59e0b", 8], [sVibration, "Getaran", "#a78bfa", 8], [siren, "Sirine EWS", "#ef4444", 13.5], [assemblyAnchor, "Titik kumpul", "#22c55e", 10]];
  const L = LBL.map(([o, t, color, y]) => { const d = document.createElement("div"); d.className = "lg-lbl"; d.textContent = t; d.style.setProperty("--dot", color); stage.appendChild(d); return { o, d, y, point: new THREE.Vector3(), w: 0, h: 0 }; });

  // kamera: posisi & titik pandang per tahap (7 tahap)
  const K = [
    [[30, 58, 118], [-10, 20, -52]],   // 1 gambaran lebar: massif + desa + pantai kiri + permukiman kanan (digeser ke kanan supaya tidak tertutup kartu)
    [[-42, 48, 100], [-6, 22, -44]],   // 2 hujan turun
    [[24, 26, 30], [-3, 26, -15]],     // 3 tanah jenuh
    [[34, 28, 14], [-3, 27, -12]],     // 4 retakan / awal longsor
    [[-28, 30, 10], [-3, 26, -12]],    // 5 ambang kritis, longsor mulai
    [[-12, 30, 62], [2, 9, 18]],       // 6 longsor meluncur ke arah desa: permukiman di bawah, kaki longsoran di atasnya
    [[8, 46, 96], [-6, 16, -18]],      // 7 pasca longsor, gambaran lebar
  ];
  const STAGE_FX = [[0, 0], [0, 0], [0, .5], [.1, 1], [.3, 0], [.75, 0], [1, 0]];    // [kemajuan longsor, retakan] tiap tahap
  const sm = (f) => f * f * (3 - 2 * f);
  const camCurve = new THREE.CatmullRomCurve3(K.map((k) => new THREE.Vector3(...k[0])), false, "centripetal");
  const lookCurve = new THREE.CatmullRomCurve3(K.map((k) => new THREE.Vector3(...k[1])), false, "centripetal");
  const vP = new THREE.Vector3(), vL = new THREE.Vector3();
  const easeOut = (x) => 1 - Math.pow(1 - x, 3);

  /* ================= LOOP ================= */
  let tT = 0, T = 0, sA = 0, keyS = -1, keyC = -1, keyWet = -1, keyFlow = -1, last = performance.now();
  let lastPaint = 0, raf = 0, introStart = -1, running = false, destroyed = false, frames = 0, emaDt = 1 / 60, W = 1, HH = 1, rootTop = 0, rootSpan = 1, readyFired = false;
  const col = new THREE.Color(), MUD = new THREE.Color(0x86552f), WETMUD = new THREE.Color(0x4f3829), EDGE_TINT = new THREE.Color(0x78815e);
  const levelColor = LV.map(({ color }) => new THREE.Color(color));
  let lastLevel = -2, lastStage = -1, lastTime = "", lastReadings = "", lastAlarm = null, lastProgress = -1;
  let lastMode = "", userScrolled = false, armed = false, apiStage = 0, focusSettled = false, apiFailed = false, focusTimer;
  const measure = () => { const r = root.getBoundingClientRect(); rootTop = r.top + scrollY; rootSpan = Math.max(1, r.height - stage.clientHeight); };
  const onScroll = () => { tT = cl((scrollY - rootTop) / rootSpan); };
  // Area gunung = layar dikurangi panel. Kamera digeser (view offset) supaya gunung berada di tengah area yang terlihat,
  // dan posisi panel disimpan sekali (bukan dibaca tiap frame) untuk menyembunyikan label yang tertutup.
  const cardRects = [];
  let viewX = 0, viewY = 0, viewTX = 0, viewTY = 0, viewInit = false;
  const navH = () => parseFloat(getComputedStyle(root).getPropertyValue("--nav-h")) || 68;
  const layoutView = () => {
    cardRects.length = 0;
    const sb = stage.getBoundingClientRect();
    let top = navH(), left = 0, bottom = HH;
    if (panel && panel.offsetParent !== null) {
      const r = panel.getBoundingClientRect();
      const rect = { x0: r.left - sb.left - 6, x1: r.right - sb.left + 6, y0: r.top - sb.top - 6, y1: r.bottom - sb.top + 6 };
      cardRects.push(rect);
      if (W > 820) left = Math.max(0, rect.x1); else bottom = Math.min(HH, rect.y0);
    }
    viewTX = cl((left + W) / 2 - W / 2, 0, W * .24);
    viewTY = cl(HH / 2 - (top + bottom) / 2, -HH * .1, HH * .3);
    if (!viewInit) { viewX = viewTX; viewY = viewTY; viewInit = true; }
  };
  const applyView = () => { if (Math.abs(viewX) < .5 && Math.abs(viewY) < .5) cam.clearViewOffset(); else cam.setViewOffset(W, HH, -viewX, viewY, W, HH); };
  const resize = () => { W = stage.clientWidth || innerWidth; HH = stage.clientHeight || innerHeight; R.setPixelRatio(pr); R.setSize(W, HH, false); cam.aspect = W / HH; cam.updateProjectionMatrix(); measure(); onScroll(); layoutView(); applyView(); };
  const ro = new ResizeObserver(resize); ro.observe(root);
  const pro = panel ? new ResizeObserver(layoutView) : null; pro?.observe(panel);
  addEventListener("resize", resize); addEventListener("load", measure); resize();
  // Render hanya saat section terlihat, supaya bagian lain halaman tetap ringan.
  const vis = new IntersectionObserver(([e]) => { if (e.isIntersecting || !readyFired) start(); else stop(); }, { rootMargin: "200px 0px" }); vis.observe(root);
  function adapt(dt) {
    emaDt += (dt - emaDt) * .05; frames++;
    if (frames > 90 && frames % 60 === 0 && emaDt > 1 / 38 && pr > 1) { pr = Math.max(1, pr - .25); R.setPixelRatio(pr); R.setSize(W, HH, false); }
  }

  function paint(s, c, wet, now) { paintTerrain(s, c, now / 1000, wet); paintTrees(s, c, now / 1000); }

  const nf = [0, 1, 2].map((d) => new Intl.NumberFormat("id-ID", { maximumFractionDigits: d, minimumFractionDigits: d }));
  const eff = { rain: 0, moist: 0, tilt: 0, vib: 0 };
  let effInit = false, cA = 0, lastFov = 0, lastWetKey = -1, flash = 0, nextFlash = 0;

  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, .05); last = now;
    onScroll();
    // Kamera mengikuti posisi gulir dengan peredaman lembut (bukan langsung lompat).
    T += (tT - T) * (RM ? 1 : 1 - Math.exp(-dt * 4.2));
    adapt(dt);
    const si = Math.min(N - 1, Math.floor(tT * N));

    // Sumber HUD: data API sampai pengunjung mulai menggulir; setelahnya level + nilai mengikuti tahap simulasi.
    const api = monitoring?.sensors;
    const apiHold = !userScrolled && (!focusSettled || si === apiStage);
    let src = null, lvKey = null, modeText, timeText = "";
    if (apiHold) {
      if (monitoring) {
        src = { rain: api.rainfallMmPerH, moist: api.soilMoisturePct, tilt: api.tiltDeg, vib: api.vibration };
        lvKey = monitoring.status.landslide.level;
        timeText = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit" }).format(new Date(monitoring.timestamp));
        modeText = `${monitoring.mode === "demo" ? "Cuaca real time" : "Data alat"} · ${monitoring.stale ? "terlambat" : timeText}`;
      } else modeText = apiFailed ? "Data tidak tersedia" : "Menghubungkan data…";
    } else {
      src = S[si].sim; lvKey = S[si].lv; modeText = "Simulasi edukasi"; timeText = "SIMULASI";
    }
    const lv = lvKey ? levelIndex(lvKey) : -1;
    const tgt = src || { rain: 0, moist: 0, tilt: 0, vib: 0 };
    if (!effInit && src) { Object.assign(eff, tgt); effInit = true; }
    else { const k = 1 - Math.exp(-dt * 4); eff.rain += (tgt.rain - eff.rain) * k; eff.moist += (tgt.moist - eff.moist) * k; eff.tilt += (tgt.tilt - eff.tilt) * k; eff.vib += (tgt.vib - eff.vib) * k; }

    // Target longsor: dari API (SIAGA = longsor mulai bergerak, BAHAYA = longsor penuh) atau dari tahap yang sedang dilihat.
    let sT = 0, cT = 0;
    if (apiHold) sT = lv === 3 ? 1 : lv === 2 ? .5 : 0; else [sT, cT] = STAGE_FX[si];
    sA += Math.sign(sT - sA) * Math.min(Math.abs(sT - sA), dt * (sT > sA ? .11 : .45));
    cA += Math.sign(cT - cA) * Math.min(Math.abs(cT - cA), dt * .5);
    const s = sA, c = cA;

    const wet = cl(eff.moist / 100), rk = cl(eff.rain / 45), cv = cl(rk * 1.25);
    const alarm = lv === 3, sirenLvl = lv >= 3 ? 2 : lv === 2 ? 1 : 0;
    const flowing = s > .015 && s < .985;

    const nextKeyS = Math.round(s * 1000), nextKeyC = Math.round(c * 100), nextKeyWet = s > .005 || c > .005 ? Math.round(wet * 20) : 0, nextKeyFlow = flowing ? Math.floor(now / 50) : 0;
    if ((nextKeyS !== keyS || nextKeyC !== keyC || nextKeyWet !== keyWet || nextKeyFlow !== keyFlow) && now - lastPaint >= (mobile ? 60 : 40)) {
      lastPaint = now; keyS = nextKeyS; keyC = nextKeyC; keyWet = nextKeyWet; keyFlow = nextKeyFlow;
      paint(s, c, wet, now);
    }
    stepClods(dt, now, s, c, flowing); stepDust(dt, s, c, flowing); stepImpact(s, c, now); stepEvac(dt, now, sirenLvl);
    terrainMat.color.setScalar(1 - .22 * wet); terrainMat.roughness = .94 - .28 * wet;

    // sensor: yang di jalur longsor ikut hanyut
    placeCarried(sSoil, S_SOIL[0], S_SOIL[1], s, c, now / 1000, 1.1); placeCarried(sTilt, S_TILT[0], S_TILT[1], s, c, now / 1000, 1.4);
    if (lv !== lastLevel || modeText !== lastMode) {
      const lc = lv < 0 ? new THREE.Color(0x64748b) : levelColor[lv];
      [sRain, sSoil, sVibration, sTilt].forEach((p) => p.userData.head.material.color.copy(lc).multiplyScalar(.7).addScalar(.1));
      const name = lv < 0 ? (apiFailed ? "TIDAK ADA DATA" : "MEMUAT") : LV[lv].label;
      setText(ui.lvl, name); setText(ui.status, name);
      setText(ui.ewsText, `STATUS: ${name}`);
      setText(ui.mode, modeText);
      const lk = lv < 0 ? "none" : LV[lv].key;
      if (ui.ews) ui.ews.dataset.lv = lk; root.dataset.lv = lk; root.style.setProperty("--lvl", lv < 0 ? "#64748b" : LV[lv].color);
      lastLevel = lv; lastMode = modeText;
    }

    // sirine hidup: SIAGA = lampu jingga berdenyut pelan, BAHAYA = merah berkedip cepat + gelombang suara
    const blink = sirenLvl > 0 && Math.sin((now / 1000) * (sirenLvl === 2 ? 5 : 1.6) * Math.PI * 2) > 0;
    const sc = sirenLvl === 2 ? 0xff2a2a : 0xff8a1f;
    lamp.material.emissive.setHex(sc); lamp.material.emissiveIntensity = sirenLvl ? (blink ? 2.6 : .5) : 0;
    sLight.color.setHex(sc); sLight.intensity = sirenLvl && blink ? (sirenLvl === 2 ? 4 : 2) : 0;
    halo.material.color.setHex(sc); halo.material.opacity = sirenLvl ? (blink ? .95 : .3) : 0; halo.scale.setScalar(sirenLvl === 2 ? 20 : 14);
    horns.rotation.y += dt * (sirenLvl === 2 ? 4 : sirenLvl ? 1.4 : 0);
    rings.forEach((r, i) => { const f = sirenLvl ? ((now / (sirenLvl === 2 ? 900 : 1800)) + i / 3) % 1 : 0; r.scale.setScalar(1 + f * (sirenLvl === 2 ? 22 : 14)); r.material.color.setHex(sc); r.material.opacity = sirenLvl ? .55 * (1 - f) * (sirenLvl === 2 ? 1 : .6) : 0; });

    // hujan & suasana (langit, kabut, cahaya)
    rg.setDrawRange(0, Math.floor(RN * rk) * 2);
    for (let i = 0; i < RN * rk; i++) { rp[i * 6 + 1] -= 55 * dt; rp[i * 6 + 4] -= 55 * dt; if (rp[i * 6 + 4] < 0) rs(i, false); }
    rg.attributes.position.needsUpdate = true;
    skyU.top.value.copy(SKY.top[0]).lerp(SKY.top[1], cv); skyU.mid.value.copy(SKY.mid[0]).lerp(SKY.mid[1], cv); skyU.hor.value.copy(SKY.hor[0]).lerp(SKY.hor[1], cv);
    skyU.sunAmt.value = 1 - cv * .92; scene.fog.color.copy(skyU.hor.value);
    outskirts.update(now, cv);
    if (lv === 3 && now > nextFlash) { flash = 1; nextFlash = now + 3000 + Math.random() * 5000; } flash *= Math.exp(-dt * 8);
    scene.fog.near = 90 - 45 * cv; scene.fog.far = 640 - 340 * cv;
    hemi.intensity = .85 - .3 * cv + flash * 1.4; sun.intensity = 1.25 - .75 * cv; fillLight.intensity = .6 - .2 * cv + flash * .8;
    glints.material.opacity = cl((wet - .18) * .8) * (.12 + rk * .18);
    for (let i = 0; i < GN; i++) { const phase = glintData[i].phase + now / 1000 * glintData[i].rate; gp[i * 3 + 1] = base(gp[i * 3], gp[i * 3 + 2]) + .13 + Math.sin(phase) * .035; }
    gg.attributes.position.needsUpdate = true;

    // kamera: posisi keyframe, dolly-in saat masuk, menjauh otomatis di layar sempit, bergetar saat longsor
    const tc = cl(T);
    camCurve.getPoint(tc, vP); lookCurve.getPoint(tc, vL);
    const ie = introStart < 0 ? 0 : easeOut(cl((now - introStart) / 2600)), asp = W / HH;
    const pull = asp < 1.1 ? Math.min(1.9, 1 + (1.1 / asp - 1) * .45) : 1, kz = pull * (1 + (1 - ie) * .35);
    const dr = RM ? 0 : Math.sin(now / 4000) * 1.5, shk = RM ? 0 : (flowing ? .35 : 0) * Math.sin(Math.PI * Math.min(1, s));
    cam.position.set(vL.x + (vP.x - vL.x) * kz + dr + (Math.random() - .5) * shk, vL.y + (vP.y - vL.y) * kz + (1 - ie) * 10 + (Math.random() - .5) * shk, vL.z + (vP.z - vL.z) * kz);
    const fov = asp < 1 ? Math.min(64, 50 + (1 / asp - 1) * 9) : 50; if (fov !== lastFov) { cam.fov = fov; cam.updateProjectionMatrix(); lastFov = fov; }
    if (Math.abs(viewTX - viewX) > .3 || Math.abs(viewTY - viewY) > .3) { const kv = RM ? 1 : 1 - Math.exp(-dt * 5); viewX += (viewTX - viewX) * kv; viewY += (viewTY - viewY) * kv; applyView(); }
    cam.lookAt(vL);
    rain.position.set(vL.x, 0, vL.z);

    // langit mengikuti kamera; awan bergeser pelan
    dome.position.copy(cam.position); skyRig.position.set(cam.position.x, 0, cam.position.z);
    tintClouds(cv);
    clouds.forEach((k) => {
      k.az += k.sp * dt * (RM ? 0 : 1); if (k.az > AZ_MAX) k.az = -AZ_MAX;
      const ce = Math.cos(k.el);
      k.g.position.set(cam.position.x + Math.sin(k.az) * ce * k.dist, cam.position.y + Math.sin(k.el) * k.dist, cam.position.z - Math.cos(k.az) * ce * k.dist);
      k.g.rotation.y = -k.az;
    });
    R.render(scene, cam);
    if (!readyFired && frames >= 3 && terrainSettled) { readyFired = true; onReady(); }

    // label sensor: tidak boleh bertumpuk, dan disembunyikan bila tertutup kartu/panel
    const pts = L.map((it) => {
      const v = it.o.getWorldPosition(it.point); v.y += it.y; v.project(cam);
      if (!it.w) { it.w = it.d.offsetWidth; it.h = it.d.offsetHeight; }
      return { it, x: (v.x * .5 + .5) * W, y: (-v.y * .5 + .5) * HH, vis: v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1 };
    }).sort((a, b) => b.y - a.y);
    const placed = [], hit = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
    pts.forEach((p) => {
      const { it } = p; let show = p.vis, y = p.y, tries = 0, r;
      const mk = () => ({ x0: p.x - it.w / 2, x1: p.x + it.w / 2, y0: y - it.h, y1: y });
      while (show && (r = mk()) && placed.some((q) => hit(r, q)) && tries < 6) { y -= it.h + 5; tries++; }
      r = mk();
      if (show && (tries >= 6 || cardRects.some((q) => hit(r, q)))) show = false;
      if (show) placed.push(r);
      const op = show ? "1" : "0", tf = `translate(${p.x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`;
      if (it.op !== op) { it.d.style.opacity = op; it.op = op; }
      if (it.tf !== tf) { it.d.style.transform = tf; it.tf = tf; }
    });

    // HUD: angka sensor
    const hasData = !!src;
    const readingsKey = hasData ? [nf[1].format(eff.rain), nf[0].format(eff.moist), nf[1].format(eff.tilt), nf[2].format(eff.vib), timeText].join("|") : "no-data|" + timeText;
    if (readingsKey !== lastReadings) {
      ui.rain.textContent = hasData ? nf[1].format(eff.rain) : "—"; ui.moisture.textContent = hasData ? nf[0].format(eff.moist) : "—";
      ui.tilt.textContent = hasData ? nf[1].format(eff.tilt) : "—"; ui.vibration.textContent = hasData ? nf[2].format(eff.vib) : "—";
      setText(ui.time, timeText); lastReadings = readingsKey;
      root.style.setProperty("--g-rain", cl(eff.rain / 50)); root.style.setProperty("--g-moist", cl(eff.moist / 100)); root.style.setProperty("--g-tilt", cl(eff.tilt / 10)); root.style.setProperty("--g-vib", cl(eff.vib / 1));
    }
    if (alarm !== lastAlarm) { ui.ews?.classList.toggle("on", alarm); root.classList.toggle("lg-alarm", alarm); lastAlarm = alarm; }
    if (si !== lastStage) {
      setText(ui.tourLabel, S[si].st); setText(ui.tourDescription, S[si].d);
      lastStage = si; onStage(si);
    }
    if (Math.abs(tT - lastProgress) >= .001) { ui.bar.style.transform = `scaleX(${tT})`; lastProgress = tT; }
  }

  // Pengunjung mulai menggulir = HUD berpindah dari data API ke level tahap simulasi.
  const markUser = () => { if (armed) userScrolled = true; };
  const onKey = (e) => { if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "].includes(e.key)) markUser(); };
  const onClick = (e) => { if (e.target.closest?.("button,a")) markUser(); };
  addEventListener("wheel", markUser, { passive: true }); addEventListener("touchmove", markUser, { passive: true }); addEventListener("keydown", onKey); root.addEventListener("click", onClick);

  function start() { if (running || destroyed) return; running = true; last = performance.now(); raf = requestAnimationFrame(frame); }
  function stop() { running = false; cancelAnimationFrame(raf); }
  function begin() { introStart = performance.now() - (RM ? 3000 : 0); armed = true; setTimeout(layoutView, 900); }
  function relayout() { layoutView(); }
  function update(reading, stale = false) {
    monitoring = reading ? { ...reading, stale } : null;
    apiFailed = !reading && !!stale;
    lastLevel = -2;
    lastReadings = "";
  }
  function focusStatus(status) {
    const stageByStatus = { normal: 0, waspada: 1, siaga: 3, bahaya: 5 };   // SIAGA = longsor mulai bergerak, BAHAYA = longsor penuh
    const index = stageByStatus[status] ?? 0;
    apiStage = index; focusSettled = false;
    clearTimeout(focusTimer); focusTimer = setTimeout(() => { focusSettled = true; }, 2800);
    if (steps[index]) scrollToEl(steps[index]);
  }
  function destroy() {
    destroyed = true; stop(); clearTimeout(focusTimer);
    removeEventListener("resize", resize); removeEventListener("load", measure);
    removeEventListener("wheel", markUser); removeEventListener("touchmove", markUser); removeEventListener("keydown", onKey); root.removeEventListener("click", onClick);
    ro.disconnect(); pro?.disconnect(); vis.disconnect();
    scene.traverse((o) => {
      o.geometry?.dispose?.();
      const m = o.material;
      (Array.isArray(m) ? m : m ? [m] : []).forEach((mm) => { ["map", "bumpMap"].forEach((k) => mm[k]?.dispose?.()); mm.dispose(); });
    });
    L.forEach(({ d }) => d.remove());
    R.dispose(); R.forceContextLoss?.();
  }

  start();
  return { begin, destroy, update, focusStatus, relayout };
}
