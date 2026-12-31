import { enSeRetournant } from "./en-se-retournant.js";
import { commanderColors } from "./identite-commandant.js";
import { objetInterdit } from "./interdits-objet.js";
import { grantedTo, motCleDeSortControle } from "./statics.js";
import { editCard, editCardOf } from "./etat-copie.js";
import { askReplacementChoice } from "./replacement.js";
import { counterLabel } from "./counters.js";
import { nextRandom } from "./rng.js";
import { spellEffectsOf, modesMax, type Effect, type SpellEffects, type Target, type CopyExcept } from "./effects.js";
import { colorsOfCost, manaValueOfCost } from "./triggers.js";
import { staticConditionHolds, unlockReduction, suspendInfo, hasSuspend, kickerInfo, prototypeInfo } from "./statics.js";
import { addContinuousEffect, nextTimestamp } from "./layers.js";
import { HIDDEN_ORDERED_ZONES, type CardData, type CardInstance, type CardInstanceId, type CastRecord, type EffectDuration, type GameState, type PlayerId, type Zone } from "./types.js";
import { ActionError } from "./reducer-types.js";
import { copierSort } from "./spell-exec/copies-sorts.js";
import { cardName, drawCards, log, plural, zoneTo } from "./reducer-divers.js";
import { currentTypeLine, faceTypeLine } from "./reducer-mana.js";
import { addRevealed, emit, newInstance, renameKey, shuffleLibrary } from "./reducer-instances.js";
import { insertAt, moveCardTo, noterAuCimetiere, removeFromZone, zoneList } from "./reducer-zones.js";
import { addCounters, copyDataWith } from "./reducer-marqueurs.js";
import { emitTargeted } from "./reducer-cibles.js";
import { changeLife } from "./reducer-degats.js";
import { RE_EPHEMERE_RITUEL } from "./motifs-types.js";
import { isMeldPair } from "./meld.js";
import { V } from "./reducer-variables.js";

export { commanderColors };

/** Les modes choisis, triés, s'ils respectent « Choose two — » et compagnie. */
export function checkModes(spec: NonNullable<SpellEffects["modes"]>, modes: number[], withCommander: boolean, x = 0, kicked = false): number[] {
  // Planewide Celebration : le même mode peut être choisi plusieurs fois (700.2d), et le nombre de modes est exact.
  const chosen = (spec.repeat ? [...modes] : [...new Set(modes)]).sort((a, b) => a - b);
  // Doomsday Confluence : « Choose X » : exactement X modes.
  if (spec.countX) {
    if (chosen.length !== x || chosen.some((i) => !Number.isInteger(i) || i < 0 || i >= spec.list.length)) throw new ActionError(`Choisis ${plural(x, "mode")} (X = ${x}).`);
    return chosen;
  }
  const max = modesMax(spec, withCommander, kicked);
  // Intrication (702.42a) : un seul mode, ou tous (en payant le coût d'intrication).
  // Kaya's Guile : « Choose two — … Entwine {3} » : le nombre habituel de modes, ou tous.
  if (spec.entwine && chosen.length > spec.max && chosen.length !== spec.list.length) throw new ActionError(spec.max === 1 ? "Intrication : choisis un seul mode, ou tous les modes." : `Intrication : choisis ${plural(spec.max, "mode")}, ou tous les modes.`);
  const min = spec.aucun ? 0 : Math.max(1, spec.min);
  if (chosen.length < min || chosen.length > max || chosen.some((i) => !Number.isInteger(i) || i < 0 || i >= spec.list.length)) {
    throw new ActionError(spec.min === max ? `Choisis ${plural(spec.min, "mode")}.` : `Choisis entre ${min} et ${max} modes.`);
  }
  return chosen;
}


/** Le joueur contrôle-t-il un commandant (le sien ou un autre) sur le champ de bataille ? */
/** Nombre de couleurs dans l'identité de couleur des commandants de ce joueur (903.4), où qu'ils soient. */
export function commanderColorCount(g: GameState, playerId: PlayerId): number {
  return commanderColors(g, playerId).length;
}


export function controlsCommander(g: GameState, playerId: PlayerId): boolean {
  return g.players[playerId]!.zones.battlefield.some((id) => g.cards[id]!.isCommander);
}


/** Donne des mots-clés à un permanent, jusqu'à la fin du tour ou (`untilTurnOf`) jusqu'au prochain tour de ce joueur. */
/**
 * Zimone, Mystery Unraveler : note qu'une capacité de ce permanent se résout ; `true` si c'est la première fois ce tour
 * (le même objet : un permanent revenu sur le champ de bataille est un nouvel objet, 400.7).
 */
export function noteAbilityResolution(g: GameState, ability: CardInstance["ability"]): number {
  let src = ability ? g.cards[ability.sourceId] : undefined;
  if (!ability || !src) return 1;
  const moves = ability.sourceMoves ?? src.moves ?? 0;
  const rec: { turn: number; moves: number; indices: number[] } = src.resolvedAbilities?.turn === g.turn.number && src.resolvedAbilities.moves === moves ? src.resolvedAbilities : { turn: g.turn.number, moves, indices: [] };
  // Une entrée par résolution : le rang de cette résolution ce tour (« the first / second time this ability has resolved this turn »).
  rec.indices.push(ability.index);
  src = editCardOf(g, src);
  src.resolvedAbilities = rec;
  return rec.indices.filter((i) => i === ability.index).length;
}


/**
 * Retourne face visible un permanent face cachée par un effet (Zimone, Hauntwoods Shrieker) : 701.40g / 701.58g, un éphémère
 * ou un rituel manifesté ou masqué est seulement révélé et reste face cachée (aucun déclenchement). `false` s'il reste face cachée.
 */
export function turnFaceUpByEffect(g: GameState, card: CardInstance): boolean {
  if (card.zone !== "battlefield" || !card.faceDown || objetInterdit(grantedTo(g, card).keywords, "retourner")) return false;
  const tl = faceTypeLine(g, card, 0);
  if (RE_EPHEMERE_RITUEL.test(tl)) {
    addRevealed(g, card, g.turnOrder);
    // addRevealed écrit dans une copie (editCard) : relire la carte à jour.
    const revealed = g.cards[card.instanceId]!;
    log(g, null, `${g.players[revealed.controllerId]!.name} révèle ${cardName(g, revealed)} : un éphémère ou un rituel reste face cachée.`);
    return false;
  }
  card = editCardOf(g, card);
  card.faceDown = false;
  delete card.faceDownAs;
  delete card.manifested;
  card.revealedTo = [...g.turnOrder];
  log(g, null, `${cardName(g, card)} est retourné(e) face visible.`);
  card.retourneFaceVisible = { turn: g.turn.number, moves: card.moves ?? 0 };
  card = enSeRetournant(g, card.instanceId);
  emit(g, { type: "turnedFaceUp", cardId: card.instanceId, controllerId: card.controllerId });
  return true;
}


export function grantKeywords(g: GameState, card: CardInstance, keywords: string[], untilTurnOf?: PlayerId, hold?: { sourceId: CardInstanceId; playerId: PlayerId }, ceCombat = false): void {
  if (keywords.length === 0) return;
  addContinuousEffect(g, { layer: 6, ...(hold ? { sourceId: hold.sourceId } : {}), duration: hold ? { type: "sourceControlled", playerId: hold.playerId } : untilTurnOf ? { type: "untilTurnOf", playerId: untilTurnOf } : { type: ceCombat ? "endOfCombat" : "endOfTurn" }, affected: [card.instanceId], mod: { kind: "keywords", keywords: keywords.map((k) => k.toLowerCase()) } });
}


/** « Target creature loses flying until end of turn » : perte de mots-clés, y compris imprimés (couche 6, 613.1f). */
export function loseKeywordsUntil(g: GameState, card: CardInstance, keywords: string[], untilTurnOf?: PlayerId): void {
  if (keywords.length === 0) return;
  addContinuousEffect(g, { layer: 6, duration: untilTurnOf ? { type: "untilTurnOf", playerId: untilTurnOf } : { type: "endOfTurn" }, affected: [card.instanceId], mod: { kind: "loseKeywords", keywords: keywords.map((k) => k.toLowerCase()) } });
}


/** Donne une capacité déclenchée (texte « At the beginning of … ») jusqu'à la fin du tour (couche 6, 613.1f). */
export function grantAbilityText(g: GameState, card: CardInstance, text: string, duration: EffectDuration = { type: "endOfTurn" }): void {
  addContinuousEffect(g, { layer: 6, duration, affected: [card.instanceId], mod: { kind: "ability", text } });
}


/** 400.7 : `moves` de ces objets maintenant, pour qu'une capacité retardée ne les confonde pas avec de nouveaux objets. */
export const mouvementsDe = (g: GameState, ids: CardInstanceId[]): Record<CardInstanceId, number> => Object.fromEntries(ids.map((id) => [id, g.cards[id]?.moves ?? 0]));

/** Une capacité activée d'une carte, pour compter ses activations du tour : son rang, ou son texte si elle est donnée par un autre effet. */
export const cleActivation = (index: number, donnee: string | undefined): string => donnee ?? String(index);

/**
 * Capacité retardée sur des objets précis (603.7) : « At the beginning of the next end step, exile / sacrifice / return that … ».
 * Une vraie capacité déclenchée, une par objet, qui passe par la pile à la prochaine étape de fin (ou celle de `player`).
 * Celle qui serait déclenchée pendant l'étape de fin elle-même attend la suivante (603.7b) ; elle disparaît avec son contrôleur (800.4a).
 */
export function addDelayedAction(g: GameState, action: { action: "exile" | "sacrifice" | "commandZone" | "returnBattlefield" | "returnHand" | "phaseOut" | "toGraveyard"; then?: string; thenGrant?: string; cardIds: CardInstanceId[]; controllerId: PlayerId; player: PlayerId | "any"; tapped?: boolean; sourceId?: CardInstanceId; unlessEnergyMv?: boolean; /** Sauron, the Necromancer : « unless ~ is your Ring-bearer », vérifié à la résolution de la capacité retardée (603.7). */ sauf?: string; extraCounters?: boolean; /** Lukka : « at the beginning of your next upkeep » (l'entretien du contrôleur). */ atUpkeep?: boolean; /** Vanish into Memory : défausse égale à l'endurance une fois revenu. */ discardToughness?: boolean }): void {
  const inEnd = g.turn.step === "end" || g.turn.step === "cleanup";
  const next = g.turnOrder[(g.turnOrder.indexOf(g.turn.activePlayerId) + 1) % g.turnOrder.length] ?? g.turn.activePlayerId;
  const playerId = action.atUpkeep ? action.controllerId : action.player === "any" ? (inEnd ? next : g.turn.activePlayerId) : action.player;
  const text = `At the beginning of ${action.atUpkeep ? "your upkeep" : "the end step"}, ${action.action === "toGraveyard" ? "put those objects into your graveyard" : `${{ exile: "exile", sacrifice: "sacrifice", returnHand: "return to hand", commandZone: "return to the command zone", phaseOut: "phase out", returnBattlefield: action.tapped ? "return to the battlefield tapped" : "return to the battlefield" }[action.action]} those objects`}${action.discardToughness ? " and discard cards equal to their toughness" : ""}${action.unlessEnergyMv ? " unless you pay an amount of {E} equal to its mana value" : ""}${action.sauf ? ` unless ${action.sauf}` : ""}${action.extraCounters ? ", each with an additional +1/+1 counter if it's a creature and an additional loyalty counter if it's a planeswalker" : ""}${action.then ? `, then ${action.then}${action.thenGrant ? `. Those tokens have "${action.thenGrant}"` : "."}` : "."}`;
  if (action.cardIds.length === 0) return;
  // 712.21c, 730.3c : un permanent fusionné que cet effet vient de faire partir : la capacité retardée retrouve toutes ses cartes.
  action = { ...action, cardIds: [...new Set(action.cardIds.flatMap((id) => [id, ...(V.scissions?.get(id)?.autres ?? [])]))] };
  (g.delayedTriggers ??= []).push({
    text,
    sourceId: action.sourceId ?? action.cardIds[0]!,
    controllerId: action.controllerId,
    cardId: action.cardIds[0]!,
    cardIds: [...action.cardIds],
    mouvements: mouvementsDe(g, action.cardIds),
    step: action.atUpkeep ? "upkeep" : "end",
    playerId,
    zone: action.action === "returnBattlefield" || action.action === "toGraveyard" ? "exile" : "battlefield",
  });
}


/** Modes déjà pris par la source (Kimoyo Beads : pour toute la partie ; Parapet Thrasher : pour ce tour seulement). */
export function modesAlreadyChosen(g: GameState, source: CardInstance | undefined, modes: { exclusiveThisTurn?: boolean }): number[] {
  if (!source?.modesChosen) return [];
  return modes.exclusiveThisTurn && source.modesChosenTurn !== g.turn.number ? [] : source.modesChosen;
}


/** You Exist Only to Amuse : « If you control six or more lands, choose both instead » : tous les modes sont pris, il n'y a rien à choisir. */
function allModesForced(g: GameState, instance: CardInstance, effects: SpellEffects): boolean {
  const modes = effects.modes;
  if (!modes?.allIf) return false;
  if (instance.modes) return !!instance.modes.chosen;
  if (!staticConditionHolds(g, modes.allIf, (instance.ability && g.cards[instance.ability.sourceId]) || instance)) return false;
  editCardOf(g, instance).modes = { chosen: modes.list.map((_, i) => i) };
  return true;
}


/**
 * 700.2b : une capacité déclenchée modale attend le choix de ses modes dès sa mise sur la pile. Pas pour un mode tiré au
 * hasard (`tirerLeMode`), ni pour un choix fait à la résolution qui n'est pas un mode (Jinxed Choker, 608.2d), ni quand tous les modes « that hasn't been chosen » sont déjà pris (Kimoyo Beads) : la résolution s'en charge.
 */
export function modalAtStack(g: GameState, instance: CardInstance, effects: SpellEffects): boolean {
  const modes = effects.modes;
  if (!modes || (modes.random && !(modes.choixSi && staticConditionHolds(g, modes.choixSi, { ...((instance.ability && g.cards[instance.ability.sourceId]) || instance), controllerId: instance.controllerId }))) || modes.atResolution || allModesForced(g, instance, effects)) return false;
  if (modes.exclusive && instance.ability && modesAlreadyChosen(g, g.cards[instance.ability.sourceId], modes).length >= modes.list.length) return false;
  return true;
}


/** Cult of Skaro, Typhoid Mary : « choose one at random » : le mode est tiré parmi ceux qui sont possibles (700.2b), sans choix du joueur. */
export function tirerLeMode(g: GameState, card: CardInstance, effects: SpellEffects, possibles: number[]): void {
  const r = nextRandom(g.rngState);
  g.rngState = r.state;
  const i = possibles[Math.floor(r.value * possibles.length)]!;
  card.modes = { chosen: [i] };
  log(g, null, `Mode tiré au hasard pour ${cardName(g, card)} : « ${effects.modes!.list[i]!.label} ».`);
  emit(g, { type: "action", action: "hasard", playerId: card.controllerId });
}

/** Un sort ou une capacité modale (« Choose one or more — ») attend le choix de son contrôleur. */
export function startModes(g: GameState, card: CardInstance, effects: SpellEffects): boolean {
  if (!effects.modes || card.modes?.chosen || allModesForced(g, card, effects)) return false;
  // Kimoyo Beads : tous les modes ont déjà été choisis, rien à faire.
  const done = effects.modes.exclusive && card.ability ? modesAlreadyChosen(g, g.cards[card.ability.sourceId], effects.modes) : [];
  if (effects.modes.exclusive && done.length >= effects.modes.list.length) {
    card.modes = { chosen: [] };
    return false;
  }
  card = editCardOf(g, card);
  card.modes = {};
  log(g, null, `${g.players[card.controllerId]!.name} choisit les modes de ${cardName(g, card)}.`);
  return true;
}


/** Les effets à appliquer : ceux du sort, puis ceux des modes choisis (dans l'ordre imprimé). */
export function withModes(effects: SpellEffects, card: CardInstance): Effect[] {
  // Les effets des modes choisis sont déjà ajoutés (`flattenModes`) par `spellEffectsOf` et `abilityEffects`.
  void card;
  return effects.effects;
}


/** La carte exilée peut-elle encore être lancée (rebond, cascade) ? */
export function exilePermissionHolds(g: GameState, card: CardInstance): boolean {
  const p = card.castPermission;
  if (!p || (card.zone !== "exile" && card.zone !== "graveyard" && !(card.zone === "hand" && p.fromHand) && !(card.zone === "library" && p.fromLibrary) && !(card.zone === "command" && p.fromCommand))) return false;
  if (p.when) {
    // 611.2 : la condition est vérifiée au moment de jouer ; la source partie, ses caractéristiques de lanceur suffisent (sa créature a attaqué ou non).
    const caster = p.caster ?? card.ownerId;
    if (!staticConditionHolds(g, p.when.cond, { ...(g.cards[p.when.sourceId] ?? card), controllerId: caster })) return false;
  }
  if (p.laterTurn && g.turn.number <= p.turn) return false;
  if (p.whileControls) {
    const holder = g.cards[p.whileControls];
    return card.zone === "exile" && holder?.zone === "battlefield" && holder.controllerId === (p.caster ?? card.ownerId);
  }
  if (p.auCimetiere) return card.zone === "graveyard";
  if (p.until) return card.zone === "exile";
  if (p.foretell) return g.turn.number > p.turn;
  if (p.plotted || p.warped) return card.zone === "exile" && g.turn.number > p.turn;
  if (p.casterTurnOnly && g.turn.activePlayerId !== (p.caster ?? card.ownerId)) return false;
  if (p.lasting || p.untilNextTurnEnd || p.untilNextEndStep) return card.zone === "exile";
  if (p.whileOnBattlefield) return card.zone === "exile" && g.cards[p.whileOnBattlefield]?.zone === "battlefield";
  if (p.turn !== g.turn.number) return false;
  if (p.step && g.turn.step !== p.step) return false;
  return true;
}


/** 608.2g : met le sort `cardId` sous les objets arrivés sur la pile depuis `before` (capacités déclenchées pendant la résolution). */
export function placeUnderNewTriggers(g: GameState, cardId: CardInstanceId, before: CardInstanceId[]): void {
  const at = g.stack.indexOf(cardId);
  if (at < 0) return;
  const first = g.stack.findIndex((id, i) => i < at && !before.includes(id));
  if (first < 0) return;
  g.stack.splice(at, 1);
  g.stack.splice(first, 0, cardId);
}


/** Improvisation Capstone : propose la carte suivante de la file (« any number of spells »), s'il en reste en exil. */
export function promoteCastQueue(g: GameState, playerId: PlayerId, queue: CardInstanceId[] | undefined, stackBefore?: CardInstanceId[], extra?: { totalMv?: number; left?: number; must?: boolean; unParProprietaire?: true }): void {
  // Un sort qui n'est plus proposé (« up to two spells », « total mana value N or less ») perd sa permission : il ne se lance que pendant cette résolution.
  const retirer = (id: CardInstanceId) => {
    if (g.cards[id]?.castPermission && !g.cards[id]!.castPermission!.copy) delete editCard(g, id).castPermission;
  };
  if (extra?.left !== undefined && extra.left <= 0) {
    for (const id of queue ?? []) retirer(id);
    return;
  }
  // 608.2g / 603.3 : les sorts déjà lancés pendant la même résolution restent sous les capacités déclenchées depuis l'offre ;
  // le suivant se place au-dessus d'eux, mais sous ces capacités.
  const before = stackBefore ? g.stack.filter((id) => stackBefore.includes(id) || !g.cards[id]?.ability) : undefined;
  // « total mana value N or less » : un sort qui dépasse ce qui reste n'est plus proposé, même choisi en premier dans la file.
  const trop = (id: CardInstanceId) => extra?.totalMv !== undefined && (g.cardData[g.cards[id]?.cardId ?? ""]?.manaValue ?? 0) > extra.totalMv;
  for (const id of queue ?? []) if (trop(id)) retirer(id);
  const rest = (queue ?? []).filter((id) => !trop(id));
  while (rest.length > 0) {
    const id = rest.shift()!;
    const c = g.cards[id];
    if (!c?.castPermission || !["exile", "hand", "library", "graveyard"].includes(c.zone) || !exilePermissionHolds(g, c)) continue;
    {
      // Guff Rewrites History : chaque joueur peut lancer sa carte : la permission dit qui la lance.
      g.pendingCast = { ...(before ? { stackBefore: before } : {}), cardId: id, playerId: c.castPermission.caster ?? playerId, declined: "stay", ...(rest.length > 0 ? { queue: rest } : {}), ...(extra?.totalMv !== undefined ? { totalMv: extra.totalMv } : {}), ...(extra?.left !== undefined ? { left: extra.left } : {}), ...(extra?.must ? { must: true } : {}), ...(extra?.unParProprietaire ? { unParProprietaire: true } : {}) };
      return;
    }
  }
}


/**
 * Cmdr. Troi, Finale of Promise : après chaque lancer proposé (`lance` : le sort, s'il est sur la pile), la suite « copie ce sort » de la même résolution
 * attend que la file soit vide. Les copies vont au-dessus des sorts lancés, mais sous les capacités déclenchées entre-temps (603.3).
 */
export function suiteDesCopies(g: GameState, offre: NonNullable<GameState["pendingCast"]>, lance?: CardInstanceId): void {
  if (!offre.copier) return;
  const copier = { ...offre.copier, lances: [...offre.copier.lances, ...(lance ? [lance] : [])] };
  if (g.pendingCast) {
    g.pendingCast = { ...g.pendingCast, copier };
    return;
  }
  const joueur = g.players[copier.joueur];
  if (!joueur || joueur.hasConceded) return;
  if (copier.perte) {
    const pertes = new Map<PlayerId, number>();
    for (const id of copier.lances) {
      const sort = g.cards[id];
      if (sort?.zone !== "stack") continue;
      // 202.3e : le {X} d'un sort lancé sans payer son coût vaut 0 ; une carte double ou à double face ne compte que la moitié lancée.
      const data = g.cardData[sort.cardId];
      const face = data?.faces?.[sort.faceIndex];
      const mv = sort.faceDown ? 0 : face && (sort.faceIndex === 0 || face.manaCost) ? manaValueOfCost(face.manaCost) : (data?.manaValue ?? 0);
      pertes.set(sort.ownerId, (pertes.get(sort.ownerId) ?? 0) + mv);
    }
    for (const [id, n] of pertes) {
      if (n <= 0 || g.players[id]?.hasConceded) continue;
      changeLife(g, id, -n);
      log(g, null, `${g.players[id]!.name} perd ${n} PV (${copier.perte.source}).`);
    }
    return;
  }
  if (copier.lances.length === 0) {
    if (copier.sinonPioche) drawCards(g, joueur, copier.sinonPioche);
    return;
  }
  for (const id of copier.lances) {
    const sort = g.cards[id];
    if (sort?.zone !== "stack") continue;
    const copies = copierSort(g, sort, joueur.id, copier.fois, { newTargets: true });
    if (copies.length > 0) log(g, null, `${joueur.name} copie ${cardName(g, sort)}${copies.length > 1 ? ` ${copies.length} fois` : ""}.`);
    for (const k of copies) if (offre.stackBefore) placeUnderNewTriggers(g, k.instanceId, g.stack.filter((x) => offre.stackBefore!.includes(x) || !g.cards[x]?.ability));
  }
}


/** Paradigme : la première fois qu'un joueur résout un sort de ce nom, il pourra en lancer une copie au début de chacune de ses premières phases principales. */
function registerParadigm(g: GameState, card: CardInstance): void {
  const owner = g.players[card.controllerId]!;
  const name = cardName(g, card);
  if (owner.paradigms?.includes(name)) return;
  (owner.paradigms ??= []).push(name);
  (g.delayedTriggers ??= []).push({
    text: "At the beginning of your first main phase, you may cast a copy of that card without paying its mana cost.",
    sourceId: card.instanceId,
    controllerId: owner.id,
    cardId: card.instanceId,
    step: "main1",
    playerId: owner.id,
    repeat: true,
  });
  log(g, null, `${owner.name} met ${name} en paradigme : il pourra en lancer une copie gratuitement au début de chacune de ses premières phases principales.`);
}


/**
 * 715.3d : un sort lancé comme une Aventure qui se résout est exilé par son contrôleur au lieu d'aller au cimetière ;
 * tant que la carte reste exilée, ce joueur peut la lancer, mais pas comme une Aventure (seulement sa face normale).
 * Une copie (715.3c) n'est pas une carte : elle cesse d'exister comme toute copie, sans permission.
 * Un sort contrecarré ou qui quitte la pile sans se résoudre (608.2b) ne passe pas par ici : il va au cimetière.
 */
export function exileResolvedAdventure(g: GameState, card: CardInstance, before?: string): boolean {
  if (card.ability || card.spellCopy || card.isToken) return false;
  if (!/\bAdventure\b/.test(g.cardData[card.cardId]?.faces?.[card.faceIndex]?.typeLine ?? "")) return false;
  if (before) log(g, null, before);
  const controller = card.controllerId;
  const name = cardName(g, card);
  const exiled = moveCardTo(g, card.instanceId, "exile", "top");
  // Un remplacement (commandant renvoyé dans la zone de commandement, 903.9a) peut l'avoir mise ailleurs : pas de permission alors.
  if (exiled.zone !== "exile") return true;
  exiled.castPermission = { free: false, turn: g.turn.number, lasting: true, castFace: 0, reason: "aventure", caster: controller };
  log(g, null, `${name} est exilé(e) (aventure) : ${g.players[controller]!.name} pourra lancer ${cardName(g, exiled)} depuis l'exil.`);
  return true;
}


/** « If you do, it becomes plotted », « … with three time counters on it » : la carte vient d'être exilée au lieu d'aller au cimetière. */
function apresExilEnSeResolvant(g: GameState, carte: CardInstance, puis: NonNullable<CardInstance["exileOnResolvePuis"]>): void {
  if (puis.marqueurs) {
    addCounters(g, carte, puis.marqueurs.kind, puis.marqueurs.n);
    log(g, null, `${cardName(g, carte)} reçoit ${plural(puis.marqueurs.n, "marqueur", "marqueurs")} ${counterLabel(puis.marqueurs.kind)}.`);
  }
  // 702.62a : la suspension (imprimée, ou gagnée ainsi) agit tant que la carte exilée a des marqueurs « temps ».
  if (puis.suspension) {
    const suspendue = editCardOf(g, carte);
    if (!hasSuspend(g, suspendue)) suspendue.gainsSuspend = true;
    suspendue.suspended = true;
  }
  if (puis.complot) {
    // 702.170d : son propriétaire pourra la lancer sans payer, en rythme de rituel, lors d'un prochain tour.
    editCardOf(g, carte).castPermission = { free: true, turn: g.turn.number, plotted: true, reason: "complot" };
    log(g, null, `${cardName(g, carte)} est complotée : ${g.players[carte.ownerId]!.name} pourra la lancer gratuitement lors d'un prochain tour.`);
    emit(g, { type: "action", action: "complote", playerId: carte.ownerId, cardId: carte.instanceId });
  }
}


/** Un éphémère ou un rituel résolu va au cimetière, ou en exil avec le rebond ou l'aventure. */
export function finishSpell(g: GameState, card: CardInstance): void {
  // 724.1b : le sort qui termine le tour est exilé avec le reste de la pile (`terminerLeTour`).
  if (g.finDuTour || g.finDuCombat) return;
  const data = g.cardData[card.cardId];
  const rebound = !!card.castFromHand && (!!card.gainsRebound || motCleDeSortControle(g, card, "rebound") || /^Rebound\b/m.test(data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? ""));
  // River Song's Diary : « exile it instead of putting it into a graveyard as it resolves » (614.1a), exilé avec la source (607.2a).
  // 616.1 : si l'aventure ou le rebond s'appliquent aussi, le contrôleur du sort choisit le remplacement appliqué.
  if (card.exileOnResolveWith && !card.ability && !card.spellCopy) {
    const holder = card.exileOnResolveWith;
    const adventure = !card.isToken && /\bAdventure\b/.test(data?.faces?.[card.faceIndex]?.typeLine ?? "");
    const holderName = g.cards[holder] ? cardName(g, g.cards[holder]!) : "la source";
    const other = adventure ? "aventure" : rebound ? "rebond" : null;
    const pick = other
      ? askReplacementChoice(card.controllerId, `${cardName(g, card)} : quel remplacement appliquer en se résolvant ?`, [{ id: "lien", label: `Exilé avec ${holderName}` }, { id: "autre", label: other === "aventure" ? "Exilé en aventure" : "Exilé avec le rebond" }], "lien")
      : "lien";
    if (pick === "lien") {
      const name = cardName(g, card);
      const retour = card.exileOnResolveRetour;
      const puis = card.exileOnResolvePuis;
      const exiled = moveCardTo(g, card.instanceId, "exile", "top");
      delete exiled.exileOnResolveWith;
      if (exiled.zone === "exile") {
        exiled.exiledWith = holder;
        log(g, null, `${name} est exilé(e) avec ${holderName} au lieu d'aller au cimetière.`);
        if (puis) apresExilEnSeResolvant(g, exiled, puis);
        if (retour) addDelayedAction(g, { action: "returnHand", cardIds: [exiled.instanceId], controllerId: retour, player: "any" });
      }
      return;
    }
  }
  if (card.exileOnResolveWith) delete editCardOf(g, card).exileOnResolveWith;
  if (exileResolvedAdventure(g, card)) return;
  if (rebound) {
    const owner = card.ownerId;
    const name = cardName(g, card);
    const exiled = moveCardTo(g, card.instanceId, "exile", "top");
    exiled.rebound = owner;
    log(g, null, `${name} est exilé (rebond) : ${g.players[owner]!.name} pourra le relancer gratuitement à son prochain entretien.`);
    return;
  }
  // Chiffrement (702.99a) : « Then you may exile this spell card encoded on a creature you control » : après sa résolution, sinon la carte va au cimetière.
  if (!card.ability && !card.spellCopy && /^Cipher\b/m.test(data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? "")) {
    const mine = g.players[card.controllerId]!.zones.battlefield.filter((id) => g.cards[id]!.zone === "battlefield" && /\bCreature\b/.test(currentTypeLine(g, g.cards[id]!)));
    if (mine.length > 0) {
      const name = cardName(g, card);
      const pick = askReplacementChoice(card.controllerId, `${name} : chiffrer la carte sur une créature que tu contrôles ?`, [...mine.map((id) => ({ id, cardId: id, label: cardName(g, g.cards[id]!) })), { id: "no", label: "Ne pas chiffrer" }], mine[0]!);
      if (pick !== "no" && g.cards[pick]?.zone === "battlefield") {
        const exiled = moveCardTo(g, card.instanceId, "exile", "top");
        if (exiled.zone === "exile") {
          exiled.encodedOn = pick;
          log(g, null, `${name} est exilé(e) et chiffré(e) sur ${cardName(g, g.cards[pick]!)}.`);
          return;
        }
        return;
      }
    }
  }
  // Rachat (702.27a) : un sort dont le rachat a été payé revient dans la main de son propriétaire en se résolvant.
  if (!card.ability && !card.spellCopy && !card.exileIfLeaves && card.kicked && kickerInfo(data, card.faceIndex)?.buyback) {
    const name = cardName(g, card);
    moveCardTo(g, card.instanceId, "hand", "top");
    log(g, null, `${name} revient dans la main de ${g.players[card.ownerId]!.name} (rachat).`);
    return;
  }
  // « Exile ~. » (Teferi's Protection).
  if (!card.ability && spellEffectsOf(g, card)?.exileSelf) {
    const name = cardName(g, card);
    const copy = card.spellCopy;
    const exiled = moveCardTo(g, card.instanceId, "exile", "top");
    const withCounters = spellEffectsOf(g, card)?.exileSelfCounters;
    if (withCounters && !copy) {
      // « Exile ~ with three time counters on it » : la carte a la suspension, elle revient donc au bout du compte (702.62a).
      addCounters(g, exiled, withCounters.kind, withCounters.n);
      if (withCounters.kind === "time" && suspendInfo(data, card.faceIndex)) exiled.suspended = true;
      log(g, null, `${name} est exilé(e) avec ${plural(withCounters.n, "marqueur", "marqueurs")} ${counterLabel(withCounters.kind)}.`);
    } else log(g, null, `${name} est exilé(e).`);
    if (!copy && spellEffectsOf(g, card)?.paradigm) registerParadigm(g, card);
    return;
  }
  // Green Sun's Zenith : « Shuffle ~ into its owner's library. » (une copie cesse simplement d'exister).
  if (!card.ability && !card.spellCopy && spellEffectsOf(g, card)?.shuffleSelf) {
    const name = cardName(g, card);
    const owner = g.players[card.ownerId]!;
    moveCardTo(g, card.instanceId, "library", "top");
    shuffleLibrary(g, owner);
    log(g, null, `${name} est mélangé(e) dans la bibliothèque de ${owner.name}.`);
    return;
  }
  const hantise = !card.ability && !card.spellCopy && /^Haunt\b/m.test(data?.faces?.[card.faceIndex]?.oracleText ?? data?.oracleText ?? "");
  const arrivee = moveCardTo(g, card.instanceId, "graveyard", "top");
  if (hantise && arrivee.zone === "graveyard") emit(g, { type: "sortResolu", cardId: card.instanceId });
}


/**
 * Met une copie du sort sur la pile (règle 707.10) : mêmes cibles, X et modes ; elle n'est pas lancée.
 * Une copie de sort de permanent devient un jeton en se résolvant ; une copie d'éphémère ou de rituel
 * cesse d'exister en quittant la pile. `newTargets` : son contrôleur peut lui choisir de nouvelles cibles.
 */
/** Coûts alternatifs (`castAlt`) qu'une copie de sort reprend tels quels (707.10). */
const COPIED_CAST_ALT = new Set<NonNullable<CardInstance["castAlt"]>>(["dash", "blitz", "spectacle", "surge", "emerge", "prowl", "sneak", "mayhem", "freerunning", "web-slinging"]);

export function copySpellOnStack(g: GameState, spell: CardInstance, controllerId: PlayerId, newTargets?: boolean, except?: CopyExcept, targetsOverride?: Target[]): CardInstance {
  // 707.9 : « except the copy isn't legendary » (Storm of Saruman) : une donnée de carte modifiée, à une seule face.
  const copy = newInstance(g, except ? copyDataWith(g, spell.cardId, spell.faceIndex, except) : spell.cardId, controllerId, "stack");
  copy.faceIndex = except ? 0 : spell.faceIndex;
  copy.isToken = true;
  copy.spellCopy = true;
  if (spell.targets) copy.targets = spell.targets.map((t) => ({ ...t }));
  if (targetsOverride) copy.targets = targetsOverride.map((t) => ({ ...t }));
  if (spell.xValue !== undefined) copy.xValue = spell.xValue;
  if (spell.modes) copy.modes = structuredClone(spell.modes);
  if (spell.castWithCommander) copy.castWithCommander = true;
  if (spell.condLancement) copy.condLancement = { ...spell.condLancement };
  if (spell.nombreAuLancement !== undefined) copy.nombreAuLancement = spell.nombreAuLancement;
  if (spell.revelee) copy.revelee = { ...spell.revelee };
  // 707.10 : la copie reprend le cadeau promis (coût supplémentaire payé).
  if (spell.giftTo) copy.giftTo = spell.giftTo;
  if (spell.extraPaid) copy.extraPaid = true;
  // 707.10 : la copie reprend aussi le kicker payé (702.33d), et lequel (702.33f).
  if (spell.kicked) {
    copy.kicked = true;
    if (spell.kickCount !== undefined) copy.kickCount = spell.kickCount;
    if (spell.kickedWith) copy.kickedWith = [...spell.kickedWith];
  }
  if (spell.chapter !== undefined) copy.chapter = spell.chapter;
  // 707.10 : le coût alternatif ou supplémentaire payé fait partie des choix du lancement que la copie reprend
  // (Baleful Mastery : « if the {1}{B} cost was paid » garde sa seconde cible ; surcharge, évocation, Bargain…).
  if (spell.alternative) copy.alternative = true;
  if (spell.bargained) copy.bargained = true;
  if (spell.evoked) copy.evoked = true;
  if (spell.escaped) copy.escaped = true;
  if (spell.foretold) copy.foretold = true;
  // Pas les coûts qui changent les données ou l'objet (mutation, prototype, grâce…), gérés à part.
  if (spell.castAlt && COPIED_CAST_ALT.has(spell.castAlt)) {
    copy.castAlt = spell.castAlt;
    copy.castAltTurn = spell.castAltTurn;
  }
  if (spell.sneakAttack) copy.sneakAttack = { ...spell.sneakAttack };
  g.stack.push(copy.instanceId);
  const specs = spell.targets && spell.targets.length > 0 ? spellEffectsOf(g, copy)?.targets : undefined;
  if (newTargets && specs && specs.length > 0) copy.newTargets = true;
  else emitTargeted(g, copy, null);
  // 707.10 : la copie n'est pas lancée, mais « cast or copy » (Magecraft) la voit.
  const data = g.cardData[spell.cardId];
  const face = data?.faces?.[spell.faceIndex];
  if (data) {
    const costText = face?.manaCost ?? data.manaCost;
    const typeLine = face?.typeLine ?? data.typeLine;
    const record: CastRecord = {
      cardId: copy.instanceId,
      typeLine,
      colors: face ? colorsOfCost(face.manaCost) : data.colors,
      manaValue: (face ? manaValueOfCost(face.manaCost) : data.manaValue) + (spell.xValue ?? 0) * (costText.match(/\{X\}/g)?.length ?? 0),
      fromHand: false,
      hasX: /\{X\}/.test(costText),
    };
    emit(g, { type: "cast", playerId: controllerId, cardId: copy.instanceId, typeLine, spell: record, copied: true });
  }
  return copy;
}


/** Les données d'un sort Arcane avec le texte des cartes raccordées (702.47b), sans leur ligne de raccord. */
export function splicedData(g: GameState, dataId: string, faceIndex: number, spliced: string[]): string {
  const id = `splice:${dataId}@${faceIndex}+${spliced.join("+")}`;
  if (g.cardData[id]) return id;
  const data = g.cardData[dataId]!;
  const texts = spliced.map((s) => (g.cardData[s]?.oracleText ?? "").split("\n").filter((l) => !/^Splice onto \w/i.test(l)).join("\n").replaceAll(g.cardData[s]?.name ?? "\u0000", data.name));
  const base = data.faces?.[faceIndex]?.oracleText ?? data.oracleText;
  g.cardData[id] = { ...data, id, oracleText: [base, ...texts].join("\n"), faces: undefined };
  return id;
}


/** Fusion (702.102) : les données d'un sort scindé fusionné (coût total, texte des deux moitiés, gauche puis droite). */
export function fusedData(g: GameState, dataId: string): string {
  const id = `fuse:${dataId}`;
  if (g.cardData[id]) return id;
  const data = g.cardData[dataId]!;
  const faces = data.faces!;
  const text = faces.map((f) => (f.oracleText ?? "").split("\n").filter((l) => !/^Fuse\b/i.test(l)).join("\n").replaceAll(f.name, data.name)).join("\n");
  const typeLine = [...new Set(faces.map((f) => f.typeLine ?? ""))].join(" // ");
  g.cardData[id] = { ...data, id, oracleText: text, typeLine, manaCost: faces.map((f) => f.manaCost ?? "").join(""), faces: undefined };
  return id;
}


/** Grâce (702.103b) : les données d'Aura d'une carte lancée pour son coût de grâce (sans types ni sous-types de créature). */
export function bestowData(g: GameState, dataId: string): string {
  const id = `bestow:${dataId}`;
  if (g.cardData[id]) return id;
  const data = g.cardData[dataId]!;
  const [types] = data.typeLine.split(/\s+[—–-]\s+/);
  const typeLine = `${types!.replace(/\bCreature\s*/, "").trim()} — Aura`;
  const oracleText = `Enchant creature\n${data.oracleText}`;
  const { power: _p, toughness: _t, ...rest } = data;
  g.cardData[id] = { ...rest, id, typeLine, oracleText };
  return id;
}


/** Grâce (702.103e, f) : l'Aura cesse d'être « bestowed » et redevient une créature enchantement. */
export function unbestow(g: GameState, card: CardInstance): void {
  const original = card.originalCardId;
  if (!original) return;
  card = editCardOf(g, card);
  card.cardId = original;
  delete card.originalCardId;
  delete card.bestowed;
  log(g, null, `${cardName(g, card)} n'enchante plus rien : elle redevient une créature (grâce).`);
}


/** Licides : les données de l'Aura (enchantement, sans ses autres types : 205.1a), sans la capacité perdue, avec l'action spéciale qui met fin à l'effet. */
export function auraDeLicide(g: GameState, dataId: string, cout: string): string {
  const id = `licide:${dataId}`;
  if (g.cardData[id]) return id;
  const { power: _p, toughness: _t, ...data } = g.cardData[dataId]!;
  const reste = data.oracleText.split("\n").filter((l) => !/\bbecomes an Aura enchantment with enchant creature\b/i.test(l));
  g.cardData[id] = { ...data, id, typeLine: `${/^Legendary\b/.test(data.typeLine) ? "Legendary " : ""}Enchantment — Aura`, oracleText: ["Enchant creature", ...reste, `${cout}: End this effect.`].join("\n") };
  return id;
}


/** Les sous-types d'une ligne de type (après le tiret). */
export function subtypesOf(typeLine: string): string[] {
  const part = typeLine.split(/\s+[—–-]\s+/)[1];
  return part ? part.split(/\s+/).filter(Boolean) : [];
}


/** Les données d'une carte lancée prototypée (702.160) : coût, couleur, valeur de mana, force et endurance du prototype. */
/** Salles (709.5) : une carte à deux moitiés qui partagent la ligne de type « Room ». */
export function isRoomData(d: CardData | undefined): boolean {
  return !!d && d.faces?.length === 2 && d.faces.every((f) => /\bRoom\b/.test(f.typeLine));
}


/**
 * Les caractéristiques d'une Salle sur le champ de bataille (709.5) : seulement le nom, le coût de mana et le texte des
 * portes déverrouillées, la ligne de type partagée. Données mises en cache par combinaison de portes.
 */
export function roomData(g: GameState, baseId: string, unlocked: [boolean, boolean]): string {
  const id = `salle:${baseId}:${unlocked.map((u) => (u ? 1 : 0)).join("")}`;
  if (g.cardData[id]) return id;
  const base = g.cardData[baseId]!;
  const faces = base.faces!;
  const costs = base.manaCost.split(" // ");
  const open = faces.map((f, i) => ({ f, cost: f.manaCost || costs[i] || "" })).filter((_, i) => unlocked[i]);
  const cost = open.map((o) => o.cost).join("");
  g.cardData[id] = {
    ...base,
    id,
    salle: baseId,
    // 709.5 : sans porte déverrouillée, la Salle n'a pas de nom ; celui de la carte reste pour l'affichage seulement.
    ...(open.length === 0 ? { sansNom: true as const } : {}),
    name: open.length > 0 ? open.map((o) => o.f.name).join(" // ") : base.name,
    typeLine: faces[0]!.typeLine,
    // 709.5h : « When you unlock this door » appartient à cette porte-là : on la numérote pour que la capacité ne se déclenche que pour elle.
    oracleText: faces.map((f, i) => (unlocked[i] ? f.oracleText.replace(/\bWhen you unlock this door\b/g, `When you unlock door ${i}`) : null)).filter((t): t is string => t !== null).join("\n"),
    manaCost: cost,
    manaValue: manaValueOfCost(cost),
    colors: colorsOfCost(cost),
    faces: undefined,
  };
  return id;
}


/** Donne à une Salle ses portes déverrouillées et les données de carte qui vont avec. */
export function setRoomDoors(g: GameState, card: CardInstance, unlocked: [boolean, boolean]): void {
  const baseId = roomBase(g, card);
  if (!baseId) return;
  card = editCardOf(g, card);
  card.unlocked = unlocked;
  card.cardId = roomData(g, baseId, unlocked);
  card.faceIndex = 0;
}

/** Les données entières (deux moitiés) d'une Salle, quelles que soient ses portes ; `undefined` si ce n'en est pas une. */
export function roomBase(g: GameState, card: CardInstance): string | undefined {
  const data = g.cardData[card.cardId];
  return data?.salle ?? (isRoomData(data) ? card.cardId : undefined);
}

/**
 * 709.5c, 707.2 : un permanent devenu une copie de Salle (ou un jeton copie) en a les deux moitiés, avec ses propres portes
 * déverrouillées : aucune s'il n'en avait pas.
 */
export function accorderSalles(g: GameState): void {
  for (const c of Object.values(g.cards)) if (c.zone === "battlefield" && !c.faceDown && isRoomData(g.cardData[c.cardId])) setRoomDoors(g, c, c.unlocked ?? [false, false]);
}

/** Donne (709.5f) ou retire (709.5g) la désignation « déverrouillée » d'une porte ; rend faux si la porte l'avait déjà (ou ne l'avait pas). */
export function changeDoor(g: GameState, card: CardInstance, door: 0 | 1, open: boolean, playerId: PlayerId): boolean {
  const base = roomBase(g, card);
  if (!base || card.zone !== "battlefield" || card.faceDown || !!card.unlocked?.[door] === open) return false;
  const doors: [boolean, boolean] = [card.unlocked?.[0] ?? false, card.unlocked?.[1] ?? false];
  doors[door] = open;
  setRoomDoors(g, card, doors);
  // 709.5h-i : « When you unlock this door », « whenever you fully unlock a Room ».
  if (open) emit(g, { type: "doorUnlocked", playerId, cardId: card.instanceId, door, full: doors[0] && doors[1] });
  return true;
}


/** Ce que coûte le déverrouillage d'une porte : son coût de mana, moins les réductions (Inquisitive Glimmer). */
export function unlockCost(g: GameState, card: CardInstance, door: 0 | 1): { cost: string; reduction: number } | null {
  const base = g.cardData[roomBase(g, card) ?? ""];
  if (!isRoomData(base) || card.faceDown || card.zone !== "battlefield" || card.unlocked?.[door]) return null;
  const cost = base!.faces![door]!.manaCost || base!.manaCost.split(" // ")[door] || "";
  return { cost, reduction: unlockReduction(g, card.controllerId) };
}


export function prototypeData(g: GameState, dataId: string): string {
  const id = `proto:${dataId}`;
  if (g.cardData[id]) return id;
  const data = g.cardData[dataId]!;
  const info = prototypeInfo(data);
  if (!info) return dataId;
  g.cardData[id] = { ...data, id, manaCost: info.cost, manaValue: manaValueOfCost(info.cost), colors: colorsOfCost(info.cost), power: info.power, toughness: info.toughness };
  return id;
}


/** Index du choix « enter as a copy » dans `choices` d'un sort de permanent. */
export const COPY_CHOICE = -1;

/** Mutation : le propriétaire choisit de mettre la carte au-dessus ou au-dessous (702.140c). */
export const MUTATE_CHOICE = -2;

/** Déchaîner, émeute : arriver avec un marqueur +1/+1 ou non. */
export const ENTER_COUNTER_CHOICE = -3;

/** Dévorer : les créatures sacrifiées en arrivant. */
export const DEVOUR_CHOICE = -4;



/** Les données d'un permanent fusionné : celles de la carte du dessus, avec les capacités de toutes ses cartes (702.140e). */
function mergedData(g: GameState, merged: NonNullable<CardInstance["merged"]>): string {
  const id = `mut:${merged.map((m) => `${m.cardId}@${m.faceIndex}`).join("|")}`;
  if (g.cardData[id]) return id;
  const faceOf = (m: (typeof merged)[number]) => {
    const d = g.cardData[m.cardId]!;
    const f = d.faces?.[m.faceIndex];
    return { d, f, text: f?.oracleText ?? d.oracleText };
  };
  const top = faceOf(merged[0]!);
  const base = top.d;
  g.cardData[id] = {
    ...base,
    id,
    oracleId: id,
    name: top.f?.name ?? base.name,
    manaCost: top.f?.manaCost ?? base.manaCost,
    typeLine: top.f?.typeLine ?? base.typeLine,
    oracleText: merged.map((m) => faceOf(m).text).filter(Boolean).join("\n"),
    keywords: [...new Set(merged.flatMap((m) => g.cardData[m.cardId]!.keywords))],
    ...(top.f?.power !== undefined ? { power: top.f.power, toughness: top.f.toughness } : {}),
  };
  delete g.cardData[id]!.faces;
  return id;
}


/** Fusionne le sort qui mute avec sa cible (702.140c) : un seul permanent, le même objet que la cible. */
export function mergeOnto(g: GameState, spell: CardInstance, host: CardInstance, onTop: boolean): void {
  const own: NonNullable<CardInstance["merged"]> = host.merged ?? [{ cardId: host.cardId, faceIndex: host.faceIndex, ownerId: host.ownerId, isCommander: host.isCommander, isToken: host.isToken, self: true }];
  const added = { cardId: spell.cardId, faceIndex: spell.faceIndex, ownerId: spell.ownerId, isCommander: spell.isCommander, isToken: spell.isToken };
  const merged = onTop ? [added, ...own] : [...own, added];
  const name = cardName(g, spell);
  const hostName = cardName(g, host);
  removeFromZone(g, spell);
  delete g.cards[spell.instanceId];
  host = editCardOf(g, host);
  host.merged = merged;
  host.cardId = mergedData(g, merged);
  host.faceIndex = 0;
  host.timestamp = nextTimestamp(g);
  log(g, null, `${name} mute ${onTop ? "au-dessus" : "au-dessous"} de ${hostName} : ${cardName(g, host)} est fait de ${merged.length} cartes.`);
  heriterCommandant(g, host, spell);
  host.timesMutated = (host.timesMutated ?? 0) + 1;
  emit(g, { type: "mutated", cardId: host.instanceId, controllerId: host.controllerId });
}


/** 903.3b-c : un permanent fait de plusieurs cartes, dont un commandant, est ce commandant : il en garde les blessures et le surcoût. */
function heriterCommandant(g: GameState, permanent: CardInstance, ajoutee: CardInstance): void {
  if (!ajoutee.isCommander || permanent.isCommander) return;
  permanent.isCommander = true;
  suivreCommandant(g, ajoutee.instanceId, permanent.instanceId);
}

function suivreCommandant(g: GameState, de: CardInstanceId, vers: CardInstanceId): void {
  for (const p of Object.values(g.players)) {
    renameKey(p.commanderDamage, de, vers);
    renameKey(p.commanderCasts, de, vers);
  }
}


/**
 * Fusion (701.42, 712.4) : les deux cartes exilées deviennent un seul permanent, la carte résultat ; il arrive sur le champ de bataille
 * (c'est un nouvel objet). Comme un permanent muté, il part avec ses deux cartes.
 */
export function meldInto(g: GameState, a: CardInstance, b: CardInstance, data: CardData): CardInstance | undefined {
  g.cardData[data.id] ??= data;
  const first = moveCardTo(g, a.instanceId, "exile", "top");
  const second = moveCardTo(g, b.instanceId, "exile", "top");
  if (first.zone !== "exile" || second.zone !== "exile") return undefined;
  // 701.42b-c : un jeton, une copie (redevenue elle-même en exil) ou deux cartes d'une autre paire ne s'assemblent pas ; les cartes restent en exil.
  const vraiNom = (c: CardInstance) => (c.isToken || !g.cards[c.instanceId] ? "" : (g.cardData[c.cardId]?.name ?? ""));
  if (!isMeldPair(data.name, vraiNom(first), vraiNom(second))) {
    log(g, null, `${data.name} n'est pas assemblée : il faut les deux vraies cartes (701.42b). Ce qui est exilé le reste.`);
    return undefined;
  }
  const entry = (c: CardInstance, self: boolean) => ({ cardId: c.cardId, faceIndex: c.faceIndex, ownerId: c.ownerId, isCommander: c.isCommander, isToken: c.isToken, ...(self ? { self: true } : {}) });
  const merged = [entry(first, true), entry(second, false)];
  removeFromZone(g, second);
  delete g.cards[second.instanceId];
  first.cardId = data.id;
  first.faceIndex = 0;
  first.merged = merged;
  heriterCommandant(g, first, second);
  const melded = moveCardTo(g, first.instanceId, "battlefield", "top", { controllerId: first.ownerId });
  log(g, null, `${g.cardData[merged[0]!.cardId]?.name ?? "?"} et ${g.cardData[merged[1]!.cardId]?.name ?? "?"} fusionnent en ${cardName(g, melded)}.`);
  return melded;
}


/** 712.21a, 730.3a : le propriétaire range dans l'ordre de son choix les cartes d'un permanent fusionné mises dans sa bibliothèque, sans le révéler. */
function ordonnerEnBibliotheque(g: GameState, card: CardInstance, autres: CardInstanceId[]): void {
  const list = zoneList(g, card);
  const reste = [card.instanceId, ...autres].filter((id) => list.includes(id)).sort((a, b) => list.indexOf(a) - list.indexOf(b));
  if (reste.length < 2 || g.players[card.ownerId]!.hasConceded) return;
  const places = reste.map((id) => list.indexOf(id));
  for (const place of places) {
    const choix = reste.length === 1 ? 0 : Number(askReplacementChoice(card.ownerId, "Permanent fusionné mis dans ta bibliothèque : quelle carte au-dessus des autres ?", reste.map((id, i) => ({ id: String(i), label: g.cardData[g.cards[id]!.cardId]?.name ?? "?" })), "0", true));
    list[place] = reste.splice(choix, 1)[0]!;
  }
}


/** Un permanent fusionné quitte le champ de bataille : chacune de ses cartes va dans la même zone (702.140f) ; les jetons cessent d'exister. */
export function splitMerged(g: GameState, card: CardInstance, to: Zone, position: "top" | "bottom" | number): void {
  const merged = card.merged!;
  delete card.merged;
  const self = merged.find((m) => m.self);
  if (self && /^(mut|meld):/.test(card.cardId)) {
    card.cardId = self.cardId;
    card.faceIndex = self.faceIndex;
  }
  const autreCommandant = card.isCommander && self && !self.isCommander;
  if (autreCommandant) card.isCommander = false;
  const autres: CardInstanceId[] = [];
  for (const m of merged) {
    if (m.self || m.isToken || !g.players[m.ownerId]) continue;
    // 903.9b / 702.140 : un commandant sous la pile mutée qui irait en main ou en bibliothèque peut aller en zone de commandement à la place.
    let dest = to;
    if (m.isCommander && (to === "hand" || to === "library") && !g.players[m.ownerId]!.hasConceded) {
      const label = g.cardData[m.cardId]?.faces?.[m.faceIndex]?.name ?? g.cardData[m.cardId]?.name ?? "Le commandant";
      const answer = askReplacementChoice(m.ownerId, `${label} irait ${zoneTo(to)} : zone de commandement à la place ?`, [{ id: "command", label: "Zone de commandement" }, { id: "stay", label: to === "hand" ? "En main" : "En bibliothèque" }], "command");
      if (answer === "command") dest = "command";
    }
    const c = newInstance(g, m.cardId, m.ownerId, dest);
    c.isCommander = m.isCommander;
    if (m.isCommander && autreCommandant) suivreCommandant(g, card.instanceId, c.instanceId);
    c.revealedTo = HIDDEN_ORDERED_ZONES.has(dest) ? [] : [...g.turnOrder];
    insertAt(zoneList(g, c), c.instanceId, dest, dest === to ? position : "top");
    log(g, null, dest === to ? `${cardName(g, c)} va ${zoneTo(dest)}.` : `${g.players[m.ownerId]!.name} met ${cardName(g, c)} dans la zone de commandement à la place.`);
    if (dest === "graveyard") noterAuCimetiere(g, c, "battlefield");
    if (dest === "exile") emit(g, { type: "putIntoExile", cardId: c.instanceId, from: "battlefield", ownerId: c.ownerId });
    if (dest === card.zone) autres.push(c.instanceId);
  }
  if (card.zone === "library" && typeof position !== "number") ordonnerEnBibliotheque(g, card, autres);
  if (autres.length > 0 && !card.isToken) V.scissions?.set(card.instanceId, { zone: card.zone, autres });
}
