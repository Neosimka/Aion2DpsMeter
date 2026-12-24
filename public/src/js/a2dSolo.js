// Aion2DpsMeter : seul sur la cible, le meter montre tes compétences sous ta
// ligne (icône, nom, DPS de la compétence, part de tes dégâts, total), au
// lieu d'une liste de joueurs à une ligne. Option « Compétences en solo » du
// menu d'affichage (cochée par défaut).
(() => {
  if (window.A2_VIEW && window.A2_VIEW !== "main") return;
  const KEY = "dpsMeter.soloSkills";
  const MAX = 6;
  let box = null, busy = false, lastHtml = "", lastKey = "";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const short = (n) => { n = Number(n) || 0; return n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(Math.round(n)); };
  const enabled = () => { try { return localStorage.getItem(KEY) !== "false"; } catch { return true; } };

  function node() {
    if (box?.isConnected) return box;
    const list = document.querySelector(".meter > .list, .meter .list:not(.barPreviewList)");
    if (!list) return null;
    box = document.createElement("div");
    box.className = "a2dSolo";
    box.hidden = true;
    list.insertAdjacentElement("afterend", box);
    return box;
  }

  function hide(b) {
    if (!b.hidden) {
      b.hidden = true;
      lastHtml = "";
      requestAnimationFrame(() => window.javaBridge?.updateOverlaySize?.());
    }
  }

  async function tick() {
    const b = node();
    const app = window._dpsApp || window.dpsApp;
    if (!b || !app || busy) return;
    const rows = [...(app.latestRowsById?.values?.() || [])];
    const me = rows.length === 1 && rows[0].isUser && rows[0].totalDamage > 0 ? rows[0] : null;
    const off = !enabled() || !me || window.A2dPvp?.isOn?.() || window.A2dDayCard?.isShown?.() || app._captureSuspended;
    if (off) return hide(b);
    busy = true;
    let d = null;
    try { d = await window.dpsData?.getBattleDetail?.(me.id, { summaryOnly: true }); } catch {}
    busy = false;
    if (!d || !Array.isArray(d.skills)) return hide(b);
    const secs = Math.max(1, (Number(d.battleTime) || 0) / 1000);
    // Une compétence par nom (ses variantes et pierres divines regroupées).
    const by = new Map();
    for (const s of d.skills) {
      if (Number(s.actorId) && String(s.actorId) !== String(me.id)) continue;
      const k = s.name || String(s.code);
      const cur = by.get(k) || { ...s, dmg: 0 };
      cur.dmg += Number(s.dmg) || 0;
      by.set(k, cur);
    }
    const all = [...by.values()].filter((s) => s.dmg > 0).sort((a, c) => c.dmg - a.dmg);
    const total = all.reduce((n, s) => n + s.dmg, 0);
    if (!total) return hide(b);
    const top = all.slice(0, MAX);
    const html = top.map((s, i) => {
      const pct = (s.dmg / total) * 100;
      return `<div class="a2dSoloRow" style="--w:${pct.toFixed(1)}%" data-i="${i}"><img class="skillIcon" alt=""><span class="nm">${esc(s.name || "?")}</span>` +
        `<span class="v">${short(s.dmg / secs)}</span><span class="p">${pct.toFixed(1)}%</span><span class="t">${short(s.dmg)}</span></div>`;
    }).join("");
    const key = top.map((s) => s.name).join("|");
    if (html !== lastHtml) {
      lastHtml = html;
      b.innerHTML = html;
      b.querySelectorAll(".a2dSoloRow").forEach((row) => {
        const img = row.querySelector("img");
        img.addEventListener("error", () => window.skillIcons?.handleImgError?.(img));
        window.skillIcons?.applyIconToImage?.(img, { ...top[Number(row.dataset.i)], job: me.job });
      });
    }
    if (b.hidden || key !== lastKey) {
      b.hidden = false;
      lastKey = key;
      requestAnimationFrame(() => window.javaBridge?.updateOverlaySize?.());
    }
  }

  window.A2dSolo = {
    enabled,
    setEnabled(v) { try { localStorage.setItem(KEY, String(!!v)); } catch {} tick(); },
  };
  const start = () => { setInterval(tick, 1000); tick(); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(start, 600));
  else setTimeout(start, 600);
})();
