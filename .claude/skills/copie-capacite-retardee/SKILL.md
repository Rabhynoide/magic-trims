---
name: copie-capacite-retardee
description: Lire une copie retardée « la prochaine fois que / jusqu'à la fin du tour, quand tu lances … ou actives … , copie-le » (Jaya's Phoenix, Repeated Reverberation, Leori, Galvanic Iteration) avec `delayedCopyTriggers` et les déclencheurs retardés `event` liés.
---

# Copie retardée d'un sort ou d'une capacité (603.7, 707.10)

Brique posée par la PR 375 (deck Planeswalker Party). À utiliser quand une phrase installe, pendant la résolution, une capacité qui copiera **le prochain** sort / la prochaine capacité (ou **chaque** jusqu'à la fin du tour). Compléter avec **moteur-motif** pour le reste de la carte, puis **moteur-mesure**.

## Principe

L'effet `delayedCopyTriggers` (`effects-types.ts`) ne copie rien lui-même : il pousse dans `g.delayedTriggers` une ou plusieurs capacités retardées **au texte Oracle normal** (« Whenever you activate a loyalty ability, copy that ability. »), avec `step: "event"` et `turn` = ce tour. Le moteur les relit par `parsePermanentAbilities` et les déclenche par `conditionMatches` comme n'importe quel déclencheur : aucune logique de copie à réécrire.

Champs :
- `texts` : un texte par événement couvert. Plusieurs textes = « A, B, or C » (Repeated Reverberation) : ils partagent un `group`, et le premier qui se déclenche retire les autres (filtre de `g.delayedTriggers` dans `reducer.ts`, après `fired`).
- `repeat` : « until end of turn, whenever … » (Leori) ; sans lui, une seule fois (« the next … »).
- `chooseType` : le texte contient `{TYPE}`, remplacé par le choix fait à la résolution (`cardChoice` à options `WORD_OPTION`, préparé dans `reducer.ts` à côté de `removeCounterEach`).

Exécution : `case "delayedCopyTriggers"` dans `spell-exec/copies.ts`.

## Étapes pour une nouvelle carte

1. **Le texte du déclencheur retardé se lit-il seul ?** `npx tsx` sur `parsePermanentAbilities("<texte>", "Zed", "Emblem")` : `triggers.length === 1` et aucun `unknown`. Sinon, compléter d'abord :
   - condition : `parseTriggerCondition` (`triggers-lecture-conditions.ts`) ; activations : `on: "activated"` avec `loyalty` (événement `activated.loyalty`, posé par `activateAbility`) ou `planeswalkerType` ; lancements : condition `cast` ;
   - effet : `copyEventAbility` (`times`), `copySpell` (`times`), « You may choose new targets for the copies » est déjà accepté (liste blanche du « may » de `parseTriggerBody`).
2. **Lire la phrase de la carte** dans `parseSpellEffects` (`packages/core/src/lecteurs/copies.ts`, près de « copy that ability »), avec la phrase suivante « You may choose new targets … » consommée par `followUps`, et pousser `{ type: "delayedCopyTriggers", texts: [...] }`.
3. **Test** : activer / lancer l'événement visé deux fois dans le tour et vérifier une copie la première fois seulement (ou à chaque fois avec `repeat`), et, pour un groupe, que l'autre événement n'est plus copié. Modèle : `describe("Copies de capacités de loyauté")` dans `packages/core/test/planeswalker-party.test.ts`.
4. **Règles** : la copie n'est pas « activée » ni « lancée » (707.10) : elle ne doit pas redéclencher la capacité. Mettre à jour la ligne 707.10 de la section du deck dans `docs/regles/deck-*.md`.

## Pièges

- `step: "event"` n'est gardé que si `turn` vaut le tour en cours : ne pas l'oublier, sinon la capacité disparaît au premier événement.
- La source (`sourceId`) doit exister encore (`g.cards`) : un éphémère au cimetière convient.
- Le sort qui installe la capacité ne se copie pas lui-même : il a été lancé avant l'installation. Vérifier dans le test qu'une copie ne redéclenche pas la capacité (707.10).
