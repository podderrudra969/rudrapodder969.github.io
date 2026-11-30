import * as THREE from "three";
import {
  cvs,
  fbm,
  mulberry32,
  noise2D,
  texBranchCutout,
  texFloor,
  texGlow,
  texGrassCutout,
  texLacquer,
  texLeaf,
  texMoon,
  texRidge,
  texRockCutout,
  texRoof,
  texShoji,
  texSky,
  texStone,
  texWall,
  texWisp,
  texWood,
} from "./sanctuaryTextures";

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const sat = (v: number) => clamp(v, 0, 1);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (e0: number, e1: number, x: number) => {
  const t = sat((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const damp = (cur: number, to: number, rate: number, dt: number) =>
  lerp(cur, to, 1 - Math.exp(-rate * dt));

export interface SanctuaryCallbacks {
  onProgress?: (pct: number) => void;
  onReady?: () => void;
  onFallback?: (reason: string) => void;
  onSectionChange?: (index: number) => void;
  onScrollFractionChange?: (fraction: number) => void;
}

export interface SanctuaryController {
  setFocus: (index: number) => void;
  setActive: (active: boolean) => void;
  jumpToSection: (index: number) => void;
  measureAnchors: () => void;
  destroy: () => void;
}

interface GlyphMesh extends THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  userData: { baseY: number };
}

interface WordState {
  glyphs: GlyphMesh[];
  group: THREE.Group | null;
  ink: { xMin: number; xMax: number; cx: number; w: number; asc: number } | null;
  reveal: number;
  rise: number;
}

interface LeafItem {
  x: number;
  z: number;
  y: number;
  fall: number;
  sway: number;
  swayPh: number;
  swayAmp: number;
  spin: number;
  roll: number;
  rollSp: number;
  tilt: number;
  s: number;
}

interface WispItem {
  life: number;
  max: number;
  vx: number;
  vy: number;
  sz: number;
  ph: number;
}

const PODIUM = 7.0;
const STEPS = 40;
const STAIR_Z0 = -11.0;
const STAIR_RUN = 0.55;
const STAIR_W = 8.4;
const TEMPLE_Z = -44;
const WORD_Z = 3.0;
const MOON = { x: 17.9, y: 31.9, z: -72, r: 8.6 };

const LEAF_AHEAD = 11;
const LEAF_SPREAD = 12;
const LEAF_R = 30;
const WISP_D = 3.4;

const CAM = [
  { p: [0.0, 4.05, 13.6], t: [0.0, 6.6, -18.0], fov: 36 },
  { p: [-5.6, 2.35, 11.6], t: [1.2, 5.6, -14.0], fov: 48 },
  { p: [1.2, 3.6, 2.2], t: [-0.6, 7.5, -22.0], fov: 40 },
  { p: [5.2, 2.1, -3.4], t: [-2.6, 7.0, -20.0], fov: 46 },
  { p: [0.0, 7.6, -16.0], t: [0.0, 13.0, -40.0], fov: 42 },
  { p: [0.0, 10.5, -20.0], t: [0.0, 3.0, -34.0], fov: 46 },
] as const;

const QUAD_VS = `varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

function detectSoftwareGl(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const rendererStr = String(
      (ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) ||
        gl.getParameter(gl.RENDERER) ||
        ""
    );
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);
  } catch {
    return false;
  }
}

export function mountSanctuaryEngine(
  canvas: HTMLCanvasElement,
  sectionEls: HTMLElement[],
  callbacks: SanctuaryCallbacks = {}
): SanctuaryController {
  const REDUCE =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const COARSE =
    typeof window !== "undefined" &&
    window.matchMedia("(hover: none)").matches;

  const vpW = () => document.documentElement.clientWidth || window.innerWidth || 1280;
  const vpH = () => document.documentElement.clientHeight || window.innerHeight || 720;

  let destroyed = false;
  let engineActive = true;
  let running = false;
  let rafId = 0;
  let timerId = 0;
  let isSoftwareGl = false;

  const LOW = COARSE;
  let WANT_POST = true;
  let WANT_SHADOW = !LOW;
  let DPR_CAP = LOW ? 1.35 : 1.75;

  const PERF = { scale: 1, acc: 0, n: 0, locked: false };

  let renderer: THREE.WebGLRenderer;
  let scene: THREE.Scene;
  let camera: THREE.PerspectiveCamera;
  let maxAniso = 1;

  const texturesToDispose: THREE.Texture[] = [];
  const geometriesToDispose: THREE.BufferGeometry[] = [];
  const materialsToDispose: THREE.Material[] = [];

  const WORLD: {
    uT: { value: number };
    sky?: THREE.Mesh;
    floor?: THREE.Mesh;
    floorMat?: THREE.MeshStandardMaterial;
    paper?: THREE.MeshBasicMaterial;
    temple?: THREE.Group;
    templeTop?: number;
    hallHalo?: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
    moon?: THREE.Mesh;
    moonHalo?: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
    torii?: THREE.Group;
    lanternPane?: THREE.MeshBasicMaterial;
    lanternLights: THREE.PointLight[];
    lanternGlows: THREE.Mesh[];
    fg: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[];
    haze: THREE.Mesh[];
    embers?: THREE.Points;
    rain?: THREE.LineSegments;
    ripples: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[];
    leaves?: { mesh: THREE.InstancedMesh; list: LeafItem[]; seeded?: boolean };
    key?: THREE.DirectionalLight;
    hallLight?: THREE.PointLight;
    moonLight?: THREE.PointLight;
  } = {
    uT: { value: 0 },
    lanternLights: [],
    lanternGlows: [],
    fg: [],
    haze: [],
    ripples: [],
  };

  const WORD: WordState = {
    glyphs: [],
    group: null,
    ink: null,
    reveal: 0,
    rise: 0,
  };

  const RIG = {
    prog: 0,
    smooth: 0,
    mx: 0,
    my: 0,
    tmx: 0,
    tmy: 0,
    intro: 0,
    focus: -1,
    focusAmt: 0,
  };

  const WISP: {
    list: WispItem[];
    i: number;
    acc: number;
    ex: number;
    ey: number;
    lx: number;
    ly: number;
    idle: number;
    seen: boolean;
    mesh?: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  } = {
    list: [],
    i: 0,
    acc: 0,
    ex: 0,
    ey: 0,
    lx: 0,
    ly: 0,
    idle: 0,
    seen: false,
  };

  const POST: {
    levels: {
      a: THREE.WebGLRenderTarget;
      b: THREE.WebGLRenderTarget;
      w: number;
      h: number;
    }[];
    cam?: THREE.OrthographicCamera;
    quad?: THREE.Mesh<THREE.PlaneGeometry, THREE.Material>;
    qScene?: THREE.Scene;
    up?: THREE.ShaderMaterial;
    scene?: THREE.WebGLRenderTarget;
    bright?: THREE.ShaderMaterial;
    blur?: THREE.ShaderMaterial;
    comp?: THREE.ShaderMaterial;
  } = { levels: [] };

  let curveP: THREE.CatmullRomCurve3;
  let curveT: THREE.CatmullRomCurve3;
  let tmpCam: THREE.PerspectiveCamera;
  let anchors: number[] = [];
  let maxScroll = 1;
  let activeSec = 0;
  let lastScrollFrac = -1;

  let tPrev = 0;
  let clock = 0;
  let fadeIn = 0;
  const INTRO = { t0: 0 };

  const LIB: Record<string, ReturnType<typeof texWood> | ReturnType<typeof texStone> | ReturnType<typeof texRoof> | ReturnType<typeof texLacquer>> = {};
  const lib = <T extends ReturnType<typeof texWood> | ReturnType<typeof texStone> | ReturnType<typeof texRoof> | ReturnType<typeof texLacquer>>(
    k: string,
    f: () => T
  ): T => {
    if (!LIB[k]) LIB[k] = f();
    return LIB[k] as T;
  };
  const wallWood = () => lib("wallWood", () => texWood(3, { boards: 7 }));
  const postWood = () => lib("postWood", () => texWood(29, { boards: 0 }));

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometriesToDispose.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materialsToDispose.push(m);
    return m;
  };

  function tx(
    canvasEl: HTMLCanvasElement,
    o: { wrap?: THREE.Wrapping; repeat?: [number, number]; aniso?: number; srgb?: boolean } = {}
  ): THREE.CanvasTexture {
    const t = new THREE.CanvasTexture(canvasEl);
    t.wrapS = t.wrapT = o.wrap || THREE.ClampToEdgeWrapping;
    if (o.repeat) t.repeat.set(o.repeat[0], o.repeat[1]);
    t.anisotropy = Math.min(o.aniso || 8, maxAniso);
    t.colorSpace = o.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    t.needsUpdate = true;
    texturesToDispose.push(t);
    return t;
  }

  const hdr = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b);

  function surface(
    t: { map: HTMLCanvasElement; normal: HTMLCanvasElement; rough?: HTMLCanvasElement },
    rep: [number, number],
    o: {
      aniso?: number;
      normal?: number;
      color?: THREE.ColorRepresentation;
      roughness?: number;
      metalness?: number;
    } = {}
  ) {
    const wrap = THREE.RepeatWrapping;
    const aniso = o.aniso || 8;
    const m = trackMat(
      new THREE.MeshStandardMaterial({
        map: tx(t.map, { wrap, repeat: rep, aniso }),
        normalMap: tx(t.normal, { wrap, repeat: rep, srgb: false, aniso }),
        normalScale: new THREE.Vector2(
          o.normal === undefined ? 0.8 : o.normal,
          o.normal === undefined ? 0.8 : o.normal
        ),
        color: o.color === undefined ? 0xffffff : o.color,
        roughness: o.roughness === undefined ? 1 : o.roughness,
        metalness: o.metalness === undefined ? 0.02 : o.metalness,
      })
    );
    if (t.rough) {
      m.roughnessMap = tx(t.rough, { wrap, repeat: rep, srgb: false });
    }
    return m;
  }

  function sweepPoly(points: THREE.Vector3[], profile: [number, number][]) {
    const segs = points.length;
    const np = profile.length;
    const pos: number[] = [];
    const nor: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const T = new THREE.Vector3();
    const N = new THREE.Vector3();
    const B = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < segs; i++) {
      const p = points[i];
      const a = points[Math.max(0, i - 1)];
      const b = points[Math.min(segs - 1, i + 1)];
      T.subVectors(b, a).normalize();
      B.crossVectors(T, up).normalize();
      N.crossVectors(B, T).normalize();
      for (let j = 0; j < np; j++) {
        const u = profile[j][0];
        const v = profile[j][1];
        const l = Math.hypot(u, v) || 1;
        pos.push(
          p.x + B.x * u + N.x * v,
          p.y + B.y * u + N.y * v,
          p.z + B.z * u + N.z * v
        );
        nor.push(
          (B.x * u) / l + (N.x * v) / l,
          (B.y * u) / l + (N.y * v) / l,
          (B.z * u) / l + (N.z * v) / l
        );
        uv.push(j / np, i / (segs - 1));
      }
    }
    for (let i = 0; i < segs - 1; i++) {
      for (let j = 0; j < np; j++) {
        const j2 = (j + 1) % np;
        const a = i * np + j;
        const b = i * np + j2;
        const c = (i + 1) * np + j2;
        const d = (i + 1) * np + j;
        idx.push(a, b, c, a, c, d);
      }
    }
    [0, segs - 1].forEach((ring, k) => {
      const base = pos.length / 3;
      const p = points[ring];
      pos.push(p.x, p.y, p.z);
      nor.push(0, 0, k ? 1 : -1);
      uv.push(0.5, 0.5);
      for (let j = 0; j < np; j++) {
        const a = ring * np + j;
        const b = ring * np + ((j + 1) % np);
        if (k) idx.push(base, a, b);
        else idx.push(base, b, a);
      }
    });
    const g = trackGeo(new THREE.BufferGeometry());
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  }

  function roofGeo(
    A: number,
    B: number,
    R: number,
    Hr: number,
    thick: number,
    flare = 0.3
  ) {
    const NX = 52;
    const NZ = 34;
    const e = 1e-3;
    const hAt = (x: number, z: number) => {
      const cx = Math.min(1, Math.abs(x) / A);
      const cz = Math.min(1, Math.abs(z) / B);
      const tx2 = Math.max(0, (Math.abs(x) - R) / Math.max(A - R, 1e-4));
      const t = Math.min(1, Math.max(tx2, cz));
      return (
        Hr * Math.pow(1 - t, 1.45) +
        flare * Hr * smooth(0.72, 1, t) * (0.52 + 0.68 * Math.min(cx, cz))
      );
    };
    const pos: number[] = [];
    const nor: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const N = new THREE.Vector3();
    const VPS = (NX + 1) * (NZ + 1);
    for (let k = 0; k < 2; k++) {
      for (let j = 0; j <= NZ; j++) {
        for (let i = 0; i <= NX; i++) {
          const x = -A + (2 * A * i) / NX;
          const z = -B + (2 * B * j) / NZ;
          N.set(
            -(hAt(x + e, z) - hAt(x - e, z)) / (2 * e),
            1,
            -(hAt(x, z + e) - hAt(x, z - e)) / (2 * e)
          ).normalize();
          if (k) N.negate();
          pos.push(x, hAt(x, z) - (k ? thick : 0), z);
          nor.push(N.x, N.y, N.z);
          uv.push(x * 0.14, z * 0.14);
        }
      }
      for (let j = 0; j < NZ; j++) {
        for (let i = 0; i < NX; i++) {
          const a = k * VPS + j * (NX + 1) + i;
          const b = a + 1;
          const c = a + NX + 2;
          const d = a + NX + 1;
          if (k) idx.push(a, c, b, a, d, c);
          else idx.push(a, b, c, a, c, d);
        }
      }
    }
    const per: [number, number][] = [];
    for (let i = 0; i <= NX; i++) per.push([i, 0]);
    for (let j = 1; j <= NZ; j++) per.push([NX, j]);
    for (let i = NX - 1; i >= 0; i--) per.push([i, NZ]);
    for (let j = NZ - 1; j >= 1; j--) per.push([0, j]);
    const base = pos.length / 3;
    per.forEach((p) => {
      const x = -A + (2 * A * p[0]) / NX;
      const z = -B + (2 * B * p[1]) / NZ;
      const nx = p[0] === 0 ? -1 : p[0] === NX ? 1 : 0;
      const nz = p[1] === 0 ? -1 : p[1] === NZ ? 1 : 0;
      const l = Math.hypot(nx, nz) || 1;
      const y = hAt(x, z);
      pos.push(x, y, z, x, y - thick, z);
      nor.push(nx / l, 0, nz / l, nx / l, 0, nz / l);
      uv.push(0, 0, 0, 1);
    });
    for (let i = 0; i < per.length; i++) {
      const a = base + i * 2;
      const b = a + 1;
      const c = base + ((i + 1) % per.length) * 2;
      const d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
    const g = trackGeo(new THREE.BufferGeometry());
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  }

  function mergeGeos(list: THREE.BufferGeometry[]) {
    let vN = 0;
    let iN = 0;
    list.forEach((g) => {
      vN += g.attributes.position.count;
      iN += g.index ? g.index.count : 0;
    });
    const pos = new Float32Array(vN * 3);
    const nor = new Float32Array(vN * 3);
    const uv = new Float32Array(vN * 2);
    const idx = vN > 65535 ? new Uint32Array(iN) : new Uint16Array(iN);
    let vo = 0;
    let io = 0;
    list.forEach((g) => {
      pos.set(g.attributes.position.array as Float32Array, vo * 3);
      nor.set(g.attributes.normal.array as Float32Array, vo * 3);
      uv.set(g.attributes.uv.array as Float32Array, vo * 2);
      if (g.index) {
        const gi = g.index.array;
        for (let i = 0; i < gi.length; i++) idx[io + i] = gi[i] + vo;
        io += gi.length;
      }
      vo += g.attributes.position.count;
      g.dispose();
    });
    const out = trackGeo(new THREE.BufferGeometry());
    out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    out.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    out.setIndex(new THREE.BufferAttribute(idx, 1));
    return out;
  }

  function initGL() {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !WANT_POST,
      alpha: false,
      powerPreference: "high-performance",
    });

    const gl = renderer.getContext();
    isSoftwareGl = detectSoftwareGl(gl);
    const canFloatRT =
      typeof WebGL2RenderingContext !== "undefined" &&
      gl instanceof WebGL2RenderingContext &&
      Boolean(
        gl.getExtension("EXT_color_buffer_float") ||
          gl.getExtension("EXT_color_buffer_half_float")
      );
    if (isSoftwareGl || !canFloatRT) {
      WANT_POST = false;
    }
    if (isSoftwareGl) {
      WANT_SHADOW = false;
      DPR_CAP = 1;
      PERF.locked = true;
      PERF.scale = 1;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_CAP));
    renderer.setSize(vpW(), vpH(), true);
    renderer.autoClear = false;
    renderer.outputColorSpace = WANT_POST
      ? THREE.LinearSRGBColorSpace
      : THREE.SRGBColorSpace;
    renderer.toneMapping = WANT_POST
      ? THREE.NoToneMapping
      : THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.setClearColor(0x05070a, 1);
    if (WANT_SHADOW) {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    maxAniso = renderer.capabilities.getMaxAnisotropy();
    scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x050a0e, 0.0168);
    scene.background = new THREE.Color(0x060a0d);
    camera = new THREE.PerspectiveCamera(36, vpW() / vpH(), 0.5, 220);
    scene.add(camera);
  }

  function buildLights() {
    scene.add(new THREE.HemisphereLight(0x53838f, 0x060a08, 0.13));

    const key = new THREE.DirectionalLight(0xb6dbe4, 1.22);
    key.position.set(2.6, 21, 2.5);
    key.target.position.set(0, 2.2, -12.5);
    scene.add(key.target);
    if (WANT_SHADOW) {
      key.castShadow = true;
      const S = LOW ? 1024 : 2048;
      key.shadow.mapSize.set(S, S);
      const c = key.shadow.camera;
      c.left = -26;
      c.right = 26;
      c.top = 34;
      c.bottom = -16;
      c.near = 3;
      c.far = 78;
      key.shadow.bias = -0.0012;
      key.shadow.normalBias = 0.035;
      key.shadow.radius = 2.2;
    }
    scene.add(key);
    WORLD.key = key;

    const moonKey = new THREE.DirectionalLight(0xff6a42, 0.52);
    moonKey.position.set(26, 30, -60);
    moonKey.target.position.set(0, 8, -40);
    scene.add(moonKey.target);
    scene.add(moonKey);

    const hallL = new THREE.PointLight(0xff8a26, 2.3, 15, 2);
    hallL.position.set(0, PODIUM + 1.2, TEMPLE_Z + 8.6);
    scene.add(hallL);
    WORLD.hallLight = hallL;

    [-1, 1].forEach((s) => {
      const w = new THREE.PointLight(0xff8420, 2.2, 11, 2);
      w.position.set(s * 11.4, PODIUM + 1.2, TEMPLE_Z + 5.6);
      scene.add(w);
    });

    const moonL = new THREE.PointLight(0xff3a1c, 3.0, 46, 2);
    moonL.position.set(11.0, 17.0, -24.0);
    scene.add(moonL);
    WORLD.moonLight = moonL;

    const fill = new THREE.PointLight(0x86c6d2, 0.95, 30, 2);
    fill.position.set(-1, 13.5, -16.0);
    scene.add(fill);

    const stairL = new THREE.PointLight(0xffa049, 4.2, 17, 2);
    stairL.position.set(0, 7.6, -26.0);
    scene.add(stairL);
  }

  function buildShell() {
    const wallT = texWall();
    const wallMap = tx(wallT.map, {
      wrap: THREE.RepeatWrapping,
      repeat: [4, 1.4],
    });
    const wallNrm = tx(wallT.normal, {
      wrap: THREE.RepeatWrapping,
      repeat: [4, 1.4],
      srgb: false,
    });
    const wallMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: wallMap,
        normalMap: wallNrm,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 0.78,
        metalness: 0.05,
        color: 0x525c60,
      })
    );

    const sky = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(360, 190)),
      trackMat(
        new THREE.MeshBasicMaterial({
          color: hdr(0.6, 0.7, 0.8),
          map: tx(texSky()),
          depthWrite: false,
          fog: false,
          toneMapped: false,
        })
      )
    );
    sky.position.set(0, 62, -108);
    sky.renderOrder = 0;
    scene.add(sky);
    WORLD.sky = sky;

    const ridgeMap = tx(texRidge(), {
      wrap: THREE.RepeatWrapping,
      repeat: [1.7, 1],
    });
    (
      [
        [-90, 13, 300, 26, 0],
        [-63, 9.5, 210, 19, 16],
      ] as const
    ).forEach((r, i) => {
      const m = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(r[2], r[3])),
        trackMat(
          new THREE.MeshBasicMaterial({
            map: i ? tx(texRidge()) : ridgeMap,
            transparent: true,
            color: i ? 0x0a1015 : 0x06090d,
            depthWrite: false,
            fog: false,
          })
        )
      );
      m.position.set(r[4], r[1], r[0]);
      m.renderOrder = 1;
      scene.add(m);
    });

    const fT = texFloor();
    const floorMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: tx(fT.map, {
          wrap: THREE.RepeatWrapping,
          repeat: [7, 7],
          aniso: 16,
        }),
        normalMap: tx(fT.normal, {
          wrap: THREE.RepeatWrapping,
          repeat: [7, 7],
          srgb: false,
          aniso: 16,
        }),
        roughnessMap: fT.rough
          ? tx(fT.rough, {
              wrap: THREE.RepeatWrapping,
              repeat: [3.4, 3.4],
              srgb: false,
            })
          : undefined,
        normalScale: new THREE.Vector2(0.3, 0.3),
        roughness: 0.74,
        metalness: 0.06,
        color: 0x69757a,
      })
    );
    const floor = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(150, 150)),
      floorMat
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, -18);
    floor.receiveShadow = true;
    scene.add(floor);
    WORLD.floor = floor;
    WORLD.floorMat = floorMat;

    const platMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: tx(fT.map, {
          wrap: THREE.RepeatWrapping,
          repeat: [3, 1.2],
          aniso: 16,
        }),
        normalMap: tx(fT.normal, {
          wrap: THREE.RepeatWrapping,
          repeat: [3, 1.2],
          srgb: false,
          aniso: 16,
        }),
        normalScale: new THREE.Vector2(0.18, 0.18),
        roughness: 0.93,
        metalness: 0.02,
        color: 0x58636a,
      })
    );
    const plat = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(42, PODIUM, 24)),
      platMat
    );
    plat.position.set(0, PODIUM / 2, -45);
    plat.receiveShadow = true;
    plat.castShadow = true;
    scene.add(plat);

    const cope = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(43, 0.34, 25)),
      wallMat
    );
    cope.position.set(0, PODIUM - 0.17, -45);
    cope.receiveShadow = true;
    scene.add(cope);

    const treads: THREE.BufferGeometry[] = [];
    const cheeks: THREE.BufferGeometry[] = [];
    for (let i = 0; i < STEPS; i++) {
      const y = (i + 1) * (PODIUM / STEPS);
      const z = STAIR_Z0 - (i + 0.5) * STAIR_RUN;
      const w = STAIR_W + (STEPS - i) * 0.052;
      treads.push(
        new THREE.BoxGeometry(
          w,
          PODIUM / STEPS + 0.04,
          STAIR_RUN + 0.04
        ).translate(0, y - PODIUM / STEPS / 2, z)
      );
      [-1, 1].forEach((s) => {
        cheeks.push(
          new THREE.BoxGeometry(0.9, 1.5, STAIR_RUN + 0.06).translate(
            s * (w / 2 + 0.45),
            y - 0.3,
            z
          )
        );
      });
    }
    const stair = new THREE.Mesh(mergeGeos(treads), platMat);
    stair.receiveShadow = true;
    stair.castShadow = true;
    scene.add(stair);

    const rail = new THREE.Mesh(mergeGeos(cheeks), wallMat);
    rail.receiveShadow = true;
    rail.castShadow = true;
    scene.add(rail);
  }

  function buildTemple() {
    const g = new THREE.Group();
    const timber = surface(wallWood(), [4, 1.6], {
      color: 0x565150,
      normal: 1.5,
    });
    const post = surface(postWood(), [1.1, 1.0], {
      color: 0x8a746d,
      normal: 1.05,
      metalness: 0.03,
    });
    const gold = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x8f6f2e,
        roughness: 0.38,
        metalness: 0.78,
      })
    );
    const rf = lib("roof", () => texRoof());
    const tileMat = surface(rf, [1, 1], {
      color: 0x2b343a,
      roughness: 0.74,
      metalness: 0.1,
      normal: 1.4,
    });
    const paper = trackMat(
      new THREE.MeshBasicMaterial({
        color: hdr(1.06, 0.48, 0.18),
        fog: true,
        toneMapped: false,
      })
    );
    const grid = trackMat(
      new THREE.MeshBasicMaterial({
        map: tx(texShoji()),
        transparent: true,
        depthWrite: false,
        fog: true,
      })
    );
    WORLD.paper = paper;

    function bay(w: number, h: number, x: number, y: number, z: number) {
      const p = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(w, h)), paper);
      p.position.set(x, y, z);
      g.add(p);
      const s = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(w, h)), grid);
      s.position.set(x, y, z + 0.06);
      s.renderOrder = 3;
      g.add(s);
    }

    function brackets(halfW: number, halfD: number, y: number, step: number) {
      const parts: THREE.BufferGeometry[] = [];
      for (let x = -halfW; x <= halfW + 1e-3; x += step) {
        [-halfD, halfD].forEach((dz) => {
          parts.push(
            new THREE.BoxGeometry(0.34, 0.46, 0.34).translate(
              x,
              y,
              TEMPLE_Z + dz
            )
          );
          parts.push(
            new THREE.BoxGeometry(0.92, 0.17, 0.24).translate(
              x,
              y + 0.3,
              TEMPLE_Z + dz
            )
          );
        });
      }
      for (let dz = -halfD + step; dz < halfD - 1e-3; dz += step) {
        [-halfW, halfW].forEach((x) => {
          parts.push(
            new THREE.BoxGeometry(0.34, 0.46, 0.34).translate(
              x,
              y,
              TEMPLE_Z + dz
            )
          );
          parts.push(
            new THREE.BoxGeometry(0.24, 0.17, 0.92).translate(
              x,
              y + 0.3,
              TEMPLE_Z + dz
            )
          );
        });
      }
      const m = new THREE.Mesh(mergeGeos(parts), post);
      m.castShadow = false;
      g.add(m);
    }

    const F = PODIUM;

    const core = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(13.6, 5.0, 8.2)),
      timber
    );
    core.position.set(0, F + 2.5, TEMPLE_Z);
    core.castShadow = true;
    g.add(core);

    for (let i = 0; i < 5; i++) {
      bay(1.55, 2.5, -5.6 + i * 2.8, F + 2.6, TEMPLE_Z + 4.16);
    }
    for (let i = 0; i < 6; i++) {
      const c = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.3, 0.34, 5.0, 14)),
        post
      );
      c.position.set(-7.0 + i * 2.8, F + 2.5, TEMPLE_Z + 4.24);
      c.castShadow = true;
      g.add(c);
    }

    const sill = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(14.6, 0.4, 8.9)),
      post
    );
    sill.position.set(0, F + 0.2, TEMPLE_Z);
    g.add(sill);
    brackets(7.0, 4.4, F + 5.15, 1.4);

    const lower = new THREE.Mesh(
      roofGeo(9.6, 6.4, 3.2, 2.9, 0.4, 0.26),
      tileMat
    );
    lower.position.set(0, F + 5.6, TEMPLE_Z);
    lower.castShadow = true;
    g.add(lower);

    const up = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(10.0, 3.4, 6.0)),
      timber
    );
    up.position.set(0, F + 9.4, TEMPLE_Z);
    up.castShadow = true;
    g.add(up);

    const deck = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(12.4, 0.26, 8.4)),
      post
    );
    deck.position.set(0, F + 7.72, TEMPLE_Z);
    g.add(deck);

    [0.1, 0.94].forEach((dy) =>
      [4.2, -4.2].forEach((dz) => {
        const r = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(12.4, 0.17, 0.17)),
          post
        );
        r.position.set(0, F + 7.85 + dy, TEMPLE_Z + dz);
        g.add(r);
      })
    );
    for (let i = 0; i <= 16; i++) {
      const b = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.1, 1.05, 0.1)),
        post
      );
      b.position.set(-6.2 + i * 0.775, F + 8.42, TEMPLE_Z + 4.2);
      g.add(b);
    }
    for (let i = 0; i < 4; i++) {
      bay(1.0, 1.35, -4.5 + i * 3.0, F + 9.5, TEMPLE_Z + 3.06);
    }

    const plq = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.9, 1.3, 0.16)),
      gold
    );
    plq.position.set(0, F + 9.7, TEMPLE_Z + 3.12);
    g.add(plq);

    const plqIn = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.52, 0.98, 0.18)),
      timber
    );
    plqIn.position.set(0, F + 9.7, TEMPLE_Z + 3.16);
    g.add(plqIn);
    brackets(5.2, 3.3, F + 11.2, 1.3);

    const upper = new THREE.Mesh(
      roofGeo(10.8, 7.2, 3.6, 5.2, 0.48, 0.26),
      tileMat
    );
    upper.position.set(0, F + 11.7, TEMPLE_Z);
    upper.castShadow = true;
    g.add(upper);

    const ridge = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(7.6, 0.6, 1.05)),
      tileMat
    );
    ridge.position.set(0, F + 17.1, TEMPLE_Z);
    g.add(ridge);

    [-1, 1].forEach((s) => {
      const oni = new THREE.Mesh(
        trackGeo(new THREE.ConeGeometry(0.46, 1.15, 4)),
        tileMat
      );
      oni.position.set(s * 3.9, F + 17.6, TEMPLE_Z);
      oni.rotation.y = Math.PI / 4;
      g.add(oni);
    });
    WORLD.templeTop = F + 18.2;

    [-1, 1].forEach((s) => {
      const w = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(7.6, 3.4, 5.2)),
        timber
      );
      w.position.set(s * 10.6, F + 1.7, TEMPLE_Z + 1.4);
      w.castShadow = true;
      g.add(w);
      for (let i = 0; i < 3; i++) {
        bay(1.3, 1.6, s * 10.6 + (i - 1) * 2.4, F + 1.8, TEMPLE_Z + 4.06);
      }
      const r = new THREE.Mesh(
        roofGeo(5.0, 4.0, 1.4, 1.9, 0.32, 0.26),
        tileMat
      );
      r.position.set(s * 10.6, F + 3.4, TEMPLE_Z + 1.4);
      r.castShadow = true;
      g.add(r);
    });

    scene.add(g);
    WORLD.temple = g;

    const spill = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(30, 16)),
      trackMat(
        new THREE.MeshBasicMaterial({
          map: tx(texGlow("rgba(255,150,66,.80)", "rgba(240,96,26,.24)")),
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
          opacity: 0.3,
        })
      )
    );
    spill.position.set(0, F + 3.0, TEMPLE_Z + 5.6);
    spill.renderOrder = 2;
    scene.add(spill);
    WORLD.hallHalo = spill;

    const mist = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(64, 20)),
      trackMat(
        new THREE.MeshBasicMaterial({
          map: tx(texGlow("rgba(150,178,190,.62)", "rgba(104,138,154,.20)")),
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
          opacity: 0.17,
        })
      )
    );
    mist.position.set(0, F - 1.4, TEMPLE_Z + 10);
    mist.renderOrder = 2;
    scene.add(mist);
  }

  function buildMoon() {
    const disc = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(MOON.r * 2, MOON.r * 2)),
      trackMat(
        new THREE.MeshBasicMaterial({
          map: tx(texMoon()),
          color: hdr(3.6, 0.64, 0.61),
          transparent: true,
          depthWrite: false,
          fog: false,
          toneMapped: false,
        })
      )
    );
    disc.position.set(MOON.x, MOON.y, MOON.z);
    disc.renderOrder = 1;
    scene.add(disc);
    WORLD.moon = disc;

    const halo = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(MOON.r * 6.4, MOON.r * 6.4)),
      trackMat(
        new THREE.MeshBasicMaterial({
          map: tx(texGlow("rgba(255,124,112,.90)", "rgba(206,52,48,.26)")),
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
          opacity: 0.44,
        })
      )
    );
    halo.position.set(MOON.x, MOON.y, MOON.z - 0.3);
    halo.renderOrder = 0;
    scene.add(halo);
    WORLD.moonHalo = halo;
  }

  function aspectFix() {
    return clamp((1.62 - vpW() / vpH()) / 1.05, 0, 1);
  }

  function placeMoon() {
    if (!WORLD.moon || !WORLD.moonHalo) return;
    const x = MOON.x * (1 - 0.4 * aspectFix());
    WORLD.moon.position.x = x;
    WORLD.moonHalo.position.x = x;
  }

  function buildTorii() {
    const lac = surface(
      lib("lacquer", () => texLacquer()),
      [2, 2],
      {
        color: hdr(1.72, 1.02, 0.94),
        roughness: 0.92,
        metalness: 0.05,
        normal: 0.75,
      }
    );
    const gold = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x7a5d2a,
        roughness: 0.5,
        metalness: 0.6,
      })
    );
    const g = new THREE.Group();
    const BASE = 0.78;
    const H = 8.2;
    const SPAN = 3.55;

    [-1, 1].forEach((s) => {
      const col = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.3, 0.38, H, 26)),
        lac
      );
      col.position.set(s * SPAN, BASE + H / 2, 0);
      col.castShadow = true;
      g.add(col);
      const foot = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.46, 0.5, 0.52, 26)),
        gold
      );
      foot.position.set(s * SPAN, BASE + 0.26, 0);
      foot.castShadow = true;
      g.add(foot);
      const collar = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.345, 0.345, 0.26, 26)),
        gold
      );
      collar.position.set(s * SPAN, BASE + H - 1.42, 0);
      g.add(collar);
      const br = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.86, 0.3, 0.86)),
        gold
      );
      br.position.set(s * SPAN, BASE + H - 0.72, 0);
      g.add(br);
      const br2 = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.6, 0.52, 0.6)),
        gold
      );
      br2.position.set(s * SPAN, BASE + H - 0.34, 0);
      g.add(br2);
      [-1, 1].forEach((d) => {
        const wing = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.24, 0.7, 0.18)),
          gold
        );
        wing.position.set(s * SPAN + d * 0.4, BASE + H - 0.62, 0.3);
        g.add(wing);
        const wing2 = wing.clone();
        wing2.position.z = -0.3;
        g.add(wing2);
      });
    });

    const nuki = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(9.4, 0.52, 0.46)),
      lac
    );
    nuki.position.set(0, BASE + H - 2.15, 0);
    nuki.castShadow = true;
    g.add(nuki);

    const gak = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.46, 1.22, 0.4)),
      lac
    );
    gak.position.set(0, BASE + H + 0.1, 0);
    g.add(gak);
    const gakG = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.6, 0.18, 0.5)),
      gold
    );
    gakG.position.set(0, BASE + H + 0.68, 0);
    g.add(gakG);

    function beamPath(half: number, rise: number, power: number) {
      const p: THREE.Vector3[] = [];
      for (let i = 0; i <= 26; i++) {
        const u = (i / 26) * 2 - 1;
        p.push(
          new THREE.Vector3(u * half, Math.pow(Math.abs(u), power) * rise, 0)
        );
      }
      return p;
    }

    const shimaki = new THREE.Mesh(
      sweepPoly(beamPath(5.05, 0.4, 2.6), [
        [-0.3, -0.19],
        [0.3, -0.19],
        [0.32, 0.06],
        [0.28, 0.21],
        [-0.28, 0.21],
        [-0.32, 0.06],
      ]),
      lac
    );
    shimaki.position.set(0, BASE + H - 0.52, 0);
    shimaki.castShadow = true;
    g.add(shimaki);

    const kasagi = new THREE.Mesh(
      sweepPoly(beamPath(5.85, 0.62, 2.4), [
        [-0.42, -0.24],
        [0.42, -0.24],
        [0.46, 0.04],
        [0.3, 0.28],
        [-0.3, 0.28],
        [-0.46, 0.04],
      ]),
      lac
    );
    kasagi.position.set(0, BASE + H + 0.96, 0);
    kasagi.castShadow = true;
    g.add(kasagi);

    const cap = new THREE.Mesh(
      sweepPoly(beamPath(5.95, 0.62, 2.4), [
        [-0.48, 0.22],
        [0.48, 0.22],
        [0.48, 0.34],
        [-0.48, 0.34],
      ]),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x120c0c,
          roughness: 0.42,
          metalness: 0.14,
        })
      )
    );
    cap.position.set(0, BASE + H + 0.96, 0);
    g.add(cap);

    const GS = 0.72;
    g.position.set(0, -BASE * GS, -8.6);
    g.scale.setScalar(GS);
    scene.add(g);
    WORLD.torii = g;
  }

  let sharedStoneMat: THREE.MeshStandardMaterial | null = null;
  let sharedDarkMat: THREE.MeshStandardMaterial | null = null;

  function buildLantern(x: number, z: number, s = 1, y = 0) {
    if (!sharedStoneMat) {
      sharedStoneMat = surface(
        lib("granite", () => texStone(17)),
        [1.5, 1.5],
        { color: 0x9aa5a5, metalness: 0, normal: 1.45 }
      );
    }
    if (!sharedDarkMat) {
      sharedDarkMat = surface(postWood(), [0.9, 0.9], {
        color: 0xd8c2b6,
        metalness: 0.1,
        normal: 0.7,
      });
    }
    const g = new THREE.Group();
    const base = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.44, 0.52, 0.26, 20)),
      sharedStoneMat
    );
    base.position.y = 0.13;
    base.castShadow = true;
    g.add(base);

    const post = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.15, 0.18, 1.02, 16)),
      sharedStoneMat
    );
    post.position.y = 0.77;
    post.castShadow = true;
    g.add(post);

    const shelf = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.42, 0.34, 0.13, 20)),
      sharedStoneMat
    );
    shelf.position.y = 1.34;
    shelf.castShadow = true;
    g.add(shelf);

    const box = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.5, 0.5, 0.5)),
      sharedDarkMat
    );
    box.position.y = 1.66;
    box.castShadow = true;
    g.add(box);

    if (!WORLD.lanternPane) {
      WORLD.lanternPane = trackMat(
        new THREE.MeshBasicMaterial({
          color: hdr(2.3, 0.3, 0.085),
          fog: false,
          toneMapped: false,
        })
      );
    }
    (
      [
        [0, 0, 0.256, 0],
        [0, 0, -0.256, Math.PI],
        [0.256, 0, 0, Math.PI / 2],
        [-0.256, 0, 0, -Math.PI / 2],
      ] as const
    ).forEach((p) => {
      const pane = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(0.34, 0.34)),
        WORLD.lanternPane
      );
      pane.position.set(p[0], 1.66, p[2]);
      pane.rotation.y = p[3];
      g.add(pane);
    });

    const roof = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.1, 0.62, 0.34, 4, 1)),
      sharedStoneMat
    );
    roof.position.y = 2.06;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    g.add(roof);

    const brim = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.66, 0.7, 0.07, 4, 1)),
      sharedStoneMat
    );
    brim.position.y = 1.93;
    brim.rotation.y = Math.PI / 4;
    g.add(brim);

    const knob = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.09, 12, 10)),
      sharedStoneMat
    );
    knob.position.y = 2.28;
    g.add(knob);

    const tip = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(0.055, 0.16, 10)),
      sharedStoneMat
    );
    tip.position.y = 2.4;
    g.add(tip);

    const glow = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(3.4, 3.4)),
      trackMat(
        new THREE.MeshBasicMaterial({
          map: tx(texGlow("rgba(255,120,60,.9)", "rgba(255,60,24,.28)")),
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
          opacity: 0.5,
        })
      )
    );
    glow.position.y = 1.66;
    glow.renderOrder = 2;
    g.add(glow);

    const lt = new THREE.PointLight(0xff5a24, 2.6, 9, 2);
    lt.position.set(0, 1.66, 0);
    g.add(lt);
    WORLD.lanternLights.push(lt);
    WORLD.lanternGlows.push(glow);

    g.position.set(x, y, z);
    g.scale.setScalar(s);
    scene.add(g);
    return g;
  }

  function buildMaple(seed: number, x: number, z: number, scale = 1) {
    const rnd = mulberry32(seed);
    const parts: THREE.BufferGeometry[] = [];
    const tips: THREE.Vector3[] = [];
    const M = new THREE.Matrix4();
    const Q = new THREE.Quaternion();
    const UP = new THREE.Vector3(0, 1, 0);
    const dir = new THREE.Vector3();
    const pos = new THREE.Vector3();

    function seg(from: THREE.Vector3, to: THREE.Vector3, r0: number, r1: number) {
      dir.subVectors(to, from);
      const len = dir.length();
      dir.normalize();
      const geo = new THREE.CylinderGeometry(r1, r0, len, 6, 1, true);
      Q.setFromUnitVectors(UP, dir);
      pos.addVectors(from, to).multiplyScalar(0.5);
      M.compose(pos, Q, new THREE.Vector3(1, 1, 1));
      geo.applyMatrix4(M);
      parts.push(geo);
    }

    function branch(
      from: THREE.Vector3,
      dirV: THREE.Vector3,
      len: number,
      rad: number,
      depth: number
    ) {
      const to = from.clone().addScaledVector(dirV, len);
      to.y += len * 0.1;
      seg(from, to, rad, rad * 0.68);
      if (depth >= 4 || len < 0.34) {
        tips.push(to.clone());
        return;
      }
      const n = depth < 2 ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const d = dirV.clone();
        d.x += (rnd() - 0.5) * 1.25;
        d.z += (rnd() - 0.5) * 1.25;
        d.y += 0.3 + rnd() * 0.5;
        d.normalize();
        branch(to, d, len * (0.62 + rnd() * 0.16), rad * 0.66, depth + 1);
      }
    }

    const root = new THREE.Vector3(0, 0, 0);
    seg(root, new THREE.Vector3(0, 1.5, 0), 0.22, 0.16);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + rnd();
      branch(
        new THREE.Vector3(0, 1.5, 0),
        new THREE.Vector3(Math.cos(a) * 0.8, 0.8, Math.sin(a) * 0.8).normalize(),
        1.45,
        0.155,
        0
      );
    }

    const trunk = new THREE.Mesh(
      mergeGeos(parts),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x171413,
          roughness: 0.94,
          metalness: 0.0,
          side: THREE.DoubleSide,
        })
      )
    );
    trunk.castShadow = true;

    const leafGeo = trackGeo(new THREE.PlaneGeometry(0.36, 0.36));
    const leafMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: tx(texLeaf()),
        color: 0x2b0406,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        roughness: 0.86,
        metalness: 0,
        emissive: 0x080000,
        emissiveIntensity: 0.12,
      })
    );
    const per = LOW ? 5 : 9;
    const inst = new THREE.InstancedMesh(leafGeo, leafMat, tips.length * per);
    const m4 = new THREE.Matrix4();
    const e = new THREE.Euler();
    const q2 = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    let k = 0;
    tips.forEach((t) => {
      for (let i = 0; i < per; i++) {
        const p = new THREE.Vector3(
          t.x + (rnd() - 0.5) * 0.95,
          t.y + (rnd() - 0.5) * 0.8,
          t.z + (rnd() - 0.5) * 0.95
        );
        e.set(rnd() * TAU, rnd() * TAU, rnd() * TAU);
        q2.setFromEuler(e);
        const s = 0.7 + rnd() * 0.75;
        sc.set(s, s, s);
        m4.compose(p, q2, sc);
        inst.setMatrixAt(k++, m4);
      }
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = false;
    inst.frustumCulled = false;

    const g = new THREE.Group();
    g.add(trunk);
    g.add(inst);
    g.position.set(x, 0, z);
    g.scale.setScalar(scale);
    g.rotation.y = rnd() * TAU;
    scene.add(g);

    leafMat.onBeforeCompile = (sh) => {
      sh.uniforms.uT = WORLD.uT;
      sh.vertexShader =
        "uniform float uT;\n" +
        sh.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\n" +
            "vec3 wp = (instanceMatrix * vec4(0.0,0.0,0.0,1.0)).xyz;\n" +
            "float ph = wp.x*1.7 + wp.z*1.3 + wp.y*.7;\n" +
            "transformed.x += sin(uT*1.35 + ph)*0.055;\n" +
            "transformed.z += cos(uT*1.05 + ph*1.3)*0.045;\n"
        );
    };
    return g;
  }

  function buildRocks() {
    const mat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x141a1c,
        roughness: 0.46,
        metalness: 0.1,
      })
    );
    const rnd = mulberry32(404);
    const n = noise2D(88);
    const spots = [
      [-6.2, -5.4, 0.95],
      [-7.4, -2.1, 0.7],
      [6.6, -7.2, 0.8],
      [8.0, -4.0, 1.05],
      [-9.0, -8.4, 1.15],
      [9.6, -9.2, 0.9],
      [3.4, -7.8, 0.55],
      [-3.2, -8.6, 0.6],
    ];
    spots.forEach((s, i) => {
      const geo = trackGeo(new THREE.IcosahedronGeometry(s[2], 2));
      const p = geo.attributes.position;
      for (let v = 0; v < p.count; v++) {
        const vx = p.getX(v);
        const vy = p.getY(v);
        const vz = p.getZ(v);
        const d =
          1 +
          0.34 * fbm(n, vx * 1.6 + i * 7, vz * 1.6 + vy, 3, 2.2, 0.5);
        p.setXYZ(v, vx * d, vy * d * 0.68, vz * d);
      }
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat);
      m.position.set(s[0], s[2] * 0.3, s[1]);
      m.rotation.set(rnd(), rnd() * TAU, rnd() * 0.4);
      m.castShadow = true;
      m.receiveShadow = true;
      scene.add(m);
    });
  }

  function cutoutMaterial(canvasEl: HTMLCanvasElement, sway: number) {
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        map: tx(canvasEl, { aniso: 16 }),
        transparent: true,
        depthWrite: true,
        alphaTest: 0.012,
        side: THREE.DoubleSide,
        fog: true,
        color: 0xffffff,
      })
    );
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uT = WORLD.uT;
      sh.uniforms.uSway = { value: sway || 0.07 };
      sh.vertexShader =
        "uniform float uT;\nuniform float uSway;\n" +
        sh.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\n" +
            "float h = uv.y;\n" +
            "float ph = position.x*0.30;\n" +
            "transformed.x += sin(uT*0.85 + ph)*uSway*h*h;\n" +
            "transformed.y += cos(uT*0.62 + ph*1.7)*uSway*0.35*h*h;\n"
        );
      sh.fragmentShader = sh.fragmentShader.replace(
        "#include <alphatest_fragment>",
        "#ifdef USE_MAP\n" +
          "float feX = smoothstep(0.0, 0.11, vMapUv.x) * (1.0 - smoothstep(0.89, 1.0, vMapUv.x));\n" +
          "float feY = smoothstep(0.0, 0.07, vMapUv.y);\n" +
          "diffuseColor.a *= feX * feY;\n" +
          "#endif\n" +
          "#include <alphatest_fragment>"
      );
    };
    return mat;
  }

  function buildForeground() {
    const layers: [string, HTMLCanvasElement, number, number, number, number, number, number][] =
      [
        [
          "grassFar",
          texGrassCutout(101, {
            crest: 0.3,
            peak: 0.46,
            wide: 0.42,
            blades: 11000,
            len: 34,
            warm: 0.7,
            crest2: 0.46,
            crest3: 0.4,
          }),
          -3.4,
          2.85,
          -0.4,
          24,
          12,
          0.04,
        ],
        [
          "rockLeft",
          texRockCutout(404, {
            blobs: [
              [0.24, 0.78, 0.48, 0.38],
              [0.58, 0.94, 0.46, 0.3],
              [0.84, 1.06, 0.42, 0.28],
            ],
          }),
          -7.2,
          2.55,
          1.8,
          17,
          11.3,
          0.01,
        ],
        [
          "grassMid",
          texGrassCutout(202, {
            crest: 0.6,
            peak: 0.55,
            wide: 0.4,
            blades: 13000,
            len: 40,
            warm: 0.95,
            crest2: -0.44,
            crest3: 0.34,
          }),
          3.9,
          2.86,
          3.6,
          15,
          7.5,
          0.062,
        ],
        [
          "grassNear",
          texGrassCutout(303, {
            crest: 0.42,
            peak: 0.62,
            wide: 0.48,
            blades: 16000,
            len: 50,
            warm: 0.85,
            crest2: 0.42,
            crest3: 0.44,
          }),
          -1.9,
          2.92,
          5.6,
          12,
          6,
          0.092,
        ],
        ["bough", texBranchCutout(505), 4.6, 2.95, 6.4, 13, 8.7, 0.045],
        [
          "rockNear",
          texRockCutout(606, {
            blobs: [
              [0.18, 0.86, 0.54, 0.44],
              [0.54, 1.02, 0.5, 0.36],
              [0.86, 0.92, 0.4, 0.32],
            ],
          }),
          -6.6,
          1.7,
          6.0,
          9,
          6,
          0.008,
        ],
      ];

    WORLD.fg = [];
    layers.forEach((L) => {
      const m = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(L[5], L[6], 12, 12)),
        cutoutMaterial(L[1], L[7])
      );
      m.position.set(L[2], L[3], L[4]);
      m.renderOrder = 20 + WORLD.fg.length;
      m.name = L[0];
      m.frustumCulled = false;
      m.layers.set(1);
      scene.add(m);
      WORLD.fg.push(m);
    });
  }

  function buildWordmark() {
    const SZ = 240;
    const TRACK = 0.095;
    const PAD = 24;
    const m = cvs(4, 4).getContext("2d")!;
    const fontStr = `600 ${SZ}px Onest, "Plus Jakarta Sans", sans-serif`;
    m.font = fontStr;
    m.textBaseline = "alphabetic";
    m.textAlign = "left";

    const word = "RUDRA EDITS";
    const gl: {
      ch: string;
      adv: number;
      asc: number;
      desc: number;
      l: number;
      r: number;
      pen: number;
    }[] = [];

    let pen = 0;
    let ascMax = 0;
    let descMax = 0;
    let xMin = 1e9;
    let xMax = -1e9;

    for (const ch of word) {
      const t = m.measureText(ch);
      if (ch === " ") {
        pen += t.width + TRACK * SZ * 0.7;
        continue;
      }
      const g = {
        ch,
        adv: t.width,
        asc: t.actualBoundingBoxAscent || SZ * 0.72,
        desc: t.actualBoundingBoxDescent || SZ * 0.12,
        l: t.actualBoundingBoxLeft || 0,
        r: t.actualBoundingBoxRight || t.width,
        pen,
      };
      gl.push(g);
      ascMax = Math.max(ascMax, g.asc);
      descMax = Math.max(descMax, g.desc);
      xMin = Math.min(xMin, pen - g.l);
      xMax = Math.max(xMax, pen + g.r);
      pen += t.width + TRACK * SZ;
    }

    const group = new THREE.Group();
    WORD.glyphs = [];
    gl.forEach((g) => {
      const cw = Math.ceil(g.l + g.r) + PAD * 2;
      const chh = Math.ceil(g.asc + g.desc) + PAD * 2;
      const c = cvs(cw, chh);
      const x = c.getContext("2d")!;
      x.font = fontStr;
      x.textBaseline = "alphabetic";
      x.textAlign = "left";
      const gy0 = PAD + g.asc - ascMax;
      const gy1 = PAD + g.asc + descMax * 0.4;
      const grad = x.createLinearGradient(0, gy0, 0, gy1);
      grad.addColorStop(0, "rgb(226,236,229)");
      grad.addColorStop(0.52, "rgb(198,214,203)");
      grad.addColorStop(1, "rgb(150,170,157)");
      x.fillStyle = grad;
      x.fillText(g.ch, PAD + g.l, PAD + g.asc);

      const mesh = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(cw, chh)),
        trackMat(
          new THREE.MeshBasicMaterial({
            map: tx(c, { aniso: 16 }),
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            fog: true,
            opacity: 1,
          })
        )
      ) as GlyphMesh;
      mesh.position.set(g.pen + (g.r - g.l) / 2, (g.asc - g.desc) / 2, 0);
      mesh.renderOrder = 12;
      mesh.frustumCulled = false;
      mesh.layers.set(2);
      mesh.userData = { baseY: mesh.position.y };
      group.add(mesh);
      WORD.glyphs.push(mesh);
    });

    group.position.z = WORD_Z;
    scene.add(group);
    WORD.group = group;
    WORD.ink = { xMin, xMax, cx: (xMin + xMax) / 2, w: Math.max(1, xMax - xMin), asc: ascMax };
  }

  function buildAtmosphere() {
    const hazeTex = tx(
      texGlow("rgba(160,205,210,.55)", "rgba(110,165,175,.18)")
    );
    WORLD.haze = [];
    const rnd = mulberry32(66);
    for (let i = 0; i < (LOW ? 4 : 6); i++) {
      const s = 12 + rnd() * 15;
      const h = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(s, s * 0.55)),
        trackMat(
          new THREE.MeshBasicMaterial({
            map: hazeTex,
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            fog: false,
            opacity: 0.05 + rnd() * 0.07,
          })
        )
      );
      h.position.set((rnd() - 0.5) * 44, 1.5 + rnd() * 10, -38 + rnd() * 40);
      h.renderOrder = 4;
      h.userData = { sp: 0.06 + rnd() * 0.12, ph: rnd() * TAU, x0: h.position.x };
      scene.add(h);
      WORLD.haze.push(h);
    }

    const N = LOW ? 220 : 460;
    const pos = new Float32Array(N * 3);
    const seed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (rnd() - 0.5) * 30;
      pos[i * 3 + 1] = rnd() * 11;
      pos[i * 3 + 2] = -26 + rnd() * 36;
      seed[i] = rnd();
    }
    const g = trackGeo(new THREE.BufferGeometry());
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    const emb = new THREE.Points(
      g,
      trackMat(
        new THREE.ShaderMaterial({
          uniforms: {
            uT: WORLD.uT,
            uTex: {
              value: tx(
                texGlow("rgba(255,190,140,1)", "rgba(255,120,60,.35)")
              ),
            },
            uSize: { value: vpH() * 0.5 },
          },
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          vertexShader:
            "attribute float aSeed; uniform float uT; uniform float uSize; varying float vA;\n" +
            "void main(){ vec3 p=position;\n" +
            " p.y = mod(p.y + uT*(0.14+aSeed*0.28), 11.5);\n" +
            " p.x += sin(uT*0.36 + aSeed*22.0)*0.85;\n" +
            " p.z += cos(uT*0.29 + aSeed*17.0)*0.7;\n" +
            " vec4 mv = modelViewMatrix * vec4(p,1.0);\n" +
            " vA = (0.25+aSeed*0.75) * smoothstep(11.5,7.0,p.y) * smoothstep(0.0,1.4,p.y);\n" +
            " gl_PointSize = uSize*(0.010+aSeed*0.020)/max(-mv.z,0.6);\n" +
            " gl_Position = projectionMatrix * mv; }",
          fragmentShader:
            "uniform sampler2D uTex; varying float vA;\n" +
            "void main(){ vec4 t=texture2D(uTex, gl_PointCoord);\n" +
            " gl_FragColor = vec4(t.rgb*vec3(1.6,0.78,0.42), t.a*vA*0.75); }",
        })
      )
    );
    emb.frustumCulled = false;
    emb.renderOrder = 5;
    scene.add(emb);
    WORLD.embers = emb;

    if (!LOW && !isSoftwareGl) {
      const D = 900;
      const rp = new Float32Array(D * 2 * 3);
      const rt = new Float32Array(D * 2);
      const rs = new Float32Array(D * 2);
      const rl = new Float32Array(D * 2);
      for (let i = 0; i < D; i++) {
        const x = (rnd() - 0.5) * 40;
        const z = -30 + rnd() * 34;
        const y = rnd() * 17;
        const sp = 7 + rnd() * 9;
        const ln = 0.3 + rnd() * 0.55;
        for (let k = 0; k < 2; k++) {
          const o = (i * 2 + k) * 3;
          rp[o] = x;
          rp[o + 1] = y;
          rp[o + 2] = z;
          rt[i * 2 + k] = k;
          rs[i * 2 + k] = sp;
          rl[i * 2 + k] = ln;
        }
      }
      const rg = trackGeo(new THREE.BufferGeometry());
      rg.setAttribute("position", new THREE.BufferAttribute(rp, 3));
      rg.setAttribute("aTop", new THREE.BufferAttribute(rt, 1));
      rg.setAttribute("aSpeed", new THREE.BufferAttribute(rs, 1));
      rg.setAttribute("aLen", new THREE.BufferAttribute(rl, 1));
      const rain = new THREE.LineSegments(
        rg,
        trackMat(
          new THREE.ShaderMaterial({
            uniforms: { uT: WORLD.uT },
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            vertexShader:
              "attribute float aTop; attribute float aSpeed; attribute float aLen; uniform float uT; varying float vA;\n" +
              "void main(){ vec3 p=position;\n" +
              " float y = mod(p.y - uT*aSpeed, 17.0);\n" +
              " p.y = y + aTop*aLen;\n" +
              " vA = smoothstep(0.0,3.0,y)*smoothstep(17.0,11.0,y);\n" +
              " gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.0); }",
            fragmentShader:
              "varying float vA;\nvoid main(){ gl_FragColor = vec4(0.55,0.74,0.82, vA*0.024); }",
          })
        )
      );
      rain.frustumCulled = false;
      rain.renderOrder = 6;
      rain.layers.set(1);
      scene.add(rain);
      WORLD.rain = rain;
    }

    const ringC = cvs(256, 256);
    const rx2 = ringC.getContext("2d")!;
    const rg2 = rx2.createRadialGradient(128, 128, 84, 128, 128, 128);
    rg2.addColorStop(0, "rgba(255,255,255,0)");
    rg2.addColorStop(0.62, "rgba(255,255,255,.55)");
    rg2.addColorStop(0.86, "rgba(255,255,255,.22)");
    rg2.addColorStop(1, "rgba(255,255,255,0)");
    rx2.fillStyle = rg2;
    rx2.fillRect(0, 0, 256, 256);
    const ringTex = tx(ringC);
    WORLD.ripples = [];
    for (let i = 0; i < (LOW ? 6 : 13); i++) {
      const r = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(1, 1)),
        trackMat(
          new THREE.MeshBasicMaterial({
            map: ringTex,
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            fog: true,
            opacity: 0,
          })
        )
      );
      r.rotation.x = -Math.PI / 2;
      r.renderOrder = 7;
      r.layers.set(1);
      r.userData = {
        t: rnd() * 4,
        x: (rnd() - 0.5) * 22,
        z: -8 + rnd() * 22,
        sp: 0.5 + rnd() * 0.5,
      };
      scene.add(r);
      WORLD.ripples.push(r);
    }
  }

  function buildLeafFall() {
    const N = LOW || isSoftwareGl ? 110 : 260;
    const mat = trackMat(
      new THREE.MeshStandardMaterial({
        map: tx(texLeaf()),
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        color: 0x40080a,
        roughness: 0.84,
        metalness: 0,
        emissive: 0x780200,
        emissiveIntensity: 0.72,
      })
    );
    const inst = new THREE.InstancedMesh(
      trackGeo(new THREE.PlaneGeometry(0.4, 0.4)),
      mat,
      N
    );
    inst.frustumCulled = false;
    inst.renderOrder = 5;
    inst.castShadow = inst.receiveShadow = false;
    inst.layers.set(1);
    const rnd = mulberry32(404);
    const list: LeafItem[] = [];
    for (let i = 0; i < N; i++) {
      list.push({
        x: (rnd() - 0.5) * 2 * LEAF_R,
        z: (rnd() - 0.5) * 2 * LEAF_R,
        y: rnd() * 26,
        fall: 0.5 + rnd() * 0.9,
        sway: 0.45 + rnd() * 1.5,
        swayPh: rnd() * TAU,
        swayAmp: 0.3 + rnd() * 0.95,
        spin: (rnd() - 0.5) * 2.6,
        roll: rnd() * TAU,
        rollSp: 0.5 + rnd() * 2.0,
        tilt: rnd() * TAU,
        s: 0.55 + rnd() * 0.9,
      });
    }
    scene.add(inst);
    WORLD.leaves = { mesh: inst, list };
  }

  const LEAF_M = new THREE.Matrix4();
  const LEAF_Q = new THREE.Quaternion();
  const LEAF_E = new THREE.Euler();
  const LEAF_P = new THREE.Vector3();
  const LEAF_S = new THREE.Vector3();
  const LEAF_F = new THREE.Vector3();

  function updateLeaves(dt: number) {
    const LV = WORLD.leaves;
    if (!LV) return;
    const cy = camera.position.y;
    const L = LV.list;
    camera.getWorldDirection(LEAF_F);
    LEAF_F.y = 0;
    if (LEAF_F.lengthSq() < 1e-6) LEAF_F.set(0, 0, -1);
    else LEAF_F.normalize();
    const fx = camera.position.x + LEAF_F.x * LEAF_AHEAD;
    const fz = camera.position.z + LEAF_F.z * LEAF_AHEAD;
    const seed = !LV.seeded;
    LV.seeded = true;

    for (let i = 0; i < L.length; i++) {
      const l = L[i];
      l.y -= l.fall * dt;
      l.roll += l.rollSp * dt;
      l.tilt += l.spin * dt;
      if (seed || l.y < cy - 10) {
        l.y = seed ? cy - 10 + Math.random() * 26 : cy + 16;
        const a = Math.random() * TAU;
        const r = Math.sqrt(Math.random()) * LEAF_SPREAD;
        l.x = fx + Math.cos(a) * r;
        l.z = fz + Math.sin(a) * r;
      }
      const cx = camera.position.x;
      const cz = camera.position.z;
      if (l.x - cx > LEAF_R) l.x -= 2 * LEAF_R;
      else if (l.x - cx < -LEAF_R) l.x += 2 * LEAF_R;
      if (l.z - cz > LEAF_R) l.z -= 2 * LEAF_R;
      else if (l.z - cz < -LEAF_R) l.z += 2 * LEAF_R;

      const sw = Math.sin(clock * l.sway + l.swayPh);
      LEAF_P.set(
        l.x + sw * l.swayAmp,
        l.y,
        l.z + Math.cos(clock * l.sway * 0.7 + l.swayPh) * l.swayAmp * 0.6
      );
      LEAF_E.set(l.roll, l.tilt, sw * 0.55);
      LEAF_Q.setFromEuler(LEAF_E);
      LEAF_S.setScalar(l.s);
      LEAF_M.compose(LEAF_P, LEAF_Q, LEAF_S);
      LV.mesh.setMatrixAt(i, LEAF_M);
    }
    LV.mesh.instanceMatrix.needsUpdate = true;
  }

  function buildWisps() {
    if (COARSE) return;
    const N = LOW ? 90 : 190;
    const g = trackGeo(new THREE.BufferGeometry());
    g.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(N * 3), 3)
    );
    g.setAttribute("aA", new THREE.BufferAttribute(new Float32Array(N), 1));
    g.setAttribute("aS", new THREE.BufferAttribute(new Float32Array(N), 1));
    const pts = new THREE.Points(
      g,
      trackMat(
        new THREE.ShaderMaterial({
          uniforms: { uTex: { value: tx(texWisp()) }, uPx: { value: vpH() } },
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          depthTest: false,
          fog: false,
          vertexShader:
            "attribute float aA; attribute float aS;\n" +
            "uniform float uPx; varying float vA;\n" +
            "void main(){ vA = aA;\n" +
            " vec4 mv = modelViewMatrix * vec4(position,1.0);\n" +
            " gl_PointSize = uPx * aS / max(-mv.z, 0.4);\n" +
            " gl_Position = projectionMatrix * mv; }",
          fragmentShader:
            "uniform sampler2D uTex; varying float vA;\n" +
            "void main(){ if (vA <= 0.0) discard;\n" +
            " vec4 t = texture2D(uTex, gl_PointCoord);\n" +
            " gl_FragColor = vec4(t.rgb, t.a * vA); }",
        })
      )
    );
    pts.frustumCulled = false;
    pts.renderOrder = 9;
    pts.layers.set(1);
    camera.add(pts);
    WISP.mesh = pts;
    WISP.list = [];
    for (let i = 0; i < N; i++) {
      WISP.list.push({ life: 0, max: 1, vx: 0, vy: 0, sz: 0, ph: 0 });
    }
  }

  function wispPoint(nx: number, ny: number): [number, number] {
    const hh = Math.tan((camera.fov * Math.PI) / 360) * WISP_D;
    return [nx * hh * camera.aspect, ny * hh];
  }

  function updateWisps(dt: number) {
    if (!WISP.mesh) return;
    const g = WISP.mesh.geometry;
    const P = g.attributes.position.array as Float32Array;
    const A = g.attributes.aA.array as Float32Array;
    const S = g.attributes.aS.array as Float32Array;
    const L = WISP.list;
    const N = L.length;

    const pt = wispPoint(RIG.tmx, RIG.tmy);
    if (!WISP.seen) {
      WISP.ex = WISP.lx = pt[0];
      WISP.ey = WISP.ly = pt[1];
      WISP.seen = true;
    }
    WISP.ex = damp(WISP.ex, pt[0], 16, dt);
    WISP.ey = damp(WISP.ey, pt[1], 16, dt);

    const dx = WISP.ex - WISP.lx;
    const dy = WISP.ey - WISP.ly;
    const moved = Math.hypot(dx, dy);
    const ang = moved > 1e-5 ? Math.atan2(dy, dx) : 0;

    const spawn = (x: number, y: number, a: number, weak: number) => {
      const i = WISP.i;
      WISP.i = (i + 1) % N;
      const w = L[i];
      const k = i * 3;
      const j = 0.032;
      P[k] = x + (Math.random() - 0.5) * j;
      P[k + 1] = y + (Math.random() - 0.5) * j;
      P[k + 2] = -WISP_D + (Math.random() - 0.5) * 0.14;
      const sp = 0.05 + Math.random() * 0.12;
      const th = a + Math.PI + (Math.random() - 0.5) * 1.4;
      w.vx = Math.cos(th) * sp;
      w.vy = Math.sin(th) * sp + 0.02 + Math.random() * 0.04;
      w.max = (0.45 + Math.random() * 0.85) * weak;
      w.life = w.max;
      w.sz = (0.04 + Math.random() * 0.075) * (0.65 + 0.35 * weak);
      w.ph = Math.random() * TAU;
    };

    const STEP = 0.022;
    WISP.acc += moved;
    if (WISP.acc >= STEP) {
      const n = Math.min(8, Math.floor(WISP.acc / STEP));
      for (let m = 0; m < n; m++) {
        const u = (m + 1) / n;
        spawn(WISP.lx + dx * u, WISP.ly + dy * u, ang, 1);
      }
      WISP.acc -= n * STEP;
    } else if (moved < 0.002) {
      WISP.idle += dt;
      if (WISP.idle > 0.11) {
        WISP.idle = 0;
        spawn(WISP.ex, WISP.ey, Math.random() * TAU, 0.55);
      }
    }
    WISP.lx = WISP.ex;
    WISP.ly = WISP.ey;

    for (let i = 0; i < N; i++) {
      const w = L[i];
      if (w.life <= 0) {
        A[i] = 0;
        continue;
      }
      w.life -= dt;
      if (w.life <= 0) {
        A[i] = 0;
        continue;
      }
      const t = 1 - w.life / w.max;
      const k = i * 3;
      const sw = clock * 2.2 + w.ph;
      P[k] += (w.vx + Math.sin(sw) * 0.04) * dt;
      P[k + 1] += (w.vy + Math.cos(sw * 0.8) * 0.03) * dt;
      w.vx *= Math.exp(-1.5 * dt);
      w.vy *= Math.exp(-1.2 * dt);
      A[i] = smooth(0, 0.14, t) * Math.pow(1 - t, 1.55) * 0.62;
      S[i] = w.sz * (1 - t * 0.55);
    }
    g.attributes.position.needsUpdate = true;
    g.attributes.aA.needsUpdate = true;
    g.attributes.aS.needsUpdate = true;
  }

  function initPost() {
    POST.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    POST.up = trackMat(
      new THREE.ShaderMaterial({
        uniforms: { tS: { value: null }, uAmt: { value: 1 } },
        vertexShader: QUAD_VS,
        fragmentShader:
          "uniform sampler2D tS; uniform float uAmt; varying vec2 vUv;\nvoid main(){ gl_FragColor = vec4(texture2D(tS,vUv).rgb*uAmt, 1.0); }",
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      })
    );
    const quad = new THREE.Mesh<THREE.PlaneGeometry, THREE.Material>(
      trackGeo(new THREE.PlaneGeometry(2, 2)),
      POST.up
    );
    quad.frustumCulled = false;
    POST.quad = quad;
    POST.qScene = new THREE.Scene();
    POST.qScene.add(quad);
    if (!WANT_POST) return;
    const w = renderer.domElement.width;
    const h = renderer.domElement.height;
    const O: THREE.RenderTargetOptions = {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.HalfFloatType,
      depthBuffer: false,
      stencilBuffer: false,
    };
    POST.scene = new THREE.WebGLRenderTarget(w, h, {
      ...O,
      depthBuffer: true,
      samples: !LOW && (renderer.capabilities.maxSamples || 0) >= 2 ? 2 : 0,
    });
    let lw = Math.max(2, w >> 1);
    let lh = Math.max(2, h >> 1);
    for (let i = 0; i < 4; i++) {
      POST.levels.push({
        a: new THREE.WebGLRenderTarget(lw, lh, O),
        b: new THREE.WebGLRenderTarget(lw, lh, O),
        w: lw,
        h: lh,
      });
      lw = Math.max(2, lw >> 1);
      lh = Math.max(2, lh >> 1);
    }
    POST.bright = trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          tS: { value: null },
          uThr: { value: 0.86 },
          uKnee: { value: 0.5 },
        },
        vertexShader: QUAD_VS,
        fragmentShader:
          "uniform sampler2D tS; uniform float uThr; uniform float uKnee; varying vec2 vUv;\n" +
          "void main(){ vec3 c = texture2D(tS, vUv).rgb;\n" +
          " float l = dot(c, vec3(0.2126,0.7152,0.0722));\n" +
          " float k = smoothstep(uThr, uThr+uKnee, l);\n" +
          " gl_FragColor = vec4(c*k, 1.0); }",
      })
    );
    POST.blur = trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          tS: { value: null },
          uDir: { value: new THREE.Vector2(1, 0) },
        },
        vertexShader: QUAD_VS,
        fragmentShader:
          "uniform sampler2D tS; uniform vec2 uDir; varying vec2 vUv;\n" +
          "void main(){ vec3 c = texture2D(tS, vUv).rgb * 0.2270270270;\n" +
          " c += texture2D(tS, vUv + uDir*1.3846153846).rgb * 0.3162162162;\n" +
          " c += texture2D(tS, vUv - uDir*1.3846153846).rgb * 0.3162162162;\n" +
          " c += texture2D(tS, vUv + uDir*3.2307692308).rgb * 0.0702702703;\n" +
          " c += texture2D(tS, vUv - uDir*3.2307692308).rgb * 0.0702702703;\n" +
          " gl_FragColor = vec4(c, 1.0); }",
      })
    );
    POST.comp = trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          tS: { value: null },
          tB: { value: null },
          uRes: { value: new THREE.Vector2(w, h) },
          uT: { value: 0 },
          uBloom: { value: 0.34 },
          uCA: { value: 1 },
          uGrain: { value: 0.008 },
          uVig: { value: 1 },
          uExp: { value: 0.62 },
          uFade: { value: 1 },
          uSat: { value: 1.05 },
        },
        vertexShader: QUAD_VS,
        fragmentShader:
          "uniform sampler2D tS; uniform sampler2D tB; uniform vec2 uRes;\n" +
          "uniform float uT, uBloom, uCA, uGrain, uVig, uExp, uFade, uSat;\n" +
          "varying vec2 vUv;\n" +
          "vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }\n" +
          "void main(){\n" +
          " vec2 d = vUv - 0.5; float r2 = dot(d,d);\n" +
          " float ca = uCA * (0.30 + r2*2.6) * 0.0013;\n" +
          " vec3 c;\n" +
          " c.r = texture2D(tS, vUv + d*ca).r;\n" +
          " c.g = texture2D(tS, vUv).g;\n" +
          " c.b = texture2D(tS, vUv - d*ca).b;\n" +
          " c += texture2D(tB, vUv).rgb * uBloom;\n" +
          " c *= uExp;\n" +
          " c = aces(c);\n" +
          " float l = dot(c, vec3(0.2126,0.7152,0.0722));\n" +
          " c = mix(vec3(l), c, uSat);\n" +
          " c = mix(c, c*vec3(0.74,1.03,1.11), smoothstep(0.55,0.0,l)*0.80);\n" +
          " c = mix(c, c*vec3(1.035,0.995,0.968), smoothstep(0.50,1.0,l)*0.26);\n" +
          " float v = smoothstep(1.22, 0.26, length(d*vec2(1.0,0.94))*1.42);\n" +
          " c *= mix(1.0, v, uVig);\n" +
          " float g = fract(sin(dot(vUv*uRes + uT*137.0, vec2(12.9898,78.233)))*43758.5453);\n" +
          " c += (g-0.5)*uGrain;\n" +
          " c *= uFade;\n" +
          " vec3 e = pow(max(c,0.0), vec3(1.0/2.2));\n" +
          " e = clamp((e - 0.30) * 1.00 + 0.30, 0.0, 1.0);\n" +
          " gl_FragColor = vec4( e, 1.0 );\n" +
          "}",
      })
    );
  }

  function pass(
    mat: THREE.Material,
    target: THREE.WebGLRenderTarget | null,
    additive = false
  ) {
    if (!POST.quad || !POST.qScene || !POST.cam) return;
    POST.quad.material = mat;
    renderer.setRenderTarget(target);
    if (!additive) renderer.clear(true, false, false);
    renderer.render(POST.qScene, POST.cam);
  }

  function renderPost() {
    if (!POST.scene || !POST.bright || !POST.blur || !POST.up || !POST.comp) return;
    const L = POST.levels;
    POST.bright.uniforms.tS.value = POST.scene.texture;
    pass(POST.bright, L[0].a);
    for (let i = 0; i < L.length; i++) {
      if (i > 0) {
        POST.up.blending = THREE.NoBlending;
        POST.up.uniforms.uAmt.value = 1;
        POST.up.uniforms.tS.value = L[i - 1].a.texture;
        pass(POST.up, L[i].a);
      }
      POST.blur.uniforms.tS.value = L[i].a.texture;
      POST.blur.uniforms.uDir.value.set(1 / L[i].w, 0);
      pass(POST.blur, L[i].b);
      POST.blur.uniforms.tS.value = L[i].b.texture;
      POST.blur.uniforms.uDir.value.set(0, 1 / L[i].h);
      pass(POST.blur, L[i].a);
    }
    POST.up.blending = THREE.AdditiveBlending;
    POST.up.uniforms.uAmt.value = 0.52;
    for (let i = L.length - 1; i > 0; i--) {
      POST.up.uniforms.tS.value = L[i].a.texture;
      pass(POST.up, L[i - 1].a, true);
    }
    POST.comp.uniforms.tS.value = POST.scene.texture;
    POST.comp.uniforms.tB.value = L[0].a.texture;
    pass(POST.comp, null);
  }

  function buildRig() {
    curveP = new THREE.CatmullRomCurve3(
      CAM.map((c) => new THREE.Vector3(c.p[0], c.p[1], c.p[2])),
      false,
      "catmullrom",
      0.42
    );
    curveT = new THREE.CatmullRomCurve3(
      CAM.map((c) => new THREE.Vector3(c.t[0], c.t[1], c.t[2])),
      false,
      "catmullrom",
      0.42
    );
    tmpCam = new THREE.PerspectiveCamera(CAM[0].fov, vpW() / vpH(), 0.5, 220);
    camera.layers.enable(1);
    camera.layers.enable(2);
  }

  const _p = new THREE.Vector3();
  const _t = new THREE.Vector3();
  const _d = new THREE.Vector3();

  function fitAspect(p: THREE.Vector3, t: THREE.Vector3, fov: number) {
    const nf = aspectFix();
    if (nf <= 0) return fov;
    _d.subVectors(p, t).normalize();
    p.addScaledVector(_d, nf * 8.2);
    p.y += nf * 1.1;
    return fov * (1 + nf * 0.4);
  }

  function applyCamera() {
    const N = CAM.length - 1;
    const u = clamp(RIG.smooth / N, 0, 1);
    curveP.getPoint(u, _p);
    curveT.getPoint(u, _t);
    const i = clamp(Math.floor(RIG.smooth), 0, N - 1);
    const f = clamp(RIG.smooth - i, 0, 1);
    let fov = lerp(CAM[i].fov, CAM[i + 1].fov, f);

    fov = fitAspect(_p, _t, fov);

    const io = 1 - RIG.intro;
    _p.z += io * 5.6;
    _p.y += io * 0.65;
    fov += io * 8;

    const par = 1 - smooth(0, 1.6, RIG.smooth) * 0.55;
    _p.x += RIG.mx * 0.62 * par;
    _p.y += RIG.my * 0.34 * par;
    _t.x -= RIG.mx * 0.2 * par;
    _t.y -= RIG.my * 0.12 * par;

    camera.position.copy(_p);
    camera.lookAt(_t);
    if (Math.abs(camera.fov - fov) > 1e-4) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }

  function measureAnchors() {
    maxScroll = Math.max(
      1,
      document.documentElement.scrollHeight - vpH()
    );
    if (!sectionEls.length) {
      anchors = [0];
      return;
    }
    anchors = sectionEls.map((el, i) => {
      if (i === 0) return 0;
      if (i === sectionEls.length - 1) return maxScroll;
      return clamp(
        el.offsetTop + el.offsetHeight * 0.5 - vpH() * 0.5,
        0,
        maxScroll
      );
    });
    for (let i = 1; i < anchors.length; i++) {
      anchors[i] = Math.max(anchors[i], anchors[i - 1] + 1);
    }
  }

  function progressFor(y: number) {
    if (!anchors.length || y <= anchors[0]) return 0;
    for (let i = 0; i < anchors.length - 1; i++) {
      if (y <= anchors[i + 1]) {
        return i + (y - anchors[i]) / Math.max(1, anchors[i + 1] - anchors[i]);
      }
    }
    return anchors.length - 1;
  }

  function layoutWord() {
    if (!WORD.group || !WORD.ink) return;
    const c = CAM[0];
    const hp = new THREE.Vector3(c.p[0], c.p[1], c.p[2]);
    const ht = new THREE.Vector3(c.t[0], c.t[1], c.t[2]);
    tmpCam.fov = fitAspect(hp, ht, c.fov);
    tmpCam.aspect = vpW() / vpH();
    tmpCam.position.copy(hp);
    tmpCam.lookAt(ht);
    tmpCam.updateProjectionMatrix();
    tmpCam.updateMatrixWorld(true);

    const hit = (nx: number, ny: number) => {
      const v = new THREE.Vector3(nx, ny, 0.5)
        .unproject(tmpCam)
        .sub(tmpCam.position)
        .normalize();
      return tmpCam.position
        .clone()
        .addScaledVector(v, (WORD_Z - tmpCam.position.z) / v.z);
    };
    const L = hit(-1, 0);
    const R = hit(1, 0);
    const narrow = vpW() / vpH() < 1.05;
    const fill = narrow ? 0.94 : 0.96;
    const s = ((R.x - L.x) * fill) / WORD.ink.w;
    const base = hit(0, narrow ? -0.16 : -0.56);
    WORD.group.scale.setScalar(s);
    WORD.group.position.set(-WORD.ink.cx * s, base.y, WORD_Z);
    WORD.rise = WORD.ink.asc * s * 1.25;
  }

  function resize() {
    if (destroyed || !renderer || !camera) return;
    const w = vpW();
    const h = vpH();
    const dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP) * PERF.scale;
    const targetPw = Math.max(1, Math.round(w * dpr));
    const targetPh = Math.max(1, Math.round(h * dpr));
    document.documentElement.style.setProperty("--vw", `${w}px`);
    if (
      renderer.domElement.width !== targetPw ||
      renderer.domElement.height !== targetPh
    ) {
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, true);
      const pw = renderer.domElement.width;
      const ph = renderer.domElement.height;
      if (WANT_POST && POST.scene && POST.comp) {
        POST.scene.setSize(pw, ph);
        POST.comp.uniforms.uRes.value.set(pw, ph);
        let lw = Math.max(2, pw >> 1);
        let lh = Math.max(2, ph >> 1);
        POST.levels.forEach((L) => {
          L.a.setSize(lw, lh);
          L.b.setSize(lw, lh);
          L.w = lw;
          L.h = lh;
          lw = Math.max(2, lw >> 1);
          lh = Math.max(2, lh >> 1);
        });
      }
      if (WORLD.embers) {
        (WORLD.embers.material as THREE.ShaderMaterial).uniforms.uSize.value =
          h * renderer.getPixelRatio() * 0.5;
      }
      if (WISP.mesh) {
        WISP.mesh.material.uniforms.uPx.value = h * renderer.getPixelRatio();
      }
    }
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (WANT_SHADOW && WORLD.key) WORLD.key.shadow.needsUpdate = true;
    placeMoon();
    layoutWord();
    measureAnchors();
  }

  function updateWorld(dt: number) {
    WORLD.uT.value = clock;
    RIG.focusAmt = damp(RIG.focusAmt, RIG.focus >= 0 ? 1 : 0, 5, dt);
    const pulse = Math.sin(clock * 0.95) * 0.5 + 0.5;
    const f = RIG.focusAmt;

    if (WORLD.hallHalo) {
      WORLD.hallHalo.material.opacity =
        0.3 + f * 0.14 + Math.sin(clock * 0.5) * 0.02;
    }
    if (WORLD.hallLight) {
      WORLD.hallLight.intensity =
        3.4 * (1 + f * 0.28) * (1 + Math.sin(clock * 0.43) * 0.03);
    }
    if (WORLD.moonHalo) {
      WORLD.moonHalo.material.opacity =
        0.44 + f * 0.1 + Math.sin(clock * 0.34) * 0.03;
    }
    WORLD.lanternLights.forEach((l, i) => {
      l.intensity =
        2.6 *
        (1 + f * 0.5) *
        (0.95 + 0.06 * Math.sin(clock * (1.1 + i * 0.25) + i * 2.1) + 0.04 * pulse);
    });
    WORLD.lanternGlows.forEach((g) => {
      g.quaternion.copy(camera.quaternion);
    });
    WORLD.haze.forEach((h) => {
      const u = h.userData as { sp: number; ph: number; x0: number };
      h.position.x = u.x0 + Math.sin(clock * u.sp + u.ph) * 5.5;
      h.quaternion.copy(camera.quaternion);
    });
    WORLD.ripples.forEach((r) => {
      const u = r.userData as { t: number; x: number; z: number; sp: number };
      u.t += dt * u.sp;
      if (u.t > 4) {
        u.t = 0;
        u.x = (Math.random() - 0.5) * 22;
        u.z = -8 + Math.random() * 22;
      }
      const k = u.t / 4;
      const s = 0.3 + k * 4.2;
      r.scale.set(s, s, 1);
      r.position.set(u.x, 0.02, u.z);
      r.material.opacity = Math.sin(k * Math.PI) * 0.16;
    });

    if (WORD.group && WORD.ink) {
      const near = smooth(0.02, 0.92, RIG.smooth);
      WORD.glyphs.forEach((g, i) => {
        const st = clamp((WORD.reveal - i * 0.04) / 0.62, 0, 1);
        const e = easeOut(st);
        g.position.y = g.userData.baseY - (1 - e) * (WORD.ink!.asc * 1.15);
        g.material.opacity = e * (1 - near * 0.96);
        g.visible = g.material.opacity > 0.004;
      });
    }

    WORLD.fg.forEach((m) => {
      const a = smooth(0.9, 4.6, camera.position.z - m.position.z);
      m.material.opacity = a;
      m.visible = a > 0.006;
    });

    updateLeaves(dt);
    updateWisps(dt);
  }

  function renderScene() {
    renderer.setRenderTarget(WANT_POST && POST.scene ? POST.scene : null);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    if (WANT_POST && POST.comp && POST.scene) {
      POST.comp.uniforms.uT.value = clock;
      POST.comp.uniforms.uFade.value = fadeIn;
      renderPost();
    }
  }

  function afterDraw(cb: FrameRequestCallback) {
    if (!isSoftwareGl) {
      rafId = requestAnimationFrame(cb);
      return;
    }
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const sync = typeof gl.fenceSync === "function"
      ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
      : null;
    if (sync) gl.deleteSync(sync);
    timerId = window.setTimeout(() => {
      if (running && !destroyed) rafId = requestAnimationFrame(cb);
    }, 80);
  }

  function frame(now: number) {
    if (!running || destroyed) return;
    const raw = (now - tPrev) / 1000 || 0;
    const dt = Math.min(raw, 0.05);
    tPrev = now;
    clock += dt;
    fadeIn = INTRO.t0 ? sat((now - INTRO.t0) / 700) : 1;

    const y = window.scrollY;
    RIG.prog = progressFor(y);
    RIG.smooth = REDUCE ? RIG.prog : damp(RIG.smooth, RIG.prog, 5.2, dt);
    RIG.mx = damp(RIG.mx, RIG.tmx, 2.6, dt);
    RIG.my = damp(RIG.my, RIG.tmy, 2.6, dt);
    if (INTRO.t0) {
      const el = (now - INTRO.t0) / 1000;
      RIG.intro = sat(el / 2.4);
      WORD.reveal = Math.min(1.4, el / 1.45);
    }

    const curSec = Math.round(RIG.prog);
    if (curSec !== activeSec) {
      activeSec = curSec;
      callbacks.onSectionChange?.(curSec);
    }
    const scrollFrac = clamp(y / Math.max(1, maxScroll), 0, 1);
    if (Math.abs(scrollFrac - lastScrollFrac) > 0.008) {
      lastScrollFrac = scrollFrac;
      callbacks.onScrollFractionChange?.(scrollFrac);
    }

    try {
      applyCamera();
      updateWorld(dt);
      renderScene();
    } catch (err) {
      running = false;
      callbacks.onFallback?.(
        err instanceof Error ? err.message : "WebGL render failed"
      );
      return;
    }
    afterDraw(frame);
  }

  const onMove = (e: PointerEvent) => {
    if (!engineActive) return;
    RIG.tmx = (e.clientX / Math.max(1, vpW())) * 2 - 1;
    RIG.tmy = -((e.clientY / Math.max(1, vpH())) * 2 - 1);
  };
  const onResize = () => {
    if (!engineActive) return;
    resize();
  };
  const onVisibility = () => {
    if (document.hidden || !engineActive) {
      running = false;
      cancelAnimationFrame(rafId);
      if (stepIdx >= JOBS.length) clearTimeout(timerId);
    } else if (!running && !destroyed && engineActive && stepIdx >= JOBS.length) {
      running = true;
      tPrev = performance.now();
      afterDraw(frame);
    }
  };
  const onContextLost = (e: Event) => {
    e.preventDefault();
    running = false;
    cancelAnimationFrame(rafId);
    if (stepIdx >= JOBS.length) clearTimeout(timerId);
  };
  const onContextRestored = () => {
    if (destroyed || !engineActive) return;
    resize();
    running = true;
    tPrev = performance.now();
    afterDraw(frame);
  };

  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);

  const JOBS: [string, () => void | Promise<unknown>][] = [
    [
      "Reading the type",
      () =>
        document.fonts
          ? Promise.race([
              document.fonts.load('600 240px "Onest"').catch(() => {}),
              new Promise<void>((resolve) => window.setTimeout(resolve, 450)),
            ])
          : undefined,
    ],
    [
      "Pouring the ground",
      () => {
        initGL();
        buildRig();
        buildLights();
      },
    ],
    ["Cutting the approach", () => buildShell()],
    ["Raising the hall", () => buildTemple()],
    ["Hanging the moon", () => buildMoon()],
    ["Setting the gate", () => buildTorii()],
    [
      "Placing the stones",
      () => {
        buildRocks();
        buildLantern(7.4, -7.0, 1.15);
        buildLantern(-7.6, -5.2, 1.0);
        const stepAt = (z: number) => Math.max(0, (STAIR_Z0 - z) / STAIR_RUN - 0.5);
        const cheekTop = (z: number) => (stepAt(z) + 1) * (PODIUM / STEPS) + 0.45;
        const cheekX = (z: number) =>
          (STAIR_W + (STEPS - stepAt(z)) * 0.052) / 2 + 0.45;
        [-14.4, -23.5].forEach((z, i) => {
          const sc = i ? 0.95 : 0.9;
          buildLantern(cheekX(z), z, sc, cheekTop(z));
          buildLantern(-cheekX(z), z, sc, cheekTop(z));
        });
      },
    ],
    [
      "Growing the maples",
      () => {
        buildMaple(71, 12.6, -13.0, 1.05);
        buildMaple(72, -11.8, -9.4, 0.95);
        buildMaple(73, 9.2, -19.0, 0.82);
        buildMaple(74, -14.5, -17.5, 1.0);
        buildMaple(75, 16.5, -6.0, 0.88);
      },
    ],
    ["Painting the near grass", () => buildForeground()],
    ["Cutting the word", () => buildWordmark()],
    [
      "Raising the mist",
      () => {
        buildAtmosphere();
        buildLeafFall();
        buildWisps();
      },
    ],
    [
      "Polishing the court",
      () => {
        initPost();
        layoutWord();
        measureAnchors();
        if (WANT_SHADOW && WORLD.key) {
          WORLD.key.shadow.autoUpdate = false;
          WORLD.key.shadow.needsUpdate = true;
        }
      },
    ],
  ];

  let stepIdx = 0;
  const runNextJob = () => {
    if (destroyed) return;
    const job = JOBS[stepIdx];
    const finish = () => {
      if (destroyed) return;
      stepIdx++;
      callbacks.onProgress?.(Math.round((stepIdx / JOBS.length) * 100));
      if (stepIdx < JOBS.length) {
        timerId = window.setTimeout(runNextJob, 14);
      } else {
        window.addEventListener("pointermove", onMove, { passive: true });
        window.addEventListener("resize", onResize, { passive: true });
        document.addEventListener("visibilitychange", onVisibility);
        resize();
        INTRO.t0 = REDUCE ? performance.now() - 4000 : performance.now();
        callbacks.onReady?.();
        if (engineActive && !document.hidden) {
          running = true;
          tPrev = performance.now();
          afterDraw(frame);
        }
      }
    };

    try {
      const res = job[1]();
      if (res && typeof (res as Promise<unknown>).then === "function") {
        (res as Promise<unknown>).then(finish, finish);
      } else {
        finish();
      }
    } catch (err) {
      if (stepIdx <= 1) {
        callbacks.onFallback?.(
          err instanceof Error ? err.message : "WebGL unavailable"
        );
        return;
      }
      finish();
    }
  };

  timerId = window.setTimeout(runNextJob, 32);

  return {
    setFocus: (index: number) => {
      RIG.focus = index;
    },
    setActive: (active: boolean) => {
      if (destroyed) return;
      engineActive = active;
      if (!active) {
        running = false;
        cancelAnimationFrame(rafId);
        if (stepIdx >= JOBS.length) {
          clearTimeout(timerId);
        }
        return;
      }
      if (stepIdx < JOBS.length) return;
      resize();
      const y = window.scrollY;
      RIG.prog = progressFor(y);
      RIG.smooth = RIG.prog;
      fadeIn = 1;
      RIG.intro = 1;
      WORD.reveal = 1.4;
      INTRO.t0 = performance.now() - 4000;

      const curSec = Math.round(RIG.prog);
      if (curSec !== activeSec) {
        activeSec = curSec;
        callbacks.onSectionChange?.(curSec);
      }
      const scrollFrac = clamp(y / Math.max(1, maxScroll), 0, 1);
      lastScrollFrac = scrollFrac;
      callbacks.onScrollFractionChange?.(scrollFrac);

      if (!running && !document.hidden) {
        running = true;
        tPrev = performance.now();
        afterDraw(frame);
      }
    },
    jumpToSection: (index: number) => {
      measureAnchors();
      const targetTop = anchors[clamp(index, 0, Math.max(0, anchors.length - 1))] ?? 0;
      window.scrollTo({
        top: targetTop,
        behavior: REDUCE ? "auto" : "smooth",
      });
    },
    measureAnchors,
    destroy: () => {
      destroyed = true;
      running = false;
      cancelAnimationFrame(rafId);
      clearTimeout(timerId);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);

      POST.scene?.dispose();
      POST.levels.forEach((L) => {
        L.a.dispose();
        L.b.dispose();
      });
      texturesToDispose.forEach((t) => t.dispose());
      geometriesToDispose.forEach((g) => g.dispose());
      materialsToDispose.forEach((m) => m.dispose());
      renderer?.dispose();
    },
  };
}
