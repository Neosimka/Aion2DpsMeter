//! Aion2DpsMeter : la fenêtre Recharges. Des barres de sorts et de buffs
//! (`a2d-cd.html`), chacune sa petite fenêtre transparente posée où le joueur
//! veut par-dessus le jeu, à la taille qu'il veut. Elles ne prennent jamais le
//! focus et laissent passer les clics, sauf en mode « placer ».
//!
//! Ce que le jeu envoie, et seulement pour son propre personnage :
//!   `01 38` un sort lancé (son id ; plus envoyé depuis le patch du 16/12),
//!   `02 38` un lancer (le sien : le sort avec ses spécialisations) ; `47 38` les recharges en cours (groupe,
//!   ms restantes) ; `2A`/`2B`/`2C 38` un buff posé, changé, retiré.
//! La durée d'une recharge n'est pas dans le trafic : la page part de la durée
//! des tables, réduite par la réduction de recharge, puis apprend la vraie
//! durée quand la liste complète arrive (`a2dCd.js`).

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};

use serde_json::Value;
use tauri::{Emitter, Manager};

use crate::app::AppState;
use crate::plugins::decoder::{Decoder, DecoderSpec};

pub const PREFIX: &str = "a2d-cd-";
/// Les barres, réglées dans la fenêtre principale (page Recharges), en JSON.
pub const BARS_KEY: &str = "dpsMeter.cdBars";
const MAX_BARS: usize = 8;

const DECODERS: &str = r#"[
 {"name":"used","opcode":"01 38","fields":[{"type":"skip:3"},{"name":"skill","type":"u32"}]},
 {"name":"cast","opcode":"02 38","self":"caster","fields":[{"name":"caster","type":"varint"},{"type":"skip:1"},{"name":"skill","type":"u32"}]},
 {"name":"cooldowns","opcode":"47 38","fields":[{"name":"skills","type":"list","count":"u8","fields":[{"name":"group","type":"u32"},{"name":"ms","type":"varint"}]}]}
]"#;

struct Cd {
    decoders: Vec<Decoder>,
    app: Option<tauri::AppHandle>,
}

static CD: OnceLock<Mutex<Cd>> = OnceLock::new();
/// Une barre au moins est ouverte : sinon rien n'est lu.
static ACTIVE: AtomicBool = AtomicBool::new(false);
/// Mode « placer » : les barres se déplacent à la souris.
static EDITING: AtomicBool = AtomicBool::new(false);

fn cd() -> &'static Mutex<Cd> {
    CD.get_or_init(|| {
        let specs: Vec<DecoderSpec> = serde_json::from_str(DECODERS).unwrap_or_default();
        let decoders = specs.iter().filter_map(|s| Decoder::compile(s).ok()).collect();
        Mutex::new(Cd { decoders, app: None })
    })
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or_default()
}

/// Au démarrage : ouvre les barres allumées la dernière fois.
pub fn init(app: &tauri::AppHandle) {
    if let Ok(mut c) = cd().lock() {
        c.app = Some(app.clone());
    }
    let _ = sync(app);
}

/// Chaque trame lue : celles des recharges et des buffs, pour soi seulement.
pub fn frame(packet: &[u8]) {
    if !ACTIVE.load(Ordering::Relaxed) {
        return;
    }
    let len = crate::capture::stream_processor::read_varint(packet, 0).length;
    if len <= 0 {
        return;
    }
    let at = len as usize;
    let Some(op) = packet.get(at..at + 2) else { return };
    // Les buffs : lus par le parseur du meter (abnormal.rs), qui connaît les
    // retraits en liste et la liste complète au chargement d'une carte.
    if matches!((op[0], op[1]), (0x2A | 0x2B | 0x2C, 0x38) | (0x33, 0x36)) {
        buffs(packet);
        return;
    }
    if op[1] != 0x38 || !matches!(op[0], 0x01 | 0x02 | 0x47) {
        return;
    }
    let body = &packet[at + 2..];
    let (decoder, app) = {
        let Ok(c) = cd().lock() else { return };
        let Some(d) = c.decoders.iter().find(|d| d.opcode == op).cloned() else { return };
        let Some(app) = c.app.clone() else { return };
        (d, app)
    };
    let Some(data) = decoder.decode(body) else { return };
    // Les lancers (02 38) : les siens seulement. Depuis le patch du 16/12, le
    // jeu n'envoie plus de 01 38 pour ses propres sorts, c'est le seul signal.
    if let Some(field) = &decoder.self_field {
        let me = app.try_state::<AppState>().and_then(|s| s.data_storage.local_player_id());
        if me.is_none() || me != data.get(field).and_then(Value::as_i64) {
            return;
        }
    }
    emit(&app, &decoder.name, data);
}

fn applied(a: &crate::capture::abnormal::Applied) -> Value {
    serde_json::json!({
        "entity": a.entity, "instance": a.instance, "abnormal": a.abnormal,
        "length": a.length_ms.unwrap_or(0), "end": a.end_ms.unwrap_or(0), "caster": a.caster,
    })
}

/// Les buffs posés, changés, retirés sur soi, et la liste entière de ceux qu'on
/// a au chargement d'une carte (elle remplace tout : rien ne reste coincé).
fn buffs(packet: &[u8]) {
    use crate::capture::abnormal::{parse, Record};
    let Some(record) = parse(packet) else { return };
    let Some(app) = cd().lock().ok().and_then(|c| c.app.clone()) else { return };
    let me = app.try_state::<AppState>().and_then(|s| s.data_storage.local_player_id());
    let mine = |entity: i32| me.is_some() && me == Some(i64::from(entity));
    let (name, data) = match record {
        Record::Added(a) if mine(a.entity) => ("buff-added", applied(&a)),
        Record::Changed(a) if mine(a.entity) => ("buff-changed", applied(&a)),
        Record::Removed { entity, list } if mine(entity) => {
            ("buff-removed", serde_json::json!({ "instances": list.iter().map(|r| r.instance).collect::<Vec<_>>() }))
        }
        Record::Listed { own: true, list, .. } => ("buff-list", serde_json::json!({ "list": list.iter().map(applied).collect::<Vec<_>>() })),
        _ => return,
    };
    emit(&app, name, data);
}

fn emit(app: &tauri::AppHandle, name: &str, data: Value) {
    let event = serde_json::json!({ "e": name, "d": data, "at": now_ms() });
    for (label, _) in app.webview_windows() {
        if label.starts_with(PREFIX) {
            let _ = app.emit_to(label.as_str(), "a2d-cd", &event);
        }
    }
}

fn bars(app: &tauri::AppHandle) -> Vec<Value> {
    app.try_state::<AppState>()
        .and_then(|s| s.settings.get(BARS_KEY))
        .and_then(|t| serde_json::from_str::<Vec<Value>>(&t).ok())
        .unwrap_or_default()
}

fn geom_key(label: &str) -> String {
    format!("dpsMeter.cdGeom.{label}")
}

fn saved_pos(app: &tauri::AppHandle, label: &str) -> Option<(i32, i32)> {
    let v = app.try_state::<AppState>()?.settings.get(&geom_key(label))?;
    let mut it = v.split(',').map(str::trim);
    Some((it.next()?.parse().ok()?, it.next()?.parse().ok()?))
}

/// Place gardée à chaque déplacement.
pub fn note_geometry(window: &tauri::Window) {
    let Ok(pos) = window.outer_position() else { return };
    if let Some(state) = window.app_handle().try_state::<AppState>() {
        state.settings.set(&geom_key(window.label()), &format!("{},{}", pos.x, pos.y));
    }
}

fn apply_edit(app: &tauri::AppHandle) {
    let editing = EDITING.load(Ordering::Relaxed);
    for (label, win) in app.webview_windows() {
        if label.starts_with(PREFIX) {
            let _ = win.set_ignore_cursor_events(!editing);
        }
    }
    let _ = app.emit("a2d-cd-edit", editing);
}

/// Ouvre les barres allumées, ferme les autres.
fn sync(app: &tauri::AppHandle) -> Result<(), String> {
    let wanted: Vec<String> = bars(app)
        .iter()
        .take(MAX_BARS)
        .filter(|b| b.get("on").and_then(Value::as_bool).unwrap_or(false))
        .filter_map(|b| b.get("id").and_then(Value::as_str).map(str::to_string))
        .filter(|id| !id.is_empty() && id.len() <= 12 && id.chars().all(|c| c.is_ascii_alphanumeric()))
        .map(|id| format!("{PREFIX}{id}"))
        .collect();
    for (label, win) in app.webview_windows() {
        if label.starts_with(PREFIX) && !wanted.contains(&label) {
            let _ = win.close();
        }
    }
    let front = crate::platform::window::front_window();
    for label in &wanted {
        if app.get_webview_window(label).is_some() {
            continue;
        }
        let win = crate::platform::window::share_process(
            tauri::WebviewWindowBuilder::new(app, label, tauri::WebviewUrl::App("a2d-cd.html".into())),
            crate::platform::ProcessGroup::Meter,
        )
        .title("Aion2DpsMeter")
        .inner_size(200.0, 64.0)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .build()
        .map_err(|e| e.to_string())?;
        crate::platform::window::joined(&win, crate::platform::ProcessGroup::Meter);
        crate::platform::window::never_activate(&win, front);
        match saved_pos(app, label) {
            Some((x, y)) => {
                let _ = win.set_position(tauri::PhysicalPosition::new(x, y));
            }
            None => {
                let _ = win.center();
            }
        }
    }
    ACTIVE.store(!wanted.is_empty(), Ordering::Relaxed);
    if wanted.is_empty() {
        EDITING.store(false, Ordering::Relaxed);
    }
    apply_edit(app);
    Ok(())
}

/// Les barres ont changé (page Recharges) : ouvrir ou fermer leurs fenêtres.
#[tauri::command]
pub async fn a2d_cd_sync(app: tauri::AppHandle) -> Result<(), String> {
    if let Ok(mut c) = cd().lock() {
        c.app.get_or_insert_with(|| app.clone());
    }
    sync(&app)
}

/// Mode « placer » : on, les barres se déplacent ; off, les clics passent.
#[tauri::command]
pub fn a2d_cd_edit(app: tauri::AppHandle, on: bool) -> Result<bool, String> {
    EDITING.store(on && ACTIVE.load(Ordering::Relaxed), Ordering::Relaxed);
    apply_edit(&app);
    Ok(EDITING.load(Ordering::Relaxed))
}

/// Une barre demande où en est le mode « placer » (à son ouverture).
#[tauri::command]
pub fn a2d_cd_editing() -> bool {
    EDITING.load(Ordering::Relaxed)
}

/// La barre se met à la taille de ses icônes.
#[tauri::command]
pub fn a2d_cd_fit(window: tauri::WebviewWindow, w: f64, h: f64) -> Result<(), String> {
    if !window.label().starts_with(PREFIX) {
        return Err("pas une barre".into());
    }
    let w = w.clamp(24.0, 2400.0);
    let h = h.clamp(24.0, 1600.0);
    crate::platform::window::set_size(&window, tauri::LogicalSize::new(w, h).into());
    Ok(())
}

/// La déplacer à la souris (mode « placer » seulement).
#[tauri::command]
pub fn a2d_cd_drag(window: tauri::WebviewWindow) -> Result<(), String> {
    if window.label().starts_with(PREFIX) && EDITING.load(Ordering::Relaxed) {
        crate::platform::window::start_drag(&window);
    }
    Ok(())
}
