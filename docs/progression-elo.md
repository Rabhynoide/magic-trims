# Elo de la Campagne

Étape « Elo et classement » du mode Campagne (`docs/connaissances/mode-progression.md`). Code : `central/src/elo.ts` (calcul, fonctions pures), `progression.ts` (`verserGains`, `etat`, `classement`), réglages `ELO` dans `progression-reglages.ts`, formes `EloJoueur` / `VariationElo` / `LigneClassement` et `niveauConseille` dans `core/src/progression/compte.ts`. Aucun changement de règles : `ENGINE_VERSION` inchangée.

## Principe
- **Parties Campagne seulement** (tables du serveur, résultat déclaré par l'hôte). Le serveur calcule tout : l'appli ne propose jamais d'Elo. Départ à **1000**, plancher 100.
- **Provisoire** tant que le joueur a moins de **10 parties** (K = 40) ; ensuite K = 20.
- **Une partie n'est comptée qu'une fois** par joueur : table `prog_elo_parties` (clé partie + joueur), dans la même transaction que le versement des pièces (`prog_paiements`). Un nouvel envoi du résultat rend la variation déjà enregistrée sans rien recalculer.
- L'Elo mesure le joueur **et** ses decks (la collection grandit) : c'est voulu.

## Calcul à plusieurs
Chaque participant classé (humains avec un compte Campagne, bots) est comparé aux autres : un **vainqueur** (équipiers compris) a battu chaque perdant, un **perdant** a perdu contre chaque vainqueur ; deux équipiers ou deux perdants ne se comparent pas. Variation d'un humain = `K × Σ (résultat − attendu) ÷ (nombre d'adversaires de la table)`, avec `attendu = 1 / (1 + 10^((Elo adverse − Elo) / 400))`. À deux joueurs c'est l'Elo classique ; à quatre, une partie ne pèse pas trois fois plus et la somme des variations reste proche de zéro. Arrondi à l'entier.
- **Abandon = défaite** pour l'Elo (0 pièce). Raison : abandonner pour éviter de perdre des points serait sinon un moyen de protéger son score.
- **Sans vainqueur** (tous éliminés ensemble, ou partie arrêtée sans gagnant) : l'Elo ne bouge pas, la partie est comptée dans le nombre de parties.
- **Humains sans compte Campagne** à la table : ignorés (Elo inconnu), comme pour les pièces.
- **Bots** : Elo **fixe** par niveau (`ELO.niveauxBot`), jamais modifié ; ils comptent comme adversaires, et comme vainqueurs si un bot gagne (`ResultatCampagne.botsVainqueurs`). Valeurs **mesurées** le 26/12 (150 parties, `scripts/bots/classement.mts niveaux`, moteur 255 : facile 1000, moyen 1400, difficile 1490, expert 1490, marges de ± 150 à + 500 car facile n'a que 3 victoires) puis calées : Moyen (niveau par défaut) = 1000 = Elo de départ d'un joueur, donc facile 600, moyen 1000, difficile 1090, expert 1115. Difficile et Expert ne se départagent pas (34 % de victoires chacun) : expert = difficile + 25 pour garder l'ordre. À refaire quand le bot progressera.

## Bonus de victoire (300 / 400 / 500)
`calculerGain` utilise l'`ecartElo` de la victoire : **moyenne des Elo d'avant la partie des adversaires humains battus, moins l'Elo du vainqueur**. Les bots et les équipiers ne comptent pas ; sans adversaire humain classé, l'écart vaut 0 (tarif de base). Seuils inchangés : moins de 100 → 300, de 100 à 200 → 400, plus de 200 → 500. Jamais de malus (une défaite rapporte 100 quel que soit l'écart). Contre des bots seulement, le gain dépend du niveau (100 / 150 / 200 / 250), pas de l'Elo. Choix de la moyenne plutôt que du plus fort : à 3 joueurs ou plus, battre une table entière dont un seul adversaire est fort ne doit pas payer comme battre le plus fort seul.

## Niveau de bot conseillé (jamais imposé)
`niveauConseille(elo, niveauxBot)` : le niveau dont l'Elo est le plus proche (le plus faible en cas d'égalité). Le salon d'une partie Campagne affiche, pour l'hôte, le niveau conseillé, l'Elo du joueur, et le gain par niveau (« Bot moyen · 150 🪙 · conseillé ») ; le sélecteur est préréglé sur le conseillé tant que le joueur n'a pas choisi lui-même. L'état (`GET /api/campagne`) porte `elo`, `niveauxBot`, `gainsContreBot`. Limite : 4 niveaux seulement, un très bon joueur dépassera l'Expert.

## Classement
`GET /api/campagne/classement` : membres du **groupe** de la connexion (par compte Discord), ayant commencé la Campagne et joué au moins une partie, plus le joueur qui demande, triés par Elo (puis victoires, puis nom). Section « Classement » de l'espace Campagne (Elo provisoire marqué « ? »). L'écran de fin d'une partie Campagne affiche « Elo : avant → après (± n) » (`GainCampagne.elo`).

## Stockage
`prog_elo` (compte, Elo, parties, victoires), `prog_elo_parties` (partie, compte, avant, après, provisoire). Tables ajoutées par `CREATE TABLE IF NOT EXISTS` : rien à migrer ; `reinitialiser` les efface aussi. Les parties payées **avant** cette étape n'ont pas d'Elo (tout le monde part à 1000).

## Approximations
Pas de durée minimale de partie (un adversaire qui abandonne donne un gain d'Elo, comme de pièces) ; les revanches enchaînées comptent chacune ; Elo des bots provisoire.
