# Deck Rograkh, Son of Rohgahh & Ardenn, Intrepid Archaeologist (cartes délicates)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Fil Opus ; les cartes simples sont traitées dans un autre fil.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 608.2e / 608.2h « create two tapped … tokens. If that creature is legendary, instead create two of those tokens that are tapped and attacking » : la créature de l'événement est jugée légendaire à la résolution ; seuls les jetons de la phrase retenue sont créés : Andúril, Flame of the West | R | `lecteurs/tete.ts` (condition `ifEventLegendary`, posée `not` sur la phrase remplacée), vérifiée dans `reducer-effets.ts` (`currentTypeLine`) | si la créature a quitté le champ de bataille, on lit sa ligne de type actuelle (imprimée) au lieu de ses dernières informations connues : diffère seulement si un effet la rendait légendaire | #59 |
| 508.4 / 506.3 jetons créés attaquants : le contrôleur choisit le joueur attaqué (pas forcément celui de la créature équipée) | P | `attackDefender` (`reducer-divers.ts`) | les planeswalkers et batailles ne sont pas proposés (écart déjà connu, commun à tous les jetons attaquants) | |
