# Boosters du mode Progression : données et tirage

Étape « données et tirage » du mode Progression (`docs/connaissances/mode-progression.md`). Code : `packages/core/src/progression/`. Aucun changement de règles, `ENGINE_VERSION` inchangée.

## Données (`donnees/editions.json`)
Générées par `npm run boosters:donnees` (`scripts/boosters-donnees.mts`) à partir de :
- **Scryfall** (`/sets`) : éditions, type, date, édition parente des éditions Commander ;
- **MTGJSON** (`/api/v5/<CODE>.json`) : cartes de chaque édition avec leur rareté, et **la composition réelle des boosters** (feuilles de cartes avec poids, variantes de boosters avec leur poids). Rien n'est écrit de mémoire : chaque format (15 cartes de draft, 12 cartes de l'époque ancienne, 14 cartes du booster de jeu, 20 cartes de Commander Legends, terrains de base dans la feuille des communes des premières éditions, carte à deux faces d'Innistrad, emplacement « légendaire » de Dominaria…) vient de la fiche du produit.

Choix de produit par édition : booster de jeu (« play », depuis 2024), sinon booster de draft (aussi pour 2020 à 2023), sinon le booster « par défaut » des éditions anciennes. Jamais de booster collector. Décisions de la v1 :
- **172 éditions** (types Scryfall core, expansion, masters, draft_innovation, funny, starter, non numériques, déjà sorties). Écartées avec raison dans le script (`EXCLUES`) : Mystery Booster, La Liste, doublons de bordure noire étrangère, Doctor Who et Fallout (collector seulement), Jumpstart et Clue Edition (paquets à contenu fixe), éditions sans fiche de booster (decks d'initiation, promos). Une édition sortie plus tard entre en relançant le script.
- **Foil** : une feuille foil donne la carte sans la finition ; elle peut donc répéter une carte du même booster (comme dans un vrai booster).
- **« La Liste »** (carte d'une autre édition dans certains boosters) : remplacée par une carte de la feuille la plus grosse du même booster.
- **Jetons et cartes d'illustration** : retirés.
- **Équilibre des couleurs** des communes (feuilles marquées par la fiche) : au moins une carte de chaque couleur présente, par essais successifs à graine fixée (50 essais au plus). Approximation : la fiche ne dit pas comment le fabricant équilibre.
- **Variantes de cartes** (showcase, bordure étendue, rétro) : une illustration alternative a son propre numéro de collection et reste une **entrée distincte** de l'édition, tirée avec sa vraie chance (poids de la fiche MTGJSON). Foil et non-foil d'un même numéro = une entrée (le « ★ » final des anciennes éditions est retiré) ; les terrains de base restent regroupés (numéro vide). Une carte est donc identifiée par (édition, numéro) : `c` (numéros) parallèle à `n`, `numero` dans `CarteTiree`, quatrième champ des exclusives. Effet sur les données : 41 106 → 44 855 entrées, 1,61 → 1,99 Mo (0,52 → 0,66 Mo compressé). Les exclusives de préconstruits gardent une seule entrée par nom (la première de l'édition).
- **Exclusives de préconstruits** : cartes des éditions Commander de `precons.json` dont l'édition parente (Scryfall) a un booster, et qui ne sortent dans aucun booster de la liste. 2 255 cartes dans 30 éditions de booster (MKC → MKM, etc.). Les ~80 préconstruits sans édition parente à boosters (Commander 2013 à 2021, Anthologies, Warhammer 40,000, Doctor Who…) n'ont que l'échange.

Taille : ~1,6 Mo (0,5 Mo compressé). Le fichier n'est importé que par le serveur (l'image Docker l'embarque via esbuild) et l'appli, jamais par `core`.

## Tirage (`tirerBooster`)
`tirerBooster(index, "mkm", graine)` : variante choisie au poids, puis chaque feuille tirée sans remise (doublons permis seulement si la fiche le dit), équilibre des couleurs, puis **chance d'exclusive** (`CHANCE_EXCLUSIVE_PRECON`, 1 sur 6) : elle remplace une carte de même rareté du booster. Même graine = même booster. **Le serveur choisit la graine**, jamais le client. Les cartes bannies ou illégales en Commander sortent comme les autres.

Réglages de départ : `core/src/progression/reglages.ts` (chance d'exclusive, poids des raretés des exclusives, essais d'équilibre).

## Où trouver une carte (`creerRecherche(...).ouTrouver(nom)`)
Donne les éditions à boosters qui contiennent la carte (avec la rareté dans l'édition), les préconstruits du dépôt qui la contiennent, et, pour une exclusive, l'édition de booster dont les boosters peuvent la contenir et l'édition Commander d'origine. Le nom est comparé par face avant, sans casse.

## Tests
`packages/core/test/progression-boosters.test.ts` : cohérence des données, taille réelle de chaque produit sur les 172 éditions, formats vérifiés (Alpha, Khans, Karlov), fréquence des mythiques, équilibre des couleurs, bannies conservées, chance d'exclusive, recherche.
