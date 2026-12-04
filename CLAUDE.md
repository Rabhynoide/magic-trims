# Magic Trims : guide pour les fils de travail

Jeu Windows de Magic: The Gathering Commander entre amis (2 à 5 joueurs, usage privé). TypeScript, workspaces npm. **Langue : français** (interface, journal de partie, messages de commit et de PR, commentaires).

## Paquets (`packages/`)

| Paquet | Rôle |
|---|---|
| `core` | Moteur de règles, types, protocole, import/validation des decks. Pas de dépendance à React ni à Node. **C'est là que se fait presque tout le travail moteur.** |
| `host` | Serveur WebSocket Node (un joueur héberge), UPnP, persistance. |
| `app` | Appli Electron + React (`renderer/src`), mises à jour auto (`main/updater.ts`). |
| `central` | Serveur central facultatif (Cloudflare Workers + Durable Objects, partage de decks). Voir `docs/serveur-central.md`. |

Commandes (racine) : `npm test`, `npm run typecheck`, `npm run app`. Dans `core` : `npx vitest run test/<fichier>.test.ts`, `npx tsc --noEmit -p .`. La CI (`.github/workflows/build.yml`) lance typecheck + tests, puis publie une release `0.1.<run>` à chaque fusion sur `main`.

## Règles officielles : exigence du user

**Texte officiel en local : `docs/cr/`** (une section par fichier, `INDEX.md`, `glossaire.md`) ; lire seulement la section utile (`docs/cr/603.md`, ou `grep -rn "^616.1" docs/cr/`), sans passer par le web ni la mémoire. Mise à jour à chaque extension : `node scripts/regles-cr.mjs`. Tout ce qui est implémenté doit respecter les Comprehensive Rules actuelles. **Lire `docs/regles.md`** (tableau règle / statut / où dans le code / écart / issue) avant de toucher une section du moteur ; mettre à jour la ligne concernée dans la même PR quand un écart est comblé. Ne pas copier un automatisme existant qui remplace un choix du joueur.

**Connaissances du projet** : `docs/connaissances/README.md` (index) regroupe l'état chiffré des chantiers et leurs restes (`etat-chantiers.md`), les préférences du user et la file de travail (`preferences-et-workflow.md`), l'index des études (`etudes.md`). **À lire avant de commencer un lot, et à mettre à jour dans la même PR dès qu'une PR change l'état** (famille d'effets traitée, restes, total « Commander full », nouvelle préférence ou étude). Pas d'informations personnelles dedans. **Mise à jour en continu, pas seulement en fin de chantier** : consigner dans `docs/connaissances/` au fil du développement (après chaque lot terminé, chaque décision du user, chaque reste découvert, chaque nouvelle préférence), et commiter ces docs avec le code, pour qu'un autre Claude puisse reprendre à tout moment, même si le fil s'arrête brutalement (plus de tokens). Avant de clore un fil : état chiffré, restes, prochaine étape proposée à jour. Ne pas répéter ce qui est déjà dans le dépôt.

**Étude des moteurs ouverts** : `docs/etudes/moteurs-ouverts.md` (Forge, XMage, argentum-engine : remplacements 616, prévention, retardés, couches, kicker, effets manquants, idées d'architecture). À lire avant un chantier sur ces sujets ; idées seulement, jamais de code copié.

## Le moteur : le texte Oracle est lu par motifs

**Aucune carte n'est codée à la main** : le moteur lit le texte Oracle avec des expressions régulières et produit des structures typées. Une carte est « gérée » si toutes ses lignes sont reconnues. Ne jamais tester le nom d'une carte dans le moteur.

Fichiers clés de `packages/core/src/` :

- `text.ts` : outils de lecture (`selfToTilde` remplace le nom de la carte par `~`, `oracleLines`, `joinModes`, `NUMBER_WORDS`).
- `effects.ts` (le gros morceau, ~1 600 lignes ; réexporte les fichiers `effects-*.ts` : `effects-types.ts` = types `Effect` / `SpellEffects` / `Amount` / `Quantity` / `Who` / `TargetSpec` / `PermanentFilter`, `effects-filters.ts`, `effects-trigger.ts` = `parseTriggerSentence`, `effects-variable.ts` = `parseVariableSentence`, `effects-helpers.ts`, `effects-match.ts` = cibles légales et `matchesPermanent`, `effects-support.ts` = `cardSupport` / `abilityReport`) : `parseSpellEffects(oracleText, cardName)` qui découpe le texte en phrases puis les essaie dans l'ordre. Les phrases sont lues par `parseSpellEffects` lui-même, puis `parseTriggerSentence` et `parseVariableSentence` (quantités « égal à », « pour chaque », X). Phrase non reconnue → `result.unknown`. Aussi `cardSupport` / `faceSupport` / `permanentLineStatus` (niveau de support d'une carte : `full | partial | manual`), `permanentMatches`, `isLegalTarget`, `abilityReport`.
- `triggers.ts` : capacités déclenchées. `TriggerEvent` (événements émis par le moteur), `TriggerCondition` (`parseTriggerCondition`), `parsePermanentAbilities(oracleText, name, typeLine)` qui range les lignes en déclencheurs, activées et statiques. Le corps d'un déclencheur passe par `parseTriggerBody` puis `parseSpellEffects`. `conditionMatches` décide si un événement active un déclencheur.
- `activated.ts` : capacités activées (`parseActivationCost`, `parseActivatedLine`), coûts (engager, mana, sacrifice, défausse, loyauté, équiper).
- `statics.ts` : effets statiques (`StaticAbility`, `parseStaticLine`), seigneurs, réductions de coût, restrictions, `grantedTo`, `selfStats`, `modifyDamage`, `matchesFilter`.
- `mana.ts` : réserve de mana, `parseManaCost`, `payFromPool`, capacités de mana.
- `combat.ts`, `turn.ts`, `modes.ts` (modes de jeu et conditions de défaite), `setup.ts` (`createGame`), `actions.ts` (`GameAction`), `view.ts` (vue filtrée par joueur), `bot.ts`, `protocol.ts` / `client.ts` (réseau).
- `reducer.ts` (~6 700 lignes) : `applyAction` et le reste du moteur d'actions. `applySpellEffects` prépare un contexte (`spell-exec/context.ts`) puis essaie chaque famille d'effets, un `switch (effect.type)` par fichier de `spell-exec/` (`retrait`, `bibliotheque`, `lancer-jouer`, `copies`, `jetons-marqueurs`, `mana`, `blessures-vie`, `modifications`, `tour-combat`), un `case` par type d'effet. Les sorts (`resolveTop`) et les capacités déclenchées / activées passent tous par là.
- `deck/` : `parse.ts` / `archidekt.ts` / `scryfall.ts` / `resolve.ts` (import), `validate.ts` (légalité : banlist Duel pour Duel, Commander sinon), `support.ts` (`deckSupport`, `cardsSupport`, `deckSupportPercent`), `prompt.ts` (Prompt moteur, compétence `prompt-moteur`).

## Compétences Claude Code (`.claude/skills/`) : procédures chargées à la demande

Les procédures détaillées ne sont plus ici (économie de tokens) : invoquer la compétence au moment de la tâche (`/nom` ou outil Skill).

| Compétence | Quand |
|---|---|
| `moteur-motif` | Ajouter ou corriger la lecture d'une phrase Oracle (type, lecture, exécution, test, support ; pipeline sujet / propositions / synonymes) |
| `moteur-mesure` | Avant toute PR du moteur : `node scripts/photo-moteur/mesure.mjs`, 0 baisse sur tout le bulk Oracle, gain chiffré |
| `prompt-moteur` | Un « Prompt moteur » collé par le user (= feu vert pour ce deck, une seule PR), nouvelle famille `classifyGap` |
| `preparer-pr` | Fin de lot : vérifications, CHANGELOG, `docs/connaissances/`, `docs/regles.md`, #231, Refs/Closes, fusion |
| `relire-pr` | Relire / valider / fusionner la PR du second Claude ou d'un contributeur externe |

Repères qui restent ici : **étendre la normalisation** (`effects-subject.ts`, `effects-clauses.ts`, `effects-synonyms.ts`) plutôt qu'ajouter une regex ad hoc ; **réutiliser les briques** (`parsePermanentFilter`, `quantityOf` / `countOf`, conditions de `triggers.ts`) ; un motif plus spécifique se place **avant** les motifs généraux ; **mesurer sur tout le bulk** avant chaque PR du moteur (0 baisse, gain « Commander full » avant → après dans la PR). Objectif long terme : une grammaire sujet / verbe / objet / quantité / durée.

## Tests (`packages/core/test/`, vitest)

- `helpers.ts` : `fakeCard(name, extra)`, `fakeDeck`, **`newTestGame(n, seed, stops)`** (mains gardées, sans arrêts de priorité), **`openingTestGame`** (au moment des mains de départ, personne n'a gardé), **`keepAllHands`**, **`endTurn(g, actorId)`** (passe le tour **et** défausse jusqu'à la taille de main : toujours l'utiliser pour passer un tour, à cause de la défausse au nettoyage).
- Motif récurrent : `act(g, actorId, action)` appelle `applyAction` et lève si refusé ; `refuse(...)` attend un refus ; `real(nom)` lit une carte dans un JSON Oracle ; `put(...)` pose une carte de la main sur le champ de bataille. Copier l'en-tête d'un test voisin (ex. `wakanda-vibranium.test.ts`).
- Oracle exact des decks de test : `packages/core/test/*-oracle.json` (Ashling, Jodah, Wakanda, Sheoldred, Zedruu), copies dans `/mnt/project-files/decks/` (dont Elven Empire). Préconstruits : `packages/app/src/renderer/src/data/precon-oracle.json` (régénéré par `npm run precons:oracle`).
- Les tests de deck (`jodah*.test.ts`, `wakanda-*.test.ts`, `zedruu.test.ts`…) comparent le niveau de support des cartes du deck (`cardSupport(...).level`) : ne pas faire régresser une carte déjà « full ».

## Suivi des effets manquants

- Backlog = issues GitHub. Labels : `enhancement` / `bug`, `effet` (identifiant `effet:<slug>`, table dans `/mnt/project-files/inventaire/effets-ids.csv`), `proposal` (idée à étudier : **ne pas implémenter sans demande du user**), `area: engine|client|server`.
- **Refs / Closes** : une PR partielle dit « Refs #N ». « Closes #N » seulement quand plus aucune carte des préconstruits n'est concernée par l'issue `effet`.

## Conventions et pièges

- **Respect des règles officielles (exigence ferme du user)** : tout ce qui est implémenté suit les règles complètes actuelles de Magic (Comprehensive Rules, Foundations 2024 comprises : pas d'ordre des bloqueurs, le joueur attaquant répartit ses blessures, etc.). En cas de doute, appliquer la règle officielle, pas une simplification ; une approximation connue doit être dite dans la PR.
- **Vérifier qu'une PR n'est pas déjà fusionnée avant d'y pousser** : le user fusionne vite. Si elle l'est, repartir de `main` et ouvrir une nouvelle PR.
- Ne jamais changer la hauteur des lignes du tableau des decks (`DeckBrowser`) : exigence du user.
- Le moteur bloque les actions hors timing (avec contournement possible). Jamais de passage de priorité automatique selon la main d'un joueur (ne pas révéler l'absence d'éphémère).
- Interface, journal, libellés : français. **Tout texte de carte affiché suit la langue choisie côté client si disponible (anglais en repli)** : passer par `packages/app/src/renderer/src/localization.ts`, ne jamais afficher l'Oracle anglais en dur. Côté moteur, l'Oracle anglais de Scryfall reste la seule source de lecture.
- Pas de carte codée en dur, pas de test sauté ou désactivé pour passer au vert.
- Un fil par lot de travail (économie de tokens) : ne pas relire tout le moteur ; partir des fichiers ci-dessus et de `grep` sur le nom de l'effet.

## Workflow Git et contributeurs

- Une PR par changement, en français (titre, description, commits). La CI (typecheck + tests) doit être verte. Pas de `--no-verify`, pas de force-push sur une branche d'autrui.
- **Journal des versions** : `CHANGELOG.md` (en français, orienté joueur). Chaque PR ajoute une ou deux lignes sous « Non publié » (nouveauté, correctif, nombre de cartes gérées si le moteur change), avec son numéro.
- **Contributeurs externes (avec leur propre IA) : ils ne fusionnent JAMAIS.** Leur PR passe par la CI puis par la validation du Claude principal (voir « Deux Claude » ci-dessous), qui fusionne ; le user (`Rabhynoide`) ne tranche que les désaccords. Les fils du projet pilotés par le user peuvent fusionner leur propre PR une fois la CI verte et résoudre les conflits.

### Deux Claude sur le dépôt

- **Domaines séparés** : le second Claude prend les decks (prompts « Prompt moteur », effets du moteur) ; le Claude principal (celui du projet) prend l'interface, les bugs et la relecture.
- **File commune = issues GitHub** : avant de commencer, s'assigner l'issue (ou commenter « je prends ») ; ne jamais prendre une issue déjà prise.
- **Validation** : le Claude principal est le « maître » de la validation : seul il valide et fusionne les PR du second Claude (CI verte + relecture). Le second ne fusionne jamais lui-même, et une relecture par un tiers ne vaut pas validation finale.
- **Écarts aux règles** : toute approximation nouvelle (comportement actuel ≠ règle officielle) s'ajoute en une ligne à l'issue #231 (carte ou mécanique, règle, actuel vs attendu, PR d'origine), en plus de la PR et de `docs/regles.md`. Cocher la case quand l'écart est comblé.
- Une PR d'IA doit dire : ce qui change, les approximations connues par rapport aux règles, les tests ajoutés. Une issue `proposal` ou une idée non demandée ne s'implémente pas sans accord du user.
- Ne pas modifier `.github/workflows/`, les versions, ni les fichiers générés (`precon-oracle.json`, `package-lock.json`) sans nécessité : régénérer par le script prévu.

## Optimiser les tokens (pour toute IA)

- Ne jamais lire en entier `reducer.ts` (~6 700 lignes) ni `effects.ts` : `grep -n "monEffet"` puis lire la plage utile (`Read` avec offset/limit). Ne pas ouvrir les gros JSON (`*-oracle.json`, `precon-oracle.json`) : interroger avec `jq` / `grep`.
- Lancer le test ciblé (`cd packages/core && npx vitest run test/<fichier>.test.ts`), puis `npm run typecheck` une fois à la fin. La suite complète (`npm test`) seulement avant de pousser ; relancer uniquement les tests en échec pendant les corrections.
- Si le support d'une carte est incertain : `cardSupport(carte)` ou `abilityReport` donne les phrases non reconnues, plus rapide que de relire les motifs.
- Avant de toucher une section du moteur, lire sa ligne dans `docs/regles.md`, et la mettre à jour dans la même PR.
- Inventaire des effets manquants : issues `effet`, jamais re-scanner les 186 préconstruits à la main.

## Pièges connus

- Passer un tour dans un test : `endTurn(g, actorId)` (défausse au nettoyage), jamais l'action brute.
- `newTestGame` garde les mains ; `openingTestGame` non ; sinon `keepAllHands`.
- Un `case` d'effet ajouté dans `spell-exec/` sans motif de lecture (ou l'inverse) reste invisible : toujours les deux, plus un test sur l'Oracle exact.
- Un motif trop général placé trop haut vole les phrases des autres : l'ordre des motifs compte (`parseSpellEffects`, `RULES` de `classifyGap`), et les tests de deck « full » détectent la régression.
- Ne jamais révéler l'état de la main d'un joueur (vue filtrée dans `view.ts`) ni passer la priorité automatiquement selon la main.
