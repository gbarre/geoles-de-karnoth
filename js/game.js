/* Game rules, real-time loop, interface and saves. */
"use strict";

const $ = (id) => document.getElementById(id);
const SAVE = "karnoth-save-1";
const rand = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const DIFF = [{ n: "Facile", dmg: 0.5, hp: 0.75 }, { n: "Normal", dmg: 1.15, hp: 1 }, { n: "Difficile", dmg: 1.65, hp: 1.3 }];

let G = null; // whole saved state: hero, level, time
let A = null; // animation and input state, never saved
let shots = [];
let field = null; // distance of every cell to the hero
let mode = "title";
let diff = 1;
let sel = null;
let nextId = 100000;
let uiDirty = true;

/* ---------- Hero ---------- */
const maxHp = () => 42 + (G.p.lvl - 1) * 8 + (ITEMS[G.p.eq.n]?.hp || 0);
const maxMp = () => 18 + (G.p.lvl - 1) * 4 + (ITEMS[G.p.eq.n]?.mp || 0);
const defence = () => (ITEMS[G.p.eq.a]?.def || 0) + (ITEMS[G.p.eq.s]?.def || 0);
const power = () => 1 + (G.p.lvl - 1) * 0.09;
const xpNeed = () => Math.round(34 * G.p.lvl ** 1.45);
const count = (k) => G.p.bag.find((b) => b.k === k)?.n || 0;

const newSeed = () => Math.random().toString(36).slice(2, 8).padEnd(6, "0");
let cfg = { ...CLASSIC, seed: newSeed() };

function newGame() {
  G = {
    p: { x: 0, y: 0, d: 0, hp: 42, mp: 18, lvl: 1, xp: 0, key: false, spells: ["feu"], bag: [{ k: "vie", n: 1 }], eq: { w: "dague", s: null, a: "tunique", n: null } },
    time: 0, kills: 0, secrets: 0, deaths: 0, diff, cfg: { ...cfg }, seed: hashText(cfg.seed),
  };
  enterFloor(1);
}

function enterFloor(f) {
  G.L = generate(f, G.seed + f * 101, G.cfg);
  G.L.mons.forEach((m) => { m.hp = Math.round(m.hp * DIFF[G.diff].hp * G.L.scale); m.max = m.hp; });
  Object.assign(G.p, G.L.start, { key: false });
  delete G.cp;
  G.cp = JSON.stringify(G);
  startLevel();
  banner(FLOORS[G.L.tier].name, "Étage " + f + " sur " + G.cfg.n);
}

function startLevel() {
  A = { x: G.p.x, y: G.p.y, yaw: (-G.p.d * Math.PI) / 2, move: null, next: null, held: [], cd: 0, swing: 0, swingMax: 1, shake: 0, hurt: 0, block: 0, cast: 0, calm: 9, spike: -9, save: 0 };
  shots = [];
  G.L.mons.forEach((m) => { m.px = m.x; m.py = m.y; });
  buildView(G.L);
  field = null;
  sel = null;
  uiDirty = true;
  look();
  save();
}

function save() {
  try { localStorage.setItem(SAVE, JSON.stringify(G)); } catch { /* storage may be unavailable */ }
}

function load() {
  try { return JSON.parse(localStorage.getItem(SAVE)); } catch { return null; }
}

/* ---------- Grid helpers ---------- */
const cell = (x, y) => (x < 0 || y < 0 || x >= G.L.w || y >= G.L.h ? T.WALL : G.L.g[x + y * G.L.w]);
const monAt = (x, y) => G.L.mons.find((m) => m.x === x && m.y === y);
const propAt = (x, y) => G.L.props.find((p) => p.x === x && p.y === y);
const walkable = (x, y) => !solid(G.L, x, y) && !propAt(x, y);

function look() {
  const { x, y } = G.p;
  const L = G.L;
  for (let j = -6; j <= 6; j++) for (let i = -6; i <= 6; i++) {
    const cx = x + i;
    const cy = y + j;
    if (cx < 0 || cy < 0 || cx >= L.w || cy >= L.h || L.g[cx + cy * L.w] === T.WALL) continue;
    if (cellSees(L, x, y, cx, cy)) L.seen[cx + cy * L.w] = 1;
  }
}

/* ---------- Hero actions ---------- */
function command(c) {
  if (mode !== "play") return;
  if (A.move) { if (A.move.t > A.move.dur * 0.35) A.next = c; return; }
  const p = G.p;
  if (c === "left" || c === "right") {
    const s = c === "left" ? -1 : 1;
    p.d = (p.d + s + 4) % 4;
    A.move = { kind: "turn", t: 0, dur: 0.2, a0: A.yaw, a1: A.yaw - (s * Math.PI) / 2 };
    return;
  }
  const d = (p.d + { fwd: 0, sr: 1, back: 2, sl: 3 }[c]) % 4;
  const x = p.x + DX[d];
  const y = p.y + DY[d];
  if (!walkable(x, y) || monAt(x, y)) {
    A.move = { kind: "bump", t: 0, dur: 0.18, x0: p.x, y0: p.y, dx: DX[d], dy: DY[d] };
    if (!monAt(x, y)) Snd.play("bump");
    return;
  }
  A.move = { kind: "step", t: 0, dur: 0.25, x0: p.x, y0: p.y, x1: x, y1: y };
  p.x = x;
  p.y = y;
  field = null;
  look();
  Snd.play("step");
}

function arrive() {
  const p = G.p;
  const here = G.L.items.filter((i) => i.x === p.x && i.y === p.y);
  here.forEach(pickUp);
  if (cell(p.x, p.y) === T.STAIRS && mode === "play") {
    Snd.play("stairs");
    p.hp = Math.min(maxHp(), p.hp + maxHp() * 0.3);
    enterFloor(G.L.floor + 1);
  }
}

function pickUp(i) {
  const d = ITEMS[i.k];
  if (d.slot === "k") {
    if (i.k === "coeur") { win(); return; }
    G.p.key = true;
    say("Vous avez la clé de la grille !", "good");
  } else {
    if (!give(i.k)) { say("Le sac est plein : " + d.n + " reste au sol.", "bad"); return; }
    say(d.n + " ramassé" + (/^(Potion|Dague|Épée|Masse|Hache|Lame|Tunique|Armure|Cotte|Rondache|Amulette)/.test(d.n) ? "e." : "."));
  }
  G.L.items.splice(G.L.items.indexOf(i), 1);
  Snd.play("item");
  uiDirty = true;
}

function give(k) {
  const b = G.p.bag.find((o) => o.k === k);
  if (b && ITEMS[k].slot === "c") { b.n++; return true; }
  if (G.p.bag.length >= 12) return false;
  G.p.bag.push({ k, n: 1 });
  return true;
}

function take(k) {
  const b = G.p.bag.find((o) => o.k === k);
  if (!b) return false;
  if (--b.n < 1) G.p.bag.splice(G.p.bag.indexOf(b), 1);
  uiDirty = true;
  return true;
}

function drop(k, x, y) { G.L.items.push({ id: nextId++, k, x, y }); }

// One button does the obvious thing with whatever stands in front
function act() {
  if (mode !== "play") return;
  const p = G.p;
  const x = p.x + DX[p.d];
  const y = p.y + DY[p.d];
  const c = cell(x, y);
  const o = G.L.doors[x + "," + y];
  const m = monAt(x, y);
  const pr = propAt(x, y);
  if (m) { strike(m); return; }
  if (A.useT > 0) return;
  if (pr && pr.t === "chest") {
    if (!pr.open) {
      A.useT = 0.3;
      pr.open = true;
      Snd.play("door");
      burst(x, 0.4, y, "#ffe08a", 14, 1);
      pr.loot.forEach((k) => {
        if (give(k)) say("Dans le coffre : " + ITEMS[k].n + ".", "good");
        else { drop(k, p.x, p.y); say("Sac plein : " + ITEMS[k].n + " tombe à vos pieds.", "bad"); }
      });
      uiDirty = true;
    }
    return;
  }
  if (o && !(o.open && c !== T.DOOR)) {
    A.useT = 0.35;
    if (c === T.LOCK && !p.key) { say("La grille est verrouillée. Il faut une clé.", "bad"); Snd.play("block"); return; }
    if (c === T.SECRET) { G.secrets++; say("Le mur s'enfonce : un passage secret !", "good"); Snd.play("secret"); } else Snd.play(c === T.LOCK ? "gate" : "door");
    if (c === T.LOCK) { say("La clé tourne, la grille se lève."); p.key = false; uiDirty = true; }
    o.open = !o.open;
    field = null;
    look();
    return;
  }
  strike(null, pr, x, y);
}

function strike(m, pr, x, y) {
  if (A.cd > 0) return;
  const w = ITEMS[G.p.eq.w];
  A.cd = w.cd;
  A.swing = A.swingMax = Math.min(0.32, w.cd * 0.7);
  Snd.play("swing");
  if (m) {
    const crit = Math.random() < 0.1;
    hitMon(m, Math.round(rand(w.lo, w.hi) * power() * (crit ? 1.8 : 1)), crit);
  } else if (pr && pr.t === "barrel") breakBarrel(pr, x, y);
}

function breakBarrel(pr, x, y) {
  G.L.props.splice(G.L.props.indexOf(pr), 1);
  burst(x, 0.4, y, "#8a5a33", 26, 2);
  Snd.play("boom");
  pr.loot.forEach((k) => drop(k, x, y));
  field = null;
}

function hitMon(m, dmg, crit) {
  m.hp -= dmg;
  m.flash = 0.12;
  m.awake = true;
  A.calm = 0;
  floatNum(m.px, 0.75, m.py, dmg, crit ? "#ffd23e" : "#ffffff");
  burst(m.px, 0.5, m.py, { slime: "#7fd163", skel: "#ded2ae", golem: "#ff8a1f", ghost: "#b5e2e4", boss: "#5cf2cc" }[m.k] || "#b3131c", 10);
  Snd.play("hit");
  if (m.hp > 0) return;
  const d = MONS[m.k];
  G.L.mons.splice(G.L.mons.indexOf(m), 1);
  (V.killed || (V.killed = new Set())).add(m.id);
  G.kills++;
  Snd.play("kill");
  gainXp(d.xp);
  if (d.boss) {
    G.L.mons.forEach((o) => V.killed.add(o.id));
    G.L.mons = [];
    shots = [];
    drop("coeur", m.x, m.y);
    say("Karnoth s'effondre. Son cœur bat encore au sol.", "good");
  } else if (Math.random() < 0.11) drop(Math.random() < 0.65 ? "vie" : "mana", m.x, m.y);
}

function gainXp(n) {
  const p = G.p;
  p.xp += n;
  while (p.xp >= xpNeed()) {
    p.xp -= xpNeed();
    p.lvl++;
    p.hp = Math.min(maxHp(), p.hp + maxHp() * 0.5);
    p.mp = maxMp();
    say("Niveau " + p.lvl + " ! Vous frappez plus fort et résistez mieux.", "good");
    Snd.play("level");
  }
}

function hurtHero(dmg, from) {
  if (mode !== "play") return;
  const raw = dmg * DIFF[G.diff].dmg;
  if (G.p.eq.s && from !== "spike" && Math.random() < 0.12) {
    A.block = 0.35;
    Snd.play("block");
    say("Paré au bouclier !");
    return;
  }
  const n = Math.max(1, Math.round(raw - (from === "spike" ? 0 : defence() * 0.6)));
  G.p.hp -= n;
  A.hurt = 1;
  A.shake = 0.35;
  A.calm = 0;
  Snd.play("hurt");
  if (G.p.hp > 0) return;
  G.p.hp = 0;
  G.deaths++;
  mode = "dead";
  $("tools").hidden = true;
  Snd.play("dead");
  const cp = JSON.parse(G.cp);
  cp.deaths = G.deaths;
  // A second try starts healed, with at least one potion
  cp.p.hp = 999;
  cp.p.mp = 999;
  if (!cp.p.bag.some((b) => b.k === "vie") && cp.p.bag.length < 12) cp.p.bag.push({ k: "vie", n: 1 });
  cp.cp = JSON.stringify(cp);
  try { localStorage.setItem(SAVE, JSON.stringify(cp)); } catch { /* storage may be unavailable */ }
  setTimeout(() => cover("Vous êtes mort", "Tué par : " + from + ". Vous pouvez reprendre à l'entrée de l'étage, avec ce que vous aviez en y arrivant.", "Reprendre l'étage"), 900);
}

function cast(k) {
  if (mode !== "play" || !G.p.spells.includes(k) || A.castT > 0) return;
  const s = SPELLS[k];
  if (G.p.mp < s.mp) { say("Pas assez de mana.", "bad"); return; }
  if (k === "soin" && G.p.hp >= maxHp()) { say("Vous êtes déjà en pleine forme."); return; }
  G.p.mp -= s.mp;
  A.castT = 0.55;
  A.cast = 0.5;
  A.castCol = { feu: "#ff7a1e", givre: "#58c4ee", soin: "#ffd877" }[k];
  Snd.play(k);
  if (k === "soin") { G.p.hp = Math.min(maxHp(), G.p.hp + Math.round(s.heal * power())); return; }
  shoot(k, G.p.x, G.p.y, G.p.d, Math.round(rand(...s.dmg) * power()), true);
}

function shoot(k, x, y, d, dmg, mine, by) {
  shots.push({ id: nextId++, k, x: x + DX[d] * 0.3, y: y + DY[d] * 0.3, d, dmg, mine, by, cx: x, cy: y });
}

function useItem(k) {
  if (mode !== "play") return;
  const d = ITEMS[k];
  const p = G.p;
  if (!count(k)) { say("Plus de " + d.n.toLowerCase() + ".", "bad"); return; }
  if (d.slot === "c") {
    if ((d.heal && p.hp >= maxHp()) || (d.mana && p.mp >= maxMp())) { say("Vous n'en avez pas besoin."); return; }
    take(k);
    if (d.heal) p.hp = Math.min(maxHp(), p.hp + d.heal + p.lvl * 3);
    if (d.mana) p.mp = Math.min(maxMp(), p.mp + d.mana + p.lvl * 2);
    A.cast = 0.4;
    A.castCol = d.heal ? "#cf2b36" : "#2f62d8";
    Snd.play("drink");
  } else if (d.slot === "p") {
    if (p.spells.includes(d.spell)) { say("Vous connaissez déjà ce sort."); return; }
    take(k);
    p.spells.push(d.spell);
    say("Sort appris : " + SPELLS[d.spell].n + ".", "good");
    Snd.play("soin");
  } else {
    take(k);
    if (p.eq[d.slot]) p.bag.push({ k: p.eq[d.slot], n: 1 });
    p.eq[d.slot] = k;
    p.hp = Math.min(p.hp, maxHp());
    p.mp = Math.min(p.mp, maxMp());
    Snd.play("equip");
  }
  if (!count(k)) sel = null;
  uiDirty = true;
}

/* ---------- Simulation step ---------- */
function update(dt) {
  const p = G.p;
  G.time += dt;
  for (const k of ["cd", "swing", "shake", "block", "cast", "castT", "useT"]) A[k] = Math.max(0, (A[k] || 0) - dt);
  A.hurt = Math.max(0, A.hurt - dt * 2.2);
  A.calm += dt;
  p.hp = Math.min(maxHp(), p.hp + dt * (A.calm > 6 ? 0.7 : 0.08));
  p.mp = Math.min(maxMp(), p.mp + dt * (0.45 + p.lvl * 0.04));

  const mv = A.move;
  if (mv) {
    mv.t += dt;
    const t = Math.min(1, mv.t / mv.dur);
    if (mv.kind === "turn") A.yaw = mv.a0 + (mv.a1 - mv.a0) * t;
    else if (mv.kind === "step") { A.x = mv.x0 + (mv.x1 - mv.x0) * t; A.y = mv.y0 + (mv.y1 - mv.y0) * t; } else {
      const k = Math.sin(t * Math.PI) * 0.09;
      A.x = mv.x0 + mv.dx * k;
      A.y = mv.y0 + mv.dy * k;
    }
    if (t >= 1) {
      A.move = null;
      if (mv.kind === "step") {
        const L = G.L;
        arrive();
        if (L !== G.L || mode !== "play") return;
      }
    }
  }
  if (!A.move && (A.next || A.held.length)) {
    const c = A.next || A.held[A.held.length - 1];
    A.next = null;
    command(c);
  }

  if (cell(p.x, p.y) === T.SPIKE && spikeUp(G.L, p.x, p.y, G.time) === 1 && G.time - A.spike > 1.5) {
    A.spike = G.time;
    Snd.play("spike");
    hurtHero(5 + G.L.tier * 2, "spike");
    if (mode !== "play") return;
  }
  if (!field) {
    field = distances(G.L, p.x, p.y, (x, y) => walkable(x, y) && cell(x, y) !== T.STAIRS);
  }
  for (const m of G.L.mons.slice()) { think(m, dt); if (mode !== "play") return; }
  moveShots(dt);
  A.save += dt;
  if (A.save > 4 && mode === "play") { A.save = 0; save(); }
}

function think(m, dt) {
  const p = G.p;
  const d = MONS[m.k];
  m.flash = Math.max(0, (m.flash || 0) - dt);
  m.hitT = Math.max(0, (m.hitT || 0) - dt);
  m.slow = Math.max(0, m.slow - dt);
  const sp = m.slow > 0 ? 0.45 : 1;
  const s = (dt / Math.min(0.32, d.mv)) * sp;
  m.px += clamp(m.x - m.px, -s, s);
  m.py += clamp(m.y - m.py, -s, s);
  const far = field[m.x + m.y * G.L.w];
  const dx = p.x - m.x;
  const dy = p.y - m.y;
  const gap = Math.abs(dx) + Math.abs(dy);
  if (!m.awake) {
    if (gap < 8 && ((far >= 0 && far <= 3) || (gap <= 6 && cellSees(G.L, m.x, m.y, p.x, p.y)))) {
      m.awake = true;
      m.t = Math.max(m.t, 0.5);
      Snd.play("wake");
    } else return;
  }
  if (m.wind > 0) {
    m.wind -= dt * sp;
    if (m.wind > 0) return;
    m.wind = 0;
    m.t = d.cd * (0.85 + Math.random() * 0.3);
    m.hitT = 0.25;
    const dmg = Math.round(rand(...d.atk) * G.L.scale);
    if (m.aim !== undefined) {
      Snd.play("ombre");
      shoot("ombre", m.x, m.y, m.aim, dmg, false, d.n);
      delete m.aim;
    } else if (gap === 1) hurtHero(dmg, d.n);
    else Snd.play("swing");
    return;
  }
  m.t -= dt * sp;
  if (d.boss) bossTricks(m, dt);
  if (m.t > 0) return;
  if (gap === 1 && !solid(G.L, m.x, m.y)) { m.wind = d.wind; return; }
  if (d.shot && (dx === 0 || dy === 0) && gap <= 7 && cellSees(G.L, m.x, m.y, p.x, p.y) && clearLine(m, p)) {
    m.aim = dx ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0;
    m.wind = d.wind;
    return;
  }
  m.t = d.mv * (0.9 + Math.random() * 0.25);
  if (far < 0 || far > 14) { if (Math.random() < 0.3) m.awake = false; return; }
  let best = null;
  let bv = far + (Math.random() < 0.15 ? 1.5 : 0);
  for (let i = 0; i < 4; i++) {
    const x = m.x + DX[i];
    const y = m.y + DY[i];
    const v = field[x + y * G.L.w];
    if (v < 1 || monAt(x, y)) continue;
    const val = v + Math.random() * 0.5;
    if (val < bv) { bv = val; best = { x, y }; }
  }
  if (best) { m.x = best.x; m.y = best.y; }
}

function clearLine(m, p) {
  const sx = Math.sign(p.x - m.x);
  const sy = Math.sign(p.y - m.y);
  for (let x = m.x + sx, y = m.y + sy; x !== p.x || y !== p.y; x += sx, y += sy) if (monAt(x, y) || propAt(x, y)) return false;
  return true;
}

// Karnoth summons skeletons and teleports when badly hurt
function bossTricks(m, dt) {
  m.sum = (m.sum ?? 6) - dt;
  const free = () => {
    const c = [];
    for (let y = m.y - 3; y <= m.y + 3; y++) for (let x = m.x - 3; x <= m.x + 3; x++) {
      if (cell(x, y) === T.FLOOR && !monAt(x, y) && !(x === G.p.x && y === G.p.y) && field[x + y * G.L.w] > 1) c.push({ x, y });
    }
    return c[rand(0, c.length - 1)];
  };
  if (m.sum <= 0) {
    m.sum = 11;
    const c = free();
    if (c && G.L.mons.length < 4) {
      const hp = Math.round(MONS.skel.hp * DIFF[G.diff].hp * G.L.scale);
      G.L.mons.push({ id: nextId++, k: "skel", x: c.x, y: c.y, px: c.x, py: c.y, hp, max: hp, t: 1, wind: 0, slow: 0, awake: true });
      burst(c.x, 0.4, c.y, "#5cf2cc", 24, 1.8);
      say("Karnoth relève un mort !", "bad");
      Snd.play("wake");
    }
  }
  const phase = m.hp < m.max * 0.33 ? 2 : m.hp < m.max * 0.66 ? 1 : 0;
  if (phase > (m.phase || 0)) {
    m.phase = phase;
    const c = free();
    if (c) {
      burst(m.x, 0.5, m.y, "#5cf2cc", 30, 2);
      Object.assign(m, { x: c.x, y: c.y, px: c.x, py: c.y, t: 0.8 });
      burst(c.x, 0.5, c.y, "#5cf2cc", 30, 2);
      say("Karnoth se dissout dans l'ombre...", "bad");
      Snd.play("ombre");
    }
  }
}

function moveShots(dt) {
  shots = shots.filter((s) => {
    const v = (s.mine ? 8 : 4.6) * dt;
    s.x += DX[s.d] * v;
    s.y += DY[s.d] * v;
    const x = Math.round(s.x);
    const y = Math.round(s.y);
    const col = { feu: "#ff9a2e", givre: "#9fe8ff", ombre: "#b06cff" }[s.k];
    const pop = () => { burst(s.x - DX[s.d] * 0.1, 0.48, s.y - DY[s.d] * 0.1, col, 18, 1.8); Snd.play("boom"); return false; };
    if (solid(G.L, x, y)) return pop();
    if (s.mine) {
      const m = monAt(x, y);
      if (m) {
        if (SPELLS[s.k].slow) m.slow = SPELLS[s.k].slow;
        hitMon(m, s.dmg);
        return pop();
      }
      const pr = propAt(x, y);
      if (pr) { if (pr.t === "barrel") breakBarrel(pr, x, y); return pop(); }
    } else if (x === G.p.x && y === G.p.y) { hurtHero(s.dmg, s.by); return pop(); }
    return true;
  });
}

/* ---------- Interface ---------- */
const ICON = {};
for (const k in ITEM_ART) ICON[k] = paint(32, ITEM_ART[k]).toDataURL();
const FACES = [0, 1, 2].map((h) => heroFace(40, h));

function say(t, cls = "") {
  const p = document.createElement("p");
  p.textContent = t;
  p.className = cls;
  const log = $("log");
  log.append(p);
  while (log.children.length > 4) log.firstChild.remove();
  setTimeout(() => { p.style.opacity = 0; }, 5000);
  setTimeout(() => p.remove(), 5700);
}

let bannerT = 0;
function banner(t, sub) {
  const b = $("banner");
  b.textContent = t;
  const s = document.createElement("small");
  s.textContent = sub;
  b.append(s);
  b.style.opacity = 1;
  clearTimeout(bannerT);
  bannerT = setTimeout(() => { b.style.opacity = 0; }, 2600);
}

function stats(k) {
  const d = ITEMS[k];
  if (d.slot === "w") return d.lo + " à " + d.hi + " dégâts, un coup toutes les " + String(d.cd).replace(".", ",") + " s";
  if (d.def) return "Protection " + d.def;
  if (d.hp) return "+" + d.hp + " points de vie";
  if (d.mp) return "+" + d.mp + " points de mana";
  if (d.heal) return "Rend " + (d.heal + G.p.lvl * 3) + " points de vie";
  if (d.mana) return "Rend " + (d.mana + G.p.lvl * 2) + " points de mana";
  return "Enseigne le sort « " + SPELLS[d.spell].n + " »";
}

const slot = (k, extra, attrs) => `<button class="slot ${extra}" ${attrs}>${k ? `<img src="${ICON[k]}" alt="">` : ""}`;

function drawPanels() {
  uiDirty = false;
  const p = G.p;
  const names = { w: "Arme", s: "Bouclier", a: "Armure", n: "Amulette" };
  $("eq").innerHTML = ["w", "s", "a", "n"].map((s) => {
    const k = p.eq[s];
    const id = "e:" + s;
    return slot(k, sel === id ? "on" : "", `data-s="${id}" aria-label="${names[s]} : ${k ? ITEMS[k].n : "rien"}"${k ? "" : " disabled"}`) + "</button>";
  }).join("");
  $("bag").innerHTML = Array.from({ length: 12 }, (_, i) => {
    const b = p.bag[i];
    if (!b) return slot(null, "", "disabled aria-label=\"Vide\"") + "</button>";
    return slot(b.k, sel === b.k ? "on" : "", `data-s="${b.k}" aria-label="${ITEMS[b.k].n}"`) + (b.n > 1 ? `<em>${b.n}</em>` : "") + "</button>";
  }).join("");
  const info = $("info");
  const eqk = sel?.startsWith("e:") ? p.eq[sel[2]] : null;
  const k = eqk || (sel && !sel.startsWith("e:") ? sel : null);
  if (!k) info.innerHTML = p.key ? "<b>Clé de la grille</b><br>Trouvez la grille fermée de cet étage." : "Choisissez un objet du sac pour l'utiliser.";
  else {
    const d = ITEMS[k];
    const verb = { c: "Boire", p: "Lire" }[d.slot] || "Équiper";
    const cur = !eqk && p.eq[d.slot];
    info.innerHTML = `<b>${d.n}</b><br>${stats(k)}${cur ? `<br>Porté : ${stats(cur).toLowerCase()}` : ""}` +
      (eqk ? "" : `<div class="row"><button class="btn" data-a="use">${verb}</button><button class="btn" data-a="drop">Jeter</button></div>`);
  }
  $("quick").innerHTML = ["feu", "givre", "soin"].map((s, i) => {
    const has = p.spells.includes(s);
    return slot(s, has ? "" : "off", `data-q="${s}" aria-label="${SPELLS[s].n}${has ? "" : ", sort inconnu"}" title="${SPELLS[s].n}, ${SPELLS[s].mp} mana"`) + `<u>${i + 1}</u>${has ? `<em>${SPELLS[s].mp}</em>` : ""}</button>`;
  }).join("") + ["vie", "mana"].map((s, i) => slot(s, count(s) ? "" : "off", `data-q="${s}" aria-label="${ITEMS[s].n}" title="${ITEMS[s].n}"`) + `<u>${i + 4}</u><em>${count(s)}</em></button>`).join("");
}

let faceNow = -1;
let barText = "";
function drawBars() {
  const p = G.p;
  const hp = Math.ceil(p.hp);
  const mp = Math.floor(p.mp);
  const text = [hp, maxHp(), mp, maxMp(), p.xp, p.lvl].join();
  if (text !== barText) {
    barText = text;
    const set = (id, v, m, t) => { $(id).children[0].style.width = clamp((v / m) * 100, 0, 100) + "%"; $(id).children[1].textContent = t; };
    set("hp", p.hp, maxHp(), "Vie " + hp + " / " + maxHp());
    set("mp", p.mp, maxMp(), "Mana " + mp + " / " + maxMp());
    set("xp", p.xp, xpNeed(), "Exp. " + p.xp + " / " + xpNeed());
    $("lvl").textContent = "Niveau " + p.lvl;
  }
  const f = p.hp < maxHp() * 0.3 ? 2 : p.hp < maxHp() * 0.65 || A.hurt > 0.4 ? 1 : 0;
  if (f !== faceNow) {
    faceNow = f;
    const c = $("face").getContext("2d");
    c.clearRect(0, 0, 40, 40);
    c.drawImage(FACES[f], 0, 0);
  }
  $("hurt").style.opacity = Math.max(A.hurt, p.hp < maxHp() * 0.25 ? 0.25 + Math.sin(performance.now() / 250) * 0.12 : 0);
  const boss = G.L.mons.find((m) => m.k === "boss" && m.awake);
  $("boss").hidden = !boss || mode === "title";
  if (boss) $("boss").querySelector("b").style.width = (boss.hp / boss.max) * 100 + "%";
}

function drawMap(cv, full) {
  const L = G.L;
  const s = full ? Math.max(4, Math.floor(Math.min($("stage").clientWidth - 40, $("stage").clientHeight - 170) / L.w)) : 10;
  if (full) { cv.width = L.w * s; cv.height = L.h * s; } else {
    const w = cv.clientWidth;
    const h = cv.clientHeight;
    if (!w) return;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  }
  const c = cv.getContext("2d");
  const ox = full ? 0 : Math.round(cv.width / 2 - (A.x + 0.5) * s);
  const oy = full ? 0 : Math.round(cv.height / 2 - (A.y + 0.5) * s);
  c.fillStyle = "#120e0d";
  c.fillRect(0, 0, cv.width, cv.height);
  const see = (x, y) => L.seen[x + y * L.w];
  for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
    if (!see(x, y)) continue;
    const t = cell(x, y);
    const X = ox + x * s;
    const Y = oy + y * s;
    if (t === T.SECRET && !L.doors[x + "," + y].open) continue;
    c.fillStyle = "#9c8560";
    c.fillRect(X - 1, Y - 1, s + 2, s + 2);
  }
  for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
    if (!see(x, y)) continue;
    const t = cell(x, y);
    const o = L.doors[x + "," + y];
    if (t === T.SECRET && !o.open) continue;
    const X = ox + x * s;
    const Y = oy + y * s;
    c.fillStyle = t === T.STAIRS ? "#2fc4a0" : t === T.SPIKE ? "#6e3a34" : "#40362d";
    c.fillRect(X, Y, s, s);
    if (t === T.DOOR || t === T.LOCK) {
      c.fillStyle = t === T.LOCK ? "#d9ab45" : "#a4642f";
      const n = o.open ? 2 : 4;
      if (o.axis) c.fillRect(X + (s - n) / 2, Y, n, s); else c.fillRect(X, Y + (s - n) / 2, s, n);
    }
  }
  const dot = (x, y, col, r) => { c.fillStyle = col; c.fillRect(Math.round(ox + (x + 0.5) * s - r), Math.round(oy + (y + 0.5) * s - r), r * 2, r * 2); };
  L.props.forEach((o) => { if (see(o.x, o.y) && o.t === "chest" && !o.open) dot(o.x, o.y, "#e0b43c", 3); });
  L.items.forEach((o) => { if (see(o.x, o.y)) dot(o.x, o.y, o.k === "cle" ? "#ffe45c" : "#efe4c8", 2); });
  L.mons.forEach((o) => { if (o.awake && cellSees(L, G.p.x, G.p.y, o.x, o.y)) dot(o.px, o.py, "#e2323c", 3); });
  c.save();
  c.translate(ox + (A.x + 0.5) * s, oy + (A.y + 0.5) * s);
  c.rotate(-A.yaw);
  c.fillStyle = "#ffffff";
  c.beginPath();
  c.moveTo(0, -s * 0.6);
  c.lineTo(s * 0.45, s * 0.45);
  c.lineTo(0, s * 0.2);
  c.lineTo(-s * 0.45, s * 0.45);
  c.fill();
  c.restore();
}

/* ---------- Screens ---------- */
function setMode(m) {
  mode = m;
  document.body.classList.toggle("menu", m === "title");
  $("title").hidden = m !== "title";
  $("gen").hidden = true;
  $("tools").hidden = m !== "play";
  if (m === "play") $("pause").hidden = true;
  if (A) A.held = [];
}

function cover(title, text, go, map) {
  $("pTitle").textContent = title;
  $("pText").textContent = text;
  $("pGo").textContent = go;
  $("bigmap").hidden = !map;
  $("bigmap").style.display = map ? "" : "none";
  if (map) drawMap($("bigmap"), true);
  $("pause").hidden = false;
  $("bagbox").classList.remove("open");
  $("pGo").focus({ preventScroll: true });
}

const clock = () => Math.floor(G.time / 60) + " min " + String(Math.floor(G.time % 60)).padStart(2, "0") + " s";

function pause(map) {
  if (mode === "pause") { setMode("play"); return; }
  if (mode !== "play") return;
  setMode("pause");
  save();
  if (map) cover(FLOORS[G.L.tier].name, "", "Reprendre", true);
  else cover("Pause", "La partie est sauvegardée dans ce navigateur. Temps de jeu : " + clock() + ". Graine du donjon : " + G.cfg.seed + ".", "Reprendre");
}

function win() {
  mode = "won";
  $("tools").hidden = true;
  Snd.play("win");
  try { localStorage.removeItem(SAVE); } catch { /* storage may be unavailable */ }
  cover("Victoire !", `Le cœur de Karnoth est à vous. Mode ${DIFF[G.diff].n.toLowerCase()}, niveau ${G.p.lvl}, ${G.kills} monstres vaincus, ${G.secrets} passages secrets trouvés sur ${G.cfg.n * 2}, ${G.deaths} morts, ${clock()}. Graine : ${G.cfg.seed}.`, "Nouvelle partie");
}

function resume(state) {
  G = state;
  // Saves made before the dungeon generator existed
  G.cfg ??= { ...CLASSIC, seed: "ancienne" };
  G.L.tier ??= G.L.floor;
  G.L.scale ??= 1;
  G.L.mons.forEach((m) => { m.wind = 0; delete m.aim; });
  G.p.hp = clamp(G.p.hp, 1, maxHp());
  G.p.mp = Math.min(G.p.mp, maxMp());
  const cp = G.cp;
  startLevel();
  G.cp = cp;
  setMode("play");
}

function showTitle() {
  // The title screen shows a real dungeon with a guard in the light
  G = null;
  const keep = load();
  $("bCont").hidden = !keep;
  if (keep) $("bCont").textContent = "Continuer, étage " + keep.L.floor;
  $("bNew").classList.toggle("main", !keep);
  const w = 7;
  const L = { w, h: 12, floor: 1, tier: 1, g: new Array(w * 12).fill(0), doors: {}, items: [], props: [], torches: [], seen: {}, mons: [] };
  for (let y = 1; y < 11; y++) for (let x = 2; x < 5; x++) if (y < 6 || x === 3 || y === 8) L.g[x + y * w] = 1;
  L.torches = [{ x: 2, y: 4, d: 3 }, { x: 4, y: 4, d: 1 }, { x: 3, y: 1, d: 0 }];
  L.mons = [{ id: 1, k: "skel", x: 3, y: 5 }, { id: 2, k: "cult", x: 2.1, y: 4.2 }, { id: 3, k: "golem", x: 4, y: 4 }];
  L.props = [{ id: 4, t: "chest", x: 3, y: 2 }];
  G = { L, p: { x: 3, y: 8, d: 0, hp: 42, mp: 18, lvl: 1, xp: 0, spells: ["feu"], bag: [], eq: { w: "longue", s: "ecu", a: "tunique", n: null } }, time: 0, demo: true };
  A = { x: 3, y: 6.4, yaw: 0, held: [], hurt: 0 };
  shots = [];
  buildView(L);
  $("pause").hidden = true;
  $("banner").style.opacity = 0;
  uiDirty = true;
  setMode("title");
}

/* ---------- Input ---------- */
// Physical key codes: the same keys work on AZERTY (ZQSD) and QWERTY (WASD)
const KEYS = { KeyW: "fwd", ArrowUp: "fwd", KeyS: "back", ArrowDown: "back", KeyA: "sl", KeyD: "sr", KeyQ: "left", ArrowLeft: "left", KeyE: "right", ArrowRight: "right" };
let actHeld = false;
addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT") return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const onButton = e.target.closest?.(".cover") && (e.code === "Enter" || e.code === "Space");
  if (onButton) return;
  const c = KEYS[e.code];
  if (c && mode === "play") {
    e.preventDefault();
    if (!e.repeat) { A.held.push(c); command(c); }
  } else if (e.code === "Space") {
    e.preventDefault();
    if (!e.repeat && mode === "play") { actHeld = true; act(); }
  } else if (e.repeat) return;
  else if (e.code === "Digit1" || e.code === "Numpad1") cast("feu");
  else if (e.code === "Digit2" || e.code === "Numpad2") cast("givre");
  else if (e.code === "Digit3" || e.code === "Numpad3") cast("soin");
  else if (e.code === "Digit4" || e.code === "Numpad4") useItem("vie");
  else if (e.code === "Digit5" || e.code === "Numpad5") useItem("mana");
  else if (e.code === "KeyC") pause(true);
  else if (e.code === "Escape" || e.code === "KeyP") pause();
});
addEventListener("keyup", (e) => {
  if (e.code === "Space") actHeld = false;
  if (A && KEYS[e.code]) A.held = A.held.filter((c) => c !== KEYS[e.code]);
});
addEventListener("blur", () => { actHeld = false; if (A) A.held = []; });
document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });

$("gl").addEventListener("pointerdown", () => {
  if (mode !== "play") return;
  if ($("bagbox").classList.contains("open")) { $("bagbox").classList.remove("open"); return; }
  actHeld = true;
  act();
});
addEventListener("pointerup", () => { actHeld = false; if (A) A.held = []; });
addEventListener("pointercancel", () => { actHeld = false; if (A) A.held = []; });
$("pad").addEventListener("pointerdown", (e) => {
  const b = e.target.closest("[data-c]");
  if (!b || mode !== "play") return;
  e.preventDefault();
  A.held = [b.dataset.c];
  command(b.dataset.c);
});
addEventListener("contextmenu", (e) => { if (e.target.tagName !== "INPUT") e.preventDefault(); });

$("quick").addEventListener("click", (e) => {
  const k = e.target.closest("[data-q]")?.dataset.q;
  if (!k) return;
  if (!SPELLS[k]) useItem(k);
  else if (G.p.spells.includes(k)) cast(k);
  else say("Vous ne connaissez pas encore ce sort.", "bad");
  e.target.closest("button")?.blur();
});
$("bagbox").addEventListener("click", (e) => {
  if (G.demo) return;
  const s = e.target.closest("[data-s]");
  const a = e.target.closest("[data-a]");
  if (s) { sel = sel === s.dataset.s ? null : s.dataset.s; uiDirty = true; }
  if (a && sel) {
    if (a.dataset.a === "use") useItem(sel);
    else if (mode === "play") {
      // Lies on the hero's cell: walking back over it picks it up again
      const k = sel;
      take(k);
      if (!count(k)) sel = null;
      drop(k, G.p.x, G.p.y);
      say(ITEMS[k].n + " au sol.");
    }
    uiDirty = true;
  }
  document.activeElement?.blur();
});
$("bagbox").addEventListener("dblclick", (e) => {
  const k = e.target.closest("[data-s]")?.dataset.s;
  if (k && !k.startsWith("e:") && count(k)) { useItem(k); uiDirty = true; }
});
$("diffs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-d]");
  if (!b) return;
  diff = Number(b.dataset.d);
  for (const c of $("diffs").children) c.classList.toggle("on", c === b);
});
const press = (id, fn) => $(id).addEventListener("click", (e) => { e.currentTarget.blur(); fn(); });
const openMap = (e) => { e.preventDefault(); if (!G.demo) pause(true); };
$("map").addEventListener("click", openMap);
$("map").addEventListener("keydown", (e) => { if (e.code === "Enter") openMap(e); });
$("bigmap").addEventListener("click", () => { if (mode === "pause") setMode("play"); });

/* ---------- Dungeon generator ---------- */
function showGen() {
  for (const b of document.querySelectorAll("#gen [data-o]")) {
    const on = cfg[b.dataset.o] === Number(b.dataset.v);
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on);
  }
  $("seed").value = cfg.seed;
}
const inFrame = window.self !== window.top;
$("bLink").textContent = inFrame ? "Copier le code" : "Copier le lien";
$("gen").addEventListener("click", (e) => {
  const b = e.target.closest("[data-o]");
  if (!b) return;
  cfg[b.dataset.o] = Number(b.dataset.v);
  showGen();
});
$("seed").addEventListener("input", (e) => {
  const v = e.target.value.trim().toLowerCase();
  const whole = parseCode(v.replace(/^.*#d-/, ""));
  if (whole) { cfg = whole; showGen(); return; }
  cfg.seed = v.normalize("NFD").replace(/[^a-z0-9]/g, "").slice(0, 16);
});
$("seed").addEventListener("change", () => { if (!cfg.seed) cfg.seed = newSeed(); showGen(); });
press("bDice", () => { cfg.seed = newSeed(); showGen(); });
press("bLink", async () => {
  if (!cfg.seed) cfg.seed = newSeed();
  showGen();
  const text = (inFrame ? "" : location.href.split("#")[0] + "#d-") + codeOf(cfg);
  try {
    await navigator.clipboard.writeText(text);
    $("genMsg").textContent = "Copié : " + text;
  } catch {
    $("genMsg").textContent = text;
  }
});
press("bGen", () => { $("title").hidden = true; $("gen").hidden = false; $("genMsg").textContent = ""; showGen(); });
press("bBack", () => { $("gen").hidden = true; $("title").hidden = false; });
press("bPlay", () => { if (!cfg.seed) cfg.seed = newSeed(); Snd.start(); newGame(); setMode("play"); });
function readHash() {
  const c = location.hash.startsWith("#d-") && parseCode(location.hash.slice(3));
  if (!c || mode !== "title") return;
  cfg = c;
  $("bGen").click();
}
addEventListener("hashchange", readHash);

press("bNew", () => { cfg = { ...CLASSIC, seed: newSeed() }; Snd.start(); newGame(); setMode("play"); });
press("bCont", () => { Snd.start(); const s = load(); if (s) resume(s); });
press("bPause", () => pause());
press("bMap", () => pause(true));
press("bBag", () => $("bagbox").classList.toggle("open"));
press("bSnd", () => { $("bSnd").textContent = Snd.toggle() ? "Son" : "Muet"; });
press("pQuit", showTitle);
press("pGo", () => {
  if (mode === "pause") setMode("play");
  else if (mode === "dead") { const s = load() || JSON.parse(G.cp); if (!s.cp) s.cp = JSON.stringify(s); resume(s); } else if (mode === "won") { cfg.seed = newSeed(); newGame(); setMode("play"); }
});

/* ---------- Main loop ---------- */
let W = 0;
let H = 0;
function resize() {
  const r = $("stage").getBoundingClientRect();
  if (!r.width || !r.height) return;
  const dpr = window.devicePixelRatio || 1;
  const s = Math.max(1, Math.round((r.height * dpr) / 216));
  W = Math.max(120, Math.round((r.width * dpr) / s));
  H = Math.max(90, Math.round((r.height * dpr) / s));
  resizeView(W, H);
  $("fx").width = W;
  $("fx").height = H;
}

function frame(dt) {
  if (mode === "play") {
    // Fixed small steps keep fights fair on slow machines
    for (let t = dt; t > 0 && mode === "play"; t -= 0.02) update(Math.min(t, 0.02));
    if (actHeld && mode === "play" && A.cd <= 0 && monAt(G.p.x + DX[G.p.d], G.p.y + DY[G.p.d])) act();
    Snd.music(dt, G.L.mons.some((m) => m.awake));
  }
  if (mode === "dead") A.hurt = 1;
  drawView(G, A, shots, mode === "pause" ? 0 : dt);
  drawOverlay($("fx").getContext("2d"), W, H, G, A, dt);
  drawBars();
  drawMap($("map"), false);
  if (uiDirty) drawPanels();
}

let lastT = 0;
let looping = true;
function loop(now) {
  if (!looping) return;
  const dt = Math.min(0.1, (now - lastT) / 1000 || 0);
  lastT = now;
  frame(dt);
  requestAnimationFrame(loop);
}

function boot() {
  try {
    initView($("gl"));
  } catch {
    $("title").innerHTML = "<h1>3D indisponible</h1><p>Ce navigateur n'a pas pu démarrer WebGL. Activez l'accélération matérielle, ou essayez Edge, Chrome ou Firefox.</p>";
    return;
  }
  const ro = new ResizeObserver(resize);
  ro.observe($("stage"));
  resize();
  showTitle();
  const hot = window.claude?.hot;
  hot?.snapshot(() => (G && !G.demo && mode !== "dead" && mode !== "won" ? { save: JSON.stringify(G) } : {}));
  const wake = (d) => { if (d?.save) { resume(JSON.parse(d.save)); pause(); } };
  if (hot?.ready) hot.ready(wake); else wake(hot?.data);
  readHash();
  requestAnimationFrame(loop);
}
boot();
