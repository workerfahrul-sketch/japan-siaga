import * as THREE from "three";
import { fbm } from "./terrain.js";

/**
 * Permukiman di luar desa utama, supaya sisi kanan, kiri, dan belakang gunung tidak kosong:
 *  - KANAN (timur): jalan lanjutan + 4 jalan utara-selatan, rumah, sawah, pohon.
 *  - KIRI (barat): pantai pesisir (pasir, laut beranimasi, buih, perahu cadik), deretan rumah dan kelapa di sepanjang jalan pantai.
 *  - BELAKANG gunung: 4 jalan barat-timur + dusun-dusun sampai kaki pegunungan jauh.
 * Semua rumah memakai model yang sama dengan desa utama (InstancedMesh, tanpa bayangan supaya ringan).
 * Ini dekorasi: tidak ikut longsor dan bukan bagian dari data pantauan.
 */
export function buildOutskirts(ctx) {
  const { scene, FLOOR_Y, mobile, R, HTYPE, buildHouse, vcMatI, treeMat, broadGeo, makePalm, box, mergeBufferGeometries, roadA, roadB, roadC } = ctx;
  let seedA = 91357; const rr = () => (seedA = (seedA * 16807) % 2147483647) / 2147483647;
  const cl = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

  // ---- batas dunia dekorasi dan garis pantai ----
  const X0 = -250, X1 = 390, Z0 = -400, Z1 = 72;
  const coastX = (z) => -152 + 13 * Math.sin(z * .026 + .8) + 5 * Math.sin(z * .083 + 2);
  const inTerrain = (x, z) => Math.abs(x) < 82 && z > -134 && z < 30;       // jejak mesh gunung
  const inVillage = (x, z) => Math.abs(x) < 104 && z > -36 && z < 67;       // desa utama (tekstur sendiri)
  const isLand = (x, z, m = 0) => x > coastX(z) + m && x > X0 && x < X1 - 6 && z > Z0 + 6 && z < Z1 - 3;

  // ---- jalan ----
  const roads = [];
  const addRoad = (w, samples, valid = () => true) => {
    let run = [];
    const flush = () => { if (run.length > 1) { const xs = run.map((p) => p[0]), zs = run.map((p) => p[1]); roads.push({ w, pts: run, x0: Math.min(...xs) - w, x1: Math.max(...xs) + w, z0: Math.min(...zs) - w, z1: Math.max(...zs) + w }); } run = []; };
    samples.forEach(([x, z]) => { if (valid(x, z)) run.push([x, z]); else flush(); });
    flush();
  };
  const ns = (xOf, w, valid) => { const s = []; for (let z = 66; z >= Z0 + 10; z -= 8) s.push([xOf(z), z]); addRoad(w, s, valid); };
  const ew = (zOf, w, valid) => { const s = []; for (let x = X0; x <= X1 - 8; x += 8) s.push([x, zOf(x)]); addRoad(w, s, valid); };

  ns((z) => coastX(z) + 19, 4.2);                                                              // jalan pantai
  ns((z) => coastX(z) + 44, 3.4, (x) => x < -112);                                              // jalan kedua, sedikit ke daratan
  [[128, 4, .035, 0], [190, 5, .03, 1], [254, 5, .04, 2], [318, 4, .032, .5]].forEach(([x0, a, f, p]) => ns((z) => x0 + a * Math.sin(z * f + p), 3.8, (x, z) => !inVillage(x, z)));
  [-62, 62].forEach((x0, i) => ns((z) => x0 + 3 * Math.sin(z * .03 + i), 3.4, (x, z) => z < -138));  // penghubung di belakang gunung
  [roadC, roadA, roadB].forEach((rf) => ew(rf, 3.8, (x, z) => Math.abs(x) >= 94 && isLand(x, z, 17)));       // lanjutan jalan desa ke barat dan timur
  [[-165, 0], [-232, 1], [-300, 2], [-362, 3]].forEach(([z0, p]) => ew((x) => z0 + 4 * Math.sin(x * .04 + p), 4, (x, z) => isLand(x, z, 17) && !inTerrain(x, z)));

  const roadDist = (x, z) => {                    // jarak ke tepi jalan terdekat
    let best = 1e9;
    for (const r of roads) {
      if (x < r.x0 - 8 || x > r.x1 + 8 || z < r.z0 - 8 || z > r.z1 + 8) continue;
      for (let i = 1; i < r.pts.length; i++) {
        const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
        const t = cl(((x - ax) * dx + (z - az) * dz) / L2), d = Math.hypot(x - (ax + dx * t), z - (az + dz * t)) - r.w / 2;
        if (d < best) best = d;
      }
    }
    return best;
  };

  // ---- rumah ----
  const pickType = () => { const r = rr(); return r < .24 ? "a" : r < .46 ? "b" : r < .64 ? "c" : r < .78 ? "d" : r < .88 ? "e" : "f"; };
  const HOUSES = [], hhash = new Map(), HC = 6;
  const hkey = (cx, cz) => cx * 4096 + cz;
  const nearHouse = (x, z, r) => {
    const cx = Math.floor(x / HC), cz = Math.floor(z / HC), n = Math.ceil(r / HC);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) { const l = hhash.get(hkey(cx + i, cz + j)); if (l && l.some((h) => Math.hypot(h.x - x, h.z - z) < r)) return true; }
    return false;
  };
  const density = (x, z) => cl(1 - Math.hypot(x, z - 30) / 560, .42, .95) * (mobile ? .8 : 1);
  roads.forEach((road) => {
    let carry = 0;
    for (let i = 1; i < road.pts.length; i++) {
      const [ax, az] = road.pts[i - 1], [bx, bz] = road.pts[i], len = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / len, tz = (bz - az) / len, nx = -tz, nz = tx;
      let d = carry;
      while (d < len) {
        const px = ax + tx * d, pz = az + tz * d;
        [-1, 1].forEach((side) => {
          const off = road.w / 2 + 3.7 + rr() * 1.3, x = px + nx * side * off + (rr() - .5) * .8, z = pz + nz * side * off + (rr() - .5) * .8;
          if (rr() > density(x, z) || !isLand(x, z, 13) || inVillage(x, z) || inTerrain(x, z) || roadDist(x, z) < 2.6 || nearHouse(x, z, 5.4)) return;
          const h = { x, z, ry: Math.atan2(-side * nx, -side * nz) + (rr() - .5) * .1, t: pickType(), s: 1 + rr() * .22, rx: px, rz: pz, tone: .86 + rr() * .2, hue: rr() };
          HOUSES.push(h); const k = hkey(Math.floor(x / HC), Math.floor(z / HC)); (hhash.get(k) || hhash.set(k, []).get(k)).push(h);
        });
        d += 6.3 + rr() * .9;
      }
      carry = d - len;
    }
  });

  // ---- sawah (di ruang kosong yang tersisa) ----
  const FIELDS = [], fgrid = new Map(), FC = 12;
  const addField = (f) => { for (let i = Math.floor(f.x0 / FC); i <= Math.floor(f.x1 / FC); i++) for (let j = Math.floor(f.z0 / FC); j <= Math.floor(f.z1 / FC); j++) { const k = hkey(i, j); (fgrid.get(k) || fgrid.set(k, []).get(k)).push(f); } FIELDS.push(f); };
  const inField = (x, z, m = 0) => (fgrid.get(hkey(Math.floor(x / FC), Math.floor(z / FC))) || []).some((f) => x > f.x0 - m && x < f.x1 + m && z > f.z0 - m && z < f.z1 + m);
  for (let z = Z0 + 14; z < Z1 - 8; ) {
    const d = 5 + rr() * 1.8;
    for (let x = X0 + 6; x < X1 - 12; ) {
      const w = 8 + rr() * 4;
      if (fbm(x * .012 + 3, z * .012) > .34 && rr() < .85) {
        const xm = x + w / 2, zm = z + d / 2, pts = [[x, z], [x + w, z], [x, z + d], [x + w, z + d], [xm, zm], [xm, z], [xm, z + d], [x, zm], [x + w, zm]];
        if (pts.every(([px, pz]) => isLand(px, pz, 12) && !inVillage(px, pz) && !inTerrain(px, pz) && roadDist(px, pz) > 1.4 && !nearHouse(px, pz, 3.2))) addField({ x0: x, x1: x + w, z0: z, z1: z + d, k: Math.floor(rr() * 5) });
      }
      x += w + .55;
    }
    z += d + .55;
  }

  // ---- tekstur tanah luar (jalan, pasir, sawah, halaman) ----
  const PW = mobile ? 1792 : 2560, kx = PW / (X1 - X0), PH = Math.ceil((Z1 - Z0) * kx), kz = kx;
  const PX = (x) => (x - X0) * kx, PY = (z) => (z - Z0) * kz;
  const gc = document.createElement("canvas"); gc.width = PW; gc.height = PH; const g = gc.getContext("2d");
  g.fillStyle = "#71903f"; g.fillRect(0, 0, PW, PH);
  { const pal = ["#5d7d34", "#86a04c", "#a0ae5c", "#6a8638", "#7b9645"];
    for (let i = 0; i < (mobile ? 9000 : 16000); i++) { g.fillStyle = pal[i % pal.length]; g.globalAlpha = .1 + rr() * .22; g.beginPath(); g.ellipse(rr() * PW, rr() * PH, 3 + rr() * 14, 2 + rr() * 8, rr() * 3, 0, Math.PI * 2); g.fill(); }
    g.globalAlpha = 1; }
  const stroke = (pts, wUnits, color) => { g.strokeStyle = color; g.lineWidth = wUnits * kx; g.lineCap = "round"; g.lineJoin = "round"; g.beginPath(); pts.forEach(([x, z], i) => (i ? g.lineTo(PX(x), PY(z)) : g.moveTo(PX(x), PY(z)))); g.stroke(); };
  // pantai: pasir basah dan kering mengikuti garis pantai (laut digambar sebagai mesh terpisah di atasnya)
  { const cs = []; for (let z = Z1 + 20; z >= Z0 - 20; z -= 6) cs.push(z);
    stroke(cs.map((z) => [coastX(z) + 5, z]), 11, "#cdbf8c"); stroke(cs.map((z) => [coastX(z) + 4.5, z]), 8, "#dccd9a"); stroke(cs.map((z) => [coastX(z) + 1, z]), 5, "#b3a373");
    g.fillStyle = "rgba(120,100,60,.28)"; for (let i = 0; i < 5200; i++) { const z = Z0 + rr() * (Z1 - Z0); g.fillRect(PX(coastX(z) + rr() * 10), PY(z), 2, 2); } }
  const PADDY = [["#7fa64b", "#6a9139"], ["#5c8f3a", "#4c7f31"], ["#c4aa55", "#ad9444"], ["#a8935f", "#917d4d"], ["#6f8a6b", "#5f7a5c"]];
  FIELDS.forEach((f) => {
    const [c1, c2] = PADDY[f.k], x = PX(f.x0), y = PY(f.z0), w = (f.x1 - f.x0) * kx, h = (f.z1 - f.z0) * kz;
    g.fillStyle = c1; g.fillRect(x, y, w, h); g.strokeStyle = c2; g.lineWidth = 1.1; g.globalAlpha = .55;
    for (let ry = y + 3; ry < y + h; ry += 5) { g.beginPath(); g.moveTo(x, ry); g.lineTo(x + w, ry); g.stroke(); }
    g.globalAlpha = 1; g.strokeStyle = "#c9b98a"; g.lineWidth = .4 * kx; g.strokeRect(x, y, w, h);
  });
  g.shadowColor = "#a4ad6a"; g.shadowBlur = 12;
  HOUSES.forEach((h) => { const T = HTYPE[h.t]; g.fillStyle = "#a4ad6a"; g.fillRect(PX(h.x - T.w * h.s / 2 - 1.4), PY(h.z - T.d * h.s / 2 - 1.2), (T.w * h.s + 2.8) * kx, (T.d * h.s + 2.8) * kz); });
  g.shadowBlur = 0;
  HOUSES.forEach((h) => stroke([[h.x + Math.sin(h.ry) * (HTYPE[h.t].d * h.s / 2 + .5), h.z + Math.cos(h.ry) * (HTYPE[h.t].d * h.s / 2 + .5)], [h.rx, h.rz]], 1.1, "#b3a47e"));
  roads.forEach((r) => { stroke(r.pts, r.w + 1.2, "#b7ae96"); stroke(r.pts, r.w, "#8d8c85"); });
  for (let i = 0; i < 4200; i++) { const r = roads[Math.floor(rr() * roads.length)], p = r.pts[Math.floor(rr() * r.pts.length)]; g.fillStyle = rr() < .5 ? "rgba(70,70,66,.25)" : "rgba(190,186,170,.25)"; g.fillRect(PX(p[0] + (rr() - .5) * r.w), PY(p[1] + (rr() - .5) * r.w), 2, 2); }
  // sisi yang tidak boleh menutupi mesh gunung dihapus; tepi dunia dipudarkan ke lantai rumput
  g.globalCompositeOperation = "destination-out";
  g.fillStyle = "#000"; g.fillRect(PX(-82), PY(-134), 164 * kx, 164 * kz);
  const fade = (x0, y0, x1, y1) => { const gr = g.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, "rgba(0,0,0,1)"); gr.addColorStop(1, "rgba(0,0,0,0)"); return gr; };
  g.fillStyle = fade(PW, 0, PW - 36 * kx, 0); g.fillRect(PW - 36 * kx, 0, 36 * kx, PH);
  g.fillStyle = fade(0, 0, 0, 40 * kz); g.fillRect(0, 0, PW, 40 * kz);
  g.fillStyle = fade(0, PH, 0, PH - 8 * kz); g.fillRect(0, PH - 8 * kz, PW, 8 * kz);
  g.globalCompositeOperation = "source-over";
  const groundTex = new THREE.CanvasTexture(gc); groundTex.encoding = THREE.sRGBEncoding; groundTex.anisotropy = Math.min(8, R.capabilities.getMaxAnisotropy());
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0, Z1 - Z0).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -1.5 }));
  ground.position.set((X0 + X1) / 2, FLOOR_Y + .012, (Z0 + Z1) / 2); ground.receiveShadow = false; scene.add(ground);

  // ---- rumah (instanced) ----
  const dm = new THREE.Object3D(), tc = new THREE.Color();
  Object.keys(HTYPE).forEach((k) => {
    const list = HOUSES.filter((h) => h.t === k); if (!list.length) return;
    const im = new THREE.InstancedMesh(buildHouse(HTYPE[k]), vcMatI, list.length); im.frustumCulled = false;
    list.forEach((h, i) => { dm.position.set(h.x, FLOOR_Y, h.z); dm.rotation.set(0, h.ry, 0); dm.scale.setScalar(h.s); dm.updateMatrix(); im.setMatrixAt(i, dm.matrix); im.setColorAt(i, tc.setRGB(h.tone * (1 + (h.hue - .5) * .1), h.tone, h.tone * (1 - (h.hue - .5) * .1))); });
    scene.add(im);
  });

  // ---- pohon: kelapa di pantai, pohon rindang dan kelapa di sekitar permukiman ----
  const palms = [], leafy = [];
  for (let z = Z1 + 4; z > Z0 + 8; z -= 4 + rr() * 5) { const x = coastX(z) + 6.5 + rr() * 5; if (!nearHouse(x, z, 3) && roadDist(x, z) > 1.5) palms.push([x, z, rr()]); }
  const wantTrees = mobile ? 280 : 650;
  for (let guard = 0, n = 0; n < wantTrees && guard < 16000; guard++) {
    const x = X0 + rr() * (X1 - X0), z = Z0 + 8 + rr() * (Z1 - Z0 - 12);
    if (!isLand(x, z, 14) || inVillage(x, z) || inTerrain(x, z) || fbm(x * .03 + 9, z * .03) < .4 || roadDist(x, z) < 2.4 || nearHouse(x, z, 3.6) || inField(x, z, 1)) continue;
    const r = rr(); (r < (x < -60 ? .6 : .32) ? palms : leafy).push([x, z, r]); n++;
  }
  [[makePalm(), palms], [broadGeo.clone(), leafy]].forEach(([geo, list]) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(geo, treeMat, list.length); im.frustumCulled = false;
    list.forEach(([x, z, r], i) => { dm.position.set(x, FLOOR_Y, z); dm.rotation.set(0, r * 40, 0); dm.scale.setScalar(.65 + r * .5); dm.updateMatrix(); im.setMatrixAt(i, dm.matrix); im.setColorAt(i, tc.setRGB(.85 + r * .25, .9 + r * .15, .8 + r * .25)); });
    scene.add(im);
  });

  // ---- laut: bidang mengikuti garis pantai, riak bergulir; buih di tepi ----
  const rippleTex = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 256; const x = c.getContext("2d");
    x.fillStyle = "#b9c4c8"; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 520; i++) { const l = rr() < .5 ? 232 : 150; x.fillStyle = `rgba(${l},${l + 6},${l + 10},${.1 + rr() * .2})`; x.beginPath(); x.ellipse(rr() * 256, rr() * 256, 4 + rr() * 22, .8 + rr() * 2.2, rr() * .5 - .25, 0, Math.PI * 2); x.fill(); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; return t;
  })();
  const SEA_CLEAR = new THREE.Color(0x4aa3b0), SEA_STORM = new THREE.Color(0x4c5d63);
  const seaMat = new THREE.MeshStandardMaterial({ color: SEA_CLEAR.clone(), map: rippleTex, bumpMap: rippleTex, bumpScale: .5, roughness: .3, metalness: .05, polygonOffset: true, polygonOffsetFactor: -2.5, polygonOffsetUnits: -2.5 });
  const strip = (xa, xb, zTop, zBot, step, uvx, uvz, across = false) => {
    const pos = [], uv = [], idx = [];
    for (let z = zTop, r = 0; z >= zBot; z -= step, r++) {
      const a = xa(z), b = xb(z); pos.push(a, 0, z, b, 0, z); if (across) uv.push(0, uvz(a, z), 1, uvz(b, z)); else uv.push(uvx(a, z), uvz(a, z), uvx(b, z), uvz(b, z));
      if (z - step >= zBot) { const i = r * 2; idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); return geo;
  };
  const sea = new THREE.Mesh(strip(() => -1300, (z) => coastX(z) + .2, 320, -820, 14, (x) => x / 42, (_, z) => z / 42), seaMat);
  sea.position.y = FLOOR_Y + .03; sea.frustumCulled = false; scene.add(sea);
  const foamTex = (() => {
    const c = document.createElement("canvas"); c.width = 128; c.height = 256; const x = c.getContext("2d");
    for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(255,255,255,${.25 + rr() * .5})`; x.beginPath(); x.ellipse(30 + rr() * 70, rr() * 256, 2 + rr() * 9, 1 + rr() * 5, rr() * 3, 0, Math.PI * 2); x.fill(); }
    x.globalCompositeOperation = "destination-in"; const gr = x.createLinearGradient(0, 0, 128, 0); gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(.45, "rgba(0,0,0,1)"); gr.addColorStop(.85, "rgba(0,0,0,.9)"); gr.addColorStop(1, "rgba(0,0,0,0)"); x.fillStyle = gr; x.fillRect(0, 0, 128, 256);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding; return t;
  })();
  const foams = [0, 1].map((k) => {
    const m = new THREE.Mesh(strip((z) => coastX(z) - 2.6 - k * 2.4, (z) => coastX(z) + 1.6 - k * 1.2, 320, -820, 12, null, (_, z) => z / 16 + k * .37, true),
      new THREE.MeshBasicMaterial({ map: foamTex, transparent: true, depthWrite: false, opacity: .6, polygonOffset: true, polygonOffsetFactor: -3.5, polygonOffsetUnits: -3.5 }));
    m.position.y = FLOOR_Y + .05; m.frustumCulled = false; scene.add(m); return m;
  });

  // ---- perahu cadik nelayan (bergoyang pelan) ----
  const BOATS = [];
  { const hull = mergeBufferGeometries([box(5.8, .55, 1.1, 0xe7e0cc, 0, .3, 0), box(5.9, .16, 1.14, 0xc0482d, 0, .58, 0), box(1.3, .9, .9, 0x8a6b4b, -.9, .95, 0), box(4.6, .2, .26, 0xc9b27a, 0, .2, 2.1), box(4.6, .2, .26, 0xc9b27a, 0, .2, -2.1), box(.12, .12, 4.4, 0xc9b27a, -1.2, .5, 0), box(.12, .12, 4.4, 0xc9b27a, 1.4, .5, 0)]);
    const n = mobile ? 8 : 14, im = new THREE.InstancedMesh(hull, vcMatI, n); im.frustumCulled = false;
    for (let i = 0; i < n; i++) { const z = 60 - rr() * 400, x = coastX(z) - 14 - rr() * 70; BOATS.push({ x, z, ry: rr() < .55 ? Math.PI / 2 + (rr() - .5) * .6 : rr() * Math.PI, ph: rr() * 6.28, sc: .9 + rr() * .5 }); im.setColorAt(i, tc.setRGB(.8 + rr() * .25, .85 + rr() * .2, .85 + rr() * .2)); }
    scene.add(im); BOATS.im = im; }
  let lastBoat = 0;

  // dipanggil tiap frame: cuaca (0 cerah .. 1 badai) mengubah warna laut dan buih
  function update(now, cv) {
    const t = now / 1000;
    rippleTex.offset.set(t * .006, t * .0035);
    seaMat.color.copy(SEA_CLEAR).lerp(SEA_STORM, cv); seaMat.roughness = .3 + .45 * cv;
    foams.forEach((m, k) => { m.position.x = Math.sin(t * .7 + k * 2.1) * .9; m.material.opacity = (.42 + .22 * Math.sin(t * .7 + k * 2.1 + 1)) * (1 - .25 * cv); });
    if (now - lastBoat < 33) return; lastBoat = now;
    BOATS.forEach((b, i) => { dm.position.set(b.x, FLOOR_Y + .06 + Math.sin(t * 1.1 + b.ph) * .1, b.z); dm.rotation.set(Math.sin(t * .9 + b.ph) * .035, b.ry, Math.sin(t * 1.3 + b.ph) * .05); dm.scale.setScalar(b.sc); dm.updateMatrix(); BOATS.im.setMatrixAt(i, dm.matrix); });
    BOATS.im.instanceMatrix.needsUpdate = true;
  }
  update(0, 0);
  return { update, houseCount: HOUSES.length };
}
