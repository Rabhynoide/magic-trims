# État des lieux du dépôt (2026-12-17)

Lecture seule, sur `main` au commit `1b986f4`. Objectif du user : économiser des tokens et faire le propre après trois semaines de développement. Point de départ : `2026-12-audit.md` (PR 472).

Conversion utilisée : 1 Ko de français ≈ 270 tokens.

## Ce qui est réglé depuis l'audit du 9 décembre

Les issues #463 à #470 sont fermées. `reducer.ts` (387 lignes), `effects.ts` (230), `statics.ts` (24) et `triggers.ts` (37) ne sont plus que des façades. `Table.tsx` fait 270 lignes (découpé dans `screens/table/`) et `menus.ts` 4 lignes. Il ne reste plus d'export mort : un export dont le nom n'apparaît qu'une fois dans tout le dépôt n'existe plus. Le code est donc globalement propre ; le gros du gain est dans les **docs et consignes que chaque fil relit**.

## Constat chiffré

| Source | Taille | Lue quand |
|---|---|---|
| `CLAUDE.md` | 17,7 Ko (≈ 4,8 k tokens) | à chaque fil |
| `docs/connaissances/etat-chantiers.md` | **128 Ko (≈ 35 k tokens)** | « avant de commencer un lot » (CLAUDE.md) |
| `…/preferences-et-workflow.md` | 18 Ko | idem |
| `…/ecarts.md` | 24 Ko | quand on prend une famille d'écarts |
| 15 compétences `.claude/skills/` | 54 Ko au total, `moteur-motif/reference.md` 15 Ko | à la demande |
| `docs/regles/` | 300 Ko, dont 92 Ko de fichiers `deck-*.md` | une section à la fois (correct) |
| `docs/etudes/` | 107 Ko | rarement |
| `CHANGELOG.md` | 151 Ko | jamais (déjà interdit de le lire) |

Le point de loin le plus coûteux : **la section « Reprise » d'`etat-chantiers.md` fait 86 Ko (≈ 23 k tokens)**. C'est un journal d'une ligne géante par lot (jusqu'à 5 Ko par ligne), qui répète ce que disent déjà les PR et `changelog.d/`. Un fil « lot » la lit en entier pour trouver la « file de travail suivante » (8 Ko) qui est juste après. Une ligne est en double (« Renvoyer en main, lot 1 »). Les archives `reprises-anterieures.md` (42 Ko) et `chantiers-familles.md` (22 Ko) existent déjà : la section n'a simplement jamais été archivée depuis le 10/12.

## Lots proposés (par gain décroissant)

| # | Lot | Gain estimé | Risque | Modèle |
|---|---|---|---|---|
| 1 | **Alléger `etat-chantiers.md`** : déplacer les puces de « Reprise » vers `archives/`, garder un tableau court (une ligne par famille : état chiffré, restes, prochaine étape) + la file suivante. Dédoublonner. Changer la règle de CLAUDE.md : une PR ajoute **une ligne** (≤ 300 caractères) et le détail va dans la PR et `changelog.d/`, pas dans le doc. | **≈ 20 k tokens par fil de lot** (128 Ko → ~35 Ko) | Faible (docs seules) ; garder les chiffres « Commander full » à jour | Sonnet |
| 2 | **Alléger `CLAUDE.md`** : 17,7 Ko → ~9 Ko. Déplacer le détail du workflow Git / deux Claude / campagnes / issues Discord / version du moteur dans `docs/connaissances/` ou dans les compétences `steward` et `preparer-pr`, garder les règles fermes (français, règles officielles, pas de carte codée en dur, tests, fusion automatique, campagnes interdites) et un pointeur. | ≈ 2,3 k tokens **sur chaque fil** | Moyen : ne rien perdre des consignes fermes du user (relire phrase par phrase) | Sonnet |
| 3 | **Élaguer `preferences-et-workflow.md` (18 Ko) et `ecarts.md` (24 Ko)** : sortir les décisions d'interface (ambiance, table, raccourcis) vers un fichier lu par la compétence `interface` ; retirer les écarts déjà comblés. | ≈ 3 k tokens par fil concerné | Faible | Sonnet |
| 4 | **`.rgignore` à la racine** : exclure `CHANGELOG.md`, `docs/archives/`, `docs/connaissances/archives/`, `combos.ts` (1 Mo), `*-oracle.json`, `precon-oracle.json`, `precons.json`, `token-images.json`, `package-lock.json`. Les `grep`/`Grep` des fils ne renverront plus ces lignes géantes. À vérifier : que `scripts/regles-cr.mjs` et les tests n'en dépendent pas. | gros « bruit » évité à chaque recherche (une ligne de `combos.ts` ou d'un JSON de cartes peut remonter des milliers de caractères) | Très faible | Sonnet |
| 5 | **Archiver les études terminées** : `docs/etudes/argentum-ecarts.md` (33 Ko, « tous faits »), `inventaire-effets.md` (27 Ko), `argentum-affichage-effets.md` (14 Ko), `docs/regles/effets-repris-d-argentum-engine.md` (23 Ko) vers `docs/archives/`, puis mettre à jour `etudes.md`. | surtout moins de bruit ; ~25 k tokens si un fil les ouvre par erreur | Faible | Sonnet |
| 6 | **Petit ménage du code** : 27 exports utilisés seulement dans leur fichier (retirer `export`, p. ex. `BattlefieldRowCount`, `RoutedDamage`, `ModifyDamageOptions`) ; 5 scripts de brouillon `scripts/_a.mts`, `_p.mts`, `_s.mts`, `_t.mts`, `_probe.mts` (ce dernier lit `/mnt/project-files/…`) à regrouper dans `scripts/outils/` avec une ligne dans `reference.md` ou à supprimer. | faible en tokens, bon pour la propreté | Très faible (typecheck suffit) | Sonnet |
| 7 | **Compétences** : relire `moteur-motif/reference.md` (15 Ko) et les 14 `SKILL.md` pour chemins et chiffres périmés, fusionner `lot-chantier` et `prompt-moteur` si elles se recoupent. Je n'ai pas relu chaque compétence en détail. | ≈ 1 à 2 k tokens par usage | Faible | Sonnet |
| 8 | **Gros fichiers restants** (optionnel) : `effects-types.ts` (2 166 lignes, 203 Ko, lu à chaque nouvel effet) à scinder par famille comme `lecteurs/`, `reducer-choix-cartes.ts` (1 935 lignes, 124 Ko) en un module par famille de choix. Empreinte `scripts/photo-moteur/snap.mts` identique avant et après. | ≈ 10 à 20 k tokens par fil qui doit lire un de ces fichiers | Moyen (conflits avec les fils moteur en cours : à faire quand aucun ne tourne) | Opus pour `reducer-choix-cartes.ts`, Sonnet pour `effects-types.ts` (déplacement pur de types) |
| 9 | **Issue #471** (encore ouverte) : le découpage de `Table.tsx` est fait ; la fermer après vérification des « petits nettoyages » restants. | — | Nul | Sonnet |

## Non traité volontairement

- Poids du dépôt : `.git` 9 Mo, deux musiques MP3 de 2,4 Mo en tout, JSON de précos 2,1 Mo. Rien à gagner côté tokens ; à garder.
- Performance moteur (copie de l'état, couches, lot G fermé) et durée du typecheck : non remesurées dans cet état des lieux.
- `docs/cr/` (1,3 Mo) : volontairement local, lu par section ; à garder.

## Ordre conseillé

Lots 1 et 2 d'abord (c'est là que se trouve presque tout le gain, deux fils Sonnet ou un seul), puis 4, 3 et 5 dans un troisième fil. Le lot 8 seulement si le user veut aller plus loin.
