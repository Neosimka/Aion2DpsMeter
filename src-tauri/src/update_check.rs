//! The update check, in the backend (2.0.80 on).
//!
//! The page used to fetch the manifest, read it and hand the package URL and
//! hash to `show_update_window`, so whatever ran in the page chose what got
//! installed (security audit H1). Now the meter fetches the manifest itself
//! from a fixed address, checks its Ed25519 signature
//! (`latest-v2.json.sig`, made by `tools/sign-manifest.mjs` with a key that
//! is not the plugin catalog's), refuses anything not newer than the running
//! version, and only then offers it.
//!
//! 2.0.80 still accepted a manifest without a signature (logged), so the
//! release that started signing couldn't strand anyone. Every manifest has
//! been signed since, so from 2.0.81 one without is refused, as is a wrong
//! signature (`REQUIRE_SIGNATURE`).

use ed25519_dalek::{Signature, VerifyingKey};
use serde::Deserialize;
use std::time::Duration;

// Aion2DpsMeter : nos mises à jour et nos notes viennent de notre dépôt GitHub,
// jamais du CDN d'A2Tools (sa mise à jour remplacerait notre meter par le sien).
// Le manifeste (latest.json, écrit par .github/workflows/release.yml) n'est pas
// signé : il est lu en HTTPS sur GitHub, et le paquet n'est installé que si son
// SHA-256 correspond à celui du manifeste.
pub const REPO: &str = "Neosimka/Aion2DpsMeter";
pub const MANIFEST_URL: &str = "https://raw.githubusercontent.com/Neosimka/Aion2DpsMeter/main/latest.json";
/// Settings › Quoi de neuf : changelog.json, à la racine du dépôt.
pub const CHANGELOG_URL: &str = "https://raw.githubusercontent.com/Neosimka/Aion2DpsMeter/main/changelog.json";

/// The update key's public half (Ed25519), made 2026-10-27. The private
/// half is kept off the repository, on the publisher's PC.
pub(crate) const UPDATE_PUBLIC_KEY_HEX: &str = "dab40e70aa5e31e705c0b4b178d17c8a40859bec4aa2dcc9cff088b958b5c020";

/// Whether a manifest without a signature is refused. Off in 2.0.80, which
/// started the signing; on from 2.0.81 (security audit H1).
#[allow(dead_code)]
const REQUIRE_SIGNATURE: bool = true;

const TIMEOUT: Duration = Duration::from_secs(15);
/// The manifest is a few hundred bytes; anything far bigger isn't it.
const MAX_MANIFEST: usize = 64 * 1024;
/// Five releases' notes in four languages are some 40 KB.
const MAX_CHANGELOG: usize = 1024 * 1024;
/// An Ed25519 signature in hex is 128 characters.
#[allow(dead_code)]
const MAX_SIGNATURE: usize = 1024;

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub version: String,
    #[serde(default)]
    pub msi_url: String,
    #[serde(default)]
    pub arch_url: String,
    #[serde(default)]
    pub deb_url: String,
    #[serde(default)]
    pub rpm_url: String,
    #[serde(default)]
    pub msi_sha256: String,
    #[serde(default)]
    pub arch_sha256: String,
    #[serde(default)]
    pub deb_sha256: String,
    #[serde(default)]
    pub rpm_sha256: String,
    /// The newest game-data set out (`crate::game_data`); 0 when the
    /// manifest names none. Meters before 2.1.25 ignore it.
    #[serde(default)]
    pub data_serial: u64,
}

/// Aion2DpsMeter : la moitié publique de NOTRE clé de mise à jour (Ed25519,
/// `tools/a2d/make-update-key.mjs`). Vide tant qu'elle n'est pas faite : le
/// manifeste n'est alors pas vérifié. La moitié privée est le secret GitHub
/// `UPDATE_SIGNING_KEY`, avec lequel release.yml et data-serial.yml signent
/// latest.json (latest.json.sig).
pub(crate) const OUR_UPDATE_PUBLIC_KEY_HEX: &str = "";
/// Une fois quelques versions signées publiées sans souci : `true`, et un
/// manifeste sans signature est refusé. Avant, il est accepté (avec un
/// avertissement dans le journal), pour ne bloquer personne pendant la mise
/// en place. Une signature présente et fausse est toujours refusée.
const REQUIRE_OUR_SIGNATURE: bool = false;

/// Fetch the manifest and read it.
pub async fn fetch(client: &reqwest::Client) -> Result<Manifest, String> {
    let mut body = get(client, MANIFEST_URL, MAX_MANIFEST).await?.ok_or("no update manifest")?;
    if !OUR_UPDATE_PUBLIC_KEY_HEX.is_empty() {
        // Les deux fichiers sont lus séparément et GitHub garde chacun quelques
        // minutes en cache : juste après une publication, l'un peut être le
        // nouveau et l'autre l'ancien. Une signature qui ne va pas est donc
        // relue une fois, avec le manifeste, 20 s plus tard.
        let mut outcome = read_signed(client, &body).await;
        if outcome.is_err() {
            tokio::time::sleep(Duration::from_secs(20)).await;
            body = get(client, MANIFEST_URL, MAX_MANIFEST).await?.ok_or("no update manifest")?;
            outcome = read_signed(client, &body).await;
        }
        outcome?;
    }
    serde_json::from_slice(&body).map_err(|e| format!("update manifest: {e}"))
}

/// Aion2DpsMeter : la signature de `body`, lue et vérifiée. Tant qu'elle
/// n'est pas exigée, une signature illisible (réseau) ne bloque rien.
async fn read_signed(client: &reqwest::Client, body: &[u8]) -> Result<(), String> {
    let sig = match get(client, &format!("{MANIFEST_URL}.sig"), MAX_SIGNATURE).await {
        Ok(sig) => sig,
        Err(e) if !REQUIRE_OUR_SIGNATURE => {
            tracing::warn!("update manifest signature not read: {e}");
            return Ok(());
        }
        Err(e) => return Err(e),
    };
    check_signature(OUR_UPDATE_PUBLIC_KEY_HEX, body, sig.as_deref(), REQUIRE_OUR_SIGNATURE)
}

/// Aion2DpsMeter : le manifeste avec sa signature (ou sans, si on ne l'exige
/// pas encore).
fn check_signature(key_hex: &str, body: &[u8], signature: Option<&[u8]>, required: bool) -> Result<(), String> {
    match signature {
        Some(sig) => verify(key_hex, body, String::from_utf8_lossy(sig).trim()),
        None if required => Err("the update manifest is not signed: not updating from it".into()),
        None => {
            tracing::warn!("update manifest not signed yet (latest.json.sig missing)");
            Ok(())
        }
    }
}

/// The release notes for Settings › Quoi de neuf, as the page shows them:
/// `{ "releases": [{ "version", "date", "notes": { "fr": "…" } }] }`.
pub async fn fetch_changelog(client: &reqwest::Client) -> Result<serde_json::Value, String> {
    let body = get(client, CHANGELOG_URL, MAX_CHANGELOG).await?.ok_or("no release notes")?;
    serde_json::from_slice(&body).map_err(|e| format!("release notes: {e}"))
}

/// A file's bytes, or None when it isn't there (404). Tried again on a
/// poor connection (`crate::cdn`).
async fn get(client: &reqwest::Client, url: &str, cap: usize) -> Result<Option<Vec<u8>>, String> {
    crate::cdn::retry(|| async {
        let response = client.get(url).timeout(TIMEOUT).send().await.map_err(|e| e.to_string())?;
        if response.status() == reqwest::StatusCode::NOT_FOUND {
            return Ok(None);
        }
        if !response.status().is_success() {
            return Err(format!("HTTP {}", response.status()));
        }
        read_capped(response, cap).await.map(Some)
    })
    .await
}

/// A response's body, read only as far as `cap`: a file that is not ours
/// (a bad mirror, a hijacked download) is refused before it is all in
/// memory, not after (#131).
pub(crate) async fn read_capped(mut response: reqwest::Response, cap: usize) -> Result<Vec<u8>, String> {
    if response.content_length().is_some_and(|n| n > cap as u64) {
        return Err(format!("larger than {cap} bytes"));
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
        if body.len() + chunk.len() > cap {
            return Err(format!("larger than {cap} bytes"));
        }
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}

/// Check `body`'s Ed25519 signature (hex) with `key_hex`.
#[allow(dead_code)]
fn verify(key_hex: &str, body: &[u8], signature_hex: &str) -> Result<(), String> {
    let key: [u8; 32] = hex(key_hex).and_then(|k| k.try_into().ok()).ok_or("this build has no update key")?;
    let key = VerifyingKey::from_bytes(&key).map_err(|_| "the update key is not valid")?;
    let signature: [u8; 64] = hex(signature_hex)
        .and_then(|s| s.try_into().ok())
        .ok_or("the update manifest's signature is malformed")?;
    key.verify_strict(body, &Signature::from_bytes(&signature))
        .map_err(|_| "the update manifest's signature does not match: not updating from it".to_string())
}

#[allow(dead_code)]
fn hex(text: &str) -> Option<Vec<u8>> {
    if !text.len().is_multiple_of(2) {
        return None;
    }
    (0..text.len()).step_by(2).map(|i| u8::from_str_radix(text.get(i..i + 2)?, 16).ok()).collect()
}

/// Whether `latest` is newer than `current` ("2.0.80" against "2.0.79"; a
/// leading "v" and a "-pre" part are allowed, a release beats its
/// pre-release). Anything unreadable is not newer: never a downgrade.
pub fn newer(latest: &str, current: &str) -> bool {
    fn parse(v: &str) -> Option<([u64; 3], bool)> {
        let v = v.trim().trim_start_matches(['v', 'V']);
        let (base, pre) = match v.split_once('-') {
            Some((b, _)) => (b, true),
            None => (v, false),
        };
        let mut parts = [0u64; 3];
        let mut n = 0;
        for (i, part) in base.split('.').enumerate() {
            if i >= 3 {
                return None;
            }
            parts[i] = part.parse().ok()?;
            n += 1;
        }
        (n > 0).then_some((parts, pre))
    }
    match (parse(latest), parse(current)) {
        (Some((l, lpre)), Some((c, cpre))) => l > c || (l == c && cpre && !lpre),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    /// tools/sign-manifest.mjs (Node) et le meter (ed25519-dalek) s'accordent :
    /// une clé d'essai, pas la nôtre.
    #[test]
    fn a_manifest_signed_by_the_node_tool_is_checked_here() {
        const PUB: &str = "ab0c016c7cf50e72215fe2feb3746f7d968d3b570a77e21d3820882d8f1f7e88";
        const SIG: &str = "d68c986d2f2958d843bd11f2ace415f17ec63482c84ac5a7f40e8666f6271f7e4bc7e29ac910c4b38b6007f17c329bcc72c9a93cc10d5dd2c677667c2f312d0c";
        let body = b"{\"version\":\"2.1.98\"}\n";
        assert!(check_signature(PUB, body, Some(SIG.as_bytes()), true).is_ok());
        assert!(check_signature(PUB, b"{\"version\":\"9.9.9\"}\n", Some(SIG.as_bytes()), false).is_err(), "changed body");
        assert!(check_signature(PUB, body, None, true).is_err(), "required");
        assert!(check_signature(PUB, body, None, false).is_ok(), "not yet required");
        assert!(check_signature(UPDATE_PUBLIC_KEY_HEX, body, Some(SIG.as_bytes()), false).is_err(), "another key");
    }

    use super::*;
    use ed25519_dalek::{Signer, SigningKey};

    #[test]
    fn only_a_matching_signature_passes() {
        let key = SigningKey::from_bytes(&[9u8; 32]);
        let public: String = key.verifying_key().to_bytes().iter().map(|b| format!("{b:02x}")).collect();
        let body = br#"{"version":"2.0.80"}"#;
        let sig: String = key.sign(body).to_bytes().iter().map(|b| format!("{b:02x}")).collect();
        assert!(verify(&public, body, &sig).is_ok());
        assert!(verify(&public, br#"{"version":"9.9.9"}"#, &sig).is_err());
        assert!(verify(UPDATE_PUBLIC_KEY_HEX, body, &sig).is_err());
        assert!(verify(&public, body, "zz").is_err());
    }

    #[test]
    fn the_manifest_names_its_game_data_or_none() {
        let with: Manifest = serde_json::from_str(r#"{"version":"2.1.25","dataSerial":2026121501}"#).unwrap();
        assert_eq!(with.data_serial, 2026121501);
        let shipped: Manifest = serde_json::from_str(include_str!("../../latest-v2.json")).unwrap();
        assert!(!shipped.version.is_empty(), "the repository's manifest still reads");
    }

    #[test]
    fn only_newer_versions_are_offered() {
        assert!(newer("2.0.80", "2.0.79"));
        assert!(newer("v2.1.0", "2.0.99"));
        assert!(newer("2.0.80", "2.0.80-beta"));
        assert!(!newer("2.0.79", "2.0.80"));
        assert!(!newer("2.0.80", "2.0.80"));
        assert!(!newer("2.0.80-beta", "2.0.80"));
        assert!(!newer("latest", "2.0.80"));
        assert!(!newer("2.0.80\n\nClick Yes", "2.0.79"));
    }

    #[test]
    fn the_built_in_key_is_a_key() {
        let key: [u8; 32] = hex(UPDATE_PUBLIC_KEY_HEX).unwrap().try_into().unwrap();
        assert!(VerifyingKey::from_bytes(&key).is_ok());
    }
}
