---
name: preparer-pr
description: Préparer, pousser et ouvrir une PR Magic Trims (en français) - vérifications, note de version (changelog.d/), docs/connaissances, docs/regles.md, écarts aux règles (#231), Refs/Closes, description type. À utiliser à la fin de chaque lot, avant tout push.
---

# Préparer et ouvrir une PR

## 1. Avant de pousser

- [ ] Fusion : automatique une fois la CI verte et la mesure sans baisse (voir `steward`).
- [ ] La PR précédente de la branche n'est pas déjà fusionnée (le user fusionne vite) : `gh api repos/Rabhynoide/magic-trims/pulls?head=Rabhynoide:<branche>&state=all`. Si elle l'est : repartir de `origin/main`, nouvelle PR.
- [ ] Branche à jour : `git fetch origin main && git merge --no-edit origin/main` (pas de force-push sur une branche d'autrui).
- [ ] Tests ciblés verts, puis une seule fois `npm run typecheck` et `npm test` (suite complète seulement ici).
- [ ] PR du moteur : **moteur-mesure** passée, 0 baisse, gain chiffré ; tests du lot générés (`scripts/outils/tests-lot/generer.mts`, section « Générer les tests du lot » de moteur-mesure), sans carte en défaut.
- [ ] Pas de modification de `.github/workflows/`, des versions, ni des fichiers générés (`precon-oracle.json`, `package-lock.json`) sans nécessité.

## 2. Docs à mettre à jour dans la même PR

| Fichier | Quand | Quoi |
|---|---|---|
| `changelog.d/<N>.md` | Toujours | Nouveau fichier : 1-2 lignes `- …`, orientées joueur, avec « (PR N) » et le nombre de cartes gérées si le moteur change. **Ne jamais modifier `CHANGELOG.md`** : la CI y rassemble les fragments après la fusion. `N` = numéro prévu **avant** le push (voir ci-dessous) ; format vérifié par `node scripts/changelog/rassembler.mjs --verifier`. |
| `docs/connaissances/etat-chantiers.md` | PR du moteur | Section de la famille : fait, restes chiffrés, nouveau total « Commander full », où reprendre. |
| `docs/connaissances/preferences-et-workflow.md` | Nouvelle préférence / décision du user | Une ligne, sans information personnelle. |
| `docs/regles/<section>.md` | Section du moteur touchée (l'index `docs/regles.md` seulement si une section est ajoutée) | Mettre la ligne à jour (statut R/P/A, où, écart). |
| Issue #231 | Nouvelle approximation des règles | Une ligne : carte ou mécanique, règle, actuel vs attendu, PR d'origine. Cocher si un écart est comblé. |

## 3. Commit et PR

- **Numéro de PR prévu** : les issues et PR partagent la même numérotation, donc le prochain numéro est le plus grand + 1 :
  `gh api 'repos/Rabhynoide/magic-trims/issues?state=all&sort=created&direction=desc&per_page=1' --jq '.[0].number + 1'`
  S'en servir pour le nom du fragment (`changelog.d/<N>.md`) et le « (PR N) » de la note avant le commit. Si la PR obtient un autre numéro (un autre fil a ouvert une issue ou une PR entre-temps), renommer le fragment et corriger la note dans le prochain commit du lot, sans pousser un commit pour ça seul (le nom n'a pas besoin d'être exact pour éviter les conflits, seulement unique).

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
- `packages/core/test/lots/<lot>.json` (généré) : N cartes, support « full », lecture figée, fumée
- `packages/core/test/<fichier>.test.ts` : … (comportements précis écrits à la main)

Refs #N   (ou Closes #N si plus aucune carte des préconstruits n'est concernée)
```

## 4. Après l'ouverture

S'abonner à l'activité de la PR ; la suite (CI, conflits, relectures, fusion) suit la compétence **steward**.

## 5. Avant de clore le fil

`docs/connaissances/` à jour : état chiffré, restes, prochaine étape proposée. Rien de ce qui est déjà dans le dépôt n'est répété.
