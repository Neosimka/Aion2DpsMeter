// Aion2DpsMeter : la fiche du jour dans le meter, en pause (bouton ⏻) et
// entre deux combats. Ton personnage, puis depuis la réinitialisation quotidienne :
// boss tués, runs finies, meilleur DPS (et son percentile), temps en combat,
// Kinah et AP gagnés. Tout vient de l'historique et du journal du meter.
(() => {
  if (window.A2_VIEW && window.A2_VIEW !== "main") return;
  const invoke = (cmd, args) => window.__TAURI__?.core?.invoke?.(cmd, args) ?? Promise.reject(new Error("hors Tauri"));
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const CLASS_FR = { GLADIATOR: "Gladiateur", TEMPLAR: "Templier", ASSASSIN: "Assassin", RANGER: "Rôdeur", SORCERER: "Sorcier", SPIRITMASTER: "Spiritualiste", CLERIC: "Clerc", CHANTER: "Aède", BRAWLER: "Pugiliste", FIGHTER: "Pugiliste" };
  const CLASS_COLOR = { Gladiateur: "#e0614f", Templier: "#7fa6e8", Assassin: "#b99be6", "Rôdeur": "#46c29b", Sorcier: "#e3bd62", Spiritualiste: "#d98be0", Clerc: "#f3e6c0", "Aède": "#7fd0e8", Pugiliste: "#f0a13c" };
  const cls = (j) => { const k = String(j ?? "").trim(); return CLASS_FR[k.toUpperCase()] || k; };
  const short = (n) => { n = Number(n) || 0; return n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(Math.round(n)); };
  const hm = (t) => { const s = Math.round((Number(t) || 0) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const byCp = () => { try { return localStorage.getItem("dpsMeter.parseMode") !== "overall"; } catch { return true; } };
  const tier = (p) => (p == null ? "none" : p >= 100 ? "t100" : p >= 99 ? "t99" : p >= 95 ? "t95" : p >= 75 ? "t75" : p >= 50 ? "t50" : p >= 25 ? "t25" : "t0");
  const st = { char: null, fights: [], runs: [], farm: null, at: 0, view: "day" };
  // Le bilan de la dernière run, dans le meter (bouton BILAN de la fiche).
  const KO_BY_ID = { 11: "검성", 12: "수호성", 13: "살성", 14: "궁성", 15: "마도성", 16: "정령성", 17: "치유성", 18: "호법성", 19: "권성" };
  const FR_BY_ID = { 11: "Gladiateur", 12: "Templier", 13: "Assassin", 14: "Rôdeur", 15: "Sorcier", 16: "Spiritualiste", 17: "Clerc", 18: "Aède", 19: "Pugiliste" };
  const KO_FR = Object.fromEntries(Object.entries(KO_BY_ID).map(([id, ko]) => [ko, FR_BY_ID[id]]));
  const pick = (b) => (b ? (byCp() ? b.parseCp ?? b.parse : b.parse ?? b.parseCp) : null);
  const badge = (p, big) => `<span class="dcP ${tier(p)}${big ? " big" : ""}">${p == null ? "—" : p}</span>`;
  let dungeonNames = null;
  fetch("./i18n/dungeons/en.json").then((r) => r.json()).then((d) => { dungeonNames = d; lastHtml = ""; }).catch(() => {});

  function runHtml(r) {
    if (!r) return `<div class="dcRunHead"><b>Pas encore de bilan</b><button type="button" class="dcBtn dcBack">✕</button></div><p class="dcNote">Le bilan se fait à la fin d'un donjon.</p>`;
    const final = r.bosses.find((b) => b.final) || r.bosses[r.bosses.length - 1];
    const me = r.players.find((p) => p.me);
    const myFinal = me && final ? pick(me.bosses[final.mob]) : null;
    const dn = dungeonNames?.[r.dungeonId];
    const diff = { normal: "Normal", hard: "Difficile", exploration: "Exploration" }[dn?.difficulty] || "";
    const bosses = r.bosses.slice(-4);
    const cols = `grid-template-columns:minmax(0,1fr) 46px repeat(${bosses.length},26px) 32px`;
    const rows = r.players.map((p) => {
      const ko = KO_BY_ID[p.jobId] || p.job;
      const fr = FR_BY_ID[p.jobId] || KO_FR[p.job] || cls(p.job);
      return `<div class="dcRow${p.me ? " me" : ""}" style="${cols};--c:${CLASS_COLOR[fr] || "#e3bd62"}">
        <span class="dcName"><img src="./assets/${encodeURIComponent(ko)}.png" alt=""><b>${esc(p.name || "?")}</b>${p.deaths ? `<i>☠${p.deaths}</i>` : ""}</span>
        <span class="dcDps">${short(p.dps)}</span>${bosses.map((b) => badge(pick(p.bosses[b.mob]))).join("")}${final ? badge(pick(p.bosses[final.mob]), true) : "<span></span>"}</div>`;
    }).join("");
    return `<div class="dcRunHead"><span class="dcBig ${tier(myFinal)}" title="Ton percentile sur le boss final">${myFinal ?? "—"}</span>
        <span class="dcRunT"><b>${esc(dn?.name || `Donjon ${r.dungeonId}`)}${diff ? ` · ${diff}` : ""}</b><small>${esc(final?.name || "")}</small></span>
        <button type="button" class="dcBtn dcBack" title="Revenir à ta journée">✕</button></div>
      <div class="dcStats dcRunStats"><div><b class="dcGood">${hm(r.durationMs)}</b><small>TEMPS</small></div><div><b>${short(r.groupDps)}</b><small>DPS GROUPE</small></div><div><b class="${r.deaths ? "dcBad" : ""}">${r.deaths}</b><small>MORTS</small></div></div>
      <div class="dcRow dcRowH" style="${cols}"><span>Groupe</span><span>DPS</span>${bosses.map((b) => `<span title="${esc(b.name)}">${esc((b.name || "?").slice(0, 3))}</span>`).join("")}<span>Final</span></div>
      ${rows}
      <button type="button" class="dcBtn dcOpen">Ouvrir dans les Bilans ↗</button>`;
  }
  let box = null, lastHtml = "";

  function node() {
    if (box?.isConnected) return box;
    const list = document.querySelector(".meter > .list, .meter .list:not(.barPreviewList)");
    if (!list) return null;
    box = document.createElement("div");
    box.className = "a2dDayCard";
    box.setAttribute("data-no-drag", "");
    box.hidden = true;
    list.insertAdjacentElement("beforebegin", box);
    box.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const b = e.target.closest(".dcBtn");
      if (!b) return;
      e.stopPropagation();
      if (b.classList.contains("dcBilan")) st.view = "run";
      else if (b.classList.contains("dcBack")) st.view = "day";
      else if (b.classList.contains("dcOpen")) invoke("a2d_hub_open", { page: "bilans" }).catch(() => {});
      lastHtml = "";
      tick();
    });
    return box;
  }

  async function refresh() {
    const W = window.A2dWeek;
    const since = W?.lastDaily?.(Date.now()) || Date.now() - 86_400_000;
    const [c, f, r, loot] = await Promise.all([
      invoke("a2d_character").catch(() => null),
      invoke("get_fight_history").catch(() => []),
      invoke("a2d_runs").catch(() => []),
      invoke("a2d_loot_since", { since }).catch(() => null),
    ]);
    st.char = c || st.char;
    st.fights = Array.isArray(f) ? f : [];
    st.runs = Array.isArray(r) ? r : [];
    st.farm = W?.farmToday?.(loot?.events) || null;
    st.at = Date.now();
  }

  function html() {
    const W = window.A2dWeek;
    const now = Date.now();
    const since = W?.lastDaily?.(now) || now - 86_400_000;
    const fights = st.fights.filter((f) => f.startTimeMs >= since && !f.isTrain);
    const kills = fights.filter((f) => f.outcome === "kill");
    let best = null;
    for (const f of kills) {
      if (!f.myDamage || !f.durationMs) continue;
      const dps = f.myDamage / (f.durationMs / 1000);
      if (!best || dps > best.dps) best = { dps, f };
    }
    const bp = best ? (byCp() ? best.f.myParseCp?.pct ?? best.f.myParse?.pct : best.f.myParse?.pct ?? best.f.myParseCp?.pct) : null;
    const runs = st.runs.filter((r) => r.start >= since && r.complete).length;
    const ms = fights.reduce((n, f) => n + (Number(f.durationMs) || 0), 0);
    const c = st.char || {};
    const k = cls(c.class);
    const apd = W?.apToday?.(c, now);
    const kinah = st.farm?.kinah || 0;
    if (st.view === "run") return runHtml(st.runs[0]);
    return `<div class="dcTop" style="--c:${CLASS_COLOR[k] || "#e3bd62"}">
        <div class="dcWho"><b>${esc(c.name || "Ton personnage")}</b><small>${[k, c.level ? `niv. ${c.level}` : ""].filter(Boolean).map(esc).join(" · ") || "lance AION 2"}</small></div>
        <button type="button" class="dcBtn dcBilan" title="Le bilan de ta dernière run">✦ BILAN</button>
        <div class="dcCp">${c.combatPower ? `<b>${short(c.combatPower)}</b>` : ""}<small>${c.combatPower ? "puissance" : ""}</small></div></div>
      <div class="dcStats a2dRetire" hidden>
        <div><b>${kills.length}</b><small>BOSS</small></div>
        <div><b>${runs}</b><small>RUNS</small></div>
        <div title="${best ? esc(best.f.bossName || "") : ""}"><b class="dcBest">${best ? short(best.dps) : "—"}${bp != null ? `<span class="dcP ${tier(bp)}">${bp}</span>` : ""}</b><small>MEILLEUR DPS</small></div>
        <div><b>${hm(ms)}</b><small>EN COMBAT</small></div></div>
      <div class="dcFoot"><span>◈ <b>+${short(kinah)}</b> Kinah</span>${apd != null ? `<span>✧ <b>+${short(apd)}</b> AP</span>` : ""}<span class="dcNote">aujourd'hui${st.pause ? " · en pause" : " · hors combat"}</span></div>`;
  }

  async function tick() {
    const b = node();
    const app = window._dpsApp || window.dpsApp;
    if (!b || !app) return;
    // En pause, ou entre deux combats : plus de coup depuis une minute
    // (chrono du meter « inactif »), ou rien à afficher. Pas en vue PvP.
    const idle = app.battleTime?.getState?.() === "state-idle";
    // Rien à afficher : aucune ligne de joueur (d'après les données, pas l'écran,
    // que la vue Sceau cache).
    const empty = ![...(app.latestRowsById?.values?.() || [])].some((r) => (Number(r.totalDamage) || 0) > 0 || (Number(r.healAmount) || 0) > 0);
    const pause = !!app._captureSuspended;
    const show = pause || (!window.A2dPvp?.isOn?.() && (idle || empty));
    if (!show) st.view = "day";
    st.pause = pause;
    if (show && Date.now() - st.at > 30_000) await refresh();
    const h = show ? html() : "";
    if (h !== lastHtml || b.hidden === show) {
      lastHtml = h;
      b.innerHTML = h;
      // Une icône de classe introuvable disparaît (pas de gestionnaire en ligne : CSP).
      b.querySelectorAll(".dcName img").forEach((img) => img.addEventListener("error", () => img.remove(), { once: true }));
      b.hidden = !show;
      document.body.classList.toggle("a2dDayOn", show);
      requestAnimationFrame(() => { window.javaBridge?.updateOverlaySize?.(); window._dpsApp?._sendLockBtnRect?.(); });
    }
  }
  // A2dDayCard.show(true) / .view("run") : pour les tests et l'aperçu.
  window.A2dDayCard = { refresh, tick, isShown: () => !!box && !box.hidden, setView: (v) => { st.view = v; lastHtml = ""; tick(); } };
  // Un nouveau bilan : la fiche se rafraîchit à la prochaine pause.
  window.__TAURI__?.event?.listen?.("a2d-run-ready", () => { st.at = 0; });
  const start = () => { setInterval(tick, 1500); tick(); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(start, 500));
  else setTimeout(start, 500);
})();
