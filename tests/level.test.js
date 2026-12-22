/* Checks that every generated floor can be finished, for all settings. */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { T, FLOOR_CHOICES, CLASSIC, codeOf, parseCode, hashText, generate, distances } = require("../js/level.js");

const SAMPLES = 40;

function check(L, last) {
  const at = (x, y) => L.g[x + y * L.w];
  const blocked = (x, y) => L.props.some((p) => p.x === x && p.y === y);
  const reach = (types) => distances(L, L.start.x, L.start.y, (x, y) => types.includes(at(x, y)) && !blocked(x, y));
  const free = [T.FLOOR, T.DOOR, T.SPIKE];
  const before = reach(free);
  const after = reach([...free, T.LOCK, T.SECRET, T.STAIRS]);
  const key = L.items.find((i) => i.k === "cle");
  const goal = last ? L.mons.find((m) => m.k === "boss") : L.stairs;
  assert.ok(goal, "goal exists");
  assert.ok(before[key.x + key.y * L.w] >= 0, "key can be reached without opening the gate");
  assert.ok(before[goal.x + goal.y * L.w] < 0, "gate cannot be bypassed");
  for (const o of [goal, ...L.items, ...L.mons]) {
    assert.ok(after[o.x + o.y * L.w] >= 0, "everything can be reached with the key");
  }
}

for (const n of FLOOR_CHOICES) {
  for (const size of [0, 1, 2]) {
    test(`floors=${n} size=${size}: every floor can be finished`, () => {
      for (let s = 0; s < SAMPLES; s++) {
        const cfg = { n, size, dens: s % 3 };
        for (let f = 1; f <= n; f++) check(generate(f, s * 104729 + f * 101, cfg), f === n);
      }
    });
  }
}

test("the same seed gives the same dungeon", () => {
  const seed = hashText("dragon");
  assert.deepEqual(generate(3, seed), generate(3, seed));
  assert.notDeepEqual(generate(3, seed).g, generate(3, hashText("dragons")).g);
});

test("codes survive a round trip and bad codes are refused", () => {
  const cfg = { ...CLASSIC, seed: "dragon" };
  assert.deepEqual(parseCode(codeOf(cfg)), cfg);
  for (const bad of ["", "99-1-1-a", "5-3-1-a", "5-1-1-", "5-1-1-<b>"]) assert.equal(parseCode(bad), null);
});
