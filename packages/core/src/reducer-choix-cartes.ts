import { counterLabel } from "./counters.js";
import { areTeammates } from "./modes.js";
import { matchesPermanent, matchesCardInHand, resolveAmount, permanentLabel, type Effect, type Target, typeLineMatches } from "./effects.js";
import { manaValueOfCost } from "./triggers.js";
import { isSuspended, chosenSourceMatches, suspendInfo, kickConditionHolds, searchHijacker, hasCreatureType, typeLineHasCreatureType, sharesCreatureType, cantBeCountered } from "./statics.js";
import { parseTypeLine, characteristics } from "./layers.js";
import { creatureStats, isCreature } from "./combat.js";
import { type CardInstance, type CardInstanceId, type GameState, type PlayerState } from "./types.js";
import { makeEffectContext } from "./spell-exec/context.js";
import { BOTTOM_ORDER_LABEL, CREATURE_TYPE_OPTION, NO_CREATURE_VOTE, NO_EXTRA_VOTE, SEARCH_ZONE_OPTIONS, TYPE_FR, VILLAIN_OPTIONS, WORD_OPTION, actingPermanent, apnapRank, applySpellEffects, askBottomOrder, askOrder, clashBottomKey, clashOpponentKey, clashResultKey, confirmKey, conniveKey, copyPerCreatureOptions, counterTweakOptions, creatureTypesInGame, damageSourceCandidates, digPickKey, digPickLabel, digPicksCount, digSeenKey, digTake, discardPlayerKey, distributeKey, eachCounterKey, eachSearchKey, graveyardBottomRun, inChosenOrder, isGraveyardBottom, keepKey, keepSeatKey, noncreatureSpellTypes, orderKey, pileOpponentKey, pilePickKey, pileSplitKey, restWhere, sacrificeKey, sacrificeOrder, searchZoneKey, searchZones, timeTravelObjects, timeTravelRemoveKey, typeFr, viewLabel, villainChoosers, villainExtraTimes, villainFacingKey, villainFacingPlayers, villainKey, voteKey, voteOptionsFor, voteParticipants } from "./reducer-effets.js";
import { currentTypeLine, faceTypeLine } from "./reducer-mana.js";
import { atBottomRoom, cardName, drawCards, drawFirstCount, log, names, plural, ventureOptions } from "./reducer-divers.js";
import { addRevealed, announceReveal } from "./reducer-instances.js";
import { discardCard, moveCardTo } from "./reducer-zones.js";
import { changeLife, opponentsOf } from "./reducer-degats.js";
import { pairedPartner, sacrificePermanent, secretNumberKey } from "./reducer-permanents.js";
import { PROLIFERATE_PLAYER, retargetSlotsToSelf } from "./reducer-cibles.js";
import { payMana } from "./reducer-pile.js";
import { addCounters } from "./reducer-marqueurs.js";
import { RE_SUFFIXE_QUE_TU_CONTROLES } from "./motifs-phrases.js";

/**
 * Un effet qui demande de choisir des cartes (recherche dans la bibliothèque,
 * carte d'une main révélée) : la résolution attend le choix du contrôleur.
 */
export function startCardChoice(g: GameState, card: CardInstance, effects: Effect[], targets: Target[], legal: boolean[]): boolean {
  const controller = g.players[card.controllerId]!;
  for (const [index, effect] of effects.entries()) {
    // Kicker (702.33) : un effet réservé au sort avec ou sans kicker ne demande rien s'il n'aura pas lieu (Grow from the Ashes).
    if (!card.ability && (!kickConditionHolds(card, effect) || (effect.ifNotKicked && card.kicked))) continue;
    // Monarque, initiative, donjon terminé (« If you've completed a dungeon, untap all creatures you control instead ») : un effet qui n'aura pas lieu ne demande rien.
    if (effect.ifDesignation) {
      const d = effect.ifDesignation;
      const has = d.which === "monarch" ? g.monarch === controller.id : d.which === "initiative" ? g.initiative === controller.id : (controller.completedDungeons?.length ?? 0) > 0;
      if (has === !!d.not) continue;
    }
    // Choix scélérat : un effet d'une option que personne n'a prise ne demande rien (ses choix viennent après ceux du choix scélérat).
    if (effect.villain && card.choices?.[effect.villain.index] && villainChoosers(g, card, { villain: effect.villain.index, option: effect.villain.option }).length === 0) continue;
    // Extract Brain : le joueur visé choisit X cartes de sa main (toutes s'il en a moins), que le lanceur regarde.
    if (effect.type === "opponentChoosesHand") {
      const w = effect.who;
      const victimId = typeof w === "object" && "target" in w && legal[w.target] && targets[w.target]?.kind === "player" ? targets[w.target]!.id : undefined;
      const victim = victimId ? g.players[victimId] : undefined;
      if (!victim || card.choices?.[index]) continue;
      const n = effect.count === "X" ? (card.xValue ?? 0) : typeof effect.count === "number" ? effect.count : 0;
      if (n <= 0 || victim.zones.hand.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      if (victim.zones.hand.length <= n) {
        card.choices = { ...(card.choices ?? {}), [index]: [...victim.zones.hand] };
        continue;
      }
      card.cardChoice = { index, options: [...victim.zones.hand], min: n, max: n, label: `Choisis ${n} carte${n > 1 ? "s" : ""} de ta main : ${controller.name} les regardera et pourra lancer l'un de ces sorts sans payer son coût de mana`, playerId: victim.id };
      return true;
    }
    // Numa : une fois les cibles choisies, le joueur attribue chaque marqueur au-delà du premier de chaque cible.
    if (effect.type === "distributeCounters" && card.choices?.[index]) {
      const n = card.xValue ?? 0;
      const targets = card.choices[index]!.filter((id) => g.cards[id]?.zone === "battlefield");
      if (targets.length > 1) {
        for (let j = 0; j < n - targets.length; j++) {
          const key = distributeKey(index, j);
          if (card.choices[key]) continue;
          card.cardChoice = { index: key, options: targets, min: 1, max: 1, label: `Choisis la cible du marqueur supplémentaire ${j + 1} sur ${n - targets.length}` };
          return true;
        }
      }
      continue;
    }
    // Blessing of Frost : le contrôleur attribue chaque marqueur, l'un après l'autre, à l'une de ses créatures (aucune cible, 601.2d ne s'applique pas).
    if (effect.type === "distributeAmong") {
      const n = Math.max(0, Math.min(99, resolveAmount(effect.amount, card.xValue ?? 0, 0, { quantity: (q) => ("snowSpent" in q ? (card.snowSpentCast ?? "").length : 0) })));
      const options = controller.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.filter, controller.id));
      if (options.length > 1) {
        for (let j = 0; j < n; j++) {
          const key = distributeKey(index, j);
          if (card.choices?.[key]) continue;
          card.cardChoice = { index: key, options, min: 1, max: 1, label: `Choisis la créature qui reçoit le marqueur ${j + 1} sur ${n}` };
          return true;
        }
      }
      continue;
    }
    // Forgotten Ancient : chaque marqueur déplacé est attribué à une autre créature, un par un ; aucune créature choisie : on s'arrête.
    if (effect.type === "moveCountersFromSelf") {
      const self = card.ability ? g.cards[card.ability.sourceId] : undefined;
      const n = Math.min(99, self?.zone === "battlefield" ? (self.counters[effect.kind] ?? 0) : 0);
      const options = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield).filter((id) => id !== self?.instanceId && isCreature(g, g.cards[id]!));
      for (let j = 0; j < n && options.length > 0; j++) {
        const key = distributeKey(index, j);
        const got = card.choices?.[key];
        if (got && got.length === 0) break;
        if (got) continue;
        card.cardChoice = { index: key, options, min: 0, max: 1, label: `Déplacer un marqueur ${counterLabel(effect.kind)} (${j + 1} sur ${n} au plus) : choisis la créature qui le reçoit, ou aucune pour arrêter` };
        return true;
      }
      continue;
    }
    // Emeria Shepherd : « If that land is a Plains, you may return that nonland permanent card to the battlefield instead » : choix à la résolution.
    if (effect.type === "fromGraveyard" && effect.battlefieldIfEvent && !card.choices?.[index]) {
      const t = targets[effect.target];
      const back = legal[effect.target] && t?.kind === "card" ? g.cards[t.id] : undefined;
      const event = card.ability?.eventCardId ? g.cards[card.ability.eventCardId] : undefined;
      const eventType = event ? (event.zone === "battlefield" ? currentTypeLine(g, event) : (g.cardData[event.cardId]?.typeLine ?? "")) : "";
      if (!back || back.zone !== "graveyard" || !new RegExp(`\\b${effect.battlefieldIfEvent}\\b`).test(eventType)) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options: [back.instanceId], min: 0, max: 1, label: `Mettre ${cardName(g, back)} sur le champ de bataille ? (sinon elle va dans ta main)`, confirm: true };
      return true;
    }
    // 609.7a : « a [red] source of your choice » : la source est choisie à la résolution, parmi les objets qui peuvent l'être (`damageSourceCandidates`) et qui ont les propriétés demandées.
    const chosenBy = effect.type === "preventDamage" ? effect.by?.chosen : effect.type === "redirectDamage" ? effect.spec.by?.chosen : undefined;
    if (chosenBy && !card.choices?.[index]) {
      const spec = chosenBy;
      const options = damageSourceCandidates(g).filter((id) => chosenSourceMatches(g, g.cards[id]!, spec));
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      const COLOR_FR: Record<string, string> = { W: "blanche", U: "bleue", B: "noire", R: "rouge", G: "verte" };
      const TYPE_FR: Record<string, string> = { Artifact: "d'artefact", Land: "de terrain", Creature: "créature" };
      const props = [...(spec.colors ?? []).map((c) => COLOR_FR[c] ?? c), ...(spec.types ?? []).map((t) => TYPE_FR[t] ?? t)].join(" ou ");
      card.cardChoice = { index, options, min: 1, max: 1, damageSource: true, label: `Choisis une source${props ? ` ${props}` : ""} : ses blessures seront ${effect.type === "redirectDamage" ? "redirigées" : "prévenues"} (${(effect.type === "redirectDamage" ? effect.spec.once : (effect as { once?: boolean }).once) ? "la prochaine fois" : "ce tour"})` };
      return true;
    }
    // Chrome Mox : la carte de la main à exiler (empreinte), choisie à la résolution.
    if (effect.type === "imprint" && !card.choices?.[index]) {
      const options = controller.zones.hand.filter((id) => !effect.notTypes.some((t) => new RegExp(`\\b${t}\\b`, "i").test(currentTypeLine(g, g.cards[id]!))) && (!effect.colorless || (g.cardData[g.cards[id]!.cardId]?.colors.length ?? 0) === 0) && (effect.minManaValue === undefined || (g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0) >= effect.minManaValue));
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: `Choisis une carte de ta main (${effect.colorless ? `incolore, valeur de mana ${effect.minManaValue ?? 0} ou plus` : `sans ${effect.notTypes.join(", ni ")}`}) à exiler avec l'empreinte` };
      return true;
    }
    // Ad Nauseam : chaque passe (révéler, mettre en main, perdre des PV) se joue ici, suivie d'une question « répéter ? ».
    if (effect.type === "revealTopLoseLifeRepeat") {
      const answer = card.choices?.[index];
      if (answer && !card.loopState) continue; // terminé
      if (answer?.length === 0) {
        delete card.loopState;
        card.choices![index] = [];
        log(g, controller.id, `${controller.name} arrête.`);
        continue;
      }
      if (answer) delete card.choices![index];
      const top = controller.zones.library[0];
      if (!top) {
        log(g, null, `${controller.name} n'a plus de carte dans sa bibliothèque.`);
        delete card.loopState;
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      const revealed = g.cards[top]!;
      addRevealed(g, revealed, g.turnOrder);
      announceReveal(g, controller.id, [top]);
      const mv = g.cardData[revealed.cardId]?.manaValue ?? 0;
      const name = cardName(g, revealed);
      moveCardTo(g, top, "hand", "top");
      log(g, null, `${controller.name} révèle ${name} et la met dans sa main.`);
      changeLife(g, controller.id, -mv);
      card.loopState = { index, done: (card.loopState?.done ?? 0) + 1, player: 0 };
      card.cardChoice = { index, options: [card.instanceId], min: 0, max: 1, label: `Répéter le processus (révéler la carte suivante) ?`, confirm: true };
      return true;
    }
    // Torment of Hailfire : à chaque tour, chaque adversaire choisit : perdre les PV, sacrifier un permanent non-terrain ou défausser une carte.
    if (effect.type === "lifeUnlessSacrificeOrDiscard") {
      const answer = card.choices?.[index];
      if (answer && !card.loopState) continue; // terminé
      const total = effect.repeatX ? Math.max(0, card.xValue ?? 0) : 1;
      // Liste des adversaires figée au début (800.4a : un joueur qui quitte la partie en cours de résolution est sauté, sans décaler les autres).
      const st = card.loopState ?? { index, done: 0, player: 0 };
      if (!st.players) st.players = opponentsOf(g, controller.id).map((p) => p.id);
      const opps = st.players;
      const present = (id: string | undefined) => !!id && !!g.players[id] && !g.players[id]!.hasConceded;
      if (answer) {
        // La réponse de l'adversaire de ce tour : un permanent (sacrifié), une carte de sa main (défaussée) ou le sort (il perd les PV).
        const oppId = opps[st.player];
        const opp = oppId ? g.players[oppId] : undefined;
        const picked = g.cards[answer[0]!];
        delete card.choices![index];
        if (!opp || !present(oppId)) {
          // Il a quitté la partie pendant son choix : rien ne se passe pour lui.
        } else if (picked && picked.zone === "battlefield" && picked.controllerId === opp.id) {
          const n = cardName(g, picked);
          sacrificePermanent(g, picked);
          log(g, null, `${opp.name} sacrifie ${n}.`);
        } else if (picked && picked.zone === "hand" && picked.ownerId === opp.id) {
          const n = cardName(g, picked);
          discardCard(g, picked.instanceId);
          log(g, null, `${opp.name} défausse ${n}.`);
        } else changeLife(g, opp.id, -effect.life);
        st.player++;
      }
      while (st.done < total) {
        while (st.player < opps.length) {
          if (!present(opps[st.player])) {
            st.player++;
            continue;
          }
          const opp = g.players[opps[st.player]!]!;
          const options = [...opp.zones.battlefield.filter((id) => !/\bLand\b/.test(currentTypeLine(g, g.cards[id]!))), ...opp.zones.hand];
          if (options.length === 0) {
            // Rien à sacrifier ni à défausser : il perd les PV.
            changeLife(g, opp.id, -effect.life);
            st.player++;
            continue;
          }
          card.loopState = st;
          card.cardChoice = {
            index,
            options: [card.instanceId, ...options],
            min: 1,
            max: 1,
            label: `${cardName(g, card)} : perdre ${effect.life} PV (choisis le sort), sacrifier un permanent non-terrain, ou défausser une carte (choisis-la)`,
            playerId: opp.id,
          };
          return true;
        }
        st.player = 0;
        st.done++;
      }
      delete card.loopState;
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      continue;
    }
    // Conniver (701.50) : le contrôleur de la créature pioche, puis choisit la carte à défausser.
    if (effect.type === "connive" && effect.on !== "convokers") {
      if (card.choices?.[index]) continue;
      const who = actingPermanent(g, card, effect.on, targets, legal);
      if (!who) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      const p = g.players[who.controllerId]!;
      if (!card.choices?.[conniveKey(index)]) {
        drawCards(g, p, 1);
        card.choices = { ...(card.choices ?? {}), [conniveKey(index)]: [] };
      }
      const options = [...p.zones.hand];
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: `${cardName(g, who)} connive : choisis la carte à défausser (si ce n'est pas un terrain, elle reçoit un marqueur +1/+1)`, playerId: p.id };
      return true;
    }
    // Affrontement : choix de l'adversaire, révélation, puis chacun (ordre APNAP) choisit dessus ou dessous ; les cartes bougent ensuite.
    // Deux tas (Fact or Fiction) : révéler, séparer, choisir ; le tas retenu va dans la main, l'autre au cimetière ou dessous.
    // Liliana of the Veil −6 : le lanceur sépare les permanents du joueur ciblé en deux tas, ce joueur choisit le tas à sacrifier.
    if (effect.type === "separatePermanentsSacrifice") {
      if (card.choices?.[index]) continue;
      const t = targets[effect.target];
      const victim = legal[effect.target] && t?.kind === "player" ? g.players[t.id] : undefined;
      const all = victim ? [...victim.zones.battlefield] : [];
      if (!victim || all.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      const names = (ids: string[]) => ids.map((id) => cardName(g, g.cards[id]!)).join(", ");
      if (!card.choices?.[pileSplitKey(index)]) {
        card.cardChoice = { index: pileSplitKey(index), options: all, min: 0, max: all.length, label: `Sépare les permanents de ${victim.name} en deux tas : choisis ceux du premier tas (les autres forment le second)`, playerId: controller.id, kind: "pilesSplit" };
        return true;
      }
      const first = all.filter((id) => card.choices![pileSplitKey(index)]!.includes(id));
      const second = all.filter((id) => !first.includes(id));
      if (!card.choices?.[pilePickKey(index)]) {
        card.cardChoice = {
          index: pilePickKey(index),
          options: [`${WORD_OPTION}Tas 1 : ${first.length > 0 ? names(first) : "(vide)"}`, `${WORD_OPTION}Tas 2 : ${second.length > 0 ? names(second) : "(vide)"}`],
          min: 1,
          max: 1,
          label: "Choisis le tas dont tu sacrifies tous les permanents",
          playerId: victim.id,
          shown: all,
          kind: "pilesPick",
          piles: [first, second],
        };
        return true;
      }
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      continue;
    }
    // Karn, Scion of Urza −1 : une carte que le joueur possède, exilée avec ce marqueur, retourne dans sa main.
    if (effect.type === "exileCounterToHand") {
      if (card.choices?.[index]) continue;
      const owned = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.exile).filter((id) => g.cards[id]!.ownerId === controller.id && (g.cards[id]!.counters[effect.counter] ?? 0) > 0);
      const key = pileSplitKey(index);
      if (owned.length > 1 && !card.choices?.[key]) {
        card.cardChoice = { index: key, options: owned, min: 1, max: 1, label: `Choisis une carte que tu possèdes avec un marqueur ${effect.counter} à mettre dans ta main`, playerId: controller.id };
        return true;
      }
      const taken = (card.choices?.[key] ?? owned)[0];
      if (taken && g.cards[taken]?.zone === "exile") {
        moveCardTo(g, taken, "hand", "top");
        log(g, null, `${controller.name} met ${cardName(g, g.cards[taken]!)} dans sa main.`);
      }
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      continue;
    }
    // Karn, Scion of Urza +1 : l'adversaire choisit l'une des cartes révélées (dans la main), l'autre est exilée avec un marqueur.
    if (effect.type === "revealOpponentPicks") {
      if (card.choices?.[index]) continue;
      const want = typeof effect.count === "number" ? effect.count : effect.count === "X" ? (card.xValue ?? 0) : 0;
      const top = controller.zones.library.slice(0, Math.max(0, want));
      const opps = opponentsOf(g, controller.id).filter((p) => !p.hasConceded);
      if (top.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      const oppKey = pileOpponentKey(index);
      if (!card.choices?.[oppKey]) {
        for (const id of top) addRevealed(g, g.cards[id]!, g.turnOrder);
        announceReveal(g, controller.id, top);
        if (opps.length > 1) {
          card.cardChoice = { index: oppKey, options: opps.map((p) => `${PROLIFERATE_PLAYER}${p.id}`), min: 1, max: 1, label: "Choisis l'adversaire qui choisit l'une des cartes révélées", shown: top };
          return true;
        }
        card.choices = { ...(card.choices ?? {}), [oppKey]: opps.length === 1 ? [`${PROLIFERATE_PLAYER}${opps[0]!.id}`] : [] };
      }
      const opp = card.choices![oppKey]![0] ? g.players[card.choices![oppKey]![0].slice(PROLIFERATE_PLAYER.length)] : undefined;
      let pick: string[];
      if (top.length === 1 || !opp) pick = top.slice(0, 1);
      else if (card.choices?.[pileSplitKey(index)]) pick = card.choices[pileSplitKey(index)]!;
      else {
        card.cardChoice = { index: pileSplitKey(index), options: top, min: 1, max: 1, label: `Choisis la carte révélée que ${controller.name} met dans sa main (l'autre est exilée)`, playerId: opp.id };
        return true;
      }
      const taken = pick[0] ?? top[0]!;
      moveCardTo(g, taken, "hand", "top");
      log(g, null, `${controller.name} met ${cardName(g, g.cards[taken]!)} dans sa main.`);
      for (const id of top.filter((x) => x !== taken)) {
        const exiled = moveCardTo(g, id, "exile", "top");
        addCounters(g, exiled, effect.counter, 1);
        log(g, null, `${cardName(g, exiled)} est exilée avec un marqueur ${effect.counter}.`);
      }
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      continue;
    }
    if (effect.type === "twoPiles") {
      const cardNames = (_: GameState, ids: string[]) => ids.map((id) => cardName(g, g.cards[id]!)).join(", ");
      if (card.choices?.[index]) continue;
      const finish = () => {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
      };
      const want = typeof effect.count === "number" ? effect.count : effect.count === "X" ? (card.xValue ?? 0) : 0;
      const top = controller.zones.library.slice(0, Math.max(0, want));
      const opps = opponentsOf(g, controller.id).filter((p) => !p.hasConceded);
      if (top.length === 0 || opps.length === 0) {
        finish();
        continue;
      }
      for (const id of top) addRevealed(g, g.cards[id]!, g.turnOrder);
      announceReveal(g, controller.id, top);
      const oppKey = pileOpponentKey(index);
      if (!card.choices?.[oppKey]) {
        if (opps.length > 1) {
          card.cardChoice = { index: oppKey, options: opps.map((p) => `${PROLIFERATE_PLAYER}${p.id}`), min: 1, max: 1, label: "Choisis l'adversaire qui intervient dans le partage en deux tas", shown: top };
          return true;
        }
        card.choices = { ...(card.choices ?? {}), [oppKey]: [`${PROLIFERATE_PLAYER}${opps[0]!.id}`] };
        log(g, null, `${controller.name} révèle ${cardNames(g, top)}.`);
      }
      const opp = g.players[card.choices![oppKey]![0]!.slice(PROLIFERATE_PLAYER.length)]!;
      const separator = effect.separator === "opponent" ? opp : controller;
      const chooser = effect.separator === "opponent" ? controller : opp;
      if (!card.choices?.[pileSplitKey(index)]) {
        card.cardChoice = { index: pileSplitKey(index), options: top, min: 0, max: top.length, label: "Sépare les cartes révélées en deux tas : choisis celles du premier tas (les autres forment le second)", playerId: separator.id, kind: "pilesSplit" };
        return true;
      }
      const first = top.filter((id) => card.choices![pileSplitKey(index)]!.includes(id));
      const second = top.filter((id) => !first.includes(id));
      const label = (n: number, pile: string[]) => `${WORD_OPTION}Tas ${n} : ${pile.length > 0 ? cardNames(g, pile) : "(vide)"}`;
      if (!card.choices?.[pilePickKey(index)]) {
        card.cardChoice = {
          index: pilePickKey(index),
          options: [label(1, first), label(2, second)],
          min: 1,
          max: 1,
          label: effect.separator === "opponent" ? "Choisis le tas à mettre dans ta main" : `Choisis le tas que ${controller.name} met dans sa main`,
          playerId: chooser.id,
          shown: top,
          kind: "pilesPick",
          piles: [first, second],
        };
        return true;
      }
      const kept = card.choices[pilePickKey(index)]![0]!.startsWith(`${WORD_OPTION}Tas 1`) ? first : second;
      const other = kept === first ? second : first;
      // 401.4 : « on the bottom of your library in any order » : le contrôleur range l'autre tas avant que les cartes bougent.
      if (effect.rest !== "graveyard" && askOrder(card, orderKey(index), other, BOTTOM_ORDER_LABEL, controller.id)) return true;
      for (const id of kept) moveCardTo(g, id, "hand", "top");
      for (const id of effect.rest === "graveyard" ? other : inChosenOrder(card, orderKey(index), other)) moveCardTo(g, id, effect.rest === "graveyard" ? "graveyard" : "library", effect.rest === "graveyard" ? "top" : "bottom");
      log(g, null, `${controller.name} met ${kept.length > 0 ? cardNames(g, kept) : "aucune carte"} dans sa main${other.length > 0 ? ` et ${cardNames(g, other)} ${effect.rest === "graveyard" ? "au cimetière" : "au-dessous de sa bibliothèque"}` : ""}.`);
      finish();
      continue;
    }
    // Vote (701.38) : chacun vote à son tour, en partant du contrôleur ; les votes sont publics.
    // S'aventurer (701.49) : choisir le donjon (s'il y en a plusieurs) ou la salle suivante (s'il y a un embranchement).
    if (effect.type === "venture") {
      if (card.choices?.[index]) continue;
      const options = ventureOptions(g, controller, effect.undercity);
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options.map((o) => `${WORD_OPTION}${o}`) };
        continue;
      }
      card.cardChoice = { index, options: options.map((o) => `${WORD_OPTION}${o}`), min: 1, max: 1, label: controller.dungeon && !atBottomRoom(controller) ? `Choisis la salle suivante de ${controller.dungeon.name}` : "Choisis le donjon où entrer", kind: "venture" };
      return true;
    }
    // L'Anneau (701.54a) : le joueur choisit une créature qu'il contrôle comme porteur (il peut garder le même).
    if (effect.type === "ringTempts") {
      if (card.choices?.[index]) continue;
      const options = controller.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!));
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: "L'Anneau te tente : choisis ton porteur de l'Anneau" };
      return true;
    }
    // « Target player discards a card » : chaque joueur concerné choisit dans sa main, dans l'ordre APNAP (101.4).
    if (effect.type === "discardPlayers") {
      if (card.choices?.[index] || effect.random) continue;
      const w = effect.who;
      const players =
        w === "you" ? [controller]
        : w === "opponents" ? opponentsOf(g, controller.id)
        : w === "all" ? g.turnOrder.map((id) => g.players[id]!)
        : w === "event" ? (card.ability?.eventPlayerId ? [g.players[card.ability.eventPlayerId]!] : [])
        : typeof w === "object" && "target" in w && legal[w.target] && targets[w.target]?.kind === "player" ? [g.players[targets[w.target]!.id]!]
        : [];
      // Plaguecrafter : seuls ceux qui n'avaient rien à sacrifier (les choix de sacrifice sont déjà faits, rien n'est encore sacrifié).
      const sac = effect.ifCantSacrifice ? effects[index - 1] : undefined;
      const asked = players.filter((p) => p && !p.hasConceded && !(sac?.type === "sacrificeMany" && p.zones.battlefield.some((id) => matchesPermanent(g, g.cards[id]!, sac.filter, p.id)))).sort((a, b) => apnapRank(g, a.id) - apnapRank(g, b.id));
      let waiting = false;
      for (const [seat, p] of asked.entries()) {
        const key = discardPlayerKey(index, seat);
        if (card.choices?.[key]) continue;
        // Pas plus de cartes en main que demandé : toute la main, sans choix.
        if (p.zones.hand.length <= effect.count && !effect.orPermanent) {
          card.choices = { ...(card.choices ?? {}), [key]: [...p.zones.hand] };
          continue;
        }
        const options = effect.orPermanent ? [...p.zones.hand, ...p.zones.battlefield] : [...p.zones.hand];
        if (options.length <= effect.count) {
          card.choices = { ...(card.choices ?? {}), [key]: options };
          continue;
        }
        card.cardChoice = { index: key, options, min: effect.count, max: effect.count, label: effect.exile ? `${p.name}, choisis ${plural(effect.count, "carte")} de ta main${effect.orPermanent ? " ou un permanent que tu contrôles" : ""} à exiler` : `${p.name}, choisis ${plural(effect.count, "carte")} de ta main à défausser`, playerId: p.id };
        waiting = true;
        break;
      }
      if (waiting) return true;
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      continue;
    }
    // Demonic Consultation : nommer une carte (608.2 ; les noms des cartes de la partie : un nom absent de la bibliothèque fait tout exiler, comme n'importe quel autre).
    if (effect.type === "namedRevealUntil") {
      if (card.choices?.[index]) continue;
      const names = [...new Set(Object.values(g.cardData).filter((d) => !d.id.startsWith("token:")).flatMap((d) => (d.faces?.length ? d.faces.map((f) => f.name) : [d.name])))].sort();
      card.cardChoice = { index, options: names.map((n) => `${WORD_OPTION}${n}`), min: 1, max: 1, label: "Choisis un nom de carte" };
      return true;
    }
    // Day of the Moon : nommer une carte de créature (les noms des cartes de créature de la partie ; un autre nom ne changerait rien).
    if (effect.type === "goadChosenName") {
      if (card.choices?.[index]) continue;
      const names = [...new Set(Object.values(g.cardData).filter((d) => !d.id.startsWith("token:") && /\bCreature\b/.test(d.faces?.[0]?.typeLine ?? d.typeLine)).map((d) => d.faces?.[0]?.name ?? d.name))].sort();
      if (names.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options: names.map((n) => `${WORD_OPTION}${n}`), min: 1, max: 1, label: "Choisis un nom de carte de créature" };
      return true;
    }
    // Feather : les X autres créatures que le sort de l'événement pourrait cibler (X payé avec le déclencheur).
    if (effect.type === "copyEventSpellPerCreature") {
      if (card.choices?.[index]) continue;
      const options = copyPerCreatureOptions(g, card);
      const n = Math.min(card.xValue ?? 0, options.length);
      if (n === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: n, max: n, label: `Choisis ${plural(n, "créature", "créatures")} : une copie du sort pour chacune`, playerId: controller.id };
      return true;
    }
    // Myr Battlesphere : les permanents à engager (X), choisis au début de la résolution ; aucun : rien n'est payé.
    if (effect.type === "tapUntappedX") {
      if (card.choices?.[index]) continue;
      // Augusta, Dean of Order : « untap each creature you control, then tap any number of creatures you control » : le choix porte sur
      // l'état après le dégagement qui le précède dans la même résolution.
      const untapFirst = effects.slice(0, index).find((e): e is Extract<Effect, { type: "untapAll" }> => e.type === "untapAll");
      const { state: _state, ...loose } = effect.filter;
      const options = controller.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.filter, controller.id) || (!!untapFirst && matchesPermanent(g, g.cards[id]!, loose, controller.id) && matchesPermanent(g, g.cards[id]!, untapFirst.filter, controller.id)));
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: options.length, label: `Engager des permanents (${permanentLabel(effect.filter)}) : X = leur nombre ; aucun pour ne pas le faire`, playerId: controller.id };
      return true;
    }
    // Sevinne's Reclamation : « you may copy this spell » (seulement s'il a été lancé depuis un cimetière).
    if (effect.type === "copyThisSpell") {
      if (card.choices?.[confirmKey(index)] || !effect.optional || card.ability || (effect.ifCastFromGraveyard && !card.castFromGraveyard)) continue;
      card.cardChoice = { index: confirmKey(index), options: [card.instanceId], min: 0, max: 1, label: `Copier ${cardName(g, card)}${effect.newTargets ? " (tu pourras choisir une nouvelle cible pour la copie)" : ""} ?`, confirm: true, playerId: controller.id };
      return true;
    }
    // Stalking Leonin : « secretly choose an opponent » (le choix n'est montré qu'à son contrôleur).
    if (effect.type === "chooseSecretOpponent") {
      const key = voteKey(index, 0);
      if (card.choices?.[key]) continue;
      const foes = g.turnOrder.filter((id) => id !== controller.id && !g.players[id]!.hasConceded && !areTeammates(g, id, controller.id));
      card.secretVotes = true;
      if (foes.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [key]: foes.map((id) => `${PROLIFERATE_PLAYER}${id}`) };
        continue;
      }
      card.cardChoice = { index: key, options: foes.map((id) => `${PROLIFERATE_PLAYER}${id}`), min: 1, max: 1, label: "Choisis un adversaire en secret" };
      return true;
    }
    // The Toymaker's Trap : le nombre secret (caché aux autres joueurs, `viewFor`), l'adversaire qui devine, puis sa réponse.
    if (effect.type === "secretNumberGuess") {
      const trap = card.ability ? g.cards[card.ability.sourceId] : undefined;
      const left = Array.from({ length: effect.max }, (_, i) => i + 1).filter((n) => !(trap?.chosenNumbers ?? []).includes(n));
      const secret = secretNumberKey(index, 0);
      if (!card.choices?.[secret]) {
        if (left.length <= 1) card.choices = { ...(card.choices ?? {}), [secret]: left.map((n) => `${WORD_OPTION}${n}`) };
        else {
          card.cardChoice = { index: secret, options: left.map((n) => `${WORD_OPTION}${n}`), min: 1, max: 1, label: "Choisis en secret un nombre" };
          return true;
        }
      }
      if (card.choices![secret]!.length === 0) continue;
      const foeKey = secretNumberKey(index, 1);
      const foes = g.turnOrder.filter((id) => id !== controller.id && !g.players[id]!.hasConceded && !areTeammates(g, id, controller.id));
      if (!card.choices?.[foeKey]) {
        if (foes.length <= 1) card.choices = { ...(card.choices ?? {}), [foeKey]: foes.map((id) => `${PROLIFERATE_PLAYER}${id}`) };
        else {
          card.cardChoice = { index: foeKey, options: foes.map((id) => `${PROLIFERATE_PLAYER}${id}`), min: 1, max: 1, label: "Choisis l'adversaire qui devine le nombre" };
          return true;
        }
      }
      const foe = card.choices![foeKey]![0]?.slice(PROLIFERATE_PLAYER.length);
      const guessKey = secretNumberKey(index, 2);
      if (foe && !card.choices?.[guessKey]) {
        card.cardChoice = { index: guessKey, options: Array.from({ length: effect.max }, (_, i) => `${WORD_OPTION}${i + 1}`), min: 1, max: 1, label: `Devine le nombre choisi en secret par ${controller.name}`, playerId: foe };
        return true;
      }
      continue;
    }
    // Vislor Turlough : l'adversaire qui en prend le contrôle (sans question s'il n'y en a qu'un).
    if (effect.type === "donateSelfGoaded") {
      if (card.choices?.[index]) continue;
      const foes = g.turnOrder.filter((id) => id !== controller.id && !g.players[id]!.hasConceded && !areTeammates(g, id, controller.id));
      if (foes.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: foes.map((id) => `${PROLIFERATE_PLAYER}${id}`) };
        continue;
      }
      card.cardChoice = { index, options: foes.map((id) => `${PROLIFERATE_PLAYER}${id}`), min: 1, max: 1, label: "Choisis l'adversaire qui en prend le contrôle" };
      return true;
    }
    // Midnight Crusader Shuttle : le contrôleur choisit une créature de chaque joueur concerné.
    if (effect.type === "takeControlChosen") {
      const eventPlayer = card.ability?.eventPlayerId ? g.players[card.ability.eventPlayerId] : undefined;
      for (const { player: p, seat } of sacrificeOrder(g, effect.who, controller, eventPlayer, targets, legal, card)) {
        const key = sacrificeKey(index, seat);
        if (card.choices?.[key]) continue;
        const options = p.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!));
        if (options.length <= 1) {
          card.choices = { ...(card.choices ?? {}), [key]: options };
          continue;
        }
        card.cardChoice = { index: key, options, min: 1, max: 1, label: `Choisis une créature de ${p.name} dont tu prends le contrôle jusqu'à la fin du tour` };
        return true;
      }
      continue;
    }
    // This Is How It Ends : chaque joueur concerné choisit une créature qu'il possède à mélanger dans sa bibliothèque.
    if (effect.type === "shuffleOwnCreature") {
      const eventPlayer = card.ability?.eventPlayerId ? g.players[card.ability.eventPlayerId] : undefined;
      for (const { player: p, seat } of sacrificeOrder(g, effect.who, controller, eventPlayer, targets, legal, card)) {
        const key = sacrificeKey(index, seat);
        if (card.choices?.[key]) continue;
        // « another creature » : pas la créature ciblée par le sort (déjà mélangée à la résolution).
        const targeted = new Set(targets.flatMap((t, i) => (legal[i] && t.kind === "card" ? [t.id] : [])));
        const options = g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield).filter((id) => g.cards[id]!.ownerId === p.id && !targeted.has(id) && isCreature(g, g.cards[id]!));
        if (options.length <= 1) {
          card.choices = { ...(card.choices ?? {}), [key]: options };
          continue;
        }
        card.cardChoice = { index: key, options, min: 1, max: 1, label: `${p.name}, choisis une créature que tu possèdes à mélanger dans ta bibliothèque`, playerId: p.id };
        return true;
      }
      continue;
    }
    // Choix scélérat (701.55) : chaque joueur concerné choisit une option, dans l'ordre APNAP (701.55d), autant de fois qu'il y fait face (701.55c).
    if (effect.type === "villainousChoice") {
      if (card.choices?.[index]) continue;
      if (!card.choices?.[villainFacingKey(index)]) {
        const facing = villainFacingPlayers(g, card, effect.facing, controller, targets, legal, index);
        if (facing === "wait") return true;
        card.choices = { ...(card.choices ?? {}), [villainFacingKey(index)]: facing.flatMap((p) => Array.from({ length: 1 + (effect.notVillainous ? 0 : villainExtraTimes(g, p.id)) }, () => p.id)) };
      }
      const facing = card.choices![villainFacingKey(index)]!;
      let waiting = false;
      for (const [seat, id] of facing.entries()) {
        const key = villainKey(index, seat);
        if (card.choices?.[key]) continue;
        const p = g.players[id];
        if (!p || p.hasConceded) {
          card.choices = { ...(card.choices ?? {}), [key]: [] };
          continue;
        }
        card.cardChoice = { index: key, options: VILLAIN_OPTIONS.map((o) => `${WORD_OPTION}${o}`), min: 1, max: 1, label: effect.notVillainous ? `${p.name}, choix de ${cardName(g, card)} : la première option du texte de la carte, ou la seconde (« If the player doesn't »)` : `${p.name}, choix scélérat de ${cardName(g, card)} : la première ou la seconde option du texte de la carte`, playerId: p.id };
        waiting = true;
        break;
      }
      if (waiting) return true;
      for (const [seat, id] of facing.entries()) {
        const said = card.choices?.[villainKey(index, seat)]?.[0];
        if (said) log(g, null, `${g.players[id]!.name} choisit ${said.slice(WORD_OPTION.length).toLowerCase()} du ${effect.notVillainous ? "choix" : "choix scélérat"} de ${cardName(g, card)}.`);
      }
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      continue;
    }
    if (effect.type === "vote") {
      if (card.choices?.[index]) continue;
      const voters = voteParticipants(g, controller.id, effect);
      for (const [seat, p] of voters.entries()) {
        const key = voteKey(index, seat);
        if (card.choices?.[key]) continue;
        // Les votes déjà exprimés sont publics (701.38) : l'interface en montre le décompte ; un vote secret ne montre rien avant la révélation.
        const votes = effect.secret
          ? []
          : voters.flatMap((v, s) => {
              const said = card.choices?.[voteKey(index, s)]?.[0]?.slice(WORD_OPTION.length);
              return said ? [{ name: v.name, option: said }] : [];
            });
        const extra = seat > 0 && voters[seat - 1]?.id === p.id;
        if (effect.secret) card.secretVotes = true;
        if (effect.forCreature) {
          // Vault 11 : une créature sur le champ de bataille, ou aucune (« up to one creature »).
          const creatures = Object.values(g.cards).filter((c) => c.zone === "battlefield" && isCreature(g, c)).map((c) => c.instanceId);
          card.cardChoice = { index: key, options: [...creatures, `${WORD_OPTION}${extra ? NO_EXTRA_VOTE : NO_CREATURE_VOTE}`], min: 1, max: 1, label: `${p.name}, ${extra ? "vote secret supplémentaire" : "vote secret"} : une créature (ou aucune)`, playerId: p.id, kind: "vote", votes };
          return true;
        }
        const options = voteOptionsFor(g, effect, p);
        const what = effect.voters === "opponents" ? "choix secret" : effect.secret ? (extra ? "vote secret supplémentaire" : "vote secret") : extra ? "vote supplémentaire" : "vote";
        card.cardChoice = { index: key, options: [...options, ...(extra ? [NO_EXTRA_VOTE] : [])].map((o) => `${WORD_OPTION}${o}`), min: 1, max: 1, label: `${p.name}, ${what} : ${options.join(" ou ")}`, playerId: p.id, kind: "vote", votes };
        return true;
      }
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      continue;
    }
    if (effect.type === "clash") {
      if (card.choices?.[index]) continue;
      // Les effets qui précèdent et touchent la bibliothèque (Research the Deep : « Draw a card. Clash… ») ont lieu avant la révélation.
      if (card.appliedBefore === undefined && effects.slice(0, index).some((e) => e.type === "draw" || e.type === "mill")) {
        applySpellEffects(g, card, effects.slice(0, index), targets, legal);
        card.appliedBefore = index;
      }
      const finish = (result: string[]) => {
        card.choices = { ...(card.choices ?? {}), [index]: [], [clashResultKey(index)]: result };
      };
      const opps = opponentsOf(g, controller.id).filter((p) => !p.hasConceded);
      const oppKey = clashOpponentKey(index);
      if (!card.choices?.[oppKey]) {
        if (opps.length === 0) {
          finish([]);
          continue;
        }
        if (opps.length > 1 || effect.optional) {
          card.cardChoice = {
            index: oppKey,
            options: opps.map((p) => `${PROLIFERATE_PLAYER}${p.id}`),
            min: effect.optional ? 0 : 1,
            max: 1,
            label: effect.optional ? "Tu peux affronter un adversaire : choisis-le (ou aucun)" : "Choisis l'adversaire à affronter",
          };
          return true;
        }
        card.choices = { ...(card.choices ?? {}), [oppKey]: [`${PROLIFERATE_PLAYER}${opps[0]!.id}`] };
      }
      const opp = g.players[card.choices![oppKey]![0]?.slice(PROLIFERATE_PLAYER.length) ?? ""];
      if (!opp) {
        finish([]); // « you may clash » : refusé
        continue;
      }
      const clashers = [controller, opp].sort((a, b) => apnapRank(g, a.id) - apnapRank(g, b.id));
      if (!card.choices?.[clashResultKey(index)]) {
        const mv = (p: PlayerState) => {
          const top = p.zones.library[0];
          return top ? (g.cardData[g.cards[top]!.cardId]?.manaValue ?? 0) : -1;
        };
        for (const p of clashers) {
          const top = p.zones.library[0];
          if (top) addRevealed(g, g.cards[top]!, g.turnOrder);
          if (top) announceReveal(g, p.id, [top]);
          log(g, null, top ? `${p.name} révèle ${cardName(g, g.cards[top]!)} (valeur de mana ${mv(p)}).` : `${p.name} n'a pas de carte à révéler.`);
        }
        const won = mv(controller) > mv(opp);
        log(g, null, `${controller.name} ${won ? "gagne" : "ne gagne pas"} l'affrontement contre ${opp.name}.`);
        card.choices = { ...(card.choices ?? {}), [clashResultKey(index)]: [won ? "win" : "lose", opp.id, mv(opp) > mv(controller) ? "win" : "lose"] };
      }
      for (const [seat, p] of clashers.entries()) {
        const key = clashBottomKey(index, seat);
        if (card.choices?.[key]) continue;
        const top = p.zones.library[0];
        if (!top) {
          card.choices = { ...(card.choices ?? {}), [key]: [] };
          continue;
        }
        card.cardChoice = { index: key, options: [top], min: 0, max: 1, label: `Mettre ${cardName(g, g.cards[top]!)} au-dessous de ta bibliothèque ? (sinon elle reste dessus)`, playerId: p.id, confirm: true };
        return true;
      }
      // Toutes les réponses sont données : les cartes choisies vont dessous en même temps.
      for (const [seat, p] of clashers.entries()) {
        const top = p.zones.library[0];
        if (top && card.choices![clashBottomKey(index, seat)]!.includes(top)) {
          moveCardTo(g, top, "library", "bottom");
          log(g, null, `${p.name} met la carte révélée au-dessous de sa bibliothèque.`);
        }
      }
      card.choices = { ...card.choices, [index]: [] };
      continue;
    }
    // Bow of Nylea : « Put up to four target cards from your graveyard on the bottom of your library in any order » : une fois les cibles connues, leur propriétaire les range (401.4).
    if (isGraveyardBottom(effects[index]) && !isGraveyardBottom(effects[index - 1])) {
      const ids = graveyardBottomRun(g, effects, index, targets, legal);
      const owner = ids[0] ? g.cards[ids[0]]!.ownerId : controller.id;
      if (askOrder(card, orderKey(index), ids, BOTTOM_ORDER_LABEL, owner)) return true;
    }
    // The Wedding of River Song : la carte de la main à exiler avec des marqueurs de temps (après la pioche qui précède) ; « target opponent does the same » : l'adversaire ciblé choisit.
    if (effect.type === "exileFromHandTime") {
      if (card.choices?.[index]) continue;
      if ((card.appliedBefore ?? 0) < index) {
        applySpellEffects(g, card, effects.slice(0, index), targets, legal);
        card.appliedBefore = index;
      }
      const t = effect.who === "you" ? undefined : targets[effect.who.target];
      const chooser = effect.who === "you" ? controller : t?.kind === "player" && legal[effect.who.target] ? g.players[t.id] : undefined;
      const options = (chooser?.zones.hand ?? []).filter((id) => !effect.nonland || !/\bLand\b/.test(faceTypeLine(g, g.cards[id]!, 0)));
      if (!chooser || options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: 1, label: `Tu peux exiler une carte${effect.nonland ? " non-terrain" : ""} de ta main avec autant de marqueurs de temps que sa valeur de mana`, playerId: chooser.id };
      return true;
    }
    // The Day of the Doctor IV : d'abord les créatures gardées (jusqu'à `max` du sous-type), puis oui / non pour l'exil des autres.
    if (effect.type === "chooseKeepExileOthers") {
      if (!card.choices?.[index]) {
        const options = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield).filter((id) => hasCreatureType(g, g.cards[id]!, effect.subtype));
        card.cardChoice = { index, options, min: 0, max: Math.min(effect.max, options.length), label: `Choisis jusqu'à ${effect.max} ${effect.subtype} (ils ne seront pas exilés)`, playerId: controller.id };
        if (options.length === 0) card.choices = { ...(card.choices ?? {}), [index]: [] };
        else return true;
      }
      if (!card.choices?.[confirmKey(index)]) {
        card.cardChoice = { index: confirmKey(index), options: [card.instanceId], min: 0, max: 1, label: `Exiler toutes les autres créatures ? (${cardName(g, card)} t'inflige alors ${effect.damage} blessures)`, confirm: true, playerId: controller.id };
        return true;
      }
      continue;
    }
    // Clockspinning : le marqueur choisi sur la cible, et retirer ou ajouter (une seule question : « Retirer / Ajouter un marqueur X »).
    if (effect.type === "counterTweak") {
      if (card.choices?.[index]) continue;
      const t = legal[effect.target] && targets[effect.target]?.kind === "card" ? g.cards[(targets[effect.target] as { id: string }).id] : undefined;
      const kinds = t ? Object.keys(t.counters).filter((k) => (t.counters[k] ?? 0) > 0) : [];
      if (!t || kinds.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options: counterTweakOptions(kinds), min: 1, max: 1, label: `Choisis un marqueur sur ${cardName(g, t)} : le retirer, ou en mettre un autre`, playerId: controller.id };
      return true;
    }
    // Idris : le permanent à exiler, parmi ceux du contrôleur (obligatoire s'il y en a un).
    if (effect.type === "exileChosenOwn") {
      if (card.choices?.[index]) continue;
      const src = card.ability ? g.cards[card.ability.sourceId] : undefined;
      const options = controller.zones.battlefield.filter((id) => (!effect.another || id !== src?.instanceId) && matchesPermanent(g, g.cards[id]!, effect.filter, controller.id));
      // Abdel Adrian : « any number of » (de 0 à tous, au choix du contrôleur).
      if (effect.upTo !== undefined) {
        if (options.length === 0) {
          card.choices = { ...(card.choices ?? {}), [index]: [] };
          continue;
        }
        card.cardChoice = { index, options, min: 0, max: effect.upTo === "any" ? options.length : Math.min(effect.upTo, options.length), label: "Choisis les permanents à exiler", playerId: controller.id };
        return true;
      }
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: "Choisis le permanent à exiler", playerId: controller.id };
      return true;
    }
    // Âme liée (702.95a) : la créature à apparier (facultatif), parmi les créatures non appariées du contrôleur.
    if (effect.type === "soulbondPair") {
      if (card.choices?.[index]) continue;
      const src = card.ability ? g.cards[card.ability.sourceId] : undefined;
      const free = (c: CardInstance | undefined): c is CardInstance => !!c && c.zone === "battlefield" && c.controllerId === controller.id && isCreature(g, c) && !pairedPartner(g, c);
      const options = !free(src) ? [] : effect.event ? [card.ability?.eventCardId ?? ""].filter((id) => id !== src.instanceId && free(g.cards[id])) : controller.zones.battlefield.filter((id) => id !== src.instanceId && free(g.cards[id]));
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: 1, label: `Tu peux apparier ${cardName(g, src!)} avec une autre créature (âme liée)`, playerId: controller.id };
      return true;
    }
    // Amy Pond : la carte suspendue qui perd les marqueurs de temps.
    if (effect.type === "removeTimeSuspended") {
      if (card.choices?.[index]) continue;
      const options = controller.zones.exile.filter((id) => isSuspended(g, g.cards[id]!));
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: "Choisis une carte suspendue qui perd des marqueurs de temps", playerId: controller.id };
      return true;
    }
    // Voyage dans le temps (701.56a) : les effets qui précèdent ont lieu d'abord (les cartes exilées avec des marqueurs de temps comptent déjà),
    // puis le joueur choisit les objets qui reçoivent un marqueur, puis ceux qui en perdent un (chaque objet au plus une fois).
    if (effect.type === "timeTravel") {
      if (card.choices?.[index] && card.choices?.[timeTravelRemoveKey(index)]) continue;
      if ((card.appliedBefore ?? 0) < index) {
        applySpellEffects(g, card, effects.slice(0, index), targets, legal);
        card.appliedBefore = index;
      }
      const options = timeTravelObjects(g, controller.id);
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [], [timeTravelRemoveKey(index)]: [] };
        continue;
      }
      if (!card.choices?.[index]) {
        card.cardChoice = { index, options, min: 0, max: options.length, label: "Voyage dans le temps : choisis les permanents et les cartes suspendues qui reçoivent un marqueur de temps (les autres pourront en perdre un)", playerId: controller.id };
        return true;
      }
      const rest = options.filter((id) => !card.choices![index]!.includes(id));
      if (rest.length === 0) {
        card.choices = { ...card.choices, [timeTravelRemoveKey(index)]: [] };
        continue;
      }
      card.cardChoice = { index: timeTravelRemoveKey(index), options: rest, min: 0, max: rest.length, label: "Voyage dans le temps : choisis ceux qui perdent un marqueur de temps", playerId: controller.id };
      return true;
    }
    // 401.4 : une fois les prises faites, les cartes laissées « on the bottom of your library in any order » sont rangées par leur propriétaire.
    if (card.choices?.[index]) {
      if (askBottomOrder(g, card, effect, index, controller)) return true;
      continue;
    }
    // Malevolent Hermit : « counter target spell unless its controller pays {3} » : son contrôleur répond (et paie) avant la résolution.
    if (effect.type === "counter" && (effect.unlessPay || effect.unlessPayPer)) {
      const t = legal[effect.target] && targets[effect.target]?.kind === "card" ? g.cards[(targets[effect.target] as { id: string }).id] : undefined;
      if (t && t.zone === "stack" && !t.ability && !cantBeCountered(g, t)) {
        // Montant variable (Oppressive Will, Spell Rupture) : lu maintenant, à la résolution ; un montant nul se paie sans rien dépenser.
        let cost = effect.unlessPay ?? "";
        if (effect.unlessPayPer) {
          const n = Math.max(0, makeEffectContext(g, card, effects, targets, legal).amountOf(effect.unlessPayPer.amount)) * effect.unlessPayPer.each;
          const base = /^\{(\d+)\}$/.exec(cost);
          cost = base ? `{${parseInt(base[1]!, 10) + n}}` : n > 0 ? `${cost}{${n}}` : cost;
        }
        if (!cost || cost === "{0}") {
          card.choices = { ...(card.choices ?? {}), [index]: [card.instanceId] };
          continue;
        }
        card.cardChoice = {
          index,
          options: [card.instanceId],
          min: 0,
          max: 1,
          label: `Payer ${cost} pour que ${cardName(g, t)} ne soit pas contré(e) ?`,
          playerId: t.controllerId,
          confirm: true,
          payMana: cost,
        };
        log(g, null, `${g.players[t.controllerId]!.name} peut payer ${cost} pour éviter que ${cardName(g, t)} soit contré(e).`);
        return true;
      }
    }
    // The Eternal Wanderer −4 : une créature par joueur, choisie par le contrôleur de la capacité.
    if (effect.type === "keepOnePerPlayer") {
      const types = effect.types ?? ["creature"];
      // Un même permanent peut être choisi pour plusieurs types (Tragic Arrogance : une créature-artefact peut être l'artefact et la créature).
      for (const [ti, type] of types.entries()) {
        const key = keepKey(index, ti);
        if (card.choices?.[key]) {
          continue;
        }
        const options = g.turnOrder
          .map((id) => g.players[id]!)
          .filter((p) => !p.hasConceded)
          .flatMap((p) => p.zones.battlefield)
          .filter((id) => (type === "creature" ? isCreature(g, g.cards[id]!) : new RegExp(`\\b${type}\\b`, "i").test(currentTypeLine(g, g.cards[id]!))));
        const owners = new Set(options.map((id) => g.cards[id]!.controllerId));
        if (options.length === owners.size) {
          card.choices = { ...(card.choices ?? {}), [key]: options };
          continue;
        }
        const noun = { artifact: "artefact", creature: "créature", enchantment: "enchantement", planeswalker: "planeswalker" }[type] ?? type;
        card.cardChoice = { index: key, options, min: owners.size, max: owners.size, label: `Choisis un(e) ${noun} par joueur${effect.allNonland ? " (les autres permanents non-terrain seront sacrifiés)" : " (les autres seront sacrifiées)"}`, perPlayer: true };
        log(g, null, `${controller.name} choisit un(e) ${noun} par joueur pour ${cardName(g, card)}.`);
        return true;
      }
      continue;
    }
    // New Blood : le type de créature à remplacer se choisit à la résolution (612.2) ; les types sont proposés sous « type:<Nom> ».
    if (effect.type === "replaceCreatureType") {
      const t = legal[effect.target] && targets[effect.target]?.kind === "card" ? g.cards[(targets[effect.target] as { id: string }).id] : undefined;
      if (!t || t.zone !== "battlefield") {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      const options = creatureTypesInGame(g).map((name) => `${CREATURE_TYPE_OPTION}${name}`);
      card.cardChoice = { index, options, min: 1, max: 1, label: `Choisis le type de créature à remplacer par ${effect.to} sur ${cardName(g, t)}`, playerId: controller.id };
      log(g, null, `${controller.name} choisit le type de créature à remplacer pour ${cardName(g, card)}.`);
      return true;
    }
    // Spellskite (115.7c) : si plusieurs cibles peuvent devenir la source, son contrôleur choisit laquelle change (parmi les cartes ciblées).
    if (effect.type === "changeTargets" && effect.toSelf) {
      const spell = legal[effect.target] && targets[effect.target]?.kind === "card" ? g.cards[(targets[effect.target] as { id: string }).id] : undefined;
      const self = card.ability ? g.cards[card.ability.sourceId] : card;
      const slots = spell && spell.zone === "stack" && self ? retargetSlotsToSelf(g, spell, self) : [];
      const options = [...new Set(slots.flatMap((k) => (spell!.targets![k]!.kind === "card" ? [spell!.targets![k]!.id] : [])))];
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: `Choisis la cible de ${cardName(g, spell!)} qui devient ${cardName(g, self!)}`, playerId: controller.id };
      log(g, null, `${controller.name} choisit la cible à changer pour ${cardName(g, card)}.`);
      return true;
    }
    // Ripples of Potential : parmi les permanents à soi qui prolifèrent (choisis juste avant), ceux qui seront mis hors phase.
    if (effect.type === "phaseOutProliferated") {
      const options = (card.choices?.[index - 1] ?? []).filter((id) => {
        const c = g.cards[id];
        return !!c && c.zone === "battlefield" && c.controllerId === controller.id && Object.values(c.counters).some((n) => n > 0);
      });
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: options.length, label: "Choisis les permanents qui ont reçu un marqueur et qui sortent de phase (autant que tu veux)", playerId: controller.id };
      return true;
    }
    // Prolifération : les permanents et les joueurs qui ont au moins un marqueur (les joueurs sont proposés sous « joueur:<id> »).
    if (effect.type === "proliferate") {
      // Les marqueurs que les effets précédents du même sort ou de la même capacité posent avant la prolifération comptent déjà (Courage in Crisis).
      const gaining = new Set<string>();
      for (const earlier of effects.slice(0, index)) {
        if (earlier.type === "counterTarget" && earlier.count > 0 && legal[earlier.target] && targets[earlier.target]?.kind === "card") gaining.add((targets[earlier.target] as { id: string }).id);
        if (earlier.type === "counterAll" && earlier.count > 0) {
          for (const id of g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield)) if (matchesPermanent(g, g.cards[id]!, earlier.filter, controller.id)) gaining.add(id);
        }
        if (earlier.type === "counterSelf" && earlier.count > 0 && card.ability?.sourceId) gaining.add(card.ability.sourceId);
      }
      const hasCounter = (id: string) => g.cards[id]?.zone === "battlefield" && (gaining.has(id) || Object.values(g.cards[id]!.counters).some((n) => n > 0));
      const options = [
        ...g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield).filter(hasCounter),
        ...g.turnOrder
          .map((id) => g.players[id]!)
          .filter((p) => !p.hasConceded && (p.poison > 0 || Object.values(p.counters).some((n) => n > 0)))
          .map((p) => `${PROLIFERATE_PLAYER}${p.id}`),
      ];
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      // Expansion Algorithm : « Proliferate X times » : un choix par prolifération (les marqueurs ajoutés par les premières ne créent pas de nouvelle option).
      if (effect.times !== undefined) {
        const n = Math.max(0, Math.min(99, resolveAmount(effect.times, card.xValue ?? 0, 0)));
        const j = Array.from({ length: n }, (_, k) => k).find((k) => !card.choices?.[distributeKey(index, k)]);
        if (j === undefined) continue;
        card.cardChoice = { index: distributeKey(index, j), options, min: 0, max: options.length, label: `Prolifération ${j + 1} sur ${n} : choisis les permanents et les joueurs qui reçoivent un marqueur de plus de chaque type déjà présent`, proliferate: true };
        return true;
      }
      card.cardChoice = { index, options, min: 0, max: options.length, label: "Prolifération : choisis les permanents et les joueurs qui reçoivent un marqueur de plus de chaque type déjà présent", proliferate: true };
      log(g, null, `${controller.name} choisit quoi prolifèrer.`);
      return true;
    }
    // Sacrifice obligatoire (« sacrifice another artifact ») : le contrôleur choisit dans la fenêtre commune.
    if (effect.type === "sacrifice" && !card.ability?.choice) {
      const sourceId = card.ability?.sourceId;
      const options = controller.zones.battlefield.filter(
        (id) => matchesPermanent(g, g.cards[id]!, effect.filter, controller.id) && !(effect.another && id === sourceId),
      );
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: `Choisis un(e) ${permanentLabel(effect.filter)} à sacrifier` };
      log(g, null, `${controller.name} choisit quoi sacrifier pour ${cardName(g, card)}.`);
      return true;
    }
    // Spirit-Sister's Call : un permanent qui partage un type de carte avec la carte visée (facultatif).
    if (effect.type === "sacrificeSharedReturn") {
      const chosen = g.cards[card.targets?.[effect.target]?.id ?? ""];
      const types = chosen?.zone === "graveyard" ? parseTypeLine(g.cardData[chosen.cardId]?.typeLine.split(" // ")[0] ?? "").types : [];
      const options = types.length > 0 ? controller.zones.battlefield.filter((id) => characteristics(g, g.cards[id]!).types.some((t) => types.includes(t))) : [];
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: 1, label: `Tu peux sacrifier un permanent qui partage un type de carte avec ${cardName(g, chosen!)} (il reviendra sur le champ de bataille)` };
      return true;
    }
    // Teyo, Geometric Tactician : gauche ou droite.
    // Zimone's Hypothesis : impair ou pair.
    if (effect.type === "chooseParity") {
      card.cardChoice = { index, options: [`${WORD_OPTION}Impair`, `${WORD_OPTION}Pair`], min: 1, max: 1, label: "Choisis impair ou pair (zéro est pair) : les créatures dont la force a cette parité retournent en main" };
      return true;
    }
    // « Put a +1/+1 counter on a creature » : le permanent est choisi à la résolution (sans ciblage).
    if (effect.type === "counterChosen") {
      const options = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield).filter((id) => matchesPermanent(g, g.cards[id]!, effect.filter, controller.id));
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: effect.optional ? 0 : 1, max: 1, label: `${effect.optional ? "Tu peux choisir" : "Choisis"} un(e) ${permanentLabel(effect.filter)} qui reçoit un marqueur ${effect.kind}` };
      return true;
    }
    // White Plume Adventurer : « Untap a creature you control » : la créature est choisie à la résolution (sans ciblage).
    if (effect.type === "untapChosen") {
      const options = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield).filter((id) => matchesPermanent(g, g.cards[id]!, effect.filter, controller.id));
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: `Choisis un(e) ${permanentLabel(effect.filter)} à dégager` };
      return true;
    }
    if (effect.type === "chooseAttackDirection") {
      card.cardChoice = { index, options: [`${WORD_OPTION}Gauche`, `${WORD_OPTION}Droite`], min: 1, max: 1, label: "Choisis une direction : gauche (le joueur suivant dans l'ordre du tour) ou droite" };
      return true;
    }
    // Leori : le type de planeswalker (parmi ceux des cartes de la partie).
    if (effect.type === "delayedCopyTriggers" && effect.chooseType) {
      const types = [...new Set(Object.values(g.cardData).filter((d) => /\bPlaneswalker\b/.test(d.typeLine)).flatMap((d) => (d.typeLine.split("—")[1] ?? "").trim().split(/\s+/).filter(Boolean)))].sort();
      if (types.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options: types.map((t) => `${WORD_OPTION}${t}`), min: 1, max: 1, label: "Choisis un type de planeswalker" };
      return true;
    }
    // Chandra, Legacy of Fire : les permanents (avec ce marqueur) dont on retire un marqueur, autant qu'on veut.
    if (effect.type === "removeCounterEach") {
      const options = controller.zones.battlefield.filter((id) => (g.cards[id]!.counters[effect.kind] ?? 0) > 0 && matchesPermanent(g, g.cards[id]!, { ...effect.filter, controller: "you" }, controller.id));
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: options.length, label: `Choisis les permanents dont retirer un marqueur ${counterLabel(effect.kind)}` };
      return true;
    }
    // Valakut Awakening : les cartes de la main à mettre au-dessous de la bibliothèque (autant qu'on veut, dans l'ordre choisi).
    if (effect.type === "handToBottomDraw") {
      const options = [...controller.zones.hand].filter((id) => id !== card.instanceId);
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: options.length, label: "Choisis les cartes de ta main à mettre au-dessous de ta bibliothèque (dans cet ordre) ; tu pioches ensuite autant de cartes plus une" };
      return true;
    }
    // Heart-Shaped Herb : la créature à sacrifier (facultatif).
    if (effect.type === "sacrificeReturn") {
      const options = controller.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!));
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: 1, label: "Tu peux sacrifier une créature (elle reviendra avec des marqueurs +1/+1)" };
      return true;
    }
    // Greater Good : « discard three cards » (choisies dans la main).
    if (effect.type === "discardChoose") {
      if (effect.drawFirst !== undefined && !card.drewFirst) {
        drawCards(g, controller, drawFirstCount(g, controller, effect.drawFirst, card.xValue ?? 0, card.ability?.sacrificedStats));
        card.drewFirst = true;
      }
      if (effect.unlessCostNonbasicLand && card.ability?.sacrificedNonbasicLandType) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      const options = [...controller.zones.hand];
      const typed = effect.unlessType ? options.filter((id) => new RegExp(`\\b${effect.unlessType}\\b`, "i").test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "")) : [];
      if (effect.optional) {
        if (options.length === 0) {
          card.choices = { ...(card.choices ?? {}), [index]: [] };
          continue;
        }
        card.cardChoice = { index, options, min: 0, max: Math.min(effect.count, options.length), label: `Tu peux défausser ${effect.anyNumber ? "autant de cartes que tu veux" : plural(effect.count, "carte")}${effect.thenDraw ? ` pour piocher ${plural(effect.thenDraw, "carte")}` : ""}${effect.learn ? " (apprendre)" : ""}` };
        return true;
      }
      if (options.length <= effect.count && typed.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      if (typed.length > 0) {
        card.cardChoice = { index, options, min: 1, max: Math.min(effect.count, options.length), label: `Choisis ${plural(effect.count, "carte")} de ta main à défausser (une seule suffit si c'est une carte ${effect.unlessType === "artifact" ? "d'artefact" : effect.unlessType})`, lessIfType: effect.unlessType! };
        return true;
      }
      card.cardChoice = { index, options, min: effect.count, max: effect.count, label: `Choisis ${plural(effect.count, "carte")} de ta main à ${effect.exileLinked ? "exiler" : "défausser"}` };
      return true;
    }
    // Cavalier of Gales : les cartes de la main à remettre sur le dessus.
    if (effect.type === "handToTop") {
      if (effect.drawFirst && !card.drewFirst) {
        drawCards(g, controller, effect.drawFirst);
        card.drewFirst = true;
      }
      const options = [...controller.zones.hand];
      if (options.length <= effect.count) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: effect.count, max: effect.count, label: `Choisis ${plural(effect.count, "carte")} de ta main à mettre sur le dessus de ta bibliothèque (la première choisie sera dessus)` };
      return true;
    }
    // Sylvan Library : pioche en plus, puis les cartes piochées ce tour qui doivent être payées ou remises.
    if (effect.type === "chooseDrawn") {
      if (effect.drawFirst && !card.drewFirst) {
        const drawsBefore = controller.drawsThisTurn?.turn === g.turn.number ? controller.drawsThisTurn.count : 0;
        drawCards(g, controller, effect.drawFirst);
        card.drewFirst = true;
        // « If you do » : si la pioche supplémentaire n'a pas eu lieu (Narset, Parter of Veils…), rien à choisir ni à payer (608.2c).
        const drawsAfter = controller.drawsThisTurn?.turn === g.turn.number ? controller.drawsThisTurn.count : 0;
        if (drawsAfter === drawsBefore) {
          card.choices = { ...(card.choices ?? {}), [index]: [] };
          continue;
        }
      }
      const drawn = controller.drawnThisTurn?.turn === g.turn.number ? controller.drawnThisTurn.ids : [];
      const options = drawn.filter((id) => g.cards[id]?.zone === "hand" && controller.zones.hand.includes(id));
      if (options.length <= effect.count) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: effect.count, max: effect.count, label: `Étape 1/2 : choisis ${plural(effect.count, "carte")} de ta main piochées ce tour (à l'étape 2, tu paieras des points de vie pour chacune que tu gardes ; les autres iront sur le dessus de ta bibliothèque)` };
      return true;
    }
    if (effect.type === "payLifeOrTop") {
      const options = (card.choices?.[index - 1] ?? []).filter((id) => g.cards[id]?.zone === "hand");
      // On ne paie des points de vie que si on les a (règle 119.4).
      const affordable = controller.life > 0 ? Math.floor(controller.life / effect.life) : 0;
      const max = Math.min(options.length, affordable);
      if (max === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max, label: `Étape 2/2 : parmi les cartes choisies, coche celles que tu gardes en payant ${effect.life} points de vie chacune (les autres vont sur le dessus de ta bibliothèque ; ne coche rien pour tout remettre)` };
      return true;
    }
    // Pyre of Heroes : une créature qui partage un type avec la sacrifiée, de valeur de mana +1.
    if (effect.type === "searchSharingType") {
      const sacrificed = card.ability?.eventDataId ? g.cardData[card.ability.eventDataId] : undefined;
      const face = sacrificed?.faces?.[card.ability?.eventFaceIndex ?? 0] ?? sacrificed;
      const options = sacrificed
        ? controller.zones.library.filter((id) => {
            const d = g.cardData[g.cards[id]!.cardId];
            const f = d?.faces?.[0] ?? d;
            return !!d && !!f && /\bCreature\b/.test(f.typeLine) && d.manaValue === sacrificed.manaValue + effect.mvPlus &&
              sharesCreatureType({ typeLine: f.typeLine, oracleText: f.oracleText ?? "" }, { typeLine: face!.typeLine, oracleText: face!.oracleText ?? "" });
          })
        : [];
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      for (const id of options) addRevealed(g, g.cards[id]!, [controller.id]);
      card.cardChoice = { index, options, min: 0, max: 1, label: `Choisis une créature de valeur de mana ${sacrificed!.manaValue + effect.mvPlus} à mettre sur le champ de bataille` };
      return true;
    }
    // Descendants' Fury : une des créatures qui ont infligé des blessures de combat.
    if (effect.type === "sacrificeOneReveal") {
      const options = (card.ability?.batch ?? []).filter((id) => g.cards[id]?.zone === "battlefield" && g.cards[id]!.controllerId === controller.id);
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: "Choisis la créature à sacrifier" };
      return true;
    }
    // Titan of Industry : la créature qui reçoit le marqueur bouclier.
    if (effect.type === "shieldCounter") {
      const options = controller.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!));
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: "Choisis la créature qui reçoit un marqueur bouclier" };
      return true;
    }
    // Haunting Voyage, Wake the Dead : des cartes de créature de son cimetière.
    if (effect.type === "returnCards") {
      const type = effect.chosenType ? card.chosenType : undefined;
      const options = controller.zones.graveyard.filter((id) => {
        const d = g.cardData[g.cards[id]!.cardId];
        const t = d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "";
        if (effect.permanents) {
          const mv = manaValueOfCost(d?.faces?.[0]?.manaCost ?? d?.manaCost ?? "");
          return (/\bArtifact\b/.test(t) || (/\bEnchantment\b/.test(t) && !/\bAura\b/.test(t))) && mv <= (card.xValue ?? 0);
        }
        return /\bCreature\b/.test(t) && (!effect.chosenType || (!!type && typeLineHasCreatureType(t, d?.faces?.[0]?.oracleText ?? d?.oracleText ?? "", type)));
      });
      const count = effect.allIfForetold && card.foretold ? options.length : effect.count === "X" ? (card.xValue ?? 0) : effect.count;
      if (options.length === 0 || (options.length <= count && !effect.upTo)) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      const what = effect.permanents ? `carte${count > 1 ? "s" : ""} d'artefact ou d'enchantement non-Aura de valeur de mana ${count} ou moins` : type ? `carte${count > 1 ? "s" : ""} de créature ${type}` : `carte${count > 1 ? "s" : ""} de créature`;
      card.cardChoice = { index, options, min: (effect.count === "X" && !effect.upTo) || effect.required ? count : 0, max: count, label: `Choisis jusqu'à ${count} ${what} de ton cimetière à mettre sur le champ de bataille` };
      if ((effect.count === "X" && !effect.upTo) || effect.required) card.cardChoice.label = `Choisis ${count} ${what} de ton cimetière à mettre sur le champ de bataille`;
      return true;
    }
    // Scarlet Witch : un sort (Héros ou non-créature) parmi les cartes exilées avec la source, lancé sans payer son coût de mana.
    if (effect.type === "castExiledWithFree") {
      const src = card.ability?.sourceId ?? card.instanceId;
      if (effect.exileFirst !== undefined && !card.exiledFirst) {
        const exiledNow: string[] = [];
        for (let i = 0; i < effect.exileFirst && controller.zones.library.length > 0; i++) {
          const c = moveCardTo(g, controller.zones.library[0]!, "exile", "top");
          c.exiledWith = src;
          c.revealedTo = [controller.id];
          exiledNow.push(c.instanceId);
        }
        card.exiledFirst = true;
        log(g, null, `${cardName(g, card)} : ${plural(exiledNow.length, "carte")} du dessus de la bibliothèque de ${controller.name} exilée(s) face cachée.`);
      }
      const options = Object.values(g.cards)
        .filter((c) => c.zone === "exile" && c.exiledWith === src && !c.isToken && typeLineMatches(faceTypeLine(g, c, c.faceIndex), effect.types) && !/\bLand\b/.test(faceTypeLine(g, c, c.faceIndex)))
        .map((c) => c.instanceId);
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: 1, label: `Tu peux choisir un sort exilé avec ${cardName(g, g.cards[src] ?? card)} à lancer sans payer son coût de mana`, playerId: controller.id };
      return true;
    }
    // Rishkar's Expertise : on pioche, puis on peut choisir un sort de sa main de valeur de mana bornée (lancé pendant la résolution).
    if (effect.type === "castFromHandFree") {
      if (effect.drawFirst !== undefined && !card.drewFirst) {
        drawCards(g, controller, drawFirstCount(g, controller, effect.drawFirst, card.xValue ?? 0));
        card.drewFirst = true;
      }
      // Mindclaw Shaman : les cartes de la main révélée du joueur ciblé (instants et rêves).
      if (effect.revealedOf) {
        const w = effect.revealedOf;
        const victimId = w === "event" ? card.ability?.eventPlayerId : typeof w === "object" && "target" in w && legal[w.target] && targets[w.target]?.kind === "player" ? targets[w.target]!.id : undefined;
        const victim = victimId ? g.players[victimId] : undefined;
        // 608.2c : la main est révélée avant le choix (« reveals their hand. You may cast … from among them ») : le lanceur
        // voit les cartes parmi lesquelles il choisit (interface, bot évalué). L'effet `revealHand` ne la révèle pas une 2e fois.
        if (victim && !card.revealedHandFirst && !effect.fromChosen) {
          if (effect.lookOnly) {
            // 701.20 : regarder n'est pas révéler : seul le lanceur voit la main.
            for (const id of victim.zones.hand) addRevealed(g, g.cards[id]!, [controller.id]);
            announceReveal(g, victim.id, victim.zones.hand, [controller.id], `Main de ${victim.name}`);
            log(g, null, `${controller.name} regarde la main de ${victim.name}.`);
          } else {
            for (const id of victim.zones.hand) addRevealed(g, g.cards[id]!, g.turnOrder);
            announceReveal(g, victim.id, victim.zones.hand, g.turnOrder, `Main de ${victim.name}`);
            log(g, null, `${victim.name} révèle sa main : ${victim.zones.hand.map((id) => cardName(g, g.cards[id]!)).join(", ") || "aucune carte"}.`);
          }
          card.revealedHandFirst = true;
        }
        // Extract Brain : seulement les cartes que le joueur visé vient de choisir.
        const chosenFirst = effect.fromChosen ? (card.choices?.[index - 1] ?? []) : null;
        const among = (chosenFirst ? chosenFirst.filter((id) => victim?.zones.hand.includes(id)) : (victim?.zones.hand ?? [])).filter((id) => {
          const d = g.cardData[g.cards[id]!.cardId];
          const t = (d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "").toLowerCase();
          return !!d && (effect.types ? effect.types.some((ty) => new RegExp(`\\b${ty}\\b`).test(t)) : !/\bland\b/.test(t));
        });
        if (among.length === 0) {
          card.choices = { ...(card.choices ?? {}), [index]: [] };
          continue;
        }
        card.cardChoice = { index, options: among, min: 0, max: 1, label: `Tu peux choisir ${effect.types ? effect.types.map((t) => `un ${TYPE_FR[t] ?? t}`).join(" ou ") : "un sort"} parmi la main révélée de ${victim!.name} à lancer sans payer son coût de mana` };
        return true;
      }
      const options = effect.ifX !== undefined && (card.xValue ?? 0) < effect.ifX ? [] : controller.zones.hand.filter((id) => {
        const d = g.cardData[g.cards[id]!.cardId];
        const t = d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "";
        return !!d && !/\bLand\b/.test(t) && (effect.maxMv === undefined || d.manaValue <= effect.maxMv) && (!effect.subtype || typeLineHasCreatureType(t, d.faces?.[0]?.oracleText ?? d.oracleText ?? "", effect.subtype)) && (!effect.suspendCost || !!suspendInfo(d, 0));
      });
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      if (effect.suspendCost) {
        card.cardChoice = { index, options, min: 0, max: 1, label: "Tu peux choisir un sort avec la suspension de ta main à lancer en payant son coût de suspension" };
        return true;
      }
      card.cardChoice = { index, options, min: 0, max: 1, label: `Tu peux choisir un sort${effect.subtype ? ` ${effect.subtype}` : ""}${effect.maxMv !== undefined ? ` de valeur de mana ${effect.maxMv} ou moins` : ""} de ta main à lancer sans payer son coût de mana` };
      return true;
    }
    // Incandescent Soulstoke : une créature du type de sa main ; Growth Spiral : un terrain (facultatif).
    if (effect.type === "putFromHand") {
      if (effect.drawFirst !== undefined && !card.drewFirst) {
        drawCards(g, controller, drawFirstCount(g, controller, effect.drawFirst, card.xValue ?? 0));
        card.drewFirst = true;
      }
      // Shadowfax : force inférieure à celle de la source (au moment du choix ; 0 si elle a quitté le champ).
      const source = card.ability ? g.cards[card.ability.sourceId] : undefined;
      const maxPower = effect.lesserPower ? (source?.zone === "battlefield" && isCreature(g, source) ? creatureStats(g, source).power : 0) : Infinity;
      // Zara : la main du joueur attaqué (regardée par le contrôleur de la capacité).
      const defenderHand = (): typeof controller.zones.hand => {
        const target = card.ability && g.combat ? g.combat.attackers[card.ability.sourceId] : undefined;
        const pid = target && g.players[target] ? target : target ? g.cards[target]?.controllerId : undefined;
        const hand = pid && pid !== controller.id ? g.players[pid]!.zones.hand : [];
        for (const id of hand) addRevealed(g, g.cards[id]!, [controller.id]);
        return hand;
      };
      const options = (effect.fromDefenderHand ? defenderHand() : controller.zones.hand).filter((id) => {
        const d = g.cardData[g.cards[id]!.cardId];
        const t = d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "";
        if (effect.maxMvSelfPower && (d?.manaValue ?? 0) > (source?.zone === "battlefield" && isCreature(g, source) ? creatureStats(g, source).power : 0)) return false;
        // « permanent card » : un éphémère ou un rituel n'est jamais une carte de permanent (110.1, 400.4a).
        if (effect.filter) return !/^(?:Instant|Sorcery)\b/.test(t.replace(/^(?:Tribal |Kindred )/, "")) && matchesCardInHand(g, g.cards[id]!, effect.filter, controller.id);
        if (effect.land) return /\bLand\b/.test(t);
        if (effect.lesserPower && !((parseInt(d?.faces?.[0]?.power ?? d?.power ?? "0", 10) || 0) < maxPower)) return false;
        return /\bCreature\b/.test(t) && (!effect.subtype || typeLineHasCreatureType(t, d?.faces?.[0]?.oracleText ?? d?.oracleText ?? "", effect.subtype));
      });
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      const label = effect.filter
        ? `Tu peux choisir ${effect.any ? "autant de cartes que tu veux : " : ""}${permanentLabel(effect.filter).replace(RE_SUFFIXE_QUE_TU_CONTROLES, "")}${effect.maxMvSelfPower ? ` de valeur de mana ${source?.zone === "battlefield" && isCreature(g, source) ? creatureStats(g, source).power : 0} ou moins` : ""} de ta main à mettre sur le champ de bataille${effect.attacking ? ", engagé(e) et attaquant(e)" : effect.tapped ? " engagé(e)" : ""}`
        : effect.land
        ? "Tu peux choisir un terrain de ta main à mettre sur le champ de bataille"
        : effect.upTo
          ? `Tu peux choisir jusqu'à ${effect.upTo} cartes de créature de ta main à mettre sur le champ de bataille`
        : effect.any
          ? "Choisis les cartes de créature de ta main à mettre sur le champ de bataille (autant que tu veux)"
          : `Tu peux choisir une carte de créature${effect.subtype ? ` ${effect.subtype}` : ""}${effect.lesserPower ? ` de force inférieure à ${maxPower}` : ""} de ta main à mettre sur le champ de bataille${effect.attacking ? ", engagée et attaquante" : ""}`;
      card.cardChoice = { index, options, min: 0, max: effect.any ? options.length : Math.min(effect.upTo ?? 1, options.length), label };
      return true;
    }
    // Cavalier of Thorns : un terrain parmi les cartes révélées.
    if (effect.type === "revealLandRestGraveyard") {
      const top = controller.zones.library.slice(0, effect.count);
      for (const id of top) addRevealed(g, g.cards[id]!, g.turnOrder);
      announceReveal(g, controller.id, top);
      const lands = top.filter((id) => /\bLand\b/.test(g.cardData[g.cards[id]!.cardId]?.faces?.[0]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? ""));
      if (lands.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: lands };
        continue;
      }
      card.cardChoice = { index, options: lands, min: 1, max: 1, label: "Choisis le terrain à mettre sur le champ de bataille (le reste va au cimetière)" };
      return true;
    }
    // Golgari Rot Farm : le terrain à renvoyer en main, choisi parmi ses terrains.
    if (effect.type === "bounceOwnChoose") {
      const selfId = card.ability?.sourceId ?? card.instanceId;
      const options = controller.zones.battlefield.filter((id) => (!effect.other || id !== selfId) && matchesPermanent(g, g.cards[id]!, effect.filter, controller.id));
      const n = effect.count ?? 1;
      const min = effect.optional || effect.upTo ? 0 : Math.min(n, options.length);
      if (options.length === 0 || (options.length <= n && min === options.length)) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min, max: Math.min(n, options.length), label: `Choisis ${n > 1 ? `${effect.upTo ? "jusqu'à " : ""}${n} ` : ""}${permanentLabel(effect.filter).replace(RE_SUFFIXE_QUE_TU_CONTROLES, "")} à renvoyer dans ta main${effect.optional ? " (facultatif)" : ""}` };
      return true;
    }
    // Numa : les Elfes (ou autres cibles) qui se partagent les X marqueurs.
    if (effect.type === "distributeCounters") {
      const n = card.xValue ?? 0;
      if (!card.choices?.[index]) {
        const options = g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield).filter((id) => matchesPermanent(g, g.cards[id]!, effect.filter, controller.id));
        if (n <= 0 || options.length <= 1) {
          card.choices = { ...(card.choices ?? {}), [index]: options };
          continue;
        }
        card.cardChoice = { index, options, min: 1, max: Math.min(n, options.length), label: `Choisis les cibles qui se partagent ${plural(n, `marqueur ${counterLabel(effect.kind)}`, `marqueurs ${counterLabel(effect.kind)}`)} (au moins un chacune)` };
        return true;
      }
      continue;
    }
    // Annihilateur : le joueur défenseur choisit ses permanents à sacrifier.
    // Tergrid's Shadow, Ruthless Winnower : chaque joueur concerné choisit ses sacrifices, dans l'ordre du tour.
    if (effect.type === "sacrificeMany") {
      const eventPlayer = card.ability?.eventPlayerId ? g.players[card.ability.eventPlayerId] : undefined;
      for (const { player: p, seat } of sacrificeOrder(g, effect.who, controller, eventPlayer, targets, legal, card)) {
        const key = sacrificeKey(index, seat);
        if (card.choices?.[key]) continue;
        const options = p.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.filter, p.id));
        const count = effect.fraction ? Math.ceil(options.length / effect.fraction) : effect.count;
        if (options.length <= count) {
          card.choices = { ...(card.choices ?? {}), [key]: options };
          continue;
        }
        card.cardChoice = { index: key, options, min: count, max: count, label: `Choisis ${plural(count, "permanent")} (${permanentLabel(effect.filter).replace(RE_SUFFIXE_QUE_TU_CONTROLES, "")}) à sacrifier`, playerId: p.id };
        log(g, null, `${p.name} choisit quoi sacrifier pour ${cardName(g, card)}.`);
        return true;
      }
      continue;
    }
    // Field of Ruin : chaque joueur cherche un terrain de base dans sa propre bibliothèque (choix dans l'ordre APNAP, 101.4).
    if (effect.type === "searchEachBasic") {
      for (const { player: p, seat } of sacrificeOrder(g, "all", controller, undefined)) {
        const key = eachSearchKey(index, seat);
        if (card.choices?.[key]) continue;
        const options = p.zones.library.filter((id) => /\bBasic\b/.test(faceTypeLine(g, g.cards[id]!, 0)) && /\bLand\b/.test(faceTypeLine(g, g.cards[id]!, 0)));
        if (options.length === 0) {
          card.choices = { ...(card.choices ?? {}), [key]: [] };
          continue;
        }
        for (const id of options) addRevealed(g, g.cards[id]!, [p.id]);
        card.cardChoice = { index: key, options, min: 0, max: 1, label: "Cherche dans ta bibliothèque un terrain de base à mettre sur le champ de bataille", playerId: p.id };
        return true;
      }
      continue;
    }
    // Jace, Architect of Thought : le contrôleur cherche dans la bibliothèque de chaque joueur, dans l'ordre du tour.
    if (effect.type === "searchEachExile") {
      for (const { player: p, seat } of sacrificeOrder(g, "all", controller, undefined)) {
        const key = eachSearchKey(index, seat);
        if (card.choices?.[key]) continue;
        const options = p.zones.library.filter((id) => {
          const tl = faceTypeLine(g, g.cards[id]!, 0);
          return effect.types.every((t) => (t === "nonland" ? !/\bLand\b/.test(tl) : new RegExp(`\\b${t}\\b`, "i").test(tl)));
        });
        if (options.length === 0) {
          card.choices = { ...(card.choices ?? {}), [key]: [] };
          continue;
        }
        for (const id of options) addRevealed(g, g.cards[id]!, [controller.id]);
        card.cardChoice = { index: key, options, min: 0, max: 1, label: `Cherche dans la bibliothèque de ${p.id === controller.id ? "ta bibliothèque" : p.name} une carte à exiler`.replace("bibliothèque de ta bibliothèque", "ta bibliothèque") };
        return true;
      }
      continue;
    }
    // Agitator Ant, Promise of Loyalty : chaque joueur choisit (APNAP, 101.4) la créature qui reçoit les marqueurs ; « may » : il peut n'en choisir aucune.
    if (effect.type === "eachPutCounter") {
      const eventPlayer = card.ability?.eventPlayerId ? g.players[card.ability.eventPlayerId] : undefined;
      for (const { player: p, seat } of sacrificeOrder(g, effect.who, controller, eventPlayer, targets, legal, card)) {
        const key = eachCounterKey(index, seat);
        if (card.choices?.[key]) continue;
        const options = p.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!));
        if (options.length === 0 || (!effect.optional && options.length === 1)) {
          card.choices = { ...(card.choices ?? {}), [key]: options };
          continue;
        }
        const what = plural(effect.count, `marqueur ${counterLabel(effect.kind)}`, `marqueurs ${counterLabel(effect.kind)}`);
        card.cardChoice = { index: key, options, min: effect.optional ? 0 : 1, max: 1, label: `${effect.optional ? "Tu peux choisir" : "Choisis"} une créature que tu contrôles qui reçoit ${what}${effect.sacrificeRest ? " (les autres seront sacrifiées)" : ""}`, playerId: p.id };
        log(g, null, `${p.name} choisit une créature pour ${cardName(g, card)}.`);
        return true;
      }
      continue;
    }
    // Cataclysm : chaque joueur choisit ce qu'il garde, dans l'ordre du tour ; le reste est sacrifié à la résolution.
    if (effect.type === "sacrificeKeep") {
      const eventPlayer = card.ability?.eventPlayerId ? g.players[card.ability.eventPlayerId] : undefined;
      for (const { player: p, seat } of sacrificeOrder(g, effect.who, controller, eventPlayer, targets, legal, card)) {
        for (const [gi, group] of effect.groups.entries()) {
          const key = keepSeatKey(index, seat, gi);
          if (card.choices?.[key]) continue;
          const options = p.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.pool, p.id) && matchesPermanent(g, g.cards[id]!, group.filter, p.id));
          if (options.length <= group.count) {
            card.choices = { ...(card.choices ?? {}), [key]: options };
            continue;
          }
          const noun = permanentLabel(group.filter).replace(RE_SUFFIXE_QUE_TU_CONTROLES, "");
          card.cardChoice = { index: key, options, min: group.upTo ? 0 : group.count, max: group.count, label: `Choisis ${group.upTo ? "jusqu'à " : ""}${plural(group.count, "permanent")} (${noun}) à garder ; le reste sera sacrifié`, playerId: p.id };
          log(g, null, `${p.name} choisit ce qu'il garde pour ${cardName(g, card)}.`);
          return true;
        }
      }
      continue;
    }
    if (effect.type === "defenderSacrifices") {
      const attacker = card.ability?.eventCardId;
      const defenderId = attacker ? g.combat?.attackers[attacker] : undefined;
      const defender = defenderId ? g.players[defenderId] : undefined;
      const options = defender && !defender.hasConceded ? [...defender.zones.battlefield] : [];
      const host = card.ability ? g.cards[card.ability.sourceId] : undefined;
      const sacCount = effect.countOf !== undefined ? Math.max(0, resolveAmount(effect.countOf, card.xValue ?? 0, 0, { quantity: (q) => ("counters" in q ? ((host?.zone !== "battlefield" && card.ability?.sourceCounters ? card.ability.sourceCounters : host?.counters)?.[q.counters] ?? 0) : 0) })) : effect.count;
      if (!defender || options.length <= sacCount) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: sacCount, max: sacCount, label: `Choisis ${plural(sacCount, "permanent")} à sacrifier`, playerId: defender.id };
      log(g, null, `${defender.name} choisit ${plural(sacCount, "permanent")} à sacrifier.`);
      return true;
    }
    // Risen Reef : un terrain du dessus peut aller sur le champ de bataille (sinon en main).
    if (effect.type === "topLandOrHand") {
      const top = controller.zones.library[0];
      const data = top ? g.cardData[g.cards[top]!.cardId] : undefined;
      if (!top) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      addRevealed(g, g.cards[top]!, [controller.id]);
      if (!typeLineMatches(data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "", [effect.permanent ? "permanent" : "land"])) {
        if (card.choices?.[index]) continue;
        card.cardChoice = { index, options: [], min: 0, max: 0, shown: [top], label: `${data?.name ?? "La carte du dessus"} ne peut pas être mise sur le champ de bataille : ${effect.stays ? "elle reste sur ta bibliothèque" : "elle va dans ta main"}` };
        return true;
      }
      card.cardChoice = {
        index,
        options: [top],
        min: 0,
        max: 1,
        label: effect.permanent
          ? `Choisis ${data?.name ?? "la carte"} pour la mettre sur le champ de bataille (sinon elle va dans ta main)`
          : `Choisis ${data?.name ?? "le terrain"} pour le mettre sur le champ de bataille engagé (sinon il ${effect.stays ? "reste sur ta bibliothèque" : "va dans ta main"})`,
      };
      return true;
    }
    // Gathering Stone : la carte du dessus, si elle est du type choisi, peut aller en main ; sinon (ou si on la laisse) au cimetière.
    if (effect.type === "lookTopChosen") {
      if (card.choices?.[index]) continue;
      const topId = controller.zones.library[0];
      const top = topId ? g.cards[topId] : undefined;
      if (!top) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      addRevealed(g, top, [controller.id]);
      const chosen = card.chosenType ?? g.cards[card.ability?.sourceId ?? ""]?.chosenType;
      const data = g.cardData[top.cardId];
      const matches = effect.snow ? /\bSnow\b/.test(data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "") : !!chosen && typeLineHasCreatureType(currentTypeLine(g, top), data?.faces?.[0]?.oracleText ?? data?.oracleText ?? "", chosen);
      const handKey = digPickKey(index, 0);
      const gyKey = digPickKey(index, 1);
      const name = cardName(g, top);
      if (matches && !card.choices?.[handKey]) {
        card.cardChoice = { index: handKey, options: [top.instanceId], min: 0, max: 1, shown: [top.instanceId], label: `Révéler ${name} et la mettre dans ta main ?`, confirm: true };
        return true;
      }
      const toHand = card.choices?.[handKey] ?? [];
      if (toHand.length === 0 && effect.mayGraveyard && !card.choices?.[gyKey]) {
        card.cardChoice = { index: gyKey, options: [top.instanceId], min: 0, max: 1, shown: [top.instanceId], label: `Mettre ${name} dans ton cimetière ?`, confirm: true };
        return true;
      }
      card.choices = { ...(card.choices ?? {}), [index]: [top.instanceId] };
      continue;
    }
    // Stock Up, Dihada −3 : les cartes à prendre parmi celles du dessus.
    if (effect.type === "digTop") {
      const looked = controller.zones.library.slice(0, effect.count);
      for (const id of looked) addRevealed(g, g.cards[id]!, effect.reveal ? g.turnOrder : [controller.id]);
      if (effect.reveal) announceReveal(g, controller.id, looked);
      // Icon of Ancestry : seules les cartes de créature du type choisi par la source (la capacité garde le type de sa source).
      const chosen = effect.chosenCreatureType ? (card.chosenType ?? g.cards[card.ability?.sourceId ?? ""]?.chosenType) : undefined;
      const options = effect.chosenCreatureType
        ? looked.filter((id) => {
            const d = g.cardData[g.cards[id]!.cardId];
            return !!chosen && /\bCreature\b/.test(currentTypeLine(g, g.cards[id]!)) && typeLineHasCreatureType(currentTypeLine(g, g.cards[id]!), d?.faces?.[0]?.oracleText ?? d?.oracleText ?? "", chosen);
          })
        : effect.legendary ? looked.filter((id) => /\bLegendary\b/.test(currentTypeLine(g, g.cards[id]!)))
        : effect.snowPermanent ? looked.filter((id) => /\bSnow\b/.test(currentTypeLine(g, g.cards[id]!)) && /\b(?:Artifact|Creature|Enchantment|Land|Planeswalker|Battle)\b/.test(currentTypeLine(g, g.cards[id]!)))
        : looked;
      const take = digTake(g, controller, effect);
      const max = take === "any" ? options.length : Math.min(take, options.length);
      const min = take === "any" || effect.optional ? 0 : max;
      if (options.length === 0 && looked.length > 0) {
        card.cardChoice = { index, options: [], min: 0, max: 0, shown: looked, label: viewLabel(effect.legendary ? "légendaire" : effect.snowPermanent ? "permanent de neige" : "à prendre", effect.rest) };
        return true;
      }
      if (options.length === 0 || (min === options.length && max === options.length)) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        if (askBottomOrder(g, card, effect, index, controller)) return true;
        continue;
      }
      const what = effect.legendary ? "carte(s) légendaire(s)" : effect.snowPermanent ? "carte(s) de permanent de neige" : plural(max, "carte");
      const rest = restWhere(effect.rest);
      card.cardChoice = { index, options, min, max, shown: looked, label: take === "any" ? `Choisis les ${what} à mettre dans ta main (le reste va ${rest})` : `Choisis ${what} à mettre dans ta main (le reste va ${rest})` };
      return true;
    }
    // Hurkyl : cinq cartes révélées ; pour chaque type de sort non-créature lancé ce tour, une carte de ce type peut aller en main.
    if (effect.type === "revealPerType") {
      const looked = controller.zones.library.slice(0, effect.count);
      for (const id of looked) addRevealed(g, g.cards[id]!, g.turnOrder);
      announceReveal(g, controller.id, looked);
      const types = effect.allTypes ? ["artifact", "battle", "creature", "enchantment", "instant", "land", "planeswalker", "sorcery"] : noncreatureSpellTypes(controller, g.turn.number);
      const taken = new Set<CardInstanceId>();
      for (const [ti, type] of types.entries()) {
        const key = keepKey(index, ti);
        if (card.choices?.[key]) {
          for (const id of card.choices[key]!) taken.add(id);
          continue;
        }
        const options = looked.filter((id) => !taken.has(id) && typeLineMatches(currentTypeLine(g, g.cards[id]!), [type]));
        if (options.length === 0) {
          card.choices = { ...(card.choices ?? {}), [key]: [] };
          continue;
        }
        card.cardChoice = { index: key, options, min: 0, max: 1, shown: looked, label: `Tu peux mettre une carte de type ${typeFr(type)} (parmi les cartes révélées) dans ta main` };
        return true;
      }
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      continue;
    }
    // Expressive Iteration : une carte en main, puis une dessous ; la dernière est exilée.
    if (effect.type === "lookSplit") {
      const looked = controller.zones.library.slice(0, effect.count);
      for (const id of looked) addRevealed(g, g.cards[id]!, [controller.id]);
      const handKey = digPickKey(index, 0);
      const bottomKey = digPickKey(index, 1);
      const handPick = card.choices?.[handKey];
      if (!handPick) {
        if (looked.length <= 1) card.choices = { ...(card.choices ?? {}), [handKey]: looked };
        else {
          card.cardChoice = { index: handKey, options: looked, min: 1, max: 1, shown: looked, label: "Choisis la carte à mettre dans ta main" };
          return true;
        }
      }
      if (!card.choices?.[bottomKey]) {
        const left = looked.filter((id) => !(card.choices?.[handKey] ?? []).includes(id));
        if (left.length <= 1) card.choices = { ...(card.choices ?? {}), [bottomKey]: left.slice(0, 1) };
        else {
          card.cardChoice = { index: bottomKey, options: left, min: 1, max: 1, shown: looked, label: "Choisis la carte à mettre au-dessous de ta bibliothèque (l'autre est exilée)" };
          return true;
        }
      }
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      continue;
    }
    // Brudiclad : « you may choose a token you control » : choisi à la résolution, après les effets qui précèdent (le jeton créé juste avant compte).
    if (effect.type === "othersBecomeCopy" && effect.chosen) {
      if (card.choices?.[index]) continue;
      if ((card.appliedBefore ?? 0) < index) {
        applySpellEffects(g, card, effects.slice(0, index), targets, legal);
        card.appliedBefore = index;
      }
      const options = controller.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.chosen!, controller.id));
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: 1, label: `Tu peux choisir un permanent (${permanentLabel(effect.chosen)}) : chaque autre ${permanentLabel(effect.others ?? { types: ["creature"], notTypes: [] })} en devient une copie` };
      return true;
    }
    // Ingenious Smith, Wakanda Forever! : chaque prise est un choix facultatif d'une carte parmi celles du dessus.
    if (effect.type === "digPicks") {
      // Wilfred Mott : « put a time counter on ~. Then look at the top X cards … » : le marqueur est posé avant de regarder.
      if (effect.countersOnSelf && (card.appliedBefore ?? 0) < index) {
        applySpellEffects(g, card, effects.slice(0, index), targets, legal);
        card.appliedBefore = index;
      }
      const looked = controller.zones.library.slice(0, digPicksCount(g, card, effect));
      for (const id of looked) addRevealed(g, g.cards[id]!, effect.reveal ? g.turnOrder : [controller.id]);
      let asked = false;
      const seenKey = digSeenKey(index);
      for (const [k, pick] of effect.picks.entries()) {
        const key = digPickKey(index, k);
        if (card.choices?.[key]) continue;
        const taken = effect.picks.slice(0, k).flatMap((_, j) => card.choices?.[digPickKey(index, j)] ?? []);
        const options = looked.filter((id) => !taken.includes(id) && (pick.to === "cast" ? !/\bLand\b/.test(currentTypeLine(g, g.cards[id]!)) : typeLineMatches(currentTypeLine(g, g.cards[id]!), pick.types)) && (pick.maxMv === undefined || (g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0) <= pick.maxMv) && (!pick.subtype || typeLineHasCreatureType(currentTypeLine(g, g.cards[id]!), g.cardData[g.cards[id]!.cardId]?.oracleText ?? "", pick.subtype)));
        if (options.length === 0 || pick.all) {
          card.choices = { ...(card.choices ?? {}), [key]: pick.all ? options : [] };
          continue;
        }
        card.choices = { ...(card.choices ?? {}), [seenKey]: [] };
        card.cardChoice = { index: key, options, min: 0, max: pick.any ? options.length : 1, shown: looked, label: digPickLabel(pick, effect.rest) };
        asked = true;
        break;
      }
      if (asked) return true;
      // Aucune carte à prendre : on montre quand même les cartes regardées.
      if (looked.length > 0 && !card.choices?.[seenKey] && effect.picks.every((_, j) => (card.choices?.[digPickKey(index, j)] ?? []).length === 0)) {
        card.cardChoice = { index: seenKey, options: [], min: 0, max: 0, shown: looked, label: viewLabel("", effect.rest) };
        return true;
      }
      card.choices = { ...(card.choices ?? {}), [index]: effect.picks.flatMap((_, j) => card.choices?.[digPickKey(index, j)] ?? []) };
      if (askBottomOrder(g, card, effect, index, controller)) return true;
      continue;
    }
    // Roots of Wisdom : une carte du cimetière (ou des cartes qui vont être meulées) d'un des types demandés.
    if (effect.type === "returnChoose") {
      const before = effects[index - 1];
      const n = before?.type === "mill" && before.who === "you" && typeof before.count === "number" ? before.count : 0;
      const options = [...controller.zones.graveyard, ...controller.zones.library.slice(0, n)].filter((id) => {
        const data = g.cardData[g.cards[id]!.cardId];
        const line = data?.typeLine ?? "";
        if (effect.maxMv !== undefined && (data?.manaValue ?? 0) > effect.maxMv) return false;
        return effect.kinds.some((k) => (k.type ? typeLineMatches(line, [k.type]) : typeLineHasCreatureType(line, data?.oracleText ?? "", k.subtype!)));
      });
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      for (const id of options) addRevealed(g, g.cards[id]!, g.turnOrder);
      card.cardChoice = { index, options, min: effect.optional ? 0 : 1, max: 1, label: `${effect.optional ? "Tu peux choisir" : "Choisis"} la carte (${effect.kinds.map((k) => (k.type ? typeFr(k.type) : k.subtype)).join(" ou ")}${effect.maxMv !== undefined ? `, valeur de mana ${effect.maxMv} ou moins` : ""}) à ${effect.to === "battlefield" ? "mettre sur le champ de bataille" : "reprendre en main"}` };
      return true;
    }
    // T'Chaka : les cartes qui vont être meulées par l'effet précédent ; une du bon type peut revenir en main.
    // Aminatou's Augury : un terrain parmi les cartes que l'effet précédent exile du dessus de la bibliothèque.
    if (effect.type === "putExiledLand") {
      const exile = effects[index - 1];
      // Oblivion Sower : les cartes exilées de la bibliothèque du joueur visé (« that player owns »).
      const owner = effect.any && exile?.type === "exileTop" && typeof exile.who === "object" && "target" in exile.who && legal[exile.who.target] && targets[exile.who.target]?.kind === "player" ? g.players[targets[exile.who.target]!.id] : controller;
      const n = exile?.type === "exileTop" && (exile.who === "you" || effect.any) && typeof exile.count === "number" ? exile.count : 0;
      const top = (owner ?? controller).zones.library.slice(0, n);
      for (const id of top) addRevealed(g, g.cards[id]!, g.turnOrder);
      const options = top.filter((id) => typeLineMatches(currentTypeLine(g, g.cards[id]!), effect.types));
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: effect.any ? options.length : 1, shown: top, label: `Tu peux choisir une carte (${effect.types.map(typeFr).join(" ou ")}) parmi celles qui seront exilées, à mettre sur le champ de bataille` };
      return true;
    }
    // King Narfi's Betrayal : après « Each player mills four cards », au plus une carte du type demandé par cimetière (les cartes qui seront meulées comprises, révélées).
    if (effect.type === "exileFromEachGraveyardChoose") {
      const mill = effects[index - 1];
      const n = mill?.type === "mill" && mill.who === "all" && typeof mill.count === "number" ? mill.count : 0;
      const options: CardInstanceId[] = [];
      for (const pid of g.turnOrder) {
        const p = g.players[pid]!;
        if (p.hasConceded) continue;
        const milled = p.zones.library.slice(0, n);
        for (const id of milled) addRevealed(g, g.cards[id]!, g.turnOrder);
        options.push(...[...p.zones.graveyard, ...milled].filter((id) => typeLineMatches(currentTypeLine(g, g.cards[id]!), effect.types)));
      }
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      const owners = new Set(options.map((id) => g.cards[id]!.ownerId));
      card.cardChoice = { index, options, min: 0, max: owners.size, perPlayer: true, label: `Tu peux exiler une carte (${effect.types.map(typeFr).join(" ou ")}) de chaque cimetière (cartes meulées comprises)` };
      return true;
    }
    if (effect.type === "takeMilled") {
      const mill = effects[index - 1];
      const n = mill?.type === "mill" && mill.who === "you" && typeof mill.count === "number" ? mill.count : 0;
      const milled = controller.zones.library.slice(0, n);
      for (const id of milled) addRevealed(g, g.cards[id]!, g.turnOrder);
      const options = milled.filter((id) => typeLineMatches(currentTypeLine(g, g.cards[id]!), effect.types));
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options, min: 0, max: 1, label: `Tu peux choisir une carte (${effect.types.map(typeFr).join(" ou ")}) parmi celles meulées à remettre dans ta main` };
      return true;
    }
    // Peupler (701.30) : le jeton de créature à copier.
    if (effect.type === "populate") {
      const options = controller.zones.battlefield.filter((id) => g.cards[id]!.isToken && isCreature(g, g.cards[id]!));
      if (options.length < 2) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: "Choisis le jeton de créature à copier (peupler)" };
      return true;
    }
    // Renforcer (701.39) : en cas d'égalité d'endurance, le joueur choisit la créature.
    if (effect.type === "bolster") {
      const creatures = controller.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!));
      const least = Math.min(...creatures.map((id) => creatureStats(g, g.cards[id]!).toughness));
      const options = creatures.filter((id) => creatureStats(g, g.cards[id]!).toughness === least);
      if (options.length < 2) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      card.cardChoice = { index, options, min: 1, max: 1, label: `Choisis la créature d'endurance la plus faible qui reçoit les marqueurs (renforcer)` };
      return true;
    }
    // Endurer (701.63) : marqueurs sur le permanent (s'il est encore là) ou jeton Esprit.
    if (effect.type === "endure") {
      const on = effect.on === "self" ? (card.ability ? g.cards[card.ability.sourceId] : card) : card.ability?.eventCardId ? g.cards[card.ability.eventCardId] : undefined;
      if (!on || on.zone !== "battlefield") {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      card.cardChoice = { index, options: [on.instanceId], min: 0, max: 1, label: `Mettre les marqueurs +1/+1 sur ${cardName(g, on)} ? (sinon, un jeton Esprit blanc)`, confirm: true };
      return true;
    }
    // Amass : s'il y a plusieurs Armées, on choisit laquelle reçoit les marqueurs.
    if (effect.type === "amass") {
      const armies = controller.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!) && /\bArmy\b/.test(currentTypeLine(g, g.cards[id]!)));
      if (armies.length < 2) {
        card.choices = { ...(card.choices ?? {}), [index]: armies };
        continue;
      }
      card.cardChoice = { index, options: armies, min: 1, max: 1, label: "Choisis l'Armée qui reçoit les marqueurs +1/+1 (amass)" };
      return true;
    }
    // Hideaway (702.75a) : parmi les N cartes du dessus, on en choisit une à exiler face cachée.
    if (effect.type === "hideaway") {
      const options = controller.zones.library.slice(0, effect.count);
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      for (const id of options) addRevealed(g, g.cards[id]!, [controller.id]);
      card.cardChoice = { index, options, min: 1, max: 1, label: `Hideaway ${effect.count} : choisis la carte à exiler face cachée (les autres vont dessous dans un ordre aléatoire)` };
      return true;
    }
    // Cream of the Crop : une des X cartes du dessus reste dessus.
    if (effect.type === "lookTopKeepOne") {
      const entered = card.ability?.eventCardId ? g.cards[card.ability.eventCardId] : undefined;
      const x = entered && entered.zone === "battlefield" ? Math.max(0, creatureStats(g, entered).power) : 0;
      const options = controller.zones.library.slice(0, x);
      if (options.length <= 1) {
        card.choices = { ...(card.choices ?? {}), [index]: options };
        continue;
      }
      for (const id of options) addRevealed(g, g.cards[id]!, [controller.id]);
      card.cardChoice = { index, options, min: 1, max: 1, label: "Choisis la carte à garder sur le dessus de ta bibliothèque (les autres vont dessous)" };
      return true;
    }
    if (effect.type !== "search" && effect.type !== "chooseDiscard") continue;
    const typeOk = (id: CardInstanceId, types: string[]) => {
      const data = g.cardData[g.cards[id]!.cardId];
      const typeLine = (data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "").toLowerCase();
      // « artifact creature », « rebel permanent » : chaque mot d'une entrée doit convenir (`typeLineMatches`) ; les entrées sont des « ou ».
      return typeLineMatches(typeLine, types);
    };
    let options: CardInstanceId[] = [];
    let label = "";
    let min = 0;
    let chooser = controller;
    if (effect.type === "search") {
      // « Its controller may search… » (Path to Exile) : c'est le contrôleur de la cible qui cherche.
      const who = effect.who;
      if (who && typeof who === "object" && "controllerOf" in who) {
        const t = targets[who.controllerOf];
        const id = legal[who.controllerOf] && t?.kind === "card" ? g.cards[t.id]?.controllerId : undefined;
        if (!id) {
          card.choices = { ...(card.choices ?? {}), [index]: [] };
          continue;
        }
        chooser = g.players[id]!;
      }
      // Fertilid : « Target player searches their library » : le joueur ciblé cherche dans sa bibliothèque et fait le choix.
      if (who && typeof who === "object" && "target" in who) {
        const t = targets[who.target];
        if (!legal[who.target] || t?.kind !== "player" || !g.players[t.id]) {
          card.choices = { ...(card.choices ?? {}), [index]: [] };
          continue;
        }
        chooser = g.players[t.id]!;
      }
      const isBasic = (id: CardInstanceId) => /\bBasic\b/.test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "");
      // Tuteurs filtrés (Sisay) : légendaire, valeur de mana bornée (calculée maintenant, à la résolution).
      const isSnow = (id: CardInstanceId) => /\bSnow\b/.test(g.cardData[g.cards[id]!.cardId]?.faces?.[0]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? "");
      const isLegendary = (id: CardInstanceId) => /\bLegendary\b/.test(g.cardData[g.cards[id]!.cardId]?.faces?.[0]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? "");
      const mv = effect.mv;
      const self = card.ability ? g.cards[card.ability.sourceId] : undefined;
      const sourceCard = card.ability ? g.cards[card.ability.sourceId] : card;
      const bound = mv?.ofSource
        ? (sourceCard ? (g.cardData[sourceCard.cardId]?.manaValue ?? 0) : 0)
        : mv
        ? resolveAmount(mv.amount, card.xValue ?? 0, 0, {
            quantity: (q) =>
              "of" in q && q.of === "self" && self?.zone === "battlefield"
                ? Math.max(0, creatureStats(g, self)[q.stat])
                : "sacrificed" in q
                  ? Math.max(0, (card.ability?.sacrificedStats ?? card.sacrificedStats ?? (card.ability ? g.cards[card.ability.sourceId]?.sacrificedStats : undefined))?.[q.sacrificed] ?? 0)
                  : 0,
          })
        : 0;
      const mvOk = (id: CardInstanceId) => {
        if (!mv) return true;
        const v = g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0;
        return mv.cmp === "lt" ? v < bound : mv.cmp === "eq" ? v === bound : mv.cmp === "ge" ? v >= bound : v <= bound;
      };
      // Praetor's Grasp : on cherche dans la bibliothèque d'un joueur ciblé (le lanceur choisit).
      const libraryOwner = effect.libraryOf !== undefined && legal[effect.libraryOf] && targets[effect.libraryOf]?.kind === "player" ? g.players[targets[effect.libraryOf]!.id] : undefined;
      if (effect.libraryOf !== undefined && !libraryOwner) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        continue;
      }
      // Opposition Agent : un adversaire contrôle le joueur pendant sa recherche (il fait tous les choix) ; les cartes trouvées sont exilées.
      const searcher = chooser;
      const hijacker = !libraryOwner ? searchHijacker(g, searcher.id) : undefined;
      if (hijacker) chooser = g.players[hijacker]!;
      const colorOk = (id: CardInstanceId) => (!effect.colorless || (g.cardData[g.cards[id]!.cardId]?.colors.length ?? 0) === 0) && (!effect.colors || effect.colors.some((c) => g.cardData[g.cards[id]!.cardId]?.colors.includes(c)));
      const nameOk = (id: CardInstanceId) => !effect.names || (g.cardData[g.cards[id]!.cardId]?.name ?? "").split(" // ").some((n) => effect.names!.includes(n));
      // Circuitous Route : « basic land cards and/or Gate cards » : `orTypes` (sans la restriction « de base »).
      // Imperial Recruiter : force ou endurance imprimée (un « * » vaut 0 dans la bibliothèque, 208.3).
      const statOk = (id: CardInstanceId) => {
        if (!effect.stat) return true;
        const d = g.cardData[g.cards[id]!.cardId];
        const printed = d?.faces?.[0]?.[effect.stat.stat] ?? d?.[effect.stat.stat];
        const v = parseInt(String(printed ?? "0"), 10) || 0;
        return effect.stat.cmp === "le" ? v <= effect.stat.n : v >= effect.stat.n;
      };
      const fits = (id: CardInstanceId) => ((typeOk(id, effect.types) && (!effect.basic || isBasic(id))) || (!!effect.orTypes && typeOk(id, effect.orTypes))) && nameOk(id) && (!effect.legendary || isLegendary(id)) && (!effect.snow || isSnow(id)) && mvOk(id) && colorOk(id) && statOk(id);
      // Finale of Devastation : « Search your library and/or graveyard » : le joueur dit d'abord où il cherche (701.19 : seule une bibliothèque fouillée est mélangée).
      const zones = effect.alsoGraveyard && !libraryOwner ? searchZones(card, index) : "library";
      if (!zones) {
        card.cardChoice = { index: searchZoneKey(index), options: SEARCH_ZONE_OPTIONS.map((o) => `${WORD_OPTION}${o}`), min: 1, max: 1, label: "Où chercher : dans ta bibliothèque, dans ton cimetière, ou dans les deux ?", ...(chooser.id !== controller.id ? { playerId: chooser.id } : {}) };
        return true;
      }
      options = zones === "graveyard" ? [] : (libraryOwner ?? searcher).zones.library.filter(fits);
      if (zones !== "library") options.push(...searcher.zones.graveyard.filter(fits));
      const what = [
        effect.basic ? `terrain de base${effect.orTypes ? ` ou ${effect.orTypes.join(", ")}` : ""}` : [effect.legendary ? "légendaire" : "", effect.snow ? "de neige" : "", effect.colorless ? "incolore" : "", effect.types.join(", "), effect.colors ? effect.colors.map((c) => ({ W: "blanche", U: "bleue", B: "noire", R: "rouge", G: "verte" })[c] ?? c).join(" ou ") : ""].filter(Boolean).join(" "),
        effect.stat ? `${effect.stat.stat === "power" ? "force" : "endurance"} ${effect.stat.n} ou ${effect.stat.cmp === "le" ? "moins" : "plus"}` : "",
        mv ? `valeur de mana ${mv.cmp === "lt" ? "inférieure à" : mv.cmp === "eq" ? "égale à" : mv.cmp === "ge" ? "au moins" : "au plus"} ${bound}` : "",
      ]
        .filter(Boolean)
        .join(", ");
      const n = effect.anyNumber ? options.length : effect.countAmount ? Math.max(0, drawFirstCount(g, controller, effect.countAmount, card.xValue ?? 0)) : (effect.count ?? 1);
      label = `Choisis ${effect.anyNumber ? "autant de cartes que tu veux" : n > 1 ? `jusqu'à ${n} cartes` : "une carte"}${what ? ` (${what})` : ""} de ${libraryOwner ? `la bibliothèque de ${libraryOwner.name}` : zones === "both" ? "ta bibliothèque ou ton cimetière" : zones === "graveyard" ? "ton cimetière" : "ta bibliothèque"}${effect.split ? " : la première va sur le champ de bataille engagée, les autres en main" : ""}`;
      for (const id of options) addRevealed(g, g.cards[id]!, [chooser.id]);
      if (hijacker) card.searchedBy = searcher.id;
    } else {
      const who = effect.who;
      const playerId = typeof who === "object" && "target" in who && legal[who.target] && targets[who.target]?.kind === "player" ? targets[who.target]!.id : undefined;
      const victim = playerId ? g.players[playerId] : undefined;
      // La main est révélée à tous avant le choix.
      for (const id of victim?.zones.hand ?? []) addRevealed(g, g.cards[id]!, g.turnOrder);
      if (victim) announceReveal(g, victim.id, victim.zones.hand, g.turnOrder, `Main de ${victim.name}`);
      options = victim ? victim.zones.hand.filter((id) => (effect.filter ? matchesCardInHand(g, g.cards[id]!, effect.filter, controller.id) : typeOk(id, effect.types))) : [];
      label = `Choisis la carte que ${victim?.name ?? "le joueur"} défausse`;
      min = options.length > 0 ? 1 : 0;
    }
    if (options.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      continue;
    }
    const maxPick = effect.type === "search" ? Math.min(effect.anyNumber ? options.length : effect.countAmount ? Math.max(0, drawFirstCount(g, controller, effect.countAmount, card.xValue ?? 0)) : (effect.count ?? 1), options.length) : 1;
    // « Jusqu'à 0 » (Oreskos Explorer, X = 0) : rien à choisir, la recherche se fait quand même (le mélange suit).
    if (maxPick === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      continue;
    }
    card.cardChoice = { index, options, min, max: maxPick, label, ...(effect.type === "search" && effect.sameLandType ? { sameLandType: true } : {}), ...(chooser.id !== controller.id ? { playerId: chooser.id } : {}) };
    // Le choix se fait pendant la résolution (608.2) : la résolution est annoncée d'abord, une seule fois.
    if (!card.resolveAnnounced) {
      log(g, null, card.ability ? `La capacité de ${card.ability.sourceName} se résout.` : `${cardName(g, card)} se résout.`);
      card.resolveAnnounced = true;
    }
    log(g, null, `${chooser.name} choisit une carte pour ${cardName(g, card)}.`);
    return true;
  }
  return false;
}
