# Campagne : ouverture aux joueurs et remise à zéro

La Campagne est **ouverte à tous les joueurs** (décision du user, 2026-12-26) : un onglet « Campagne » à côté de « Partie libre ». La Partie libre (y compris le solo hors ligne) ne passe pas par le code Campagne. En cas de problème trop gênant, on remet la progression à zéro (voir plus bas).

## Vérifié le 26/12 (fil « Tester la Campagne de bout en bout »)
Contre un vrai serveur (faux Discord, vrais clients WebSocket, appli Electron sous Xvfb) : départ, boutique (booster au hasard / choisi, carte à l'unité, préconstruit), doublons convertis, collection, decks de Campagne (carte hors collection refusée à la table), import de liste, partie à deux (victoire par abandon, 300 pièces / 0, Elo 1000 → 1020 / 980), déconnexion puis retour, **redémarrage du serveur en pleine partie** (la table reprend, versement unique), reconnexion après la fin (gains renvoyés, pas de second versement), classement. Abus essayés sans succès : 5 achats parallèles (2 passent, solde jamais négatif), même `opId` rejoué (rien de débité) ou réutilisé pour une autre demande (409), gains rejoués, deck d'un autre compte, achat avant le départ, paramètres absurdes. Tests : `packages/app/e2e/campagne*.spec.ts`.

**Bug trouvé et corrigé** : un joueur éliminé était compté en « abandon » (0 pièce) car le moteur marque « parti » tout joueur éliminé ; il touche maintenant la défaite (50 pièces contre un bot Facile, 100 entre joueurs). Contre un bot : défaite (le bot élimine l'humain, 50 pièces, Elo baisse) et victoire (le bot abandonne, 100 pièces, Elo monte) jouées sur le vrai serveur (`campagne-bot.test.ts`).

## Pour jouer
1. **Serveur** à jour (Watchtower, ou tirer l'image dans Portainer) : `https://mtg.trimards-island.org/sante` donne la dernière release. Les tables Campagne se créent au démarrage.
2. **Appli** : dernière release (mise à jour automatique au lancement, ou « Vérifier les mises à jour »), connectée au groupe (Discord).
3. Onglet « Campagne » → Départ (un des 6 préconstruits) → « Parties » → Boutique, Collection, Decks, Classement.

## Repartir de zéro sans toucher à la Partie libre
Depuis le dépôt, **sans partie en cours** :
```
npm run central -- reinitialiser-campagne --oui --distant https://mtg.trimards-island.org --cle <ADMIN_KEY>
```
Efface collection, pièces, Elo, parties payées, journal des mouvements et decks de Campagne **de tous les comptes** ; ne touche ni aux groupes, ni aux comptes, ni aux decks de la Partie libre (privés ou partagés), ni à l'historique, ni aux traductions. Ensuite chacun rechoisit son préconstruit de départ. (`reinitialiser` tout court efface TOUT : ne pas l'utiliser pour ça.) Côté appli, les decks de Campagne vivent sur le serveur : rien à nettoyer sur le PC. Les tables Campagne déjà ouvertes (sauvegardées sur le volume) sont à fermer avant : un résultat non versé serait déclaré à un compte vidé.

## À décider (non tranché ici)
- Aucun don de pièces pour tester : à ajouter si l'essai est trop long ?
- Les gains pour un abandon rapide restent payés (pas de durée minimale, décision du user : on avisera).
