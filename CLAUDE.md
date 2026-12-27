# Magic Trims : guide pour les fils de travail

Jeu Windows de Magic: The Gathering Commander entre amis (2 à 5 joueurs, usage privé). TypeScript, workspaces npm. **Langue : français** (interface, journal de partie, messages de commit et de PR, commentaires).

## Paquets (`packages/`)

| Paquet | Rôle |
|---|---|
| `core` | Moteur de règles, types, protocole, import/validation des decks. Pas de dépendance à React ni à Node. **C'est là que se fait presque tout le travail moteur.** |
| `host` | Arbitre des parties (`GameHost`, WebSocket, persistance) : tables du serveur maison et solo hors ligne de l'appli (127.0.0.1). |
| `app` | Appli Electron + React (`renderer/src`), mises à jour auto (`main/updater.ts`). |
| `central` | Serveur central (comptes Discord, partage de decks, historique, annonces Discord, rapports de bug) : bibliothèque utilisée par `serveur`. |
| `serveur` | Serveur maison (image Docker) : `central` + tables de `host`, un seul port ; seul moyen de jouer entre amis. **Jeu en ligne : `docs/serveur-maison.md`** ; « Signaler un bug » → forum Discord → issues `a-verifier` (« vérifie les signalements Discord ») : `docs/discord-forum.md`. |

Commandes (racine) : `npm test`, `npm run typecheck`, `npm run app`. Dans `core` : `npx vitest run test/<fichier>.test.ts`, `npx tsc --noEmit -p .`. La CI (`.github/workflows/build.yml`) lance typecheck + tests (sautés sur une PR de pure doc : seulement `*.md`, `docs/`, `.claude/`), puis publie une release `0.1.<run>` à chaque fusion sur `main`.

## Règles officielles : exigence du user

**Texte officiel en local : `docs/cr/`** (une section par fichier, `INDEX.md`, `glossaire.md`) ; lire seulement la section utile (`docs/cr/603.md`, ou `grep -rn "^616.1" docs/cr/`), sans passer par le web ni la mémoire. Mise à jour à chaque extension : `node scripts/regles-cr.mjs`. Tout ce qui est implémenté doit respecter les Comprehensive Rules actuelles. **Lire `docs/regles.md`** (index court) puis **seulement le fichier de la section touchée dans `docs/regles/`** (tableau règle / statut / où dans le code / écart / issue) avant de toucher une section du moteur ; mettre à jour la ligne concernée dans la même PR quand un écart est comblé. Ne pas copier un automatisme existant qui remplace un choix du joueur.

**Connaissances du projet** : `docs/connaissances/README.md` (index : état chiffré des chantiers et file de travail suivante `etat-chantiers.md`, préférences du user `preferences-et-workflow.md`, études `etudes.md`). **À lire avant un lot, et à mettre à jour dans la même PR dès qu'elle change l'état** (famille traitée, restes, total « Commander full », préférence, étude), en continu et commité avec le code pour qu'un autre Claude puisse reprendre si le fil s'arrête ; avant de clore un fil : état chiffré, restes, prochaine étape à jour. Pas d'informations personnelles dedans. **Étude des moteurs ouverts** (Forge, XMage, argentum-engine) : `docs/etudes/moteurs-ouverts.md` avant un chantier sur remplacements, prévention, retardés, couches, kicker ; idées seulement, jamais de code copié.

## Le moteur : le texte Oracle est lu par motifs

**Aucune carte n'est codée à la main** : le moteur lit le texte Oracle par expressions régulières (`packages/core/src/effects*.ts`, `lecteurs/` = un fichier par famille de phrases de sort, `triggers-*.ts`, `activated.ts`, `statics-*.ts`) et produit des structures typées, exécutées par `spell-exec/` via `reducer-*.ts`. **Où ajouter** : type dans `effects-types-effets-N.ts` (union `EffectBase`, `effects-types.ts` = façade), lecture dans `lecteurs/` (ordre : `lecteurs/index.ts`), exécution dans `spell-exec/` ; déclencheur `triggers-*.ts`, statique `statics-*.ts`, action de joueur `reducer-actions-*.ts`. `reducer.ts`, `triggers.ts`, `statics.ts` sont des façades : `grep -ln "function monNom" packages/core/src/<préfixe>*.ts`. Une carte est « gérée » (`cardSupport` : `full | partial | manual`) si toutes ses lignes sont reconnues. Ne jamais tester le nom d'une carte. Carte des fichiers et aides de test : `.claude/skills/moteur-motif/reference.md`. Tests vitest dans `packages/core/test/` ; les tests de deck vérifient `cardSupport(...).level` : ne jamais faire régresser une carte « full ». Tests d'un lot de cartes : **générés** après la mesure (`test/lots/`, `scripts/outils/tests-lot/generer.mts`), pas écrits à la main.

**Compétences** (`.claude/skills/`, invoquées par `/nom` ou l'outil Skill ; rôles dans `docs/connaissances/consignes-detaillees.md`) : `moteur-motif` (nouvelle phrase Oracle), `moteur-mesure` (**obligatoire avant toute PR du moteur** : 0 baisse sur tout le bulk, gain « Commander full » avant → après dans la PR), `preparer-pr` (fin de lot), `steward` (suivi de PR), `lot-chantier`, `prompt-moteur`, `ajout-deck`, `analyse-partie`, `analyser-benchmark`, `interface`, `relire-pr`, `choix-resolution`, `copie-capacite-retardee`, `oracle-reconstitue`, `decoupage-module` (découper un gros fichier du moteur sans changer le comportement ; scripts dans `scripts/outils/`). Une procédure refaite à la main ou une compétence fautive : le dire au user en une ligne ; ne créer ou modifier qu'avec son accord, sauf erreur factuelle évidente corrigée dans la PR du lot. Une procédure répétée va dans une compétence, jamais dans un paragraphe de plus de `CLAUDE.md`.

Repères qui restent ici : **étendre la normalisation** (`effects-subject.ts`, `effects-clauses.ts`, `effects-synonyms.ts`) plutôt qu'ajouter une regex ad hoc ; **réutiliser les briques** (`parsePermanentFilter`, `quantityOf` / `countOf`, conditions de `triggers.ts`) ; **jamais d'option nommée d'après une carte sur un type d'effet** : durée, joueur touché, « instead », « unless … pays » passent par les briques communes (#846 : `Effect.duration`, `Who`, condition niée, `Unless` ; détail dans `moteur-motif`) ; un motif plus spécifique se place **avant** les motifs généraux ; **mesurer sur tout le bulk** avant chaque PR du moteur (0 baisse, gain « Commander full » avant → après dans la PR). Objectif long terme : une grammaire sujet / verbe / objet / quantité / durée.

## Benchmarks de bots : tests ciblés seulement

Un Claude ne lance JAMAIS de benchmark complet (décision du user, 2026-12-08 : il est ≈ 4x plus rapide sur son PC). Il ne fait que des tests ciblés (rejouer les graines des issues avec `--refaire`, quelques parties sur les decks touchés) et écrit dans sa PR et son message final la commande de benchmark que le user relancera sur son PC après la fusion. Détails : `docs/benchmark-bots.md`.

## Suivi des effets manquants

- Backlog = issues GitHub. Labels : `enhancement` / `bug`, `effet` (identifiant `effet:<slug>`, table dans `/mnt/project-files/inventaire/effets-ids.csv` si le dossier est monté), `proposal` (idée à étudier : **ne pas implémenter sans demande du user**), `area: engine|client|server`.
- **Issue venue de Discord** (label `discord`) : à la fusion de la PR (ou en l'écartant, ou non reproduite / confirmée), commenter l'issue par un commentaire **distinct qui COMMENCE par `Réponse Discord : `** puis un texte français simple adressé au joueur (aucune phrase avant, sinon le relais l'ignore ; l'analyse va dans un autre commentaire). Détails : `docs/discord-forum.md`.
- **Refs / Closes** : une PR partielle dit « Refs #N ». « Closes #N » seulement quand plus aucune carte des préconstruits n'est concernée par l'issue `effet`.

## Version du moteur

`ENGINE_VERSION` (`packages/core/src/engine-version.ts`, entier distinct du numéro de l'appli `0.1.<n>`) : **l'augmenter de 1 dans la PR** quand le comportement des règles change (carte ou phrase jouée autrement, correctif de règle, nouvelle famille d'effets, jeu du bot, ordre des tirages) ; **pas** pour interface, textes, doc, tests, outillage ; en cas de doute, l'augmenter ; deux PR en conflit : garder le plus haut.

## Conventions et pièges

- **Respect des règles officielles (exigence ferme du user)** : tout ce qui est implémenté suit les règles complètes actuelles de Magic (Comprehensive Rules, Foundations 2024 comprises : pas d'ordre des bloqueurs, le joueur attaquant répartit ses blessures, etc.). En cas de doute, appliquer la règle officielle, pas une simplification ; une approximation connue doit être dite dans la PR.
- **Vérifier qu'une PR n'est pas déjà fusionnée avant d'y pousser** : le user fusionne vite. Si elle l'est, repartir de `main` et ouvrir une nouvelle PR.
- Ne jamais changer la hauteur des lignes du tableau des decks (`DeckBrowser`) : exigence du user.
- Le moteur bloque toujours les actions hors timing : plus de réglage `enforceRules` ni de jeu manuel dans l'interface (#468). Les onze anciennes actions « de préparation » (`moveCard`, `draw`, `attach`, `adjustCommanderDamage`…) ne sont plus des actions du jeu (#479, #1015) : elles vivent dans `packages/core/test/preparation.ts` (`import { applyAction, type GameAction } from "./preparation.js"`), le moteur les refuse. Jamais de passage de priorité automatique selon la main d'un joueur (ne pas révéler l'absence d'éphémère).
- Interface, journal, libellés : français. **Tout texte de carte affiché suit la langue choisie côté client si disponible (anglais en repli)** : passer par `packages/app/src/renderer/src/localization.ts`, ne jamais afficher l'Oracle anglais en dur. Côté moteur, l'Oracle anglais de Scryfall reste la seule source de lecture.
- **Écrire dans une carte : `editCard(g, id)` / `editCardOf(g, carte)`**, jamais directement dans `g.cards[id]` (copie à l'écriture, #469 ; détails et mode vérification des tests dans `.claude/skills/moteur-motif/reference.md`).
- Pas de test sauté ou désactivé pour passer au vert.
- Un fil par lot de travail : ne pas relire tout le moteur ; `grep` sur le nom de l'effet.

## Workflow Git et contributeurs

- Une PR par changement, en français (titre, description, commits). La CI (typecheck + tests) doit être verte. Pas de `--no-verify`, pas de force-push sur une branche d'autrui.
- **Journal des versions** : `CHANGELOG.md` (en français, orienté joueur), **jamais modifié dans une PR** (conflits entre fils parallèles). Chaque PR écrit une ou deux lignes `- …` (nouveauté, correctif, nombre de cartes gérées si le moteur change, « (PR N) ») dans son propre fichier `changelog.d/<numéro de PR>.md` ; après la fusion, la CI les rassemble sous « Non publié » (`changelog.d/README.md`).
- **Contributeurs externes (avec leur propre IA) : ils ne fusionnent JAMAIS.** Leur PR passe par la CI puis par la validation du Claude principal (voir « Deux Claude » ci-dessous), qui fusionne ; le user (`Rabhynoide`) ne tranche que les désaccords. **Fusion automatique (décision du user, 2026-12-04)** : un fil fusionne lui-même sa propre PR dès que la CI est verte (mesure du moteur sans baisse comprise, `mergeable_state` = `clean`) et résout les conflits ; plus besoin de redemander à chaque PR. Compétence `steward`.
- **Deux Claude** : le second prend les decks (Prompt moteur), le principal l'interface, les bugs et la relecture ; file commune = issues GitHub (s'assigner ou commenter « je prends », jamais une issue déjà prise) ; **seul le principal valide et fusionne les PR du second** (il ne fusionne jamais lui-même). Détail : `docs/connaissances/consignes-detaillees.md`.
- **Écarts aux règles** : toute approximation nouvelle (comportement actuel ≠ règle officielle) s'ajoute en une ligne dans sa famille de `docs/connaissances/ecarts.md` (carte ou mécanique, règle, actuel vs attendu, PR d'origine) et se coche dans #231 par un simple lien, en plus de la PR et de `docs/regles.md`. Cocher la case quand l'écart est comblé.
- Une PR d'IA doit dire : ce qui change, les approximations connues par rapport aux règles, les tests ajoutés. Une issue `proposal` ou une idée non demandée ne s'implémente pas sans accord du user.
- Ne pas modifier `.github/workflows/`, les versions, ni les fichiers générés (`precon-oracle.json`, `package-lock.json`) sans nécessité : régénérer par le script prévu.

## Choix du modèle (pour toute IA, y compris le second compte)

**Avant de lancer un travail** (notamment un « Prompt moteur »), conseiller le user sur le modèle à choisir : **Sonnet** pour les familles simples et répétitives (mots-clés, quantités, bonus, jetons, textes qui ressemblent à un motif existant) ; **Opus** pour les cartes délicates côté règles (remplacements et prévention, copies, déclenchements multiples, changement de cibles, couches). Si les cartes d'un lot ne demandent pas le même modèle, **proposer de répartir le lot en fils séparés** (un fil par modèle, une PR par famille) plutôt que tout traiter avec le plus coûteux. Le user tranche ; la recommandation tient en deux lignes.

## Optimiser les tokens (pour toute IA)

- Ne jamais lire en entier un module `reducer-*.ts` (jusqu'à 1 700 lignes), un lecteur `lecteurs/*.ts`, `docs/connaissances/archives/`, `docs/archives/`, `CHANGELOG.md` (note dans `changelog.d/`) ni les gros JSON (`*-oracle.json`, `precon-oracle.json` : `jq` / `grep`) : `grep -n "monEffet"` puis `Read` avec offset/limit (cartes des fichiers dans `reference.md`).
- Lancer le test ciblé (`cd packages/core && npx vitest run test/<fichier>.test.ts`), puis `npm run typecheck` une fois à la fin. La suite complète (`npm test`) seulement avant de pousser ; relancer uniquement les tests en échec pendant les corrections.
- Si le support d'une carte est incertain : `cardSupport(carte)` ou `abilityReport` donne les phrases non reconnues, plus rapide que de relire les motifs.
- Avant de toucher une section du moteur, lire sa ligne dans le fichier de la section (`docs/regles.md` = index court, une section par fichier dans `docs/regles/`), et la mettre à jour dans la même PR.
- Inventaire des effets manquants : issues `effet`, jamais re-scanner les 186 préconstruits à la main.
