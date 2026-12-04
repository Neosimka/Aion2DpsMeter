//! Aion2DpsMeter : onglets détachés du panneau Événements (Événements, Boss,
//! Familiers, Tâches). Chaque onglet détaché devient une petite fenêtre
//! (`a2d-pane.html`) toujours au-dessus du jeu, posée où le joueur veut. Elle
//! garde sa place et sa taille, ne prend jamais le focus et laisse passer les
//! clics quand le meter est verrouillé, comme l'épingle du vol (fp_pin.rs).

use tauri::Manager;

use crate::app::AppState;

pub const PREFIX: &str = "a2d-pane-";
const TABS: [&str; 5] = ["events", "bosses", "pets", "tasks", "loot"];
const WIDTH: f64 = 340.0;
const HEIGHT: f64 = 420.0;

fn geom_key(label: &str) -> String {
    format!("dpsMeter.paneGeom.{label}")
}

fn setting(app: &tauri::AppHandle, key: &str) -> Option<String> {
    app.try_state::<AppState>()?.settings.get(key)
}

fn locked(app: &tauri::AppHandle) -> bool {
    setting(app, crate::fp_pin::LOCKED_KEY).as_deref() == Some("true")
}

/// x,y en pixels physiques ; largeur et hauteur en pixels logiques.
fn saved_geom(app: &tauri::AppHandle, label: &str) -> Option<(i32, i32, f64, f64)> {
    let value = setting(app, &geom_key(label))?;
    let mut it = value.split(',').map(str::trim);
    let x = it.next()?.parse().ok()?;
    let y = it.next()?.parse().ok()?;
    let w: f64 = it.next()?.parse().ok()?;
    let h: f64 = it.next()?.parse().ok()?;
    (w >= 200.0 && h >= 120.0).then_some((x, y, w, h))
}

/// Clics traversants tant que le meter est verrouillé.
pub fn apply_lock(app: &tauri::AppHandle) {
    let lock = locked(app);
    for (label, win) in app.webview_windows() {
        if label.starts_with(PREFIX) {
            let _ = win.set_ignore_cursor_events(lock);
        }
    }
}

/// Place et taille gardées à chaque déplacement ou redimensionnement.
pub fn note_geometry(window: &tauri::Window) {
    let (Ok(pos), Ok(size), Ok(scale)) = (window.outer_position(), window.inner_size(), window.scale_factor()) else {
        return;
    };
    if let Some(state) = window.app_handle().try_state::<AppState>() {
        let w = f64::from(size.width) / scale;
        let h = f64::from(size.height) / scale;
        state.settings.set(&geom_key(window.label()), &format!("{},{},{:.0},{:.0}", pos.x, pos.y, w, h));
    }
}

/// Détacher un onglet (on = true) ou le remettre dans le meter.
#[tauri::command]
pub async fn a2d_pane_show(app: tauri::AppHandle, tab: String, on: bool) -> Result<(), String> {
    if !TABS.contains(&tab.as_str()) {
        return Err("onglet inconnu".into());
    }
    let label = format!("{PREFIX}{tab}");
    if !on {
        if let Some(win) = app.get_webview_window(&label) {
            let _ = win.close();
        }
        return Ok(());
    }
    if app.get_webview_window(&label).is_some() {
        apply_lock(&app);
        return Ok(());
    }
    let (w, h) = saved_geom(&app, &label).map_or((WIDTH, HEIGHT), |(_, _, w, h)| (w, h));
    let front = crate::platform::window::front_window();
    let win = crate::platform::window::share_process(
        tauri::WebviewWindowBuilder::new(&app, &label, tauri::WebviewUrl::App("a2d-pane.html".into())),
        crate::platform::ProcessGroup::Meter,
    )
    .title("Aion2DpsMeter")
    .inner_size(w, h)
    .min_inner_size(220.0, 140.0)
    .decorations(false)
    .shadow(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(true)
    .focused(false)
    .build()
    .map_err(|e| e.to_string())?;
    crate::platform::window::joined(&win, crate::platform::ProcessGroup::Meter);
    // Jamais devant le jeu au clavier.
    crate::platform::window::never_activate(&win, front);
    crate::platform::window::set_size(&win, tauri::LogicalSize::new(w, h).into());
    if let Some((x, y, _, _)) = saved_geom(&app, &label) {
        let _ = win.set_position(tauri::PhysicalPosition::new(x, y));
    }
    apply_lock(&app);
    Ok(())
}

/// La barre de la fenêtre détachée : la déplacer (sauf meter verrouillé).
#[tauri::command]
pub fn a2d_pane_drag(app: tauri::AppHandle, window: tauri::WebviewWindow) -> Result<(), String> {
    if window.label().starts_with(PREFIX) && !locked(&app) {
        crate::platform::window::start_drag(&window);
    }
    Ok(())
}
