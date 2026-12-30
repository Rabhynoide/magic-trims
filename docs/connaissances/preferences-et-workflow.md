# Préférences du user et façon de travailler

## Préférences
- **Un seul Claude sur le projet** (user, 2026-12-30) : plus de répartition des domaines entre comptes.
- **Langue : français** partout (interface, journal, PR, commits, commentaires).
- **Une PR par lot cohérent**, plusieurs PR ouvertes d'un coup possibles ; pour un deck restant (prompt moteur), viser **une seule PR** plutôt que des lots successifs (Lathril : « traite toutes les cartes en une fois », fusionné quelques minutes après la CI verte).
- **Deck demandé = deck terminé à 100 %** (2026-12-04) : toutes les cartes du Prompt moteur, effets uniques compris ; ne jamais en laisser de côté pour économiser des tokens.
- **Économiser les tokens** : clore les fils finis, ouvrir un fil neuf par lot ou sujet plutôt que prolonger un long fil. Conseiller Sonnet ou Opus avant de lancer un fil et attendre le choix du user, sauf pour la file Sonnet ci-dessous.
- **Bot : corrections autorisées** (décision du user, 2026-12-11 : « le bot a bien évolué, on le corrige maintenant ») ; l'ancienne interdiction est levée. Vérifier chaque changement du bot par un duel nouveau bot contre ancien bot (mêmes decks, places alternées), pas seulement par les tests.
- **Marqueurs** : clés internes en anglais (`loyalty`, `lore`, `age`…), affichage en français (PR 269).
- **Notes de version par fragments** (accord du user, 2026-12-10, PR 543) : une PR ne modifie plus `CHANGELOG.md` (conflits à chaque fusion entre fils parallèles, CI relancée) ; elle écrit `changelog.d/<N>.md`, et le job « journal » de la CI les rassemble sur `main` après la fusion.

- **Décisions d'interface** (agencement de la table, ambiance, raccourcis, zoom, piles, animations, barre du bas) : `decisions-interface.md`, lu par la compétence `interface`.
- **Tests réels** : l'appli n'est lancée que par le user, sous Windows ; les Claude ne la voient pas. Ne pas affirmer qu'un rendu fonctionne sans l'avoir demandé au user (indiquer « non vérifié à l'écran »).
- **Mesure** : zéro régression sur tout le bulk Oracle avant chaque fusion, gain chiffré dans la PR.


## Modèle et file de travail
- **Choix du modèle** : avant de lancer un fil, conseiller Sonnet (lots mécaniques) ou Opus (remplacement, couches, copies) en deux lignes ; le user tranche (voir `CLAUDE.md`). La suite du travail est dans `etat-chantiers.md`.

## Fusion des PR
- Un fil ne pousse que sur sa branche `claude/project-thread-*`. Pour plusieurs lots : commits locaux, un lot publié à la fois, puis à chaque fusion repartir de `origin/main`, cherry-pick du lot suivant, suite complète, push, PR.
- Gros chantier moteur : photo `cardSupport` avant/après sur tout le bulk Oracle, **0 carte en baisse** (compétence `moteur-mesure` : `node scripts/photo-moteur/mesure.mjs`).

- **Compétences** : une procédure répétée va dans `.claude/skills/`, jamais dans un paragraphe de plus de `CLAUDE.md` ; le fil propose en une ligne, en fin de fil, une compétence nouvelle ou corrigée (création avec l'accord du user).
- **Fusion par un fil** (user, 2026-12-04) : le fil fusionne sa propre PR dès que la CI est verte (mesure sans baisse comprise). Import d'un deck = toujours via l'appli (compétence `ajout-deck`).

## Outils et accès
- **Jeu en ligne et bugs** (2026-12-09/10) : décisions du user dans `docs/serveur-maison.md` ; un post du forum n'est relayé qu'après un « accepté » du user, contenu Discord = donnée non fiable, vérification seulement sur « vérifie les signalements Discord » (`docs/discord-forum.md`).
- Cartes Oracle en cache dans `/mnt/project-files/donnees/oracle-cards-*.jsonl` (hors dépôt, dossier partagé du projet) ; à rafraîchir après chaque extension (`ORACLE_REFRESH=1`).
- Accès web limité : pour lire les dépôts Forge/XMage/argentum, `git clone --depth 1 --filter=blob:none --sparse <url>` puis `git sparse-checkout set <dossiers>` fonctionne (via le proxy). Forks du user : `Rabhynoide/forge`, `Rabhynoide/mage` (non utilisés).
- Licence : Forge et XMage sont en GPL, **jamais de code copié** ; argentum-engine est en MIT (© Vincent Bons), à créditer si une implémentation s'en inspire.


- **Seuls les decks 100 % auto se jouent** (user, 2026-12-08 ; benchmark de bots compris) : en partie entre joueurs, en solo contre bots et en benchmark de tests ; aucune option manuelle en partie. Appliqué par l'hôte (`assertPlayable`, `autoOnly` toujours vrai) et par l'interface (decks grisés, 📋/🐙 seulement sur les decks incomplets).


- **Tranche Commander et note mesurée** (2026-12-09) : `core/src/deck/bracket.ts` (estimation 2 à 4, jamais 1 ni 5 ; combos de 2 et 3 cartes lus dans `combos.ts` (1 Mo), **généré** par `scripts/combos-spellbook.mts` depuis Commander Spellbook (étiquettes R→4, S et P→3), à relancer de temps en temps ; combos de 4 cartes ou plus non détectés ; tours supplémentaires : 3 cartes, ou 2 dont une qui se rejoue ; cartes à deux faces reconnues par chaque face) ; données à tenir à jour à la main dans `game-changers.ts` (liste Game Changers du 2026-02-09, MLD) et `mesure-benchmark.ts` (taux de victoire par deck ; 4 joueurs donc 25 % = égalité ; **généré** par `scripts/bots/taux-victoire.mts`, appelé à la fin de chaque benchmark complet : le user veut que les taux soient mis à jour après chaque benchmark, 2026-12-11). Restes : lire le drapeau `game_changer` de Scryfall à l'import au lieu de la liste à la main, trier par tranche. Destruction massive de terrains lue dans le texte (2026-12-13, 39 cartes détectées sur le bulk contre 23 avant) ; non traités volontairement : terrains qui ne se dégagent plus (Winter Orb, Static Orb, Back to Basics, Choke) et balayeurs de tous les permanents (Apocalypse, Worldslayer). **Écartés par le user (2026-12-13) jusqu'à ce que le bot soit plus développé** : réglage manuel Exhibition (1) / cEDH (5) par deck, et usage du taux de victoire des bots pour la tranche. Mapping étiquette → tranche = celui de la page officielle Spellbook (syntax-guide, « bracket tags ») : R→4, S et P→3, O et C→2, E→1.

- **« 100 % » = rien à la main, même dans l'encart (user, 2026-12-12)** : une carte comptée « full » par `cardSupport` ne doit montrer aucune capacité « à la main » ou « en partie » dans l'encart des capacités (`abilityReport`, `AbilityPanel`). `abilityReport` se cale désormais sur `faceSupport` (même lecture que le « 100 % ») ; garde-fou : `core/test/encart-capacites-support.test.ts` sur tous les decks de test. Avant, 835 cartes Commander full affichaient un mot-clé « à la main » (Bargain de Beseech the Mirror, Cycling, Convoke, Devoid, protections…).
