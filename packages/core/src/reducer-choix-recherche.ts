import { matchesCardInHand, type Effect, type Target, typeLineMatches } from "./effects.js";
import { fouillable, looksAtTop, playsTopRevealed, searchHijacker, typeLineHasCreatureType } from "./statics.js";
import { type CardInstanceId, type GameState, type PlayerState } from "./types.js";
import { SEARCH_MAY_OPTIONS, SEARCH_ZONE_OPTIONS, WORD_OPTION, apnapRank, chooseDiscardSeatKey, searchDeclined, searchMayKey, searchZoneKey, searchZones } from "./reducer-effets.js";
import { manaOptions } from "./mana.js";
import { cardName, drawFirstCount, log } from "./reducer-divers.js";
import { opponentsOf } from "./reducer-degats.js";
import { addRevealed, announceReveal } from "./reducer-instances.js";
import { type ContexteChoix } from "./reducer-choix-cartes.js";

/** Une recherche d'« une carte » sans aucune qualité (Demonic Tutor) : ni type, ni nom, ni borne, ni « up to ». */
function simplyOneCard(e: Extract<Effect, { type: "search" }>): boolean {
  return !e.may && !e.anyNumber && !e.countAmount && (e.count ?? 1) === 1 && e.types.length === 0 && !e.orTypes && !e.orBasicLand && !e.basic && !e.legendary && !e.nonlegendary && !e.snow && !e.colorless && !e.colors && !e.notSubtype && !e.names && !e.mv && !e.stat && !e.manaAbility && !e.manaCosts;
}


/**
 * Étape de `startCardChoice` (reducer-choix-cartes.ts) : recherche dans une bibliothèque et défausse au choix (fin commune).
 * Rend true si un choix est demandé (la résolution attend), false pour passer à l'effet suivant, undefined pour l'étape suivante.
 */
export function choixRecherche(c: ContexteChoix, effect: Effect, index: number): boolean | undefined {
  const { g, card, targets, legal, controller } = c;
  if (effect.type !== "search" && effect.type !== "chooseDiscard") return false;
  const typeOk = (id: CardInstanceId, types: string[]) => {
    const data = g.cardData[g.cards[id]!.cardId];
    const typeLine = (data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "").toLowerCase();
    // « artifact creature », « rebel permanent » : chaque mot d'une entrée doit convenir (`typeLineMatches`) ; les entrées sont des « ou ».
    return typeLineMatches(typeLine, types);
  };
  // Scapeshift : « up to that many » : le nombre vient de l'effet précédent, les cartes se choisissent à la résolution (spell-exec).
  if (effect.type === "search" && effect.thatMany) {
    card.choices = { ...(card.choices ?? {}), [index]: [] };
    return false;
  }
  let options: CardInstanceId[] = [];
  let label = "";
  let min = 0;
  let chooser = controller;
  if (effect.type === "search") {
    // « Its controller may search… » (Path to Exile) : c'est le contrôleur de la cible qui cherche.
    const who = effect.who;
    if (who && typeof who === "object" && "controllerOf" in who) {
      const t = targets[who.controllerOf];
      const id = legal[who.controllerOf] && t?.kind === "card" ? (card.pause?.debut.controleurs[who.controllerOf] ?? g.cards[t.id]?.controllerId) : undefined;
      if (!id) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        return false;
      }
      chooser = g.players[id]!;
    }
    // Fertilid : « Target player searches their library » : le joueur ciblé cherche dans sa bibliothèque et fait le choix.
    if (who && typeof who === "object" && "target" in who) {
      const t = targets[who.target];
      if (!legal[who.target] || t?.kind !== "player" || !g.players[t.id]) {
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        return false;
      }
      chooser = g.players[t.id]!;
    }
    const isBasic = (id: CardInstanceId) => /\bBasic\b/.test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "");
    // Tuteurs filtrés (Sisay) : légendaire, valeur de mana bornée (calculée maintenant, à la résolution).
    const isSnow = (id: CardInstanceId) => /\bSnow\b/.test(g.cardData[g.cards[id]!.cardId]?.faces?.[0]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? "");
    const isLegendary = (id: CardInstanceId) => /\bLegendary\b/.test(g.cardData[g.cards[id]!.cardId]?.faces?.[0]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? "");
    const mv = effect.mv;
    // Moonsilver Key : « with a mana ability » ; Urza's Saga : « with mana cost {0} or {1} » (coût imprimé).
    const manaOk = (id: CardInstanceId) => {
      const d = g.cardData[g.cards[id]!.cardId];
      if (effect.manaAbility && manaOptions(d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "", d?.faces?.[0]?.oracleText ?? d?.oracleText ?? "").length === 0) return false;
      return !effect.manaCosts || effect.manaCosts.includes(d?.faces?.[0]?.manaCost ?? d?.manaCost ?? "");
    };
    const sourceCard = card.ability ? g.cards[card.ability.sourceId] : card;
    const bound = mv?.ofSource
      ? (sourceCard ? (g.cardData[sourceCard.cardId]?.manaValue ?? 0) : 0)
      : mv
      ? drawFirstCount(g, controller, mv.amount, card)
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
      return false;
    }
    // Opposition Agent : un adversaire contrôle le joueur pendant sa recherche (il fait tous les choix) ; les cartes trouvées sont exilées.
    const searcher = chooser;
    // « You may search … then shuffle » (701.23) : le joueur décide d'abord s'il cherche (avant d'être contrôlé par Opposition Agent). La question
    // n'est posée que si une carte de sa bibliothèque est connue de quelqu'un : sinon, chercher sans rien prendre et mélanger revient au même.
    if (effect.may && !libraryOwner && !effect.alsoGraveyard) {
      const answer = card.choices?.[searchMayKey(index)]?.[0];
      if (answer === undefined && libraryKnown(g, searcher)) {
        card.cardChoice = { index: searchMayKey(index), options: SEARCH_MAY_OPTIONS.map((o) => `${WORD_OPTION}${o}`), min: 1, max: 1, label: "Chercher dans ta bibliothèque ? Si tu ne cherches pas, elle n'est pas mélangée.", ...(searcher.id !== controller.id ? { playerId: searcher.id } : {}) };
        return true;
      }
      if (searchDeclined(card, index)) {
        log(g, searcher.id, `${searcher.name} ne cherche pas dans sa bibliothèque.`);
        card.choices = { ...(card.choices ?? {}), [index]: [] };
        return false;
      }
    }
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
    const subtypeOk = (id: CardInstanceId) => {
      if (!effect.notSubtype) return true;
      const d = g.cardData[g.cards[id]!.cardId];
      return !typeLineHasCreatureType(d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "", d?.faces?.[0]?.oracleText ?? d?.oracleText ?? "", effect.notSubtype);
    };
    const fits = (id: CardInstanceId) => subtypeOk(id) && ((typeOk(id, effect.types) && (!effect.basic || isBasic(id)) && manaOk(id)) || (!!effect.orTypes && typeOk(id, effect.orTypes)) || (!!effect.orBasicLand && typeOk(id, ["land"]) && isBasic(id))) && nameOk(id) && (!effect.legendary || isLegendary(id)) && (!effect.nonlegendary || !isLegendary(id)) && (!effect.snow || isSnow(id)) && mvOk(id) && colorOk(id) && statOk(id);
    // Finale of Devastation : « Search your library and/or graveyard » : le joueur dit d'abord où il cherche (701.19 : seule une bibliothèque fouillée est mélangée).
    const zones = effect.alsoGraveyard && !libraryOwner ? searchZones(card, index) : "library";
    if (!zones) {
      card.cardChoice = { index: searchZoneKey(index), options: SEARCH_ZONE_OPTIONS.map((o) => `${WORD_OPTION}${o}`), min: 1, max: 1, label: "Où chercher : dans ta bibliothèque, dans ton cimetière, ou dans les deux ?", ...(chooser.id !== controller.id ? { playerId: chooser.id } : {}) };
      return true;
    }
    options = zones === "graveyard" ? [] : (fouillable(g, searcher.id, (libraryOwner ?? searcher).id) ?? []).filter(fits);
    if (zones !== "library") options.push(...searcher.zones.graveyard.filter(fits));
    const what = [
      effect.basic ? `terrain de base${effect.orTypes ? ` ou ${effect.orTypes.join(", ")}` : ""}` : [effect.legendary ? "légendaire" : "", effect.nonlegendary ? "non légendaire" : "", effect.snow ? "de neige" : "", effect.colorless ? "incolore" : "", effect.notSubtype ? `non-${effect.notSubtype}` : "", effect.types.join(", "), effect.colors ? effect.colors.map((c) => ({ W: "blanche", U: "bleue", B: "noire", R: "rouge", G: "verte" })[c] ?? c).join(" ou ") : ""].filter(Boolean).join(" "),
      effect.stat ? `${effect.stat.stat === "power" ? "force" : "endurance"} ${effect.stat.n} ou ${effect.stat.cmp === "le" ? "moins" : "plus"}` : "",
      mv ? `valeur de mana ${mv.cmp === "lt" ? "inférieure à" : mv.cmp === "eq" ? "égale à" : mv.cmp === "ge" ? "au moins" : "au plus"} ${bound}` : "",
    ]
      .filter(Boolean)
      .join(", ");
    const n = effect.anyNumber ? options.length : effect.countAmount ? Math.max(0, drawFirstCount(g, controller, effect.countAmount, card)) : (effect.count ?? 1);
    label = `Choisis ${effect.anyNumber ? "autant de cartes que tu veux" : n > 1 ? `jusqu'à ${n} cartes${effect.type === "search" && effect.differentNames ? " de noms différents" : ""}` : "une carte"}${what ? ` (${what})` : ""} de ${libraryOwner ? `la bibliothèque de ${libraryOwner.name}` : zones === "both" ? "ta bibliothèque ou ton cimetière" : zones === "graveyard" ? "ton cimetière" : "ta bibliothèque"}${effect.split ? " : la première va sur le champ de bataille engagée, les autres en main" : ""}`;
    for (const id of options) addRevealed(g, g.cards[id]!, [chooser.id]);
    if (hijacker) card.searchedBy = searcher.id;
  } else if (effect.who === "opponents") {
    // Every Hope Shall Vanish : « Choose a nonland card from each of those hands » : un choix par adversaire (ordre APNAP), puis toutes les cartes ensemble.
    const victims = opponentsOf(g, controller.id).sort((a, b) => apnapRank(g, a.id) - apnapRank(g, b.id));
    for (const [seat, victim] of victims.entries()) {
      const key = chooseDiscardSeatKey(index, seat);
      if (card.choices?.[key]) continue;
      for (const id of victim.zones.hand) addRevealed(g, g.cards[id]!, g.turnOrder);
      announceReveal(g, victim.id, victim.zones.hand, g.turnOrder, `Main de ${victim.name}`);
      const choices = victim.zones.hand.filter((id) => (effect.filter ? matchesCardInHand(g, g.cards[id]!, effect.filter, controller.id) : typeOk(id, effect.types)));
      if (choices.length === 0) {
        card.choices = { ...(card.choices ?? {}), [key]: [] };
        continue;
      }
      card.cardChoice = { index: key, options: choices, min: 1, max: 1, label: `Choisis la carte que ${victim.name} défausse` };
      return true;
    }
    card.choices = { ...(card.choices ?? {}), [index]: victims.flatMap((_, seat) => card.choices?.[chooseDiscardSeatKey(index, seat)] ?? []) };
    return false;
  } else {
    const who = effect.who;
    const playerId = typeof who === "object" && "target" in who && legal[who.target] && targets[who.target]?.kind === "player" ? targets[who.target]!.id : undefined;
    const victim = playerId ? g.players[playerId] : undefined;
    // La main est révélée à tous avant le choix.
    for (const id of victim?.zones.hand ?? []) addRevealed(g, g.cards[id]!, g.turnOrder);
    if (victim) announceReveal(g, victim.id, victim.zones.hand, g.turnOrder, `Main de ${victim.name}`);
    options = victim ? victim.zones.hand.filter((id) => (effect.filter ? matchesCardInHand(g, g.cards[id]!, effect.filter, controller.id) : typeOk(id, effect.types))) : [];
    // Memory Leak, Never Happened, Agonizing Remorse : la carte choisie peut aussi être dans le cimetière du joueur (elle est alors exilée).
    if (victim && effect.type === "chooseDiscard" && effect.orGraveyard) {
      options = [...options, ...victim.zones.graveyard.filter((id) => effect.orGraveyard === "any" || (effect.filter ? matchesCardInHand(g, g.cards[id]!, effect.filter, controller.id) : typeOk(id, effect.types)))];
    }
    label = `Choisis la carte que ${victim?.name ?? "le joueur"} défausse`;
    min = options.length > 0 && !(effect.type === "chooseDiscard" && effect.optional) ? 1 : 0;
  }
  if (options.length === 0) {
    card.choices = { ...(card.choices ?? {}), [index]: [] };
    return false;
  }
  // 701.23d : chercher « une carte », sans qualité, oblige à la trouver (un « you may search » non refusé garde le choix de ne pas chercher).
  if (effect.type === "search" && options.length > 0 && simplyOneCard(effect)) min = 1;
  const maxPick = effect.type === "search" ? Math.min(effect.anyNumber ? options.length : effect.countAmount ? Math.max(0, drawFirstCount(g, controller, effect.countAmount, card)) : (effect.count ?? 1), options.length) : 1;
  // « Jusqu'à 0 » (Oreskos Explorer, X = 0) : rien à choisir, la recherche se fait quand même (le mélange suit).
  if (maxPick === 0) {
    card.choices = { ...(card.choices ?? {}), [index]: [] };
    return false;
  }
  card.cardChoice = { index, options, min, max: maxPick, label, ...(effect.type === "search" && effect.sameLandType ? { sameLandType: true } : {}), ...(effect.type === "search" && effect.differentNames ? { differentNames: true } : {}), ...(chooser.id !== controller.id ? { playerId: chooser.id } : {}) };
  // Le choix se fait pendant la résolution (608.2) : la résolution est annoncée d'abord, une seule fois.
  if (!card.resolveAnnounced) {
    log(g, null, card.ability ? `La capacité de ${card.ability.sourceName} se résout.` : `${cardName(g, card)} se résout.`);
    card.resolveAnnounced = true;
  }
  log(g, null, `${chooser.name} choisit une carte pour ${cardName(g, card)}.`);
  return true;
}

/** Une carte de la bibliothèque de ce joueur est-elle connue (révélée, dessus joué révélé ou regardable) ? */
function libraryKnown(g: GameState, player: PlayerState): boolean {
  return playsTopRevealed(g, player.id) || looksAtTop(g, player.id) || player.zones.library.some((id) => (g.cards[id]?.revealedTo.length ?? 0) > 0);
}
