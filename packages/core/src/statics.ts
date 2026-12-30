/**
 * Effets statiques des permanents : ce qu'ils changent tant qu'ils sont sur
 * le champ de bataille (mots-clés et bonus donnés par un équipement, une aura
 * ou à toutes ses créatures, réductions de coût, taille de main…).
 *
 * Ce module ne dépend que des types : le combat et les effets le consultent.
 */
import { CANT_BE_BLOCKED } from "./text.js";

export { CANT_ATTACK_YOU_ANY, installFilterHooks, type GraveyardReplace, parseGraveyardReplace, type StaticAbility, type BlockerMatch, type PermFilter, type CountSpec, type StaticCondition } from "./statics-types.js";
export { parseXValue, parseCount, quotedGrants, type SpellClass, parseFlashClasses, spellClassMatches } from "./statics-filtres.js";
export { parseStaticPair, parseStaticLine, parseStatics, parseCastWhen } from "./statics-lecture.js";
export { staticsOfData, graveyardStaticsOf, rawStaticsOf, seigneursDonnes, lostPrintedAbilities, devotionBonus, staticsOf, staticsOfKind, staticsOfOrEmblem, isCommandObject, commandObjectsOf, aStatiqueImprime } from "./statics-acces.js";
export { cardTypeLine, stateOf, isModified, matchesFilter, matchesFilterState, stateHasCreatureType, partagentUnType, typesDeCreature, typesDeCreatureDe, countAtLeast, countValue } from "./statics-comptage.js";
export { parseStaticCondition, isRingBearer, startingLifeOf, staticConditionHolds } from "./statics-conditions.js";
export { devourCount, marqueursDevores, marqueursDArrivee, marqueursDonnesAuSort, grantedTo, combatDuties, crewCost, abilityCostReduction, abilityCostReductionEach, equipCostRules, crewPower, playerKeywords, cantBeCountered, controls, legendRuleApplies, enterAsCopyOf, hasNoMaxHandSize, maxHandSizeOf, entersWithCounters, type MorphCost, morphInfo, faceUpCost, suspendInfo, hasSuspend, isSuspended, type KickerInfo, grantedSpellKeywords, hasReadAhead, handGrantedAbilities, graveyardGrantedAbilities, grantedFlashbackCost, grantedRetrace, mayExert, hasEnlist, casualtyPower } from "./statics-mots-cles.js";
export { harmonizeCost, limitesDeDegagement, kickConditionHolds, manaSpentHolds, manaSpentCondHolds, kickerInfo, squadCost, offspringCost, flashbackCompose, flashbackCost, disturbCost, escapeCost, escapeGranted, entersInstead, entersTapped, entersTappedForRad, entersPrepared, untapDuringOthers, doesntUntap, extraEnterCounters, enterAsByOthers, entersTappedByOthers, entersUntappedByOthers, type EntersTappedStatic, entersTappedStatic, entersUntappedChoice } from "./statics-couts-alternatifs.js";
export { capacitesIncontrables, motCleDeSortControle, prochainSortConvient } from "./statics-mots-cles.js";
export { activationsRestreintes, attacheInterdite, activationRestriction, cantLoseGame, cantWinGame, doubleLesMorts, protegeLaPartie, attackTaxFor, attackTaxPerCreature, combatTaxOn, blockTaxFor, castRestriction, mostPermanentsBan, castZoneRestriction, cantEnterFrom, landPlaysAllowed, cantPlayLands, flashAllowed, consumeFlashGrant, selfFlashCost, castWhenError, momentTient, castTimingRestriction, landsFromGraveyard, extraTurnSkippedBy, fouillable, noLoseAtZeroLife, playersCantGetCounters, countersForbiddenOn, drawsLimitedToOne, cantGainLife, lifeLossMultiplier, extraDiceFor, searchHijacker, costPaymentBarred } from "./statics-restrictions.js";
export { selfCostColored, consumeNextReductions, optionalLifeCosts, costReduction, costReductions, applyColoredReductions, type ColoredReduction, plotCostReduction, isCreatureSubtype, isChangeling, striveExtraCost, selfCostReduction, abilityCostMods, abilityKeywordOf, typeLineHasCreatureType, typesDeCreatureImprimes, sharesCreatureType, hasCreatureType } from "./statics-couts.js";
export { canAttackAsThoughHaste, playsTopRevealed, looksAtTop, donnesParLesAttaches, topPlayOption, graveyardPlayOption, coutsDeLaPermission, castOnlyFromGraveyard, abilitiesAsThoughHaste, greatestCommonTypeCount, mostCommonCreatureType, keywordAltCost, warpCost, warpFromGraveyard, impendingInfo, graveyardCounterCost, mutateTarget, madnessCost, prototypeInfo, aftermathFace, miracleCost, miracleCostFor, grantedAltCosts, sortOffert, plotCost, foretellCost, foretellCostFor, chooseTypeOf, typeChoisiEnCout, choosePlayersOf, chooseOptionsOf } from "./statics-zones-de-jeu.js";
export { type DamageSource, sourceLastKnown, chosenSourceMatches, resolveChosenSource, activeDamageRedirects, redirectApplies, modifyDamage, mayAssignAsUnblocked } from "./statics-degats.js";
export { insacrifiable, opponentSacrificeBlocked, sacrifiables, playerHasShroud, graveyardsUntargetable, playerHasHexproof, skipsDrawStep, creaturesCantAttack, cantAfterDoing, maxOneCreature, loyaltyActivationsAllowed, loyaltyExtraCost, loyaltyAtInstantSpeed, mayStayTapped, maxAttackersOnPlayer, type EvokeCost, printedEvoke, evokeOptions, colorsAmongPermanents, partySize, goadersOf, unlockReduction, counterRemovalLocked, spellTypeLineFor, everyCreatureTypeSpells, typesDonnesAuxSorts, isPrime, proliferateCount } from "./statics-divers.js";

export { CANT_BE_BLOCKED } from "./text.js";
