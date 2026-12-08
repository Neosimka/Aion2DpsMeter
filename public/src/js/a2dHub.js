// Aion2DpsMeter : fenêtre principale (a2d-hub.html, a2d_hub.rs).
// Pages : Accueil, Combats, Checklist, Minuteurs, Familiers, Légion, Réglages.
// Rien de nouveau n'est lu dans le jeu : le personnage et ses compteurs
// (a2d_character), les combats gardés (get_fight_history), les familiers
// (a2d_radar_state), les horaires (a2dEventsData.js) et les boss de terrain
// (a2d_boss_timers), comme les onglets du meter.
(() => {
  const invoke = (cmd, args) => window.__TAURI__?.core?.invoke?.(cmd, args) ?? Promise.reject(new Error("hors Tauri"));
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => Math.round(Number(n) || 0).toLocaleString("fr-FR");
  const short = (n) => { n = Number(n) || 0; return n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(".", ",")}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1).replace(".", ",")}k` : fmt(n); };
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  };
  const readJson = (k, d) => { try { return JSON.parse(store.get(k) || "") ?? d; } catch { return d; } };
  const SITE = "https://aion2-la-chevrerie.netlify.app/";

  // ---------- temps ----------
  const DAY = 86_400_000;
  function lastDaily(now) {
    const d = new Date(now);
    let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 7);
    if (t > now) t -= DAY;
    return t;
  }
  function lastWeekly(now) { let t = lastDaily(now); while (new Date(t).getUTCDay() !== 3) t -= DAY; return t; }
  const nextDaily = (now) => lastDaily(now) + DAY;
  const nextWeekly = (now) => lastWeekly(now) + 7 * DAY;
  function left(ms) {
    const m = Math.max(0, Math.round(ms / 60000));
    const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
    return d ? `${d} j ${h} h` : h ? `${h} h ${String(mm).padStart(2, "0")} min` : `${mm} min`;
  }
  const span = (ms) => {
    const s = Math.max(0, Math.round(ms / 1000));
    if (s >= 86_400) return `${Math.floor(s / 86_400)} j ${Math.floor((s % 86_400) / 3600)} h`;
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return h ? `${h} h ${String(m).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
  };
  const hhmm = (t) => new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const when = (t, now = Date.now()) => {
    const d = new Date(t);
    const same = new Date(now).toDateString() === d.toDateString();
    const tomorrow = new Date(now + DAY).toDateString() === d.toDateString();
    return same ? `aujourd'hui ${hhmm(t)}` : tomorrow ? `demain ${hhmm(t)}` : d.toLocaleString("fr-FR", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  };
  const dur = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

  // ---------- données ----------
  const state = { char: null, charAt: 0, fights: null, pets: null, feed: null, version: "", page: "accueil", sel: null, filter: "donjons", q: "", agenda: "all", setTab: "general" };

  async function readChar() {
    try {
      state.char = await invoke("a2d_character"); state.charAt = Date.now();
      const id = Number(state.char?.serverId);
      if (id >= 1000) store.set("a2d.lastServer", String(id));
    } catch {}
  }
  async function readFights() { try { state.fights = await invoke("get_fight_history"); } catch { state.fights = state.fights || []; } }
  async function readPets() { try { const s = await invoke("a2d_radar_state"); state.pets = s?.pets || null; } catch {} }
  async function readFeed() {
    const server = serverId();
    if (!server) return;
    try { const d = await invoke("a2d_boss_timers", { server }); state.feed = { server, bosses: d?.bosses || {}, at: Date.now() }; } catch { state.feed = state.feed || { server, bosses: {}, error: true }; }
  }

  // ---------- serveur, faction, fuseau (comme a2dEvents.js) ----------
  const DATA = window.A2D_EVENTS_DATA || { events: [], fieldBosses: {}, text: {} };
  const text = (k) => DATA.text?.[k]?.fr ?? DATA.text?.[k]?.en ?? "";
  const REGIONS = { 1: "America/New_York", 2: "America/Los_Angeles", 3: "Europe/Berlin", 4: "America/Sao_Paulo", 5: "Asia/Seoul" };
  const serverId = () => Number(state.char?.serverId) || Number(store.get("a2d.lastServer")) || 0;
  const region = () => (serverId() >= 1000 ? Number(String(serverId())[1]) : 3);
  const side = () => { const s = serverId(); return s >= 1000 ? (String(s)[0] === "1" ? "elyos" : String(s)[0] === "2" ? "asmodian" : null) : null; };
  const tz = () => REGIONS[region()] || "Europe/Berlin";

  function upcoming(now, keep = () => true) {
    const nextOf = window.A2dEvents?.nextOf;
    if (!nextOf) return [];
    const s = side();
    const seen = new Set();
    return DATA.events
      .filter((ev) => keep(ev) && (!ev.side || !s || ev.side === s))
      .map((ev) => ({ ev, next: nextOf(ev, tz(), now) }))
      .filter((x) => x.next)
      .sort((a, b) => a.next.start - b.next.start)
      .filter(({ ev }) => { const k = ev.id.replace(/-(elyos|asmodian)$/, ""); if (seen.has(k)) return false; seen.add(k); return true; });
  }
  const evIcon = (ev) => ({ boss: "☠" }[ev.kind] || (/rift|faille/i.test(ev.id) ? "◎" : /invasion/i.test(ev.id) ? "⚡" : /festival/i.test(ev.id) ? "☆" : /siege|artifact/i.test(ev.id) ? "⛫" : "◷"));

  // ---------- compteurs du personnage ----------
  // [id, icône, nom, plafond, portée] : entrées restantes [disponibles, bonus].
  const STOCK = [
    [4, "☠", "Cauchemar", 14, "perso"],
    [1, "🗝", "Clés du Festival des Shugo", 21, "serveur"],
    [8, "🗝", "Clés d'invasion dimensionnelle", 7, "serveur"],
    [101, "◈", "Brèche inconnue", 14, "serveur"],
    [80000001, "✦", "Épreuve d'Éveil", 3, "perso"],
  ];
  const MANUAL = {
    daily: [],
    weekly: [["arena-solo", "⚔", "Arène de solitude"], ["arena-coop", "⚔", "Arène de coopération"], ["battlefield", "⚑", "Champ de bataille"], ["ludra", "☠", "Raid Ludra"]],
  };
  const CHECK_KEY = "a2d.tasks.checks"; // partagé avec l'onglet Tâches du meter
  const checks = () => readJson(CHECK_KEY, {}) || {};
  const isChecked = (id, scope, now) => { const at = checks()[id]; return !!at && at >= (scope === "daily" ? lastDaily(now) : lastWeekly(now)); };
  function toggleCheck(id) {
    const c = checks();
    const scope = MANUAL.daily.some(([i]) => i === id) ? "daily" : "weekly";
    if (isChecked(id, scope, Date.now())) delete c[id]; else c[id] = Date.now();
    store.set(CHECK_KEY, JSON.stringify(c));
  }
  const cnt = (id) => state.char?.contentCounts?.[id] || null;

  // Ce qui est au plafond (la prochaine recharge serait perdue) et ce qui reste à faire.
  function agenda(now) {
    const c = state.char || {};
    const lost = [], todo = [];
    const od = c.odyleEnergy;
    if (od && od.basic >= 800) lost.push({ ic: "⚡", name: "Énergie d'Od", scope: "perso", per: "quotidien", val: `${fmt(od.basic)} / 840`, why: "presque pleine", pct: od.basic / 840 });
    for (const [id, ic, name, cap, scope] of STOCK) {
      const v = cnt(id);
      if (v && v[0] >= cap) lost.push({ ic, name, scope, per: "hebdomadaire", val: `${fmt(v[0])}${v[1] ? ` (+${fmt(v[1])})` : ""} / ${cap}`, why: "au plafond", pct: 1 });
    }
    const passages = Object.entries(c.contentTimes || {}).filter(([id]) => +id >= 10000001 && +id <= 10000003);
    for (const [, [ms]] of passages) if (ms > 0 && ms < 2 * 3600_000) lost.push({ ic: "◌", name: "Corridor d'Abysse", scope: "perso", per: "quotidien", val: `${left(ms)} restantes`, why: "à utiliser", pct: 1 });
    const duty = cnt(0);
    if (!duty || duty[1] < 5) todo.push({ ic: "★", name: "Missions de vocation", scope: "serveur", per: "quotidien", val: duty ? `${fmt(duty[1])} / 5` : "pas encore lu", pct: duty ? duty[1] / 5 : 0 });
    if (c.kinahToday == null || c.kinahToday < 1e6) todo.push({ ic: "◉", name: "Plafond de Kinah", scope: "perso", per: "quotidien", val: c.kinahToday == null ? "pas encore lu" : `${short(c.kinahToday)} / 1M`, pct: (c.kinahToday || 0) / 1e6 });
    const ap = c.abyssPoints;
    if (!ap || ap[0] < ap[1]) todo.push({ ic: "◆", name: "Points d'Abysse", scope: "perso", per: "hebdomadaire", val: ap ? `${short(ap[0])} / ${short(ap[1])}` : "pas encore lu", pct: ap && ap[1] ? ap[0] / ap[1] : 0 });
    for (const [id, ic, name] of MANUAL.weekly) if (!isChecked(id, "weekly", now)) todo.push({ ic, name, scope: "perso", per: "hebdomadaire", val: "à cocher", pct: 0 });
    return { lost, todo };
  }

  // ---------- familiers ----------
  const PETS = window.A2D_PETS_DATA || { pets: {}, needed: [5, 25, 75] };
  const NEEDED = PETS.needed || [5, 25, 75];
  const GENUS = [["cogni", "Intellia", "#59c2e8"], ["fera", "Bestia", "#ef6b5b"], ["natura", "Natura", "#5fd08a"], ["varian", "Varius", "#e8c46a"]];
  const petLevel = (id) => Number(state.pets?.levels?.[id] ?? 0);
  const petPoints = (id) => Number(state.pets?.points?.[id] ?? 0);
  const petsKnown = () => !!state.pets && Object.keys(state.pets.levels || {}).length > 0;
  function petStats() {
    const ids = Object.keys(PETS.pets);
    const owned = ids.filter((id) => petLevel(id) >= 1);
    const near = ids
      .filter((id) => petLevel(id) < 3)
      .map((id) => ({ id, l: petLevel(id), pts: petPoints(id), need: NEEDED[Math.min(petLevel(id), 2)] }))
      .map((p) => ({ ...p, miss: Math.max(0, p.need - p.pts) }))
      .filter((p) => p.pts > 0 || p.l > 0)
      .sort((a, b) => a.miss - b.miss || b.pts - a.pts);
    return { total: ids.length, owned: owned.length, max: owned.filter((id) => petLevel(id) >= 3).length, near };
  }
  const petName = (id) => PETS.pets[id]?.name || `Familier ${id}`;
  const petIco = (id) => `<img src="/src/assets/pets/${esc(id)}.webp" alt="" loading="lazy">`;

  // ---------- rendu commun ----------
  const tile = (x, cls) => `<div class="tile ${cls}">
      <div class="top"><span class="name"><span class="ic">${x.ic}</span><span>${esc(x.name)}<br><span class="pill ${x.per === "quotidien" ? "teal" : "violet"}">${x.per}</span></span></span>
      ${cls === "red" ? `<span class="big">${esc(x.why)}<small>avant la prochaine recharge</small></span>` : ""}</div>
      <div><span class="chip"><span class="pill ${x.scope === "serveur" ? "gold" : "blue"}">${x.scope}</span><span class="val">${esc(x.val)}</span></span></div>
      ${x.pct ? `<div class="bar ${cls === "red" ? "red" : "teal"}"><i style="width:${Math.min(100, x.pct * 100).toFixed(0)}%"></i></div>` : ""}
    </div>`;
  const page = (ico, title, sub, body) => `<div class="pageHead"><span class="ico">${ico}</span><div><h1>${title}</h1><p>${sub}</p></div></div>${body}`;
  const noChar = `<div class="card"><div class="empty"><b>Pas encore de personnage</b>Lance AION 2 et connecte-toi : le jeu envoie tes compteurs à la connexion.</div></div>`;

  function eventsCard(now, n = 5) {
    const list = upcoming(now).slice(0, n);
    const rows = list.map(({ ev, next }) => {
      const live = next.start <= now;
      return `<div class="row ${live ? "live" : next.start - now < 15 * 60000 ? "soon" : ""}"><span class="ic">${evIcon(ev)}</span><span class="who"><b>${esc(text(ev.name) || ev.id)}</b></span><span class="end">${live ? `en cours · ${span(next.end - now)}` : span(next.start - now)}</span></div>`;
    }).join("");
    return `<div class="card"><h3>Prochains événements <a data-go="minuteurs">Minuteurs</a></h3><div class="rows">${rows || `<div class="row note">Horaires indisponibles.</div>`}</div></div>`;
  }
  function resetsCard(now) {
    const d = nextDaily(now), w = nextWeekly(now);
    return `<div class="resets"><div class="card reset"><span class="lbl">Réinit. quotidienne</span><b>${left(d - now)}</b><small>${when(d, now)}</small></div><div class="card reset"><span class="lbl">Réinit. hebdomadaire</span><b>${left(w - now)}</b><small>${when(w, now)}</small></div></div>`;
  }

  // ---------- Accueil ----------
  function pageAccueil(now) {
    const c = state.char;
    const { lost, todo } = agenda(now);
    const keep = (x) => state.agenda === "all" || (state.agenda === "daily" ? x.per === "quotidien" : x.per === "hebdomadaire");
    const L = lost.filter(keep), T = todo.filter(keep);
    const hero = `<div class="card hero"><span class="lbl">La Chevrerie · Aion2DpsMeter</span>
      <h2>Bonjour${c?.name ? `, <span>${esc(c.name)}</span>` : ""}</h2>
      <div class="note">${c?.name ? `${lost.length} chose${lost.length > 1 ? "s" : ""} sur le point d'être perdue${lost.length > 1 ? "s" : ""} · ${todo.length} restant à faire` : "Lance le jeu et connecte-toi : le meter lira ton personnage."}</div>
      ${c?.name ? `<div class="chips">${c.class ? `<span class="chip">${esc(c.class)}</span>` : ""}${c.level ? `<span class="chip">niveau <b>${c.level}</b></span>` : ""}${c.combatPower ? `<span class="chip">Puissance <b>${fmt(c.combatPower)}</b></span>` : ""}${c.gearScore ? `<span class="chip">GS <b>${fmt(c.gearScore)}</b></span>` : ""}</div>` : ""}</div>`;
    const seg = `<div class="seg">${[["all", "Tout"], ["daily", "Quotidien"], ["weekly", "Hebdomadaire"]].map(([k, n]) => `<button type="button" data-agenda="${k}" class="${state.agenda === k ? "isOn" : ""}">${n}</button>`).join("")}</div>`;
    const agendaHtml = !c?.name ? noChar : `
      <div class="secHead"><h2>À ne pas manquer</h2>${lost.length ? `<span class="pill red">${lost.length} au plafond</span>` : ""}<span class="pill gold">${todo.length} à faire</span></div>
      ${seg}
      ${L.length ? `<div class="subHead red">Bientôt perdu<small>utilise-les avant leur prochaine recharge</small></div><div class="tiles">${L.map((x) => tile(x, "red")).join("")}</div>` : ""}
      ${T.length ? `<div class="subHead gold">Reste à faire<small>avant chaque réinitialisation</small></div><div class="tiles">${T.map((x) => tile(x, x.per === "quotidien" ? "teal" : "violet")).join("")}</div>` : ""}
      ${!L.length && !T.length ? `<div class="card"><div class="empty"><b>Tout est fait</b>Rien à faire ici avant la prochaine réinitialisation.</div></div>` : ""}`;
    const f = (state.fights || [])[0];
    const last = `<div class="card"><h3>Dernier combat <a data-go="combats">Combats</a></h3><div class="body">${f
      ? `<b>${esc(f.bossName || "Combat")}</b><div class="note">${when(f.startTimeMs, now)} · ${dur(f.durationMs)} · ${short(f.myDamage || f.totalDamage)} de dégâts${f.myDamage ? " (toi)" : ""}</div>
         <div class="tags">${f.outcome === "kill" ? `<span class="tag">tué</span>` : f.outcome === "wipe" ? `<span class="tag" style="background:var(--redBg);color:var(--red)">wipe</span>` : ""}${f.finalBoss ? `<span class="tag">boss final</span>` : ""}${(f.memberJobs || f.jobs || []).slice(0, 6).map((j) => `<span class="tag" style="background:rgba(255,255,255,.05);color:var(--sub)">${esc(j)}</span>`).join("")}</div>`
      : `<span class="note">Aucun combat gardé pour l'instant.</span>`}</div></div>`;
    const ps = petStats();
    const pets = `<div class="card"><h3>Collection de familiers <a data-go="familiers">Familiers</a></h3><div class="body">${petsKnown()
      ? `<div><b style="font-size:24px">${ps.owned}</b> <span class="note">sur ${ps.total} obtenus</span></div><div class="bar" style="margin:6px 0 10px"><i style="width:${((ps.owned / ps.total) * 100).toFixed(1)}%"></i></div>
         <div class="lbl" style="margin-bottom:4px">Les plus proches du niveau suivant</div>
         ${ps.near.slice(0, 3).map((p) => `<div style="display:flex;justify-content:space-between;padding:2px 0"><span>${esc(petName(p.id))}</span><b style="color:var(--gold)">${p.miss} âme${p.miss > 1 ? "s" : ""}</b></div>`).join("")}`
      : `<span class="note">Connecte-toi avec le meter ouvert : il lira ta collection.</span>`}</div></div>`;
    return `<div class="grid2"><div class="col">${hero}<div>${agendaHtml}</div></div><div class="col">${resetsCard(now)}${eventsCard(now)}${last}${pets}</div></div>`;
  }

  // ---------- Checklist ----------
  function pageChecklist(now) {
    const c = state.char;
    if (!c?.name) return page("☑", "Checklist", "Ta routine quotidienne et hebdomadaire, cochée pendant que tu joues.", noChar);
    const od = c.odyleEnergy;
    const head = `<div class="card" style="padding:12px 14px;margin-bottom:14px;display:flex;justify-content:space-between;align-items:center"><div><b style="font-size:16px">${esc(c.name)}</b><div class="note">${esc(c.class || "")}${c.level ? ` · niveau ${c.level}` : ""}</div></div><span class="note" style="color:var(--teal)">● En jeu</span></div>`;
    const odCard = `<div class="card"><h3>⚡ Énergie d'Od <small>+15 toutes les 3 heures, plafond 840</small></h3><div class="body">${od
      ? `<div class="odNum">${fmt(od.basic)} <small>/ 840</small></div><div class="bar" style="margin:6px 0"><i style="width:${Math.min(100, (od.basic / 840) * 100).toFixed(1)}%"></i></div>
         <div class="kv"><span>Rechargée</span><b>${fmt(od.charged)} / 2 000</b><span>Plein dans</span><b>${od.basic >= 840 ? "déjà plein" : left(Math.ceil((840 - od.basic) / 15) * 3 * 3600_000)}</b></div>`
      : `<span class="note">Pas encore lue : elle arrive à la connexion.</span>`}</div></div>`;
    const ap = c.abyssPoints;
    const limits = `<div class="card"><h3>Limites de gain <small>comme le jeu les compte</small></h3><div class="body">
      <div class="limit"><div class="t"><span>Kinah obtenus aujourd'hui</span><b>${c.kinahToday == null ? "—" : fmt(c.kinahToday)} <small>/ 1 000 000</small></b></div><div class="bar"><i style="width:${Math.min(100, ((c.kinahToday || 0) / 1e6) * 100).toFixed(1)}%"></i></div><div class="note">Limite quotidienne · réinit. ${when(nextDaily(now), now)}</div></div>
      <div class="limit"><div class="t"><span>Points d'Abysse cette semaine</span><b>${ap ? fmt(ap[0]) : "—"} <small>/ ${ap ? fmt(ap[1]) : "?"}</small></b></div><div class="bar"><i style="width:${ap && ap[1] ? Math.min(100, (ap[0] / ap[1]) * 100).toFixed(1) : 0}%"></i></div><div class="note">Limite hebdomadaire · réinit. ${when(nextWeekly(now), now)}</div></div>
    </div></div>`;
    const stock = `<div class="card" style="margin-top:14px"><h3>Stock <small>dépense-les avant qu'ils atteignent leur plafond</small></h3><div class="body"><div class="stock">${STOCK.map(([id, ic, name, cap, scope]) => {
      const v = cnt(id);
      return `<div class="tile${v && v[0] >= cap ? " red" : ""}"><div class="name"><span class="ic">${ic}</span><span class="pill ${scope === "serveur" ? "gold" : "blue"}">${scope}</span> ${esc(name)}</div>
        <div class="num">${v ? fmt(v[0]) : "—"}${v?.[1] ? ` <span class="plus">(+${fmt(v[1])})</span>` : ""} <small>/ ${cap}</small></div><div class="bar"><i style="width:${v ? Math.min(100, (v[0] / cap) * 100).toFixed(0) : 0}%"></i></div></div>`;
    }).join("")}</div></div></div>`;
    const duty = cnt(0);
    const passages = Object.entries(c.contentTimes || {}).filter(([id]) => +id >= 10000001 && +id <= 10000003);
    const bought = c.shopLimits?.["100134"];
    const craftS = c.crafts?.["32070001"], craftC = c.crafts?.["32070002"];
    const line = (ic, name, sub, val, { done = false, check = null } = {}) => `<div class="row${done ? " done" : ""}">${check ? `<input type="checkbox" data-check="${check}"${done ? " checked" : ""}>` : `<input type="checkbox" disabled${done ? " checked" : ""}>`}<span class="ic">${ic}</span><span class="who"><b>${esc(name)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</span><span class="end">${val}</span></div>`;
    const daily = [
      line("★", "Missions de vocation", "5 par jour, lues à chaque réussite", duty ? `${fmt(duty[1])} / 5` : "<small>pas encore lu</small>", { done: duty && duty[1] >= 5 }),
      line("◉", "Atteindre le plafond de Kinah", "limite de gain quotidienne 1 000 000", c.kinahToday == null ? "<small>pas encore lu</small>" : `${short(c.kinahToday)} / 1M`, { done: c.kinahToday >= 1e6 }),
      line("◌", "Corridors d'Abysse", "temps restant de chaque passage ouvert", passages.length ? passages.map(([, [ms]]) => left(ms)).join(" · ") : "<small>aucun ouvert</small>"),
    ].join("");
    const weekly = [
      line("◆", "Points d'Abysse", "limite hebdomadaire", ap ? `${short(ap[0])} / ${short(ap[1])}` : "<small>pas encore lu</small>", { done: ap && ap[0] >= ap[1] }),
      line("⚡", "Énergie d'Od achetée", "lue à l'ouverture de la boutique", bought ? `${fmt(bought[0])}` : "<small>ouvre la boutique</small>"),
      line("⚗", "Énergie d'Od transmutée", "lue à l'ouverture de l'artisanat", craftS != null || craftC != null ? `${fmt(craftS || 0)} serveur · ${fmt(craftC || 0)} perso` : "<small>ouvre l'artisanat</small>"),
      ...MANUAL.weekly.map(([id, ic, name]) => { const done = isChecked(id, "weekly", now); return line(ic, name, "le jeu ne l'envoie pas : coche-le", done ? "fait" : "à cocher", { done, check: id }); }),
    ].join("");
    const lists = `<div class="card" style="margin-top:14px"><div class="cols3">
      <div><div class="h"><b>Quotidien</b><span>réinit. dans ${left(nextDaily(now) - now)}</span></div><small>réinit. ${when(nextDaily(now), now)}</small><div class="rows">${daily}</div></div>
      <div><div class="h"><b>Hebdomadaire</b><span>réinit. dans ${left(nextWeekly(now) - now)}</span></div><small>réinit. ${when(nextWeekly(now), now)}</small><div class="rows">${weekly}</div></div>
      <div><div class="h"><b>Objectifs</b><span></span></div><small>sans réinitialisation</small><div class="rows"><div class="row note">Bientôt : tes propres tâches.</div></div></div>
    </div></div>`;
    return page("☑", "Checklist", "Ta routine quotidienne et hebdomadaire, cochée pendant que tu joues.", `${head}<div class="od">${odCard}${limits}</div>${stock}${lists}`);
  }

  // ---------- Minuteurs ----------
  function pageMinuteurs(now) {
    const all = upcoming(now);
    const live = all.find((x) => x.next.start <= now);
    const nextEv = all.find((x) => x.next.start > now);
    const fb = fieldBosses(now);
    const up = fb.filter((b) => b.group === "up");
    const nb = fb.find((b) => b.group === "upcoming");
    const strip = `<div class="strip">
      <div class="card${live ? " live" : ""}"><span class="lbl">En cours</span><b>${live ? `${esc(text(live.ev.name))}<em>${span(live.next.end - now)}</em>` : "Rien"}</b></div>
      <div class="card"><span class="lbl">Prochain événement</span><b>${nextEv ? `${esc(text(nextEv.ev.name))}<em>${span(nextEv.next.start - now)}</em>` : "—"}</b></div>
      <div class="card${up.length ? " live" : ""}"><span class="lbl">Boss de terrain présents</span><b>${up.length ? `${up.length} · ${esc(up[0].name)}` : "Aucun"}</b></div>
      <div class="card"><span class="lbl">Prochain boss</span><b>${nb ? `${esc(nb.name)}<em>${span(nb.next - now)}</em>` : "Aucun connu"}</b></div>
      <div class="card"><span class="lbl">Réinit. quotidienne</span><b>${left(nextDaily(now) - now)}</b></div>
    </div>`;
    // Frise des 24 prochaines heures
    const H = 24 * 3600_000;
    const pos = (t) => `${Math.max(0, Math.min(100, ((t - now) / H) * 100)).toFixed(2)}%`;
    const nextOf = window.A2dEvents?.nextOf;
    const lines = all.slice(0, 10).map(({ ev }) => {
      const bars = [];
      let t = now - 3 * 3600_000;
      for (let i = 0; i < 40 && nextOf; i++) {
        const n = nextOf(ev, tz(), t);
        if (!n || n.start > now + H) break;
        const end = Math.max(n.end, n.start + 60000);
        if (end > now) bars.push(`<i class="${n.start <= now ? "now" : ""}" style="left:${pos(Math.max(n.start, now))};width:calc(${pos(end)} - ${pos(Math.max(n.start, now))})"></i>`);
        t = end + 1000;
      }
      return `<div class="tlRow"><span>${evIcon(ev)} ${esc(text(ev.name) || ev.id)}</span><div class="tlTrack">${bars.join("")}<span class="tlReset" style="left:${pos(nextDaily(now))}"></span></div></div>`;
    }).join("");
    const ticks = [0, 6, 12, 18, 24].map((h) => `<span style="left:${(h / 24) * 100}%">${h ? hhmm(now + h * 3600_000) : "maintenant"}</span>`).join("");
    const timeline = `<div class="card"><h3>Prochaines 24 heures <small>ton heure</small></h3><div class="tl"><div class="tlHead"><span></span><div>${ticks}</div></div>${lines}<div class="note" style="margin-top:8px">▮ en cours · ▮ à venir · ┆ réinitialisation quotidienne</div></div></div>`;
    const evList = `<div class="card"><h3>Événements <small>en cours d'abord</small></h3><div class="rows">${all.map(({ ev, next }) => {
      const l = next.start <= now;
      const where = (ev.where || []).map(text).filter(Boolean).join(", ");
      return `<div class="row ${l ? "live" : next.start - now < 15 * 60000 ? "soon" : ""}"><span class="ic">${evIcon(ev)}</span><span class="who"><b>${esc(text(ev.name) || ev.id)}</b><small>${esc(where)}</small></span><span class="end">${l ? `en direct · ${span(next.end - now)}` : span(next.start - now)}<small>${when(next.start, now)}</small></span></div>`;
    }).join("")}</div></div>`;
    const heads = { up: "Présents maintenant", window: "Réapparition imminente", upcoming: "Reviennent" };
    let bossHtml = "", last = "";
    for (const b of fb) {
      if (b.group === "unknown") continue;
      if (b.group !== last) { last = b.group; bossHtml += `<div class="subHead ${b.group === "up" ? "" : "gold"}" style="padding:0 14px;${b.group === "up" ? "color:var(--teal)" : ""}">${heads[b.group]}</div>`; }
      const endTxt = b.group === "up" ? (b.hp != null ? `${Math.round(b.hp)} % PV` : "en vie") : b.group === "window" ? "prévu maintenant" : span(b.next - now);
      bossHtml += `<div class="row ${b.group === "up" ? "live" : b.group === "window" ? "soon" : ""}"><span class="ic">☠</span><span class="who"><b>${esc(b.name)}</b><small>${esc(b.where)}</small></span><span class="end">${endTxt}${b.next && b.group !== "up" ? `<small>${hhmm(b.next)}</small>` : ""}</span></div>`;
    }
    const bosses = `<div class="card"><h3>Boss de terrain <small>${serverId() ? `serveur ${serverId()}` : "serveur inconnu"}</small></h3><div class="rows">${bossHtml || `<div class="row note">${!serverId() ? "Connecte-toi une fois : le meter saura ton serveur." : state.feed ? "Aucun timer connu pour ce serveur en ce moment." : "Lecture des timers…"}</div>`}</div></div>`;
    return page("◷", "Minuteurs", "Événements, boss de terrain et réinitialisations, à ton heure.", `${strip}<div class="grid2" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr)"><div class="col">${timeline}${evList}</div><div class="col">${bosses}</div></div>`);
  }
  function fieldBosses(now) {
    const s = side();
    const shift = Number(store.get("a2d.bossShift") ?? -30) || 0;
    return Object.entries(DATA.fieldBosses || {})
      .filter(([, b]) => !b.side || !s || b.side === s)
      .map(([id, b]) => {
        const t = state.feed?.server === serverId() ? state.feed.bosses?.[id] : null;
        const next = t?.state === "dead" && t.nextSpawn ? t.nextSpawn * 1000 + shift * 1000 : null;
        const group = t?.state === "up" ? "up" : !next ? "unknown" : next <= now ? (now - next <= 10 * 60000 ? "window" : "unknown") : "upcoming";
        return { id, name: `${text(b.name) || "Boss"}${b.level ? ` · niv. ${b.level}` : ""}`, where: text(b.where), next, group, hp: t?.hp ?? null };
      })
      .sort((x, y) => ({ up: 0, window: 1, upcoming: 2, unknown: 3 }[x.group] - { up: 0, window: 1, upcoming: 2, unknown: 3 }[y.group]) || (x.next || 0) - (y.next || 0));
  }

  // ---------- Combats ----------
  function pageCombats(now) {
    const all = state.fights || [];
    const kind = (f) => (f.isTrain ? "entrainement" : f.dungeonId ? "donjons" : "monde");
    const counts = { donjons: 0, monde: 0, entrainement: 0 };
    for (const f of all) counts[kind(f)]++;
    const q = state.q.trim().toLowerCase();
    const list = all.filter((f) => kind(f) === state.filter && (!q || `${f.bossName} ${f.myName}`.toLowerCase().includes(q)));
    let html = "", day = "";
    for (const f of list.slice(0, 200)) {
      const d = new Date(f.startTimeMs).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
      if (d !== day) { day = d; html += `<div class="day">${esc(d)}</div>`; }
      html += `<div class="row${state.sel === f.id ? " isOn" : ""}" data-fight="${esc(f.id)}"><span class="ic">${f.outcome === "kill" ? "✔" : f.outcome === "wipe" ? "✖" : "·"}</span><span class="who"><b>${esc(f.bossName || "Combat")}</b><small>${hhmm(f.startTimeMs)} · ${dur(f.durationMs)} · ${short(f.totalDamage)} de dégâts</small></span>${f.finalBoss ? `<span class="pill gold">final</span>` : ""}</div>`;
    }
    const left = `<div class="card fightList"><h3>Combats <small>${all.length} gardés</small></h3>
      <div class="body" style="display:grid;gap:8px"><div class="seg" style="width:100%;display:grid;grid-template-columns:repeat(3,1fr)">${[["donjons", "Donjons"], ["monde", "Monde"], ["entrainement", "Entraînement"]].map(([k, n]) => `<button type="button" data-filter="${k}" class="${state.filter === k ? "isOn" : ""}">${n} ${counts[k]}</button>`).join("")}</div>
      <input class="search" id="hubSearch" placeholder="Chercher un boss ou un joueur" value="${esc(state.q)}"></div>
      <div class="rows">${html || `<div class="row note">Aucun combat ici.</div>`}</div></div>`;
    const f = all.find((x) => x.id === state.sel) || list[0];
    const right = f ? `<div class="card"><h3>${esc(f.bossName || "Combat")} <small>${when(f.startTimeMs, now)}</small></h3><div class="body">
      <div class="tags">${f.outcome === "kill" ? `<span class="tag">tué</span>` : f.outcome === "wipe" ? `<span class="tag" style="background:var(--redBg);color:var(--red)">wipe</span>` : ""}${f.finalBoss ? `<span class="tag">boss final</span>` : ""}${f.raid ? `<span class="tag">raid</span>` : ""}</div>
      <div class="stats"><div class="stat"><span class="lbl">Durée</span><b>${dur(f.durationMs)}</b></div><div class="stat"><span class="lbl">Dégâts du groupe</span><b>${short(f.totalDamage)}</b></div><div class="stat"><span class="lbl">Tes dégâts</span><b>${f.myDamage ? short(f.myDamage) : "—"}</b></div><div class="stat"><span class="lbl">Ton DPS</span><b>${f.myDamage && f.durationMs ? `${short(f.myDamage / (f.durationMs / 1000))}/s` : "—"}</b></div></div>
      <div class="lbl" style="margin-bottom:6px">Groupe</div><div class="tags" style="margin-bottom:14px">${(f.memberJobs || f.jobs || []).map((j) => `<span class="tag" style="background:rgba(255,255,255,.05);color:var(--tx)">${esc(j)}</span>`).join("") || `<span class="note">—</span>`}</div>
      <div class="btns"><button type="button" class="btn gold" data-open-fight="${esc(f.id)}">Ouvrir le détail (compétences, buffs, morts)</button><button type="button" class="btn" data-open-history>Historique complet</button><button type="button" class="btn" data-url="${SITE}">Voir sur le site de la légion</button></div>
      <p class="note" style="margin-top:12px">Bientôt ici : le replay du combat (positions, incantations, morts) et le récap de mort.</p></div></div>`
      : `<div class="card"><div class="empty"><b>Pas encore de combat</b>Le meter garde chaque combat de boss et de donjon.</div></div>`;
    return page("⚔", "Combats", "Chaque combat mesuré et gardé sur ce PC.", `<div class="split">${left}${right}</div>`);
  }

  // ---------- Familiers ----------
  function pageFamiliers() {
    if (!petsKnown()) return page("🐾", "Familiers", "Ta collection, et les âmes encore à farmer.", `<div class="card"><div class="empty"><b>Collection pas encore lue</b>Connecte-toi (ou change de personnage) avec le meter ouvert : le jeu envoie ta collection.</div></div>`);
    const ps = petStats();
    const ids = Object.keys(PETS.pets);
    const genus = GENUS.map(([g, n, col]) => {
      const all = ids.filter((id) => PETS.pets[id].genus === g);
      const mine = all.filter((id) => petLevel(id) >= 1);
      const max = all.filter((id) => petLevel(id) >= 3);
      return `<div class="card"><span class="lbl" style="color:${col}">● ${n}</span><b>${mine.length} / ${all.length}</b><span class="note">${max.length} au niveau 3</span><div class="bar" style="margin-top:6px"><i style="width:${all.length ? ((mine.length / all.length) * 100).toFixed(0) : 0}%;background:${col}"></i></div></div>`;
    }).join("");
    const colOf = (id) => (GENUS.find((x) => x[0] === PETS.pets[id]?.genus) || [0, 0, "#aaa"])[2];
    const near = ps.near.slice(0, 30).map((p) => {
      const drop = (PETS.pets[p.id]?.drops || [])[0];
      return `<div class="row petRow">${petIco(p.id)}<span class="who"><b>${esc(petName(p.id))}<span class="dots">${[0, 1, 2].map((i) => `<i class="${i < p.l ? "on" : ""}" style="--c:${colOf(p.id)}"></i>`).join("")}</span></b><small>${drop ? `${esc(drop.name)} · ${esc(drop.zone || drop.map)}${drop.tp ? ` · TP ${esc(drop.tp)}` : ""}` : PETS.pets[p.id]?.chestOnly ? "coffres seulement" : ""}</small></span><span class="end">${p.miss} âme${p.miss > 1 ? "s" : ""}<small>${p.pts} / ${p.need} · niv. ${p.l + 1}</small></span></div>`;
    }).join("");
    return page("🐾", "Familiers", "Ta collection, et les âmes encore à farmer.", `
      <div style="margin-bottom:12px"><b style="font-size:28px">${ps.owned}</b> <span class="note" style="font-size:14px">familiers obtenus sur ${ps.total}, ${ps.max} au niveau 3</span></div>
      <div class="genus" style="grid-template-columns:repeat(4,minmax(0,1fr))">${genus}</div>
      <div class="grid2"><div class="card"><h3>Les plus proches du niveau suivant <small>où farmer leurs âmes</small></h3><div class="rows">${near || `<div class="row note">Rien en cours.</div>`}</div></div>
      <div class="col"><div class="card"><h3>Radar</h3><div class="body note">Le radar à familiers (monstres à âme autour de toi) reste dans l'onglet Familiers du meter, détachable par-dessus le jeu.<div class="btns" style="margin-top:10px"><button type="button" class="btn" data-pane="pets">Détacher le radar</button></div></div></div>
      <div class="card"><h3>Bientôt</h3><div class="body note">Carte de farm par zone et liste de souhaits du Marchand de Nuage noir.</div></div></div></div>`);
  }

  // ---------- Légion ----------
  function pageLegion() {
    const c = state.char;
    return page("🛡", "La Chevrerie", "Ton lien avec le site de la légion.", `<div class="grid2" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr)">
      <div class="card"><h3>Ton profil</h3><div class="body"><b style="font-size:17px">${esc(c?.name || "Personnage inconnu")}</b><div class="note">${esc(c?.class || "")}</div>
        <p class="note">Les combats de boss, de donjon et de Cauchemar sont envoyés au site pour tous les membres présents dans le groupe (réglable dans les réglages du meter, onglet La Chevrerie).</p>
        <div class="btns"><button type="button" class="btn gold" data-url="${c?.name ? `${SITE}#joueur/${encodeURIComponent(c.name)}` : SITE}">Mon profil sur le site</button><button type="button" class="btn" data-url="${SITE}">Classement de la légion</button></div></div></div>
      <div class="card"><h3>Bientôt</h3><div class="body note">Ton rang de classe et tes kills de la saison lus sur le site, un bouton « Voir sur le site » par combat envoyé, et la liste des membres qui ont le meter lancé.</div></div></div>`);
  }

  // ---------- Réglages ----------
  const SET = [
    ["general", "Général", "Version, mises à jour, réglages du meter"],
    ["overlays", "Overlays", "Les fenêtres par-dessus le jeu"],
    ["confidentialite", "Confidentialité", "Tes données et les risques"],
  ];
  function pageReglages() {
    const nav = `<div class="setNav">${SET.map(([k, n, s]) => `<button type="button" data-set="${k}" class="${state.setTab === k ? "isOn" : ""}"><b>${n}</b><small>${s}</small></button>`).join("")}</div>`;
    let body = "";
    if (state.setTab === "general") body = `<div class="card"><h3>Aion2DpsMeter <small>les mises à jour viennent de notre GitHub</small></h3><div class="body"><div class="kv2"><span>Version</span><b>${esc(state.version || "?")}</b><span>Réglages complets</span><div><button type="button" class="btn" data-settings>Ouvrir les réglages du meter</button></div><span>Dépôt</span><div><button type="button" class="btn" data-url="https://github.com/Neosimka/Aion2DpsMeter/releases">Nouveautés sur GitHub</button></div></div></div></div>`;
    else if (state.setTab === "overlays") body = `<div class="card"><h3>Overlays par-dessus le jeu <small>chacun se détache en petite fenêtre</small></h3><div class="rows">${[["events", "Événements", "Failles, invasions, festivals, sièges"], ["bosses", "Boss", "Boss de terrain et boss à horaire fixe"], ["pets", "Familiers", "Radar des monstres à âme"], ["tasks", "Tâches", "Compteurs du jour et de la semaine"], ["loot", "Butin", "Timer de farm"]].map(([k, n, s]) => `<div class="row"><span class="who"><b>${n}</b><small>${s}</small></span><button type="button" class="btn" data-pane="${k}">Détacher</button></div>`).join("")}</div></div>`;
    else body = `<div class="card"><h3>Tes données et les risques</h3><div class="body"><div class="warn"><b>Un outil non officiel, à tes risques.</b> Aion2DpsMeter n'est ni conçu ni approuvé par NCSOFT. Il lit le trafic du jeu sur ton PC, ne modifie jamais le jeu ni sa mémoire et n'envoie rien à ses serveurs.</div>
      <div class="kv2"><span>Reste sur ce PC</span><div>Tes combats, ta checklist, tes familiers, tes réglages et le journal.</div><span>Envoyé au site</span><div>Les combats de boss et de donjon des membres de La Chevrerie, si le partage est activé.</div><span>Mises à jour</span><div>Depuis notre dépôt GitHub uniquement.</div><span>Jamais</span><div>Publicité ou pistage.</div></div></div></div>`;
    return page("⚙", "Réglages", "Version, overlays et confidentialité.", `<div class="setGrid">${nav}${body}</div>`);
  }

  // ---------- montage ----------
  const PAGES = { accueil: pageAccueil, combats: pageCombats, checklist: pageChecklist, minuteurs: pageMinuteurs, familiers: pageFamiliers, legion: pageLegion, reglages: pageReglages };
  function render() {
    const now = Date.now();
    const main = $("#hubMain");
    const keepScroll = main.scrollTop;
    const focus = document.activeElement?.id;
    main.innerHTML = (PAGES[state.page] || pageAccueil)(now);
    main.scrollTop = keepScroll;
    if (focus === "hubSearch") { const s = $("#hubSearch"); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
    for (const b of document.querySelectorAll(".hubNav button")) b.classList.toggle("isOn", b.dataset.page === state.page);
    const st = $("#hubState");
    const on = !!state.char?.name && Date.now() - state.charAt < 60_000;
    st.classList.toggle("isOn", on);
    st.querySelector("span").textContent = on ? `En jeu · ${state.char.name}` : "Hors jeu";
  }
  function go(p) {
    if (!PAGES[p]) return;
    state.page = p;
    store.set("a2d.hubPage", p);
    if (location.hash !== `#${p}`) history.replaceState(null, "", `#${p}`);
    $("#hubMain").scrollTop = 0;
    if (p === "combats") readFights().then(render);
    if (p === "minuteurs") readFeed().then(render);
    if (p === "familiers") readPets().then(render);
    render();
  }

  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-page],[data-go],[data-agenda],[data-filter],[data-fight],[data-open-fight],[data-open-history],[data-url],[data-settings],[data-pane],[data-set],[data-check]");
    if (!t) return;
    const d = t.dataset;
    if (d.page || d.go) go(d.page || d.go);
    else if (d.agenda) { state.agenda = d.agenda; render(); }
    else if (d.filter) { state.filter = d.filter; state.sel = null; render(); }
    else if (d.fight) { state.sel = d.fight; render(); }
    else if (d.openFight) invoke("request_details_view", { payload: { kind: "fight", fightId: d.openFight } }).catch(() => {});
    else if ("openHistory" in d) invoke("request_details_view", { payload: { kind: "history" } }).catch(() => {});
    else if (d.url) invoke("open_url", { url: d.url }).catch(() => window.open(d.url, "_blank"));
    else if ("settings" in d) invoke("open_settings_window").catch(() => {});
    else if (d.pane) {
      const list = readJson("a2d.panes", []);
      if (!list.includes(d.pane)) store.set("a2d.panes", JSON.stringify([...list, d.pane]));
      invoke("a2d_pane_show", { tab: d.pane, on: true }).catch(() => {});
    } else if (d.set) { state.setTab = d.set; render(); }
    else if (d.check) { toggleCheck(d.check); render(); }
  });
  document.addEventListener("input", (e) => { if (e.target.id === "hubSearch") { state.q = e.target.value; render(); } });
  window.addEventListener("storage", (e) => { if (e.key === CHECK_KEY) render(); });
  window.addEventListener("hashchange", () => { const p = location.hash.slice(1); if (p !== state.page) go(p); });
  window.__TAURI__?.event?.listen?.("a2d-hub-page", (e) => go(String(e.payload || "")));

  const start = (location.hash || "").slice(1) || store.get("a2d.hubPage") || "accueil";
  state.page = PAGES[start] ? start : "accueil";
  invoke("get_app_version").then((v) => { state.version = v; }).catch(() => {});
  Promise.allSettled([readChar(), readFights(), readPets()]).then(() => { readFeed().then(render); render(); });
  render();
  setInterval(() => { readChar().then(render); }, 10_000);
  setInterval(() => { readFights(); readPets(); }, 30_000);
  setInterval(() => { if (state.page === "minuteurs") readFeed(); }, 60_000);
  setInterval(() => { if (!document.activeElement || document.activeElement.id !== "hubSearch") render(); }, 1000);
})();
