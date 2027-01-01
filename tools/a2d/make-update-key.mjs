// Aion2DpsMeter : fabrique la clé qui signe nos mises à jour (latest.json).
//
//   node tools/a2d/make-update-key.mjs [fichier]
//
// Écrit la moitié privée (32 octets en hex) dans le fichier (par défaut
// ~/.aion2dpsmeter-update-key), et affiche la moitié publique. Ensuite :
//   1. copier le contenu du fichier dans le secret GitHub UPDATE_SIGNING_KEY
//      du dépôt (Settings › Secrets and variables › Actions), et garder le
//      fichier en lieu sûr (sans lui, plus de mise à jour signée possible) ;
//   2. mettre la moitié publique dans OUR_UPDATE_PUBLIC_KEY_HEX
//      (src-tauri/src/update_check.rs).
// La moitié privée ne va jamais dans le dépôt.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const file = process.argv[2] || path.join(os.homedir(), ".aion2dpsmeter-update-key");
if (fs.existsSync(file)) {
  console.error(`${file} existe déjà : pas écrasé.`);
  process.exit(1);
}
const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
const seed = privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32).toString("hex");
const pub = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex");
fs.writeFileSync(file, seed + "\n", { mode: 0o600 });
console.log(`Clé privée écrite dans ${file}`);
console.log(`Clé publique : ${pub}`);
