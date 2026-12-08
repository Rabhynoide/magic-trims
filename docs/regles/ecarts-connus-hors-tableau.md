# Écarts connus hors tableau

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`.

| Écart | Règle | Où | Issue |
|---|---|---|---|
| ~~Numa répartit les marqueurs équitablement~~ : corrigé, chaque cible reçoit un marqueur et le joueur attribue les autres | 601.2d | `distributeKey` | #180 |
| ~~Le Siège vaincu ne passe pas par la capacité déclenchée « défait »~~ : corrigé (capacité inhérente 310.12b, il reste en jeu tant qu'elle est sur la pile, 704.5v) | 310.12b | `siegeDefeated`, `defeatTriggered` | #181 |

