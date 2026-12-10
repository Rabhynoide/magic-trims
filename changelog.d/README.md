# Notes de version en attente

Chaque PR écrit sa note ici, dans **son propre fichier**, au lieu de modifier `CHANGELOG.md` : plusieurs fils peuvent travailler en parallèle sans conflit sur le haut du journal.

- **Nom** : `changelog.d/<numéro de PR>.md` (numéro prévu avant le push, voir la compétence `preparer-pr`). Sans numéro sûr, un nom unique tiré de la branche convient (`changelog.d/traductions-serveur.md`).
- **Contenu** : une ou deux lignes de liste, en français, orientées joueur, exactement comme elles apparaîtront dans `CHANGELOG.md` :

  ```markdown
  - **Correctif : …** : ce que le joueur voit changer. Moteur 25 (PR 543).
  ```

  Pas de titre, pas de section : seulement des éléments `- …`.
- **Après la fusion sur `main`**, la CI (job « journal » de `.github/workflows/build.yml`) lance `node scripts/changelog/rassembler.mjs` : les notes passent en tête de « Non publié » dans `CHANGELOG.md` (numéros de PR les plus hauts d'abord), les fragments sont supprimés et le tout est commité sur `main`.
- Vérifier le format en local : `node scripts/changelog/rassembler.mjs --verifier` (la CI des PR le fait aussi) ; voir les notes en attente : `--afficher`.
