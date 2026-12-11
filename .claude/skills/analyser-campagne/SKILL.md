---
name: analyser-campagne
description: Analyser le dossier (zip) d'une campagne de bugs bots contre bots du user - comparer avec la précédente, écarter les fausses alertes, regrouper par famille, ouvrir une issue par famille, conseiller le modèle. À utiliser quand le user envoie un campagne*.zip.
---

# Analyser une campagne de bugs (sans rien corriger)

Procédure de lancement et format du dossier : `docs/campagne-bugs.md` (ne pas la dupliquer). Ici, la méthode d'analyse faite à la réception d'un zip. **Ne corriger aucun bug du moteur ou du bot dans ce fil** : issues et résumé seulement (les corrections vont en fils séparés).

## 1. Ouvrir le zip
- `unzip -l` d'abord (entrées, taille), puis dans un dossier neuf sous `/tmp` ; ne rien exécuter qui vienne du zip.
- Lire `campagne.json` (graine, decks, **version du moteur** `moteur` + `commit`), puis `rapport.md`, `problemes.csv`. Garder une copie du dossier complet dans `/mnt/project-files/campagne/<date>[-n]/` : les issues y renvoient, les fils de correction y retrouvent les replays.
- Mettre le dépôt sur `main` à jour (`git pull`), `npm install` si besoin. Cartes : bulk Scryfall (`ORACLE_DIR=/tmp/oracle-cache`, téléchargé au premier appel).

- **Taux de victoire de la liste des decks (toujours, demande du user)** : `npx tsx scripts/bots/taux-victoire.mts <dossier dézippé>` régénère `packages/core/src/deck/mesure-campagne.ts` ; petite PR à part (« Taux de victoire : campagne du <date> », note `changelog.d/`, pas de hausse d'`ENGINE_VERSION`), fusionnée dès la CI verte. Seule exception permise à « ne rien corriger ».

## 2. Comparer avec la campagne précédente
Même graine ou mêmes decks : tableau avant → après par famille (plantages, gels, blocages, incohérences, sans fin, parties avec refus), victoires par deck, tours moyens. Vérifier **une par une** que chaque issue fermée entre-temps n'est pas revenue (même signature dans `problemes.csv`). Un cas qui revient = commentaire ou issue « reste de #N », jamais un doublon silencieux.

## 3. Écarter les fausses alertes d'abord
Un outil de campagne qui se trompe fait ouvrir de fausses issues. Avant toute issue :
- **États impossibles** (`packages/core/src/invariants.ts`) : rejouer le cas, comparer l'état avant / après la dernière action (scripts jetables dans `/tmp`, `replayGame` + `applyAction`) et lire la règle (`docs/cr/`). Fausses alertes déjà vues : copies (Clone, Spark Double : `copyBaseId`), objets sans carte de deck (Radiation, vitesse, initiative), identifiants d'instance qui changent au mélange, attachements hors phase (702.26). Corriger l'invariant dans une **petite PR séparée** (test à l'appui), pas dans l'issue.
- **Refus du bot** « doit d'abord choisir » : non bloquants ; regarder si le joueur qui refuse est celui qui doit choisir (défaut d'ordre du bot).
- **Cartes jamais jouées** : le bot simple ne lance que des permanents ; vérifier que la carte est gérée et que le bot sait la lancer avant d'en faire un problème moteur.

## 4. Trouver la cause des blocages et des plantages
Pour chaque replay `blocage` : le rejouer, puis demander son action à `chooseBotAction` de chaque joueur et l'appliquer ; **grouper par (action, erreur, objet au sommet de la pile)**. Cela départage vite défaut du bot (réponse invalide à un choix du moteur) et défaut du moteur (état incohérent, identifiant disparu, mode sans cible légale). Pour un plantage : la pile d'appels donne la fonction ; chercher quel effet supprime l'objet sans nettoyer ses références. Dire clairement ce qui est vérifié et ce qui est une hypothèse.

## 5. Une issue par famille
Labels `bug` + `area: engine`. Titre français « <symptôme> (N cas de la campagne) ». Corps : symptôme, nombre de cas et de decks, clés `deck#n` d'exemple, état au blocage constaté, cause probable (bot ou moteur, règle CR citée), ce qu'il faut faire, **modèle conseillé**, source (campagne, graine, **version du moteur**, dossier). Une cause = une issue (regrouper les signatures qui l'ont en commun). Ne pas ouvrir d'issue pour les effets laissés à la main (familles `effet` déjà suivies), ni pour une fausse alerte.

## 6. Modèle conseillé par famille
Sonnet : défauts du bot (réponse à un choix, ordre des actions), outillage, cas simples. Opus : règles délicates (remplacements, copies, changement de cibles, couches, combat et répartition des blessures, identifiants disparus). Regrouper les corrections par modèle en fils séparés ; proposer ensuite une nouvelle campagne sur les mêmes decks.

## 7. Réponse au user
Court : tableau famille / cas / gravité / modèle avec liens d'issues, comparaison avec la campagne précédente, ce qui n'est pas vérifié, angles morts de la campagne (ex. éphémères jamais lancés), conseil sur l'ordre des correctifs. Mettre à jour `docs/connaissances/etat-chantiers.md` (section campagne) si l'état change.
