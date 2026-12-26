// Aion2DpsMeter : la vue « Frise ». Le meter devient une bande fine : la vie
// du boss avec la marque de l'enrage, le chrono, puis la course des DPS en
// une seule barre (une part par joueur, couleur de classe) et toi à droite
// avec ton DPS et ton percentile. Option « Vue Frise » du menu d'affichage,
// qui remplace la vue Sceau (une seule des deux à la fois).
(() => {
  if (window.A2_VIEW && window.A2_VIEW !== "main") return;
  const KEY = "dpsMeter.frise";
  let box = null, lastHtml = "";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const short = (n) => { n = Number(n) || 0; return n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(Math.round(n)); };
  const clock = (ms) => { const s = Math.max(0, Math.round((Number(ms) || 0) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const enabled = () => { try { return localStorage.getItem(KEY) === "true"; } catch { return false; } };
  const tier = (p) => (p == null ? "none" : p >= 100 ? "t100" : p >= 99 ? "t99" : p >= 95 ? "t95" : p >= 75 ? "t75" : p >= 50 ? "t50" : p >= 25 ? "t25" : "t0");

  function node() {
    if (box?.isConnected) return box;
    const list = document.querySelector(".meter > .list, .meter .list:not(.barPreviewList)");
    if (!list) return null;
    box = document.createElement("div");
    box.className = "a2dFrise";
    box.hidden = true;
    list.insertAdjacentElement("beforebegin", box);
    return box;
  }

  function hide(b) {
    document.body.classList.remove("a2dFriseOn");
    if (!b.hidden) {
      b.hidden = true;
      lastHtml = "";
      requestAnimationFrame(() => window.javaBridge?.updateOverlaySize?.());
    }
  }

  function tick() {
    const b = node();
    const app = window._dpsApp || window.dpsApp;
    if (!b || !app) return;
    const rows = [...(app.latestRowsById?.values?.() || [])].filter((r) => (Number(r.totalDamage) || 0) > 0);
    const off = !enabled() || !rows.length || window.A2dPvp?.isOn?.() || window.A2dDayCard?.isShown?.() || app._captureSuspended;
    if (off) return hide(b);
    rows.sort((a, c) => (Number(c.dps) || 0) - (Number(a.dps) || 0));
    const total = rows.reduce((n, r) => n + (Number(r.totalDamage) || 0), 0) || 1;
    const me = rows.find((r) => r.isUser) || rows[0];
    const t = window.A2dSceauTarget || {};
    const hp = t.maxHp > 0 && Number.isFinite(t.curHp) ? Math.max(0, Math.min(1, t.curHp / t.maxHp)) : null;
    const enrageMs = (window.A2dEnrage?.seconds?.(t.mobCode) || 0) * 1000;
    const timeFrac = enrageMs > 0 ? Math.min(1, (Number(t.battleTimeMs) || 0) / enrageMs) : null;
    const pct = me.parse && Number.isFinite(Number(me.parse.pct)) ? Number(me.parse.pct) : null;
    const segs = rows.map((r) => {
      const f = ((Number(r.totalDamage) || 0) / total) * 100;
      const c = app.getJobColor?.(r.job) || "#e3bd62";
      const label = f >= 14 ? `<b>${esc(r.name || "?")}</b><em>${short(r.dps)}</em>` : f >= 7 ? `<em>${short(r.dps)}</em>` : "";
      return `<span class="frSeg${r === me ? " me" : ""}" style="flex:${f.toFixed(2)} 1 0;--c:${c}" title="${esc(r.name || "?")} · ${short(r.dps)} · ${f.toFixed(0)} %">${label}</span>`;
    }).join("");
    const html = `<div class="frTop">
        <div class="frHp"><div class="frHpFill" style="width:${hp == null ? 100 : (hp * 100).toFixed(1)}%"></div>${timeFrac == null ? "" : `<i class="frEnrage" style="left:${(timeFrac * 100).toFixed(1)}%"></i>`}</div>
        <span class="frPct">${hp == null ? "" : `${Math.round(hp * 100)} %`}</span>
        <span class="frTime">${clock(t.battleTimeMs)}${enrageMs ? `<small>/ ${clock(enrageMs)}</small>` : ""}</span></div>
      <div class="frBottom"><div class="frRace">${segs}</div>
        <div class="frMe"><b>${short(me.dps)}</b>${pct != null ? `<span class="frP ${tier(pct)}">${pct}</span>` : ""}</div></div>`;
    document.body.classList.add("a2dFriseOn");
    if (html !== lastHtml) {
      lastHtml = html;
      b.innerHTML = html;
      if (b.hidden) {
        b.hidden = false;
        requestAnimationFrame(() => window.javaBridge?.updateOverlaySize?.());
      }
    }
  }

  window.A2dFrise = {
    enabled,
    setEnabled(v) {
      try { localStorage.setItem(KEY, String(!!v)); } catch {}
      // Une seule vue à la fois : la Frise coupe le Sceau.
      if (v && window.A2dSceau?.enabled?.()) window.A2dSceau.setEnabled(false);
      lastHtml = "";
      tick();
    },
  };
  const start = () => { setInterval(tick, 500); tick(); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(start, 600));
  else setTimeout(start, 600);
})();
