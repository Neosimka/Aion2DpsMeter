#!/usr/bin/env bash
# Aion2DpsMeter : écrit latest.json sur main, signé, sans rien d'autre.
#
#   MANIFEST_PATCH='{…}' tools/a2d/push-manifest.sh "message du commit"
#
# Le commit part de la pointe actuelle de main, dans un dossier à part : ni les
# fichiers modifiés par la compilation, ni la branche d'où le workflow a été
# lancé ne partent avec. Si main a bougé entre-temps (l'autre workflow), tout
# est refait sur la nouvelle pointe, jusqu'à 5 fois.
# Signature : avec le secret UPDATE_SIGNING_KEY s'il existe ; sinon une
# ancienne latest.json.sig est retirée (elle ne correspondrait plus).
set -euo pipefail
MSG="$1"
HERE="$(cd "$(dirname "$0")/../.." && pwd)"
PUB="${RUNNER_TEMP:-/tmp}/a2d-manifest"
for try in 1 2 3 4 5; do
  git -C "$HERE" worktree remove --force "$PUB" 2>/dev/null || rm -rf "$PUB"
  git -C "$HERE" worktree prune
  git -C "$HERE" fetch -q origin main
  git -C "$HERE" worktree add -q --detach "$PUB" origin/main
  (
    cd "$PUB"
    node "$HERE/tools/a2d/patch-manifest.mjs"
    if [ -n "${UPDATE_SIGNING_KEY:-}" ]; then
      KEYFILE="$(mktemp)"; printf '%s' "$UPDATE_SIGNING_KEY" > "$KEYFILE"
      node "$HERE/tools/sign-manifest.mjs" latest.json "$KEYFILE"; rm -f "$KEYFILE"
      git add latest.json.sig
    else
      echo "::warning::Secret UPDATE_SIGNING_KEY absent : latest.json pas signé."
      git rm -q --ignore-unmatch latest.json.sig
    fi
    git add latest.json
    git -c user.name="github-actions[bot]" -c user.email="41898283+github-actions[bot]@users.noreply.github.com" \
      commit -q -m "$MSG" || { echo "latest.json inchangé"; exit 0; }
  )
  if git -C "$PUB" push -q origin HEAD:main; then
    git -C "$HERE" worktree remove --force "$PUB" || true
    echo "latest.json publié"
    exit 0
  fi
  echo "main a bougé : nouvel essai ($try)"
  sleep $((try * 5))
done
echo "::error::latest.json pas publié après 5 essais"
exit 1
