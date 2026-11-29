// Ace Spaceport: a small low-poly launch base drawn with three.js.
// Every model is built from primitives in this file, so there are no model downloads.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// ---------- places in the world ----------
export const PLACES = {
  pad: new THREE.Vector3(0, 0, 0),
  tower: new THREE.Vector3(9.5, 0, 0),
  hangar: new THREE.Vector3(-58, 0, 34),
  control: new THREE.Vector3(48, 0, 42),
  radar: new THREE.Vector3(-34, 0, -52),
};

// Camera pose for each tour stop: where the camera sits and what it looks at.
const STOPS = [
  { pos: [-38, 18, 104], look: [2, 30, 0] }, // launch pad
  { pos: [-30, 20, 112], look: [-52, 6, 44] }, // hangar
  { pos: [16, 15, 90], look: [42, 9, 44] }, // mission control
  { pos: [-80, 22, -4], look: [-34, 12, -52] }, // radar
];

// ---------- colours per theme ----------
const THEMES = {
  light: {
    skyTop: 0x34406e, skyHorizon: 0xf3a273, skyBottom: 0xe7b48c,
    sun: 0xffb27a, sunIntensity: 2.6, hemiSky: 0xffd9b8, hemiGround: 0x6d5140, hemiIntensity: 1.1,
    ground: 0xc79c74, groundDark: 0xa77d5c, mountain: 0x8a5f55, fogNear: 160, fogFar: 760,
    stars: 0.08, glow: 0.55, windows: 0.7,
  },
  dark: {
    skyTop: 0x03050c, skyHorizon: 0x1b2640, skyBottom: 0x141a29,
    sun: 0x8ea4dd, sunIntensity: 0.55, hemiSky: 0x3a4a78, hemiGround: 0x1a1720, hemiIntensity: 0.55,
    ground: 0x4f4652, groundDark: 0x3a3340, mountain: 0x2a2738, fogNear: 140, fogFar: 700,
    stars: 1, glow: 1.6, windows: 1.6,
  },
};

const flat = (color, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.85, metalness: 0.05, ...extra });

// tiny value noise, enough to roughen terrain and rocks
const hash = (x, z) => {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const noise = (x, z) => {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};

const softDot = () => {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.4, "rgba(255,255,255,0.5)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
};

// ---------- the scene ----------
export function createSpaceport(canvas, opts = {}) {
  const reduceMotion = opts.reduceMotion ?? false;
  const small = opts.small ?? false;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !small, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, small ? 1.25 : 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = !small;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 2000);
  const dot = softDot();

  // ----- sky dome -----
  const skyUniforms = {
    top: { value: new THREE.Color() },
    horizon: { value: new THREE.Color() },
    bottom: { value: new THREE.Color() },
    sunDir: { value: new THREE.Vector3(-0.6, 0.12, -0.8).normalize() },
    sunColor: { value: new THREE.Color() },
  };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(950, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: skyUniforms,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 sunColor;
        varying vec3 vDir;
        void main(){
          float h = vDir.y;
          vec3 col = h > 0.0 ? mix(horizon, top, pow(smoothstep(0.0, 0.65, h), 0.7)) : mix(horizon, bottom, smoothstep(0.0, 0.2, -h));
          float s = max(dot(normalize(vDir), sunDir), 0.0);
          col += sunColor * (pow(s, 12.0) * 0.35 + pow(s, 400.0) * 1.2);
          gl_FragColor = vec4(col, 1.0);
        }`,
    })
  );
  scene.add(sky);

  // ----- stars -----
  const starGeo = new THREE.BufferGeometry();
  const starPos = new Float32Array(1800 * 3);
  for (let i = 0; i < 1800; i++) {
    const u = Math.random() * Math.PI * 2;
    const y = 0.05 + Math.random() * 0.95;
    const r = Math.sqrt(1 - y * y);
    starPos.set([Math.cos(u) * r * 900, y * 900, Math.sin(u) * r * 900], i * 3);
  }
  starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false });
  scene.add(new THREE.Points(starGeo, starMat));

  // ----- lights -----
  const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.position.set(-120, 60, -160);
  sun.castShadow = !small;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -110, right: 110, top: 110, bottom: -110, near: 10, far: 500 });
  sun.shadow.bias = -0.0005;
  scene.add(sun);
  scene.fog = new THREE.Fog(0xffffff, 150, 700);

  // ----- ground -----
  const groundGeo = new THREE.PlaneGeometry(1400, 1400, 110, 110);
  groundGeo.rotateX(-Math.PI / 2);
  const gp = groundGeo.attributes.position;
  const groundColors = new Float32Array(gp.count * 3);
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i), z = gp.getZ(i);
    const d = Math.hypot(x, z);
    const rough = noise(x * 0.03, z * 0.03) * 2.5 + noise(x * 0.1, z * 0.1) * 0.8;
    const rise = THREE.MathUtils.smoothstep(d, 120, 420) * (noise(x * 0.008, z * 0.008) * 70);
    gp.setY(i, d < 95 ? 0 : rough * THREE.MathUtils.smoothstep(d, 95, 140) + rise);
  }
  groundGeo.computeVertexNormals();
  const groundMat = flat(0xffffff, { vertexColors: true });
  groundGeo.setAttribute("color", new THREE.BufferAttribute(groundColors, 3));
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.receiveShadow = true;
  scene.add(ground);

  const paintGround = (c1, c2) => {
    const a = new THREE.Color(c1), b = new THREE.Color(c2), t = new THREE.Color();
    for (let i = 0; i < gp.count; i++) {
      const k = noise(gp.getX(i) * 0.05 + 3, gp.getZ(i) * 0.05 - 7);
      t.copy(a).lerp(b, k * 0.8);
      groundColors.set([t.r, t.g, t.b], i * 3);
    }
    groundGeo.attributes.color.needsUpdate = true;
  };

  // ----- mountains -----
  const mountainMat = flat(0xffffff);
  for (let i = 0; i < 22; i++) {
    const ang = (i / 22) * Math.PI * 2 + hash(i, 2) * 0.2;
    const dist = 430 + hash(i, 5) * 160;
    const h = 70 + hash(i, 9) * 150;
    const geo = new THREE.ConeGeometry(60 + hash(i, 3) * 70, h, 6 + Math.floor(hash(i, 4) * 3), 3);
    const p = geo.attributes.position;
    for (let j = 0; j < p.count; j++) {
      if (p.getY(j) < h / 2 - 0.1) {
        p.setX(j, p.getX(j) + (hash(i, j) - 0.5) * 18);
        p.setZ(j, p.getZ(j) + (hash(j, i) - 0.5) * 18);
      }
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mountainMat);
    m.position.set(Math.cos(ang) * dist, h / 2 - 6, Math.sin(ang) * dist);
    m.rotation.y = hash(i, 1) * 3;
    scene.add(m);
  }

  // ----- rocks scattered around the base -----
  const rockMat = flat(0x7d6658);
  for (let i = 0; i < 46; i++) {
    const ang = hash(i, 11) * Math.PI * 2;
    const dist = 70 + hash(i, 12) * 90;
    const s = 0.8 + hash(i, 13) * 3;
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), rockMat);
    rock.position.set(Math.cos(ang) * dist, s * 0.3, Math.sin(ang) * dist);
    rock.rotation.set(hash(i, 14) * 3, hash(i, 15) * 3, 0);
    rock.castShadow = rock.receiveShadow = !small;
    scene.add(rock);
  }

  const shadowAll = (obj) => {
    obj.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = !small;
        o.receiveShadow = !small;
      }
    });
    return obj;
  };

  // glowing lamp sprites, brighter at night
  const glows = [];
  const addGlow = (parent, pos, color, size) => {
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: dot, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    s.position.copy(pos);
    s.scale.setScalar(size);
    s.userData.base = size;
    parent.add(s);
    glows.push(s);
    return s;
  };

  // ---------- launch pad ----------
  const concrete = flat(0xb9b2aa);
  const darkMetal = flat(0x3a3d44, { metalness: 0.4, roughness: 0.6 });
  const towerRed = flat(0xc2412d, { metalness: 0.3, roughness: 0.6 });

  const pad = new THREE.Group();
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(17, 19, 2.4, 6), concrete);
  deck.position.y = 1.2;
  pad.add(deck);
  const trench = new THREE.Mesh(new THREE.BoxGeometry(6, 0.3, 26), darkMetal);
  trench.position.set(0, 2.45, 6);
  pad.add(trench);
  const mount = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.6, 1.6, 8), darkMetal);
  mount.position.y = 3.2;
  pad.add(mount);
  // little road from the pad to the hangar
  const road = new THREE.Mesh(new THREE.BoxGeometry(5, 0.1, 70), flat(0x6f6863));
  road.position.set(-30, 0.06, 17);
  road.rotation.y = -1.1;
  pad.add(road);
  scene.add(shadowAll(pad));

  // ---------- lattice tower ----------
  const towerH = 66;
  const towerGroup = new THREE.Group();
  towerGroup.position.copy(PLACES.tower);
  {
    const parts = [];
    const w = 5;
    const post = (x, z) => {
      const g = new THREE.BoxGeometry(0.7, towerH, 0.7);
      g.translate(x, towerH / 2 + 2.4, z);
      parts.push(g);
    };
    [-1, 1].forEach((a) => [-1, 1].forEach((b) => post((a * w) / 2, (b * w) / 2)));
    const step = 4;
    for (let y = 2.4; y < towerH; y += step) {
      for (let side = 0; side < 4; side++) {
        const hor = new THREE.BoxGeometry(w, 0.35, 0.35);
        const diag = new THREE.BoxGeometry(Math.hypot(w, step), 0.25, 0.25);
        diag.rotateZ(Math.atan2(step, w) * (side % 2 ? 1 : -1));
        diag.translate(0, step / 2, 0);
        [hor, diag].forEach((g) => {
          g.translate(0, y, w / 2);
          g.rotateY((side * Math.PI) / 2);
          parts.push(g);
        });
      }
    }
    const lattice = new THREE.Mesh(mergeGeometries(parts), towerRed);
    towerGroup.add(lattice);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(7, 0.8, 7), darkMetal);
    roof.position.y = towerH + 2.8;
    towerGroup.add(roof);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.25, 12, 6), darkMetal);
    rod.position.y = towerH + 9;
    towerGroup.add(rod);
    // platforms
    [20, 38, 52].forEach((y) => {
      const p = new THREE.Mesh(new THREE.BoxGeometry(7.5, 0.4, 7.5), darkMetal);
      p.position.y = y;
      towerGroup.add(p);
    });
  }
  const beacon = addGlow(towerGroup, new THREE.Vector3(0, towerH + 15.5, 0), 0xff3b2f, 4);
  scene.add(shadowAll(towerGroup));

  // arms reach from the tower to the rocket; they swing away at launch
  const makeArm = (y, len, color) => {
    const pivot = new THREE.Group();
    pivot.position.set(PLACES.tower.x - 2.5, y, 0);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(len, 1.4, 1.8), color);
    arm.position.x = -len / 2;
    pivot.add(arm);
    scene.add(shadowAll(pivot));
    return pivot;
  };
  const crewArm = makeArm(44, 4.6, darkMetal);
  const fuelArm = makeArm(33, 4.8, towerRed);

  // water tank beside the pad
  {
    const tank = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(5, 10, 8), flat(0xe8e4dc));
    body.position.y = 18;
    tank.add(body);
    for (let i = 0; i < 4; i++) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 16, 5), darkMetal);
      const a = (i / 4) * Math.PI * 2 + 0.4;
      leg.position.set(Math.cos(a) * 3.4, 8, Math.sin(a) * 3.4);
      tank.add(leg);
    }
    tank.position.set(26, 0, -24);
    scene.add(shadowAll(tank));
  }

  // floodlight poles
  const floodPoles = [
    [-20, -16], [20, 18], [24, -16], [-26, 4],
  ];
  floodPoles.forEach(([x, z]) => {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.45, 26, 6), darkMetal);
    pole.position.y = 13;
    g.add(pole);
    const head = new THREE.Mesh(new THREE.BoxGeometry(3, 1.6, 1), darkMetal);
    head.position.y = 26.5;
    head.lookAt(new THREE.Vector3(-x, 0, -z).add(new THREE.Vector3(0, 26, 0)));
    g.add(head);
    addGlow(g, new THREE.Vector3(0, 26.5, 0), 0xfff1c9, 5.5);
    g.position.set(x, 0, z);
    scene.add(shadowAll(g));
  });
  const padLight = new THREE.PointLight(0xffe2b0, 0, 90, 1.4);
  padLight.position.set(0, 30, 10);
  scene.add(padLight);

  // ---------- the rocket ----------
  const rocket = new THREE.Group();
  const rocketBase = 4;
  const ROCKET_YAW = -2.16; // turns the ACE-1 lettering toward the first camera stop
  {
    // body texture: white with black bands and a vertical "ACE-1"
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 2048;
    const g = c.getContext("2d");
    g.fillStyle = "#f1efea";
    g.fillRect(0, 0, 1024, 2048);
    g.fillStyle = "#1d1f24";
    [[1880, 2048], [1260, 1300], [520, 560]].forEach(([a, b]) => g.fillRect(0, a, 1024, b - a));
    g.save();
    g.translate(256, 1050);
    g.rotate(-Math.PI / 2);
    g.font = "700 150px Inter, system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("ACE-1", 0, 0);
    g.restore();
    g.fillStyle = "#c2412d";
    g.fillRect(200, 1500, 112, 112);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const bodyMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.1 });

    const bodyH = 40;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, bodyH, 28, 1, true), bodyMat);
    body.position.y = bodyH / 2;
    rocket.add(body);

    const nosePts = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      nosePts.push(new THREE.Vector2(2.3 * Math.sqrt(1 - t * t) * (1 - t * 0.08), t * 9));
    }
    const nose = new THREE.Mesh(new THREE.LatheGeometry(nosePts, 28), flat(0xf1efea, { flatShading: false, roughness: 0.5 }));
    nose.position.y = bodyH;
    rocket.add(nose);

    // fins
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(3.4, -1.2);
    finShape.lineTo(3.4, 1.2);
    finShape.lineTo(0, 7);
    finShape.lineTo(0, 0);
    const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.3, bevelEnabled: false });
    finGeo.translate(0, 0, -0.15);
    for (let i = 0; i < 4; i++) {
      const fin = new THREE.Mesh(finGeo, flat(0x1d1f24));
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      fin.position.set(Math.cos(a) * 2.2, 1.2, Math.sin(a) * 2.2);
      fin.rotation.y = -a;
      rocket.add(fin);
    }

    // side boosters
    [-1, 1].forEach((s) => {
      const b = new THREE.Group();
      const bb = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 22, 16), flat(0xe6e2da, { flatShading: false }));
      bb.position.y = 11;
      b.add(bb);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(1.15, 3.6, 16), flat(0xc2412d, { flatShading: false }));
      cone.position.y = 23.8;
      b.add(cone);
      const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.0, 1.6, 12, 1, true), darkMetal);
      bell.position.y = -0.6;
      b.add(bell);
      b.position.set(0, 0, s * 3.45);
      rocket.add(b);
    });

    // engines
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 1.05, 2, 14, 1, true), darkMetal);
      bell.position.set(Math.cos(a) * 1.1, -0.9, Math.sin(a) * 1.1);
      rocket.add(bell);
    }
  }
  rocket.position.set(0, rocketBase, 0);
  rocket.rotation.y = ROCKET_YAW;
  scene.add(shadowAll(rocket));

  // exhaust: two additive cones plus a light, hidden until ignition
  const flameOuter = new THREE.Mesh(
    new THREE.ConeGeometry(2.6, 18, 18, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xff7a2a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })
  );
  flameOuter.rotation.x = Math.PI;
  flameOuter.position.y = -10;
  const flameInner = new THREE.Mesh(
    new THREE.ConeGeometry(1.4, 11, 14, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xfff2c4, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })
  );
  flameInner.rotation.x = Math.PI;
  flameInner.position.y = -6.5;
  const flame = new THREE.Group();
  flame.add(flameOuter, flameInner);
  flame.visible = false;
  rocket.add(flame);
  const flameGlow = addGlow(rocket, new THREE.Vector3(0, -4, 0), 0xffa040, 0);
  const engineLight = new THREE.PointLight(0xff8a3a, 0, 220, 1.2);
  engineLight.position.set(0, -4, 0);
  rocket.add(engineLight);

  // ---------- hangar with a parked ship ----------
  const hangar = new THREE.Group();
  {
    const shell = new THREE.Mesh(
      new THREE.CylinderGeometry(14, 14, 34, 18, 1, true, 0, Math.PI),
      flat(0x9aa0a6, { side: THREE.DoubleSide, metalness: 0.35, roughness: 0.55 })
    );
    shell.rotation.z = Math.PI / 2;
    shell.rotation.y = Math.PI / 2;
    shell.position.y = 0;
    hangar.add(shell);
    const back = new THREE.Mesh(new THREE.CircleGeometry(14, 18, 0, Math.PI), flat(0x7b8187, { side: THREE.DoubleSide }));
    back.position.z = -17;
    hangar.add(back);
    const floor = new THREE.Mesh(new THREE.BoxGeometry(28, 0.3, 34), concrete);
    floor.position.y = 0.15;
    hangar.add(floor);
    // warm light strip inside
    const strip = new THREE.Mesh(new THREE.BoxGeometry(1, 0.4, 30), new THREE.MeshBasicMaterial({ color: 0xffe3a8 }));
    strip.position.y = 13.4;
    hangar.add(strip);
    // landing pad in front with a ring
    const lp = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 0.4, 24), flat(0x5d5852));
    lp.position.set(0, 0.2, 30);
    hangar.add(lp);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(8, 0.25, 4, 40), new THREE.MeshBasicMaterial({ color: 0xffc14d }));
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 0.45, 30);
    hangar.add(ring);
  }
  hangar.position.copy(PLACES.hangar);
  hangar.rotation.y = 0.55;
  scene.add(shadowAll(hangar));
  const hangarLight = new THREE.PointLight(0xffd59a, 0, 45, 1.5);
  hangarLight.position.set(PLACES.hangar.x, 10, PLACES.hangar.z);
  scene.add(hangarLight);

  // an original little shuttle: wedge body, swept wings, glass canopy
  const makeShip = (accent) => {
    const ship = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 2.4, 11, 4, 1), flat(0xe9e6df));
    hull.rotation.x = Math.PI / 2;
    hull.rotation.y = Math.PI / 4;
    hull.scale.set(1, 1, 0.55);
    ship.add(hull);
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, -3);
    wingShape.lineTo(6.5, 2.5);
    wingShape.lineTo(6.5, 4);
    wingShape.lineTo(0, 4);
    const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.25, bevelEnabled: false });
    wingGeo.rotateX(Math.PI / 2);
    [-1, 1].forEach((s) => {
      const wing = new THREE.Mesh(wingGeo, flat(accent));
      wing.scale.x = s;
      wing.position.y = -0.4;
      ship.add(wing);
    });
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.25, 2.8, 3), flat(accent));
    fin.position.set(0, 1.4, 3.6);
    fin.rotation.x = -0.4;
    ship.add(fin);
    const canopy = new THREE.Mesh(
      new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x223044, roughness: 0.15, metalness: 0.6 })
    );
    canopy.scale.set(0.9, 0.6, 1.8);
    canopy.position.set(0, 0.5, -1.6);
    ship.add(canopy);
    addGlow(ship, new THREE.Vector3(0, 0, 5.8), 0x7fd4ff, 2.6);
    return shadowAll(ship);
  };
  const shipA = makeShip(0xc2412d);
  shipA.position.set(0, 2.6, 2);
  hangar.add(shipA);
  const shipB = makeShip(0x2d6cc2);
  shipB.position.set(0, 3, 30);
  shipB.rotation.y = Math.PI * 0.85;
  hangar.add(shipB);

  // ---------- mission control ----------
  const control = new THREE.Group();
  let screenTex;
  {
    const building = new THREE.Mesh(new THREE.BoxGeometry(26, 11, 16), flat(0xd8d2c8));
    building.position.y = 5.5;
    control.add(building);
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(26.4, 2.6, 16.4),
      new THREE.MeshStandardMaterial({ color: 0x1f2c3c, emissive: 0x7fc4ff, emissiveIntensity: 0.6, roughness: 0.2, metalness: 0.5 })
    );
    glass.position.y = 7.4;
    glass.userData.windows = true;
    control.add(glass);
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(3, 3.6, 14, 8), flat(0xd8d2c8));
    tower.position.set(8, 7, -2);
    control.add(tower);
    const cab = new THREE.Mesh(
      new THREE.CylinderGeometry(5, 4, 3.4, 8),
      new THREE.MeshStandardMaterial({ color: 0x1f2c3c, emissive: 0x7fc4ff, emissiveIntensity: 0.6, roughness: 0.2, metalness: 0.5, flatShading: true })
    );
    cab.position.set(8, 15.6, -2);
    cab.userData.windows = true;
    control.add(cab);
    const capTop = new THREE.Mesh(new THREE.CylinderGeometry(5.4, 5.2, 0.6, 8), darkMetal);
    capTop.position.set(8, 17.6, -2);
    control.add(capTop);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 7, 5), darkMetal);
    mast.position.set(8, 21.4, -2);
    control.add(mast);
    addGlow(control, new THREE.Vector3(8, 25, -2), 0xff3b2f, 3);

    // big screen on a stand, shows the latest post titles
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 512;
    screenTex = new THREE.CanvasTexture(c);
    screenTex.colorSpace = THREE.SRGBColorSpace;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(17, 9, 0.6), darkMetal);
    frame.position.set(-4, 10, 9);
    control.add(frame);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(16, 8), new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false }));
    screen.position.set(-4, 10, 9.32);
    control.add(screen);
    [-10, 2].forEach((x) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.6, 6, 0.6), darkMetal);
      leg.position.set(x, 3, 9);
      control.add(leg);
    });
  }
  control.position.copy(PLACES.control);
  control.rotation.y = -0.5;
  scene.add(shadowAll(control));

  const drawScreen = (titles) => {
    const c = screenTex.image;
    const g = c.getContext("2d");
    g.fillStyle = "#07131c";
    g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = "rgba(127,196,255,0.25)";
    for (let y = 0; y < c.height; y += 6) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(c.width, y);
      g.stroke();
    }
    g.fillStyle = "#7fe0a8";
    g.font = "600 38px ui-monospace, Menlo, Consolas, monospace";
    g.fillText("MISSION LOG // LATEST WRITING", 40, 70);
    g.fillStyle = "#cfe9ff";
    g.font = "30px ui-monospace, Menlo, Consolas, monospace";
    titles.slice(0, 6).forEach((t, i) => {
      const line = t.length > 50 ? t.slice(0, 49) + "…" : t;
      g.fillText(`> ${line}`, 40, 140 + i * 58);
    });
    screenTex.needsUpdate = true;
  };
  drawScreen(opts.titles ?? []);

  // ---------- radar dish ----------
  const radar = new THREE.Group();
  const dishPivot = new THREE.Group();
  {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(3, 4.5, 10, 8), flat(0xd8d2c8));
    base.position.y = 5;
    radar.add(base);
    const yoke = new THREE.Mesh(new THREE.BoxGeometry(3, 3, 3), darkMetal);
    yoke.position.y = 11;
    radar.add(yoke);
    const pts = [];
    for (let i = 0; i <= 12; i++) {
      const r = (i / 12) * 11;
      pts.push(new THREE.Vector2(r, (r * r) / 30));
    }
    const dish = new THREE.Mesh(new THREE.LatheGeometry(pts, 26), flat(0xf1efea, { side: THREE.DoubleSide, metalness: 0.2 }));
    dish.rotation.x = -Math.PI / 2 + 0.6;
    dishPivot.add(dish);
    const feedArm = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 7, 5), darkMetal);
    feedArm.position.set(0, 2.6, -2.2);
    feedArm.rotation.x = 0.6 + Math.PI / 2 - 1.5;
    dishPivot.add(feedArm);
    const feed = new THREE.Mesh(new THREE.ConeGeometry(0.7, 1.6, 8), darkMetal);
    feed.position.set(0, 4.6, -3.4);
    dishPivot.add(feed);
    dishPivot.position.y = 13;
    radar.add(dishPivot);
    addGlow(radar, new THREE.Vector3(0, 0.6, 5), 0x7fe0a8, 2);
  }
  radar.position.copy(PLACES.radar);
  scene.add(shadowAll(radar));

  // ---------- drones circling the base ----------
  const drones = [];
  for (let i = 0; i < 4; i++) {
    const d = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.5, 1.6), darkMetal);
    d.add(body);
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([x, z]) => {
      const rotor = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.08, 10), flat(0x8b9097));
      rotor.position.set(x * 1.1, 0.3, z * 1.1);
      d.add(rotor);
    });
    const blink = addGlow(d, new THREE.Vector3(0, -0.4, 0), i % 2 ? 0x4dff88 : 0xff4d4d, 2.2);
    d.userData = { r: 40 + i * 22, h: 22 + i * 7, speed: 0.12 + i * 0.03, phase: i * 1.7, blink };
    scene.add(d);
    drones.push(d);
  }

  // ---------- particles: steam at the pad and smoke at launch ----------
  const makeCloud = (count, color, size, opacity) => {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3).fill(0);
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ map: dot, color, size, transparent: true, opacity, depthWrite: false, sizeAttenuation: true });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    scene.add(pts);
    const life = new Float32Array(count).fill(-1);
    const vel = new Float32Array(count * 3);
    return { geo, pos, mat, life, vel, count, next: 0 };
  };
  const steam = makeCloud(small ? 60 : 140, 0xf4f1ec, 7, 0.38);
  const smoke = makeCloud(small ? 260 : 650, 0xe9e2d8, 16, 0.55);

  const spawn = (cloud, x, y, z, vx, vy, vz) => {
    const i = cloud.next;
    cloud.next = (cloud.next + 1) % cloud.count;
    cloud.pos.set([x, y, z], i * 3);
    cloud.vel.set([vx, vy, vz], i * 3);
    cloud.life[i] = 0;
  };
  const stepCloud = (cloud, dt, maxLife, drag) => {
    for (let i = 0; i < cloud.count; i++) {
      if (cloud.life[i] < 0) continue;
      cloud.life[i] += dt;
      if (cloud.life[i] > maxLife) {
        cloud.life[i] = -1;
        cloud.pos[i * 3 + 1] = -999;
        continue;
      }
      const k = Math.pow(drag, dt * 60);
      cloud.vel[i * 3] *= k;
      cloud.vel[i * 3 + 2] *= k;
      cloud.vel[i * 3 + 1] = cloud.vel[i * 3 + 1] * k + 0.6 * dt;
      cloud.pos[i * 3] += cloud.vel[i * 3] * dt;
      cloud.pos[i * 3 + 1] += cloud.vel[i * 3 + 1] * dt;
      cloud.pos[i * 3 + 2] += cloud.vel[i * 3 + 2] * dt;
    }
    cloud.geo.attributes.position.needsUpdate = true;
  };
  for (let i = 0; i < steam.count; i++) steam.pos[i * 3 + 1] = -999;
  for (let i = 0; i < smoke.count; i++) smoke.pos[i * 3 + 1] = -999;

  // ---------- theme ----------
  const cur = {};
  const target = {};
  const colorKeys = ["skyTop", "skyHorizon", "skyBottom", "sun", "hemiSky", "hemiGround", "ground", "groundDark", "mountain"];
  const numKeys = ["sunIntensity", "hemiIntensity", "fogNear", "fogFar", "stars", "glow", "windows"];
  const loadTheme = (name, instant) => {
    const t = THEMES[name] ?? THEMES.light;
    colorKeys.forEach((k) => {
      target[k] = new THREE.Color(t[k]);
      if (instant || !cur[k]) cur[k] = target[k].clone();
    });
    numKeys.forEach((k) => {
      target[k] = t[k];
      if (instant || cur[k] === undefined) cur[k] = t[k];
    });
    themeDirty = true;
  };
  let themeDirty = true;
  let lastGroundKey = "";
  const applyTheme = (dt) => {
    if (!themeDirty) return;
    const k = Math.min(1, dt * 2.5);
    let moving = false;
    colorKeys.forEach((key) => {
      cur[key].lerp(target[key], k);
      if (Math.abs(cur[key].r - target[key].r) + Math.abs(cur[key].g - target[key].g) + Math.abs(cur[key].b - target[key].b) > 0.002) moving = true;
    });
    numKeys.forEach((key) => {
      cur[key] += (target[key] - cur[key]) * k;
      if (Math.abs(cur[key] - target[key]) > 0.002) moving = true;
    });
    skyUniforms.top.value.copy(cur.skyTop);
    skyUniforms.horizon.value.copy(cur.skyHorizon);
    skyUniforms.bottom.value.copy(cur.skyBottom);
    skyUniforms.sunColor.value.copy(cur.sun);
    scene.fog.color.copy(cur.skyHorizon);
    scene.fog.near = cur.fogNear;
    scene.fog.far = cur.fogFar;
    hemi.color.copy(cur.hemiSky);
    hemi.groundColor.copy(cur.hemiGround);
    hemi.intensity = cur.hemiIntensity;
    sun.color.copy(cur.sun);
    sun.intensity = cur.sunIntensity;
    mountainMat.color.copy(cur.mountain);
    starMat.opacity = cur.stars;
    padLight.intensity = 60 * Math.max(0, cur.glow - 0.5);
    hangarLight.intensity = 50 * cur.glow;
    scene.traverse((o) => {
      if (o.userData.windows) o.material.emissiveIntensity = cur.windows;
    });
    const gk = cur.ground.getHexString();
    if (gk !== lastGroundKey) {
      paintGround(cur.ground, cur.groundDark);
      lastGroundKey = gk;
    }
    if (!moving) themeDirty = false;
  };

  // ---------- camera tour ----------
  const camPos = new THREE.Vector3();
  const camLook = new THREE.Vector3();
  const fromPos = new THREE.Vector3(), fromLook = new THREE.Vector3();
  const toPos = new THREE.Vector3(), toLook = new THREE.Vector3();
  let tween = null;
  let currentStop = 0;
  let viewShift = 0; // px to shift the view right, so the card does not cover the subject
  let portrait = false;

  const stopPose = (i, outPos, outLook) => {
    const s = STOPS[i];
    outLook.fromArray(s.look);
    outPos.fromArray(s.pos);
    if (portrait) {
      // pull back on tall screens so the subject still fits
      const dir = outPos.clone().sub(outLook);
      outPos.copy(outLook).add(dir.multiplyScalar(1.45));
      outLook.y -= 16;
    }
  };

  const goTo = (i, instant = false) => {
    currentStop = i;
    stopPose(i, toPos, toLook);
    if (instant || reduceMotion) {
      camPos.copy(toPos);
      camLook.copy(toLook);
      tween = null;
      return;
    }
    fromPos.copy(camPos);
    fromLook.copy(camLook);
    const dist = fromPos.distanceTo(toPos);
    tween = { t: 0, dur: THREE.MathUtils.clamp(dist / 45, 1.6, 3.2), lift: Math.min(40, dist * 0.18) };
  };

  // ---------- free flight ----------
  const controls = new OrbitControls(camera, canvas);
  controls.enabled = false;
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minDistance = 18;
  controls.maxDistance = 320;
  controls.maxPolarAngle = Math.PI * 0.47;
  let flying = false;
  const setFlying = (on) => {
    flying = on;
    controls.enabled = on;
    if (on) {
      tween = null;
      controls.target.copy(camLook);
      camera.position.copy(camPos);
      controls.update();
    } else {
      camPos.copy(camera.position);
      camLook.copy(controls.target);
    }
  };

  // ---------- launch ----------
  let launch = null; // { t }
  const launchState = { onChange: null };
  const startLaunch = () => {
    if (launch) return false;
    launch = { t: 0 };
    launchState.onChange?.("launching");
    return true;
  };
  const resetRocket = () => {
    launch = null;
    rocket.position.set(0, rocketBase, 0);
    rocket.rotation.set(0, ROCKET_YAW, 0);
    rocket.visible = true;
    flame.visible = false;
    engineLight.intensity = 0;
    flameGlow.scale.setScalar(0);
    crewArm.rotation.y = 0;
    fuelArm.rotation.y = 0;
    launchState.onChange?.("ready");
  };

  const shake = new THREE.Vector3();
  const updateLaunch = (dt) => {
    if (!launch) return;
    launch.t += dt;
    const t = launch.t;
    const ignite = 2.6;
    // arms swing clear in the first seconds
    const swing = THREE.MathUtils.smoothstep(t, 0, 2.2);
    crewArm.rotation.y = swing * 1.4;
    fuelArm.rotation.y = -swing * 1.5;

    if (t > 0.6) {
      flame.visible = true;
      const power = THREE.MathUtils.smoothstep(t, 0.6, ignite);
      const flick = 0.85 + Math.random() * 0.3;
      flame.scale.set(0.6 + power * 0.5, (0.4 + power * 0.9) * flick, 0.6 + power * 0.5);
      engineLight.intensity = 900 * power * flick;
      flameGlow.scale.setScalar(26 * power * flick);
      // smoke billows sideways along the ground while on the pad, then trails
      const rate = rocket.position.y < 40 ? 260 : 90;
      const n = Math.floor(rate * dt * (small ? 0.4 : 1));
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        if (rocket.position.y < 40) {
          const sp = 10 + Math.random() * 26 * power;
          spawn(smoke, Math.cos(a) * 3, 3 + Math.random() * 2, Math.sin(a) * 3, Math.cos(a) * sp, Math.random() * 3, Math.sin(a) * sp);
        } else {
          spawn(smoke, rocket.position.x + (Math.random() - 0.5) * 2, rocket.position.y - 10, rocket.position.z + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 3, -4, (Math.random() - 0.5) * 3);
        }
      }
      if (!reduceMotion) {
        const s = power * Math.max(0, 1 - Math.max(0, t - ignite) / 9) * 0.35;
        shake.set((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
      }
    }
    if (t > ignite) {
      const k = t - ignite;
      rocket.position.y = rocketBase + 1.6 * k * k + 0.12 * k * k * k;
      // a gentle pitch over as it climbs
      rocket.rotation.z = -THREE.MathUtils.smoothstep(k, 6, 16) * 0.35;
      rocket.position.x = -Math.pow(Math.max(0, k - 6), 2.2) * 0.35;
    }
    if (t > 24) rocket.visible = false;
    if (t > 26) {
      flame.visible = false;
      engineLight.intensity = 0;
    }
    if (t > 32) resetRocket();
  };

  // ---------- resize ----------
  const resize = () => {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    portrait = w / h < 0.9;
    if (viewShift) camera.setViewOffset(w, h, -viewShift, 0, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  };

  // ---------- loop ----------
  const clock = new THREE.Clock();
  let elapsed = 0;
  let running = false;
  const lookTmp = new THREE.Vector3();
  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

  const step = (dt) => {
    elapsed += dt;
    applyTheme(dt);

    // ambient motion
    if (!reduceMotion) {
      dishPivot.rotation.y = elapsed * 0.25;
      drones.forEach((d) => {
        const { r, h, speed, phase, blink } = d.userData;
        const a = elapsed * speed + phase;
        d.position.set(Math.cos(a) * r, h + Math.sin(elapsed * 0.8 + phase) * 1.5, Math.sin(a) * r);
        d.rotation.y = -a;
        blink.material.opacity = Math.sin(elapsed * 6 + phase) > 0.3 ? 1 : 0.15;
      });
      shipB.position.y = 3 + Math.sin(elapsed * 1.2) * 0.4;
    }
    beacon.material.opacity = Math.sin(elapsed * 3) > 0 ? 1 : 0.2;
    glows.forEach((g) => {
      if (g !== flameGlow && g.userData.base) g.material.opacity = Math.min(1, cur.glow) * (g === beacon ? beacon.material.opacity : 1);
    });

    // steam venting off the pad while the rocket waits
    if (!launch && !reduceMotion && Math.random() < dt * 14) {
      const side = Math.random() < 0.5 ? -1 : 1;
      spawn(steam, 1.5 * side, 10 + Math.random() * 18, 0, side * (2 + Math.random() * 2), 1.5, (Math.random() - 0.5) * 1.5);
    }
    stepCloud(steam, dt, 4.5, 0.985);
    updateLaunch(dt);
    stepCloud(smoke, dt, 9, 0.96);

    // camera
    if (flying) {
      controls.update();
    } else {
      if (tween) {
        tween.t += dt / tween.dur;
        const k = ease(Math.min(1, tween.t));
        camPos.lerpVectors(fromPos, toPos, k);
        camPos.y += Math.sin(Math.PI * k) * tween.lift;
        camLook.lerpVectors(fromLook, toLook, k);
        if (tween.t >= 1) tween = null;
      }
      camera.position.copy(camPos);
      lookTmp.copy(camLook);
      // during a launch at the pad, follow the rocket up
      if (launch && currentStop === 0 && !tween) {
        const follow = THREE.MathUtils.smoothstep(launch.t, 2.6, 6);
        lookTmp.lerp(rocket.position.clone().add(new THREE.Vector3(0, 18, 0)), follow * 0.9);
        camera.position.y += follow * Math.min(60, rocket.position.y * 0.08);
      }
      if (!reduceMotion && !tween) {
        camera.position.x += Math.sin(elapsed * 0.12) * 2;
        camera.position.y += Math.sin(elapsed * 0.17) * 0.8;
      }
      camera.position.add(shake);
      camera.lookAt(lookTmp);
    }
    shake.set(0, 0, 0);
    renderer.render(scene, camera);
  };

  // the real loop caps a frame at 50 ms so a slow frame never makes things jump
  const frame = () => step(Math.min(clock.getDelta(), 0.05));

  const start = () => {
    if (running) return;
    running = true;
    clock.getDelta();
    renderer.setAnimationLoop(frame);
  };
  const stop = () => {
    running = false;
    renderer.setAnimationLoop(null);
  };

  loadTheme(opts.theme ?? "light", true);
  goTo(0, true);
  resize();

  return {
    start,
    stop,
    resize,
    goTo,
    setFlying,
    startLaunch,
    launchState,
    setTheme: (name) => loadTheme(name, reduceMotion),
    setViewShift: (px) => {
      viewShift = px;
      resize();
    },
    setTitles: drawScreen,
    // run the world forward by a number of seconds, used when testing
    simulate: (seconds, fps = 30) => {
      for (let i = 0; i < seconds * fps; i++) step(1 / fps);
    },
    get stop_count() {
      return STOPS.length;
    },
  };
}
