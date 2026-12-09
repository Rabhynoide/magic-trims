# Référence du moteur (carte des fichiers et des tests)

Fiche partagée par les compétences du moteur (`moteur-motif`, `prompt-moteur`, `ecart-regle`, `analyse-partie`). À lire quand on ne sait pas où se trouve une chose ; sinon `grep -n` directement.

## Fichiers du moteur (`packages/core/src/`)

**Aucune carte n'est codée à la main** : le moteur lit le texte Oracle avec des expressions régulières et produit des structures typées. Une carte est « gérée » si toutes ses lignes sont reconnues. Ne jamais tester le nom d'une carte dans le moteur.

Fichiers clés de `packages/core/src/` :

- `text.ts` : outils de lecture (`selfToTilde` remplace le nom de la carte par `~`, `oracleLines`, `joinModes`, `NUMBER_WORDS`).
- `effects.ts` (~170 lignes ; réexporte les fichiers `effects-*.ts` : `effects-types.ts` = types `Effect` / `SpellEffects` / `Amount` / `Quantity` / `Who` / `TargetSpec` / `PermanentFilter`, `effects-filters.ts`, `effects-trigger.ts` = `parseTriggerSentence`, `effects-variable.ts` = `parseVariableSentence`, `effects-helpers.ts`, `effects-match.ts` = cibles légales et `matchesPermanent`, `effects-support.ts` = `cardSupport` / `abilityReport`) : `parseSpellEffects(oracleText, cardName)` lit les modes (spree, « Choose one — »), l'escalade, la surcharge et l'éveil, découpe le texte en phrases, puis propose chaque phrase aux **lecteurs** de `lecteurs/` (ci-dessous). Phrase non reconnue → `result.unknown`, puis relue découpée (`effects-clauses.ts`), réécrite (`effects-synonyms.ts`) ou en facteur (`effects-quantities.ts`). Aussi `cardSupport` / `faceSupport` / `permanentLineStatus` (niveau de support : `full | partial | manual`), `permanentMatches`, `isLegalTarget`, `abilityReport`.
- `lecteurs/` : la lecture phrase par phrase de `parseSpellEffects` (issue #465), même principe que `spell-exec/` côté exécution.
  - `contexte.ts` : `nouvelleLecture` crée le contexte `c` (type `Lecture`) : `c.result` (cibles, effets, `unknown`), `c.target(spec)`, les aides (`roleHost`, `parsePrevention`, `damageRecipients`, `dividedTargets`…), et l'état d'une phrase à l'autre (`c.pendingIf`, `c.pendingKicked`, `c.rollRow`, `c.followUps`, `flushIf`, `snapshot` / `restore`…). La phrase en cours est `c.s` (un lecteur qui la réécrit fait `s = c.s = …`), `c.sentence` pour `unknown`.
  - `index.ts` : `LECTEURS`, **l'ordre** des lecteurs ; le premier qui renvoie `true` consomme la phrase. Chaque lecteur est une suite de `if (motif) { …; return true; }` : un motif plus spécifique reste avant un motif général (dans le fichier comme dans `LECTEURS`).
  - `outils.ts` : petites aides partagées (`giftEffect`, `villainOptions`, `payPer`, `putHandFilter`, `AWAKEN_RE`…).
  - Les lecteurs, dans l'ordre (l'en-tête de chaque fichier liste les types d'effets produits ; sinon `grep -ln 'type: "monEffet"' packages/core/src/lecteurs/`) :

| # | Fichier | Familles |
|---|---|---|
| 1 | `tete.ts` | Phrases reformulées et conditions de tête : réécritures de la phrase (Jolrael, Lisette), choix du méchant, pile ou face, clash, votes, lignes de table de dé et phrases de suite attendues. |
| 2 | `mana-suites.ts` | Restrictions de mana, suites sur la cible précédente, votes secrets, bonus X : « Spend this mana only … », « untap it / those creatures », « it gets … », conseils et votes secrets, « gets +X/+X ». |
| 3 | `compteurs-reflexes.ts` | Marqueurs, capacités réflexes et conditions sur la cible : « when you do / when they do », marqueurs au choix, déplacés ou doublés, « if it was a creature », « if X is N or more ». |
| 4 | `conditions.ts` | Conditions en tête de phrase : « if you control … », coûts alternatifs conditionnels, maîtrise des sorts, cadeau, kicker, « if you do », monarque, initiative, coût {X}. |
| 5 | `defausse-divers.ts` | Défausse, piles, mise hors phase, destructions par valeur de mana : « discard … », « if you do, draw that many », deux piles, rotation, mise hors phase, cascade, suspension, révélation répétée. |
| 6 | `recherche.ts` | Recherche dans la bibliothèque et mélange : « search your library for … », tuteurs de terrains de base, « then shuffle », jouer la carte exilée, manifestations et retours d'événement. |
| 7 | `revelation-redirection.ts` | Main révélée, choix de cartes, redirections de blessures : « reveals their hand », « you choose a card from it », échange de texte, coût supplémentaire « tap an untapped … », redirection vers une créature, choix du méchant ciblé. |
| 8 | `pile-remplacements.ts` | Animation ciblée, sorts sur la pile, remplacements du tour : « becomes a N/N », copier ou changer les cibles d'un sort, exil au lieu du cimetière, remplacements « this turn », gagner la partie. |
| 9 | `retardes-lancer.ts` | Déclencheurs retardés et lancer depuis une autre zone : « when/whenever … this turn », « at the beginning of your next … », lancer depuis le cimetière ou l'exil, capacités déclenchées accordées. |
| 10 | `regard-melange.ts` | Regard, mélange de main, « if you can't » : coût supplémentaire « sacrifice a … », regard (scry, look at the top), main mélangée dans la bibliothèque, « if you can't, … », lancer une carte exilée, retour au choix. |
| 11 | `suspension-revelation.ts` | Fusion, attacher, suspension, révéler jusqu'à, devenir une copie : fusion, attacher ou détacher, marqueurs temps et suspension, « reveal cards until … », « becomes a copy of … », contrer tous les autres sorts. |
| 12 | `animation.ts` | Force et endurance, animation : inverser force et endurance, « becomes a N/N … creature », force et endurance de base, prolifération multiple, marqueurs déplacés ou retirés. |
| 13 | `copies.ts` | Copies de sorts, de capacités et de permanents : copier un sort ou une capacité (nouvelles cibles), copies retardées, jetons copies et leurs suites (célérité, sacrifice en fin de tour). |
| 14 | `prevention-fin-tour.ts` | Bibliothèque, prévention, effets retardés de fin de tour, choix de chaque joueur : mettre dans la bibliothèque, prévention des blessures, réanimation temporaire, « at the beginning of the next end step », interdictions d'attaque, sacrifices au choix de chaque joueur. |
| 15 | `couts-cibles.ts` | Coûts supplémentaires, phrases déclenchées, mana, pioche, destruction et bonus ciblés : phrases de déclencheur et de quantité variable, coûts supplémentaires, puis le début de la chaîne générale : mana, pioche, détruire / exiler une cible, bonus ciblés, mettre depuis la main. |
| 16 | `cimetiere-bibliotheque.ts` | Cimetière et dessus de la bibliothèque : lancer ou jouer depuis le cimetière, retour de cartes, Living Death, regarder les N cartes du dessus et en garder. |
| 17 | `combat-controle.ts` | Combat, exil, mise hors phase, contrôle, renvoi en main : morsure et combat, blocage forcé, exil multiple, mise hors phase, prise de contrôle, destruction et renvoi de groupes ou de cibles. |
| 18 | `degats.ts` | Blessures : « deals N damage to … », blessures réparties, à chaque créature ou joueur, au contrôleur, blessures égales à une quantité. |
| 19 | `jetons-marqueurs.ts` | Jetons, Rôles et marqueurs : jetons Rôle, jetons copies, jetons nommés (Trésor, Indice…), jetons créatures et leurs suites, marqueurs sur une cible ou sur un groupe. |
| 20 | `contresorts-dernier-recours.ts` | Changer les cibles, contresorts, dernier recours : changer la cible d'un sort, « counter target spell / ability », puis le dernier recours : sujet joueur normalisé et quantité en facteur, sinon phrase non reconnue. |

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
