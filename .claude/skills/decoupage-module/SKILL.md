---
name: decoupage-module
description: Découper un gros fichier du moteur en modules par script, sans changer le comportement, vérifié par empreinte snap et replays de bots.
---

# Découper un gros fichier du moteur (déplacement pur)

But : aucun changement de comportement, `ENGINE_VERSION` inchangée.

## Avant
- Aucun autre fil sur le moteur en même temps (conflits garantis) ; partir de `main` à jour.
- Partir d'un script existant de `scripts/outils/` (voir son `README.md` : `decoupage-reducteur/gen.cjs`, `decoupage-statics-declencheurs/gen.cjs`, `decoupage-lecture/`, `decoupage-types-effets/`) et l'adapter.
- Mesurer l'empreinte de référence sur `main` : `scripts/photo-moteur/snap.mts` (état de lecture carte par carte) et `scripts/bots/empreinte.mts <replays.jsonl.gz>` (état haché après chaque action ; `--racine` pour un `git worktree` de `main`).

## Découpage
- Modules par famille (100 à 400 lignes). L'ancien fichier reste une **façade** qui ré-exporte, pour ne casser aucun import.
- État partagé via un objet commun (variables partagées passées en paramètre), **aucune logique modifiée**.
- Le script génère les modules : on relance le script plutôt que de déplacer à la main.

## Vérification
- `npm run typecheck` et tests verts.
- Empreinte `snap` identique carte par carte, avant / après.
- Replays de bots identiques (`empreinte.mts`), sauf le bot « evalue » (dépend du temps). Si le bulk Oracle est absent, le dire dans la PR. Pas de campagne complète.

## Fin
- Mettre à jour `CLAUDE.md`, `reference.md` de `moteur-motif` et les autres skills qui citent l'ancien chemin.
- Sauver le script dans `scripts/outils/decoupage-<nom>/` (versionné : visible du second compte) et l'ajouter au `README.md` du dossier.
- Petite PR, en français : « déplacement pur, ENGINE_VERSION inchangée », avec le résultat des empreintes.
