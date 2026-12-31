import { joueurDeLEvenement } from "./joueur-evenement.js";
import { ligneHorsChamp } from "./layers.js";
import { fouillable, opponentSacrificeBlocked, sacrifiables } from "./statics.js";
import { counterLabel } from "./counters.js";
import { filtreVuDe } from "./effects-match.js";
import { matchesPermanent, permanentLabel, resoudreTypes, type Effect } from "./effects.js";
import { creatureStats, isCreature } from "./combat.js";
import { CREATURE_TYPE_OPTION, apnapRank, creatureTypesInGame, eachCounterKey, eachSearchKey, keepSeatKey, sacrificeKey, sacrificeOrder, typeReturnKey } from "./reducer-effets.js";
import { typeLineHasCreatureType } from "./statics.js";
import { faceTypeLine } from "./reducer-mana.js";
import { cardName, drawFirstCount, log, plural } from "./reducer-divers.js";
import { opponentsOf } from "./reducer-degats.js";
import { addRevealed } from "./reducer-instances.js";
import { RE_SUFFIXE_QUE_TU_CONTROLES } from "./motifs-phrases.js";
import { makeEffectContext } from "./spell-exec/context.js";
import { type ContexteChoix } from "./reducer-choix-cartes.js";

/**
 * Étape de `startCardChoice` (reducer-choix-cartes.ts) : chaque joueur choisit tour à tour (APNAP) : sacrifices, recherches, marqueurs.
 * Rend true si un choix est demandé (la résolution attend), false pour passer à l'effet suivant, undefined pour l'étape suivante.
 */
export function choixChacun(c: ContexteChoix, effect: Effect, index: number): boolean | undefined {
  const { g, card, effects, targets, legal, controller } = c;
  // Grave Sifter : chaque joueur, dans l'ordre APNAP (101.4), choisit un type de créature puis des cartes de ce type dans son cimetière.
  if (effect.type === "eachChooseTypeReturn") {
    if (card.choices?.[index]) return false;
    const joueurs = g.turnOrder.filter((id) => !g.players[id]!.hasConceded).sort((a, b) => apnapRank(g, a) - apnapRank(g, b));
    const prises: string[] = [];
    for (const [seat, id] of joueurs.entries()) {
      const p = g.players[id]!;
      const aLeType = (carte: string, type: string) => {
        const d = g.cardData[g.cards[carte]!.cardId];
        const face = d?.faces?.[0];
        return typeLineHasCreatureType(ligneHorsChamp(g, g.cards[carte]!), face?.oracleText ?? d?.oracleText ?? "", type);
      };
      const cleType = typeReturnKey(index, seat, 0);
      if (!card.choices?.[cleType]) {
        const types = creatureTypesInGame(g);
        if (types.length === 0) break;
        // Le type le plus présent dans son cimetière en premier (le choix par défaut du bot).
        const n = new Map(types.map((t) => [t, p.zones.graveyard.filter((c) => aLeType(c, t)).length]));
        const options = [...types].sort((a, b) => n.get(b)! - n.get(a)!).map((t) => `${CREATURE_TYPE_OPTION}${t}`);
        card.cardChoice = { index: cleType, options, min: 1, max: 1, label: `${cardName(g, card)} : choisis un type de créature`, playerId: id };
        return true;
      }
      const type = card.choices[cleType]![0]!.slice(CREATURE_TYPE_OPTION.length);
      const cle = typeReturnKey(index, seat, 1);
      if (!card.choices[cle]) {
        const options = p.zones.graveyard.filter((c) => aLeType(c, type));
        if (options.length === 0) card.choices = { ...card.choices, [cle]: [] };
        else {
          card.cardChoice = { index: cle, options, min: 0, max: options.length, botTout: true, label: `${cardName(g, card)} : choisis les cartes ${type} à reprendre en main`, playerId: id };
          return true;
        }
      }
      prises.push(...card.choices![cle]!);
    }
    card.choices = { ...(card.choices ?? {}), [index]: prises };
    return false;
  }
  // Annihilateur : le joueur défenseur choisit ses permanents à sacrifier.
  // Tergrid's Shadow, Ruthless Winnower : chaque joueur concerné choisit ses sacrifices, dans l'ordre du tour.
  if (effect.type === "sacrificeMany") {
    const eventPlayer = g.players[joueurDeLEvenement(g, card, effects) ?? ""];
    for (const { player: p, seat } of sacrificeOrder(g, effect.who, controller, eventPlayer, targets, legal, card)) {
      const key = sacrificeKey(index, seat);
      if (card.choices?.[key]) continue;
      // Tajuru Preserver : ce joueur ne sacrifie rien, il n'a donc rien à choisir.
      if (opponentSacrificeBlocked(g, p.id, controller.id)) {
        card.choices = { ...(card.choices ?? {}), [key]: [] };
        log(g, null, `${p.name} ne sacrifie rien : les sorts et capacités des adversaires ne peuvent pas lui faire sacrifier de permanent (${cardName(g, card)}).`);
        continue;
      }
      // Pay Tribute to Me : « each opponent sacrifices a creature …. If …, each opponent sacrifices another creature » : les sacrifices ont lieu
      // l'un après l'autre (608.2c) ; un permanent déjà choisi pour un sacrifice précédent de la même résolution ne peut pas l'être encore.
      const already = new Set(c.effects.slice(0, index).flatMap((e, j) => (e.type === "sacrificeMany" ? Array.from({ length: 10 }, (_, s) => card.choices?.[sacrificeKey(j, s)] ?? []).flat() : [])));
      let options = p.zones.battlefield.filter((id) => !already.has(id) && matchesPermanent(g, g.cards[id]!, filtreVuDe(effect.filter, controller.id), p.id));
      // Crackling Doom : seules les créatures de plus grande force parmi celles que le joueur contrôle.
      if (effect.greatestPower) {
        const power = (id: string) => creatureStats(g, g.cards[id]!).power;
        const top = Math.max(...p.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!)).map(power));
        options = options.filter((id) => power(id) === top);
      }
      if (effect.leastPower) {
        const power = (id: string) => creatureStats(g, g.cards[id]!).power;
        const bas = Math.min(...p.zones.battlefield.filter((id) => isCreature(g, g.cards[id]!)).map(power));
        options = options.filter((id) => power(id) === bas);
      }
      // Flare of Malice : seuls les permanents de plus grande valeur de mana parmi ceux du filtre `greatestMv`.
      if (effect.greatestMv) {
        const mv = (id: string) => (g.cards[id]!.faceDown ? 0 : (g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0));
        const top = Math.max(0, ...p.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.greatestMv!, p.id)).map(mv));
        options = options.filter((id) => mv(id) === top);
      }
      const count = effect.nombre !== undefined ? Math.max(0, makeEffectContext(g, card, effects, targets, legal).amountOf(effect.nombre)) : effect.fraction ? (effect.roundDown ? Math.floor(options.length / effect.fraction) : Math.ceil(options.length / effect.fraction)) : effect.countEvent ? Math.max(0, card.ability?.eventAmount ?? 0) : effect.countX ? (card.xValue ?? 0) : effect.count;
      if (count <= 0) {
        card.choices = { ...(card.choices ?? {}), [key]: [] };
        continue;
      }
      if (options.length <= count) {
        card.choices = { ...(card.choices ?? {}), [key]: options };
        continue;
      }
      card.cardChoice = { index: key, options, min: count, max: count, label: `Choisis ${plural(count, "permanent")} (${permanentLabel(effect.filter).replace(RE_SUFFIXE_QUE_TU_CONTROLES, "")}) à sacrifier`, playerId: p.id };
      log(g, null, `${p.name} choisit quoi sacrifier pour ${cardName(g, card)}.`);
      return true;
    }
    return false;
  }
  // Field of Ruin : chaque joueur cherche un terrain de base dans sa propre bibliothèque (choix dans l'ordre APNAP, 101.4).
  if (effect.type === "searchEachBasic") {
    for (const { player: p, seat } of sacrificeOrder(g, "all", controller, undefined)) {
      const key = eachSearchKey(index, seat);
      if (card.choices?.[key]) continue;
      const options = (fouillable(g, p.id, p.id, controller.id) ?? []).filter((id) => /\bBasic\b/.test(faceTypeLine(g, g.cards[id]!, 0)) && /\bLand\b/.test(faceTypeLine(g, g.cards[id]!, 0)));
      if (options.length === 0) {
        card.choices = { ...(card.choices ?? {}), [key]: [] };
        continue;
      }
      for (const id of options) addRevealed(g, g.cards[id]!, [p.id]);
      card.cardChoice = { index: key, options, min: 0, max: 1, label: "Cherche dans ta bibliothèque un terrain de base à mettre sur le champ de bataille", playerId: p.id };
      return true;
    }
    return false;
  }
  // I Call on the Ancient Magics : chaque autre joueur cherche une carte (APNAP) ; elles sont révélées avant que le contrôleur ne cherche les siennes.
  // Une recherche sans critère ne peut pas échouer (701.23d) : le joueur trouve le nombre de cartes demandé, ou autant que possible.
  if (effect.type === "searchHands") {
    const order = sacrificeOrder(g, "all", controller, undefined);
    for (const { player: p, seat } of [...order.filter((o) => o.player.id !== controller.id), ...order.filter((o) => o.player.id === controller.id)]) {
      const key = eachSearchKey(index, seat);
      if (card.choices?.[key]) continue;
      if (p.id === controller.id) {
        for (const o of order) for (const id of card.choices?.[eachSearchKey(index, o.seat)] ?? []) if (g.cards[id]) addRevealed(g, g.cards[id]!, g.turnOrder);
      }
      const options = [...(fouillable(g, p.id, p.id, controller.id) ?? [])];
      const count = Math.min(options.length, p.id === controller.id ? effect.you : effect.others);
      if (count === options.length) {
        card.choices = { ...(card.choices ?? {}), [key]: options };
        continue;
      }
      for (const id of options) addRevealed(g, g.cards[id]!, [p.id]);
      card.cardChoice = { index: key, options, min: count, max: count, label: `Cherche ${plural(count, "carte")} dans ta bibliothèque, à mettre dans ta main`, playerId: p.id };
      return true;
    }
    return false;
  }
  // Jace, Architect of Thought : le contrôleur cherche dans la bibliothèque de chaque joueur, dans l'ordre du tour.
  if (effect.type === "searchEachExile") {
    for (const { player: p, seat } of sacrificeOrder(g, "all", controller, undefined)) {
      const key = eachSearchKey(index, seat);
      if (card.choices?.[key]) continue;
      const options = (fouillable(g, controller.id, p.id) ?? []).filter((id) => {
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
    return false;
  }
  // Agitator Ant, Promise of Loyalty : chaque joueur choisit (APNAP, 101.4) la créature qui reçoit les marqueurs ; « may » : il peut n'en choisir aucune.
  if (effect.type === "eachPutCounter") {
    const eventPlayer = g.players[joueurDeLEvenement(g, card, effects) ?? ""];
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
    return false;
  }
  // Spry and Mighty, Ultimate Magic: Meteor : le contrôleur choisit des permanents sans les cibler (608.2d), un groupe par adversaire si l'effet le dit.
  if (effect.type === "choisirPermanents") {
    const joueurs = effect.parAdversaire ? opponentsOf(g, controller.id) : [controller];
    const filter = resoudreTypes(g, effect.filter, card, targets);
    for (const [rang, p] of joueurs.entries()) {
      const key = keepSeatKey(index, rang, 0);
      if (card.choices?.[key]) continue;
      const options = (effect.tous ? g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield) : p.zones.battlefield).filter((id) => matchesPermanent(g, g.cards[id]!, filter, controller.id));
      if (effect.tous && options.length > 0) {
        card.cardChoice = { index: key, options, min: 0, max: Math.min(effect.count, options.length), label: `Choisis jusqu'à ${plural(effect.count, "créature")} à garder ; les autres seront détruites`, playerId: controller.id, keepOwn: true };
        return true;
      }
      if (options.length <= effect.count) {
        // « Exactly two » : s'il n'y en a pas assez, rien n'est choisi (609.3 : une instruction impossible est ignorée).
        card.choices = { ...(card.choices ?? {}), [key]: options.length === effect.count ? options : [] };
        continue;
      }
      const noun = permanentLabel(effect.filter).replace(RE_SUFFIXE_QUE_TU_CONTROLES, "");
      card.cardChoice = { index: key, options, min: effect.count, max: effect.count, label: `Choisis ${plural(effect.count, "permanent")} (${noun}) ${effect.parAdversaire ? `de ${p.name}` : "que tu contrôles"}`, playerId: controller.id };
      return true;
    }
    return false;
  }
  // Cataclysm : chaque joueur choisit ce qu'il garde, dans l'ordre du tour ; le reste est sacrifié à la résolution.
  if (effect.type === "sacrificeKeep") {
    const eventPlayer = g.players[joueurDeLEvenement(g, card, effects) ?? ""];
    for (const { player: p, seat } of sacrificeOrder(g, effect.who, controller, eventPlayer, targets, legal, card)) {
      const protege = !effect.bounce && !effect.destroy && opponentSacrificeBlocked(g, p.id, controller.id);
      for (const [gi, group] of effect.groups.entries()) {
        const key = keepSeatKey(index, seat, gi);
        if (card.choices?.[key]) continue;
        // Tajuru Preserver : il garde tout.
        if (protege) {
          card.choices = { ...(card.choices ?? {}), [key]: [] };
          continue;
        }
        const options = p.zones.battlefield.filter((id) => matchesPermanent(g, g.cards[id]!, effect.pool, p.id) && matchesPermanent(g, g.cards[id]!, group.filter, p.id));
        if (options.length <= group.count) {
          card.choices = { ...(card.choices ?? {}), [key]: options };
          continue;
        }
        const noun = permanentLabel(group.filter).replace(RE_SUFFIXE_QUE_TU_CONTROLES, "");
        card.cardChoice = { index: key, options, min: group.upTo ? 0 : group.count, max: group.count, label: `Choisis ${group.upTo ? "jusqu'à " : ""}${plural(group.count, "permanent")} (${noun}) à garder ; le reste sera ${effect.bounce ? "renvoyé en main" : effect.destroy ? "détruit" : "sacrifié"}`, playerId: p.id };
        log(g, null, `${p.name} choisit ce qu'il garde pour ${cardName(g, card)}.`);
        return true;
      }
    }
    return false;
  }
  if (effect.type === "defenderSacrifices") {
    const attacker = card.ability?.eventCardId;
    const defenderId = attacker ? g.combat?.attackers[attacker] : undefined;
    const defender = defenderId ? g.players[defenderId] : undefined;
    const options = defender && !defender.hasConceded ? sacrifiables(g, controller.id, defender.id, [...defender.zones.battlefield]) : [];
    const sacCount = effect.countOf !== undefined ? Math.max(0, drawFirstCount(g, controller, effect.countOf, card)) : effect.count;
    if (!defender || options.length <= sacCount) {
      card.choices = { ...(card.choices ?? {}), [index]: options };
      return false;
    }
    card.cardChoice = { index, options, min: sacCount, max: sacCount, label: `Choisis ${plural(sacCount, "permanent")} à sacrifier`, playerId: defender.id };
    log(g, null, `${defender.name} choisit ${plural(sacCount, "permanent")} à sacrifier.`);
    return true;
  }
  return undefined;
}
