# Parties Campagne : tables, résultat et gains

Étape « parties au salon » du mode Campagne (`docs/connaissances/mode-progression.md`, barème dans `docs/progression-serveur.md`). Code : `LobbyConfig.campagne` et `IssueCampagne` / `GainCampagne` (`core/src/protocol.ts`), `host/src/campagne.ts` (issues), `GameHost` (vérification des decks, déclaration, réessai), `serveur/src/tables.ts` et `serveur.ts` (ouverture, câblage au serveur central). Aucun changement de règles : `ENGINE_VERSION` inchangée. Rien de visible tant que la Campagne est cachée côté appli.

## Table de Campagne
- Ouverte par `POST /api/tables {engine, campagne: true}` ; réponse `{…, campagne: true}`. Refusée (409) si le membre n'a pas choisi son préconstruit de départ. `GET /api/tables` et `TableInfo` portent `campagne`.
- Une table par membre : une table du **même** type est rendue (`existing`), l'autre type est refusé (409) tant qu'elle est ouverte.
- `config.campagne` est posé par le serveur : `configure` le conserve, force `allowIllegalDecks: false` (cartes bannies : gardées en collection mais non jouables) et retire le tirage de decks au sort.
- **Decks** : à l'envoi du deck d'un humain (`setDeck`), `cartesManquantes` du serveur central compare toutes ses cartes à **sa** collection (terrains de base gratuits, n'importe quelle impression suffit). Compte sans départ : refus. Un deck avec une carte non gérée reste refusé comme sur toute table. Les bots ne sont pas vérifiés (ils ne gagnent rien).
- Le serveur n'accepte rien du client sur les gains : l'appli ne reçoit que `campaignGains` (pièces par joueur, pour l'écran de fin ; renvoyé à une reconnexion).

## Résultat et gains
Déclaré par l'hôte de la table à la fin de la partie : `verserGains({id: gameId, joueurs, bots})`, une seule fois par partie (`record.campagne`), `id` = identifiant de la partie : **jamais deux versements pour (partie, joueur)**, même après redémarrage. Les parties contre bots et sans autre humain sont payées comme les autres (la partie est sur une table du serveur).

| Cas | Issue de chaque humain | Pièces |
|---|---|---|
| Partie finie, vainqueur(s) | victoire (équipiers compris) / défaite | barème |
| Concession demandée par le joueur (`concede`, relevée par l'hôte dans `record.conceders`) | abandon, même si son équipe gagne | 0 |
| Joueur éliminé (points de vie, bibliothèque vide…) | défaite (le moteur pose `hasConceded` à tout joueur éliminé : ce n'est **pas** un abandon) | défaite |
| Fin sans vainqueur (tous éliminés ensemble) | défaite pour tous sauf abandons | défaite |
| Déconnexion + vote « terminer » | absents : abandon ; **un seul** humain restant en jeu (ni parti ni éliminé) : victoire ; sinon défaite pour tous les restants | selon l'issue |
| Table abandonnée (plus personne, 30 min) ou jamais finie | rien n'est déclaré | 0 |
| Spectateurs | pas de place à la table | 0 |
| Plusieurs humains + bots | tarif entre joueurs | 300/400/500 puis 100 |
| Un humain + plusieurs bots de niveaux différents | le niveau le plus fort compte | 100 à 250, défaite 50 |
| Humain sans compte Campagne | ignoré (`sansCompte`) | 0 |
| Revanche | nouvelle partie, nouvel identifiant : payée de nouveau | barème |

Le tarif « entre joueurs » vaut dès qu'il y a **deux humains** à la table, abandonnés compris.

## Réessai
Si `verserGains` échoue (base indisponible), le résultat reste dans la sauvegarde de la table (`record.campagne`), l'hôte réessaie toutes les 30 s et à la reprise après redémarrage, et la table n'est pas supprimée avant une heure de plus. Les gains sont envoyés (`campaignGains`) dès qu'ils sont versés.

## Elo
Calculé par `verserGains` avec les mêmes issues (abandon = défaite d'Elo) : voir `docs/progression-elo.md`. Il règle le bonus de victoire entre joueurs ; `ResultatCampagne.botsVainqueurs` dit quels bots ont gagné.

## Approximations et abus connus
Pas de durée minimale : un abandon volontaire d'un ami déconnecté laisse l'autre gagner 300 ; les revanches enchaînées paient à chaque fois ; si le serveur plante entre le versement et la sauvegarde, l'écran de fin peut montrer 0 pièce alors que le solde est juste. À surveiller en jouant.

## Historique
26/12 (fil « Tester la Campagne de bout en bout ») : un joueur éliminé était compté en abandon (0 pièce, `hasConceded` du moteur) ; corrigé, test `serveur/test/campagne-bot.test.ts` (défaite contre un bot : 50 pièces ; victoire quand le bot abandonne : 100).
