// Aion2DpsMeter : onglet Butin du panneau Événements. Le joueur lance un timer
// (5, 10, 15, 30 ou 60 min, sans alarme à la fin) ; pendant ce temps, le meter compte ce que
// rapportent les monstres qu'il tue : monstres, kinah, Points Abyssaux et
// objets gagnés aux dés (journal : src-tauri/src/a2d_loot.rs).
//
// Seul le butin des monstres compte : le jeu dit pourquoi le kinah et chaque
// objet entrent dans le sac (ramassé, gagné en combat, aux dés…), et le meter
// ne garde que ces raisons-là : quêtes, ventes, courtier et échanges sont
// exclus. Les Points Abyssaux ne disent pas d'où ils viennent : ils comptent
// s'ils arrivent dans les 15 s qui suivent la mort d'un monstre.
(() => {
  if (window.A2_VIEW && window.A2_VIEW !== "main" && window.A2_VIEW !== "pane") return;
  const invoke = (cmd, args) => window.__TAURI__?.core?.invoke?.(cmd, args);
  const IS_PANE = window.A2_VIEW === "pane";
  const DURATIONS = [5, 10, 15, 30, 60];
  const ABYSS_WINDOW = 15_000;
  const RUN_KEY = "a2d.loot";
  const HIST_KEY = "a2d.lootHist";
  const DUR_KEY = "a2d.lootDur";

  const readJson = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v ?? d; } catch { return d; } };
  const writeJson = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => Math.round(n).toLocaleString("fr-FR");
  const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const hhmm = (ms) => new Date(ms).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

  let dur = DURATIONS.includes(Number(readJson(DUR_KEY, 5))) ? Number(readJson(DUR_KEY, 5)) : 5;
  let run = readJson(RUN_KEY, null); // { id, start, end, stopped? }
  let events = [];
  let fetching = false;
  // Noms français des objets (aion2.gg, demandés une fois puis gardés par le meter).
  const names = new Map();
  function nameOf(id) {
    if (names.has(id)) return names.get(id);
    names.set(id, null);
    Promise.resolve(invoke("a2d_item_name", { id: Number(id) }))
      .then((n) => { if (n) { names.set(id, typeof n === "string" ? { name: n } : n); window.A2dEvents?.refresh?.(); } })
      .catch(() => {});
    return null;
  }

  /** Le bilan d'une session à partir du journal. */
  function tally(evs, start, end) {
    const inRun = evs.filter((e) => e.at >= start && e.at <= end).sort((a, b) => a.at - b.at);
    const kills = inRun.filter((e) => e.type === "kill");
    const byMob = new Map();
    const mob = (name) => { if (!byMob.has(name)) byMob.set(name, { name, kills: 0, kinah: 0 }); return byMob.get(name); };
    for (const k of kills) mob(k.name || `Monstre ${k.code}`).kills += 1;
    let kinah = 0, abyss = 0;
    const counted = new Map();
    const lastKill = (at) => { let last = null; for (const k of kills) { if (k.at <= at + 1000) last = k; else break; } return last; };
    for (const e of inRun) {
      if (e.type === "item") { counted.set(e.itemId, (counted.get(e.itemId) || 0) + (e.count || 1)); continue; }
      if (e.type === "kinah") {
        // Déjà trié par le jeu : du kinah ramassé ou gagné en combat.
        kinah += e.gain;
        const last = lastKill(e.at);
        if (last) mob(last.name || `Monstre ${last.code}`).kinah += e.gain;
        continue;
      }
      if (e.type !== "abyss") continue;
      const last = lastKill(e.at);
      if (last && e.at - last.at <= ABYSS_WINDOW) abyss += e.gain;
    }
    const mobs = [...byMob.values()].sort((a, b) => b.kinah - a.kinah || b.kills - a.kills);
    return { kills: kills.length, kinah, abyss, items: [...counted.entries()].map(([id, n]) => ({ id, n })), top: mobs[0] || null, mobs };
  }

  let bagSeen = null;
  async function poll() {
    if (!run || fetching) return;
    fetching = true;
    try {
      const r = await invoke("a2d_loot_since", { since: run.start });
      if (r && Array.isArray(r.events)) events = r.events;
      if (r && typeof r.bagSeen === "boolean") bagSeen = r.bagSeen;
    } catch {} finally { fetching = false; }
    // La fin du timer est constatée par le meter (une fenêtre détachée attend).
    if (!IS_PANE && run && !run.done && Date.now() >= run.end) finish(false);
  }

  function finish(stopped) {
    if (!run || run.done) return;
    const end = stopped ? Date.now() : run.end;
    const t = tally(events, run.start, end);
    run = { ...run, end, done: true, stopped, result: t };
    writeJson(RUN_KEY, run);
    // Pas d'alarme à la fin : le bilan s'affiche dans l'onglet, sans son ni popup.
    record(run);
    upload(run);
  }

  /** La session part au tableau du farm du site (si le partage avec la légion est activé). */
  function upload(r) {
    if (IS_PANE || !r?.result || !r.result.kills || r.end - r.start < 60_000) return;
    const t = r.result;
    const session = {
      start: r.start, end: r.end, kills: t.kills, kinah: t.kinah, abyss: t.abyss,
      mobs: (t.mobs || []).slice(0, 30).map((m) => ({ name: m.name, kills: m.kills, kinah: m.kinah })),
      items: t.items.slice(0, 60).map((i) => ({ id: Number(i.id), n: i.n, name: names.get(i.id)?.name || "" })),
    };
    Promise.resolve(invoke("a2d_farm_upload", { session })).catch(() => {});
  }

  /** L'historique est tenu par le meter (une session arrêtée depuis une fenêtre détachée y entre aussi). */
  function record(r) {
    if (IS_PANE || !r?.done || !r.result) return;
    const hist = readJson(HIST_KEY, []);
    if (hist.some((h) => h.id === r.id)) return;
    const t = r.result;
    hist.unshift({ id: r.id, start: r.start, end: r.end, kills: t.kills, kinah: t.kinah, abyss: t.abyss, items: t.items.reduce((s, i) => s + i.n, 0) });
    writeJson(HIST_KEY, hist.slice(0, 20));
  }

  function action(what, data = {}) {
    const now = Date.now();
    if (what === "mode") { mode = data.lootMode === "runs" ? "runs" : "timer"; writeJson(MODE_KEY, mode); if (mode === "runs") { instAt = 0; pollRuns(); } }
    else if (what === "dur") { dur = Number(data.lootDur) || 5; writeJson(DUR_KEY, dur); }
    else if (what === "start" || what === "again") {
      const minutes = what === "again" && run ? Math.round((run.end - run.start) / 60000) || dur : dur;
      run = { id: `l${now}`, start: now, end: now + minutes * 60000 };
      events = [];
      writeJson(RUN_KEY, run);
      poll();
    } else if (what === "stop") finish(true);
    else if (what === "plus" && run && !run.done) { run = { ...run, end: run.end + 60000 }; writeJson(RUN_KEY, run); }
    else if (what === "reset") { run = null; events = []; writeJson(RUN_KEY, null); }
    else if (what === "copy" && run?.result) {
      const t = run.result, mins = Math.round((run.end - run.start) / 60000);
      const text = `Butin ${mins} min (${hhmm(run.start)} → ${hhmm(run.end)}) : ${t.kills} monstres, +${fmt(t.kinah)} kinah, +${fmt(t.abyss)} Points Abyssaux${t.items.length ? `, ${t.items.reduce((s, i) => s + i.n, 0)} objet(s)` : ""}${t.top ? `. Top : ${t.top.name} (${t.top.kills} tués, ${fmt(t.top.kinah)} kinah)` : ""}.`;
      navigator.clipboard?.writeText(text).catch(() => {});
    }
  }

  const ring = (left, total, txt) => {
    const c = 2 * Math.PI * 34, frac = total > 0 ? Math.max(0, Math.min(1, left / total)) : 1;
    return `<div class="a2dLootRing"><svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="34" class="bg"/>${total > 0 ? `<circle cx="40" cy="40" r="34" class="fg" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - frac)).toFixed(1)}"/>` : ""}</svg><b>${txt}</b></div>`;
  };
  const tiles = (t, ms) => {
    const perMin = ms > 0 ? t.kills / (ms / 60000) : 0;
    const per = (v) => (t.kills ? `${fmt(v / t.kills)} / monstre` : "–");
    return `<div class="a2dLootTiles"><div class="mob"><span>Monstres</span><b>${t.kills}</b><i>${perMin.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} / min</i></div>
      <div class="kin"><span>Kinah</span><b>+${fmt(t.kinah)}</b><i>${per(t.kinah)}</i></div>
      <div class="ap"><span>Pts Abyss</span><b>+${fmt(t.abyss)}</b><i>${per(t.abyss)}</i></div></div>`;
  };
  const itemList = (t) => `<div class="a2dLootH">Objets ramassés · ${t.items.reduce((s, i) => s + i.n, 0)}</div>${t.items.length
    ? [...t.items].sort((a, b) => b.n - a.n).map((i) => { const it = nameOf(i.id); return `<div class="a2dLootItem"><span class="a2dLootIco">${it?.icon && /^data:image\//.test(it.icon) ? `<img src="${esc(it.icon)}" alt="">` : ""}</span><span class="a2dLootName" title="n° ${esc(i.id)}">${esc(it?.name || `Objet n° ${i.id}`)}</span><b>×${fmt(i.n)}</b></div>`; }).join("")
    : `<div class="a2dLootNote">Aucun pour l'instant.</div>`}`;

  // ---------- Butin des instances (sans timer, 2.1.46) ----------
  const MODE_KEY = "a2d.lootMode";
  let mode = readJson(MODE_KEY, "timer") === "runs" ? "runs" : "timer";
  let insts = null, instAt = 0, instBusy = false;
  async function pollRuns() {
    if (instBusy || Date.now() - instAt < 3000) return;
    instBusy = true;
    try { insts = await invoke("a2d_instance_runs"); instAt = Date.now(); window.A2dEvents?.refresh?.(); } catch {} finally { instBusy = false; }
  }
  const durTxt = (ms) => { const m = Math.max(1, Math.round(ms / 60000)); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m} min`; };
  const itemLine = (i) => { const it = nameOf(i.id) || (i.name ? { name: i.name } : null); return `<div class="a2dLootItem"><span class="a2dLootIco">${it?.icon && /^data:image\//.test(it.icon) ? `<img src="${esc(it.icon)}" alt="">` : ""}</span><span class="a2dLootName" title="n° ${esc(i.id)}">${esc(it?.name || `Objet n° ${i.id}`)}</span><b>${i.winner ? esc(i.winner) : `×${fmt(i.n)}`}</b></div>`; };
  function runCard(r, live) {
    const items = [...(r.items || [])].sort((a, b) => b.n - a.n);
    const dice = r.dice || [];
    return `<div class="a2dLootRun${live ? " isLive" : ""}">
      <div class="a2dLootRunH"><b>${esc(r.dungeon)}</b><span>${live ? "en cours · " : ""}${hhmm(r.start)}${r.end ? ` → ${hhmm(r.end)}` : ""} · ${durTxt((r.end || Date.now()) - r.start)}</span></div>
      ${r.bagKnown === false ? `<div class="a2dLootWarn">Sac pas lu à l'entrée : le kinah et les objets que tu avais déjà (empilés) n'ont pas pu être comptés ici.</div>` : ""}
      ${r.bosses?.length ? `<div class="a2dLootNote">Boss : <b>${r.bosses.map(esc).join(", ")}</b></div>` : ""}
      <div class="a2dLootTiles"><div class="mob"><span>Monstres</span><b>${r.kills}</b></div><div class="kin"><span>Kinah</span><b>+${fmt(r.kinah)}</b></div><div><span>Objets</span><b>${items.reduce((s, i) => s + i.n, 0)}</b></div></div>
      ${items.length ? `<div class="a2dLootH">Tes objets</div>${items.slice(0, live ? 20 : 6).map(itemLine).join("")}${!live && items.length > 6 ? `<div class="a2dLootNote">+ ${items.length - 6} autres</div>` : ""}` : ""}
      ${dice.length ? `<div class="a2dLootH">Aux dés dans le groupe · ${dice.length}</div>${dice.slice(0, live ? 20 : 5).map((d) => itemLine({ id: d.id, name: d.name, winner: d.me ? "toi" : d.winner })).join("")}` : ""}
    </div>`;
  }
  function renderRuns() {
    pollRuns();
    if (!insts) return `<div class="a2dLootNote">Chargement…</div>`;
    const list = insts.runs || [];
    const warn = insts.bagSeen === false
      ? `<div class="a2dLootWarn"><b>Ton sac n'est pas encore lu.</b> Le meter calcule ton kinah et tes objets empilés à partir du contenu du sac, que le jeu n'envoie qu'à l'entrée du personnage. Repasse par la <b>sélection de personnage</b> (ou lance le meter avant de te connecter), puis entre dans le donjon.</div>`
      : "";
    return `${warn}${insts.current ? runCard(insts.current, true) : `<div class="a2dLootNote">Entre dans un donjon ou un raid : le meter note tout seul ton butin (kinah, objets des monstres) et les objets distribués aux dés, jusqu'à ta sortie. Rien à lancer.</div>`}
      ${list.length ? `<div class="a2dLootH">Dernières instances</div>${list.slice(0, 10).map((r) => runCard(r, false)).join("")}` : ""}`;
  }
  const modeBar = () => `<div class="a2dLootDur a2dLootMode"><button type="button" data-loot="mode" data-loot-mode="timer" class="${mode === "timer" ? "isOn" : ""}">⏱ Timer</button><button type="button" data-loot="mode" data-loot-mode="runs" class="${mode === "runs" ? "isOn" : ""}">🏰 Instances</button></div>`;

  function render() {
    if (mode === "runs") return `<li class="a2dLoot">${modeBar()}${renderRuns()}</li>`;
    return renderTimer().replace(/^(\s*<li class="a2dLoot[^"]*">)/, `$1${modeBar()}`);
  }

  function renderTimer() {
    const now = Date.now();
    if (!run) {
      const hist = readJson(HIST_KEY, []);
      return `<li class="a2dLoot">
        <div class="a2dLootDur">${DURATIONS.map((d) => `<button type="button" data-loot="dur" data-loot-dur="${d}" class="${d === dur ? "isOn" : ""}">${d} min</button>`).join("")}</div>
        <div class="a2dLootClock">${ring(0, 0, clock(dur * 60000))}<div class="a2dLootBtns"><button type="button" class="a2dLootGo" data-loot="start">▶ Démarrer</button>
          <div class="a2dLootNote">Compte à rebours, le bilan s'affiche à la fin. Seul le <b>butin des monstres tués</b> compte : ni quêtes, ni ventes, ni échanges.</div></div></div>
        ${hist.length ? `<div class="a2dLootH">Dernières sessions</div><table class="a2dLootHist"><tr><th>Quand</th><th>Durée</th><th>Monstres</th><th>Kinah</th><th>Pts Abyss</th></tr>${hist.slice(0, 6).map((h) => `<tr><td>${esc(new Date(h.start).toDateString() === new Date().toDateString() ? hhmm(h.start) : new Date(h.start).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }) + " " + hhmm(h.start))}</td><td>${Math.round((h.end - h.start) / 60000)} min</td><td class="mob">${h.kills}</td><td class="kin">+${fmt(h.kinah)}</td><td class="ap">+${fmt(h.abyss)}</td></tr>`).join("")}</table>` : ""}
      </li>`;
    }
    if (!run.done) {
      const t = tally(events, run.start, now);
      return `<li class="a2dLoot isRunning">
        <div class="a2dLootClock">${ring(run.end - now, run.end - run.start, clock(run.end - now))}<div class="a2dLootBtns"><button type="button" class="a2dLootStop" data-loot="stop">■ Arrêter</button><button type="button" data-loot="plus">+1 min</button></div></div>
        ${bagSeen === false ? `<div class="a2dLootWarn">Sac pas encore lu : le kinah gagné peut rester à 0. Repasse par la sélection de personnage pour que le meter lise ton sac.</div>` : ""}
        ${tiles(t, now - run.start)}${itemList(t)}
      </li>`;
    }
    const t = run.result, ms = run.end - run.start;
    return `<li class="a2dLoot isDone">
      <div class="a2dLootDone"><b>${Math.round(ms / 60000)} min ${run.stopped ? "(arrêté)" : "terminées"}</b> · ${hhmm(run.start)} → ${hhmm(run.end)}</div>
      ${tiles(t, ms)}
      ${t.top ? `<div class="a2dLootNote">Top monstre : <b>${esc(t.top.name)}</b> · ${t.top.kills} tué${t.top.kills > 1 ? "s" : ""} · ${fmt(t.top.kinah)} kinah</div>` : ""}
      ${itemList(t)}
      <div class="a2dLootDur"><button type="button" class="isOn" data-loot="again">↻ Relancer ${Math.round(ms / 60000)} min</button><button type="button" data-loot="copy">Copier le résumé</button><button type="button" data-loot="reset">Nouveau</button></div>
    </li>`;
  }

  // Une autre fenêtre (meter ou onglet détaché) lance, arrête ou relance.
  window.addEventListener("storage", (e) => {
    if (e.key === RUN_KEY) { run = readJson(RUN_KEY, null); if (run && !run.done) poll(); else if (run && !readJson(HIST_KEY, []).some((h) => h.id === run.id)) { record(run); upload(run); } }
    else if (e.key === DUR_KEY) dur = Number(readJson(DUR_KEY, 5)) || 5;
  });
  setInterval(poll, 1000);
  if (run && !run.done) poll();

  window.A2dLoot = { render, action, tally, running: () => !!(run && !run.done) };
})();
