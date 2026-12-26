# Tests générés des lots de cartes

`generer.mts` écrit les tests d'un lot de cartes au lieu de les écrire à la main : un fichier de données
`packages/core/test/lots/<lot>.json` (cartes avec leur Oracle exact du bulk Scryfall, lecture du moteur, faits du scénario)
et un fichier de test de trois lignes `packages/core/test/lots/<lot>.test.ts`, qui appelle `testerLot` (`test/lots/lot.ts`).

## Ce qui est testé pour chaque carte

| Test | Vérifie | Si ça casse |
|---|---|---|
| est gérée | `cardSupport` = « full », aucune phrase inconnue | régression : corriger le motif |
| lecture inchangée | la lecture du moteur (effets du sort ou capacités du permanent, par face) = celle du JSON | voulu ? `--maj <lot>` et relire le diff du JSON ; sinon un motif a volé la phrase |
| fumée | `test/lots/scenario.ts` : partie à 3, la carte dans la main d'Alice en phase principale avec du mana de chaque couleur et des cibles chez chacun (2 créatures, un artefact, un enchantement, 5 cartes au cimetière : créatures noire et verte, éphémère, rituel, terrain) ; premier lancer légal du moteur, pile résolue par les bots, première capacité activée légale, puis un tour de table du bot de test des benchmarks. Aucune exception, aucune incohérence (`checkInvariants`), aucun effet de la carte laissé « à la main », faits `lancee` / `activee` identiques au JSON | une exception ou une incohérence est un bug du moteur ; un fait changé (la carte ne se lance plus) aussi, sauf changement voulu (`--maj`) |

Le scénario est déterministe (graine fixe) et dure environ 0,4 s par carte ; chaque lot est un fichier de test, que vitest répartit entre ses workers.

## Usage

À la fin d'un lot du moteur, **après la mesure** (compétence `moteur-mesure`, qui laisse les photos `avant.json` / `apres.json`) :

```bash
npx tsx scripts/outils/tests-lot/generer.mts --lot lancer-gratuit-1 --titre "Lancer gratuitement, lot 1 (#N)"
```

Les cartes sont les hausses vers « full » des cartes Commander entre les deux photos (`$MESURE_DIR`, sinon `<tmp>/photo-moteur/`).

| Option | Effet |
|---|---|
| `--cartes "A\|B"` | cartes nommées au lieu des photos (une carte pas « full » est écartée, avec ses phrases inconnues) |
| `--photos avant.json apres.json` | autres photos |
| `--precons` | seulement les cartes des préconstruits de l'appli |
| `--max N` | plafond (80 par défaut, préconstruits d'abord) |
| `--ajouter` | ajoute au lot existant au lieu de le remplacer |
| `--oracle <fichier>` | bulk Oracle (sinon le cache de `scripts/photo-moteur/oracle-cache.mts`) |
| `--maj [lot…]` | régénère lecture et fumée des lots existants (tous sans argument), données des cartes gardées ; affiche les cartes changées |

Code de sortie 1 si une carte est en défaut dans le scénario : le test du lot échouera tant que le moteur n'est pas corrigé
(ou que la carte, hors sujet, n'est pas retirée du JSON).

## Ce qui reste écrit à la main

Les tests générés ne vérifient pas que l'effet est **juste** (la bonne quantité, le bon joueur, la règle officielle) :
seulement que la carte est lue, que sa lecture ne bouge plus et qu'elle se joue sans casser la partie. Un test écrit à la main
reste attendu pour une règle délicate (remplacement, prévention, couches, copie, timing) ou un comportement précis à garantir,
avec l'Oracle exact (compétence `moteur-motif`).
