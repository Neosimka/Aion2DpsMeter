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
  const st = { char: null, fights: [], runs: [], farm: null, at: 0 };
  let box = null, lastHtml = "";

  function node() {
    if (box?.isConnected) return box;
    const list = document.querySelector(".meter > .list, .meter .list:not(.barPreviewList)");
    if (!list) return null;
    box = document.createElement("div");
    box.className = "a2dDayCard";
    box.hidden = true;
    list.insertAdjacentElement("beforebegin", box);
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
    return `<div class="dcTop" style="--c:${CLASS_COLOR[k] || "#e3bd62"}">
        <div class="dcWho"><b>${esc(c.name || "Ton personnage")}</b><small>${[k, c.level ? `niv. ${c.level}` : ""].filter(Boolean).map(esc).join(" · ") || "lance AION 2"}</small></div>
        <div class="dcCp">${c.combatPower ? `<b>${short(c.combatPower)}</b>` : ""}<small>${c.combatPower ? "puissance" : ""}</small></div></div>
      <div class="dcStats">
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
    const empty = ![...document.querySelectorAll(".meter .list:not(.barPreviewList) .item")].some((el) => el.offsetParent !== null);
    const pause = !!app._captureSuspended;
    const show = pause || (!window.A2dPvp?.isOn?.() && (idle || empty));
    st.pause = pause;
    if (show && Date.now() - st.at > 30_000) await refresh();
    const h = show ? html() : "";
    if (h !== lastHtml || b.hidden === show) {
      lastHtml = h;
      b.innerHTML = h;
      b.hidden = !show;
      document.body.classList.toggle("a2dDayOn", show);
      requestAnimationFrame(() => window.javaBridge?.updateOverlaySize?.());
    }
  }
  window.A2dDayCard = { refresh, tick };
  const start = () => { setInterval(tick, 1500); tick(); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(start, 500));
  else setTimeout(start, 500);
})();
