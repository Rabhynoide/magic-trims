import { terrainJoue } from "../reducer-variables.js";
import { isActivePlayer } from "../modes.js";
import { RE_TYPE_PERMANENT } from "../motifs-types.js";
import { editCard, editCardOf } from "../etat-copie.js";
import { depuis, rangsDepuis, type Effect, graveyardLabel, isLegalTarget, matchesPermanent, typeLineMatches } from "../effects.js";
import { spellEffectsOf } from "../effects-match.js";
import { mouvementsDe } from "../reducer-sorts.js";
import { askReplacementChoice } from "../replacement.js";
import { counterLabel } from "../counters.js";
import { ATTACKS_THAT_PLAYER } from "../text.js";
import { legalTargets, defendingPlayerOf, addRevealed, currentTypeLine, applySpellEffects, copyTokenKind, copyTokenReplacement, tokenCount, shuffleLibrary, eachSearchKey, sacrificeOrder, removeCounters, cardName, emit, emitEnters, faceTypeLine, grantAbilityText, grantKeywords, log, moveCardTo, newInstance, opponentsOf, plural, prepare, unprepare } from "../reducer.js";
import { nextRandom, shuffleInPlace } from "../rng.js";
import { isSuspended, landPlaysAllowed, madnessCostFor, miracleCostFor, suspendInfo } from "../statics.js";
import type { CardInstance, CardInstanceId, CastRecord, GameState, PlayerState } from "../types.js";
import type { EffectContext } from "./context.js";
import { filtreCartes, lancerCopies, lancerGratuit } from "./lancer-gratuit.js";
import { donnerPermission, exilerAuHasard } from "./permission-exil.js";

/** Lancer ou jouer des cartes depuis une zone, cascade, suspension, rejouer des cartes exilées. Retourne faux si l'effet n'est pas de cette famille. */
/** 701.57a : comme la cascade, mais valeur de mana N ou moins, et la carte non lancée va en main. */
export function decouvrir(contexte: EffectContext, p: PlayerState, n: number): void {
  const { g, source, state } = contexte;
  const exiled: CardInstanceId[] = [];
  let hit: CardInstance | undefined;
  while (p.zones.library.length > 0) {
    const c = moveCardTo(g, p.zones.library[0]!, "exile", "top");
    const d = g.cardData[c.cardId];
    const typeLine = d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "";
    if (d && !/\bLand\b/.test(typeLine) && d.manaValue <= n) {
      hit = c;
      break;
    }
    exiled.push(c.instanceId);
  }
  g.rngState = shuffleInPlace(exiled, g.rngState);
  for (const id of exiled) moveCardTo(g, id, "library", "bottom");
  emit(g, { type: "discovered", playerId: p.id, amount: n });
  if (hit) {
    state.decouverte = hit.instanceId;
    hit.castPermission = { free: true, turn: g.turn.number, ignoreTiming: true, reason: `découvrir ${n}` };
    g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: hit.instanceId, playerId: p.id, declined: "hand" };
    log(g, null, `${p.name} découvre ${n} : ${cardName(g, hit)} (${plural(exiled.length, "autre carte mise", "autres cartes mises")} dessous) ; à lancer sans payer son coût, sinon dans sa main.`);
  } else log(g, null, `${p.name} découvre ${n} : aucune carte trouvée.`);
}

export function applyLancerJouerEffect(c: EffectContext, effect: Effect): boolean {
  const { g, eventPlayer, source, effects, targets, legal, caster, ability, sourceName, state, self, card, amountOf, whoOf, player } = c;
  switch (effect.type) {
    case "castExiledWith": {
      const src = ability?.sourceId;
      const granted: string[] = [];
      for (let c of Object.values(g.cards)) {
        if (c.zone !== "exile" || !src || c.exiledWith !== src) continue;
        const line = g.cardData[c.cardId]?.faces?.[c.faceIndex]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? "";
        if (!typeLineMatches(line, effect.types)) continue;
        c = editCardOf(g, c);
        c.castPermission = { free: false, turn: g.turn.number, reason: sourceName, caster: caster.id };
        granted.push(cardName(g, c));
      }
      log(g, null, `${caster.name} peut lancer ce tour ${granted.length > 0 ? granted.join(", ") : "aucune carte"} depuis l'exil (${sourceName}).`);
      break;
    }
    case "flashGrant": {
      // Alchemist's Refuge, Savage Summoning : le lanceur peut lancer ces sorts comme s'ils avaient le flash jusqu'à la fin du tour.
      let classes = effect.classes;
      if (effect.chosenType) {
        // Le type choisi par la source (Progenitor's Icon), sinon rien.
        const chosen = (ability ? g.cards[ability.sourceId] : undefined)?.chosenType ?? source.chosenType;
        if (!chosen) {
          log(g, null, `${sourceName} : aucun type choisi, rien ne change.`);
          break;
        }
        classes = [{ colors: [], types: [], notTypes: [], subtypes: [chosen] }];
      }
      caster.flashGrants = [...(caster.flashGrants ?? []).filter((x) => x.turn === g.turn.number), { turn: g.turn.number, classes, next: effect.next }];
      log(g, null, `${caster.name} peut lancer ${effect.next ? "son prochain sort de ce type" : effect.classes.length > 0 ? "des sorts de ce type" : "ses sorts"} comme s'ils avaient le flash ce tour-ci (${sourceName}).`);
      break;
    }
    case "castExiledWithFree": {
      const chosenId = (source.choices?.[effects.indexOf(effect)] ?? [])[0] ?? "";
      const c = g.cards[chosenId] && editCard(g, chosenId);
      if (!c || c.zone !== "exile") {
        log(g, null, `${caster.name} ne lance aucun sort exilé avec ${sourceName}.`);
        break;
      }
      c.castPermission = { free: true, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, reason: sourceName, caster: caster.id };
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: c.instanceId, playerId: caster.id, declined: "stay" };
      log(g, null, `${caster.name} peut lancer un sort exilé avec ${sourceName} sans payer son coût de mana.`);
      break;
    }
    case "playHideaway": {
      // 702.75b : on joue la carte cachée pendant la résolution, sans payer son coût (un terrain compte comme jeu de terrain).
      const holder = ability?.sourceId ?? source.instanceId;
      let c = Object.values(g.cards).find((x) => x.zone === "exile" && x.exiledWith === holder && x.revealedTo?.includes(caster.id));
      if (!c) {
        log(g, null, `${caster.name} n'a aucune carte cachée par ${sourceName}.`);
        break;
      }
      if (/\bLand\b/.test(faceTypeLine(g, c, 0))) {
        if (!isActivePlayer(g, caster.id) || caster.landsPlayed >= landPlaysAllowed(g, caster.id)) {
          log(g, null, `${caster.name} ne peut pas jouer ${cardName(g, c)} maintenant : la carte reste exilée.`);
          break;
        }
        const id = c.instanceId;
        const played = terrainJoue(id, () => moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id }));
        caster.landsPlayed += 1;
        log(g, caster.id, `${caster.name} joue ${cardName(g, played)} sans payer son coût (${sourceName}).`);
        emit(g, { type: "landPlayed", playerId: caster.id, cardId: played.instanceId });
        break;
      }
      c = editCardOf(g, c);
      c.castPermission = { free: true, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, reason: sourceName, caster: caster.id };
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: c.instanceId, playerId: caster.id, declined: "stay" };
      log(g, null, `${caster.name} peut lancer ${cardName(g, c)} sans payer son coût de mana (${sourceName}).`);
      break;
    }
    case "castCommanderFree": {
      // Geode Golem : le lanceur peut lancer l'un de ses commandants depuis la zone de commandement sans payer son coût de mana (la taxe de commandant reste due, 903.8).
      const commanders = caster.zones.command.filter((id) => g.cards[id]?.isCommander && g.cards[id]!.ownerId === caster.id && g.cards[id]!.zone === "command");
      if (commanders.length === 0) {
        log(g, null, `${caster.name} n'a aucun commandant dans la zone de commandement (${sourceName}).`);
        break;
      }
      const pick = commanders.length === 1 ? commanders[0]! : askReplacementChoice(caster.id, `${sourceName} : quel commandant lancer sans payer son coût de mana ?`, commanders.map((id) => ({ id, cardId: id, label: cardName(g, g.cards[id]!) })), commanders[0]!);
      const c = editCard(g, pick);
      c.castPermission = { free: true, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, fromCommand: true, reason: sourceName, caster: caster.id };
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: c.instanceId, playerId: caster.id, declined: "stay" };
      log(g, null, `${caster.name} peut lancer ${cardName(g, c)} depuis la zone de commandement sans payer son coût de mana (${sourceName}).`);
      break;
    }
    case "castFromHandFree": {
      // Power Without Equal : plusieurs sorts, proposés l'un après l'autre (file de `pendingCast`).
      if ((effect.count ?? 1) > 1) {
        const picked = (source.choices?.[effects.indexOf(effect)] ?? []).map((id) => g.cards[id]).filter((c): c is NonNullable<typeof c> => !!c && c.zone === "hand" && c.ownerId === caster.id);
        if (picked.length === 0) {
          log(g, null, `${caster.name} ne lance aucun sort de sa main (${sourceName}).`);
          break;
        }
        for (const c of picked) editCard(g, c.instanceId).castPermission = { free: true, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, fromHand: true, reason: sourceName, caster: caster.id };
        const [first, ...queue] = picked;
        g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: first!.instanceId, playerId: caster.id, declined: "stay", ...(queue.length > 0 ? { queue: queue.map((c) => c.instanceId) } : {}), left: effect.count! };
        log(g, null, `${caster.name} peut lancer jusqu'à ${effect.count} sorts de sa main sans payer leur coût de mana (${sourceName}).`);
        break;
      }
      const chosenId = (source.choices?.[effects.indexOf(effect)] ?? [])[0] ?? "";
      const c = g.cards[chosenId] && editCard(g, chosenId);
      if (!c || c.zone !== "hand" || (c.ownerId !== caster.id && !effect.revealedOf)) {
        log(g, null, `${caster.name} ne lance aucun sort de sa main (${sourceName}).`);
        break;
      }
      // The Face of Boe : le coût de suspension remplace le coût de mana (coût alternatif, 118.9).
      const suspendCost = effect.suspendCost ? suspendInfo(g.cardData[c.cardId], 0)?.cost : undefined;
      if (effect.suspendCost && !suspendCost) break;
      c.castPermission = { free: !suspendCost, ...(suspendCost ? { altCost: suspendCost } : {}), turn: g.turn.number, step: g.turn.step, ignoreTiming: true, fromHand: true, reason: sourceName, caster: caster.id };
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: c.instanceId, playerId: caster.id, declined: "stay", ...(effect.ifCast ? { onCast: { sourceId: ability?.sourceId ?? source.instanceId, effects: effect.ifCast } } : {}) };
      log(g, null, suspendCost ? `${caster.name} peut lancer ${cardName(g, c)} de sa main en payant son coût de suspension ${suspendCost} (${sourceName}).` : `${caster.name} peut lancer un sort de sa main sans payer son coût de mana (${sourceName}).`);
      break;
    }
    case "exileHandAll": {
      for (const p of whoOf(effect.who)) {
        const ids = [...p.zones.hand];
        for (const id of ids) {
          const moved = moveCardTo(g, id, "exile", "top");
          state.exiledThisWay.push(moved.instanceId);
        }
        log(g, null, `${p.name} exile sa main (${plural(ids.length, "carte")}) (${sourceName}).`);
      }
      break;
    }
    case "exileHandRandom": {
      for (const p of whoOf(effect.who)) {
        if (p.zones.hand.length === 0) {
          log(g, null, `${p.name} n'a aucune carte en main à exiler.`);
          continue;
        }
        const r = nextRandom(g.rngState);
        g.rngState = r.state;
        const id = p.zones.hand[Math.floor(r.value * p.zones.hand.length)]!;
        const moved = moveCardTo(g, id, "exile", "top");
        state.lastExiled = { id: moved.instanceId, zone: "exile" };
        state.exiledThisWay.push(moved.instanceId);
        log(g, null, `${p.name} exile ${cardName(g, moved)} de sa main, au hasard (${sourceName}).`);
      }
      break;
    }
    case "castLastFree": {
      // Malcolm : la carte défaussée (au cimetière) ; Rona : la carte exilée au hasard. Sans carte, ou si elle a bougé : rien.
      const id = effect.from === "discarded" ? (state.discardedThisWay ?? []).at(-1) : state.exiledThisWay.at(-1);
      let c = id ? g.cards[id] : undefined;
      const zone = effect.from === "discarded" ? "graveyard" : "exile";
      if (!c || c.zone !== zone) break;
      if (/\bLand\b/.test(faceTypeLine(g, c, 0))) {
        // Un terrain ne se lance pas ; Rona peut le mettre sur le champ de bataille sous le contrôle du lanceur (ce n'est pas jouer un terrain).
        if (!effect.landToBattlefield) {
          log(g, null, `${cardName(g, c)} est un terrain : il ne peut pas être lancé (${sourceName}).`);
          break;
        }
        if (askReplacementChoice(caster.id, `${sourceName} : mettre ${cardName(g, c)} sur le champ de bataille sous ton contrôle ?`, [{ id: "oui", label: "Le mettre sur le champ de bataille" }, { id: "non", label: "Le laisser exilé" }], "oui") === "oui") {
          const name = cardName(g, c);
          moveCardTo(g, c.instanceId, "battlefield", "top", { controllerId: caster.id });
          log(g, null, `${caster.name} met ${name} sur le champ de bataille sous son contrôle (${sourceName}).`);
        }
        break;
      }
      c = editCardOf(g, c);
      c.castPermission = { free: true, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, reason: sourceName, caster: caster.id };
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: c.instanceId, playerId: caster.id, declined: "stay" };
      log(g, null, `${caster.name} peut lancer ${cardName(g, c)} sans payer son coût de mana (${sourceName}).`);
      break;
    }
    case "extraLand": {
      const prev = caster.extraLands?.turn === g.turn.number ? caster.extraLands.count : 0;
      caster.extraLands = { turn: g.turn.number, count: prev + effect.count };
      log(g, null, `${caster.name} peut jouer ${effect.count === 1 ? "un terrain supplémentaire" : `${effect.count} terrains supplémentaires`} ce tour-ci.`);
      break;
    }
    case "castFromGraveyardTurn": {
      let c = legal[effect.target] ? card(effect.target) : undefined;
      if (!c || c.zone !== "graveyard") break;
      c = editCardOf(g, c);
      c.castPermission = { free: false, turn: g.turn.number, reason: `${sourceName}, depuis le cimetière`, caster: caster.id, ...(effect.exileInstead ? { exileInstead: true } : {}) };
      log(g, null, `${caster.name} peut lancer ${cardName(g, c)} depuis son cimetière ce tour-ci.`);
      break;
    }
    case "playFromGraveyardTurn": {
      let c = legal[effect.target] ? card(effect.target) : undefined;
      if (!c || c.zone !== "graveyard") break;
      c = editCardOf(g, c);
      c.castPermission = { free: false, turn: g.turn.number, reason: `${sourceName}, depuis le cimetière`, caster: caster.id, lands: true, ...(effect.tapped ? { entersTapped: true } : {}) };
      log(g, null, `${caster.name} peut jouer ${cardName(g, c)} depuis son cimetière ce tour-ci${effect.tapped ? " (il arrivera engagé)" : ""}.`);
      break;
    }
    case "playFromGraveyard": {
      const c = card(effect.target);
      if (!c || c.zone !== "graveyard") break;
      c.castPermission = { free: true, turn: g.turn.number, ignoreTiming: true, reason: "Horde of Notions" };
      log(g, null, `${caster.name} peut jouer ${cardName(g, c)} depuis son cimetière sans payer son coût ce tour-ci.`);
      break;
    }
    case "castFromGraveyardAlone": {
      let c = card(effect.target);
      if (!c || c.zone !== "graveyard") break;
      const cast = caster.spellsCast?.turn === g.turn.number ? caster.spellsCast.count : 0;
      if (cast > 0) {
        log(g, null, `${caster.name} a déjà lancé un sort ce tour : ${cardName(g, c)} reste au cimetière.`);
        break;
      }
      c = editCardOf(g, c);
      c.castPermission = { free: false, turn: g.turn.number, step: g.turn.step, reason: sourceName, alone: true };
      log(g, null, `${caster.name} peut lancer ${cardName(g, c)} depuis son cimetière maintenant ; ce sera son seul sort du tour.`);
      break;
    }
    case "graveyardCastTurn": {
      caster.graveyardCastTurn = { turn: g.turn.number, lands: effect.lands, sourceName };
      log(g, null, `${caster.name} peut ${effect.lands ? "jouer des terrains et lancer des sorts" : "lancer des sorts"} depuis son cimetière ce tour-ci (${sourceName}).`);
      break;
    }
    case "graveyardPlayable": {
      // Seules les cartes déjà au cimetière à la résolution sont concernées (règle 611.2c).
      const spec = { label: graveyardLabel(effect.filter), graveyard: effect.filter };
      const names: string[] = [];
      for (const id of caster.zones.graveyard) {
        const c = editCard(g, id);
        if (!isLegalTarget(g, spec, { kind: "card", id }, caster.id)) continue;
        if (!effect.lands && /\bLand\b/.test(faceTypeLine(g, c, 0))) continue;
        c.castPermission = { free: false, turn: g.turn.number, reason: `${sourceName}, depuis le cimetière`, ...(effect.lands ? { lands: true } : {}) };
        names.push(cardName(g, c));
      }
      log(g, null, names.length > 0 ? `${caster.name} peut ${effect.lands ? "jouer" : "lancer"} ce tour-ci depuis son cimetière : ${names.join(", ")}.` : `${caster.name} n'a aucune carte concernée dans son cimetière.`);
      break;
    }
    case "encore": {
      const dataId = source.cardId;
      for (const opponent of opponentsOf(g, caster.id)) {
        // 111.1 / 614.1a : les jetons copie passent par les remplacements (doublement, substitution).
        for (let k = 0, made = tokenCount(g, caster.id, 1, copyTokenKind(g, dataId)), sub = made > 0 ? copyTokenReplacement(g, caster.id, dataId) : undefined; k < made; k++) {
          const instance = newInstance(g, sub ?? dataId, caster.id, "battlefield");
          instance.faceIndex = sub ? 0 : source.faceIndex;
          instance.isToken = true;
          instance.summoningSick = true;
          grantKeywords(g, instance, ["haste"]);
          grantAbilityText(g, instance, "At the beginning of your end step, sacrifice this permanent.");
          caster.zones.battlefield.push(instance.instanceId);
          // 702.141a : « attacks that opponent this turn if able ».
          (g.forcedPlayerAttacks ??= []).push({ creatureId: instance.instanceId, defender: opponent.id, turn: g.turn.number });
          emitEnters(g, instance);
          log(g, null, `${caster.name} crée un jeton copie de ${cardName(g, instance)} qui doit attaquer ${opponent.name} ce tour-ci.`);
        }
      }
      break;
    }
    case "cascade": {
      // Jodah : la valeur de mana du sort lancé (X compris), notée au lancement.
      const spellId = effect.ofEvent ? ability?.eventCardId : ability?.sourceId;
      const spell = spellId ? g.cards[spellId] : undefined;
      const record = effect.ofEvent ? caster.castHistory?.spells.find((r) => r.cardId === spellId) : undefined;
      const mv = record ? record.manaValue : spell ? (g.cardData[spell.cardId]?.manaValue ?? 0) : 0;
      const exiled: CardInstanceId[] = [];
      let hit: CardInstance | undefined;
      while (caster.zones.library.length > 0) {
        const c = moveCardTo(g, caster.zones.library[0]!, "exile", "top");
        const d = g.cardData[c.cardId];
        const typeLine = d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "";
        if (d && !/\bLand\b/.test(typeLine) && (!effect.legendary || /\bLegendary\b/.test(typeLine)) && d.manaValue < mv) {
          hit = c;
          break;
        }
        exiled.push(c.instanceId);
      }
      g.rngState = shuffleInPlace(exiled, g.rngState);
      for (const id of exiled) moveCardTo(g, id, "library", "bottom");
      if (hit) {
        const reason = effect.ofEvent ? sourceName : "cascade";
        hit.castPermission = { free: true, turn: g.turn.number, ignoreTiming: true, reason };
        // 702.85a : lancée pendant la résolution ; sinon elle va au-dessous de la bibliothèque avec les autres cartes exilées.
        g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: hit.instanceId, playerId: caster.id, declined: "bottom", randomBottom: exiled };
        log(g, null, `${effect.ofEvent ? sourceName : "Cascade"} : ${caster.name} exile ${cardName(g, hit)} (et ${plural(exiled.length, "autre carte", "autres cartes")} mises dessous) et peut la lancer sans payer son coût.`);
      } else log(g, null, `${effect.ofEvent ? sourceName : "Cascade"} : aucune carte trouvée.`);
      break;
    }
    case "discover": {
      const n = amountOf(effect.count);
      for (const p of effect.who ? whoOf(effect.who) : [caster]) {
        decouvrir(c, p, n);
        break; // un seul lancer en attente à la fois
      }
      break;
    }
    case "chooseExiledOne": {
      // Tectonic Giant : le joueur choisit une des cartes exilées par l'effet précédent ; les autres restent exilées, sans permission.
      const convient = effect.filter ? filtreCartes(c, effect.filter) : () => true;
      const options = state.exiledThisWay.filter((id) => g.cards[id]?.zone === "exile" && convient(id));
      if (options.length > 1) {
        const pick = askReplacementChoice(caster.id, `${sourceName} : choisis une des cartes exilées (tu pourras la jouer).`, options.map((id) => ({ id, cardId: id, label: cardName(g, g.cards[id]!) })), options[0]!);
        state.exiledThisWay = [pick];
        log(g, null, `${caster.name} choisit ${cardName(g, g.cards[pick]!)} (${sourceName}).`);
      } else state.exiledThisWay = options;
      break;
    }
    case "playExiledThisTurn": {
      const names: string[] = [];
      for (const id of effect.cartes ?? (effect.costExiled ? ability?.costExiledIds ?? [] : state.exiledThisWay)) {
        const c = g.cards[id];
        if (!c || c.zone !== "exile") continue;
        if (effect.onlyTypes && !effect.onlyTypes.some((t) => new RegExp(`\\b${t}\\b`, "i").test(g.cardData[c.cardId]?.faces?.[0]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? ""))) continue;
        editCardOf(g, c).castPermission = { free: !!effect.free, turn: g.turn.number, reason: sourceName, caster: caster.id, ...(effect.castOnly ? {} : { lands: true }), ...(effect.anyColor ? { anyColor: true } : {}), ...(effect.anyType ? { anyType: true } : {}), ...(effect.exileInstead ? { exileInstead: true } : {}), ...(effect.duration === "untilEndOfYourNextTurn" ? { untilNextTurnEnd: true } : {}), ...(effect.duration === "untilYourNextEndStep" ? { untilNextEndStep: true } : {}) };
        names.push(cardName(g, c));
      }
      if (names.length > 0) log(g, null, `${caster.name} peut ${effect.castOnly ? "lancer" : "jouer"} ${effect.duration === "untilEndOfYourNextTurn" ? "jusqu'à la fin de son prochain tour" : effect.duration === "untilYourNextEndStep" ? "jusqu'à sa prochaine étape de fin" : "ce tour"} : ${names.join(", ")} (${sourceName}).`);
      break;
    }
    case "playChosenExiledFree": {
      // Dauthi Voidwalker : une carte exilée possédée par un adversaire, avec le marqueur ; jouable ce tour sans payer son coût de mana
      // (un terrain se joue avec le jeu de terrain du tour, 305.2 ; un sort suit son rythme habituel).
      const opponents = new Set(opponentsOf(g, caster.id).map((p) => p.id));
      const options = Object.values(g.cards).filter((o) => o.zone === "exile" && !o.faceDown && opponents.has(o.ownerId) && (o.counters[effect.counter] ?? 0) > 0);
      if (options.length === 0) {
        log(g, null, `${sourceName} : aucune carte exilée d'un adversaire n'a de marqueur ${counterLabel(effect.counter)}.`);
        break;
      }
      const pickId = options.length === 1 ? options[0]!.instanceId : askReplacementChoice(caster.id, `${sourceName} : quelle carte exilée veux-tu pouvoir jouer ce tour sans payer son coût ?`, options.map((o) => ({ id: o.instanceId, label: cardName(g, o) })), options[0]!.instanceId);
      const c = editCard(g, pickId);
      c.castPermission = { free: true, turn: g.turn.number, reason: sourceName, caster: caster.id, lands: true };
      log(g, null, `${caster.name} choisit ${cardName(g, c)} : il peut la jouer ce tour sans payer son coût de mana (${sourceName}).`);
      break;
    }
    case "playOneExiledPayLife": {
      // Nashi : une seule des cartes exilées se joue ce tour ; un sort se lance en payant des PV égaux à sa valeur de mana (118.9).
      const group = `${source.instanceId}:${g.turn.number}:${state.exiledThisWay.join(",")}`;
      const names: string[] = [];
      for (const id of state.exiledThisWay) {
        const c = g.cards[id];
        if (!c || c.zone !== "exile") continue;
        editCardOf(g, c).castPermission = { free: false, turn: g.turn.number, reason: sourceName, caster: caster.id, lands: true, lifeForMv: true, oneOf: group };
        names.push(cardName(g, c));
      }
      if (names.length > 0) log(g, null, `${caster.name} peut jouer l'une de ces cartes ce tour (${names.join(", ")}) : un sort se lance en payant des PV égaux à sa valeur de mana (${sourceName}).`);
      break;
    }
    case "playExiledFree": {
      // Unstable Amulet : la carte exilée la fois d'avant par cette source n'est plus jouable.
      const by = effect.untilNextExile ? (ability?.sourceId ?? source.instanceId) : undefined;
      if (by) {
        for (const c of Object.values(g.cards)) {
          if (c.zone === "exile" && c.castPermission?.untilNextExileBy === by && !state.exiledThisWay.includes(c.instanceId)) delete editCardOf(g, c).castPermission;
        }
      }
      for (const id of state.exiledThisWay) {
        const c = g.cards[id];
        if (!c || c.zone !== "exile") continue;
        const isLand = /\bLand\b/.test(faceTypeLine(g, c, 0));
        if (isLand && !effect.lands) continue;
        if (effect.landsOnly && !isLand) continue;
        if (effect.onlyTypes && !effect.onlyTypes.some((t) => new RegExp(`\\b${t}\\b`, "i").test(faceTypeLine(g, c, 0)))) continue;
        if (effect.notTypes?.some((t) => new RegExp(`\\b${t}\\b`, "i").test(faceTypeLine(g, c, 0)))) continue;
        c.castPermission = { free: !effect.landsOnly && !effect.paid, turn: g.turn.number, ...(effect.thisTurn ? {} : { lasting: true }), reason: sourceName, caster: caster.id, ...(effect.lands ? { lands: true } : {}), ...(effect.anyType ? { anyType: true } : {}), ...(effect.anyColor ? { anyColor: true } : {}), ...(by ? { untilNextExileBy: by } : {}), ...(effect.undaunted ? { undaunted: true } : {}) };
      }
      log(g, null, `${caster.name} peut jouer ${effect.landsOnly ? "les terrains" : effect.lands ? "les terrains et lancer les sorts" : "lancer les sorts"} parmi les cartes exilées ainsi${effect.landsOnly || effect.paid ? "" : ", sans payer leur coût"} (${effect.thisTurn ? "ce tour-ci" : "tant qu'elles restent exilées"}).`);
      break;
    }
    case "exileTopEachCastFree": {
      const exiled: string[] = [];
      for (const pid of g.turnOrder) {
        const p = g.players[pid]!;
        if (p.hasConceded || p.zones.library.length === 0) continue;
        const c = moveCardTo(g, p.zones.library[0]!, "exile", "top");
        addRevealed(g, c, g.turnOrder);
        exiled.push(cardName(g, c));
        const d = g.cardData[c.cardId];
        if (d && !/\bLand\b/.test(d.faces?.[0]?.typeLine ?? d.typeLine)) {
          c.castPermission = { free: true, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, reason: sourceName, caster: caster.id };
        }
      }
      log(g, null, `${sourceName} : ${exiled.length > 0 ? `${exiled.join(", ")} exilée(s)` : "aucune carte exilée"} ; ${caster.name} peut lancer gratuitement les sorts parmi elles pendant cette étape.`);
      break;
    }
    case "castAmongExiled": {
      // Les sorts (pas les terrains) parmi les cartes exilées se lancent gratuitement, un à la fois pendant la résolution (608.2g).
      const spells = state.exiledThisWay.filter((id) => {
        const c = g.cards[id];
        return c && c.zone === "exile" && !/\bLand\b/.test(g.cardData[c.cardId]?.faces?.[0]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? "")
          && (!effect.maxMvX || (g.cardData[c.cardId]?.manaValue ?? 0) <= (source.xValue ?? 0));
      });
      for (const id of spells) g.cards[id]!.castPermission = { free: true, turn: g.turn.number, ignoreTiming: true, reason: sourceName, caster: caster.id };
      if (spells.length > 0) {
        g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: spells[0]!, playerId: caster.id, declined: "stay", ...(spells.length > 1 ? { queue: spells.slice(1) } : {}) };
        log(g, null, `${caster.name} peut lancer ${plural(spells.length, "sort")} parmi les cartes exilées sans payer leur coût de mana (${sourceName}).`);
      }
      break;
    }
    case "becomePrepared": {
      const c = effect.target !== undefined ? card(effect.target) : self;
      if (c?.zone !== "battlefield") break;
      if (!effect.cesse) prepare(g, c);
      else if (c.prepared) {
        unprepare(g, editCardOf(g, c));
        log(g, null, `${cardName(g, c)} n'est plus préparé.`);
      }
      break;
    }
    case "exileGraveyardTargetsCopyRandom": {
      const exiled: CardInstance[] = [];
      for (const i of rangsDepuis(targets, effect.first)) {
        const c = legal[i] ? card(i) : undefined;
        if (!c || c.zone !== "graveyard") continue;
        const name = cardName(g, c);
        const moved = moveCardTo(g, c.instanceId, "exile", "top");
        log(g, null, `${name} est exilé(e) (${sourceName}).`);
        if (moved.zone === "exile") exiled.push(moved);
      }
      state.exiledThisWay = exiled.map((c) => c.instanceId);
      if (exiled.length < effect.min) break;
      const r = nextRandom(g.rngState);
      g.rngState = r.state;
      const picked = exiled[Math.floor(r.value * exiled.length)]!;
      log(g, null, `${cardName(g, picked)} est choisi(e) au hasard (${sourceName}).`);
      // 707.12 : la copie est lancée (608.2g, pendant la résolution) ; le joueur peut refuser.
      const yes = askReplacementChoice(caster.id, `${sourceName} : lancer une copie de ${cardName(g, picked)} sans payer son coût de mana ?`, [{ id: "yes", label: "Lancer la copie" }, { id: "no", label: "Ne pas la lancer" }], "yes");
      if (yes !== "yes") break;
      const data = g.cardData[picked.cardId]!;
      const typeLine = data.faces?.[0]?.typeLine ?? data.typeLine;
      const copy = newInstance(g, picked.cardId, caster.id, "stack");
      copy.faceIndex = picked.faceIndex;
      copy.isToken = true;
      copy.spellCopy = true;
      copy.targets = [];
      // 601.2c : sans cible légale pour une cible obligatoire, la copie ne peut pas être lancée (elle cesse d'exister, 707.12).
      const specs = spellEffectsOf(g, copy)?.targets ?? [];
      const required = specs.filter((s) => !s.upTo && !s.anyNumber);
      if (required.some((s) => legalTargets(g, s, caster.id, copy.instanceId).length === 0)) {
        delete g.cards[copy.instanceId];
        log(g, null, `La copie de ${cardName(g, picked)} n'a aucune cible légale : elle ne peut pas être lancée.`);
        break;
      }
      g.stack.push(copy.instanceId);
      // Le lanceur choisit les cibles de la copie (601.2c).
      if (specs.length > 0) {
        copy.newTargets = true;
        copy.freshTargets = true;
      }
      const record: CastRecord = { cardId: copy.instanceId, typeLine, colors: data.colors ?? [], manaValue: data.manaValue, fromHand: false, hasX: false };
      const history = caster.castHistory?.turn === g.turn.number ? caster.castHistory.spells : [];
      caster.castHistory = { turn: g.turn.number, spells: [...history, record] };
      emit(g, { type: "cast", playerId: caster.id, cardId: copy.instanceId, typeLine, spell: record });
      log(g, null, `${caster.name} lance une copie de ${cardName(g, picked)} sans payer son coût de mana (${sourceName}).`);
      break;
    }
    case "castCopyEventCard": {
      // Paradigme : une copie de la carte exilée est lancée (707.12) ; la carte reste en exil.
      const c = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (!c || c.zone !== "exile") break;
      const data = g.cardData[c.cardId]!;
      const typeLine = data.faces?.[0]?.typeLine ?? data.typeLine;
      const copy = newInstance(g, c.cardId, caster.id, "stack");
      copy.faceIndex = c.faceIndex;
      copy.isToken = true;
      copy.spellCopy = true;
      copy.targets = [];
      g.stack.push(copy.instanceId);
      const record: CastRecord = { cardId: copy.instanceId, typeLine, colors: data.colors ?? [], manaValue: data.manaValue, fromHand: false, hasX: false };
      const history = caster.castHistory?.turn === g.turn.number ? caster.castHistory.spells : [];
      caster.castHistory = { turn: g.turn.number, spells: [...history, record] };
      emit(g, { type: "cast", playerId: caster.id, cardId: copy.instanceId, typeLine, spell: record });
      log(g, null, `${caster.name} lance une copie de ${cardName(g, c)} sans payer son coût de mana (${sourceName}).`);
      break;
    }
    case "castCopyEncoded": {
      // Chiffrement (702.99a) : une copie de chaque carte chiffrée sur la source peut être lancée (707.12) ; la carte reste exilée.
      const holder = ability?.sourceId ?? source.instanceId;
      if (g.cards[holder]?.zone !== "battlefield") break;
      for (const c of Object.values(g.cards).filter((x) => x.zone === "exile" && x.encodedOn === holder)) {
        const yes = askReplacementChoice(caster.id, `${sourceName} : lancer une copie de ${cardName(g, c)} sans payer son coût de mana ?`, [{ id: "yes", label: "Lancer la copie" }, { id: "no", label: "Ne pas la lancer" }], "yes");
        if (yes !== "yes") continue;
        const data = g.cardData[c.cardId]!;
        const typeLine = data.faces?.[0]?.typeLine ?? data.typeLine;
        const copy = newInstance(g, c.cardId, caster.id, "stack");
        copy.faceIndex = c.faceIndex;
        copy.isToken = true;
        copy.spellCopy = true;
        copy.targets = [];
        // 601.2c : sans cible légale pour une cible obligatoire, la copie ne peut pas être lancée (elle cesse d'exister, 707.12).
        const specs = spellEffectsOf(g, copy)?.targets ?? [];
        if (specs.filter((s) => !s.upTo && !s.anyNumber).some((s) => legalTargets(g, s, caster.id, copy.instanceId).length === 0)) {
          delete g.cards[copy.instanceId];
          log(g, null, `La copie de ${cardName(g, c)} n'a aucune cible légale : elle ne peut pas être lancée.`);
          continue;
        }
        g.stack.push(copy.instanceId);
        if (specs.length > 0) {
          copy.newTargets = true;
          copy.freshTargets = true;
        }
        const record: CastRecord = { cardId: copy.instanceId, typeLine, colors: data.colors ?? [], manaValue: data.manaValue, fromHand: false, hasX: false };
        const history = caster.castHistory?.turn === g.turn.number ? caster.castHistory.spells : [];
        caster.castHistory = { turn: g.turn.number, spells: [...history, record] };
        emit(g, { type: "cast", playerId: caster.id, cardId: copy.instanceId, typeLine, spell: record });
        log(g, null, `${caster.name} lance une copie de ${cardName(g, c)} sans payer son coût de mana (${sourceName}).`);
      }
      break;
    }
    case "delayedTrigger": {
      // 603.7c : la capacité retardée ne vaut que ce tour ; « that creature » : la créature ciblée (si elle est encore une cible légale).
      const t = effect.target !== undefined ? targets[effect.target] : undefined;
      if (effect.target !== undefined && (t?.kind !== "card" || !legal[effect.target])) break;
      // Tamiyo, Field Researcher : plusieurs créatures visées ; seules celles encore légales comptent (608.2b).
      if (effect.targets || effect.targetsFrom !== undefined || effect.objets) {
        const indices = effect.targets ?? rangsDepuis(targets, effect.targetsFrom ?? 0);
        const touches = effect.objets === "battus" ? (state.battus ?? []) : (g.events ?? []).flatMap((e) => (e.type === "damageDealt" && e.targetId && e.cardId === (ability?.sourceId ?? source.instanceId) ? [e.targetId] : []));
        const ids = effect.objets ? [...new Set(touches)] : indices.flatMap((i) => (targets[i]?.kind === "card" && legal[i] ? [(targets[i] as { id: string }).id] : []));
        if (ids.length === 0) break;
        (g.delayedTriggers ??= []).push({
          text: effect.text,
          sourceId: ability?.sourceId ?? source.instanceId,
          controllerId: caster.id,
          cardId: ids[0]!,
          cardIds: ids,
          step: "event",
          playerId: caster.id,
          turn: g.turn.number,
          onlyCard: true,
          ...(effect.duration === "untilYourNextTurn" ? { untilNextTurn: true } : {}),
          ...(effect.once ? {} : { repeat: true }),
        });
        break;
      }
      const tp = effect.targetPlayer !== undefined ? targets[effect.targetPlayer] : undefined;
      if (effect.targetPlayer !== undefined && (tp?.kind !== "player" || !legal[effect.targetPlayer])) break;
      const until = effect.untilTurnOf ? whoOf(effect.untilTurnOf)[0] : undefined;
      if (effect.untilTurnOf && !until) break;
      (g.delayedTriggers ??= []).push({
        ...(tp ? { onlyPlayer: tp.id } : {}),
        ...(until ? { onlyPlayer: until.id, untilTurnOf: { playerId: until.id, after: g.turn.number } } : {}),
        text: effect.text,
        sourceId: ability?.sourceId ?? source.instanceId,
        controllerId: caster.id,
        cardId: t?.kind === "card" ? t.id : source.instanceId,
        step: "event",
        playerId: caster.id,
        ...(until || effect.duration === "forever" ? {} : { turn: g.turn.number }),
        ...(effect.duration === "forever" ? { forever: true } : {}),
        // 400.7 : pour « when you cast it », la carte et la source doivent être restées les mêmes objets jusqu'au lancement.
        ...(t ? { onlyCard: true, mouvements: mouvementsDe(g, [t.id, ability?.sourceId ?? source.instanceId]) } : {}),
        ...(effect.once ? {} : { repeat: true }),
      });
      break;
    }
    case "reanimerDuProprietaire": {
      // 603.10a : la créature morte est regardée telle qu'elle était ; un jeton appartient au joueur qui l'a créé.
      const mort = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      const owner = g.players[mort?.ownerId ?? ability?.eventControllerId ?? ability?.eventPlayerId ?? ""];
      if (!owner || owner.hasConceded) break;
      const pool = owner.zones.graveyard.filter((id) => effect.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(currentTypeLine(g, g.cards[id]!))));
      if (pool.length === 0) {
        log(g, null, `${sourceName} : aucune carte à faire revenir du cimetière de ${owner.name}.`);
        break;
      }
      const best = mort && pool.includes(mort.instanceId) ? mort.instanceId : pool[0]!;
      const pick = pool.length === 1 ? pool[0]! : askReplacementChoice(caster.id, `${sourceName} : quelle carte faire revenir du cimetière de ${owner.name} ?`, pool.map((id) => ({ id, cardId: id, label: cardName(g, g.cards[id]!) })), best);
      const back = moveCardTo(g, pick, "battlefield", "top", { controllerId: owner.id });
      log(g, null, `${cardName(g, back)} revient sur le champ de bataille sous le contrôle de ${owner.name} (${sourceName}).`);
      break;
    }
    case "restartGame": {
      // 727.5 : les cartes de permanent (hors Aura) exilées avec la source restent en exil.
      const holder = ability?.sourceId ?? source.instanceId;
      const keep = Object.values(g.cards).filter((c) => c.zone === "exile" && c.exiledWith === holder && !c.isToken && RE_TYPE_PERMANENT.test(g.cardData[c.cardId]?.faces?.[0]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? "") && !/\bAura\b/.test(g.cardData[c.cardId]?.faces?.[0]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? "")).map((c) => c.instanceId);
      g.restartPending = { controllerId: caster.id, keep, putOnBattlefield: effect.putOnBattlefield };
      log(g, null, `${sourceName} : la partie va recommencer.`);
      break;
    }
    case "delayedNextEnd": {
      // 603.7 : la prochaine étape de fin (celle de ce tour, ou du suivant si on y est déjà).
      const inEnd = g.turn.step === "end" || g.turn.step === "cleanup";
      const live = g.turnOrder.filter((id) => !g.players[id]!.hasConceded);
      const nextActive = live[(live.indexOf(g.turn.activePlayerId) + 1) % live.length] ?? g.turn.activePlayerId;
      (g.delayedTriggers ??= []).push({
        text: `At the beginning of the end step, ${effect.body}.`,
        sourceId: ability?.sourceId ?? source.instanceId,
        controllerId: caster.id,
        cardId: ability?.sourceId ?? source.instanceId,
        step: "end",
        playerId: inEnd ? nextActive : g.turn.activePlayerId,
      });
      break;
    }
    case "delayedNextUpkeep": {
      // 603.7 : capacité retardée, à l'entretien du tour suivant, quel qu'en soit le joueur actif (un tour supplémentaire compte) ; « that player » = le joueur `who`.
      const who = whoOf(effect.who)[0];
      if (!who) break;
      const live = g.turnOrder.filter((id) => !g.players[id]!.hasConceded);
      const at = live.indexOf(g.turn.activePlayerId);
      const next = live[(at + 1) % live.length] ?? g.turn.activePlayerId;
      (g.delayedTriggers ??= []).push({
        // Pactes : « your next upkeep » = le prochain entretien du lanceur (pas celui de l'étape en cours, déjà commencée).
        ...(effect.yours ? {} : { afterTurn: g.turn.number }),
        text: `At the beginning of your upkeep, ${effect.body}.`,
        sourceId: ability?.sourceId ?? source.instanceId,
        controllerId: caster.id,
        cardId: ability?.sourceId ?? source.instanceId,
        step: "upkeep",
        playerId: effect.yours ? caster.id : next,
        eventPlayerId: who.id,
      });
      break;
    }
    case "delayedManaNextMain": {
      const n = amountOf(effect.amount);
      if (n <= 0) {
        log(g, null, `${sourceName} : le sort valait 0, aucun mana à ajouter.`);
        break;
      }
      (g.delayedTriggers ??= []).push({
        text: effect.anyColors ? `At the beginning of your precombat main phase, add ${n} mana in any combination of colors.` : `At the beginning of your precombat main phase, ${effect.facultatif ? "you may " : ""}add ${`{${effect.mana}}`.repeat(n)}.`,
        sourceId: ability?.sourceId ?? source.instanceId,
        controllerId: caster.id,
        cardId: ability?.sourceId ?? source.instanceId,
        step: effect.anyColors ? "main1" : "main",
        ...(effect.ceTour ? { ceTour: g.turn.number } : {}),
        playerId: caster.id,
      });
      log(g, null, `${caster.name} ajoutera ${n} mana ${effect.anyColors ? "de couleurs au choix" : `{${effect.mana}}`} au début de sa prochaine phase principale (${sourceName}).`);
      break;
    }
    case "delayedCastExiled": {
      const t = targets[effect.target];
      const c = t?.kind === "card" && legal[effect.target] ? g.cards[t.id] : undefined;
      if (!c || c.zone !== "exile") break;
      (g.delayedTriggers ??= []).push({
        text: `At the beginning of your upkeep, you may cast that card without paying its mana cost.${effect.exileInstead ? " If that spell would be put into your graveyard, exile it instead." : ""}`,
        sourceId: ability?.sourceId ?? source.instanceId,
        controllerId: caster.id,
        cardId: c.instanceId,
        step: "upkeep",
        playerId: caster.id,
      });
      log(g, null, `${caster.name} pourra lancer ${cardName(g, c)} gratuitement au début de son prochain entretien (${sourceName}).`);
      break;
    }
    case "exileRandomGraveyard":
      exilerAuHasard(c, effect);
      break;
    case "castGraveyardFree": {
      if (effect.each) {
        // Diluvian Primordial : une carte par adversaire, proposées l'une après l'autre (608.2g).
        for (const i of rangsDepuis(targets, effect.target)) {
          const c = legal[i] ? card(i) : undefined;
          if (!c || c.zone !== "graveyard") continue;
          c.castPermission = { free: true, turn: g.turn.number, ignoreTiming: true, reason: sourceName, ...(effect.exileInstead ? { exileInstead: true } : {}), caster: caster.id };
          if (g.pendingCast && g.pendingCast.playerId === caster.id) g.pendingCast.queue = [...(g.pendingCast.queue ?? []), c.instanceId];
          else g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: c.instanceId, playerId: caster.id, declined: "stay" };
          log(g, null, `${caster.name} peut lancer ${cardName(g, c)} depuis le cimetière sans payer son coût de mana (${sourceName}).`);
        }
        break;
      }
      // 608.2g : lancé pendant la résolution, sans tenir compte du moment ; refuser le laisse au cimetière.
      let c = legal[effect.target] ? card(effect.target) : undefined;
      if (!c || c.zone !== "graveyard") break;
      c = editCardOf(g, c);
      c.castPermission = { free: !effect.pay, ...(effect.anyType ? { anyType: true } : {}), turn: g.turn.number, ignoreTiming: true, reason: sourceName, ...(effect.exileInstead && (!effect.exilSiSort || /\b(?:Instant|Sorcery)\b/.test(currentTypeLine(g, c))) ? { exileInstead: true } : {}), caster: caster.id };
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: c.instanceId, playerId: caster.id, declined: "stay" };
      log(g, null, `${caster.name} peut lancer ${cardName(g, c)} depuis le cimetière${effect.pay ? "" : " sans payer son coût de mana"} (${sourceName}).`);
      break;
    }
    case "guessHandCard": {
      // The Seventh Doctor : la carte est mise à part face cachée ; le joueur défenseur parie ; elle n'est révélée que si elle est lancée.
      const hand = caster.zones.hand.filter((id) => g.cards[id]);
      const fallback = () => applySpellEffects(g, source, effect.ifNotCast, targets, legal);
      if (hand.length === 0) {
        log(g, null, `${caster.name} n'a aucune carte en main (${sourceName}).`);
        fallback();
        break;
      }
      const chosenId = askReplacementChoice(caster.id, `${sourceName} : choisis une carte de ta main (mise à part face cachée)`, hand.map((id) => ({ id, label: cardName(g, g.cards[id]!) })), hand[0]!, true);
      const n = Object.values(g.cards).filter((x) => x.zone === "battlefield" && matchesPermanent(g, x, effect.count, caster.id)).length;
      const defender = g.players[defendingPlayerOf(g, self ?? source, caster.id) ?? ""] ?? opponentsOf(g, caster.id)[0];
      if (!defender) {
        fallback();
        break;
      }
      const bet = askReplacementChoice(defender.id, `${sourceName} : la valeur de mana de la carte choisie par ${caster.name} est-elle supérieure à ${n} (ses artefacts) ?`, [{ id: "plus", label: `Supérieure à ${n}` }, { id: "moins", label: `Pas supérieure à ${n}` }], "plus");
      const c = editCard(g, chosenId);
      const data = g.cardData[c.cardId];
      // X vaut 0 dans la valeur de mana d'une carte hors de la pile (202.3e).
      const greater = (data?.manaValue ?? 0) > n;
      log(g, null, `${defender.name} parie que la valeur de mana de la carte choisie ${bet === "plus" ? "est" : "n'est pas"} supérieure à ${n}.`);
      const wrong = (bet === "plus") !== greater;
      const typeLine = data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "";
      if (!wrong || /\bLand\b/.test(typeLine)) {
        fallback();
        break;
      }
      c.castPermission = { free: true, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, fromHand: true, reason: sourceName, caster: caster.id };
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: c.instanceId, playerId: caster.id, declined: "stay", onDecline: { sourceId: ability?.sourceId ?? source.instanceId, effects: effect.ifNotCast } };
      log(g, null, `${caster.name} peut lancer la carte choisie sans payer son coût de mana (${sourceName}).`);
      break;
    }
    case "castEventCardFree": {
      // Capacité retardée : la carte exilée est lancée pendant la résolution (608.2g) ; refuser la laisse en exil.
      let c = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (!c || c.zone !== "exile" || c.ability || /\bLand\b/.test(c.faceDown ? "" : (g.cardData[c.cardId]?.faces?.[0]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? ""))) break;
      c = editCardOf(g, c);
      c.castPermission = { free: true, turn: g.turn.number, ignoreTiming: true, reason: sourceName, ...(effect.exileInstead ? { exileInstead: true } : {}), caster: caster.id };
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: c.instanceId, playerId: caster.id, declined: "stay" };
      log(g, null, `${caster.name} peut lancer ${cardName(g, c)} sans payer son coût de mana (${sourceName}).`);
      break;
    }
    case "permissionExil": {
      donnerPermission(c, effect);
      break;
    }
    case "castCopies": {
      lancerCopies(c, effect);
      break;
    }
    case "castFree": {
      lancerGratuit(c, effect);
      break;
    }
    case "castThatExiledFree": {
      // 608.2g : proposée pendant la résolution ; refusée, la carte reste en exil. Plusieurs cartes (un choix par adversaire) : une à la fois.
      const c = (state.revealHits ?? state.exiledThisWay).map((id) => g.cards[id]).find((x) => x?.zone === "exile" && (!effect.villain || !eventPlayer || x.ownerId === eventPlayer.id));
      const data = c ? g.cardData[c.cardId] : undefined;
      if (!c || !data || /\bLand\b/.test(data.faces?.[0]?.typeLine ?? data.typeLine)) {
        // Chandra, Torch of Defiance : un terrain (ou rien) ne peut pas être lancé : « If you don't, … » s'applique tout de suite.
        if (effect.ifNotCast) applySpellEffects(g, source, effect.ifNotCast, targets, legal);
        break;
      }
      if (effect.paying) {
        // 608.2g : lancée pendant la résolution, sans tenir compte du moment, en payant ses coûts ; refusée, elle reste en exil.
        c.castPermission = { free: false, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, reason: sourceName, caster: caster.id };
        g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: c.instanceId, playerId: caster.id, declined: "stay", ...(effect.ifNotCast ? { onDecline: { sourceId: ability?.sourceId ?? source.instanceId, effects: effect.ifNotCast } } : {}) };
        log(g, null, `${caster.name} peut lancer ${cardName(g, c)} maintenant en payant ses coûts (${sourceName}).`);
        break;
      }
      c.castPermission = { free: !effect.energyForMv && !effect.lifeForMv, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, reason: sourceName, caster: caster.id, ...(effect.energyForMv ? { energyForMv: true } : {}), ...(effect.lifeForMv ? { lifeForMv: true } : {}) };
      if (g.pendingCast && g.pendingCast.playerId === caster.id) g.pendingCast.queue = [...(g.pendingCast.queue ?? []), c.instanceId];
      else g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: c.instanceId, playerId: caster.id, declined: "stay" };
      log(g, null, effect.lifeForMv ? `${caster.name} peut lancer ${cardName(g, c)} en payant ${data.manaValue} PV au lieu de son coût de mana (${sourceName}).` : effect.energyForMv ? `${caster.name} peut lancer ${cardName(g, c)} en payant ${data.manaValue} {E} au lieu de son coût de mana (${sourceName}).` : `${caster.name} peut lancer ${cardName(g, c)} sans payer son coût de mana (${sourceName}).`);
      break;
    }
    case "attaquesCroisees": {
      const [a, b] = effect.players.map((i) => (legal[i] ? player(i) : undefined));
      for (const [qui, vise] of [[a, b], [b, a]] as const) {
        if (!qui || !vise || qui.hasConceded || vise.hasConceded) continue;
        (g.obligationsAttaque ??= []).push({ controllerId: qui.id, defender: vise.id, jusqua: caster.id });
        log(g, null, `Jusqu'au prochain tour de ${caster.name}, chaque créature de ${qui.name} attaque ${vise.name} à chaque combat si elle le peut (${sourceName}).`);
      }
      break;
    }
    case "forceAttackPlayer": {
      const creature = card(effect.creature);
      const foe = effect.player === "event" ? eventPlayer : player(effect.player);
      if (!creature || creature.zone !== "battlefield" || !foe || foe.hasConceded) break;
      if (effect.duration) {
        grantKeywords(g, creature, [`${ATTACKS_THAT_PLAYER}${foe.id}`]);
        log(g, null, `${cardName(g, creature)} attaque ${foe.name} à chaque combat si elle le peut, jusqu'à la fin du tour.`);
        break;
      }
      g.forcedPlayerAttacks = [...(g.forcedPlayerAttacks ?? []).filter((f) => f.turn === g.turn.number || (f.eachCombat && g.cards[f.creatureId]?.zone === "battlefield")), { creatureId: creature.instanceId, defender: foe.id, turn: g.turn.number }];
      log(g, null, `${cardName(g, creature)} attaque ${foe.name} ce tour si elle le peut.`);
      break;
    }
    case "forceAttackSelf": {
      const creature = effect.creature ? card(effect.target) : undefined;
      if (effect.creature && (!creature || creature.zone !== "battlefield")) break;
      const p = creature ? g.players[creature.controllerId] : player(effect.target);
      const me = ability ? g.cards[ability.sourceId] : undefined;
      if (!p || p.hasConceded || !me || me.zone !== "battlefield") break;
      g.forcedAttacks = [...(g.forcedAttacks ?? []), { playerId: p.id, permanentId: me.instanceId, created: g.turn.number, ...(creature ? { creatureId: creature.instanceId } : {}) }];
      if (creature) {
        log(g, null, `Pendant le prochain tour de ${p.name}, ${cardName(g, creature)} attaque ${cardName(g, me)} si elle le peut.`);
        break;
      }
      log(g, null, `Pendant le prochain tour de ${p.name}, ses créatures attaquent ${cardName(g, me)} si elles le peuvent.`);
      break;
    }
    case "extraLoyaltyEach": {
      const walkers = caster.zones.battlefield.map((id) => g.cards[id]!).filter((c) => /\bPlaneswalker\b/.test(currentTypeLine(g, c)));
      for (const w of walkers) editCardOf(g, w).extraLoyalty = { turn: g.turn.number, count: (w.extraLoyalty?.turn === g.turn.number ? w.extraLoyalty.count : 0) + 1 };
      log(g, null, `Chaque planeswalker de ${caster.name} peut activer une capacité de loyauté de plus ce tour (${sourceName}).`);
      break;
    }
    case "shuffleTargetsExileUntil": {
      // Guff Rewrites History : chaque permanent visé retourne dans la bibliothèque de son propriétaire, qui la mélange ; chaque ancien contrôleur
      // exile ensuite jusqu'à une carte non-terrain, met le reste dessous au hasard, puis peut la lancer gratuitement (608.2g, ordre APNAP).
      const hit = targets.map((t, i) => (depuis(targets, i, effect.target) && legal[i] && t.kind === "card" ? g.cards[t.id] : undefined)).filter((c): c is CardInstance => !!c && c.zone === "battlefield");
      const controllers = new Set(hit.map((c) => c.controllerId));
      const owners = new Set<string>();
      for (const c of hit) {
        log(g, null, `${cardName(g, c)} retourne dans la bibliothèque de ${g.players[c.ownerId]!.name}.`);
        moveCardTo(g, c.instanceId, "library", "top");
        owners.add(c.ownerId);
      }
      for (const id of owners) {
        shuffleLibrary(g, g.players[id]!);
        log(g, null, `${g.players[id]!.name} mélange sa bibliothèque.`);
      }
      const found: CardInstance[] = [];
      for (const { player: p } of sacrificeOrder(g, "all", caster, undefined)) {
        if (!controllers.has(p.id)) continue;
        const exiled: CardInstance[] = [];
        let hitCard: CardInstance | undefined;
        while (p.zones.library.length > 0) {
          const ex = moveCardTo(g, p.zones.library[0]!, "exile", "top");
          addRevealed(g, ex, g.turnOrder);
          exiled.push(ex);
          if (!/\bLand\b/.test(faceTypeLine(g, ex, 0))) {
            hitCard = ex;
            break;
          }
        }
        const rest = exiled.filter((c) => c !== hitCard).map((c) => c.instanceId);
        g.rngState = shuffleInPlace(rest, g.rngState);
        for (const id of rest) moveCardTo(g, id, "library", "bottom");
        log(g, null, `${p.name} exile ${plural(exiled.length, "carte")} du dessus de sa bibliothèque${hitCard ? ` jusqu'à ${cardName(g, hitCard)}` : ""} et met le reste dessous au hasard.`);
        if (hitCard) {
          hitCard.castPermission = { free: true, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, reason: sourceName, caster: p.id };
          found.push(hitCard);
        }
      }
      if (!effect.castFree || found.length === 0) break;
      const [first, ...queue] = found;
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: first!.instanceId, playerId: first!.castPermission!.caster!, declined: "stay", ...(queue.length > 0 ? { queue: queue.map((c) => c.instanceId) } : {}) };
      log(g, null, `Chaque joueur peut lancer la carte non-terrain qu'il a exilée sans payer son coût de mana (${sourceName}).`);
      break;
    }
    case "searchEachBasic": {
      const index = effects.indexOf(effect);
      for (const { player: p, seat } of sacrificeOrder(g, "all", caster, undefined)) {
        const id = (source.choices?.[eachSearchKey(index, seat)] ?? [])[0];
        emit(g, { type: "searched", playerId: p.id });
        const c = id ? g.cards[id] : undefined;
        if (c && c.zone === "library" && c.ownerId === p.id) {
          const put = moveCardTo(g, c.instanceId, "battlefield", "top", { controllerId: p.id, ...(effect.tapped ? { tapped: true } : {}) });
          log(g, null, `${p.name} met ${cardName(g, put)} sur le champ de bataille${effect.tapped ? " engagé" : ""} (${sourceName}).`);
        }
        shuffleLibrary(g, p);
        log(g, null, `${p.name} mélange sa bibliothèque.`);
      }
      break;
    }
    case "searchEachExile": {
      // Jace, Architect of Thought : chaque carte trouvée est exilée, chaque bibliothèque mélangée, puis les cartes peuvent être lancées gratuitement (608.2g).
      const index = effects.indexOf(effect);
      const found: CardInstance[] = [];
      for (const { player: p, seat } of sacrificeOrder(g, "all", caster, undefined)) {
        const id = (source.choices?.[eachSearchKey(index, seat)] ?? [])[0];
        emit(g, { type: "searched", playerId: p.id });
        const c = id ? g.cards[id] : undefined;
        if (c && c.zone === "library" && c.ownerId === p.id) {
          const ex = moveCardTo(g, c.instanceId, "exile", "top");
          addRevealed(g, ex, g.turnOrder);
          found.push(ex);
          log(g, null, `${caster.name} exile ${cardName(g, ex)} de la bibliothèque de ${p.name} (${sourceName}).`);
        }
        shuffleLibrary(g, p);
        log(g, null, `${p.name} mélange sa bibliothèque.`);
      }
      if (!effect.castFree) break;
      const castable = found.filter((c) => !/\bLand\b/.test(faceTypeLine(g, c, 0)));
      for (const c of castable) c.castPermission = { free: true, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, reason: sourceName, caster: caster.id };
      if (castable.length > 0) {
        const [first, ...rest] = castable;
        g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: first!.instanceId, playerId: caster.id, declined: "stay", ...(rest.length > 0 ? { queue: rest.map((c) => c.instanceId) } : {}) };
        log(g, null, `${caster.name} peut lancer ${castable.map((c) => cardName(g, c)).join(", ")} sans payer leur coût de mana (${sourceName}).`);
      }
      break;
    }
    case "castExiledFree": {
      // 608.2g : la carte exilée se lance pendant la résolution (offre de lancer, sans payer son coût) ; refusée, elle va dans la main.
      if (!source.bargained) break;
      const c = state.exiledThisWay.map((id) => g.cards[id]).find((x) => x?.zone === "exile");
      const data = c ? g.cardData[c.cardId] : undefined;
      if (!c || !data || data.manaValue > effect.maxMv || /\bLand\b/.test(data.faces?.[0]?.typeLine ?? data.typeLine)) break;
      c.castPermission = { free: true, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, reason: sourceName, caster: caster.id };
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: c.instanceId, playerId: caster.id, declined: "hand" };
      log(g, null, `${caster.name} peut lancer ${cardName(g, c)} sans payer son coût de mana (${sourceName}) ; sinon elle ira dans sa main.`);
      break;
    }
    case "suspendTick": {
      // Disparition (702.63a) : le même texte, sur un permanent : un marqueur de temps en moins.
      if (self?.zone === "battlefield") {
        const had = self.counters["time"] ?? 0;
        if (had <= 0) break;
        removeCounters(g, self, "time", 1);
        log(g, null, `${cardName(g, self)} perd un marqueur de temps (${had - 1} restant${had - 1 > 1 ? "s" : ""}).`);
        break;
      }
      // Condition « si elle est suspendue » vérifiée à la résolution (603.4).
      if (!self || !isSuspended(g, self)) break;
      const left = (self.counters["time"] ?? 0) - 1;
      removeCounters(g, self, "time", 1);
      log(g, null, `${cardName(g, self)} perd un marqueur de temps (${left} restant${left > 1 ? "s" : ""}).`);
      break;
    }
    case "suspendCast": {
      if (!self || self.zone !== "exile") break;
      delete self.suspended;
      // Elle se lance gratuitement tout de suite (avant la fin de l'étape) ou jamais : elle reste alors en exil.
      self.castPermission = { free: true, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, suspend: true, reason: "suspension" };
      // 702.62a : pendant la résolution de la capacité ; sinon elle reste exilée.
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: self.instanceId, playerId: self.ownerId, declined: "stay" };
      log(g, null, `${g.players[self.ownerId]!.name} peut lancer ${cardName(g, self)} sans payer son coût (suspension) ; sinon elle reste exilée.`);
      break;
    }
    case "miracleCast": {
      if (!self || self.zone !== "hand") break;
      const cost = self.miracleCout?.turn === g.turn.number ? self.miracleCout.mana : miracleCostFor(g, self);
      if (!cost) break;
      // 702.94a : lancée pendant la résolution, en ignorant le moment ; sinon elle reste en main.
      self.castPermission = { free: false, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, fromHand: true, altCost: cost, reason: "miracle" };
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: self.instanceId, playerId: self.ownerId, declined: "stay" };
      log(g, null, `${g.players[self.ownerId]!.name} peut lancer ${cardName(g, self)} pour son coût de miracle ${cost}.`);
      break;
    }
    case "madnessCast": {
      if (!self || self.zone !== "exile") break;
      const folie = madnessCostFor(g, self);
      if (!folie) break;
      const cost = folie.mana;
      // 702.35a : lancée pendant la résolution de la capacité, en ignorant le moment ; sinon elle va au cimetière.
      self.castPermission = { free: false, turn: g.turn.number, step: g.turn.step, ignoreTiming: true, altCost: cost, ...(folie.life ? { lifeCost: folie.life } : {}), reason: "folie" };
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: self.instanceId, playerId: self.ownerId, declined: "graveyard" };
      log(g, null, `${g.players[self.ownerId]!.name} peut lancer ${cardName(g, self)} pour son coût de folie ${cost}${folie.life ? ` et ${folie.life} PV` : ""} ; sinon elle va au cimetière.`);
      break;
    }
    default:
      return false;
  }
  return true;
}

/** 608.2g : la pile jusqu'à l'objet qui se résout (toute la pile s'il n'y est pas) ; ce qui est au-dessus est arrivé pendant sa résolution. */
export function resolvingStack(g: GameState, source: CardInstance): CardInstanceId[] {
  const at = g.stack.indexOf(source.instanceId);
  return at < 0 ? [...g.stack] : g.stack.slice(0, at + 1);
}
