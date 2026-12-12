import { cloneState, editCard, editCardOf } from "./etat-copie.js";
import { type GameAction, type ManaSource } from "./actions.js";
import { reduceGenericCost } from "./activated.js";
import { MANA_TYPES, parseManaCost, payFromPool, type ManaType } from "./mana.js";
import { cardSupport, isLegalTarget, specAt, matchesPermanent, spellEffectsOf, auraTarget } from "./effects.js";
import { impendingInfo, entersWithCounters, mutateTarget, enterAsCopyOf } from "./statics.js";
import { addContinuousEffect, effectiveControllers, nextTimestamp, pruneContinuousEffects } from "./layers.js";
import { isCreature } from "./combat.js";
import { type CardInstance, type CardInstanceId, type EffectDuration, type GameState, type PlayerId, type PlayerState } from "./types.js";
import { resolveAbility, targetName } from "./reducer-cibles.js";
import { cardName, log, plural } from "./reducer-divers.js";
import { askReplacementChoice } from "./replacement.js";
import { cardManaOptions, cardManaRestrictions, currentTypeLine, faceTypeLine, findManaSource, manaSurelyShort, restrictionFits, tapForMana } from "./reducer-mana.js";
import { COPY_CHOICE, ENTER_COUNTER_CHOICE, MUTATE_CHOICE, addDelayedAction, exileResolvedAdventure, finishSpell, grantAbilityText, mergeOnto, startModes, unbestow, withModes } from "./reducer-sorts.js";
import { getCard, getPlayer, moveCardTo, removeFromZone } from "./reducer-zones.js";
import { WORD_OPTION, applySpellEffects, lateSurveilPending, startScry } from "./reducer-effets.js";
import { startCardChoice } from "./reducer-choix-cartes.js";
import { emit, entryEffects } from "./reducer-instances.js";
import { copiable, copyDataWith, enterCopyData } from "./reducer-marqueurs.js";
import { BLITZ_TRIGGER, EVOKE_TRIGGER, payLife } from "./reducer-permanents.js";
import { V } from "./reducer-variables.js";
import { ActionError } from "./reducer-types.js";
import { handlers } from "./reducer.js";
import { removeAttacker } from "./reducer-combat.js";
import { RE_EPHEMERE_RITUEL } from "./motifs-types.js";

export function resolveTop(g: GameState, stackId?: CardInstanceId): void {
  const id = stackId ?? g.stack.at(-1)!;
  // L'objet qui se résout est presque toujours modifié (choix en attente, annonce, cibles) : modifiable d'emblée.
  const card = editCard(g, id);
  if (card.ability) return resolveAbility(g, card);
  const name = cardName(g, card);
  const typeLine = currentTypeLine(g, card);
  // Surveillance faite à la fin (Price of Fame) : les autres effets sont déjà appliqués.
  if (card.scry?.after && card.scry.done) {
    finishSpell(g, card);
    return;
  }
  if (RE_EPHEMERE_RITUEL.test(typeLine)) {
    const effects = card.targets ? spellEffectsOf(g, card) : null;
    if (!effects || (effects.effects.length === 0 && !effects.modes)) {
      if (exileResolvedAdventure(g, card, `${name} se résout (appliquez son effet à la main).`)) return;
      moveCardTo(g, id, "graveyard", "top");
      log(g, null, `${name} se résout et va au cimetière (appliquez son effet à la main).`);
      return;
    }
    const targets = card.targets!;
    const legal = targets.map((t, i) => isLegalTarget(g, specAt(effects.targets, i)!, t, card.controllerId, card.instanceId));
    // Toutes ses cibles sont devenues invalides : le sort ne fait rien (règle 608.2b).
    if (targets.length > 0 && legal.every((ok) => !ok)) {
      moveCardTo(g, id, "graveyard", "top");
      log(g, null, `${name} n'a plus de cible valide : il ne fait rien.`);
      return;
    }
    // 608.2 : la résolution est annoncée avant ce qu'elle fait (pioche d'Eureka Moment, regard de Ponder, surveillance), une seule fois.
    if (!card.resolveAnnounced) {
      log(g, null, `${name} se résout.`);
      card.resolveAnnounced = true;
    }
    if (startModes(g, card, effects) || startScry(g, card, effects) || startCardChoice(g, card, withModes(effects, card), targets, legal)) return;
    delete card.resolveAnnounced;
    applySpellEffects(g, card, withModes(effects, card), targets, legal);
    if (effects.unknown.length > 0) {
      log(g, null, `À appliquer à la main pour ${name} : « ${effects.unknown.join(" ")} »`);
    }
    if (lateSurveilPending(g.cards[id])) return;
    if (g.cards[id]?.zone === "stack") finishSpell(g, g.cards[id]!);
  } else {
    // Grâce (702.103e) : cible illégale → le sort cesse d'être une Aura et se résout comme une créature.
    if (card.bestowed) {
      const d = g.cardData[card.cardId];
      const spec = d ? auraTarget(currentTypeLine(g, card), d.oracleText) : null;
      const t = card.targets?.[0];
      if (!spec || !t || !isLegalTarget(g, spec, t, card.controllerId, id)) {
        unbestow(g, card);
        card.targets = [];
      }
    }
    // Une aura dont la cible est devenue invalide va au cimetière (règle 608.3b).
    const data0 = g.cardData[card.cardId];
    const aura = card.targets?.length && data0 ? auraTarget(typeLine, data0.faces?.[card.faceIndex]?.oracleText ?? data0.oracleText) : null;
    const host = aura ? card.targets![0]! : null;
    if (aura && host && !isLegalTarget(g, aura, host, card.controllerId, id)) {
      moveCardTo(g, id, "graveyard", "top");
      log(g, null, `${name} n'a plus de cible valide : elle va au cimetière.`);
      return;
    }
    // Mutation (702.140b, c) : cible toujours légale → le propriétaire choisit dessus ou dessous, puis les cartes fusionnent ;
    // sinon le sort cesse de muter et arrive comme une créature.
    const mutateOn = card.castAlt === "mutate" && card.targets?.[0]?.kind === "card" ? card.targets[0] : undefined;
    if (mutateOn && isLegalTarget(g, mutateTarget(), mutateOn, card.ownerId, id)) {
      const pick = card.choices?.[MUTATE_CHOICE];
      const host = g.cards[mutateOn.id]!;
      if (!pick) {
        card.cardChoice = { index: MUTATE_CHOICE, options: [`${WORD_OPTION}Au-dessus`, `${WORD_OPTION}Au-dessous`], min: 1, max: 1, label: `Mets ${name} au-dessus ou au-dessous de ${cardName(g, host)}`, playerId: card.ownerId };
        return;
      }
      mergeOnto(g, card, host, pick[0] === `${WORD_OPTION}Au-dessus`);
      return;
    }
    if (mutateOn) delete card.targets;
    // « You may have ~ enter as a copy of … » (Clone, Sakashima) : son contrôleur choisit d'abord la créature copiée.
    const asCopy = !card.faceDown ? enterAsCopyOf(g.cardData[card.cardId], card.faceIndex) : undefined;
    let copyDataId: string | undefined;
    // 616.1c : avec Essence of the Wild, la créature arrive de toute façon en copie d'Essence (appliquée en dernier, elle l'emporte) : pas de question.
    const start = { controllerId: card.controllerId, dataId: card.cardId, faceIndex: card.faceIndex };
    const forcedCopy = !!asCopy && entryEffects(g, card).some((r) => r.tier === "copy" && r.applies(start));
    if (asCopy?.graveyardPair && !forcedCopy) {
      // The Mimeoplasm (614.1c) : le joueur choisit pendant la résolution s'il exile deux cartes de créature des cimetières, laquelle il copie, puis l'autre.
      const pool = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.graveyard).filter((cid) => /\bCreature\b/.test(faceTypeLine(g, g.cards[cid]!, 0)));
      const label = (cid: string) => `${cardName(g, g.cards[cid]!)} (cimetière de ${g.players[g.cards[cid]!.ownerId]!.name})`;
      const powerOf = (cid: string) => {
        const d = g.cardData[g.cards[cid]!.cardId];
        const n = Number(d?.faces?.[0]?.power ?? d?.power);
        return Number.isFinite(n) ? Math.max(0, n) : 0;
      };
      if (pool.length >= 2 && askReplacementChoice(card.controllerId, `${name} : exiler deux cartes de créature des cimetières pour arriver en copie de l'une d'elles ?`, [{ id: "yes", label: "Exiler deux cartes" }, { id: "no", label: "Arriver sans copier" }], "yes") === "yes") {
        const best = [...pool].sort((a, b) => (g.cardData[g.cards[b]!.cardId]?.manaValue ?? 0) - (g.cardData[g.cards[a]!.cardId]?.manaValue ?? 0))[0]!;
        const copiedId = askReplacementChoice(card.controllerId, `${name} : quelle carte copier ?`, pool.map((cid) => ({ id: cid, cardId: cid, label: label(cid) })), best);
        const rest = pool.filter((cid) => cid !== copiedId);
        const strongest = [...rest].sort((a, b) => powerOf(b) - powerOf(a))[0]!;
        const otherId = askReplacementChoice(card.controllerId, `${name} : quelle autre carte exiler (sa force donne les marqueurs +1/+1) ?`, rest.map((cid) => ({ id: cid, cardId: cid, label: `${label(cid)}, force ${powerOf(cid)}` })), strongest);
        const copied = g.cards[copiedId]!;
        const counters = powerOf(otherId);
        copyDataId = enterCopyData(g, card.cardId, copied.cardId, 0, false);
        const copiedName = cardName(g, copied);
        const otherName = cardName(g, g.cards[otherId]!);
        moveCardTo(g, copiedId, "exile", "top");
        moveCardTo(g, otherId, "exile", "top");
        if (counters > 0) card.enterExtraCounters = [...(card.enterExtraCounters ?? []), { kind: "+1/+1", n: counters }];
        log(g, null, `${name} exile ${copiedName} et ${otherName} des cimetières : elle arrive en copie de ${copiedName} avec ${plural(counters, "marqueur +1/+1 de plus", "marqueurs +1/+1 de plus")}.`);
      }
    } else if (asCopy && !forcedCopy) {
      const chosen = card.choices?.[COPY_CHOICE];
      if (!chosen) {
        const options = asCopy.exileCounter
          ? // The Master, Formed Anew : une carte de créature en exil (face visible) avec ce marqueur.
            Object.values(g.cards)
              .filter((c) => c.zone === "exile" && !c.faceDown && (c.counters[asCopy.exileCounter!] ?? 0) > 0 && /\bCreature\b/.test(g.cardData[c.cardId]?.faces?.[c.faceIndex]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? ""))
              .map((c) => c.instanceId)
          : Object.values(g.cards)
              .filter((c) => c.zone === "battlefield" && c.instanceId !== card.instanceId && (asCopy.filter ? matchesPermanent(g, c, asCopy.filter, card.controllerId) : isCreature(g, c)) && (!asCopy.yours || c.controllerId === card.controllerId) && (!asCopy.opponents || c.controllerId !== card.controllerId))
              .map((c) => c.instanceId);
        if (options.length > 0) {
          card.cardChoice = { index: COPY_CHOICE, options, min: 0, max: 1, label: `Choisis la créature que ${name} copie en arrivant (ou aucune)` };
          log(g, null, `${g.players[card.controllerId]!.name} choisit si ${name} arrive en copie d'une créature.`);
          return;
        }
      } else if (chosen[0]) {
        const copied = g.cards[chosen[0]];
        if (copied && (copied.zone === "battlefield" || (asCopy.exileCounter && copied.zone === "exile"))) {
          // Une carte en exil : ses valeurs imprimées (707.2).
          const values = copied.zone === "battlefield" ? copiable(g, copied) : { dataId: copied.cardId, faceIndex: copied.faceIndex };
          copyDataId = enterCopyData(g, card.cardId, values.dataId, values.faceIndex, asCopy.keepOthers, asCopy.vehicleCrew);
          if (asCopy.except) copyDataId = copyDataWith(g, copyDataId, 0, asCopy.except);
          // Spark Double : un marqueur en plus selon ce qu'est la copie (+1/+1 pour une créature, loyauté pour un planeswalker).
          if (asCopy.except?.extraX && (card.xValue ?? 0) > 0) card.enterExtraCounters = [...(card.enterExtraCounters ?? []), { kind: asCopy.except.extraX, n: card.xValue! }];
          if (asCopy.except?.extraCounters) card.enterExtraCounters = [...(card.enterExtraCounters ?? []), { kind: "+1/+1", n: 1, ifType: "Creature" }, { kind: "loyalty", n: 1, ifType: "Planeswalker" }];
          log(g, null, `${name} arrive en copie de ${cardName(g, copied)}.`);
        }
      }
    }
    // Déchaîner (702.98a), émeute (702.136a) : son contrôleur choisit d'avoir le marqueur +1/+1 (ou, pour l'émeute, la célérité).
    const optional = !card.faceDown ? entersWithCounters(g.cardData[copyDataId ?? card.cardId], card.faceIndex).find((e) => e.condition === "chosen" || e.condition === "riot") : undefined;
    if (optional) {
      const pick = card.choices?.[ENTER_COUNTER_CHOICE];
      const yes = `${WORD_OPTION}Avec un marqueur +1/+1`;
      if (!pick) {
        card.cardChoice = { index: ENTER_COUNTER_CHOICE, options: [yes, `${WORD_OPTION}${optional.condition === "riot" ? "Avec la célérité" : "Sans marqueur"}`], min: 1, max: 1, label: `${name} arrive-t-elle avec un marqueur +1/+1 ?` };
        return;
      }
      card.enterWithCounter = pick[0] === yes;
    }
    const evoked = card.evoked;
    const castAlt = card.castAlt;
    // Imminence (702.176a) : il arrive avec N marqueurs de temps (remplacement, avant toute capacité d'arrivée).
    const impending = castAlt === "impending" ? impendingInfo(g.cardData[card.cardId], card.faceIndex) : null;
    if (impending) card.enterExtraCounters = [...(card.enterExtraCounters ?? []), { kind: "time", n: impending.count }];
    // Évoquée : elle se sacrifie en arrivant (une capacité déclenchée, en même temps que les siennes).
    // Blitz (702.152a) : « When this creature dies, draw a card » tant qu'elle reste sur le champ de bataille.
    const granted = [...(evoked ? [EVOKE_TRIGGER] : []), ...(castAlt === "blitz" ? [BLITZ_TRIGGER] : [])];
    const entered = moveCardTo(g, id, "battlefield", "top", { controllerId: card.controllerId, copyDataId, ...(asCopy?.tapped && copyDataId ? { tapped: true } : {}), ...(granted.length > 0 ? { grantAbilities: granted } : {}), ...(card.faceDown ? { faceDown: true } : {}) });
    // Cursed Mirror : la copie dure jusqu'à la fin du tour (redevient elle-même au nettoyage, comme `becomeCopy`).
    if (asCopy?.untilEndOfTurn && copyDataId && entered.zone === "battlefield" && entered.copyBaseId) entered.tempCopyRevert ??= entered.copyBaseId;
    // Précipitation (702.109a) et blitz (702.152a) : célérité, puis renvoyée en main (ou sacrifiée) au début de la prochaine étape de fin.
    // Distorsion (702.185a) : exilé à la prochaine étape de fin ; son propriétaire peut le lancer plus tard, pour son coût normal.
    // Imminence : pas une créature tant qu'il a un marqueur de temps (statique lu sur la ligne « Impending ») ; un marqueur retiré à chaque étape de fin.
    if (impending && entered.zone === "battlefield") {
      entered.impending = true;
      grantAbilityText(g, entered, "At the beginning of your end step, remove a time counter from ~.", { type: "forever" });
    } else if (entered.zone === "battlefield") delete entered.impending;
    if (castAlt === "warp" && entered.zone === "battlefield") {
      entered.warped = g.turn.number;
      addDelayedAction(g, { action: "exile", cardIds: [entered.instanceId], controllerId: entered.controllerId, player: "any" });
    } else delete entered.warped;
    if ((castAlt === "dash" || castAlt === "blitz") && entered.zone === "battlefield") {
      addContinuousEffect(g, { layer: 6, duration: { type: "forever" }, affected: [entered.instanceId], mod: { kind: "keywords", keywords: ["haste"] } });
      addDelayedAction(g, { action: castAlt === "dash" ? "returnHand" : "sacrifice", cardIds: [entered.instanceId], controllerId: entered.controllerId, player: "any" });
    }
    if (host?.kind === "card") {
      entered.attachedTo = host.id;
      entered.timestamp = nextTimestamp(g);
      log(g, null, `${name} enchante ${targetName(g, host)}.`);
    } else if (host?.kind === "player") {
      entered.attachedPlayer = host.id;
      log(g, null, `${name} enchante ${targetName(g, host)}.`);
    }
    const data = g.cardData[card.cardId];
    const manual = data && !card.faceDown && cardSupport(data).level !== "full";
    log(g, null, `${name} se résout et arrive sur le champ de bataille${manual ? " (ses capacités sont à gérer à la main)" : ""}.`);
  }
}


/**
 * Paie un coût de mana avec la réserve, en engageant des sources de mana
 * quand il en manque. `extraGeneric` : taxe (positive) ou réduction (négative).
 */
export function payMana(
  g: GameState,
  actor: PlayerState,
  costText: string,
  x: number,
  extraGeneric: number,
  excludeId: CardInstanceId | undefined,
  what: string,
  spell?: { typeLine: string; oracleText: string; ability?: boolean; commander?: boolean; manaValue?: number },
  payWith?: ManaSource[],
): { spent: ManaType[]; life: number; riders: NonNullable<PlayerState["manaRiders"]> } {
  const cost = parseManaCost(costText);
  const xCost = /\{X\}/i.test(costText);
  // Le mana réservé (Primal Beyond…) compte seulement pour les sorts du bon type.
  const usable = () => (actor.restrictedMana ?? []).filter((r) => restrictionFits(r, spell, xCost));
  const poolWith = () => {
    const pool = { ...actor.manaPool };
    for (const r of usable()) pool[r.mana] += 1;
    return pool;
  };
  // Règles 601.2g-h : le joueur choisit lui-même les sources qu'il engage ; son choix n'est jamais complété
  // par le moteur (le mana en trop reste dans sa réserve jusqu'à la fin de l'étape).
  const manual = payWith !== undefined && payWith.length > 0;
  if (V.paymentRecorder) {
    const net = extraGeneric < 0 ? reduceGenericCost(costText, -extraGeneric) : extraGeneric > 0 ? `${costText}{${extraGeneric}}` : costText;
    V.paymentRecorder.cost = net.replace(/\{X\}/gi, `{${x}}`);
  }
  if (manual) {
    for (const src of payWith!) {
      const card = getCard(g, src.cardId);
      if (card.zone !== "battlefield" || card.controllerId !== actor.id) throw new ActionError("Tu ne peux engager que tes propres permanents pour payer.");
      if (card.tapped) throw new ActionError(`${cardName(g, card)} est déjà engagé.`);
      if (card.instanceId === excludeId) throw new ActionError(`${cardName(g, card)} s'engage déjà pour le coût de la capacité : il ne peut pas aussi produire du mana.`);
      const choice = src.choice ?? 0;
      if (!cardManaOptions(g, card)[choice]) throw new ActionError(`${cardName(g, card)} ne produit pas ce mana : ajoute-le à la main.`);
      const only = cardManaRestrictions(g, card)[choice];
      if (only && !restrictionFits(only, spell, xCost)) throw new ActionError(`Le mana de ${cardName(g, card)} ne peut pas payer ${what}.`);
      tapForMana(g, actor, card, choice);
    }
  }
  let payment = payFromPool(poolWith(), cost, x, extraGeneric);
  // Essai sans copie : si même toutes les sources possibles ne suffisent pas, le paiement automatique échouera
  // (il n'engage que ces sources-là) ; inutile de les engager une à une.
  if (!payment.ok && !manual && g === V.dryState && manaSurelyShort(g, actor, poolWith(), cost, x, extraGeneric, excludeId ?? "", spell, xCost)) {
    throw new ActionError(`Pas assez de mana pour ${what}.`);
  }
  while (!payment.ok) {
    const source = manual ? null : findManaSource(g, actor, payment.need, excludeId ?? "", spell, xCost, { pool: poolWith(), cost, x, extraGeneric });
    if (source) V.paymentRecorder?.sources.push({ cardId: source.card.instanceId, choice: source.choice });
    if (!source) {
      const missing = payment.need.kind === "color" ? payment.need.options.map((m) => `{${m}}`).join(" ou ") : "du mana";
      throw new ActionError(`Pas assez de mana pour ${what} : il manque ${missing}.`);
    }
    tapForMana(g, actor, source.card, source.choice);
    payment = payFromPool(poolWith(), cost, x, extraGeneric);
  }
  // Le mana réservé est dépensé en premier.
  const reserved = usable();
  const before = poolWith();
  const newPool = { ...actor.manaPool };
  const riders: NonNullable<PlayerState["manaRiders"]> = [];
  for (const m of MANA_TYPES) {
    const used = before[m] - payment.pool[m];
    const fromReserved = Math.min(used, reserved.filter((r) => r.mana === m).length);
    newPool[m] -= used - fromReserved;
    // Opal Palace, Study Hall : pour le commandant, le mana qui porte un effet sert d'abord ; pour un autre coût,
    // le joueur garde ce mana-là tant qu'il en a d'autre de la même couleur.
    if (actor.manaRiders?.some((r) => r.mana === m)) {
      const mine = actor.manaRiders.filter((r) => r.mana === m);
      const creatureSpell = !!spell && !spell.ability && /\bCreature\b/.test(spell.typeLine);
      const spentRiders = spell?.commander ? Math.min(used - fromReserved, mine.length) : Math.max(0, mine.length - newPool[m]);
      const gone = mine.slice(0, spentRiders);
      if (spell?.commander) riders.push(...gone.filter((r) => r.rider !== "creatureHaste"));
      // Arena of Glory : le mana qui donne la célérité sert d'abord pour un sort de créature (approximation : le joueur ne choisit pas quel mana il dépense).
      const hasty = creatureSpell ? mine.filter((r) => r.rider === "creatureHaste").slice(0, Math.max(0, used - fromReserved)) : [];
      if (hasty.length > 0) {
        riders.push(...hasty);
        actor.manaRiders = actor.manaRiders.filter((r) => !hasty.includes(r));
      }
      actor.manaRiders = actor.manaRiders.filter((r) => !gone.includes(r));
    }
    let left = fromReserved;
    actor.restrictedMana = (actor.restrictedMana ?? []).filter((r) => {
      if (left > 0 && r.mana === m && reserved.includes(r)) {
        left--;
        return false;
      }
      return true;
    });
  }
  actor.manaPool = newPool;
  if (actor.manaRiders?.length === 0) delete actor.manaRiders;
  if (payment.life > 0) payLife(g, actor, payment.life);
  return { spent: payment.spent, life: payment.life, riders };
}


/** Dépenser N (700.14) : le mana dépensé ce tour pour lancer des sorts, et l'événement qui fait passer les seuils. */
export function noteManaSpentCasting(g: GameState, actor: PlayerState, spent: number): void {
  if (spent <= 0) return;
  const before = actor.manaSpentCasting?.turn === g.turn.number ? actor.manaSpentCasting.amount : 0;
  actor.manaSpentCasting = { turn: g.turn.number, amount: before + spent };
  emit(g, { type: "manaSpentCasting", playerId: actor.id, before, after: before + spent });
}


/**
 * Proposition de paiement pour une action `castSpell` ou `activateAbility` (sans `payWith`) : les sources que le
 * paiement automatique engagerait, avec le coût réellement payé (réductions, taxes, X, coût alternatif ou
 * d'évocation compris). Le moteur joue l'action sur une copie de l'état, qui n'est pas modifié. `null` si l'action
 * est refusée (mana insuffisant, mauvaise cible…) ; `sources` vide quand la réserve suffit.
 */
export function suggestPayment(state: GameState, playerId: PlayerId, action: GameAction): { sources: ManaSource[]; cost: string } | null {
  const draft = cloneState(state);
  const recorder = { sources: [] as ManaSource[], cost: "" };
  V.paymentRecorder = recorder;
  try {
    const actor = getPlayer(draft, playerId);
    if (action.type !== "castSpell" && action.type !== "activateAbility") return null;
    handlers[action.type](draft, actor, { ...action, payWith: undefined } as never);
    return recorder;
  } catch (err) {
    if (err instanceof ActionError) return null;
    throw err;
  } finally {
    V.paymentRecorder = null;
  }
}


/**
 * Couche 2 (613.1b) : chaque permanent a pour contrôleur celui que désignent les effets de contrôle, dans l'ordre du
 * moteur de couches, sinon celui de son arrivée. À appeler après chaque ajout ou fin d'effet.
 */
export function syncControl(g: GameState): void {
  for (const card of Object.values(g.cards)) if (card.zone === "battlefield" && card.baseControllerId == null) editCard(g, card.instanceId).baseControllerId = card.controllerId;
  // Kellogg : un effet « for as long as you control ~ » prend fin quand la source change de contrôleur : on recommence
  // tant qu'un changement de contrôle met fin à un tel effet (quelques passes au plus).
  for (let pass = 0; pass < 4; pass++) {
    const before = g.continuousEffects?.length ?? 0;
    syncControlOnce(g);
    pruneContinuousEffects(g);
    if ((g.continuousEffects?.length ?? 0) === before) break;
  }
}


function syncControlOnce(g: GameState): void {
  pruneContinuousEffects(g);
  for (const [id, playerId] of effectiveControllers(g)) {
    const card = g.cards[id];
    if (!card || card.controllerId === playerId) continue;
    const p = g.players[playerId];
    if (!p) continue;
    if (p.hasConceded) {
      // 800.4c : l'effet de contrôle a pris fin et le contrôleur par défaut a quitté la partie : le permanent est exilé.
      if (!g.players[card.controllerId]?.hasConceded) {
        log(g, null, `${cardName(g, card)} est exilé : son contrôleur par défaut, ${p.name}, a quitté la partie (800.4c).`);
        moveCardTo(g, card.instanceId, "exile", "top");
      }
      continue;
    }
    setController(g, card, playerId);
  }
}


/** Un effet de contrôle (couche 2) donne le permanent à ce joueur, puis le contrôleur est recalculé. */
export function giveControl(g: GameState, card: CardInstance, playerId: PlayerId, duration: EffectDuration = { type: "forever" }, sourceId?: CardInstanceId): void {
  // 800.4b : un objet ne passe pas sous le contrôle d'un joueur qui a quitté la partie.
  if (g.players[playerId]?.hasConceded) return;
  card.baseControllerId ??= card.controllerId;
  addContinuousEffect(g, { layer: 2, duration, affected: [card.instanceId], mod: { kind: "control", playerId }, ...(sourceId ? { sourceId } : {}) });
  syncControl(g);
}


/** Tempête (702.40) : nombre de sorts lancés ce tour-ci par tous les joueurs. */
export function spellsCastThisTurn(g: GameState): number {
  return Object.values(g.players).reduce((n, p) => n + (p.spellsCast?.turn === g.turn.number ? p.spellsCast.count : 0), 0);
}


/** Le permanent passe sous le contrôle d'un autre joueur (il a de nouveau le mal d'invocation). */
function setController(g: GameState, card: CardInstance, playerId: PlayerId): void {
  if (card.controllerId === playerId) return;
  removeFromZone(g, card);
  const previous = card.controllerId;
  card = editCardOf(g, card);
  card.controllerId = playerId;
  card.summoningSick = true;
  card.echoDue = true;
  if (g.combat) {
    removeAttacker(g.combat, card.instanceId);
    delete g.combat.blockers[card.instanceId];
  }
  g.players[playerId]!.zones.battlefield.push(card.instanceId);
  log(g, null, `${g.players[playerId]!.name} prend le contrôle de ${cardName(g, card)}.`);
  emit(g, { type: "controlChanged", cardId: card.instanceId, controllerId: playerId, previousControllerId: previous });
}
