---
name: prompt-moteur
description: Traiter un « Prompt moteur » de deck collé par le user (liste des cartes non gérées regroupées par famille d'effet) - feu vert pour rendre ce deck « full » en une seule PR. Aussi pour classer une nouvelle famille d'effet manquant (classifyGap, issues `effet`).
---

# Traiter un Prompt moteur

Entrée d'un nouveau deck et génération du fichier Oracle de test : compétence **ajout-deck**.

Un prompt moteur collé par le user = **feu vert pour travailler ce deck**. Préférence du user : **traiter toutes les cartes du deck en une seule PR**, pas en lots successifs, et **jusqu'à 100 %**, cartes de la section « À faire en dernier » comprises (2026-12-04).

## Déroulé (11 étapes)

1. **Cadrer** : lire le prompt seul (pas besoin d'ouvrir le deck). Si les cartes mélangent simples (Sonnet) et délicates (Opus : remplacements, copies, déclenchements multiples, changement de cibles, couches), proposer au user **deux fils** (un par modèle, une PR par famille). S'assigner l'issue `effet` ou commenter « je prends » (footer Claude Code obligatoire), sans prendre une issue déjà prise ; une issue `proposal` ne s'implémente pas sans accord. Chercher les issues ouvertes qui citent le deck ou ses cartes : `gh api -X GET search/issues -f q='repo:Rabhynoide/magic-trims is:issue is:open label:effet <mot>'`.
2. **Se repérer** : `CLAUDE.md`, `docs/connaissances/README.md` (+ `etat-chantiers.md`), la ligne utile du fichier de section de `docs/regles/` (index : `docs/regles.md`), la section `docs/cr/<n°>.md`, `.claude/skills/moteur-motif/reference.md`.
3. **Vérifier que `main` n'a pas déjà réglé le manque** : `git log --oneline -20 -- packages/core/src`, puis `cardSupport(carte)` / `abilityReport` sur l'Oracle exact.
4. **Coder par motifs, jamais par nom de carte** : étendre d'abord la normalisation (`effects-subject.ts`, `effects-clauses.ts`, `effects-synonyms.ts`) avant d'ajouter une regex ; réutiliser `parsePermanentFilter`, `quantityOf` / `countOf`, les conditions de `triggers-*.ts` et les briques communes (durée, `Who`, condition niée, `Unless` : jamais d'option par carte sur un type d'effet, voir **moteur-motif**) ; motif spécifique avant général. Ordre : briques transverses, puis familles, puis cartes isolées. Chaque phrase : type + lecture + exécution (`spell-exec/`) + support, voir **moteur-motif** (aussi **choix-resolution**, **copie-capacite-retardee**). Un effet qui remplace un choix du joueur doit le lui poser.
5. **Tester** : vitest sur l'Oracle exact (`packages/core/test/`), le deck en `cardSupport(...).level === "full"` (modèle `deck-lathril.test.ts`) ; tests des cartes passées « full » générés après la mesure (`scripts/outils/tests-lot/generer.mts --cartes "…"` ou sur les photos, voir moteur-mesure). Fichier ciblé, puis `npm run typecheck`, puis `npm test` une seule fois avant de pousser. Scryfall inaccessible : **oracle-reconstitue**. Fichier Oracle d'un nouveau deck : **ajout-deck**. Préconstruits : `precon-oracle.json` via `npm run precons:oracle`, interrogé avec `jq`.
6. **Mesurer** : `node scripts/photo-moteur/mesure.mjs` (**moteur-mesure**), 0 baisse, gain « Commander full » avant → après dans la PR.
7. **Benchmark bots** : `npx tsx scripts/bots/benchmark.mts --lister --decks "<deck>"` pour vérifier le deck retenu (seuls les decks 100 % auto jouent). **Ne pas lancer le benchmark complet** (règle du user : il tourne ≈ 4x plus vite sur son PC) : faire seulement un test ciblé (`--listes <dossier de la liste du deck> --sources precons --decks "<deck>" --adversaires 3 --parties 3` : `--adversaires N` complète avec N autres decks 100 % auto, il faut au moins `--joueurs` decks, 4 par défaut ; et, pour une issue de benchmark, `--refaire "<clé>"`), puis écrire dans la PR et le message final la commande que le user relancera après la fusion : `npx tsx scripts/bots/benchmark.mts --sortie <dossier hors dépôt> --parties 40 --decks "<deck>" --adversaires 3` (détails : `docs/benchmark-bots.md`). Attendu : aucun plantage, gel ni état impossible attribuable au deck ; sinon corriger ou ouvrir une issue.
8. **Version et docs** : deux fils en parallèle sur un même deck (un par modèle) : seule la dernière PR fusionnée monte `ENGINE_VERSION` et ajoute la ligne de suivi ; sinon `ENGINE_VERSION` +1 (`packages/core/src/engine-version.ts`) si le comportement des règles change (en cas de doute, oui ; deux PR concurrentes : garder la plus haute) ; note `changelog.d/<N>.md` (jamais `CHANGELOG.md`) ; `docs/connaissances/`, `docs/regles/<section>.md`, écarts (`ecarts.md` + case de #231) ; voir **preparer-pr**.
9. **PR en français** : « Refs #N », « Closes #N » seulement si plus aucun préconstruit n'est concerné. Vérifier d'abord que la branche n'est pas déjà fusionnée.
10. **Fusion** : le Claude principal fusionne sa propre PR dès que la CI est verte et résout les conflits (**steward**). Le second compte ne fusionne jamais : la PR passe par le Claude principal (**relire-pr**).
11. **Clore** : état chiffré et restes à jour dans `docs/connaissances/`, prochaine étape proposée ; dire en une ligne toute compétence manquante ou à corriger.

## Nouvelle famille d'effet manquant

`packages/core/src/deck/prompt.ts` : `classifyGap(phrase)` applique `RULES` (la première qui correspond gagne ; les 13 premières sur la ligne entière, les suivantes sur le corps d'un déclencheur), puis `TRIGGERS`, `KEYWORDS`. Pour une famille nouvelle : `F("<slug>", <n° issue>, "<libellé>")` **au bon rang**, un cas dans `engine-prompt.test.ts`, et la ligne dans `/mnt/project-files/inventaire/effets-ids.csv` si le dossier est monté (sinon le signaler dans la PR, sans le chercher plus loin).

Inventaire des effets manquants : les issues `effet`. Ne jamais re-scanner les 186 préconstruits à la main.
