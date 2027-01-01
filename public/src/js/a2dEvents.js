// Aion2DpsMeter : panneau « Événements » de l'overlay.
//
// Le bouton calendrier de l'en-tête remplace la liste des joueurs par :
//  - Événements : Failles spatio-temporelles, Invasions dimensionnelles,
//    Festival des Shugos, Siège d'artefact, boss programmés, réinitialisations ;
//  - Boss de terrain : en vie (avec PV), réapparition imminente, à venir.
//
// Horaires : tables du jeu (a2dEventsData.js, repris d'Event Timers d'A2Tools,
// GPL-3.0), à l'heure du serveur (chaque région a son fuseau). Boss de terrain :
// le flux que les meters des joueurs publient sur a2tools.app.
(() => {
  const DATA = window.A2D_EVENTS_DATA;
  if (!DATA) return;

  // Fuseau de chaque région Global, par le 2e chiffre du numéro de serveur.
  const REGIONS = { 1: "America/New_York", 2: "America/Los_Angeles", 3: "Europe/Berlin", 4: "America/Sao_Paulo", 5: "Asia/Seoul" };
  const FEED_EVERY_MS = 60_000;
  const WINDOW_MS = 10 * 60_000; // boss « réapparition imminente » jusqu'à 10 min après l'heure prévue
  const SOON_MS = 15 * 60_000;
  const LAST_SERVER_KEY = "a2d.lastServer";
  const TAB_KEY = "a2d.eventsTab";
  const SHIFT_KEY = "a2d.bossShift"; // correction des timers de boss, en secondes
  // L'horloge du PC peut dériver : écart avec l'heure du serveur des timers.
  let skew = 0;
  const nowMs = () => Date.now() + skew;

  const invoke = (cmd, args) => window.__TAURI__?.core?.invoke?.(cmd, args);
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  };
  const text = (k) => DATA.text[k]?.fr ?? DATA.text[k]?.en ?? "";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  let serverId = Number(store.get(LAST_SERVER_KEY)) || 0;
  let feed = null; // { server, bosses, at, error }
  let feedTimer = null;
  let tickTimer = null;
  let open = false;
  // Fenêtre d'un onglet détaché (a2d-pane.html) : cet onglet seulement.
  const PANE = window.A2_VIEW === "pane" ? window.A2D_PANE_TAB : null;
  const IS_MAIN = !PANE && (window.A2_VIEW === undefined || window.A2_VIEW === "main");
  const TABS = ["events", "bosses", "pets", "tasks", "loot"];
  let tab = PANE || (["bosses", "pets", "tasks", "loot"].includes(store.get(TAB_KEY)) ? store.get(TAB_KEY) : "events");

  // ---------- onglets détachés ----------
  // La liste vit dans localStorage, partagé par le meter et les fenêtres détachées.
  const PANES_KEY = "a2d.panes";
  const detached = () => { try { const v = JSON.parse(localStorage.getItem(PANES_KEY) || "[]"); return Array.isArray(v) ? v.filter((t) => TABS.includes(t)) : []; } catch { return []; } };
  const saveDetached = (list) => store.set(PANES_KEY, JSON.stringify([...new Set(list)]));
  function detach(t) {
    if (!TABS.includes(t)) return;
    saveDetached([...detached(), t]);
    invoke("a2d_pane_show", { tab: t, on: true })?.catch?.(() => {});
    render();
    resize();
  }
  function attach(t) {
    saveDetached(detached().filter((x) => x !== t));
    invoke("a2d_pane_show", { tab: t, on: false })?.catch?.(() => {});
    if (!PANE) { render(); resize(); }
  }

  // ---------- alertes ----------
  // Une cloche par ligne : son + popup quelques minutes avant le début.
  const ALERTS_KEY = "a2d.alerts";
  const LEAD_KEY = "a2d.alertLead";
  const FIRED_KEY = "a2d.alertsFired";
  const LEADS = [1, 3, 5, 10, 15];
  const readJson = (k, d) => { try { return JSON.parse(store.get(k) || "") ?? d; } catch { return d; } };
  const alerts = new Set(readJson(ALERTS_KEY, []));
  let lead = LEADS.includes(Number(store.get(LEAD_KEY))) ? Number(store.get(LEAD_KEY)) : 10;
  const fired = new Set(readJson(FIRED_KEY, []).slice(-300));
  const saveAlerts = () => store.set(ALERTS_KEY, JSON.stringify([...alerts]));
  const hasBossAlerts = () => [...alerts].some((k) => k.startsWith("boss:"));
  const BELL = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>';

  const region = () => (serverId >= 1000 ? Number(String(serverId)[1]) : 3); // Europe par défaut
  const side = () => (serverId >= 1000 ? (String(serverId)[0] === "1" ? "elyos" : String(serverId)[0] === "2" ? "asmodian" : null) : null);
  const timeZone = () => REGIONS[region()] || "Europe/Berlin";

  // ---------- heures (repris d'Event Timers) ----------
  const partsIn = (tz, ms) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric",
      hour: "numeric", minute: "numeric", second: "numeric", weekday: "short",
    }).formatToParts(new Date(ms));
    const get = (type) => parts.find((p) => p.type === type)?.value;
    return {
      y: Number(get("year")), m: Number(get("month")), d: Number(get("day")),
      h: Number(get("hour")), mi: Number(get("minute")), s: Number(get("second")),
      wd: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday")),
    };
  };
  const offsetAt = (tz, ms) => {
    const p = partsIn(tz, ms);
    return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000;
  };
  const wallToMs = (tz, y, m, d, minutes) => {
    const guess = Date.UTC(y, m - 1, d, 0, minutes);
    const first = guess - offsetAt(tz, guess);
    return guess - offsetAt(tz, first);
  };
  // Prochaine (ou actuelle) séance d'un événement : { start, end }.
  const nextOf = (ev, tz, now) => {
    const zone = ev.utc ? "UTC" : tz;
    const runMs = ev.enter ? ev.enter * 1000 : (ev.minutes || 0) * 60_000;
    let best = null;
    for (let back = -1; back <= 8; back++) {
      const p = partsIn(zone, now + back * 86_400_000);
      if (!ev.days.includes(p.wd)) continue;
      for (const start of ev.starts) {
        const at = wallToMs(zone, p.y, p.m, p.d, start);
        const end = at + runMs;
        if ((runMs ? end : at) <= now) continue;
        if (!best || at < best.start) best = { start: at, end };
      }
    }
    return best;
  };

  const span = (ms) => {
    const s = Math.max(0, Math.round(ms / 1000));
    if (s >= 86_400) return `${Math.floor(s / 86_400)} j ${Math.floor((s % 86_400) / 3600)} h`;
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
  };
  const ago = (ms) => {
    const min = Math.max(0, Math.round(ms / 60_000));
    return min >= 120 ? `${Math.round(min / 60)} h` : `${min} min`;
  };
  const clock = (ms, now) => {
    const d = new Date(ms);
    const sameDay = new Date(now).toDateString() === d.toDateString();
    return d.toLocaleString("fr-FR", sameDay ? { hour: "2-digit", minute: "2-digit" } : { weekday: "short", hour: "2-digit", minute: "2-digit" });
  };

  // ---------- rendu ----------
  const panel = () => document.querySelector(".a2dEvents");
  const meter = () => document.querySelector(".meter");
  const resize = () => requestAnimationFrame(() => window.javaBridge?.updateOverlaySize?.());

  // Téléporteur le plus proche d'un boss (a2dTeleportsData.js), pour la faction du serveur ;
  // les deux factions si elle n'est pas connue. Un boss programmé peut avoir plusieurs points.
  const TP = window.A2D_TELEPORTS || { bosses: {}, names: {} };
  const tpName = (n) => TP.names[n]?.fr || TP.names[n]?.en || "";
  function teleportText(key, s) {
    const list = TP.bosses[String(key)];
    if (!list?.length) return "";
    // Regroupés par boss : un boss programmé peut apparaître à plusieurs endroits.
    const groups = new Map();
    for (const e of list) {
      const who = list.length > 1 && e.boss ? text(e.boss) || TP.bossNames?.[e.boss]?.fr || TP.bossNames?.[e.boss]?.en || "" : "";
      if (!groups.has(who)) groups.set(who, []);
      const g = groups.get(who);
      for (const [c, label] of [["e", "Élyséens"], ["a", "Asmodiens"]]) {
        if (!e[c] || (s && (s === "elyos") !== (c === "e"))) continue;
        const [num, n, dist] = e[c];
        const t = `${num ? `n° ${num} ` : ""}${tpName(n)} (${dist} m)${s ? "" : ` · ${label}`}`;
        if (!g.includes(t)) g.push(t);
      }
    }
    const parts = [...groups].filter(([, g]) => g.length).map(([who, g]) => `${who ? `${who} : ` : ""}${g.join(" ou ")}`);
    return parts.length ? `Téléporteur : ${parts.join(" ; ")}` : "";
  }

  const row = ({ name, where, countdown, at, cls = "", hp = null, alert = "", tp = "" }) =>
    `<li class="a2dEvRow ${cls}"${hp != null ? ` style="--hp:${Math.max(0, Math.min(100, hp))}%"` : ""}>
      ${alert ? `<button type="button" class="a2dEvBell${alerts.has(alert) ? " isOn" : ""}" data-alert="${esc(alert)}" title="${alerts.has(alert) ? "Alerte activée : clique pour l'enlever" : `M'alerter ${lead} min avant`}">${BELL}</button>` : ""}
      <span class="a2dEvWho"><b>${esc(name)}</b>${where ? `<small>${esc(where)}</small>` : ""}${tp ? `<small class="a2dEvTp">${esc(tp)}</small>` : ""}</span>
      <span class="a2dEvWhen"><b>${esc(countdown)}</b><small>${esc(at)}</small></span>
    </li>`;

  // Boss à horaire fixe (Abysses) : rangés dans l'onglet Boss, pas dans Événements.
  const isBossEvent = (ev) => ev.kind === "boss";
  const renderEvents = (now) => eventRows(now, (ev) => !isBossEvent(ev));

  function eventRows(now, keep, asItems = false) {
    const tz = timeZone();
    const s = side();
    const list = DATA.events
      .filter(keep)
      .filter((ev) => !ev.side || !s || ev.side === s)
      .map((ev) => ({ ev, next: nextOf(ev, tz, now) }))
      .filter((x) => x.next)
      .sort((a, b) => a.next.start - b.next.start);
    // Sans faction connue, les deux versions d'un même événement : une seule ligne.
    const seen = new Set();
    const rows = [];
    for (const { ev, next } of list) {
      const key = ev.id.replace(/-(elyos|asmodian)$/, "");
      if (seen.has(key)) continue;
      seen.add(key);
      const running = next.start <= now;
      const where = (ev.where || []).map(text).filter(Boolean).join(", ");
      const html = row({
        name: text(ev.name) || ev.id,
        where,
        countdown: running ? `en cours · ${span(next.end - now)}` : `dans ${span(next.start - now)}`,
        at: running ? "maintenant" : clock(next.start, now),
        cls: running ? "isLive" : next.start - now <= SOON_MS ? "isSoon" : "",
        alert: `ev:${key}`,
        tp: teleportText(ev.id, s),
      });
      // Pour la liste unique des boss : en cours d'abord, puis par heure.
      rows.push(asItems ? { rank: running ? 0 : 2, at: running ? next.end : next.start, html } : html);
    }
    return asItems ? rows : rows.join("");
  }

  // Le flux annonce les boss 30 s trop tard (constaté en jeu le 2026-10-24) : −30 s par défaut.
  const DEFAULT_SHIFT = -30;
  let shift = (() => { const raw = store.get(SHIFT_KEY); const v = Number(raw); return raw != null && raw !== "" && Number.isFinite(v) && Math.abs(v) <= 120 ? v : DEFAULT_SHIFT; })();
  function setShift(v) {
    shift = Math.max(-120, Math.min(120, Math.round(v)));
    store.set(SHIFT_KEY, String(shift));
  }
  function shiftRow() {
    const sign = shift > 0 ? `+${shift}` : `${shift}`;
    return `<li class="a2dBossShift"><span>Correction des timers${Math.abs(skew) >= 2000 ? `<small>horloge du PC corrigée de ${Math.round(skew / 1000)} s</small>` : ""}</span>
      <span class="a2dCubeOpts"><button type="button" class="a2dCubeOpt" data-boss-shift="-30">−30</button><button type="button" class="a2dCubeOpt" data-boss-shift="-5">−5</button><b>${shift ? `${sign} s` : "0 s"}</b><button type="button" class="a2dCubeOpt" data-boss-shift="5">+5</button><button type="button" class="a2dCubeOpt" data-boss-shift="30">+30</button></span></li>`;
  }

  // Aion2DpsMeter : tous les boss dans une seule liste (plus de « Abysses »,
  // « En vie », « À venir »…) : en vie ou en cours d'abord, puis par heure.
  function renderBosses(now) {
    return renderFieldBosses(now, eventRows(now, isBossEvent, true));
  }

  function renderFieldBosses(now, extra = []) {
    if (!serverId) return `<li class="a2dEvNote">Connecte-toi en jeu une fois : le meter saura ton serveur et affichera ses boss.</li>`;
    const s = side();
    const bosses = Object.entries(DATA.fieldBosses)
      .filter(([, b]) => !b.side || !s || b.side === s)
      .map(([id, b]) => {
        const t = feed && feed.server === serverId ? feed.bosses?.[id] || null : null;
        const next = t?.state === "dead" && t.nextSpawn ? t.nextSpawn * 1000 + shift * 1000 : null;
        const group = t?.state === "up" ? "up" : !next ? "unknown" : next <= now ? (now - next <= WINDOW_MS ? "window" : "unknown") : "upcoming";
        return { id, b, t, next, group };
      });
    const order = { up: 0, window: 1, upcoming: 2, unknown: 3 };
    bosses.sort((x, y) => order[x.group] - order[y.group]
      || (x.group === "up" ? (x.t.hp ?? 101) - (y.t.hp ?? 101) : 0)
      || (x.next || 0) - (y.next || 0));
    const items = [...extra];
    let unknown = 0;
    for (const { id, b, t, next, group } of bosses) {
      if (group === "unknown") { unknown++; continue; }
      let html = "";
      const name = `${text(b.name) || "Boss"}${b.level ? ` · niv. ${b.level}` : ""}`;
      const where = text(b.where);
      const tp = teleportText(id, s || b.side);
      if (group === "up") {
        const hp = t.hp != null && t.hpAt ? t.hp : null;
        html += row({
          name, where,
          countdown: hp != null ? `${Math.round(hp)} % PV` : "en vie",
          at: t.upSince ? `depuis ${ago(now - t.upSince * 1000)}` : t.reportedAt ? `vu il y a ${ago(now - t.reportedAt * 1000)}` : "",
          cls: "isLive", hp, alert: `boss:${id}`, tp,
        });
      } else if (group === "window") {
        html += row({ name, where, countdown: `prévu il y a ${ago(now - next)}`, at: clock(next, now), cls: "isSoon", alert: `boss:${id}`, tp });
      } else {
        html += row({ name, where, countdown: `dans ${span(next - now)}`, at: clock(next, now), cls: next - now <= SOON_MS ? "isSoon" : "", alert: `boss:${id}`, tp });
      }
      items.push({ rank: group === "up" ? 0 : group === "window" ? 1 : 2, at: group === "up" ? (t.hp ?? 101) : next, html });
    }
    items.sort((x, y) => x.rank - y.rank || x.at - y.at);
    const html = items.map((i) => i.html).join("");
    let note = "";
    if (feed?.error) note = "Impossible de lire les timers pour le moment.";
    else if (!feed) note = "Lecture des timers…";
    else if (!html) note = "Aucun timer connu pour ce serveur en ce moment.";
    if (unknown) note += `${note ? " " : ""}${unknown} boss sans information récente.`;
    return `${shiftRow()}${html}${note ? `<li class="a2dEvNote">${esc(note)}</li>` : ""}`;
  }

  function render() {
    const el = panel();
    if (!el || !open) return;
    const now = nowMs();
    const serverName = serverId ? DATA.servers[String(serverId)] || `serveur ${serverId}` : "";
    const serverClock = new Date(now).toLocaleTimeString("fr-FR", { timeZone: timeZone(), hour: "2-digit", minute: "2-digit" });
    el.querySelector(".a2dEvServer").textContent = `${serverName ? `${serverName} · ` : ""}heure serveur ${serverClock}`;
    if (!PANE) {
      const out = detached();
      if (out.includes(tab)) tab = TABS.find((t) => !out.includes(t)) || tab;
      el.querySelectorAll(".a2dEvTab").forEach((b) => { b.hidden = out.includes(b.dataset.tab); });
      el.classList.toggle("isAllDetached", out.length >= TABS.length);
      if (out.length >= TABS.length) {
        el.querySelector(".a2dEvList").innerHTML = `<li class="a2dEvNote">Tous les onglets sont détachés : remets-en un avec ↩ dans sa fenêtre.</li>`;
        return;
      }
    }
    el.querySelectorAll(".a2dEvTab").forEach((b) => b.classList.toggle("isActive", b.dataset.tab === tab));
    el.querySelector('.a2dEvTab[data-tab="loot"]')?.classList.toggle("isRunning", !!window.A2dLoot?.running?.());
    el.classList.toggle("isPets", tab === "pets" || tab === "tasks" || tab === "loot");
    el.querySelector(".a2dEvList").innerHTML = tab === "bosses" ? renderBosses(now)
      : tab === "pets" ? (window.A2dPets?.render?.() ?? "")
      : tab === "tasks" ? (window.A2dTasks?.render?.() ?? "")
      : tab === "loot" ? (window.A2dLoot?.render?.() ?? "") : renderEvents(now);
    const foot = el.querySelector(".a2dEvFoot");
    if (foot && !foot.dataset.ready) {
      foot.dataset.ready = "1";
      foot.innerHTML = `<label>${BELL}<span>Alerte</span>
          <select class="a2dEvLead">${LEADS.map((m) => `<option value="${m}">${m} min avant</option>`).join("")}</select></label>
        <span class="a2dEvCount"></span>
        <button type="button" class="a2dEvTest">Tester</button>
        <div class="a2dEvSound">
          <label title="Le son joué avec chaque alerte">🔊 <select class="a2dEvSoundSel">${Object.entries(SOUNDS).map(([v, n]) => `<option value="${v}">${n}</option>`).join("")}</select></label>
          <input type="range" class="a2dEvVol" min="0" max="100" step="5" title="Volume des alertes" aria-label="Volume des alertes">
          <span class="a2dEvVolVal"></span>
        </div>`;
      const sel = foot.querySelector(".a2dEvSoundSel");
      const vol = foot.querySelector(".a2dEvVol");
      const volVal = foot.querySelector(".a2dEvVolVal");
      const showVol = () => { volVal.textContent = sound === "off" ? "" : `${volume} %`; vol.disabled = sound === "off"; };
      sel.value = sound;
      vol.value = String(volume);
      showVol();
      sel.addEventListener("change", () => {
        sound = SOUNDS[sel.value] ? sel.value : "chime";
        store.set(SOUND_KEY, sound);
        showVol();
        chime();
      });
      vol.addEventListener("input", () => { volume = Number(vol.value) || 0; store.set(VOL_KEY, String(volume)); showVol(); });
      vol.addEventListener("change", () => chime());
      foot.querySelector(".a2dEvLead").value = String(lead);
      foot.querySelector(".a2dEvLead").addEventListener("change", (e) => {
        lead = Number(e.target.value) || 10;
        store.set(LEAD_KEY, String(lead));
        unlockAudio();
        render();
      });
      foot.querySelector(".a2dEvTest").addEventListener("click", () => {
        unlockAudio();
        notify({ title: "Faille spatio-temporelle", detail: `commence dans ${lead} min · exemple d'alerte` });
      });
    }
    if (foot) foot.querySelector(".a2dEvCount").textContent = alerts.size ? `${alerts.size} alerte${alerts.size > 1 ? "s" : ""} active${alerts.size > 1 ? "s" : ""}` : "Clique sur une cloche";
  }

  // ---------- son ----------
  let audio = null;
  function unlockAudio() {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === "suspended") audio.resume();
    } catch {}
  }
  // Sons fabriqués sur place (aucun fichier son), au choix, avec leur volume.
  const SOUND_KEY = "a2d.alertSound";
  const VOL_KEY = "a2d.alertVolume";
  const SOUNDS = { chime: "Carillon", bell: "Cloche", beep: "Bip", harp: "Harpe", off: "Aucun son" };
  let sound = SOUNDS[store.get(SOUND_KEY)] ? store.get(SOUND_KEY) : "chime";
  let volume = Math.max(0, Math.min(100, Number(store.get(VOL_KEY) ?? 60)));
  if (!Number.isFinite(volume)) volume = 60;
  // Une note : fréquence, départ, durée, forme d'onde, force (0 à 1).
  function note(f, d, len, type, peak) {
    const t0 = audio.currentTime + 0.02 + d;
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = type;
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
    o.connect(g).connect(audio.destination);
    o.start(t0);
    o.stop(t0 + len + 0.05);
  }
  function chime(kind = sound, vol = volume) {
    if (kind === "off" || vol <= 0) return;
    unlockAudio();
    if (!audio) return;
    const k = (vol / 100) * 0.6; // 60 % = l'ancien volume
    if (kind === "bell") {
      // une cloche : la note et ses harmoniques, qui s'éteignent lentement
      [[660, 1], [1320, 0.45], [1980, 0.22], [2640, 0.12]].forEach(([f, p]) => note(f, 0, 2.2, "sine", k * p));
    } else if (kind === "beep") {
      [0, 0.18].forEach((d) => note(1046.5, d, 0.12, "square", k * 0.35));
    } else if (kind === "harp") {
      [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((f, i) => note(f, i * 0.07, 1.1, "triangle", k * 0.8));
    } else {
      [[880, 0], [1174.66, 0.16], [1567.98, 0.32]].forEach(([f, d]) => note(f, d, 0.9, "sine", k));
    }
  }

  // ---------- popup ----------
  function notify({ title, detail }) {
    chime();
    const m = meter();
    if (!m) return;
    const toast = document.createElement("div");
    toast.className = "a2dToast";
    toast.innerHTML = `<span class="a2dToastIcon">${BELL}</span>
      <span class="a2dToastText"><b>${esc(title)}</b><small>${esc(detail)}</small></span>
      <button type="button" class="a2dToastClose" aria-label="Fermer">×</button>`;
    const header = m.querySelector(".header");
    header ? header.after(toast) : m.prepend(toast);
    const close = () => { toast.remove(); resize(); };
    toast.querySelector(".a2dToastClose").addEventListener("click", close);
    setTimeout(close, 30_000);
    // Sans quoi la fenêtre reste à sa taille et coupe le popup.
    resize();
  }

  // ---------- vérification des alertes (toutes les 5 s, panneau ouvert ou non) ----------
  function checkAlerts() {
    if (!alerts.size) return;
    const now = nowMs();
    const leadMs = lead * 60_000;
    const due = [];
    const tz = timeZone();
    const s = side();
    for (const ev of DATA.events) {
      if (ev.side && s && ev.side !== s) continue;
      const key = `ev:${ev.id.replace(/-(elyos|asmodian)$/, "")}`;
      if (!alerts.has(key)) continue;
      const next = nextOf(ev, tz, now);
      if (next) due.push({ key, start: next.start, verb: "commence", title: text(ev.name) || ev.id, where: (ev.where || []).map(text).filter(Boolean)[0] || "" });
    }
    if (feed && feed.server === serverId) {
      for (const [id, b] of Object.entries(DATA.fieldBosses)) {
        const key = `boss:${id}`;
        const t = feed.bosses?.[id];
        if (!alerts.has(key) || t?.state !== "dead" || !t.nextSpawn) continue;
        due.push({ key, start: t.nextSpawn * 1000 + shift * 1000, verb: "apparaît", title: text(b.name) || "Boss de terrain", where: text(b.where) });
      }
    }
    for (const d of due) {
      const left = d.start - now;
      const firedKey = `${d.key}@${d.start}`;
      if (left > leadMs || left < -60_000 || fired.has(firedKey)) continue;
      fired.add(firedKey);
      store.set(FIRED_KEY, JSON.stringify([...fired].slice(-300)));
      const when = left > 30_000 ? `${d.verb} dans ${Math.round(left / 60_000)} min` : `${d.verb} maintenant`;
      notify({ title: d.title, detail: `${when} · ${clock(d.start, now)}${d.where ? ` · ${d.where}` : ""}` });
    }
  }

  async function readCharacter() {
    try {
      const c = await invoke("a2d_character");
      const id = Number(c?.serverId);
      if (id >= 1000 && id !== serverId) {
        serverId = id;
        store.set(LAST_SERVER_KEY, String(id));
        feed = null;
      }
    } catch {}
  }

  async function readFeed() {
    clearTimeout(feedTimer);
    feedTimer = setTimeout(readFeed, FEED_EVERY_MS);
    if ((!open && !hasBossAlerts()) || !serverId) return;
    try {
      const data = await invoke("a2d_boss_timers", { server: serverId });
      feed = { server: serverId, bosses: data?.bosses || {}, at: Date.now(), error: false };
    } catch {
      feed = { server: serverId, bosses: feed?.server === serverId ? feed.bosses : {}, at: Date.now(), error: true };
    }
    if (open) {
      render();
      resize();
    }
  }

  async function setOpen(next) {
    open = next;
    meter()?.classList.toggle("a2dEventsOpen", open);
    document.querySelector(".a2dEventsBtn")?.classList.toggle("isActive", open);
    clearInterval(tickTimer);
    clearTimeout(feedTimer);
    if (open) {
      render();
      resize();
      tickTimer = setInterval(render, 1000);
      await readCharacter();
      render();
      resize();
      readFeed();
    } else {
      resize();
      if (hasBossAlerts()) readFeed();
    }
  }

  function init() {
    const btn = document.querySelector(".a2dEventsBtn");
    const el = panel();
    if (!el || (!btn && !PANE)) return;
    if (btn) {
      btn.setAttribute("data-no-drag", "true");
      btn.addEventListener("click", () => {
        if (window._dpsApp?.isWindowDragging) return;
        setOpen(!open);
      });
      btn.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(!open); }
      });
    }
    if (!PANE) {
      // ⧉ : l'onglet affiché part dans sa propre fenêtre.
      const top = el.querySelector(".a2dEvTop");
      const d = document.createElement("button");
      d.type = "button";
      d.className = "a2dEvDetach";
      d.title = "Détacher cet onglet dans sa fenêtre";
      d.setAttribute("aria-label", d.title);
      d.setAttribute("data-no-drag", "true");
      d.textContent = "⧉";
      d.addEventListener("click", () => detach(tab));
      top?.querySelector(".a2dEvTabs")?.after(d);
    }
    el.querySelector(".a2dEvList").addEventListener("click", (e) => {
      const bs = e.target.closest("[data-boss-shift]");
      if (bs) { setShift(shift + Number(bs.dataset.bossShift)); render(); return; }
      const tk = e.target.closest("[data-task]");
      if (tk) { window.A2dTasks?.toggle?.(tk.dataset.task); render(); return; }
      const lt = e.target.closest("[data-loot]");
      if (lt) { window.A2dLoot?.action?.(lt.dataset.loot, lt.dataset); render(); return; }
      const pv = e.target.closest("[data-pet-view]");
      if (pv) { window.A2dPets?.setView?.(pv.dataset.petView); render(); return; }
      const cb = e.target.closest("[data-cube-north],[data-cube-demo]");
      if (cb) { window.A2dPets?.cubeAction?.(cb).then(render); return; }
      const pc = e.target.closest("[data-pet-capture]");
      if (pc) { window.A2dPets?.captureAction?.(pc.dataset.petCapture).then(() => window.A2dPets?.poll?.()).then(render); return; }
      const bell = e.target.closest(".a2dEvBell");
      if (!bell) return;
      if (bell.dataset.pet) {
        unlockAudio();
        window.A2dPets?.toggle?.(bell.dataset.pet);
        render();
        return;
      }
      unlockAudio();
      const key = bell.dataset.alert;
      if (alerts.has(key)) alerts.delete(key); else alerts.add(key);
      saveAlerts();
      if (key.startsWith("boss:") && hasBossAlerts()) readFeed();
      render();
    });
    // Les alertes sonnent depuis le meter seulement (pas en double dans les fenêtres détachées).
    if (!PANE) setInterval(checkAlerts, 5000);
    const syncClock = async () => {
      try {
        const t = await invoke("a2d_server_clock");
        const d = Number(t) - Date.now();
        // Une heure plausible seulement (moins d'une heure d'écart).
        if (Number(t) > 1.6e12 && Math.abs(d) < 3_600_000) skew = d;
      } catch {}
    };
    syncClock();
    setInterval(syncClock, 10 * 60_000);
    // Windows ne laisse jouer un son qu'après une action dans la fenêtre : le
    // premier clic (ou touche) dans le meter débloque le son des alertes.
    const unlockOnce = () => unlockAudio();
    document.addEventListener("pointerdown", unlockOnce, { capture: true, passive: true });
    document.addEventListener("keydown", unlockOnce, { capture: true });
    // Le serveur (heure, faction, boss) même panneau fermé, pour les alertes.
    readCharacter().then(() => { if (hasBossAlerts()) readFeed(); });
    setInterval(readCharacter, 5 * 60_000);
    el.querySelectorAll(".a2dEvTab").forEach((b) => b.addEventListener("click", () => {
      if (PANE) return;
      tab = b.dataset.tab;
      store.set(TAB_KEY, tab);
      if (tab === "tasks") window.A2dTasks?.read?.().then(render);
      render();
      resize();
    }));
    // Réglages changés dans une autre fenêtre (meter ou onglet détaché).
    window.addEventListener("storage", (e) => {
      if (e.key === ALERTS_KEY) {
        alerts.clear();
        for (const k of readJson(ALERTS_KEY, [])) alerts.add(k);
        if (hasBossAlerts()) readFeed();
      } else if (e.key === LEAD_KEY && LEADS.includes(Number(e.newValue))) lead = Number(e.newValue);
      else if (e.key === SHIFT_KEY && Number.isFinite(Number(e.newValue))) shift = Number(e.newValue);
      else if (e.key === SOUND_KEY && SOUNDS[e.newValue]) sound = e.newValue;
      else if (e.key === VOL_KEY) volume = Math.max(0, Math.min(100, Number(e.newValue) || 0));
      else if (e.key === LAST_SERVER_KEY && Number(e.newValue) >= 1000 && Number(e.newValue) !== serverId) { serverId = Number(e.newValue); feed = null; readFeed(); }
      else if (e.key !== PANES_KEY) return;
      const foot = el.querySelector(".a2dEvFoot");
      if (foot) { const l = foot.querySelector(".a2dEvLead"); if (l) l.value = String(lead); const v = foot.querySelector(".a2dEvVol"); if (v) v.value = String(volume); const so = foot.querySelector(".a2dEvSoundSel"); if (so) so.value = sound; }
      if (open) { render(); resize(); }
    });
    if (PANE) { setOpen(true); if (PANE === "tasks") window.A2dTasks?.read?.().then(render); }
    // Au lancement, les onglets détachés rouvrent dans leur fenêtre.
    if (IS_MAIN) for (const t of detached()) invoke("a2d_pane_show", { tab: t, on: true })?.catch?.(() => {});
  }

  window.A2dEvents = { open: () => setOpen(true), close: () => setOpen(false), toggle: () => setOpen(!open), nextOf, notify, checkAlerts, chime, detach, attach, refresh: () => { if (open) render(); } };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
