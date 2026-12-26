# Connaissances du projet (index)

Mémoire partagée entre les Claude qui travaillent sur Magic Trims, consignée dans le dépôt pour ne dépendre d'aucune mémoire externe. **Ce qui est déjà dans `CLAUDE.md`, `docs/regles.md` (index de `docs/regles/`) ou `CHANGELOG.md` n'est pas répété ici.**

| Fichier | Contenu |
|---|---|
| [`etat-chantiers.md`](etat-chantiers.md) | État chiffré du moteur et des chantiers par famille d'effets : fait, restes chiffrés, où reprendre |
| [`ecarts.md`](ecarts.md) | Écarts aux règles ouverts, par famille (gravité, coût, priorité) : prendre une famille entière |
| [`preferences-et-workflow.md`](preferences-et-workflow.md) | Préférences du user, choix du modèle, façon de fusionner, économie de tokens |
| [`suivi-ajout-deck.md`](suivi-ajout-deck.md) | Une ligne par deck ajouté : modèle, taille du fil, durée, cartes gagnées |
| [`tests-interface.md`](tests-interface.md) | Tests d'interface Playwright + Electron : lancer, scénarios, `data-testid`, CI |
| [`consignes-detaillees.md`](consignes-detaillees.md) | Détail déplacé de `CLAUDE.md` : rôles des compétences, Discord, version du moteur, deux Claude |
| [`mode-progression.md`](mode-progression.md) | Mode « Progression » (campagne de collection, boosters, pièces) : décisions du user, étapes faites et à faire |
| [`etudes.md`](etudes.md) | Index des études (Forge, XMage, argentum…) : où elles sont, ce qu'il faut en retenir |
| [`../etudes/`](../etudes/) | Les rapports complets (`moteurs-ouverts.md`, `bots.md` ; études terminées dans `../archives/` : `inventaire-effets.md`, `argentum-ecarts.md`, `argentum-affichage-effets.md`) |

## Règle de mise à jour (obligatoire)

**Toute PR qui change l'état met à jour ces docs dans la même PR** :
- une PR du moteur (famille d'effets, motif, brique) : mettre à jour la section de la famille dans `etat-chantiers.md` (fait, restes chiffrés, nouveau total « Commander full ») ;
- une nouvelle préférence ou règle de travail donnée par le user : `preferences-et-workflow.md` ;
- une nouvelle étude : l'ajouter à `etudes.md` et déposer le rapport dans `docs/etudes/`.

**`etat-chantiers.md` = totaux, tableau « Derniers lots » (une ligne ≤ 300 caractères par PR), file de travail suivante.** Le détail va dans la PR et `changelog.d/`. Au-delà d'une douzaine de lignes, déplacer les plus anciennes dans `archives/reprises-2026-12-08-a-19.md` (bots et vitesse : `archives/bots-et-vitesse.md` ; familles terminées : `archives/chantiers-familles.md`). Ne lire les archives que pour reprendre une famille précise.

Pas d'informations personnelles dans ces fichiers (pas d'email, pas de coordonnées). Garder chaque section courte : des faits, la raison, où reprendre. Les chiffres sont ceux de la dernière PR fusionnée.
