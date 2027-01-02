// Aion2DpsMeter : la carte du dernier combat de boss (a2dLastBoss.js) choisit le bon combat.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ctx = { window: { A2_VIEW: "main" }, document: { querySelector: () => null }, setInterval: () => 0, setTimeout: () => 0, requestAnimationFrame: () => 0, Intl, Date, Math, Promise };
vm.createContext(ctx);
vm.runInContext(readFileSync(new URL("../public/src/js/a2dLastBoss.js", import.meta.url), "utf8"), ctx);
const { pick } = ctx.window.A2dLastBoss;

test("le dernier combat de boss, sans mannequin ni combat trop court", () => {
  const list = [
    { id: "a", bossName: "Rahu", outcome: "kill", startTimeMs: 100, durationMs: 200_000 },
    { id: "b", bossName: "Mannequin", outcome: "kill", startTimeMs: 300, durationMs: 60_000, isTrain: true },
    { id: "c", bossName: "Ketu", outcome: "wipe", startTimeMs: 200, durationMs: 90_000 },
    { id: "d", bossName: "Trash", outcome: "unconfirmed", startTimeMs: 400, durationMs: 90_000 },
    { id: "e", bossName: "Rahu", outcome: "kill", startTimeMs: 500, durationMs: 5_000 },
  ];
  assert.equal(pick(list).id, "c");
  assert.equal(pick([]), null);
  assert.equal(pick(null), null);
});
