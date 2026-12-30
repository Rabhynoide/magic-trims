---
name: analyse-partie
description: Analyser une partie réellement jouée - journal exporté (`journal-partie-*.json`), extrait du journal collé ou récit du user - pour trouver les écarts aux règles officielles, les défauts du journal et de l'interface, puis les corriger en une PR. À utiliser quand le user partage un journal de partie ou raconte un comportement bizarre en jeu.
---

# Analyser une partie réelle

Précédent : PR 335 (journal du 2026-12-02, Zedruu / Captain America / T'Challa, 36 tours), résumé dans `docs/connaissances/etat-chantiers.md`.

## 1. Lire le journal sans le charger en entier

Un journal exporté (bouton dans `historique/Historique.tsx`) suit le type `GameLogFile` (`packages/core/src/history.ts`) : `players` (decks), `summary`, `config`, `seed`, `actions` (`{ t, version, actorId, action, turn… }` ; un refus a la même `version` que l'action suivante), `log` (`{ seq, actorId, message }`, en français, déjà expurgé), `timeline` (photo de la table à chaque tour), `oracle`, `finalState`, et `truncated` si le journal a été allégé. Il peut être gros : l'interroger avec `jq`, jamais l'ouvrir en entier.

```bash
jq '{actions: (.actions|length), log: (.log|length), truncated}' journal.json
jq -r '.log[] | "\(.seq) \(.message)"' journal.json | grep -n -i "<mot>"
jq -c '.actions[] | select(.turn == 12)' journal.json | head -40
```

Avec `seed`, les decks et `actions`, la partie peut se rejouer : utile pour retrouver l'état exact avant une action douteuse.

## 2. Trier ce qu'on trouve

| Catégorie | Signe | Où |
|---|---|---|
| Règle officielle | Comportement ≠ CR (lire la section dans `docs/cr/`, puis la ligne du fichier de section de `docs/regles/`) | moteur, compétence **moteur-motif** si une lecture est en cause |
| Carte mal lue | Effet absent, partiel ou différent du texte Oracle (`oracle` du journal) | `cardSupport` / `abilityReport` sur la carte |
| Journal | Ligne fausse, mal ordonnée, en anglais, « 0 carte » | `log(...)` dans `spell-exec/` ou `reducer-*.ts` ; tests `journal-partie.test.ts`, `journal-affichage.test.ts` |
| Interface | Action proposée mais illégale, info manquante, main révélée | compétence **interface** |
| Refus légitime | Action refusée à raison (timing, coût) mais message obscur | message d'erreur du moteur, en français |

Ne pas « corriger » un choix du joueur en automatisme ; ne jamais passer la priorité ni révéler une main.

## 3. Vérifier l'état par un test minimal avant de conclure

Le journal ne montre pas tout : `timeline[].players[].battlefield` ne donne que des **nombres** de cartes, `finalState` seulement l'état final, et une ligne du journal peut mentir (« perd 1 marqueur » écrit sans marqueur à retirer, partie du 2026-12-09). Dès qu'un constat dépend d'un état invisible (marqueurs, types, face cachée, mal d'invocation, contrôleur), le vérifier **avant** d'en parler au user : un test jetable dans `packages/core/test/` qui monte la situation (`put`, `inHand`, `resolveAll` d’`argentum-helpers.ts`, action `chooseReplacement` pour les choix ; `library()` de `zimone.test.ts` pour fixer le dessus de la bibliothèque) et affiche l'état (`console.log`, lancer avec `--silent=false`). Exemple : Arixmethes manifesté par Zimone portait `slumber: 5` face cachée, ce qui a donné la cause (`card.faceDown` posé trop tard dans `moveCardTo`). Supprimer le test jetable ensuite ; il devient le test de la correction (étape 4). Installer les dépendances d'abord si besoin (`npm ci --ignore-scripts`).

## 4. Reproduire avant de corriger

Pour chaque écart, un test dans `packages/core/test/` qui rejoue la situation minimale avec les cartes **exactes** (`real()` de `journal-partie.test.ts` lit `precon-oracle.json` ; sinon le champ `oracle` du journal). Le test échoue d'abord, puis passe (le vérifier en remisant les sources : `git stash push -- packages/core/src`).

## 5. Livrer

- Une seule PR pour la partie analysée (compétence **preparer-pr**) ; **moteur-mesure** si une lecture Oracle change.
- Description : tableau « constat dans la partie → règle → correction → test », et ce qui est conforme (dire aussi ce qui a été vérifié sans écart).
- Interface : « non vérifié à l'écran » (seul le user lance l'appli).
- Écarts non corrigés : issue (`bug`, `area: …`) ou ligne dans #231 si c'est une approximation des règles.
- Résumé de l'analyse (une puce) dans `docs/connaissances/etat-chantiers.md`.
