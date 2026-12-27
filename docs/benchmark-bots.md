# Benchmark de recherche de bugs (bots contre bots)

> **Nom** : ces parties bot contre bot de test s'appelaient « campagne de bugs » ; le nom « Campagne » est réservé au futur mode de progression du jeu. Les anciens dossiers de résultats (`campagne.json`, `campagne.jsonl`) et l'ancien fichier `miroir-campagne.json` de l'appli restent lus par les scripts.

But : faire jouer **chaque deck des dizaines de fois** contre des adversaires variés, sans interface, pour repérer ce qui plante, gèle, bloque, ne finit jamais ou rend l'état de la partie impossible. À faire **avant** d'entraîner un bot : un bot entraîné sur un moteur qui bugue apprendrait les bugs.

Elle tourne mieux sur le PC du user : une partie par cœur en parallèle (≈ 75 parties par minute sur une machine de 4 cœurs en bots simples ; plus de cœurs, plus vite), et elle peut tourner toute une nuit.

> **Règle pour les Claude (décision du user, 2026-12-08)** : Un Claude ne lance JAMAIS de benchmark complet (décision du user, 2026-12-08 : il est ≈ 4x plus rapide sur son PC). Il ne fait que des tests ciblés (rejouer les graines des issues avec `--refaire`, quelques parties sur les decks touchés) et écrit dans sa PR et son message final la commande de benchmark que le user relancera sur son PC après la fusion. Exemple de ligne à écrire : « À relancer sur le PC après fusion : `npx tsx scripts/bots/benchmark.mts --sortie E:/benchmark --parties 40` ».

## Ce qui est détecté

| Famille | Ce que ça veut dire | Gravité |
|---|---|---|
| Plantage | Exception dans le moteur (pile d'appels conservée) | 1 |
| Gel | Une partie ne répond plus pendant 60 s (boucle sans fin) | 1 |
| État impossible | Invariants de `packages/core/src/invariants.ts` : carte dans deux zones, carte fantôme ou hors de toute zone, marqueur ou poison négatif, vie non finie, attachement orphelin, **cartes du deck perdues ou créées** | 2 |
| Blocage | Personne ne peut agir et la partie n'est pas finie | 2 |
| Partie sans fin | 100 tours (tous joueurs confondus, soit 25 chacun à quatre) ou 20 000 actions sans vainqueur | 3 |
| Action refusée | Le bot a tenté un coup que le moteur refuse (souvent un défaut du bot, parfois du moteur) | 4 |
| Effet laissé à la main | Le journal dit « à appliquer à la main » : effet non géré rencontré en vrai | 5 |

Le rapport sort aussi les **cartes jamais jouées** malgré au moins 10 apparitions (le bot ne sait pas la jouer ou le moteur la refuse).

## Procédure pas à pas (PowerShell, Windows)

Pas d'espaces dans les chemins, et les listes séparées par des virgules entre guillemets (PowerShell transforme sinon `a,b` en deux arguments). `npm run` abîme les arguments : on appelle donc `npx tsx` directement.

1. **Mettre le dépôt à jour** (dans `E:\Github\magic-trims`) :
   ```powershell
   cd E:\Github\magic-trims
   git pull
   npm install
   ```
2. **Essai court** (≈ 1 minute : 4 decks, 1 partie chacun) pour vérifier que tout marche et que le bulk Scryfall se télécharge (une fois, ≈ 160 Mo, mis en cache dans `C:\tmp\oracle-cache`) :
   ```powershell
   npx tsx scripts/bots/benchmark.mts --sortie E:/benchmark-essai --parties 1 --decks "Federation,Klingon,Borg,Landing"
   ```
3. **Le benchmark** : chaque deck à 100 % auto × 40 parties. Au 2026-12-08 il n'y en a que **11 sur 179 préconstruits** (lancer `--lister` d'abord pour la liste à jour et les motifs d'écart) : ≈ 440 parties, soit une dizaine de minutes sur 4 cœurs (≈ 70 parties par minute) :
   ```powershell
   npx tsx scripts/bots/benchmark.mts --sortie E:/benchmark --parties 40
   ```
   Pour la nuit : `--parties 300`. Pour s'arrêter proprement après un temps donné : `--duree-max 120` (minutes).
   - **Interrompre** : `Ctrl+C` (les parties en cours se terminent, le rapport est écrit).
   - **Reprendre** : relancer **exactement la même commande** (même dossier `--sortie`) : les parties déjà jouées sont sautées. On peut aussi ajouter des parties en relançant avec un `--parties` plus grand.
   - **Seuls les decks à 100 % auto sont testés** (règle du projet : on ne joue que des decks que le moteur gère entièrement). Les autres, préconstruits ou listes `.txt`, sont écartés ; `--lister` donne pour chacun le pourcentage et les cartes en cause. Le nombre de decks du benchmark est donc inférieur à 179 et grandira avec le moteur.
   - **Choisir les decks** : `--decks "Borg,Rohan,Sheoldred"` ne garde que les préconstruits dont le nom **ou le commandant** contient l'un de ces mots (sans tenir compte des accents ni de la casse) ; `--exclure "Klingon"` retire ceux qui correspondent ; `--lister` affiche les decks retenus sans rien jouer (à lancer d'abord pour vérifier la sélection). Il faut au moins `--joueurs` decks (4 par défaut). Exemple : `npx tsx scripts/bots/benchmark.mts --sortie E:/benchmark-elfes --parties 20 --decks "Elven,Rohan,Elf,Wakanda" --lister`, puis la même commande sans `--lister`. Un dossier `--sortie` correspond à une sélection : changer de decks demande un autre dossier.
   - **Sources de decks** : sans option, le benchmark prend **tous les decks à 100 % auto** des trois sources : préconstruits, **decks importés dans l'appli** et **decks partagés du groupe** (onglet Communauté). `--sources precons,importes,communaute` restreint la liste (ex. `--sources "importes,communaute"`) ; `--lister` indique la source de chaque deck (`[préconstruit]`, `[importé]`, `[communauté]`). Les decks de la communauté s'affichent sous la forme « Nom (joueur) » ; un deck dont la liste de cartes est identique à un autre déjà retenu (importé puis partagé, copie d'un préconstruit) n'est joué qu'une fois ; un deck de moins de 100 cartes est écarté.
   - **Comment le script lit tes decks importés et le groupe** : l'appli (version qui contient cette fonction : `git pull`, puis la mise à jour de l'appli) écrit à chaque modification, dans son dossier de données, un fichier `miroir-benchmark.json` (`%APPDATA%\Magic Trims\` pour l'appli installée) avec tes decks importés et ta connexion au groupe (adresse du serveur et jeton de ton appareil : **ne partage pas ce fichier**). Lance l'appli une fois pour qu'il existe. Le script le cherche tout seul ; `--miroir CHEMIN` en désigne un autre. Aucun secret ne passe en argument de commande. À la place du fichier, on peut définir les variables d'environnement `MAGIC_TRIMS_CENTRAL_URL` et `MAGIC_TRIMS_CENTRAL_TOKEN`. Si le fichier est absent ou le serveur central injoignable, le script le signale et continue avec les autres sources.
   - Decks en plus : `--listes E:/mes-listes` ajoute chaque fichier `.txt` (liste Moxfield / Archidekt) du dossier ; `--decks "Sheoldred,Zedruu"` ne joue que les decks dont le nom ou le commandant contient ces mots. `--adversaires N` (avec `--decks`) complète la sélection avec N autres decks à 100 % auto, répartis dans la liste triée par nom : pratique pour tester un seul deck (`--decks "Mon commandant" --adversaires 3`).
   - Les listes `.txt` sont filtrées comme les préconstruits (100 % auto seulement). Les decks de test du dépôt (`packages/core/test/*-oracle.json`) ne sont pas jouables tels quels (pas de terrains de base ni de quantités) : les passer en listes `.txt` via l'appli, ou s'en passer.
4. **Lire le rapport** : `E:\benchmark\rapport.md` (résumé par famille, cartes jamais jouées, tableau des decks). Pour trier : ouvrir `problemes.csv` (Excel, séparateur `;`, colonne « gravité »), `decks.csv`, `cartes.csv`.
   **Taux de victoire de la liste des decks** : à la fin d'un benchmark complet à 4 joueurs, le script met à jour `packages/core/src/deck/mesure-benchmark.ts` (taux affiché à côté de la tranche dans la liste des decks ; les decks joués remplacent leur ancienne mesure, les autres la gardent ; `--sans-taux` pour ne pas y toucher). Ce fichier est embarqué dans l'appli : c'est Claude qui le commite à la réception du zip (`npx tsx scripts/bots/taux-victoire.mts <dossier>`), pas besoin de le faire toi-même.
5. **Renvoyer les résultats** : zipper le dossier `E:\benchmark` entier (rapport.md, les trois CSV, `benchmark.jsonl`, `replays\`) et le donner à Claude. Les replays pèsent quelques centaines de Ko chacun ; si le dossier dépasse 50 Mo, zipper sans `replays\` (les cas se rejouent avec `--refaire`).
6. **Revoir un cas** (mêmes graine et decks : la partie se rejoue à l'identique, avec la même version du moteur) :
   ```powershell
   npx tsx scripts/bots/benchmark.mts --sortie E:/benchmark --parties 40 --refaire "Blame Game#3" --lignes 40
   ```
   Affiche la cause (pile d'appels pour un plantage) et la fin du journal. Les parties fautives ont aussi un replay dans `replays\`, rejouable avec `npx tsx scripts/bots/parties.mts --rejouer E:/benchmark/replays/<fichier>.jsonl.gz`. Un **gel** n'a pas d'actions enregistrées : son fichier garde les decks, la graine et les réglages, et `--rejouer` le rejoue depuis la graine (utile quand un deck vient de l'appli ou du groupe et manque chez nous). Une partie **lente** mais finie (60 s ou plus, `--seuil-lente`) est listée dans le rapport (« Parties lentes ») avec son replay (20 au plus).
7. **Régénérer le rapport sans rejouer** (après avoir fusionné plusieurs dossiers ou changé le rapport) : `npx tsx scripts/bots/benchmark.mts --sortie E:/benchmark --rapport-seul`.

Réglages utiles : `--ia test` (**défaut** : le bot simple qui lance aussi, au hasard, des éphémères, rituels et capacités activées avec des cibles légales, et répond souvent aux sorts adverses (contresorts, redirections) ; `packages/core/src/ia/bot-test.ts` ; parties ≈ 1,7× plus lentes, nécessaire pour exercer Swords to Plowshares, Harmonize, Blasphemous Act… que `--ia simple` ne lance jamais ; `--ia simple` = benchmark rapide, sans ces cartes), `--joueurs 2` (duels), `--ia evalue` ou `--ia recherche --temps-ia 300` (bots plus forts : parties plus lentes, à réserver à un second passage), `--max-tours`, `--max-actions`, `--delai` (secondes de silence avant « gel »), `--duree-partie` (300 s : durée maximale d'une partie, même qui progresse, avant « gel »), `--fils` (nombre de parties en parallèle, un par cœur par défaut), `--graine`.

Chaque deck est joué `--parties` fois, à une place différente (la place tourne), contre `joueurs - 1` decks tirés au hasard (graine fixée : le plan est reproductible). Chaque partie enregistre une ligne dans `benchmark.jsonl` ; un dossier = un benchmark (changer les decks, les joueurs ou les bots demande un autre dossier).

## Du rapport aux issues GitHub

Méthode (à suivre par Claude à la réception du zip) :

1. Lire `problemes.csv` par gravité croissante. **Une issue par famille de bug**, pas par partie : une même signature touche souvent plusieurs decks (colonnes « parties touchées » et « decks distincts » : plus c'est large, plus la cause est générale).
2. Pour chaque signature grave (gravité 1 à 3), rejouer le cas d'exemple (`--refaire`), repérer la carte ou la règle en cause dans la fin du journal, puis regrouper les signatures qui ont la même cause. Les actions refusées (4) se classent d'abord : **défaut du bot** (il tente un coup illégal : issue `area: engine`, libellé « bot : … ») ou **défaut du moteur** (il refuse un coup légal ou n'en propose pas).
3. Chaque issue : titre en français « <famille> : <cause en une phrase> », labels `bug` + `area: engine`, corps = signature exacte, nombre de parties et de decks touchés, clé d'un cas (`deck#n`) avec la graine, ligne du journal utile, version du moteur (en tête de `rapport.md`, aussi dans `benchmark.json`) : un bug n'existe que pour une version du moteur, et un correctif la fait monter. Le replay reste hors dépôt (trop gros) : la clé suffit à le refaire.
4. Les « effets laissés à la main » ne donnent pas d'issues : ce sont les familles `effet` déjà suivies (les croiser avec `docs/connaissances/etat-chantiers.md`) ; seuls les plus fréquents en jeu réel (colonne « parties touchées ») servent à ordonner la file.
5. Les « cartes jamais jouées » : vérifier d'abord si la carte est gérée (`cardSupport`) et si le bot sait la lancer (`legalActions`) avant d'ouvrir une issue.
6. Ordre des corrections : plantages et gels, puis états impossibles et blocages, puis parties sans fin. **Corrections en fils séparés** (Opus pour les règles délicates : remplacements, copies, couches ; Sonnet pour les défauts du bot et les cas simples), puis nouveau benchmark sur le même dossier de graine pour vérifier qu'il ne reste rien.
7. Critère pour lancer l'entraînement (étape 4) : plus aucun plantage ni gel, états impossibles et blocages ramenés à (presque) zéro sur un benchmark de 40 parties par deck.

## Premier essai (2026-12-08, moteur de la PR de cette procédure)

179 préconstruits × 2 parties (bots simples, 4 joueurs, ≈ 5 min sur 4 cœurs, 358 parties) : 1 plantage (`TypeError … reading 'ability'` dans `resolveTop`, Cavalry Charge#1), 2 états impossibles (cartes du deck perdues : Aura of Courage#1, Riders of Rohan#1), 27 blocages dont la plupart viennent d'actions refusées du bot (`chooseTargets : Nombre de cibles invalide`, `chooseCards`, `nextStep : Carte introuvable`, `chooseModes : Ce mode a déjà été choisi`), 5 parties sans fin. Ces cas ne sont **pas corrigés** ici : à traiter après la vraie benchmark.

## Classer la force des decks et des niveaux de bot (mode Campagne)

Script : `scripts/bots/classement.mts` (logique pure testée : `scripts/bots/classement-logique.mts`, `packages/core/test/classement.test.ts`). Il ne touche ni aux règles ni au bot. Comme le benchmark : seuls les préconstruits à 100 % auto jouent, une partie par cœur, reprise en relançant **la même commande** (même `--sortie`), `Ctrl+C` pour s'arrêter proprement, `--duree-max MINUTES`. Sortie : un dossier à zipper et à renvoyer à Claude.

**1. Force des decks** : à chaque ronde, tous les decks sont mélangés puis répartis en tables de 4 ; chaque deck joue donc une fois par ronde, contre des adversaires tirés au sort (plan reproductible).
```powershell
npx tsx scripts/bots/classement.mts decks --sortie E:/classement-decks --rondes 200
```
**Durée mesurée** (bot simple, 17 decks à 100 % auto au 2026-12-26, 4 cœurs) : ≈ 4,5 s par partie, ≈ 48 parties par minute ; une ronde = 5 parties, donc 200 rondes (1 000 parties, ≈ 235 parties par deck, intervalle d'environ ± 6 points) ≈ 21 minutes sur 4 cœurs, moins avec plus de cœurs.
Résultat : `classement-decks.md` (taux de victoire de chaque deck avec son intervalle à 95 % ; 25 % = à égalité), `classement-decks.csv`, et une **proposition de 5 à 10 decks de départ** de niveau proche (leur intervalle recouvre celui du deck médian) et de couleurs variées. `--lister` affiche les decks retenus. `--ia evalue` ou `recherche` pour un bot plus fort (bien plus lent).

**2. Elo des quatre niveaux du bot** : facile (`simple`), moyen (`evalue`, 1 s), difficile (`recherche`, 2,5 s), expert (`recherche`, 6 s) jouent à quatre, **le même deck pour tous** (tiré au hasard), places tirées au sort. Elo par maximum de vraisemblance, facile = 1000, avec intervalle à 95 % (rééchantillonnage).
```powershell
npx tsx scripts/bots/classement.mts niveaux --sortie E:/classement-niveaux --parties 150
```
**Durée mesurée** : une partie aux temps réels des niveaux dure ≈ 9 minutes sur un cœur (553 s, 41 tours : les niveaux difficile et expert épuisent leur temps à chaque décision). 150 parties ≈ 22 heures de calcul, soit ≈ 3 h sur 8 cœurs ou ≈ 1 h 40 sur 16 (garder un cœur de libre : la recherche est limitée par le temps, trop de parties en parallèle dégradent les niveaux). Pour un premier essai de 30 parties : `--parties 30 --echelle-temps 0.25` (parties environ 4 fois plus courtes ; à 0,1 sur 4 cœurs, 4 parties ont pris de 50 à 143 s chacune).
`--decks "Elven,Rohan"` limite les decks ; `--echelle-temps 0.25` raccourcit le temps de réflexion de chaque niveau (plus rapide, mais ce ne sont plus tout à fait les niveaux de l'appli : à dire dans le résultat).

**Limite à garder en tête** : le bot sous-évalue les decks de contrôle et de combo (il attaque, ne garde pas d'éphémères, n'assemble pas de combo). Le classement mesure la force **face à ce bot**, pas la force réelle ; il faudra le refaire quand le bot progressera.

## Duel : le nouveau bot est-il meilleur que l'ancien ?

Script : `scripts/bots/duel.mts` (logique testée : `scripts/bots/duel-logique.mts`, `packages/core/test/duel.test.ts`). Pour juger un changement du bot sans passer par une série à temps réel.

```powershell
git fetch
npx tsx scripts/bots/duel.mts --sortie E:/duel --ancien origin/main
```

- **Nouveau** = le bot du code présent (dossier de travail) ; **ancien** = le bot (`bot*.ts`, `ia/`) de `--ancien` (branche ou commit), recopié dans `packages/core/.duel/`. Les deux jouent avec le moteur de règles présent. Après la fusion d'un changement du bot, donner à `--ancien` le commit d'avant.
- **Calculs fixes** au lieu d'un temps de réflexion : le résultat ne dépend ni de la machine ni de sa charge. `--bot evalue` (défaut : la note des positions à un coup d'avance) ; `--bot recherche --manches 2` pour juger un changement de la recherche (environ 3 fois plus lent).
- **Jugement** : `--jugement NOM` donne au nouveau bot une autre note des positions (`JUGEMENTS` de `packages/core/src/ia/evaluation.ts` : `classique`, `mana`, `capacites`, `complet`) sans la rendre active dans l'appli, qui utilise `complet` (duels du 2026-12-27 : `docs/connaissances/etat-chantiers.md`). Avant d'activer un autre jugement : une série par bot (`evalue`, puis `--bot recherche`), chacune dans son dossier.
- **Anticipation** (`--bot recherche` seulement) : `--anticipation suite` fait jouer la suite imaginée par le nouveau bot avec `ia/politique-suite.ts` (`ANTICIPATIONS` de `ia/recherche.ts`) sans la rendre active dans l'appli. Pour décider de l'activer (garder un cœur libre : `--fils` = nombre de cœurs moins un) :
  ```powershell
  npx tsx scripts/bots/duel.mts --sortie E:/duel-suite --ancien origin/main --bot recherche --anticipation suite --temps 1500 --miroir --graine 2027 --fils 7
  ```
- **Temps réel** : `--temps MS` donne à chaque bot ce temps de réflexion par décision au lieu d'un nombre de calculs fixe, pour juger aussi la vitesse. Le résultat dépend alors de la charge de la machine (la même pour les deux bots), et une partie ne se rejoue pas à l'identique. Un seul thread par bot, contre quatre au plus dans l'appli.
- **Miroir** : `--miroir` donne le même deck aux joueurs d'une table. Sinon le plus fort des deux decks gagne souvent les deux parties de la paire, qui n'apprend alors rien sur les bots.
- **Paires** : mêmes decks, même graine, deux parties où les bots échangent leurs places. Deux bots identiques jouent deux fois la même partie (50 % pile). 2 joueurs par défaut (`--joueurs 4` : deux sièges chacun).
- **Arrêt automatique** (test séquentiel, 5 % de risque) : « meilleur » (gain d'au moins `--gain` points, 5 par défaut) ou « pas de gain », après 40 paires au moins ; sinon jusqu'à `--paires` (1000). Un gain réel plus petit que le seuil peut être jugé « pas de gain ».
- Résultat : `duel.md` dans le dossier de sortie. Un dossier = un duel (autre code du bot ou autres réglages : autre dossier) ; la même commande reprend.
- Durée mesurée dans le cloud (4 cœurs virtuels, 2026-12-26) : 8 parties à 2 joueurs en 6 min 30 (`evalue`), 8 min 30 (`recherche` à 4 manches). 80 parties (le minimum pour conclure) ≈ 1 h sur cette machine, moins sur un PC plus puissant.
- **Limite** : sans `--temps`, le duel mesure le bot à calculs égaux, pas sa vitesse : un changement qui le ralentit doit aussi être essayé avec `--temps`.

