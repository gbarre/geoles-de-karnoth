/* 3D rendering: low resolution, baked wall torches, dithered light. */
"use strict";

const VERT = `
#ifdef BAKED
attribute vec3 light; attribute float face;
#else
uniform vec3 uBaked;
#endif
varying vec2 vUv; varying vec3 vL; varying vec3 vW; varying float vD; varying float vF;
void main() {
  vUv = uv;
  #ifdef BAKED
  vL = light; vF = face;
  #else
  vL = uBaked; vF = 1.0;
  #endif
  vec4 w = modelMatrix * vec4(position, 1.0);
  vec4 e = viewMatrix * w;
  vW = w.xyz; vD = length(e.xyz);
  gl_Position = projectionMatrix * e;
}`;

const FRAG = `
precision highp float;
uniform sampler2D map; uniform vec3 uTorch; uniform float uFlick; uniform float uFlash; uniform vec3 uTint;
uniform float uGone; uniform float uGlow; uniform vec3 uPos[4]; uniform vec3 uCol[4];
varying vec2 vUv; varying vec3 vL; varying vec3 vW; varying float vD; varying float vF;
float b2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float b4(vec2 a) { return b2(0.5 * a) * 0.25 + b2(a); }
void main() {
  vec4 t = texture2D(map, vUv);
  float glow = uGlow;
  #ifdef CUT
  if (t.a < 0.5) discard;
  #else
  glow = max(glow, step(t.a, 0.75));
  #endif
  float bay = b4(gl_FragCoord.xy);
  if (uGone > bay) discard;
  vec3 l = vec3(0.045, 0.045, 0.07) + vL * uFlick + uTorch * vF * 1.35 / (1.0 + 0.42 * vD * vD);
  for (int i = 0; i < 4; i++) { float d = distance(vW, uPos[i]); l += uCol[i] * max(0.0, 1.0 - d / 3.2); }
  vec3 c = t.rgb * mix(min(l, vec3(1.25)), vec3(1.05), glow);
  c = mix(c, uTint, uFlash);
  c = floor(pow(c, vec3(0.92)) * 22.0 + bay) / 22.0;
  gl_FragColor = vec4(c, 1.0);
}`;

const V = { sprites: new Map(), dying: [], parts: [], nums: [], time: 0 };

function dataTex(d) {
  const f = new Uint8Array(d.length);
  for (let y = 0; y < 64; y++) f.set(d.subarray(y * 256, y * 256 + 256), (63 - y) * 256);
  const t = new THREE.DataTexture(f, 64, 64, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

function canvasTex(c) {
  const t = new THREE.CanvasTexture(c);
  t.magFilter = t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  return t;
}

function mat(map, defines, extra) {
  return new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, defines, side: THREE.DoubleSide,
    uniforms: {
      map: { value: map }, uTorch: V.uTorch, uFlick: V.uFlick, uPos: V.uPos, uCol: V.uCol,
      uBaked: { value: new THREE.Vector3() }, uFlash: { value: 0 }, uTint: { value: new THREE.Vector3(1, 1, 1) },
      uGone: { value: 0 }, uGlow: { value: 0 }, ...extra,
    },
  });
}

function initView(canvas) {
  V.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  V.gl.setClearColor(0x050406);
  V.scene = new THREE.Scene();
  V.cam = new THREE.PerspectiveCamera(64, 1.5, 0.05, 40);
  V.cam.rotation.order = "YXZ";
  V.uTorch = { value: new THREE.Vector3(1, 0.78, 0.5) };
  V.uFlick = { value: 1 };
  V.uPos = { value: [0, 1, 2, 3].map(() => new THREE.Vector3(0, -99, 0)) };
  V.uCol = { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) };
  V.quad = new THREE.PlaneGeometry(1, 1);
  V.tex = {};
  for (const k in MON_ART) V.tex[k] = [0, 1, 2].map((s) => canvasTex(paint(64, MON_ART[k], s)));
  for (const k in ITEM_ART) V.tex["i_" + k] = canvasTex(paint(32, ITEM_ART[k]));
  V.tex.barrel = canvasTex(paint(64, PROP_ART.barrel));
  V.tex.chest = canvasTex(paint(64, PROP_ART.chest, false));
  V.tex.chest2 = canvasTex(paint(64, PROP_ART.chest, true));
  V.tex.torch = [0, 1, 2].map((s) => canvasTex(paint(64, PROP_ART.torch, s)));
  V.tex.ombre = canvasTex(paint(32, (p) => p.ell(32, 32, 26, 26, "#7a35c9", true).ell(32, 32, 17, 17, "#c58bff", true).ell(32, 32, 8, 8, "#ffffff", true)));
  V.tex.dot = canvasTex(paint(8, (p) => p.poly([0, 0, 64, 0, 64, 64, 0, 64], "#ffffff", 1.2, 1.2)));

  const n = 220;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute("col", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  V.points = new THREE.Points(g, new THREE.ShaderMaterial({
    vertexShader: "attribute vec3 col; varying vec3 c; uniform float uH; void main() { c = col; vec4 e = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * e; gl_PointSize = max(1.0, uH * 0.03 / -e.z); }",
    fragmentShader: "varying vec3 c; void main() { gl_FragColor = vec4(c, 1.0); }",
    uniforms: { uH: { value: 200 } },
  }));
  V.points.frustumCulled = false;
}

function resizeView(w, h) {
  V.gl.setSize(w, h, false);
  V.cam.aspect = w / h;
  V.cam.fov = w / h < 1.15 ? 74 : 62;
  V.cam.updateProjectionMatrix();
  V.points.material.uniforms.uH.value = h;
}

function cellSees(L, x0, y0, x1, y1) {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 4;
  for (let i = 1; i < n; i++) {
    const x = Math.round(x0 + ((x1 - x0) * i) / n);
    const y = Math.round(y0 + ((y1 - y0) * i) / n);
    if ((x !== x0 || y !== y0) && (x !== x1 || y !== y1) && solid(L, x, y)) return false;
  }
  return true;
}

function solid(L, x, y) {
  if (x < 0 || y < 0 || x >= L.w || y >= L.h) return true;
  const t = L.g[x + y * L.w];
  if (t === T.WALL) return true;
  return (t === T.DOOR || t === T.LOCK || t === T.SECRET) && !L.doors[x + "," + y].open;
}

function bakedAt(L, x, z, cx, cy, out) {
  out[0] = out[1] = out[2] = 0;
  const th = THEMES[L.tier].torch;
  for (const t of V.near[cx + cy * L.w] || []) {
    const d = Math.hypot(t.x + DX[t.d] * 0.38 - x, t.y + DY[t.d] * 0.38 - z);
    const k = Math.max(0, 1 - d / 4.6) ** 2 * 1.15;
    out[0] += th[0] * k; out[1] += th[1] * k; out[2] += th[2] * k;
  }
  return out;
}

function buildView(L) {
  V.scene.traverse((o) => { if (o.geometry && o.geometry !== V.quad && o !== V.points) o.geometry.dispose(); });
  V.scene.clear();
  V.scene.add(V.points);
  V.sprites.clear();
  V.dying = [];
  V.parts = [];
  V.nums = [];
  V.level = L;
  const raw = makeTextures(L.tier);
  const tex = {};
  for (const k in raw) tex[k] = dataTex(raw[k]);

  // Which torches light which cell
  V.near = {};
  const at = (x, y) => L.g[x + y * L.w];
  for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
    if (at(x, y) === T.WALL) continue;
    V.near[x + y * L.w] = L.torches.filter((t) => Math.hypot(t.x - x, t.y - y) < 5.5 && cellSees(L, t.x, t.y, x, y));
  }

  const batch = {};
  const N = 4;
  const tmp = [0, 0, 0];
  const quad = (key, o, u, v, face, cx, cy, lit = 1) => {
    const b = batch[key] || (batch[key] = { p: [], t: [], l: [], f: [], i: [] });
    const base = b.f.length;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const s = i / N;
      const t = j / N;
      const X = o[0] + u[0] * s + v[0] * t;
      const Y = o[1] + u[1] * s + v[1] * t;
      const Z = o[2] + u[2] * s + v[2] * t;
      b.p.push(X, Y, Z);
      b.t.push(s, t);
      bakedAt(L, X, Z, cx, cy, tmp);
      const k = lit * (0.75 + 0.25 * clamp(Y * 1.6, 0, 1));
      b.l.push(tmp[0] * k, tmp[1] * k, tmp[2] * k);
      b.f.push(face);
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = base + i + j * (N + 1);
      b.i.push(a, a + 1, a + N + 1, a + 1, a + N + 2, a + N + 1);
    }
  };
  const hash = (x, y, d) => rngFrom(x * 73 + y * 179 + d * 31 + L.floor)();
  for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
    const c = at(x, y);
    if (c === T.WALL) continue;
    const x0 = x - 0.5;
    const z0 = y - 0.5;
    if (c !== T.STAIRS) quad(c === T.SPIKE ? "spike" : hash(x, y, 9) < 0.06 ? "floor2" : "floor", [x0, 0, z0 + 1], [1, 0, 0], [0, 0, -1], 0.92, x, y);
    quad("ceil", [x0, 1, z0], [1, 0, 0], [0, 0, 1], 0.7, x, y, 0.8);
    for (let d = 0; d < 4; d++) {
      if (at(x + DX[d], y + DY[d]) !== T.WALL) continue;
      const lit = L.torches.some((t) => t.x === x && t.y === y && t.d === d);
      const key = !lit && hash(x, y, d) < 0.24 ? "deco" : "wall";
      const o = [[x0, 0, z0], [x0 + 1, 0, z0], [x0 + 1, 0, z0 + 1], [x0, 0, z0 + 1]][d];
      const u = [[1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1]][d];
      quad(key, o, u, [0, 1, 0], d % 2 ? 0.8 : 1, x, y);
      if (c === T.STAIRS) quad("wall", [o[0], -1, o[2]], u, [0, 1, 0], 0.6, x, y, 0.5);
    }
  }
  for (const key in batch) {
    const b = batch[key];
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(b.p, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(b.t, 2));
    g.setAttribute("light", new THREE.Float32BufferAttribute(b.l, 3));
    g.setAttribute("face", new THREE.Float32BufferAttribute(b.f, 1));
    g.setIndex(b.i);
    V.scene.add(new THREE.Mesh(g, mat(tex[key], { BAKED: 1 })));
  }

  // Doors, gate and secret walls move, so each one is its own box
  V.doors = {};
  for (const k in L.doors) {
    const [x, y] = k.split(",").map(Number);
    const c = at(x, y);
    const secret = c === T.SECRET;
    const thin = 0.12;
    const o = L.doors[k];
    const g = secret ? new THREE.BoxGeometry(0.998, 1, 0.998) : o.axis ? new THREE.BoxGeometry(thin, 1, 1) : new THREE.BoxGeometry(1, 1, thin);
    const m = new THREE.Mesh(g, mat(tex[secret ? "crack" : c === T.LOCK ? "gate" : "door"], {}));
    m.position.set(x, 0.5, y);
    bakedAt(L, x, y, x, y, tmp);
    m.material.uniforms.uBaked.value.set(...tmp).multiplyScalar(0.8);
    m.userData = { k, s: o.open ? 1 : 0, secret };
    V.doors[k] = m;
    V.scene.add(m);
  }

  // Stairs going down
  if (L.stairs) {
    const { x, y, d } = L.stairs;
    for (let i = 0; i < 5; i++) {
      const g = d % 2 ? new THREE.BoxGeometry(0.2, 0.2, 1) : new THREE.BoxGeometry(1, 0.2, 0.2);
      const m = new THREE.Mesh(g, mat(tex.step, {}));
      m.position.set(x + DX[d] * (i * 0.2 - 0.4), -0.22 - i * 0.17, y + DY[d] * (i * 0.2 - 0.4));
      m.material.uniforms.uBaked.value.set(1, 0.8, 0.5).multiplyScalar(0.9 - i * 0.19);
      V.scene.add(m);
    }
  }

  // Spikes
  V.spikes = [];
  for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
    if (at(x, y) !== T.SPIKE) continue;
    const grp = new THREE.Group();
    const m = mat(tex.gate, {});
    bakedAt(L, x, y, x, y, tmp);
    m.uniforms.uBaked.value.set(...tmp).addScalar(0.25);
    const g = new THREE.ConeGeometry(0.045, 0.5, 5);
    for (let i = 0; i < 16; i++) {
      const s = new THREE.Mesh(g, m);
      s.position.set(((i % 4) - 1.5) * 0.25, 0.25, (Math.floor(i / 4) - 1.5) * 0.25);
      grp.add(s);
    }
    grp.position.set(x, -0.6, y);
    grp.userData = { x, y };
    V.spikes.push(grp);
    V.scene.add(grp);
  }

  V.torches = L.torches.map((t) => {
    const s = sprite(V.tex.torch[0], 0.55);
    s.position.set(t.x + DX[t.d] * 0.44, 0.56, t.y + DY[t.d] * 0.44);
    s.material.uniforms.uGlow.value = 1;
    V.scene.add(s);
    return s;
  });
}

function sprite(tex, size) {
  const m = new THREE.Mesh(V.quad, mat(tex, { CUT: 1 }));
  m.scale.set(size, size, 1);
  return m;
}

// Create the sprite of an entity on first use, then place it
function place(id, tex, size, x, y, z, seen) {
  let s = V.sprites.get(id);
  if (!s) {
    s = sprite(tex, size);
    V.sprites.set(id, s);
    V.scene.add(s);
  }
  s.material.uniforms.map.value = tex;
  s.scale.set(size, size, 1);
  s.position.set(x, y, z);
  s.rotation.y = V.cam.rotation.y;
  const b = bakedAt(V.level, x, z, Math.round(x), Math.round(z), [0, 0, 0]);
  s.material.uniforms.uBaked.value.set(b[0], b[1], b[2]);
  seen.add(id);
  return s;
}

function burst(x, y, z, col, n, speed = 1.6) {
  const c = hex(col).map((v) => v / 255);
  for (let i = 0; i < n && V.parts.length < 220; i++) {
    const a = Math.random() * 6.28;
    const s = Math.random() * speed;
    const k = 0.7 + Math.random() * 0.5;
    V.parts.push({ x, y, z, vx: Math.cos(a) * s, vy: Math.random() * speed, vz: Math.sin(a) * s, t: 0.4 + Math.random() * 0.5, c: c.map((v) => v * k) });
  }
}

function spikeUp(L, x, y, time) {
  const p = (time + ((x * 7 + y * 3) % 5) * 0.5) % 3;
  return p < 0.9 ? 1 : p > 2.6 ? 0.18 : 0;
}

function drawView(G, A, shots, dt) {
  V.time += dt;
  const L = G.L;
  const cam = V.cam;
  const back = 0.34;
  const bob = A.move && A.move.kind === "step" ? Math.abs(Math.sin((A.move.t / A.move.dur) * Math.PI)) * 0.025 : 0;
  const sh = A.shake > 0 ? A.shake * 0.12 : 0;
  cam.rotation.set(-0.05, A.yaw, 0);
  cam.position.set(A.x + Math.sin(A.yaw) * back + (Math.random() - 0.5) * sh, 0.54 + bob + (Math.random() - 0.5) * sh, A.y + Math.cos(A.yaw) * back);
  V.uFlick.value = 0.93 + Math.sin(V.time * 11) * 0.04 + Math.sin(V.time * 23.7) * 0.03;
  const f = 0.96 + Math.sin(V.time * 9.1) * 0.04;
  V.uTorch.value.set(f, 0.78 * f, 0.52 * f);

  for (const k in V.doors) {
    const m = V.doors[k];
    const goal = L.doors[k].open ? 1 : 0;
    const u = m.userData;
    u.s += clamp(goal - u.s, -dt * 2.2, dt * 2.2);
    m.position.y = 0.5 + (u.secret ? -u.s * 1.02 : u.s * 0.93);
    m.visible = !(u.secret && u.s >= 1);
  }
  V.spikes.forEach((s) => {
    const up = spikeUp(L, s.userData.x, s.userData.y, G.time);
    s.position.y += clamp(-0.6 + up * 0.56 - s.position.y, -dt * 2, dt * 7);
  });
  const fr = Math.floor(V.time * 9) % 3;
  V.torches.forEach((s, i) => {
    s.material.uniforms.map.value = V.tex.torch[(fr + i) % 3];
    s.rotation.y = A.yaw;
  });

  const seen = new Set();
  for (const o of L.props) {
    const z = o.t === "chest" ? 0.66 : 0.7;
    place(o.id, o.t === "barrel" ? V.tex.barrel : o.open ? V.tex.chest2 : V.tex.chest, z, o.x, z / 2 - 0.02, o.y, seen);
  }
  for (const o of L.items) {
    const big = o.k === "coeur" || o.k === "cle";
    const s = place(o.id, V.tex["i_" + o.k], big ? 0.38 : 0.3, o.x, 0.24 + Math.sin(V.time * 2.5 + o.id) * 0.03, o.y, seen);
    s.material.uniforms.uGlow.value = big ? 0.6 : 0.25;
    if (big && Math.random() < dt * 5) burst(o.x, 0.3, o.y, "#ffe08a", 1, 0.5);
  }
  for (const m of L.mons) {
    const d = MONS[m.k];
    const pose = m.wind > 0 || m.hitT > 0 ? 2 : Math.floor(V.time * 3 + m.id) % 2;
    let x = m.px ?? m.x;
    let z = m.py ?? m.y;
    if (m.hitT > 0 && !d.shot) { x += (A.x - x) * m.hitT * 1.2; z += (A.y - z) * m.hitT * 1.2; }
    const float = m.k === "ghost" || m.k === "boss" ? 0.05 + Math.sin(V.time * 2 + m.id) * 0.03 : 0;
    const s = place(m.id, V.tex[m.k][pose], d.sz, x, d.sz / 2 - 0.02 + float, z, seen);
    const u = s.material.uniforms;
    u.uFlash.value = m.flash > 0 ? 0.75 : m.wind > 0 ? 0.18 + Math.sin(V.time * 30) * 0.12 : m.slow > 0 ? 0.35 : 0;
    if (m.flash > 0) u.uTint.value.set(1, 0.95, 0.9);
    else if (m.wind > 0) u.uTint.value.set(1, 0.25, 0.15);
    else u.uTint.value.set(0.4, 0.75, 1);
    u.uGlow.value = m.k === "ghost" ? 0.35 : 0;
    u.uGone.value = m.k === "ghost" ? 0.22 : 0;
  }
  let li = 0;
  for (const o of shots) {
    const s = place(o.id, o.k === "ombre" ? V.tex.ombre : V.tex["i_" + o.k], 0.3, o.x, 0.48, o.y, seen);
    s.material.uniforms.uGlow.value = 1;
    if (li < 4) {
      V.uPos.value[li].set(o.x, 0.5, o.y);
      const c = { feu: [1.3, 0.6, 0.2], givre: [0.3, 0.8, 1.2], ombre: [0.7, 0.3, 1.1] }[o.k];
      V.uCol.value[li++].set(...c);
    }
    if (Math.random() < dt * 40) burst(o.x, 0.48, o.y, { feu: "#ff9a2e", givre: "#9fe8ff", ombre: "#b06cff" }[o.k], 1, 0.4);
  }
  for (; li < 4; li++) V.uCol.value[li].set(0, 0, 0);

  // Removed monsters dissolve; everything else just disappears
  for (const [id, s] of V.sprites) {
    if (seen.has(id)) continue;
    V.sprites.delete(id);
    if (V.killed && V.killed.has(id)) { V.killed.delete(id); V.dying.push({ s, t: 0 }); } else { V.scene.remove(s); s.material.dispose(); }
  }
  V.dying = V.dying.filter((o) => {
    o.t += dt * 1.8;
    o.s.material.uniforms.uGone.value = o.t;
    o.s.material.uniforms.uFlash.value = Math.max(0, 0.8 - o.t * 2);
    o.s.position.y -= dt * 0.15;
    if (o.t < 1) return true;
    V.scene.remove(o.s);
    o.s.material.dispose();
    return false;
  });

  const pos = V.points.geometry.attributes.position;
  const col = V.points.geometry.attributes.col;
  V.parts = V.parts.filter((p) => {
    p.t -= dt; p.vy -= dt * 4;
    p.x += p.vx * dt; p.y = Math.max(0.01, p.y + p.vy * dt); p.z += p.vz * dt;
    return p.t > 0;
  });
  V.parts.forEach((p, i) => { pos.setXYZ(i, p.x, p.y, p.z); col.setXYZ(i, ...p.c); });
  V.points.geometry.setDrawRange(0, V.parts.length);
  pos.needsUpdate = col.needsUpdate = true;
  V.gl.render(V.scene, cam);
}

/* ---------- Overlay: weapon in hand, shield and damage numbers ---------- */
const DIGIT_ROWS = {
  0: [7, 5, 5, 5, 7], 1: [2, 6, 2, 2, 7], 2: [7, 1, 7, 4, 7], 3: [7, 1, 3, 1, 7], 4: [5, 5, 7, 1, 1],
  5: [7, 4, 7, 1, 7], 6: [7, 4, 7, 5, 7], 7: [7, 1, 2, 2, 2], 8: [7, 5, 7, 5, 7], 9: [7, 5, 7, 1, 7], "+": [0, 2, 7, 2, 0],
};
const handCache = {};

function floatNum(x, y, z, text, col) {
  V.nums.push({ x, y, z, text: String(text), col, t: 0.9 });
}

function drawOverlay(ctx, w, h, G, A, dt) {
  ctx.clearRect(0, 0, w, h);
  const v = new THREE.Vector3();
  V.nums = V.nums.filter((n) => {
    n.t -= dt;
    n.y += dt * 0.35;
    v.set(n.x, n.y, n.z).project(V.cam);
    if (v.z < 1) {
      const s = 2;
      let X = Math.round((v.x * 0.5 + 0.5) * w - n.text.length * 2 * s);
      const Y = Math.round((0.5 - v.y * 0.5) * h);
      for (const ch of n.text) {
        const rows = DIGIT_ROWS[ch];
        for (const [c, o] of [["#0b080c", 1], [n.col, 0]]) {
          ctx.fillStyle = c;
          rows.forEach((r, j) => { for (let i = 0; i < 3; i++) if (r & (4 >> i)) ctx.fillRect(X + i * s + o, Y + j * s + o, s, s); });
        }
        X += 4 * s;
      }
    }
    return n.t > 0;
  });
  if (G.demo) return;
  ctx.imageSmoothingEnabled = false;
  const hand = (k, size) => handCache[k + size] || (handCache[k + size] = paint(size, ITEM_ART[k]));
  const walk = A.move && A.move.kind === "step" ? Math.sin((A.move.t / A.move.dur) * Math.PI) * 4 : 0;
  const idle = Math.sin(V.time * 1.8) * 1.5;
  // Sized on the smaller side, so a phone in portrait keeps a clear view
  const unit = Math.min(h, w * 0.8);
  const big = Math.round(unit * 0.5);
  const sh = Math.round(unit * 0.38);
  const dim = 0.35;
  if (G.p.eq.s) {
    ctx.drawImage(hand(G.p.eq.s, sh), Math.round(-sh * 0.3), Math.round(h - sh * 0.62 + walk - idle - (A.block > 0 ? sh * 0.4 : 0)));
  }
  if (G.p.eq.w) {
    // The swing goes from top right to bottom left
    const t = A.swing > 0 ? 1 - A.swing / A.swingMax : 0;
    const a = t > 0 ? Math.sin(t * Math.PI) : 0;
    ctx.save();
    ctx.translate(w * 0.93 - a * w * 0.38, h + big * 0.1 + walk + idle - a * big * 0.35);
    ctx.rotate(0.35 - a * 1.5 + (t > 0 && t < 0.25 ? t * 1.6 : 0));
    ctx.drawImage(hand(G.p.eq.w, big), -big * 0.86, -big * 0.86);
    ctx.restore();
  }
  if (A.cast > 0) {
    ctx.globalAlpha = A.cast * dim * 2;
    ctx.fillStyle = A.castCol;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
  }
}
