# Magic Trims : guide pour les fils de travail

Jeu Windows de Magic: The Gathering Commander entre amis (2 à 5 joueurs, usage privé). TypeScript, workspaces npm. **Langue : français** (interface, journal de partie, messages de commit et de PR, commentaires).

## Paquets (`packages/`)

| Paquet | Rôle |
|---|---|
| `core` | Moteur de règles, types, protocole, import/validation des decks. Pas de dépendance à React ni à Node. **C'est là que se fait presque tout le travail moteur.** |
| `host` | Arbitre des parties (`GameHost`, WebSocket, persistance) : tables du serveur maison et solo hors ligne de l'appli (127.0.0.1). |
| `app` | Appli Electron + React (`renderer/src`), mises à jour auto (`main/updater.ts`). |
| `central` | Serveur central (comptes Discord, partage de decks, historique, annonces Discord, rapports de bug) : bibliothèque utilisée par `serveur`. |
| `serveur` | Serveur maison (image Docker, Portainer + Watchtower) : `central` sous Node + tables de jeu de `host`, un seul port ; seul moyen de jouer entre amis. **Tout le jeu en ligne : `docs/serveur-maison.md`** ; bouton « Signaler un bug » → forum Discord → issues `a-verifier` (« vérifie les signalements Discord ») : `docs/discord-forum.md`. |

Commandes (racine) : `npm test`, `npm run typecheck`, `npm run app`. Dans `core` : `npx vitest run test/<fichier>.test.ts`, `npx tsc --noEmit -p .`. La CI (`.github/workflows/build.yml`) lance typecheck + tests (sautés sur une PR de pure doc : seulement `*.md`, `docs/`, `.claude/`), puis publie une release `0.1.<run>` à chaque fusion sur `main`.

## Règles officielles : exigence du user

**Texte officiel en local : `docs/cr/`** (une section par fichier, `INDEX.md`, `glossaire.md`) ; lire seulement la section utile (`docs/cr/603.md`, ou `grep -rn "^616.1" docs/cr/`), sans passer par le web ni la mémoire. Mise à jour à chaque extension : `node scripts/regles-cr.mjs`. Tout ce qui est implémenté doit respecter les Comprehensive Rules actuelles. **Lire `docs/regles.md`** (index court) puis **seulement le fichier de la section touchée dans `docs/regles/`** (tableau règle / statut / où dans le code / écart / issue) avant de toucher une section du moteur ; mettre à jour la ligne concernée dans la même PR quand un écart est comblé. Ne pas copier un automatisme existant qui remplace un choix du joueur.

**Connaissances du projet** : `docs/connaissances/README.md` (index) regroupe l'état chiffré des chantiers et leurs restes (`etat-chantiers.md`), les préférences du user et la file de travail (`preferences-et-workflow.md`), l'index des études (`etudes.md`). **À lire avant de commencer un lot, et à mettre à jour dans la même PR dès qu'une PR change l'état** (famille d'effets traitée, restes, total « Commander full », nouvelle préférence ou étude). Pas d'informations personnelles dedans. **Mise à jour en continu, pas seulement en fin de chantier** : consigner dans `docs/connaissances/` au fil du développement (après chaque lot terminé, chaque décision du user, chaque reste découvert, chaque nouvelle préférence), et commiter ces docs avec le code, pour qu'un autre Claude puisse reprendre à tout moment, même si le fil s'arrête brutalement (plus de tokens). Avant de clore un fil : état chiffré, restes, prochaine étape proposée à jour. Ne pas répéter ce qui est déjà dans le dépôt.

**Étude des moteurs ouverts** : `docs/etudes/moteurs-ouverts.md` (Forge, XMage, argentum-engine : remplacements 616, prévention, retardés, couches, kicker, effets manquants, idées d'architecture). À lire avant un chantier sur ces sujets ; idées seulement, jamais de code copié.

## Le moteur : le texte Oracle est lu par motifs

**Aucune carte n'est codée à la main** : le moteur lit le texte Oracle avec des expressions régulières (`packages/core/src/effects*.ts`, `lecteurs/` = lecture des sorts phrase par phrase, un fichier par famille, `triggers-*.ts`, `activated.ts`, `statics-*.ts`) et produit des structures typées, exécutées par `spell-exec/` via `reducer-*.ts`. **Où ajouter un effet** : type dans `effects-types.ts`, lecture dans le lecteur de sa famille (`lecteurs/`, ordre dans `lecteurs/index.ts`), exécution dans `spell-exec/` ; un déclencheur dans `triggers-*.ts`, un statique dans `statics-*.ts`, une action de joueur dans `reducer-actions-*.ts`. `reducer.ts`, `triggers.ts`, `statics.ts` ne sont plus que des façades (réexportations) : `grep -ln "function monNom" packages/core/src/<préfixe>*.ts`. Une carte est « gérée » (`cardSupport` : `full | partial | manual`) si toutes ses lignes sont reconnues. Ne jamais tester le nom d'une carte dans le moteur. Carte détaillée des fichiers et des aides de test : `.claude/skills/moteur-motif/reference.md`. Tests : vitest dans `packages/core/test/` ; les tests de deck vérifient `cardSupport(...).level` : ne jamais faire régresser une carte « full ».

## Compétences Claude Code (`.claude/skills/`) : procédures chargées à la demande

Les procédures détaillées ne sont plus ici (économie de tokens) : invoquer la compétence au moment de la tâche (`/nom` ou outil Skill).

| Compétence | Quand |
|---|---|
| `moteur-motif` | Ajouter ou corriger la lecture d'une phrase Oracle (type, lecture, exécution, test, support) ; `reference.md` = carte des fichiers du moteur et des tests |
| `moteur-mesure` | Avant toute PR du moteur : `node scripts/photo-moteur/mesure.mjs`, 0 baisse sur tout le bulk Oracle, gain chiffré |
| `prompt-moteur` | Un « Prompt moteur » collé par le user (= feu vert pour ce deck, une seule PR), nouvelle famille `classifyGap` |
| `analyse-partie` | Un journal de partie (`journal-partie-*.json`) ou un compte rendu de partie réelle : trouver et corriger les écarts |
| `interface` | Travail sur l'appli Electron / React (`packages/app`) : textes, localisation, IPC, contraintes du user |
| `preparer-pr` | Fin de lot : vérifications, note `changelog.d/`, `docs/connaissances/`, `docs/regles.md`, #231, Refs/Closes |
| `steward` | Suivi d'une PR ouverte par le fil (CI, conflits, relectures, fusion) ; lue automatiquement à chaque événement de PR |
| `ajout-deck` | Nouveau deck : seulement via l'appli (Prompt moteur collé ou issue du bouton 🐙) ; fichier Oracle par `scripts/deck-oracle.mts`, test de support, puis `prompt-moteur` |
| `lot-chantier` | Début d'un fil « lot N » : choisir dans `etat-chantiers.md`, implémenter, mesurer, mettre à jour la reprise, PR brouillon |
| `oracle-reconstitue` | Fichier Oracle de test d'un deck sans Scryfall (bulk inaccessible) quand des cartes du prompt manquent dans les préconstruits : `scripts/deck-oracle-hors-ligne.mts` |
| `relire-pr` | Relire / valider / fusionner la PR du second Claude ou d'un contributeur externe |
| `copie-capacite-retardee` | Copie retardée « la prochaine fois que tu lances / actives …, copie-le » (`delayedCopyTriggers`, déclencheurs retardés liés) |
| `choix-resolution` | Faire choisir le joueur pendant la résolution (`askReplacementChoice`, rejeu de l'action, option `secret`) au lieu d'un choix automatique ou anticipé |
| `analyser-campagne` | Un dossier de campagne de bugs bots (`campagne*.zip`) : comparer, écarter les fausses alertes, une issue par famille, modèle conseillé (sans rien corriger) |

**Proposer une compétence** : en fin de fil, si une procédure de plusieurs étapes a été refaite à la main (déjà vue dans un fil précédent, ou appelée à revenir), ou si une compétence existante a égaré le fil (étape fausse, chemin absent, oubli), le dire au user **en une ligne** : nom proposé et ce qu'elle couvrirait, ou correction proposée. Ne la créer ou la modifier qu'avec son accord (comme une `proposal`), sauf correction d'une erreur factuelle évidente (chemin, nom de commande) faite dans la PR du lot. Une procédure répétée va dans une compétence, jamais dans un paragraphe de plus de `CLAUDE.md`.

Repères qui restent ici : **étendre la normalisation** (`effects-subject.ts`, `effects-clauses.ts`, `effects-synonyms.ts`) plutôt qu'ajouter une regex ad hoc ; **réutiliser les briques** (`parsePermanentFilter`, `quantityOf` / `countOf`, conditions de `triggers.ts`) ; un motif plus spécifique se place **avant** les motifs généraux ; **mesurer sur tout le bulk** avant chaque PR du moteur (0 baisse, gain « Commander full » avant → après dans la PR). Objectif long terme : une grammaire sujet / verbe / objet / quantité / durée.

## Campagnes de bots : tests ciblés seulement

Un Claude ne lance JAMAIS de campagne complète (décision du user, 2026-12-08 : elle est ≈ 4x plus rapide sur son PC). Il ne fait que des tests ciblés (rejouer les graines des issues avec `--refaire`, quelques parties sur les decks touchés) et écrit dans sa PR et son message final la commande de campagne que le user relancera sur son PC après la fusion. Détails : `docs/campagne-bugs.md`.

## Suivi des effets manquants

- Backlog = issues GitHub. Labels : `enhancement` / `bug`, `effet` (identifiant `effet:<slug>`, table dans `/mnt/project-files/inventaire/effets-ids.csv` si le dossier est monté), `proposal` (idée à étudier : **ne pas implémenter sans demande du user**), `area: engine|client|server`.
- **Issue venue de Discord** (label `discord`) : à la fusion de la PR qui la corrige (ou en l'écartant), commenter l'issue par `Réponse Discord : <texte en français, simple, adressé au joueur>` ; le workflow le recopie dans le post du forum d'origine, une fois (`docs/discord-forum.md`, « Répondre au joueur »). Remplace le message à coller à la main. **Le commentaire doit être distinct et COMMENCER par `Réponse Discord :`** (aucune analyse ni phrase avant, sinon le relais l'ignore : cas #769/#770) ; l'analyse interne va dans un autre commentaire. Ne pas oublier le cas « écarté / non reproduit / confirmé par le joueur ».
- **Refs / Closes** : une PR partielle dit « Refs #N ». « Closes #N » seulement quand plus aucune carte des préconstruits n'est concernée par l'issue `effet`.

## Version du moteur (à tenir à la main, pour toute IA)

`ENGINE_VERSION` (`packages/core/src/engine-version.ts`) est un entier, **distinct du numéro de l'appli** `0.1.<n>` (qui monte à chaque fusion et sert aux mises à jour). Il compare deux joueurs au salon (compatibilité), deux replays ou campagnes de bots, et figure dans les notes de release et le rapport de campagne. **L'augmenter de 1 dans la PR** quand le comportement des règles change : carte ou phrase Oracle jouée autrement, correctif de règle, nouvelle famille d'effets, changement du jeu du bot ou de l'ordre des tirages aléatoires. **Ne pas l'augmenter** pour de l'interface, des textes, de la doc, des tests ou de l'outillage. En cas de doute sur un changement du moteur : l'augmenter. Deux PR qui l'augmentent en même temps : garder le plus haut après résolution du conflit.

## Conventions et pièges

- **Respect des règles officielles (exigence ferme du user)** : tout ce qui est implémenté suit les règles complètes actuelles de Magic (Comprehensive Rules, Foundations 2024 comprises : pas d'ordre des bloqueurs, le joueur attaquant répartit ses blessures, etc.). En cas de doute, appliquer la règle officielle, pas une simplification ; une approximation connue doit être dite dans la PR.
- **Vérifier qu'une PR n'est pas déjà fusionnée avant d'y pousser** : le user fusionne vite. Si elle l'est, repartir de `main` et ouvrir une nouvelle PR.
- Ne jamais changer la hauteur des lignes du tableau des decks (`DeckBrowser`) : exigence du user.
- Le moteur bloque toujours les actions hors timing : plus de réglage `enforceRules` ni de jeu manuel dans l'interface (retirés, issue #468). Les dix anciennes actions « de préparation » (`moveCard`, `adjustMana`, `draw`, `setTapped`, `adjustLife`, `setMonarch`, `adjustCardCounter`, `attach`, `adjustPoison`, `moveTopOfLibrary`) ne sont plus des actions du jeu (#479) : elles vivent dans `packages/core/test/preparation.ts` (montage d'état des tests : `import { applyAction, type GameAction } from "./preparation.js"`), le moteur les refuse (« Action inconnue »). Jamais de passage de priorité automatique selon la main d'un joueur (ne pas révéler l'absence d'éphémère).
- Interface, journal, libellés : français. **Tout texte de carte affiché suit la langue choisie côté client si disponible (anglais en repli)** : passer par `packages/app/src/renderer/src/localization.ts`, ne jamais afficher l'Oracle anglais en dur. Côté moteur, l'Oracle anglais de Scryfall reste la seule source de lecture.
- **Écrire dans une carte : `editCard(g, id)` / `editCardOf(g, carte)`**, jamais directement dans `g.cards[id]` (copie à l'écriture, #469 ; détails et mode vérification des tests dans `.claude/skills/moteur-motif/reference.md`).
- Pas de carte codée en dur, pas de test sauté ou désactivé pour passer au vert.
- Un fil par lot de travail (économie de tokens) : ne pas relire tout le moteur ; partir de `.claude/skills/moteur-motif/reference.md` et de `grep` sur le nom de l'effet.

## Workflow Git et contributeurs

- Une PR par changement, en français (titre, description, commits). La CI (typecheck + tests) doit être verte. Pas de `--no-verify`, pas de force-push sur une branche d'autrui.
- **Journal des versions** : `CHANGELOG.md` (en français, orienté joueur), **jamais modifié dans une PR** (conflits entre fils parallèles). Chaque PR écrit une ou deux lignes `- …` (nouveauté, correctif, nombre de cartes gérées si le moteur change, « (PR N) ») dans son propre fichier `changelog.d/<numéro de PR>.md` ; après la fusion, la CI les rassemble sous « Non publié » (`changelog.d/README.md`).
- **Contributeurs externes (avec leur propre IA) : ils ne fusionnent JAMAIS.** Leur PR passe par la CI puis par la validation du Claude principal (voir « Deux Claude » ci-dessous), qui fusionne ; le user (`Rabhynoide`) ne tranche que les désaccords. **Fusion automatique (décision du user, 2026-12-04)** : un fil fusionne lui-même sa propre PR dès que la CI est verte (mesure du moteur sans baisse comprise, `mergeable_state` = `clean`) et résout les conflits ; plus besoin de redemander à chaque PR. Compétence `steward`.

### Deux Claude sur le dépôt

- **Domaines séparés** : le second Claude prend les decks (prompts « Prompt moteur », effets du moteur) ; le Claude principal (celui du projet) prend l'interface, les bugs et la relecture.
- **File commune = issues GitHub** : avant de commencer, s'assigner l'issue (ou commenter « je prends ») ; ne jamais prendre une issue déjà prise.
- **Validation** : le Claude principal est le « maître » de la validation : seul il valide et fusionne les PR du second Claude (CI verte + relecture). Le second ne fusionne jamais lui-même, et une relecture par un tiers ne vaut pas validation finale.
- **Écarts aux règles** : toute approximation nouvelle (comportement actuel ≠ règle officielle) s'ajoute en une ligne dans sa famille de `docs/connaissances/ecarts.md` (carte ou mécanique, règle, actuel vs attendu, PR d'origine) et se coche dans #231 par un simple lien, en plus de la PR et de `docs/regles.md`. Cocher la case quand l'écart est comblé.
- Une PR d'IA doit dire : ce qui change, les approximations connues par rapport aux règles, les tests ajoutés. Une issue `proposal` ou une idée non demandée ne s'implémente pas sans accord du user.
- Ne pas modifier `.github/workflows/`, les versions, ni les fichiers générés (`precon-oracle.json`, `package-lock.json`) sans nécessité : régénérer par le script prévu.

## Choix du modèle (pour toute IA, y compris le second compte)

**Avant de lancer un travail** (notamment un « Prompt moteur »), conseiller le user sur le modèle à choisir : **Sonnet** pour les familles simples et répétitives (mots-clés, quantités, bonus, jetons, textes qui ressemblent à un motif existant) ; **Opus** pour les cartes délicates côté règles (remplacements et prévention, copies, déclenchements multiples, changement de cibles, couches). Si les cartes d'un lot ne demandent pas le même modèle, **proposer de répartir le lot en fils séparés** (un fil par modèle, une PR par famille) plutôt que tout traiter avec le plus coûteux. Le user tranche ; la recommandation tient en deux lignes.

## Optimiser les tokens (pour toute IA)

- Ne jamais lire en entier un module `reducer-*.ts` (`reducer-choix-cartes.ts` 1 700 lignes, `reducer-zones.ts` 800 ; carte dans `reference.md`) ni un lecteur entier sans besoin (`lecteurs/*.ts`, 100 à 400 lignes : la table des familles est dans `reference.md`), ni `docs/connaissances/archives/`, `docs/archives/` ni `CHANGELOG.md` (on n'y écrit plus : note dans `changelog.d/`) : `grep -n "monEffet"` puis lire la plage utile (`Read` avec offset/limit). Ne pas ouvrir les gros JSON (`*-oracle.json`, `precon-oracle.json`) : interroger avec `jq` / `grep`.
- Lancer le test ciblé (`cd packages/core && npx vitest run test/<fichier>.test.ts`), puis `npm run typecheck` une fois à la fin. La suite complète (`npm test`) seulement avant de pousser ; relancer uniquement les tests en échec pendant les corrections.
- Si le support d'une carte est incertain : `cardSupport(carte)` ou `abilityReport` donne les phrases non reconnues, plus rapide que de relire les motifs.
- Avant de toucher une section du moteur, lire sa ligne dans le fichier de la section (`docs/regles.md` = index court, une section par fichier dans `docs/regles/`), et la mettre à jour dans la même PR.
- Inventaire des effets manquants : issues `effet`, jamais re-scanner les 186 préconstruits à la main.

