import { ecrireLeDonneur } from "./donneur.js";
import { lancerLeDePlanaire } from "./de-planaire.js";
import { resoudreTypes } from "./effects-match.js";
import { flipCoin } from "./pile-ou-face.js";
import { verserMana } from "./mana-verse.js";
import { editCardOf, editCard, liveCard } from "./etat-copie.js";
import { nextRandom, shuffleInPlace } from "./rng.js";
import { lifeSharers, turnDriverId } from "./modes.js";
import { formatMana } from "./mana.js";
import { isLegalTarget, targetSetError, specAt, cibleAuRang, rangCible, rangerCibles, rangsValides, matchesPermanent, spellEffectsOf, modesTargeted, permanentLabel } from "./effects.js";
import { stackTrigger } from "./triggers.js";
import { mayStayTapped, isCreatureSubtype, opponentSacrificeBlocked } from "./statics.js";
import { TURN_STEPS, isTurnStep, stepIndex } from "./turn.js";
import { type AutoPassMode, type CardInstance, type CardInstanceId } from "./types.js";
import { askReplacementChoice } from "./replacement.js";

const AUTO_PASS_MODES: readonly AutoPassMode[] = ["response", "turn", "endStep"];
import { ActionError, type Handler } from "./reducer-types.js";
import { cardName, drawCards, log, names, plural, zoneTo } from "./reducer-divers.js";
import { canSee, discardCard, getCard, getPlayer, moveCardTo, getCardToEdit } from "./reducer-zones.js";
import { addRevealed, announceReveal, assertHandSizeRespected, assertMulligansDone, assertStackEmpty, emit, nextActivePlayer, priorityUnits, samePriorityUnit, shuffleLibrary } from "./reducer-instances.js";
import { erreurCibleParJoueur, payLife, requiredTargets, sacrificePermanent, unlessManaCost, unlessX } from "./reducer-permanents.js";
import { RESPONSE_STEPS, assertNoResponseWindow, assertSorceryTiming, assertTurnDriver, unitWantsToRespond } from "./reducer-mana.js";
import { advanceTurn, followingStep } from "./reducer-tour.js";
import { PROLIFERATE_PLAYER, abilityEffects, assignAbilityTargets, chooseCopyTargets, emitTargeted, emplacementsCibles, exchangePairLegal, kickedTargetSpecs, legalModes, modesVisentJoueursDifferents, assezDeModes, nombreFixeSurLaPile, resolveAbility, targetName } from "./reducer-cibles.js";
import { activateAbility } from "./reducer-activation.js";
import { choisirFletrie, choisirMaitriseEau, choisirPreuves, exilerPreuves, fletrir, peutMaitriserEau, peutRassemblerPreuves } from "./reducer-mots-cles-cout.js";
import { payMana, resolveTop } from "./reducer-pile.js";
import { coutZeroPermis } from "./statics-couts-donnes.js";
import type { Unless } from "./effects-types-condition.js";
import { applySpellEffects, payXMax, noteScry, noteSurveil } from "./reducer-effets.js";
import { checkModes, controlsCommander, modesAlreadyChosen, promoteCastQueue, suiteDesCopies } from "./reducer-sorts.js";
import { leaveGame } from "./reducer-joueurs.js";

export const actions_divers: { [T in "revealCards" | "nextStep" | "passTurn" | "chooseNameType" | "stayTapped" | "setPriorityStops" | "setAutoPass" | "chooseTargets" | "activateAbility" | "decideOptional" | "chooseCards" | "declineCast" | "commanderZone" | "orderTriggers" | "chooseReplacement" | "chooseMana" | "keepLegend" | "chooseModes" | "scry" | "passPriority" | "rollPlanarDie" | "rollDie" | "concede"]: Handler<T> } = {


  revealCards(g, actor, { cardIds, to }) {
    const targets = to === "all" ? g.turnOrder : to;
    for (const id of targets) getPlayer(g, id);
    const names: string[] = [];
    for (const id of cardIds) {
      const card = getCard(g, id);
      if (!canSee(g, card, actor.id)) throw new ActionError("Tu ne peux révéler qu'une carte que tu vois.");
      addRevealed(g, card, targets);
      names.push(cardName(g, card));
    }
    const audience = to === "all" ? "à tous" : `à ${targets.map((id) => g.players[id]!.name).join(", ")}`;
    // Le journal est public : on ne nomme les cartes que si elles sont révélées à tous.
    const what = to === "all" ? names.join(", ") : plural(names.length, "carte");
    log(g, actor.id, `${actor.name} révèle ${what} ${audience}.`);
    announceReveal(g, actor.id, cardIds, targets);
  },

  nextStep(g, actor, { to }) {
    assertTurnDriver(g, actor);
    assertStackEmpty(g);
    assertMulligansDone(g);
    assertNoResponseWindow(g);
    assertHandSizeRespected(g);
    if (to === undefined && g.turn.step === "cleanup") return advanceTurn(g, actor, { type: "passTurn" });
    if (to !== undefined && !isTurnStep(to)) throw new ActionError("Étape inconnue.");
    // La suite peut être une étape plus « tôt » dans la liste (phases supplémentaires, 500.8) ou la même (seconde étape des blessures, 510.4).
    const following = followingStep(g);
    const target = to ?? (stepIndex(following) <= stepIndex(g.turn.step) ? following : TURN_STEPS[stepIndex(g.turn.step) + 1]!);
    if (stepIndex(target) <= stepIndex(g.turn.step) && target !== following) {
      throw new ActionError("On ne revient pas en arrière dans le tour.");
    }
    advanceTurn(g, actor, { type: "nextStep", to: target });
  },

  passTurn(g, actor) {
    assertTurnDriver(g, actor);
    assertStackEmpty(g);
    assertMulligansDone(g);
    assertNoResponseWindow(g);
    assertHandSizeRespected(g);
    if (nextActivePlayer(g, g.turn.activePlayerId) === null) throw new ActionError("Plus aucun joueur en lice.");
    advanceTurn(g, actor, { type: "passTurn" });
  },

  chooseNameType(g, actor, { cardId, name, creatureType }) {
    const pending = g.nameTypeChoice;
    if (!pending || pending.cardId !== cardId) throw new ActionError("Aucun choix de nom n'est en attente pour cette carte.");
    if (pending.playerId !== actor.id) throw new ActionError("Seul le contrôleur de l'Équipement choisit.");
    const n = (name ?? "").trim();
    const t = (creatureType ?? "").trim();
    if (!n) throw new ActionError("Choisis un nom de carte de créature.");
    if (!/^[A-Z][A-Za-z'-]*(?: [A-Z][A-Za-z'-]*)?$/.test(t) || !isCreatureSubtype(t)) throw new ActionError("Choisis un type de créature (un mot, en anglais : Human, Elf…).");
    const card = getCardToEdit(g, cardId);
    card.chosenNameType = { name: n, type: t };
    delete g.nameTypeChoice;
    log(g, actor.id, `${actor.name} choisit le nom « ${n} » et le type de créature ${t} pour ${cardName(g, card)}.`);
  },

  stayTapped(g, actor, { cardId, keep }) {
    const card = getCardToEdit(g, cardId);
    if (card.zone !== "battlefield" || card.controllerId !== actor.id) throw new ActionError("Seul le contrôleur du permanent choisit de le dégager ou non.");
    if (!mayStayTapped(g, card)) throw new ActionError(`${cardName(g, card)} n'a pas « You may choose not to untap ».`);
    if (keep) card.stayTapped = true;
    else delete card.stayTapped;
    log(g, actor.id, keep ? `${actor.name} ne dégagera pas ${cardName(g, card)} à son étape de dégagement.` : `${actor.name} dégagera ${cardName(g, card)} à son étape de dégagement.`);
  },

  setPriorityStops(_g, actor, { stops }) {
    if (!Array.isArray(stops) || !stops.every((s) => RESPONSE_STEPS.has(s))) {
      throw new ActionError("On ne peut s'arrêter qu'aux étapes clés.");
    }
    actor.priorityStops = TURN_STEPS.filter((s) => stops.includes(s));
  },

  // Réglage privé : rien au journal (les passages faits ensuite pour le joueur y figurent comme les siens).
  setAutoPass(g, actor, { mode }) {
    if (mode === null) {
      delete actor.autoPass;
      return;
    }
    if (!AUTO_PASS_MODES.includes(mode)) throw new ActionError("Passage automatique inconnu.");
    const holding = !!g.priority && samePriorityUnit(g, g.priority.playerId, actor.id);
    actor.autoPass = { mode, turn: g.turn.number, known: [...g.stack], ...(holding ? { passNow: true as const } : {}) };
  },

  chooseTargets(g, actor, { cardId, targets }) {
    targets = rangerCibles(targets);
    const card = getCardToEdit(g, cardId);
    if (card.newTargets) return chooseCopyTargets(g, actor, card, targets);
    let ability = card.ability;
    if (!ability || card.zone !== "stack" || !ability.needsTargets) throw new ActionError("Cette capacité n'attend pas de cibles.");
    // Bladegriff Prototype : le joueur de l'événement choisit les cibles (« of that player's choice »).
    if ((ability.targetChooser ?? card.controllerId) !== actor.id) throw new ActionError(ability.targetChooser ? "Seul le joueur blessé choisit les cibles de cette capacité." : "Seul le contrôleur de la capacité choisit ses cibles.");
    const raw = abilityEffects(g, card);
    const effects = raw && raw.targets.some(nombreFixeSurLaPile) ? { ...raw, targets: kickedTargetSpecs(g, ability.sourceId, raw.targets, ability.eventAmount ?? 0, card) } : raw;
    const maxTargets = effects ? emplacementsCibles(g, effects.targets, actor.id).length : 0;
    if (!effects || !(rangsValides(effects.targets, maxTargets, targets) ?? (targets.length <= maxTargets && targets.length >= requiredTargets(effects.targets)))) throw new ActionError("Nombre de cibles invalide.");
    // « Pour chaque adversaire » : une cible au plus par adversaire.
    const parJoueur = erreurCibleParJoueur(g, effects.targets, targets, actor.id, card.instanceId);
    if (parJoueur) throw new ActionError(parJoueur);
    targets.forEach((t, i) => {
      const spec = specAt(effects.targets, rangCible(targets, i))!;
      if (!isLegalTarget(g, spec, t, card.controllerId, card.instanceId)) throw new ActionError(`Cible invalide : il faut un(e) ${spec.label}.`);
    });
    const dup = targetSetError(g, effects.targets, targets, card.xValue ?? 0);
    if (dup) throw new ActionError(dup);
    if (!exchangePairLegal(g, effects, (i) => [cibleAuRang(targets, i)].filter((t) => t !== undefined))) throw new ActionError("Ces deux cibles ne respectent pas la condition de l'échange.");
    card.targets = targets.map((t) => ({ ...t }));
    delete ability.needsTargets;
    delete ability.nombresDeCibles;
    emitTargeted(g, card);
    if (ability.announceOnTargets) {
      delete ability.announceOnTargets;
      const aimed = targets.length > 0 ? ` (cible : ${targets.map((t) => targetName(g, t)).join(", ")})` : " (aucune cible)";
      log(g, actor.id, `Capacité de ${ability.sourceName} : « ${ecrireLeDonneur(ability.text)} »${aimed}.`, targets.length > 0 ? { sourceId: ability.sourceId, targets: targets.map((t) => ({ ...t })) } : undefined);
      return;
    }
    log(g, actor.id, targets.length > 0 ? `${actor.name} vise ${targets.map((t) => targetName(g, t)).join(", ")} avec la capacité de ${ability.sourceName}.` : `${actor.name} ne choisit aucune cible pour la capacité de ${ability.sourceName}.`);
  },

  activateAbility(g, actor, { cardId, index, targets, sacrifice, sacrifices, color, exile, crew, discard, tap, payWith, x, counters, reveal, blight }) {
    activateAbility(g, actor, cardId, index, targets ?? [], sacrifice, color, exile, crew, sacrifices, discard, tap, payWith, x, counters ?? [], reveal ?? [], blight);
  },

  decideOptional(g, actor, { cardId, accept, choice, x, faceDown }) {
    const card = getCardToEdit(g, cardId);
    let ability = card.ability;
    if (!ability?.awaitingDecision || card.zone !== "stack") throw new ActionError("Cette capacité n'attend pas de réponse.");
    const decider = ability.decider ?? card.controllerId;
    if (decider !== actor.id) throw new ActionError(`C'est à ${g.players[decider]!.name} de décider.`);
    const trigger = stackTrigger(g.cardData[card.cardId], ability);
    // « … unless that player pays {1} » : payer empêche l'effet.
    if (ability.decider !== undefined || (trigger?.unless && ability.unlessPaid === undefined)) {
      const du = trigger!.unless!;
      // Thick-Skinned Goblin : « you may pay {0} rather than pay the echo cost for permanents you control » (118.9).
      const sansEcho = accept && !!du.echo && coutZeroPermis(g, actor.id, "echo") && askReplacementChoice(actor.id, `${ability.sourceName} : payer {0} au lieu du coût d'écho ?`, [{ id: "free", label: "Payer {0}" }, { id: "pay", label: "Payer le coût normal" }], "free") === "free";
      const u: Unless = sansEcho ? { payer: du.payer, echo: true } : du;
      const age = u.perAge ? Math.max(1, g.cards[ability.sourceId]?.counters["age"] ?? 1) : 1;
      if (accept) {
        if (u.discard && u.discardRandom) {
          if (actor.zones.hand.length === 0) throw new ActionError("Ta main est vide : tu ne peux pas défausser.");
          const hand = [...actor.zones.hand];
          g.rngState = shuffleInPlace(hand, g.rngState);
          const picked = getCard(g, hand[0]!);
          const name = cardName(g, picked);
          discardCard(g, picked.instanceId, { cost: true });
          log(g, actor.id, `${actor.name} défausse ${name} (au hasard).`);
          emit(g, { type: "action", action: "hasard", playerId: actor.id });
        } else if (u.discard && u.orLife && !choice) {
          // Fear My Authority : sans carte choisie, le payeur paie les PV à la place.
          if (actor.life < u.orLife) throw new ActionError("Tu n'as pas assez de points de vie.");
          payLife(g, actor, u.orLife);
          log(g, actor.id, `${actor.name} paie ${u.orLife} PV.`);
        } else if (u.discard) {
          const chosen = choice ? g.cards[choice] : undefined;
          if (!chosen || chosen.zone !== "hand" || chosen.ownerId !== actor.id) throw new ActionError("Choisis une carte de ta main à défausser.");
          if (u.discardType && !new RegExp(`\\b${u.discardType}\\b`, "i").test(g.cardData[chosen.cardId]?.faces?.[0]?.typeLine ?? g.cardData[chosen.cardId]?.typeLine ?? "")) throw new ActionError(`Il faut défausser une carte de type ${u.discardType}.`);
          if (u.discardTypes && !u.discardTypes.some((t) => new RegExp(`\\b${t}\\b`, "i").test(g.cardData[chosen.cardId]?.faces?.[0]?.typeLine ?? g.cardData[chosen.cardId]?.typeLine ?? ""))) throw new ActionError("Cette carte n'a pas un des types demandés.");
          const name = cardName(g, chosen);
          discardCard(g, chosen.instanceId, { cost: true });
          log(g, actor.id, `${actor.name} défausse ${name}.`);
        }
        // Des lancers séparés, un par marqueur d'âge.
        if (u.pieces) for (let i = 0; i < u.pieces * age; i++) flipCoin(g, actor.id, { label: `pour ${ability.sourceName}` });
        // Coûts de permanent, de cimetière ou de marqueur : vérifiés avant tout paiement, puis payés.
        const src = (g.cards[ability.sourceId] && editCard(g, ability.sourceId));
        // Tajuru Preserver : « unless you sacrifice » d'un adversaire (Ward—Sacrifice a creature) : ce paiement ne peut pas être choisi.
        if (u.permanent && (u.permanent.action === "sacrifice" || (u.permanent.count ?? 1) > 1) && opponentSacrificeBlocked(g, actor.id, card.controllerId)) {
          throw new ActionError("Les sorts et capacités des adversaires ne peuvent pas te faire sacrifier de permanent : tu ne peux pas payer ainsi, refuse.");
        }
        if (u.permanent && (u.permanent.count ?? 1) > 1) {
          // Ward—Sacrifice two permanents : un permanent après l'autre, choisis par le payeur (une question par permanent).
          const n = u.permanent.count!;
          const pool = actor.zones.battlefield.map((id) => g.cards[id]!).filter((c) => matchesPermanent(g, c, u.permanent!.filter, actor.id) && !(u.permanent!.another && c.instanceId === ability.sourceId));
          if (pool.length < n) throw new ActionError(`Il faut ${n} permanents à sacrifier.`);
          const picked: CardInstance[] = [];
          for (let k = 0; k < n; k++) {
            const left = pool.filter((c) => !picked.includes(c));
            const id = askReplacementChoice(actor.id, `${ability.sourceName} : permanent à sacrifier (${k + 1} sur ${n})`, left.map((c) => ({ id: c.instanceId, label: cardName(g, c) })), left[0]!.instanceId);
            picked.push(left.find((c) => c.instanceId === id) ?? left[0]!);
          }
          for (const c of picked) {
            const name = cardName(g, c);
            sacrificePermanent(g, c);
            log(g, actor.id, `${actor.name} sacrifie ${name}.`);
          }
        } else if (u.permanent) {
          const chosen = choice ? g.cards[choice] : undefined;
          if (!chosen || chosen.controllerId !== actor.id || !matchesPermanent(g, chosen, u.permanent.filter, actor.id) || (u.permanent.another && chosen.instanceId === ability.sourceId)) {
            throw new ActionError(`Choisis un(e) ${permanentLabel(u.permanent.filter)} que tu contrôles.`);
          }
          const name = cardName(g, chosen);
          if (u.permanent.action === "sacrifice") {
            sacrificePermanent(g, chosen);
            log(g, actor.id, `${actor.name} sacrifie ${name}.`);
          } else if (u.permanent.action === "exile") {
            // Champion (702.72a) : la carte exilée est liée à la source, qui la rendra en quittant le champ de bataille.
            const moved = moveCardTo(g, chosen.instanceId, "exile", "top");
            if (moved.zone === "exile") editCardOf(g, moved).exiledWith = ability.sourceId;
            log(g, actor.id, `${actor.name} exile ${name}.`);
          } else {
            moveCardTo(g, chosen.instanceId, "hand", "top");
            log(g, actor.id, `${actor.name} remet ${name} dans sa main.`);
          }
        }
        if (u.exileGraveyard) {
          const gy = actor.zones.graveyard.map((id) => g.cards[id]!).filter((c) => !u.exileGraveyard!.type || new RegExp(`\\b${u.exileGraveyard!.type}\\b`, "i").test(g.cardData[c.cardId]?.faces?.[0]?.typeLine ?? g.cardData[c.cardId]?.typeLine ?? ""));
          const chosen = u.exileGraveyard.top ? gy.at(-1) : choice ? g.cards[choice] : undefined;
          if (!chosen || chosen.zone !== "graveyard" || chosen.ownerId !== actor.id) throw new ActionError(u.exileGraveyard.top ? `Tu n'as aucune carte ${u.exileGraveyard.type ?? ""} dans ton cimetière.` : "Choisis une carte de ton cimetière à exiler.");
          const name = cardName(g, chosen);
          moveCardTo(g, chosen.instanceId, "exile", "top");
          log(g, actor.id, `${actor.name} exile ${name} de son cimetière.`);
        }
        if (u.removeCounter) {
          if (!src || src.zone !== "battlefield" || (src.counters[u.removeCounter] ?? 0) <= 0) throw new ActionError(`Il n'y a aucun marqueur ${u.removeCounter} à retirer.`);
          src.counters[u.removeCounter] = src.counters[u.removeCounter]! - 1;
          log(g, actor.id, `${actor.name} retire un marqueur ${u.removeCounter} de ${cardName(g, src)}.`);
        }
        if (sansEcho) log(g, actor.id, `${actor.name} paie {0} à la place du coût d'écho.`);
        if (u.life) {
          if (actor.life < u.life * age) throw new ActionError("Tu n'as pas assez de points de vie.");
          payLife(g, actor, u.life * age);
        }
        if (u.mana) {
          const x = u.xPower ? unlessX(g, ability.sourceId) : u.xHand ? actor.zones.hand.length : 0;
          // Maîtrise de l'eau (701.67a) : les permanents engagés d'abord, le reste en mana.
          if (u.waterbend && !peutMaitriserEau(g, actor, u.mana)) throw new ActionError("Tu n'as pas assez de mana, d'artefacts et de créatures pour payer ce coût.");
          const engages = u.waterbend ? choisirMaitriseEau(g, actor, u.mana, ability.sourceName) : [];
          const aPayer = unlessManaCost(g, ability.sourceId, u);
          const paid = aPayer ? payMana(g, actor, aPayer.repeat(age), x, -engages.length, undefined, "payer ce coût") : { spent: [] as never[] };
          log(g, actor.id, `${actor.name} paie ${[paid.spent.length > 0 ? formatMana(paid.spent) : "", engages.length > 0 ? `en engageant ${engages.map((c) => cardName(g, c)).join(", ")}` : ""].filter(Boolean).join(", ") || "rien"}.`);
        }
        if (u.blight) {
          const fletrie = choisirFletrie(g, actor.id, u.blight, ability.sourceName);
          if (!fletrie) throw new ActionError("Tu ne contrôles aucune créature à flétrir.");
          fletrir(g, actor.id, fletrie, u.blight);
          log(g, actor.id, `${actor.name} met ${plural(u.blight, "marqueur -1/-1", "marqueurs -1/-1")} sur ${cardName(g, liveCard(g, fletrie))}.`);
        }
        if (u.evidence) {
          if (!peutRassemblerPreuves(g, actor.id, u.evidence)) throw new ActionError(`Ton cimetière n'a pas assez de cartes pour rassembler des preuves ${u.evidence}.`);
          const preuves = choisirPreuves(g, actor.id, u.evidence, ability.sourceName);
          const noms = preuves.map((c) => cardName(g, c)).join(", ");
          exilerPreuves(g, actor.id, preuves);
          log(g, actor.id, `${actor.name} rassemble des preuves : exile ${noms} de son cimetière.`);
        }
        if (u.life) log(g, actor.id, `${actor.name} paie ${u.life * age} PV.`);
      } else {
        log(g, actor.id, `${actor.name} ne paie pas pour « ${ability.text} ».`);
      }
      ability.unlessPaid = accept;
      if (accept && (u.perAge || u.echo)) emit(g, { type: "action", action: u.echo ? "echoPaye" : "entretienPaye", playerId: actor.id, cardId: ability.sourceId });
      if (u.echo && g.cards[ability.sourceId]) delete editCard(g, ability.sourceId).echoDue;
      delete ability.awaitingDecision;
      delete ability.decider;
      resolveAbility(g, card);
      return;
    }
    if (accept && trigger) {
      const sac = trigger.effects.effects.find((e) => e.type === "sacrifice");
      if (sac && sac.type === "sacrifice") {
        const chosen = choice ? g.cards[choice] : undefined;
        // « Another » : pas la source ; « other than that creature » (Saw) : pas l'hôte de l'Équipement.
        if (!chosen || chosen.controllerId !== actor.id || (sac.another && chosen.instanceId === ability.sourceId) || !matchesPermanent(g, chosen, resoudreTypes(g, sac.filter, card), actor.id)) {
          throw new ActionError(`Choisis un(e) ${permanentLabel(sac.filter)} à sacrifier.`);
        }
        ability.choice = chosen.instanceId;
      }
      if (trigger.payLife) payLife(g, actor, trigger.payLife);
      if (trigger.payMana) {
        let xValue = 0;
        if (/\{X\}/i.test(trigger.payMana)) {
          xValue = x ?? 0;
          const max = payXMax(g, card, trigger) ?? 100;
          if (!Number.isInteger(xValue) || xValue < 0 || xValue > max) throw new ActionError(`X doit être entre 0 et ${max}.`);
          card.xValue = xValue;
        }
        const paid = payMana(g, actor, trigger.payMana, xValue, 0, undefined, "payer ce coût");
        log(g, actor.id, `${actor.name} paie ${paid.spent.length > 0 ? formatMana(paid.spent) : "rien"}.`);
      }
    }
    delete ability.awaitingDecision;
    ability.accepted = accept;
    if (accept && faceDown) ability.faceDown = true;
    log(g, actor.id, `${actor.name} ${accept ? "accepte" : "refuse"} : « ${ability.text} ».`);
    resolveAbility(g, card);
  },

  chooseCards(g, actor, { cardId, cardIds }) {
    const card = getCardToEdit(g, cardId);
    const pending = card.cardChoice;
    if (!pending || card.zone !== "stack") throw new ActionError("Aucun choix de cartes n'est en attente.");
    const chooser = pending.playerId ?? card.controllerId;
    if (chooser !== actor.id) throw new ActionError(`C'est à ${g.players[chooser]!.name} de choisir.`);
    const chosen = [...new Set(cardIds)];
    // 800.4g : le contrôleur de l'objet a désigné le joueur qui fait le choix à la place du joueur parti.
    if (pending.reassign) {
      const pick = chosen.length === 1 && pending.options.includes(chosen[0]!) ? chosen[0]!.slice(PROLIFERATE_PLAYER.length) : undefined;
      if (!pick) throw new ActionError("Choisis un joueur.");
      card.cardChoice = { ...pending.reassign, playerId: pick };
      log(g, actor.id, `${actor.name} désigne ${g.players[pick]!.name} pour faire ce choix (800.4g).`);
      return;
    }
    if (chosen.length < pending.min || chosen.length > pending.max || chosen.some((id) => !pending.options.includes(id))) {
      throw new ActionError(pending.min === pending.max ? `Choisis ${plural(pending.max, "carte")} parmi celles proposées.` : `Choisis au plus ${plural(pending.max, "carte")} parmi celles proposées.`);
    }
    if (pending.lessIfType && chosen.length < pending.max) {
      const only = chosen.length === 1 && new RegExp(`\\b${pending.lessIfType}\\b`, "i").test(g.cardData[g.cards[chosen[0]!]!.cardId]?.typeLine ?? "");
      if (!only) throw new ActionError(`Défausse ${plural(pending.max, "carte")}, ou une seule carte de type ${pending.lessIfType}.`);
    }
    // Myriad Landscape : « two basic land cards that share a land type ».
    if (pending.sameLandType && chosen.length > 1) {
      const types = (id: CardInstanceId) => ["Plains", "Island", "Swamp", "Mountain", "Forest"].filter((t) => new RegExp(`\\b${t}\\b`).test(g.cardData[g.cards[id]!.cardId]?.typeLine.split("—")[1] ?? ""));
      if (!types(chosen[0]!).some((t) => chosen.every((id) => types(id).includes(t)))) throw new ActionError("Les terrains choisis doivent partager un type de terrain.");
    }
    // Shared Summons : « with different names » (nom de chaque carte distinct).
    if (pending.differentNames && new Set(chosen.map((id) => g.cardData[g.cards[id]!.cardId]?.name)).size !== chosen.length) {
      throw new ActionError("Les cartes choisies doivent avoir des noms différents.");
    }
    if (pending.differentManaValues && new Set(chosen.map((id) => g.cardData[g.cards[id]!.cardId]?.manaValue)).size !== chosen.length) {
      throw new ActionError("Les cartes choisies doivent avoir des valeurs de mana différentes.");
    }
    if (pending.perPlayer && new Set(chosen.map((id) => g.cards[id]!.controllerId)).size !== chosen.length) {
      throw new ActionError("Choisis une seule créature (ou un seul permanent) par joueur.");
    }
    // « … unless its controller pays {3} » : répondre « oui » paie (un paiement impossible est refusé, la réponse reste à donner).
    if (pending.payMana && chosen.length > 0) {
      const paid = payMana(g, actor, pending.payMana, 0, 0, undefined, "payer ce coût");
      log(g, actor.id, `${actor.name} paie ${paid.spent.length > 0 ? formatMana(paid.spent) : "rien"}.`);
    }
    // Magnetic Mountain : « pay {4} for each creature chosen this way » (le coût est payé en entier, sinon le choix est refusé).
    if (pending.payManaPer && chosen.length > 0) {
      const n = chosen.length;
      const generic = /^\{(\d+)\}$/.exec(pending.payManaPer);
      const total = generic ? `{${parseInt(generic[1]!, 10) * n}}` : pending.payManaPer.repeat(n);
      const paid = payMana(g, actor, total, 0, 0, undefined, "dégager des créatures");
      log(g, actor.id, `${actor.name} paie ${paid.spent.length > 0 ? formatMana(paid.spent) : "rien"} pour ${n} créature${n > 1 ? "s" : ""}.`);
    }
    card.choices = { ...(card.choices ?? {}), [pending.index]: chosen };
    delete card.cardChoice;
    if (card.ability) resolveAbility(g, card);
    else resolveTop(g, card.instanceId);
  },

  declineCast(g, actor, { cardId }) {
    const pending = g.pendingCast;
    if (!pending || pending.cardId !== cardId) throw new ActionError("Aucun lancer gratuit n'est en attente pour cette carte.");
    if (pending.playerId !== actor.id) throw new ActionError("Seul le joueur qui peut lancer cette carte y renonce.");
    let card = getCard(g, cardId);
    delete g.pendingCast;
    card = editCardOf(g, card);
    delete card.castPermission;
    log(g, actor.id, `${actor.name} ne lance pas ${cardName(g, card)}.`);
    if (pending.declined === "bottom") {
      const moved = moveCardTo(g, cardId, "library", "bottom");
      // 702.85a, « in a random order » : mêlée au hasard aux cartes mises dessous par le même effet.
      const library = g.players[moved.ownerId]!.zones.library;
      const group = [...(pending.randomBottom ?? []).filter((id) => library.includes(id)), moved.instanceId];
      if (moved.zone === "library" && group.length > 1) {
        const rest = library.filter((id) => !group.includes(id));
        g.rngState = shuffleInPlace(group, g.rngState);
        library.splice(0, library.length, ...rest, ...group);
      }
    }
    // Découvrir (701.57a) : la carte non lancée va dans la main.
    if (pending.declined === "hand") moveCardTo(g, cardId, "hand", "top");
    // Folie (702.35a) : la carte non lancée va au cimetière.
    if (pending.declined === "graveyard") moveCardTo(g, cardId, "graveyard", "top");
    // Djinn of Wishes : « If you don't, exile it. »
    if (pending.declined === "exile") moveCardTo(g, cardId, "exile", "top");
    // Chandra, Torch of Defiance : « If you don't, Chandra deals 2 damage to each opponent » (fin de la même résolution).
    const src = pending.onDecline ? g.cards[pending.onDecline.sourceId] : undefined;
    if (pending.sinonPiocher && actor.zones.library[0] === cardId) drawCards(g, actor, 1);
    if (pending.onDecline && src) applySpellEffects(g, src, pending.onDecline.effects, [], []);
    promoteCastQueue(g, pending.playerId, pending.queue, pending.stackBefore, pending);
    suiteDesCopies(g, pending);
  },

  commanderZone(g, actor, { cardId, accept }) {
    const index = g.commanderChoices?.findIndex((c) => c.cardId === cardId) ?? -1;
    if (index < 0) throw new ActionError("Ce commandant n'attend aucun choix.");
    let card = getCard(g, cardId);
    if (card.ownerId !== actor.id) throw new ActionError("Seul le propriétaire d'un commandant choisit sa zone.");
    g.commanderChoices!.splice(index, 1);
    if (g.commanderChoices!.length === 0) delete g.commanderChoices;
    if (accept) {
      moveCardTo(g, cardId, "command", "top");
      log(g, actor.id, `${actor.name} met ${cardName(g, liveCard(g, card))} dans la zone de commandement.`);
    } else {
      card = editCardOf(g, card);
      card.commanderDeclined = true;
      log(g, actor.id, `${actor.name} laisse ${cardName(g, card)} ${zoneTo(card.zone)}.`);
    }
  },

  orderTriggers(g, actor, { ids }) {
    const index = g.triggerOrder?.findIndex((o) => o.playerId === actor.id) ?? -1;
    if (index < 0) throw new ActionError("Aucune de tes capacités déclenchées n'attend son ordre.");
    const group = g.triggerOrder![index]!;
    if (ids.length !== group.ids.length || !group.ids.every((id) => ids.includes(id)) || new Set(ids).size !== ids.length) {
      throw new ActionError("L'ordre doit reprendre exactement les capacités déclenchées à ordonner.");
    }
    // Sur la pile, la dernière mise se résout en premier : on remplit les mêmes places, du dessous vers le dessus.
    const slots = group.ids.map((id) => g.stack.indexOf(id)).sort((a, b) => a - b);
    [...ids].reverse().forEach((id, i) => {
      g.stack[slots[i]!] = id;
    });
    g.triggerOrder!.splice(index, 1);
    if (g.triggerOrder!.length === 0) delete g.triggerOrder;
    const label = (id: CardInstanceId) => g.cards[id]?.ability?.sourceName ?? "?";
    log(g, actor.id, `${actor.name} ordonne ses capacités déclenchées : ${ids.map(label).join(", puis ")} (la première se résout en premier).`);
  },

  chooseReplacement() {
    // Traité par `applyAction` : la réponse relance l'action qui a posé la question.
    throw new ActionError("Aucun choix d'effet de remplacement n'est en attente.");
  },

  chooseMana(g, actor, { mana }) {
    const pending = g.pendingMana;
    if (!pending || pending.playerId !== actor.id) throw new ActionError("Aucun choix de mana n'est en attente.");
    if (mana.length !== pending.count) throw new ActionError(`Choisis exactement ${pending.count} mana.`);
    if (mana.some((m) => !pending.allowed.includes(m))) throw new ActionError(`Couleurs permises : ${formatMana(pending.allowed)}.`);
    if (pending.sameColor && new Set(mana).size > 1) throw new ActionError("Tout le mana doit être de la même couleur.");
    if (pending.distinct && new Set(mana).size < mana.length) throw new ActionError("Le mana doit être de couleurs différentes.");
    if (pending.restrict) {
      for (const m of mana) (actor.restrictedMana ??= []).push({ mana: m, subtype: pending.restrict, abilities: false });
      log(g, actor.id, `${actor.name} ajoute ${formatMana(mana)} (${pending.sourceName} ; réservé aux sorts : ${pending.restrict.toLowerCase()}).`);
      delete g.pendingMana;
      return;
    }
    if (pending.regle) {
      verserMana(g, actor, mana, pending);
      log(g, actor.id, `${actor.name} ajoute ${formatMana(mana)} (${pending.sourceName} ; réservé : ${pending.regle.texte}).`);
      delete g.pendingMana;
      return;
    }
    if (pending.restrictMinMv !== undefined) {
      for (const m of mana) (actor.restrictedMana ??= []).push({ mana: m, subtype: "", abilities: false, minMv: pending.restrictMinMv });
      log(g, actor.id, `${actor.name} ajoute ${formatMana(mana)} (${pending.sourceName} ; réservé aux sorts de valeur de mana ${pending.restrictMinMv} ou plus).`);
      delete g.pendingMana;
      return;
    }
    verserMana(g, actor, mana, pending);
    log(g, actor.id, `${actor.name} ajoute ${formatMana(mana)} (${pending.sourceName})${pending.persist ? " ; il reste jusqu'à la fin du tour" : ""}.`);
    delete g.pendingMana;
  },

  keepLegend(g, actor, { cardId }) {
    const choice = g.legendChoices?.find((c) => c.playerId === actor.id && c.ids.includes(cardId));
    if (!choice) throw new ActionError("Ce permanent n'est pas à choisir pour la règle des légendes.");
    // Les autres partent avec les autres actions d'état du passage, quand chacun a choisi (704.3, 704.5j : `scanStateBasedActions`).
    (g.legendKept ??= []).push(cardId);
    g.legendChoices = g.legendChoices!.filter((c) => c !== choice);
    if (g.legendChoices.length === 0) delete g.legendChoices;
  },

  chooseModes(g, actor, { cardId, modes }) {
    let card = getCard(g, cardId);
    if (!card.modes || card.modes.chosen || card.zone !== "stack") throw new ActionError("Aucun choix de modes n'est en attente.");
    if (card.controllerId !== actor.id) throw new ActionError("Seul son contrôleur choisit les modes.");
    const effects = card.ability ? abilityEffects(g, card) : spellEffectsOf(g, card);
    const spec = effects?.modes;
    if (!spec) throw new ActionError("Ce sort n'a pas de modes.");
    // Akroma's Will : « if you control a commander as you cast this spell » (noté en lançant le sort).
    const chosen = checkModes(spec, modes, card.ability ? controlsCommander(g, actor.id) : !!card.castWithCommander, card.xValue ?? 0, !!card.kicked);
    // 603.3c : aucun mode choisi (« choose up to one ») : la capacité quitte la pile.
    if (card.ability && spec.aucun && chosen.length === 0) {
      moveCardTo(g, card.instanceId, "graveyard", "top");
      log(g, actor.id, `${actor.name} ne choisit aucun mode pour ${cardName(g, card)}.`);
      return;
    }
    // 700.2b : un mode dont une cible obligatoire n'a aucun choix légal ne peut pas être choisi.
    if (card.ability && card.modes.atStack) {
      const possible = legalModes(g, card);
      if (chosen.some((i) => !possible.includes(i) && !modesAlreadyChosen(g, g.cards[card.ability!.sourceId], spec).includes(i))) throw new ActionError("Ce mode n'a aucune cible légale : il ne peut pas être choisi.");
      if (!modesVisentJoueursDifferents(g, card, chosen)) throw new ActionError("Chaque mode doit viser un joueur différent : choisis moins de modes.");
    }
    if (spec.exclusive && card.ability) {
      let source = g.cards[card.ability.sourceId];
      if (source && chosen.some((i) => modesAlreadyChosen(g, source, spec).includes(i))) throw new ActionError("Ce mode a déjà été choisi.");
      if (source?.zone === "battlefield") {
        source = editCardOf(g, source);
        source.modesChosen = [...modesAlreadyChosen(g, source, spec), ...chosen];
        source.modesChosenTurn = g.turn.number;
      }
      // Les autres capacités de la même source qui attendent leurs modes et n'en ont plus quittent la pile (603.3c).
      for (const id of [...g.stack]) {
        const autre = g.cards[id];
        if (!source || id === card.instanceId || autre?.ability?.sourceId !== source.instanceId || !autre.modes?.atStack || autre.modes.chosen) continue;
        if (modesAlreadyChosen(g, source, spec).length >= spec.list.length || !assezDeModes(g, autre)) {
          moveCardTo(g, id, "graveyard", "top");
          log(g, null, `La capacité de ${cardName(g, source)} n'a plus de mode possible : elle est retirée.`);
        }
      }
    }
    card = editCardOf(g, card);
    card.modes!.chosen = chosen;
    if (chosen.length > 0) emit(g, { type: "action", action: "dilemme", playerId: actor.id, cardId: card.instanceId });
    log(g, actor.id, `${actor.name} choisit : ${chosen.map((i) => `« ${spec.list[i]!.label} »`).join(", ")}.`);
    // 700.2b : capacité déclenchée : les modes sont choisis en la mettant sur la pile, puis ses cibles (Titan of Industry) ; elle se résout plus tard.
    if (card.ability && (card.modes!.atStack || modesTargeted(effects))) {
      const targets = abilityEffects(g, card)!.targets;
      if (targets.length > 0) assignAbilityTargets(g, card, targets);
      return;
    }
    if (card.ability) resolveAbility(g, card);
    else resolveTop(g, card.instanceId);
  },

  scry(g, actor, { cardId, top, bottom, shuffle }) {
    let card = getCardToEdit(g, cardId);
    if (!card.scry || card.scry.done || card.zone !== "stack") throw new ActionError("Aucun regard n'est en attente pour ce sort.");
    if (card.controllerId !== actor.id) throw new ActionError("Seul son contrôleur range les cartes du regard.");
    const library = actor.zones.library;
    const looked = library.slice(0, card.scry.count);
    const chosen = [...top, ...bottom];
    if (chosen.length !== looked.length || new Set(chosen).size !== chosen.length || chosen.some((id) => !looked.includes(id))) {
      throw new ActionError(`Range exactement les ${plural(looked.length, "carte")} du dessus de ta bibliothèque.`);
    }
    if (card.scry.topOnly && bottom.length > 0) throw new ActionError("Les cartes regardées retournent toutes au-dessus de ta bibliothèque.");
    if (card.scry.keepOne && top.length > 1) throw new ActionError("Une seule carte au plus reste au-dessus de ta bibliothèque.");
    if (shuffle && !card.scry.mayShuffle) throw new ActionError("Ce sort ne permet pas de mélanger.");
    if (card.scry.surveil) {
      // Surveillance (701.25a) : les cartes écartées vont au cimetière, le reste au-dessus dans l'ordre choisi.
      library.splice(0, looked.length, ...top);
      for (const id of bottom) {
        const mise = moveCardTo(g, id, "graveyard", "top");
        if (mise.zone === "graveyard") editCardOf(g, mise).graveyardCause = { turn: g.turn.number, kind: "library", surveillePar: actor.id };
      }
      card = editCardOf(g, card);
      card.scry!.done = true;
      log(g, actor.id, `${actor.name} garde ${plural(top.length, "carte")} au-dessus et en met ${bottom.length} au cimetière.`);
      noteSurveil(g, actor);
    } else {
      library.splice(0, looked.length);
      library.unshift(...top);
      // Thassa's Oracle : « the rest on the bottom of your library in a random order ».
      const under = [...bottom];
      if (card.scry.keepOne) g.rngState = shuffleInPlace(under, g.rngState);
      library.push(...under);
      card.scry.done = true;
      if (card.scry.topOnly) log(g, actor.id, `${actor.name} remet ${plural(top.length, "carte")} au-dessus de sa bibliothèque dans l'ordre de son choix.`);
      else log(g, actor.id, `${actor.name} garde ${plural(top.length, "carte")} au-dessus et en met ${bottom.length} au-dessous.`);
      if (!card.scry.topOnly && !card.scry.keepOne) noteScry(g, actor, card.scry.count);
    }
    if (shuffle) {
      shuffleLibrary(g, actor);
      log(g, actor.id, `${actor.name} mélange sa bibliothèque.`);
    }
    // Regard au milieu d'un texte : la résolution reprend à l'effet suivant.
    if (card.scry!.index !== undefined) {
      card = editCardOf(g, card);
      card.choices = { ...(card.choices ?? {}), [card.scry!.index!]: [] };
      delete card.scry;
    }
    if (card.ability) resolveAbility(g, card);
    else resolveTop(g, card.instanceId);
  },

  passPriority(g, actor) {
    const priority = g.priority;
    if (!priority) throw new ActionError("La pile est vide : personne n'a la priorité.");
    const picking = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
    if (picking) throw new ActionError(`${g.players[picking.cardChoice!.playerId ?? picking.controllerId]!.name} doit d'abord choisir une carte pour ${cardName(g, picking)}.`);
    const choosing = g.stack.map((id) => g.cards[id]!).find((c) => c.modes && !c.modes.chosen);
    if (choosing) throw new ActionError(`${g.players[choosing.controllerId]!.name} doit d'abord choisir les modes de ${cardName(g, choosing)}.`);
    const scrying = g.stack.map((id) => g.cards[id]!).find((c) => c.scry && !c.scry.done);
    if (scrying) throw new ActionError(`${g.players[scrying.controllerId]!.name} doit d'abord ranger les cartes de son regard.`);
    const deciding = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (deciding) {
      throw new ActionError(`${g.players[deciding.ability!.decider ?? deciding.controllerId]!.name} doit d'abord décider pour la capacité de ${deciding.ability!.sourceName}.`);
    }
    const copying = g.stack.map((id) => g.cards[id]!).find((c) => c.newTargets);
    if (copying) throw new ActionError(`${g.players[copying.retargetBy ?? copying.controllerId]!.name} doit d'abord choisir les cibles de ${!copying.retargetBy && (copying.spellCopy || copying.ability) ? "la copie de " : ""}${cardName(g, copying)}.`);
    const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    if (waiting) {
      throw new ActionError(
        `${g.players[waiting.ability!.targetChooser ?? waiting.controllerId]!.name} doit d'abord choisir les cibles de la capacité de ${waiting.ability!.sourceName}.`,
      );
    }
    if (!samePriorityUnit(g, priority.playerId, actor.id)) {
      throw new ActionError(`C'est à ${g.players[priority.playerId]!.name} d'agir.`);
    }
    const units = priorityUnits(g);
    const unit = units.find((u) => u.includes(actor.id))!;
    priority.passed = [...new Set([...priority.passed, ...unit])];
    for (const id of unit) if (g.players[id]!.autoPass?.passNow) delete g.players[id]!.autoPass!.passNow;
    log(g, actor.id, `${names(unit.map((id) => g.players[id]!))} ${unit.length > 1 ? "passent" : "passe"}.`);
    if (priority.pending && g.stack.length === 0) {
      // Pile vide : on cherche le prochain qui veut répondre, sinon le tour avance.
      const from = units.indexOf(unit);
      const next = units
        .slice(from + 1)
        .find((u) => !u.some((id) => priority.passed.includes(id)) && unitWantsToRespond(g, u, g.turn.step));
      if (next) {
        priority.playerId = next[0]!;
        return;
      }
      const pending = priority.pending;
      g.priority = null;
      advanceTurn(g, g.players[turnDriverId(g)]!, pending, true);
      return;
    }
    if (units.every((u) => u.some((id) => priority.passed.includes(id)))) {
      resolveTop(g);
      g.priority = g.stack.length > 0 ? { playerId: turnDriverId(g), passed: [] } : null;
      return;
    }
    const next = units[(units.indexOf(unit) + 1) % units.length]!;
    priority.playerId = next[0]!;
  },

  rollPlanarDie(g, actor) {
    if (!g.settings.planechase) throw new ActionError("La variante Planechase n'est pas activée.");
    assertMulligansDone(g);
    // 901.9, 116.2i : action spéciale du joueur actif, pile vide, pendant une phase principale ; elle coûte {1} de plus à chaque fois ce tour.
    assertSorceryTiming(g, actor, "lancer le dé planaire");
    const cost = g.turn.planarDieRolls;
    if (cost > 0) payMana(g, actor, `{${cost}}`, 0, 0, undefined, "lancer le dé planaire");
    g.turn.planarDieRolls += 1;
    lancerLeDePlanaire(g, actor, cost > 0 ? ` (coût : {${cost}})` : "");
  },

  rollDie(g, actor, { sides }) {
    if (!Number.isInteger(sides) || sides < 2 || sides > 1000) {
      throw new ActionError("Nombre de faces invalide.");
    }
    const r = nextRandom(g.rngState);
    g.rngState = r.state;
    const result = 1 + Math.floor(r.value * sides);
    log(g, actor.id, `${actor.name} lance un dé à ${sides} faces : ${result}.`);
  },

  concede(g, actor) {
    if (actor.hasConceded) throw new ActionError("Tu as déjà abandonné.");
    // Quand les points de vie sont partagés, l'équipe perd ensemble.
    const leaving = g.settings.sharedTeamLife ? lifeSharers(g, actor.id) : [actor];
    log(g, actor.id, `${names(leaving)} ${leaving.length > 1 ? "abandonnent" : "abandonne"} la partie.`);
    leaveGame(g, leaving);
  }
};
