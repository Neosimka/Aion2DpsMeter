// La fenêtre Recharges : le suivi des recharges et des buffs (a2dCdCore.js).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ctx = { window: {} };
vm.createContext(ctx);
for (const f of ["a2dCdData.js", "a2dCdCore.js"]) vm.runInContext(readFileSync(new URL(`../public/src/js/${f}`, import.meta.url), "utf8"), ctx);
const C = ctx.window.A2D_CD_CORE;
const mem = () => { const m = {}; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; };

test("un sort lancé part en recharge, réduite par la réduction de recharge", () => {
  const t = C.Tracker(mem());
  t.setCdr(10);
  t.on("used", { skill: 11080001 }, 1000); // Lancer de lame, une variante : groupe 11080000, 20 s
  const c = t.cooling(11080000, 2000);
  assert.ok(c);
  assert.equal(c.end, 1000 + 18000);
  assert.equal(t.cooling(11080000, 19500), null);
});

test("la liste complète apprend la vraie durée", () => {
  const t = C.Tracker(mem());
  t.on("used", { skill: 11080000 }, 0);
  t.on("cooldowns", { skills: [{ group: 11080000, ms: 9000 }, { group: 1, ms: 0 }, { group: 2, ms: 0 }, { group: 3, ms: 0 }] }, 5000);
  assert.equal(t.cooldownOf(11080000), 14000);
  t.on("cooldowns", { skills: [{ group: 11080000, ms: 0 }] }, 6000); // remise à zéro
  assert.equal(t.cooling(11080000, 6001), null);
});

test("les buffs : charges, fin, retrait", () => {
  const t = C.Tracker(mem());
  t.on("buff-added", { instance: 1, abnormal: 500, length: 10000, end: 11000 }, 1000);
  t.on("buff-added", { instance: 2, abnormal: 500, length: 10000, end: 12000 }, 2000);
  t.on("buff-added", { instance: 3, abnormal: 600, length: 18446744073709552000, end: 0 }, 2000);
  let a = t.activeBuffs(3000);
  assert.equal(a.find((b) => b.a === 500).stacks, 2);
  assert.equal(a.find((b) => b.a === 500).end, 12000);
  assert.equal(a.find((b) => b.a === 600).end, null);
  t.on("buff-removed", { instance: 2 }, 4000);
  a = t.activeBuffs(11500);
  assert.equal(a.some((b) => b.a === 500), false);
});

test("les classes du meter (coréen) ont leurs sorts", () => {
  for (const k of ["검성", "치유성", "호법성", "권성"]) assert.ok(C.DATA.classes[C.CLASS_ID[k]].skills.length > 10, k);
});

test("un buff donné par un membre du groupe est marqué comme tel", () => {
  const t = C.Tracker(mem());
  t.on("buff-added", { entity: 7, caster: 7, instance: 1, abnormal: 500, length: 10000, end: 11000 }, 1000);
  t.on("buff-added", { entity: 7, caster: 42, instance: 2, abnormal: 700, length: 10000, end: 11000 }, 1000);
  const a = t.activeBuffs(2000);
  assert.equal(a.find((b) => b.a === 500).mine, true);
  assert.equal(a.find((b) => b.a === 700).mine, false);
  assert.ok(C.classBuffs().length >= 8);
});

test("nourriture, parchemins et potions cachés par défaut, au choix", () => {
  assert.equal(C.itemKind(21101011), "food"); // Jus de méla
  assert.equal(C.itemKind(20111011), "potion");
  const scroll = Object.keys(C.DATA.buffs).find((id) => C.itemKind(id) === "scroll");
  assert.ok(scroll);
  assert.equal(C.hides({}, "food"), true);
  assert.equal(C.hides({}, "potion"), true);
  assert.equal(C.itemKind(22101221), "scroll"); // sans icône
  assert.equal(C.itemKind(29001011), "scroll"); // talisman
  assert.equal(C.hides({ hide: { food: false } }, "food"), false);
  assert.equal(C.hides({}, null), false);
});

test("un retrait en liste et la liste du chargement de carte nettoient la barre", () => {
  const t = C.Tracker(mem());
  for (const i of [1, 2, 3]) t.on("buff-added", { instance: i, abnormal: 500 + i, length: 0, end: 0 }, 1000);
  t.on("buff-removed", { instances: [1, 2] }, 2000);
  assert.equal(JSON.stringify(t.activeBuffs(2500).map((b) => b.a)), JSON.stringify([503]));
  t.on("buff-list", { list: [{ instance: 9, abnormal: 900, length: 5000, end: 8000 }] }, 3000);
  assert.equal(JSON.stringify(t.activeBuffs(3500).map((b) => b.a)), JSON.stringify([900]));
  assert.equal(JSON.stringify(t.activeBuffs(8100).map((b) => b.a)), JSON.stringify([]));
});

test("un buff dont l'heure de fin est mal lue s'en va quand même à la fin de sa durée", () => {
  const t = C.Tracker(mem());
  t.on("buff-added", { instance: 1, abnormal: 500, length: 10000, end: 0 }, 1000);
  assert.equal(t.activeBuffs(5000).length, 1);
  assert.equal(t.activeBuffs(13500).length, 0);
});

test("l'horloge du serveur en avance de 50 s ne garde pas le buff 50 s de trop", () => {
  const t = C.Tracker(mem());
  const skew = 50_000; // le serveur a 50 s d'avance sur le PC
  t.on("buff-added", { instance: 1, abnormal: 118000071, length: 8000, end: 1000 + skew + 8000 }, 1000);
  assert.equal(t.activeBuffs(8500).length, 1);
  assert.equal(t.activeBuffs(9100).length, 0);
  // un second, après coup, se cale sur le même écart
  t.on("buff-added", { instance: 2, abnormal: 500, length: 10000, end: 20000 + skew + 10000 }, 20000);
  assert.equal(t.activeBuffs(30100).length, 0);
});

test("patch du 16/12 : un lancer (02 38) lance la recharge, pas ses effets ni les bascules", () => {
  const t = C.Tracker(mem());
  t.on("cast", { skill: 11080000 }, 1000); // Lancer de lame
  assert.ok(t.cooling(11080000, 1500));
  t.on("cast", { skill: 11050007 }, 1000); // un effet déclenché (dernier chiffre ≠ 0)
  assert.equal(t.cooling(11050000, 1500), null);
  const toggle = Object.values(C.DATA.classes).flatMap((c) => c.skills).find((s) => s.t);
  t.on("cast", { skill: toggle.g }, 1000);
  assert.equal(t.cooling(toggle.g, 1500), null);
  // 01 38 puis 02 38 pour le même lancer : compté une fois
  const t2 = C.Tracker(mem());
  t2.on("used", { skill: 11080000 }, 1000);
  t2.on("cast", { skill: 11080000 }, 1100);
  assert.equal(t2.cooling(11080000, 1500).start, 1000);
});

test("un proc de passif (Drain de sang à 50 % PV) lance sa recharge", () => {
  const t = C.Tracker(mem());
  t.on("cast", { skill: 11730008 }, 1000);
  assert.ok(t.cooling(11730000, 2000));
});

// Aion2DpsMeter : après un patch, les durées apprises ne traînent pas.
test("une durée changée par un patch est suivie dès le 2e lancer", () => {
  const store = mem();
  const t = C.Tracker(store);
  const full = (ms) => ({ skills: [{ group: 11080000, ms }, { group: 1, ms: 0 }, { group: 2, ms: 0 }, { group: 3, ms: 0 }] });
  // Cinq lancers à 20 s, puis le patch la passe à 15 s.
  for (let i = 0; i < 5; i++) { t.on("used", { skill: 11080000 }, i * 100_000); t.on("cooldowns", full(10_000), i * 100_000 + 10_000); }
  assert.equal(t.cooldownOf(11080000), 20000);
  t.on("used", { skill: 11080000 }, 600_000); t.on("cooldowns", full(5_000), 610_000);
  assert.equal(t.cooldownOf(11080000), 20000, "un seul lancer différent : la médiane tient");
  t.on("used", { skill: 11080000 }, 700_000); t.on("cooldowns", full(5_000), 710_000);
  assert.equal(t.cooldownOf(11080000), 15000, "deux qui s'accordent : la nouvelle durée");
});

test("des tables refaites oublient les durées apprises", () => {
  const store = mem();
  store.setItem("a2d.cdLearn", JSON.stringify({ 11080000: [30000, 30000, 30000] }));
  store.setItem("a2d.cdLearnVer", "une autre version");
  const t = C.Tracker(store);
  assert.equal(t.cooldownOf(11080000), 20000, "la durée des tables");
  assert.equal(store.getItem("a2d.cdLearn"), "{}");
});
