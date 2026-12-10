# Parties en ligne hébergées par le serveur central (étude, 2026-12-10)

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

## Offres d'hébergement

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

**Recommandation** : commencer avec l'offre gratuite. Le lot 0 mesure le CPU d'une action du moteur. Si une action dépasse 10 ms, passer à Workers Paid (5 $/mois, même code). Le VPS n'est pas recommandé : il économise le lot 1, mais il réintroduit une machine à entretenir, ce que le choix de Cloudflare évitait.

## Lots proposés (une PR chacun)

| Lot | Contenu | Modèle conseillé |
|---|---|---|
| **0. Mesure** | Empaqueter `core` pour un Worker (taille du script, limite de 64 Mio), rejouer une partie enregistrée et mesurer le CPU de chaque action (`applyAction` + vues des joueurs). Décide entre l'offre gratuite et l'offre payante. | Sonnet |
| **1. Hôte portable** | Rendre `packages/host/src/game-host.ts` indépendant de Node : `node:crypto` → Web Crypto, transport WebSocket abstrait (`ws` côté Node, WebSocket Cloudflare côté serveur), minuteurs injectés, sauvegarde par interface. L'hôte local (réseau local, solo) continue de marcher à l'identique. | Opus |
| **2. Tables sur le serveur** | Un Durable Object par table : création (membres du groupe seulement, identité Discord du jeton), entrée et sortie, lancement, état de la partie sauvegardé en SQLite après chaque action, reconnexion. Vote « attendre / mettre fin » quand un joueur se déconnecte. Vérification des cartes (`cardVerifier`) et limite de débit (`rate-limit.ts`) reprises de l'hôte. Résultat et journal enregistrés directement dans l'historique du groupe. | Opus |
| **3. Bots pilotés par un joueur** | Les sièges de bots sont confiés à l'appli du créateur de la table. Elle reçoit **la vue du bot seulement** (jamais l'état complet : sinon elle verrait les mains de tout le monde), réfléchit en local et envoie les actions du bot. Le serveur vérifie que seul ce joueur joue pour ce bot. Si son appli se déconnecte, on passe au vote du lot 2. À vérifier : `chooseBotAction` (`core/src/bot.ts`) prend aujourd'hui un `GameState` complet. Il faut qu'il joue à partir de la vue du joueur (déjà exigé par `docs/etudes/bots.md`). | Opus |
| **4. Appli** | Jouer → « Créer une table en ligne » / liste des tables du groupe / Rejoindre (à la place du code de connexion pour le jeu en ligne). Le jeu par code et le réseau local restent pour le hors ligne. Écran de chargement des traductions au lancement. Webhook Discord à l'ouverture d'une table (repris de `/api/rooms`). | Sonnet |
| **5. Traductions sur le serveur** | Table `translations (lang, oracleId, données, modifiéLe)`. `GET /api/translations?lang=fr&depuis=<date>` ne renvoie que les changements. Les applis envoient les traductions qu'elles trouvent (membres du groupe seulement). Une tâche planifiée (Cron) liste les cartes des decks importés, partagés et préconstruits (liste des préconstruits envoyée au déploiement) et va chercher les manquantes chez Scryfall en respectant ses quotas (`/cards/search` : 2 requêtes/s, en-têtes `User-Agent` et `Accept` obligatoires, voir [limites Scryfall](https://scryfall.com/docs/api/rate-limits)). Remplace, pour le jeu en ligne, le partage via l'hôte (PR #530), qui reste pour le réseau local. **Indépendant des autres lots : peut passer en premier.** | Sonnet |
| **6. Versions et mises à jour** | La CI envoie la nouvelle version du serveur sans l'activer (`wrangler versions upload`). Le serveur passe alors en « mise à jour en attente » : plus de nouvelle table, et activation (`wrangler versions deploy`, ou API Cloudflare) quand la dernière partie se termine. Page d'administration servie par le Worker (accès réservé au user : clé `ADMIN_KEY` ou compte Discord désigné) : version en ligne et version en attente, tables en cours, boutons « Mettre à jour maintenant » et « Attendre la fin des parties ». Les applis dont le `ENGINE_VERSION` diffère de celui du serveur ne peuvent pas créer ni rejoindre de table, avec un message clair (« le serveur se met à jour après les parties en cours »). Touche `.github/workflows/` : nécessaire ici. | Opus |

Ordre conseillé : **5** (gain immédiat, sans risque) et **0** en parallèle, puis 1 → 2 → 3 → 4, et 6 avant la première mise en service.

## Points d'attention

- **Mise à jour du serveur = redémarrage des tables** : sur Cloudflare, activer une nouvelle version redémarre les Durable Objects. D'où l'attente de la fin des parties (lot 6). Un état de partie sauvegardé par une version du moteur ne doit pas être relu par une autre.
- **Anti-triche** : en ligne, plus personne n'a l'état complet de la partie (aujourd'hui l'appli de l'hôte l'a en mémoire). Le lot 3 doit préserver ce gain : pas d'état complet envoyé à l'appli qui pilote les bots.
- **Latence** : un centre Cloudflare européen, à environ 20 à 40 ms. Invisible pour un jeu au tour par tour.
- **Hors ligne** : rien ne change. Le jeu par code, le réseau local et le solo contre bots restent hébergés par l'appli.
