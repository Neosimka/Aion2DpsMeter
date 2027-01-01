//! Aion2DpsMeter : panneau Événements de l'overlay (Failles, invasions,
//! festivals, sièges, boss programmés et boss de terrain).
//!
//! Les horaires viennent des tables du jeu (public/src/js/a2dEventsData.js,
//! repris d'Event Timers d'A2Tools) ; il ne faut ici que le serveur du
//! personnage, pour l'heure du serveur et la faction, et les timers des boss de
//! terrain que les meters des joueurs publient sur a2tools.app.

use serde_json::Value;

/// Le personnage connu du meter : nom, serveur, niveau, classe.
#[tauri::command]
pub fn a2d_character(app: tauri::AppHandle) -> Option<Value> {
    crate::plugins::character(&app)
}

/// Aion2DpsMeter : le meter sait-il quel personnage est le tien ? `combat` :
/// il a compté des dégâts dans les 3 dernières minutes (le jeu tourne et la
/// capture marche) ; `known` : il connaît l'entité de ton personnage. Les deux
/// fois où le jeu a déplacé sa fiche de connexion (décembre 2026), `known`
/// restait faux et le butin et le farm du jour restaient vides sans rien dire.
#[tauri::command]
pub fn a2d_self_status(state: tauri::State<'_, crate::app::AppState>) -> Value {
    let storage = &state.data_storage;
    let now = crate::clock::now_ms();
    let combat = storage.last_damage_ms().is_some_and(|at| now - at < 3 * 60_000);
    // En ville, les combats des autres joueurs suffisaient à lever l'alerte :
    // elle ne compte plus que dans un donjon ou en groupe, là où tu combats.
    let in_dungeon = storage.current_map_id().is_some_and(crate::combat::data_storage::is_dungeon_map);
    let in_party = !storage.get_party_members().is_empty();
    serde_json::json!({
        "combat": combat && (in_dungeon || in_party),
        "known": storage.local_player_id().is_some(),
    })
}

/// Aion2DpsMeter : l'assistant du premier lancement (La Chevrerie). Npcap
/// chargé, jeu lancé (processus ou fenêtre ; null où le meter ne sait pas le
/// voir), trafic du jeu capté (des dégâts comptés depuis le lancement) et
/// personnage reconnu.
#[tauri::command]
pub fn a2d_setup_status(state: tauri::State<'_, crate::app::AppState>) -> Value {
    let storage = &state.data_storage;
    serde_json::json!({
        "npcap": crate::platform::pcap::library_available(),
        "game": crate::platform::window_detector::game_running_for_meter_visibility(),
        "captured": storage.last_damage_ms().is_some(),
        "known": storage.local_player_id().is_some(),
    })
}

/// Les timers des boss de terrain d'un serveur (flux d'a2tools.app), ou None
/// si ce serveur n'en a pas encore.
#[tauri::command]
pub async fn a2d_boss_timers(app: tauri::AppHandle, server: u32) -> Result<Option<Value>, String> {
    if !(1000..10000).contains(&server) {
        return Err("not a server id".into());
    }
    crate::plugins::boss_timers(&app, server).await
}

/// L'heure exacte (ms), d'après le serveur qui publie les timers (en-tête
/// `Date` de sa réponse) : l'horloge du PC peut dériver de plusieurs dizaines
/// de secondes, et les timers des boss sont des heures absolues.
#[cfg(feature = "online")]
#[tauri::command]
pub async fn a2d_server_clock(app: tauri::AppHandle) -> Result<i64, String> {
    use tauri::Manager;
    let state = app.try_state::<crate::app::AppState>().ok_or("no app state")?;
    let sent = chrono::Utc::now().timestamp_millis();
    let res = state
        .http
        .head("https://cdn.a2tools.app/feeds/boss-timers/1103.json")
        .timeout(std::time::Duration::from_secs(10))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let back = chrono::Utc::now().timestamp_millis();
    let date = res
        .headers()
        .get(reqwest::header::DATE)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| chrono::DateTime::parse_from_rfc2822(v).ok())
        .ok_or("no Date header")?;
    // L'en-tête est à la seconde près : +500 ms pour viser le milieu, et
    // l'aller-retour partagé en deux.
    let server = date.timestamp_millis() + 500;
    Ok(server + (back - sent) / 2 - back + chrono::Utc::now().timestamp_millis())
}

#[cfg(not(feature = "online"))]
#[tauri::command]
pub async fn a2d_server_clock() -> Result<i64, String> {
    Err("this meter is built without network features".into())
}
