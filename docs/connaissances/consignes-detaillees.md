# Consignes détaillées (lues à la demande)

Texte complet déplacé hors de `CLAUDE.md` pour alléger ce que chaque fil relit. **Les règles fermes restent résumées dans `CLAUDE.md` ; ici, le détail.** Sections : compétences (tableau), proposer une compétence, issues venues de Discord, version du moteur, deux Claude sur le dépôt.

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

## Issue venue de Discord (label `discord`)

- **Issue venue de Discord** (label `discord`) : à la fusion de la PR qui la corrige (ou en l'écartant), commenter l'issue par `Réponse Discord : <texte en français, simple, adressé au joueur>` ; le workflow le recopie dans le post du forum d'origine, une fois (`docs/discord-forum.md`, « Répondre au joueur »). Remplace le message à coller à la main. **Le commentaire doit être distinct et COMMENCER par `Réponse Discord :`** (aucune analyse ni phrase avant, sinon le relais l'ignore : cas #769/#770) ; l'analyse interne va dans un autre commentaire. Ne pas oublier le cas « écarté / non reproduit / confirmé par le joueur ».

## Version du moteur (à tenir à la main, pour toute IA)

`ENGINE_VERSION` (`packages/core/src/engine-version.ts`) est un entier, **distinct du numéro de l'appli** `0.1.<n>` (qui monte à chaque fusion et sert aux mises à jour). Il compare deux joueurs au salon (compatibilité), deux replays ou campagnes de bots, et figure dans les notes de release et le rapport de campagne. **L'augmenter de 1 dans la PR** quand le comportement des règles change : carte ou phrase Oracle jouée autrement, correctif de règle, nouvelle famille d'effets, changement du jeu du bot ou de l'ordre des tirages aléatoires. **Ne pas l'augmenter** pour de l'interface, des textes, de la doc, des tests ou de l'outillage. En cas de doute sur un changement du moteur : l'augmenter. Deux PR qui l'augmentent en même temps : garder le plus haut après résolution du conflit.

## Deux Claude sur le dépôt

- **Domaines séparés** : le second Claude prend les decks (prompts « Prompt moteur », effets du moteur) ; le Claude principal (celui du projet) prend l'interface, les bugs et la relecture.
- **File commune = issues GitHub** : avant de commencer, s'assigner l'issue (ou commenter « je prends ») ; ne jamais prendre une issue déjà prise.
- **Validation** : le Claude principal est le « maître » de la validation : seul il valide et fusionne les PR du second Claude (CI verte + relecture). Le second ne fusionne jamais lui-même, et une relecture par un tiers ne vaut pas validation finale.
- **Écarts aux règles** : toute approximation nouvelle (comportement actuel ≠ règle officielle) s'ajoute en une ligne dans sa famille de `docs/connaissances/ecarts.md` (carte ou mécanique, règle, actuel vs attendu, PR d'origine) et se coche dans #231 par un simple lien, en plus de la PR et de `docs/regles.md`. Cocher la case quand l'écart est comblé.
- Une PR d'IA doit dire : ce qui change, les approximations connues par rapport aux règles, les tests ajoutés. Une issue `proposal` ou une idée non demandée ne s'implémente pas sans accord du user.
- Ne pas modifier `.github/workflows/`, les versions, ni les fichiers générés (`precon-oracle.json`, `package-lock.json`) sans nécessité : régénérer par le script prévu.
