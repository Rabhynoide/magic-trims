---
name: moteur-motif
description: Ajouter ou corriger la lecture d'une phrase Oracle dans le moteur (nouveau motif, nouvel effet, déclencheur, capacité activée, statique, synonyme), de bout en bout - type, lecture, exécution, test sur l'Oracle exact, support. À utiliser dès qu'une carte n'est pas « full » ou qu'une phrase tombe dans `unknown`.
---

# Ajouter un motif ou un effet au moteur

Carte des fichiers du moteur et des aides de test : [`reference.md`](reference.md) (à ouvrir seulement si on ne sait pas où chercher). Ne pas relire tout le moteur : `grep -n` sur le nom de l'effet ou un mot de la phrase, puis lire la plage utile (`Read` avec offset/limit). Jamais `reducer.ts` ni `effects.ts` en entier.

## 0. Avant de coder

1. Ligne concernée du fichier de section de `docs/regles/` (index : `docs/regles.md`) (où est le code, écart connu à ne pas aggraver) et, si besoin, la section officielle seule : `grep -rn "^616.1" docs/cr/`.
2. Section de la famille dans `docs/connaissances/etat-chantiers.md` (fait, restes, où reprendre).
3. Phrases non lues de la carte : `cardSupport(carte).unknown` ou `abilityReport` (plus rapide que relire les motifs).

## 1. Choisir où lire la phrase (ordre du pipeline)

`parseSpellEffects` (`effects.ts`) → lecteurs de `lecteurs/` dans l'ordre de `LECTEURS` (`lecteurs/index.ts` ; table des familles par fichier dans [`reference.md`](reference.md)) : condition de tête retirée → motifs particuliers → normalisation du sujet (`effects-subject.ts`) → découpage condition / actions (`effects-clauses.ts`) → synonymes (`effects-synonyms.ts`) → `unknown`.

- Nouvelle combinaison sujet × verbe : `effects-subject.ts` ou `effects-clauses.ts`, **pas** une énième regex dans `parseSpellEffects`.
- Variante d'une tournure déjà lue (un mot diffère) : un synonyme dans `LINE_SYNONYMS` / `SENTENCE_SYNONYMS` + un test dans `synonyms.test.ts`. Candidats : `npx tsx scripts/photo-moteur/candidats-synonymes.mts`.
- Déclencheur → `parseTriggerSentence` (`effects-trigger.ts`) et `triggers-*.ts` (`TriggerEvent`, `parseTriggerCondition`) ; quantité « égal à / pour chaque / X » → `parseVariableSentence` (`effects-variable.ts`) ; coût / activée → `activated.ts` ; statique → `statics.ts`.
- Réutiliser les briques : `parsePermanentFilter` (`effects-filters.ts`), `quantityOf` / `countOf` (`effects-variable.ts`), conditions de `triggers-*.ts`. Chercher d'abord (`grep -n "<mot>" packages/core/src/effects-filters.ts`).
- **Briques communes à tous les effets (#846), jamais une option par carte** : quand la phrase ne diffère d'un effet existant que par sa durée, le joueur touché, un « instead » ou un « unless … pays », ne pas ajouter de champ du genre `hasteEOT`, `forOpponents`, `ifNotKicked`, `unlessPay` au type d'effet :
  - durée → `Effect.duration` (`Duration`, `effects-types-condition.ts` ; absente = fin du tour ; nouvelle durée = nouvelle valeur de `Duration`, lue au même endroit pour tous les effets) ;
  - joueur(s) touché(s) → un champ `Who` (`effects-types-quantites.ts`, résolu par `whoOf` dans `spell-exec/`) ; nouveau sujet = nouvelle valeur de `Who` ;
  - « …, instead » / « if not … » → la condition existante niée (`ifKicked: false`, `ifCastAlt: { not }`, `ifControls: { …, not: true }`), pas un `ifNotX` ;
  - « unless [quelqu'un] pays / sacrifices / discards … » → `Unless` (payeur, coût), commun aux déclenchées (`TriggeredAbility.unless`) et aux effets (`counter.unless`, `delayedAtEnd.unless`) ; nouveau coût = nouveau champ de `Unless`.
  Seule exception connue : une condition vérifiée pendant un choix (`discardChoose.unlessCond`, `castFromHandFree.ifX`) reste sur l'effet.

## 2. Les étapes

1. **Type** : variante de `EffectBase` dans l'un des `effects-types-effets-1..9.ts` (le dernier de la liste convient ; `effects-types.ts` n'est qu'une façade ; `grep -ln 'type: "monEffet"' packages/core/src/effects-types-*.ts`) (`{ type: "monEffet"; ... }`), commentaire en français citant une carte d'exemple.
2. **Lecture** : la regex, dans le lecteur de la famille (`packages/core/src/lecteurs/<famille>.ts`, contexte `c` : `c.result`, `c.target(spec)`, phrase `s`), **avant** les motifs plus généraux qui pourraient la voler (l'ordre compte : dans le fichier et dans `LECTEURS`). Forme : `if ((m = /^…$/i.exec(s))) { …; return true; }`.
3. **Exécution** : `case "monEffet"` dans la famille de `spell-exec/` qui convient (`retrait`, `bibliotheque`, `lancer-jouer`, `copies`, `jetons-marqueurs`, `mana`, `blessures-vie`, `modifications`, `tour-combat`). Contexte `c` : `caster`, `amountOf`, `whoOf`, `card`, `state`… Journal en français : `log(g, null, "...")`. Choix du joueur (« peut », cible à la résolution) : copier un `case` voisin (`discardChoose`, `chooseDrawn`…), **jamais un automatisme qui remplace un choix**.
4. **Support** : rien à faire, `cardSupport` s'appuie sur `unknown`. Vérifier que le niveau passe à `full`.
5. **Test** : un fichier `packages/core/test/<sujet>.test.ts`, en-tête copié de `wakanda-vibranium.test.ts` (`act`, `refuse`, `real`, `put`), texte Oracle **exact**, par ordre de préférence : decks de test (`jq '.[] | select(.name=="X")' packages/core/test/*-oracle.json`), préconstruits (`jq '.cards["X"]' packages/app/src/renderer/src/data/precon-oracle.json`, champs `o` = Oracle, `t` = type, voir `real()` dans `journal-partie.test.ts`), sinon le bulk en cache (`grep '"name":"X"' <cache>/oracle-cards-*.jsonl`, cache : voir **moteur-mesure**). Jamais de mémoire. Tester la lecture **et** l'exécution dans une partie (`newTestGame`, `endTurn(g, id)` pour passer un tour, jamais l'action brute). **Lot de cartes** : la couverture de base de chaque carte (« full », lecture figée, fumée jouée par les bots) est **générée** après la mesure (`scripts/outils/tests-lot/generer.mts`, voir **moteur-mesure**) ; ne pas réécrire à la main les tests « X est gérée » ni les instantanés de lecture. Le test écrit à la main se limite aux comportements précis à garantir (quantité, joueur, choix, règle délicate).

Piège : un `case` sans motif (ou l'inverse) reste invisible. Toujours les deux + le test.

## 3. Vérifier

```bash
cd packages/core && npx vitest run test/<fichier>.test.ts
```

Puis les tests de deck touchés (`jodah*`, `wakanda-*`, `zedruu`, `support.test.ts`…) : aucune carte « full » ne doit régresser. Puis la compétence **moteur-mesure** (obligatoire avant toute PR du moteur), puis **preparer-pr**.

Règles fermes : aucun nom de carte testé dans le moteur, pas de carte codée à la main, pas de test sauté. Une approximation des règles officielles se dit dans la PR, `docs/regles.md` et l'issue #231.
