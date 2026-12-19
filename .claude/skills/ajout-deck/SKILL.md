---
name: ajout-deck
description: Traiter l'arrivée d'un nouveau deck dans Magic Trims - point d'entrée imposé (l'appli : Prompt moteur collé ou issue créée par le bouton 🐙), génération du fichier Oracle de test par script, test de support, puis enchaînement avec prompt-moteur / moteur-motif.
---

# Nouveau deck : de l'appli au test « full »

## Point d'entrée (exigence du user)

Un deck n'entre **jamais** autrement que par l'appli :
- **Prompt moteur collé** directement dans le fil (bouton 📋 ; texte produit par `enginePrompt`, `packages/core/src/deck/prompt.ts`) ;
- ou **issue GitHub** créée par le bouton 🐙 de l'appli (`issue.ts`, titre « Prompt moteur : <deck> », corps = le prompt ; trop long pour l'adresse : copié dans le presse-papiers et collé par le user).

Ne pas scanner un deck à la main ni demander une liste sous une autre forme. Une issue de ce type : s'assigner / commenter « je prends » avant tout (voir **prompt-moteur**).

**Un deck demandé se termine toujours à 100 %** (exigence du user, 2026-12-04) : toutes les cartes du prompt, effets « très uniques » compris ; ne jamais en laisser de côté pour économiser des tokens.

Le prompt ne contient que les cartes **non gérées** (texte Oracle et phrases manquantes, par famille). Un deck « Tout est géré » : rien à faire, le dire.

## Déroulé

1. **Lire le prompt** : en-tête (version / commit du moteur ; si `main` a avancé, refaire `cardSupport` sur les cartes citées avant de coder), vue d'ensemble, notions transverses, familles avec issue `effet`, cartes « très uniques » en bas (« À faire en dernier » : à traiter quand même, le deck finit à 100 %), liste du deck (à enregistrer hors dépôt pour le test de bots ; peut aussi servir à `scripts/deck-oracle.mts`).
2. **Fichier Oracle du test** (`packages/core/test/<deck>-oracle.json`, copie dans `/mnt/project-files/decks/`) : par script, jamais à la main ni de mémoire.
   - Liste du deck : celle du user (Moxfield, deckstats…), ou à défaut les cartes du prompt.
   - `npx tsx scripts/deck-oracle.mts <liste.txt> packages/core/test/<deck>-oracle.json` (bulk Scryfall en cache, voir **moteur-mesure** ; `--gaps` pour ne garder que les cartes non « full »).
   - Bulk Scryfall inaccessible (403, fil sans réseau) : compétence **oracle-reconstitue** (préconstruits plus Oracle recopié du prompt, `scripts/deck-oracle-hors-ligne.mts`).
   - Sans liste complète, le prompt suffit pour les cartes non gérées : créer le JSON à partir de leur Oracle collé, même format `{ name, typeLine, oracleText, manaCost, power, toughness, loyalty }`.
3. **Test de support** : `packages/core/test/<deck>.test.ts`, sur le modèle de `zedruu.test.ts` / `deck-lathril.test.ts` : `cardSupport(carte).level === "full"` pour chaque carte, plus un test de comportement pour les motifs nouveaux (voir **moteur-motif**, étape test).
4. **Implémentation** : **prompt-moteur** (une seule PR pour tout le deck), phrase par phrase avec **moteur-motif**, notions transverses d'abord.
5. **Mesure et PR** : **moteur-mesure** (0 baisse), **preparer-pr**, puis **steward**.

## Étapes délégables à une IA locale (si les tokens manquent)

Petites tâches sans jugement sur les règles, **toujours vérifiées par script** avant d'être gardées :
- pré-tri des phrases « autre (non classé) » en familles : vérifier avec `classifyGap` (`packages/core/src/deck/prompt.ts`) ; la sortie de l'IA ne vaut que si `classifyGap` la confirme ;
- squelette de test (en-tête, imports, boucle `cardSupport`) : doit compiler (`cd packages/core && npx tsc --noEmit -p .`) et échouer tant que le motif n'existe pas ;
- génération de la liste : refaire tourner `scripts/deck-oracle.mts`, qui signale les cartes introuvables.

Jamais déléguées : lecture des règles (`docs/cr/`), conception d'un motif, choix de rang, mise à jour de `docs/regles.md`.

## À mettre à jour

En fin de deck, ajouter **une ligne** au tableau de `docs/connaissances/suivi-ajout-deck.md` (date, deck, modèle, messages du fil ≈, durée ≈, cartes gagnées, compétence utilisée), rien de plus.


Si le flux d'import change (nouveau bouton, nouveau format de prompt) : cette compétence, `prompt-moteur` et `docs/connaissances/preferences-et-workflow.md`.
