/* Game data and dungeon generation. No DOM access: this file also runs in Node. */
"use strict";

const T = { WALL: 0, FLOOR: 1, DOOR: 2, LOCK: 3, SECRET: 4, SPIKE: 5, STAIRS: 6 };
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
const LAST_FLOOR = 5;

const FLOORS = [
  null,
  { name: "La crypte oubliée", mons: ["rat", "rat", "slime", "skel"] },
  { name: "Les égouts", mons: ["rat", "slime", "slime", "skel", "spider"] },
  { name: "Les catacombes", mons: ["skel", "skel", "spider", "cult", "ghost"] },
  { name: "La forge noire", mons: ["spider", "cult", "golem", "ghost", "skel"] },
  { name: "Le sanctuaire de Karnoth", mons: ["ghost", "cult", "golem", "skel"] },
];

// slot: w weapon, s shield, a armour, n amulet, c consumable, p scroll
const ITEMS = {
  dague: { n: "Dague rouillée", slot: "w", lo: 3, hi: 6, cd: 0.45 },
  epee: { n: "Épée courte", slot: "w", lo: 5, hi: 9, cd: 0.6 },
  masse: { n: "Masse d'armes", slot: "w", lo: 9, hi: 14, cd: 0.95 },
  longue: { n: "Épée longue", slot: "w", lo: 10, hi: 16, cd: 0.7 },
  hache: { n: "Hache de guerre", slot: "w", lo: 17, hi: 26, cd: 1.05 },
  rune: { n: "Lame runique", slot: "w", lo: 17, hi: 25, cd: 0.6 },
  tunique: { n: "Tunique", slot: "a", def: 1 },
  cuir: { n: "Armure de cuir", slot: "a", def: 2 },
  maille: { n: "Cotte de mailles", slot: "a", def: 4 },
  plates: { n: "Armure de plates", slot: "a", def: 6 },
  rondache: { n: "Rondache", slot: "s", def: 1 },
  ecu: { n: "Écu d'acier", slot: "s", def: 2 },
  pavois: { n: "Pavois runique", slot: "s", def: 4 },
  rubis: { n: "Amulette de rubis", slot: "n", hp: 20 },
  saphir: { n: "Amulette de saphir", slot: "n", mp: 20 },
  vie: { n: "Potion de vie", slot: "c", heal: 30 },
  mana: { n: "Potion de mana", slot: "c", mana: 25 },
  pgivre: { n: "Parchemin de givre", slot: "p", spell: "givre" },
  psoin: { n: "Parchemin de soin", slot: "p", spell: "soin" },
  cle: { n: "Clé de la grille", slot: "k" },
  coeur: { n: "Cœur de Karnoth", slot: "k" },
};

const SPELLS = {
  feu: { n: "Boule de feu", mp: 6, dmg: [12, 18] },
  givre: { n: "Trait de givre", mp: 5, dmg: [7, 11], slow: 4 },
  soin: { n: "Soin", mp: 12, heal: 28 },
};

// mv: seconds per step, cd: seconds between attacks, sz: sprite size in cells
const MONS = {
  rat: { n: "Rat géant", hp: 13, atk: [4, 7], mv: 0.55, cd: 1.1, wind: 0.35, xp: 6, sz: 0.62 },
  slime: { n: "Gelée", hp: 30, atk: [6, 10], mv: 1.1, cd: 1.5, wind: 0.5, xp: 10, sz: 0.7 },
  skel: { n: "Squelette", hp: 32, atk: [8, 13], mv: 0.8, cd: 1.3, wind: 0.45, xp: 14, sz: 0.95 },
  spider: { n: "Araignée", hp: 36, atk: [9, 14], mv: 0.45, cd: 1.2, wind: 0.35, xp: 18, sz: 0.8 },
  cult: { n: "Cultiste", hp: 44, atk: [11, 16], mv: 0.85, cd: 1.9, wind: 0.6, xp: 24, sz: 0.95, shot: "ombre" },
  ghost: { n: "Spectre", hp: 54, atk: [14, 20], mv: 0.6, cd: 1.4, wind: 0.4, xp: 30, sz: 0.95 },
  golem: { n: "Golem de braise", hp: 120, atk: [22, 32], mv: 1.2, cd: 1.9, wind: 0.7, xp: 50, sz: 1 },
  boss: { n: "Karnoth", hp: 620, atk: [21, 30], mv: 0.9, cd: 1.5, wind: 0.6, xp: 200, sz: 1, shot: "ombre", boss: true },
};

function rngFrom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Dungeon settings: n floors, size 0 to 2, dens (monsters) 0 to 2
const CLASSIC = { n: 5, size: 1, dens: 1 };
const FLOOR_CHOICES = [3, 5, 8, 12];

// Theme and loot tier (1 to 5) of a floor. The last floor is always tier 5.
function tierOf(floor, n) {
  if (floor < 1) return 0;
  return floor >= n ? LAST_FLOOR : 1 + Math.floor(((floor - 1) * (LAST_FLOOR - 1)) / (n - 1));
}

function hashText(text) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  return (h >>> 0) % 1e9;
}

// Shareable code, for example "5-1-1-dragon"
const codeOf = (cfg) => [cfg.n, cfg.size, cfg.dens, cfg.seed].join("-");

function parseCode(code) {
  const m = /^(\d+)-([0-2])-([0-2])-([a-z0-9]{1,16})$/.exec(code);
  if (!m || !FLOOR_CHOICES.includes(Number(m[1]))) return null;
  return { n: Number(m[1]), size: Number(m[2]), dens: Number(m[3]), seed: m[4] };
}

function generate(floor, seed, cfg = CLASSIC) {
  for (let n = 0; n < 500; n++) {
    const level = tryGenerate(floor, seed + n * 7919, cfg);
    if (level) return level;
  }
  throw new Error("Dungeon generation failed");
}

function distances(L, sx, sy, passable) {
  const dist = new Array(L.w * L.h).fill(-1);
  const queue = [sx + sy * L.w];
  dist[queue[0]] = 0;
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i];
    for (let d = 0; d < 4; d++) {
      const x = (c % L.w) + DX[d];
      const y = Math.floor(c / L.w) + DY[d];
      const k = x + y * L.w;
      if (dist[k] < 0 && passable(x, y)) {
        dist[k] = dist[c] + 1;
        queue.push(k);
      }
    }
  }
  return dist;
}

function tryGenerate(depth, seed, cfg) {
  const floor = tierOf(depth, cfg.n);
  const before = tierOf(depth - 1, cfg.n);
  const isNew = floor !== before;
  const last = depth === cfg.n;
  const rnd = rngFrom(seed);
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const w = 25 + floor * 2 + [-4, 0, 8][cfg.size];
  const h = w;
  const extra = depth - floor;
  const L = { w, h, floor: depth, tier: floor, scale: 1 + extra * (extra > 0 ? 0.04 : 0.13), g: new Array(w * h).fill(T.WALL), doors: {}, items: [], props: [], mons: [], torches: [], seen: {}, nid: 1 };
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? -1 : L.g[x + y * w]);
  const set = (x, y, t) => { L.g[x + y * w] = t; };
  const isFloor = (x, y) => at(x, y) === T.FLOOR;

  // Rooms
  const rooms = [];
  for (let i = 0; i < 90 && rooms.length < 8 + floor + [-3, 0, 5][cfg.size]; i++) {
    const r = { w: ri(3, 5), h: ri(3, 5) };
    r.x = ri(2, w - r.w - 3);
    r.y = ri(2, h - r.h - 3);
    if (rooms.some((o) => r.x < o.x + o.w + 2 && o.x < r.x + r.w + 2 && r.y < o.y + o.h + 2 && o.y < r.y + r.h + 2)) continue;
    r.cx = r.x + (r.w >> 1);
    r.cy = r.y + (r.h >> 1);
    rooms.push(r);
  }
  if (rooms.length < 5) return null;
  const inRoom = (x, y) => rooms.find((r) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h);
  rooms.forEach((r) => {
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) set(x, y, T.FLOOR);
  });

  // Corridors: nearest-neighbour tree plus two loops
  const link = (a, b) => {
    let { cx: x, cy: y } = a;
    const horizontalFirst = rnd() < 0.5;
    const goX = () => { while (x !== b.cx) { x += Math.sign(b.cx - x); set(x, y, T.FLOOR); } };
    const goY = () => { while (y !== b.cy) { y += Math.sign(b.cy - y); set(x, y, T.FLOOR); } };
    if (horizontalFirst) { goX(); goY(); } else { goY(); goX(); }
  };
  const near = (a, b) => Math.abs(a.cx - b.cx) + Math.abs(a.cy - b.cy);
  const done = [rooms[0]];
  const todo = rooms.slice(1);
  while (todo.length) {
    let best = null;
    done.forEach((a) => todo.forEach((b) => { if (!best || near(a, b) < best.v) best = { a, b, v: near(a, b) }; }));
    link(best.a, best.b);
    done.push(best.b);
    todo.splice(todo.indexOf(best.b), 1);
  }
  link(pick(rooms), pick(rooms));
  link(pick(rooms), pick(rooms));

  // Start position, facing the longest open line
  const start = rooms[0];
  L.start = { x: start.cx, y: start.cy, d: 0 };
  let longest = -1;
  for (let d = 0; d < 4; d++) {
    let n = 0;
    while (isFloor(start.cx + DX[d] * (n + 1), start.cy + DY[d] * (n + 1))) n++;
    if (n > longest) { longest = n; L.start.d = d; }
  }
  const dist = distances(L, start.cx, start.cy, isFloor);

  // A side chamber dug in solid rock behind one single entrance cell.
  // It is never on the way to anything else, so the level stays solvable.
  const chamber = (half, depth, far) => {
    const found = [];
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) for (let d = 0; d < 4; d++) {
      if (at(x, y) !== T.WALL || !isFloor(x - DX[d], y - DY[d])) continue;
      const sx = -DY[d];
      const sy = DX[d];
      let ok = true;
      for (let j = 1; ok && j <= half + 1; j++) {
        ok = at(x + sx * j, y + sy * j) === T.WALL && at(x - sx * j, y - sy * j) === T.WALL;
      }
      for (let i = 1; ok && i <= depth + 1; i++) for (let j = -half - 1; ok && j <= half + 1; j++) {
        const cx = x + DX[d] * i + sx * j;
        const cy = y + DY[d] * i + sy * j;
        ok = at(cx, cy) === T.WALL;
      }
      if (ok) found.push({ x, y, d, sx, sy, v: dist[x - DX[d] + (y - DY[d]) * w] });
    }
    if (!found.length) return null;
    found.sort((a, b) => b.v - a.v);
    const c = far ? found[0] : pick(found);
    for (let i = 1; i <= depth; i++) for (let j = -half; j <= half; j++) {
      set(c.x + DX[c.d] * i + c.sx * j, c.y + DY[c.d] * i + c.sy * j, T.FLOOR);
    }
    return c;
  };
  const vault = last ? chamber(3, 7, true) : chamber(1, 3, true);
  if (!vault) return null;
  const inVault = (i, j) => [vault.x + DX[vault.d] * i + vault.sx * j, vault.y + DY[vault.d] * i + vault.sy * j];
  set(vault.x, vault.y, T.LOCK);
  L.doors[vault.x + "," + vault.y] = { open: false, axis: vault.d % 2 };
  const vaultCells = new Set();
  for (let i = 1; i <= 7; i++) for (let j = -3; j <= 3; j++) vaultCells.add(inVault(i, j).join());
  if (!last) {
    const [x, y] = inVault(3, 0);
    set(x, y, T.STAIRS);
    L.stairs = { x, y, d: vault.d };
    for (const j of [-1, 1]) {
      const [tx, ty] = inVault(3, j);
      L.torches.push({ x: tx, y: ty, d: vault.d });
    }
  } else {
    for (const [i, j] of [[2, -2], [2, 2], [6, -2], [6, 2]]) { const [x, y] = inVault(i, j); set(x, y, T.WALL); }
    const [x, y] = inVault(5, 0);
    addMon("boss", x, y);
    for (const j of [-1, 1]) { const [tx, ty] = inVault(7, j); L.torches.push({ x: tx, y: ty, d: vault.d }); }
  }

  // Secret niches
  L.secrets = 0;
  const prizes = isNew ? [null, ["rondache", "rubis"], ["saphir", "ecu"], ["rubis", "ecu"], ["pavois", "vie"], ["rune", "mana"]][floor] : ["vie", "mana"];
  for (const prize of prizes) {
    const c = chamber(0, 2, false);
    if (!c) continue;
    set(c.x, c.y, T.SECRET);
    L.doors[c.x + "," + c.y] = { open: false, axis: c.d % 2 };
    addItem(prize, c.x + DX[c.d] * 2, c.y + DY[c.d] * 2);
    L.secrets++;
  }
  if (!L.secrets) return null;

  // Wooden doors in corridor mouths
  const cells = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (isFloor(x, y) && dist[x + y * w] >= 0) cells.push({ x, y, v: dist[x + y * w] });
  const straight = (c) => {
    const o = [0, 1, 2, 3].map((d) => at(c.x + DX[d], c.y + DY[d]) !== T.WALL);
    if (o[0] && o[2] && !o[1] && !o[3]) return 0;
    if (o[1] && o[3] && !o[0] && !o[2]) return 1;
    return -1;
  };
  const sideOf = (c, t) => [0, 1, 2, 3].some((d) => at(c.x + DX[d], c.y + DY[d]) === t);
  const corridor = cells.filter((c) => !inRoom(c.x, c.y) && straight(c) >= 0 && !sideOf(c, T.LOCK) && !sideOf(c, T.SECRET));
  shuffle(corridor);
  let nd = 0;
  for (const c of corridor) {
    if (nd >= 5 || sideOf(c, T.DOOR)) continue;
    const touchesRoom = [0, 1, 2, 3].some((d) => inRoom(c.x + DX[d], c.y + DY[d]));
    if (!touchesRoom) continue;
    set(c.x, c.y, T.DOOR);
    L.doors[c.x + "," + c.y] = { open: false, axis: straight(c) };
    nd++;
  }
  let ns = floor < 2 ? 1 : 1 + floor;
  for (const c of corridor) {
    if (!ns || !isFloor(c.x, c.y) || c.v < 4 || sideOf(c, T.DOOR) || sideOf(c, T.SPIKE)) continue;
    set(c.x, c.y, T.SPIKE);
    ns--;
  }

  // Key in the farthest room, away from the vault
  const byDist = rooms.slice(1).sort((a, b) => dist[b.cx + b.cy * w] - dist[a.cx + a.cy * w]);
  addItem("cle", byDist[0].cx, byDist[0].cy);

  // Blocking props must never cut the level in two
  const blocked = (x, y) => L.props.some((p) => p.x === x && p.y === y);
  const itemAt = (x, y) => L.items.some((i) => i.x === x && i.y === y);
  const open = (x, y) => at(x, y) > 0 && !blocked(x, y);
  const reach = () => distances(L, start.cx, start.cy, open).filter((v) => v >= 0).length;
  const addProp = (t, r, loot) => {
    for (let n = 0; n < 12; n++) {
      const x = pick([r.x, r.x + r.w - 1]);
      const y = pick([r.y, r.y + r.h - 1]);
      if (!isFloor(x, y) || blocked(x, y) || itemAt(x, y) || (x === start.cx && y === start.cy)) continue;
      const before = reach();
      L.props.push({ id: L.nid++, t, x, y, loot, open: false });
      if (reach() === before - 1) return true;
      L.props.pop();
    }
    return false;
  };
  // Gear comes once per tier; extra floors of the same tier hold potions
  const chests = !isNew ? [["vie", "mana"], ["vie"]] : [
    null,
    [["epee"], ["cuir"], ["vie"]],
    [["masse"], ["vie", "mana"], ["vie"]],
    [["longue"], ["maille"], ["vie", "mana"]],
    [["hache"], ["plates"], ["vie", "mana"]],
    [["vie", "vie"], ["mana", "mana"], ["vie"]],
  ][floor];
  const others = shuffle(rooms.slice(1));
  for (let i = 0; i < chests.length; i++) {
    let ok = false;
    for (let j = 0; j < others.length && !ok; j++) ok = addProp("chest", others[(i + j) % others.length], chests[i]);
    if (!ok) return null;
  }
  for (let i = 0; i < 6; i++) addProp("barrel", pick(rooms), rnd() < 0.3 ? [rnd() < 0.65 ? "vie" : "mana"] : []);

  // Loose items
  const free = () => {
    for (let n = 0; n < 300; n++) {
      const c = pick(cells);
      if (isFloor(c.x, c.y) && c.v > 2 && !blocked(c.x, c.y) && !itemAt(c.x, c.y)) return c;
    }
    return null;
  };
  const loose = ["vie", "mana"];
  if (before < 2 && floor >= 2) loose.push("pgivre");
  if (before < 3 && floor >= 3) loose.push("psoin");
  for (const k of loose) { const c = free(); if (!c) return null; addItem(k, c.x, c.y); }

  // Monsters: one guards the key, the others roam
  const monAt = (x, y) => L.mons.some((m) => m.x === x && m.y === y);
  const pool = FLOORS[floor].mons;
  addMon(pool[pool.length - 1], byDist[0].cx, byDist[0].cy);
  const pack = Math.round((9 + floor * 2) * [0.6, 1, 1.5][cfg.dens] * [0.75, 1, 1.4][cfg.size]);
  for (let i = 0; i < pack; i++) {
    const c = free();
    if (c && c.v > 5 && !monAt(c.x, c.y)) addMon(pick(pool), c.x, c.y);
  }

  // Wall torches
  const spots = shuffle(cells.slice());
  let nt = 0;
  for (const c of spots) {
    if (nt >= 9 + floor + cfg.size * 3) break;
    if (!isFloor(c.x, c.y) || L.torches.some((t) => Math.abs(t.x - c.x) + Math.abs(t.y - c.y) < 4)) continue;
    const walls = [0, 1, 2, 3].filter((d) => at(c.x + DX[d], c.y + DY[d]) === T.WALL);
    if (!walls.length) continue;
    L.torches.push({ x: c.x, y: c.y, d: pick(walls) });
    nt++;
  }
  return L;

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = ri(0, i); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  function addItem(k, x, y) { L.items.push({ id: L.nid++, k, x, y }); }
  function addMon(k, x, y) { L.mons.push({ id: L.nid++, k, x, y, hp: MONS[k].hp, t: 1 + rnd(), wind: 0, slow: 0, awake: false }); }
}

if (typeof module !== "undefined") module.exports = { T, DX, DY, ITEMS, MONS, SPELLS, FLOORS, LAST_FLOOR, CLASSIC, FLOOR_CHOICES, tierOf, hashText, codeOf, parseCode, generate, distances };
