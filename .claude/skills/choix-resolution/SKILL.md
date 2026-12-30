---
name: choix-resolution
description: Faire poser au joueur, pendant la résolution, un choix que le moteur faisait à sa place ou trop tôt (explorer, payer de l'énergie, manifest dread, joueur attaqué, ordre de cartes…) avec `askReplacementChoice`, puis adapter les tests au rejeu de l'action.
---

# Choix du joueur pendant la résolution (`askReplacementChoice`)

Brique utilisée par les PR 385, 388, 391, 393, 394 et 395. À utiliser quand un écart dit « le moteur choisit à la place du joueur », « le choix est fait au début de la résolution / à la mise sur la pile alors que la règle le place plus tard », ou quand un nouvel effet demande une décision au milieu de sa résolution (608.2). Compléter avec **moteur-motif** si la lecture change, puis **moteur-mesure**.

## Principe (`packages/core/src/replacement.ts`)

`askReplacementChoice(playerId, what, options, recommended, secret?)` renvoie l'`id` de l'option choisie, **de façon synchrone**, au point exact de la résolution :
- réponse déjà connue → elle est rendue ;
- réponse absente → lève `ReplacementChoiceNeeded` : `applyAction` (reducer.ts, haut du fichier) **annule l'action entière**, garde l'état d'avant et pose `g.replacementChoice` (question, options, `envelope` de l'action, réponses déjà données) ;
- le joueur répond par `{ type: "chooseReplacement", optionId }` : l'action est **rejouée depuis le début** avec la liste des réponses ; chaque question suivante reprend le même mécanisme ;
- hors d'une action du moteur (simulation, IA) : renvoie `recommended`. Les bots et le chrono prennent aussi `recommended` : choisir l'option la plus favorable ou la plus neutre.

Conséquences à respecter :
- **Déterminisme** : tout ce qui précède la question doit redonner le même résultat au rejeu (mêmes options, même ordre, ids stables). Pas d'aléa non graine, pas de compteur global.
- Une question par décision ; numéroter dans `what` quand il y en a plusieurs (« place 2 sur 5 »).
- `options` : ids courts et stables (`"yes"`/`"no"`, `"graveyard"`/`"keep"`, nombres en chaîne, ids de joueur). Libellés en français.
- `secret = true` quand les libellés révèlent des cartes cachées (manifest dread) : `viewFor` (view.ts) masque la question et les options aux autres joueurs.
- Supprimer l'ancien choix anticipé (option au début de la résolution, `cardChoice` préalable, clé de mémoire du type `exploreOwnerKey`) plutôt que de le doubler.

Exemples à copier : `spell-exec/jetons-marqueurs.ts` (explorer, manifest dread), `spell-exec/bibliotheque.ts` (payer {E} : nombre), `reducer-divers.ts` `arriverAttaquante` (ce qu'une créature attaque en arrivant), `askOrderByChoice` (ordre de cartes, une question par place).

## Tests (piège principal : le rejeu)

- Après une action qui pose la question : `expect(g.replacementChoice?.playerId)`, puis `act(g, joueur, { type: "chooseReplacement", optionId })`.
- **Ne rien vérifier sur l'état intermédiaire entre deux réponses** : rien n'est validé avant la dernière réponse. Vérifier après la dernière.
- Les boucles d'aide qui passent la priorité doivent s'arrêter sur `g.replacementChoice` (voir `resolveAll` de `test/argentum-helpers.ts`).
- Un id de carte mélangée dans la bibliothèque peut changer : vérifier par nom.
- Tester aussi l'option `recommended` (bot) et, si `secret`, la vue d'un autre joueur (`viewFor`).

## Fin de lot

Écart retiré de `docs/connaissances/ecarts.md` et de `docs/regles.md`, case cochée dans #231, note `changelog.d/<N>.md` (compétence **preparer-pr**).
