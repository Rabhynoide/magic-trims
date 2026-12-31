import { joueurDeLEvenement } from "./joueur-evenement.js";
import { actionsRemplacees } from "./remplacements-actifs.js";
import { matchesPermanent, type Effect } from "./effects.js";
import { countValue, sacrifiables } from "./statics.js";
import { type CardInstanceId, type GameState, type PlayerId } from "./types.js";
import { BOTTOM_ORDER_LABEL, WORD_OPTION, actingPermanent, apnapRank, askOrder, conniveKey, inChosenOrder, orderKey, pileOpponentKey, pilePickKey, pileSplitKey } from "./reducer-effets.js";
import { currentTypeLine } from "./reducer-mana.js";
import { cardName, drawCards, drawFirstCount, log } from "./reducer-divers.js";
import { addRevealed, announceReveal } from "./reducer-instances.js";
import { discardCards, moveCardTo } from "./reducer-zones.js";
import { changeLife, opponentsOf } from "./reducer-degats.js";
import { sacrificePermanent } from "./reducer-permanents.js";
import { PROLIFERATE_PLAYER } from "./reducer-cibles.js";
import { addCounters } from "./reducer-marqueurs.js";
import { type ContexteChoix } from "./reducer-choix-cartes.js";

/**
 * Étape de `startCardChoice` (reducer-choix-cartes.ts) : punitions au choix (perdre des points de vie ou sacrifier / défausser), conniver, séparations, piles.
 * Rend true si un choix est demandé (la résolution attend), false pour passer à l'effet suivant, undefined pour l'étape suivante.
 */
export function choixSanctions(c: ContexteChoix, effect: Effect, index: number): boolean | undefined {
  const { g, card, effects, targets, legal, controller } = c;
  // Ad Nauseam : chaque passe (révéler, mettre en main, perdre des PV) se joue ici, suivie d'une question « répéter ? ».
  if (effect.type === "revealTopLoseLifeRepeat") {
    const answer = card.choices?.[index];
    if (answer && !card.loopState) return false; // terminé
    if (answer?.length === 0) {
      delete card.loopState;
      card.choices![index] = [];
      log(g, controller.id, `${controller.name} arrête.`);
      return false;
    }
    if (answer) delete card.choices![index];
    const top = controller.zones.library[0];
    if (!top) {
      log(g, null, `${controller.name} n'a plus de carte dans sa bibliothèque.`);
      delete card.loopState;
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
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
  // Braids, Arisen Nightmare : chaque adversaire, à son tour (APNAP, 101.4), peut sacrifier un permanent qui partage un type de carte avec le permanent sacrifié.
  if (effect.type === "sacrificeSharedOpponents") {
    const answer = card.choices?.[index];
    if (answer && !card.loopState) return false; // terminé
    const st = card.loopState ?? { index, done: 0, player: 0 };
    const stats = card.ability?.sacrificedStats ?? card.sacrificedStats;
    const typesCommuns = ["Artifact", "Battle", "Creature", "Enchantment", "Land", "Planeswalker", "Kindred", "Tribal", "Instant", "Sorcery"].filter((t) => new RegExp(`\\b${t}\\b`).test(stats?.typeLine ?? ""));
    if (!st.players) st.players = opponentsOf(g, controller.id).map((p) => p.id).sort((a, b) => apnapRank(g, a) - apnapRank(g, b));
    const opps = st.players;
    const present = (id: string | undefined) => !!id && !!g.players[id] && !g.players[id]!.hasConceded;
    if (answer) {
      (st.reponses ??= {})[st.player] = answer[0]!;
      delete card.choices![index];
      st.player++;
    }
    while (st.player < opps.length) {
      if (!present(opps[st.player])) {
        st.player++;
        continue;
      }
      const opp = g.players[opps[st.player]!]!;
      const options = sacrifiables(g, controller.id, opp.id, opp.zones.battlefield).filter((id) => new RegExp(`\\b(?:${typesCommuns.join("|") || "$^"})\\b`).test(currentTypeLine(g, g.cards[id]!)));
      if (options.length === 0) {
        // Aucun permanent qui partage un type : il ne sacrifie pas.
        (st.reponses ??= {})[st.player] = "";
        st.player++;
        continue;
      }
      card.loopState = st;
      card.cardChoice = {
        index,
        options: [card.instanceId, ...options],
        min: 1,
        max: 1,
        label: `${cardName(g, card)} : perdre ${effect.life} PV (et l'autre joueur pioche) en choisissant la capacité, ou sacrifier un permanent qui partage un type avec le permanent sacrifié (${typesCommuns.join(", ") || "aucun"})`,
        playerId: opp.id,
      };
      return true;
    }
    // Les sacrifices ont lieu ensemble, puis chaque adversaire qui n'a pas sacrifié perd des PV et le contrôleur pioche.
    const refus: PlayerId[] = [];
    for (const [k, id] of opps.entries()) {
      if (!present(id)) continue;
      const picked = g.cards[st.reponses?.[k] ?? ""];
      if (picked && picked.zone === "battlefield" && picked.controllerId === id) {
        const n = cardName(g, picked);
        sacrificePermanent(g, picked);
        log(g, null, `${g.players[id]!.name} sacrifie ${n}.`);
      } else refus.push(id);
    }
    for (const id of refus) {
      changeLife(g, id, -effect.life);
      drawCards(g, controller, effect.draw);
    }
    delete card.loopState;
    card.choices = { ...(card.choices ?? {}), [index]: [] };
    return false;
  }
  // Torment of Hailfire : à chaque tour, chaque adversaire choisit : perdre les PV, sacrifier un permanent non-terrain ou défausser une carte.
  if (effect.type === "lifeUnlessSacrificeOrDiscard") {
    const answer = card.choices?.[index];
    if (answer && !card.loopState) return false; // terminé
    // Rottenmouth Viper : le nombre de marqueurs est lu au début de cette partie de l'effet (608.2h : dernière information connue si la source est partie).
    const porteur = card.ability ? g.cards[card.ability.sourceId] : card;
    const marqueurs = effect.repeatCounters ? Math.max(0, (porteur?.zone === "battlefield" ? porteur.counters : porteur?.lastKnown?.counters)?.[effect.repeatCounters] ?? 0) : 0;
    const total = effect.repeatX ? Math.max(0, card.xValue ?? 0) : effect.repeatCounters ? (card.loopState?.total ?? marqueurs) : 1;
    // Liste des adversaires figée au début (800.4a : un joueur qui quitte la partie en cours de résolution est sauté, sans décaler les autres).
    const st = card.loopState ?? { index, done: 0, player: 0 };
    if (effect.repeatCounters) st.total = total;
    if (!st.players) {
      // Starseer Mentor : seul l'adversaire visé (si la cible est devenue illégale, personne : 608.2b).
      const tgt = effect.target !== undefined ? targets[effect.target] : undefined;
      st.players = effect.event ? [joueurDeLEvenement(g, card, effects)].filter((id) => id !== undefined) : effect.target !== undefined ? (tgt?.kind === "player" && legal[effect.target] ? [tgt.id] : []) : effect.each ? [...g.turnOrder].sort((a, b) => apnapRank(g, a) - apnapRank(g, b)) : opponentsOf(g, controller.id).map((p) => p.id);
    }
    // Tomb Blade : la perte se compte chez le joueur qui choisit, au moment où elle a lieu (608.2h).
    const perte = (id: PlayerId) => (effect.lifeCount ? Math.max(0, countValue(g, effect.lifeCount, { ...(g.cards[card.ability?.sourceId ?? ""] ?? card), controllerId: id })) : effect.life);
    const opps = st.players;
    const present = (id: string | undefined) => !!id && !!g.players[id] && !g.players[id]!.hasConceded;
    if (answer) {
      (st.reponses ??= {})[st.player] = answer[0]!;
      delete card.choices![index];
      st.player++;
    }
    // 101.4 : chacun choisit dans l'ordre APNAP, puis les sacrifices, les défausses et les pertes de points de vie ont lieu en même temps.
    const appliquer = () => {
      const defausses: CardInstanceId[] = [];
      const pertes: PlayerId[] = [];
      for (const [k, id] of opps.entries()) {
        const reponse = st.reponses?.[k];
        if (reponse === undefined || !present(id)) continue;
        const opp = g.players[id]!;
        const picked = g.cards[reponse];
        if (picked && picked.zone === "battlefield" && picked.controllerId === id) {
          const n = cardName(g, picked);
          sacrificePermanent(g, picked);
          log(g, null, `${opp.name} sacrifie ${n}.`);
        } else if (picked && picked.zone === "hand" && picked.ownerId === id) {
          defausses.push(picked.instanceId);
          log(g, null, `${opp.name} défausse ${cardName(g, picked)}.`);
        } else pertes.push(id);
      }
      const montants = pertes.map((id) => perte(id));
      discardCards(g, defausses);
      for (const [k, id] of pertes.entries()) changeLife(g, id, -montants[k]!);
      delete st.reponses;
    };
    while (st.done < total) {
      while (st.player < opps.length) {
        if (!present(opps[st.player])) {
          st.player++;
          continue;
        }
        const opp = g.players[opps[st.player]!]!;
        const siens = sacrifiables(g, controller.id, opp.id, opp.zones.battlefield);
        const options = effect.discardOnly ? [...opp.zones.hand] : effect.sacrifice ? [...siens.filter((id) => matchesPermanent(g, g.cards[id]!, { ...effect.sacrifice!, controller: "you" }, opp.id)), ...(effect.orDiscard ? opp.zones.hand : [])] : [...siens.filter((id) => !/\bLand\b/.test(currentTypeLine(g, g.cards[id]!))), ...opp.zones.hand];
        if (options.length === 0) {
          // Rien à sacrifier ni à défausser : il perd les PV.
          (st.reponses ??= {})[st.player] = "";
          st.player++;
          continue;
        }
        card.loopState = st;
        card.cardChoice = {
          index,
          options: [card.instanceId, ...options],
          min: 1,
          max: 1,
          label: effect.discardOnly ? `${cardName(g, card)} : perdre ${effect.life} PV (choisis le sort) ou défausser une carte (choisis-la)` : effect.sacrifice ? `${cardName(g, card)} : perdre ${perte(opp.id)} PV (choisis la capacité) ou sacrifier un permanent (choisis-le)` : `${cardName(g, card)} : perdre ${effect.life} PV (choisis le sort), sacrifier un permanent non-terrain, ou défausser une carte (choisis-la)`,
          playerId: opp.id,
        };
        return true;
      }
      appliquer();
      st.player = 0;
      st.done++;
    }
    delete card.loopState;
    card.choices = { ...(card.choices ?? {}), [index]: [] };
    return false;
  }
  // Conniver (701.50) : le contrôleur de la créature pioche, puis choisit la carte à défausser.
  // Conniver N ou plusieurs créatures à la suite : la pioche et la défausse se font à l'exécution (spell-exec/jetons-marqueurs.ts).
  if (effect.type === "connive" && effect.on !== "convokers" && effect.n === undefined && !(typeof effect.on === "object" && ("all" in effect.on || effect.on.each))) {
    if (card.choices?.[index]) return false;
    const who = actingPermanent(g, card, effect.on as "self" | "event" | { target: number }, targets, legal);
    if (!who) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
    }
    const p = g.players[who.controllerId]!;
    if (!card.choices?.[conniveKey(index)]) {
      // Leader, Super-Genius : « instead you draw a card, then that creature connives ».
      const avant = actionsRemplacees(g, who, "connive").pioches;
      if (avant > 0) drawCards(g, p, avant);
      drawCards(g, p, 1);
      card.choices = { ...(card.choices ?? {}), [conniveKey(index)]: [] };
    }
    const options = [...p.zones.hand];
    if (options.length <= 1) {
      card.choices = { ...(card.choices ?? {}), [index]: options };
      return false;
    }
    card.cardChoice = { index, options, min: 1, max: 1, label: `${cardName(g, who)} connive : choisis la carte à défausser (si ce n'est pas un terrain, elle reçoit un marqueur +1/+1)`, playerId: p.id };
    return true;
  }
  // Affrontement : choix de l'adversaire, révélation, puis chacun (ordre APNAP) choisit dessus ou dessous ; les cartes bougent ensuite.
  // Deux tas (Fact or Fiction) : révéler, séparer, choisir ; le tas retenu va dans la main, l'autre au cimetière ou dessous.
  // Liliana of the Veil −6 : le lanceur sépare les permanents du joueur ciblé en deux tas, ce joueur choisit le tas à sacrifier.
  if (effect.type === "separatePermanentsSacrifice") {
    if (card.choices?.[index]) return false;
    const t = targets[effect.target];
    const victim = legal[effect.target] && t?.kind === "player" ? g.players[t.id] : undefined;
    const all = victim ? sacrifiables(g, controller.id, victim.id, [...victim.zones.battlefield]) : [];
    if (!victim || all.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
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
    return false;
  }
  // Karn, Scion of Urza −1 : une carte que le joueur possède, exilée avec ce marqueur, retourne dans sa main.
  if (effect.type === "exileCounterToHand") {
    if (card.choices?.[index]) return false;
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
    return false;
  }
  // Karn, Scion of Urza +1 : l'adversaire choisit l'une des cartes révélées (dans la main), l'autre est exilée avec un marqueur.
  if (effect.type === "revealOpponentPicks") {
    if (card.choices?.[index]) return false;
    const want = typeof effect.count === "number" ? effect.count : effect.count === "X" ? (card.xValue ?? 0) : drawFirstCount(g, controller, effect.count, card);
    const top = controller.zones.library.slice(0, Math.max(0, want));
    const opps = opponentsOf(g, controller.id).filter((p) => !p.hasConceded);
    if (top.length === 0) {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
      return false;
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
    return false;
  }
  if (effect.type === "twoPiles") {
    const cardNames = (_: GameState, ids: string[]) => ids.map((id) => cardName(g, g.cards[id]!)).join(", ");
    if (card.choices?.[index]) return false;
    const finish = () => {
      card.choices = { ...(card.choices ?? {}), [index]: [] };
    };
    const want = typeof effect.count === "number" ? effect.count : effect.count === "X" ? (card.xValue ?? 0) : drawFirstCount(g, controller, effect.count, card);
    const top = controller.zones.library.slice(0, Math.max(0, want));
    const opps = opponentsOf(g, controller.id).filter((p) => !p.hasConceded);
    if (top.length === 0 || opps.length === 0) {
      finish();
      return false;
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
    return false;
  }
  return undefined;
}
