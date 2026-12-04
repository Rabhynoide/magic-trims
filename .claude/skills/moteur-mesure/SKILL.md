---
name: moteur-mesure
description: Mesurer une modification du moteur (lecture Oracle, déclencheurs, activées, statiques) sur tout le bulk Oracle de Scryfall - zéro régression exigée et gain chiffré (cartes Commander « full » avant → après). Obligatoire avant d'ouvrir ou de fusionner une PR du moteur.
---

# Mesurer avant toute PR du moteur

Un test de deck ne voit qu'une centaine de cartes : un motif trop général en vole des milliers. Exigence du user : **0 baisse** sur tout le bulk et gain chiffré dans la PR.

## Une commande

```bash
node scripts/photo-moteur/mesure.mjs
```

- « Avant » = `origin/main` (ou la référence passée en argument : `node scripts/photo-moteur/mesure.mjs HEAD~1`), extrait dans un worktree temporaire : **pas de `git stash`**, la copie de travail n'est pas touchée.
- « Après » = la copie de travail, modifications non commitées comprises.
- Photos dans `$MESURE_DIR` (défaut : `<tmp>/photo-moteur/avant.json`, `apres.json`), réutilisables avec `cmp.mjs`.
- Code de sortie 1 en cas de baisse ou de carte en erreur.
- Le bulk Oracle est pris en cache (`$ORACLE_DIR`, sinon `/mnt/project-files/donnees/` s'il est monté, sinon `/tmp/oracle-cache/`), téléchargé seulement s'il manque ; `ORACLE_REFRESH=1` après une nouvelle extension. Compter quelques minutes : lancer en arrière-plan et continuer.

## Lire le résultat

`commander full A -> B | baisses … hausses … moins de phrases … plus de phrases … lecture changée (même niveau) …`

| Ligne | Que faire |
|---|---|
| `BAISSES` | Doit être vide. Sinon corriger le motif ou son rang, remesurer. |
| `ERR` | Compte comme régression (exception à la lecture). |
| `PLUS` | Phrases non lues en plus : un motif a cassé une lecture partielle. À corriger. |
| `CHANGÉES` | Même niveau mais lecture différente : signe d'un motif qui vole. Vérifier 3 à 5 cartes (`cardSupport`, `parseSpellEffects`) ; garder seulement si voulu et le dire dans la PR. |
| `HAUSSES` | Le gain. Chiffre B − A à reporter. |

Pour regarder une carte précise : `jq '."Nom de la carte"' <tmp>/photo-moteur/apres.json`.

## À reporter

- Description de la PR : « Commander full A → B (+N), 0 baisse », plus les lectures changées acceptées.
- `CHANGELOG.md` (nombre de cartes gérées) et `docs/connaissances/etat-chantiers.md` (nouveau total, restes chiffrés) : voir **preparer-pr**.

Méthode manuelle (si besoin) : `npx tsx scripts/photo-moteur/snap.mts avant.json` sur l'état avant (`ROOT=<autre copie>` pour photographier une autre copie), même chose après, puis `node scripts/photo-moteur/cmp.mjs avant.json apres.json`.
