# Référence du moteur (carte des fichiers et des tests)

Fiche partagée par les compétences du moteur (`moteur-motif`, `prompt-moteur`, `ecart-regle`, `analyse-partie`). À lire quand on ne sait pas où se trouve une chose ; sinon `grep -n` directement.

## Fichiers du moteur (`packages/core/src/`)

**Aucune carte n'est codée à la main** : le moteur lit le texte Oracle avec des expressions régulières et produit des structures typées. Une carte est « gérée » si toutes ses lignes sont reconnues. Ne jamais tester le nom d'une carte dans le moteur.

Fichiers clés de `packages/core/src/` :

- `text.ts` : outils de lecture (`selfToTilde` remplace le nom de la carte par `~`, `oracleLines`, `joinModes`, `NUMBER_WORDS`).
- `effects.ts` (le gros morceau, ~1 600 lignes ; réexporte les fichiers `effects-*.ts` : `effects-types.ts` = types `Effect` / `SpellEffects` / `Amount` / `Quantity` / `Who` / `TargetSpec` / `PermanentFilter`, `effects-filters.ts`, `effects-trigger.ts` = `parseTriggerSentence`, `effects-variable.ts` = `parseVariableSentence`, `effects-helpers.ts`, `effects-match.ts` = cibles légales et `matchesPermanent`, `effects-support.ts` = `cardSupport` / `abilityReport`) : `parseSpellEffects(oracleText, cardName)` qui découpe le texte en phrases puis les essaie dans l'ordre. Les phrases sont lues par `parseSpellEffects` lui-même, puis `parseTriggerSentence` et `parseVariableSentence` (quantités « égal à », « pour chaque », X). Phrase non reconnue → `result.unknown`. Aussi `cardSupport` / `faceSupport` / `permanentLineStatus` (niveau de support d'une carte : `full | partial | manual`), `permanentMatches`, `isLegalTarget`, `abilityReport`.
- `triggers.ts` : capacités déclenchées. `TriggerEvent` (événements émis par le moteur), `TriggerCondition` (`parseTriggerCondition`), `parsePermanentAbilities(oracleText, name, typeLine)` qui range les lignes en déclencheurs, activées et statiques. Le corps d'un déclencheur passe par `parseTriggerBody` puis `parseSpellEffects`. `conditionMatches` décide si un événement active un déclencheur.
- `activated.ts` : capacités activées (`parseActivationCost`, `parseActivatedLine`), coûts (engager, mana, sacrifice, défausse, loyauté, équiper).
- `statics.ts` : effets statiques (`StaticAbility`, `parseStaticLine`), seigneurs, réductions de coût, restrictions, `grantedTo`, `selfStats`, `modifyDamage`, `matchesFilter`.
- `mana.ts` : réserve de mana, `parseManaCost`, `payFromPool`, capacités de mana.
- `combat.ts`, `turn.ts`, `modes.ts` (modes de jeu et conditions de défaite), `setup.ts` (`createGame`), `actions.ts` (`GameAction`), `view.ts` (vue filtrée par joueur), `bot.ts`, `protocol.ts` / `client.ts` (réseau).
- `reducer.ts` (~11 500 lignes, ne jamais le lire en entier) : `applyAction` et le reste du moteur d'actions. `applySpellEffects` prépare un contexte (`spell-exec/context.ts`) puis essaie chaque famille d'effets, un `switch (effect.type)` par fichier de `spell-exec/` (`retrait`, `bibliotheque`, `lancer-jouer`, `copies`, `jetons-marqueurs`, `mana`, `blessures-vie`, `modifications`, `tour-combat`), un `case` par type d'effet. Les sorts (`resolveTop`) et les capacités déclenchées / activées passent tous par là.
- `deck/` : `parse.ts` / `archidekt.ts` / `scryfall.ts` / `resolve.ts` (import), `validate.ts` (légalité : banlist Duel pour Duel, Commander sinon), `support.ts` (`deckSupport`, `cardsSupport`, `deckSupportPercent`), `prompt.ts` (Prompt moteur, `classifyGap`).

## Tests (`packages/core/test/`, vitest)

- `helpers.ts` : `fakeCard(name, extra)`, `fakeDeck`, **`newTestGame(n, seed, stops)`** (mains gardées, sans arrêts de priorité), **`openingTestGame`** (au moment des mains de départ, personne n'a gardé), **`keepAllHands`**, **`endTurn(g, actorId)`** (passe le tour **et** défausse jusqu'à la taille de main : toujours l'utiliser pour passer un tour, à cause de la défausse au nettoyage). **`keepTriggerOrder`** (ordre proposé des déclencheurs), **`nextStepNoBlocks(g)`** (étape suivante ; les joueurs attaqués déclarent « aucun bloqueur »), **`advanceUntil(g, done, max)`** (résout la pile puis avance d'étape en étape jusqu'à `done` : déclencheur des blessures de combat, choix demandé à l'étape de fin ; exemple dans `creative-energy.test.ts`).
- Motif récurrent : `act(g, actorId, action)` appelle `applyAction` et lève si refusé ; `refuse(...)` attend un refus ; `real(nom)` lit une carte dans un JSON Oracle ; `put(...)` pose une carte de la main sur le champ de bataille. Copier l'en-tête d'un test voisin (ex. `wakanda-vibranium.test.ts`).
- Oracle exact des decks de test : `packages/core/test/*-oracle.json` (Ashling, Jodah, Wakanda, Sheoldred, Zedruu), copies dans `/mnt/project-files/decks/` (dont Elven Empire). Préconstruits : `packages/app/src/renderer/src/data/precon-oracle.json` (régénéré par `npm run precons:oracle`).
- Les tests de deck (`jodah*.test.ts`, `wakanda-*.test.ts`, `zedruu.test.ts`…) comparent le niveau de support des cartes du deck (`cardSupport(...).level`) : ne pas faire régresser une carte déjà « full ».

Pièges de test : `newTestGame` garde les mains, `openingTestGame` non (sinon `keepAllHands`) ; passer un tour avec `endTurn(g, id)`, jamais l'action brute (défausse au nettoyage).
