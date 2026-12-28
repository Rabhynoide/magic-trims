/** Types des effets : cibles, filtres, quantités, `Effect` et `SpellEffects` (réexportations ; le détail est dans `effects-types-*.ts`). */
export { type Target, type TargetSpec, expandTargetSpecs, fixerNombresDeCibles, targetGroup, multiTargetSpecs, specAt, apresSaut, cibleAuRang, ciblesParRang, rangCible, rangerCibles, rangsFiables, rangsValides, choisiesPourMot, cibleDuMot, depuis, placerCible, rangsDepuis, remplacerCible, type ResolutionCost } from "./effects-types-cibles.js";
export { type FilterThreshold, type GraveyardFilter, graveyardLabel, libelleSeuil, parseGraveyardTarget, type PermanentFilter, type ExchangeRelation, type SpellFilter } from "./effects-types-filtres.js";
export { type PlayerCount, type Amount, type BorneMv, type Quantity, type ThisWay, type Who, type FaceDownAs, type VillainWho, type VillainFacing } from "./effects-types-quantites.js";
export { type SanctionSauf } from "./effects-types-effets-5.js";
export { type Effect, type Duration, type SacrificeEtait, type Unless } from "./effects-types-condition.js";
export { type TokenSpec, type PreventTo, type ChosenSource, type PreventBy, type PreventPart, type SortSi, type AdditionalCost, type SpellEffects, type DigPick, type CopyExcept } from "./effects-types-sorts.js";
