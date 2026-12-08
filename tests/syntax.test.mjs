// Chaque script de l'interface doit au moins se lire : une erreur de syntaxe
// casse tout un onglet sans que les autres tests le voient (2.1.50).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";

const dir = new URL("../public/src/js/", import.meta.url);
for (const f of readdirSync(dir).filter((f) => f.endsWith(".js"))) {
  test(`syntaxe de ${f}`, () => {
    assert.doesNotThrow(() => execFileSync(process.execPath, ["--check", new URL(f, dir).pathname], { stdio: "pipe" }));
  });
}
