// Aion2DpsMeter : change des champs de latest.json (dans le dossier courant).
//
//   MANIFEST_PATCH='{"version":"2.1.98","msiUrl":"…"}' node tools/a2d/patch-manifest.mjs
//
// Les champs donnés remplacent ceux du fichier ; `null` en retire un. Les autres
// (dataSerial, a2toolsBase…) sont gardés. Écrit avec des fins de ligne LF : la
// signature (tools/sign-manifest.mjs) porte sur ces octets exacts.
import fs from "node:fs";

const patch = JSON.parse(process.env.MANIFEST_PATCH || "{}");
let m = {};
try { m = JSON.parse(fs.readFileSync("latest.json", "utf8")); } catch {}
for (const [k, v] of Object.entries(patch)) {
  if (v === null) delete m[k];
  else m[k] = v;
}
if (!m.version || !m.msiUrl || !m.msiSha256) {
  console.error("latest.json sans version, msiUrl ou msiSha256 : pas écrit");
  process.exit(1);
}
fs.writeFileSync("latest.json", JSON.stringify(m, null, 2) + "\n");
console.log(fs.readFileSync("latest.json", "utf8"));
