/* =========================================================
   Elita Inex — 3D-markise (Three.js)
   Bygger en kassettmarkise med leddarmer prosedyrisk:
   kassett, stoff med sømmer, frontstang, kappe, armer og vegg.
   Hvis WebGL ikke er tilgjengelig, blir SVG-tegningen stående.
   ========================================================= */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const COARSE = window.matchMedia("(pointer: coarse)").matches;

/* ---------- mål (meter) ---------- */
const W = 3.6;                                  // bredde
const P = 2.5;                                  // utfall
const MOUNT_Y = 2.62;                           // høyde for kassetten
const PITCH = THREE.MathUtils.degToRad(13);     // helning på stoffet
const ARM_X = W / 2 - 0.32;                     // armenes plassering
const Z0 = 0.2, Y0 = MOUNT_Y - 0.1;             // der stoffet kommer ut av kassetten
const FRAME_COLOR = 0x2b2d31;                   // antrasitt aluminium
const UP = new THREE.Vector3(0, 1, 0);

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/* ---------- stofftekstur: vev + sømmer (+ ev. striper) ---------- */
function fabricTexture(stripes) {
  const c = document.createElement("canvas");
  c.width = 1024; c.height = 512;
  const g = c.getContext("2d");
  if (stripes) {
    const n = 18, w = c.width / n;
    for (let i = 0; i < n; i++) {
      g.fillStyle = i % 2 ? "#23507c" : "#f3efe6";
      g.fillRect(Math.floor(i * w), 0, Math.ceil(w) + 1, c.height);
    }
  } else {
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, c.width, c.height);
  }
  // fin støy som gir stoffet struktur
  const img = g.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * 14;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  // sømmer mellom stoffbanene
  [1 / 3, 2 / 3].forEach((f) => {
    const x = Math.round(c.width * f);
    g.fillStyle = "rgba(0,0,0,0.18)"; g.fillRect(x - 2, 0, 4, c.height);
    g.fillStyle = "rgba(255,255,255,0.14)"; g.fillRect(x + 2, 0, 2, c.height);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/* ---------- geometri-hjelpere ---------- */
// ekstruder en 2D-profil (z, y) langs x-aksen, sentrert
function extrudeX(shape, length, bevel = 0.008) {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel,
    bevelSegments: 3, curveSegments: 28,
  });
  geo.rotateY(-Math.PI / 2);          // profilens x → z, ekstrudering → -x
  geo.translate(length / 2, 0, 0);
  return geo;
}

function roundedRect(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

function cassetteShape(scale = 1) {
  const s = new THREE.Shape();
  const k = scale;
  s.moveTo(0, -0.11 * k);
  s.lineTo(0, 0.12 * k);
  s.lineTo(0.13 * k, 0.12 * k);
  s.bezierCurveTo(0.25 * k, 0.12 * k, 0.3 * k, 0.04 * k, 0.285 * k, -0.05 * k);
  s.quadraticCurveTo(0.275 * k, -0.11 * k, 0.21 * k, -0.11 * k);
  s.lineTo(0, -0.11 * k);
  return s;
}

function placeSegment(mesh, a, b) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.scale.set(1, Math.max(len, 0.001), 1);
  mesh.quaternion.setFromUnitVectors(UP, dir.normalize());
}

/* ---------- selve scenen ---------- */
function mount(container, { fabric = "#3a3d42", syncWithPicker = false } = {}) {
  if (!container) return;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  } catch (e) {
    return; // ingen WebGL → behold SVG
  }

  const holder = document.createElement("div");
  holder.className = "awning3d";
  container.appendChild(holder);

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap;
  holder.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;

  /* lys: myk sol forfra/ovenfra som kaster skyggen under markisen */
  const sun = new THREE.DirectionalLight(0xfff6ea, 1.8);
  sun.position.set(1.2, 10, 3.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -5; sun.shadow.camera.right = 5;
  sun.shadow.camera.top = 6; sun.shadow.camera.bottom = -4;
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 20;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 14;
  sun.shadow.blurSamples = 20;
  scene.add(sun);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd8d4cc, 0.35));

  /* materialer */
  const frameMat = new THREE.MeshPhysicalMaterial({
    color: FRAME_COLOR, metalness: 0.55, roughness: 0.36, clearcoat: 0.6, clearcoatRoughness: 0.25,
  });
  const solidTex = fabricTexture(false);
  const stripesTex = fabricTexture(true);
  const fabricMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(fabric), map: solidTex, roughness: 0.88, metalness: 0,
    sheen: 0.18, sheenRoughness: 0.85, sheenColor: new THREE.Color(0xffffff),
    side: THREE.DoubleSide,
  });

  /* modell */
  const model = new THREE.Group();
  scene.add(model);

  // bærerør bak (armene festes her)
  const rail = new THREE.Mesh(new RoundedBoxGeometry(W - 0.2, 0.08, 0.08, 3, 0.012), frameMat);
  rail.position.set(0, MOUNT_Y - 0.3, 0.04);
  model.add(rail);

  // gulv som bare viser skygge (blir usynlig mot den hvite siden)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.16 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = MOUNT_Y - 1.55;
  floor.receiveShadow = true;
  scene.add(floor);

  // kassett + endelokk
  const cassette = new THREE.Mesh(extrudeX(cassetteShape(), W), frameMat);
  cassette.position.set(0, MOUNT_Y, 0);
  const capGeo = extrudeX(cassetteShape(1.07), 0.03, 0.006);
  const capL = new THREE.Mesh(capGeo, frameMat);
  const capR = new THREE.Mesh(capGeo, frameMat);
  capL.position.set(-W / 2 - 0.02, MOUNT_Y + 0.004, 0);
  capR.position.set(W / 2 + 0.02, MOUNT_Y + 0.004, 0);
  model.add(cassette, capL, capR);

  // stoff (geometrien oppdateres når markisen rulles ut)
  const SEG_U = 36, SEG_V = 18;
  const fabricGeo = new THREE.PlaneGeometry(1, 1, SEG_U, SEG_V);
  const fabricMesh = new THREE.Mesh(fabricGeo, fabricMat);
  fabricMesh.castShadow = true;
  model.add(fabricMesh);

  // frontstang + kappe
  const bar = new THREE.Mesh(extrudeX(roundedRect(0.1, 0.075, 0.03), W + 0.04), frameMat);
  const valance = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.04, 0.2, 24, 1), fabricMat);
  model.add(bar, valance);

  // leddarmer
  const segGeo = new THREE.CylinderGeometry(0.03, 0.03, 1, 20);
  const jointGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.085, 28);
  const bracketGeo = new RoundedBoxGeometry(0.14, 0.16, 0.13, 3, 0.02);
  const arms = [-1, 1].map((side) => {
    const a = {
      side,
      upper: new THREE.Mesh(segGeo, frameMat),
      lower: new THREE.Mesh(segGeo, frameMat),
      elbow: new THREE.Mesh(jointGeo, frameMat),
      bracket: new THREE.Mesh(bracketGeo, frameMat),
      shoulder: new THREE.Vector3(side * ARM_X, MOUNT_Y - 0.3, 0.1),
    };
    a.bracket.position.set(side * ARM_X, MOUNT_Y - 0.3, 0.07);
    model.add(a.upper, a.lower, a.elbow, a.bracket);
    return a;
  });

  model.traverse((o) => { if (o.isMesh) o.castShadow = true; });

  // armlengde: litt knekk også når markisen er helt ute (som i virkeligheten)
  const frontAt = (len) => ({ z: Z0 + len * Math.cos(PITCH), y: Y0 - len * Math.sin(PITCH) });
  const full = frontAt(P);
  const ARM_L = new THREE.Vector3(0, full.y - 0.04 - (MOUNT_Y - 0.3), full.z - 0.02 - 0.1).length() / 2 / 0.965;

  const hand = new THREE.Vector3(), mid = new THREE.Vector3(), elbowPos = new THREE.Vector3(), perp = new THREE.Vector3();

  function layout(ext) {
    const len = 0.04 + (P - 0.04) * ext;
    const front = frontAt(len);

    // stoff: helning + svak bue
    const pos = fabricGeo.attributes.position;
    const uv = fabricGeo.attributes.uv;
    const sagAmt = 0.045 * Math.min(1, len / P);
    for (let i = 0; i < pos.count; i++) {
      const u = uv.getX(i);
      const v = 1 - uv.getY(i);
      const dist = v * len;
      const sag = sagAmt * Math.sin(Math.PI * v) * (0.55 + 0.45 * Math.sin(Math.PI * u));
      pos.setXYZ(i, (u - 0.5) * (W - 0.06), Y0 - dist * Math.sin(PITCH) - sag, Z0 + dist * Math.cos(PITCH));
    }
    pos.needsUpdate = true;
    fabricGeo.computeVertexNormals();
    fabricGeo.computeBoundingSphere();
    fabricMesh.visible = len > 0.06;

    bar.position.set(0, front.y - 0.02, front.z + 0.02);
    valance.position.set(0, front.y - 0.16, front.z + 0.065);
    valance.visible = ext > 0.02;

    // armer: albuen knekker innover når markisen trekkes inn
    arms.forEach((a) => {
      hand.set(a.side * ARM_X, front.y - 0.04, front.z - 0.02);
      const d = hand.distanceTo(a.shoulder);
      const h = Math.sqrt(Math.max(ARM_L * ARM_L - (d / 2) * (d / 2), 0));
      mid.addVectors(a.shoulder, hand).multiplyScalar(0.5);
      perp.set(hand.z - a.shoulder.z, 0, -(hand.x - a.shoulder.x)).normalize();
      if (perp.x * -a.side < 0) perp.negate();
      elbowPos.copy(mid).addScaledVector(perp, h);
      elbowPos.y -= 0.03;
      placeSegment(a.upper, a.shoulder, elbowPos);
      placeSegment(a.lower, elbowPos, hand);
      a.elbow.position.copy(elbowPos);
    });
  }

  /* kamera + kontroll */
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
  const target = new THREE.Vector3(0, MOUNT_Y - 0.72, 1.15);
  const viewDir = new THREE.Vector3(-0.38, 0.36, 1).normalize();
  const FIT_R = 2.05;

  let controls = null;
  if (!COARSE) {
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableZoom = false;
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.rotateSpeed = 0.55;
    controls.minPolarAngle = THREE.MathUtils.degToRad(55);
    controls.maxPolarAngle = THREE.MathUtils.degToRad(86);
    controls.minAzimuthAngle = THREE.MathUtils.degToRad(-60);
    controls.maxAzimuthAngle = THREE.MathUtils.degToRad(60);
  } else {
    renderer.domElement.style.touchAction = "pan-y"; // la mobilen scrolle forbi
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

  /* fargevelger */
  const targetColor = new THREE.Color(fabric);
  function setFabric(color, key) {
    if (key === "color.stripes") {
      fabricMat.map = stripesTex;
      targetColor.set(0xffffff);
    } else {
      fabricMat.map = solidTex;
      targetColor.set(color);
    }
  }
  if (syncWithPicker) {
    const active = document.querySelector(".swatch.is-active");
    if (active) {
      setFabric(active.dataset.color, active.dataset.key);
      fabricMat.color.copy(targetColor);
    }
    document.addEventListener("fabric:change", (e) => setFabric(e.detail.color, e.detail.key));
  }

  /* animasjon */
  let ext = REDUCED ? 1 : 0;
  let extStart = null;
  let sway = 0;
  layout(ext);
  const clock = new THREE.Clock();

  function frame() {
    const t = clock.getElapsedTime();

    if (!REDUCED && ext < 1) {
      if (extStart === null) extStart = t + 0.35;
      const k = Math.min(Math.max((t - extStart) / 2.6, 0), 1);
      ext = easeInOut(k);
      layout(ext);
    }

    // rolig sving fra side til side når ingen drar i modellen
    const swayTarget = REDUCED || interacting ? 0 : 1;
    sway += (swayTarget - sway) * 0.03;
    model.rotation.y = Math.sin(t * 0.35) * 0.2 * sway;

    fabricMat.color.lerp(targetColor, 0.1);
    if (controls) controls.update();
    renderer.render(scene, camera);

    if (!container.classList.contains("is-3d")) container.classList.add("is-3d");
  }

  // tegn bare når scenen er synlig
  new IntersectionObserver((entries) => {
    renderer.setAnimationLoop(entries[0].isIntersecting ? frame : null);
  }, { rootMargin: "100px" }).observe(holder);
}

mount(document.querySelector(".hero__art"), { fabric: "#cfc3ad" });
// (Fargevelgeren er erstattet av 3D-konfiguratoren i markise-3d.html)
