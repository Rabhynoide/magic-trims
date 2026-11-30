> Document de référence pour les IA et contributeurs : étude de Forge, XMage et d'autres moteurs ouverts (2026-11-30). **Idées seulement** : Forge et XMage sont sous GPL, ne jamais copier leur code ; argentum-engine, open-gathering, mtg-python-engine et progress-engine sont sous MIT mais on ne reprend pas de code non plus. Lire les sections utiles (`grep -n "^#"`), pas tout. Les lignes « non vérifié » n'ont pas été lues dans le code.

# Étude Forge et XMage vs moteur magic-trims

Sources : clones superficiels en lecture seule (hors du dépôt) de Card-Forge/forge et magefree/mage, lus le 2026-11-30. Les deux sont sous GPL : **rien n'est repris, uniquement des idées**. « Vérifié » = lu dans le code ; « non vérifié » = non lu (à confirmer).

## 1. Représentation des cartes et des effets
- **Forge** : un script texte par carte (lignes `A:`, `T:`, `S:`, `R:` avec paramètres clé=valeur, non lu ici) ; chaque type d'effet = une classe générique dans `forge-game/.../ability/effects/` (`DelayedTriggerEffect`, `DamagePreventEffect`, `ManifestEffect`, `AnimateEffect`, `CopyPermanentEffect`…). Une carte est donc des **données**, comme chez nous, mais écrites à la main.
- **XMage** : une classe Java par carte qui assemble des briques (`OneShotEffect`, `ContinuousEffect`, `ReplacementEffect`, `PreventionEffect`, `DelayedTriggeredAbility`, `KickerAbility`).
- **Nous** : le texte Oracle est la donnée, ce qui évite l'écriture par carte. Les deux projets confirment la bonne taille des « briques » : un effet = un type paramétré. À retenir : séparer nettement *effets ponctuels*, *effets continus*, *remplacement*, *prévention*, *déclencheur retardé* en familles distinctes (XMage les range dans des listes séparées dans `ContinuousEffects`).

## 2. Remplacement 616 et prévention 615
- **Forge (vérifié, `replacement/ReplacementHandler`, `ReplacementLayer`)** : chaque remplacement porte une **couche** `CantHappen` (614.17), `Control` (616.1b), `Copy` (616.1c), `Transform` (616.1d), `Other`. Le gestionnaire parcourt les couches dans cet ordre ; dans une couche, s'il reste plusieurs candidats, le **joueur concerné choisit** (`chooseSingleReplacementEffect`) ; un ensemble « déjà appliqués » (`hasRun`) donne 614.5 ; un paramètre `Optional` + `OptionalDecider` gère les « you may » avec le bon décideur. Les dégâts ont un chemin à part : une table de dégâts par cible, le joueur répartit un bouclier de prévention entre cibles (`divideShield`), et les remplacements s'appliquent au fil de la table.
- **XMage (vérifié, `ContinuousEffects`)** : remplacement et prévention sont dans la **même liste candidate** ; l'événement mémorise les effets appliqués ; boucle jusqu'à remplacement complet ; choix du joueur concerné s'il y a plusieurs candidats ; le commandant (903.9) est un cas explicite avec exemption de « déjà appliqué ». Les autres prévention de règle (`preventedByRuleModification`) sont séparées et sans choix.
- **Pour nous** : `replacement.ts` fait déjà 614.5, 616.1a/e/f et le choix. Idées : (1) ajouter à `Replacement` un champ `layer: control|copy|faceDown|other`, et faire passer **les remplacements d'entrée et de perte de vie** par `resolveReplacements` dans l'ordre 616.1b à d (écart #231 « 616.1 un seul remplacement ») ; (2) un champ `optional` + `decider` pour les « you may » ; (3) pour 615, passer la prévention par la même liste que les autres remplacements (drapeau `prevention`), au lieu de `modifyDamage` seul ; (4) pour la répartition de prévention entre cibles, une table de dégâts par cible comme Forge.

## 3. Déclencheurs retardés (603.7)
- **Forge (vérifié, `trigger/TriggerHandler`)** : trois collections : retardés persistants, « ce tour » (`registerThisTurnDelayedTrigger`, vidées en fin de tour), et **définis par joueur** (`registerPlayerDefinedDelayedTrigger`, ajoutés au tour de ce joueur) ; le déclencheur garde sa capacité d'origine (`getSpawningAbility`) ; retrait si le joueur part (cf. 800.4, ligne ~617) ; chaque retardé est un vrai `Trigger` testé au même endroit que les autres.
- **XMage (vérifié, `DelayedTriggeredAbility`)** : un déclencheur avec **durée** (`Duration`) et indicateur « une seule fois », qui s'efface quand `isInactive`.
- **Pour nous** : remplacer les champs fixes `step: end|cast|upkeep|main1` par `{ condition: TriggerCondition, effets, durée, unique|répété, propriétaire }` testé par `conditionMatches` avec les déclencheurs normaux. Cela couvre « seulement quelques formes » (#231), les retardés « jusqu'à N tours », et le départ d'un joueur (800.4 : retirer ceux dont le contrôleur part). Un « When you do » (603.12) devient un retardé créé à la résolution, avec cible choisie à son déclenchement.

## 4. Couches (613)
- **Forge (vérifié, `GameAction`, `StaticAbilityLayer`)** : couches COPY, CONTROL, TEXT, TYPE, COLOR, ABILITIES, CHARACTERISTIC, SETPT, MODIFYPT, RULES ; boucle `while` par couche où une capacité dont une dépendance n'est pas appliquée est reportée (`findStaticAbilityToApply`), table de dépendances conservée pour la vue ; horodatage `getNextTimestamp`.
- **XMage (vérifié)** : même principe : `waitingEffects` et `isDependentTo(layer)` ; si seules des dépendances circulaires restent, retour à l'horodatage ; copie en 1a, face cachée en 1b, contrôle en 2 dans une boucle jusqu'à stabilité.
- **Pour nous** : `layer-engine.ts` (`dependsOn`, `evaluateLayers`, `layerOrder`) est déjà dans cette famille. Seule idée : traiter explicitement le cas « dépendances circulaires -> horodatage » et la boucle de stabilité de la couche 2 (cycles de contrôle).

## 5. Kicker et face cachée
- **XMage (vérifié, `KickerAbility`)** : une liste de coûts additionnels facultatifs (`OptionalAdditionalCost`), un coût peut être du mana ou **n'importe quel `Cost`** ; l'activation est enregistrée sur le sort et lue par `getKickedCounter` (nombre de paiements, multikicker) et une condition « kicked » (avec nom de coût précis pour plusieurs kickers). Les effets lisent ce compteur.
- **Forge (partiellement vérifié : `keyword/Kicker`, `GameActionUtil`)** : même idée, coûts optionnels additionnels choisis à la mise sur la pile et mémorisés sur le sort.
- **Pour nous** : remplacer `kicked: boolean` par un **compteur par coût optionnel** (identifié par son texte) lu par les `Amount`/conditions, et accepter un coût quelconque (réutiliser `parseActivationCost`). Cela comble « multikicker, coût non mana, if kicked dans les effets » (#231).
- **Face cachée** : Forge a `ManifestEffect`/`ManifestDreadEffect` et `ReplaceTurnFaceUp` (retournement = événement remplaçable) ; XMage fait de la face cachée une sous-couche 1b et une exclusion des capacités (`getWorksFaceDown`). Pour nous : le retournement comme événement qui passe par `resolveReplacements`, et la réutilisation du parseur de coûts pour les morph « sacrifier » / plusieurs cartes.

## 6. Écart par écart (#231) : déjà résolu ailleurs ?
| Écart | Forge / XMage | Idée à reprendre |
|---|---|---|
| 702.33 kicker (multi, coût non mana, if kicked) | XMage oui (compteur de coûts optionnels) | compteur par coût + condition |
| 702.37 morph (coûts, révélation) | non lu ; Forge a le retournement comme remplaçable | coûts via `parseActivationCost` |
| 603.7 retardés | Forge/XMage : structure générale avec durée | déclencheur retardé générique |
| 603.12 When you do | même structure | retardé créé à la résolution |
| 615 prévention partielle | XMage même liste que 616 ; Forge table de dégâts + `divideShield` | drapeau `prevention`, table par cible |
| 616.1 entrée / perte de vie | Forge : couches Control/Copy/Transform/Other | champ `layer` + passer par `resolveReplacements` |
| 903.9b commandant | XMage : cas explicite dans la boucle de remplacement | remplacement optionnel avant déplacement |
| 800.4 départ de joueur | Forge : retire les déclencheurs retardés du joueur | retirer retardés et effets du joueur |
| 613.1c Exchange of Words, 707.9d | non lu | rien d'établi |
| 608.2g, 106.12, 115.x, 701.x, 122.6, 702 mot-clé donné | non lus (spécifiques) | rien d'établi |

Un écart « non lu » n'est pas dit non résolu chez eux : à étudier si Rémi le demande (clone déjà disponible).

---

# Addendum : quatre autres dépôts (lecture seule, 2026-11-30)

Licences : argentum-engine, mtg-python-engine, progress-engine = MIT ; open-gathering = MIT (package.json, pas de fichier LICENSE). On reste sur des idées, sans copier de code.

## argentum-engine (Kotlin, MIT) : le plus pertinent
Moteur de règles + serveur + client web, très documenté (`docs/architecture-principles.md`, `continuous-effect-dependency-system.md`, `oracle-assay.md`).
- **Cartes = données sérialisables** (arbres d'effets, aucun code par carte), proche de notre approche. Effets composés par un pipeline typé `rassembler -> choisir -> déplacer` avec des emplacements nommés (collection, nombre, choix). Idée pour nous : nos `Effect` enchaînés partagent peu de « variables » ; des emplacements nommés réduiraient les cas par carte (« exiled this way », « that creature »).
- **Remplacements 616 (vérifié, doc)** : chaque remplacement est une donnée avec un `EventPattern` (type d'événement, destinataire, source) ; le moteur les cherche à des points d'interception précis (déplacement de zone, dégâts, jetons, marqueurs, pioche, gain de vie, défausse). **Les dégâts passent par une transaction** (`DamageReplacementChain`) : lot simultané complet proposé, un remplacement appliqué à la fois, tous les candidats revérifiés, boucliers finis répartis entre sources, réponse du joueur mémorisée puis rejouée sans validation partielle. C'est exactement notre mécanique « rejouer l'action avec la réponse » (`ReplacementChoiceNeeded`) : on est sur la même voie. Idée en plus : **appliquer sur un lot simultané** (écart 615) et conserver l'identité des remplacements déjà appliqués à travers une redirection.
- **Couches 613 (vérifié, doc)** : état de base jamais modifié + **état projeté** calculé paresseusement et mis en cache par état (comme notre `withLayerScope`). Dépendances 613.8 par **application d'essai** (« B change-t-il le résultat de A ? ») avec un filtre rapide (B touche-t-il une caractéristique que A filtre ?), repli sur l'horodatage si circulaire. Idée pour `dependsOn` : ce même filtre rapide avant l'essai.
- **Retardés** : portent leur environnement d'origine (références d'objets avec numéro de visite, pour que « ce même objet » ne soit pas confondu après un clignotement) et des historiques d'objets liés à la source (`sourceObjectRecords`). **Directement utile** à notre écart Berserk (créature qui revient comme même instance) : identifier un objet par (id, visite/génération de zone), pas par l'id seul (400.7).
- **Kicker / morph (vérifié, liste de règles)** : kicker mana et non mana, multikicker, condition « kicked » ; morph : coût alternatif face cachée, retournement avec événement `TurnFaceUp`.
- **Argentum Assay (vérifié, doc)** : un analyseur d'Oracle dont chaque règle de grammaire est écrite **dans les deux sens** (texte -> modèle et modèle -> texte) et se prouve sur tout le corpus par aller-retour, avec une métrique de « finesse » par carte. **Idée forte pour nous** : un test qui régénère l'anglais à partir de nos structures `Effect` et le compare à la phrase d'origine détecterait les motifs trop larges qui « volent » des phrases (notre piège connu), sans relecture humaine. Coût : écrire l'inverse de chaque motif ; on peut commencer par les 20 familles les plus fréquentes.
- Autres points : suivi public de couverture par extension, bots/gym pour tests de partie complète.

## open-gathering (TypeScript, MIT)
Petit moteur, cartes en JSON, plans de travail dans `docs/`. Beaucoup de la liste « mécaniques manquantes » (tour, combat) est antérieure à nous. Peu à reprendre ; ses cartes écrites à la main s'opposent à notre lecture par motifs.

## mtg-python-engine (Python, MIT, 2013)
Cartes en texte avec un format maison par capacité ; règles de 2013 (avant Foundations). Son `TODO.md` note lui-même un point utile : **attacher la durée d'un effet à l'horodatage de la capacité**, pas de la carte source. Rien d'autre d'exploitable.

## progress-engine (Rust, MIT)
Pas un moteur de règles : probabilités de pioche, éditeur de decks, scan de cartes. Seule piste : la syntaxe de requête Scryfall (`reality-chip`) si on veut un filtre de decks plus riche. Hors sujet pour le moteur.

## Mise à jour du tableau #231
| Écart | Apport des quatre nouveaux dépôts |
|---|---|
| 615 prévention / lot simultané | argentum : transaction de lot, boucliers finis répartis, rejouer la réponse |
| 616.1 entrée / perte de vie | argentum : `EventPattern` + points d'interception ; confirme la voie `resolveReplacements` |
| Berserk, même instance | argentum : identité d'objet = id + génération de visite |
| 603.7 retardés | argentum : environnement d'origine mémorisé avec le retardé |
| 702.33 kicker | argentum : multikicker et coût non mana déjà couverts |
| Motifs « volés » (piège connu) | argentum : test aller-retour texte <-> structure |

---

# Idées générales hors écarts (argentum-engine surtout ; XMage et Forge ponctuellement)

Utiles pour le développement futur, pas seulement pour #231. Lu dans `docs/architecture-principles.md` d'argentum ; l'applicabilité à notre moteur est mon jugement.

1. **État de base + état projeté.** Les effets continus ne modifient jamais la carte : on recalcule l'état visible à partir de l'état de base, avec cache par état. Nous le faisons déjà pour force/endurance (`withLayerScope`) ; l'étendre aux types, couleurs et capacités serait la voie naturelle quand on généralisera les couches 3 à 6.
2. **Suspension sérialisable pour les questions.** Une seule structure « question en attente + ce qui consomme la réponse » (pile de continuations) pour tout choix du joueur. Nous avons le mécanisme « rejouer l'action avec la réponse » pour les remplacements ; le généraliser aux autres choix (cibles à la résolution, « peut ») éviterait un panneau et un état par cas (`pendingCast`, `replacementChoice`…).
3. **Événements typés pour chaque changement d'état** (déplacement de zone, dégâts…). Notre `TriggerEvent` est déjà ainsi ; vérifier que chaque mutation passe par un événement évite les déclencheurs manquants.
4. **Visibilité centralisée.** Un seul module décide ce que chaque joueur peut voir (main, bibliothèque, face cachée selon 708.5), utilisé par la vue client, les bots et tout export. Chez nous : `view.ts` ; s'assurer que bots et tests passent par lui aussi. Détail de règle noté : une carte face cachée en exil est cachée même à son propriétaire.
5. **Actions légales calculées par le moteur et envoyées au client** (liste complète des coups possibles). Le client n'a aucune logique. À considérer pour supprimer les doubles vérifications côté interface.
6. **Passage de priorité automatique** : argentum le fait d'après les actions légales (ignore les sorts sans cible, etc.). **Attention : cela contredit notre règle** (jamais de passage auto selon la main, pour ne pas révéler l'absence d'éphémère). À ne pas reprendre tel quel ; arrêts par étape choisis par le joueur restent la bonne approche.
7. **Tests de scénario déclaratifs** (`withCardInHand`, `inPhase`, `build`) : proche de notre `newTestGame` + `put`. Un constructeur de scénario fluide réduirait le code d'en-tête répété dans les tests.
8. **Mesure de couverture par carte et par extension, publique** (page de suivi, cartes « prêtes à implémenter » car aucun nouveau vocabulaire). Chez nous : `cardsSupport` donne déjà le pourcentage ; une liste « cartes qui ne manquent que d'un motif déjà existant » guiderait le choix des prochaines PR.
9. **Test aller-retour texte <-> structure** (Assay) : voir ci-dessus, c'est la meilleure idée de qualité.
10. **Gym / bots d'auto-jeu** : parties complètes aléatoires ou par bot pour détecter les plantages et les états incohérents. Notre `bot.ts` pourrait servir de base à un test de fumée de decks entiers (aucune exception, aucune partie bloquée).
11. **Forge** : tout le comportement par carte passe par des paramètres (`ValidTgts`, `Optional`, `OptionalDecider`) lus par des effets génériques : confirme qu'un champ « décideur » explicite sur chaque choix facultatif évite les erreurs de joueur concerné (Forge a aussi `Optional` distinct du contrôleur).
12. **XMage** : liste de familles d'effets séparées (couches, remplacement, prévention, restrictions, modification de coût, « as though ») : un registre par famille, interrogé par type d'événement ; nos `statics.ts` joue ce rôle, mais la séparation par famille aide à retrouver où brancher un nouvel effet.

Non lu en détail (à demander si utile) : persistance et comptes, tournois, entraînement RL d'argentum ; l'IA de Forge (`forge-ai`) ; le gestionnaire de pile et de priorité de chaque dépôt.

---

# Compléments : pile, priorité, IA, persistance, tournois

## Forge : pile (`zone/MagicStack`, ~1 100 lignes) et phases (`phase/PhaseHandler`)
- **Pile gelable** (`freezeStack` / `addAndUnfreeze`) : pendant l'annonce d'un sort (modes, cibles, coûts, 601.2), la pile est gelée puis le sort est ajouté d'un coup ; les déclencheurs nés pendant ce temps attendent. Idée : notre `castSpell` pourrait suivre la même séquence en deux temps (annonce, puis ajout) pour que l'annulation d'un lancement ne laisse aucun état partiel.
- **Pile d'annulation** (`canUndo`, `undo`, `clearUndoStack`) : tant que rien d'irréversible n'est arrivé (mana payé uniquement, aucune information cachée révélée), le joueur peut annuler la dernière action ; la pile d'annulation est vidée dès qu'une information est révélée ou qu'un adversaire reçoit la priorité. À considérer pour l'interface (annuler un mauvais clic de mana), à condition de ne jamais révéler de main.
- **Déclencheurs simultanés** (`hasSimultaneousStackEntries`) : les déclencheurs d'un même événement sont regroupés puis ajoutés ensemble (ordre choisi par le contrôleur, APNAP 603.3b). Nous avons `flushTriggers` ; vérifier l'ordre APNAP à plusieurs joueurs (Commander à 2 à 5).
- **Garde-fous de boucle** : `hasRepeatedlyFailedToAdd`, `clearTriggerRepeats` (un sort qui ne peut pas être ajouté plusieurs fois de suite, des déclencheurs qui se répètent à l'infini) et, côté IA, `RunawayLoop`. Pour nous : un compteur de déclencheurs par séquence d'actions avec message au joueur (règle 731 : une boucle obligatoire fait un match nul ; une boucle facultative se raccourcit) éviterait les parties figées.
- `removeInstancesControlledBy(player)` : retire de la pile les objets d'un joueur qui part (800.4), en complément de l'écart déjà noté.

## Forge : IA (`forge-ai`)
Découpée en responsabilités : `AiAttackController`, `AiBlockController` (attaque et blocage), `CreatureEvaluator` (valeur d'une créature d'après sa force, ses capacités et son coût), `LandPlanner`, `ComputerUtilMana` (paiement de mana optimisé, réserve des sources), `AiCardMemory` (mémoire d'ordre de jeu sur le tour), `AiProfileUtil`/`AiProps` (profils de difficulté réglables par fichier), et un dossier `simulation` (essai d'un coup sur une copie de la partie). Idées pour notre `bot.ts` : (1) séparer attaque, blocage et sorts en modules ; (2) une fonction de valeur de créature réutilisable aussi pour l'aide au joueur ; (3) profils de bots (prudent, agressif) en données ; (4) simulation sur copie de l'état, possible chez nous car le moteur est déterministe et sérialisable.

## argentum-engine : persistance et tournois (`docs/accounts-and-persistence.md`, `architecture-principles.md` 3.6)
- **Deux magasins aux durées de vie différentes** : état chaud (parties et salons en cours) en mémoire/Redis, données durables (comptes, decks sauvegardés, statistiques, rediffusions) en base ; une rediffusion vit uniquement dans la base dès le premier enregistrement, pour que deux magasins ne puissent pas diverger. Chez nous : `host` persiste déjà la partie ; garder la séparation « partie en cours » / « historique et statistiques » si on ajoute des statistiques.
- **Comptes optionnels et sans mot de passe** (lien magique par courriel), identifiant UUID servant de code ami ; le jeu anonyme reste possible. Hors portée de notre usage privé entre amis, mais le **code ami non devinable** est une bonne idée pour le serveur central (`central`) : inviter par identifiant, jamais par courriel.
- **Statistiques utiles** : partie enregistrée seulement si elle a un vainqueur ou au moins 10 actions et un humain ; cartes les plus jouées et taux de victoire par carte (le contenu des decks est stocké carte par carte) ; confrontations directes. Idée peu coûteuse : stocker pour chaque partie la liste des cartes et le résultat, pour repérer les cartes qui plantent ou que le moteur gère mal.
- **Rediffusion** : enregistrée en continu (`frameCount`), consultable ensuite. Notre `history.ts` existe : à voir si l'historique d'actions suffit à rejouer une partie (moteur déterministe + graine).
- **Tournois** : machine d'états (attente, draft, construction de deck, tournoi actif, terminé) et **appariements en ronde unique générés d'avance** (méthode du cercle, N-1 rondes), les parties démarrent dès que les deux joueurs sont prêts, sans attendre la fin de la ronde. Hors besoin actuel (2 à 5 joueurs entre amis), mais la machine d'états du salon est un bon modèle pour les salons de `host`.
- **Registres par module** (`ActionHandlerRegistry`, `EffectExecutorRegistry`, `ActionEnumerator`) : une action ou un effet = un gestionnaire enregistré, pas de `switch` géant. Notre `reducer.ts` (~6 700 lignes) et `spell-exec/` vont déjà dans ce sens (un fichier par famille) ; pousser la même logique à `applyAction` réduirait la taille du fichier.

## Reste non lu
IA par recherche d'arbre/RL d'argentum (`gym`, `ai`), client web (Zustand), notation de draft. Pas jugés prioritaires pour notre usage.

---

# Couverture des effets de cartes : eux et nous

Méthode : inventaire des **types d'effets** (pas des cartes) dans chaque dépôt, comparé aux nôtres (191 variantes de `Effect` dans `effects-types.ts`) par recherche de mots dans notre code. Comparaison indicative : un nom de classe ne dit pas combien de variantes elle couvre.

## Chiffres (vérifiés par comptage de fichiers)
| Dépôt | Cartes (fichiers) | Effets |
|---|---|---|
| Forge | ~34 500 scripts de cartes | 210 classes d'effet génériques (`ability/effects/`), chacune paramétrée par script |
| XMage | ~32 900 fichiers de cartes | ~705 classes d'effets communs (`effects/common/`), plus des effets propres à chaque carte |
| argentum | ~38 800 fichiers de définitions (toutes extensions et variantes) | 65 fichiers d'effets regroupant plusieurs types chacun (`mtg-sdk/.../scripting/effects`) |
| magic-trims | cartes lues d'après l'Oracle | 191 variantes de `Effect` |

Forge atteint ~34 500 cartes avec seulement 210 effets génériques, parce que **une classe + des paramètres** (`ChangeZone` avec origine, destination, filtre) remplace nos variantes séparées (`bounce`, `exile`, `returnCards`, `graveyardToBottom`, `handToTop`…). Notre liste est plus fine que la leur : environ 191 types là où Forge en a 210, mais nos types sont des cas précis.

## Effets présents chez eux et sans équivalent trouvé chez nous
Recherche de mots dans nos sources (absence confirmée = zéro occurrence) :
- **Mots-clés d'action** : investigate (enquêter : nous créons des Indices par jeton nommé, mais pas l'action), connive, discover, learn, venture (donjons), time travel, radiation, incubate (création de jeton Incubator), mutate, meld, détain, vote, collecte de preuves, bid, endure.
- **Choix et séparations** : deux piles / piles multiples, `ChooseSector`, `ChooseDirection`, `ChooseEvenOdd`, dés planaires, clash (un seul fichier le cite), `BidLife` (enchère de vie).
- **Modification de cible ou de valeur** : changer la cible d'un sort (`ChangeTargets`), changer X (`ChangeX`), échange de force (`PowerExchange`), échange de points de vie (`LifeExchange`), fixer le total de vie (`LifeSet`).
- **Tour et phases** : `EndTurn` (finir le tour), inversion du sens du tour, sauter une phase (partiellement, 2 fichiers), `Balance` (équilibrer).
- **Hors Commander ou rares** : contraptions, attractions, stickers, sous-parties, redémarrage de partie, planechase (`RunChaos`, `Planeswalk`), speed (`ChangeSpeed`), `RemoveFromMatch`.
Utiles pour Commander (par fréquence probable) : **investigate, connive, discover, learn, venture/donjon, vote (« council's dilemma », Commander), time travel, balance, changer la cible (Deflecting Palm, Bolt Bend), échange de vie, cloak, mutate, meld**.

## Effets qu'ils ont et que nous avons aussi (aperçu)
Destruction, exil, rebond, sacrifice, dégâts, combat (fight, bite), pioche, défausse, mill, scry, surveil (partiel), proliférer, amasser, jetons, copie de sort ou de permanent, remplacement de contrôle, marqueurs (poser, retirer, doubler), mana, pompes, monarque, initiative (partiel), extra tour ou phase, phasing, exploration (explore, partiel), manifest. La couverture de base est comparable ; l'écart est dans les **actions de mot-clé récentes** et les **choix en plusieurs temps**.

## Ce que ça suggère
1. **Prioriser par fréquence dans Commander**, pas par nom : lister les cartes du format qui portent investigate, connive, discover, learn, vote, venture, time travel, puis créer les familles manquantes (`classifyGap` pour les `effet:` correspondants) dans cet ordre.
2. **Factoriser** comme Forge : une variante `moveCards { de, vers, filtre, nombre, ordre }` à la place de plusieurs types voisins réduirait la taille de `effects-types.ts` et le nombre de `case` dans `spell-exec/` ; à faire progressivement, jamais en bloc (les tests de decks « full » protègent la régression).
3. **Suivi de couverture par carte** : argentum signale « prête à implémenter » les cartes que son analyseur lit déjà ; faire de même avec `cardSupport` : cartes `partial` dont toutes les phrases inconnues relèvent d'une seule famille.
4. Je n'ai pas de décompte fiable des cartes entièrement « gérées » chez eux : argentum affiche un suivi public mais je n'ai pas lu ses chiffres ; Forge et XMage n'ont pas de mesure comparable (les cartes y sont écrites une à une). **Non vérifié** : le pourcentage de cartes Commander jouables dans chaque dépôt.
