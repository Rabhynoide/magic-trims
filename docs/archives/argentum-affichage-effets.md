# Affichage des effets : ce qui nous manque et comment argentum fait

Étude du 2026-12-01 (lecture seule, idées uniquement, aucun code copié). Sources : notre `main` au commit `9bfe0fb` (PR #263 fusionnée) et `wingedsheep/argentum-engine` (MIT), dossier `web-client/src`.

## 1. Constat chez nous

Presque tous les choix du moteur passent par un seul mécanisme : `card.cardChoice` (`types.ts:308`), lancé par `startCardChoice` (`reducer.ts:3512`), et affiché par `CardChoicePanel` (`Table.tsx:564`) qui ouvre `CardPicker` (`Table.tsx:508`). Tout ce qui n'est pas une carte est déguisé en option texte : `joueur:`, `type:`, `choix:`, ou un libellé « Tas 1 : a, b ». Conséquences :

- **Fenêtre modale qui masque la table** : `CardPicker` est un `Modal` dont `onClose` ne fait rien. Impossible de regarder le champ de bataille, le cimetière ou la pile pendant le choix. Argentum a un bouton « Voir le champ de bataille » partout.
- **La source n'est pas illustrée** : seul le nom de la carte est dans le titre. Argentum montre la carte source, la cible et la carte déclencheuse au-dessus de la question.
- **Aucun retour visuel après coup** pour pile ou face, dé, vote, affrontement, exploration : tout est dans le journal.
- **Des états sont des badges texte** (jour/nuit en ligne 2094, donjon, Anneau, initiative, monarque aux lignes 1596 à 1636).

Les autres écrans de choix dédiés existent déjà et sont corrects : `ReplacementChoicePanel` (616.1), `ManaChoicePanel`, légende, commandant, `PendingCastBanner` (cascade, découverte), `CopyTargetsBanner`, ordre des déclencheurs.

## 2. Comment argentum structure son client

Le serveur envoie une `PendingDecision` typée ; `decisions/DecisionUI.tsx` choisit le composant selon le type et, pour `SelectCardsDecision`, selon la zone des options.

| Type de décision | Composant | Idée à retenir |
|---|---|---|
| `SelectCardsDecision`, une seule zone | `CardSelectionDecisionUI` (modale) | `selectedLabel` / `remainderLabel` (« mettre en dessous » / « garder dessus »), `nonSelectableOptions` (cartes regardées mais non choisissables), `onePerCardType/Color/Name`, `recommendedSelection` |
| même type, options sur le champ de bataille | `BattlefieldSelectionUI` | on clique les cartes sur la table, bannière latérale, la table reste visible |
| même type, plusieurs zones | `MultiZoneSelectionUI` | une colonne par zone (main, champ, cimetière) |
| `ChooseTargetsDecision` | `ChooseTargetsUI` | parcourt chaque exigence : cimetière dans une fenêtre, champ de bataille au clic, joueur au clic sur sa pastille de vie |
| `SplitPilesDecision` | `SplitPilesUI` | N tas nommés (`pileLabels`), une carte = boutons de tas, plusieurs = bascule par carte ; surveiller = un clic |
| `ChooseOptionDecision` | `ChooseOptionDecisionUI`, `DungeonChoiceDecisionUI` | liste ou tuiles avec `optionMetadata` (image, description) ; donjon = cartes côte à côte, salle = carte du donjon cliquable |
| `YesNoDecision` | `YesNoDecisionUI` | `peerOptions` (les deux réponses ont un détail), `inlineOnTrigger` (oui/non sur la créature), « se souvenir de ma réponse » |
| `BatchYesNoDecision` | `BatchYesNoDecisionUI` | un seul « oui / non à tous » pour N déclencheurs facultatifs identiques |
| `ChooseNumber`, `ChooseColor`, `ChooseReplacement` | composants dédiés | `ChooseReplacement` sert aux changements de texte (Crystal Spray : « de → vers ») |
| `OrderTriggers` | `OrderTriggersUI` + `TriggerOrderNotice` | l'ordre est proposé, et un avis explique la première fois que l'ordre automatique a été appliqué |
| `DistributeDecision` | rien en modale | on répartit les marqueurs directement sur les cartes (`CounterAllocationControls`) |

Pour tous : `DecisionContextCards` (carte source, carte sujet cerclée en orange `--color-decision-subject` et reprise sur le champ, carte déclencheuse), bouton « Voir le champ de bataille » qui réduit la décision en bouton flottant, `DraggableBanner`, `OpponentDecisionIndicator` (« X est en train de choisir », avec la carte source), `AutoAnswerNotice` (une question à réponse unique est répondue seule, puis un avis de 4 secondes l'explique).

Côté état de partie : `DungeonPanel` + `DungeonMap` (carte du donjon, salle courante), `TheRingBadge` (4 points + capacités débloquées au survol), `DayNightBadge` (au centre, près de la bande d'étape), `SpeedGauge` (4 barres), `CoinFlipAnimations` (pièce au centre), `RevealedCardsUI` (révélations vues de tous, avec le libellé du changement de zone), `TargetReselectedAnimations` (« source → ancienne cible ➜ nouvelle »), `CraftMaterialOverlay` (matériaux du champ et du cimetière côte à côte).

À noter, ce qu'argentum n'a pas : pas d'affichage de permanent muté (seulement le coût de mutation dans le menu d'actions), rien de dédié pour la fusion (meld) ni la station (juste des marqueurs), pas d'écran de vote (une `ChooseOption` ordinaire), pas d'écran d'affrontement ni de dé (journal et annonces seulement). Sur ces effets nous devrons concevoir nous-mêmes.

## 3. Liste par effet

Légende : **Chez nous** = ce que voit le joueur aujourd'hui ; **Argentum** ; **Proposition**. Priorité : A (gêne le jeu), B (confort), C (cosmétique).

### Choix de cartes ou de permanents

| Effet (clé moteur) | Chez nous | Argentum | Proposition | Prio |
|---|---|---|---|---|
| Tous les `cardChoice` | modale sans retour au plateau, titre = nom | bouton « Voir le champ de bataille », cartes de contexte | ajouter à `CardPicker` un bouton « Voir la table » (réduit en pastille flottante) et la carte source en tête (via `localization.ts`) | A |
| Sacrifier, `sacrificeMany`, `defenderSacrifices`, `keepOnePerPlayer`, `bounceOwnChoose`, `ringTempts` | liste de cartes en modale, alors que ce sont des permanents visibles | `BattlefieldSelectionUI` : clic sur la table + bannière | si toutes les options sont sur le champ de bataille, sélection au clic avec contour (réutilise le contour des cartes jouables que Rémi aime) et bannière « Choisis N : … » avec Valider | A |
| Défausse (`discardChoose`, `discardPlayers`, `connive`) | modale de la main | `CardSelectionDecisionUI` | rien d'urgent ; sélectionner directement dans la main, éventail relevé | C |
| Prolifération (`proliferate`) | cartes + boutons `joueur:` mélangés | `recommendedSelection` : un clic « Recommandé » (grossir mon côté, réduire le leur) | séparer en deux groupes (permanents, joueurs) et ajouter « Recommandé » ; le moteur peut suggérer la liste | B |
| Répartir des marqueurs (`distributeCounters`) | choix par cartes | répartition en place sur les cartes (`DistributeDecision`) | boutons + / − sur chaque carte ciblée, total restant en bannière | B |
| Changement de type (`replaceCreatureType`, options `type:`) | boutons texte | `ChooseReplacementDecisionUI` (de → vers, filtré) | écran « de → vers » avec recherche | C |
| Recherche, regarder le dessus (`digTop`, `revealPerType`, `topLandOrHand`, `chooseDrawn`, `handToTop`, `payLifeOrTop`) | `CardPicker` : options + cartes grisées `shown` | `ZoneSelectionUI` (ruban, tri par type), `selectedLabel` et `remainderLabel` | afficher où va chaque groupe (« à la main », « en dessous ») au lieu d'un seul libellé ; trier par type quand il y a plus de 8 cartes | B |

### Révélations et séparations

| Effet | Chez nous | Argentum | Proposition | Prio |
|---|---|---|---|---|
| Deux tas (`twoPiles`, Fact or Fiction) | 2 étapes : cocher les cartes du tas 1, puis 2 boutons « Tas 1 : a, b » | `SplitPilesUI` + `ChooseOption` avec `optionCardIds` | composant à deux colonnes : cartes révélées au centre, glisser/cliquer vers le tas 1 ou 2, puis l'adversaire clique sur le tas qu'il veut (aperçu des cartes, pas du texte) ; les autres joueurs voient les deux tas | A |
| Exploration (`explore`) | carte révélée dans le journal, puis choix | `RevealedCardsUI` pour tous, puis oui/non | bandeau de révélation visible de tous (carte + « terrain : main » ou « +1/+1 ») et un seul oui/non « Garder sur le dessus / cimetière » | B |
| Révélations publiques (`revealPerType`, clash, `revealTopLoseLifeRepeat`, `sacrificeOneReveal`) | journal | `RevealedCardsUI` avec libellé de la zone d'origine et de destination | bandeau commun de révélation (carte, joueur, origine → destination) | B |
| Faire face à face (`clash`) | choix de l'adversaire, puis choix dessus/dessous, sans montrer le résultat | rien de dédié | deux cartes côte à côte avec leurs valeurs de mana, le gagnant surligné, puis un oui/non dessus/dessous | B |
| Manifester par effroi (`manifestDread`) | choix de cartes | `SplitPiles` à une carte | deux cartes révélées : « une face cachée / l'autre au cimetière » | C |

### Questions oui / non et ordre

| Effet | Chez nous | Argentum | Proposition | Prio |
|---|---|---|---|---|
| Déclencheurs facultatifs en série | un par un | `BatchYesNo` : « oui / non à tous » | si N déclencheurs facultatifs identiques sont en attente, une seule question | B |
| Réponse unique | modale | `AutoAnswerNotice` | répondre seul et afficher un avis de 4 s, **sans jamais révéler l'état de la main** (règle du CLAUDE.md) : à limiter aux cas où l'option est visible de tous | C |
| Oui/non d'un déclencheur lié à une créature | modale | `inlineOnTrigger` : boutons sur la carte | proposer les boutons sur la carte concernée quand elle est sur le champ | C |
| Ordre de déclencheurs | `orderTriggers` (déjà fait) | `OrderTriggersUI` + avis la première fois | ajouter l'avis explicatif seulement si on introduit un ordre automatique | C |

### Choix en mots et états de partie

| Effet | Chez nous | Argentum | Proposition | Prio |
|---|---|---|---|---|
| Vote (`vote`) | un `CardPicker` avec boutons `choix:`, par électeur | simple `ChooseOption`, sans décompte | bannière « Électeur n sur N », décompte en direct visible de tous (« grâce 2, condamnation 1 »), résultat dans la bande centrale | B |
| S'aventurer (`venture`) | boutons texte « Tas / salle » | `DungeonChoiceDecisionUI` : cartes de donjon, carte de salles cliquable ; `DungeonPanel` | afficher les cartes de donjon (données moteur à ajouter : salles et liens ; aujourd'hui seul `{ name, room }` est exposé, `types.ts:510`) ; un panneau de donjon cliquable | B |
| L'Anneau (`ringTempts`) | choix du porteur dans une modale + badge texte | choix au clic sur le plateau, `TheRingBadge` (4 pastilles, capacités au survol) | choix au clic sur la créature ; badge à pastilles avec les 4 capacités | B |
| Jour / nuit (`setDayNight`, `transformSelf`) | texte dans l'en-tête (ligne 2094) | `DayNightBadge` au centre, avec infobulle | l'ajouter à la bande centrale de l'étape (Rémi aime cet emplacement) avec la règle de bascule en infobulle | A (facile) |
| Vitesse (à venir) | rien | `SpeedGauge` 4 barres | à reprendre quand la vitesse sera dans le moteur | C |
| Initiative, monarque | badges texte | pastilles sur le portrait | déjà équivalent ; on peut passer à des icônes | C |
| Pile ou face (`flipCoin`, `coinFlipDamage`) | journal | `CoinFlipAnimations` au centre | animation de pièce courte (1,5 s) dans la bande centrale, gagné/perdu | B |
| Dé (`rollDie`) | journal | aucun | pastille de dé qui reste 3 s au centre, avec le nombre de faces | C |
| Changer les cibles (`changeTargets`) | `CopyTargetsBanner` réutilisé | notification « source → ancienne cible ➜ nouvelle » | afficher l'ancienne et la nouvelle cible sur la pile et dans le journal | B |
| Se lancer sans payer (`pendingCast`, `discover`, `madnessCast`) | `PendingCastBanner` | `PlayCardDecisionUI` | déjà bon ; ajouter la carte en grand | C |

### Effets en cours chez l'autre fil (mutation, fusion, création, station)

Argentum n'a pas d'interface à copier ici, sauf pour la création :

| Mécanique | Argentum | Proposition |
|---|---|---|
| Mutation (702.140) | seulement le coût dans le menu d'actions (`mutate` dans `gameState.ts`) ; aucun affichage de pile fusionnée | choix dessus / dessous avec les deux cartes en aperçu ; sur la table, la carte du dessus avec un liseré et un compteur « ×3 » ; clic = liste des composants (comme `CardZoom`) ; le journal nomme l'ordre |
| Fusion (meld) | rien de dédié | une seule carte grande (face fusionnée) ; au survol, les deux moitiés ; l'action propose « fusionner » seulement quand la paire est réunie |
| Création (craft) | `CraftMaterialOverlay` : matériaux du champ et du cimetière côte à côte dans une seule sélection | même présentation à deux colonnes pour la sélection ; le contour jouable signale la capacité |
| Station | rien (marqueurs) | bouton « Stationner » sur l'engin et sélection de la créature à engager ; barre de marqueurs avec seuils (ex. 8+ : il devient créature) |

## 4. Ordre de chantier conseillé

1. **Bouton « Voir la table » + carte source** dans `CardPicker` et `Modal` des choix (touche toute la liste d'un coup, pas de changement moteur).
2. **Sélection au clic sur le plateau** quand toutes les options sont des permanents (sacrifice, Anneau, rebond), avec le contour lumineux.
3. **Deux tas** en deux colonnes avec aperçu, puis **vote** avec décompte.
4. **Bande centrale** : jour/nuit, pile ou face, dé, résultat de vote. Aucun changement moteur, seulement la vue.
5. **Donjon** : exposer les salles dans la vue (`view.ts`), puis la carte du donjon.
6. Mutation, fusion, station : à régler avec l'autre fil, qui a la main sur la partie moteur ; l'interface suivra ce que `view.ts` exposera.

Contraintes à garder : ne jamais révéler la main ni passer la priorité automatiquement selon elle ; textes de carte via `localization.ts` ; ne pas toucher à la hauteur des lignes de `DeckBrowser`.

Remarque de licence : argentum est sous MIT ; nous reprenons ses idées d'interface, pas son code.
