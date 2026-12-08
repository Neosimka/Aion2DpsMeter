//! Aion2DpsMeter : la fenêtre principale (« hub », `a2d-hub.html`), à côté de
//! l'overlay. Une vraie fenêtre Windows, avec sa barre de titre et sa place dans
//! la barre des tâches : Accueil, Combats, Checklist, Minuteurs, Familiers,
//! Légion, Réglages. Elle ne lit rien de plus que le meter : elle affiche ce
//! qu'il sait déjà (compteurs du personnage, horaires, combats gardés).

use tauri::Manager;

use crate::app::AppState;

pub const LABEL: &str = "a2d-hub";
const GEOM_KEY: &str = "dpsMeter.hubGeom";
const WIDTH: f64 = 1180.0;
const HEIGHT: f64 = 780.0;

/// x,y en pixels physiques ; largeur et hauteur en pixels logiques.
fn saved_geom(app: &tauri::AppHandle) -> Option<(i32, i32, f64, f64)> {
    let value = app.try_state::<AppState>()?.settings.get(GEOM_KEY)?;
    let mut it = value.split(',').map(str::trim);
    let x = it.next()?.parse().ok()?;
    let y = it.next()?.parse().ok()?;
    let w: f64 = it.next()?.parse().ok()?;
    let h: f64 = it.next()?.parse().ok()?;
    (w >= 640.0 && h >= 420.0).then_some((x, y, w, h))
}

/// Place et taille gardées à chaque déplacement ou redimensionnement.
pub fn note_geometry(window: &tauri::Window) {
    if window.is_minimized().unwrap_or(false) || window.is_maximized().unwrap_or(false) {
        return;
    }
    let (Ok(pos), Ok(size), Ok(scale)) = (window.outer_position(), window.inner_size(), window.scale_factor()) else {
        return;
    };
    if let Some(state) = window.app_handle().try_state::<AppState>() {
        let w = f64::from(size.width) / scale;
        let h = f64::from(size.height) / scale;
        state.settings.set(GEOM_KEY, &format!("{},{},{:.0},{:.0}", pos.x, pos.y, w, h));
    }
}

/// Ouvre la fenêtre principale (ou la ramène devant), sur une page donnée.
pub fn open(app: &tauri::AppHandle, page: Option<&str>) -> Result<(), String> {
    if let Some(win) = app.get_webview_window(LABEL) {
        let _ = win.unminimize();
        let _ = win.show();
        crate::platform::window::bring_forward(&win);
        let _ = win.set_focus();
        if let Some(page) = page {
            use tauri::Emitter;
            let _ = app.emit_to(LABEL, "a2d-hub-page", page);
        }
        return Ok(());
    }
    let url = match page {
        Some(p) if p.chars().all(|c| c.is_ascii_alphanumeric()) => format!("a2d-hub.html#{p}"),
        _ => "a2d-hub.html".to_string(),
    };
    let geom = saved_geom(app);
    let (w, h) = geom.map_or((WIDTH, HEIGHT), |(_, _, w, h)| (w, h));
    let win = crate::platform::window::share_process(
        tauri::WebviewWindowBuilder::new(app, LABEL, tauri::WebviewUrl::App(url.into())),
        crate::platform::ProcessGroup::Meter,
    )
    .title("Aion2DpsMeter")
    .inner_size(w, h)
    .min_inner_size(820.0, 520.0)
    .decorations(true)
    .resizable(true)
    .visible(true)
    .build()
    .map_err(|e| e.to_string())?;
    crate::platform::window::joined(&win, crate::platform::ProcessGroup::Meter);
    match geom {
        Some((x, y, _, _)) => {
            let _ = win.set_position(tauri::PhysicalPosition::new(x, y));
        }
        None => {
            let _ = win.center();
        }
    }
    let _ = win.set_focus();
    Ok(())
}

#[tauri::command]
pub async fn a2d_hub_open(app: tauri::AppHandle, page: Option<String>) -> Result<(), String> {
    open(&app, page.as_deref())
}
