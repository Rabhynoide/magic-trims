import { filtreVuDe, resoudreTypes } from "../effects-match.js";
import { isMeldCard } from "../meld.js";
import { V } from "../reducer-variables.js";
import { TYPE_FR, withZoneBatch } from "../reducer-effets.js";
import { estABascule, estTransformable } from "../card-faces.js";
import { emitAttache } from "../reducer-instances.js";
import { isLegalTarget } from "../effects-match.js";
import { areTeammates } from "../modes.js";
import { type TargetSpec, graveyardLabel } from "../effects-types.js";
import { finDeCopieFaceCachee } from "../en-se-retournant.js";
import { editCard, editCardOf, liveCard } from "../etat-copie.js";
import { abandonScheme, setSchemeInMotionAgain } from "../reducer-machinations.js";
import { askReplacementChoice } from "../replacement.js";
import { addContinuousEffect, nextTimestamp } from "../layers.js";
import { counterLabel } from "../counters.js";
import { colorsOf, creatureStats, isCreature, sacrificedInfo, protectedFromObject } from "../combat.js";
import { depuis, rangsDepuis, type Effect, KEYWORD_HELP, matchesPermanent, auraTarget, typeLineMatches } from "../effects.js";
import { addCounters, shuffleLibrary, discardCard, releasePhased, confirmKey, askOrderByChoice, arriverAttaquante, addDelayedAction, addRevealed, applySpellEffects, cardName, copiable, currentTypeLine, dealDamage, drawCards, emit, grantAbilityText, log, moveCardTo, phaseOut, plural, keepSeatKey, sacrificeKey, sacrificeOrder, sacrificePermanent, setMonarch, tapCard } from "../reducer.js";
import { nextRandom, shuffleInPlace } from "../rng.js";
import { hasCreatureType, foretellCostFor, hasSuspend, sharesCreatureType, attacheInterdite, opponentSacrificeBlocked, sacrifiables } from "../statics.js";
import type { CardInstance, CardInstanceId, PlayerId, PlayerState } from "../types.js";
import type { EffectContext } from "./context.js";
import { mouvementsDe } from "../reducer-sorts.js";
import { attachByEffect, enchanter, peutEnchanter } from "./modifications.js";
import { applyChacunSauf, applyMayPayCost } from "./cout-resolution.js";
import { RE_TYPE_PERMANENT } from "../motifs-types.js";

/** Corps d'une capacité retardée qui ne fait qu'une chose, à son objet. */
const OBJET_SEUL = /^(?:sacrifice|exile|destroy|return) (?:~|it)(?: to [^,.]*)?$/i;

/** Destruction, exil, renvoi en main, sacrifice et contre-sorts. Retourne faux si l'effet n'est pas de cette famille. */
export function applyRetraitEffect(c: EffectContext, effect: Effect): boolean {
  const { g, source, effects, targets, legal, caster, x, ability, sourceName, eventPlayer, damageFrom, state, amountOf, self, whoOf, card, player, destroy, allMatching, created, noteObject, objetsAvant, makeTokens } = c;
  switch (effect.type) {
    case "destroy": {
      if (effect.fromIndex) {
        for (const i of rangsDepuis(targets, effect.target)) {
          const c = card(i);
          if (c) destroy(c, effect.noRegen);
        }
        break;
      }
      const c = card(effect.target);
      if (c) destroy(c, effect.noRegen);
      break;
    }
    case "destroySelf": {
      const cible = ability ? g.cards[ability.sourceId] : self;
      if (cible?.zone === "battlefield") destroy(cible, effect.noRegen);
      break;
    }
    case "destroyAll": {
      let destroyed = 0;
      const holder = ability ? g.cards[ability.sourceId] : self;
      let filter = effect.maxMvCounters ? { ...effect.filter, maxManaValue: holder?.counters[effect.maxMvCounters] ?? 0 } : effect.filter;
      if (effect.manaValueX) filter = { ...filter, minManaValue: x, maxManaValue: x };
      if (effect.forceMin !== undefined) filter = { ...filter, minPower: amountOf(effect.forceMin) };
      const hurt = holder?.damagedPlayers?.turn === g.turn.number ? (effect.controllerDamagedBySelf === "combat" ? holder.damagedPlayers.combat : holder.damagedPlayers.players) : [];
      const victim = effect.player !== undefined ? (legal[effect.player] ? player(effect.player) : undefined) : undefined;
      if (effect.player !== undefined && !victim) break;
      // Fell the Mighty : la force de la cible (dernière information connue si elle a quitté le champ, 608.2b : le sort ne se résout pas si sa seule cible est illégale).
      if (effect.powerGreaterThanTarget !== undefined) {
        const t = targets[effect.powerGreaterThanTarget];
        const tc = t?.kind === "card" ? g.cards[t.id] : undefined;
        if (!legal[effect.powerGreaterThanTarget] || !tc) break;
        const limit = creatureStats(g, tc).power;
        filter = { ...filter, minPower: limit + 1 };
      }
      for (const c of allMatching(filter).filter((x) => !victim || x.controllerId === victim.id)) if ((!effect.controllerDamagedBySelf || hurt.includes(c.controllerId)) && !(effect.exceptCreated && created.has(c.instanceId)) && !(effect.exceptChosen && (c.instanceId === state.randomChosen || state.choisis?.includes(c.instanceId))) && !(effect.exceptSelf && c.instanceId === self?.instanceId) && destroy(c, effect.noRegen)) destroyed++;
      if (effect.countersOnSelf && self?.zone === "battlefield" && destroyed > 0 && addCounters(g, self, "+1/+1", destroyed) > 0) {
        log(g, null, `${cardName(g, self)} reçoit ${plural(destroyed, "marqueur +1/+1", "marqueurs +1/+1")}.`);
      }
      break;
    }
    case "livingDeath": {
      const players = g.turnOrder.map((id) => g.players[id]!).filter((p) => !p.hasConceded);
      const exiled = new Map<PlayerId, CardInstanceId[]>();
      for (const p of players) {
        const ids = p.zones.graveyard.filter((id) => /\bCreature\b/.test(g.cardData[g.cards[id]!.cardId]?.faces?.[0]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? ""));
        exiled.set(p.id, ids.map((id) => moveCardTo(g, id, "exile", "top").instanceId));
      }
      for (const p of players) for (const id of [...p.zones.battlefield]) { const c = g.cards[id]; if (c?.zone === "battlefield" && isCreature(g, c)) sacrificePermanent(g, c); }
      for (const p of players) for (const id of exiled.get(p.id) ?? []) if (g.cards[id]?.zone === "exile") moveCardTo(g, id, "battlefield", "top", { controllerId: p.id });
      log(g, null, "Living Death : les créatures des cimetières remplacent celles du champ de bataille.");
      break;
    }
    case "randomSacrificeLoop": {
      const victim = player(effect.player);
      if (!victim) break;
      for (let i = 0; i < 1000 && victim.zones.battlefield.length > 0; i++) {
        const r = nextRandom(g.rngState);
        g.rngState = r.state;
        const c = g.cards[victim.zones.battlefield[Math.floor(r.value * victim.zones.battlefield.length)]!]!;
        const land = /\bLand\b/.test(currentTypeLine(g, c));
        const name = cardName(g, c);
        if (!sacrificePermanent(g, c)) break;
        log(g, null, `${victim.name} sacrifie ${name} (au hasard).`);
        if (land) break;
      }
      break;
    }
    case "exileEventCard": {
      const id = ability?.eventCardId;
      let c = id ? g.cards[id] : undefined;
      // 610.3b : la source est déjà partie, l'objet n'est pas exilé.
      if (effect.untilLeaves && g.cards[ability?.sourceId ?? ""]?.zone !== "battlefield") break;
      // Eye of the Storm : le sort lancé, encore sur la pile (il ne se résoudra pas).
      if (c && c.zone === (effect.untilLeaves ? "battlefield" : (ability?.eventZone ?? (c.zone === "stack" && !c.ability ? "stack" : /* Archfiend's Vessel : « When ~ enters, …, exile it ». */ c.zone === "battlefield" && c.instanceId === ability?.sourceId ? "battlefield" : "graveyard")))) {
        moveCardTo(g, c.instanceId, "exile", "top");
        c = editCardOf(g, c);
        if (ability) c.exiledWith = ability.sourceId;
        if (effect.untilLeaves && ability && !c.isToken && c.zone === "exile") c.exiledUntilLeaves = ability.sourceId;
        if (c.zone === "exile") (state.exiledThisWay.push(c.instanceId), (state.optionalDone = true));
        log(g, null, `${cardName(g, c)} est exilé(e).`);
      }
      break;
    }
    case "delayedBatch": {
      let returnedToughness = 0;
      for (const id of ability?.batch ?? []) {
        const c = (g.cards[id] && editCard(g, id));
        if (!c) continue;
        const name = cardName(g, c);
        if (effect.action === "exile" && c.zone === "battlefield") {
          const warpedTurn = c.warped;
          moveCardTo(g, id, "exile", "top");
          if (warpedTurn !== undefined && !c.isToken && g.cards[id]?.zone === "exile") {
            g.cards[id]!.castPermission = { free: false, turn: warpedTurn, warped: true, reason: "distorsion (warp)", caster: c.ownerId };
            delete g.cards[id]!.warped;
          }
          log(g, null, `${name} est exilé(e).`);
        } else if (effect.action === "sacrifice" && c.zone === "battlefield" && c.controllerId === caster.id) {
          if (sacrificePermanent(g, c)) log(g, null, `${caster.name} sacrifie ${name} (${sourceName}).`);
        } else if (effect.action === "returnHand" && (c.zone === "battlefield" || c.zone === "exile")) {
          moveCardTo(g, id, "hand", "top");
          log(g, null, `${name} retourne dans la main de son propriétaire.`);
        } else if (effect.action === "commandZone" && c.zone === "battlefield" && !c.isToken) {
          moveCardTo(g, id, "command", "top");
          log(g, null, `${name} retourne dans la zone de commandement.`);
        } else if (effect.action === "toGraveyard" && c.zone === "exile" && !c.isToken) {
          // Glimpse the Impossible : seules les cartes encore exilées vont au cimetière de leur propriétaire ; les déplacements sont notés par le journal de la résolution (« for each card put into your graveyard this way »).
          moveCardTo(g, id, "graveyard", "top");
          log(g, null, `${name} est mis(e) dans le cimetière.`);
        } else if (effect.action === "phaseOut" && c.zone === "battlefield") {
          phaseOut(g, [c]);
        } else if (effect.action === "returnBattlefield" && c.zone === "exile" && !c.isToken) {
          // Semester's End : marqueurs en plus selon ce qu'il est en arrivant (614.1c).
          if (effect.extraCounters) c.enterExtraCounters = [{ kind: "+1/+1", n: 1, ifType: "Creature" }, { kind: "loyalty", n: 1, ifType: "Planeswalker" }];
          const back = moveCardTo(g, id, "battlefield", "top", { controllerId: c.ownerId, ...(effect.tapped ? { tapped: true } : {}) });
          log(g, null, `${cardName(g, back)} revient sur le champ de bataille.`);
          // Vanish into Memory : l'endurance de l'objet revenu (pas celle d'avant l'exil) ; pas une créature : 0.
          if (back.zone === "battlefield" && isCreature(g, back)) returnedToughness += Math.max(0, creatureStats(g, back).toughness);
        }
      }
      // « If you do, discard cards equal to that creature's toughness » (608.2c : le joueur choisit pendant la résolution).
      if (effect.discardToughness && returnedToughness > 0) {
        const n = Math.min(returnedToughness, caster.zones.hand.length);
        for (let k = 0; k < n; k++) {
          const hand = [...caster.zones.hand];
          const options = hand.map((cid) => ({ id: cid, label: cardName(g, g.cards[cid]!) }));
          const pick = options.length === 1 ? options[0]!.id : askReplacementChoice(caster.id, `${sourceName} : carte à défausser (${k + 1}/${n})`, options, options[options.length - 1]!.id, true);
          discardCard(g, pick);
        }
        if (n > 0) log(g, null, `${caster.name} défausse ${plural(n, "carte")} (${sourceName}).`);
      }
      break;
    }
    case "tapEvent": {
      const c = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (c && c.zone === "battlefield" && !c.tapped) {
        tapCard(g, c);
        log(g, null, `${cardName(g, c)} est engagé (${sourceName}).`);
      }
      break;
    }
    case "detruireExtreme": {
      const cibleJoueur = effect.joueur !== undefined && legal[effect.joueur] ? targets[effect.joueur] : undefined;
      if (effect.joueur !== undefined && !cibleJoueur) break;
      const toutes = allMatching(effect.filter).filter((k) => !cibleJoueur || k.controllerId === cibleJoueur.id);
      const valeur = (k: CardInstance) => creatureStats(g, k)[effect.stat] * (effect.min ? 1 : -1);
      const extreme = Math.min(...toutes.map(valeur));
      const aEgalite = toutes.filter((k) => valeur(k) === extreme);
      if (aEgalite.length === 0) break;
      const conseil = aEgalite.find((k) => k.controllerId !== caster.id) ?? aEgalite[0]!;
      const choix = aEgalite.length === 1 ? aEgalite[0]!.instanceId : askReplacementChoice(caster.id, `${sourceName} : créature à ${effect.exil ? "exiler" : "détruire"} (à égalité)`, aEgalite.map((k) => ({ id: k.instanceId, label: `${cardName(g, k)} (${g.players[k.controllerId]!.name})` })), conseil.instanceId);
      const c = g.cards[choix];
      if (c && effect.exil) {
        log(g, null, `${cardName(g, c)} est exilé(e) (${sourceName}).`);
        moveCardTo(g, choix, "exile", "top");
      } else if (c) destroy(c, effect.noRegen);
      break;
    }
    case "destroyEvent": {
      if (effect.target !== undefined) {
        const t = targets[effect.target];
        const ids = [...(t?.kind === "card" && legal[effect.target] ? [t.id] : []), ...(effect.andSelf ? [ability?.sourceId ?? source.instanceId] : [])];
        (g.endOfCombatDestroy ??= []).push(...ids.filter((id) => g.cards[id]?.zone === "battlefield"));
        break;
      }
      const c = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (c && effect.ifAttacked && c.attackedTurn !== g.turn.number) {
        if (c.zone === "battlefield") log(g, null, `${cardName(g, c)} n'a pas attaqué ce tour : elle n'est pas détruite.`);
        break;
      }
      // 603.7 : la destruction est une capacité retardée, faite au début de l'étape de fin de combat.
      if (c && c.zone === "battlefield" && effect.atEndOfCombat) (g.endOfCombatDestroy ??= []).push(c.instanceId);
      else if (c && c.zone === "battlefield") destroy(c, effect.noRegen);
      break;
    }
    case "sacrificeEvent": {
      const c = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      // On ne sacrifie que ce que l'on contrôle (701.21a).
      const qui = effect.by === "controller" ? g.players[c?.controllerId ?? ""] : effect.by === "event" && ability?.eventPlayerId ? g.players[ability.eventPlayerId] : caster;
      if (!c || !qui || c.zone !== "battlefield" || c.controllerId !== qui.id) break;
      const name = cardName(g, c);
      if (!sacrificePermanent(g, c)) break;
      state.paid = true;
      state.optionalDone = true;
      log(g, null, `${qui.name} sacrifie ${name} (${sourceName}).`);
      break;
    }
    case "delayedDestroyTarget": {
      // Berserk : capacité retardée au début de la prochaine étape de fin (celle de ce tour, sauf si on y est déjà).
      const c = card(effect.target);
      if (!c || c.zone !== "battlefield") break;
      const playerId = g.turn.step === "end" || g.turn.step === "cleanup" ? (g.turnOrder[(g.turnOrder.indexOf(g.turn.activePlayerId) + 1) % g.turnOrder.length] ?? g.turn.activePlayerId) : g.turn.activePlayerId;
      (g.delayedTriggers ??= []).push({
        text: `At the beginning of the end step, destroy that creature${effect.ifAttacked ? " if it attacked this turn" : ""}.`,
        sourceId: ability?.sourceId ?? source.instanceId,
        controllerId: caster.id,
        cardId: c.instanceId,
        step: "end",
        playerId,
      });
      log(g, null, `${cardName(g, c)} sera détruite au début de la prochaine étape de fin${effect.ifAttacked ? " si elle a attaqué ce tour" : ""} (${sourceName}).`);
      break;
    }
    case "sacrificeReturn": {
      const chosen = g.cards[source.choices?.[effects.indexOf(effect)]?.[0] ?? ""];
      if (!chosen || chosen.zone !== "battlefield" || chosen.controllerId !== caster.id) break;
      const name = cardName(g, chosen);
      const { cardId, ownerId, isToken } = chosen;
      if (!sacrificePermanent(g, chosen)) break;
      log(g, null, `${caster.name} sacrifie ${name}.`);
      const back = !isToken && g.cards[chosen.instanceId]?.zone === "graveyard" ? moveCardTo(g, chosen.instanceId, "battlefield", "top", { controllerId: ownerId }) : undefined;
      if (back && back.cardId === cardId) {
        addCounters(g, back, "+1/+1", effect.counters);
        log(g, null, `${name} revient avec ${plural(effect.counters, "marqueur +1/+1", "marqueurs +1/+1")}.`);
      }
      if (effect.monarch && (back || isToken)) setMonarch(g, caster.id);
      break;
    }
    case "sacrificeSharedReturn": {
      const victim = g.cards[source.choices?.[effects.indexOf(effect)]?.[0] ?? ""];
      const back = legal[effect.target] ? card(effect.target) : undefined;
      if (!victim || victim.zone !== "battlefield" || victim.controllerId !== caster.id) break;
      const name = cardName(g, victim);
      if (!sacrificePermanent(g, victim)) break;
      log(g, null, `${caster.name} sacrifie ${name}.`);
      if (!back || back.zone !== "graveyard") break;
      const entered = moveCardTo(g, back.instanceId, "battlefield", "top", { controllerId: caster.id });
      if (effect.exileIfLeaves && entered.zone === "battlefield") entered.exileIfLeavesBattlefield = true;
      log(g, null, `${cardName(g, entered)} revient du cimetière sur le champ de bataille${effect.exileIfLeaves ? " (exilé s'il le quitte)" : ""}.`);
      break;
    }
    case "sacrificeOneReveal": {
      const [id] = source.choices?.[effects.indexOf(effect)] ?? [];
      const victim = id ? g.cards[id] : undefined;
      if (!victim || victim.zone !== "battlefield" || victim.controllerId !== caster.id) break;
      const vData = g.cardData[victim.cardId];
      const vFace = vData?.faces?.[victim.faceIndex] ?? vData;
      const victimName = cardName(g, victim);
      if (!sacrificePermanent(g, victim)) break;
      log(g, null, `${caster.name} sacrifie ${victimName}.`);
      const revealed: CardInstanceId[] = [];
      let hit: CardInstanceId | undefined;
      for (const libId of [...caster.zones.library]) {
        revealed.push(libId);
        addRevealed(g, g.cards[libId]!, g.turnOrder);
        const d = g.cardData[g.cards[libId]!.cardId];
        const f = d?.faces?.[0] ?? d;
        if (f && vFace && /\bCreature\b/.test(f.typeLine) && sharesCreatureType({ typeLine: f.typeLine, oracleText: f.oracleText ?? "" }, { typeLine: vFace.typeLine, oracleText: vFace.oracleText ?? "" })) {
          hit = libId;
          break;
        }
      }
      if (hit) {
        const entered = moveCardTo(g, hit, "battlefield", "top", { controllerId: caster.id });
        log(g, null, `${caster.name} révèle ${plural(revealed.length, "carte")} et met ${cardName(g, entered)} sur le champ de bataille.`);
      } else log(g, null, `${caster.name} révèle toute sa bibliothèque sans trouver de créature du même type.`);
      const rest = revealed.filter((x) => x !== hit && g.cards[x]?.zone === "library");
      g.rngState = shuffleInPlace(rest, g.rngState);
      for (const x of rest) moveCardTo(g, x, "library", "bottom");
      break;
    }
    case "returnCards": {
      const chosen = (source.choices?.[effects.indexOf(effect)] ?? []).filter((id) => g.cards[id]?.zone === "graveyard" && g.cards[id]!.ownerId === caster.id);
      const names: string[] = [];
      for (const id of chosen) {
        const entered = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id, ...(effect.tapped ? { tapped: true } : {}) });
        if (effect.bigX && (source.xValue ?? 0) >= 6) entered.animated = { power: 4, toughness: 4, forever: true };
        if (effect.sacrificeAtEnd) grantAbilityText(g, entered, "At the beginning of each end step, sacrifice this permanent.");
        names.push(cardName(g, entered));
      }
      log(g, null, names.length > 0 ? `${caster.name} remet ${names.join(", ")} de son cimetière sur le champ de bataille.` : `${caster.name} ne remet aucune créature sur le champ de bataille.`);
      break;
    }
    case "sacrificeOrDamage": {
      // Star Athlete : le contrôleur de la cible choisit (sacrifier, sinon la source lui inflige les blessures).
      const c = card(effect.target);
      if (!c || c.zone !== "battlefield") break;
      const owner = g.players[c.controllerId]!;
      const name = cardName(g, c);
      // Tajuru Preserver : le sacrifice ne peut pas être choisi, les blessures ont lieu.
      const choice = opponentSacrificeBlocked(g, owner.id, caster.id) ? "damage" : askReplacementChoice(owner.id, `${sourceName} : sacrifier ${name} ? (sinon ${effect.damage} blessures)`, [{ id: "sacrifice", label: `Sacrifier ${name}` }, { id: "damage", label: `Subir ${effect.damage} blessures` }], effect.damage >= 5 ? "damage" : "sacrifice");
      if (choice === "sacrifice") sacrificePermanent(g, c);
      else if (!owner.hasConceded) state.dealt += dealDamage(g, sourceName, { kind: "player", id: owner.id }, effect.damage, damageFrom);
      break;
    }
    case "exile":
    case "bounce": {
      if (effect.type === "bounce" && effect.fromIndex) {
        // Une cible par adversaire : chacune encore légale retourne dans la main de son propriétaire.
        withZoneBatch(g, () => {
          for (const i of rangsDepuis(targets, effect.target)) {
            const c = card(i);
            if (!c || c.zone !== "battlefield") continue;
            const name = cardName(g, c);
            moveCardTo(g, c.instanceId, "hand", "top");
            log(g, null, `${name} retourne dans la main de ${g.players[c.ownerId]!.name}.`);
          }
        });
        break;
      }
      const c = card(effect.target);
      if (!c) break;
      if (effect.type === "exile" && effect.ifSecretPlayer) {
        const holder = ability ? g.cards[ability.sourceId] : undefined;
        const revele = ability?.joueurRevele ?? holder?.secretPlayer;
        if (!revele || c.controllerId !== revele) {
          log(g, null, `${cardName(g, c)} n'est pas contrôlé(e) par le joueur choisi : rien ne se passe.`);
          break;
        }
      }
      const name = cardName(g, c);
      if (effect.type === "exile" && c.zone === "battlefield") state.lastExiledInfo = { values: copiable(g, c), controllerId: c.controllerId, name };
      const moved = moveCardTo(g, c.instanceId, effect.type === "exile" ? "exile" : "hand", "top");
      if (effect.type === "exile") state.lastExiled = { id: moved.instanceId, zone: "exile" };
      if (effect.type === "exile" && effect.untilMonarch && !moved.isToken && moved.zone === "exile") {
        moved.exiledUntilMonarch = caster.id;
        log(g, null, `${name} reviendra quand un adversaire de ${caster.name} deviendra le monarque.`);
      }
      // « cards exiled with ~ » (406.6, 607.2a) : toute carte exilée par une capacité d'un permanent lui reste liée (Admonition Angel).
      if (effect.type === "exile" && ability && moved.zone === "exile") moved.exiledWith = ability.sourceId;
      if (effect.type === "exile" && effect.untilLeaves && moved.zone === "exile") {
        state.exiledWithSource = true;
        const holder = effect.jusquaCible !== undefined ? card(effect.jusquaCible) : ability ? g.cards[ability.sourceId] : undefined;
        if (!moved.isToken && holder?.zone === "battlefield") {
          moved.exiledUntilLeaves = holder.instanceId;
          log(g, null, `${name} reviendra quand ${cardName(g, holder)} quittera le champ de bataille.`);
        }
      }
      if (effect.type === "exile" && moved.zone === "exile") {
        noteObject(moved.instanceId);
        // Hostage Taker : « exile … target … You may cast that card » : la carte exilée par cet effet (`playExiledFree`).
        if (!moved.isToken) state.exiledThisWay = [moved.instanceId];
      }
      if (effect.type === "exile" && effect.returnAtEnd && !moved.isToken) {
        addDelayedAction(g, { action: "returnBattlefield", cardIds: [moved.instanceId], controllerId: caster.id, player: moved.ownerId });
        log(g, null, `${name} reviendra au début de la prochaine étape de fin de ${g.players[moved.ownerId]!.name}.`);
      }
      log(g, null, effect.type === "exile" ? `${name} est exilé(e).` : `${name} retourne dans la main de son propriétaire.`);
      break;
    }
    case "delayedAtEnd": {
      // 603.7 : une capacité retardée sur les objets de l'effet précédent (jetons créés, carte exilée), à la prochaine étape de fin.
      const of = effect.of;
      const ofId = of === "self" ? (ability?.sourceId ?? source.instanceId) : of && typeof of === "object" && "target" in of ? (legal[of.target] ? card(of.target)?.instanceId : undefined) : undefined;
      // Vronos : « Up to two other target planeswalkers you control phase out at the beginning of the next end step » (toutes les cibles à partir de l'indice).
      const fromTargets = of && typeof of === "object" && "targetsFrom" in of ? rangsDepuis(targets, of.targetsFrom).map((i) => card(i)?.instanceId).filter((id): id is string => !!id && g.cards[id]?.zone === "battlefield") : undefined;
      const ids = of && typeof of === "object" && "avant" in of ? objetsAvant(of.avant) : of === "exiledThisWay" ? state.exiledThisWay.filter((id) => g.cards[id]?.zone === "exile") : fromTargets ?? (of ? (ofId && g.cards[ofId]?.zone === "battlefield" ? [ofId] : []) : state.lastObjectsEffect < state.current ? state.lastObjects : []);
      if (ids.length === 0) break;
      // Satya : une capacité retardée par jeton (chacun sa valeur de mana).
      const energyMv = effect.unless?.energy === "manaValue";
      for (const group of energyMv ? ids.map((id) => [id]) : [ids]) addDelayedAction(g, { action: effect.action, ...(effect.then ? { then: effect.then, ...(effect.thenGrant ? { thenGrant: effect.thenGrant } : {}) } : {}), cardIds: [...group], controllerId: caster.id, player: effect.aToi ? caster.id : "any", ...(effect.tapped ? { tapped: true } : {}), ...(energyMv ? { unlessEnergyMv: true } : {}), ...(effect.sauf ? { sauf: effect.sauf, sourceId: ability?.sourceId ?? source.instanceId } : {}), ...(effect.extraCounters ? { extraCounters: true } : {}), ...(effect.atUpkeep ? { atUpkeep: true } : {}), ...(effect.discardToughness ? { discardToughness: true } : {}) });
      const verb = { toGraveyard: "mis au cimetière (s'ils sont encore exilés)", exile: "exilé(s)", sacrifice: "sacrifié(s)", returnBattlefield: "remis sur le champ de bataille", returnHand: "remis en main", commandZone: "remis dans la zone de commandement", phaseOut: "mis hors phase" }[effect.action];
      log(g, null, `${plural(ids.length, "objet")} seront ${verb} au début ${effect.atUpkeep ? "de ton prochain entretien" : "de la prochaine étape de fin"}.`);
      break;
    }
    case "delayedObject": {
      // 603.7 : la capacité retardée suit chaque objet (la source, la carte de l'événement, les objets de l'effet précédent, une cible) ;
      // un objet qui a cessé d'exister (jeton parti, 400.7) n'en a plus.
      const of = effect.of;
      // Zirilan of the Claw (« put that card onto the battlefield … Exile it »), Dark Maze (« This creature can attack … Exile it ») : sans carte
      // d'événement, « it » est le permanent que cette résolution vient de mettre sur le champ de bataille, sinon la source.
      const objetDeIl = (id: CardInstanceId | undefined): CardInstanceId[] => {
        if (id) return [id];
        const arrives = Object.values(state.moves).flat().filter((m) => m.to === "battlefield").map((m) => m.cardId);
        return arrives.length > 0 ? arrives : ability ? [ability.sourceId] : [];
      };
      const ids: CardInstanceId[] =
        of === "self" ? [ability?.sourceId ?? source.instanceId] : of === "event" ? objetDeIl(ability?.eventCardId) : typeof of === "object" && "avant" in of ? objetsAvant(of.avant) : of === "last" ? (state.lastObjectsEffect === state.current - 1 || state.lastObjectsEffect === state.current ? [...state.lastObjects] : []) : legal[of.target] ? [card(of.target)?.instanceId].filter((id): id is CardInstanceId => !!id) : [];
      if (effect.siObjets && objetsAvant(effect.siObjets).length === 0) break;
      const inEnd = g.turn.step === "end" || g.turn.step === "cleanup";
      const entretien = effect.step === "yourUpkeep" || effect.step === "ownerUpkeep" || effect.step === "upkeep";
      const nextPlayer = g.turnOrder[(g.turnOrder.indexOf(g.turn.activePlayerId) + 1) % g.turnOrder.length] ?? g.turn.activePlayerId;
      // 712.21c, 730.3c : un permanent fusionné que cet effet vient de faire partir : chacune de ses cartes est suivie.
      for (const id of ids.flatMap((x) => [x, ...(V.scissions?.get(x)?.autres ?? [])])) {
        const c = g.cards[id];
        // Ideas Unbound, Bearer of the Heavens : une capacité retardée qui ne parle d'aucun objet ne dépend pas de l'endroit où est sa source (603.7d).
        if (!c || (/~|\bit\b/i.test(effect.text) && (c.zone === "stack" || c.zone === "library"))) continue;
        (g.delayedTriggers ??= []).push({
          text: `${effect.step === "endCombat" ? "At end of combat" : effect.step === "cleanup" ? "At the beginning of the cleanup step" : entretien ? "At the beginning of your upkeep" : "At the beginning of the end step"}, ${effect.text}.`,
          sourceId: effect.porteur ? (ability?.sourceId ?? source.instanceId) : c.instanceId,
          controllerId: caster.id,
          cardId: c.instanceId,
          step: effect.step === "yourEnd" ? "end" : effect.step === "yourUpkeep" || effect.step === "ownerUpkeep" ? "upkeep" : effect.step,
          ...(effect.step === "upkeep" ? { afterTurn: g.turn.number } : {}),
          // Un autre objet que la source : parti et revenu, c'en est un nouveau (400.7).
          ...(OBJET_SEUL.test(effect.text) && !effect.porteur ? { mouvements: mouvementsDe(g, [c.instanceId]) } : {}),
          playerId: effect.step === "yourEnd" || effect.step === "yourUpkeep" ? caster.id : effect.step === "ownerUpkeep" ? c.ownerId : effect.step === "upkeep" ? nextPlayer : effect.step === "endCombat" || effect.step === "cleanup" || !inEnd ? g.turn.activePlayerId : nextPlayer,
          zone: c.zone,
        });
      }
      if (ids.length > 0) log(g, null, `Une capacité retardée est créée (${effect.step === "endCombat" ? "à la fin du combat" : entretien ? "à l'entretien" : "à la prochaine étape de fin"}) : ${effect.text.replace(/~/g, "l'objet")}.`);
      break;
    }
    case "delayReturnSelfAttached": {
      // Gift of Immortality : la créature vient de revenir ; l'Aura (au cimetière) reviendra attachée à elle à la prochaine étape de fin.
      const aura = ability ? g.cards[ability.sourceId] : undefined;
      const host = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (!aura || !host || host.zone !== "battlefield" || aura.zone === "battlefield") break;
      const playerId = g.turn.step === "end" || g.turn.step === "cleanup" ? (g.turnOrder[(g.turnOrder.indexOf(g.turn.activePlayerId) + 1) % g.turnOrder.length] ?? g.turn.activePlayerId) : g.turn.activePlayerId;
      (g.delayedTriggers ??= []).push({
        text: "At the beginning of the end step, return ~ to the battlefield attached to that creature.",
        sourceId: aura.instanceId,
        controllerId: caster.id,
        cardId: host.instanceId,
        step: "end",
        playerId,
        zone: "battlefield",
      });
      log(g, null, `${cardName(g, aura)} reviendra attachée à ${cardName(g, host)} au début de la prochaine étape de fin.`);
      break;
    }
    case "returnSelfAttached": {
      const aura = ability ? g.cards[ability.sourceId] : undefined;
      const host = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (!aura || aura.zone !== "graveyard" || !host || host.zone !== "battlefield") break;
      // Équipement (Sword of the Meek) : il revient, puis s'attache si c'est légal (301.5c ; sinon il reste détaché).
      if (/\bEquipment\b/.test(currentTypeLine(g, aura))) {
        const sword = moveCardTo(g, aura.instanceId, "battlefield", "top", { controllerId: aura.ownerId });
        log(g, null, `${cardName(g, sword)} revient du cimetière sur le champ de bataille.`);
        attachByEffect(g, sword, { kind: "card", card: host });
        break;
      }
      // 303.4i : une Aura qui ne peut pas enchanter ce permanent (« Enchant », protection) reste au cimetière.
      const data = g.cardData[aura.cardId];
      const spec = auraTarget(currentTypeLine(g, aura), data?.faces?.[aura.faceIndex]?.oracleText ?? data?.oracleText ?? "");
      if (!spec?.permanent || !matchesPermanent(g, host, spec.permanent, aura.ownerId) || protectedFromObject(g, host, aura) || attacheInterdite(g, host, aura)) break;
      const back = moveCardTo(g, aura.instanceId, "battlefield", "top", { controllerId: aura.ownerId });
      back.attachedTo = host.instanceId;
      emitAttache(g, back);
      back.timestamp = nextTimestamp(g);
      log(g, null, `${cardName(g, back)} revient sur le champ de bataille, attachée à ${cardName(g, host)}.`);
      break;
    }
    case "returnLinkedExile": {
      // Mechtitan : les cartes exilées avec la Véhicule (hors elle-même) reviennent engagées sous le contrôle de leur propriétaire.
      const link = ability?.exileLink ?? self?.exileLink;
      if (!link) break;
      for (const other of Object.values(g.cards)) {
        if (other.zone !== "exile" || other.exiledWith !== link || other.instanceId === link) continue;
        const back = moveCardTo(g, other.instanceId, "battlefield", "top", { controllerId: other.ownerId });
        back.tapped = true;
        log(g, null, `${cardName(g, back)} revient sur le champ de bataille engagé(e), sous le contrôle de son propriétaire.`);
      }
      break;
    }
    case "returnAllExiledWith": {
      // Admonition Angel, Trove Warden : les cartes exilées avec la source reviennent sous le contrôle de leur propriétaire (610.3).
      const src = ability?.sourceId ?? source.instanceId;
      for (const other of Object.values(g.cards)) {
        if (other.zone !== "exile" || other.exiledWith !== src || other.isToken) continue;
        if (effect.permanentsOnly && !RE_TYPE_PERMANENT.test(g.cardData[other.cardId]?.faces?.[0]?.typeLine ?? g.cardData[other.cardId]?.typeLine ?? "")) continue;
        if (effect.mesCreatures && (other.ownerId !== caster.id || !/\bCreature\b/.test(g.cardData[other.cardId]?.faces?.[0]?.typeLine ?? g.cardData[other.cardId]?.typeLine ?? ""))) continue;
        const back = moveCardTo(g, other.instanceId, "battlefield", "top", { controllerId: other.ownerId });
        log(g, null, `${cardName(g, back)} revient sur le champ de bataille sous le contrôle de son propriétaire.`);
      }
      break;
    }
    case "returnExiledWith": {
      // Mysterious Limousine : les autres cartes exilées par la source reviennent si une créature vient d'être exilée.
      if (!state.exiledWithSource || !ability) break;
      const newest = state.lastExiled?.id;
      for (const other of Object.values(g.cards)) {
        if (other.zone !== "exile" || other.exiledUntilLeaves !== ability.sourceId || other.instanceId === newest) continue;
        const back = moveCardTo(g, other.instanceId, "battlefield", "top", { controllerId: other.ownerId });
        log(g, null, `${cardName(g, back)} revient sur le champ de bataille sous le contrôle de son propriétaire.`);
      }
      break;
    }
    case "chooseParity":
      break;
    case "bounceWithAuras": {
      const c = card(effect.target);
      if (!c || c.zone !== "battlefield") break;
      const auras = g.turnOrder.flatMap((p) => g.players[p]!.zones.battlefield).map((id) => g.cards[id]!).filter((a) => a.attachedTo === c.instanceId && matchesPermanent(g, a, effect.auras, caster.id));
      // Toutes ensemble (608.2c) : les Auras d'abord, sinon elles tomberaient au cimetière en même temps que leur hôte part.
      for (const x of [...auras, c]) {
        const live = g.cards[x.instanceId];
        if (!live || live.zone !== "battlefield") continue;
        const name = cardName(g, live);
        moveCardTo(g, live.instanceId, "hand", "top");
        log(g, null, `${name} retourne dans la main de son propriétaire.`);
      }
      break;
    }
    case "bounceWithSame": {
      // 608.2b : la cible illégale, rien ne se passe ; les autres permanents sont comparés à elle telle qu'elle est encore sur le champ de bataille.
      const c = card(effect.target);
      if (!c || c.zone !== "battlefield") break;
      // 708.2 : un permanent face cachée n'a ni nom ni coût (valeur de mana 0).
      const key = (x: CardInstance) => (effect.same === "name" ? (x.faceDown ? `#${x.instanceId}` : (g.cardData[x.cardId]?.name ?? "")) : String(x.faceDown ? 0 : (g.cardData[x.cardId]?.manaValue ?? 0)));
      const ref = key(c);
      const others = allMatching(effect.filter).filter((x) => x.instanceId !== c.instanceId && key(x) === ref);
      for (const x of [c, ...others]) {
        const live = g.cards[x.instanceId];
        if (!live || live.zone !== "battlefield") continue;
        const name = cardName(g, live);
        moveCardTo(g, live.instanceId, "hand", "top");
        log(g, null, `${name} retourne dans la main de son propriétaire.`);
      }
      break;
    }
    case "bounceAll": {
      // Zimone's Hypothesis : la parité choisie (zéro est pair) ; une force négative est paire ou impaire selon sa valeur absolue.
      const parity = effect.parityOf !== undefined ? (source.choices?.[effect.parityOf]?.[0] ?? "") : undefined;
      if (parity !== undefined) log(g, null, `${caster.name} choisit ${/Impair/.test(parity) ? "impair" : "pair"}.`);
      const owner = effect.player !== undefined ? (legal[effect.player] ? player(effect.player) : undefined) : undefined;
      if (effect.player !== undefined && !owner) break;
      for (const listed of allMatching(effect.filter).filter((x) => !owner || x.controllerId === owner.id)) {
        // Relu à chaque tour : un objet déjà parti (Aura-jeton tombée avec son hôte) est sauté (#500).
        const c = g.cards[listed.instanceId];
        if (!c || c.zone !== "battlefield") continue;
        if (effect.exceptSelf && c.instanceId === (ability?.sourceId ?? source.instanceId)) continue;
        if (parity !== undefined && (Math.abs(creatureStats(g, c).power) % 2 === 1) !== /Impair/.test(parity)) continue;
        const name = cardName(g, c);
        moveCardTo(g, c.instanceId, "hand", "top");
        log(g, null, `${name} retourne dans la main de son propriétaire.`);
      }
      break;
    }
    case "allToLibrary": {
      // 401.4 : chaque propriétaire range les cartes qui vont dans sa bibliothèque ; l'ordre choisi va de la plus haute à la plus basse.
      const victim = effect.player !== undefined ? (legal[effect.player] ? player(effect.player) : undefined) : undefined;
      if (effect.player !== undefined && !victim) break;
      const doomed = allMatching(effect.filter).filter((c) => !victim || c.controllerId === victim.id);
      for (const pid of g.turnOrder) {
        const mine = doomed.filter((c) => c.ownerId === pid).map((c) => c.instanceId);
        if (mine.length === 0) continue;
        const where = effect.position === "top" ? "au-dessus" : "au-dessous";
        const ordered = askOrderByChoice(g, pid, mine, `Cartes mises ${where} de ta bibliothèque`);
        const names = ordered.map((id) => cardName(g, g.cards[id]!));
        for (const id of effect.position === "top" ? [...ordered].reverse() : ordered) if (g.cards[id]?.zone === "battlefield") moveCardTo(g, id, "library", effect.position);
        log(g, null, `${names.join(", ")} ${mine.length > 1 ? "sont mis" : "est mis"} ${where} de la bibliothèque de ${g.players[pid]!.name}.`);
      }
      break;
    }
    case "exileAll": {
      // 610.3b : la source est déjà partie, rien n'est exilé.
      if (effect.untilLeaves && g.cards[ability?.sourceId ?? ""]?.zone !== "battlefield") break;
      // Everything Comes to Dust : les créatures qui partagent un type avec une créature qui a convoqué le sort restent ; tout part en même temps.
      const convokers = source.convokedBy ?? [];
      const keep = (c: CardInstance) => effect.exceptConvokedTypes && convokers.some((k) => sharesCreatureType({ typeLine: currentTypeLine(g, c), oracleText: g.cardData[c.cardId]?.oracleText ?? "" }, k));
      const hit = new Map<string, CardInstance>();
      const spared = new Set(effect.exceptLastObjects && state.lastObjectsEffect === state.current - 1 ? state.lastObjects : []);
      const chez = effect.player === undefined ? undefined : player(effect.player);
      if (effect.player !== undefined && !chez) break;
      for (const c of allMatching(effect.filter)) if ((!chez || c.controllerId === chez.id) && !keep(c) && !spared.has(c.instanceId)) hit.set(c.instanceId, c);
      for (const f of effect.also ?? []) for (const c of allMatching(f)) hit.set(c.instanceId, c);
      if (effect.exceptSelf) hit.delete(ability?.sourceId ?? source.instanceId);
      state.exiledPower = {};
      for (const c of hit.values()) if (c.zone === "battlefield" && isCreature(g, c)) state.exiledPower[c.controllerId] = (state.exiledPower[c.controllerId] ?? 0) + creatureStats(g, c).power;
      for (const listed of hit.values()) {
        // Relu à chaque tour : l'hôte exilé avant elle a fait tomber une Aura-jeton, qui a cessé d'exister (704.5m, 111.7) (#500).
        const c = g.cards[listed.instanceId];
        if (!c || c.zone !== "battlefield") continue;
        const name = cardName(g, c);
        const moved = moveCardTo(g, c.instanceId, "exile", "top");
        // Heartless Conscription : « For each card exiled this way, you may play that card … ».
        if (moved.zone === "exile" && !moved.isToken) state.exiledThisWay.push(moved.instanceId);
        // Wall of Nets : « return all cards exiled with it » (607.2a).
        if (ability && moved.zone === "exile") editCardOf(g, moved).exiledWith = ability.sourceId;
        // Deputy of Detention, Banishment : « until ~ leaves the battlefield » (610.3).
        if (effect.untilLeaves && ability && moved.zone === "exile" && !moved.isToken) editCardOf(g, moved).exiledUntilLeaves = ability.sourceId;
        log(g, null, `${name} est exilé(e).`);
      }
      break;
    }
    case "phaseOutAttached": {
      const host = self?.attachedTo ? g.cards[self.attachedTo] : undefined;
      if (host?.zone === "battlefield") phaseOut(g, [host]);
      break;
    }
    case "phaseOutSelf": {
      if (self?.zone === "battlefield") phaseOut(g, [self]);
      break;
    }
    case "phaseOut": {
      if (effect.fromIndex) {
        const list = targets.flatMap((tgt, i) => (depuis(targets, i, effect.target) && legal[i] && tgt.kind === "card" && g.cards[tgt.id]?.zone === "battlefield" ? [g.cards[tgt.id]!] : []));
        if (list.length > 0) phaseOut(g, list);
        break;
      }
      const c = card(effect.target);
      if (c?.zone !== "battlefield") break;
      const holder = ability ? g.cards[ability.sourceId] : undefined;
      phaseOut(g, [c]);
      // Durée tenue par la source (The Moment, The Pandorica) ; si la source est déjà partie (ou dégagée), la durée est déjà finie.
      if (effect.until && holder && (c.zone as string) === "phasedOut") {
        c.phasedUntil = { sourceId: holder.instanceId, ...(effect.engageAuRetour ? { engager: true as const } : {}), ...(effect.until === "tapped" ? { whileTapped: true } : effect.until === "control" ? { controlee: caster.id } : {}) };
        releasePhased(g, holder);
      }
      break;
    }
    case "phaseOutProliferated": {
      // « that had a counter put on them this way » : pas ceux dont le marqueur a été empêché ou remplacé par rien (Solemnity, Vorinclex).
      const list = (source.choices?.[effects.indexOf(effect)] ?? []).flatMap((id) => (state.proliferes?.includes(id) && g.cards[id]?.zone === "battlefield" ? [g.cards[id]!] : []));
      if (list.length > 0) phaseOut(g, list);
      break;
    }
    case "exileChosenOwn": {
      const holder = ability ? g.cards[ability.sourceId] : source;
      for (const id of source.choices?.[effects.indexOf(effect)] ?? []) {
        const c = g.cards[id];
        if (!c || c.zone !== "battlefield") continue;
        const moved = moveCardTo(g, id, "exile", "top");
        state.lastExiled = { id: moved.instanceId, zone: "exile" };
        if (moved.zone === "exile") noteObject(moved.instanceId);
        if (holder) moved.exiledWith = holder.instanceId;
        log(g, null, `${caster.name} exile ${cardName(g, moved)}${effect.untilLeaves ? ` jusqu'à ce que ${holder ? cardName(g, holder) : sourceName} quitte le champ de bataille` : ""}.`);
        // 610.3c : si la source est déjà partie, la carte revient aussitôt.
        if (effect.untilLeaves && holder) {
          if (holder.zone === "battlefield") moved.exiledUntilLeaves = holder.instanceId;
          else moveCardTo(g, id, "battlefield", "top", { controllerId: moved.ownerId });
        }
      }
      break;
    }
    case "phaseOutAll": {
      const ofPlayer = effect.ofTarget !== undefined ? player(effect.ofTarget) : undefined;
      if (effect.ofTarget !== undefined && !ofPlayer) break;
      const list = allMatching(effect.filter).filter((c) => !ofPlayer || c.controllerId === ofPlayer.id);
      const holder = ability ? g.cards[ability.sourceId] : undefined;
      phaseOut(g, list);
      const gone = list.filter((c) => c.zone === "phasedOut");
      if (effect.until && holder) {
        for (const c of gone) c.phasedUntil = { sourceId: holder.instanceId };
      }
      // Out of Time : un marqueur par créature mise hors phase ainsi.
      if (effect.countersPerPhased && holder?.zone === "battlefield" && gone.length > 0) addCounters(g, holder, effect.countersPerPhased, gone.length);
      if (effect.until && holder) releasePhased(g, holder);
      break;
    }
    case "returnEventCard": {
      const id = state.sourceExilee ?? (effect.exilee ? undefined : ability?.eventCardId) ?? state.lastExiled?.id;
      const back = id ? g.cards[id] : undefined;
      // La carte doit être restée là où l'événement l'a mise (sinon c'est un nouvel objet, règle 400.7).
      if (!back || back.zone !== (state.sourceExilee ? "exile" : ability?.eventCardId && !effect.exilee ? ability.eventZone : state.lastExiled?.zone) || back.ability) break;
      if (effect.siType && !hasCreatureType(g, back, effect.siType)) break;
      const controllerId = effect.owner ? back.ownerId : caster.id;
      // Harold and Bob : l'Aura revient attachée à un permanent qui convient (303.4g : sans hôte légal, elle reste au cimetière).
      let auraHost: CardInstance | undefined;
      if (effect.asAura) {
        const hosts = g.players[controllerId]!.zones.battlefield.map((hid) => g.cards[hid]!).filter((h) => matchesPermanent(g, h, effect.asAura!.enchant, controllerId));
        if (hosts.length === 0) break;
        const pick = hosts.length === 1 ? hosts[0]!.instanceId : askReplacementChoice(controllerId, `${sourceName} : quel permanent enchanter ?`, hosts.map((h) => ({ id: h.instanceId, label: cardName(g, h) })), hosts[0]!.instanceId);
        auraHost = g.cards[pick];
      }
      // 712.14a : une carte à deux faces mise sur le champ de bataille « transformée » arrive face arrière visible.
      const transformed = effect.transformed && g.cardData[back.cardId]?.faces?.length === 2;
      // Homura : « return it to the battlefield flipped » (710) ; une copie ou un jeton sans moitié à basculer revient tel quel.
      if (transformed || (effect.bascule && estABascule(g.cardData[back.cardId]))) back.faceIndex = 1;
      const name = cardName(g, back);
      const returned = moveCardTo(g, back.instanceId, "battlefield", "top", { controllerId, tapped: effect.tapped, ...(effect.faceDown ? { faceDown: true, ...(effect.faceDownAs ? { faceDownAs: effect.faceDownAs } : {}) } : {}) });
      // 708.5 : le contrôleur d'un permanent face cachée peut le regarder.
      if (effect.faceDown && returned.zone === "battlefield") returned.revealedTo = [controllerId];
      log(g, null, effect.faceDown ? `${name} revient sur le champ de bataille face cachée${effect.faceDownAs?.notCreature ? ` (terrain ${effect.faceDownAs.subtypes.join(" ")})` : ""} sous le contrôle de ${g.players[controllerId]!.name}.` : `${name} revient sur le champ de bataille${effect.tapped ? " engagé(e)" : ""}${transformed ? " et transformé(e)" : ""} sous le contrôle de ${g.players[controllerId]!.name}.`);
      if (effect.setCreatureTypes && returned.zone === "battlefield") {
        addContinuousEffect(g, { layer: 4, duration: { type: "forever" }, affected: [returned.instanceId], mod: { kind: "addSubtypes", subtypes: effect.setCreatureTypes, ...(effect.inAddition ? {} : { replaceCreatureTypes: true }) } });
      }
      if (effect.asAura && auraHost && returned.zone === "battlefield") {
        const aura = editCardOf(g, returned);
        aura.attachedTo = auraHost.instanceId;
        emitAttache(g, aura);
        addContinuousEffect(g, { layer: 4, duration: { type: "forever" }, affected: [aura.instanceId], mod: { kind: "setCardTypes", types: ["Enchantment"] } });
        addContinuousEffect(g, { layer: 4, duration: { type: "forever" }, affected: [aura.instanceId], mod: { kind: "addSubtypes", subtypes: ["Aura"] } });
        addContinuousEffect(g, { layer: 6, duration: { type: "forever" }, affected: [aura.instanceId], mod: { kind: "loseAllAbilities" } });
        if (effect.asAura.propre) addContinuousEffect(g, { layer: 6, duration: { type: "forever" }, affected: [aura.instanceId], mod: { kind: "ability", text: effect.asAura.grant } });
        else addContinuousEffect(g, { layer: 6, duration: { type: "source" }, sourceId: aura.instanceId, affected: [auraHost.instanceId], mod: { kind: "ability", text: effect.asAura.grant } });
        log(g, null, `${cardName(g, aura)} est maintenant une Aura qui enchante ${cardName(g, auraHost)}.`);
      }
      if (effect.setTypes && returned.zone === "battlefield") {
        addContinuousEffect(g, { layer: 4, duration: { type: "forever" }, affected: [returned.instanceId], mod: { kind: "setCardTypes", types: effect.setTypes } });
      }
      // Résurrection, persistance : elle revient avec un marqueur (posé à l'arrivée, avant toute action d'état).
      if (effect.counters && returned.zone === "battlefield") {
        const n = addCounters(g, returned, effect.counters.kind, effect.counters.count);
        if (n > 0) log(g, null, `${cardName(g, returned)} reçoit ${plural(n, `marqueur ${counterLabel(effect.counters.kind)}`, `marqueurs ${counterLabel(effect.counters.kind)}`)}.`);
      }
      break;
    }
    case "abandonScheme": {
      if (effect.atEndOfCombat) {
        const id = ability?.sourceId ?? source.instanceId;
        (g.delayedTriggers ??= []).push({ text: "At end of combat, abandon ~.", sourceId: id, controllerId: caster.id, cardId: id, step: "endCombat", playerId: g.turn.activePlayerId });
        log(g, null, `${sourceName} sera abandonnée à la fin du combat.`);
        break;
      }
      // 701.33 : seule une machination « Ongoing » face visible peut être abandonnée ; « If you do » (`ifPaid`) suit.
      if (abandonScheme(g, ability?.sourceId ?? source.instanceId)) {
        state.paid = true;
        state.optionalDone = true;
      }
      break;
    }
    case "setSchemeAgain":
      if (ability?.eventCardId) setSchemeInMotionAgain(g, ability.eventCardId);
      break;
    case "tripleNextScheme":
      caster.tripleSchemes = (caster.tripleSchemes ?? 0) + 1;
      log(g, null, `La prochaine fois que ${caster.name} mettrait une machination en marche, il en mettra trois à la place (${sourceName}).`);
      break;
    case "sacrificeSelf": {
      const self2 = ability ? g.cards[ability.sourceId] : undefined;
      if (self2?.zone === "battlefield") {
        const name = cardName(g, self2);
        const victim = self2.controllerId;
        // Magmasaur : « sacrifice ~ and it deals damage equal to the number of +1/+1 counters on it » : dernière information connue (608.2h).
        if (ability && !ability.sourceCounters) ability.sourceCounters = { ...self2.counters };
        const forme = isCreature(g, self2) ? sacrificedInfo(g, self2) : undefined;
        if (!sacrificePermanent(g, self2)) break;
        // Spinal Embrace : « the sacrificed creature's toughness », lue avant le sacrifice (608.2h).
        if (forme) state.sacrificedStats ??= forme;
        state.paid = true;
        // « If you do » (Marit Lage's Slumber) : la suite marquée `ifPaid` a lieu.
        state.optionalDone = true;
        log(g, null, `${g.players[victim]?.name ?? caster.name} sacrifie ${name}.`);
        // Bronze Bombshell : « If the player does, ~ deals 7 damage to the player. »
        if (effect.thenDamage) state.dealt += dealDamage(g, name, { kind: "player", id: victim }, effect.thenDamage, damageFrom);
      }
      break;
    }
    case "exileGraveyards":
      for (const id of g.turnOrder) {
        const p = g.players[id]!;
        for (const cid of [...p.zones.graveyard]) {
          const moved = moveCardTo(g, cid, "exile", "top");
          if (ability && moved.zone === "exile") moved.exiledWith = ability.sourceId;
        }
      }
      log(g, null, "Tous les cimetières sont exilés.");
      break;
    case "sacrificeTarget": {
      // 701.21a : on ne sacrifie qu'un permanent qu'on contrôle ; une cible devenue illégale n'est pas touchée (608.2b).
      const t = targets[effect.target];
      const c = legal[effect.target] && t?.kind === "card" ? g.cards[t.id] : undefined;
      if (c?.zone === "battlefield" && c.controllerId === caster.id) sacrificePermanent(g, c);
      break;
    }
    case "playerGraveyardChoose":
      // Chaque joueur touché choisit lui-même la carte de son cimetière (608.2d).
      for (const p of whoOf(effect.who)) {
        const options = p.zones.graveyard.filter((id) => typeLineMatches(currentTypeLine(g, g.cards[id]!), effect.types));
        if (options.length === 0) continue;
        const pick = options.length === 1 ? options[0]! : askReplacementChoice(p.id, `${sourceName} : choisis la carte de ton cimetière à ${effect.to === "exile" ? "exiler" : "reprendre en main"}`, options.map((id) => ({ id, label: cardName(g, g.cards[id]!) })), options[0]!);
        const name = cardName(g, g.cards[pick]!);
        const moved = moveCardTo(g, pick, effect.to, "top");
        if (effect.to === "exile" && moved.zone === "exile") {
          if (ability) moved.exiledWith = ability.sourceId;
          state.exiledThisWay.push(moved.instanceId);
        }
        log(g, null, `${p.name} ${effect.to === "exile" ? "exile" : "reprend"} ${name} de son cimetière.`);
      }
      break;
    case "graveyardPick": {
      // Choix à la résolution (608.2d) : chaque joueur concerné choisit lui-même, dans son cimetière (`own`) ou dans n'importe lequel ; `all` : toutes les cartes qui conviennent.
      const spec: TargetSpec = { label: graveyardLabel(effect.filter), graveyard: effect.filter };
      const choosers = effect.who === undefined ? [caster] : whoOf(effect.who);
      const melanges = new Set<string>();
      for (const p of choosers) {
        const pool = () => (effect.own ? [p] : effect.from ? whoOf(effect.from) : g.turnOrder.map((id) => g.players[id]!))
          .flatMap((pl) => pl.zones.graveyard)
          .filter((id) => g.cards[id]?.zone === "graveyard" && isLegalTarget(g, spec, { kind: "card", id }, p.id, source.instanceId));
        let chosen: string[] = [];
        if (effect.all) chosen = pool();
        else {
          for (let i = 0; i < effect.count; i++) {
            const options = pool().filter((id) => !chosen.includes(id));
            if (options.length === 0) break;
            const verbe = effect.to === "exile" ? "exiler" : effect.to === "hand" ? "reprendre en main" : "mettre sur le champ de bataille";
            if (options.length === 1 && !effect.upTo) { chosen.push(options[0]!); continue; }
            const choix = askReplacementChoice(p.id, `${sourceName} : choisis la carte à ${verbe}${effect.count > 1 ? ` (${i + 1}/${effect.count})` : ""}`,
              [...options.map((id) => ({ id, label: `${cardName(g, g.cards[id]!)} (${g.players[g.cards[id]!.ownerId]!.name})` })), ...(effect.upTo ? [{ id: "aucune", label: "Aucune" }] : [])], options[0]!);
            if (choix === "aucune") break;
            chosen.push(choix);
          }
        }
        const noms: string[] = [];
        for (const id of chosen) {
          const c = g.cards[id];
          if (!c || c.zone !== "graveyard") continue;
          const name = cardName(g, c);
          if (effect.to === "battlefield") {
            const entered = moveCardTo(g, id, "battlefield", "top", { controllerId: effect.yourControl ? caster.id : effect.own ? p.id : c.ownerId, ...(effect.tapped ? { tapped: true } : {}) });
            if (entered.zone === "battlefield") {
              noteObject(entered.instanceId);
              if (effect.exileSiPart) entered.exileIfLeavesBattlefield = true;
              if (effect.counters && addCounters(g, entered, effect.counters.kind, effect.counters.n) > 0) (state.counteredThisWay ??= []).push({ id: entered.instanceId, kind: effect.counters.kind, by: entered.controllerId });
            }
          } else {
            const moved = moveCardTo(g, id, effect.to, "top");
            if (effect.to === "library") melanges.add(c.ownerId);
            if (effect.to === "exile" && moved.zone === "exile") {
              if (ability) moved.exiledWith = ability.sourceId;
              state.exiledThisWay.push(moved.instanceId);
            }
          }
          noms.push(name);
        }
        if (noms.length > 0) state.optionalDone = true;
        if (noms.length > 0) log(g, null, `${p.name} ${effect.to === "exile" ? "exile" : effect.to === "hand" ? "reprend en main" : effect.to === "library" ? "mélange dans la bibliothèque de son propriétaire" : "met sur le champ de bataille"} ${noms.join(", ")} (cimetière).`);
        for (const id of melanges) {
          shuffleLibrary(g, g.players[id]!);
          log(g, null, `${g.players[id]!.name} mélange sa bibliothèque.`);
        }
        melanges.clear();
      }
      break;
    }
    case "exiledToGraveyard": {
      const t = legal[effect.target] ? card(effect.target) : undefined;
      if (!t || t.zone !== "exile") break;
      const name = cardName(g, t);
      const moved = moveCardTo(g, t.instanceId, "graveyard", "top");
      log(g, null, `${name} passe de l'exil au cimetière de ${g.players[moved.ownerId]!.name} (${sourceName}).`);
      break;
    }
    case "returnExiledToGraveyard": {
      const holder = ability?.sourceId ?? source.instanceId;
      const ids = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.exile).filter((id) => g.cards[id]?.exiledWith === holder && !(effect.other && state.exiledThisWay.includes(id)));
      for (const id of ids) {
        const name = cardName(g, g.cards[id]!);
        moveCardTo(g, id, "graveyard", "top");
        log(g, null, `${name} retourne de l'exil au cimetière de son propriétaire.`);
      }
      break;
    }
    case "exileToGraveyard": {
      // Ulamog's Reclaimer : « put a card an opponent owns from exile into that player's graveyard » (face visible, 406.3 ; le propriétaire de la carte reçoit la carte).
      const chosen: string[] = [];
      for (let i = 0; i < effect.count; i++) {
        const options = g.turnOrder.filter((id) => id !== caster.id && !areTeammates(g, id, caster.id)).flatMap((id) => g.players[id]!.zones.exile)
          .filter((id) => !chosen.includes(id) && !g.cards[id]!.faceDown && !g.cards[id]!.isToken);
        if (options.length === 0) break;
        const pick = options.length === 1 ? options[0]! : askReplacementChoice(caster.id, `${sourceName} : choisis une carte exilée d'un adversaire à mettre dans son cimetière (${i + 1}/${effect.count})`, options.map((id) => ({ id, label: `${cardName(g, g.cards[id]!)} (${g.players[g.cards[id]!.ownerId]!.name})` })), options[0]!);
        chosen.push(pick);
      }
      // « Two cards » : tout ou rien (« If you do » suppose que les deux cartes ont changé de zone).
      if (chosen.length < effect.count) break;
      for (const id of chosen) {
        const c = g.cards[id]!;
        moveCardTo(g, id, "graveyard", "top");
        log(g, null, `${cardName(g, c)} passe de l'exil au cimetière de ${g.players[c.ownerId]!.name} (${sourceName}).`);
      }
      state.optionalDone = true;
      break;
    }
    case "exileGraveyard":
      for (const p of whoOf(effect.who)) {
        const n = p.zones.graveyard.length;
        // Death in Heaven : « exiled with this enchantment » (607.2a) : les cartes exilées par la capacité d'un permanent lui sont liées.
        for (const cid of [...p.zones.graveyard]) {
          const moved = moveCardTo(g, cid, "exile", "top");
          if (ability && moved.zone === "exile") moved.exiledWith = ability.sourceId;
          if (moved.zone === "exile") state.exiledThisWay.push(moved.instanceId);
        }
        log(g, null, `Le cimetière de ${p.name} est exilé (${plural(n, "carte")}).`);
      }
      break;
    case "faceDownBattlefield": {
      // 708 : face cachée, sous le contrôle du contrôleur de l'effet ; il peut la regarder (708.5). Seules les cartes de créature, sauf pour « the top N cards ».
      const isCreatureCard = (id: string) => /\bCreature\b/.test(g.cardData[g.cards[id]!.cardId]?.faces?.[0]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? "");
      let ids: string[] = [];
      if (effect.from === "event") {
        const e = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
        if (e && (e.zone === "graveyard" || e.zone === "exile")) ids = [e.instanceId];
      } else if (effect.from === "milledThisWay") {
        ids = (state.moves[state.current - 1] ?? []).filter((r) => r.from === "library" && r.to === "graveyard").map((r) => r.cardId).filter((id) => g.cards[id]?.zone === "graveyard" && isCreatureCard(id));
      } else if (effect.from === "exiledWith") {
        const holder = ability?.sourceId ?? source.instanceId;
        ids = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.exile).filter((id) => g.cards[id]!.exiledWith === holder && isCreatureCard(id));
      } else if (eventPlayer && !eventPlayer.hasConceded) ids = eventPlayer.zones.library.slice(0, effect.from.top);
      const names: string[] = [];
      for (const id of ids) {
        const moved = moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id, faceDown: true, ...(effect.as ? { faceDownAs: effect.as } : {}), ...(effect.tapped ? { tapped: true } : {}) });
        if (moved.zone === "battlefield") names.push(moved.instanceId);
      }
      if (names.length > 0) log(g, null, `${caster.name} met ${plural(names.length, "carte")} sur le champ de bataille face cachée${effect.tapped ? " et engagée(s)" : ""}${effect.as ? ` (créature${effect.as.types.includes("Artifact") ? "-artefact" : ""} ${effect.as.subtypes.join(" ")} ${effect.as.power}/${effect.as.toughness})` : ""}.`);
      break;
    }
    case "turnFaceDown": {
      // Cyber Conversion : retournée face cachée sur place (708.2) ; une carte double face ne peut pas l'être (711.? : elle reste face visible).
      let c = card(effect.target);
      if (!c || c.zone !== "battlefield" || c.faceDown) break;
      // 712.16 : un permanent double face (transformable ou modal : une image par face) ne peut pas être retourné face cachée.
      // Une copie d'une carte double face n'en est pas une : ce sont les faces de la carte elle-même qui comptent.
      const faces = g.cardData[c.copyBaseId ?? c.cardId]?.faces;
      if (c.cardId.startsWith("meld:") || isMeldCard(g.cardData[c.copyBaseId ?? c.cardId]?.name)) break;
      if (faces && faces.length === 2 && !estABascule(g.cardData[c.copyBaseId ?? c.cardId]) && (faces.some((f) => f.image) || faces[1]!.manaCost === "")) break;
      const name = cardName(g, c);
      c = editCardOf(g, c);
      c.faceDown = true;
      finDeCopieFaceCachee(c);
      if (effect.as) c.faceDownAs = effect.as;
      c.revealedTo = [c.controllerId];
      log(g, null, `${name} est retournée face cachée${effect.as ? ` : c'est une créature${effect.as.types.includes("Artifact") ? "-artefact" : ""} ${effect.as.subtypes.join(" ")} ${effect.as.power}/${effect.as.toughness}` : ""}.`);
      break;
    }
    case "selfToLibraryBottom": {
      if (source.zone === "stack" && !source.ability) {
        const owner = g.players[source.ownerId]!;
        moveCardTo(g, source.instanceId, "library", "bottom");
        log(g, null, `${cardName(g, source)} va au fond de la bibliothèque de ${owner.name}.`);
      }
      break;
    }
    case "bounceOwnChoose": {
      for (const id of source.choices?.[effects.indexOf(effect)] ?? []) {
        const c = g.cards[id];
        if (!c || c.zone !== "battlefield" || c.controllerId !== caster.id) continue;
        const name = cardName(g, c);
        moveCardTo(g, c.instanceId, "hand", "top");
        log(g, null, `${caster.name} renvoie ${name} dans la main de son propriétaire.`);
        // Temur Sabertooth : « You may return another creature you control … If you do, … ».
        if (effect.optional) state.paid = state.optionalDone = true;
      }
      break;
    }
    case "returnChoose": {
      const chosen = (source.choices?.[effects.indexOf(effect)] ?? []).filter((id) => g.cards[id]?.zone === "graveyard" && g.cards[id]!.ownerId === caster.id);
      // Temporal Conqueror : « If you can't, … » : le retour est obligatoire, ne rien reprendre c'est ne pas pouvoir.
      state.impossible = chosen.length === 0 ? [caster.id] : [];
      for (const id of chosen) {
        const name = cardName(g, g.cards[id]!);
        if (effect.to === "battlefield") {
          moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id, ...(effect.tapped ? { tapped: true } : {}) });
          log(g, null, `${caster.name} remet ${name} de son cimetière sur le champ de bataille${effect.tapped ? " engagé(e)" : ""}.`);
          continue;
        }
        moveCardTo(g, id, "hand", "top");
        log(g, null, `${caster.name} reprend ${name} de son cimetière.`);
      }
      if (chosen.length === 0 && effect.orDraw) {
        drawCards(g, caster, 1);
        log(g, null, `${caster.name} n'a rien à reprendre : il pioche une carte.`);
      }
      break;
    }
    case "regenerate": {
      if (effect.filter) {
        for (const c of allMatching(effect.filter)) {
          if (c.zone !== "battlefield") continue;
          editCardOf(g, c).regenerationShield = true;
          log(g, null, `${cardName(g, c)} recevra un bouclier de régénération jusqu'à la fin du tour.`);
        }
        break;
      }
      let src = effect.event && ability?.eventCardId ? g.cards[ability.eventCardId] : effect.target !== undefined ? card(effect.target) : self && self.zone === "battlefield" ? self : undefined;
      if (!src || src.zone !== "battlefield") break;
      src = editCardOf(g, src);
      src.regenerationShield = true;
      log(g, null, `${cardName(g, src)} recevra un bouclier de régénération jusqu'à la fin du tour.`);
      break;
    }
    case "sacrificeMany": {
      state.impossible = [];
      if (effect.suivi) state.optionalDone = false;
      for (const { player: p, seat } of sacrificeOrder(g, effect.who, caster, eventPlayer, targets, legal, source)) {
        if (!sacrifiables(g, caster.id, p.id, p.zones.battlefield).some((id) => matchesPermanent(g, g.cards[id]!, filtreVuDe(effect.filter, caster.id), p.id))) state.impossible.push(p.id);
        for (const id of source.choices?.[sacrificeKey(effects.indexOf(effect), seat)] ?? []) {
          const c = g.cards[id];
          if (!c || c.zone !== "battlefield" || c.controllerId !== p.id) continue;
          const name = cardName(g, c);
          const infos = sacrificedInfo(g, c);
          if (!sacrificePermanent(g, c)) continue;
          state.sacrificedStats = infos;
          if (effect.suivi) state.optionalDone = true;
          log(g, null, `${p.name} sacrifie ${name}.`);
        }
      }
      break;
    }
    case "chooseColorExileOthers": {
      // Chaque joueur choisit une couleur (dans l'ordre du tour, 101.4), puis les permanents qui ne sont ni incolores ni uniquement de la couleur choisie par leur contrôleur sont exilés ensemble.
      const NAMES: Record<string, string> = { W: "blanc", U: "bleu", B: "noir", R: "rouge", G: "vert" };
      const chosen = new Map<PlayerId, string>();
      for (const { player: p } of sacrificeOrder(g, "all", caster, eventPlayer, targets, legal, source)) {
        const seen: Record<string, number> = {};
        for (const id of p.zones.battlefield) for (const col of colorsOf(g, g.cards[id]!)) seen[col] = (seen[col] ?? 0) + 1;
        const best = Object.keys(NAMES).sort((a, b) => (seen[b] ?? 0) - (seen[a] ?? 0))[0]!;
        const color = askReplacementChoice(p.id, `${sourceName} : choisis une couleur`, Object.keys(NAMES).map((k) => ({ id: k, label: NAMES[k]! })), best);
        chosen.set(p.id, color);
        log(g, null, `${p.name} choisit ${NAMES[color]}.`);
      }
      const hit: CardInstance[] = [];
      for (const pid of g.turnOrder) {
        for (const id of g.players[pid]!.zones.battlefield) {
          const c = g.cards[id]!;
          const cols = colorsOf(g, c);
          if (cols.length === 0 || (cols.length === 1 && cols[0] === chosen.get(c.controllerId))) continue;
          hit.push(c);
        }
      }
      for (const listed of hit) {
        const c = g.cards[listed.instanceId];
        if (!c || c.zone !== "battlefield") continue;
        const name = cardName(g, c);
        moveCardTo(g, c.instanceId, "exile", "top");
        log(g, null, `${name} est exilé(e).`);
      }
      break;
    }
    case "sacrificeAll": {
      // La liste est fixée avant de sacrifier (les sacrifices sont simultanés, 701.21a) ; les déclencheurs vont ensuite sur la pile.
      const doomed: { p: PlayerState; c: CardInstance }[] = [];
      for (const { player: p } of sacrificeOrder(g, effect.who, caster, eventPlayer, targets, legal, source)) {
        for (const id of p.zones.battlefield) {
          const c = g.cards[id]!;
          if (matchesPermanent(g, c, effect.filter, p.id)) doomed.push({ p, c });
        }
      }
      // Un même lot de départs : chaque permanent voit partir les autres (603.10a).
      withZoneBatch(g, () => {
        for (const { p, c } of doomed) {
          if (c.zone !== "battlefield") continue;
          const name = cardName(g, c);
          if (sacrificePermanent(g, c)) log(g, null, `${p.name} sacrifie ${name}.`);
        }
      });
      break;
    }
    case "sacrificeChosenType": {
      // World Queller : le contrôleur choisit un type de carte (facultatif), puis chaque joueur choisit un permanent de ce type, dans l'ordre du tour (101.4) ; les sacrifices sont simultanés.
      const order = sacrificeOrder(g, effect.who, caster, eventPlayer, targets, legal, source).map((o) => o.player);
      const types = ["artifact", "battle", "creature", "enchantment", "land", "planeswalker"];
      const ofType = (p: PlayerState, t: string) => p.zones.battlefield.filter((id) => new RegExp(`\\b${t}\\b`, "i").test(currentTypeLine(g, g.cards[id]!)));
      // Le bot : le type où les autres joueurs ont le plus de permanents de plus que lui.
      const score = (t: string) => order.reduce((n, p) => n + (p.id === caster.id ? -1 : 1) * ofType(p, t).length, 0);
      const best = [...types].sort((a, b) => score(b) - score(a))[0]!;
      const pick = askReplacementChoice(caster.id, `${sourceName} : choisis un type de carte`, [...(effect.optional ? [{ id: "none", label: "Aucun" }] : []), ...types.map((t) => ({ id: t, label: TYPE_FR[t] ?? t }))], effect.optional && score(best) <= 0 ? "none" : best);
      if (pick === "none") break;
      log(g, null, `${caster.name} choisit le type ${TYPE_FR[pick] ?? pick}.`);
      const doomed: { p: PlayerState; c: CardInstance }[] = [];
      for (const p of order) {
        const options = sacrifiables(g, caster.id, p.id, ofType(p, pick));
        if (options.length === 0) continue;
        // Recommandé : un jeton, sinon le permanent de plus petite valeur de mana.
        const cheapest = [...options].sort((a, b) => Number(!!g.cards[b]!.isToken) - Number(!!g.cards[a]!.isToken) || (g.cardData[g.cards[a]!.cardId]?.manaValue ?? 0) - (g.cardData[g.cards[b]!.cardId]?.manaValue ?? 0))[0]!;
        const chosen = options.length === 1 ? options[0]! : askReplacementChoice(p.id, `${sourceName} : choisis un permanent (${TYPE_FR[pick] ?? pick}) à sacrifier`, options.map((id) => ({ id, label: cardName(g, g.cards[id]!) })), cheapest);
        doomed.push({ p, c: g.cards[chosen]! });
      }
      withZoneBatch(g, () => {
        for (const { p, c } of doomed) {
          if (c.zone !== "battlefield") continue;
          const name = cardName(g, c);
          if (sacrificePermanent(g, c)) log(g, null, `${p.name} sacrifie ${name}.`);
        }
      });
      break;
    }
    case "sacrificeKeep": {
      if (effect.bounce) {
        const ordre = sacrificeOrder(g, effect.who, caster, eventPlayer, targets, legal, source);
        const kept = new Set(ordre.flatMap(({ seat }) => effect.groups.flatMap((_, gi) => source.choices?.[keepSeatKey(effects.indexOf(effect), seat, gi)] ?? [])));
        const partants = ordre.flatMap(({ player: p }) => p.zones.battlefield.map((id) => g.cards[id]!).filter((c) => matchesPermanent(g, c, effect.pool, p.id) && !kept.has(c.instanceId)));
        withZoneBatch(g, () => {
          for (const c of partants) moveCardTo(g, c.instanceId, "hand", "top");
        });
        if (partants.length > 0) log(g, null, `${partants.map((c) => cardName(g, liveCard(g, c))).join(", ")} ${partants.length > 1 ? "retournent" : "retourne"} dans la main de ${partants.length > 1 ? "leur" : "son"} propriétaire.`);
        break;
      }
      for (const { player: p, seat } of sacrificeOrder(g, effect.who, caster, eventPlayer, targets, legal, source)) {
        const kept = new Set(effect.groups.flatMap((_, gi) => source.choices?.[keepSeatKey(effects.indexOf(effect), seat, gi)] ?? []));
        const doomed = p.zones.battlefield.map((id) => g.cards[id]!).filter((c) => matchesPermanent(g, c, effect.pool, p.id) && !kept.has(c.instanceId));
        // Divine Reckoning : « Destroy the rest » (régénération possible, 701.8).
        if (effect.destroy) {
          for (const c of doomed) destroy(c, false);
          continue;
        }
        const partis: CardInstance[] = [];
        withZoneBatch(g, () => {
          for (const c of doomed) if (sacrificePermanent(g, c)) partis.push(c);
        });
        if (partis.length > 0) log(g, null, `${p.name} sacrifie ${partis.map((c) => cardName(g, liveCard(g, c))).join(", ")}.`);
      }
      break;
    }
    case "defenderSacrifices": {
      for (const id of source.choices?.[effects.indexOf(effect)] ?? []) {
        const c = g.cards[id];
        if (!c || c.zone !== "battlefield") continue;
        const name = cardName(g, c);
        const who = g.players[c.controllerId]!.name;
        if (sacrificePermanent(g, c)) log(g, null, `${who} sacrifie ${name}.`);
      }
      break;
    }
    case "counterChoose": {
      // Find // Finality : le contrôleur choisit parmi les permanents qui conviennent, à la résolution (il peut aussi n'en choisir aucun si « may »).
      const options = allMatching(effect.filter).filter((c) => c.controllerId === caster.id);
      if (options.length === 0) break;
      const none = { id: "none", label: "Aucune créature" };
      const picks = [...(effect.optional ? [none] : []), ...options.map((c) => ({ id: c.instanceId, label: cardName(g, c) }))];
      const pick = picks.length === 1 ? picks[0]!.id : askReplacementChoice(caster.id, `${sourceName} : sur quelle créature mettre ${plural(effect.count, `marqueur ${counterLabel(effect.kind)}`, `marqueurs ${counterLabel(effect.kind)}`)} ?`, picks, options[0]!.instanceId);
      const chosen = options.find((c) => c.instanceId === pick);
      if (chosen && addCounters(g, chosen, effect.kind, effect.count) > 0) {
        (state.counteredThisWay ??= []).push({ id: chosen.instanceId, kind: effect.kind });
        // My Followers Ascend : « … on a creature you control and it gains flying … » : « it » est la créature choisie (`pumpEvent` suivant).
        noteObject(chosen.instanceId);
        log(g, null, `${cardName(g, chosen)} reçoit ${plural(effect.count, `marqueur ${counterLabel(effect.kind)}`, `marqueurs ${counterLabel(effect.kind)}`)}.`);
      }
      break;
    }
    case "counterTarget":
    case "counterAll": {
      // Collective Effort : « each creature target player controls » (la cible joueur choisie, encore légale).
      const owner = effect.type === "counterAll" && effect.player !== undefined ? (legal[effect.player] ? player(effect.player) : undefined) : undefined;
      const list =
        effect.type === "counterTarget"
          ? (effect.each ? rangsDepuis(targets, effect.target).map((i) => card(i)) : [card(effect.target)]).filter((c): c is CardInstance => !!c && (c.zone === "battlefield" || (c.zone === "exile" && !c.isToken && state.exiledThisWay.includes(c.instanceId))) && (!effect.parmi || matchesPermanent(g, c, effect.parmi, caster.id)))
          : effect.player !== undefined
            ? owner
              ? allMatching(effect.filter).filter((c) => c.controllerId === owner.id)
              : []
            : allMatching(effect.filter).filter((c) => !(effect.other && c.instanceId === (ability?.sourceId ?? source.instanceId)));
      // Flame On! : « where X is … », lu maintenant.
      const nCounters = effect.type === "counterTarget" && effect.x ? amountOf(effect.x) : amountOf(effect.count);
      // The Night of the Doctor : le marqueur est choisi à la résolution.
      const kind = effect.type === "counterTarget" && effect.choiceKinds && list.length > 0
        ? askReplacementChoice(caster.id, `${sourceName} : quel marqueur mettre sur ${cardName(g, list[0]!)} ?`, effect.choiceKinds.map((k) => ({ id: k, label: `Marqueur ${KEYWORD_HELP[k]?.name.toLowerCase() ?? k}` })), effect.kind)
        : effect.kind;
      const got = list.filter((c) => addCounters(g, c, kind, nCounters) > 0);
      (state.counteredThisWay ??= []).push(...got.map((c) => ({ id: c.instanceId, kind })));
      if (got.length > 0 && nCounters > 0) log(g, null, `${got.map((c) => cardName(g, c)).join(", ")} ${got.length > 1 ? "reçoivent" : "reçoit"} ${plural(nCounters, `marqueur ${counterLabel(kind)}`, `marqueurs ${counterLabel(kind)}`)}.`);
      break;
    }
    case "exileEventSpell": {
      // Le sort lancé (encore sur la pile) part en exil avec des marqueurs de temps ; il ne se résoudra pas.
      const spell = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
      if (!spell || spell.zone !== "stack" || spell.spellCopy) break;
      const name = cardName(g, spell);
      const ex = moveCardTo(g, spell.instanceId, "exile", "top");
      addCounters(g, ex, "time", effect.timeCounters);
      if (effect.gainSuspend && !hasSuspend(g, ex)) ex.gainsSuspend = true;
      log(g, null, `${name} est exilé(e) avec ${plural(effect.timeCounters, "marqueur de temps", "marqueurs de temps")}${ex.gainsSuspend ? " et gagne la suspension" : ""}.`);
      break;
    }
    case "removeAttached": {
      const holder = self;
      // Spiral into Solitude, Choking Restraints : l'Aura sacrifiée pour le coût, la créature qu'elle enchantait est connue par sa dernière information (608.2h, 113.7a).
      const parti = holder && holder.zone !== "battlefield" && holder.lastKnown && holder.lastKnown.moves === ability?.sourceMoves ? holder.lastKnown.attachedTo : undefined;
      const hostId = holder?.zone === "battlefield" ? holder.attachedTo : parti;
      const host = hostId ? g.cards[hostId] : undefined;
      if (!host || host.zone !== "battlefield") break;
      const name = cardName(g, host);
      if (effect.action === "shuffle") {
        const owner = g.players[host.ownerId]!;
        moveCardTo(g, host.instanceId, "library", "top");
        shuffleLibrary(g, owner);
        log(g, null, `${owner.name} mélange ${name} dans sa bibliothèque.`);
      } else if (effect.action === "destroy") {
        if (destroy(host, effect.noRegen)) log(g, null, `${name} est détruit(e).`);
      } else {
        moveCardTo(g, host.instanceId, "exile", "top");
        log(g, null, `${name} est exilé(e).`);
      }
      break;
    }
    case "exileSelfForetold": {
      // 702.143b : la carte exilée face cachée devient présagée ; elle se lance pour son coût de présage à un tour ultérieur.
      const holder = ability ? g.cards[ability.sourceId] : undefined;
      if (!holder || holder.zone !== "battlefield" || holder.isToken) break;
      const cost = foretellCostFor(g, holder.ownerId, g.cardData[holder.cardId]);
      const name = cardName(g, holder);
      const exiled = moveCardTo(g, holder.instanceId, "exile", "top", { faceDown: true });
      if (exiled.zone === "exile" && cost) editCardOf(g, exiled).castPermission = { free: false, turn: g.turn.number, foretell: cost, reason: "présage" };
      log(g, null, `${name} est exilé(e) face cachée et devient présagé(e).`);
      break;
    }
    case "exileSelfPermanent": {
      // Le même objet seulement (400.7) : un sort sur la pile n'est pas concerné (voir `exileSelf`).
      const holder = ability ? g.cards[ability.sourceId] : undefined;
      // « When ~ dies, … you may exile this card » : la carte, là où l'événement l'a mise.
      const partie = !!ability && ability.eventCardId === ability.sourceId && holder?.zone === "graveyard" && ability.eventZone === "graveyard";
      if (!holder || (holder.zone !== "battlefield" && !partie)) break;
      const name = cardName(g, holder);
      const exilee = moveCardTo(g, holder.instanceId, "exile", "top");
      // « Exile ~, then return it to the battlefield transformed » : « it » est la source, pas l'objet d'un événement.
      if (exilee.zone === "exile") state.sourceExilee = exilee.instanceId;
      log(g, null, `${name} est exilé(e).`);
      // « When you do » (603.12) et « If you do » (`ifPaid`) : seulement si l'exil a eu lieu.
      state.paid = true;
      state.optionalDone = true;
      break;
    }
    case "chooseKeepExileOthers": {
      const index = effects.indexOf(effect);
      const keep = new Set(source.choices?.[index] ?? []);
      if ((source.choices?.[confirmKey(index)] ?? []).length === 0) {
        log(g, null, `${caster.name} n'exile pas les autres créatures.`);
        break;
      }
      let n = 0;
      for (const id of g.turnOrder.flatMap((pid) => [...g.players[pid]!.zones.battlefield])) {
        const c = g.cards[id];
        if (!c || c.zone !== "battlefield" || keep.has(id) || !isCreature(g, c)) continue;
        moveCardTo(g, id, "exile", "top");
        n++;
      }
      log(g, null, `${caster.name} exile ${plural(n, "créature")}.`);
      state.dealt += dealDamage(g, sourceName, { kind: "player", id: caster.id }, effect.damage, damageFrom);
      break;
    }
    case "exileTargets": {
      // 610.3c : « until ~ leaves the battlefield » : si la source a déjà quitté le champ de bataille, rien n'est exilé.
      const holder = effect.untilLeaves ? (ability ? g.cards[ability.sourceId] : self) : undefined;
      if (effect.untilLeaves && holder?.zone !== "battlefield") {
        log(g, null, `${sourceName} a quitté le champ de bataille : rien n'est exilé.`);
        break;
      }
      const tokenOwners: string[] = [];
      const blinked: CardInstanceId[] = [];
      for (const i of rangsDepuis(targets, effect.first)) {
        const c = legal[i] ? card(i) : undefined;
        if (!c || c.zone !== "battlefield") continue;
        // The Curse of Fenric : « destroy up to one target creature that player controls. For each creature destroyed this way, its controller creates … ».
        if (effect.destroy && effect.tokenForController) {
          const controllerId = c.controllerId;
          if (destroy(c) || effect.jetonToujours) tokenOwners.push(controllerId);
          continue;
        }
        if (effect.tokenForController) {
          const controllerId = c.controllerId;
          const name = cardName(g, c);
          const moved = moveCardTo(g, c.instanceId, "exile", "top");
          if (moved.zone === "exile" || !g.cards[moved.instanceId]) tokenOwners.push(controllerId);
          if (moved.zone === "exile") noteObject(moved.instanceId);
          log(g, null, `${name} est exilé(e).`);
          continue;
        }
        if (effect.destroy) {
          destroy(c);
          continue;
        }
        const name = cardName(g, c);
        if (effect.untilLeaves) {
          const moved = moveCardTo(g, c.instanceId, "exile", "top");
          if (moved.zone === "exile") {
            if (ability) moved.exiledWith = ability.sourceId;
            if (!moved.isToken) moved.exiledUntilLeaves = holder!.instanceId;
            noteObject(moved.instanceId);
          }
          log(g, null, `${name} est exilé(e) jusqu'à ce que ${cardName(g, holder!)} quitte le champ de bataille.`);
          continue;
        }
        const controllerId = c.controllerId;
        const moved = moveCardTo(g, c.instanceId, "exile", "top");
        if (moved.zone === "exile") {
          noteObject(moved.instanceId);
          blinked.push(moved.instanceId);
        }
        log(g, null, `${name} est exilé(e).`);
        if (effect.draw) drawCards(g, g.players[controllerId]!, 1);
      }
      // Brago : toutes les cartes exilées reviennent ensemble sous le contrôle de leur propriétaire (blink, 400.7 : de nouveaux objets).
      if (effect.thenReturn) {
        for (const id of blinked) {
          const back = g.cards[id];
          if (!back || back.zone !== "exile" || back.isToken) continue;
          const name = cardName(g, back);
          moveCardTo(g, id, "battlefield", "top", { controllerId: back.ownerId, ...(effect.tapped ? { tapped: true } : {}) });
          log(g, null, `${name} revient sur le champ de bataille${effect.tapped ? " engagé(e)" : ""}.`);
        }
      }
      // Curse of the Swine : chaque contrôleur crée un jeton par créature exilée (un jeton exilé cesse d'exister mais compte, 111.7).
      for (const pid of tokenOwners) if (!g.players[pid]!.hasConceded) makeTokens(effect.tokenForController!, [g.players[pid]!], 1, false);
      break;
    }
    case "blinkSelf": {
      if (!self || self.zone !== "battlefield") break;
      const name = cardName(g, self);
      const owner = self.ownerId;
      moveCardTo(g, self.instanceId, "exile", "top");
      const back = g.cards[self.instanceId];
      // 712.14a : une carte qui n'est pas une carte double à transformer reste en exil.
      const canTransform = !!back && estTransformable(g.cardData[back.cardId]);
      if (effect.transformed) state.optionalDone = false;
      if (back?.zone === "exile" && (!effect.transformed || canTransform)) {
        if (effect.transformed) back.faceIndex = 1;
        const returned = moveCardTo(g, back.instanceId, "battlefield", "top", { controllerId: owner });
        if (effect.transformed && returned.zone === "battlefield") state.optionalDone = true;
      }
      log(g, null, `${name} est exilé(e) puis revient sur le champ de bataille${effect.transformed ? " transformé(e)" : ""}.`);
      break;
    }
    case "exileUntilTotalMv": {
      state.exiledThisWay = [];
      let total = 0;
      while (total < effect.mv && caster.zones.library.length > 0) {
        const c = moveCardTo(g, caster.zones.library[0]!, "exile", "top");
        total += g.cardData[c.cardId]?.manaValue ?? 0;
        state.exiledThisWay.push(c.instanceId);
      }
      log(g, null, `${caster.name} exile ${plural(state.exiledThisWay.length, "carte")} du dessus de sa bibliothèque (valeur de mana totale ${total}).`);
      break;
    }
    case "graveyardReplaceTurn": {
      // 614.1a : jusqu'à la fin du tour, appliqué par `moveCardTo` comme les statiques `graveyardReplace`.
      (g.graveyardReplaces ??= []).push({ controllerId: caster.id, sourceName, rep: effect.rep });
      log(g, null, `${sourceName} : jusqu'à la fin du tour, ${effect.rep.dies ? "les créatures concernées qui mourraient" : "les objets concernés qui iraient au cimetière"} sont ${effect.rep.to === "exile" ? "exilés" : "mis dans la bibliothèque"} à la place.`);
      break;
    }
    case "enterControlTurn": {
      (g.enterControls ??= []).push({ controllerId: caster.id, sourceName });
      log(g, null, `${sourceName} : jusqu'à la fin du tour, les créatures qui arriveraient sous le contrôle d'un adversaire de ${caster.name} arrivent sous son contrôle à la place.`);
      break;
    }
    case "exileIfDies": {
      const c = legal[effect.target] ? card(effect.target) : undefined;
      if (!c || c.zone !== "battlefield") break;
      if (effect.ifDealt && !(damageFrom.sourceId && c.damagedBy?.includes(damageFrom.sourceId))) break;
      c.exileIfDiesTurn = g.turn.number;
      log(g, null, `${cardName(g, c)} sera exilé(e) au lieu de mourir ce tour-ci (${sourceName}).`);
      break;
    }
    case "exileGraveyardCard": {
      if (effect.all) {
        // Hour of Eternity : chaque cible encore légale est exilée (608.2b) ; « exiled this way » = celles-ci seulement.
        state.exiledThisWay = [];
        for (const i of rangsDepuis(targets, effect.target)) {
          const c = legal[i] ? card(i) : undefined;
          if (!c || c.zone !== "graveyard") continue;
          const name = cardName(g, c);
          const moved = moveCardTo(g, c.instanceId, "exile", "top");
          if (moved.zone === "exile") state.exiledThisWay.push(moved.instanceId);
          log(g, null, `${caster.name} exile ${name} de son cimetière (${sourceName}).`);
        }
        break;
      }
      const c = legal[effect.target] ? card(effect.target) : undefined;
      if (!c || c.zone !== "graveyard") break;
      const moved = moveCardTo(g, c.instanceId, "exile", "top");
      // « cards exiled with ~ » (406.6, 607.2a) : exilée par une capacité de ce permanent (Trove Warden) ou par le sort lui-même (Surge to Victory : « copy the exiled card », lu par sa capacité retardée).
      if (moved.zone === "exile") moved.exiledWith = ability?.sourceId ?? source.instanceId;
      // Dire Fleet Daredevil : « You may cast it this turn » (la carte exilée ainsi).
      if (moved.zone === "exile") (state.exiledThisWay.push(moved.instanceId), (state.optionalDone = true));
      log(g, null, `${caster.name} exile ${cardName(g, c)} du cimetière de ${g.players[c.ownerId]!.name} (${sourceName}).`);
      break;
    }
    case "exileFromEachGraveyardChoose": {
      const chosen = (source.choices?.[effects.indexOf(effect)] ?? []).filter((id) => g.cards[id]?.zone === "graveyard" && typeLineMatches(currentTypeLine(g, g.cards[id]!), effect.types));
      const seen = new Set<string>();
      for (const id of chosen) {
        const owner = g.cards[id]!.ownerId;
        if (seen.has(owner)) continue;
        seen.add(owner);
        const moved = moveCardTo(g, id, "exile", "top");
        // « cards exiled with this Saga » (607.2a).
        if (moved.zone === "exile") {
          editCardOf(g, moved).exiledWith = ability?.sourceId ?? source.instanceId;
          state.exiledThisWay.push(moved.instanceId);
        }
        log(g, null, `${caster.name} exile ${cardName(g, moved)} du cimetière de ${g.players[owner]!.name} (${sourceName}).`);
      }
      break;
    }
    case "castExiledWithThisTurn": {
      const by = ability?.sourceId ?? source.instanceId;
      const names: string[] = [];
      for (const c of Object.values(g.cards)) {
        if (c.zone !== "exile" || c.exiledWith !== by || c.faceDown) continue;
        if (/\bLand\b/.test(currentTypeLine(g, c))) continue;
        editCardOf(g, c).castPermission = { free: false, turn: g.turn.number, reason: sourceName, caster: caster.id, ...(effect.anyColor ? { anyColor: true } : {}) };
        names.push(cardName(g, c));
      }
      log(g, null, names.length > 0 ? `${caster.name} peut lancer ce tour : ${names.join(", ")} (${sourceName}).` : `${sourceName} : aucune carte exilée à lancer.`);
      break;
    }
    case "exiledToHandUnlessCast": {
      for (const id of state.exiledThisWay) {
        const c = g.cards[id];
        // Offerte au lancer (Beseech the Mirror) : c'est le refus qui la mettra dans la main.
        if (!c || c.zone !== "exile" || g.pendingCast?.cardId === id) continue;
        moveCardTo(g, id, "hand", "top");
        log(g, null, `${caster.name} met ${cardName(g, c)} dans sa main.`);
      }
      break;
    }
    case "putSelfFromHand": {
      // Talon Gates of Madara : la carte (encore dans la main de son propriétaire) arrive sur le champ de bataille sous son contrôle.
      // Derevi : de même, depuis la zone de commandement.
      if (!self || self.zone !== (effect.from ?? "hand")) break;
      const name = cardName(g, self);
      const back = moveCardTo(g, self.instanceId, "battlefield", "top", { controllerId: caster.id });
      log(g, null, `${caster.name} met ${name} de sa ${effect.from ? "zone de commandement" : "main"} sur le champ de bataille.`);
      if (back.zone === "battlefield") noteObject(back.instanceId);
      break;
    }
    case "returnSelfToBattlefield": {
      if (!self || self.zone !== (effect.depuisExil ? "exile" : "graveyard")) break;
      const name = cardName(g, self);
      const faceDown = effect.faceChoice && !!ability?.faceDown;
      if (effect.transformed) {
        // 712.14a : seulement une carte double à transformer (sinon elle reste dans le cimetière).
        if (!estTransformable(g.cardData[self.cardId])) break;
        self.faceIndex = 1;
      }
      const controllerId = effect.underYou ? caster.id : self.ownerId;
      // 303.4i : sans hôte légal (cible perdue, protection), l'Aura reste au cimetière.
      const host = effect.attachTo !== undefined ? card(effect.attachTo) : undefined;
      if (effect.attachTo !== undefined && (!host || !peutEnchanter(g, self, host, controllerId))) break;
      const back = moveCardTo(g, self.instanceId, "battlefield", "top", { controllerId, faceDown, ...(effect.tapped ? { tapped: true } : {}) });
      if (host && back.zone === "battlefield") enchanter(g, back, host);
      // Jocasta : arrive attaquante sans avoir été déclarée (pas de déclencheur « attacks »), contre le même joueur que les autres attaquants.
      if (effect.counters && back.zone === "battlefield") addCounters(g, back, effect.counters.kind, effect.counters.n);
      if (effect.attacking) arriverAttaquante(g, back);
      log(g, null, faceDown ? `${g.players[self.ownerId]!.name} remet une carte face cachée sur le champ de bataille (elle revient du cimetière).` : `${name} revient ${effect.depuisExil ? "d'exil" : "du cimetière"} sur le champ de bataille.`);
      if (back.zone === "battlefield") {
        noteObject(back.instanceId);
        if (effect.haste) addContinuousEffect(g, { layer: 6, duration: { type: "forever" }, affected: [back.instanceId], mod: { kind: "keywords", keywords: ["haste"] } });
        if (effect.exileIfLeaves) back.exileIfLeavesBattlefield = true;
      }
      break;
    }
    case "returnSelf": {
      // Un sort qui se renvoie lui-même (« Return ~ to its owner's hand ») : la carte en cours de résolution.
      const me = self ?? (ability ? undefined : source);
      if (!me || me.isToken || me.spellCopy) break;
      if (me.zone !== "graveyard" && !(effect.anyZone && (me.zone === "battlefield" || (me.zone === "stack" && !me.ability)))) break;
      const name = cardName(g, me);
      const from = me.zone === "graveyard" ? "du cimetière" : me.zone === "stack" ? "de la pile" : "du champ de bataille";
      moveCardTo(g, me.instanceId, "hand", "top");
      log(g, null, `${name} retourne ${from} dans la main de ${g.players[me.ownerId]!.name}.`);
      break;
    }
    case "hanter": {
      const me = ability ? g.cards[ability.sourceId] : undefined;
      const hantee = legal[effect.target] ? g.cards[targets[effect.target]!.id] : undefined;
      if (!me || !hantee || me.isToken || me.zone !== "graveyard" || (ability?.sourceMoves !== undefined && ![ability.sourceMoves, ability.sourceMoves + 1].includes(me.moves ?? 0))) break;
      const exilee = moveCardTo(g, me.instanceId, "exile", "top");
      if (exilee.zone !== "exile") break;
      editCardOf(g, exilee).hante = { id: hantee.instanceId, moves: hantee.moves ?? 0 };
      log(g, null, `${cardName(g, exilee)} est exilée et hante ${cardName(g, hantee)}.`);
      break;
    }
    case "exileSelfGraveyard": {
      // « Exile this card from your graveyard » : la carte qui a déclenché la capacité, seulement si elle y est toujours (400.7 : une capacité « when this dies » regarde la carte arrivée au cimetière, un déplacement de plus et c'est un autre objet).
      const me = self ?? (ability ? g.cards[ability.sourceId] : source);
      if (!me || me.isToken || me.zone !== "graveyard" || (ability?.sourceMoves !== undefined && ![ability.sourceMoves, ability.sourceMoves + 1].includes(me.moves ?? 0))) break;
      moveCardTo(g, me.instanceId, "exile", "top");
      log(g, null, `${cardName(g, me)} est exilée du cimetière de ${g.players[me.ownerId]!.name}.`);
      break;
    }
    case "sacrificeAny": {
      // Nyssa of Traken : le joueur choisit un à un les permanents à sacrifier (zéro ou plus), puis ils sont sacrifiés ensemble.
      const chosen: CardInstance[] = [];
      for (;;) {
        if (effect.max !== undefined && chosen.length >= effect.max) break;
        if (effect.count !== undefined && chosen.length >= Math.max(0, amountOf(effect.count))) break;
        const left = caster.zones.battlefield.map((id) => g.cards[id]!).filter((c) => !chosen.includes(c) && matchesPermanent(g, c, effect.filter, caster.id) && !(effect.another && c.instanceId === (ability?.sourceId ?? source.instanceId)));
        if (left.length === 0) break;
        const pick = askReplacementChoice(
          caster.id,
          `${sourceName} : sacrifier ${chosen.length > 0 ? "un autre" : "un"} permanent (${chosen.length} choisi${chosen.length > 1 ? "s" : ""}${effect.count !== undefined ? ` sur ${Math.max(0, amountOf(effect.count))}` : ""}) ?`,
          [...(effect.count !== undefined ? [] : [{ id: "stop", label: chosen.length > 0 ? "Terminer" : "Ne rien sacrifier" }]), ...left.map((c) => ({ id: c.instanceId, label: cardName(g, c) }))],
          effect.count !== undefined ? left[0]!.instanceId : "stop",
        );
        if (pick === "stop") break;
        chosen.push(g.cards[pick]!);
      }
      const partis = chosen.filter((c) => sacrificePermanent(g, c));
      state.sacrificedCount = partis.length;
      if (partis.length > 0) state.paid = true;
      log(g, null, partis.length > 0 ? `${caster.name} sacrifie ${partis.map((c) => cardName(g, liveCard(g, c))).join(", ")}.` : `${caster.name} ne sacrifie rien.`);
      break;
    }
    case "ownExiledToHand": {
      // Karn, the Great Creator : une carte face visible de ce type, possédée par le lanceur, en exil ; il peut n'en prendre aucune (« you may »).
      const pool = Object.values(g.cards).filter((k) => k.zone === "exile" && k.ownerId === caster.id && !k.faceDown && !k.ability && effect.types.every((t) => new RegExp(`\\b${t}\\b`, "i").test(g.cardData[k.cardId]?.faces?.[k.faceIndex]?.typeLine ?? g.cardData[k.cardId]?.typeLine ?? "")));
      if (pool.length === 0) {
        log(g, null, `${sourceName} : ${caster.name} n'a aucune carte de ce type en exil.`);
        break;
      }
      const options = [...pool.map((k) => ({ id: k.instanceId, label: cardName(g, k) })), { id: "none", label: "Aucune" }];
      const pick = askReplacementChoice(caster.id, `${sourceName} : quelle carte exilée mettre dans ta main ?`, options, pool[0]!.instanceId);
      const chosen = pick !== "none" ? g.cards[pick] : undefined;
      if (!chosen || chosen.zone !== "exile") break;
      const name = cardName(g, chosen);
      moveCardTo(g, chosen.instanceId, "hand", "top");
      log(g, null, `${caster.name} met ${name} (exil) dans sa main.`);
      break;
    }
    case "mayPayCost":
      applyMayPayCost(c, effect);
      break;
    case "chacunSauf":
      applyChacunSauf(c, effect);
      break;
    case "mayPayMana":
      // Le paiement a eu lieu au moment du choix (`choixPermanents`) : « If you do, … » (`ifPaid`).
      state.optionalDone = (source.choices?.[state.current] ?? []).length > 0;
      if (!state.optionalDone) log(g, null, `${caster.name} ne paie pas ${effect.cost} (${sourceName}).`);
      break;
    case "sacrifice": {
      const picked = source.choices?.[effects.indexOf(effect)]?.[0];
      const chosenId = ability?.choice ?? picked;
      const chosen = chosenId ? g.cards[chosenId] : undefined;
      const filtre = resoudreTypes(g, effect.filter, source);
      const valid = (c: CardInstance | undefined): c is CardInstance =>
        !!c && c.zone === "battlefield" && c.controllerId === caster.id && matchesPermanent(g, c, filtre, caster.id) && !(effect.another && c.instanceId === ability?.sourceId);
      if (!valid(chosen)) {
        // Rust Elemental : « If you can't, tap ~ and you lose 4 life. »
        if (!caster.zones.battlefield.some((id) => valid(g.cards[id]))) state.impossible = [caster.id];
        if (effect.orElse && !caster.zones.battlefield.some((id) => valid(g.cards[id]))) applySpellEffects(g, source, effect.orElse, targets, legal);
        break;
      }
      const name = cardName(g, chosen);
      // 603.12 : la capacité réflexe qui suit lit la créature sacrifiée (« that creature's power »).
      const infos = sacrificedInfo(g, chosen);
      const typeSacrifie = currentTypeLine(g, chosen);
      if (!sacrificePermanent(g, chosen)) break;
      state.sacrificedStats = infos;
      if (ability) ability.sacrificedStats = infos;
      // Victimize : « Sacrifice a creature. If you do, … » (`ifPaid`).
      state.paid = state.optionalDone = true;
      log(g, null, `${caster.name} sacrifie ${name}.`);
      // Exploit : « quand ~ exploite une créature ».
      if (ability && ability.text === "Exploit") emit(g, { type: "exploits", cardId: ability.sourceId, victime: { typeLine: typeSacrifie, isToken: !!chosen.isToken, stats: infos } });
      break;
    }
    default:
      return false;
  }
  return true;
}
