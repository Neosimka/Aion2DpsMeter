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
  // Le meter garde les classes sous leur nom coréen (검성…) : en français à l'affichage.
  const CLASS_FR = { "검성": "Gladiateur", "수호성": "Templier", "궁성": "Rôdeur", "살성": "Assassin", "마도성": "Sorcier", "치유성": "Clerc", "정령성": "Spiritualiste", "호법성": "Aède", "권성": "Pugiliste",
    GLADIATOR: "Gladiateur", TEMPLAR: "Templier", RANGER: "Rôdeur", ASSASSIN: "Assassin", SORCERER: "Sorcier", CLERIC: "Clerc", SPIRITMASTER: "Spiritualiste", ELEMENTALIST: "Spiritualiste", CHANTER: "Aède", FIGHTER: "Pugiliste" };
  const CLASS_BY_ID = { 11: "Gladiateur", 12: "Templier", 13: "Assassin", 14: "Rôdeur", 15: "Sorcier", 16: "Spiritualiste", 17: "Clerc", 18: "Aède", 19: "Pugiliste" };
  const classFr = (j) => { const k = String(j ?? "").trim(); return CLASS_FR[k] || CLASS_FR[k.toUpperCase()] || (/[\u3131-\uD79D]/.test(k) ? "Classe inconnue" : k); };
  const CLASS_COLOR = { Gladiateur: "#e0614f", Templier: "#7fa6e8", Assassin: "#b99be6", "Rôdeur": "#46c29b", Sorcier: "#e3bd62", Spiritualiste: "#d98be0", Clerc: "#f3e6c0", "Aède": "#7fd0e8", Pugiliste: "#f0a13c" };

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
  const state = { char: null, charAt: 0, fights: null, pets: null, feed: null, version: "", page: "accueil", sel: null, filter: "donjons", q: "", agenda: "all", setTab: "general", full: {}, roster: null, rosterErr: false, lq: "", news: null, newsErr: false, roadmap: null, gz: "update", hideRestrict: true, openArt: null, market: null, items: {}, site: {}, farmMap: null, mapId: null, petGenus: "", farmNpc: null, farmZoom: 1, ficheTab: "prog", rkBoss: null, rkMine: false };

  async function readChar() {
    try {
      state.char = await invoke("a2d_character"); state.charAt = Date.now();
      window.A2dWeek?.noteAp(state.char, state.charAt);
      const id = Number(state.char?.serverId);
      if (id >= 1000) store.set("a2d.lastServer", String(id));
      if (state.char?.name) store.set("a2d.hubName", state.char.name);
    } catch {}
    try { state.self = await invoke("a2d_self_status"); } catch { state.self = null; }
  }
  // Le meter capte des combats mais ne sait pas quel personnage est le tien :
  // ton butin et ton farm du jour ne sont alors pas comptés (fiche de connexion
  // du jeu pas lue, comme après les patchs de fin décembre 2026).
  // Et seulement après une minute de suite : le temps que le jeu envoie la fiche.
  let unknownSince = 0;
  function selfWarning() {
    const bad = !!state.self?.combat && !state.self.known;
    if (!bad) { unknownSince = 0; return ""; }
    if (!unknownSince) unknownSince = Date.now();
    if (Date.now() - unknownSince < 60_000) return "";
    return `<div class="card selfWarn isWarn mb14"><div class="empty tLeft"><b class="tRed">⚠ Personnage non reconnu : butin non compté</b>Le meter voit des combats mais ne sait pas lequel des joueurs est toi. Ton butin, ton farm du jour et tes records ne sont pas comptés tant que ça dure. Reconnecte ton personnage (sélection du personnage, puis retour en jeu) : le jeu renvoie alors sa fiche de connexion. Si l'avertissement reste, le jeu l'a peut-être encore changée : préviens Renaud et mets le meter à jour dès qu'une version sort.</div></div>`;
  }
  async function readFights() { try { state.fights = await invoke("get_fight_history"); } catch { state.fights = state.fights || []; } }
  // Le butin du jour (journal du meter, depuis la réinitialisation quotidienne).
  async function readLoot() {
    const W = window.A2dWeek;
    if (!W) return;
    try { const r = await invoke("a2d_loot_since", { since: W.lastDaily(Date.now()) }); state.farm = W.farmToday(r?.events); } catch {}
  }
  async function readPets() { try { const s = await invoke("a2d_radar_state"); state.pets = s?.pets || null; } catch {} }
  async function readFull(id) {
    if (!id || state.full[id]) return;
    state.full[id] = "loading";
    try {
      const [full, names] = await Promise.all([invoke("load_fight", { id }), invoke("a2d_fight_names", { id }).catch(() => ({}))]);
      for (const a of full?.actors || []) { const real = names?.[a.actorId]; if (real) a.nickname = real; }
      state.full[id] = full;
    } catch { state.full[id] = "error"; }
    render();
  }
  async function readRoster() {
    try { state.roster = await invoke("a2d_legion_roster"); state.rosterErr = false; } catch { state.rosterErr = true; }
    render();
  }
  // Les pages du site (fiche, équipement, classement), gardées par le meter.
  const myName = () => state.char?.name || store.get("a2d.hubName") || "";
  function siteGet(kind, name = null) {
    const key = `${kind}:${name || ""}`;
    const cur = state.site[key];
    if (cur && (cur.loading || Date.now() - cur.at < 60_000)) return cur;
    state.site[key] = { ...(cur || {}), loading: true, at: Date.now() };
    invoke("a2d_site", { kind, name }).then((data) => { state.site[key] = { data, at: Date.now() }; render(); })
      .catch((e) => { state.site[key] = { ...(cur || {}), error: String(e || "le site ne répond pas"), at: Date.now() }; render(); });
    return state.site[key];
  }
  async function readWhere() { try { state.mapId = (await invoke("a2d_hub_where"))?.mapId ?? null; } catch {} }
  async function readMarket() {
    try { state.market = await invoke("a2d_black_market"); } catch {}
    for (const t of state.market?.tabs || []) for (const g of t.goods || []) itemName(g.itemId);
  }
  // Noms et icônes des objets (aion2.gg, un par un, gardés par le meter).
  function itemName(id) {
    if (!id || state.items[id]) return;
    state.items[id] = "loading";
    invoke("a2d_item_name", { id }).then((r) => { state.items[id] = r || "none"; render(); }).catch(() => { state.items[id] = "none"; });
  }
  async function readGazette() {
    try { state.news = await invoke("a2d_gazette", { kind: "news" }); state.newsErr = false; } catch { state.newsErr = true; }
    try { state.roadmap = await invoke("a2d_gazette", { kind: "roadmap" }); } catch {}
    render();
  }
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

  // Calculer les horaires coûte (fuseaux, 10 jours par événement) : gardés 20 s.
  let upCache = null;
  function upcoming(now, keep = null) {
    if (!keep && upCache && now - upCache.at < 20_000 && upCache.list.every((x) => x.next.end > now || x.next.start > now)) return upCache.list;
    const list = computeUpcoming(now, keep || (() => true));
    if (!keep) upCache = { at: now, list };
    return list;
  }
  function computeUpcoming(now, keep) {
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
  // ---------- favoris : les cloches de l'onglet Événements du meter ----------
  // a2dEvents.js les garde dans « a2d.alerts » : « ev:<événement> » et « boss:<id> ».
  // Même stockage que le meter : une cloche allumée là-bas apparaît ici.
  const FAV_KEY = "a2d.alerts";
  const favs = () => { try { return new Set(JSON.parse(store.get(FAV_KEY) || "[]")); } catch { return new Set(); } };
  const isFavEv = (f, ev) => f.has(`ev:${ev.id.replace(/-(elyos|asmodian)$/, "")}`);
  const STAR = `<span class="favStar" title="Favori : cloche allumée dans le meter">★</span>`;
  let feedLoading = false;
  // Les boss de terrain favoris ont besoin des timers du serveur : relus toutes les 60 s.
  function favBosses(f, now) {
    if (![...f].some((k) => k.startsWith("boss:"))) return [];
    if (!feedLoading && serverId() && (!state.feed || state.feed.server !== serverId() || now - (state.feed.at || 0) > 60_000)) {
      feedLoading = true;
      readFeed().finally(() => { feedLoading = false; render(); });
    }
    return fieldBosses(now).filter((b) => f.has(`boss:${b.id}`));
  }
  const bossWhen = (b, now) => (b.group === "up" ? (b.hp != null ? `${Math.round(b.hp)} % PV` : "en vie") : b.group === "window" ? "prévu maintenant" : b.next ? span(b.next - now) : "timer inconnu");
  const evIcon = (ev) => ({ boss: "☠" }[ev.kind] || (/rift|faille/i.test(ev.id) ? "◎" : /invasion/i.test(ev.id) ? "⚡" : /festival/i.test(ev.id) ? "✿" : /siege|artifact/i.test(ev.id) ? "⛫" : "◷"));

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

  // ---------- Marchand de Nuage noir ----------
  const TAB_NAME = { 101: "Spécial", 103: "Apparences", 104: "Familiers" };
  const norm = (x) => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/^.*?:\s*/, "").replace(/[^a-z0-9]+/g, " ").trim();
  let petByName = null;
  function petOfItem(id) {
    const it = state.items[id];
    if (!it || typeof it !== "object" || !it.name) return null;
    if (!petByName) { petByName = new Map(); for (const [pid, p] of Object.entries(PETS.pets)) petByName.set(norm(p.name), pid); }
    const n = norm(it.name);
    if (petByName.has(n)) return petByName.get(n);
    for (const [pn, pid] of petByName) if (pn.length > 4 && (n.includes(pn) || pn.includes(n))) return pid;
    return null;
  }
  function marketTabs(now) {
    return (state.market?.tabs || []).filter((t) => t.refreshAt > now).sort((a, b) => (b.kind === 104) - (a.kind === 104));
  }
  // Les familiers en vente qui te manquent (pas obtenus, ou pas au niveau 3).
  function marketWants(now) {
    const out = [];
    for (const t of marketTabs(now)) for (const g of t.goods || []) {
      const pid = petOfItem(g.itemId);
      if (!pid || g.soldOut) continue;
      const l = petLevel(pid);
      if (petsKnown() && l >= 3) continue;
      out.push({ g, pid, l, until: t.refreshAt });
    }
    return out.sort((a, b) => a.l - b.l);
  }
  function marketHtml(now) {
    const tabs = marketTabs(now);
    const next = new Date(now); next.setMinutes(60, 0, 0);
    if (!tabs.length) return `<div class="chron market"><h3>Le Marchand de Nuage noir <small class="note">renouvelé chaque heure</small></h3><p class="note m0">Ouvre l'onglet Familiers d'un Marchand de Nuage noir en jeu : le meter lira ce qu'il vend, et la Ménagerie te dira lesquels te manquent. Prochain renouvellement dans ${left(next - now)}.</p></div>`;
    return tabs.map((t) => `<div class="chron market"><h3>Le Marchand de Nuage noir · ${TAB_NAME[t.kind] || "onglet"} <small class="note">jusqu'à ${hhmm(t.refreshAt)} · lu à ${hhmm(t.at)}</small></h3>
      <div class="mgrid">${(t.goods || []).map((g) => {
        const it = state.items[g.itemId];
        const name = it && typeof it === "object" ? it.name : it === "loading" ? "…" : `Objet ${g.itemId}`;
        const pid = t.kind === 104 || petOfItem(g.itemId) ? petOfItem(g.itemId) : null;
        const l = pid ? petLevel(pid) : null;
        const want = pid && (!petsKnown() || l < 3);
        const status = !pid ? "" : !petsKnown() ? "" : l === 0 ? `<span class="pill red">te manque</span>` : l < 3 ? `<span class="pill gold">niv. ${l} → ${l + 1}</span>` : `<span class="pill teal">niveau 3</span>`;
        const off = g.originalPrice > g.price ? Math.round((1 - g.price / g.originalPrice) * 100) : 0;
        return `<div class="mItem${g.soldOut ? " sold" : ""}${want && !g.soldOut ? " want" : ""}">${it?.icon ? `<img src="${esc(it.icon)}" alt="">` : pid ? petIco(pid) : `<span class="mIc">?</span>`}
          <div class="mTx"><b>${esc(name)}</b><small>${fmt(g.price)}${off ? ` <s>${fmt(g.originalPrice)}</s> <span class="off">−${off} %</span>` : ""}</small></div>
          <div class="mSt">${g.soldOut ? `<span class="pill">acheté</span>` : status}</div></div>`;
      }).join("")}</div></div>`).join("");
  }

  // ---------- Carte de farm : par carte puis par zone, les monstres qui donnent les âmes qui te manquent ----------
  function farmData() {
    const maps = new Map();
    for (const [pid, p] of Object.entries(PETS.pets)) {
      const l = petLevel(pid);
      if (petsKnown() && l >= 3) continue;
      if (state.petGenus && p.genus !== state.petGenus) continue;
      const need = NEEDED[Math.min(l, 2)], pts = petPoints(pid);
      for (const dr of p.drops || []) {
        if (!dr.mapId || dr.mapId >= 600000) continue; // les donjons ne se farment pas en zone
        if (!maps.has(dr.mapId)) maps.set(dr.mapId, { id: dr.mapId, name: dr.map, spawns: 0, pets: new Set(), zones: new Map() });
        const m = maps.get(dr.mapId);
        const zk = dr.zone || dr.region || "Zone inconnue";
        if (!m.zones.has(zk)) m.zones.set(zk, { name: zk, tp: dr.tp || "", spawns: 0, mobs: new Map() });
        const z = m.zones.get(zk);
        if (!z.mobs.has(dr.npc)) { z.mobs.set(dr.npc, { npc: dr.npc, name: dr.name, level: dr.level, spawns: dr.spawns || 0, pets: [] }); z.spawns += dr.spawns || 0; m.spawns += dr.spawns || 0; }
        z.mobs.get(dr.npc).pets.push({ pid, l, pts, need, miss: Math.max(0, need - pts), chance: dr.chance });
        m.pets.add(pid);
      }
    }
    return [...maps.values()].sort((a, b) => b.pets.size - a.pets.size);
  }
  // La carte elle-même : l'image de la zone et les points d'apparition des monstres qui
  // donnent une âme qui te manque, de la couleur de la famille du familier.
  function farmMapSvg(cur) {
    const info = window.A2D_PET_MAPS?.[cur.id];
    const spawns = window.A2D_PET_SPAWNS?.[cur.id];
    if (!info || !spawns) return `<div class="fmapNone note">Pas encore d'image pour cette carte.</div>`;
    const [minX, minY, maxX, maxY] = info.bounds;
    const sx = info.w / (maxX - minX), sy = info.h / (maxY - minY);
    const colOf = (pid) => (GENUS.find((x) => x[0] === PETS.pets[pid]?.genus) || [0, 0, "#aaa"])[2];
    const dots = [];
    const r = Math.max(5, info.w / 300);
    for (const z of cur.zones.values()) for (const m of z.mobs.values()) {
      const pts = spawns[m.npc];
      if (!pts) continue;
      const best = [...m.pets].sort((a, b) => a.miss - b.miss)[0];
      const col = colOf(best.pid);
      const on = state.farmNpc == null || state.farmNpc === m.npc;
      const title = `${m.name} (niv. ${m.level}) : ${m.pets.map((p) => `${petName(p.pid)} ${p.pts}/${p.need}`).join(", ")}`;
      let g = "";
      for (let i = 0; i + 1 < pts.length; i += 2) g += `<circle cx="${((pts[i] * 100 - minX) * sx).toFixed(1)}" cy="${((pts[i + 1] * 100 - minY) * sy).toFixed(1)}" r="${r}"/>`;
      dots.push(`<g class="sp${on ? "" : " off"}${state.farmNpc === m.npc ? " sel" : ""}" fill="${col}" data-npc="${m.npc}"><title>${esc(title)}</title>${g}</g>`);
    }
    const z = state.farmZoom;
    return `<div class="fmapBox"><div class="fmapWrap"><div class="fmap" style="width:${(100 * z).toFixed(0)}%"><img src="/src/assets/petmaps/${cur.id}.webp" alt="" draggable="false"><svg viewBox="0 0 ${info.w} ${info.h}" preserveAspectRatio="none">${dots.join("")}</svg></div></div>
      <div class="fzoom"><button type="button" data-fzoom="1" aria-label="Zoomer">+</button><button type="button" data-fzoom="-1" aria-label="Dézoomer">−</button></div></div>`;
  }
  function farmHtml() {
    const maps = farmData();
    if (!maps.length) return "";
    const here = maps.find((m) => m.id === state.mapId);
    const cur = maps.find((m) => m.id === state.farmMap) || here || maps[0];
    const zones = [...cur.zones.values()].sort((a, b) => b.spawns - a.spawns);
    const colOf = (pid) => (GENUS.find((x) => x[0] === PETS.pets[pid]?.genus) || [0, 0, "#aaa"])[2];
    const genusChips = `<button type="button" class="chipBtn${!state.petGenus ? " isOn" : ""}" data-pgenus="">Toutes</button>${GENUS.map(([g, n, col]) => `<button type="button" class="chipBtn${state.petGenus === g ? " isOn" : ""}" data-pgenus="${g}"><span class="cdot" style="--c:${col};display:inline-block;margin-right:6px"></span>${n}</button>`).join("")}`;
    return `<div class="chron farm"><h3>La carte de farm <small class="note">${cur.pets.size} familier${cur.pets.size > 1 ? "s" : ""} à farmer · ${fmt(cur.spawns)} points d'apparition</small></h3>
      <div class="farmBar"><label class="note">Carte <select data-farm-map>${maps.map((m) => `<option value="${m.id}"${m.id === cur.id ? " selected" : ""}>${esc(m.name)}${m.id === state.mapId ? " (tu es ici)" : ""} · ${m.pets.size}</option>`).join("")}</select></label><div class="chips2">${genusChips}</div></div>
      <div class="fgrid">${farmMapSvg(cur)}<div class="fside"><div class="lbl mb6">Les plus proches du niveau suivant ici</div>${farmNear(cur)}</div></div>
      <details class="fzones"><summary>Zone par zone (${zones.length})</summary><div class="zones">${zones.map((z) => `<div class="zone"><div class="zh"><b>${esc(z.name)}</b><small>${z.tp ? `TP ${esc(z.tp)} · ` : ""}${fmt(z.spawns)} points</small></div>
        ${[...z.mobs.values()].sort((a, b) => b.spawns - a.spawns).map((m) => `<div class="mob"><span class="ml">${esc(m.name)} <small>niv. ${m.level} · ${m.spawns} pts</small></span>
          ${m.pets.map((p) => `<div class="mp2">${petIco(p.pid)}<span class="mn"><b style="color:${colOf(p.pid)}">${esc(petName(p.pid))}</b><small>${p.l === 0 ? "pas obtenu" : `niveau ${p.l}`} · ${esc(p.chance || "")}</small></span><span class="ms">${p.pts}/${p.need}<div class="bar"><i style="width:${Math.min(100, (p.pts / p.need) * 100).toFixed(0)}%;background:${colOf(p.pid)}"></i></div></span></div>`).join("")}</div>`).join("")}</div>`).join("")}</div></details>
      <p class="note mt10">Carte et points d'apparition : A2Tools-Plugins (taengu), d'après la carte d'aion2timers.com. Clique un monstre à droite pour ne voir que ses points. Le radar (monstres à âme autour de toi) reste dans l'onglet Familiers du meter, détachable par-dessus le jeu.</p></div>`;
  }

  // Recentre la carte sur les points du monstre choisi (ou garde le centre au zoom).
  function centerFarm() {
    const wrap = $(".fmapWrap"), svg = wrap?.querySelector("svg");
    if (!wrap || !svg) return;
    const sel = svg.querySelectorAll(".sp.sel circle");
    let cx = 0.5, cy = 0.5;
    if (sel.length) {
      const vb = svg.viewBox.baseVal;
      let x = 0, y = 0;
      for (const c of sel) { x += c.cx.baseVal.value; y += c.cy.baseVal.value; }
      cx = x / sel.length / vb.width; cy = y / sel.length / vb.height;
    }
    const map = wrap.querySelector(".fmap");
    wrap.scrollLeft = cx * map.offsetWidth - wrap.clientWidth / 2;
    wrap.scrollTop = cy * map.offsetHeight - wrap.clientHeight / 2;
  }
  function farmNear(cur) {
    const best = new Map();
    for (const z of cur.zones.values()) for (const m of z.mobs.values()) for (const p of m.pets) {
      const k = p.pid;
      const prev = best.get(k);
      if (!prev || m.spawns > prev.m.spawns) best.set(k, { p, m, z });
    }
    const colOf = (pid) => (GENUS.find((x) => x[0] === PETS.pets[pid]?.genus) || [0, 0, "#aaa"])[2];
    return [...best.values()].sort((a, b) => a.p.miss - b.p.miss).slice(0, 40).map(({ p, m, z }) => `<div class="fnear${state.farmNpc === m.npc ? " isOn" : ""}" data-fnpc="${m.npc}">
      <b style="color:${colOf(p.pid)}">${esc(petName(p.pid))}</b> <small>${p.l === 0 ? "pas obtenu" : `niveau ${p.l}`}</small>
      <small class="d">${p.pts}/${p.need} âmes · ${esc(m.name)} · ${m.spawns} points</small><small class="d">${esc(z.name)}${z.tp ? ` · TP ${esc(z.tp)}` : ""}</small>
      <div class="bar"><i style="width:${Math.min(100, (p.pts / p.need) * 100).toFixed(0)}%;background:${colOf(p.pid)}"></i></div></div>`).join("");
  }

  // ---------- rendu commun ----------
  const tile = (x, cls) => `<div class="tile ${cls}">
      <div class="top"><span class="name"><span class="ic">${x.ic}</span><span>${esc(x.name)}<br><span class="pill ${x.per === "quotidien" ? "teal" : "violet"}">${x.per}</span></span></span>
      ${cls === "red" ? `<span class="big">${esc(x.why)}<small>avant la prochaine recharge</small></span>` : ""}</div>
      <div><span class="chip"><span class="pill ${x.scope === "serveur" ? "gold" : "blue"}">${x.scope}</span><span class="val">${esc(x.val)}</span></span></div>
      ${x.pct ? `<div class="bar ${cls === "red" ? "red" : "teal"}"><i style="width:${Math.min(100, x.pct * 100).toFixed(0)}%"></i></div>` : ""}
    </div>`;
  const page = (ico, title, sub, body) => `<div class="pageHead"><div><h1>${title}</h1><p>${sub}</p></div></div>${body}`;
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

  // ---------- éléments du Campement et de la Routine ----------
  const ring = (label, value, pct, col) => `<div class="ring"><div class="r" style="--p:${Math.max(0, Math.min(100, pct * 100)).toFixed(0)};--c:${col}"><b>${value}</b></div><small>${label}</small></div>`;
  function rings(c) {
    const od = c?.odyleEnergy, ap = c?.abyssPoints;
    return `<div class="rings">${ring("Énergie d'Od", od ? fmt(od.basic) : "—", od ? od.basic / 840 : 0, od && od.basic >= 800 ? "var(--red)" : "var(--gold)")}${ring("Kinah du jour", c?.kinahToday != null ? short(c.kinahToday) : "—", (c?.kinahToday || 0) / 1e6, "var(--teal)")}${ring("Points d'Abysse", ap ? short(ap[0]) : "—", ap && ap[1] ? ap[0] / ap[1] : 0, "var(--violet)")}</div>`;
  }
  const lrow = (x, { alert = false, check = null, done = false } = {}) => `<div class="lrow${alert ? " alert" : ""}${done ? " done" : ""}">
      ${check ? `<input type="checkbox" data-check="${check}"${done ? " checked" : ""}>` : `<span class="ic">${x.ic}</span>`}
      <span class="nm"><b>${esc(x.name)}<span class="tag2">${x.scope}</span></b><small>${esc(x.sub || (x.per === "quotidien" ? "chaque jour" : "chaque semaine"))}</small></span>
      <span>${x.pct != null ? `<div class="bar ${alert ? "red" : x.per === "quotidien" ? "teal" : ""}"><i style="width:${Math.min(100, (x.pct || 0) * 100).toFixed(0)}%"></i></div>` : ""}</span>
      <span class="v">${esc(x.val)}</span></div>`;
  function horloge(now, n = 6) {
    const d = nextDaily(now), w = nextWeekly(now);
    const f = favs();
    const all = upcoming(now);
    const favEvs = all.filter(({ ev }) => isFavEv(f, ev));
    const fb = favBosses(f, now);
    const evRow = ({ ev, next }, fav) => {
      const live = next.start <= now;
      return `<div class="ev${live ? " live" : ""}${fav ? " fav" : ""}"><span><b>${fav ? STAR : ""}${esc(text(ev.name) || ev.id)}</b><small>${live ? "en cours" : hhmm(next.start)}</small></span><span class="t">${live ? span(next.end - now) : span(next.start - now)}</span></div>`;
    };
    const bossRow = (b) => `<div class="ev fav${b.group === "up" ? " live" : ""}"><span><b>${STAR}${esc(b.name)}</b><small>${esc(b.where)}${b.next && b.group === "upcoming" ? ` · ${hhmm(b.next)}` : ""}</small></span><span class="t">${bossWhen(b, now)}</span></div>`;
    // Tes favoris d'abord (tous), puis les prochains autres, au moins trois.
    const favHtml = favEvs.map((x) => evRow(x, true)).join("") + fb.map(bossRow).join("");
    const nFav = favEvs.length + fb.length;
    const evs = favHtml + all.filter(({ ev }) => !isFavEv(f, ev)).slice(0, Math.max(3, n - nFav)).map((x) => evRow(x, false)).join("");
    return `<div class="clock"><h3>L'horloge <a data-go="minuteurs">tout voir</a></h3>
      <div class="resets2"><div><small>Nouveau jour</small><b>${left(d - now)}</b></div><div><small>Nouvelle semaine</small><b>${left(w - now)}</b></div></div>
      <div class="vtl">${evs || `<span class="note">Horaires indisponibles.</span>`}</div></div>`;
  }

  // ---------- Premier lancement : l'assistant (a2d_setup_status) ----------
  // Il s'affiche en haut du Campement tant qu'il n'a pas été terminé, et se
  // relance depuis Réglages › Général. Chaque étape se coche toute seule.
  const SETUP_KEY = "a2d.setupDone";
  let setupLater = false;
  let setupPolling = false;
  function setupShown() {
    if (setupLater || store.get(SETUP_KEY) === "1") return false;
    // Déjà des combats gardés : ce n'est pas un premier lancement, l'assistant ne s'impose pas.
    if (store.get(SETUP_KEY) == null && (state.fights || []).length) { store.set(SETUP_KEY, "1"); return false; }
    return true;
  }
  function pollSetup() {
    if (setupPolling) return;
    setupPolling = true;
    const tick = async () => {
      if (!setupShown()) { setupPolling = false; return; }
      try { state.setup = await invoke("a2d_setup_status"); } catch {}
      render();
      setTimeout(tick, 3000);
    };
    tick();
  }
  function setupCard() {
    if (!setupShown()) return "";
    pollSetup();
    const s = state.setup || {};
    const step = (ok, title, help) => `<div class="lrow"><span class="ic ${ok ? "tTeal" : ok === false ? "tRed" : ""}">${ok ? "✓" : ok === false ? "✗" : "…"}</span><span class="nm"><b>${title}</b><small>${help}</small></span><span></span><span></span></div>`;
    const all = s.npcap && s.captured && s.known;
    return `<section class="ledger setupCard mb14"><header><h3>Bienvenue dans La Chevrerie</h3><small>${all ? "tout est prêt" : "quatre étapes, elles se cochent toutes seules"}</small></header>
      ${step(s.npcap ?? null, "Npcap installé", s.npcap === false ? "Installe Npcap (npcap.com) en cochant « WinPcap API-compatible Mode », puis relance le meter." : "le pilote qui permet de lire le trafic du jeu")}
      ${step(s.game ?? null, "AION 2 lancé", s.game === false ? "Lance le jeu : le meter le repère tout seul." : "le meter voit le jeu tourner")}
      ${step(s.captured ? true : null, "Trafic du jeu capté", s.captured ? "le meter a déjà compté des dégâts" : "frappe un monstre ou un mannequin : le meter doit compter tes dégâts")}
      ${step(s.known ? true : null, "Personnage reconnu", s.known ? "le meter sait lequel des joueurs est toi" : "si le jeu était déjà connecté, repasse par la sélection du personnage")}
      <div class="lrow"><span></span><span class="nm"><small>Les envois au site de la légion, les overlays et les réglages se changent ensuite dans Réglages.</small></span><span></span><span class="hstack"><button type="button" class="btn sm" data-setup="later">Plus tard</button><button type="button" class="btn sm${all ? " isOn" : ""}" data-setup="done">${all ? "C'est parti" : "J'ai compris"}</button></span></div></section>`;
  }

  // ---------- Campement : les chiffres du jour d'un coup d'œil ----------
  function campTiles(now) {
    const c = state.char;
    if (!c?.name) return "";
    const f = (state.fights || [])[0];
    const dps = f?.myDamage && f.durationMs ? short(f.myDamage / (f.durationMs / 1000)) : "";
    const farm = state.farm;
    const apd = window.A2dWeek?.apToday?.(c, now);
    const me = siteGet("me", c.name).data;
    const rank = me?.power ? `${me.power.rank === 1 ? "1er" : `${me.power.rank}e`}` : "—";
    const tile = (lbl, val, sub, go) => `<div class="stat${go ? " isLink" : ""}"${go ? ` data-go="${go}" role="button" tabindex="0"` : ""}><span class="lbl">${lbl}</span><b>${val}</b>${sub ? `<small class="subline">${sub}</small>` : ""}</div>`;
    return `<div class="stats campTiles">
      ${tile("Dernier boss", dps ? `${dps}/s` : "—", f ? `${esc(f.bossName || "Combat")} · ${when(f.startTimeMs, now)}` : "aucun combat gardé", "combats")}
      ${tile("Farm du jour", farm && (farm.kills || farm.kinah) ? `${fmt(farm.kills)} monstre${farm.kills > 1 ? "s" : ""}` : "—", farm?.kinah ? `${short(farm.kinah)} Kinah` : "depuis la réinitialisation", "familiers")}
      ${tile("PA du jour", apd == null ? "—" : `+${short(apd)}`, "Points d'Abysse gagnés", "")}
      ${tile("Dans la légion", rank, me?.power ? `en puissance, sur ${fmt(me.power.of)}` : "lu sur le site", "fiche")}
    </div>`;
  }

  // ---------- Campement (accueil) ----------
  function pageAccueil(now) {
    const c = state.char;
    const { lost, todo } = agenda(now);
    const date = new Date(now).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
    const banner = `<div class="banner"><div><div class="date">${esc(date)}</div>
      <h2>${c?.name ? `Le campement de <span>${esc(c.name)}</span>` : "Le campement"}</h2>
      <div class="who">${c?.name ? [classFr(c.class), c.level ? `niveau ${c.level}` : "", c.combatPower ? `${fmt(c.combatPower)} de puissance` : "", c.gearScore ? `GS ${fmt(c.gearScore)}` : ""].filter(Boolean).map(esc).join(" · ") : "Lance AION 2 et connecte-toi : le meter lira ton personnage."}</div></div>
      ${c?.name ? rings(c) : ""}</div>`;
    const wants = marketWants(now).slice(0, 3);
    const alerts = !c?.name ? "" : `<section class="ledger"><header><h3>À ne pas manquer</h3><small>${lost.length + wants.length ? `${lost.length + wants.length} alerte${lost.length + wants.length > 1 ? "s" : ""}` : "rien au plafond"}</small></header>
      ${wants.map((w) => lrow({ ic: "♞", name: `Le Marchand vend ${petName(w.pid)}`, scope: "marchand", sub: w.l === 0 ? `il te manque · en vente jusqu'à ${hhmm(w.until)}` : `niveau ${w.l} → ${w.l + 1} · en vente jusqu'à ${hhmm(w.until)}`, val: fmt(w.g.price), pct: null, per: "quotidien" }, { alert: w.l === 0 })).join("")}
      ${lost.map((x) => lrow({ ...x, sub: `${x.why} : utilise-le avant la prochaine recharge` }, { alert: true })).join("")}
      ${!lost.length && !wants.length ? `<div class="lrow"><span class="ic tTeal">✓</span><span class="nm"><b>Rien ne déborde</b><small>aucune réserve au plafond, rien chez le Marchand qui te manque</small></span><span></span><span></span></div>` : ""}</section>
      ${pageChecklist(now, true)}`;
    const f = (state.fights || [])[0];
    const chron = `<div class="chron"><h3>Dernière chronique <a data-go="combats">toutes</a></h3>${f
      ? `<b>${esc(f.bossName || "Combat")}</b> ${f.outcome === "kill" ? `<span class="tag">tué</span>` : f.outcome === "wipe" ? `<span class="tag isRed">wipe</span>` : ""}
         <div class="note">${when(f.startTimeMs, now)} · ${dur(f.durationMs)}</div>
         <div style="display:flex;gap:18px;margin-top:8px"><div class="big">${f.myDamage && f.durationMs ? short(f.myDamage / (f.durationMs / 1000)) : "—"}<small> /s toi</small></div><div class="big">${short(f.totalDamage)}<small> groupe</small></div></div>`
      : `<span class="note">Aucun combat gardé pour l'instant.</span>`}</div>`;
    const ps = petStats();
    const pets = `<div class="chron"><h3>La ménagerie <a data-go="familiers">voir</a></h3>${petsKnown()
      ? `<div class="big">${ps.owned}<small> / ${ps.total} familiers</small></div><div class="bar" style="margin:6px 0 8px"><i style="width:${((ps.owned / ps.total) * 100).toFixed(1)}%"></i></div>
         ${ps.near.slice(0, 3).map((p) => `<div style="display:flex;justify-content:space-between;padding:2px 0;font-size:13px"><span>${esc(petName(p.id))}</span><span class="tGold">plus que ${p.miss} âme${p.miss > 1 ? "s" : ""}</span></div>`).join("")}`
      : `<span class="note">Connecte-toi avec le meter ouvert : il lira ta collection.</span>`}</div>`;
    const lastNews = (state.news?.items || []).filter((it) => !isNoise(it))[0];
    const gaz = lastNews ? `<div class="chron"><h3>La gazette <a data-go="gazette">tout lire</a></h3><b>${esc(lastNews.title)}</b><div class="note">${esc(artDate(lastNews))}</div>${(lastNews.digest?.highlights || []).length ? `<div class="tags">${lastNews.digest.highlights.slice(0, 4).map((h) => `<span class="tag">${esc(typeof h === "string" ? h : h.text || h.label || "")}</span>`).join("")}</div>` : ""}</div>` : "";
    return `${banner}${setupCard()}${selfWarning()}${campTiles(now)}<div class="camp"><div>${c?.name ? alerts : noChar}</div><div>${horloge(now)}${gaz}${chron}${pets}</div></div>`;
  }

  // ---------- la semaine (a2dWeek.js) : farm et PA du jour, Transcendance, rappel ----------
  let weekNames = null;
  function weekDungeonName(id) {
    if (!weekNames) {
      weekNames = {};
      fetch("./i18n/dungeons/en.json").then((r) => r.json()).then((d) => { weekNames = d || {}; render(); }).catch(() => {});
    }
    return weekNames[String(id)]?.name || "";
  }
  let weekCache = null;
  function weekTr(c, now) {
    const W = window.A2dWeek;
    if (!W) return null;
    const key = `${c.name}|${W.lastWeekly(now)}|${Object.keys(weekNames || {}).length}`;
    if (weekCache && weekCache.fights === state.fights && weekCache.key === key) return weekCache.tr;
    const tr = W.weekTranscendence(state.fights, c.name, now, weekDungeonName);
    weekCache = { fights: state.fights, key, tr };
    return tr;
  }
  function weekRowsDaily(c, now) {
    const W = window.A2dWeek;
    if (!W) return [];
    const f = state.farm, apd = W.apToday(c, now);
    const farmVal = f ? (f.kills || f.items || f.kinah ? `${fmt(f.kills)} monstre${f.kills > 1 ? "s" : ""}` : "rien encore") : "—";
    const farmSub = f && (f.kills || f.items || f.kinah) ? [f.kinah ? `${short(f.kinah)} Kinah ramassés` : "", f.items ? `${fmt(f.items)} objet${f.items > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ") || "aucun butin" : "depuis que le meter tourne aujourd'hui";
    return [
      lrow({ ic: "⚒", name: "Farm du jour", scope: "perso", sub: farmSub, val: farmVal, pct: null, per: "quotidien" }),
      lrow({ ic: "◆", name: "Points d'Abysse du jour", scope: "perso", sub: "depuis la première lecture du jour par le meter", val: apd == null ? "pas lu" : `+${short(apd)}`, pct: null, per: "quotidien" }),
    ];
  }
  function weekRowsWeekly(c, now) {
    const tr = weekTr(c, now);
    if (!tr) return [];
    const sub = tr.kills ? tr.byDungeon.map((d) => `${d.name} ×${d.n}`).join(" · ") : "kills du dernier boss, d'après tes combats gardés";
    return [lrow({ ic: "✧", name: "Transcendance", scope: "perso", sub, val: `${tr.kills} kill${tr.kills > 1 ? "s" : ""}`, pct: null, per: "hebdomadaire" })];
  }
  function remindSelect() {
    const W = window.A2dWeek;
    if (!W) return "";
    const h = W.remindHours();
    return `<label class="note" title="Une alerte du meter avant la nouvelle semaine, s'il reste des points d'Abysse ou une case à cocher">Rappel <select data-week-remind>${W.REMIND_CHOICES.map((v) => `<option value="${v}"${v === h ? " selected" : ""}>${v ? `${v} h avant` : "aucun"}</option>`).join("")}</select></label>`;
  }

  // ---------- Routine (checklist) ----------
  function pageChecklist(now, embed = false) {
    const c = state.char;
    if (!c?.name) return embed ? "" : page("", "Routine", "Ce que le jeu compte pour toi, jour après jour.", noChar);
    const od = c.odyleEnergy, ap = c.abyssPoints;
    const top = `<div class="banner" style="grid-template-columns:auto minmax(0,1fr)">${rings(c)}<div class="note" style="font-size:13px">
      ${od ? `Énergie d'Od : <b class="tTx">${fmt(od.basic)} / 840</b> (+15 toutes les 3 h), pleine ${od.basic >= 840 ? "<b style='color:var(--red)'>maintenant</b>" : `dans <b class="tTx">${left(Math.ceil((840 - od.basic) / 15) * 3 * 3600_000)}</b>`} · rechargée ${fmt(od.charged)} / 2 000<br>` : ""}
      Kinah : <b class="tTx">${c.kinahToday == null ? "—" : fmt(c.kinahToday)} / 1 000 000</b> aujourd'hui · Points d'Abysse : <b class="tTx">${ap ? fmt(ap[0]) : "—"} / ${ap ? fmt(ap[1]) : "?"}</b> cette semaine</div></div>`;
    const reserves = `<section class="ledger"><header><h3>Les réserves</h3><small>entrées et clés qui se rechargent : dépense-les avant le plafond</small></header>
      ${STOCK.map(([id, ic, name, cap, scope]) => { const v = cnt(id); const full = v && v[0] >= cap; return lrow({ ic, name, scope, sub: full ? "au plafond : la prochaine recharge sera perdue" : v?.[1] ? `+${fmt(v[1])} en bonus` : "entrées restantes", val: v ? `${fmt(v[0])} / ${cap}` : "—", pct: v ? v[0] / cap : 0 }, { alert: full }); }).join("")}</section>`;
    const duty = cnt(0);
    const passages = Object.entries(c.contentTimes || {}).filter(([id]) => +id >= 10000001 && +id <= 10000003);
    const bought = c.shopLimits?.["100134"];
    const craftS = c.crafts?.["32070001"], craftC = c.crafts?.["32070002"];
    const jour = [
      lrow({ ic: "★", name: "Missions de vocation", scope: "serveur", sub: "lues à chaque réussite", val: duty ? `${fmt(duty[1])} / 5` : "pas lu", pct: duty ? duty[1] / 5 : 0, per: "quotidien" }, { done: duty && duty[1] >= 5 }),
      lrow({ ic: "◉", name: "Plafond de Kinah", scope: "perso", sub: "1 000 000 par jour", val: c.kinahToday == null ? "pas lu" : `${short(c.kinahToday)} / 1M`, pct: (c.kinahToday || 0) / 1e6, per: "quotidien" }, { done: c.kinahToday >= 1e6 }),
      lrow({ ic: "◌", name: "Corridors d'Abysse", scope: "perso", sub: "temps restant des passages ouverts", val: passages.length ? passages.map(([, [ms]]) => left(ms)).join(" · ") : "aucun", pct: null, per: "quotidien" }),
      ...weekRowsDaily(c, now),
    ].join("");
    const semaine = [
      lrow({ ic: "◆", name: "Points d'Abysse", scope: "perso", sub: "limite de la semaine", val: ap ? `${short(ap[0])} / ${short(ap[1])}` : "pas lu", pct: ap && ap[1] ? ap[0] / ap[1] : 0, per: "hebdomadaire" }, { done: ap && ap[0] >= ap[1] }),
      ...weekRowsWeekly(c, now),
      lrow({ ic: "⚡", name: "Énergie d'Od achetée", scope: "perso", sub: "lue à l'ouverture de la boutique", val: bought ? fmt(bought[0]) : "ouvre la boutique", pct: null, per: "hebdomadaire" }),
      lrow({ ic: "⚗", name: "Énergie d'Od transmutée", scope: "serveur", sub: "lue à l'ouverture de l'artisanat", val: craftS != null || craftC != null ? `${fmt(craftS || 0)} · ${fmt(craftC || 0)} perso` : "ouvre l'artisanat", pct: null, per: "hebdomadaire" }),
      ...MANUAL.weekly.map(([id, ic, name]) => { const done = isChecked(id, "weekly", now); return lrow({ ic, name, scope: "perso", sub: "le jeu ne l'envoie pas : coche-le", val: done ? "fait" : "à faire", pct: null, per: "hebdomadaire" }, { check: id, done }); }),
    ].join("");
    const lists = `<section class="ledger"><header><h3>Chaque jour</h3><small>nouveau jour dans ${left(nextDaily(now) - now)}</small></header>${jour}</section>
        <section class="ledger"><header><h3>Chaque semaine</h3><small>nouvelle semaine dans ${left(nextWeekly(now) - now)}</small><span class="grow"></span>${remindSelect()}</header>${semaine}</section>`;
    if (embed) return `${lists}${reserves}`;
    return page("", "Routine", `Ce que le jeu compte pour ${esc(c.name)}, jour après jour.`, `${top}${reserves}
      <div class="camp cols2">${lists}</div>`);
  }

  // ---------- Minuteurs ----------
  let tlCache = null;
  function pageMinuteurs(now) {
    const all = upcoming(now);
    const live = all.find((x) => x.next.start <= now);
    const fb = fieldBosses(now);
    const up = fb.filter((b) => b.group === "up");
    // Frise des 24 prochaines heures
    const H = 24 * 3600_000;
    const pos = (t) => `${Math.max(0, Math.min(100, ((t - now) / H) * 100)).toFixed(2)}%`;
    const nextOf = window.A2dEvents?.nextOf;
    const f = favs();
    const favSig = [...f].sort().join(",");
    const byFav = [...all.filter(({ ev }) => isFavEv(f, ev)), ...all.filter(({ ev }) => !isFavEv(f, ev))];
    const lines = tlCache && now - tlCache.at < 60_000 && tlCache.favSig === favSig ? tlCache.html : byFav.slice(0, Math.max(10, byFav.filter(({ ev }) => isFavEv(f, ev)).length)).map(({ ev }) => {
      const bars = [];
      let t = now - 3 * 3600_000;
      for (let i = 0; i < 40 && nextOf; i++) {
        const n = nextOf(ev, tz(), t);
        if (!n || n.start > now + H) break;
        const end = Math.max(n.end, n.start + 60000);
        if (end > now) bars.push(`<i class="${n.start <= now ? "now" : ""}" style="left:${pos(Math.max(n.start, now))};width:calc(${pos(end)} - ${pos(Math.max(n.start, now))})"></i>`);
        t = end + 1000;
      }
      return `<div class="tlRow"><span>${isFavEv(f, ev) ? STAR : `${evIcon(ev)} `}${esc(text(ev.name) || ev.id)}</span><div class="tlTrack">${bars.join("")}<span class="tlReset" style="left:${pos(nextDaily(now))}"></span></div></div>`;
    }).join("");
    if (!tlCache || now - tlCache.at >= 60_000 || tlCache.favSig !== favSig) tlCache = { at: now, html: lines, favSig };
    const ticks = [0, 6, 12, 18, 24].map((h) => `<span style="left:${(h / 24) * 100}%">${h ? hhmm(now + h * 3600_000) : "maintenant"}</span>`).join("");
    const timeline = `<div class="card"><h3>Prochaines 24 heures <small>ton heure</small></h3><div class="tl"><div class="tlHead"><span></span><div>${ticks}</div></div>${lines}<div class="note mt8">▮ en cours · ▮ à venir · ┆ réinitialisation quotidienne</div></div></div>`;
    const evList = `<div class="card"><h3>Événements <small>en cours d'abord</small></h3><div class="rows">${all.map(({ ev, next }) => {
      const l = next.start <= now;
      const where = (ev.where || []).map(text).filter(Boolean).join(", ");
      return `<div class="row ${l ? "live" : next.start - now < 15 * 60000 ? "soon" : ""}"><span class="ic">${isFavEv(f, ev) ? STAR : evIcon(ev)}</span><span class="who"><b>${esc(text(ev.name) || ev.id)}</b><small>${esc(where)}</small></span><span class="end">${l ? `en direct · ${span(next.end - now)}` : span(next.start - now)}<small>${when(next.start, now)}</small></span></div>`;
    }).join("")}</div></div>`;
    const heads = { up: "Présents maintenant", window: "Réapparition imminente", upcoming: "Reviennent" };
    let bossHtml = "", last = "";
    for (const b of fb) {
      if (b.group === "unknown") continue;
      if (b.group !== last) { last = b.group; bossHtml += `<div class="subHead ${b.group === "up" ? "" : "gold"}" style="padding:0 14px;${b.group === "up" ? "color:var(--teal)" : ""}">${heads[b.group]}</div>`; }
      const endTxt = b.group === "up" ? (b.hp != null ? `${Math.round(b.hp)} % PV` : "en vie") : b.group === "window" ? "prévu maintenant" : span(b.next - now);
      bossHtml += `<div class="row ${b.group === "up" ? "live" : b.group === "window" ? "soon" : ""}"><span class="ic">${f.has(`boss:${b.id}`) ? STAR : "☠"}</span><span class="who"><b>${esc(b.name)}</b><small>${esc(b.where)}</small></span><span class="end">${endTxt}${b.next && b.group !== "up" ? `<small>${hhmm(b.next)}</small>` : ""}</span></div>`;
    }
    const bosses = `<div class="card"><h3>Boss de terrain <small>${serverId() ? `serveur ${serverId()}` : "serveur inconnu"}</small></h3><div class="rows">${bossHtml || `<div class="row note">${!serverId() ? "Connecte-toi une fois : le meter saura ton serveur." : state.feed ? "Aucun timer connu pour ce serveur en ce moment." : "Lecture des timers…"}</div>`}</div></div>`;
    const nb = fb.find((b) => b.group === "upcoming");
    const sub = `${live ? `En ce moment : ${esc(text(live.ev.name))}. ` : ""}${up.length ? `${up.length} boss de terrain en vie. ` : ""}${nb ? `Prochain boss : ${esc(nb.name)} dans ${span(nb.next - now)}.` : ""}`;
    const favEvs = all.filter(({ ev }) => isFavEv(f, ev));
    const favB = favBosses(f, now);
    const favRows = favEvs.map(({ ev, next }) => {
      const l = next.start <= now;
      const where = (ev.where || []).map(text).filter(Boolean).join(", ");
      return `<div class="row ${l ? "live" : next.start - now < 15 * 60000 ? "soon" : ""}"><span class="ic">${STAR}</span><span class="who"><b>${esc(text(ev.name) || ev.id)}</b><small>${esc(where)}</small></span><span class="end">${l ? `en direct · ${span(next.end - now)}` : span(next.start - now)}<small>${when(next.start, now)}</small></span></div>`;
    }).concat(favB.map((b) => `<div class="row ${b.group === "up" ? "live" : b.group === "window" ? "soon" : ""}"><span class="ic">${STAR}</span><span class="who"><b>${esc(b.name)}</b><small>${esc(b.where)}</small></span><span class="end">${bossWhen(b, now)}${b.next && b.group !== "up" ? `<small>${hhmm(b.next)}</small>` : ""}</span></div>`)).join("");
    const favCard = `<div class="card favCard mb18"><h3>Tes favoris <small>les cloches allumées dans le meter</small></h3><div class="rows">${favRows || `<div class="row note">Aucun favori pour l'instant : allume la cloche d'un événement ou d'un boss dans l'onglet Événements du meter, il apparaîtra ici et au Campement.</div>`}</div></div>`;
    return page("", "L'horloge", sub || "Événements, boss de terrain et réinitialisations, à ton heure.", `${favCard}${timeline}<div class="camp cols2 mt18"><div>${evList}</div><div>${bosses}</div></div>`);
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
      <div class="body" style="display:grid;gap:8px"><div class="seg" style="width:100%;display:grid;grid-template-columns:repeat(3,1fr)">${[["donjons", "Donjons"], ["monde", "Monde"], ["entrainement", "Mannequin"]].map(([k, n]) => `<button type="button" data-filter="${k}" class="${state.filter === k ? "isOn" : ""}">${n} ${counts[k]}</button>`).join("")}</div>
      <input class="search" id="hubSearch" placeholder="Chercher un boss ou un joueur" value="${esc(state.q)}"></div>
      <div class="rows">${html || `<div class="row note">Aucun combat ici.</div>`}</div></div>`;
    const f = all.find((x) => x.id === state.sel) || list[0];
    const right = f ? `<div class="card"><h3>${esc(f.bossName || "Combat")} <small>${when(f.startTimeMs, now)}</small></h3><div class="body">
      <div class="tags">${f.outcome === "kill" ? `<span class="tag">tué</span>` : f.outcome === "wipe" ? `<span class="tag isRed">wipe</span>` : ""}${f.finalBoss ? `<span class="tag">boss final</span>` : ""}${f.raid ? `<span class="tag">raid</span>` : ""}</div>
      <div class="stats"><div class="stat"><span class="lbl">Durée</span><b>${dur(f.durationMs)}</b></div><div class="stat"><span class="lbl">Dégâts du groupe</span><b>${short(f.totalDamage)}</b></div><div class="stat"><span class="lbl">Tes dégâts</span><b>${f.myDamage ? short(f.myDamage) : "—"}</b></div><div class="stat"><span class="lbl">Ton DPS</span><b>${f.myDamage && f.durationMs ? `${short(f.myDamage / (f.durationMs / 1000))}/s` : "—"}</b></div></div>
      <div class="lbl mb6">Le groupe</div>${groupTable(f, now)}
      <div class="btns"><button type="button" class="btn gold" data-open-fight="${esc(f.id)}">Ouvrir le détail (compétences, buffs, morts)</button>${f.dungeonId && !f.isTrain ? `<button type="button" class="btn" data-run-of="${esc(f.id)}">Bilan de la run</button>` : ""}<button type="button" class="btn" data-open-history>Historique complet</button><button type="button" class="btn" data-url="${SITE}">Voir sur le site de la légion</button></div>
      <p class="note mt12">Bientôt ici : le replay du combat (positions, incantations, morts) et le récap de mort.</p></div></div>`
      : `<div class="card"><div class="empty"><b>Pas encore de combat</b>Le meter garde chaque combat de boss et de donjon.</div></div>`;
    return page("", "Chroniques", "Chaque combat mesuré et gardé sur ce PC.", `<div class="split">${left}${right}</div>`);
  }

  // Le détail simple du groupe : qui a fait quoi (dégâts, DPS, part, critiques, soins, morts).
  function groupTable(f) {
    const full = state.full[f.id];
    if (!full) { readFull(f.id); return `<p class="note">Lecture du combat…</p>`; }
    if (full === "loading") return `<p class="note">Lecture du combat…</p>`;
    if (full === "error" || !full.actors) return `<p class="note">Ce combat n'a pas pu être lu.</p>`;
    const secs = Math.max(1, (full.details?.battleTime || f.durationMs) / 1000);
    const by = new Map();
    for (const a of full.actors) by.set(a.actorId, { name: a.nickname || "?", cls: a.job ? classFr(a.job) : CLASS_BY_ID[a.jobId] || "", dmg: 0, hits: 0, crit: 0, heal: 0, deaths: 0 });
    for (const sk of full.details?.skills || []) { const p = by.get(sk.actorId); if (p) { p.dmg += sk.dmg || 0; p.hits += sk.time || 0; p.crit += sk.crit || 0; } }
    for (const sk of full.details?.healSkills || []) { const p = by.get(sk.actorId); if (p) p.heal += sk.dmg || 0; }
    for (const d of full.details?.deaths || []) { const p = by.get(d.actorId); if (p) p.deaths++; }
    const rows = [...by.values()].filter((p) => p.dmg > 0 || p.heal > 0).sort((a, b) => b.dmg - a.dmg);
    const total = rows.reduce((n, p) => n + p.dmg, 0) || 1;
    const top = rows[0]?.dmg || 1;
    const me = (state.char?.name || f.myName || "").trim().toLowerCase();
    if (!rows.length) return `<p class="note">Aucun joueur dans ce combat.</p>`;
    return `<div class="grp"><div class="grpH"><span>Joueur</span><span>Dégâts</span><span>DPS</span><span>Part</span><span>Crit.</span><span>Soins</span><span>Morts</span></div>
      ${rows.map((p) => { const col = CLASS_COLOR[p.cls] || "var(--gold)"; return `<div class="grpR${p.name.trim().toLowerCase() === me ? " me" : ""}" style="--c:${col};--w:${((p.dmg / top) * 100).toFixed(1)}%">
        <span class="nm"><b>${esc(p.name)}</b><small>${esc(p.cls)}</small></span><span>${short(p.dmg)}</span><span>${short(p.dmg / secs)}/s</span><span>${((p.dmg / total) * 100).toFixed(1)} %</span><span>${p.hits ? `${Math.round((p.crit / p.hits) * 100)} %` : "—"}</span><span>${p.heal ? short(p.heal) : "—"}</span><span class="${p.deaths ? "dead" : ""}">${p.deaths || "—"}</span></div>`; }).join("")}</div>`;
  }

  // ---------- Familiers ----------
  function pageFamiliers() {
    if (!petsKnown()) return page("", "La ménagerie", "Ta collection de familiers, et les âmes encore à farmer.", `${marketHtml(Date.now())}<div class="card"><div class="empty"><b>Collection pas encore lue</b>Connecte-toi (ou change de personnage) avec le meter ouvert : le jeu envoie ta collection.</div></div>`);
    const ps = petStats();
    const ids = Object.keys(PETS.pets);
    const genus = GENUS.map(([g, n, col]) => {
      const all = ids.filter((id) => PETS.pets[id].genus === g);
      const mine = all.filter((id) => petLevel(id) >= 1);
      const max = all.filter((id) => petLevel(id) >= 3);
      return `<div class="card"><span class="lbl" style="color:${col}">● ${n}</span><b>${mine.length} / ${all.length}</b><span class="note">${max.length} au niveau 3</span><div class="bar mt6"><i style="width:${all.length ? ((mine.length / all.length) * 100).toFixed(0) : 0}%;background:${col}"></i></div></div>`;
    }).join("");
    const colOf = (id) => (GENUS.find((x) => x[0] === PETS.pets[id]?.genus) || [0, 0, "#aaa"])[2];
    const near = ps.near.slice(0, 30).map((p) => {
      const drop = (PETS.pets[p.id]?.drops || [])[0];
      return `<div class="row petRow">${petIco(p.id)}<span class="who"><b>${esc(petName(p.id))}<span class="dots">${[0, 1, 2].map((i) => `<i class="${i < p.l ? "on" : ""}" style="--c:${colOf(p.id)}"></i>`).join("")}</span></b><small>${drop ? `${esc(drop.name)} · ${esc(drop.zone || drop.map)}${drop.tp ? ` · TP ${esc(drop.tp)}` : ""}` : PETS.pets[p.id]?.chestOnly ? "coffres seulement" : ""}</small></span><span class="end">${p.miss} âme${p.miss > 1 ? "s" : ""}<small>${p.pts} / ${p.need} · niv. ${p.l + 1}</small></span></div>`;
    }).join("");
    return page("", "La ménagerie", "Ta collection de familiers, et les âmes encore à farmer.", `
      ${marketHtml(Date.now())}
      <div class="mb12"><b style="font-size:28px">${ps.owned}</b> <span class="note" style="font-size:14px">familiers obtenus sur ${ps.total}, ${ps.max} au niveau 3</span></div>
      <div class="genus cols4">${genus}</div>
      ${farmHtml()}
      <div class="grid2"><div class="card"><h3>Les plus proches du niveau suivant <small>où farmer leurs âmes</small></h3><div class="rows">${near || `<div class="row note">Rien en cours.</div>`}</div></div>
      <div class="col"><div class="card"><h3>Radar</h3><div class="body note">Le radar à familiers (monstres à âme autour de toi) reste dans l'onglet Familiers du meter, détachable par-dessus le jeu.<div class="btns mt10"><button type="button" class="btn" data-pane="pets">Détacher le radar</button></div></div></div>
      <div class="card"><h3>Bientôt</h3><div class="body note">Carte de farm par zone.</div></div></div></div>`);
  }

  // ---------- Gazette : annonces, notes de version, feuille de route ----------
  const SEEN_KEY = "a2d.gazetteSeen";
  const isNoise = (it) => /^restrictions de compte/i.test(it.title || "");
  const artDate = (it) => (it.date ? new Date(it.date).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "long" }) : "");
  function newsList(board) {
    return (state.news?.items || []).filter((it) => (board === "all" || it.board === board) && !(state.hideRestrict && isNoise(it)));
  }
  function digestHtml(d) {
    if (!d) return `<p class="note">Résumé indisponible : ouvre l'article officiel.</p>`;
    const hl = (d.highlights || []).slice(0, 6);
    return `${d.intro ? `<p class="artIntro">${esc(d.intro)}</p>` : ""}
      ${hl.length ? `<div class="tags mb10">${hl.map((h) => `<span class="tag">${esc(typeof h === "string" ? h : h.text || h.label || "")}</span>`).join("")}</div>` : ""}
      ${(d.sections || []).map((sec) => `<div class="artSec">${sec.title ? `<b>${esc(sec.title)}</b>` : ""}<ul>${sec.points.map((pt) => `<li>${esc(pt)}</li>`).join("")}</ul></div>`).join("")}
      ${d.moreSections ? `<p class="note">… et ${d.moreSections} autre${d.moreSections > 1 ? "s" : ""} partie${d.moreSections > 1 ? "s" : ""} dans l'article.</p>` : ""}`;
  }
  function pageGazette(now) {
    if (!state.news && !state.newsErr) readGazette();
    const tabs = [["update", "Mises à jour"], ["notice", "Annonces"], ["roadmap", "Feuille de route"]];
    const seg = `<div class="seg">${tabs.map(([k, n]) => `<button type="button" data-gz="${k}" class="${state.gz === k ? "isOn" : ""}">${n}</button>`).join("")}</div>`;
    let body;
    if (state.gz === "roadmap") body = roadmapHtml(now);
    else if (!state.news) body = `<div class="card"><div class="empty">${state.newsErr ? `<b>Gazette indisponible</b>Le site de la légion ne répond pas pour l'instant.<div class="btns center mt10"><button type="button" class="btn" data-gz-retry>Réessayer</button></div>` : "Lecture des dernières nouvelles…"}</div></div>`;
    else {
      const list = newsList(state.gz);
      const open = state.openArt ?? list[0]?.id;
      body = `<div class="camp colsSide330"><section class="ledger artList">
          <header><h3>${state.gz === "update" ? "Notes de version" : "Annonces"}</h3><small>${list.length}</small><span class="grow"></span>${state.gz === "notice" ? `<label class="note hstack"><input type="checkbox" data-gz-noise${state.hideRestrict ? " checked" : ""}>sans les restrictions de compte</label>` : ""}</header>
          ${list.map((it) => `<div class="lrow artRow${it.id === open ? " isOn" : ""} colsAuto" data-art="${esc(it.id)}"><span class="nm"><b>${esc(it.title)}</b><small>${esc(artDate(it))}</small></span>${Date.now() - Date.parse(it.date) < 3 * DAY ? `<span class="pill gold">nouveau</span>` : "<span></span>"}</div>`).join("") || `<div class="lrow"><span class="nm"><b>Rien pour l'instant</b></span></div>`}
        </section>
        ${(() => { const it = list.find((x) => x.id === open); return it ? `<article class="chron art"><div class="note">${esc(artDate(it))} · ${it.board === "update" ? "notes de version" : "annonce"} officielle</div><h2>${esc(it.title)}</h2>${digestHtml(it.digest)}<div class="btns mt12"><button type="button" class="btn gold" data-url="${esc(it.url)}">Lire l'article officiel</button></div><p class="note mt10">Résumé automatique : en cas de doute, l'article officiel fait foi.</p></article>` : ""; })()}
      </div>`;
    }
    return page("", "La gazette", "Les nouvelles officielles d'AION 2, en français : notes de version, annonces et feuille de route.", `<div class="mb14">${seg}</div>${body}`);
  }
  function roadmapHtml(now) {
    const r = state.roadmap;
    if (!r) return `<div class="card"><div class="empty">${state.newsErr ? "Feuille de route indisponible pour l'instant." : "Lecture de la feuille de route…"}</div></div>`;
    const day = (d, end) => Date.parse(`${d}T${end ? "23:59:59" : "07:00:00"}Z`);
    const steps = (r.steps || []).slice().sort((a, b) => day(a.from) - day(b.from));
    const nextIdx = steps.findIndex((st) => day(st.from) > now);
    return `<div class="road">${steps.map((st, i) => {
      const past = day(st.to, true) < now, cur = day(st.from) <= now && !past, next = !cur && i === nextIdx;
      const cls = past ? "past" : cur ? "cur" : next ? "next" : "";
      const tag = past ? "passé" : cur ? "en ce moment" : `dans ${left(day(st.from) - now)}`;
      return `<div class="step ${cls}"><div class="when">${esc(st.when)}<small>${tag}</small></div><div class="what"><b>${esc(st.title)}</b><ul>${(st.items || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div></div>`;
    }).join("")}</div>
    <p class="note mt12">${esc(r.note || "")} Mise à jour par la légion le ${esc(new Date(`${r.updated}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "long" }))}. ${r.source ? `<a class="lk" data-url="${esc(r.source)}">Source officielle</a>` : ""}</p>`;
  }
  function gazetteDot() {
    const items = (state.news?.items || []).filter((it) => !isNoise(it));
    const newest = items.reduce((m, it) => Math.max(m, Date.parse(it.date) || 0), 0);
    const seen = Number(store.get(SEEN_KEY)) || 0;
    if (state.page === "gazette" && newest > seen) store.set(SEEN_KEY, String(newest));
    const dot = $("#gazDot");
    if (dot) dot.hidden = !(newest > (Number(store.get(SEEN_KEY)) || 0));
  }

  // ---------- Ma fiche : progression et équipement ----------
  const ord = (n) => (n === 1 ? "1er" : `${n}e`);
  function lineChart(hist) {
    if (hist.length < 2) return `<p class="note">La courbe apparaît après deux relevés (un par nuit).</p>`;
    const W = 1000, H = 190, P = 30;
    const xs = hist.map((h) => Date.parse(h[0]));
    const x0 = xs[0], x1 = xs[xs.length - 1] || x0 + 1;
    const series = [[2, "var(--gold)", "Puissance"], [1, "var(--teal)", "Niveau d'objet"]];
    const lines = series.map(([k, col]) => {
      const vals = hist.map((h) => h[k]).filter((v) => v != null);
      if (vals.length < 2) return "";
      const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
      const pts = hist.filter((h) => h[k] != null).map((h) => `${(P + ((Date.parse(h[0]) - x0) / (x1 - x0 || 1)) * (W - 2 * P)).toFixed(1)},${(H - P - ((h[k] - lo) / span) * (H - 2 * P)).toFixed(1)}`);
      const last = pts[pts.length - 1].split(",");
      return `<polyline points="${pts.join(" ")}" fill="none" stroke="${col}" stroke-width="2.2" stroke-linejoin="round"/><circle cx="${last[0]}" cy="${last[1]}" r="4" fill="${col}"/>`;
    }).join("");
    const d = (t) => new Date(t).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
    return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Puissance et niveau d'objet sur la saison">
      <line x1="${P}" y1="${H - P}" x2="${W - P}" y2="${H - P}" stroke="var(--line2)"/>${lines}
      <text x="${P}" y="${H - 8}" class="ct">${d(x0)}</text><text x="${W - P}" y="${H - 8}" class="ct" text-anchor="end">${d(x1)}</text></svg>
      <div class="legend"><span><i style="background:var(--gold)"></i>Puissance</span><span><i style="background:var(--teal)"></i>Niveau d'objet</span></div>`;
  }
  function pageFiche(now) {
    const name = myName();
    if (!name) return page("", "Ma fiche", "Ta progression et ton équipement, lus sur le site de la légion.", noChar);
    const seg = `<div class="seg">${[["prog", "Progression"], ["rec", "Mes records"], ["pvp", "PvP"], ["gear", "Équipement"]].map(([k, n]) => `<button type="button" data-fiche="${k}" class="${state.ficheTab === k ? "isOn" : ""}">${n}</button>`).join("")}</div>`;
    const body = state.ficheTab === "gear" ? gearHtml(name) : state.ficheTab === "rec" ? dpsCurves(name) + recordsHtml(name, now) : state.ficheTab === "pvp" ? pvpHtml(now) : progHtml(name, now);
    return page("", `La fiche de ${esc(name)}`, "Lue sur le site de la légion : relevés de chaque nuit, combats envoyés par le meter, armurerie officielle.", `<div class="toolbar">${seg}<span class="grow"></span><button type="button" class="btn sm" data-url="${SITE}#joueur/${encodeURIComponent(name)}">Ouvrir sur le site</button></div>${body}`);
  }
  const loadingBox = (r, what) => `<div class="card"><div class="empty">${r?.error ? `<b>${esc(what)} indisponible</b>${esc(r.error)}` : `Lecture ${esc(what)}…`}</div></div>`;
  function progHtml(name, now, other = false) {
    const T = other ? { cls: "Dans sa classe", curve: "Sa courbe de la saison", boss: "Ses boss", place: "meilleur DPS et place dans sa classe", best: "meilleur de sa classe", none: "Pas encore de kill envoyé au site" } : { cls: "Dans ta classe", curve: "Ta courbe de la saison", boss: "Tes boss", place: "meilleur DPS et place dans ta classe", best: "meilleur de ta classe", none: "Pas encore de kill envoyé au site" };
    const r = siteGet("me", name);
    const p = r.data;
    if (!p) return loadingBox(r, "de ta fiche");
    const h = p.history || [];
    const first = h.find((x) => x[2]) || null, last = [...h].reverse().find((x) => x[2]) || null;
    const gain = first && last && first[2] ? Math.round(((last[2] - first[2]) / first[2]) * 100) : null;
    const tiles = `<div class="stats4">
      <div class="stat"><span class="lbl">Puissance</span><b>${p.now ? fmt(p.now.power) : "—"}</b><small>${p.power ? `${ord(p.power.rank)} sur ${p.power.of} dans la légion` : ""}</small></div>
      <div class="stat"><span class="lbl">${T.cls}</span><b>${p.powerInClass ? `${ord(p.powerInClass.rank)} / ${p.powerInClass.of}` : "—"}</b><small>${esc(classFr(p.cls))}</small></div>
      <div class="stat"><span class="lbl">Niveau d'objet</span><b>${p.now?.gs ? fmt(p.now.gs) : "—"}</b><small>${p.gs ? `${ord(p.gs.rank)} sur ${p.gs.of}` : ""}</small></div>
      <div class="stat"><span class="lbl">Progression</span><b style="color:${gain > 0 ? "var(--teal)" : "var(--tx)"}">${gain == null ? "—" : `${gain > 0 ? "+" : ""}${gain} %`}</b><small>${first ? `de puissance depuis le ${new Date(first[0]).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}` : ""}</small></div></div>`;
    const bosses = (p.bosses || []).slice(0, 14).map((b) => `<div class="lrow bossRow" style="grid-template-columns:minmax(0,1.4fr) 130px 130px minmax(160px,.8fr)"><span class="nm"><b>${esc(b.bossName)}</b><small>${esc([b.dungeon, b.difficulty].filter(Boolean).join(" · "))} · ${b.kills} kill${b.kills > 1 ? "s" : ""}</small></span>
      <span class="v">${short(b.best)}/s<small class="subline">moy. ${short(b.avg)}/s</small></span>
      <span class="v" style="color:${b.rank === 1 ? "var(--gold)" : "var(--tx)"}">${b.rank === 1 ? "♛ 1er" : ord(b.rank)} / ${b.of}<small class="subline">${esc(classFr(b.classe))}</small></span>
      <span>${b.top ? `<div class="bar"><i style="width:${b.pct}%"></i></div><small class="note">${b.pct} % de ${esc(b.top)}</small>` : `<span class="note tGold">${T.best}</span>`}</span></div>`).join("");
    return `${tiles}<div class="chron"><h3>${T.curve}</h3>${lineChart(h)}</div>
      <section class="ledger"><header><h3>${T.boss}</h3><small>${T.place}</small></header>${bosses || `<div class="lrow"><span class="nm"><b>Pas encore de kill envoyé au site</b><small>Les combats de boss partent tout seuls au site quand le partage est activé.</small></span></div>`}</section>`;
  }
  // ---------- Ma fiche › Mes records : tes records personnels, gardés sur ce PC ----------
  // Ceux du meter (get_personal_bests, personal_bests.json) : boss de donjon,
  // par personnage, sans passer par le site. « nouveau » : battu ces 7 derniers jours.
  const REC_NEW_MS = 7 * 24 * 3600 * 1000;
  let bestsLoading = false, dungeonNames = null;
  // ---------- Ma fiche › PvP : tes kills et qui t'a tué, depuis le lancement du meter (a2d_pvp.rs) ----------
  let pvpLoading = false;
  function readPvp() {
    if (pvpLoading || (state.pvp && Date.now() - state.pvpAt < 15_000)) return;
    pvpLoading = true;
    invoke("a2d_pvp_state")
      .then((v) => { state.pvp = v || {}; })
      .catch(() => { state.pvp = state.pvp || {}; })
      .finally(() => { state.pvpAt = Date.now(); pvpLoading = false; render(); });
  }
  const PVP_CLASS = { gladiator: "Gladiateur", templar: "Templier", ranger: "Rôdeur", assassin: "Assassin", sorcerer: "Sorcier", cleric: "Clerc", elementalist: "Spiritualiste", chanter: "Aède", fighter: "Pugiliste" };
  function pvpHtml(now) {
    readPvp();
    const v = state.pvp;
    if (!v) return loadingBox(null, "de ton PvP");
    const deaths = (v.recent || []).filter((e) => e.type === "death");
    const killer = (e) => {
      const who = e.recap?.killer || {};
      const n = String(who.name || e.name || "").trim();
      return n && n !== "?" ? n : who.class ? `un ${PVP_CLASS[who.class] || who.class} sans nom` : "un joueur sans nom";
    };
    // Qui t'a tué le plus souvent, et avec quoi.
    const by = {};
    for (const e of deaths) {
      const k = killer(e);
      const b = (by[k] ||= { n: 0, dmg: 0, cls: e.recap?.killer?.class, cp: e.recap?.killer?.combatPower, skills: {} });
      b.n++; b.dmg += Number(e.recap?.damage) || 0;
      for (const sk of e.recap?.skills || []) { const nm = sk.name || `Compétence ${sk.id}`; b.skills[nm] = (b.skills[nm] || 0) + (Number(sk.damage) || 0); }
    }
    const nemesis = Object.entries(by).sort((a, b) => b[1].n - a[1].n || b[1].dmg - a[1].dmg).slice(0, 8);
    const tiles = `<div class="camp cols4 mb14">${[["Kills", v.kills], ["Assists", v.assists], ["Morts", deaths.length], ["AP en PvP", v.pvpAp]].map(([l, n]) => `<div class="card"><div class="big">${fmt(n)}</div><small>${l}</small></div>`).join("")}</div>`;
    const top = (b) => Object.entries(b.skills).sort((x, y) => y[1] - x[1])[0]?.[0] || "";
    const nemRows = nemesis.length ? nemesis.map(([k, b]) => `<div class="lrow"><span class="ic tRed">☠</span><span class="nm"><b>${esc(k)}</b><small>${esc([PVP_CLASS[b.cls] || "", b.cp ? `${short(b.cp)} PC` : "", top(b) ? `surtout ${top(b)}` : ""].filter(Boolean).join(" · "))}</small></span><span>${b.n}×</span><span>${short(b.dmg)}</span></div>`).join("")
      : `<div class="lrow note">Personne ne t'a tué depuis le lancement du meter.</div>`;
    const lastRows = deaths.slice(0, 10).map((e) => `<div class="lrow"><span class="ic">☠</span><span class="nm"><b>Tué par ${esc(killer(e))}</b><small>${esc([hhmm(e.at), e.recap?.skills?.[0] ? `avec ${e.recap.skills[0].name || `Compétence ${e.recap.skills[0].id}`}` : "", e.recap?.hits ? `${e.recap.hits} coups` : ""].filter(Boolean).join(" · "))}</small></span><span></span><span>${short(e.recap?.damage)}</span></div>`).join("");
    const kills = (v.players || []).slice(0, 8).map((p) => `<div class="lrow"><span class="ic tTeal">⚔</span><span class="nm"><b>${esc(p.name || "joueur sans nom")}</b><small>${esc([p.kills ? `${p.kills} kill${p.kills > 1 ? "s" : ""}` : "", p.assists ? `${p.assists} assist${p.assists > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · "))}</small></span><span></span><span>${p.ap ? `+${fmt(p.ap)} AP` : ""}</span></div>`).join("");
    return `${tiles}<div class="camp cols2">
      <section class="ledger"><header><h3>Qui t'a tué</h3><small>depuis le lancement du meter</small></header>${nemRows}${lastRows ? `<header><h3>Tes dernières morts</h3></header>${lastRows}` : ""}</section>
      <section class="ledger"><header><h3>Tes victimes</h3><small>kills et assists de la session</small></header>${kills || `<div class="lrow note">Pas encore de kill cette session.</div>`}</section></div>`;
  }

  function readBests(force = false) {
    if (bestsLoading || (!force && state.bests && Date.now() - state.bestsAt < 60_000)) return;
    bestsLoading = true;
    invoke("get_personal_bests")
      .then((list) => { state.bests = Array.isArray(list) ? list : []; })
      .catch(() => { state.bests = state.bests || []; })
      .finally(() => { state.bestsAt = Date.now(); bestsLoading = false; render(); });
    if (!dungeonNames) {
      dungeonNames = {};
      // Pas de noms de donjon en français dans les données du jeu : l'anglais, comme le meter.
      fetch("./i18n/dungeons/en.json").then((r) => r.json()).then((d) => { dungeonNames = d || {}; render(); }).catch(() => {});
    }
  }
  const DIFF_FR = { normal: "Normal", hard: "Difficile", exploration: "Exploration", conquest: "Conquête", ordeal: "Épreuve" };
  // Les paliers de Transcendance que la saison 2 a renumérotés sur Global le
  // 2026-12-16 (même table que i18n.js d'A2Tools, que le hub ne charge pas).
  // Le donjon ne change pas, seulement son numéro : un record d'avant reste
  // valable, il s'affiche avec le numéro d'aujourd'hui.
  const STAGE_S2_GLOBAL = { 600055: 1, 610052: 2, 600065: 1, 610062: 2, 610011: 1, 610012: 2, 610013: 3, 610021: 1, 610022: 2, 610023: 3 };
  const STAGE_S2_SINCE = Date.UTC(2026, 11, 16);
  function stageOf(e, now) {
    if (!e.dungeonTier) return 0;
    const server = Number(e.server) || 0;
    const global = server > 0 && Math.floor(server / 100) % 10 !== 0;
    return global && now >= STAGE_S2_SINCE && STAGE_S2_GLOBAL[e.dungeonId] ? STAGE_S2_GLOBAL[e.dungeonId] : e.dungeonTier;
  }
  // Les trois records d'un boss, chacun avec son combat et sa date.
  const REC_KINDS = [
    { k: "myDps", lbl: "ton DPS", val: (b) => `${short(b.value)}/s`, tip: "Ouvrir le combat de ton meilleur DPS" },
    { k: "fastest", lbl: "kill le + rapide", val: (b) => dur(b.value), tip: "Ouvrir le combat du kill le plus rapide" },
    { k: "partyDps", lbl: "DPS du groupe", val: (b) => `${short(b.value)}/s`, tip: "Ouvrir le combat du meilleur DPS du groupe" },
  ];
  // ---------- Ma fiche › Mes records : ta courbe de DPS par boss (combats gardés sur ce PC) ----------
  function dpsCurves(name) {
    const me = String(name || "").trim().toLowerCase();
    const by = new Map();
    for (const f of state.fights || []) {
      if (f.isTrain || f.outcome !== "kill" || !(f.myDamage > 0) || !(f.durationMs >= 20_000)) continue;
      if (String(f.myName || "").trim().toLowerCase() !== me) continue;
      const k = `${f.bossName}|${f.dungeonId || 0}`;
      if (!by.has(k)) by.set(k, { boss: f.bossName || "Boss", pts: [] });
      by.get(k).pts.push([f.startTimeMs, f.myDamage / (f.durationMs / 1000)]);
    }
    const groups = [...by.values()].filter((g) => g.pts.length >= 3).sort((a, b) => b.pts.length - a.pts.length).slice(0, 4);
    if (!groups.length) return "";
    const W = 240, H = 64, P = 6;
    const cards = groups.map((g) => {
      const pts = g.pts.sort((a, b) => a[0] - b[0]).slice(-20);
      const ys = pts.map((p) => p[1]);
      const lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || 1;
      const xy = pts.map((p, i) => [P + (i / Math.max(1, pts.length - 1)) * (W - 2 * P), H - P - ((p[1] - lo) / span) * (H - 2 * P)]);
      const avg = (a) => a.reduce((n, x) => n + x, 0) / a.length;
      const n = Math.min(3, Math.floor(ys.length / 2));
      const trend = n ? (avg(ys.slice(-n)) / avg(ys.slice(0, n)) - 1) * 100 : 0;
      const last = xy[xy.length - 1];
      const tcls = trend >= 2 ? "good" : trend <= -2 ? "bad" : "";
      return `<div class="stat curveCard"><span class="lbl">${esc(g.boss)} · ${pts.length} kills</span>
        <b class="${tcls}">${short(ys[ys.length - 1])}/s <small class="subline">${trend >= 0 ? "+" : ""}${Math.round(trend)} % depuis le début</small></b>
        <svg viewBox="0 0 ${W} ${H}" class="spark" role="img" aria-label="DPS sur tes ${pts.length} derniers kills de ${esc(g.boss)}">
          <polyline points="${xy.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ")}" fill="none" stroke="var(--gold)" stroke-width="2" stroke-linejoin="round"/>
          <circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="3.5" fill="var(--gold)"/></svg>
        <small class="subline">de ${short(lo)} à ${short(hi)}/s</small></div>`;
    }).join("");
    return `<div class="card mb14"><h3>Ta courbe <small>ton DPS sur tes derniers kills, par boss</small></h3><div class="stats curves">${cards}</div></div>`;
  }

  function recordsHtml(name, now) {
    readBests();
    if (!state.bests) return loadingBox(null, "de tes records");
    const me = name.toLowerCase();
    const mine = state.bests.filter((e) => String(e.character || "").toLowerCase() === me && (e.myDps || e.fastest || e.partyDps));
    if (!mine.length) return `<div class="card"><div class="empty"><b>Pas encore de record</b>Tue un boss de donjon avec le meter ouvert : ton meilleur DPS, ton kill le plus rapide et le meilleur DPS de ton groupe s'inscrivent ici.</div></div>`;
    const last = (e) => Math.max(...REC_KINDS.map(({ k }) => e[k]?.atMs || 0));
    const isFresh = (b) => !!b && now - (b.atMs || 0) < REC_NEW_MS;
    mine.sort((a, b) => last(b) - last(a));
    const freshBy = Object.fromEntries(REC_KINDS.map(({ k }) => [k, mine.filter((e) => isFresh(e[k])).length]));
    const fresh = mine.filter((e) => REC_KINDS.some(({ k }) => isFresh(e[k]))).length;
    const sub = (t) => `<small class="subline">${t}</small>`;
    const rows = mine.slice(0, 40).map((e) => {
      // La Forge abyssale (raid Ludra, 600081–600083) n'a pas de nom dans les données du jeu.
      const dn = dungeonNames?.[String(e.dungeonId)] || ({ 600081: { name: "Forge abyssale" }, 600082: { name: "Forge abyssale" }, 600083: { name: "Forge abyssale", difficulty: "hard" } })[e.dungeonId];
      const stage = stageOf(e, now);
      const where = [dn?.name, DIFF_FR[dn?.difficulty] || "", stage ? `niveau ${stage}` : ""].filter(Boolean).join(" · ");
      const isNew = REC_KINDS.some(({ k }) => isFresh(e[k]));
      const fightId = e.myDps?.fightId || e.fastest?.fightId || e.partyDps?.fightId || "";
      // Chaque colonne ouvre son propre combat : les trois records viennent
      // souvent de combats différents.
      const cells = REC_KINDS.map(({ k, lbl, val, tip }) => {
        const b = e[k];
        if (!b) return `<span class="v">—${sub(lbl)}</span>`;
        const extra = k === "myDps" && b.job ? ` · ${esc(classFr(b.job))}` : "";
        const star = isFresh(b) ? ` <span class="tGold" title="Battu ces 7 derniers jours">★</span>` : "";
        return `<span class="v" ${b.fightId ? `data-open-fight="${esc(b.fightId)}" title="${tip}" style="cursor:pointer"` : ""}>${val(b)}${star}${sub(lbl + extra)}</span>`;
      }).join("");
      return `<div class="lrow bossRow" style="grid-template-columns:minmax(0,1.4fr) 130px 110px 130px" ${fightId ? `data-open-fight="${esc(fightId)}" title="Ouvrir le combat du record"` : ""}>
        <span class="nm"><b>${esc(e.bossName || "Boss")}${isNew ? ` <span class="pill gold">nouveau</span>` : ""}</b><small>${esc(where || "Donjon")}${e.raid ? " · raid" : ""} · ${when(last(e), now)}</small></span>
        ${cells}</div>`;
    }).join("");
    const split = REC_KINDS.filter(({ k }) => freshBy[k]).map(({ k, lbl }) => `${freshBy[k]} ${lbl}`).join(" · ");
    return `<div class="stats4">
      <div class="stat"><span class="lbl">Boss avec un record</span><b>${mine.length}</b><small>sur ce PC</small></div>
      <div class="stat"><span class="lbl">Records de la semaine</span><b style="color:${fresh ? "var(--gold)" : "var(--tx)"}">${fresh}</b><small>${fresh ? split : "battus ces 7 jours"}</small></div></div>
      <section class="ledger"><header><h3>Tes records</h3><small>du plus récent au plus ancien · ★ battu ces 7 jours · clique sur un chiffre pour ouvrir son combat</small></header>${rows}</section>`;
  }

  const LETTER_COL = { S: "var(--gold)", A: "var(--teal)", B: "#8fcf6a", C: "#e0a24f", D: "var(--red)" };
  function gearHtml(name) {
    const r = siteGet("gear", name);
    const g = r.data;
    if (!g) return loadingBox(r, "de ton équipement (l'armurerie officielle peut prendre quelques secondes)");
    if (g.status !== "ok") return `<div class="card"><div class="empty"><b>Pas de note pour l'instant</b>${g.status === "noclass" ? "Pas encore de build de référence pour ta classe." : "L'armurerie officielle n'a pas encore été lue."}</div></div>`;
    const slots = (g.slots || []).map((sl) => `<div class="lrow gearRow" style="grid-template-columns:40px minmax(0,1fr) 90px 160px 40px">${sl.icon ? `<img class="gIc" src="${esc(sl.icon)}" alt="">` : `<span class="ic">◇</span>`}
      <span class="nm"><b>${esc(sl.name || sl.slot)}</b><small>${esc(sl.group || sl.slot)}${(sl.missing || []).length ? ` · vise « ${esc(sl.missing[0].name)} »` : ""}</small></span>
      <span class="v fw5">+${sl.enchant || 0}${sl.maxEnchant ? `<small style="color:var(--sub);font-weight:400"> / +${sl.maxEnchant}</small>` : ""}</span>
      <span><div class="bar"><i style="width:${sl.score ?? 0}%;background:${LETTER_COL[sl.letter] || "var(--gold)"}"></i></div></span>
      <span class="v" style="color:${LETTER_COL[sl.letter] || "var(--tx)"}">${esc(sl.letter || "—")}</span></div>`).join("");
    const ups = (g.upgrades || []).slice(0, 6).map((u, i) => `<div class="up"><span class="upN">${i + 1}</span><div><b>${esc(u.text)}</b><small>${esc(u.name || u.slot)} · ${esc(u.why)}</small></div></div>`).join("");
    return `<div class="camp"><section class="ledger m0"><header><h3>Tes pièces</h3><small>comparées aux meilleurs ${esc(g.cls || "")}s</small></header>${slots}</section>
      <div><div class="chron gradeBox"><span class="lbl">Note d'équipement</span><div class="grade" style="color:${LETTER_COL[g.letter] || "var(--gold)"}">${esc(g.letter || "—")}</div><b>${g.score ?? "—"} / 100</b>${g.arcanaLetter ? `<div class="note">Arcanes : ${esc(g.arcanaLetter)} (${g.arcanaScore})</div>` : ""}${g.pending ? `<div class="note">${g.pending} pièce${g.pending > 1 ? "s" : ""} encore en lecture</div>` : ""}</div>
      <div class="chron"><h3>À améliorer d'abord</h3>${ups || `<p class="note">Rien d'urgent : ton équipement suit les meilleurs.</p>`}</div></div></div>`;
  }

  // ---------- Classement de la légion ----------
  function pageClassement() {
    const r = siteGet("ranking");
    const bosses = r.data?.bosses || [];
    if (!bosses.length) return page("", "Le classement", "Les meilleurs DPS de la légion, boss par boss et classe par classe.", loadingBox(r, "du classement"));
    const me = myName().toLowerCase();
    const myCls = classFr(state.char?.class || "");
    // Tous les boss, rangés par donjon (et difficulté) : d'abord le donjon, puis ses boss.
    const dkey = (x) => `${x.dungeon || "Autres"}|${x.difficulty || ""}`;
    const dungeons = new Map();
    for (const x of bosses) {
      const k = dkey(x);
      if (!dungeons.has(k)) dungeons.set(k, { k, name: x.dungeon || "Autres", diff: x.difficulty || "", kills: 0, bosses: [] });
      const d = dungeons.get(k); d.kills += x.kills; d.bosses.push(x);
    }
    const dlist = [...dungeons.values()].sort((x, y) => y.kills - x.kills);
    const cur = bosses.find((x) => x.key === state.rkBoss);
    const dk = state.rkDungeon && dungeons.has(state.rkDungeon) ? state.rkDungeon : cur ? dkey(cur) : dlist[0].k;
    const dsel = dungeons.get(dk);
    const key = cur && dkey(cur) === dk ? cur.key : dsel.bosses[0].key;
    const b = bosses.find((x) => x.key === key);
    const chips = `<label class="note rkPick">Donjon <select data-rk-dungeon>${dlist.map((d) => `<option value="${esc(d.k)}"${d.k === dk ? " selected" : ""}>${esc(d.name)}${d.diff ? ` · ${esc(d.diff)}` : ""} (${d.kills})</option>`).join("")}</select></label>
      <div class="chips2 mt8">${dsel.bosses.map((x) => `<button type="button" class="chipBtn${x.key === key ? " isOn" : ""}" data-rk="${esc(x.key)}">${esc(x.bossName)}<small>${x.kills}</small></button>`).join("")}</div>`;
    const classes = (b.classes || []).filter((c) => !state.rkMine || classFr(c.classe) === myCls);
    const cards = classes.map((c) => {
      const cls = classFr(c.classe);
      return `<div class="chron rkCard" style="--c:${CLASS_COLOR[cls] || "var(--gold)"}"><h3><span><span class="cdot" style="display:inline-block;margin-right:8px"></span>${esc(cls)}</span><small class="note">${short(c.best)}/s</small></h3>
        ${c.players.slice(0, 8).map((p) => `<div class="rkRow${p.name.toLowerCase() === me ? " me" : ""}"><span class="rk">${p.rank === 1 ? "♛" : p.rank}</span><span class="nm">${esc(p.name)}</span><span class="rkBar"><i style="width:${p.pct}%"></i></span><span class="v">${short(p.best)}/s</span></div>`).join("")}</div>`;
    }).join("");
    return page("", "Le classement", "Les meilleurs DPS de la légion, boss par boss et classe par classe, avec les combats envoyés par le meter.", `
      <div>${chips}</div>
      <div style="display:flex;align-items:center;gap:12px;margin:12px 0"><b style="font-family:var(--serif);font-size:22px;color:var(--gold2)">${esc(b.bossName)}</b><span class="note">${esc([b.dungeon, b.difficulty].filter(Boolean).join(" · "))} · ${b.kills} kills</span><span class="grow"></span>${myCls ? `<label class="note hstack"><input type="checkbox" data-rk-mine${state.rkMine ? " checked" : ""}>seulement ${esc(myCls)}</label>` : ""}</div>
      <div class="rkGrid">${cards || `<div class="card"><div class="empty">Personne de ta classe sur ce boss.</div></div>`}</div>`);
  }

  // ---------- Légion : membres, activité, fiche de chacun ----------
  const GRADE_ORDER = ["Brigadier général", "Commandant", "Officier d'élite", "Officier", "Soldat"];
  const LEG_SORTS = [["power", "Puissance"], ["gear", "Équipement"], ["dps", "Meilleur DPS"], ["last", "Dernier kill"], ["kills", "Kills (7 j)"], ["name", "Nom"]];
  const nkey = (n) => String(n || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  const ago = (t, now) => { if (!t) return "jamais"; const m = Math.round((now - t) / 60000); return m < 60 ? `il y a ${Math.max(1, m)} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : `il y a ${Math.round(m / 1440)} j`; };
  function pageLegion(now) {
    const c = state.char;
    if (!state.roster && !state.rosterErr) readRoster();
    const act = siteGet("activity").data?.members || {};
    const r = state.roster;
    const power = r?.power || {};
    const pw = (n) => power[n] ?? power[n.toLowerCase()] ?? null;
    const base = r?.roster?.length ? r.roster : (r?.members || []).map((name) => ({ name, cls: "", grade: "" }));
    const rows = base.map((m) => { const a = act[nkey(m.name)] || {}; return { ...m, clsFr: classFr(m.cls), power: pw(m.name), a }; });
    const online = rows.filter((m) => m.a.online).length;
    const kills7 = rows.reduce((n, m) => n + (m.a.kills7 || 0), 0);
    const L = state.leg || (state.leg = { sort: "power", cls: "", grade: "", online: false, sel: null, tab: "prog" });
    const q = state.lq.trim().toLowerCase();
    let list = rows.filter((m) => (!q || `${m.name} ${m.clsFr} ${m.grade}`.toLowerCase().includes(q)) && (!L.cls || m.clsFr === L.cls) && (!L.grade || m.grade === L.grade) && (!L.online || m.a.online));
    const by = { power: (m) => -(m.power || 0), gear: (m) => -(m.a.gear ?? -1), dps: (m) => -(m.a.bestDps || 0), last: (m) => -(m.a.lastKill || 0), kills: (m) => -(m.a.kills7 || 0), name: () => 0 };
    list.sort((x, y) => (y.a.online ? 1 : 0) - (x.a.online ? 1 : 0) || by[L.sort](x) - by[L.sort](y) || x.name.localeCompare(y.name, "fr"));
    const me = nkey(c?.name);
    const classes = [...new Set(rows.map((m) => m.clsFr).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
    const grades = [...new Set(rows.map((m) => m.grade).filter(Boolean))].sort((a, b) => ((GRADE_ORDER.indexOf(a) + 1) || 99) - ((GRADE_ORDER.indexOf(b) + 1) || 99));
    const toolbar = `<div class="legBar">
      <input class="search" id="hubLegionSearch" style="width:200px" placeholder="Chercher un membre" value="${esc(state.lq)}">
      <label class="note">Trier <select data-leg-sort>${LEG_SORTS.map(([k, n]) => `<option value="${k}"${L.sort === k ? " selected" : ""}>${n}</option>`).join("")}</select></label>
      <label class="note">Grade <select data-leg-grade><option value="">tous</option>${grades.map((g) => `<option${L.grade === g ? " selected" : ""}>${esc(g)}</option>`).join("")}</select></label>
      <label class="note hstack"><input type="checkbox" data-leg-online${L.online ? " checked" : ""}>en ligne seulement</label></div>
      <div class="chips2" style="margin:8px 0 12px"><button type="button" class="chipBtn${!L.cls ? " isOn" : ""}" data-leg-cls="">Toutes les classes<small>${rows.length}</small></button>${classes.map((k) => `<button type="button" class="chipBtn${L.cls === k ? " isOn" : ""}" data-leg-cls="${esc(k)}"><span class="cdot" style="--c:${CLASS_COLOR[k] || "var(--mute)"};display:inline-block;margin-right:6px"></span>${esc(k)}<small>${rows.filter((m) => m.clsFr === k).length}</small></button>`).join("")}</div>`;
    const LC = { S: "var(--gold)", A: "var(--teal)", B: "#8fcf6a", C: "#e0a24f", D: "var(--red)" };
    const table = `<section class="ledger m0"><div class="legH"><span></span><span>Membre</span><span>Puissance</span><span>Équip.</span><span>Meilleur DPS</span><span>Kills 7 j</span><span>Dernier kill</span></div>
      ${list.map((m) => `<div class="legR${nkey(m.name) === me ? " meRow" : ""}${L.sel === m.name ? " isOn" : ""}" data-leg-sel="${esc(m.name)}">
        <span class="onl${m.a.online ? " on" : ""}" title="${m.a.online ? "meter lancé" : m.a.seen ? `meter vu ${ago(m.a.seen, now)}` : "pas de meter vu"}"></span>
        <span class="nm"><b>${esc(m.name)}</b><small><span class="cdot" style="--c:${CLASS_COLOR[m.clsFr] || "var(--mute)"};display:inline-block;margin-right:5px"></span>${esc(m.clsFr || "classe inconnue")}${m.grade ? ` · ${esc(m.grade)}` : ""}</small></span>
        <span>${m.power ? fmt(m.power) : "—"}</span>
        <span style="color:${LC[m.a.gearLetter] || "var(--sub)"};font-weight:700">${m.a.gearLetter || "—"}</span>
        <span>${m.a.bestDps ? `${short(m.a.bestDps)}/s` : "—"}</span>
        <span>${m.a.kills7 || "—"}</span>
        <span class="last">${m.a.lastKill ? `${ago(m.a.lastKill, now)}<small>${esc(m.a.lastBoss || "")}</small>` : "<small>aucun</small>"}</span></div>`).join("") || `<div class="lrow"><span class="nm"><b>Personne</b><small>Aucun membre ne correspond.</small></span></div>`}</section>`;
    const side = L.sel ? memberPanel(L.sel, now) : `<div class="chron"><h3>La légion en un coup d'œil</h3>
        <div class="stats2"><div><b class="tTeal">${online}</b><small>meter lancé</small></div><div><b>${rows.length}</b><small>membres</small></div><div><b>${kills7}</b><small>kills en 7 j</small></div></div>
        <p class="note mt10">Clique sur un membre pour voir sa fiche : sa puissance, sa courbe, ses boss et son équipement.</p></div>
      <div class="chron"><h3>Ton profil</h3><b style="font-size:16px">${esc(c?.name || "Personnage inconnu")}</b><div class="note">${esc(classFr(c?.class || ""))}</div>
        <div class="btns mt10">${c?.name ? `<button type="button" class="btn gold" data-leg-sel="${esc(c.name)}">Ma fiche</button>` : ""}<button type="button" class="btn" data-url="${SITE}">Le site</button></div></div>`;
    const body = state.rosterErr && !r
      ? `<div class="card"><div class="empty"><b>Liste indisponible</b>Le site de la légion ne répond pas pour l'instant.<div class="btns center mt10"><button type="button" class="btn" data-roster>Réessayer</button></div></div></div>`
      : !r ? `<div class="card"><div class="empty">Lecture de la liste de la légion…</div></div>`
      : `${toolbar}<div class="camp colsSide380">${table}<div>${side}</div></div>`;
    return page("", "La légion", `${rows.length} membres dans La Chevrerie${online ? ` · ${online} avec le meter lancé` : ""}.`, body);
  }
  function memberPanel(name, now) {
    const L = state.leg;
    const seg = `<div class="seg">${[["prog", "Progression"], ["gear", "Équipement"]].map(([k, n]) => `<button type="button" data-leg-tab="${k}" class="${L.tab === k ? "isOn" : ""}">${n}</button>`).join("")}</div>`;
    return `<div class="chron memberPanel"><h3>${esc(name)} <a data-leg-sel="">fermer ✕</a></h3><div style="display:flex;gap:8px;align-items:center;margin-bottom:10px">${seg}<span class="grow"></span><button type="button" class="btn sm" data-url="${SITE}#joueur/${encodeURIComponent(name)}">site</button></div>
      <div class="mp">${L.tab === "gear" ? gearHtml(name) : progHtml(name, now, nkey(name) !== nkey(myName()))}</div></div>`;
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
    if (state.setTab === "general") body = `<div class="card"><h3>Aion2DpsMeter <small>les mises à jour viennent de notre GitHub</small></h3><div class="body"><div class="kv2"><span>Version</span><b>${esc(state.version || "?")}</b><span>Réglages complets</span><div><button type="button" class="btn" data-settings>Ouvrir les réglages du meter</button></div><span>Dépôt</span><div><button type="button" class="btn" data-url="https://github.com/Neosimka/Aion2DpsMeter/releases">Nouveautés sur GitHub</button></div><span>Premier lancement</span><div><button type="button" class="btn" data-setup="again">Relancer l'assistant</button></div></div></div></div>`;
    else if (state.setTab === "overlays") body = `<div class="card"><h3>Overlays par-dessus le jeu <small>chacun se détache en petite fenêtre</small></h3><div class="rows">${[["events", "Événements", "Failles, invasions, festivals, sièges"], ["bosses", "Boss", "Boss de terrain et boss à horaire fixe"], ["pets", "Familiers", "Radar des monstres à âme"], ["tasks", "Tâches", "Compteurs du jour et de la semaine"], ["loot", "Butin", "Timer de farm"]].map(([k, n, s]) => `<div class="row"><span class="who"><b>${n}</b><small>${s}</small></span><button type="button" class="btn" data-pane="${k}">Détacher</button></div>`).join("")}</div></div>`;
    else body = `<div class="card"><h3>Tes données et les risques</h3><div class="body"><div class="warn"><b>Un outil non officiel, à tes risques.</b> Aion2DpsMeter n'est ni conçu ni approuvé par NCSOFT. Il lit le trafic du jeu sur ton PC, ne modifie jamais le jeu ni sa mémoire et n'envoie rien à ses serveurs.</div>
      <div class="kv2"><span>Reste sur ce PC</span><div>Tes combats, ta checklist, tes familiers, tes réglages et le journal.</div><span>Envoyé au site</span><div>Les combats de boss et de donjon des membres de La Chevrerie, si le partage est activé.</div><span>Mises à jour</span><div>Depuis notre dépôt GitHub uniquement.</div><span>Jamais</span><div>Publicité ou pistage.</div></div></div></div>`;
    return page("", "Réglages", "Version, overlays et confidentialité.", `<div class="setGrid">${nav}${body}</div>`);
  }

  // ---------- montage ----------
  const PAGES = { fiche: pageFiche, classement: pageClassement, gazette: pageGazette, accueil: pageAccueil, combats: pageCombats, checklist: pageChecklist, minuteurs: pageMinuteurs, familiers: pageFamiliers, recharges: (now) => window.A2D_HUB_CD?.page(now) || "", bilans: (now) => window.A2D_HUB_RUN?.page(now) || "", legion: pageLegion, reglages: pageReglages };
  window.A2D_HUB = { render: () => render(), page, char: () => state.char };
  // Pour les tests (tests/hub-pages.test.mjs) : l'état et les pages, sans le DOM.
  if (window.A2D_HUB_TEST) window.A2D_HUB_TEST.hub = { state, PAGES };
  let lastHtml = "";
  function render() {
    const now = Date.now();
    const main = $("#hubMain");
    const keepScroll = main.scrollTop;
    const focus = document.activeElement?.id;
    const html = (PAGES[state.page] || pageAccueil)(now);
    if (html !== lastHtml) { main.innerHTML = html; lastHtml = html; }
    if (state.farmCenter) { state.farmCenter = false; requestAnimationFrame(centerFarm); }
    main.scrollTop = keepScroll;
    if (focus === "hubSearch" || focus === "hubLegionSearch") { const s = $(`#${focus}`); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }
    for (const b of document.querySelectorAll(".sideNav button")) b.classList.toggle("isOn", b.dataset.page === state.page);
    const st = $("#hubState");
    const on = !!state.char?.name && Date.now() - state.charAt < 60_000;
    st.classList.toggle("isOn", on);
    gazetteDot();
    st.querySelector("b").textContent = on ? state.char.name : "Hors jeu";
    st.querySelector("small").textContent = on ? [classFr(state.char.class), state.char.level ? `niv. ${state.char.level}` : ""].filter(Boolean).join(" · ") || "en jeu" : "lance AION 2";
  }
  function go(p) {
    if (p === "checklist") p = "accueil"; // la Routine est maintenant au Campement
    if (!PAGES[p]) return;
    state.page = p;
    store.set("a2d.hubPage", p);
    if (location.hash !== `#${p}`) history.replaceState(null, "", `#${p}`);
    $("#hubMain").scrollTop = 0;
    if (p === "combats") readFights().then(render);
    if (p === "minuteurs") readFeed().then(render);
    if (p === "familiers") { readPets().then(render); readMarket().then(render); readWhere().then(render); }
    if (p === "legion") readRoster();
    if (p === "gazette") readGazette();
    render();
  }

  window.addEventListener("storage", (e) => { if (e.key === FAV_KEY) { tlCache = null; render(); } });

  document.addEventListener("click", (e) => {
    const su = e.target.closest("[data-setup]");
    if (su) {
      const v = su.dataset.setup;
      if (v === "done") store.set(SETUP_KEY, "1");
      else if (v === "later") setupLater = true;
      else if (v === "again") { store.set(SETUP_KEY, "0"); setupLater = false; go("accueil"); return; }
      render();
      return;
    }
    const t = e.target.closest("[data-fnpc],[data-fzoom],[data-pgenus],[data-leg-sel],[data-leg-cls],[data-leg-online],[data-leg-tab],[data-fiche],[data-rk],[data-rk-mine],[data-gz],[data-gz-retry],[data-gz-noise],[data-art],[data-roster],[data-page],[data-go],[data-agenda],[data-filter],[data-fight],[data-open-fight],[data-open-history],[data-url],[data-settings],[data-pane],[data-set],[data-check]");
    if (!t) return;
    const d = t.dataset;
    if (d.fnpc) { const n = Number(d.fnpc); state.farmNpc = state.farmNpc === n ? null : n; if (state.farmNpc && state.farmZoom < 2.25) state.farmZoom = 2.25; state.farmCenter = true; render(); return; }
    if (d.fzoom) { state.farmZoom = Math.max(1, Math.min(4, state.farmZoom * (d.fzoom === "1" ? 1.5 : 1 / 1.5))); state.farmCenter = true; render(); return; }
    if ("pgenus" in d) { state.petGenus = d.pgenus; render(); return; }
    if ("legSel" in d) { state.leg.sel = d.legSel && d.legSel !== state.leg.sel ? d.legSel : null; render(); return; }
    if ("legCls" in d) { state.leg.cls = d.legCls; render(); return; }
    if ("legOnline" in d) { state.leg.online = t.checked; render(); return; }
    if (d.legTab) { state.leg.tab = d.legTab; render(); return; }
    if (d.fiche) { state.ficheTab = d.fiche; render(); return; }
    if (d.rk) { state.rkBoss = d.rk; render(); return; }
    if ("rkMine" in d) { state.rkMine = t.checked; render(); return; }
    if (d.gz) { state.gz = d.gz; state.openArt = null; render(); return; }
    if ("gzRetry" in d) { state.newsErr = false; readGazette(); return; }
    if ("gzNoise" in d) { state.hideRestrict = t.checked; render(); return; }
    if (d.art) { state.openArt = d.art; render(); return; }
    if ("roster" in d) { state.rosterErr = false; readRoster(); return; }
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
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.matches("[data-farm-map]")) { state.farmMap = Number(t.value); state.farmNpc = null; state.farmZoom = 1; render(); return; }
    if (t.matches("[data-week-remind]")) { window.A2dWeek?.setRemindHours(t.value); render(); return; }
    if (t.matches("[data-rk-dungeon]")) { state.rkDungeon = t.value; state.rkBoss = null; render(); return; }
    if (t.matches("[data-leg-sort]")) { state.leg.sort = t.value; render(); }
    else if (t.matches("[data-leg-grade]")) { state.leg.grade = t.value; render(); }
  });
  document.addEventListener("input", (e) => {
    if (e.target.id === "hubSearch") { state.q = e.target.value; render(); }
    else if (e.target.id === "hubLegionSearch") { state.lq = e.target.value; render(); }
  });
  window.addEventListener("storage", (e) => { if (e.key === CHECK_KEY) render(); });
  window.addEventListener("hashchange", () => { const p = location.hash.slice(1); if (p !== state.page) go(p); });
  window.__TAURI__?.event?.listen?.("a2d-hub-page", (e) => go(String(e.payload || "")));

  const start = (location.hash || "").slice(1) || store.get("a2d.hubPage") || "accueil";
  state.page = PAGES[start] && start !== "checklist" ? start : "accueil";
  invoke("get_app_version").then((v) => { state.version = v; }).catch(() => {});
  setInterval(readGazette, 30 * 60_000);
  Promise.allSettled([readChar(), readFights(), readPets(), readGazette(), readMarket(), readLoot()]).then(() => { readFeed().then(render); render(); });
  render();
  setInterval(() => { readChar().then(render); }, 10_000);
  setInterval(() => { readFights(); readPets(); readMarket(); readLoot(); }, 30_000);
  setInterval(() => { if (state.page === "minuteurs") readFeed(); }, 60_000);
  // Les comptes à rebours : chaque seconde sur le Campement et l'Horloge seulement.
  setInterval(() => {
    if (document.hidden) return;
    // Une liste déroulante ouverte (le rappel de la semaine) se refermerait.
    const typing = ["hubSearch", "hubLegionSearch"].includes(document.activeElement?.id) || document.activeElement?.tagName === "SELECT";
    if (!typing && (state.page === "accueil" || state.page === "minuteurs")) render();
  }, 1000);
  setInterval(() => { if (!document.hidden && state.page !== "accueil" && state.page !== "minuteurs") render(); }, 15_000);
})();
