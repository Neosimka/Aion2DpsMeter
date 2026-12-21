// Aion2DpsMeter : vue PvP. Choisie dans le menu du bouton BOSS/ALL (en bas du
// meter), elle remplace la liste des dégâts par les joueurs que tu as tués ou
// aidé à tuer, avec les Points Abyssaux gagnés sur chacun (a2d_pvp.rs).
(() => {
  if (window.A2_VIEW && window.A2_VIEW !== "main") return;
  const KEY = "a2d.pvp.on";
  let on = false;
  try { on = localStorage.getItem(KEY) === "1"; } catch {}
  let box = null;
  let timer = null;
  let more = false; // menu « autres joueurs » ouvert
  let openKey = ""; // le combat déplié dans « Derniers combats »
  let moreRecent = false; // tous les derniers combats, pas seulement 5
  let lastHtml = "";
  const CLASS_FR = { gladiator: "Gladiateur", templar: "Templier", ranger: "Rôdeur", assassin: "Assassin", sorcerer: "Sorcier",
    cleric: "Clerc", elementalist: "Spiritualiste", chanter: "Aède", fighter: "Pugiliste" };
  const short = (n) => { n = Number(n) || 0; return n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(".", ",")}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1).replace(".", ",")}k` : fmt(n); };
  const hhmm = (t) => new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const secs = (ms) => `${(Math.max(0, ms) / 1000).toFixed(1).replace(".", ",")} s`;
  const skillName = (code, fallback) => window.i18n?.getSkillName?.(code, "") || fallback || `Compétence ${code}`;
  const keyOf = (e) => `${e.type}:${e.at}:${e.name}`;

  // Une compétence par ligne : nom, coups, dégâts, part (barre), plus gros coup.
  function skillTable(list, total) {
    return `<div class="a2dPvpSk">${list.slice(0, 12).map((k) => {
      const pct = total > 0 ? (k.dmg / total) * 100 : 0;
      return `<div class="a2dPvpSkRow" style="--pct:${pct.toFixed(1)}%"><span class="a2dPvpSkName">${esc(k.name)}</span><span>${k.hits}×</span><span class="a2dPvpSkDmg">${short(k.dmg)}</span><span>${Math.round(pct)} %</span></div>`;
    }).join("")}${list.length > 12 ? `<div class="a2dPvpSkMore">+${list.length - 12} autres compétences</div>` : ""}</div>`;
  }

  // « Derniers combats » : tes kills, assists, kills du groupe et tes morts face
  // à un joueur ; un clic déplie le détail (a2d_pvp.rs, récap de mort d'A2Tools).
  const RECENT = 5;
  function recentHtml(list) {
    if (!list?.length) return "";
    // v2 compacte : les 5 derniers, le reste au clic (le combat ouvert reste).
    const shown = moreRecent ? list : list.filter((e, i) => i < RECENT || keyOf(e) === openKey);
    const rows = shown.map((e) => {
      const k = keyOf(e);
      const open = k === openKey;
      if (e.type === "death") {
        const r = e.recap || {};
        const who = r.killer || {};
        const prof = [CLASS_FR[who.class] || "", who.level ? `niv. ${who.level}` : "", who.combatPower ? `${short(who.combatPower)} PC` : "", who.legion ? `‹${who.legion}›` : ""].filter(Boolean).join(" · ");
        let detail = "";
        if (open) {
          const skills = (r.skills || []).map((s) => ({ name: skillName(s.id, s.name), hits: s.hits, dmg: s.damage }));
          const assists = (r.assists || []).map((a) => `<div class="a2dPvpAs"><span>${esc(a.name || "?")}${a.class ? ` <small>${esc(CLASS_FR[a.class] || "")}</small>` : ""}</span><span>${short(a.damage)}</span></div>`).join("");
          detail = `<div class="a2dPvpDet">
            <div class="a2dPvpSum">${esc(who.name || e.name)} t'a infligé <b>${short(r.damage)}</b> en ${r.hits || 0} coups${r.durationMs ? ` · ${secs(r.durationMs)}` : ""}${r.dps ? ` · ${short(r.dps)}/s` : ""}</div>
            ${prof ? `<div class="a2dPvpProf">${esc(prof)}${who.gearScore ? ` · GS ${fmt(who.gearScore)}` : ""}</div>` : ""}
            ${skills.length ? skillTable(skills, r.damage) : ""}
            ${assists ? `<div class="a2dPvpAsHead">Ses aides</div>${assists}` : ""}</div>`;
        }
        return `<div class="a2dPvpEv isDeath${open ? " isOpen" : ""}" data-pvp-ev="${esc(k)}">
          <span class="a2dPvpEvIc">☠</span><span class="a2dPvpEvWho">Tué par <b>${esc(e.name)}</b>${prof ? `<small>${esc(prof)}</small>` : ""}</span>
          <span class="a2dPvpEvV">${short(r.damage)}<small>${hhmm(e.at)}</small></span></div>${detail}`;
      }
      const f = e.fight;
      const label = e.type === "kill" ? "Tué" : e.type === "assist" ? "Assist sur" : "Groupe :";
      const ic = e.type === "kill" ? "⚔" : e.type === "assist" ? "🤝" : "👥";
      let detail = "";
      if (open && f) {
        const skills = (f.skills || []).map((s) => ({ name: skillName(s.code), hits: s.hits, dmg: s.dmg }));
        detail = `<div class="a2dPvpDet">
          <div class="a2dPvpSum">Tes coups sur ${esc(e.name)} : <b>${short(f.damage)}</b> en ${f.hits} coups${f.durationMs ? ` · ${secs(f.durationMs)} · ${short(f.damage / Math.max(1, f.durationMs / 1000))}/s` : ""} · ${f.hits ? Math.round((f.crit / f.hits) * 100) : 0} % de critiques${e.ap ? ` · +${fmt(e.ap)} AP` : ""}</div>
          ${skillTable(skills, f.damage)}</div>`;
      } else if (open) {
        detail = `<div class="a2dPvpDet"><div class="a2dPvpSum">Tué par ton groupe : tu ne l'as pas touché.${e.ap ? ` +${fmt(e.ap)} AP` : ""}</div></div>`;
      }
      return `<div class="a2dPvpEv is${e.type[0].toUpperCase()}${e.type.slice(1)}${open ? " isOpen" : ""}" data-pvp-ev="${esc(k)}">
        <span class="a2dPvpEvIc">${ic}</span><span class="a2dPvpEvWho">${label} <b>${esc(e.name)}</b>${f ? `<small>${f.hits} coups · ${secs(f.durationMs)}</small>` : ""}</span>
        <span class="a2dPvpEvV">${f ? short(f.damage) : e.ap ? `+${fmt(e.ap)} AP` : "—"}<small>${hhmm(e.at)}</small></span></div>${detail}`;
    }).join("");
    const extra = list.length - RECENT;
    return `<div class="a2dPvpRecentHead">Derniers combats <small>clique pour le détail</small></div><div class="a2dPvpRecent">${rows}</div>` +
      (extra > 0 ? `<button type="button" class="a2dPvpMore a2dPvpMoreRecent">${moreRecent ? "▴ moins" : `▾ ${extra} combat${extra > 1 ? "s" : ""} de plus`}</button>` : "");
  }
  const fmt = (n) => Math.round(n).toLocaleString("fr-FR");
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  function node() {
    if (box?.isConnected) return box;
    const list = document.querySelector(".meter > .list, .meter .list:not(.barPreviewList)");
    if (!list) return null;
    box = document.createElement("div");
    box.className = "a2dPvp";
    box.setAttribute("data-no-drag", "");
    box.hidden = true;
    list.insertAdjacentElement("afterend", box);
    // À l'appui du bouton, pas au clic entier : rien ne se perd entre l'appui
    // et le relâchement, et la fenêtre ne part pas en déplacement (data-no-drag).
    box.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const ev = e.target.closest("[data-pvp-ev]");
      if (ev) {
        e.stopPropagation();
        openKey = openKey === ev.dataset.pvpEv ? "" : ev.dataset.pvpEv;
        tick();
        requestAnimationFrame(() => window.javaBridge?.updateOverlaySize?.());
        return;
      }
      if (e.target.closest(".a2dPvpMoreRecent")) {
        e.stopPropagation();
        moreRecent = !moreRecent;
        tick();
        requestAnimationFrame(() => window.javaBridge?.updateOverlaySize?.());
        return;
      }
      if (e.target.closest(".a2dPvpMore")) {
        e.stopPropagation();
        more = !more;
        tick();
        requestAnimationFrame(() => window.javaBridge?.updateOverlaySize?.());
        return;
      }
      if (!e.target.closest(".a2dPvpReset")) return;
      e.stopPropagation();
      window.__TAURI__?.core?.invoke?.("a2d_pvp_reset").catch(() => {});
      setTimeout(tick, 100);
    });
    return box;
  }

  function render(v) {
    const b = node();
    if (!b) return;
    // 9 joueurs (les plus rentables), les autres dans un menu déroulant ;
    // les totaux comptent tout le monde.
    // v2 compacte : 5 joueurs, une ligne chacun ; le reste dans le menu.
    const MAX_ROWS = 5;
    const all = v?.players || [];
    const players = all.slice(0, MAX_ROWS);
    const rest = all.slice(MAX_ROWS);
    const hidden = rest.length;
    const top = Math.max(1, ...players.map((p) => p.ap || 0));
    const head = `<div class="a2dPvpHead"><span>⚔ <b>${v?.kills || 0}</b> kill${(v?.kills || 0) > 1 ? "s" : ""}</span>` +
      `<span>🤝 <b>${v?.assists || 0}</b> assist${(v?.assists || 0) > 1 ? "s" : ""}</span>` +
      (v?.group ? `<span title="Joueurs tués par ton groupe sans que tu les touches : ils rapportent quand même des AP">👥 <b>${v.group}</b> groupe</span>` : "") +
      ((v?.recent || []).some((e) => e.type === "death") ? `<span title="Tes morts face à un joueur (les 20 dernières)">☠ <b>${v.recent.filter((e) => e.type === "death").length}</b> mort${v.recent.filter((e) => e.type === "death").length > 1 ? "s" : ""}</span>` : "") +
      `<span class="a2dPvpTot">◆ <b>+${fmt(v?.pvpAp || 0)}</b> AP</span>` +
      `<button type="button" class="a2dPvpReset" title="Remettre la vue PvP à zéro">↺</button></div>`;
    const rows = players.length
      ? players.map((p, i) => {
          const n = (p.kills || 0) + (p.assists || 0) + (p.group || 0);
          const tip = `${p.kills || 0} kill${p.kills > 1 ? "s" : ""}, ${p.assists || 0} assist${p.assists > 1 ? "s" : ""}` +
            (p.group ? `, ${p.group} par le groupe` : "");
          const cls = p.kills ? "" : p.assists ? " isAssist" : " isGroup";
          return `<div class="a2dPvpRow${cls}" title="${esc(tip)}">
            <span class="a2dPvpFill" style="width:${((p.ap || 0) / top) * 100}%"></span>
            <span class="a2dPvpRank">${i + 1}</span>
            <span class="a2dPvpName">${esc(p.name)}${n > 1 ? `<small>×${n}</small>` : ""}</span>
            <span class="a2dPvpAp">${p.ap ? `+${fmt(p.ap)}` : "—"}<small>AP</small></span>
          </div>`;
        }).join("")
      : `<div class="a2dPvpEmpty">Aucun joueur tué pour l'instant.<br><small>Chaque kill, assist ou kill de ton groupe qui rapporte des AP s'ajoute ici.</small></div>`;
    const html = head + `<div class="a2dPvpRows">${rows}</div>` +
      (hidden > 0
        ? `<button type="button" class="a2dPvpMore${more ? " isOpen" : ""}">${more ? "▴" : "▾"} ${hidden} autre${hidden > 1 ? "s" : ""} joueur${hidden > 1 ? "s" : ""} · +${fmt(rest.reduce((t, p) => t + (p.ap || 0), 0))} AP</button>` +
          (more ? `<div class="a2dPvpRest">${rest.map((p, i) => `<div class="a2dPvpMini${p.kills ? "" : p.assists ? " isAssist" : " isGroup"}"><span class="a2dPvpRank">${MAX_ROWS + i + 1}</span><span class="a2dPvpName">${esc(p.name)}${(p.kills || 0) + (p.assists || 0) + (p.group || 0) > 1 ? `<small>×${(p.kills || 0) + (p.assists || 0) + (p.group || 0)}</small>` : ""}</span><span class="a2dPvpAp">${p.ap ? `+${fmt(p.ap)}` : "—"}<small>AP</small></span></div>`).join("")}</div>` : "")
        : "") +
      (v?.otherAp ? `<div class="a2dPvpOther">+${fmt(v.otherAp)} AP gagnés hors PvP</div>` : "") +
      recentHtml(v?.recent);
    // Comparé au dernier HTML écrit, pas à b.innerHTML : le navigateur le
    // réécrit autrement (guillemets, entités), si bien que la vue était
    // remplacée chaque seconde, et un clic à cheval sur ce remplacement
    // (bouton enfoncé sur l'ancienne ligne, relâché sur la nouvelle) se perdait.
    if (html !== lastHtml) {
      lastHtml = html;
      b.innerHTML = html;
      // Les zones cliquables même verrouillé suivent les lignes (core.js).
      requestAnimationFrame(() => window._dpsApp?._sendLockBtnRect?.());
    }
  }

  async function tick() {
    if (!on) return;
    const invoke = window.__TAURI__?.core?.invoke;
    if (!invoke) return;
    try { render(await invoke("a2d_pvp_state")); } catch {}
  }

  function apply() {
    document.querySelector(".meter")?.classList.toggle("a2dPvpOn", on);
    const b = node();
    if (b) b.hidden = !on;
    clearInterval(timer);
    timer = on ? setInterval(tick, 1000) : null;
    if (on) tick();
    requestAnimationFrame(() => { window.javaBridge?.updateOverlaySize?.(); window._dpsApp?._sendLockBtnRect?.(); });
  }

  window.A2dPvp = {
    isOn: () => on,
    setOn(v) {
      on = !!v;
      try { localStorage.setItem(KEY, on ? "1" : "0"); } catch {}
      apply();
    },
  };
  const start = () => { apply(); window.dpsApp?.updateTargetModeButton?.(); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(start, 300));
  else setTimeout(start, 300);
})();
