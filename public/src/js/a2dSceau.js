// Aion2DpsMeter : la vue « Sceau ». Le meter devient un cercle : l'anneau
// extérieur est la vie du boss (avec l'aiguille du temps avant l'enrage),
// l'anneau intérieur la part de chaque joueur, une couleur par classe ; au
// centre, ton DPS, ta part, ta place et ton percentile. Le groupe tient en
// pastilles sous le cercle. Option « Vue Sceau » du menu d'affichage.
(() => {
  if (window.A2_VIEW && window.A2_VIEW !== "main") return;
  const KEY = "dpsMeter.sceau";
  const R_OUT = 92, R_IN = 74, C = 100;
  const TAU = Math.PI * 2;
  let box = null, lastHtml = "";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const short = (n) => { n = Number(n) || 0; return n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(Math.round(n)); };
  const clock = (ms) => { const s = Math.max(0, Math.round((Number(ms) || 0) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const enabled = () => { try { return localStorage.getItem(KEY) === "true"; } catch { return false; } };
  const tier = (p) => (p == null ? "none" : p >= 100 ? "t100" : p >= 99 ? "t99" : p >= 95 ? "t95" : p >= 75 ? "t75" : p >= 50 ? "t50" : p >= 25 ? "t25" : "t0");
  const arc = (r, from, frac, color, width, extra = "") => {
    const len = TAU * r;
    const f = Math.max(0, Math.min(1, frac));
    return `<circle cx="${C}" cy="${C}" r="${r}" fill="none" stroke="${color}" stroke-width="${width}" stroke-dasharray="${(f * len).toFixed(2)} ${len.toFixed(2)}" stroke-dashoffset="${(-from * len).toFixed(2)}" transform="rotate(-90 ${C} ${C})" ${extra}></circle>`;
  };

  function node() {
    if (box?.isConnected) return box;
    const list = document.querySelector(".meter > .list, .meter .list:not(.barPreviewList)");
    if (!list) return null;
    box = document.createElement("div");
    box.className = "a2dSceau";
    box.hidden = true;
    list.insertAdjacentElement("beforebegin", box);
    return box;
  }

  function hide(b) {
    document.body.classList.remove("a2dSceauOn");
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
    const rank = rows.indexOf(me) + 1;
    const t = window.A2dSceauTarget || {};
    const hpFrac = t.maxHp > 0 && Number.isFinite(t.curHp) ? t.curHp / t.maxHp : null;
    const enrageMs = (window.A2dEnrage?.seconds?.(t.mobCode) || 0) * 1000;
    const timeFrac = enrageMs > 0 ? Math.min(1, (Number(t.battleTimeMs) || 0) / enrageMs) : null;

    // Anneau intérieur : une part par joueur, dans l'ordre des DPS.
    let at = 0;
    const gap = rows.length > 1 ? 0.006 : 0;
    const parts = rows.map((r) => {
      const f = (Number(r.totalDamage) || 0) / total;
      const s = arc(R_IN, at + gap / 2, Math.max(0, f - gap), app.getJobColor?.(r.job) || "#e3bd62", r === me ? 16 : 12);
      at += f;
      return s;
    }).join("");
    const outer = hpFrac == null ? "" : arc(R_OUT, 0, hpFrac, "var(--a2d-sceau-accent, #e3bd62)", 5, 'stroke-linecap="round"');
    const needle = timeFrac == null ? "" :
      `<line x1="${C}" y1="${C - R_OUT - 7}" x2="${C}" y2="${C - R_OUT + 7}" stroke="#e0614f" stroke-width="2.5" transform="rotate(${(timeFrac * 360).toFixed(1)} ${C} ${C})"></line>`;
    const pct = me.parse && Number.isFinite(Number(me.parse.pct)) ? Number(me.parse.pct) : null;
    const share = ((Number(me.totalDamage) || 0) / total) * 100;
    const info = [hpFrac != null ? `${Math.round(hpFrac * 100)} %` : "", t.battleTimeMs ? clock(t.battleTimeMs) : "",
      enrageMs ? `enrage ${clock(enrageMs)}` : ""].filter(Boolean).join(" · ");
    const chips = rows.slice(0, 8).map((r) => `<span class="sc${r === me ? " me" : ""}" style="--c:${app.getJobColor?.(r.job) || "#e3bd62"}"><i></i><b>${esc(r.name || "?")}</b><em>${short(r.dps)}</em></span>`).join("");
    const html = `<div class="scRing"><svg viewBox="0 0 200 200" aria-hidden="true">
        <circle cx="${C}" cy="${C}" r="${R_OUT}" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="5"></circle>
        ${outer}${needle}
        <circle cx="${C}" cy="${C}" r="${R_IN - 10}" fill="rgba(10,9,14,.72)"></circle>
        ${parts}
      </svg>
      <div class="scMid"><small>TON DPS</small><b>${short(me.dps)}</b><span>${share.toFixed(0)} % · ${rank}${rank === 1 ? "er" : "e"} sur ${rows.length}</span>${pct != null ? `<em class="scP ${tier(pct)}">${pct}e percentile</em>` : ""}</div></div>
      ${info ? `<div class="scInfo">${esc(info)}</div>` : ""}
      <div class="scChips">${chips}</div>`;
    document.body.classList.add("a2dSceauOn");
    if (html !== lastHtml) {
      lastHtml = html;
      b.innerHTML = html;
      if (b.hidden) {
        b.hidden = false;
        requestAnimationFrame(() => window.javaBridge?.updateOverlaySize?.());
      }
    }
  }

  window.A2dSceau = {
    enabled,
    setEnabled(v) {
      try { localStorage.setItem(KEY, String(!!v)); } catch {}
      // Une seule vue à la fois : le Sceau coupe la Frise.
      if (v && window.A2dFrise?.enabled?.()) window.A2dFrise.setEnabled(false);
      lastHtml = "";
      tick();
    },
  };
  const start = () => { setInterval(tick, 500); tick(); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(start, 600));
  else setTimeout(start, 600);
})();
