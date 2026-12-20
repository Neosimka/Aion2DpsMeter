// La rotation d'un joueur (a2dRotation.js) : lancers, buffs gagnés, lignes.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(readFileSync(new URL("../public/src/js/a2dRotation.js", import.meta.url), "utf8"), ctx);
const R = ctx.window.a2dRotation;
const plain = (x) => JSON.parse(JSON.stringify(x));

const skills = [
  { actorId: 7, code: 11080000, name: "Lancer de lame", hitTimestamps: [1000, 1300, 1600, 9000] },
  { actorId: 7, code: 11050000, name: "Coup de choc", hitTimestamps: [2500] },
  { actorId: 7, code: 11999000, name: "Saignement", isDot: true, hitTimestamps: [3000, 4000] },
  { actorId: 8, code: 11050000, name: "Autre", hitTimestamps: [1500] },
];

test("lancers : coups rapprochés = un lancer, sans les dégâts sur la durée ni les autres joueurs", () => {
  const c = R.castsOf(skills, 7);
  assert.deepEqual(plain(c.map((x) => [x.ts, x.name, x.hits])), [[1000, "Lancer de lame", 3], [2500, "Coup de choc", 1], [9000, "Lancer de lame", 1]]);
});

test("buffs gagnés : début de chaque application, ni passifs ni avant le combat", () => {
  const tracks = [
    { on: 7, id: 111000071, by: 7, skill: 11100000, segs: "-500,800,1,1;2000,2600,1,0;2600,22000,2,1" },
    { on: 7, id: 500, by: 9, segs: "4000,9000,1,1" },
    { on: 7, id: 600, by: 7, passive: true, segs: "" },
    { on: 8, id: 700, by: 8, segs: "0,100,1,1" },
  ];
  const g = R.buffGainsOf(tracks, 7);
  assert.deepEqual(plain(g.map((x) => [x.ts, x.id, x.mine])), [[2000, 111000071, true], [4000, 500, false]]);
  assert.equal(R.buffGainsOf(tracks, 7, { mineOnly: true }).length, 1);
});

test("suite : nouvelle ligne après une pause, résumé par sort", () => {
  const rows = R.sequence(R.castsOf(skills, 7), [{ ts: 2000, id: 1 }]);
  assert.equal(rows.length, 2);
  assert.deepEqual(plain(rows[0].items.map((x) => x.kind)), ["cast", "buff", "cast"]);
  assert.ok(rows[1].pause > R.PAUSE_MS);
  const s = R.summary(R.castsOf(skills, 7), 60000);
  assert.equal(s.total, 3);
  assert.equal(s.top[0].name, "Lancer de lame");
  assert.equal(s.top[0].n, 2);
});

test("v2 : buffs suivis, les plus présents, et leur état à chaque lancer", () => {
  const tracks = [
    { on: 7, id: 1, by: 7, segs: "0,20000,1,1;30000,50000,1,1" },
    { on: 7, id: 2, by: 9, segs: "5000,9000,1,1" },
    { on: 7, id: 3, by: 7, segs: "1000,2000,1,1" },
    { on: 7, id: 4, by: 7, passive: true, segs: "" },
  ];
  const all = R.trackedBuffs(tracks, 7);
  assert.equal(JSON.stringify(all.map((b) => b.id)), JSON.stringify([1, 2]));
  assert.equal(R.trackedBuffs(tracks, 7, { mineOnly: true }).length, 1);
  assert.equal(R.activeAt(all[0], 10000), true);
  assert.equal(R.activeAt(all[0], 25000), false);
});
