// Aion2DpsMeter : chaque page de La Chevrerie (a2dHub.js) se dessine, avec et
// sans personnage, sans planter ni afficher « undefined » ou « NaN ».
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// Un DOM minimal : tout élément répond à tout, rien ne s'affiche.
function fakeEl() {
  const el = {
    innerHTML: "", textContent: "", value: "", scrollTop: 0, style: {}, dataset: {}, hidden: false,
    classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
    querySelector: () => fakeEl(), querySelectorAll: () => [], closest: () => null, matches: () => false,
    addEventListener() {}, removeEventListener() {}, appendChild(c) { return c; }, append() {}, after() {}, before() {}, remove() {},
    setAttribute() {}, getAttribute: () => null, removeAttribute() {}, focus() {}, setSelectionRange() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
  };
  return el;
}

const NOW = Date.now();
const CHAR = { name: "NeoSimka", class: "검성", level: 45, serverId: 1304, combatPower: 245_000, gearScore: 2410 };
const FIGHTS = [
  { id: "f1", bossName: "Rahu", outcome: "kill", startTimeMs: NOW - 3_600_000, durationMs: 211_000, myDamage: 42_000_000, totalDamage: 180_000_000, dungeonId: 600091, myName: "NeoSimka" },
  { id: "f2", bossName: "Rahu", outcome: "kill", startTimeMs: NOW - 86_400_000 * 3, durationMs: 256_000, myDamage: 38_000_000, totalDamage: 170_000_000, dungeonId: 600091, myName: "NeoSimka" },
  { id: "f3", bossName: "Rahu", outcome: "kill", startTimeMs: NOW - 86_400_000 * 6, durationMs: 300_000, myDamage: 36_000_000, totalDamage: 160_000_000, dungeonId: 600091, myName: "NeoSimka" },
];
const PVP = { players: [{ name: "Ennemi", ap: 120, kills: 1, assists: 0, group: 0, last: NOW }], kills: 1, assists: 0, group: 0, pvpAp: 120,
  recent: [{ type: "death", at: NOW - 60_000, name: "", recap: { damage: 52_000, hits: 7, killer: { name: "", class: "sorcerer", combatPower: 260_000 }, skills: [{ id: 15010000, name: "Flèche de feu", damage: 30_000, hits: 3 }] } }] };

function load(withChar) {
  const mem = new Map();
  const answers = {
    a2d_character: withChar ? CHAR : null, get_fight_history: withChar ? FIGHTS : [], a2d_radar_state: { pets: null, nearby: [], now: NOW },
    a2d_self_status: { combat: withChar, known: true }, a2d_pvp_state: PVP, get_personal_bests: [], get_app_version: "2.1.98",
    a2d_loot_since: { events: [] }, a2d_black_market: null, a2d_gazette: { items: [] }, a2d_legion_roster: { members: [] },
  };
  const invoke = async (cmd) => (cmd in answers ? answers[cmd] : null);
  const doc = Object.assign(fakeEl(), { activeElement: null, hidden: false, body: fakeEl(), documentElement: fakeEl(), createElement: () => fakeEl(), createElementNS: () => fakeEl() });
  const win = {
    A2_VIEW: "hub", A2D_HUB_TEST: {}, __TAURI__: { core: { invoke }, event: { listen: async () => () => {} } },
    addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
  };
  const ctx = {
    window: win, document: doc, localStorage: { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) },
    location: { hash: "", href: "" }, history: { replaceState() {} }, navigator: { language: "fr-FR" },
    setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {}, requestAnimationFrame: () => 0,
    fetch: async () => ({ json: async () => ({}) }), Intl, Date, Math, JSON, Promise, console, URL, Audio: function () { return { play: async () => {} }; },
  };
  ctx.window.document = doc;
  ctx.self = ctx.window;
  vm.createContext(ctx);
  // Les pages lisent `window.X` et `X` : window est le contexte lui-même.
  Object.assign(ctx, win);
  ctx.window = ctx;
  for (const f of ["a2dEventsData.js", "a2dTeleportsData.js", "a2dPetsData.js", "a2dPetMapsData.js", "a2dCdData.js", "a2dCdCore.js", "a2dWeek.js", "a2dHub.js"]) {
    vm.runInContext(readFileSync(new URL(`../public/src/js/${f}`, import.meta.url), "utf8"), ctx, { filename: f });
  }
  return ctx.A2D_HUB_TEST.hub;
}

const settle = () => new Promise((r) => setImmediate(r));

for (const withChar of [false, true]) {
  test(`chaque page se dessine ${withChar ? "avec" : "sans"} personnage`, async () => {
    const hub = load(withChar);
    await settle(); await settle();
    for (const [name, page] of Object.entries(hub.PAGES)) {
      if (name === "fiche") for (const tab of ["prog", "rec", "pvp", "gear"]) {
        hub.state.ficheTab = tab;
        const html = page(NOW);
        assert.equal(typeof html, "string", `fiche/${tab}`);
        assert.doesNotMatch(html, /undefined|NaN/, `fiche/${tab}`);
      }
      const html = page(NOW);
      assert.equal(typeof html, "string", name);
      assert.doesNotMatch(html, />[^<]*\b(undefined|NaN)\b/, name);
    }
  });
}

test("Ma fiche › PvP : qui t'a tué, avec sa classe quand le jeu cache son nom", async () => {
  const hub = load(true);
  await settle(); await settle();
  hub.state.ficheTab = "pvp";
  hub.PAGES.fiche(NOW);
  await settle(); await settle();
  const html = hub.PAGES.fiche(NOW);
  assert.match(html, /un Sorcier sans nom/);
  assert.match(html, /Flèche de feu/);
});

test("le Campement salue le personnage et montre son dernier combat", async () => {
  const hub = load(true);
  await settle(); await settle();
  const html = hub.PAGES.accueil(NOW);
  assert.match(html, /Le campement de <span>NeoSimka<\/span>/);
  assert.match(html, /Rahu/);
});

test("Ma fiche › Mes records : la courbe de DPS d'un boss tué 3 fois", async () => {
  const hub = load(true);
  await settle(); await settle();
  hub.state.ficheTab = "rec";
  const html = hub.PAGES.fiche(NOW);
  assert.match(html, /Ta courbe/);
  assert.match(html, /Rahu · 3 kills/);
  assert.match(html, /<polyline points="[\d., ]+"/);
});
