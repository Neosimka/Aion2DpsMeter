// Aion2DpsMeter : la semaine du Campement (fenêtre La Chevrerie) et son rappel.
//
// Rien de nouveau n'est lu dans le jeu :
//  - Transcendance : les kills du dernier boss d'un donjon de Transcendance
//    depuis la nouvelle semaine, dans les combats gardés (get_fight_history) ;
//  - farm du jour : le journal du butin (a2d_loot_since), qui ne vit que tant
//    que le meter tourne ;
//  - Points d'Abysse du jour : l'écart avec la première lecture du jour de
//    ce personnage (a2d_character), gardée dans localStorage ;
//  - rappel : quelques heures avant la nouvelle semaine, une alerte du meter
//    (A2dEvents.notify) avec ce qui reste à faire. Désactivé par défaut.
(() => {
  const DAY = 86_400_000;
  // Remises à zéro du jeu : chaque jour à 07:00 UTC, le mercredi pour la semaine
  // (comme a2dTasks.js et a2dHub.js).
  function lastDaily(now) {
    const d = new Date(now);
    let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 7);
    if (t > now) t -= DAY;
    return t;
  }
  function lastWeekly(now) { let t = lastDaily(now); while (new Date(t).getUTCDay() !== 3) t -= DAY; return t; }
  const nextWeekly = (now) => lastWeekly(now) + 7 * DAY;

  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  };
  const readJson = (k, d) => { try { return JSON.parse(store.get(k) || "") ?? d; } catch { return d; } };
  const fmt = (n) => Math.round(Number(n) || 0).toLocaleString("fr-FR");
  const short = (n) => { n = Number(n) || 0; return n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(".", ",")}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1).replace(".", ",")}k` : fmt(n); };

  // ---------- Transcendance ----------
  // Les instances dont les boss ont un palier (« Stage N ») dans la table des
  // PNJ du jeu (src/data/i18n/npcs/en.json, relevé le 2026-12-22) : Deus
  // Research Base, Shattered Arkanis, Submerged Life Temple, Mirror of
  // Scarlet Desire, Noiran's Hidden Legacy, Eracus Ruins.
  const TRANSCENDENCE = new Set([
    600053, 600055, 600058, 610052,
    600063, 600065, 600068, 610062,
    610010, 610011, 610012, 610013,
    610020, 610021, 610022, 610023,
    610030, 610031, 610032, 610033,
    610110, 610111, 610112,
  ]);
  const isTranscendence = (dungeonId) => TRANSCENDENCE.has(Number(dungeonId) || 0);
  // Les kills du dernier boss cette semaine, par donjon (instances regroupées
  // par nom quand `nameOf` le donne), pour `me` (le nom du personnage).
  function weekTranscendence(fights, me, now, nameOf = () => "") {
    const since = lastWeekly(now);
    const who = String(me || "").toLowerCase();
    const by = new Map();
    let kills = 0;
    for (const f of fights || []) {
      if (!f || f.outcome !== "kill" || !f.finalBoss || !isTranscendence(f.dungeonId)) continue;
      if ((f.startTimeMs || 0) < since) continue;
      if (who && String(f.myName || "").toLowerCase() !== who) continue;
      kills++;
      const name = nameOf(f.dungeonId) || f.bossName || `Donjon ${f.dungeonId}`;
      by.set(name, (by.get(name) || 0) + 1);
    }
    return { kills, byDungeon: [...by].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)) };
  }

  // ---------- farm du jour (journal du butin) ----------
  function farmToday(events) {
    const out = { kills: 0, kinah: 0, items: 0, abyss: 0 };
    for (const e of events || []) {
      if (e.type === "kill") out.kills++;
      else if (e.type === "kinah") out.kinah += Number(e.gain) || 0;
      else if (e.type === "item") out.items += Number(e.count) || 0;
      else if (e.type === "abyss") out.abyss += Number(e.gain) || 0;
    }
    return out;
  }

  // ---------- Points d'Abysse du jour ----------
  // { <nom>: { day, start } } : les points à la première lecture du jour.
  const AP_KEY = "a2d.week.apDay";
  function noteAp(char, now) {
    const name = char?.name, ap = char?.abyssPoints;
    if (!name || !Array.isArray(ap)) return;
    const all = readJson(AP_KEY, {}) || {};
    const day = lastDaily(now);
    const cur = all[name];
    // Nouveau jour, ou points plus bas qu'au début (nouvelle semaine) : on repart d'ici.
    if (!cur || cur.day !== day || ap[0] < cur.start) {
      all[name] = { day, start: ap[0] };
      store.set(AP_KEY, JSON.stringify(all));
    }
  }
  function apToday(char, now) {
    const name = char?.name, ap = char?.abyssPoints;
    if (!name || !Array.isArray(ap)) return null;
    const cur = (readJson(AP_KEY, {}) || {})[name];
    if (!cur || cur.day !== lastDaily(now)) return null;
    return Math.max(0, ap[0] - cur.start);
  }

  // ---------- ce qui reste à faire cette semaine ----------
  // Mêmes cases que l'onglet Tâches du meter et la Routine (a2d.tasks.checks).
  const CHECK_KEY = "a2d.tasks.checks";
  const MANUAL_WEEKLY = [["arena-solo", "Arène de solitude"], ["arena-coop", "Arène de coopération"], ["battlefield", "Champ de bataille"], ["ludra", "Raid Ludra"]];
  function remaining(char, now, checks = readJson(CHECK_KEY, {}) || {}) {
    const out = [];
    const ap = char?.abyssPoints;
    if (Array.isArray(ap) && ap[1] && ap[0] < ap[1]) out.push(`Points d'Abysse ${short(ap[0])} / ${short(ap[1])}`);
    const since = lastWeekly(now);
    for (const [id, name] of MANUAL_WEEKLY) if (!(checks[id] >= since)) out.push(name);
    return out;
  }

  // ---------- rappel avant la nouvelle semaine ----------
  const REMIND_KEY = "a2d.week.remindH"; // heures avant la nouvelle semaine, 0 : pas de rappel
  const FIRED_KEY = "a2d.week.reminded"; // la nouvelle semaine déjà rappelée (ms)
  const REMIND_CHOICES = [0, 3, 6, 12, 24];
  const remindHours = () => { const h = Number(store.get(REMIND_KEY)); return REMIND_CHOICES.includes(h) ? h : 0; };
  const setRemindHours = (h) => store.set(REMIND_KEY, String(REMIND_CHOICES.includes(Number(h)) ? Number(h) : 0));
  // L'alerte à montrer maintenant, ou null : une fois par semaine, dans les
  // `hours` heures avant la nouvelle semaine, s'il reste quelque chose.
  function reminderDue(char, now, { hours = remindHours(), fired = Number(store.get(FIRED_KEY)) || 0, checks, transcendence = null } = {}) {
    if (!hours || !char?.name) return null;
    const next = nextWeekly(now);
    if (next - now > hours * 3_600_000 || fired === next) return null;
    const todo = remaining(char, now, checks);
    if (!todo.length) return null;
    const h = Math.max(1, Math.round((next - now) / 3_600_000));
    const tr = transcendence ? ` · Transcendance : ${transcendence.kills} kill${transcendence.kills > 1 ? "s" : ""} cette semaine` : "";
    return { next, title: `Nouvelle semaine dans ${h} h · ${char.name}`, detail: `Il reste : ${todo.join(" · ")}${tr}` };
  }

  window.A2dWeek = { lastDaily, lastWeekly, nextWeekly, isTranscendence, weekTranscendence, farmToday, noteAp, apToday, remaining, reminderDue, remindHours, setRemindHours, REMIND_CHOICES };

  // ---------- la boucle du rappel : fenêtre principale du meter seulement ----------
  const invoke = (cmd, args) => window.__TAURI__?.core?.invoke?.(cmd, args);
  const IS_MAIN = window.A2_VIEW === undefined || window.A2_VIEW === "main";
  if (!IS_MAIN || !window.__TAURI__ || typeof setInterval !== "function") return;
  async function tick() {
    let char = null;
    try { char = await invoke("a2d_character"); } catch { return; }
    const now = Date.now();
    noteAp(char, now);
    if (!reminderDue(char, now)) return;
    let tr = null;
    try { tr = weekTranscendence(await invoke("get_fight_history"), char?.name, now); } catch {}
    const due = reminderDue(char, now, { transcendence: tr });
    if (!due) return;
    store.set(FIRED_KEY, String(due.next));
    window.A2dEvents?.notify?.({ title: due.title, detail: due.detail });
  }
  setTimeout(tick, 5000);
  setInterval(tick, 60_000);
})();
