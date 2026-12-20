# Scripts de découpage du moteur

Générateurs (Node, `.cjs`) utilisés pour découper les gros fichiers du moteur par déplacement pur (compétence `decoupage-module`). Ce sont des **points de départ à adapter** : les chemins et les noms de fichiers sources ont changé depuis, car les fichiers découpés sont aujourd'hui des façades.

| Dossier | Découpage d'origine |
|---|---|
| `decoupage-lecture/` | `parseSpellEffects` → `lecteurs/` (#465) |
| `decoupage-reducteur/` | `reducer.ts` → `reducer-*.ts` (#466) |
| `decoupage-statics-declencheurs/` | `statics.ts` / `triggers.ts` → `statics-*.ts` / `triggers-*.ts` (#470) |
| `decoupage-types-effets/` | types d'effets → `effects-types-effets-N.ts` |
| `decoupage-choix-cartes/` | choix de cartes |
| `briques/` | briques combinables (#846) : parité de lecture ancienne forme normalisée = nouvelle, sur tout le bulk (`parite.mts`) |

## Autres outils

| Dossier | Rôle |
|---|---|
| `tests-lot/` | `generer.mts` : tests générés d'un lot de cartes (support « full », lecture figée, scénario de fumée joué par les bots) dans `packages/core/test/lots/`, à partir des photos de `moteur-mesure` ; voir son `README.md` |
| `morceaux/` | `classer.mts` : cartes non « full » des grosses familles classées par morceau manquant et par gain (test par substitution des quantités), brique « quantité » chiffrée ; résultat dans `docs/etudes/morceaux-manquants.md` |
