/* =========================================================
   Elita Inex — 3D-pergola med stofftak (Three.js)
   Veggmontert pergola: stolper, sideskinner, tverrprofiler med
   LED-lister og et stofftak som foldes i bølger når det trekkes inn.
   Stoff-teksturen (sømmer, vev, striper) bygger på markise.html.
   Uten WebGL blir bildet av pergolaen stående.
   ========================================================= */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const COARSE = window.matchMedia("(pointer: coarse)").matches;

/* ---------- mål (meter) ---------- */
const W = 4.2;            // innvendig bredde mellom skinnene
const D = 3.6;            // utfall fra veggen
const HB = 2.85;          // høyde ved veggen (overkant skinne)
const HF = 2.6;           // høyde foran (fall for vann)
const N = 7;              // antall tverrprofiler
const Z_BACK = 0.17;      // der stoffet starter ved veggen
const SLOPE = Math.atan2(HB - HF, D);
const RAIL_X = W / 2 + 0.055;
const FAB_DROP = 0.075;   // stoffet ligger litt under skinnens overkant
const SEGS = 10;          // oppdeling per stoffbølge
const COLS = 36;
const PANEL = 1.2;        // stoffbanebredde → sømmer
const Z_END = D - 0.1;
const SPACING = (Z_END - Z_BACK) / N;
const SEG_LEN = SPACING * 1.06; // litt slakk gir myke bølger også når taket er ute

const railTop = (z) => HB - (HB - HF) * (z / D);
const lerp = (a, b, t) => a + (b - a) * t;
// t() kommer fra js/main.js (global funksjon for oversettelser)
const tr = (key) => (typeof t === "function" ? t(key) : key);

/* ---------- teksturer ---------- */
function canvasTex(canvas, rx = 1, ry = 1, srgb = true, renderer) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer ? renderer.capabilities.getMaxAnisotropy() : 8;
  return t;
}
function speckle(ctx, w, h, n, a, sw = 2, sh = 1) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = Math.random() < 0.5 ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a})`;
    ctx.fillRect((Math.random() * w) | 0, (Math.random() * h) | 0, sw, sh);
  }
}
function normalTex(size, heightFn, strength, rx, ry, renderer) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d"), img = ctx.createImageData(size, size);
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) H[y * size + x] = heightFn(x / size, y / size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const l = H[y * size + ((x - 1 + size) % size)], r = H[y * size + ((x + 1) % size)];
    const u = H[((y - 1 + size) % size) * size + x], d = H[((y + 1) % size) * size + x];
    const nx = (l - r) * strength, ny = (u - d) * strength, nz = 1;
    const k = 1 / Math.hypot(nx, ny, nz), i = (y * size + x) * 4;
    img.data[i] = (nx * k * 0.5 + 0.5) * 255;
    img.data[i + 1] = (ny * k * 0.5 + 0.5) * 255;
    img.data[i + 2] = (nz * k * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvasTex(c, rx, ry, false, renderer);
}

function init() {
  const stage = document.getElementById("p3dStage");
  const section = document.getElementById("pergola-3d");
  if (!stage || !section) return;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  } catch (e) {
    return; // ingen WebGL → bildet blir stående
  }

  const holder = document.createElement("div");
  holder.className = "awning3d";
  stage.appendChild(holder);

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  holder.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.5;

  /* ---------- lys ---------- */
  const hemi = new THREE.HemisphereLight(0xeef4ff, 0x9a8f7c, 0.45);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
  sun.position.set(2.6, 10, 3.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 25 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);

  // varme LED-lys under taket (skrus på med bryteren)
  const ledLights = [0.9, 1.8, 2.7].map((z) => {
    const l = new THREE.PointLight(0xffc27a, 0, 7, 2);
    l.position.set(0, HF - 0.35, z);
    scene.add(l);
    return l;
  });

  /* ---------- materialer ---------- */
  const frameMat = new THREE.MeshPhysicalMaterial({
    color: 0x383e42, roughness: 0.38, metalness: 0, clearcoat: 0.45, clearcoatRoughness: 0.3,
  });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x25282b, roughness: 0.55 });
  const ledMat = new THREE.MeshStandardMaterial({ color: 0xe9e4da, emissive: 0xffc98a, emissiveIntensity: 0, roughness: 0.4 });

  // vegg med puss (som på bildene)
  const plasterTex = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 512;
    const g = c.getContext("2d");
    g.fillStyle = "#eeede9"; g.fillRect(0, 0, 512, 512);
    speckle(g, 512, 512, 26000, 0.035, 2, 2);
    return canvasTex(c, 4, 3, true, renderer);
  })();
  const wallMat = new THREE.MeshStandardMaterial({ map: plasterTex, roughness: 0.92 });

  // terrassefliser
  const tileTex = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 512;
    const g = c.getContext("2d");
    const n = 4, s = 512 / n;
    g.fillStyle = "#a9a7a1"; g.fillRect(0, 0, 512, 512);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const l = 74 + Math.random() * 7;
      g.fillStyle = `hsl(40, 5%, ${l}%)`;
      g.fillRect(x * s + 3, y * s + 3, s - 6, s - 6);
    }
    speckle(g, 512, 512, 30000, 0.06, 2, 2);
    return canvasTex(c, 3, 2.25, true, renderer);
  })();
  const floorMat = new THREE.MeshStandardMaterial({ map: tileTex, roughness: 0.85 });

  // stoff: én stoffbane (1,2 m) med søm i kanten, vev og ev. striper
  const fabCanvas = document.createElement("canvas");
  fabCanvas.width = 2048; fabCanvas.height = 512;
  const fabTex = canvasTex(fabCanvas, 1, 1, true, renderer);
  const PX = 2048 / PANEL;
  function drawFabric(a, b) {
    const c = fabCanvas.getContext("2d"), w = fabCanvas.width, h = fabCanvas.height;
    c.fillStyle = b; c.fillRect(0, 0, w, h);
    if (a !== b) {
      for (let k = 0; k < 5; k++) {
        const x0 = (k * 0.24 + 0.065) * PX;
        c.fillStyle = a; c.fillRect(x0, 0, 0.11 * PX, h);
      }
    }
    for (let i = 0; i < 900; i++) { c.fillStyle = `rgba(0,0,0,${Math.random() * 0.035})`; c.fillRect(Math.random() * w, 0, 1 + Math.random() * 2, h); }
    for (let i = 0; i < 500; i++) { c.fillStyle = `rgba(255,255,255,${Math.random() * 0.03})`; c.fillRect(0, Math.random() * h, w, 1); }
    speckle(c, w, h, 30000, 0.04);
    c.fillStyle = "rgba(0,0,0,.22)"; c.fillRect(0, 0, 5, h); c.fillRect(w - 5, 0, 5, h);
    c.fillStyle = "rgba(0,0,0,.12)"; c.fillRect(5, 0, 10, h); c.fillRect(w - 15, 0, 10, h);
    c.fillStyle = "rgba(255,255,255,.35)";
    for (let y = 0; y < h; y += 14) { c.fillRect(20, y, 2, 7); c.fillRect(w - 22, y, 2, 7); }
    fabTex.needsUpdate = true;
  }
  const weaveNormal = normalTex(256, (u, v) => {
    const a = Math.sin(u * Math.PI * 64), b = Math.sin(v * Math.PI * 64);
    return (Math.sign(a * b) > 0 ? Math.abs(a) : Math.abs(b)) * 0.5;
  }, 2.2, 30, 30, renderer);
  const fabricMat = new THREE.MeshPhysicalMaterial({
    map: fabTex, normalMap: weaveNormal, normalScale: new THREE.Vector2(0.35, 0.35),
    roughness: 0.9, sheen: 0.3, sheenRoughness: 0.8, sheenColor: new THREE.Color("#9a9a9a"),
    emissive: "#ffffff", emissiveMap: fabTex, emissiveIntensity: 0.03, // litt lys gjennom stoffet
    side: THREE.DoubleSide,
  });
  drawFabric("#f1efe9", "#f1efe9");

  const teakTex = (() => {
    const c = document.createElement("canvas");
    c.width = 1024; c.height = 128;
    const g = c.getContext("2d");
    g.fillStyle = "#9a6a43"; g.fillRect(0, 0, 1024, 128);
    for (let i = 0; i < 90; i++) {
      g.strokeStyle = `rgba(${60 + Math.random() * 40},${35 + Math.random() * 20},15,${0.08 + Math.random() * 0.14})`;
      g.lineWidth = 0.5 + Math.random() * 2;
      const y = Math.random() * 128;
      g.beginPath(); g.moveTo(0, y);
      for (let x = 0; x <= 1024; x += 64) g.lineTo(x, y + Math.sin(x * 0.01 + i) * 3);
      g.stroke();
    }
    return canvasTex(c, 1, 1, true, renderer);
  })();
  const teakMat = new THREE.MeshStandardMaterial({ map: teakTex, color: "#d8b48a", roughness: 0.65 });
  const furnMat = new THREE.MeshStandardMaterial({ color: "#2c2f33", roughness: 0.45, metalness: 0.5 });
  const potMat = new THREE.MeshStandardMaterial({ color: "#3a3d40", roughness: 0.8 });
  const leafMat = new THREE.MeshStandardMaterial({ color: "#3d6a34", roughness: 0.85, flatShading: true });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: "#1e2a33", roughness: 0.04, metalness: 0.1, clearcoat: 1, envMapIntensity: 2 });

  /* ---------- scene ---------- */
  const world = new THREE.Group();
  scene.add(world);
  const add = (geo, mat, x, y, z, parent = world, cast = true, recv = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = cast; m.receiveShadow = recv;
    parent.add(m);
    return m;
  };

  // terrasse + vegg
  add(new RoundedBoxGeometry(7.4, 0.14, 5.8, 4, 0.05), floorMat, 0, -0.07, 2.45, world, false, true);
  add(new THREE.BoxGeometry(7.4, 3.6, 0.3), wallMat, 0, 1.8, -0.15, world, true, true);

  // skyvedør i veggen
  {
    const g = new THREE.Group();
    const dw = 2.4, dh = 2.25, t = 0.07;
    add(new THREE.PlaneGeometry(dw, dh), glassMat, 0, dh / 2, 0.02, g, false, true);
    [[dw + 2 * t, t, 0, dh + t / 2], [t, dh, -dw / 2 - t / 2, dh / 2], [t, dh, dw / 2 + t / 2, dh / 2], [t * 0.8, dh, 0, dh / 2]]
      .forEach(([bw, bh, bx, by]) => add(new THREE.BoxGeometry(bw, bh, 0.08), darkMat, bx, by, 0.03, g));
    g.position.x = 0.2;
    world.add(g);
  }

  // pergola-ramme
  const rails = [-1, 1].map((s) => {
    const len = Math.hypot(D, HB - HF);
    const m = add(new RoundedBoxGeometry(0.11, 0.2, len, 3, 0.012), frameMat, s * RAIL_X, (railTop(0) + railTop(D)) / 2 - 0.1, D / 2);
    m.rotation.x = SLOPE;
    return m;
  });
  add(new RoundedBoxGeometry(W + 0.24, 0.24, 0.17, 3, 0.015), frameMat, 0, HB - 0.1, 0.085);      // veggprofil (motor/stoff)
  add(new RoundedBoxGeometry(W + 0.24, 0.24, 0.16, 3, 0.015), frameMat, 0, HF - 0.11, D);        // frontbjelke/renne
  const postH = HF - 0.23;
  [-1, 1].forEach((s) => {
    add(new RoundedBoxGeometry(0.13, postH, 0.13, 3, 0.012), frameMat, s * RAIL_X, postH / 2, D);
    add(new THREE.BoxGeometry(0.24, 0.012, 0.24), frameMat, s * RAIL_X, 0.006, D);
    add(new THREE.BoxGeometry(0.12, 0.3, 0.05), frameMat, s * RAIL_X, HB - 0.3, 0.025); // veggbrakett
  });

  // tverrprofiler med LED-list
  const profGeo = new RoundedBoxGeometry(W + 0.02, 0.05, 0.075, 2, 0.01);
  const ledGeo = new THREE.BoxGeometry(W - 0.4, 0.008, 0.022);
  const profiles = Array.from({ length: N }, () => {
    const p = add(profGeo, frameMat, 0, 0, 0);
    const led = add(ledGeo, ledMat, 0, -0.03, 0, p, false, false);
    p.rotation.x = SLOPE;
    return { p, led };
  });
  const zFull = profiles.map((_, i) => Z_BACK + (i + 1) * SPACING);
  const zRet = profiles.map((_, i) => Z_BACK + 0.065 * (i + 1));

  // stofftaket (eget rutenett, oppdateres ved åpning/lukking)
  const rows = N * SEGS + 1;
  const fabGeo = new THREE.BufferGeometry();
  const pos = new Float32Array((COLS + 1) * rows * 3);
  const uvs = new Float32Array((COLS + 1) * rows * 2);
  const idx = [];
  for (let j = 0; j < rows; j++) for (let c = 0; c <= COLS; c++) {
    const i = j * (COLS + 1) + c;
    const x = (c / COLS - 0.5) * (W - 0.02);
    uvs[i * 2] = (x + W / 2) / PANEL;
    uvs[i * 2 + 1] = (j / SEGS) * SEG_LEN;
    if (j < rows - 1 && c < COLS) {
      const a = i, b = i + 1, d = i + COLS + 1, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  fabGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  fabGeo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  fabGeo.setIndex(idx);
  const fabric = add(fabGeo, fabricMat, 0, 0, 0, world, true, false);

  // møbler og planter (fra markise.html)
  const furn = new THREE.Group();
  world.add(furn);
  add(new THREE.BoxGeometry(1.8, 0.04, 0.9), teakMat, 0.2, 0.74, 2.0, furn);
  [[-0.6, -0.35], [1.0, -0.35], [-0.6, 0.35], [1.0, 0.35]].forEach(([dx, dz]) =>
    add(new THREE.BoxGeometry(0.05, 0.72, 0.05), furnMat, 0.2 + dx, 0.36, 2.0 + dz, furn));
  function chair(x, z, rotY) {
    const g = new THREE.Group();
    for (let i = 0; i < 5; i++) add(new THREE.BoxGeometry(0.46, 0.022, 0.075), teakMat, 0, 0.45, -0.19 + i * 0.095, g);
    for (let i = 0; i < 4; i++) add(new THREE.BoxGeometry(0.46, 0.075, 0.022), teakMat, 0, 0.58 + i * 0.1, -0.235 + i * 0.006, g);
    for (const [lx, lz, hh] of [[-0.21, -0.22, 0.86], [0.21, -0.22, 0.86], [-0.21, 0.2, 0.44], [0.21, 0.2, 0.44]])
      add(new THREE.BoxGeometry(0.03, hh, 0.03), furnMat, lx, hh / 2, lz, g);
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    furn.add(g);
  }
  chair(-0.35, 1.45, 0); chair(0.75, 1.45, 0);
  chair(-0.35, 2.55, Math.PI); chair(0.75, 2.55, Math.PI);
  function plant(x, z, s = 1) {
    add(new THREE.CylinderGeometry(0.24, 0.19, 0.6, 28), potMat, x, 0.3, z, furn);
    for (let i = 0; i < 8; i++) {
      add(new THREE.IcosahedronGeometry((0.16 + Math.random() * 0.1) * s, 1), leafMat,
        x + (Math.random() - 0.5) * 0.32 * s, 0.72 + Math.random() * 0.4 * s, z + (Math.random() - 0.5) * 0.32 * s, furn);
    }
  }
  plant(2.75, D - 0.35); plant(-2.75, 0.45, 0.9);

  /* ---------- åpne/lukke-geometri ---------- */
  const zs = new Array(N + 1);
  function layout(ext) {
    zs[0] = Z_BACK;
    for (let i = 0; i < N; i++) {
      const z = lerp(zRet[i], zFull[i], ext);
      zs[i + 1] = z;
      profiles[i].p.position.set(0, railTop(z) - 0.06, z);
    }
    for (let j = 0; j < rows; j++) {
      const k = Math.min(Math.floor(j / SEGS), N - 1);
      const tt = (j - k * SEGS) / SEGS;
      const za = zs[k], zb = zs[k + 1], s = zb - za;
      const h = Math.min(0.24, Math.sqrt(Math.max(0, (3 * s * (SEG_LEN - s)) / 8)));
      const z = za + s * tt;
      const y = railTop(z) - FAB_DROP - 4 * h * tt * (1 - tt);
      for (let c = 0; c <= COLS; c++) {
        const i = (j * (COLS + 1) + c) * 3;
        pos[i] = (c / COLS - 0.5) * (W - 0.02);
        pos[i + 1] = y;
        pos[i + 2] = z;
      }
    }
    fabGeo.attributes.position.needsUpdate = true;
    fabGeo.computeVertexNormals();
    fabGeo.computeBoundingSphere();
  }

  /* ---------- kamera + kontroll ---------- */
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  const target = new THREE.Vector3(0.1, 1.3, 1.9);
  const viewDir = new THREE.Vector3(-0.62, 0.36, 1).normalize();
  const FIT_R = 3.9;

  let controls = null;
  if (!COARSE) {
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableZoom = false;
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.rotateSpeed = 0.55;
    controls.minPolarAngle = THREE.MathUtils.degToRad(38);
    controls.maxPolarAngle = THREE.MathUtils.degToRad(84);
    controls.minAzimuthAngle = THREE.MathUtils.degToRad(-75);
    controls.maxAzimuthAngle = THREE.MathUtils.degToRad(70);
  } else {
    renderer.domElement.style.touchAction = "pan-y";
  }
  let interacting = false;
  if (controls) {
    controls.addEventListener("start", () => { interacting = true; holder.classList.add("is-grabbing"); });
    controls.addEventListener("end", () => { interacting = false; holder.classList.remove("is-grabbing"); });
  }

  function resize() {
    const w = holder.clientWidth, h = holder.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
    const dist = FIT_R / Math.sin(Math.min(vFov, hFov) / 2);
    camera.position.copy(target).addScaledVector(viewDir, dist);
    camera.updateProjectionMatrix();
    camera.lookAt(target);
    if (controls) { controls.target.copy(target); controls.update(); }
  }
  new ResizeObserver(resize).observe(holder);
  resize();

  /* ---------- kontroller på siden ---------- */
  let ext = REDUCED ? 1 : 0;
  let extTarget = 1;
  let night = 0, nightTarget = 0;
  layout(ext);

  const openBtns = section.querySelectorAll("[data-p3d-open]");
  openBtns.forEach((b) => b.addEventListener("click", () => {
    extTarget = +b.dataset.p3dOpen;
    if (REDUCED) { ext = extTarget; layout(ext); }
    openBtns.forEach((o) => o.classList.toggle("is-active", o === b));
  }));

  const led = document.getElementById("p3dLed");
  led.addEventListener("change", () => {
    nightTarget = led.checked ? 1 : 0;
    section.classList.toggle("is-night", led.checked);
  });

  function bindSwatches(kind, onPick) {
    const group = section.querySelector(`[data-p3d="${kind}"]`);
    const name = section.querySelector(`[data-p3d-name="${kind}"]`);
    group.querySelectorAll(".p3d-swatch").forEach((sw) => sw.addEventListener("click", () => {
      group.querySelectorAll(".p3d-swatch").forEach((s) => s.classList.toggle("is-active", s === sw));
      name.dataset.i18n = sw.dataset.key;    // følger språkbytte automatisk
      name.textContent = tr(sw.dataset.key);
      onPick(sw);
    }));
  }
  bindSwatches("fabric", (sw) => drawFabric(sw.dataset.a, sw.dataset.b));
  bindSwatches("frame", (sw) => {
    frameMat.color.set(sw.dataset.c);
    frameMat.metalness = sw.dataset.metal ? 0.6 : 0;
    frameMat.roughness = sw.dataset.metal ? 0.32 : 0.38;
  });

  /* ---------- animasjon ---------- */
  const clock = new THREE.Clock();
  let sway = 0, started = false;

  function frame() {
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;

    if (!started) { started = true; }
    if (Math.abs(extTarget - ext) > 1e-4) {
      const step = 0.32 * dt;
      ext += Math.sign(extTarget - ext) * Math.min(step, Math.abs(extTarget - ext));
      layout(ext);
    }

    if (Math.abs(nightTarget - night) > 1e-3) {
      night += (nightTarget - night) * Math.min(1, dt * 3);
      sun.intensity = lerp(2.6, 0.12, night);
      hemi.intensity = lerp(0.45, 0.05, night);
      scene.environmentIntensity = lerp(0.5, 0.06, night);
      ledMat.emissiveIntensity = 3.2 * night;
      fabricMat.emissiveIntensity = lerp(0.03, 0.06, night);
      ledLights.forEach((l) => { l.intensity = 6 * night; });
    }

    const swayTarget = REDUCED || interacting ? 0 : 1;
    sway += (swayTarget - sway) * 0.03;
    world.rotation.y = Math.sin(t * 0.3) * 0.14 * sway;

    if (controls) controls.update();
    renderer.render(scene, camera);
    if (!stage.classList.contains("is-3d")) stage.classList.add("is-3d");
  }

  new IntersectionObserver((entries) => {
    renderer.setAnimationLoop(entries[0].isIntersecting ? frame : null);
  }, { rootMargin: "100px" }).observe(holder);
}

init();
