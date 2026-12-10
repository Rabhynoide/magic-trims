# Parties en ligne sur un serveur Magic Trims hébergé chez le user (étude, 2026-12-10)

Plan du chantier, décisions du user comprises. Rien n'est codé. Le serveur central existant est décrit dans `docs/serveur-central.md`.

## Périmètre voulu par le user

| En ligne (serveur central) | État au 2026-12-10 |
|---|---|
| Connexion Discord | Fait (groupe = serveur Discord, rôle facultatif) |
| Import, stockage et partage des decks | Fait (`/api/my-decks`, `/api/decks`) |
| Hébergement des parties | **À faire** (lots 1 à 3) |
| Création de tables | Annonce seulement (`/api/rooms` pointe vers l'appli de l'hôte) : **à refaire** (lot 2) |
| Webhooks Discord | Fait (salle, résultats, decks, mises à jour) |

| Hors ligne (appli) | État |
|---|---|
| Synchro des decks serveur ↔ client | Fait (la date la plus récente gagne, l'appli marche sans serveur) |
| Moteur en local : partie en réseau local, solo contre bots | Déjà le cas : le moteur est livré dans l'appli (`packages/host`). Rien à installer à part. |

| Développement | Décision |
|---|---|
| Campagnes de bots sur le PC du user | Inchangées (`scripts/bots/`, n'utilise que `core`) |
| Deux dépôts (client / serveur + moteur) ? | **Non, on garde le dépôt unique** : client, hôte local et serveur font tourner le même moteur et doivent avoir le même `ENGINE_VERSION`. Un seul dépôt = une PR change tout, une CI teste tout. Deux dépôts imposeraient de publier `core` en paquet et de synchroniser les versions à la main. Les paquets `core` / `host` / `app` / `central` séparent déjà le code. |

## Décisions du user (2026-12-10)

1. **Mises à jour pendant une partie** : ne jamais couper une partie en cours. Quand une nouvelle version est prête, le serveur **bloque la création de tables, attend la fin des parties en cours, puis se met à jour**. Une **petite page d'administration** permet aussi de lancer la mise à jour à la main. Voir lot 6.
2. **Offre d'hébergement** : comparer les offres gratuites et payantes (section suivante).
3. **Bots joués en local** : le serveur ne fait pas réfléchir les bots (trop de CPU). C'est l'appli d'un joueur qui les pilote.
4. **Joueur déconnecté** : les autres votent pour **attendre** ou **mettre fin à la partie**.
5. **Panne du serveur en pleine partie** : c'est une panne, la partie s'arrête. Pas de reprise en local.
6. **Tables réservées au groupe Discord** : pas d'invités extérieurs.
7. **Hébergement direct** : pas d'étape « relais » intermédiaire.
8. **Traductions centralisées** : le serveur garde les traductions de toutes les cartes des decks préconstruits, importés et partagés. Une tâche de fond va chercher les manquantes chez Scryfall en respectant ses quotas, même sans partie en cours. Au lancement d'une partie, un écran de chargement laisse les clients récupérer les traductions du serveur. Le serveur date chaque traduction pour que les clients ne récupèrent que les changements. Voir lot 5.

## Offres d’hébergement comparées

Chiffres relevés le 2026-12-10 sur la documentation de Cloudflare ([Workers](https://developers.cloudflare.com/workers/platform/limits/), [tarifs Workers](https://developers.cloudflare.com/workers/platform/pricing/), [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/limits/), [tarifs Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/)).

| | Cloudflare gratuit (actuel) | Cloudflare Workers Paid | Petit serveur loué (VPS) |
|---|---|---|---|
| Prix | 0 € | 5 $/mois (≈ 4,30 €), dépassements facturés, plafond de dépense réglable | ≈ 5 à 7 €/mois (ex. Hetzner CPX22 à 6,49 €) |
| Requêtes | 100 000/jour (20 messages WebSocket entrants = 1 requête) | 10 M/mois + 1 M/mois pour les Durable Objects | Illimitées |
| Temps actif des tables | 13 000 Go·s/jour ≈ 28 h de table en mémoire par jour | 400 000 Go·s/mois ≈ 870 h | Illimité |
| CPU par message | **Incertain : 10 ms** (limite des Workers gratuits, que la doc applique aussi aux Durable Objects) ou 30 s (tableau de la doc Durable Objects). **À mesurer au lot 0.** | 30 s, jusqu'à 5 min | Illimité |
| Tâches planifiées (Cron) | 5 par compte, 10 ms de CPU, 50 appels sortants par exécution | 1 000, 30 s, 10 000 appels sortants | Libre |
| Dépassement | La requête échoue jusqu’à minuit UTC (1 h ou 2 h à Paris) : la partie en cours se coupe | Facturé (ou refusé au plafond) | Sans objet |
| Code | Celui du serveur actuel | Identique, aucun changement | L'hôte Node actuel tourne tel quel, sans portage (le lot 1 devient inutile) |
| Entretien | Aucun | Aucun | Machine à tenir à jour (système, sécurité, sauvegardes), une deuxième infrastructure à côté de Cloudflare |

**Choix du user (2026-12-10) : tout sur son serveur, plus de Cloudflare.** Il a un serveur Proxmox (VM, LXC ou Docker via Portainer), déjà sauvegardé, un nom de domaine et BunkerWeb en frontal, qui gère les certificats. Il accepte que tout le jeu en ligne s'arrête si la maison est coupée. Architecture retenue :

- **Un seul serveur Magic Trims, dans un conteneur Docker chez le user** : le serveur central actuel (`packages/central`, déjà exécutable sous Node : `server.ts` + SQLite) et les tables (`packages/host` en mode serveur, **2 tables au plus**), dans le même processus et la même image. Il couvre les comptes Discord, les decks, l'historique, les annonces Discord, les traductions et leur tâche de fond, et les parties. Un seul sous-domaine derrière BunkerWeb (`https://` pour l'API, `wss://` pour les tables).
- **Cloudflare abandonné à la bascule** : les decks, groupes et historique y sont migrés (lot 7), puis le Worker est arrêté.
- **Ressources** : 1 à 2 vCPU, 1 à 2 Go de mémoire, 10 Go de disque. Estimation à confirmer par la mesure du lot 0.
- **BunkerWeb** : activer le WebSocket sur le service (`REVERSE_PROXY_WS=yes`) et vérifier que ses limites de débit (`limit_req`) et le blocage des comportements suspects ne coupent pas une partie (rafales de messages, reconnexions).
- **Panne** : si le serveur de la maison ou sa connexion tombe, tout le jeu en ligne s'arrête (tables, partage et synchro des decks, historique). Risque accepté par le user. Le hors ligne n'est pas touché, et les decks restent sur chaque PC.
- **Avantages** : gratuit, aucune limite de CPU ni de requêtes, une seule image et une seule mise à jour (versions jamais désalignées), identité Discord vérifiée sur place, données chez le user. **Inconvénients** : dépend du courant et de la connexion de la maison.

## Lots proposés (une PR chacun)

| Lot | Contenu | Modèle conseillé |
|---|---|---|
| **0. Mesure** | Rejouer une partie enregistrée et mesurer le CPU et la mémoire de chaque action (`applyAction` + vues des joueurs) dans Node, pour confirmer le dimensionnement du conteneur. | Sonnet |
| **1. Serveur unique** | Serveur Node regroupant `packages/central` (renforcé : il n'était qu'un serveur d'essai, avec le SQLite de Node marqué expérimental ; base sur un volume, journaux, arrêt propre) et le mode serveur de `packages/host` (sans Electron ni UPnP, plusieurs tables, 2 au plus, réglable). Image Docker (`Dockerfile`, image publiée par la CI sur GHCR), configuration par variables d'environnement (port, nombre de tables, identifiants Discord, clé d'administration, webhooks), état des tables sauvegardé sur le volume, reconnexion. L'hôte local de l'appli (réseau local, solo) reste identique. | Opus |
| **2. Tables et identité** | Création de table et entrée réservées aux membres du groupe, vérifiées directement avec le jeton Discord de l'appli (même processus). Tables listées dans l'appli à la place de `/api/rooms`, webhook Discord à l'ouverture. Vote « attendre / mettre fin » quand un joueur se déconnecte. Vérification des cartes (`cardVerifier`) et limite de débit (`rate-limit.ts`) reprises de l'hôte. Résultat et journal enregistrés directement dans l'historique du groupe. | Opus |
| **3. Bots pilotés par un joueur** | Les sièges de bots sont confiés à l'appli du créateur de la table. Elle reçoit **la vue du bot seulement** (jamais l'état complet : sinon elle verrait les mains de tout le monde), réfléchit en local et envoie les actions du bot. Le serveur vérifie que seul ce joueur joue pour ce bot. Si son appli se déconnecte, on passe au vote du lot 2. À vérifier : `chooseBotAction` (`core/src/bot.ts`) prend aujourd'hui un `GameState` complet. Il faut qu'il joue à partir de la vue du joueur (déjà exigé par `docs/etudes/bots.md`). | Opus |
| **4. Appli** | Jouer → « Créer une table en ligne » / liste des tables du groupe / Rejoindre (à la place du code de connexion pour le jeu en ligne). Le jeu par code et le réseau local restent pour le hors ligne. Écran de chargement des traductions au lancement. | Sonnet |
| **5. Traductions sur le serveur** | Table `translations (lang, oracleId, données, modifiéLe)`. `GET /api/translations?lang=fr&depuis=<date>` ne renvoie que les changements. Les applis envoient les traductions qu'elles trouvent (membres du groupe seulement). Une tâche de fond liste les cartes des decks importés, partagés et préconstruits (liste des préconstruits envoyée au déploiement) et va chercher les manquantes chez Scryfall en respectant ses quotas (`/cards/search` : 2 requêtes/s, en-têtes `User-Agent` et `Accept` obligatoires, voir [limites Scryfall](https://scryfall.com/docs/api/rate-limits)). Remplace, pour le jeu en ligne, le partage via l'hôte (PR #530), qui reste pour le réseau local. Peut être écrit dans `packages/central` avant la bascule (il marchera sur Cloudflare puis sous Node), mais la tâche de fond n'a de sens qu'une fois sous Node (sur Cloudflare gratuit, une exécution planifiée n'a que 10 ms de CPU) : **à faire après le lot 1**. | Sonnet |
| **6. Versions et mises à jour** | La CI publie l'image Docker de chaque version. Le serveur voit qu'une nouvelle version existe et passe en « mise à jour en attente » : plus de nouvelle table, puis redémarrage sur la nouvelle image quand la dernière partie se termine (par exemple Watchtower déclenché par le serveur, ou l'API de Portainer). Page d'administration servie par le serveur (accès réservé au user : compte Discord désigné ou clé d'administration) : version en ligne et version disponible, tables en cours, boutons « Mettre à jour maintenant » et « Attendre la fin des parties ». Les applis dont le `ENGINE_VERSION` diffère de celui du serveur ne peuvent ni créer ni rejoindre de table, avec un message clair (« le serveur se met à jour après les parties en cours »). Touche `.github/workflows/` : nécessaire ici. | Opus |
| **7. Bascule** | Export des données Cloudflare (groupes, joueurs, decks privés et partagés, historique) par la commande d'administration `npm run central`, import dans la base du serveur maison. Nouvelle adresse de retour dans l'application Discord, adresse du serveur changée dans l'appli. Les appareils devront se reconnecter (jetons à recréer). Arrêt du Worker. Mise à jour de `docs/serveur-central.md`. À faire une fois les lots 1, 2 et 6 en place. | Sonnet |

Ordre conseillé : **0**, puis **1** (serveur unique) → **5** (traductions) → 2 → 3 → 4 → 6, et **7** (bascule) pour la mise en service.

## Points d'attention

- **Mise à jour du serveur = redémarrage des tables** : d'où l'attente de la fin des parties (lot 6). Un état de partie sauvegardé par une version du moteur ne doit pas être relu par une autre.
- **Anti-triche** : en ligne, plus personne n'a l'état complet de la partie (aujourd'hui l'appli de l'hôte l'a en mémoire). Le lot 3 doit préserver ce gain : pas d'état complet envoyé à l'appli qui pilote les bots.
- **Latence** : celle de la connexion de la maison, quelques dizaines de ms. Invisible pour un jeu au tour par tour.
- **Hors ligne** : rien ne change. Le jeu par code, le réseau local et le solo contre bots restent hébergés par l'appli.
