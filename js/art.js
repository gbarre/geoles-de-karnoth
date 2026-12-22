/* All graphics are painted in code: textures, monsters, items, weapons, hero. */
"use strict";

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v / 16 - 0.47);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];

// Shades a base colour: cool shadows, warm highlights, few steps, dithered.
function shade(rgb, l, x, y) {
  const s = Math.round(clamp(l, 0, 1.25) * 6 + BAYER[(x & 3) + (y & 3) * 4]) / 6;
  const k = 0.25 + 0.95 * s;
  return [rgb[0] * k + (s > 0.9 ? 18 : 0), rgb[1] * k + (s > 0.9 ? 10 : 0), rgb[2] * k + (s < 0.35 ? 12 : 0)];
}

// Small pixel painter. Coordinates go from 0 to 64 whatever the real size.
class Painter {
  constructor(size) {
    this.n = size;
    this.k = size / 64;
    this.d = new Uint8ClampedArray(size * size * 4);
  }

  put(x, y, c) {
    if (x < 0 || y < 0 || x >= this.n || y >= this.n) return;
    const i = (x + y * this.n) * 4;
    this.d[i] = c[0]; this.d[i + 1] = c[1]; this.d[i + 2] = c[2]; this.d[i + 3] = 255;
  }

  scan(x0, y0, x1, y1, fn) {
    const k = this.k;
    for (let y = Math.floor(y0 * k); y <= Math.ceil(y1 * k); y++) {
      for (let x = Math.floor(x0 * k); x <= Math.ceil(x1 * k); x++) {
        const c = fn((x + 0.5) / k, (y + 0.5) / k, x, y);
        if (c) this.put(x, y, c);
      }
    }
  }

  // Shaded ellipsoid; flat = true keeps the plain colour (eyes, glows)
  ell(cx, cy, rx, ry, col, flat) {
    const rgb = hex(col);
    this.scan(cx - rx, cy - ry, cx + rx, cy + ry, (x, y, px, py) => {
      const u = (x - cx) / rx;
      const v = (y - cy) / ry;
      const q = u * u + v * v;
      if (q > 1) return null;
      return flat ? rgb : shade(rgb, 0.42 - u * 0.4 - v * 0.55 + Math.sqrt(1 - q) * 0.35, px, py);
    });
    return this;
  }

  // Shaded tapered limb
  cap(x1, y1, x2, y2, r1, r2, col, flat) {
    const rgb = hex(col);
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = dx * dx + dy * dy || 1;
    const r = Math.max(r1, r2);
    this.scan(Math.min(x1, x2) - r, Math.min(y1, y2) - r, Math.max(x1, x2) + r, Math.max(y1, y2) + r, (x, y, px, py) => {
      const t = clamp(((x - x1) * dx + (y - y1) * dy) / len, 0, 1);
      const rr = r1 + (r2 - r1) * t;
      const u = (x - x1 - dx * t) / rr;
      const v = (y - y1 - dy * t) / rr;
      if (u * u + v * v > 1) return null;
      return flat ? rgb : shade(rgb, 0.6 - u * 0.4 - v * 0.4, px, py);
    });
    return this;
  }

  // Polygon with a light gradient from l1 (top left) to l2 (bottom right)
  poly(pts, col, l1 = 0.9, l2 = 0.4) {
    const rgb = hex(col);
    const xs = pts.filter((_, i) => i % 2 === 0);
    const ys = pts.filter((_, i) => i % 2);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const y0 = Math.min(...ys);
    const y1 = Math.max(...ys);
    this.scan(x0, y0, x1, y1, (x, y, px, py) => {
      let inside = false;
      for (let i = 0, j = xs.length - 1; i < xs.length; j = i++) {
        if (ys[i] > y !== ys[j] > y && x < ((xs[j] - xs[i]) * (y - ys[i])) / (ys[j] - ys[i]) + xs[i]) inside = !inside;
      }
      if (!inside) return null;
      const t = ((x - x0) / (x1 - x0 + 0.01)) * 0.5 + ((y - y0) / (y1 - y0 + 0.01)) * 0.5;
      return shade(rgb, l1 + (l2 - l1) * t, px, py);
    });
    return this;
  }

  outline(col = "#0b080c") {
    const { n, d } = this;
    const rgb = hex(col);
    const a = new Uint8Array(n * n);
    for (let i = 0; i < n * n; i++) a[i] = d[i * 4 + 3] ? 1 : 0;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = x + y * n;
      if (a[i]) continue;
      if ((x && a[i - 1]) || (x < n - 1 && a[i + 1]) || (y && a[i - n]) || (y < n - 1 && a[i + n])) this.put(x, y, rgb);
    }
    return this;
  }

  canvas() {
    const c = document.createElement("canvas");
    c.width = c.height = this.n;
    c.getContext("2d").putImageData(new ImageData(this.d, this.n, this.n), 0, 0);
    return c;
  }
}

function paint(size, fn, ...args) {
  const p = new Painter(size);
  fn(p, ...args);
  return p.outline().canvas();
}

/* ---------- Monsters. pose: 0 and 1 idle, 2 attack ---------- */
const MON_ART = {
  rat(p, s) {
    const b = s === 1 ? 1 : 0;
    const a = s === 2 ? -6 : 0;
    p.cap(46, 52, 60, 40 - b * 3, 2.5, 1.5, "#b57f7c").cap(60, 40 - b * 3, 56, 26, 1.5, 1, "#b57f7c");
    p.ell(36, 44 + b, 19, 16, "#6e5548").ell(28, 48 + b, 13, 11, "#8a6c59");
    p.cap(20, 56, 17, 62, 3, 2.5, "#b57f7c").cap(38, 57, 40, 62, 4, 3, "#b57f7c");
    p.ell(14, 26 + a + b, 6, 7, "#6e5548").ell(14, 27 + a + b, 3.5, 4.5, "#c98b86");
    p.ell(35, 25 + a + b, 6, 7, "#6e5548").ell(35, 26 + a + b, 3.5, 4.5, "#c98b86");
    p.ell(24, 36 + a + b, 13, 11, "#7d6151").ell(23, 42 + a + b, 7, 6, "#a3846d");
    if (s === 2) p.ell(23, 47 + a, 6, 6, "#3a0f12", true);
    p.ell(23, 39 + a + b, 2.6, 2, "#e79a97");
    p.poly([20, 44 + a + b, 23, 44 + a + b, 21.5, 51 + a + b], "#f1e6c8").poly([24, 44 + a + b, 27, 44 + a + b, 25.5, 51 + a + b], "#f1e6c8");
    p.ell(18, 34 + a + b, 2.4, 2.4, "#ff3b2f", true).ell(29, 34 + a + b, 2.4, 2.4, "#ff3b2f", true);
  },
  slime(p, s) {
    const b = [0, 4, -8][s];
    const g = "#57b04a";
    p.ell(32, 56, 28, 7, "#3c8a3a").ell(32, 44 + b, 23 - b / 2, 19 - b, g);
    p.ell(14, 54, 8, 6, g).ell(51, 55, 7, 5, g).ell(33, 50, 15, 9, "#7fd163");
    p.ell(24, 34 + b, 5, 3.5, "#d6ffb8", true);
    p.ell(24, 43 + b, 5, 6, "#f6ffe4", true).ell(41, 41 + b, 6, 7, "#f6ffe4", true);
    p.ell(25, 44 + b, 2.3, 3, "#1b2a12", true).ell(40, 42 + b, 2.6, 3.4, "#1b2a12", true);
    if (s === 2) p.ell(33, 48, 10, 7, "#173315", true); else p.cap(26, 53, 40, 53, 1.3, 1.3, "#1f4a1c", true);
    p.cap(20, 58, 25, 56, 1.6, 1.4, "#e9e0c4").cap(44, 57, 48, 59, 1.4, 1.4, "#e9e0c4");
  },
  skel(p, s) {
    const b = s === 1 ? 1 : 0;
    const w = "#ded2ae";
    p.cap(27, 43, 25, 52, 2.4, 2, w).cap(25, 52, 25, 60, 2, 2, w).cap(37, 43, 39, 52, 2.4, 2, w).cap(39, 52, 39, 60, 2, 2, w);
    p.cap(25, 61, 21, 61, 1.8, 1.6, w).cap(39, 61, 43, 61, 1.8, 1.6, w);
    p.ell(32, 42 + b, 8, 4, w).cap(32, 24 + b, 32, 42 + b, 2, 2, w);
    for (let i = 0; i < 4; i++) p.cap(24 + i * 0.7, 27 + i * 3.6 + b, 40 - i * 0.7, 27 + i * 3.6 + b, 1.4, 1.4, w);
    p.poly([25, 40, 39, 40, 41, 52, 34, 49, 30, 54, 24, 49], "#7d2b2b");
    p.cap(41, 25 + b, 49, 33 + b, 2.6, 1.8, w).cap(49, 33 + b, 45, 40 + b, 1.8, 1.8, w);
    p.ell(47, 40 + b, 9.5, 10.5, "#6b4a2b").ell(47, 40 + b, 7, 8, "#94683a").ell(47, 40 + b, 2.6, 2.8, "#b9b9c2");
    if (s === 2) {
      p.cap(23, 25, 18, 15, 2.6, 1.8, w).cap(18, 15, 22, 7, 1.8, 1.8, w);
      p.poly([21, 8, 25, 5, 48, 1, 52, 3, 27, 10], "#b9c0cc").cap(20, 11, 25, 3, 1.4, 1.4, "#8a6a2f");
    } else {
      p.cap(23, 25 + b, 15, 33 + b, 2.6, 1.8, w).cap(15, 33 + b, 13, 40 + b, 1.8, 1.8, w);
      p.poly([11, 37 + b, 15, 37 + b, 12, 9 + b, 9, 6 + b, 8, 10 + b], "#b9c0cc").cap(8, 38 + b, 18, 38 + b, 1.4, 1.4, "#8a6a2f");
    }
    p.ell(32, 13 + b, 9.5, 9, w).ell(32, 20 + b, 6, 4, w);
    p.ell(28, 13.5 + b, 3, 3.2, "#1c1016", true).ell(36, 13.5 + b, 3, 3.2, "#1c1016", true);
    p.ell(28, 14 + b, 1.2, 1.2, "#ff7a2a", true).ell(36, 14 + b, 1.2, 1.2, "#ff7a2a", true);
    p.poly([32, 16 + b, 33.5, 19 + b, 30.5, 19 + b], "#1c1016", 0.2, 0.2);
    p.cap(28, 21.5 + b, 36, 21.5 + b, 0.8, 0.8, "#3a2b22", true);
  },
  spider(p, s) {
    const b = s === 1 ? 2 : 0;
    const c = "#4b3a5e";
    for (const m of [-1, 1]) for (let i = 0; i < 4; i++) {
      const up = s === 2 && i === 0 ? -14 : 0;
      const kx = 32 + m * (19 + (i % 2) * 5);
      const ky = 18 + i * 8 + (i % 2 ? b : -b) + up;
      p.cap(32 + m * 8, 40, kx, ky, 2.4, 2, c).cap(kx, ky, 32 + m * (28 + (i % 2) * 2), 46 + i * 5 + up, 2, 1, c);
    }
    p.ell(32, 30 + b / 2, 16, 15, "#5a4270").ell(32, 25 + b / 2, 5, 4, "#d0473c").ell(32, 33 + b / 2, 3.5, 4, "#d0473c");
    p.ell(32, 45, 11, 9, "#6d5386");
    [[27, 42, 2.6], [37, 42, 2.6], [23.5, 45, 1.7], [40.5, 45, 1.7], [30, 38.5, 1.4], [34, 38.5, 1.4]].forEach(([x, y, r]) => p.ell(x, y, r, r, "#ffcf3d", true));
    p.poly([26, 50, 30, 50, 28, 59], "#f0e2c0").poly([34, 50, 38, 50, 36, 59], "#f0e2c0");
  },
  cult(p, s) {
    const b = s === 1 ? 1 : 0;
    const r = "#8e2430";
    p.poly([24, 20, 40, 20, 50, 62, 14, 62], r, 0.95, 0.25).poly([29, 24, 35, 24, 37, 62, 27, 62], "#5b1420");
    p.cap(25, 26 + b, 15, 38 + b, 5, 4, r);
    if (s === 2) {
      p.cap(39, 26, 48, 20, 5, 4, r).ell(50, 15, 8, 8, "#7a35c9", true).ell(50, 15, 5, 5, "#c58bff", true).ell(50, 15, 2.4, 2.4, "#ffffff", true);
    } else p.cap(39, 26 + b, 47, 36 + b, 5, 4, r).ell(47, 38 + b, 3, 3, "#c79a78");
    p.cap(12, 62, 12, 12 + b, 1.5, 1.5, "#6b4a2b").ell(12, 38 + b, 3, 3, "#c79a78");
    p.poly([12, 2 + b, 17, 9 + b, 12, 16 + b, 7, 9 + b], "#9a55e0", 1.2, 0.6);
    p.poly([32, 1 + b, 43, 14 + b, 41, 25 + b, 23, 25 + b, 21, 14 + b], r, 1, 0.4);
    p.ell(32, 17 + b, 6.5, 7, "#14090e", true).ell(29.4, 16 + b, 1.5, 1.2, "#d9a0ff", true).ell(34.6, 16 + b, 1.5, 1.2, "#d9a0ff", true);
    p.cap(23, 40, 41, 40, 1.5, 1.5, "#d6a83c");
  },
  ghost(p, s) {
    const b = [0, 2, -3][s];
    const c = "#8fc7cf";
    p.poly([20, 24 + b, 44, 24 + b, 50, 44, 46, 58, 41, 50, 36, 62, 31, 51, 25, 60, 21, 49, 15, 54, 14, 42], c, 1, 0.15);
    p.ell(32, 20 + b, 13, 14, "#b5e2e4");
    p.cap(19, 30 + b, 8, s === 2 ? 20 : 40, 4, 2.5, c).cap(45, 30 + b, 56, s === 2 ? 20 : 40, 4, 2.5, c);
    [-3, 0, 3].forEach((i) => {
      const y = s === 2 ? 18 : 41;
      const e = s === 2 ? -8 : 7;
      p.cap(8 + i, y, 7 + i * 1.6, y + e, 1.2, 0.8, "#d8f6f4").cap(56 + i, y, 57 + i * 1.6, y + e, 1.2, 0.8, "#d8f6f4");
    });
    p.ell(27, 18 + b, 3.2, 4.4, "#0d2530", true).ell(37, 18 + b, 3.2, 4.4, "#0d2530", true);
    p.ell(27, 19 + b, 1.2, 1.4, "#7dfff0", true).ell(37, 19 + b, 1.2, 1.4, "#7dfff0", true);
    p.ell(32, 27 + b, 3.5, s === 2 ? 7 : 3.5, "#0d2530", true);
  },
  golem(p, s) {
    const b = s === 1 ? 1 : 0;
    const r = "#6a5d5a";
    const l = "#ff8a1f";
    p.ell(23, 55, 7, 8, r).ell(41, 55, 7, 8, r).cap(18, 61, 27, 61, 3, 3, r).cap(37, 61, 46, 61, 3, 3, r);
    p.ell(32, 32 + b, 19, 17, r).ell(32, 44 + b, 13, 9, r);
    if (s === 2) p.cap(15, 24, 9, 12, 7, 7, r).ell(10, 8, 8, 8, r).cap(49, 24, 55, 12, 7, 7, r).ell(54, 8, 8, 8, r);
    else p.cap(14, 26 + b, 8, 42 + b, 7, 6, r).ell(8, 47 + b, 8, 8, r).cap(50, 26 + b, 56, 42 + b, 7, 6, r).ell(56, 47 + b, 8, 8, r);
    p.ell(32, 13 + b, 9, 8, "#7d6e69");
    p.ell(28, 13 + b, 2.2, 1.6, "#fff0a0", true).ell(36, 13 + b, 2.2, 1.6, "#fff0a0", true).cap(28, 18 + b, 36, 18 + b, 1.2, 1.2, l, true);
    [[32, 24, 28, 31], [28, 31, 34, 36], [34, 36, 31, 44], [34, 36, 42, 33], [28, 31, 20, 32]].forEach(([a, c, d, e]) => {
      p.cap(a, c + b, d, e + b, 1.7, 1.3, l, true).cap(a, c + b, d, e + b, 0.7, 0.5, "#ffe58a", true);
    });
  },
  boss(p, s) {
    const b = s === 1 ? 1 : 0;
    const r = "#3f2d63";
    const w = "#d9d2b4";
    p.poly([18, 22, 46, 22, 58, 63, 6, 63], r, 1, 0.2).poly([27, 24, 37, 24, 41, 63, 23, 63], "#1d1433");
    p.cap(20, 26 + b, 9, 38 + b, 7, 5, r).cap(9, 40 + b, 9, 45 + b, 2, 2, w);
    p.poly([14, 25 + b, 25, 18 + b, 24, 30 + b], "#c9a23a").poly([50, 25 + b, 39, 18 + b, 40, 30 + b], "#c9a23a");
    p.cap(8, 63, 8, 14 + b, 1.6, 1.6, "#2a2130").ell(8, 9 + b, 6, 6, "#36d6b0").ell(8, 9 + b, 3, 3, "#d8fff2", true);
    p.poly([1, 16 + b, 4, 3 + b, 5, 15 + b], "#c9a23a").poly([15, 16 + b, 12, 3 + b, 11, 15 + b], "#c9a23a");
    if (s === 2) {
      p.cap(44, 26, 54, 16, 7, 5, r).cap(54, 15, 55, 11, 2, 2, w);
      p.ell(55, 8, 8, 8, "#1c8f77", true).ell(55, 8, 5, 5, "#5cf2cc", true).ell(55, 8, 2.3, 2.3, "#ffffff", true);
    } else {
      p.cap(44, 26 + b, 54, 38 + b, 7, 5, r);
      [-3, 0, 3].forEach((i) => p.cap(54 + i * 0.6, 41 + b, 55 + i * 1.3, 48 + b, 1.3, 0.9, w));
    }
    p.ell(32, 16 + b, 9, 9.5, w).ell(32, 23 + b, 6, 4.5, w);
    p.poly([21, 11 + b, 20, 0, 26, 6 + b, 29, 0, 32, 5 + b, 35, 0, 38, 6 + b, 44, 0, 43, 11 + b], "#e0b43c", 1.2, 0.5);
    p.ell(32, 8.5 + b, 1.8, 1.8, "#e2323c", true);
    p.ell(28, 16.5 + b, 3, 3, "#120b18", true).ell(36, 16.5 + b, 3, 3, "#120b18", true);
    p.ell(28, 17 + b, 1.5, 1.5, "#5cf2cc", true).ell(36, 17 + b, 1.5, 1.5, "#5cf2cc", true);
    p.poly([32, 19 + b, 33.5, 22 + b, 30.5, 22 + b], "#120b18", 0.2, 0.2);
    [28, 30.6, 33.2, 35.8].forEach((x) => p.cap(x, 24 + b, x, 26 + b, 0.6, 0.6, "#4a3d33", true));
  },
};

/* ---------- Items, also used as the weapon in hand ---------- */
const potion = (col, lit) => (p) => {
  p.poly([26, 10, 38, 10, 38, 28, 26, 28], "#9fb4bd").ell(32, 42, 18, 17, col).ell(26, 36, 5, 4, lit, true);
  p.poly([25, 3, 39, 3, 38, 12, 26, 12], "#8a5b33").cap(25, 20, 39, 20, 2, 2, "#c9b26a");
};
const scroll = (col) => (p) => {
  p.poly([16, 12, 48, 12, 48, 52, 16, 52], "#e6d5a5", 1.05, 0.7).cap(14, 11, 50, 11, 5, 5, "#cdb77f").cap(14, 53, 50, 53, 5, 5, "#cdb77f");
  p.ell(32, 32, 9, 9, col).ell(32, 32, 4, 4, "#ffffff", true);
};
const amulet = (col) => (p) => {
  [[32, 40, 14, 22], [14, 22, 20, 7], [32, 40, 50, 22], [50, 22, 44, 7], [20, 7, 44, 7]].forEach(([a, b, c, d]) => p.cap(a, b, c, d, 1.8, 1.8, "#e0b43c"));
  p.ell(32, 45, 13, 13, "#c9952f").ell(32, 45, 8.5, 8.5, col).ell(29, 42, 2.6, 2.2, "#ffffff", true);
};
const armour = (col, trim) => (p) => {
  p.poly([14, 12, 26, 8, 38, 8, 50, 12, 60, 28, 50, 34, 47, 28, 48, 58, 16, 58, 17, 28, 14, 34, 4, 28], col, 1, 0.4);
  p.ell(32, 9, 7, 6, "#1a1416", true).cap(17, 45, 47, 45, 2.5, 2.5, trim).ell(32, 45, 3.5, 3.5, "#e0b43c");
};
const shield = (col, trim) => (p) => {
  p.poly([8, 8, 32, 3, 56, 8, 54, 36, 32, 62, 10, 36], trim, 1.1, 0.5).poly([14, 13, 32, 9, 50, 13, 48, 34, 32, 54, 16, 34], col);
  p.poly([29, 10, 35, 10, 35, 52, 29, 52], trim, 1.1, 0.7).ell(32, 28, 7, 7, trim);
};
// Blades run from the grip (bottom right) to the tip (top left)
const blade = (len, wid, col, guard, grip, glow) => (p) => {
  const x = 46 - len;
  const y = 46 - len;
  p.cap(48, 48, 58, 58, 2.8, 2.8, grip).ell(59, 59, 3.6, 3.6, guard);
  p.poly([46 - wid, 46 + wid, 46 + wid, 46 - wid, x + wid * 1.6, y, x - 3, y - 3, x, y + wid * 1.6], col, 1.2, 0.75);
  p.poly([46 - wid, 46 + wid, 46, 46, x - 3, y - 3, x, y + wid * 1.6], col, 0.75, 0.4);
  if (glow) for (let i = 8; i < len - 4; i += 8) p.ell(46 - i, 46 - i, 1.8, 1.8, glow, true);
  p.cap(39, 55, 55, 39, 2.6, 2.6, guard);
};
const ITEM_ART = {
  dague: blade(22, 3, "#a98f78", "#6e5a45", "#54402f"),
  epee: blade(31, 3.4, "#c3cad4", "#a5803a", "#5b3a26"),
  longue: blade(40, 4, "#d5dde8", "#d2a640", "#6b2330"),
  rune: blade(40, 4.6, "#8f7fd6", "#e0b43c", "#2c2147", "#a8fff0"),
  masse(p) {
    p.cap(26, 26, 58, 58, 2.6, 3, "#7a5535").cap(50, 50, 58, 58, 3.6, 3.6, "#4a2f20");
    [[18, 5], [5, 18], [31, 18], [18, 31], [8, 8], [28, 8], [8, 28]].forEach(([x, y]) => p.cap(18, 18, x, y, 3.4, 1, "#c3cad4"));
    p.ell(18, 18, 10, 10, "#8f97a5");
  },
  hache(p) {
    p.cap(12, 12, 59, 59, 2.8, 3, "#7a5535").cap(50, 50, 58, 58, 3.6, 3.6, "#4a2f20");
    p.poly([17, 17, 23, 0, 33, 1, 41, 5, 45, 13, 46, 23, 29, 29], "#c3cad4", 1.2, 0.6).poly([17, 17, 29, 29, 13, 33], "#8f97a5", 0.9, 0.4);
    p.ell(23, 23, 5, 5, "#a5803a");
  },
  tunique: armour("#8a7a5c", "#5b4630"),
  cuir: armour("#8a5530", "#4a2f20"),
  maille(p) {
    armour("#8b94a1", "#5b4630")(p);
    for (let y = 16; y < 56; y += 5) for (let x = 20 + (y % 2) * 2; x < 46; x += 5) if (Math.abs(y - 45) > 3) p.ell(x, y, 1, 1, "#4c535e", true);
  },
  plates(p) {
    armour("#b8c2d0", "#7d2b2b")(p);
    p.poly([20, 18, 44, 18, 40, 36, 32, 41, 24, 36], "#d9e2ee", 1.2, 0.6).ell(10, 23, 7, 7, "#d9e2ee").ell(54, 23, 7, 7, "#d9e2ee");
  },
  rondache(p) {
    p.ell(32, 32, 27, 27, "#6f7681").ell(32, 32, 22, 22, "#8a5a33").cap(32, 12, 32, 52, 1, 1, "#4a2f20", true).cap(20, 15, 20, 49, 1, 1, "#4a2f20", true).cap(44, 15, 44, 49, 1, 1, "#4a2f20", true).ell(32, 32, 8, 8, "#b9c0cc");
  },
  ecu: shield("#9c2f35", "#c3cad4"),
  pavois(p) {
    shield("#3f3570", "#e0b43c")(p);
    [[22, 20], [42, 20], [22, 38], [42, 38]].forEach(([x, y]) => p.ell(x, y, 2.4, 2.4, "#a8fff0", true));
  },
  rubis: amulet("#e2323c"),
  saphir: amulet("#3c7de2"),
  vie: potion("#cf2b36", "#ffb3a8"),
  mana: potion("#2f62d8", "#b4d6ff"),
  pgivre: scroll("#58c4ee"),
  psoin: scroll("#f0c044"),
  cle(p) {
    p.ell(32, 15, 13, 13, "#e0b43c").ell(32, 15, 6, 6, "#4a3310", true).cap(32, 28, 32, 60, 3.2, 3.2, "#e0b43c").cap(34, 57, 44, 57, 3, 3, "#e0b43c").cap(34, 47, 41, 47, 3, 3, "#e0b43c");
  },
  coeur(p) {
    p.ell(22, 24, 15, 15, "#1fb893").ell(42, 24, 15, 15, "#1fb893").poly([8, 28, 56, 28, 32, 60], "#1fb893", 0.8, 0.4).ell(20, 19, 5, 4, "#d8fff2", true);
  },
  feu(p) {
    p.poly([32, 2, 46, 22, 54, 40, 44, 58, 20, 58, 10, 40, 20, 26, 24, 32], "#e0451e", 1.1, 0.8).poly([33, 20, 44, 40, 38, 56, 24, 56, 20, 42, 28, 36], "#ff9a2e", 1.2, 1).ell(32, 48, 7, 9, "#fff0a0", true);
  },
  givre(p) {
    [[0, 26], [23, 13], [23, -13]].forEach(([x, y]) => p.cap(32 - x, 32 - y, 32 + x, 32 + y, 2.6, 2.6, "#7fd6f7"));
    [[32, 8], [32, 56], [12, 20], [52, 44], [52, 20], [12, 44]].forEach(([x, y]) => p.ell(x, y, 4.5, 4.5, "#d6f6ff"));
    p.ell(32, 32, 6, 6, "#ffffff", true);
  },
  soin(p) {
    p.ell(32, 32, 26, 26, "#d79a28").poly([26, 12, 38, 12, 38, 52, 26, 52], "#fff4d0", 1.1, 0.9).poly([12, 26, 52, 26, 52, 38, 12, 38], "#fff4d0", 1.1, 0.9);
  },
};

/* ---------- Scenery ---------- */
const PROP_ART = {
  barrel(p) {
    p.poly([15, 12, 49, 12, 54, 36, 49, 61, 15, 61, 10, 36], "#8a5a33", 1, 0.35);
    [22, 32, 42].forEach((x) => p.cap(x, 14, x, 60, 0.7, 0.7, "#4a2f20", true));
    p.cap(14, 22, 50, 22, 2.2, 2.2, "#7c828d").cap(13, 50, 51, 50, 2.2, 2.2, "#7c828d").ell(32, 12, 17, 5, "#6b4327").ell(32, 12, 13, 3, "#40281a", true);
  },
  chest(p, open) {
    p.poly([6, 36, 58, 36, 56, 61, 8, 61], "#8a4f2a", 1, 0.45);
    if (open) p.poly([6, 14, 58, 14, 58, 32, 6, 32], "#5b3219", 0.8, 0.5).poly([8, 30, 56, 30, 58, 37, 6, 37], "#1a0f0a", 0.3, 0.2);
    else p.poly([8, 22, 56, 22, 60, 36, 4, 36], "#a4642f", 1.15, 0.7);
    [12, 52].forEach((x) => p.cap(x, open ? 16 : 24, x, 59, 2, 2, "#d2a640"));
    p.cap(6, 37, 58, 37, 1.8, 1.8, "#d2a640");
    if (!open) p.poly([27, 32, 37, 32, 37, 46, 27, 46], "#e0b43c", 1.2, 0.6).ell(32, 38, 2, 2.6, "#1a0f0a", true);
  },
  torch(p, f) {
    p.cap(32, 60, 32, 36, 2.4, 3.2, "#6b4327").cap(27, 38, 37, 38, 2.6, 2.6, "#7c828d");
    const s = [0, 3, -3][f];
    p.poly([24, 36, 22, 24, 28 + s, 18, 32 + s, 3 + Math.abs(s), 38, 18, 42, 26, 40, 36], "#f0641e", 1.2, 1.1);
    p.poly([27, 36, 27, 26, 32 - s, 14, 37, 26, 37, 36], "#ffb52e", 1.2, 1.2).ell(32, 32, 3.4, 5, "#fff6c0", true);
  },
};

function heroFace(size, hurt) {
  return paint(size, (p) => {
    p.poly([4, 64, 14, 52, 50, 52, 60, 64], "#7d2b2b").ell(32, 34, 19, 23, "#d3a07a");
    p.poly([12, 38, 13, 50, 32, 63, 51, 50, 52, 38, 44, 46, 20, 46], "#6b3a1e", 0.9, 0.4).cap(26, 47, 38, 47, 1.6, 1.6, hurt > 1 ? "#5a1216" : "#8f4a3c", true);
    p.poly([9, 32, 12, 14, 24, 4, 40, 4, 52, 14, 55, 32, 46, 24, 18, 24], "#a2abb9", 1.15, 0.45).poly([29, 2, 35, 2, 36, 40, 28, 40], "#c9d1dc", 1.2, 0.6);
    p.poly([9, 28, 18, 26, 17, 46, 10, 42], "#a2abb9", 1, 0.5).poly([55, 28, 46, 26, 47, 46, 54, 42], "#a2abb9", 0.7, 0.3);
    p.ell(23, 33, 4, hurt > 1 ? 1.6 : 2.8, "#f4efe2", true).ell(41, 33, 4, hurt > 1 ? 1.6 : 2.8, "#f4efe2", true).ell(24, 33, 1.7, 1.7, "#2b4a6b", true).ell(40, 33, 1.7, 1.7, "#2b4a6b", true);
    p.cap(19, 28 + hurt, 27, 29, 1.2, 1.2, "#4a2614", true).cap(45, 28 + hurt, 37, 29, 1.2, 1.2, "#4a2614", true);
    if (hurt) p.cap(20, 37, 18, 45, 1.6, 1.2, "#b3131c", true).ell(44, 40, 2.4, 2, "#b3131c", true);
    if (hurt > 1) p.cap(38, 25, 43, 36, 1.6, 2, "#b3131c", true).cap(31, 49, 30, 57, 1.8, 1.4, "#b3131c", true);
  });
}

/* ---------- Tiling textures, 64x64. Alpha 0.5 marks pixels that glow. ---------- */
const THEMES = [
  null,
  { a: "#7e7f8c", b: "#6b6d7b", floor: "#6a6660", ceil: "#4d4a4c", bw: 32, bh: 16, deco: "moss", torch: [1.25, 0.8, 0.42] },
  { a: "#6c7d5e", b: "#5b6b55", floor: "#555f4c", ceil: "#434a3e", bw: 16, bh: 8, deco: "slime", torch: [1.1, 0.95, 0.45] },
  { a: "#a98d68", b: "#94785a", floor: "#7d6a50", ceil: "#5e4d3a", bw: 32, bh: 21.34, deco: "skull", torch: [1.3, 0.85, 0.45] },
  { a: "#6b5552", b: "#574645", floor: "#4f4341", ceil: "#392f30", bw: 32, bh: 32, deco: "lava", torch: [1.45, 0.62, 0.25] },
  { a: "#6a5a86", b: "#56486f", floor: "#4d4560", ceil: "#352e47", bw: 21.34, bh: 32, deco: "rune", torch: [0.65, 1.2, 1.05] },
];

function texture(fn) {
  const d = new Uint8ClampedArray(64 * 64 * 4);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const c = fn(x, y);
    const i = (x + y * 64) * 4;
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = c[3] ?? 255;
  }
  return d;
}

function makeTextures(floor) {
  const th = THEMES[floor];
  const rnd = rngFrom(floor * 999);
  const noise = Array.from({ length: 4096 }, () => rnd());
  const nz = (x, y) => noise[(x & 63) + (y & 63) * 64];
  const soft = (x, y, s) => {
    const n = 64 / s;
    const gx = Math.floor(x / s);
    const gy = Math.floor(y / s);
    const u = x / s - gx;
    const v = y / s - gy;
    const g = (i, j) => noise[((i + n) % n) * 7 + ((j + n) % n) * 131 + s];
    return (g(gx, gy) * (1 - u) + g(gx + 1, gy) * u) * (1 - v) + (g(gx, gy + 1) * (1 - u) + g(gx + 1, gy + 1) * u) * v;
  };
  const A = hex(th.a);
  const B = hex(th.b);
  const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
  const brick = (x, y) => {
    const row = Math.floor(y / th.bh);
    const xx = (x + (row % 2) * th.bw * 0.5) % 64;
    const col = Math.floor(xx / th.bw);
    const u = xx - col * th.bw;
    const v = y - row * th.bh;
    const tint = 0.82 + nz(col * 9 + 3, row * 13 + 5) * 0.36;
    const base = nz(col * 5, row * 11) > 0.5 ? A : B;
    let k = tint * (0.82 + soft(x, y, 8) * 0.25 + nz(x, y) * 0.14);
    if (u < 1 || v < 1) k *= 0.32;
    else if (u < 2 || v < 2) k *= 1.28;
    else if (u > th.bw - 1.6 || v > th.bh - 1.6) k *= 0.66;
    return mul(base, k);
  };
  const crack = (x, y) => {
    const path = 32 + Math.sin(y * 0.21) * 7 + Math.sin(y * 0.63 + 1) * 3;
    const side = 30 + (y - 30) * 0.9;
    return Math.abs(x - path) < 1.1 || (y > 28 && y < 48 && Math.abs(x - side - 2) < 0.9);
  };
  const deco = {
    moss(x, y) {
      const c = brick(x, y);
      const m = soft(x, y, 16) * 0.8 + soft(x, y, 8) * 0.4 + y / 160;
      return m > 0.86 ? mul([86, 122, 58], 0.6 + nz(x, y) * 0.7) : c;
    },
    slime(x, y) {
      const c = brick(x, y);
      const len = 14 + soft(x, 3, 4) * 46;
      if (y < len && soft(x, 40, 4) > 0.5) return mul([112, 178, 62], (y > len - 3 ? 1.25 : 0.75) + nz(x, y >> 2) * 0.2);
      return c;
    },
    skull(x, y) {
      const u = (x - 32) / 13;
      const v = (y - 30) / 15;
      if (Math.abs(x - 32) > 17 || y < 11 || y > 52) return brick(x, y);
      const q = u * u + v * v;
      const jaw = Math.abs(x - 32) < 7 && y > 40 && y < 49;
      const eye = (cx) => ((x - cx) / 3.6) ** 2 + ((y - 31) / 4) ** 2 < 1;
      const nose = Math.abs(x - 32) < (y - 36) / 2 && y > 36 && y < 40;
      if ((q < 1 || jaw) && !eye(26.5) && !eye(37.5) && !nose && !(jaw && y > 42 && x % 3 === 0)) {
        return shade([214, 198, 158], 0.85 - u * 0.3 - v * 0.35, x, y);
      }
      return Math.abs(x - 32) > 15 || y < 13 || y > 50 ? mul(B, 0.45) : [26, 18, 14];
    },
    lava(x, y) {
      const c = brick(x, y);
      const p1 = 20 + Math.sin(y * 0.18) * 8 + Math.sin(y * 0.7) * 2;
      const p2 = 24 + y * 0.45 + Math.sin(y * 0.5) * 3;
      const d = Math.min(Math.abs(x - p1), y > 20 ? Math.abs(x - p2) : 99);
      if (d < 1.2) return [255, 214, 92, 128];
      if (d < 2.6) return [238, 96, 24, 128];
      return d < 5 ? [c[0] * 1.3 + 20, c[1] * 0.85, c[2] * 0.7] : c;
    },
    rune(x, y) {
      const c = brick(x, y);
      const r = Math.hypot(x - 32, y - 32);
      const a = Math.atan2(y - 32, x - 32);
      const on = Math.abs(r - 19) < 1 || Math.abs(r - 13) < 0.8 || (r < 13 && Math.abs(Math.sin(a * 2.5)) < 0.13 && r > 4) || (r < 4 && r > 2);
      return on ? [78, 232, 196, 128] : r < 21 ? mul(c, 0.7) : c;
    },
  }[th.deco];
  const F = hex(th.floor);
  const C = hex(th.ceil);
  const slab = (x, y, col, s) => {
    const gx = Math.floor(x / s);
    const gy = Math.floor(y / s);
    const u = x - gx * s;
    const v = y - gy * s;
    let k = 0.8 + nz(gx * 17 + 1, gy * 29 + 2) * 0.3 + soft(x, y, 8) * 0.18 + nz(x, y) * 0.12;
    if (u < 1 || v < 1) k *= 0.38; else if (u < 2 || v < 2) k *= 1.2;
    return mul(col, k);
  };
  const wood = (x, y) => {
    const u = x % 11;
    let k = 0.75 + nz(x >> 1, y >> 4) * 0.35 + nz(x, y >> 3) * 0.2;
    if (u < 1) k *= 0.4;
    return mul([122, 78, 44], k);
  };
  return {
    wall: texture(brick),
    deco: texture(deco),
    crack: texture((x, y) => (crack(x, y) ? mul(B, 0.25) : crack(x - 1, y) ? mul(A, 1.25) : brick(x, y))),
    floor: texture((x, y) => slab(x, y, F, 32)),
    floor2: texture((x, y) => {
      if (Math.abs(x - 32) > 13 || Math.abs(y - 32) > 13) return slab(x, y, F, 32);
      const edge = Math.abs(x - 32) > 11 || Math.abs(y - 32) > 11;
      return edge || x % 6 < 2 ? [96, 98, 106] : [14, 12, 14];
    }),
    spike: texture((x, y) => {
      const u = (x % 16) - 8;
      const v = (y % 16) - 8;
      const r = u * u + v * v;
      return r < 9 ? [10, 8, 8] : r < 16 ? [112, 62, 50] : slab(x, y, F, 64);
    }),
    ceil: texture((x, y) => slab(x, y, C, 16)),
    door: texture((x, y) => {
      if (x < 4 || x > 59 || y < 4) return mul([84, 88, 98], 0.8 + nz(x, y) * 0.3);
      if ((y > 12 && y < 19) || (y > 44 && y < 51)) return mul([112, 116, 128], x % 10 === 5 && (y === 15 || y === 47) ? 1.6 : 0.75 + (y % 32 < 14 ? 0.35 : 0));
      if (Math.hypot(x - 50, y - 33) < 4) return mul([210, 166, 64], 0.7 + (34 - y) * 0.08);
      return wood(x, y);
    }),
    gate: texture((x, y) => {
      const lock = Math.abs(x - 32) < 9 && Math.abs(y - 34) < 11;
      if (lock) {
        if (Math.hypot(x - 32, y - 31) < 3 || (Math.abs(x - 32) < 1.5 && y > 30 && y < 41)) return [22, 14, 8];
        return mul([224, 180, 60], Math.abs(x - 32) > 7 || Math.abs(y - 34) > 9 ? 0.6 : 1);
      }
      const u = x % 10;
      const v = y % 16;
      if (u < 4) return mul([134, 138, 150], [0.6, 1.1, 0.85, 0.45][u]);
      if (v < 4) return mul([118, 122, 134], [1.1, 0.9, 0.7, 0.45][v]);
      return [16, 12, 16];
    }),
    step: texture((x, y) => slab(x, y, A, 64)),
  };
}
