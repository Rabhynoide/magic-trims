# Bots : objectifs et feuille de route (réflexion du 2026-12-08)

Synthèse d'un fil de discussion avec le user. Aucun code n'est encore écrit ; chaque étape fera l'objet d'un fil et d'une PR à part, après feu vert du user.

## Point de départ

- `packages/core/src/bot.ts` (~470 lignes) : règles fixes (poser un terrain, lancer le permanent le plus cher possible, attaquer sans risque, blocages simples). Aucune connaissance d'une carte au-delà de son type et de son coût, aucune anticipation.
- Atout : le moteur est pur (copie de l'état par `cloneState` puis action dans `reducer.ts`), donc on peut simuler des coups sans toucher à la partie réelle.
- L'historique du serveur central ne garde que des résumés de parties entre vrais joueurs : inutilisable pour apprendre.

## Objectifs du user

| Question | Réponse |
|---|---|
| Usage prioritaire | S'entraîner seul et tester les decks ; aussi débusquer les bugs de l'appli et produire des historiques de parties |
| Niveau visé | « Vraiment piquant » |
| Réseau | 100 % hors ligne à l'usage (pas d'API) |
| Temps de réflexion | Quelques secondes par décision |

## Approches étudiées

| Approche | Verdict |
|---|---|
| Heuristiques + fonction d'évaluation | Base indispensable ; seule, plafonne à « débutant correct » |
| Recherche sur le moteur (MCTS avec tirages des cartes cachées) | Retenue : c'est elle qui rend le bot fort, sans données (comme Forge et XMage) |
| LLM pendant la partie | Écarté : Qwen 3B local trop faible et lent pour décider ; une API contredit le hors-ligne. Usage possible hors ligne seulement : faire noter les cartes une fois pendant le développement et livrer les notes en fichier |
| Apprentissage sur les parties entre amis | Écarté : trop peu de parties |
| Apprentissage sur l'auto-jeu (bots contre bots) | Optionnel, plus tard (étape 4) |

## Feuille de route

1. **(Fait, PR de l'issue #410 : `npm run bots`)** **Parties bot contre bot sans interface** : script qui lance N parties entre decks choisis, sans délai ; journaux et statistiques (victoires par deck, durée, plantages, actions refusées par le moteur). Utile tout de suite pour le débug et le test des decks ; sert ensuite de banc d'essai (nouveau bot contre ancien sur quelques centaines de parties). Mesure aussi la vitesse du moteur (actions par seconde). Modèle conseillé : Sonnet.
2. **(Fait : `packages/core/src/ia/`, voir `docs/connaissances/etat-chantiers.md`)** **Fonction d'évaluation + énumération des coups légaux**, y compris les choix pendant la résolution (cibles, modes, « may », répartition des blessures), et prise en compte de la menace de chaque adversaire en multijoueur.
3. **(Fait : `ia/recherche.ts`, `ia/niveaux.ts`, threads de l'appli, voir `docs/connaissances/etat-chantiers.md`)** **Recherche bornée dans le temps** (MCTS déterminisé : plusieurs tirages plausibles des mains et bibliothèques adverses, moyenne des résultats), dans un thread séparé ; le temps alloué (1 à 5 s) donne les niveaux de difficulté. Le bot ne voit que ce que voit un joueur (`view.ts`).
4. **Optionnel : apprentissage automatique** sur les milliers de parties de l'étape 1. D'abord régler automatiquement les poids de la fonction d'évaluation en faisant jouer les variantes entre elles, puis éventuellement un petit réseau de neurones (quelques centaines de milliers de paramètres, entraîné en minutes sur la RTX 2080 SUPER du user, livré en fichier, hors ligne) qui estime « qui gagne » à la place de la formule.

## Stockage des parties (replays)

- Ne pas stocker les journaux texte : stocker des **replays**. Le moteur est déterministe (graine `seed` de `rng.ts`), donc une partie = graine + decks (référence) + version du moteur + liste des actions. On en régénère après coup le journal lisible, l'état à chaque instant, ou les positions pour l'apprentissage. Quelques Ko par partie.
- Où : en local sur le PC (dossier de l'appli), pas dans Git ni sur le serveur central. Les parties entre amis peuvent produire le même replay chez l'hôte (les plus précieuses : vrais choix humains).
- Format : JSON Lines compressé (`.jsonl.gz`, une partie par ligne), lu directement par Python. Un format binaire (Parquet) ne se justifie qu'à des millions de parties ; conversion possible plus tard.
- Piège : un replay ne se rejoue qu'avec la même version du moteur ; noter la version dans chaque fichier, et extraire les positions pour l'apprentissage tant que les replays sont valides.
- Décision à appliquer dès l'étape 1 : le script de parties bot contre bot écrit directement ce format, et ne renvoie qu'un résumé court (pas de journaux complets) pour économiser les tokens quand un fil Claude le lance. Les parties de bots ne consomment aucun token en elles-mêmes.
- Où lancer : dans le cloud (fils Claude qui débusquent des bugs, petite série d'une vingtaine de parties en CI comme garde-fou), sur le PC du user pour les longues séries et l'entraînement (RTX 2080). Même script partout ; un écran dans l'appli (choix des decks, statistiques, mode spectateur) pourra suivre.

## Risques et points ouverts

- **Vitesse du moteur** : chaque coup simulé copie tout l'état. À mesurer à l'étape 1 avant de lancer l'étape 3 ; pistes si trop lent : copie partielle, annulation d'action, profondeur réduite.
- **Information cachée** : le bot ne doit jamais lire les mains ni les bibliothèques réelles ; passer par la vue du joueur.
- **Règles** : le bot passe par les mêmes actions que les joueurs, donc respecte les règles officielles ; il ne doit pas non plus passer sa priorité d'une façon qui révèle sa main.
- Politique multijoueur (alliances, bavardage) : hors périmètre pour l'instant.
