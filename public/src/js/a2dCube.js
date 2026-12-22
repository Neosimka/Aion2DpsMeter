// Aion2DpsMeter : « Cube caché à proximité ». Un bandeau en haut du meter tant
// que le serveur a un cube caché dans ta zone de visibilité (40 à 60 m), avec
// un petit carillon à l'arrivée d'un nouveau cube (coupable). Lu dans
// a2d_cube.rs, réseau seulement.
(() => {
  if (window.A2_VIEW && window.A2_VIEW !== "main") return;
  const SOUND_KEY = "a2d.cube.sound";
  const OFF_KEY = "a2d.cube.off";
  let sound = true;
  let off = false;
  try { sound = localStorage.getItem(SOUND_KEY) !== "0"; off = localStorage.getItem(OFF_KEY) === "1"; } catch {}
  let box = null;
  let seen = new Set();
  let lastHtml = "";

  function chime() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      [880, 1320].forEach((f, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = "sine"; o.frequency.value = f;
        const t = ctx.currentTime + i * 0.12;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
        o.connect(g).connect(ctx.destination);
        o.start(t); o.stop(t + 0.4);
      });
      setTimeout(() => ctx.close(), 900);
    } catch {}
  }

  function node() {
    if (box?.isConnected) return box;
    const list = document.querySelector(".meter > .list, .meter .list:not(.barPreviewList)");
    if (!list) return null;
    box = document.createElement("div");
    box.className = "a2dCubeAlert";
    box.setAttribute("data-no-drag", "");
    box.hidden = true;
    list.insertAdjacentElement("beforebegin", box);
    box.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || !e.target.closest(".a2dCubeMute")) return;
      e.stopPropagation();
      sound = !sound;
      try { localStorage.setItem(SOUND_KEY, sound ? "1" : "0"); } catch {}
      lastHtml = "";
      tick();
    });
    return box;
  }

  async function tick() {
    const invoke = window.__TAURI__?.core?.invoke;
    const b = node();
    if (!invoke || !b) return;
    let s;
    try { s = await invoke("a2d_cube_state"); } catch { return; }
    const cubes = off ? [] : s?.cubes || [];
    const fresh = cubes.filter((c) => !seen.has(c.entity));
    cubes.forEach((c) => seen.add(c.entity));
    if (seen.size > 500) seen = new Set(cubes.map((c) => c.entity));
    if (fresh.length && sound) chime();
    const show = cubes.length > 0;
    const html = show
      ? `<span class="a2dCubeIcon">◆</span><b>Cube caché à proximité</b>${cubes.length > 1 ? `<small>×${cubes.length}</small>` : ""}` +
        `<button type="button" class="a2dCubeMute" title="${sound ? "Couper le carillon" : "Remettre le carillon"}">${sound ? "🔔" : "🔕"}</button>`
      : "";
    if (html !== lastHtml) {
      lastHtml = html;
      b.innerHTML = html;
      b.hidden = !show;
      requestAnimationFrame(() => { window.javaBridge?.updateOverlaySize?.(); window._dpsApp?._sendLockBtnRect?.(); });
    }
  }

  window.A2dCube = {
    isOff: () => off,
    isShown: () => !!box && !box.hidden,
    setOff(v) { off = !!v; try { localStorage.setItem(OFF_KEY, off ? "1" : "0"); } catch {} lastHtml = ""; tick(); },
  };
  const start = () => { setInterval(tick, 1500); tick(); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(start, 400));
  else setTimeout(start, 400);
})();
