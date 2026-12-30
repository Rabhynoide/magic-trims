# Outils du moteur

Les générateurs des découpages de fichiers (compétence `decoupage-module`) ont été retirés le 2026-12-30 (usage unique) ; ils restent dans l'historique git.

| Dossier | Rôle |
|---|---|
| `tests-lot/` | `generer.mts` : tests générés d'un lot de cartes (support « full », lecture figée, scénario de fumée joué par les bots) dans `packages/core/test/lots/`, à partir des photos de `moteur-mesure` ; voir son `README.md` |
| `morceaux/` | `classer.mts` : cartes non « full » des grosses familles classées par morceau manquant et par gain (test par substitution des quantités), brique « quantité » chiffrée ; résultat dans `docs/etudes/morceaux-manquants.md` |
| `briques/` | briques combinables (#846) : parité de lecture ancienne forme normalisée = nouvelle, sur tout le bulk (`parite.mts`) |
