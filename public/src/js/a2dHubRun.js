// Aion2DpsMeter : la page Bilans de la fenêtre principale. Une fiche par run
// de donjon (a2d_run.rs) : temps du premier boss au boss final, morts, DPS du
// groupe, et pour chaque joueur son DPS et son percentile boss par boss.
(function () {
  "use strict";
  const invoke = (cmd, args) => window.__TAURI__?.core?.invoke?.(cmd, args) ?? Promise.reject(new Error("hors Tauri"));
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const hub = () => window.A2D_HUB || {};
  const rerender = () => hub().render?.();
  const st = { runs: null, loading: false, sel: null, extra: null, names: {}, fights: [], farm: null, char: null };
  const CLASS_FR = { GLADIATOR: "Gladiateur", TEMPLAR: "Templier", ASSASSIN: "Assassin", RANGER: "Rôdeur", SORCERER: "Sorcier", SPIRITMASTER: "Spiritualiste", CLERIC: "Clerc", CHANTER: "Aède", BRAWLER: "Pugiliste", FIGHTER: "Pugiliste" };
  const CLASS_COLOR = { Gladiateur: "#e0614f", Templier: "#7fa6e8", Assassin: "#b99be6", "Rôdeur": "#46c29b", Sorcier: "#e3bd62", Spiritualiste: "#d98be0", Clerc: "#f3e6c0", "Aède": "#7fd0e8", Pugiliste: "#f0a13c" };
  const KO = { "검성": "Gladiateur", "수호성": "Templier", "살성": "Assassin", "궁성": "Rôdeur", "마도성": "Sorcier", "정령성": "Spiritualiste", "치유성": "Clerc", "호법성": "Aède", "권성": "Pugiliste" };
  const BY_ID = { 11: "Gladiateur", 12: "Templier", 13: "Assassin", 14: "Rôdeur", 15: "Sorcier", 16: "Spiritualiste", 17: "Clerc", 18: "Aède", 19: "Pugiliste" };
  const cls = (j, id) => { if (BY_ID[id]) return BY_ID[id]; const k = String(j ?? "").trim(); return CLASS_FR[k.toUpperCase()] || KO[k] || k; };
  const short = (n) => { n = Number(n) || 0; return n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(Math.round(n)); };
  const clock = (ms) => { const s = Math.max(0, Math.round((Number(ms) || 0) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const day = (ms) => new Date(ms).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
  const hhmm = (ms) => new Date(ms).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const byCp = () => { try { return localStorage.getItem("dpsMeter.parseMode") !== "overall"; } catch { return true; } };
  const pick = (b) => (b ? (byCp() ? b.parseCp ?? b.parse : b.parse ?? b.parseCp) : null);
  // Paliers de couleur des percentiles (comme les logs : gris, vert, bleu, violet, orange, rose, or).
  const tier = (p) => (p == null ? "none" : p >= 100 ? "t100" : p >= 99 ? "t99" : p >= 95 ? "t95" : p >= 75 ? "t75" : p >= 50 ? "t50" : p >= 25 ? "t25" : "t0");
  const badge = (p, big) => `<span class="runP ${tier(p)}${big ? " big" : ""}">${p == null ? "—" : p}</span>`;
  const dungeonName = (id) => st.names?.[id]?.name || (id ? `Donjon ${id}` : "Donjon");
  const diff = (id) => ({ normal: "Normal", hard: "Difficile", exploration: "Exploration" }[st.names?.[id]?.difficulty] || "");

  function load() {
    if (st.loading) return;
    st.loading = true;
    const W = window.A2dWeek;
    const since = W?.lastDaily?.(Date.now()) || Date.now() - 86_400_000;
    invoke("get_fight_history").then((f) => { st.fights = Array.isArray(f) ? f : []; rerender(); }).catch(() => {});
    invoke("a2d_loot_since", { since }).then((r) => { st.farm = W?.farmToday?.(r?.events) || null; rerender(); }).catch(() => {});
    invoke("a2d_character").then((c) => { st.char = c || null; rerender(); }).catch(() => {});
    Promise.all([
      invoke("a2d_runs").catch(() => []),
      Object.keys(st.names).length ? Promise.resolve(st.names) : fetch("./i18n/dungeons/en.json").then((r) => r.json()).catch(() => ({})),
    ]).then(([runs, names]) => {
      st.runs = Array.isArray(runs) ? runs : [];
      st.names = names || {};
      st.loading = false;
      rerender();
    });
  }
  window.__TAURI__?.event?.listen?.("a2d-run-ready", (e) => { st.sel = e?.payload?.id || st.sel; st.runs = null; load(); });

  // Ta journée, depuis la réinitialisation quotidienne : boss tués, runs,
  // meilleur DPS (et son percentile), temps en combat, Kinah et AP gagnés.
  function today(all) {
    const W = window.A2dWeek;
    const now = Date.now();
    const since = W?.lastDaily?.(now) || now - 86_400_000;
    const fights = (st.fights || []).filter((f) => f.startTimeMs >= since && !f.isTrain);
    const kills = fights.filter((f) => f.outcome === "kill");
    let best = null;
    for (const f of kills) {
      if (!f.myDamage || !f.durationMs) continue;
      const dps = f.myDamage / (f.durationMs / 1000);
      if (!best || dps > best.dps) best = { dps, f };
    }
    const runs = all.filter((r) => r.start >= since && r.complete).length;
    const ms = fights.reduce((n, f) => n + (Number(f.durationMs) || 0), 0);
    const c = st.char || hub().char?.() || {};
    const bp = best ? (byCp() ? best.f.myParseCp?.pct ?? best.f.myParse?.pct : best.f.myParse?.pct ?? best.f.myParseCp?.pct) : null;
    const hm = (t) => { const m = Math.round(t / 60000); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m} min`; };
    const f = st.farm || {};
    const apd = W?.apToday?.(c, now);
    const col = CLASS_COLOR[cls(c.class)] || "var(--gold)";
    return `<div class="card runDay" style="--c:${col}">
      <div class="runDayWho"><b>${esc(c.name || "Ton personnage")}</b><small>${[cls(c.class), c.level ? `niv. ${c.level}` : ""].filter(Boolean).map(esc).join(" · ") || "lance AION 2"}</small></div>
      <div class="runDayCp">${c.combatPower ? `<b>${short(c.combatPower)}</b><small>puissance</small>` : ""}${c.gearScore ? `<small>GS ${Number(c.gearScore).toLocaleString("fr-FR")}</small>` : ""}</div>
      <div class="runDayStats">
        <div><b>${kills.length}</b><small>boss tués</small></div>
        <div><b>${runs}</b><small>runs</small></div>
        <div title="${best ? esc(best.f.bossName || "") : ""}"><b class="best">${best ? short(best.dps) : "—"}${bp != null ? ` <span class="runP ${tier(bp)}">${bp}</span>` : ""}</b><small>meilleur DPS${best ? ` · ${esc((best.f.bossName || "").split(/[\s,]+/)[0])}` : ""}</small></div>
        <div><b>${hm(ms)}</b><small>en combat</small></div>
      </div>
      <div class="runDayFoot"><span>◈ Kinah <b class="good">+${short(f.kinah || 0)}</b></span>${apd != null || f.abyss ? `<span>✧ AP <b class="good">+${short(apd ?? f.abyss ?? 0)}</b></span>` : ""}<span class="note">depuis la réinitialisation de ${new Date(since).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span></div>
    </div>`;
  }

  function card(r) {
    const final = r.bosses.find((b) => b.final) || r.bosses[r.bosses.length - 1];
    const me = r.players.find((p) => p.me);
    const myFinal = me && final ? pick(me.bosses[final.mob]) : null;
    const cols = r.bosses.map((b) => `<span class="runBh" title="${esc(b.name)}${b.tries > 1 ? ` · ${b.tries} essais` : ""}${b.killed ? "" : " · pas tué"}" data-open-fight="${esc(b.fightId)}">${esc((b.name || "?").split(/[\s,]+/)[0])}${b.tries > 1 ? `<small>×${b.tries}</small>` : ""}</span>`).join("");
    const grid = `grid-template-columns:minmax(0,1.6fr) 80px repeat(${r.bosses.length},46px) 70px`;
    const rows = r.players.map((p) => {
      const c = cls(p.job, p.jobId);
      return `<div class="runR${p.me ? " me" : ""}" style="${grid};--c:${CLASS_COLOR[c] || "var(--gold)"}">
        <span class="nm"><b>${esc(p.name || "?")}</b><small>${esc(c)}${p.deaths ? ` · <span class="dead">☠ ${p.deaths}</span>` : ""}</small></span>
        <span class="dps">${short(p.dps)}</span>
        ${r.bosses.map((b) => `<span>${badge(pick(p.bosses[b.mob]))}</span>`).join("")}
        <span>${final ? badge(pick(p.bosses[final.mob]), true) : ""}</span></div>`;
    }).join("");
    return `<div class="card runCard"><div class="runTop">
        <div class="runBig ${tier(myFinal)}" title="Ton percentile sur le boss final">${myFinal ?? "—"}</div>
        <div class="runTitle"><h3>${esc(dungeonName(r.dungeonId))}${diff(r.dungeonId) ? ` <small>${diff(r.dungeonId)}</small>` : ""}</h3>
          <div class="note">${esc(final?.name || "")} · ${day(r.start)} à ${hhmm(r.start)}${r.complete ? "" : " · run pas finie"}</div></div></div>
      <div class="stats"><div class="stat"><span class="lbl">Temps de la run</span><b class="good">${clock(r.durationMs)}</b><small class="note">${r.gameTime ? "de l'entrée à la fin, d'après le jeu" : "du premier boss au dernier"}</small></div>
        <div class="stat"><span class="lbl">DPS du groupe</span><b>${short(r.groupDps)}</b></div>
        <div class="stat"><span class="lbl">Morts</span><b class="${r.deaths ? "bad" : ""}">${r.deaths}</b><small class="note">pendant les boss</small></div>
        <div class="stat"><span class="lbl">Boss</span><b>${r.bosses.filter((b) => b.killed).length} / ${r.bosses.length}</b></div></div>
      <div class="runT"><div class="runH" style="${grid}"><span>Groupe</span><span>DPS</span>${cols}<span>Boss final</span></div>${rows}</div>
      <p class="note" style="margin-top:10px">Percentile ${byCp() ? "par puissance" : "général"}, comme dans le meter. Clique un boss pour ouvrir son combat.</p></div>`;
  }

  function page() {
    if (st.runs == null) { load(); return hub().page?.("", "Bilans", "Chaque run de donjon, boss par boss.", `<div class="card"><p class="note">Lecture des bilans…</p></div>`) || ""; }
    const all = st.extra && !st.runs.some((r) => r.id === st.extra.id) ? [st.extra, ...st.runs] : st.runs;
    const cur = all.find((r) => r.id === st.sel) || all[0];
    let list = "", d = "";
    for (const r of all) {
      const dd = day(r.start);
      if (dd !== d) { d = dd; list += `<div class="day">${esc(dd)}</div>`; }
      const me = r.players.find((p) => p.me);
      const fin = r.bosses.find((b) => b.final) || r.bosses[r.bosses.length - 1];
      const p = me && fin ? pick(me.bosses[fin.mob]) : null;
      list += `<div class="row${cur && cur.id === r.id ? " isOn" : ""}" data-run="${esc(r.id)}"><span class="ic">${r.complete ? "✔" : "·"}</span><span class="who"><b>${esc(dungeonName(r.dungeonId))}</b><small>${hhmm(r.start)} · ${clock(r.durationMs)} · ${r.deaths} mort${r.deaths > 1 ? "s" : ""}</small></span>${badge(p)}</div>`;
    }
    const left = `<div class="card fightList"><h3>Runs <small>${all.length} gardées</small></h3><div class="rows">${list || `<div class="row note">Aucun bilan pour l'instant : il se fait tout seul à la mort du boss final.</div>`}</div></div>`;
    const right = cur ? card(cur) : `<div class="card"><div class="empty"><b>Pas encore de bilan</b>Finis un donjon avec le meter ouvert : le bilan se fait à la mort du boss final. Tu peux aussi en faire un depuis les Chroniques (« Bilan de la run »).</div></div>`;
    return hub().page?.("", "Bilans", "Ta journée, et chaque run de donjon boss par boss.", `${today(all)}<div class="split">${left}${right}</div>`) || "";
  }

  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-run],[data-run-of]");
    if (!t) return;
    if (t.dataset.run) { st.sel = t.dataset.run; rerender(); return; }
    const id = t.dataset.runOf;
    t.disabled = true;
    invoke("a2d_run_of", { id }).then((r) => {
      if (r) { st.extra = r; st.sel = r.id; }
      location.hash = "#bilans";
      rerender();
    }).catch(() => {}).finally(() => { t.disabled = false; });
  });

  window.A2D_HUB_RUN = { page };
})();
