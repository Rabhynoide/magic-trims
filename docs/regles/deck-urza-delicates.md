# Deck Urza, Lord High Artificer (cartes délicates)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Fil Opus ; les cartes simples sont traitées dans un autre fil.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 707.10 / 707.10c « Copy target instant or sorcery spell, then return it to its owner's hand. You may choose new targets for the copy. » : Narset's Reversal | R | `lecteurs/copies.ts` : `copyStackSpell` (`newTargets`) puis `spellToZone` vers la main sur la même cible ; les cibles de la copie se choisissent à sa création, avant le renvoi | | #85 |
| 614.1a / 616.1 / 616.1f « If you would create one or more artifact tokens, instead create those tokens plus an additional Map token » (Worldwalker Helm), « … those tokens plus an additional 1/1 colorless Thopter artifact creature token with flying are created instead » (Stridehangar Automaton), Xorn | R | statique `tokenExtra` (`statics-lecture.ts`) ; `tokenCount` (`reducer-marqueurs.ts`, genre des jetons passé par chaque création, copies comprises : `copyTokenKind`) ; ordre avec les doublements au choix du joueur (`resolveReplacements`) ; jetons en plus créés par `createExtraTokens` (`reducer-degats.ts`), soumis à Divine Visitation / Jinnie Fay | | #65 |
| 611.2c / 613.1d / 613.4b « Artifacts you control become artifact creatures with base power and toughness 5/5 until end of turn » : Tezzeret the Seeker | R | `lecteurs/animation.ts` (motif « become … artifact creatures [with base power and toughness N/N] until end of turn »), `animate` avec filtre (objets fixés à la résolution) | | #69 |
| 613.1d « … onto the battlefield under your control. It's a Phyrexian in addition to its other types » : Portal to Phyrexia | R | `lecteurs/recherche.ts` : `fromGraveyard.becomes` (types de créature en plus, sans couleur) | | #69 |
