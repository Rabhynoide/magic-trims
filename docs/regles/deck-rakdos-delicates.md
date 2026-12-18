# Deck Rakdos, the Showstopper : cartes délicates

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Cartes délicates (fil Opus) ; les cartes simples du deck sont dans un autre fil. Tests `packages/core/test/rakdos-delicates.test.ts` (Oracle exact, `rakdos-delicates-oracle.json`).

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 705 pile ou face, 614.1a « If you would flip a coin, instead flip two coins and ignore one » (Krark's Thumb) ; 705.2 « Whenever you win / lose a coin flip » | R | `pile-ou-face.ts` (`flipCoin`, `extraCoinsFor`) : tout tirage passe par là ; chaque Pouce double les pièces (deux Pouces : quatre pièces), le joueur garde la pièce de son choix quand elles diffèrent (`askReplacementChoice`, « gagnée » par défaut pour les bots) ; événement `coinFlip` (pas pour un tirage pile / face sans gagnant, 705.2) ; statique `extraCoin` | | |
