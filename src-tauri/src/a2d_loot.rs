//! Aion2DpsMeter : onglet Butin. Pendant un timer lancé par le joueur, le
//! meter compte ce que rapportent les monstres qu'il tue : les monstres
//! eux-mêmes (mort d'une cible qu'il a frappée), le kinah gagné (chaque gain
//! `a6 ff` du compteur de kinah du jour), les Points Abyssaux gagnés (chaque
//! nouveau total `ab ff`) et les objets qu'il gagne aux dés (`28 57`).
//!
//! Ici, seulement le journal de ces gains, horodatés ; le tri (un gain ne
//! compte que s'il suit la mort d'un monstre de près) se fait dans
//! l'onglet (public/src/js/a2dLoot.js).

use std::collections::VecDeque;
use std::sync::Mutex;

use serde::Serialize;

const MAX_EVENTS: usize = 20_000;

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum LootEvent {
    /// Un monstre que tu as frappé vient de mourir.
    Kill { at: i64, code: i32 },
    /// Kinah gagné.
    Kinah { at: i64, gain: u64 },
    /// Points Abyssaux gagnés.
    Abyss { at: i64, gain: u64 },
    /// Un objet gagné aux dés.
    #[serde(rename_all = "camelCase")]
    Item { at: i64, item_id: u32 },
}

impl LootEvent {
    fn at(&self) -> i64 {
        match self {
            Self::Kill { at, .. } | Self::Kinah { at, .. } | Self::Abyss { at, .. } | Self::Item { at, .. } => *at,
        }
    }
}

struct Log {
    events: VecDeque<LootEvent>,
    abyss_total: Option<u64>,
}

static LOG: Mutex<Log> = Mutex::new(Log { events: VecDeque::new(), abyss_total: None });

fn push(e: LootEvent) {
    if let Ok(mut log) = LOG.lock() {
        log.events.push_back(e);
        while log.events.len() > MAX_EVENTS {
            log.events.pop_front();
        }
    }
}

pub fn kill(code: i32, at: i64) {
    push(LootEvent::Kill { at, code });
}

/// Le kinah du jour passe de `before` à `now` : le gain (après la
/// réinitialisation quotidienne, le compteur repart de 0).
pub fn kinah(before: Option<u64>, now: u64, at: i64) {
    let Some(before) = before else { return };
    let gain = if now >= before { now - before } else { now };
    if gain > 0 && gain <= 1_000_000 {
        push(LootEvent::Kinah { at, gain });
    }
}

/// Un nouveau total de Points Abyssaux : le gain depuis le précédent.
pub fn abyss_total(total: u64, at: i64) {
    let before = LOG.lock().ok().and_then(|mut log| log.abyss_total.replace(total));
    if let Some(before) = before {
        if total > before && total - before <= 200_000 {
            push(LootEvent::Abyss { at, gain: total - before });
        }
    }
}

pub fn item(item_id: u32, at: i64) {
    push(LootEvent::Item { at, item_id });
}

/// Les gains depuis `since` (unix ms).
pub fn since(since: i64) -> Vec<LootEvent> {
    LOG.lock().map(|log| log.events.iter().filter(|e| e.at() >= since).cloned().collect()).unwrap_or_default()
}

/// Le journal depuis `since`, avec le nom de chaque monstre.
#[cfg(feature = "desktop")]
#[tauri::command]
pub fn a2d_loot_since(app: tauri::AppHandle, since: i64) -> serde_json::Value {
    use tauri::Manager;
    let state = app.try_state::<crate::app::AppState>();
    let events: Vec<serde_json::Value> = self::since(since)
        .into_iter()
        .map(|e| {
            let mut v = serde_json::to_value(&e).unwrap_or_default();
            if let (LootEvent::Kill { code, .. }, Some(state)) = (&e, state.as_ref()) {
                v["name"] = serde_json::Value::String(state.npc_lookup.get_npc_name(*code));
            }
            v
        })
        .collect();
    serde_json::json!({ "now": crate::clock::now_ms(), "events": events })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gains_de_kinah_et_de_points_abyssaux() {
        let t0 = 9_000_000_000_000;
        kinah(None, 500, t0); // le premier relevé n'est pas un gain
        kinah(Some(500), 1_017, t0 + 1);
        kinah(Some(990_000), 300, t0 + 2); // après la réinitialisation
        abyss_total(1_000, t0 + 3);
        abyss_total(1_913, t0 + 4);
        abyss_total(1_913, t0 + 5);
        let got: Vec<String> = since(t0).iter().map(|e| format!("{e:?}")).collect();
        assert_eq!(got, vec![
            format!("{:?}", LootEvent::Kinah { at: t0 + 1, gain: 517 }),
            format!("{:?}", LootEvent::Kinah { at: t0 + 2, gain: 300 }),
            format!("{:?}", LootEvent::Abyss { at: t0 + 4, gain: 913 }),
        ]);
    }
}
