const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const sat = (v: number) => clamp(v, 0, 1);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const hex = (r: number, g: number, b: number) =>
  `rgb(${r | 0},${g | 0},${b | 0})`;

export function mulberry32(a: number) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function noise2D(seed: number) {
  const rnd = mulberry32(seed);
  const p = new Uint8Array(256);
  const perm = new Uint8Array(512);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = (rnd() * (i + 1)) | 0;
    const t = p[i];
    p[i] = p[j];
    p[j] = t;
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const G = [
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  return function (x: number, y: number) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const X = xi & 255;
    const Y = yi & 255;
    const xf = x - xi;
    const yf = y - yi;
    const u = fade(xf);
    const v = fade(yf);
    const g = (h: number, dx: number, dy: number) => {
      const q = G[h & 7];
      return q[0] * dx + q[1] * dy;
    };
    const aa = perm[perm[X] + Y];
    const ab = perm[perm[X] + Y + 1];
    const ba = perm[perm[X + 1] + Y];
    const bb = perm[perm[X + 1] + Y + 1];
    return lerp(
      lerp(g(aa, xf, yf), g(ba, xf - 1, yf), u),
      lerp(g(ab, xf, yf - 1), g(bb, xf - 1, yf - 1), u),
      v
    );
  };
}

export function fbm(
  n: (x: number, y: number) => number,
  x: number,
  y: number,
  oct = 4,
  lac = 2,
  gain = 0.5
) {
  let a = 0.5;
  let f = 1;
  let s = 0;
  let m = 0;
  for (let i = 0; i < oct; i++) {
    s += a * n(x * f, y * f);
    m += a;
    a *= gain;
    f *= lac;
  }
  return s / m;
}

export function cvs(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

export function fbmCanvas(
  W: number,
  H: number,
  seed: number,
  octaves = 5,
  baseCells = 3,
  contrast = 1
) {
  const out = cvs(W, H);
  const o = out.getContext("2d")!;
  o.fillStyle = "#808080";
  o.fillRect(0, 0, W, H);
  let cells = baseCells;
  let alpha = 1;
  for (let i = 0; i < octaves; i++) {
    const n = cvs(cells, cells);
    const nx = n.getContext("2d")!;
    const im = nx.createImageData(cells, cells);
    const d = im.data;
    const r = mulberry32(seed + i * 977);
    for (let k = 0; k < cells * cells; k++) {
      const v = 128 + (r() - 0.5) * 255 * contrast;
      d[k * 4] = d[k * 4 + 1] = d[k * 4 + 2] = clamp(v, 0, 255);
      d[k * 4 + 3] = 255;
    }
    nx.putImageData(im, 0, 0);
    o.globalAlpha = alpha;
    o.globalCompositeOperation = i === 0 ? "source-over" : "overlay";
    o.imageSmoothingEnabled = true;
    o.imageSmoothingQuality = "high";
    o.drawImage(n, 0, 0, W, H);
    cells *= 2;
    alpha *= 0.62;
  }
  o.globalAlpha = 1;
  o.globalCompositeOperation = "source-over";
  return out;
}

export function normalFromHeight(hc: HTMLCanvasElement, strength = 2.4) {
  const W = hc.width;
  const H = hc.height;
  const b = cvs(W, H);
  const bx = b.getContext("2d")!;
  bx.filter = "blur(1.1px)";
  bx.drawImage(hc, 0, 0);
  bx.filter = "none";
  const src = bx.getImageData(0, 0, W, H).data;
  const out = cvs(W, H);
  const ox = out.getContext("2d")!;
  const im = ox.createImageData(W, H);
  const d = im.data;
  const at = (x: number, y: number) =>
    src[(((y + H) % H) * W + ((x + W) % W)) * 4] / 255;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const gx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const gy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const nx = -gx;
      const ny = gy;
      const nz = 1;
      const il = 1 / Math.hypot(nx, ny, nz);
      const i = (y * W + x) * 4;
      d[i] = (nx * il * 0.5 + 0.5) * 255;
      d[i + 1] = (ny * il * 0.5 + 0.5) * 255;
      d[i + 2] = (nz * il * 0.5 + 0.5) * 255;
      d[i + 3] = 255;
    }
  }
  ox.putImageData(im, 0, 0);
  return out;
}

export interface SurfaceMaps {
  map: HTMLCanvasElement;
  normal: HTMLCanvasElement;
  rough?: HTMLCanvasElement;
}

export function texWall(): SurfaceMaps {
  const W = 1024;
  const H = 1024;
  const c = cvs(W, H);
  const x = c.getContext("2d")!;
  x.fillStyle = "#10161a";
  x.fillRect(0, 0, W, H);
  x.globalCompositeOperation = "overlay";
  x.globalAlpha = 0.82;
  x.drawImage(fbmCanvas(W, H, 41, 6, 3, 1), 0, 0);
  x.globalAlpha = 1;
  x.globalCompositeOperation = "source-over";

  const rnd = mulberry32(7);
  for (let i = 1; i < 6; i++) {
    const y = (H / 6) * i;
    x.fillStyle = "rgba(0,0,0,.45)";
    x.fillRect(0, y - 1.5, W, 3);
    x.fillStyle = "rgba(190,205,205,.05)";
    x.fillRect(0, y + 2, W, 2);
  }
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 4; j++) {
      const cx2 = (W / 4) * (j + 0.5) + (rnd() - 0.5) * 14;
      const cy = (H / 6) * (i + 0.5);
      const g = x.createRadialGradient(cx2, cy, 1, cx2, cy, 11);
      g.addColorStop(0, "rgba(0,0,0,.5)");
      g.addColorStop(0.7, "rgba(0,0,0,.18)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      x.fillStyle = g;
      x.beginPath();
      x.arc(cx2, cy, 11, 0, TAU);
      x.fill();
    }
  }
  for (let i = 0; i < 190; i++) {
    const sx = rnd() * W;
    const w = 0.6 + rnd() * 3.4;
    const top = rnd() * H * 0.5;
    const len = H * (0.4 + rnd() * 0.7);
    const g = x.createLinearGradient(0, top, 0, top + len);
    const dark = rnd() > 0.45;
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(
      0.25,
      dark ? "rgba(0,0,0,.20)" : "rgba(170,195,200,.045)"
    );
    g.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = g;
    x.fillRect(sx, top, w, len);
  }
  x.globalAlpha = 0.16;
  x.globalCompositeOperation = "overlay";
  x.drawImage(fbmCanvas(512, 512, 91, 3, 128, 1.4), 0, 0, W, H);
  x.globalAlpha = 1;
  x.globalCompositeOperation = "source-over";

  const h = cvs(W, H);
  const hx = h.getContext("2d")!;
  hx.fillStyle = "#808080";
  hx.fillRect(0, 0, W, H);
  hx.globalAlpha = 0.5;
  hx.drawImage(fbmCanvas(W, H, 41, 5, 6, 1), 0, 0);
  hx.globalAlpha = 1;
  for (let i = 1; i < 6; i++) {
    hx.fillStyle = "#2a2a2a";
    hx.fillRect(0, (H / 6) * i - 2, W, 4);
  }
  return { map: c, normal: normalFromHeight(h, 2.0) };
}

export function texFloor(): SurfaceMaps {
  const W = 1024;
  const H = 1024;
  const c = cvs(W, H);
  const x = c.getContext("2d")!;
  const rnd = mulberry32(23);
  x.fillStyle = "#0a0f12";
  x.fillRect(0, 0, W, H);
  const N = 4;
  const S = W / N;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const t = 0.82 + rnd() * 0.36;
      x.fillStyle = hex(12 * t, 17 * t, 20 * t);
      x.fillRect(i * S + 1.5, j * S + 1.5, S - 3, S - 3);
    }
  }
  x.globalCompositeOperation = "overlay";
  x.globalAlpha = 0.55;
  x.drawImage(fbmCanvas(W, H, 63, 6, 4, 1), 0, 0);
  x.globalAlpha = 1;
  x.globalCompositeOperation = "source-over";
  x.strokeStyle = "rgba(0,0,0,.72)";
  x.lineWidth = 3;
  for (let i = 0; i <= N; i++) {
    x.beginPath();
    x.moveTo(i * S, 0);
    x.lineTo(i * S, H);
    x.stroke();
    x.beginPath();
    x.moveTo(0, i * S);
    x.lineTo(W, i * S);
    x.stroke();
  }
  const h = cvs(W, H);
  const hx = h.getContext("2d")!;
  hx.fillStyle = "#8c8c8c";
  hx.fillRect(0, 0, W, H);
  hx.globalAlpha = 0.35;
  hx.drawImage(fbmCanvas(W, H, 63, 5, 8, 1), 0, 0);
  hx.globalAlpha = 1;
  hx.strokeStyle = "#303030";
  hx.lineWidth = 5;
  for (let i = 0; i <= N; i++) {
    hx.beginPath();
    hx.moveTo(i * S, 0);
    hx.lineTo(i * S, H);
    hx.stroke();
    hx.beginPath();
    hx.moveTo(0, i * S);
    hx.lineTo(W, i * S);
    hx.stroke();
  }
  const r = cvs(512, 512);
  const rx = r.getContext("2d")!;
  rx.fillStyle = "#1c1c1c";
  rx.fillRect(0, 0, 512, 512);
  rx.globalAlpha = 0.95;
  rx.globalCompositeOperation = "lighten";
  rx.drawImage(fbmCanvas(512, 512, 77, 4, 3, 1.5), 0, 0);
  rx.globalAlpha = 1;
  rx.globalCompositeOperation = "source-over";
  return { map: c, normal: normalFromHeight(h, 1.5), rough: r };
}

export function texWood(
  seed = 3,
  opt?: {
    base?: [number, number, number];
    boards?: number;
    rough?: string;
    relief?: number;
  }
): SurfaceMaps {
  const o = opt || {};
  const W = 512;
  const H = 512;
  const c = cvs(W, H);
  const x = c.getContext("2d")!;
  const h = cvs(W, H);
  const hx = h.getContext("2d")!;
  const r = cvs(W, H);
  const rx = r.getContext("2d")!;
  const rnd = mulberry32(seed);
  const base = o.base || [30, 23, 19];
  x.fillStyle = hex(base[0], base[1], base[2]);
  x.fillRect(0, 0, W, H);
  hx.fillStyle = "#808080";
  hx.fillRect(0, 0, W, H);
  rx.fillStyle = o.rough || "#d6d6d6";
  rx.fillRect(0, 0, W, H);

  const nb = o.boards === undefined ? 7 : o.boards;
  const cuts = [0];
  if (nb > 0) {
    const ws: number[] = [];
    let sum = 0;
    for (let i = 0; i < nb; i++) {
      const v = 0.7 + rnd() * 0.6;
      ws.push(v);
      sum += v;
    }
    let acc = 0;
    ws.forEach((v) => {
      acc += (v / sum) * W;
      cuts.push(acc);
    });
  } else {
    cuts.push(W);
  }

  const stroke = (
    pts: number[][],
    ctx: CanvasRenderingContext2D,
    style: string,
    w: number
  ) => {
    if (pts.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.strokeStyle = style;
    ctx.lineWidth = w;
    ctx.lineCap = "round";
    ctx.stroke();
  };

  for (let b = 0; b < cuts.length - 1; b++) {
    const x0 = cuts[b];
    const x1 = cuts[b + 1];
    const bw = x1 - x0;
    const tone = 0.8 + rnd() * 0.44;
    const pith = x0 + bw * (rnd() * 2.8 - 0.9);
    const d0 = bw * (0.12 + rnd() * 1.7);
    const amp = bw * (0.1 + rnd() * 0.4);
    const per = 1 + ((rnd() * 2) | 0);
    const ph = rnd() * TAU;
    const dAt = (y: number) => d0 + Math.sin((y / H) * TAU * per + ph) * amp;
    const gap = 2.4 + rnd() * 5.0;

    [x, hx, rx].forEach((d) => {
      d.save();
      d.beginPath();
      d.rect(x0, 0, bw, H);
      d.clip();
    });
    x.fillStyle = hex(base[0] * tone, base[1] * tone, base[2] * tone);
    x.fillRect(x0, 0, bw, H);

    for (let k = 1; k * gap < bw * 3.4 + d0 + amp; k++) {
      const rr = k * gap * (0.88 + rnd() * 0.24);
      const dark = 0.42 + rnd() * 0.38;
      const wide = 0.8 + rnd() * 1.9;
      for (const side of [-1, 1]) {
        let pts: number[][] = [];
        const flush = () => {
          stroke(pts, x, `rgba(0,0,0,${dark.toFixed(2)})`, wide);
          stroke(pts, hx, `rgba(0,0,0,${(dark * 0.8).toFixed(2)})`, wide);
          stroke(
            pts.map((q) => [q[0] + side * (wide + 0.6), q[1]]),
            x,
            `rgba(150,120,96,${(dark * 0.3).toFixed(2)})`,
            wide * 0.7
          );
          pts = [];
        };
        for (let y = -3; y <= H + 3; y += 3) {
          const d = dAt(y);
          const q = rr * rr - d * d;
          if (q <= 0) {
            flush();
            continue;
          }
          pts.push([pith + side * Math.sqrt(q), y]);
        }
        flush();
      }
    }
    for (let i = 0; i < 220; i++) {
      const px2 = x0 + rnd() * bw;
      const py = rnd() * H;
      const ln = 1.5 + rnd() * 6;
      x.fillStyle = `rgba(0,0,0,${0.1 + rnd() * 0.22})`;
      x.fillRect(px2, py, 0.7 + rnd() * 0.7, ln);
      hx.fillStyle = "rgba(0,0,0,.22)";
      hx.fillRect(px2, py, 0.8, ln);
    }
    if (rnd() > 0.55) {
      const kx = x0 + bw * (0.2 + rnd() * 0.6);
      const ky = rnd() * H;
      const kr = 2.5 + rnd() * 5;
      for (let i = 5; i >= 1; i--) {
        const t = i / 5;
        x.strokeStyle = `rgba(0,0,0,${(0.5 - t * 0.25).toFixed(2)})`;
        x.lineWidth = 1.1;
        x.beginPath();
        x.ellipse(kx, ky, kr * t * 1.5, kr * t * 2.4, 0, 0, TAU);
        x.stroke();
        hx.strokeStyle = "rgba(0,0,0,.30)";
        hx.lineWidth = 1.1;
        hx.beginPath();
        hx.ellipse(kx, ky, kr * t * 1.5, kr * t * 2.4, 0, 0, TAU);
        hx.stroke();
      }
    }
    for (let i = 0; i < 5; i++) {
      const sx = x0 + rnd() * bw;
      const sy = rnd() * H;
      const ln = 20 + rnd() * 120;
      const pts: number[][] = [];
      for (let y = sy; y < sy + ln; y += 6) {
        pts.push([sx + Math.sin(y * 0.07) * 1.4, y]);
      }
      stroke(pts, x, "rgba(0,0,0,.62)", 0.7 + rnd() * 1.2);
      stroke(pts, hx, "rgba(0,0,0,.55)", 0.7 + rnd() * 1.2);
    }
    [x, hx, rx].forEach((d) => d.restore());

    if (nb > 0) {
      x.fillStyle = "rgba(0,0,0,.80)";
      x.fillRect(x1 - 1.1, 0, 2.2, H);
      x.fillStyle = "rgba(158,130,106,.14)";
      x.fillRect(x1 + 1.1, 0, 1.1, H);
      hx.fillStyle = "rgba(0,0,0,.85)";
      hx.fillRect(x1 - 1.3, 0, 2.6, H);
      hx.fillStyle = "rgba(255,255,255,.35)";
      hx.fillRect(x1 + 1.3, 0, 1.6, H);
      rx.fillStyle = "rgba(255,255,255,.5)";
      rx.fillRect(x1 - 1.6, 0, 3.2, H);
    }
  }

  for (let i = 0; i < 90; i++) {
    const sx = rnd() * W;
    const top = rnd() * H;
    const ln = H * (0.15 + rnd() * 0.5);
    const g = x.createLinearGradient(0, top, 0, top + ln);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(0.3, `rgba(0,0,0,${0.1 + rnd() * 0.16})`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = g;
    x.fillRect(sx, top, 0.8 + rnd() * 3.4, ln);
  }
  return { map: c, normal: normalFromHeight(h, o.relief || 2.4), rough: r };
}

export function texStone(
  seed = 17,
  opt?: { base?: [number, number, number]; moss?: number; relief?: number }
): SurfaceMaps {
  const o = opt || {};
  const W = 512;
  const H = 512;
  const c = cvs(W, H);
  const x = c.getContext("2d")!;
  const h = cvs(W, H);
  const hx = h.getContext("2d")!;
  const r = cvs(W, H);
  const rx = r.getContext("2d")!;
  const rnd = mulberry32(seed);
  const base = o.base || [46, 51, 53];
  x.fillStyle = hex(base[0], base[1], base[2]);
  x.fillRect(0, 0, W, H);
  hx.fillStyle = "#808080";
  hx.fillRect(0, 0, W, H);
  rx.fillStyle = "#e8e8e8";
  rx.fillRect(0, 0, W, H);

  const speck = (
    n: number,
    fill: (q: () => number) => string,
    smin: number,
    smax: number,
    hgt: string | null
  ) => {
    for (let i = 0; i < n; i++) {
      const s = smin + rnd() * (smax - smin);
      const px = rnd() * W;
      const py = rnd() * H;
      x.fillStyle = fill(rnd);
      x.beginPath();
      x.ellipse(px, py, s, s * (0.55 + rnd() * 0.85), rnd() * TAU, 0, TAU);
      x.fill();
      if (hgt) {
        hx.fillStyle = hgt;
        hx.beginPath();
        hx.ellipse(px, py, s, s * 0.8, 0, 0, TAU);
        hx.fill();
      }
    }
  };
  speck(
    3400,
    (q) => `rgba(206,210,204,${0.06 + q() * 0.2})`,
    0.6,
    2.8,
    "rgba(255,255,255,.13)"
  );
  speck(2000, (q) => `rgba(126,136,134,${0.07 + q() * 0.2})`, 0.8, 3.4, null);
  speck(
    1300,
    (q) => `rgba(8,10,12,${0.14 + q() * 0.38})`,
    0.5,
    2.4,
    "rgba(0,0,0,.16)"
  );

  for (let i = 0; i < 220; i++) {
    const py = rnd() * H;
    const px = rnd() * W;
    const len = 5 + rnd() * 24;
    const ang = -0.26 + rnd() * 0.52;
    (
      [
        [x, "rgba(0,0,0,.22)", "rgba(210,216,212,.08)"],
        [hx, "rgba(0,0,0,.34)", "rgba(255,255,255,.26)"],
      ] as const
    ).forEach(([d, dk, lt]) => {
      d.save();
      d.translate(px, py);
      d.rotate(ang);
      d.fillStyle = dk;
      d.fillRect(0, 0, len, 1.5);
      d.fillStyle = lt;
      d.fillRect(0, 1.5, len, 1.0);
      d.restore();
    });
  }
  for (let i = 0; i < 260; i++) {
    const px = rnd() * W;
    const py = rnd() * H;
    const rr = 0.8 + rnd() * rnd() * 5;
    const g = x.createRadialGradient(
      px - rr * 0.3,
      py - rr * 0.3,
      rr * 0.1,
      px,
      py,
      rr
    );
    g.addColorStop(0, "rgba(0,0,0,.42)");
    g.addColorStop(0.7, "rgba(0,0,0,.16)");
    g.addColorStop(1, "rgba(198,204,198,.10)");
    x.fillStyle = g;
    x.beginPath();
    x.arc(px, py, rr, 0, TAU);
    x.fill();
    hx.fillStyle = "rgba(0,0,0,.40)";
    hx.beginPath();
    hx.arc(px, py, rr * 0.8, 0, TAU);
    hx.fill();
  }
  for (let i = 0; i < 16; i++) {
    let px = rnd() * W;
    let py = rnd() * H;
    let a = rnd() * TAU;
    const pts: number[][] = [[px, py]];
    for (let k = 0; k < 24; k++) {
      a += (rnd() - 0.5) * 0.9;
      px += Math.cos(a) * 9;
      py += Math.sin(a) * 9;
      pts.push([px, py]);
    }
    (
      [
        [x, "rgba(0,0,0,.46)"],
        [hx, "rgba(0,0,0,.55)"],
      ] as const
    ).forEach(([d, st]) => {
      d.beginPath();
      d.moveTo(pts[0][0], pts[0][1]);
      pts.forEach((q) => d.lineTo(q[0], q[1]));
      d.strokeStyle = st;
      d.lineWidth = 0.7 + rnd() * 0.9;
      d.stroke();
    });
  }

  const hd = hx.getImageData(0, 0, W, H).data;
  const im = x.getImageData(0, 0, W, H);
  const rm = rx.getImageData(0, 0, W, H);
  const amt = o.moss === undefined ? 1 : o.moss;
  for (let i = 0; i < W * H; i++) {
    const t = clamp((0.5 - hd[i * 4] / 255) * 4.2, 0, 1) * amt;
    if (t <= 0) continue;
    const j = i * 4;
    im.data[j] = lerp(im.data[j], 30, t * 0.75);
    im.data[j + 1] = lerp(im.data[j + 1], 44, t * 0.95);
    im.data[j + 2] = lerp(im.data[j + 2], 28, t * 0.85);
    rm.data[j] = rm.data[j + 1] = rm.data[j + 2] = lerp(
      rm.data[j],
      255,
      t * 0.5
    );
  }
  x.putImageData(im, 0, 0);
  rx.putImageData(rm, 0, 0);
  return { map: c, normal: normalFromHeight(h, o.relief || 3.2), rough: r };
}

export function texLacquer(): SurfaceMaps {
  const W = 512;
  const H = 512;
  const wood = texWood(131, { base: [34, 22, 17], boards: 0 });
  const c = cvs(W, H);
  const x = c.getContext("2d")!;
  const h = cvs(W, H);
  const hx = h.getContext("2d")!;
  const r = cvs(W, H);
  const rx = r.getContext("2d")!;
  const rnd = mulberry32(5);
  x.drawImage(wood.map, 0, 0);
  hx.fillStyle = "#808080";
  hx.fillRect(0, 0, W, H);
  rx.fillStyle = "#8c8c8c";
  rx.fillRect(0, 0, W, H);

  x.globalAlpha = 0.8;
  x.fillStyle = "#7c1610";
  x.fillRect(0, 0, W, H);
  x.globalAlpha = 1;
  x.globalCompositeOperation = "multiply";
  x.globalAlpha = 0.42;
  x.drawImage(wood.map, 0, 0);
  x.globalAlpha = 1;
  x.globalCompositeOperation = "source-over";
  x.globalCompositeOperation = "overlay";
  x.globalAlpha = 0.5;
  x.drawImage(fbmCanvas(W, H, 313, 5, 3, 1), 0, 0);
  x.globalAlpha = 1;
  x.globalCompositeOperation = "source-over";

  for (let i = 0; i < 190; i++) {
    let px = rnd() * W;
    let py = rnd() * H;
    let a = rnd() * TAU;
    x.strokeStyle = `rgba(24,8,6,${0.28 + rnd() * 0.4})`;
    hx.strokeStyle = "rgba(0,0,0,.42)";
    x.lineWidth = hx.lineWidth = 0.5 + rnd() * 0.7;
    x.beginPath();
    hx.beginPath();
    x.moveTo(px, py);
    hx.moveTo(px, py);
    for (let k = 0; k < 5 + rnd() * 9; k++) {
      a += (rnd() - 0.5) * 1.5;
      px += Math.cos(a) * (5 + rnd() * 9);
      py += Math.sin(a) * (5 + rnd() * 9);
      x.lineTo(px, py);
      hx.lineTo(px, py);
    }
    x.stroke();
    hx.stroke();
  }

  for (let i = 0; i < 40; i++) {
    const px = rnd() * W;
    const py = rnd() * H;
    const rad = 2 + rnd() * rnd() * 17;
    const pts: number[][] = [];
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * TAU;
      const rr = rad * (0.55 + rnd() * 0.75);
      pts.push([px + Math.cos(a) * rr, py + Math.sin(a) * rr]);
    }
    const path = (d: CanvasRenderingContext2D) => {
      d.beginPath();
      d.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k++) {
        const p = pts[k];
        const q = pts[(k + 1) % pts.length];
        d.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
      }
      d.closePath();
    };
    x.save();
    path(x);
    x.clip();
    x.drawImage(wood.map, 0, 0);
    x.fillStyle = "rgba(0,0,0,.22)";
    x.fillRect(0, 0, W, H);
    x.restore();
    path(x);
    x.strokeStyle = "rgba(196,110,76,.30)";
    x.lineWidth = 1.2;
    x.stroke();
    path(hx);
    hx.fillStyle = "rgba(0,0,0,.34)";
    hx.fill();
    hx.strokeStyle = "rgba(255,255,255,.30)";
    hx.lineWidth = 1.6;
    hx.stroke();
    path(rx);
    rx.fillStyle = "rgba(240,240,240,.75)";
    rx.fill();
  }

  for (let i = 0; i < 120; i++) {
    const sx = rnd() * W;
    const w = 0.6 + rnd() * 2.6;
    const top = rnd() * H;
    const len = H * (0.2 + rnd() * 0.6);
    const g = x.createLinearGradient(0, top, 0, top + len);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(
      0.3,
      rnd() > 0.5 ? "rgba(12,4,4,.24)" : "rgba(210,150,120,.05)"
    );
    g.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = g;
    x.fillRect(sx, top, w, len);
  }
  rx.globalAlpha = 0.6;
  rx.globalCompositeOperation = "multiply";
  rx.drawImage(fbmCanvas(W, H, 401, 4, 6, 1.2), 0, 0);
  rx.globalAlpha = 1;
  rx.globalCompositeOperation = "source-over";
  return { map: c, normal: normalFromHeight(h, 2.2), rough: r };
}

export function texShoji() {
  const W = 1024;
  const H = 768;
  const c = cvs(W, H);
  const x = c.getContext("2d")!;
  x.clearRect(0, 0, W, H);
  x.fillStyle = "rgba(228,222,206,.055)";
  x.fillRect(0, 0, W, H);
  x.strokeStyle = "rgba(10,8,7,.88)";
  const cols = 12;
  const rows = 9;
  x.lineWidth = 5;
  for (let i = 1; i < cols; i++) {
    x.beginPath();
    x.moveTo((W / cols) * i, 0);
    x.lineTo((W / cols) * i, H);
    x.stroke();
  }
  for (let j = 1; j < rows; j++) {
    x.beginPath();
    x.moveTo(0, (H / rows) * j);
    x.lineTo(W, (H / rows) * j);
    x.stroke();
  }
  x.lineWidth = 13;
  x.strokeStyle = "rgba(8,6,5,.95)";
  x.strokeRect(0, 0, W, H);
  x.beginPath();
  x.moveTo(W / 2, 0);
  x.lineTo(W / 2, H);
  x.stroke();
  return c;
}

export function texLeaf() {
  const S = 128;
  const c = cvs(S, S);
  const x = c.getContext("2d")!;
  x.translate(S / 2, S * 0.92);
  x.scale(S / 2.2, -S / 2.2);
  x.beginPath();
  const lobes = 5;
  const spread = 1.9;
  for (let i = 0; i < lobes; i++) {
    const a = -spread / 2 + spread * (i / (lobes - 1)) + Math.PI / 2;
    const len = i === 2 ? 0.96 : i === 1 || i === 3 ? 0.82 : 0.6;
    const wob = 0.17;
    x.moveTo(0, 0.02);
    x.lineTo(Math.cos(a - wob) * len * 0.55, Math.sin(a - wob) * len * 0.55);
    x.lineTo(Math.cos(a) * len, Math.sin(a) * len);
    x.lineTo(Math.cos(a + wob) * len * 0.55, Math.sin(a + wob) * len * 0.55);
    x.closePath();
  }
  x.fillStyle = "#fff";
  x.fill();
  x.lineWidth = 0.05;
  x.strokeStyle = "#fff";
  x.stroke();
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.globalCompositeOperation = "destination-out";
  const rnd = mulberry32(3);
  for (let i = 0; i < 40; i++) {
    x.beginPath();
    x.arc(rnd() * S, rnd() * S, rnd() * 3, 0, TAU);
    x.fill();
  }
  return c;
}

export function texSky() {
  const W = 512;
  const H = 512;
  const c = cvs(W, H);
  const x = c.getContext("2d")!;
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "rgb(6,10,15)");
  g.addColorStop(0.34, "rgb(13,22,31)");
  g.addColorStop(0.66, "rgb(17,26,34)");
  g.addColorStop(0.88, "rgb(24,35,42)");
  g.addColorStop(1, "rgb(14,22,28)");
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  x.globalAlpha = 0.34;
  x.globalCompositeOperation = "overlay";
  x.drawImage(fbmCanvas(W, H, 313, 5, 3, 0.9), 0, 0);
  x.globalAlpha = 1;
  x.globalCompositeOperation = "source-over";
  const wg = x.createRadialGradient(
    W * 0.68,
    H * 0.95,
    4,
    W * 0.68,
    H * 0.95,
    W * 0.44
  );
  wg.addColorStop(0, "rgba(150,66,26,.30)");
  wg.addColorStop(0.5, "rgba(96,44,22,.12)");
  wg.addColorStop(1, "rgba(0,0,0,0)");
  x.fillStyle = wg;
  x.fillRect(0, 0, W, H);
  const rnd = mulberry32(881);
  for (let i = 0; i < 420; i++) {
    const sx = rnd() * W;
    const sy = rnd() * H * 0.78;
    const r = 0.5 + rnd() * rnd() * 1.7;
    x.fillStyle = `rgba(214,232,240,${
      (0.12 + rnd() * 0.42) * (1 - sy / H)
    })`;
    x.beginPath();
    x.arc(sx, sy, r, 0, TAU);
    x.fill();
  }
  return c;
}

export function texRidge() {
  const W = 2048;
  const H = 512;
  const c = cvs(W, H);
  const x = c.getContext("2d")!;
  const n = noise2D(1207);
  const rnd = mulberry32(1207);
  x.beginPath();
  x.moveTo(0, H);
  for (let i = 0; i <= W; i += 4) {
    const t = i / W;
    const ridge =
      0.46 +
      0.3 * (fbm(n, t * 2.4, 0.5, 4, 2.1, 0.55) * 0.5 + 0.5) +
      0.16 * (fbm(n, t * 7.5, 3.1, 3, 2.2, 0.5) * 0.5 + 0.5);
    x.lineTo(i, H - ridge * H * 0.84);
  }
  x.lineTo(W, H);
  x.closePath();
  x.fillStyle = "#050809";
  x.fill();
  x.fillStyle = "#050809";
  for (let i = 0; i < 460; i++) {
    const px = rnd() * W;
    const t = px / W;
    const ridge =
      0.46 +
      0.3 * (fbm(n, t * 2.4, 0.5, 4, 2.1, 0.55) * 0.5 + 0.5) +
      0.16 * (fbm(n, t * 7.5, 3.1, 3, 2.2, 0.5) * 0.5 + 0.5);
    const by = H - ridge * H * 0.84;
    const hh = 8 + rnd() * 30;
    const ww = 3 + rnd() * 6;
    x.beginPath();
    x.moveTo(px, by - hh);
    x.lineTo(px + ww, by + 4);
    x.lineTo(px - ww, by + 4);
    x.closePath();
    x.fill();
  }
  return c;
}

export function texRoof(): SurfaceMaps {
  const W = 512;
  const H = 512;
  const c = cvs(W, H);
  const x = c.getContext("2d")!;
  const h = cvs(W, H);
  const hx = h.getContext("2d")!;
  x.fillStyle = "#151c20";
  x.fillRect(0, 0, W, H);
  hx.fillStyle = "#606060";
  hx.fillRect(0, 0, W, H);
  const ribs = 14;
  const s = W / ribs;
  for (let i = 0; i < ribs; i++) {
    const g = x.createLinearGradient(i * s, 0, (i + 1) * s, 0);
    g.addColorStop(0, "rgba(0,0,0,.62)");
    g.addColorStop(0.3, "rgba(148,178,192,.13)");
    g.addColorStop(0.66, "rgba(84,110,124,.05)");
    g.addColorStop(1, "rgba(0,0,0,.62)");
    x.fillStyle = g;
    x.fillRect(i * s, 0, s, H);
    x.fillStyle = "rgba(0,0,0,.50)";
    x.fillRect(i * s - 3, 0, 6, H);
    x.fillStyle = "rgba(168,196,208,.09)";
    x.fillRect(i * s - 1.2, 0, 1.6, H);
    const hg = hx.createLinearGradient(i * s, 0, (i + 1) * s, 0);
    hg.addColorStop(0, "#2c2c2c");
    hg.addColorStop(0.5, "#eaeaea");
    hg.addColorStop(1, "#2c2c2c");
    hx.fillStyle = hg;
    hx.fillRect(i * s, 0, s, H);
  }
  const rnd = mulberry32(211);
  for (let y = 0; y < H; y += H / 9) {
    x.fillStyle = "rgba(0,0,0,.34)";
    x.fillRect(0, y, W, 3.5);
    hx.fillStyle = "rgba(0,0,0,.55)";
    hx.fillRect(0, y, W, 3.5);
    hx.fillStyle = "rgba(255,255,255,.28)";
    hx.fillRect(0, y + 3.5, W, 2);
    for (let i = 0; i < 26; i++) {
      x.fillStyle =
        rnd() > 0.5 ? "rgba(0,0,0,.30)" : "rgba(96,116,92,.10)";
      x.fillRect(rnd() * W, y + 1, 2 + rnd() * 9, 2 + rnd() * 3);
    }
  }
  x.globalCompositeOperation = "overlay";
  x.globalAlpha = 0.46;
  x.drawImage(fbmCanvas(256, 256, 211, 5, 3, 1), 0, 0, W, H);
  x.globalAlpha = 1;
  x.globalCompositeOperation = "source-over";
  hx.globalAlpha = 0.3;
  hx.drawImage(fbmCanvas(256, 256, 213, 4, 16, 1.2), 0, 0, W, H);
  hx.globalAlpha = 1;
  return { map: c, normal: normalFromHeight(h, 2.2) };
}

export function texMoon() {
  const S = 512;
  const c = cvs(S, S);
  const x = c.getContext("2d")!;
  const R = S / 2 - 1;
  const rnd = mulberry32(91);
  const px = (u: number, v: number) => [S / 2 + u * R, S / 2 + v * R];

  x.beginPath();
  x.arc(S / 2, S / 2, R, 0, TAU);
  x.closePath();
  x.save();
  x.clip();

  const g = x.createRadialGradient(
    S * 0.46,
    S * 0.44,
    S * 0.05,
    S / 2,
    S / 2,
    R
  );
  g.addColorStop(0, "rgb(150,150,150)");
  g.addColorStop(0.55, "rgb(158,158,158)");
  g.addColorStop(0.86, "rgb(178,178,178)");
  g.addColorStop(1, "rgb(196,196,196)");
  x.fillStyle = g;
  x.fillRect(0, 0, S, S);

  x.globalCompositeOperation = "overlay";
  x.globalAlpha = 0.5;
  x.drawImage(fbmCanvas(256, 256, 517, 6, 4, 1.1), 0, 0, S, S);
  x.globalAlpha = 1;
  x.globalCompositeOperation = "source-over";

  const seas = [
    [-0.52, -0.06, 0.46, 0.8],
    [-0.26, -0.38, 0.31, 0.92],
    [0.13, -0.31, 0.2, 0.88],
    [0.3, -0.08, 0.23, 0.84],
    [0.45, 0.12, 0.15, 0.78],
    [0.27, 0.27, 0.12, 0.74],
    [0.57, -0.3, 0.12, 0.95],
    [-0.27, 0.3, 0.19, 0.7],
    [-0.47, 0.25, 0.13, 0.72],
  ];
  const sea = cvs(S, S);
  const sx = sea.getContext("2d")!;
  seas.forEach(([u, v, rad, dk]) => {
    for (let i = 0; i < 22; i++) {
      const a = rnd() * TAU;
      const off = rnd() * rad * 0.66;
      const [bx, by] = px(
        u + Math.cos(a) * off,
        v + Math.sin(a) * off * 0.8
      );
      const rr = rad * R * (0.3 + rnd() * 0.46);
      const bg = sx.createRadialGradient(bx, by, rr * 0.2, bx, by, rr);
      bg.addColorStop(0, `rgba(0,0,0,${(dk * 0.14).toFixed(3)})`);
      bg.addColorStop(1, "rgba(0,0,0,0)");
      sx.fillStyle = bg;
      sx.beginPath();
      sx.arc(bx, by, rr, 0, TAU);
      sx.fill();
    }
  });
  x.save();
  x.filter = "blur(9px)";
  x.globalAlpha = 0.9;
  x.drawImage(sea, 0, 0);
  x.restore();

  x.globalCompositeOperation = "overlay";
  x.globalAlpha = 0.18;
  x.drawImage(fbmCanvas(256, 256, 811, 4, 11, 1.2), 0, 0, S, S);
  x.globalAlpha = 1;
  x.globalCompositeOperation = "source-over";

  const ray = cvs(S, S);
  const rx2 = ray.getContext("2d")!;
  [
    [-0.1, 0.54, 150, 1],
    [-0.28, -0.07, 80, 0.6],
    [-0.46, -0.04, 60, 0.45],
  ].forEach(([u, v, n, str]) => {
    const [ox, oy] = px(u, v);
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU;
      const len = R * (0.3 + rnd() * rnd() * 1.3);
      const t0 = R * (0.08 + rnd() * 0.06);
      const p0 = [ox + Math.cos(a) * t0, oy + Math.sin(a) * t0];
      const p1 = [ox + Math.cos(a) * len, oy + Math.sin(a) * len];
      const rg = rx2.createLinearGradient(p0[0], p0[1], p1[0], p1[1]);
      rg.addColorStop(0, `rgba(255,255,255,${(0.085 * str).toFixed(3)})`);
      rg.addColorStop(0.4, `rgba(255,255,255,${(0.055 * str).toFixed(3)})`);
      rg.addColorStop(1, "rgba(255,255,255,0)");
      rx2.strokeStyle = rg;
      rx2.lineWidth = 0.8 + rnd() * 2.4;
      rx2.lineCap = "round";
      rx2.beginPath();
      rx2.moveTo(p0[0], p0[1]);
      rx2.quadraticCurveTo(
        ox + Math.cos(a + 0.06) * len * 0.55,
        oy + Math.sin(a + 0.06) * len * 0.55,
        p1[0],
        p1[1]
      );
      rx2.stroke();
    }
  });
  x.save();
  x.filter = "blur(2.4px)";
  x.globalCompositeOperation = "lighter";
  x.globalAlpha = 0.62;
  x.drawImage(ray, 0, 0);
  x.restore();

  const inSea = (u: number, v: number) =>
    seas.some(
      ([su, sv, rad]) => Math.hypot(u - su, (v - sv) * 1.15) < rad * 0.82
    );
  for (let i = 0; i < 620; i++) {
    const a = rnd() * TAU;
    const rr = Math.sqrt(rnd()) * 0.97;
    const u = Math.cos(a) * rr;
    const v = Math.sin(a) * rr;
    if (inSea(u, v) && rnd() > 0.12) continue;
    const [cx2, cy] = px(u, v);
    const big = rnd() > 0.975;
    const r = (1 + rnd() * rnd() * rnd() * (big ? 34 : 11)) * (S / 512);
    const fade = 0.55 + 0.45 * Math.sqrt(Math.max(0, 1 - rr * rr));
    const sq = Math.sqrt(Math.max(0, 1 - rr * rr)) * 0.72 + 0.28;
    x.save();
    x.translate(cx2, cy);
    x.rotate(Math.atan2(v, u));
    x.scale(sq, 1);
    x.rotate(-Math.atan2(v, u));
    const rimW = Math.max(0.8, r * 0.26);
    const lg = x.createLinearGradient(-r, -r, r, r);
    lg.addColorStop(0, `rgba(255,255,255,${(0.34 * fade).toFixed(3)})`);
    lg.addColorStop(0.5, "rgba(255,255,255,0)");
    lg.addColorStop(1, `rgba(0,0,0,${(0.38 * fade).toFixed(3)})`);
    x.strokeStyle = lg;
    x.lineWidth = rimW;
    x.beginPath();
    x.arc(0, 0, Math.max(0.6, r - rimW * 0.5), 0, TAU);
    x.stroke();
    if (r > 3) {
      const fg = x.createLinearGradient(-r, -r, r, r);
      fg.addColorStop(0, `rgba(0,0,0,${(0.21 * fade).toFixed(3)})`);
      fg.addColorStop(1, `rgba(255,255,255,${(0.07 * fade).toFixed(3)})`);
      x.fillStyle = fg;
      x.beginPath();
      x.arc(0, 0, r - rimW, 0, TAU);
      x.fill();
    }
    if (r > 13) {
      x.fillStyle = `rgba(255,255,255,${(0.14 * fade).toFixed(3)})`;
      x.beginPath();
      x.arc(-r * 0.04, -r * 0.04, r * 0.11, 0, TAU);
      x.fill();
    }
    x.restore();
  }

  x.globalCompositeOperation = "overlay";
  x.globalAlpha = 0.13;
  x.drawImage(fbmCanvas(S, S, 977, 2, 210, 1.3), 0, 0, S, S);
  x.globalAlpha = 1;
  x.globalCompositeOperation = "source-over";

  const sh = x.createRadialGradient(
    S * 0.4,
    S * 0.38,
    S * 0.18,
    S * 0.52,
    S * 0.56,
    S * 0.72
  );
  sh.addColorStop(0, "rgba(0,0,0,0)");
  sh.addColorStop(1, "rgba(0,0,0,.30)");
  x.fillStyle = sh;
  x.fillRect(0, 0, S, S);
  x.restore();

  const fe = x.createRadialGradient(S / 2, S / 2, R - 2.5, S / 2, S / 2, R);
  fe.addColorStop(0, "rgba(0,0,0,1)");
  fe.addColorStop(1, "rgba(0,0,0,0)");
  x.globalCompositeOperation = "destination-in";
  x.fillStyle = fe;
  x.fillRect(0, 0, S, S);
  x.globalCompositeOperation = "source-over";
  return c;
}

export function texGlow(inner?: string, mid?: string) {
  const S = 256;
  const c = cvs(S, S);
  const x = c.getContext("2d")!;
  const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, inner || "rgba(255,255,255,1)");
  g.addColorStop(0.28, mid || "rgba(255,255,255,.36)");
  g.addColorStop(0.62, "rgba(255,255,255,.07)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g;
  x.fillRect(0, 0, S, S);
  return c;
}

export function texWisp() {
  const S = 128;
  const c = cvs(S, S);
  const x = c.getContext("2d")!;
  const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.07, "rgba(236,250,250,.92)");
  g.addColorStop(0.16, "rgba(190,230,238,.40)");
  g.addColorStop(0.34, "rgba(132,192,212,.13)");
  g.addColorStop(0.62, "rgba(88,146,172,.035)");
  g.addColorStop(1, "rgba(70,120,142,0)");
  x.fillStyle = g;
  x.fillRect(0, 0, S, S);
  return c;
}

export function texGrassCutout(
  seed: number,
  opt?: {
    w?: number;
    h?: number;
    crest?: number;
    peak?: number;
    wide?: number;
    crest2?: number;
    crest3?: number;
    light?: [number, number];
    blades?: number;
    len?: number;
    wind?: number;
    warm?: number;
    tintR?: number;
    tintG?: number;
    tintB?: number;
    bounceFrom?: number;
    bounceTo?: number;
  }
) {
  const o = opt || {};
  const W = o.w || 2048;
  const H = o.h || 1024;
  const c = cvs(W, H);
  const x = c.getContext("2d")!;
  const rnd = mulberry32(seed);
  const n = noise2D(seed * 13 + 5);

  const crest = o.crest !== undefined ? o.crest : 0.46;
  const peak = o.peak !== undefined ? o.peak : 0.6;
  const wide = o.wide !== undefined ? o.wide : 0.4;
  const prof = new Float32Array(W);
  for (let i = 0; i < W; i++) {
    const t = i / W;
    let m = Math.exp(-Math.pow((t - crest) / wide, 2) * 2.1);
    m +=
      0.46 *
      Math.exp(
        -Math.pow((t - crest - (o.crest2 || 0.4)) / (wide * 0.62), 2) * 3.1
      );
    m +=
      0.3 *
      Math.exp(
        -Math.pow((t - crest + (o.crest3 || 0.46)) / (wide * 0.7), 2) * 3.4
      );
    const g = fbm(n, t * 4.2, 0.5, 4, 2.05, 0.52) * 0.5 + 0.5;
    prof[i] = m * (0.8 + 0.38 * g);
  }
  let pk = 0;
  for (let i = 0; i < W; i++) pk = Math.max(pk, prof[i]);
  for (let i = 0; i < W; i++) prof[i] *= (H * peak) / pk;
  const surf = (i: number) => H - prof[clamp(i | 0, 0, W - 1)];

  x.beginPath();
  x.moveTo(0, H);
  for (let i = 0; i < W; i += 3) x.lineTo(i, surf(i));
  x.lineTo(W, surf(W - 1));
  x.lineTo(W, H);
  x.closePath();
  const bg = x.createLinearGradient(0, H - H * peak, 0, H);
  bg.addColorStop(0, "#1a2416");
  bg.addColorStop(0.38, "#0e150c");
  bg.addColorStop(1, "#040604");
  x.fillStyle = bg;
  x.fill();
  x.save();
  x.clip();
  x.globalCompositeOperation = "overlay";
  x.globalAlpha = 0.5;
  x.drawImage(fbmCanvas(1024, 512, seed + 3, 5, 3, 1), 0, 0, W, H);
  x.restore();
  x.globalAlpha = 1;
  x.globalCompositeOperation = "source-over";

  const LIGHT = o.light || [-0.42, -0.91];
  const N = o.blades || 15000;
  const blades: {
    i: number;
    by: number;
    depth: number;
    r: number;
    r2: number;
    r3: number;
  }[] = [];
  for (let k = 0; k < N; k++) {
    const i = (rnd() * W) | 0;
    const s = surf(i);
    const depth = Math.pow(rnd(), 2.3);
    const by = s + depth * (H - s) + (rnd() - 0.5) * 6;
    if (by > H + 20) continue;
    blades.push({ i, by, depth, r: rnd(), r2: rnd(), r3: rnd() });
  }
  blades.sort((a, b) => a.by - b.by);

  const LEN = (o.len || 46) * (W / 2048);
  for (let k = 0; k < blades.length; k++) {
    const b = blades[k];
    const bx = b.i + (b.r - 0.5) * 5;
    const grow = 1 - 0.52 * b.depth;
    const len = LEN * (0.36 + 1.05 * b.r2 * b.r2) * grow;
    const lean = (b.r3 - 0.5) * 1.5 + (o.wind || 0.16);
    const tipx = bx + lean * len * 0.95;
    const tipy = b.by - len;
    const cx2 = bx + lean * len * 0.3;
    const cy2 = b.by - len * 0.62;
    const w = (0.9 + 1.9 * b.r) * grow * (W / 2048);

    const dx = tipx - bx;
    const dy = tipy - b.by;
    const il = 1 / Math.hypot(dx, dy);
    const ndl = sat((-(dx * il) * LIGHT[0] - (dy * il) * LIGHT[1]) * 0.5 + 0.5);
    const open = Math.pow(1 - b.depth, 1.35);
    const l = 0.1 + 0.46 * open + 0.34 * ndl * open;
    const warm =
      sat(open * 1.25 - 0.42) * (o.warm !== undefined ? o.warm : 1);
    const r = (10 + 78 * l + 44 * warm) * (o.tintR || 1);
    const g = (16 + 106 * l + 24 * warm) * (o.tintG || 1);
    const bl = (12 + 80 * l + 16 * warm) * (o.tintB || 1);
    x.fillStyle = hex(r, g, bl);
    x.beginPath();
    x.moveTo(bx - w, b.by);
    x.quadraticCurveTo(cx2 - w * 0.35, cy2, tipx, tipy);
    x.quadraticCurveTo(cx2 + w * 0.35, cy2, bx + w, b.by);
    x.closePath();
    x.fill();
  }

  x.globalCompositeOperation = "source-atop";
  const rb = x.createLinearGradient(
    o.bounceFrom ?? W,
    0,
    o.bounceTo ?? 0,
    0
  );
  rb.addColorStop(0, "rgba(180,40,16,.24)");
  rb.addColorStop(0.55, "rgba(140,32,14,.07)");
  rb.addColorStop(1, "rgba(0,0,0,0)");
  x.fillStyle = rb;
  x.fillRect(0, 0, W, H);
  const sk = x.createLinearGradient(0, H - H * peak * 1.05, 0, H);
  sk.addColorStop(0, "rgba(146,182,180,.13)");
  sk.addColorStop(0.5, "rgba(0,0,0,0)");
  sk.addColorStop(1, "rgba(0,0,0,.70)");
  x.fillStyle = sk;
  x.fillRect(0, 0, W, H);
  x.globalCompositeOperation = "source-over";
  return c;
}

export function texRockCutout(
  seed: number,
  opt?: {
    w?: number;
    h?: number;
    blobs?: [number, number, number, number][];
  }
) {
  const o = opt || {};
  const W = o.w || 1536;
  const H = o.h || 1024;
  const c = cvs(W, H);
  const x = c.getContext("2d")!;
  const rnd = mulberry32(seed);
  const n = noise2D(seed * 7 + 11);
  const blobs = o.blobs || [
    [0.3, 0.7, 0.4, 0.34],
    [0.66, 0.82, 0.38, 0.28],
    [0.46, 0.96, 0.52, 0.34],
  ];

  blobs.forEach((b, bi) => {
    const cx2 = b[0] * W;
    const cy = b[1] * H;
    const rx = b[2] * W * 0.5;
    const ry = b[3] * H * 0.8;
    x.beginPath();
    for (let a = 0; a <= 128; a++) {
      const t = (a / 128) * TAU;
      const k =
        1 +
        0.17 *
          fbm(
            n,
            Math.cos(t) * 1.7 + bi * 9,
            Math.sin(t) * 1.7,
            4,
            2.1,
            0.55
          );
      const px = cx2 + Math.cos(t) * rx * k;
      const py = cy + Math.sin(t) * ry * k;
      if (a === 0) x.moveTo(px, py);
      else x.lineTo(px, py);
    }
    x.closePath();
    const g = x.createLinearGradient(cx2 - rx, cy - ry, cx2 + rx * 0.4, cy + ry);
    const s = 1 - bi * 0.16;
    g.addColorStop(0, hex(30 * s, 39 * s, 40 * s));
    g.addColorStop(0.42, hex(14 * s, 19 * s, 20 * s));
    g.addColorStop(1, hex(6, 9, 9));
    x.fillStyle = g;
    x.fill();
    x.save();
    x.clip();
    x.globalCompositeOperation = "overlay";
    x.globalAlpha = 0.62;
    x.drawImage(fbmCanvas(768, 512, seed + bi * 31, 6, 4, 1.1), 0, 0, W, H);
    x.globalAlpha = 1;
    x.globalCompositeOperation = "source-over";
    for (let f = 0; f < 26; f++) {
      x.beginPath();
      const fx = cx2 + (rnd() - 0.5) * rx * 2;
      const fy = cy + (rnd() - 0.5) * ry * 1.6;
      x.moveTo(fx, fy);
      for (let v = 0; v < 3; v++) {
        x.lineTo(
          fx + (rnd() - 0.5) * rx * 0.8,
          fy + (rnd() - 0.5) * ry * 0.6
        );
      }
      x.closePath();
      x.fillStyle =
        rnd() > 0.5 ? "rgba(255,255,255,.030)" : "rgba(0,0,0,.14)";
      x.fill();
    }
    x.lineWidth = 3 + rnd() * 4;
    x.strokeStyle = "rgba(178,206,206,.20)";
    x.beginPath();
    for (let a = 0; a <= 60; a++) {
      const t = Math.PI + (a / 60) * Math.PI * 0.78;
      const k =
        1 +
        0.17 *
          fbm(
            n,
            Math.cos(t) * 1.7 + bi * 9,
            Math.sin(t) * 1.7,
            4,
            2.1,
            0.55
          );
      const px = cx2 + Math.cos(t) * rx * k * 0.97;
      const py = cy + Math.sin(t) * ry * k * 0.97;
      if (a === 0) x.moveTo(px, py);
      else x.lineTo(px, py);
    }
    x.stroke();
    x.restore();
  });

  x.globalCompositeOperation = "source-atop";
  for (let i = 0; i < 2600; i++) {
    const px = rnd() * W;
    const py = H - Math.pow(rnd(), 1.7) * H * 0.5;
    x.fillStyle = `rgba(${(40 + rnd() * 40) | 0},${(60 + rnd() * 46) | 0},34,${
      0.05 + rnd() * 0.22
    })`;
    x.fillRect(px, py, 1.6 + rnd() * 2.4, 3 + rnd() * 9);
  }
  const rb = x.createLinearGradient(W, 0, 0, 0);
  rb.addColorStop(0, "rgba(190,48,22,.16)");
  rb.addColorStop(0.7, "rgba(0,0,0,0)");
  x.fillStyle = rb;
  x.fillRect(0, 0, W, H);
  x.globalCompositeOperation = "source-over";
  return c;
}

export function texBranchCutout(seed: number) {
  const W = 1536;
  const H = 1024;
  const c = cvs(W, H);
  const x = c.getContext("2d")!;
  const rnd = mulberry32(seed);
  const leaves: [number, number, number, number, number][] = [];

  function bough(
    px: number,
    py: number,
    ang: number,
    len: number,
    wid: number,
    depth: number
  ) {
    const steps = 7;
    let cx2 = px;
    let cy = py;
    let a = ang;
    x.beginPath();
    x.moveTo(cx2, cy);
    for (let s = 0; s < steps; s++) {
      a += (rnd() - 0.5) * 0.3;
      cx2 += (Math.cos(a) * len) / steps;
      cy += (Math.sin(a) * len) / steps;
      x.lineTo(cx2, cy);
    }
    x.lineCap = "round";
    x.lineWidth = wid;
    x.strokeStyle = `rgba(${(26 + depth * 5) | 0},${(22 + depth * 4) | 0},${
      (22 + depth * 4) | 0
    },1)`;
    x.stroke();
    if (depth < 4 && len > 34) {
      const k = depth === 0 ? 3 : 2;
      for (let i = 0; i < k; i++) {
        bough(
          cx2,
          cy,
          a + (rnd() - 0.5) * 1.25,
          len * (0.58 + rnd() * 0.18),
          wid * 0.58,
          depth + 1
        );
      }
    } else {
      for (let i = 0; i < 9; i++) {
        leaves.push([
          cx2 + (rnd() - 0.5) * 78,
          cy + (rnd() - 0.5) * 78,
          rnd() * TAU,
          12 + rnd() * 20,
          rnd(),
        ]);
      }
    }
  }
  bough(W * 1.02, H * 0.06, Math.PI * 0.78, 420, 26, 0);
  bough(W * 0.86, -H * 0.02, Math.PI * 0.62, 330, 18, 1);

  const leafImg = texLeaf();
  const tint = cvs(128, 128);
  const tx = tint.getContext("2d")!;
  leaves.forEach((l) => {
    tx.clearRect(0, 0, 128, 128);
    tx.drawImage(leafImg, 0, 0);
    tx.globalCompositeOperation = "source-in";
    const v = l[4];
    tx.fillStyle = hex(96 + v * 96, 14 + v * 22, 16 + v * 18);
    tx.fillRect(0, 0, 128, 128);
    tx.globalCompositeOperation = "source-over";
    x.save();
    x.translate(l[0], l[1]);
    x.rotate(l[2]);
    x.globalAlpha = 0.78 + v * 0.22;
    x.drawImage(tint, -l[3], -l[3], l[3] * 2, l[3] * 2);
    x.restore();
  });
  x.globalAlpha = 1;
  return c;
}
