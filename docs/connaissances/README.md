# Connaissances du projet (index)

Mémoire partagée entre les Claude qui travaillent sur Magic Trims, consignée dans le dépôt pour ne dépendre d'aucune mémoire externe. **Ce qui est déjà dans `CLAUDE.md`, `docs/regles.md` (index de `docs/regles/`) ou `CHANGELOG.md` n'est pas répété ici.**

| Fichier | Contenu |
|---|---|
| [`etat-chantiers.md`](etat-chantiers.md) | État chiffré du moteur et des chantiers par famille d'effets : fait, restes chiffrés, où reprendre |
| [`ecarts.md`](ecarts.md) | Écarts aux règles ouverts, par famille (gravité, coût, priorité) : prendre une famille entière |
| [`preferences-et-workflow.md`](preferences-et-workflow.md) | Préférences du user, file de travail, façon de fusionner, économie de tokens |
| [`suivi-ajout-deck.md`](suivi-ajout-deck.md) | Une ligne par deck ajouté : modèle, taille du fil, durée, cartes gagnées |
| [`tests-interface.md`](tests-interface.md) | Tests d'interface Playwright + Electron : lancer, scénarios, `data-testid`, CI |
| [`etudes.md`](etudes.md) | Index des études (Forge, XMage, argentum…) : où elles sont, ce qu'il faut en retenir |
| [`../etudes/`](../etudes/) | Les rapports complets (`moteurs-ouverts.md`, `bots.md` ; études terminées dans `../archives/` : `inventaire-effets.md`, `argentum-ecarts.md`, `argentum-affichage-effets.md`) |

## Règle de mise à jour (obligatoire)

**Toute PR qui change l'état met à jour ces docs dans la même PR** :
- une PR du moteur (famille d'effets, motif, brique) : mettre à jour la section de la famille dans `etat-chantiers.md` (fait, restes chiffrés, nouveau total « Commander full ») ;
- une nouvelle préférence ou règle de travail donnée par le user : `preferences-et-workflow.md` ;
- une nouvelle étude : l'ajouter à `etudes.md` et déposer le rapport dans `docs/etudes/`.

**Une seule section « Reprise » courte en tête de `etat-chantiers.md`** : à chaque nouvelle reprise, déplacer l'ancienne en bas de `archives/reprises-anterieures.md` (les chantiers terminés par famille vont dans `archives/chantiers-familles.md`). Ne lire les archives que pour reprendre une famille précise.

Pas d'informations personnelles dans ces fichiers (pas d'email, pas de coordonnées). Garder chaque section courte : des faits, la raison, où reprendre. Les chiffres sont ceux de la dernière PR fusionnée.
