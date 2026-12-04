---
name: prompt-moteur
description: Traiter un « Prompt moteur » de deck collé par le user (liste des cartes non gérées regroupées par famille d'effet) - feu vert pour rendre ce deck « full » en une seule PR. Aussi pour classer une nouvelle famille d'effet manquant (classifyGap, issues `effet`).
---

# Traiter un Prompt moteur

Entrée d'un nouveau deck et génération du fichier Oracle de test : compétence **ajout-deck**.

Un prompt moteur collé par le user = **feu vert pour travailler ce deck**. Préférence du user : **traiter toutes les cartes du deck en une seule PR**, pas en lots successifs, et **jusqu'à 100 %**, cartes « à laisser de côté » comprises (2026-12-04).

## Déroulé

1. **File commune** : chercher l'issue `effet` de chaque famille (`gh api -X GET search/issues -f q='repo:Rabhynoide/magic-trims is:issue is:open label:effet <mot>'`). Ne jamais prendre une issue déjà prise ; sinon commenter « je prends » (footer Claude Code obligatoire). Une issue `proposal` ne s'implémente pas sans accord du user.
2. **État** : lire `docs/connaissances/etat-chantiers.md` (familles déjà traitées, restes) et la ligne utile de `docs/regles.md`.
3. **Chaque phrase non lue** : compétence **moteur-motif**. Grouper par famille ; viser une brique réutilisable par plusieurs cartes plutôt qu'un motif par carte.
4. **Test du deck** : si le deck a un fichier Oracle (`packages/core/test/*-oracle.json`, copies dans `/mnt/project-files/decks/` si le dossier est monté ; sinon le prompt collé contient l'Oracle des cartes non gérées), ajouter ou compléter son test de support (`cardSupport(...).level`), sur le modèle de `deck-lathril.test.ts` / `zedruu.test.ts`. Préconstruits : `packages/app/src/renderer/src/data/precon-oracle.json` (régénéré par `npm run precons:oracle`, jamais à la main ; l'interroger avec `jq`).
5. **Mesure** : compétence **moteur-mesure** (0 baisse).
6. **PR** : compétence **preparer-pr**. « Refs #N » pour une issue partiellement traitée ; « Closes #N » seulement si plus aucune carte des préconstruits n'est concernée.

## Nouvelle famille d'effet manquant

`packages/core/src/deck/prompt.ts` : `classifyGap(phrase)` applique `RULES` (la première qui correspond gagne ; les 13 premières sur la ligne entière, les suivantes sur le corps d'un déclencheur), puis `TRIGGERS`, `KEYWORDS`. Pour une famille nouvelle : `F("<slug>", <n° issue>, "<libellé>")` **au bon rang**, un cas dans `engine-prompt.test.ts`, et la ligne dans `/mnt/project-files/inventaire/effets-ids.csv` si le dossier est monté (sinon le signaler dans la PR, sans le chercher plus loin).

Inventaire des effets manquants : les issues `effet`. Ne jamais re-scanner les 186 préconstruits à la main.
