import { askReplacementChoice } from "./replacement.js";
import { opponentsOf } from "./reducer-degats.js";
import { poserHote } from "./hote-evenement.js";
import { performRestart } from "./reducer-restart.js";
import { editCardOf } from "./etat-copie.js";
import { BLOCKS_EACH_ATTACKER, ALL_MUST_BLOCK, BLOCKS_EACH_COMBAT, MUST_BE_BLOCKED, MUST_BE_BLOCKED_BY_ONE, mustBeBlockedBySubtype } from "./text.js";
import { nextRandom } from "./rng.js";
import { auraTarget, thresholdValue, isLegalTarget, matchesPermanent, targetSetError, legaliteDesCibles, expandTargetSpecs, fixerNombresDeCibles, specAt, rangCible, rangerCibles, rangsValides, remplacerCible, ciblesParRang, spellEffectsOf, flattenModes, type SpellEffects, type Target, type TargetSpec } from "./effects.js";
import { sagaChapters } from "./triggers-acces.js";
import { siTient } from "./triggers-si.js";
import { triggerConditionHolds, ifStateHolds, stackAbilityEffects, stackTrigger } from "./triggers.js";
import { resoudreDepuisLeDonneur } from "./donneur.js";
import { unSeulBloqueur, motCleDeSortControle, hasCreatureType, combatDuties, sourceLastKnown, staticsOfKind } from "./statics.js";
import { battlefield } from "./statics-acces.js";
import { withLayerScope, withReadOnlyLayers } from "./layers.js";
import { blockedBy, blockersOf, blockLimit, type CombatState, blockRestriction, minBlockersOf, canBlockFree, cantBlock, isCreature, maxBlockersOf } from "./combat.js";
import { type CardInstance, type CardInstanceId, type GameState, type PlayerId, type PlayerState } from "./types.js";
import { areTeammates, comptesDeJoueurs } from "./modes.js";
import { modesAlreadyChosen, startModes, tirerLeMode, withModes } from "./reducer-sorts.js";
import { TRIGGER_KEY, anyNumberSlots, emit } from "./reducer-instances.js";
import { exchangeRelationHolds, requiredTargets } from "./reducer-permanents.js";
import { moveCardTo } from "./reducer-zones.js";
import { cardName, defendingPlayerOf, log } from "./reducer-divers.js";
import { addCounters, avecPoseur } from "./reducer-marqueurs.js";
import { applySpellEffects, lateSurveilPending, startScry } from "./reducer-effets.js";
import { startCardChoice } from "./reducer-choix-cartes.js";
import { ActionError } from "./reducer-types.js";
import { defendingSide } from "./reducer-combat.js";

/** Spellskite (115.7c) : les emplacements de cible d'un sort ou d'une capacité sur la pile qui peuvent devenir `self` (cible légale). */
export function retargetSlotsToSelf(g: GameState, spell: CardInstance, self: CardInstance): number[] {
  const specs = stackTargetSpecs(g, spell);
  const slots: number[] = [];
  (spell.targets ?? []).forEach((t, k) => {
    if (t.kind === "card" && t.id === self.instanceId) return;
    const spec = specs[rangCible(spell.targets!, k)];
    if (spec && isLegalTarget(g, spec, { kind: "card", id: self.instanceId }, spell.controllerId, spell.instanceId)) slots.push(k);
  });
  return slots;
}


/** Toutes les cibles valables pour une spécification. */
export function legalTargets(...args: Parameters<typeof legalTargetsIn>): ReturnType<typeof legalTargetsIn> {
  return withReadOnlyLayers(args[0], () => legalTargetsIn(...args));
}
function legalTargetsIn(g: GameState, spec: Parameters<typeof isLegalTarget>[1], casterId: PlayerId, sourceId: string): Target[] {
  const candidates: Target[] = [
    ...g.turnOrder.map((id) => ({ kind: "player", id }) as Target),
    ...g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield).map((id) => ({ kind: "card", id }) as Target),
    ...g.stack.map((id) => ({ kind: "card", id }) as Target),
    ...(spec.graveyard ? g.turnOrder.flatMap((id) => g.players[id]!.zones.graveyard).map((id) => ({ kind: "card", id }) as Target) : []),
    // Riftsweeper : une carte en exil.
    ...(spec.exiledFaceUp || spec.exiledOfOpponent || spec.exiledOfEvent || spec.exiledWithSource || spec.suspended ? g.turnOrder.flatMap((id) => g.players[id]!.zones.exile).map((id) => ({ kind: "card", id }) as Target) : []),
  ];
  return candidates.filter((t) => isLegalTarget(g, spec, t, casterId, sourceId));
}


/** Les emplacements de cibles d'un sort ou d'une capacité de ce joueur (« for each opponent », « for each player », « any number of target »). */
export function emplacementsCibles(g: GameState, specs: TargetSpec[], playerId: PlayerId): TargetSpec[] {
  const { adversaires, joueurs } = comptesDeJoueurs(g, playerId);
  return expandTargetSpecs(specs, adversaires, anyNumberSlots(g), joueurs);
}


/**
 * 700.2b / 603.3c : les modes d'une capacité déclenchée sur la pile qui peuvent être choisis : ceux dont chaque cible
 * obligatoire a au moins un choix légal (« Goad target creature that player controls » sans créature : impossible), hors
 * ceux déjà pris (« choose one that hasn't been chosen »). Sert au moteur (refus d'un mode illégal, retrait de la capacité
 * quand aucun mode n'est possible) et aux bots.
 */
export function legalModes(g: GameState, card: CardInstance): number[] {
  const ability = card.ability;
  if (!ability) return [];
  const base = stackAbilityEffects(g.cardData[card.cardId], ability);
  const spec = base?.modes;
  if (!base || !spec) return [];
  const taken = spec.exclusive ? modesAlreadyChosen(g, g.cards[ability.sourceId], spec) : [];
  return spec.list.flatMap((mode, i) => {
    if (taken.includes(i)) return [];
    const specs = emplacementsCibles(g, mode.targets ?? [], card.controllerId);
    const ok = obligatoires(specs).every((k) => legalTargets(g, specs[k]!, card.controllerId, card.instanceId).length > 0);
    return ok ? [i] : [];
  });
}


/** Balor : « Each mode must target a different player » : y a-t-il un joueur différent à viser pour chacun des modes choisis (700.2b) ? */
export function modesVisentJoueursDifferents(g: GameState, card: CardInstance, chosen: number[]): boolean {
  const base = card.ability && stackAbilityEffects(g.cardData[card.cardId], card.ability);
  const specs = chosen.flatMap((i) => base?.modes?.list[i]?.targets ?? []).filter((s) => s.differentPlayers);
  return assezDeCiblesDistinctes(specs, specs.map((s) => legalTargets(g, s, card.controllerId, card.instanceId)), obligatoires(specs));
}


/**
 * 603.3c : reste-t-il assez de modes choisissables ensemble pour cette capacité ? Sinon elle quitte la pile (Shadrix Silverquill
 * face à un seul joueur ciblable : « each mode must target a different player » ; Lita : tous les modes déjà choisis ce tour).
 */
export function assezDeModes(g: GameState, card: CardInstance): boolean {
  const spec = card.ability && stackAbilityEffects(g.cardData[card.cardId], card.ability)?.modes;
  if (!spec || spec.countX) return true;
  const possibles = legalModes(g, card);
  const min = modesMin(spec);
  if (possibles.length < min) return false;
  const chercher = (debut: number, pris: number[]): boolean =>
    pris.length === min ? modesVisentJoueursDifferents(g, card, pris) : possibles.slice(debut).some((i, k) => chercher(debut + k + 1, [...pris, i]));
  return chercher(0, []);
}


/** Les rangs des cibles obligatoires (601.2c) : un « up to one target » peut rester vide, même suivi d'une cible obligatoire. */
export function obligatoires(specs: TargetSpec[]): number[] {
  return specs.flatMap((s, i) => (s.upTo || s.anyNumber ? [] : [i]));
}


/** Le nombre minimal de modes à choisir pour cette capacité (« Choose two — » : 2). */
export function modesMin(spec: NonNullable<SpellEffects["modes"]>): number {
  return Math.max(1, spec.min);
}


/** Effets de la capacité déclenchée sur la pile, relus depuis le texte de sa source. */
export function abilityEffects(g: GameState, card: CardInstance): SpellEffects | undefined {
  const ability = card.ability;
  if (!ability) return undefined;
  const effects = stackAbilityEffects(g.cardData[card.cardId], ability);
  return effects && flattenModes(effects, card.modes?.chosen);
}


export function resolveAbility(g: GameState, card: CardInstance): void {
  const ability = card.ability!;
  // Surveillance faite à la fin : les autres effets sont déjà appliqués.
  if (card.scry?.after && card.scry.done) {
    moveCardTo(g, card.instanceId, "graveyard", "top");
    return;
  }
  let effects = abilityEffects(g, card);
  // Capacité activée ou réflexive : le mode au hasard des capacités déclenchées est tiré en les mettant sur la pile.
  if (effects?.modes?.random && !card.modes?.chosen) {
    tirerLeMode(g, card, effects, effects.modes.list.map((_, i) => i));
    effects = abilityEffects(g, card);
  }
  const choisies = card.targets ?? [];
  if (!effects) {
    moveCardTo(g, card.instanceId, "graveyard", "top");
    return;
  }
  // L'hôte de l'Aura à la résolution (elle a pu être attachée ailleurs depuis).
  if (effects.hote && !card.pause) poserHote(g, card, ability);
  const trigger = stackTrigger(g.cardData[card.cardId], ability);
  // 603.4 : les conditions se revérifient au début de la résolution, pas quand elle reprend après un choix.
  const reprise = card.pause;
  // Bloodchief Ascension : condition d'état revérifiée à la résolution (603.4).
  // Écho : la condition a été vérifiée avant la réponse du joueur (le drapeau est retiré à sa réponse).
  const moment = { ...(ability.eventCardMoves !== undefined ? { eventCardMoves: ability.eventCardMoves } : {}), ...(ability.statsAuDeclenchement ? { eventStats: ability.statsAuDeclenchement } : {}) };
  if (!reprise && trigger?.ifState && !(trigger.unless?.echo && ability.unlessPaid !== undefined) && !ifStateHolds(g, trigger.ifState, card.controllerId, ability.sourceId ?? card.instanceId, ability.eventCardId, sourceLastKnown(g, card), moment)) {
    log(g, null, `La capacité de ${ability.sourceName} ne fait rien : sa condition n'est plus remplie.`);
    moveCardTo(g, card.instanceId, "graveyard", "top");
    return;
  }
  // « if ~ is tapped » (Tahngarth), « if ~ is untapped » (Howling Mine, pas « when ~ enters untapped ») : revérifié à la résolution (603.4).
  if (!reprise && (trigger?.ifTapped || (trigger?.ifUntapped && trigger.condition.on !== "enters")) && ability.accepted === undefined) {
    const soi = g.cards[ability.sourceId];
    if (soi?.zone === "battlefield" && soi.tapped !== !!trigger.ifTapped) {
      log(g, null, `La capacité de ${ability.sourceName} ne fait rien : sa condition n'est plus remplie.`);
      moveCardTo(g, card.instanceId, "graveyard", "top");
      return;
    }
  }
  if (!reprise && trigger?.si) {
    const lastKnown = sourceLastKnown(g, card);
    if (!siTient(g, trigger.si, { sourceId: ability.sourceId ?? card.instanceId, controllerId: card.controllerId, eventCardId: ability.eventCardId, eventPlayerId: ability.eventPlayerId, ...(lastKnown ? { lastKnown } : {}), ...moment, ...(ability.sourceMoves !== undefined ? { sourceMoves: ability.sourceMoves } : {}) })) {
      log(g, null, `La capacité de ${ability.sourceName} ne fait rien : sa condition n'est plus remplie.`);
      moveCardTo(g, card.instanceId, "graveyard", "top");
      return;
    }
  }
  // Fathom Fleet Captain : « if you control another nontoken Pirate, you may pay {2} » : revérifiée avant de proposer le paiement (603.4).
  const requis = trigger?.ifControls;
  if (!reprise && requis && ability.accepted === undefined && g.players[card.controllerId]!.zones.battlefield.filter((id) => !(requis.another && id === ability.sourceId) && matchesPermanent(g, g.cards[id]!, requis.filter, card.controllerId)).length < requis.atLeast) {
    log(g, null, `La capacité de ${ability.sourceName} ne fait rien : sa condition n'est plus remplie.`);
    moveCardTo(g, card.instanceId, "graveyard", "top");
    return;
  }
  // « if an opponent controls more lands than you » : revérifié à la résolution (règle 603.4).
  if (!reprise && trigger?.onlyIf && !triggerConditionHolds(g, trigger.onlyIf, card.controllerId, ability.eventCardId, ability.eventPlayerId)) {
    log(g, null, `La capacité de ${ability.sourceName} ne fait rien : sa condition n'est plus remplie.`);
    moveCardTo(g, card.instanceId, "graveyard", "top");
    return;
  }
  // « … unless that player pays » : le payeur répond d'abord (entretien cumulatif : un marqueur d'âge avant).
  if (trigger?.unless && ability.unlessPaid === undefined) {
    const source = g.cards[ability.sourceId];
    if (trigger.unless.perAge && !ability.aged && source?.zone === "battlefield") {
      avecPoseur(card.controllerId, () => addCounters(g, source, "age", 1));
      ability.aged = true;
    }
    const payerId = trigger.unless.payer === "event" ? ability.eventPlayerId : trigger.unless.payer === "defending" ? defendingPlayerOf(g, card, card.controllerId) : trigger.unless.payer === "eventController" ? (ability.eventCardId ? g.cards[ability.eventCardId]?.controllerId : undefined) : card.controllerId;
    if (payerId && !g.players[payerId]!.hasConceded) {
      ability.awaitingDecision = true;
      if (payerId !== card.controllerId) ability.decider = payerId;
      log(g, null, `${g.players[payerId]!.name} choisit s'il paie pour la capacité de ${ability.sourceName}.`);
      return;
    }
    ability.unlessPaid = false;
    if (trigger.unless.echo && g.cards[ability.sourceId]) delete g.cards[ability.sourceId]!.echoDue;
  }
  // Dance of the Dead (`ifPaid`) : l'effet n'a lieu que si le coût a été payé.
  if (trigger?.unless?.ifPaid ? ability.unlessPaid === false : ability.unlessPaid) {
    log(g, null, `La capacité de ${ability.sourceName} ne fait rien (${trigger?.unless?.ifPaid ? "le coût n'a pas été payé" : "le coût a été payé"}).`);
    moveCardTo(g, card.instanceId, "graveyard", "top");
    return;
  }
  // « Do this only once each turn » (Terrasymbiosis) : déjà fait ce tour, la capacité ne fait rien.
  const onceSource = trigger?.onceIfDone ? g.cards[ability.sourceId] : undefined;
  const onceUsed = onceSource?.usedAbilities?.turn === g.turn.number ? onceSource.usedAbilities.indices : [];
  if (trigger?.onceIfDone && !ability.onceClaimed && onceUsed.includes(TRIGGER_KEY + ability.index)) {
    log(g, null, `La capacité de ${ability.sourceName} ne fait rien : son effet a déjà eu lieu ce tour.`);
    moveCardTo(g, card.instanceId, "graveyard", "top");
    return;
  }
  // « You may » : le contrôleur répond d'abord (la capacité reste sur la pile en attendant).
  if ((trigger?.optional || ability.reflexiveOptional) && ability.accepted === undefined) {
    ability.awaitingDecision = true;
    log(g, null, `${g.players[card.controllerId]!.name} choisit s'il applique la capacité de ${ability.sourceName}.`);
    return;
  }
  if (ability.accepted === false && !trigger?.effects.effects.some((e) => e.type === "fabricate" || e.type === "voyage")) {
    moveCardTo(g, card.instanceId, "graveyard", "top");
    return;
  }
  // La résolution s'interrompt pour les choix (prolifération, carte…) puis revient ici : ne compter l'unique fois qu'une fois.
  if (onceSource && !ability.onceClaimed) {
    editCardOf(g, onceSource).usedAbilities = { turn: g.turn.number, indices: [...onceUsed, TRIGGER_KEY + ability.index] };
    ability.onceClaimed = true;
  }
  const { targets, legal: legales } = ciblesParRang(choisies, legaliteDesCibles(g, effects.targets, choisies, card.controllerId, card.instanceId), effects.targets);
  // 608.2b : la légalité des cibles se vérifie une fois, au début ; une résolution qui reprend après un choix garde ce résultat.
  const legal = reprise?.legal ?? legales;
  if (!reprise && targets.length > 0 && legal.every((ok) => !ok) && !effects.resolvesIfTargetIllegal) {
    log(g, null, `La capacité de ${ability.sourceName} n'a plus de cible valide : elle ne fait rien.`);
  } else {
    // 608.2 : la résolution est annoncée avant ce qu'elle fait (pioche d'Eureka Moment, regard de Ponder, surveillance), une seule fois.
    if (!card.resolveAnnounced) {
      log(g, null, `La capacité de ${ability.sourceName} se résout.`);
      card.resolveAnnounced = true;
    }
    resoudreDepuisLeDonneur(card);
    if (startModes(g, card, effects) || startScry(g, card, effects) || startCardChoice(g, card, withModes(effects, card), targets, legal)) return;
    delete card.resolveAnnounced;
    applySpellEffects(g, card, withModes(effects, card), targets, legal, {});
    // 702.134c : « mentors » : une capacité de mentor se résout.
    if (/^Whenever (?:this creature|~) attacks, put a \+1\/\+1 counter on target attacking creature with lesser power\.?$/.test(ability.text) && targets[0]?.kind === "card") {
      emit(g, { type: "action", action: "mentore", playerId: card.controllerId, cardId: ability.sourceId, autreId: targets[0].id });
    }
    // Narci, Tom Bombadil : la capacité du dernier chapitre d'une Saga s'est résolue (714.2d).
    if (trigger?.condition.on === "chapter") {
      const saga = g.cards[ability.sourceId];
      const dernier = saga ? sagaChapters(g.cardData[saga.cardId], saga.faceIndex) : 0;
      if (dernier > 0 && trigger.condition.chapters.includes(dernier)) emit(g, { type: "action", action: "chapitreFinal", playerId: card.controllerId, cardId: ability.sourceId });
    }
    if (effects.unknown.length > 0) log(g, null, `À appliquer à la main pour ${ability.sourceName} : « ${effects.unknown.join(" ")} »`);
    if (lateSurveilPending(g.cards[card.instanceId])) return;
  }
  if (g.cards[card.instanceId]) moveCardTo(g, card.instanceId, "graveyard", "top");
  // 727 : la capacité a fini de se résoudre, la partie recommence.
  if (g.restartPending) performRestart(g);
}


/** « You may choose new targets for the copy » : le contrôleur garde ou change les cibles de la copie. */
function sameTarget(a: Target, b: Target): boolean {
  return a.kind === b.kind && a.id === b.id;
}


/** Les cibles prévues par un sort ou une capacité de la pile. */
export function stackTargetSpecs(g: GameState, card: CardInstance): TargetSpec[] {
  if (card.ability) return abilityEffects(g, card)?.targets ?? [];
  const effects = spellEffectsOf(g, card);
  if (effects) return effects.targets;
  // Un sort d'Aura vise ce qu'il enchantera (303.4a) : Perplexing Chimera qui échange une Aura, copie d'une Aura.
  const data = g.cardData[card.cardId];
  const aura = data ? auraTarget(data.typeLine, data.oracleText) : null;
  return aura?.permanent || aura?.player || aura?.graveyard ? [aura] : [];
}


export function chooseCopyTargets(g: GameState, actor: PlayerState, card: CardInstance, targets: Target[]): void {
  if (card.zone !== "stack") throw new ActionError("Cette copie n'est plus sur la pile.");
  if ((card.retargetBy ?? card.controllerId) !== actor.id) throw new ActionError("Seul le joueur qui change les cibles les choisit.");
  const fresh = !!card.freshTargets;
  // Changer des cibles (115.7) ne change pas les emplacements remplis : un « up to one target » laissé vide le reste.
  targets = fresh ? rangerCibles(targets) : targets.map((t, i) => remplacerCible(card.targets?.[i], t));
  const raw = stackTargetSpecs(g, card);
  // « For each opponent » : des cibles déjà développées (copie d'une capacité qui vise chaque adversaire).
  const specs = fresh || (card.targets?.length ?? 0) > raw.length ? emplacementsCibles(g, raw, card.controllerId) : raw;
  if (fresh ? !(rangsValides(raw, specs.length, targets) ?? (targets.length >= requiredTargets(specs) && targets.length <= specs.length)) : targets.length !== (card.targets?.length ?? 0) || targets.length > specs.length) throw new ActionError("Nombre de cibles invalide.");
  if (fresh) {
    const dup = targetSetError(g, stackTargetSpecs(g, card), targets, card.xValue ?? 0);
    if (dup) throw new ActionError(dup);
  }
  // Le contrôleur du sort reste celui pour qui la cible est légale (« you control » se lit de son point de vue).
  const viewer = card.retargetBy !== undefined ? card.controllerId : actor.id;
  targets.forEach((t, i) => {
    // 115.7a / 115.7d : une cible laissée inchangée reste, même devenue illégale (sort passé sous le contrôle d'un autre joueur, Perplexing Chimera).
    const kept = !fresh && card.targets?.[i] !== undefined && sameTarget(t, card.targets[i]!);
    const spec = specAt(raw, rangCible(targets, i))!;
    if (!kept && !isLegalTarget(g, spec, t, viewer, card.instanceId)) throw new ActionError(`Cible invalide : il faut un(e) ${spec.label}.`);
  });
  // Misdirection (115.7a) : « change the target » : une autre cible légale doit être choisie s'il en existe une.
  if (card.mustChange && targets.length === 1 && sameTarget(targets[0]!, card.targets![0]!)) {
    const spec = specAt(raw, rangCible(targets, 0))!;
    const others: Target[] = [...g.turnOrder.map((id) => ({ kind: "player" as const, id })), ...Object.values(g.cards).filter((c) => c.zone === "battlefield" || c.zone === "stack" || c.zone === "graveyard").map((c) => ({ kind: "card" as const, id: c.instanceId }))];
    if (others.some((t) => !sameTarget(t, card.targets![0]!) && t.id !== card.instanceId && isLegalTarget(g, spec, t, viewer, card.instanceId))) {
      throw new ActionError("Il faut changer la cible : une autre cible légale existe (115.7a).");
    }
  }
  const avant = card.targets ?? [];
  card = editCardOf(g, card);
  delete card.mustChange;
  card.targets = targets.map((t) => ({ ...t }));
  delete card.newTargets;
  delete card.freshTargets;
  // Un sort échangé (Perplexing Chimera) ou redirigé n'est pas une copie.
  const redirected = card.retargetBy !== undefined || !(card.spellCopy || card.ability);
  delete card.retargetBy;
  const saufNom = card.retargetSaufNom;
  delete card.retargetSaufNom;
  // Garder les mêmes cibles n'est pas en choisir (707.10c).
  emitTargeted(g, card, fresh || targets.some((t, i) => !avant[i] || !sameTarget(t, avant[i]!)) ? { par: actor.id, ...(saufNom ? { saufNom } : {}) } : null);
  log(g, actor.id, `${actor.name} vise ${targets.map((t) => targetName(g, t)).join(", ")} avec ${redirected ? "" : "la copie de "}${cardName(g, card)}.`);
}


/**
 * Les cibles d'une capacité déclenchée : choisies d'office quand il n'y a qu'un choix possible,
 * sinon le contrôleur les choisit (`needsTargets`). `false` (et la capacité retirée) s'il n'y en a aucune.
 */
/**
 * Échange de contrôle avec une relation (« with an equal or lesser mana value », « that share a card type »…) : la relation fait partie
 * de la restriction de ciblage. Renvoie faux s'il n'existe aucune paire de cibles légales (603.3d : la capacité ne va alors pas sur la pile).
 */
export function exchangePairLegal(g: GameState, effects: SpellEffects | undefined, pick: (i: number) => Target[]): boolean {
  for (const e of effects?.effects ?? []) {
    if (e.type !== "exchangeControl" || !e.relation) continue;
    const pairs = pick(e.a).flatMap((x) => pick(e.b).map((y) => [x, y] as const));
    const ok = pairs.some(([x, y]) => {
      const a = x.kind === "card" ? g.cards[x.id] : undefined;
      const b = y.kind === "card" ? g.cards[y.id] : undefined;
      return !!a && !!b && a.instanceId !== b.instanceId && exchangeRelationHolds(g, a, b, e.relation!);
    });
    if (!ok) return false;
  }
  return true;
}


/** 702.61a : le nom d'un sort à seconde scindée (« Split second ») sur la pile, s'il y en a un. */
export function splitSecondSpell(g: GameState): string | undefined {
  for (const id of g.stack) {
    const c = g.cards[id];
    if (!c || c.ability) continue;
    const data = g.cardData[c.cardId];
    const text = data?.faces?.[c.faceIndex]?.oracleText ?? data?.oracleText ?? "";
    if (/^Split second\b/im.test(text) || motCleDeSortControle(g, c, "split second")) return cardName(g, c);
    // Molten Disaster : « If this spell was kicked, it has split second. »
    if (c.kicked && /^If this spell was kicked, it has split second\b/im.test(text)) return cardName(g, c);
    // Shadow the Hedgehog : le sort a seconde scindée si du mana de cette sorte de source a payé pour le lancer (702.61a, 601.2h).
    const donne = battlefield(g).some((p) => p.controllerId === c.controllerId && staticsOfKind(g, p, "spellsHaveSplitSecond").some((s) => s.kind === "spellsHaveSplitSecond" && (c.originSpentCast?.[s.origin] ?? 0) > 0));
    if (donne) return cardName(g, c);
  }
  return undefined;
}


/** Emplacements dont le nombre de cibles est fixé quand la capacité déclenchée va sur la pile (`kickedTargetSpecs`). */
export const nombreFixeSurLaPile = (s: TargetSpec): boolean => !!(s.maxKicks || s.maxEventAmount || s.maxX || s.maxOf !== undefined);

/** Le nombre de cibles de chaque spécification « X target … », « up to X target …, where X is Q » d'une capacité mise sur la pile. */
function nombresDeCibles(g: GameState, specs: TargetSpec[], instance: CardInstance, eventAmount: number): Record<number, number> {
  const nombres: Record<number, number> = {};
  specs.forEach((s, i) => {
    if (s.maxX || s.maxOf !== undefined) nombres[i] = Math.max(0, thresholdValue(g, s.maxOf ?? "X", instance.controllerId, instance.instanceId, instance.xValue, eventAmount));
  });
  return nombres;
}

/** 115.3, 603.3d : y a-t-il assez d'objets différents pour les emplacements obligatoires « distincts » (« tap X target creatures » avec X = 2 et une seule créature : non) ? */
function assezDeCiblesDistinctes(specs: TargetSpec[], choix: Target[][], obligatoires: number[]): boolean {
  const dernier = Math.max(-1, ...obligatoires.filter((i) => specs[i]!.distinct));
  const prises = new Map<string, number>();
  const placer = (i: number, vus: Set<string>): boolean => {
    for (const t of choix[i]!) {
      const cle = `${t.kind}:${t.id}`;
      if (vus.has(cle)) continue;
      vus.add(cle);
      const occupant = prises.get(cle);
      if (occupant !== undefined && !placer(occupant, vus)) continue;
      prises.set(cle, i);
      return true;
    }
    return false;
  };
  return obligatoires.filter((i) => i <= dernier).every((i) => placer(i, new Set()));
}

/** Marshal's Anthem : les cibles « up to X, where X is the number of times ~ was kicked » (aucune quand X = 0). */
export function kickedTargetSpecs(g: GameState, sourceId: CardInstanceId, specs: TargetSpec[], eventAmount = 0, instance?: CardInstance): TargetSpec[] {
  // Capacité déclenchée, « up to X target …, where X is Q » (Rot Hulk) ou X du sort (Lost in the Maze, 107.3m) : le nombre est fixé en la mettant
  // sur la pile (603.3d) ; « X target … » (exactement X) : autant d'emplacements obligatoires, la capacité est retirée s'il manque des cibles.
  if (instance && specs.some((s) => s.maxX || s.maxOf !== undefined)) {
    specs = fixerNombresDeCibles(specs, nombresDeCibles(g, specs, instance, eventAmount));
  }
  if (specs.some((s) => s.maxEventAmount)) specs = eventAmount > 0 ? specs.map((s) => (s.maxEventAmount ? { ...s, max: eventAmount } : s)) : specs.filter((s) => !s.maxEventAmount);
  if (!specs.some((s) => s.maxKicks)) return specs;
  const src = g.cards[sourceId];
  const kicks = src?.kickCount ?? (src?.kicked ? 1 : 0);
  return kicks > 0 ? specs.map((s) => (s.maxKicks ? { ...s, max: kicks } : s)) : specs.filter((s) => !s.maxKicks);
}


export function assignAbilityTargets(g: GameState, instance: CardInstance, specs: TargetSpec[], effects?: SpellEffects): boolean {
  const ability = instance.ability!;
  if (specs.length === 0) {
    instance.targets = [];
    return true;
  }
  // Marshal's Anthem : « up to X target …, where X is the number of times ~ was kicked » (X fixé maintenant ; 0 : aucune cible).
  const nombres = specs.some((s) => s.maxX || s.maxOf !== undefined) ? nombresDeCibles(g, specs, instance, ability.eventAmount ?? 0) : undefined;
  if (specs.some(nombreFixeSurLaPile)) {
    specs = kickedTargetSpecs(g, ability.sourceId, specs, ability.eventAmount ?? 0, instance);
    if (specs.length === 0) {
      instance.targets = [];
      return true;
    }
  }
  specs = emplacementsCibles(g, specs, instance.controllerId);
  // Bladegriff Prototype : « of that player's choice » : le joueur de l'événement choisit les cibles de la capacité.
  if (specs.some((s) => s.chosenByEvent) && ability.eventPlayerId && ability.eventPlayerId !== instance.controllerId) ability.targetChooser = ability.eventPlayerId;
  if (specs.some((s) => s.parAdversaire)) {
    const adversaires = opponentsOf(g, instance.controllerId).filter((p) => !p.hasConceded);
    if (adversaires.length > 0) ability.targetChooser = adversaires.length === 1 ? adversaires[0]!.id : askReplacementChoice(instance.controllerId, `${ability.sourceName} : quel adversaire choisit la cible ?`, adversaires.map((p) => ({ id: p.id, label: p.name })), [...adversaires].sort((a, b) => a.life - b.life)[0]!.id);
  }
  const choices = specs.map((spec) => legalTargets(g, spec, instance.controllerId, instance.instanceId));
  // « Chosen at random » (Power Pack) : le moteur tire la cible, le joueur ne choisit pas.
  for (const [i, spec] of specs.entries()) {
    if (spec.random && choices[i]!.length > 0 && !specs.slice(0, i).some((s) => s.random)) emit(g, { type: "action", action: "hasard", playerId: instance.controllerId });
    if (!spec.random || choices[i]!.length <= 1) continue;
    const r = nextRandom(g.rngState);
    g.rngState = r.state;
    choices[i] = [choices[i]![Math.floor(r.value * choices[i]!.length)]!];
  }
  const required = obligatoires(specs);
  const optional = specs.map((_, i) => i).filter((i) => !required.includes(i));
  if (required.some((i) => choices[i]!.length === 0) || !assezDeCiblesDistinctes(specs, choices, required) || !exchangePairLegal(g, effects, (i) => choices[i] ?? [])) {
    g.stack = g.stack.filter((id) => id !== instance.instanceId);
    delete g.cards[instance.instanceId];
    return false;
  }
  // « up to one target » sans aucune cible possible : seulement les cibles obligatoires.
  if (optional.every((i) => choices[i]!.length === 0) && required.every((i) => choices[i]!.length === 1)) {
    instance.targets = rangerCibles(required.map((i) => ({ ...choices[i]![0]!, slot: specs[i]!.mot ?? i })));
  }
  else {
    instance.targets = [];
    ability.needsTargets = true;
    if (nombres) ability.nombresDeCibles = nombres;
  }
  emitTargeted(g, instance);
  return true;
}


/** Garde (ward) : chaque permanent visé par ce sort ou cette capacité « devient la cible » (règle 702.21). */
export function emitTargeted(g: GameState, instance: CardInstance, /** Le choix des cibles (Psychic Battle) ; `null` : personne n'a choisi (copie telle quelle, cibles gardées). */ choix: { par?: PlayerId; saufNom?: string } | null = {}): void {
  if (choix && (instance.targets ?? []).length > 0) emit(g, { type: "action", action: "ciblesChoisies", playerId: choix.par ?? instance.ability?.targetChooser ?? instance.controllerId, cardId: instance.instanceId, ...(choix.saufNom ? { saufNom: choix.saufNom } : {}) });
  // 700.13 : commettre un crime : le sort ou la capacité (copies exclues) cible un adversaire, ce qu'il contrôle ou une carte de son cimetière.
  if (!instance.spellCopy && (instance.targets ?? []).some((t) => (t.kind === "player" ? t.id !== instance.controllerId && !areTeammates(g, t.id, instance.controllerId) && !g.players[t.id]?.hasConceded : (() => {
    const c = g.cards[t.id];
    if (!c) return false;
    const mine = (id: string) => id === instance.controllerId || areTeammates(g, id, instance.controllerId);
    return c.zone === "graveyard" ? !mine(c.ownerId) : (c.zone === "battlefield" || c.zone === "stack") && !mine(c.controllerId);
  })()))) emit(g, { type: "crime", playerId: instance.controllerId });
  const seen = new Set<string>();
  for (const t of instance.targets ?? []) {
    // Unsettled Mariner : un joueur ciblé (une fois par joueur et par sort ou capacité).
    if (t.kind === "player" && !seen.has(`joueur:${t.id}`) && g.players[t.id] && !g.players[t.id]!.hasConceded) {
      seen.add(`joueur:${t.id}`);
      emit(g, { type: "targeted", cardId: "", playerId: instance.controllerId, spellId: instance.instanceId, targetPlayerId: t.id });
      continue;
    }
    // Surrak, Elusive Hunter : un sort ciblé sur la pile.
    if (t.kind === "card" && !seen.has(t.id) && g.cards[t.id]?.zone === "stack" && !g.cards[t.id]!.ability) {
      seen.add(t.id);
      emit(g, { type: "targeted", cardId: t.id, playerId: instance.controllerId, spellId: instance.instanceId, enPile: true });
      continue;
    }
    if (t.kind !== "card" || seen.has(t.id) || g.cards[t.id]?.zone !== "battlefield") continue;
    seen.add(t.id);
    // Valiant : combientième fois ce tour ce permanent devient la cible d'un sort ou d'une capacité de ce joueur.
    const target = editCardOf(g, g.cards[t.id]!);
    const counts = target.targetedThisTurn?.turn === g.turn.number ? { ...target.targetedThisTurn.by } : {};
    counts[instance.controllerId] = (counts[instance.controllerId] ?? 0) + 1;
    target.targetedThisTurn = { turn: g.turn.number, by: counts };
    emit(g, { type: "targeted", cardId: t.id, playerId: instance.controllerId, spellId: instance.instanceId, nth: counts[instance.controllerId]!, nthAll: Object.values(counts).reduce((a, n) => a + n, 0) });
  }
}


export function targetName(g: GameState, t: Target): string {
  if (t.kind === "player") return g.players[t.id]?.name ?? "?";
  const card = g.cards[t.id];
  return card ? cardName(g, card) : "?";
}


/** Inflige des blessures non liées au combat à un joueur ou à un permanent. */
/** Une exigence de blocage en cours : cette créature doit bloquer cet attaquant si elle le peut (509.1c). */
/**
 * Une exigence de blocage (509.1c) : une paire (« Target creature blocks ~ this turn if able », une créature qui doit bloquer
 * Lure), un bloqueur seul (« blocks each combat if able ») ou un attaquant seul (« must be blocked if able »).
 */
interface BlockRequirement {
  blockerId?: CardInstanceId;
  attackerId?: CardInstanceId;
  /** Ace's Baseball Bat : « must be blocked by a Dalek if able » : au moins un bloqueur de ce type de créature. */
  bySubtype?: string;
  /** Nacatl War-Pride : respectée avec exactement un bloqueur. */
  exactlyOne?: true;
}


/** La déclaration respecte-t-elle cette exigence ? */
export function requirementObeyed(g: GameState, combat: Pick<CombatState, "blockers">, r: BlockRequirement): boolean {
  if (r.exactlyOne) return blockersOf(combat, r.attackerId!).length === 1;
  if (r.bySubtype) return blockersOf(combat, r.attackerId!).some((b) => !!g.cards[b] && hasCreatureType(g, g.cards[b]!, r.bySubtype!));
  if (r.blockerId && r.attackerId) return blockedBy(combat, r.blockerId).includes(r.attackerId);
  if (r.blockerId) return blockedBy(combat, r.blockerId).length > 0;
  return blockersOf(combat, r.attackerId!).length > 0;
}


/**
 * Les exigences de blocage qui pèsent sur ce joueur pour ce combat (sans doublon) : celles posées sur ses créatures (Tangle
 * Angler, « blocks each combat if able »), celles des attaquants (« All creatures able to block ~ do so » comme Lure,
 * « must be blocked if able »). Une exigence qui ne peut pas être respectée sans enfreindre une restriction n'existe pas (« if able »).
 */
export function blockRequirementsOf(g: GameState, playerId: PlayerId): BlockRequirement[] {
  // Lecture seule : chaque paire bloqueur / attaquant relit les mêmes caractéristiques, calculées une fois dans la portée.
  return withLayerScope(g, () => blockRequirementsIn(g, playerId));
}


function blockRequirementsIn(g: GameState, playerId: PlayerId): BlockRequirement[] {
  const combat = g.combat;
  if (!combat) return [];
  const out: BlockRequirement[] = [];
  const add = (r: BlockRequirement) => {
    if (!out.some((o) => o.blockerId === r.blockerId && o.attackerId === r.attackerId && o.bySubtype === r.bySubtype && o.exactlyOne === r.exactlyOne)) out.push(r);
  };
  const candidates = g.players[playerId]!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => isCreature(g, c) && !c.tapped && !cantBlock(g, c));
  const attackers = Object.entries(combat.attackers)
    .filter(([id, defender]) => g.cards[id]?.zone === "battlefield" && defendingSide(g, defender).includes(playerId))
    .map(([id]) => g.cards[id]!);
  // 509.1c : un coût de blocage n'est jamais obligatoire ; une créature qui ne pourrait bloquer cet attaquant qu'en payant n'y est pas tenue.
  const empeche = (c: CardInstance, a: CardInstance) => !canBlockFree(g, c, a);
  for (const c of candidates) {
    for (const r of c.blockRequirements ?? []) {
      const att = g.cards[r.attackerId];
      if (r.turn !== g.turn.number || (r.combat !== undefined && r.combat !== (g.turn.combats ?? 0)) || !att || !attackers.includes(att) || empeche(c, att)) continue;
      add({ blockerId: c.instanceId, attackerId: r.attackerId });
    }
    // Blaze of Glory : « It blocks each attacking creature this turn if able » : une exigence par attaquant.
    if (combatDuties(g, c).has(BLOCKS_EACH_ATTACKER)) for (const a of attackers) if (!empeche(c, a)) add({ blockerId: c.instanceId, attackerId: a.instanceId });
    if (combatDuties(g, c).has(BLOCKS_EACH_COMBAT) && attackers.some((a) => !empeche(c, a))) add({ blockerId: c.instanceId });
  }
  for (const a of attackers) {
    const duties = combatDuties(g, a);
    const able = candidates.filter((c) => !empeche(c, a));
    if (duties.has(ALL_MUST_BLOCK)) for (const c of able) add({ blockerId: c.instanceId, attackerId: a.instanceId });
    if (duties.has(MUST_BE_BLOCKED) && able.length > 0) add({ attackerId: a.instanceId });
    if (duties.has(MUST_BE_BLOCKED_BY_ONE) && able.length > 0 && minBlockersOf(g, a) < 2) add({ attackerId: a.instanceId, exactlyOne: true });
    for (const d of duties) {
      const sub = mustBeBlockedBySubtype(d);
      if (sub && able.some((c) => hasCreatureType(g, c, sub))) add({ attackerId: a.instanceId, bySubtype: sub });
    }
  }
  return out;
}


/** Déclarations partielles gardées à chaque étape de `planBlockRequirements`. */
const MAX_PARTIELLES = 4000;

/**
 * Le nombre maximal d'exigences de blocage qu'une déclaration légale peut respecter (509.1c), et une déclaration qui l'atteint.
 * Une déclaration est légale si chaque bloqueur peut bloquer son attaquant, si un attaquant avec la menace a zéro ou au moins
 * deux bloqueurs, et (`oneOnly`) si une seule créature bloque. Les créatures sans exigence complètent un blocage de menace ou
 * couvrent un « must be blocked ». Une créature qui peut bloquer plusieurs attaquants (`blockLimit`) compte autant de fois. Les créatures qui ont une exigence sont placées une à
 * une en réunissant les déclarations équivalentes (un leurre et vingt bloqueurs ne font qu'un cas, #1239), puis recherche d'affectation pour les autres.
 */
export function planBlockRequirements(g: GameState, playerId: PlayerId, requirements: BlockRequirement[], oneOnly: boolean): { best: number; blocks: { cardId: CardInstanceId; attackerId: CardInstanceId }[] } {
  const combat = g.combat!;
  const bearers = [...new Set(requirements.flatMap((r) => (r.blockerId ? [r.blockerId] : [])))];
  const attackers = Object.entries(combat.attackers)
    .filter(([id, defender]) => g.cards[id]?.zone === "battlefield" && defendingSide(g, defender).includes(playerId))
    .map(([id]) => g.cards[id]!);
  const free = g.players[playerId]!.zones.battlefield
    .map((id) => g.cards[id]!)
    .filter((c) => !bearers.includes(c.instanceId) && isCreature(g, c) && !c.tapped && !cantBlock(g, c));
  const limits = new Map([...bearers.map((id) => g.cards[id]!), ...free].map((c) => [c.instanceId, blockLimit(g, c)]));
  // Les blocages possibles d'une créature qui a une exigence : aucun, un attaquant, ou plusieurs parmi ceux qu'une exigence désigne.
  const options: CardInstance[][][] = bearers.map((id) => {
    const able = attackers.filter((a) => !blockRestriction(g, g.cards[id]!, a));
    const singles = able.map((a) => [a]);
    const limit = limits.get(id)!;
    if (limit < 2 || able.length < 2) return singles;
    const wanted = able.filter((a) => requirements.some((r) => r.attackerId === a.instanceId && (!r.blockerId || r.blockerId === id)));
    if (wanted.length < 2) return singles;
    // Trop d'attaquants pour essayer tous les groupes : le plus grand, et le même sans ceux qui demandent plusieurs bloqueurs.
    if (wanted.length > 6) return [...singles, wanted.slice(0, limit), wanted.filter((a) => minBlockersOf(g, a) < 2).slice(0, limit)].filter((x) => x.length > 0);
    const groups = Array.from({ length: 1 << wanted.length }, (_, mask) => wanted.filter((_, k) => mask & (1 << k)));
    return [...singles, ...groups.filter((x) => x.length > 1 && x.length <= limit)];
  });
  const minOf = (a: CardInstance) => minBlockersOf(g, a);
  const convient = new Map<string, boolean>();
  const peut = (c: CardInstance, { a, sub }: { a: CardInstance; sub?: string }): boolean => {
    const cle = `${c.instanceId}:${a.instanceId}:${sub ?? ""}`;
    const su = convient.get(cle);
    if (su !== undefined) return su;
    const oui = !blockRestriction(g, c, a) && (!sub || hasCreatureType(g, c, sub));
    convient.set(cle, oui);
    return oui;
  };
  /** Le même problème quand chaque bloqueur libre n'en bloque qu'un : couplage par chaînes augmentantes, sans essayer toutes les répartitions. */
  const assignUn = (slots: { a: CardInstance; sub?: string }[]): CardInstance[] | null => {
    if (slots.length > free.length) return null;
    const pris = new Map<CardInstance, number>();
    const placer = (i: number, vus: Set<CardInstance>): boolean => {
      for (const c of free) {
        if (vus.has(c) || !peut(c, slots[i]!)) continue;
        vus.add(c);
        const occupant = pris.get(c);
        if (occupant !== undefined && !placer(occupant, vus)) continue;
        pris.set(c, i);
        return true;
      }
      return false;
    };
    if (!slots.every((_, i) => placer(i, new Set()))) return null;
    const out: CardInstance[] = [];
    for (const [c, i] of pris) out[i] = c;
    return out;
  };
  /** Affecte un bloqueur libre distinct à chaque emplacement (un attaquant à bloquer). */
  const assign = (slots: { a: CardInstance; sub?: string }[], used: { c: CardInstance; a: CardInstance }[] = []): CardInstance[] | null => {
    if (slots.length === 0) return [];
    if (used.length === 0 && free.every((c) => limits.get(c.instanceId)! < 2)) return assignUn(slots);
    const [first, ...rest] = slots;
    for (const c of free) {
      const mine = used.filter((u) => u.c === c);
      if (mine.length >= limits.get(c.instanceId)! || mine.some((u) => u.a === first!.a) || !peut(c, first!)) continue;
      const tail = assign(rest, [...used, { c, a: first!.a }]);
      if (tail) return [c, ...tail];
    }
    return null;
  };
  const parAttaquant = new Map(attackers.map((a) => {
    const siennes = requirements.filter((r) => r.attackerId === a.instanceId);
    const max = maxBlockersOf(g, a);
    const min = minOf(a);
    const sansBloqueur = siennes.filter((r) => !r.blockerId);
    // Combien de bloqueurs il faut distinguer : aucun compte pour un simple leurre, ce qui réunit toutes ses déclarations équivalentes.
    const plafond = Math.max(min > 1 ? min : 0, sansBloqueur.length > 0 ? 1 : 0, sansBloqueur.some((r) => r.exactlyOne) ? 2 : 0, Number.isFinite(max) ? max : 0);
    return [a.instanceId, { a, min, max, plafond, exigee: siennes.length > 0, sousTypes: sansBloqueur.filter((r) => r.bySubtype).map((r) => r.bySubtype!), simples: sansBloqueur.filter((r) => !r.bySubtype && !r.exactlyOne).length, seuls: sansBloqueur.filter((r) => r.exactlyOne).length }];
  }));
  type Suivi = typeof parAttaquant extends Map<string, infer T> ? T : never;
  const suivis = [...parAttaquant.values()];
  /** Des déclarations partielles équivalentes pour la suite : mêmes comptes utiles par attaquant. On garde celle qui respecte le plus d'exigences. */
  interface Partielle { comptes: number[]; sous: string[]; creatures: number; respectees: number; blocs: { cardId: CardInstanceId; attackerId: CardInstanceId }[] }
  let partielles: Partielle[] = [{ comptes: suivis.map(() => 0), sous: [], creatures: 0, respectees: 0, blocs: [] }];
  bearers.forEach((id, k) => {
    const siennes = requirements.filter((r) => r.blockerId === id);
    const nimporte = siennes.some((r) => !r.attackerId);
    // Bloquer un attaquant qu'aucune exigence ne désigne ne sert qu'à une créature qui doit bloquer sans autre précision.
    const choix = [[], ...options[k]!.filter((pris) => nimporte || pris.every((a) => parAttaquant.get(a.instanceId)!.exigee))].map((pris: CardInstance[]) => ({
      pris,
      rangs: pris.map((a) => suivis.findIndex((s) => s.a === a)),
      gain: siennes.filter((r) => (r.attackerId ? pris.some((a) => a.instanceId === r.attackerId) : pris.length > 0)).length,
      sous: pris.flatMap((a) => parAttaquant.get(a.instanceId)!.sousTypes.filter((sub) => hasCreatureType(g, g.cards[id]!, sub)).map((sub) => `${a.instanceId}:${sub}`)),
    }));
    const suite = new Map<string, Partielle>();
    for (const p of partielles) {
      for (const c of choix) {
        const creatures = p.creatures + (c.pris.length > 0 ? 1 : 0);
        if (oneOnly && creatures > 1) continue;
        if (c.rangs.some((r) => p.comptes[r]! >= suivis[r]!.max)) continue;
        const comptes = [...p.comptes];
        for (const r of c.rangs) comptes[r] = Math.min(suivis[r]!.plafond, comptes[r]! + 1);
        const sous = c.sous.length > 0 ? [...new Set([...p.sous, ...c.sous])].sort() : p.sous;
        const cle = `${comptes.join(",")}|${sous.join(",")}|${oneOnly ? creatures : ""}`;
        const respectees = p.respectees + c.gain;
        const deja = suite.get(cle);
        if (deja && deja.respectees >= respectees) continue;
        suite.set(cle, { comptes, sous, creatures, respectees, blocs: [...p.blocs, ...c.pris.map((a) => ({ cardId: id, attackerId: a.instanceId }))] });
      }
    }
    partielles = [...suite.values()];
    // Garde-fou : jamais de gel, même avec des dizaines d'attaquants à menace ; les déclarations les plus prometteuses suffisent alors.
    if (partielles.length > MAX_PARTIELLES) partielles = partielles.sort((x, y) => y.respectees - x.respectees).slice(0, MAX_PARTIELLES);
  });
  let best = -1;
  let bestBlocks: { cardId: CardInstanceId; attackerId: CardInstanceId }[] = [];
  const compteDe = (p: Partielle, s: Suivi) => p.comptes[suivis.indexOf(s)]!;
  // Le plus qu'on puisse encore gagner avec les créatures sans exigence.
  const gainMax = suivis.reduce((n, s) => n + s.simples + s.seuls + s.sousTypes.length, 0);
  for (const p of partielles.sort((x, y) => y.respectees - x.respectees)) {
    if (p.respectees + gainMax <= best) break;
    const needy = suivis.flatMap((s) => (compteDe(p, s) > 0 && compteDe(p, s) < s.min ? Array<CardInstance>(s.min - compteDe(p, s)).fill(s.a) : []));
    if (oneOnly && needy.length > 0) continue;
    // Ace's Baseball Bat : « must be blocked by a Dalek if able » : couverte seulement par un bloqueur de ce type.
    const pris = (s: Suivi, sub: string) => p.sous.includes(`${s.a.instanceId}:${sub}`);
    const covered = suivis.reduce((n, s) => n + (compteDe(p, s) > 0 ? s.simples + (compteDe(p, s) === 1 ? s.seuls : 0) : 0) + s.sousTypes.filter((sub) => pris(s, sub)).length, 0);
    // Les attaquants à bloquer qui n'ont encore aucun bloqueur : un bloqueur libre (deux avec la menace) les couvre.
    type Need = { s: Suivi; sub?: string; gain: number };
    const optional: Need[] = [
      ...suivis.filter((s) => compteDe(p, s) === 0 && s.simples + s.seuls > 0).map((s) => ({ s, gain: s.simples + s.seuls })),
      ...suivis.flatMap((s) => (compteDe(p, s) < s.max ? s.sousTypes : []).filter((sub) => !pris(s, sub)).map((sub) => ({ s, sub, gain: 1 }))),
    ];
    for (let mask = 0; mask < 1 << optional.length; mask++) {
      const chosen = optional.filter((_, k) => mask & (1 << k));
      const gain = chosen.reduce((n, c) => n + c.gain, 0);
      if (p.respectees + covered + gain <= best) continue;
      const slotNeeds: { a: CardInstance; sub?: string }[] = [
        ...needy.map((a) => ({ a })),
        ...chosen.flatMap(({ s, sub }) => [{ a: s.a, ...(sub ? { sub } : {}) }, ...Array.from({ length: compteDe(p, s) > 0 ? 0 : Math.max(1, s.min) - 1 }, () => ({ a: s.a }))]),
      ];
      if (oneOnly && p.creatures + slotNeeds.length > 1) continue;
      const who = assign(slotNeeds);
      if (!who) continue;
      best = p.respectees + covered + gain;
      bestBlocks = [...p.blocs, ...who.map((c, k) => ({ cardId: c.instanceId, attackerId: slotNeeds[k]!.a.instanceId }))];
    }
  }
  return { best: Math.max(best, 0), blocks: bestBlocks };
}


/**
 * Pour le bot : les blocages qui respectent le maximum d'exigences (509.1c) et les créatures dont l'exigence fixe le blocage
 * (elles ne bloquent rien d'autre).
 */
export function requiredBlocks(g: GameState, playerId: PlayerId): { blocks: { cardId: CardInstanceId; attackerId: CardInstanceId }[]; locked: CardInstanceId[] } {
  const requirements = blockRequirementsOf(g, playerId);
  if (requirements.length === 0) return { blocks: [], locked: [] };
  const { blocks } = planBlockRequirements(g, playerId, requirements, unSeulBloqueur(g, playerId));
  return { blocks, locked: [...new Set(requirements.flatMap((r) => (r.blockerId ? [r.blockerId] : [])))] };
}


/** Préfixe des joueurs proposés dans le choix d'une prolifération (les autres choix sont des identifiants de cartes). */
export const PROLIFERATE_PLAYER = "joueur:";
