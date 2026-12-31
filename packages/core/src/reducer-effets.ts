import { joueurDeLEvenement } from "./joueur-evenement.js";
import { conditionTirage } from "./spell-exec/des-et-pieces.js";
import { regardRemplace } from "./remplacements-actifs.js";
import type { ObjetsVote } from "./effects-types-effets-10.js";
import { editCard, editCardOf } from "./etat-copie.js";
import { counterLabel } from "./counters.js";
import { CANT_BE_BLOCKED_BY_COLOR_OF_CHOICE, CANT_BE_BLOCKED_BY_COLOR_PREFIX, HEXPROOF_COLOR_OF_CHOICE, PROTECTION_COLOR_OF_CHOICE, PROTECTION_CHOSEN_COLOR, HEXPROOF_CHOSEN_COLOR } from "./text.js";
import { isActivePlayer, areTeammates } from "./modes.js";
import { cibleRepond, depuis, isLegalTarget, matchesPermanent, spellEffectsOf, typeLineMatches, type Effect, type SpellEffects, type Target, type Who, type VillainWho, type VillainFacing, type DigPick } from "./effects.js";
import { countValue, isSuspended, staticConditionHolds, kickConditionHolds, manaSpentCondHolds, staticsOf, staticsOfKind, cardTypeLine, isCreatureSubtype, hasCreatureType } from "./statics.js";
import { COULEURS_EN_TOUTES_LETTRES, withEffectSource, parseTypeLine } from "./layers.js";
import { askReplacementChoice } from "./replacement.js";
import { sortSurLaPile } from "./spell-exec/copies-sorts.js";
import { colorsOf, creatureStats, forceHorsJeu, hasKeyword, isCreature, objectInfo, type CombatKeyword } from "./combat.js";
import { type CardInstance, type CardInstanceId, type GameState, type PlayerId, type PlayerState } from "./types.js";
import { countThisWay, debutDesCibles, makeEffectContext, type EffectContext, type EffectState, type MoveRecord } from "./spell-exec/context.js";
import { V } from "./reducer-variables.js";
import { currentTypeLine } from "./reducer-mana.js";
import { nommer, substituerNom } from "./spell-exec/noms.js";
import { EFFECT_FAMILIES, opponentsOf, withLiensDeVie } from "./reducer-degats.js";
import { cleActivation, noteAbilityResolution } from "./reducer-sorts.js";
import type { TriggeredAbility } from "./triggers-lancer.js";
import { lastKnownMatches } from "./trigger-pieces.js";
import { statsConnues } from "./triggers-si.js";
import { cardName, defendingPlayerOf, drawFirstCount, log, plural } from "./reducer-divers.js";
import { moveCardTo } from "./reducer-zones.js";
import { addRevealed, emit, shuffleLibrary } from "./reducer-instances.js";
import { dureeAImposer } from "./duree-imposee.js";
import { appliquerJusquA, appliquerTantQue } from "./spell-exec/tant-que.js";
import { conditionDessus } from "./spell-exec/dessus.js";
import { PROLIFERATE_PLAYER } from "./reducer-cibles.js";
import { hasDesignation } from "./reducer-marqueurs.js";

/** Outil de contrôle (`scripts/aller-retour/effets-muets.mts`) : entoure l'exécution de chaque effet ; jamais posé pendant une partie. */
export const observation: { effet?: (g: GameState, resolution: EffectState, source: CardInstance, effet: Effect, executer: () => void) => void } = {};

/**
 * `tranche` : la résolution même du sort ou de la capacité (et non des effets imbriqués). Elle reprend après les effets déjà
 * appliqués (`source.pause`) et, avec `jusqua`, s'arrête avant l'effet de cet index en gardant son état (608.2c).
 */
export function applySpellEffects(g: GameState, source: CardInstance, effects: Effect[], targets: Target[], legal: boolean[], tranche?: { jusqua?: number }): void {
  const previous = V.countersActor;
  const previousTrigger = V.resolvingTriggerController;
  const scissions = V.scissions;
  V.scissions ??= new Map();
  V.countersActor = source.controllerId;
  V.resolvingTriggerController = source.ability && !source.ability.activated ? source.controllerId : undefined;
  try {
    withEffectSource(g.cardData[source.cardId]?.name, () => applySpellEffectsInner(g, source, effects, targets, legal, tranche));
  } finally {
    V.countersActor = previous;
    V.resolvingTriggerController = previousTrigger;
    V.scissions = scissions;
  }
}

/** Ce qui lie une carte exilée à l'effet qui l'a exilée. */
const LIENS_D_EXIL = ["exiledUntilLeaves", "exiledUntilLeavesFrom", "exiledUntilMonarch", "exiledWith", "exiledWithMoves", "exiledBy", "castPermission"] as const;

/** 712.21c, 730.3c : un permanent fusionné exilé par l'effet : ses autres cartes reçoivent les mêmes liens que la première. */
function lierLesAutresCartes(g: GameState, exiledThisWay: CardInstanceId[]): void {
  for (const [id, { zone, autres }] of V.scissions ?? []) {
    const lead = g.cards[id];
    if (zone !== "exile" || lead?.zone !== "exile") continue;
    for (const autre of autres) {
      if (g.cards[autre]?.zone !== "exile") continue;
      const c = editCard(g, autre);
      for (const k of LIENS_D_EXIL) if (lead[k] !== undefined && c[k] === undefined) Object.assign(c, { [k]: structuredClone(lead[k]) });
      if (exiledThisWay.includes(id) && !exiledThisWay.includes(autre)) exiledThisWay.push(autre);
    }
  }
}


/**
 * 609.7a : les objets qu'un joueur peut choisir comme source de blessures : permanents, sorts sur la pile, objets cités par un objet
 * de la pile (source d'une capacité, cibles, objet de l'événement) ou attendus par une capacité retardée (même s'ils ont changé de zone),
 * et objets face visible de la zone de commandement (commandants, emblèmes).
 */
export function damageSourceCandidates(g: GameState): CardInstanceId[] {
  const out = new Set<CardInstanceId>();
  const add = (id: CardInstanceId | undefined) => {
    const c = id ? g.cards[id] : undefined;
    if (c && !c.ability) out.add(c.instanceId);
  };
  for (const pid of g.turnOrder) for (const id of g.players[pid]!.zones.battlefield) add(id);
  for (const id of g.stack) {
    const c = g.cards[id];
    if (!c) continue;
    if (!c.ability) add(id);
    else {
      add(c.ability.sourceId);
      add(c.ability.eventCardId);
    }
    for (const t of c.targets ?? []) if (t.kind === "card") add(t.id);
  }
  for (const d of g.delayedTriggers ?? []) {
    add(d.cardId);
    for (const id of d.cardIds ?? []) add(id);
  }
  for (const pid of g.turnOrder) for (const id of g.players[pid]!.zones.command) if (!g.cards[id]?.faceDown) add(id);
  return [...out];
}


/** 615.8 : les blessures infligées pendant `run` forment un seul événement (« la prochaine fois » vaut pour tous ses destinataires). */
export function withDamageEvent<T>(g: GameState, run: () => T, numero?: number): T {
  const previous = g.damageEvent;
  const previousBatch = g.zoneBatch;
  // `numero` : la suite d'un événement déjà commencé (`Effect.ensemble`).
  if (numero === undefined) g.damageEventSeq = (g.damageEventSeq ?? 0) + 1;
  g.damageEvent = numero ?? g.damageEventSeq!;
  // 603.10a : les permanents qui partent pendant ce même événement partent en même temps.
  g.zoneBatch = g.damageEvent;
  try {
    return run();
  } finally {
    if (previous === undefined) delete g.damageEvent;
    else g.damageEvent = previous;
    if (previousBatch === undefined) delete g.zoneBatch;
    else g.zoneBatch = previousBatch;
  }
}


/** Les départs faits par `run` sont simultanés (603.10a) ; un lot déjà ouvert est gardé. */
export function withZoneBatch<T>(g: GameState, run: () => T): T {
  if (g.zoneBatch !== undefined) return run();
  g.damageEventSeq = (g.damageEventSeq ?? 0) + 1;
  g.zoneBatch = g.damageEventSeq;
  try {
    return run();
  } finally {
    delete g.zoneBatch;
  }
}


/** 603.10a : le numéro du lot de départs simultanés en cours ; hors d'un lot, chaque départ a le sien. */
export function zoneBatchOf(g: GameState): number {
  if (g.zoneBatch !== undefined) return g.zoneBatch;
  g.damageEventSeq = (g.damageEventSeq ?? 0) + 1;
  return g.damageEventSeq;
}


/** `Effect.ifObjet` : l'objet tel qu'il est ; parti, sa dernière information connue (608.2h). */
function conditionObjet(c: EffectContext, si: NonNullable<Effect["ifObjet"]>): boolean {
  const { g, source, caster } = c;
  const verifier = (): boolean => {
    const src = source.ability ? g.cards[source.ability.sourceId] : source;
    const id = si.de === "hote" ? src?.attachedTo : (source.ability?.eventCardId ?? src?.instanceId);
    const objet = id ? g.cards[id] : undefined;
    if (!objet) return false;
    if (si.force) {
      const a = statsConnues(g, objet) ?? source.ability?.eventStats;
      const b = statsConnues(g, src);
      return !!a && !!b && (si.force === "plus" ? a.power > b.power : a.power < b.power);
    }
    if (!si.filtre) return true;
    if (objet.zone === "battlefield") return matchesPermanent(g, objet, si.filtre, caster.id);
    const lk = objet.lastKnown;
    return !!lk && lastKnownMatches(g, { ...lk, cardId: objet.instanceId, dataId: objet.cardId, faceIndex: objet.faceIndex, isToken: !!objet.isToken }, si.filtre, caster.id);
  };
  return ((c.state.condNotes ??= {})[si.note] ??= verifier()) !== !!si.non;
}

/** Les conditions de l'effet `at` (« if … ») sont-elles remplies à ce moment de la résolution ? */
function effetALieu(c: EffectContext, effects: Effect[], at: number): boolean {
  const { g, source, x, caster, self, card, controlledMatching } = c;
  const effect = effects[at]!;
  if (effect.ifActivations !== undefined) {
    // 608.2 : les activations de ce tour comptent toutes, même celles dont la capacité a été contrecarrée ou attend encore sur la pile.
    const src = source.ability ? g.cards[source.ability.sourceId] : undefined;
    const cle = cleActivation(source.ability?.index ?? -1, source.ability?.grantedText);
    if (!src || src.activationsDuTour?.turn !== g.turn.number || src.activationsDuTour.indices.filter((i) => i === cle).length < effect.ifActivations) return false;
  }
  if (effect.ifXAtLeast !== undefined && x < effect.ifXAtLeast) return false;
  if (effect.ifCond) {
    const tient = () => staticConditionHolds(g, effect.ifCond!, source.ability ? (g.cards[source.ability.sourceId] ?? source) : source);
    // 608.2c : « Otherwise » et la suite de la phrase gardent la réponse donnée au premier effet, même s'il a changé la partie.
    const reponse = effect.condNote === undefined ? tient() : ((c.state.condNotes ??= {})[effect.condNote] ??= source.condLancement?.[effect.condNote] ?? tient());
    if (reponse === !!effect.condNon) return false;
  }
  if (effect.ifJoueur && !(c.eventPlayer && staticConditionHolds(g, effect.ifJoueur, { ...(source.ability ? (g.cards[source.ability.sourceId] ?? source) : source), controllerId: c.eventPlayer.id }))) return false;
  if (effect.ifEventPower !== undefined) {
    const ev = source.ability?.eventCardId ? g.cards[source.ability.eventCardId] : undefined;
    const force = !ev ? undefined : ev.zone === "stack" ? forceHorsJeu(g, ev) : ev.zone !== "battlefield" ? (ev.lastKnown?.stats?.power ?? forceHorsJeu(g, ev)) : isCreature(g, ev) ? creatureStats(g, ev).power : undefined;
    if ((force !== undefined && force >= effect.ifEventPower.min) === !!effect.ifEventPower.not) return false;
  }
  if (effect.ifEventSpellMv) {
    const id = source.ability?.eventCardId;
    const record = id ? c.caster.castHistory?.spells.find((r) => r.cardId === id) : undefined;
    const copie = sortSurLaPile(g, source.ability, id);
    // Magecraft : une copie de sort n'est pas dans l'historique des sorts lancés ; sa valeur de mana est celle de l'objet sur la pile (202.3e).
    const mv = record?.manaValue ?? (copie ? objectInfo(g, copie).manaValue : undefined);
    const { min, max } = effect.ifEventSpellMv;
    if (mv === undefined || (min !== undefined && mv < min) || (max !== undefined && mv > max)) return false;
  }
  if (effect.ifEventLegendary) {
    // 608.2h : la créature encore sur le champ de bataille (même objet) est lue telle qu'elle est ; partie, sa dernière information connue.
    const ab = source.ability;
    const ev = ab?.eventCardId ? g.cards[ab.eventCardId] : undefined;
    const same = !!ev && ev.zone === "battlefield" && (ab?.eventCardMoves === undefined || (ev.moves ?? 0) === ab.eventCardMoves);
    const typeLine = !ev ? undefined : same ? currentTypeLine(g, ev) : (ev.lastKnown?.typeLine ?? currentTypeLine(g, ev));
    if (typeLine === undefined || /\bLegendary\b/.test(typeLine) === !!effect.ifEventLegendary.not) return false;
  }
  if (effect.ifEventEst) {
    const { sousType, couleurs, nbCouleurs, not } = effect.ifEventEst;
    const ab = source.ability;
    const ev = ab?.eventCardId ? g.cards[ab.eventCardId] : undefined;
    if (!ev) return false;
    const present = ev.zone === "battlefield";
    const ligne = present ? currentTypeLine(g, ev) : (ev.lastKnown?.typeLine ?? currentTypeLine(g, ev));
    const siennes = () => (present ? colorsOf(g, ev) : (ev.lastKnown?.colors ?? colorsOf(g, ev)));
    const est = (!nbCouleurs || siennes().length >= nbCouleurs) && (!sousType || new RegExp(`\\b${sousType}\\b`).test(ligne)) && (!couleurs || siennes().some((k) => couleurs.includes(k)));
    if (est === !!not) return false;
  }
  if (effect.ifEtait && !!source.ability?.eventEtait?.[JSON.stringify(effect.ifEtait.filtre)] === !!effect.ifEtait.non) return false;
  if (effect.ifDesignation) {
    const d = effect.ifDesignation;
    const has = hasDesignation(g, caster, d.which);
    if (has === !!d.not) return false;
  }
  if (effect.ifExces && V.excessDamage <= 0) return false;
  if (effect.siBlesse && c.state.dealt <= 0) return false;
  if (effect.saufDetacheDe && c.ability?.detacheDe?.includes(effect.saufDetacheDe)) return false;
  const cibleEst = (is: NonNullable<Effect["ifTargetIs"]>): boolean => {
    if (is.blesse && c.state.dealt <= 0) return false;
    if (is.toi) return !!c.legal[is.target] && c.targets[is.target]?.kind === "player" && (c.targets[is.target] as { id: string }).id === caster.id;
    if (is.joueur) return !!c.legal[is.target] && c.targets[is.target]?.kind === "player";
    if (is.sansManaDepense) {
      const t = c.targets[is.target];
      const sort = t?.kind === "card" ? g.cards[t.id] : undefined;
      return !!sort && (sort.manaSpentCast ?? "").length === 0;
    }
    // Une cible partie (ou un jeton disparu) compte telle qu'elle était au début de la résolution ; une cible illégale n'est pas touchée (608.2b).
    if (is.controlee) return !!c.legal[is.target] && c.debut.controleurs[is.target] === caster.id;
    const back = card(is.target);
    // Un jeton renvoyé ou exilé cesse d'exister (111.7) : il compte tel qu'il était.
    if (is.jeton) return !!c.legal[is.target] && c.debut.jetons[is.target] === true;
    if (is.intacte) return !!c.legal[is.target] && c.debut.blessees[is.target] === false;
    if (is.partie) return !!c.legal[is.target] && c.debut.blessees[is.target] !== undefined && back?.zone !== "battlefield";
    if (is.nomPartage && !(back?.zone === "battlefield" && matchesPermanent(g, back, { types: [], notTypes: [], nomPartage: true }, caster.id))) return false;
    if (is.filtre && !(back?.zone === "battlefield" && matchesPermanent(g, back, is.filtre, caster.id))) return false;
    if (is.tapped && !(back?.zone === "battlefield" && back.tapped)) return false;
    if (back && is.color && !colorsOf(g, back).includes(is.color)) return false;
    if (!back || (is.subtype && !hasCreatureType(g, back, is.subtype))) return false;
    if (is.cardType && !new RegExp(`\\b${is.cardType}\\b`, "i").test(cardTypeLine(g, back))) return false;
    if (is.keyword && !hasKeyword(g, back, is.keyword as CombatKeyword)) return false;
    if (is.minPower !== undefined && (back.zone !== "battlefield" || creatureStats(g, back).power < is.minPower)) return false;
    if (is.maxStat) {
      const info = c.debut.infos[is.target];
      const valeur = is.maxStat.stat === "manaValue" ? c.debut.valeurs[is.target] : info?.[is.maxStat.stat];
      if (valeur === undefined) return false;
      const seuil = c.amountOf(is.maxStat.amount);
      const ok = { le: valeur <= seuil, lt: valeur < seuil, ge: valeur >= seuil, gt: valeur > seuil, eq: valeur === seuil }[is.maxStat.cmp ?? "le"];
      if (!ok) return false;
    }
    if (is.minCounters && (back.zone !== "battlefield" || (back.counters[is.minCounters.kind] ?? 0) < is.minCounters.atLeast)) return false;
    return true;
  };
  if (effect.ifTargetIs?.etat) {
    const { target, etat, not } = effect.ifTargetIs;
    if (!c.legal[target]) return false;
    const la = card(target);
    const est = !etat.avant && la?.zone === "battlefield" ? cibleRepond(g, etat, c.targets[target]!, caster.id, source.instanceId) : c.debut.etats?.[JSON.stringify(effect.ifTargetIs.etat) + target];
    if (!!est === !!not) return false;
  } else if (effect.ifTargetIs?.not) {
    const { not: _not, ...est } = effect.ifTargetIs;
    if (cibleEst(est)) return false;
  } else if (effect.ifTargetIs && !cibleEst(effect.ifTargetIs)) return false;
  if (effect.ifControls && controlledMatching(effect.ifControls.filter).filter((p) => !(effect.ifControls!.another && p.instanceId === source.instanceId)).length < effect.ifControls.atLeast !== !!effect.ifControls.not) return false;
  if (effect.ifGraveyard) {
    const need = effect.ifGraveyard;
    // Délire, « mana values among cards in your graveyard » : nombre de types ou de valeurs de mana différents (205.2a) ; sinon nombre de cartes du filtre.
    const n = need.distinct
      ? countValue(g, need.distinct === "cardTypes" ? { kind: "graveyardTypes" } : { kind: "cards", zones: ["graveyard"], whose: "you", card: {}, measure: "distinctMv" }, { ...source, controllerId: caster.id })
      : caster.zones.graveyard.filter((id) => need.types[need.anyOf ? "some" : "every"]((t) => new RegExp(`\\b${t}\\b`, "i").test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? ""))).length;
    if (n < need.atLeast !== !!need.not) return false;
  }
  if (effect.siImpossible && !c.state.impossible?.length) return false;
  if (effect.ifSelfNoCounters && (self?.counters[effect.ifSelfNoCounters] ?? 0) > 0) return false;
  if (effect.ifSelfDealtAtLeast !== undefined) {
    const d = self?.damageDealtTurn;
    if (!self || !d || d.turn !== g.turn.number || d.moves !== (self.moves ?? 0) || d.amount < effect.ifSelfDealtAtLeast) return false;
  }
  if (effect.ifExiledWithDistinctMv !== undefined) {
    const holder = c.ability?.sourceId ?? source.instanceId;
    const mvs = new Set(Object.values(g.cards).filter((x) => x.zone === "exile" && x.exiledWith === holder).map((x) => g.cardData[x.cardId]?.manaValue ?? 0));
    if (mvs.size < effect.ifExiledWithDistinctMv) return false;
  }
  // Treasure Map : la condition est vérifiée une fois, avant « remove those counters » (les effets suivants de la même phrase la gardent).
  if (effect.ifSelfCounters) {
    const holder = effect.ifSelfCounters.event ? (c.ability?.eventCardId ? g.cards[c.ability.eventCardId] : undefined) : self;
    c.state.selfCountersHeld ??= holder?.zone === "battlefield" && (holder.counters[effect.ifSelfCounters.kind] ?? 0) >= effect.ifSelfCounters.atLeast;
    if (!c.state.selfCountersHeld) return false;
  }
  if (effect.ifTargetType) {
    const was = card(effect.ifTargetType.target);
    // Forge of Heroes : un permanent est vu avec ses types actuels (couches) ; une carte hors du champ, avec ses types imprimés.
    const typeLine = was?.zone === "battlefield" ? currentTypeLine(g, was) : (was ? (g.cardData[was.cardId]?.typeLine ?? "") : "");
    if (!was || !new RegExp(`\\b${effect.ifTargetType.type}\\b`, "i").test(typeLine)) return false;
  }
  if (effect.ifThisWay) {
    c.state.current = effects.indexOf(effect);
    if ((countThisWay(c.state, effect.ifThisWay, c.ability?.sourceId ?? source.instanceId, caster.id) === 0) !== !!effect.ifThisWay.aucune) return false;
  }
  if (effect.ifTop && !conditionDessus(c, effect, effect.ifTop, at)) return false;
  if (effect.ifExiledSubtype && !(c.state.exiledThisWay ?? []).some((id) => g.cards[id] && hasCreatureType(g, g.cards[id]!, effect.ifExiledSubtype!))) return false;
  // Addendum : le sort se résout dans l'étape où il a été lancé ; une phase principale de son lanceur.
  if (effect.ifOpponentCast) {
    const wanted = effect.ifOpponentCast.colors;
    const cast = opponentsOf(g, caster.id).some((o) => (o.castHistory?.turn === g.turn.number ? o.castHistory.spells : []).some((r) => r.colors.some((c) => wanted.includes(c))));
    if (!cast) return false;
  }
  if (!kickConditionHolds(source, effect)) return false;
  if (effect.ifFlip && c.state.flipWon !== (effect.ifFlip === "win")) return false;
  if (effect.ifTirage && !conditionTirage(c, effect.ifTirage)) return false;
  if (c.state.noEffect) return false;
  if (effect.ifFlipsWon !== undefined && (c.state.flipLost || (c.state.flipsWon ?? 0) < effect.ifFlipsWon)) return false;
  if (effect.ifPaid === true && !c.state.optionalDone) return false;
  if (effect.ifSacrificedCommander && !c.state.sacrificedCommander) return false;
  if (effect.type === "pumpAttached" && typeof effect.x?.amount === "object" && "q" in effect.x.amount && "resolutions" in effect.x.amount.q) c.state.resolutionNumber ??= noteAbilityResolution(g, c.ability);
  if (effect.ifFirstResolution !== undefined || effect.ifNthResolution !== undefined) {
    c.state.resolutionNumber ??= noteAbilityResolution(g, c.ability);
    if (effect.ifFirstResolution !== undefined && (c.state.resolutionNumber === 1) !== effect.ifFirstResolution) return false;
    // Nissa, Resurgent Animist : « if this is the second time this ability has resolved this turn ».
    if (effect.ifNthResolution !== undefined && c.state.resolutionNumber !== effect.ifNthResolution) return false;
  }
  if (effect.ifRangResolution) {
    c.state.resolutionNumber ??= noteAbilityResolution(g, c.ability);
    if (effect.ifRangResolution.rangs.includes(c.state.resolutionNumber) === !!effect.ifRangResolution.non) return false;
  }
  if (effect.ifObjet && !conditionObjet(c, effect.ifObjet)) return false;
  if (effect.ifPaid === false && c.state.optionalDone) return false;
  // Amped Raptor : le sort qui est devenu ce permanent a été lancé depuis la main (noté ce tour dans l'historique des sorts lancés).
  if (effect.ifCastFromHand && !(c.ability ? caster.castHistory?.turn === g.turn.number && caster.castHistory.spells.some((r) => r.cardId === c.ability!.sourceId && r.fromHand) : source.castFromHand)) return false;
  // Delayed Blast Fireball : le sort (ou le permanent source) a été lancé depuis l'exil, ou non (`false`, phrase remplacée par « instead »).
  if (effect.ifCastFromExile !== undefined && !!(source.ability ? g.cards[source.ability.sourceId] : source)?.castFromExile !== effect.ifCastFromExile) return false;
  // « If the sacrificed creature was a Human, … » : l'objet sacrifié pour le coût, tel qu'il était (608.2h).
  if (effect.ifSacrificed) {
    const { type, parmi, color, legendary, suspected, not } = effect.ifSacrificed;
    const etait = source.ability?.sacrificedStats ?? source.sacrificedStats;
    const oui = !!etait && (!type || new RegExp(`\\b${type}\\b`).test(etait.typeLine ?? "") || !!etait.typesCreature?.includes(type)) && (!parmi || parmi.some((t) => new RegExp(`\\b${t}\\b`).test(etait.typeLine ?? "") || !!etait.typesCreature?.includes(t))) && (!color || !!etait.colors?.includes(color)) && (!legendary || /\bLegendary\b/.test(etait.typeLine ?? "")) && (!suspected || !!etait.suspected);
    if (oui === !!not) return false;
  }
  if (effect.ifCastFromGraveyard !== undefined && !!(source.ability ? g.cards[source.ability.sourceId] : source)?.castFromGraveyard !== effect.ifCastFromGraveyard) return false;
  // Uro : « sacrifice it unless it escaped » (702.138c) : la source (le permanent de la capacité) s'est échappée ou non.
  if (effect.ifEscaped !== undefined && !!(source.ability ? g.cards[source.ability.sourceId] : source)?.escaped !== effect.ifEscaped) return false;
  if (effect.ifVote?.min !== undefined) return (c.state.votes?.[effect.ifVote.option] ?? 0) >= effect.ifVote.min;
  if (effect.ifVote) {
    const votes = c.state.votes ?? {};
    const mine = votes[effect.ifVote.option] ?? 0;
    const best = Math.max(0, ...Object.values(votes));
    const others = Object.entries(votes).filter(([o]) => o !== effect.ifVote!.option);
    const most = others.every(([, n]) => n < mine);
    const tied = Object.values(votes).filter((n) => n === best).length > 1;
    if (!most && !(effect.ifVote.tie && tied)) return false;
  }
  if (effect.ifClash && c.state.clashWon !== (effect.ifClash === "win")) return false;
  if (effect.ifRoll && (c.state.dieRoll === undefined || c.state.dieRoll < effect.ifRoll.min || c.state.dieRoll > effect.ifRoll.max)) return false;
  if (effect.ifDiceFace && (c.state.diceResults ?? []).filter((r) => r === effect.ifDiceFace!.face).length !== effect.ifDiceFace.times) return false;
  if (effect.ifSelfPower) {
    const me = g.cards[source.ability?.sourceId ?? source.instanceId];
    const power = me ? creatureStats(g, me).power : 0;
    if ((effect.ifSelfPower.max !== undefined && power > effect.ifSelfPower.max) || (effect.ifSelfPower.over !== undefined && power <= effect.ifSelfPower.over)) return false;
  }
  if (effect.ifEventHasCounter) {
    const ev = g.cards[source.ability?.eventCardId ?? ""];
    if (((ev?.counters[effect.ifEventHasCounter.kind] ?? 0) > 0) === !!effect.ifEventHasCounter.not) return false;
  }
  if (effect.ifEventPlayerRad) {
    c.state.eventPlayerRad ??= (g.players[source.ability?.eventPlayerId ?? ""]?.counters.rad ?? 0) > 0;
    if (c.state.eventPlayerRad !== (effect.ifEventPlayerRad === "some")) return false;
  }
  if (effect.ifEventPlayerMost) {
    const de = (id: string) => (effect.ifEventPlayerMost === "life" ? g.players[id]!.life : effect.ifEventPlayerMost === "hand" ? g.players[id]!.zones.hand.length : g.players[id]!.zones.battlefield.filter((k) => /\bLand\b/.test(currentTypeLine(g, g.cards[k]!))).length);
    const evId = source.ability?.eventPlayerId;
    if (!evId || !g.players[evId] || g.turnOrder.some((id) => id !== evId && !g.players[id]!.hasConceded && de(id) >= de(evId))) return false;
  }
  if (effect.ifEventAmount && (source.ability?.eventAmount ?? 0) < effect.ifEventAmount.min) return false;
  if (effect.ifEventToken && !source.ability?.eventWasToken) return false;
  if (effect.ifKicked === false && source.kicked) return false;
  // « If {W}{U} was spent to cast ~ », Adamant, Opus : le mana dépensé pour le sort source, ou pour le sort de l'événement (601.2h).
  if (effect.ifManaSpent) {
    const spell = effect.ifManaSpent.of === "event" ? g.cards[source.ability?.eventCardId ?? ""] : source.ability ? g.cards[source.ability.sourceId] : source;
    // « if mana from a Treasure was spent to activate this ability » : le mana de l'activation, noté sur la capacité.
    const origin = effect.ifManaSpent.of === "ability" ? source.ability?.originSpent : spell?.originSpentCast;
    if (!manaSpentCondHolds(spell?.manaSpentCast, spell?.snowSpentCast, effect.ifManaSpent, origin)) return false;
  }
  // Cadeau (702.174k) : promis en lançant le sort (ou le permanent source de la capacité).
  const giftTo = source.ability ? g.cards[source.ability.sourceId]?.giftTo : source.giftTo;
  if (effect.ifGift === true && !giftTo) return false;
  if (effect.ifGift === false && giftTo) return false;
  // Coût supplémentaire facultatif payé en lançant le sort (ou le permanent source de la capacité).
  if (effect.ifExtra !== undefined && !!(source.ability ? (source.ability.extraPaid ?? g.cards[source.ability.sourceId]?.extraPaid) : source.extraPaid) !== effect.ifExtra) return false;
  // Le sort lui-même, ou le permanent source d'une capacité (« if this creature's spectacle cost was paid »).
  const lance = source.ability ? g.cards[source.ability.sourceId] : source;
  const castAltOf = effect.ifCastAltThisTurn && lance?.castAltTurn !== g.turn.number ? undefined : lance?.castAlt;
  if (typeof effect.ifCastAlt === "string" && castAltOf !== effect.ifCastAlt) return false;
  if (typeof effect.ifCastAlt === "object" && castAltOf === effect.ifCastAlt.not) return false;
  // Addendum (« if you cast this spell during your main phase ») : la pile ne change pas d'étape, l'étape de la résolution est celle du lancement.
  const mainPhase = isActivePlayer(g, caster.id) && (g.turn.step === "main1" || g.turn.step === "main2");
  if (effect.ifMainPhase === true && !mainPhase) return false;
  if (effect.ifMainPhase === false && mainPhase) return false;
  return true;
}

/**
 * 608.2c : les effets sont appliqués dans l'ordre du texte. Avant de poser le choix de l'effet `index`, ceux qui le précèdent
 * ont lieu, et ses conditions sont lues après eux. Rend faux si l'effet n'aura pas lieu : rien à demander.
 */
export function avancerJusqua(g: GameState, card: CardInstance, effects: Effect[], targets: Target[], legal: boolean[], index: number): boolean {
  if ((card.pause?.avant ?? -1) < index) applySpellEffects(g, card, effects, targets, legal, { jusqua: index });
  const c = makeEffectContext(g, card, effects, targets, legal, card.pause!.etat);
  const lieu = withEffectSource(g.cardData[card.cardId]?.name, () => effetALieu(c, effects, index));
  card.pause = { ...card.pause!, etat: c.state };
  return lieu;
}

/**
 * Une résolution est interrompue par un choix (608.2c, 608.2g) : personne ne reçoit la priorité, donc pas d'actions d'état (704.3) et les
 * capacités déclenchées attendent pour aller sur la pile (603.3).
 */
export function enResolution(g: GameState): boolean {
  if (g.pendingCast?.stackBefore) return true;
  return g.stack.some((id) => {
    const c = g.cards[id];
    return !!c && (!!c.cardChoice || (!!c.scry && !c.scry.done));
  });
}

function applySpellEffectsInner(g: GameState, source: CardInstance, effects: Effect[], targets: Target[], legal: boolean[], tranche?: { jusqua?: number }): void {
  const pause = tranche ? source.pause : undefined;
  // « choose a card name … cards with that name » : les effets suivants reçoivent le nom une fois choisi (`substituerNom`), sur une copie de la liste.
  if (effects.some((e) => e.type === "nommer" || e.type === "prendreNom")) effects = pause?.etat.nomChoisi !== undefined ? effects.map((e) => substituerNom(e, pause.etat.nomChoisi!)) : [...effects];
  const c = makeEffectContext(g, source, effects, targets, legal, pause?.etat);
  c.principal = !!tranche;
  const { caster } = c;
  let rerolls = 0;
  let repeats = 0;
  V.excessDamage = pause?.exces ?? 0;
  const fin = tranche?.jusqua ?? effects.length;
  for (let at = pause?.avant ?? 0; at < fin; at++) {
    const effect = effects[at]!;
    if (effect.suite) V.lot++;
    if (!effetALieu(c, effects, at)) continue;
    c.state.current = effects.indexOf(effect);
    if (effect.type === "villainousChoice") continue;
    // 706.3c : « You may roll again » : le même dé (mêmes modificateurs), puis la table est relue.
    if (effect.type === "rollAgain") {
      const roll = effects.slice(0, at).map((e) => e.type).lastIndexOf("rollDie");
      if (roll < 0) continue;
      const again = !effect.optional || askReplacementChoice(caster.id, `${c.sourceName} : relancer le dé ?${rerolls > 0 ? ` (relance ${rerolls + 1})` : ""}`, [{ id: "yes", label: "Relancer" }, { id: "no", label: "Ne pas relancer" }], "yes") === "yes";
      if (!again) continue;
      rerolls++;
      at = roll - 1;
      continue;
    }
    // Grist, the Hunger Tide : « … and repeat this process » : on reprend à l'effet `from`, avec un journal de déplacements neuf
    // (la condition « milled this way » ne regarde que la nouvelle meule). Garde-fou contre une boucle sans fin.
    if (effect.type === "repeatProcess") {
      if (++repeats > 1000) continue;
      V.lot++;
      for (let i = effect.from; i < effects.length; i++) {
        if (c.state.moves[i]) c.state.repetees = [...(c.state.repetees ?? []), ...c.state.moves[i]!];
        delete c.state.moves[i];
      }
      at = effect.from - 1;
      continue;
    }
    if (effect.type === "nommer" || effect.type === "prendreNom") {
      const nom = nommer(c, effect);
      for (let i = at + 1; i < effects.length; i++) effects[i] = substituerNom(effects[i]!, nom);
      continue;
    }
    const chosen = withChosenProtection(g, effect, caster.id, source);
    const run = () => {
      const outer = V.moveJournal;
      const journal: MoveRecord[] = [];
      V.moveJournal = journal;
      try {
        // 615.8 : les blessures d'un même effet sont simultanées (« deals 2 damage to each creature »).
        withLiensDeVie(g, () => withDamageEvent(g, () => {
          c.state.evenement = g.damageEvent!;
          const applique = () => {
            for (const family of EFFECT_FAMILIES) if (family(c, chosen)) break;
            // Jolly Gerbils : le cadeau promis vient d'être donné (702.174d).
            if (chosen.ifGift && "who" in chosen && chosen.who === "gift") emit(g, { type: "action", action: "cadeau", playerId: caster.id });
            // Magmasaur : « If you don't, sacrifice ~ and it deals … » : le sacrifice ne vaut pas paiement, la suite du même « sinon » a lieu.
            if (effect.ifPaid === false && effects[at + 1]?.ifPaid === false) c.state.optionalDone = false;
          };
          if (chosen.tantQue) appliquerTantQue(c, chosen.tantQue, applique);
          else if (dureeAImposer(chosen)) appliquerJusquA(c, dureeAImposer(chosen)!, applique);
          else applique();
        }, effect.ensemble ? c.state.evenement : undefined));
      } finally {
        V.moveJournal = outer;
        outer?.push(...journal);
      }
      // « Cards you exiled » (Haldan, Avid Arcanist) : le contrôleur de l'effet, noté sur la carte tant qu'elle reste en exil.
      for (const m of journal) if (m.to === "exile" && g.cards[m.cardId]?.zone === "exile") editCard(g, m.cardId).exiledBy ??= caster.id;
      if (V.scissions?.size) lierLesAutresCartes(g, c.state.exiledThisWay);
      c.state.moves[c.state.current] = [...(c.state.moves[c.state.current] ?? []), ...journal];
    };
    // Choix scélérat (701.55a) : l'effet a lieu une fois pour chaque joueur qui a pris son option, « that player » étant ce joueur.
    if (effect.villain) {
      const before = c.eventPlayer;
      try {
        for (const p of villainChoosers(g, source, { villain: effect.villain.index, option: effect.villain.option })) {
          c.eventPlayer = p;
          run();
        }
      } finally {
        c.eventPlayer = before;
      }
      continue;
    }
    if (observation.effet) observation.effet(g, c.state, source, effect, run);
    else run();
  }
  if (tranche?.jusqua !== undefined) editCardOf(g, source).pause = { avant: tranche.jusqua, legal: [...legal], etat: c.state, debut: c.debut, exces: V.excessDamage };
}


const COLOR_WORDS_FR: Record<string, string> = { white: "blanc", blue: "bleu", black: "noir", red: "rouge", green: "vert" };


/**
 * « protection from the color of your choice » : le contrôleur de l'effet choisit la couleur en le résolvant (608.2d),
 * une seule fois pour tout l'effet. Recommandée : la couleur la plus présente chez les adversaires.
 */
function withChosenProtection(g: GameState, effect: Effect, playerId: PlayerId, source: CardInstance): Effect {
  // « … from the chosen color » : déjà choisie, gardée par la source de l'effet.
  if ("keywords" in effect && Array.isArray(effect.keywords) && effect.keywords.some((k: string) => k === PROTECTION_CHOSEN_COLOR || k === HEXPROOF_CHOSEN_COLOR)) {
    const lettre = source.chosenType ?? (source.ability ? g.cards[source.ability.sourceId]?.chosenType : undefined);
    const mot = lettre ? COULEURS_EN_TOUTES_LETTRES[lettre] : undefined;
    effect = { ...effect, keywords: effect.keywords.flatMap((k: string) => (k !== PROTECTION_CHOSEN_COLOR && k !== HEXPROOF_CHOSEN_COLOR ? [k] : mot ? [k.replace("the chosen color", mot)] : [])) } as Effect;
  }
  const placeholders = [PROTECTION_COLOR_OF_CHOICE, HEXPROOF_COLOR_OF_CHOICE, CANT_BE_BLOCKED_BY_COLOR_OF_CHOICE];
  if (!("keywords" in effect) || !Array.isArray(effect.keywords) || !effect.keywords.some((k: string) => placeholders.includes(k))) return effect;
  const letters: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
  const seen: Record<string, number> = {};
  for (const o of opponentsOf(g, playerId)) for (const id of o.zones.battlefield) for (const col of colorsOf(g, g.cards[id]!)) seen[col] = (seen[col] ?? 0) + 1;
  const best = Object.keys(letters).sort((a, b) => (seen[letters[b]!] ?? 0) - (seen[letters[a]!] ?? 0))[0]!;
  const color = askReplacementChoice(playerId, `${cardName(g, source)} : quelle couleur ?`, Object.keys(letters).map((k) => ({ id: k, label: COLOR_WORDS_FR[k]! })), best);
  log(g, null, `${cardName(g, source)} : couleur choisie, ${COLOR_WORDS_FR[color]}.`);
  // Une seule couleur pour tout l'effet (Skrelv : « hexproof from that color … can't be blocked by creatures of that color »).
  const resolve = (k: string) => (k === PROTECTION_COLOR_OF_CHOICE ? `protection from ${color}` : k === HEXPROOF_COLOR_OF_CHOICE ? `hexproof from ${color}` : k === CANT_BE_BLOCKED_BY_COLOR_OF_CHOICE ? `${CANT_BE_BLOCKED_BY_COLOR_PREFIX}${color}` : k);
  return { ...effect, keywords: effect.keywords.map(resolve) } as Effect;
}


/**
 * Un sort ou une capacité qui commence par « Scry N » : on montre les cartes
 * du dessus à son contrôleur et la résolution attend qu'il les range.
 * Retourne vrai si la résolution doit attendre.
 */
export function startScry(g: GameState, card: CardInstance, effects: SpellEffects): boolean {
  const first = effects.effects[0];
  if (first?.type !== "scry" || card.scry?.done || card.pause) return false;
  if (first.ifForetold && !card.foretold) return false;
  return lancerRegard(g, card, first);
}

/** Montre les cartes d'un « scry » ou « surveil » (au début ou au milieu d'un texte, `index`) ; faux s'il n'y a rien à ranger. */
export function lancerRegard(g: GameState, card: CardInstance, first: Extract<Effect, { type: "scry" }>, index?: number): boolean {
  const player = g.players[card.controllerId]!;
  // Cavalier of Gales : « shuffle it into its owner's library, then scry 2 ».
  if (first.shuffleEventFirst && !card.scry) {
    const dead = card.ability?.eventCardId ? g.cards[card.ability.eventCardId] : undefined;
    if (dead && dead.zone === (card.ability?.eventZone ?? "graveyard")) {
      const owner = g.players[dead.ownerId]!;
      const name = cardName(g, dead);
      moveCardTo(g, dead.instanceId, "library", "top");
      shuffleLibrary(g, owner);
      log(g, null, `${owner.name} mélange ${name} dans sa bibliothèque.`);
    }
  }
  const asked = first.countOf !== undefined ? Math.max(0, drawFirstCount(g, player, first.countOf, card)) : first.count;
  // Kenessos, Eligeth : seulement un vrai regard (701.22), ni une surveillance, ni « look at the top cards ».
  const regard = first.surveil || first.topOnly || first.keepOne ? asked : regardRemplace(g, player, asked);
  if (regard === null) {
    editCardOf(g, card).scry = { count: 0, done: true };
    return false;
  }
  const count = Math.min(first.surveil && asked > 0 ? asked + surveilExtra(g, player.id) : regard, player.zones.library.length);
  if (count === 0) {
    // Surveiller avec une bibliothèque vide reste une surveillance (seul « surveil 0 » n'en est pas une, 701.25c).
    if (first.surveil && first.count > 0) {
      card.scry = { count: 0, surveil: true, done: true };
      noteSurveil(g, player);
    } else if (!first.surveil && first.count > 0 && !first.topOnly && !first.keepOne) {
      card.scry = { count: 0, done: true };
      noteScry(g, player, 0);
    }
    return false;
  }
  card = editCardOf(g, card);
  card.scry = { count, ...(first.keepOne ? { keepOne: true } : {}), ...(first.topOnly ? { topOnly: true } : {}), ...(first.mayShuffle ? { mayShuffle: true } : {}), ...(first.surveil ? { surveil: true } : {}), ...(index !== undefined ? { index } : {}) };
  for (const id of player.zones.library.slice(0, count)) addRevealed(g, g.cards[id]!, [player.id]);
  log(g, null, `${player.name} regarde ${count === 1 ? "la carte" : `les ${plural(count, "carte")}`} du dessus de sa bibliothèque${first.topOnly ? "" : first.surveil ? ` (surveillance ${first.count})` : ` (regard ${regard})`}.`);
  return true;
}


/**
 * Surveillance en dernier effet (Price of Fame : « Destroy target creature. Surveil 2. ») :
 * les autres effets sont faits, le sort ou la capacité reste sur la pile jusqu'au choix du joueur.
 */
export function startLateSurveil(g: GameState, card: CardInstance, player: PlayerState, requested: number, surveil = true): void {
  if (requested <= 0) return;
  if (!surveil) {
    const regard = regardRemplace(g, player, requested);
    if (regard === null) return;
    requested = regard;
  }
  const count = Math.min(surveil ? requested + surveilExtra(g, player.id) : requested, player.zones.library.length);
  if (count === 0 || card.zone !== "stack" || player.id !== card.controllerId) {
    if (count > 0) log(g, null, `À appliquer à la main : ${player.name} ${surveil ? "surveille" : "regarde"} ${requested}.`);
    else if (surveil) noteSurveil(g, player);
    return;
  }
  card.scry = { count, ...(surveil ? { surveil: true } : {}), after: true };
  for (const id of player.zones.library.slice(0, count)) addRevealed(g, g.cards[id]!, [player.id]);
  log(g, null, `${player.name} regarde ${count === 1 ? "la carte" : `les ${plural(count, "carte")}`} du dessus de sa bibliothèque (${surveil ? "surveillance" : "regard"} ${requested}).`);
}


/** Enhanced Surveillance : les cartes regardées en plus à chaque surveillance du joueur (permanents qu'il contrôle). */
export function surveilExtra(g: GameState, playerId: PlayerId): number {
  let n = 0;
  for (const id of g.players[playerId]!.zones.battlefield) {
    for (const st of staticsOf(g, g.cards[id]!)) if (st.kind === "surveilExtra") n += st.count;
  }
  return n;
}


/** La résolution attend une surveillance faite après les autres effets. */
export const lateSurveilPending = (card: CardInstance | undefined): boolean => Boolean(card?.scry?.after && !card.scry.done && card.zone === "stack");


/** Un joueur vient de regarder (scry) : « Whenever you scry » (Matoya, Saheeli, Consul of Oversight). */
export function noteScry(g: GameState, player: PlayerState, amount: number): void {
  emit(g, { type: "scried", playerId: player.id, amount });
}


/** Un joueur vient de surveiller : compte de ce tour, puis « Whenever you surveil » (Dimir Spybug, Whispering Snitch). */
export function noteSurveil(g: GameState, player: PlayerState): void {
  const before = player.surveilsThisTurn?.turn === g.turn.number ? player.surveilsThisTurn.count : 0;
  player.surveilsThisTurn = { turn: g.turn.number, count: before + 1 };
  emit(g, { type: "surveilled", playerId: player.id, nth: before + 1 });
}


/** Oui / non attaché à l'effet d'index `index` (The Day of the Doctor IV). */
export const confirmKey = (index: number) => -(61000 + index);


/** Clockspinning : « Retirer un marqueur X » / « Ajouter un marqueur X » pour chaque genre de marqueur présent. */
export function counterTweakOptions(kinds: string[]): string[] {
  return kinds.flatMap((k) => [`${WORD_OPTION}Retirer un marqueur ${counterLabel(k)}`, `${WORD_OPTION}Ajouter un marqueur ${counterLabel(k)}`]);
}


/** Voyage dans le temps : la clé du second choix (les objets qui perdent un marqueur de temps). */
export const timeTravelRemoveKey = (index: number) => -(60000 + index);

/** Agitator Ant, Promise of Loyalty : la créature choisie par le joueur du rang `seat` pour recevoir les marqueurs (`eachPutCounter`). */
export const eachCounterKey = (index: number, seat: number) => -(62000 + index * 10 + seat);


/** 701.56a : les permanents que ce joueur contrôle avec un marqueur de temps et les cartes suspendues qu'il possède (avec un marqueur de temps). */
export function timeTravelObjects(g: GameState, playerId: PlayerId): CardInstanceId[] {
  const p = g.players[playerId];
  if (!p) return [];
  return [
    ...p.zones.battlefield.filter((id) => (g.cards[id]!.counters["time"] ?? 0) > 0),
    ...p.zones.exile.filter((id) => isSuspended(g, g.cards[id]!)),
  ];
}


/** Le nombre de cartes regardées par « digPicks » : fixe, ou les marqueurs de la source à la résolution (Wilfred Mott ; dernière information connue sinon). */
export function digPicksCount(g: GameState, card: CardInstance, effect: Extract<Effect, { type: "digPicks" | "digTop" }>): number {
  if (effect.type === "digTop") return effect.countAmount !== undefined ? Math.max(0, drawFirstCount(g, g.players[card.controllerId]!, effect.countAmount, card)) : effect.count;
  if (effect.countX) return Math.max(0, card.xValue ?? 0);
  if (effect.countAmount !== undefined) return Math.max(0, drawFirstCount(g, g.players[card.controllerId]!, effect.countAmount, card));
  if (effect.countEvent) return Math.max(0, card.ability?.eventAmount ?? 0);
  if (effect.countPermanents) return g.players[card.controllerId]!.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.countPermanents!, card.controllerId)).length;
  if (!effect.countersOnSelf) return effect.count;
  const src = card.ability ? g.cards[card.ability.sourceId] : card;
  return Math.max(0, src?.counters[effect.countersOnSelf] ?? 0);
}


/** La clé du choix de la prise `k` d'un effet « digPicks » (négative, pour ne pas croiser les index des effets). */
/** La clé du choix du marqueur `j` d'un effet « distributeCounters » (au-delà du premier de chaque cible). */
export const distributeKey = (index: number, j: number) => -(9000 + index * 100 + j);

/** Grave Sifter : le type (`k` = 0) et les cartes (`k` = 1) choisis par le joueur de rang `seat`. */
export const typeReturnKey = (index: number, seat: number, k: number) => -(70000 + index * 100 + seat * 2 + k);

/** Birthing Ritual : la créature sacrifiée après le regard. */
export const digSacrificeKey = (index: number) => -(71000 + index);

/** Conniver : la pioche de l'action d'index `index` a eu lieu. */
export const conniveKey = (index: number) => -(21000 + index);


/**
 * La créature qui agit (explorer, conniver, suspecter) : « ~ » (la source), « it » (la créature de l'événement, à défaut la source),
 * la créature enchantée par la source, ou une cible.
 */
export function actingPermanent(g: GameState, card: CardInstance, on: "self" | "event" | "enchanted" | { target: number }, targets: Target[], legal: boolean[]): CardInstance | undefined {
  if (typeof on === "object") return legal[on.target] && targets[on.target]?.kind === "card" ? g.cards[(targets[on.target] as { id: string }).id] : undefined;
  const source = card.ability ? g.cards[card.ability.sourceId] : card;
  if (on === "enchanted") return source?.attachedTo ? g.cards[source.attachedTo] : undefined;
  if (on === "event" && card.ability?.eventCardId) return g.cards[card.ability.eventCardId];
  return source;
}


/** Affrontement : l'adversaire choisi (« joueur:<id> »), le résultat (« win » / « lose ») et la réponse « dessous ? » du joueur de rang `seat`. */
export const clashOpponentKey = (index: number) => -(22000 + index);

export const clashResultKey = (index: number) => -(23000 + index);

export const clashBottomKey = (index: number, seat: number) => -(24000 + index * 10 + seat);

/** Vote : le choix du votant de rang `seat` (en partant du contrôleur, dans l'ordre du tour). */
export const voteKey = (index: number, seat: number) => -(25000 + index * 10 + seat);

/** Défausse imposée (« Each opponent discards a card ») : la clé du choix de chaque joueur concerné. */
export const discardPlayerKey = (index: number, seat: number) => -(29000 + index * 10 + seat);

/** Every Hope Shall Vanish : la carte choisie dans la main de chaque adversaire (`chooseDiscard` sur plusieurs joueurs), par place. */
export const chooseDiscardSeatKey = (index: number, seat: number) => -(64000 + index * 10 + seat);

/** Préfixe des options de choix qui sont des mots (options d'un vote). */
export const WORD_OPTION = "choix:";

/** Choix scélérat (701.55) : les joueurs qui y font face, un par choix à faire (701.55c : un même joueur peut y être plusieurs fois). */
export const villainFacingKey = (index: number) => -(52000 + index);

/** Choix scélérat : l'option prise par le joueur de rang `seat` (« choix:Option 1 » ou « choix:Option 2 »). */
export const villainKey = (index: number, seat: number) => -(53000 + index * 10 + seat);

export const VILLAIN_OPTIONS = ["Option 1", "Option 2"] as const;

/** Choix scélérat : l'adversaire au plus de PV choisi par le contrôleur, en cas d'égalité (The Master, Gallifrey's End). */
const villainMostLifeKey = (index: number) => -(54000 + index);

/** Qui fait face au choix scélérat d'indice `index`, dans l'ordre APNAP ; « wait » : le contrôleur doit d'abord départager les adversaires au plus de PV. */
export function villainFacingPlayers(g: GameState, card: CardInstance, facing: VillainFacing, controller: PlayerState, targets: Target[], legal: boolean[], index: number): PlayerState[] | "wait" {
  const live = (p: PlayerState | undefined): PlayerState[] => (p && !p.hasConceded ? [p] : []);
  // 608.2h : la cible a pu quitter sa zone par un effet précédent (« Destroy target creature. Its controller faces … »).
  const debut = card.pause?.debut ?? debutDesCibles(g, targets, legal);
  const controleur = (i: number) => (legal[i] && debut.controleurs[i] ? g.players[debut.controleurs[i]!] : undefined);
  let players: PlayerState[];
  if (facing === "mostLife") {
    const opps = opponentsOf(g, controller.id);
    const best = Math.max(...opps.map((p) => p.life));
    const top = opps.filter((p) => p.life === best);
    if (top.length > 1) {
      const answer = card.choices?.[villainMostLifeKey(index)]?.[0];
      const chosen = answer ? g.players[answer.slice(PROLIFERATE_PLAYER.length)] : undefined;
      if (!chosen) {
        card.cardChoice = { index: villainMostLifeKey(index), options: top.map((p) => `${PROLIFERATE_PLAYER}${p.id}`), min: 1, max: 1, label: "Choisis un adversaire parmi ceux qui ont le plus de points de vie" };
        return "wait";
      }
      return live(chosen);
    }
    return top;
  }
  if (typeof facing === "object" && "ownerOf" in facing) {
    const id = legal[facing.ownerOf] ? debut.proprietaires[facing.ownerOf] : undefined;
    return live(id ? g.players[id] : undefined);
  }
  if (typeof facing === "object" && "controllersOf" in facing) return facing.controllersOf.flatMap((i) => live(controleur(i)));
  if (typeof facing === "object" && "lostLifeAtLeast" in facing) players = opponentsOf(g, controller.id).filter((p) => p.lifeLost?.turn === g.turn.number && p.lifeLost.amount >= facing.lostLifeAtLeast);
  else if (facing === "opponents") players = opponentsOf(g, controller.id);
  else if (facing === "you") players = [controller];
  else if (facing === "all") players = g.turnOrder.map((id) => g.players[id]!).filter((p) => !p.hasConceded);
  else if (facing === "event") players = live(g.players[joueurDeLEvenement(g, card) ?? ""]);
  else if (facing === "defending") {
    const d = defendingPlayerOf(g, card, controller.id);
    players = live(d ? g.players[d] : undefined);
  } else if (facing === "adversairesDeLui") players = card.ability?.eventPlayerId ? opponentsOf(g, card.ability.eventPlayerId) : [];
  else if (facing === "dealtThisWay") {
    // Sonic Shrieker : les effets d'avant ont déjà eu lieu (608.2c), la résolution en pause sait qui a été blessé.
    players = (card.pause?.etat.playersDealt ?? []).flatMap((id) => live(g.players[id]));
  } else if (facing === "gift" || facing === "otherOpponents" || facing === "impossibles" || facing === "adversairesImpossibles" || facing === "attackedBySource" || facing === "eventController" || facing === "mostLifeOpponent" || facing === "droite" || (typeof facing === "object" && ("choix" in facing || "enTete" in facing || "votants" in facing || "sansVote" in facing || "sansControle" in facing))) players = [];
  else if (facing === "attacking") players = live(g.players[g.turn.activePlayerId]);
  else if (facing === "owner") players = live(g.players[(card.ability ? g.cards[card.ability.sourceId] : card)?.ownerId ?? card.ownerId]);
  else if (facing === "enchanted") {
    const src = card.ability ? g.cards[card.ability.sourceId] : card;
    players = live(src?.attachedPlayer ? g.players[src.attachedPlayer] : undefined);
  } else if ("target" in facing) players = live(legal[facing.target] && targets[facing.target]?.kind === "player" ? g.players[targets[facing.target]!.id] : undefined);
  else if ("controllerOf" in facing) players = live(controleur(facing.controllerOf));
  else players = [];
  return [...players].sort((a, b) => apnapRank(g, a.id) - apnapRank(g, b.id));
}

/** The Valeyard (701.55c) : un adversaire du contrôleur d'un tel permanent fait face au choix une fois de plus, pour chacun d'eux. */
export function villainExtraTimes(g: GameState, playerId: PlayerId): number {
  let n = 0;
  for (const other of opponentsOf(g, playerId)) for (const id of other.zones.battlefield) if (staticsOfKind(g, g.cards[id]!, "villainExtra").some((st) => st.kind === "villainExtra")) n++;
  return n;
}

/** Les joueurs qui ont pris l'option `who.option` du choix scélérat `who.villain`, une fois par choix fait, dans l'ordre où ils ont choisi. */
export function villainChoosers(g: GameState, card: CardInstance, who: VillainWho): PlayerState[] {
  const facing = card.choices?.[villainFacingKey(who.villain)] ?? [];
  return facing.flatMap((id, seat) => {
    const p = g.players[id];
    return p && !p.hasConceded && card.choices?.[villainKey(who.villain, seat)]?.[0] === `${WORD_OPTION}${VILLAIN_OPTIONS[who.option]}` ? [p] : [];
  });
}

/** Un vote à exprimer ; `extra` : un vote supplémentaire du même joueur, `facultatif` s'il peut ne pas l'exprimer. */
interface Bulletin {
  joueur: PlayerState;
  extra?: true;
  facultatif?: true;
}

/** Les votes à exprimer, en partant du contrôleur (« starting with you »), dans l'ordre du tour. */
export function votersFrom(g: GameState, controllerId: PlayerId): Bulletin[] {
  const start = Math.max(0, g.turnOrder.indexOf(controllerId));
  // 701.38d : « you may vote an additional time » (The Valeyard), « you get an additional vote » (Brago's Representative) : juste après le sien, pour chaque tel permanent.
  return [...g.turnOrder.slice(start), ...g.turnOrder.slice(0, start)]
    .map((id) => g.players[id]!)
    .filter((p) => !p.hasConceded)
    .flatMap((joueur) => [
      { joueur },
      ...joueur.zones.battlefield.flatMap((id) => staticsOfKind(g, g.cards[id]!, "extraVote").flatMap((st) => (st.kind === "extraVote" ? [{ joueur, extra: true as const, ...(st.oblige ? {} : { facultatif: true as const }) }] : []))),
    ]);
}

/** Feather : les autres créatures que le sort de l'événement (encore sur la pile) pourrait cibler, avec la même spécification de cible. */
export function copyPerCreatureOptions(g: GameState, abilityCard: CardInstance): CardInstanceId[] {
  const ability = abilityCard.ability;
  const spell = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
  if (!ability || !spell || spell.zone !== "stack") return [];
  const specs = spellEffectsOf(g, spell)?.targets ?? [];
  if (specs.length === 0) return [];
  return Object.values(g.cards)
    .filter((c) => c.zone === "battlefield" && c.instanceId !== ability.sourceId && isCreature(g, c) && specs.every((spec) => isLegalTarget(g, spec, { kind: "card", id: c.instanceId }, spell.controllerId, spell.instanceId)))
    .map((c) => c.instanceId);
}

/** Plafond du X de « you may pay {X} » : créatures à copier (Feather) ou `payMax` (Well of Lost Dreams, Shanna) ; `undefined` : X libre. */
export function payXMax(g: GameState, abilityCard: CardInstance, trigger: TriggeredAbility): number | undefined {
  if (trigger.effects.effects.some((e) => e.type === "copyEventSpellPerCreature")) return copyPerCreatureOptions(g, abilityCard).length;
  if (trigger.payMax === undefined) return undefined;
  return Math.max(0, drawFirstCount(g, g.players[abilityCard.controllerId]!, trigger.payMax, abilityCard));
}

/** Qui vote (ou choisit) pour cet effet de vote : tous les joueurs à partir du contrôleur, ou ses adversaires (« each opponent secretly chooses »). */
export function voteParticipants(g: GameState, controllerId: PlayerId, effect: { voters?: "opponents" }): Bulletin[] {
  if (effect.voters !== "opponents") return votersFrom(g, controllerId);
  const start = Math.max(0, g.turnOrder.indexOf(controllerId));
  return [...g.turnOrder.slice(start), ...g.turnOrder.slice(0, start)].map((id) => g.players[id]!).filter((p) => !p.hasConceded && p.id !== controllerId && !areTeammates(g, p.id, controllerId)).map((joueur) => ({ joueur }));
}

/** Options d'un vote pour un votant : les mots du texte, ou les autres joueurs (« votes for another player », par leur nom). */
export function voteOptionsFor(g: GameState, effect: { options: string[]; forPlayer?: boolean | "any" }, voter: PlayerState): string[] {
  return effect.forPlayer ? g.turnOrder.filter((id) => (id !== voter.id || effect.forPlayer === "any") && !g.players[id]!.hasConceded).map((id) => g.players[id]!.name) : effect.options;
}

/** Objets proposés au vote (701.38b) : les permanents du filtre, ou des cartes du cimetière du contrôleur. */
export function objetsDuVote(g: GameState, objets: ObjetsVote, controllerId: PlayerId): CardInstanceId[] {
  if (objets.cimetiere) return g.players[controllerId]!.zones.graveyard.filter((id) => typeLineMatches(currentTypeLine(g, g.cards[id]!), objets.cimetiere!));
  return Object.values(g.cards).filter((c) => c.zone === "battlefield" && matchesPermanent(g, c, objets.filter ?? { types: [], notTypes: [] }, controllerId)).map((c) => c.instanceId);
}

/** Vote supplémentaire facultatif (701.38d) : l'option pour ne pas l'exprimer. */
export const NO_EXTRA_VOTE = "Pas de vote supplémentaire";

/** Vault 11 : ne voter pour aucune créature (« up to one creature »). */
export const NO_CREATURE_VOTE = "Aucune créature";


/** Deux tas : l'adversaire désigné, le premier tas (choisi par celui qui sépare), puis le tas retenu (« choix:Tas 1 … »). */
export const pileOpponentKey = (index: number) => -(26000 + index);

export const pileSplitKey = (index: number) => -(27000 + index);

export const pilePickKey = (index: number) => -(28000 + index);


/** Rang d'un joueur dans l'ordre APNAP (le joueur actif d'abord, puis dans l'ordre du tour). */
export function apnapRank(g: GameState, id: PlayerId): number {
  const n = g.turnOrder.length;
  return (g.turnOrder.indexOf(id) - g.turnOrder.indexOf(g.turn.activePlayerId) + n) % n;
}


/** Clé du choix de rang `ti` (un type par rang) d'un « keepOnePerPlayer ». */
/** Hurkyl : les types de carte des sorts non-créature que le joueur a lancés ce tour (dans l'ordre où ils sont apparus). */
export function noncreatureSpellTypes(player: PlayerState, turn: number): string[] {
  const spells = player.castHistory?.turn === turn ? player.castHistory.spells : [];
  const found: string[] = [];
  for (const r of spells) {
    if (/\bCreature\b/i.test(r.typeLine)) continue;
    for (const t of ["artifact", "enchantment", "instant", "sorcery", "planeswalker", "battle", "kindred", "land"]) {
      if (new RegExp(`\\b${t}\\b`, "i").test(r.typeLine) && !found.includes(t)) found.push(t);
    }
  }
  return found;
}


export const keepKey = (index: number, ti: number) => -(7000 + index * 10 + ti);


export const sacrificeKey = (index: number, seat: number) => -(5000 + index * 10 + seat);

/** Jace, Architect of Thought : la carte cherchée dans la bibliothèque du joueur du rang `seat`. */
export const eachSearchKey = (index: number, seat: number) => -(63000 + index * 10 + seat);

/** Cataclysm : le choix du joueur du rang `seat` pour le groupe `gi` d'un « sacrificeKeep ». */
export const keepSeatKey = (index: number, seat: number, gi: number) => -(30000 + index * 100 + seat * 10 + gi);

/** « Search your library and/or graveyard » : la clé du choix des zones fouillées, et ce choix (absent tant qu'il n'est pas fait). */
export const searchZoneKey = (index: number) => -(50000 + index);

export const SEARCH_ZONE_OPTIONS = ["Bibliothèque", "Cimetière", "Les deux"] as const;

/** « You may search your library … then shuffle » (701.23) : la clé de la décision de chercher, posée seulement quand une carte de la
 * bibliothèque est connue (sinon chercher sans rien prendre revient au même) ; refuser de chercher évite aussi le mélange. */
export const searchMayKey = (index: number) => -(51000 + index);
export const SEARCH_MAY_OPTIONS = ["Chercher", "Ne pas chercher"] as const;

/** Le joueur a-t-il refusé la recherche facultative de l'effet `index` ? */
export function searchDeclined(card: CardInstance, index: number): boolean {
  return card.choices?.[searchMayKey(index)]?.[0] === `${WORD_OPTION}${SEARCH_MAY_OPTIONS[1]}`;
}

export function searchZones(card: CardInstance, index: number): "library" | "graveyard" | "both" | undefined {
  const answer = card.choices?.[searchZoneKey(index)]?.[0];
  if (!answer) return undefined;
  const word = answer.slice(WORD_OPTION.length);
  return word === "Cimetière" ? "graveyard" : word === "Les deux" ? "both" : "library";
}


/** 401.4 : la clé de l'ordre choisi pour des cartes mises ensemble au même endroit d'une bibliothèque (`sub` : un propriétaire, un tas). */
export const orderKey = (index: number, sub = 0) => -(40000 + index * 10 + sub);


/**
 * 401.4 : plusieurs cartes vont en même temps au même endroit d'une bibliothèque « in any order » : leur propriétaire les range.
 * Pose la question (vrai : la résolution attend) ; rien à demander pour une carte seule ou si l'ordre est déjà donné.
 */
export function askOrder(card: CardInstance, key: number, ids: CardInstanceId[], label: string, playerId?: PlayerId, shown?: CardInstanceId[]): boolean {
  if (card.choices?.[key]) return false;
  if (ids.length <= 1) {
    card.choices = { ...(card.choices ?? {}), [key]: ids };
    return false;
  }
  card.cardChoice = { index: key, options: ids, min: ids.length, max: ids.length, label, kind: "order", ...(playerId ? { playerId } : {}), ...(shown ? { shown } : {}) };
  return true;
}


/**
 * Les cartes `ids` dans l'ordre choisi par leur propriétaire (401.4) : de la plus haute à la plus basse, donc à déplacer
 * l'une après l'autre au-dessous de la bibliothèque. Les cartes absentes de la réponse gardent leur ordre, après les autres.
 */
export function inChosenOrder(source: CardInstance, key: number, ids: CardInstanceId[]): CardInstanceId[] {
  const chosen = (source.choices?.[key] ?? []).filter((id) => ids.includes(id));
  return [...chosen, ...ids.filter((id) => !chosen.includes(id))];
}


const TOP_ORDER_LABEL = "Range les cartes qui retournent sur ta bibliothèque : de celle du dessus (à gauche) à la plus basse (à droite)";

export const BOTTOM_ORDER_LABEL = "Range les cartes qui vont au-dessous de ta bibliothèque : de la plus haute (à gauche) à celle tout en dessous (à droite)";


/** 401.4 : les cartes du dessus regardées qui restent et vont au-dessous « in any order » (pas « in a random order »), une fois les prises connues. */
function bottomRest(g: GameState, card: CardInstance, effect: Effect, index: number, controller: PlayerState): CardInstanceId[] | null {
  const chosen = card.choices?.[index] ?? [];
  if ((effect.type === "digTop" || effect.type === "digPicks") && effect.rest !== "graveyard" && !effect.randomOrder) {
    return controller.zones.library.slice(0, digPicksCount(g, card, effect)).filter((id) => !chosen.includes(id));
  }
  if (effect.type === "lookTopKeepOne") {
    const entered = card.ability?.eventCardId ? g.cards[card.ability.eventCardId] : undefined;
    const x = entered && entered.zone === "battlefield" ? Math.max(0, creatureStats(g, entered).power) : chosen.length;
    return controller.zones.library.slice(0, x).filter((id) => !chosen.includes(id));
  }
  return null;
}


export const isGraveyardBottom = (e: Effect | undefined): boolean => e?.type === "fromGraveyard" && e.to === "libraryBottom" && !e.battlefieldIfEvent;


/** Les cartes encore au cimetière visées par une suite d'effets « fromGraveyard » vers le dessous de la bibliothèque, à partir de `start`. */
export function graveyardBottomRun(g: GameState, effects: Effect[], start: number, targets: Target[], legal: boolean[]): CardInstanceId[] {
  const out: CardInstanceId[] = [];
  for (let i = start; i < effects.length && isGraveyardBottom(effects[i]); i++) {
    const ti = (effects[i] as Extract<Effect, { type: "fromGraveyard" }>).target;
    const t = targets[ti];
    if (!legal[ti] || t?.kind !== "card") continue;
    const c = g.cards[t.id];
    if (c?.zone === "graveyard" && !out.includes(c.instanceId)) out.push(c.instanceId);
  }
  return out;
}


export function askBottomOrder(g: GameState, card: CardInstance, effect: Effect, index: number, controller: PlayerState): boolean {
  const rest = bottomRest(g, card, effect, index, controller);
  const label = effect.type === "digTop" && effect.rest === "top" ? TOP_ORDER_LABEL : BOTTOM_ORDER_LABEL;
  return !!rest && askOrder(card, orderKey(index), rest, label);
}


/** Les joueurs touchés par un sacrifice collectif, en partant du joueur actif ; `seat` est leur rang dans cet ordre. */
export function sacrificeOrder(g: GameState, who: Who, caster: PlayerState, eventPlayer: PlayerState | undefined, targets: Target[] = [], legal: boolean[] = [], card?: CardInstance): { player: PlayerState; seat: number }[] {
  if (typeof who === "object" && "villain" in who) return card ? villainChoosers(g, card, who).map((player, seat) => ({ player, seat })) : [];
  // Diabolic Edict : « target player sacrifices a creature of their choice » : le joueur ciblé (encore légal à la résolution) choisit.
  if (typeof who === "object" && "targetsFrom" in who) {
    // Priest of Forgotten Gods : « any number of target players each … sacrifice » : chaque joueur visé encore légal, dans l'ordre du tour (101.4) ; le rang de place est celui du joueur dans cet ordre.
    const start = Math.max(0, g.turnOrder.indexOf(g.turn.activePlayerId));
    const ids = [...g.turnOrder.slice(start), ...g.turnOrder.slice(0, start)];
    const hit = new Set(targets.flatMap((t, i) => (depuis(targets, i, who.targetsFrom) && legal[i] && t.kind === "player" ? [t.id] : [])));
    return ids.map((id, seat) => ({ player: g.players[id]!, seat })).filter(({ player }) => hit.has(player.id) && !player.hasConceded);
  }
  // Archenemy : « each of your other opponents » (les adversaires sauf le joueur ciblé), dans l'ordre du tour.
  if (typeof who === "object" && "opponentsExcept" in who) {
    const t = targets[who.opponentsExcept];
    const start = Math.max(0, g.turnOrder.indexOf(g.turn.activePlayerId));
    const ids = [...g.turnOrder.slice(start), ...g.turnOrder.slice(0, start)];
    return ids.map((id, seat) => ({ player: g.players[id]!, seat })).filter(({ player }) => !player.hasConceded && !areTeammates(g, player.id, caster.id) && !(t?.kind === "player" && player.id === t.id));
  }
  // Nicol Bolas, Planeswalker, Desecrated Earth : « that planeswalker's controller », « its controller » (au début de la résolution, 608.2h).
  if (typeof who === "object" && "controllerOf" in who) {
    const t = legal[who.controllerOf] ? targets[who.controllerOf] : undefined;
    const p = g.players[(t?.kind === "card" ? (card?.pause?.debut.controleurs[who.controllerOf] ?? g.cards[t.id]?.controllerId) : t?.id) ?? ""];
    return p && !p.hasConceded ? [{ player: p, seat: 0 }] : [];
  }
  if (typeof who === "object") {
    const t = "target" in who && legal[who.target] ? targets[who.target] : undefined;
    const p = t?.kind === "player" ? g.players[t.id] : undefined;
    return p && !p.hasConceded ? [{ player: p, seat: 0 }] : [];
  }
  if (who === "event") return eventPlayer && !eventPlayer.hasConceded ? [{ player: eventPlayer, seat: 0 }] : [];
  if (who === "defending") {
    const d = defendingPlayerOf(g, card, caster.id);
    return d && g.players[d] && !g.players[d]!.hasConceded ? [{ player: g.players[d]!, seat: 0 }] : [];
  }
  if (who === "you") return [{ player: caster, seat: 0 }];
  const start = Math.max(0, g.turnOrder.indexOf(g.turn.activePlayerId));
  const ids = [...g.turnOrder.slice(start), ...g.turnOrder.slice(0, start)];
  return ids.map((id, seat) => ({ player: g.players[id]!, seat })).filter(({ player }) => !player.hasConceded && (who !== "opponents" || !areTeammates(g, player.id, caster.id)));
}


/** Préfixe des options de choix qui sont des types de créature (choix à la résolution d'un effet de texte). */
export const CREATURE_TYPE_OPTION = "type:";


/** Tous les types de créature des cartes de la partie, par ordre alphabétique (ceux qui n'y figurent pas ne changent rien). */
export function creatureTypesInGame(g: GameState): string[] {
  const out = new Set<string>();
  for (const data of Object.values(g.cardData)) {
    for (const face of data.faces?.length ? data.faces : [data]) {
      const parsed = parseTypeLine(face.typeLine);
      if (parsed.types.some((t) => t === "Creature" || t === "Kindred" || t === "Tribal")) for (const sub of parsed.subtypes) if (isCreatureSubtype(sub)) out.add(sub);
    }
  }
  return [...out].sort((a, b) => a.localeCompare(b));
}


export const digPickKey = (index: number, k: number) => -(1000 + index * 10 + k);

/** Cartes à prendre par un « digTop » : Flow State en prend deux si un éphémère et un rituel sont au cimetière. */
export function digTake(g: GameState, player: PlayerState, effect: Extract<Effect, { type: "digTop" }>): number | "any" {
  const alt = effect.takeIf;
  if (alt && alt.types.every((t) => player.zones.graveyard.some((id) => new RegExp(`\\b${t}\\b`, "i").test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "")))) return alt.take;
  return effect.take;
}

/** La clé qui marque « les cartes regardées ont été montrées » pour un effet « digPicks ». */
export const digSeenKey = (index: number) => -(3000 + index);


/** Le texte de la fenêtre qui montre les cartes regardées quand aucune ne peut être prise. */
export function viewLabel(_what: string, rest: "bottom" | "graveyard" | "top" | "hand"): string {
  return `Aucune carte à prendre parmi celles-ci (le reste va ${restWhere(rest)})`;
}


/** Où va le reste des cartes regardées, pour les fenêtres de choix. */
export function restWhere(rest: "bottom" | "graveyard" | "top" | "hand"): string {
  return rest === "bottom" ? "au-dessous de ta bibliothèque" : rest === "top" ? "sur ta bibliothèque, dans l'ordre de ton choix" : rest === "hand" ? "dans ta main" : "au cimetière";
}


export const TYPE_FR: Record<string, string> = {
  artifact: "artefact",
  creature: "créature",
  enchantment: "enchantement",
  land: "terrain",
  instant: "éphémère",
  sorcery: "rituel",
  planeswalker: "planeswalker",
  permanent: "permanent",
  battle: "bataille",
  legendary: "légendaire",
  basic: "de base",
  nonland: "non-terrain",
  noncreature: "non-créature",
};

export const typeFr = (t: string) => t.split(" ").map((w) => TYPE_FR[w] ?? w).join(" ");


export function digPickLabel(pick: DigPick, rest: "bottom" | "graveyard" | "hand"): string {
  if (pick.to === "cast") return `Tu peux choisir un sort à lancer sans payer son coût de mana (le reste ira ${restWhere(rest)})`;
  if (pick.any) return `Choisis les cartes (${pick.subtype ? `${pick.types.map(typeFr).join(" ou ")} ${pick.subtype}` : pick.types.map(typeFr).join(" ou ")}) à mettre sur le champ de bataille, autant que tu veux (le reste ira ${restWhere(rest)})`;
  const where = pick.to === "hand" ? "dans ta main" : `sur le champ de bataille${pick.tapped ? " engagée" : ""}${pick.counter ? ` avec un marqueur ${counterLabel(pick.counter)}` : ""}`;
  return `Tu peux choisir une carte (${[...(pick.types.length ? [pick.types.map(typeFr).join(" ou ")] : []), ...(pick.subtype ? [pick.subtype] : []), ...(pick.subtypes ? [pick.subtypes.join(" ou ")] : []), ...(pick.anyOf ? [pick.anyOf.map((e) => (/^[A-Z]/.test(e) ? e : e.split(" ").map(typeFr).join(" "))).join(" ou ")] : []), ...(pick.colorless ? ["incolore"] : []), ...(pick.minPower !== undefined ? [`de force ${pick.minPower} ou plus`] : [])].join(" ")}) à mettre ${where} (le reste ira ${restWhere(rest)})`;
}
