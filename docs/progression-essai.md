# Essayer la Campagne (marche à suivre pour le user)

La Campagne est **cachée** (`CAMPAGNE_OUVERTE_A_TOUS = false` dans `espaces.ts`) : seul un PC qui active l'interrupteur local la voit. Rien ne change pour les autres joueurs ni pour la Partie libre (y compris solo hors ligne : aucune des deux ne passe par le code Campagne, vérifié par les tests e2e de `menus.spec.ts`).

## Vérifié le 26/12 (fil « Tester la Campagne de bout en bout »)
Contre un vrai serveur (faux Discord, vrais clients WebSocket, appli Electron sous Xvfb) : départ, boutique (booster au hasard / choisi, carte à l'unité, préconstruit), doublons convertis, collection, decks de Campagne (carte hors collection refusée), import de liste, partie à deux (victoire par abandon, 300 pièces / 0, Elo 1000 → 1020 / 980), déconnexion puis retour, **redémarrage du serveur en pleine partie** (la table reprend, versement unique), reconnexion après la fin (gains renvoyés, pas de second versement), classement. Abus essayés sans succès : 5 achats parallèles (2 passent, solde jamais négatif), même `opId` rejoué (rien de débité) ou réutilisé pour une autre demande (409), gains rejoués, deck d'un autre compte, achat avant le départ, paramètres absurdes. Tests : `packages/app/e2e/campagne*.spec.ts`.

**Bug trouvé et corrigé** : un joueur éliminé était compté en « abandon » (0 pièce) car le moteur marque « parti » tout joueur éliminé ; il touche maintenant la défaite (50 pièces contre un bot Facile, 100 entre joueurs). Contre un bot : défaite (le bot élimine l'humain, 50 pièces, Elo baisse) et victoire (le bot abandonne, 100 pièces, Elo monte) jouées sur le vrai serveur (`campagne-bot.test.ts`).

## Sur ton PC
1. **Serveur** : attendre la fusion sur `main` puis le passage de Watchtower (ou tirer l'image à la main dans Portainer). Contrôler `https://mtg.trimards-island.org/sante` (`version` = dernière release). Rien à migrer : les tables Campagne se créent au démarrage.
2. **Appli** : installer la dernière release (mise à jour automatique au lancement, ou bouton « Vérifier les mises à jour »). Se connecter au groupe comme d'habitude (Discord).
3. **Faire apparaître la Campagne** : appuyer sur `Ctrl+Maj+Alt+K` sur l'accueil (même geste pour la recacher) ; l'appli se recharge et un onglet « Campagne » apparaît à côté de « Partie libre ». Raccourci discret, local à ce PC, testé en e2e (`campagne-partie.spec.ts`) ; il disparaît de l'intérêt une fois `CAMPAGNE_OUVERTE_A_TOUS` à `true`. Secours : `Ctrl+Maj+I` (outils de développement, menu Electron par défaut non retiré) puis `localStorage.setItem("magic-trims.campagne","1")`.
4. **Parcours conseillé** : Départ (choisir un des 6 préconstruits) → section « Parties » → créer une partie de Campagne, un bot Facile, jouer ou abandonner → pièces et Elo à l'écran de fin (un abandon rapporte 0) → Boutique (booster, carte à l'unité) → Collection → Decks (construire, importer une liste).
5. **À deux** : un ami active le même interrupteur, choisit son départ, rejoint ta table (elle est marquée Campagne dans la liste). Tester : victoire, abandon, fermeture de l'appli puis retour.
6. **Pour gagner vite des pièces en essai** : il n'y a pas de commande de don ; jouer contre le bot Expert (250 pièces) ou compter les parties à deux.

## Repartir de zéro sans toucher à la Partie libre
Depuis le dépôt, **sans partie en cours** :
```
npm run central -- reinitialiser-campagne --oui --distant https://mtg.trimards-island.org --cle <ADMIN_KEY>
```
Efface collection, pièces, Elo, parties payées, journal des mouvements et decks de Campagne **de tous les comptes** ; ne touche ni aux groupes, ni aux comptes, ni aux decks de la Partie libre (privés ou partagés), ni à l'historique, ni aux traductions. Ensuite chacun rechoisit son préconstruit de départ. (`reinitialiser` tout court efface TOUT : ne pas l'utiliser pour ça.) Côté appli, les decks de Campagne vivent sur le serveur : rien à nettoyer sur le PC. Les tables Campagne déjà ouvertes (sauvegardées sur le volume) sont à fermer avant : un résultat non versé serait déclaré à un compte vidé.

## À décider (non tranché ici)
- Aucun don de pièces pour tester : à ajouter si l'essai est trop long ?
- Les gains pour un abandon rapide restent payés (pas de durée minimale, décision du user : on avisera).
