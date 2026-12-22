// La semaine du Campement (a2dWeek.js) : Transcendance, farm et PA du jour, rappel.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const mem = new Map();
const localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
const ctx = { window: { A2_VIEW: "hub" }, localStorage };
vm.createContext(ctx);
vm.runInContext(readFileSync(new URL("../public/src/js/a2dWeek.js", import.meta.url), "utf8"), ctx);
const W = ctx.window.A2dWeek;
const plain = (x) => JSON.parse(JSON.stringify(x));

// Mardi 22/12/2026 10:00 UTC : la semaine a commencé mercredi 16/12 à 07:00 UTC.
const NOW = Date.UTC(2026, 11, 22, 10);
const WEEK = Date.UTC(2026, 11, 16, 7);

test("réinitialisations : mercredi 07:00 UTC pour la semaine", () => {
  assert.equal(W.lastWeekly(NOW), WEEK);
  assert.equal(W.nextWeekly(NOW), Date.UTC(2026, 11, 23, 7));
  assert.equal(W.lastDaily(NOW), Date.UTC(2026, 11, 22, 7));
});

test("Transcendance : kills du dernier boss cette semaine, par donjon, pour ce personnage", () => {
  const f = (o) => ({ outcome: "kill", finalBoss: true, myName: "Renaud", startTimeMs: NOW - 3600_000, ...o });
  const fights = [
    f({ dungeonId: 610012 }),
    f({ dungeonId: 610013 }),
    f({ dungeonId: 610021 }),
    f({ dungeonId: 610012, outcome: "wipe" }),
    f({ dungeonId: 610012, finalBoss: false }),
    f({ dungeonId: 610012, startTimeMs: WEEK - 1 }),
    f({ dungeonId: 610012, myName: "Autre" }),
    f({ dungeonId: 600122 }), // Cradle of Nihility : pas de Transcendance
  ];
  const names = { 610012: "Submerged Life Temple", 610013: "Submerged Life Temple", 610021: "Mirror of Scarlet Desire" };
  const tr = W.weekTranscendence(fights, "renaud", NOW, (id) => names[id]);
  assert.equal(tr.kills, 3);
  assert.deepEqual(plain(tr.byDungeon), [{ name: "Submerged Life Temple", n: 2 }, { name: "Mirror of Scarlet Desire", n: 1 }]);
});

test("farm du jour : monstres, Kinah, objets et PA du journal du butin", () => {
  const farm = W.farmToday([
    { type: "kill", at: 1, code: 5 }, { type: "kill", at: 2, code: 5 },
    { type: "kinah", at: 3, gain: 120 }, { type: "kinah", at: 4, gain: 80 },
    { type: "item", at: 5, itemId: 1, count: 3 }, { type: "abyss", at: 6, gain: 40 },
  ]);
  assert.deepEqual(plain(farm), { kills: 2, kinah: 200, items: 3, abyss: 40 });
});

test("PA du jour : écart avec la première lecture du jour, reparti à zéro le lendemain", () => {
  mem.clear();
  const c = (p) => ({ name: "Renaud", abyssPoints: [p, 6_000_000] });
  W.noteAp(c(72_549), NOW);
  W.noteAp(c(80_000), NOW + 60_000);
  assert.equal(W.apToday(c(80_000), NOW + 60_000), 7_451);
  const tomorrow = NOW + 86_400_000;
  assert.equal(W.apToday(c(90_000), tomorrow), null);
  W.noteAp(c(90_000), tomorrow);
  assert.equal(W.apToday(c(91_000), tomorrow), 1_000);
});

test("rappel : seulement dans les heures choisies, une fois, s'il reste quelque chose", () => {
  const next = W.nextWeekly(NOW);
  const late = next - 2 * 3600_000;
  const char = { name: "Renaud", abyssPoints: [100_000, 6_000_000] };
  const checks = { "arena-solo": WEEK + 1, "arena-coop": WEEK + 1, battlefield: WEEK + 1 };
  assert.equal(W.reminderDue(char, late, { hours: 0, checks }), null);
  assert.equal(W.reminderDue(char, next - 7 * 3600_000, { hours: 6, checks }), null);
  const due = W.reminderDue(char, late, { hours: 6, checks, transcendence: { kills: 2 } });
  assert.equal(due.next, next);
  assert.match(due.title, /Nouvelle semaine dans 2 h/);
  assert.match(due.detail, /Points d'Abysse 100,0k \/ 6,0M · Raid Ludra · Transcendance : 2 kills/);
  assert.equal(W.reminderDue(char, late, { hours: 6, checks, fired: next }), null);
  const done = { ...checks, ludra: WEEK + 1 };
  assert.equal(W.reminderDue({ name: "Renaud", abyssPoints: [6_000_000, 6_000_000] }, late, { hours: 6, checks: done }), null);
});
