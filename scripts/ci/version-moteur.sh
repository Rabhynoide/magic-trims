#!/usr/bin/env bash
# Lit ENGINE_VERSION dans engine-version.ts (ou dans le fichier donné en argument).
# Échoue (code 1) si la valeur est illisible : utilisé par la release et le contrôle des PR.
set -euo pipefail
FICHIER="${1:-packages/core/src/engine-version.ts}"
V=$(grep -oE 'ENGINE_VERSION = [0-9]+' "$FICHIER" | grep -oE '[0-9]+' | head -n1 || true)
if [ -z "$V" ]; then
  echo "ENGINE_VERSION illisible dans $FICHIER" >&2
  exit 1
fi
echo "$V"
