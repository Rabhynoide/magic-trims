---
name: preparer-pr
description: Préparer, pousser et ouvrir une PR Magic Trims (en français) - vérifications, CHANGELOG, docs/connaissances, docs/regles.md, écarts aux règles (#231), Refs/Closes, description type, puis fusion si autorisée. À utiliser à la fin de chaque lot, avant tout push.
---

# Préparer et ouvrir une PR

## 1. Avant de pousser

- [ ] La PR précédente de la branche n'est pas déjà fusionnée (le user fusionne vite) : `gh api repos/Rabhynoide/magic-trims/pulls?head=Rabhynoide:<branche>&state=all`. Si elle l'est : repartir de `origin/main`, nouvelle PR.
- [ ] Branche à jour : `git fetch origin main && git merge --no-edit origin/main` (pas de force-push sur une branche d'autrui).
- [ ] Tests ciblés verts, puis une seule fois `npm run typecheck` et `npm test` (suite complète seulement ici).
- [ ] PR du moteur : **moteur-mesure** passée, 0 baisse, gain chiffré.
- [ ] Pas de modification de `.github/workflows/`, des versions, ni des fichiers générés (`precon-oracle.json`, `package-lock.json`) sans nécessité.

## 2. Docs à mettre à jour dans la même PR

| Fichier | Quand | Quoi |
|---|---|---|
| `CHANGELOG.md` | Toujours | 1-2 lignes sous « Non publié », orientées joueur, avec « (PR N) » et le nombre de cartes gérées si le moteur change. Numéro inconnu avant l'ouverture : l'ajouter dans un commit juste après (« Journal des versions : numéro de PR (N) »). |
| `docs/connaissances/etat-chantiers.md` | PR du moteur | Section de la famille : fait, restes chiffrés, nouveau total « Commander full », où reprendre. |
| `docs/connaissances/preferences-et-workflow.md` | Nouvelle préférence / décision du user | Une ligne, sans information personnelle. |
| `docs/regles.md` | Section du moteur touchée | Mettre la ligne à jour (statut R/P/A, où, écart). |
| Issue #231 | Nouvelle approximation des règles | Une ligne : carte ou mécanique, règle, actuel vs attendu, PR d'origine. Cocher si un écart est comblé. |

## 3. Commit et PR

- Messages de commit, titre et description **en français**. Le titre dit ce qui change (« Prévention, lot 3 : blessures qui ne peuvent pas être prévenues (615.12) »).
- PR en **brouillon** (draft), puis s'abonner à son activité.
- Description :

```markdown
## Ce qui change
…

## Mesure (moteur)
Commander full A → B (+N), 0 baisse. Lectures changées acceptées : …

## Approximations connues par rapport aux règles
… (ou « aucune »)

## Tests
- `packages/core/test/<fichier>.test.ts` : …

Refs #N   (ou Closes #N si plus aucune carte des préconstruits n'est concernée)
```

## 4. Fusion

- Fils du projet pilotés par le user : fusion de sa propre PR permise une fois la CI verte (rebase sur `main`, mesure refaite si `main` a bougé côté moteur).
- Contributeurs externes et second Claude : **jamais** de fusion eux-mêmes ; le Claude principal relit (compétence **relire-pr**) et fusionne.

## 5. Avant de clore le fil

`docs/connaissances/` à jour : état chiffré, restes, prochaine étape proposée. Rien de ce qui est déjà dans le dépôt n'est répété.
