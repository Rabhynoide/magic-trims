import { isActivePlayer } from "../modes.js";
import { editCard } from "../etat-copie.js";
import { type Effect, typeLineMatches } from "../effects.js";
import { askReplacementChoice } from "../replacement.js";
import type { FiltreLancerGratuit } from "../effects-types-effets-8.js";
import { addRevealed, applySpellEffects, cardName, emit, log, moveCardTo, newInstance, opponentsOf, plural } from "../reducer.js";
import { cantPlayLands, cardTypeLine, landPlaysAllowed } from "../statics.js";
import { shuffleInPlace } from "../rng.js";
import type { CardInstance, CardInstanceId, GameState, PlayerId } from "../types.js";
import type { EffectContext } from "./context.js";
import { terrainJoue } from "../reducer-variables.js";
import { resolvingStack } from "./lancer-jouer.js";

type CastFree = Extract<Effect, { type: "castFree" }>;

const CARD_TYPES = ["artifact", "battle", "creature", "enchantment", "instant", "kindred", "land", "planeswalker", "sorcery"];

/**
 * Brique commune « lancer sans payer » (608.2g) : les cartes candidates (zone de `from`), filtrées (types, sous-type, borne de valeur de mana,
 * parité, type partagé avec le sort de l'événement), puis un choix du lanceur (ou toutes, `any`), lancées pendant la résolution sans payer
 * leur coût de mana. Un terrain ne se lance jamais (305.9).
 */
export function lancerGratuit(c: EffectContext, effect: CastFree): void {
  const { g, source, caster, ability, sourceName, state, amountOf, targets, legal } = c;
  const typeOf = (x: CardInstance) => {
    const d = g.cardData[x.cardId];
    return d?.faces?.[0]?.typeLine ?? d?.typeLine ?? "";
  };
  // Les cartes d'où l'on choisit, et celles qui suivent `rest` (« the rest ») : regardées, révélées ou exilées par l'effet.
  let pool: CardInstanceId[] = [];
  if (effect.from === "hand") pool = [...caster.zones.hand];
  else if (effect.from === "eventHand") pool = ability?.eventPlayerId ? [...(g.players[ability.eventPlayerId]?.zones.hand ?? [])] : [];
  else if (effect.from === "opponentsHands") pool = opponentsOf(g, caster.id).flatMap((p) => p.zones.hand);
  else if (effect.from === "handOrGraveyard") pool = [...caster.zones.hand, ...caster.zones.graveyard];
  else if (effect.from === "graveyard") pool = [...caster.zones.graveyard];
  else if (effect.from === "graveyards") pool = g.turnOrder.flatMap((id) => g.players[id]!.zones.graveyard);
  else if (effect.from === "thisWay") pool = exileesAinsi(c);
  else if (effect.from === "milled") pool = (state.milledThisWay ?? []).filter((id) => g.cards[id]?.zone === "graveyard");
  else if (effect.from === "exiledWith") {
    const holder = ability?.sourceId ?? source.instanceId;
    pool = Object.values(g.cards).filter((x) => x.zone === "exile" && x.exiledWith === holder && !x.isToken).map((x) => x.instanceId);
  } else if (effect.from === "exil") {
    pool = caster.zones.exile.filter((id) => !g.cards[id]!.isToken && (!effect.marqueur || (g.cards[id]!.counters[effect.marqueur] ?? 0) > 0));
  } else if (effect.from === "cimetiereDe") {
    pool = [...(joueurDe(c, effect.de)?.zones.graveyard ?? [])];
  } else {
    const n = Math.max(0, amountOf(effect.count ?? 1));
    pool = (effect.from === "dessusDe" ? (joueurDe(c, effect.de)?.zones.library ?? []) : caster.zones.library).slice(0, n);
    for (const id of pool) {
      if (effect.reveal) addRevealed(g, g.cards[id]!, g.turnOrder);
      else addRevealed(g, g.cards[id]!, [caster.id]);
    }
    if (effect.reveal) log(g, null, `${caster.name} révèle ${pool.length > 0 ? pool.map((id) => cardName(g, g.cards[id]!)).join(", ") : "aucune carte"} (${sourceName}).`);
    else log(g, null, `${caster.name} regarde ${plural(pool.length, "carte")} du dessus de sa bibliothèque (${sourceName}).`);
  }
  // Rashmi and Ragavan : « If you don't cast it this way, you may cast it this turn » : la suite est exécutée après coup, elle garde ses cartes.
  if (effect.ifNotCast?.some((e) => e.type === "playExiledThisTurn")) effect = { ...effect, ifNotCast: effect.ifNotCast.map((e) => (e.type === "playExiledThisTurn" ? { ...e, cartes: [...pool] } : e)) };
  const convient = filtreCartes(c, effect.filter);
  const terrains = !!effect.play && peutJouerTerrain(g, caster.id);
  const ok = (id: CardInstanceId) => {
    const x = g.cards[id];
    if (!x || (x.faceDown && !["exiledWith", "thisWay", "exil"].includes(effect.from))) return false;
    const line = typeOf(x);
    if (/\bLand\b/.test(line) && !/\/\//.test(line)) return terrains && convient(id);
    return convient(id);
  };
  // Anrakyr : on ne peut pas payer plus de points de vie qu'on n'en a (119.4).
  const valeur = (id: CardInstanceId) => g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0;
  const candidates = pool.filter((id) => ok(id) && (!effect.vie || valeur(id) <= caster.life));
  const permission = (id: CardInstanceId) => {
    const x = editCard(g, id);
    x.castPermission = {
      free: !effect.pay && !effect.vie,
      ...(effect.vie ? { lifeForMv: true } : {}),
      turn: g.turn.number,
      step: g.turn.step,
      ignoreTiming: true,
      reason: sourceName,
      caster: caster.id,
      ...(x.zone === "hand" ? { fromHand: true } : {}),
      ...(x.zone === "library" ? { fromLibrary: true } : {}),
      ...(effect.exileInstead && (!effect.exilSiSort || /\b(?:Instant|Sorcery)\b/.test(typeOf(x))) ? { exileInstead: true } : {}),
      ...(effect.anyType ? { anyType: true } : {}),
    };
  };
  const gratuit = effect.pay ? "" : effect.vie ? " en payant sa valeur de mana en points de vie" : " sans payer son coût de mana";
  const onDecline = {
    ...(effect.ifCast ? { onCast: { sourceId: ability?.sourceId ?? source.instanceId, effects: effect.ifCast } } : {}),
    ...declineOf(c, effect),
  };
  /** « Play that card » : un terrain se joue pendant la résolution, avec le jeu de terrain du tour (305.2, 305.3). */
  const jouerTerrain = (id: CardInstanceId) => {
    jouerTerrainAinsi(c, id);
    if (effect.ifCast) applySpellEffects(g, source, effect.ifCast, targets, legal);
  };
  const estTerrain = (id: CardInstanceId) => /\bLand\b/.test(typeOf(g.cards[id]!)) && !/\/\//.test(typeOf(g.cards[id]!));

  if (effect.any) {
    // « any number of spells » : chacun est proposé, un à la fois (608.2g) ; les autres cartes vont avec `rest`.
    const total = effect.totalMv !== undefined ? amountOf(effect.totalMv) : undefined;
    if (total !== undefined) for (let i = candidates.length - 1; i >= 0; i--) if ((g.cardData[g.cards[candidates[i]!]!.cardId]?.manaValue ?? 0) > total) candidates.splice(i, 1);
    const extra = { ...(total !== undefined ? { totalMv: total } : {}), ...(effect.max !== undefined ? { left: effect.max } : {}) };
    const others = pool.filter((id) => !candidates.includes(id));
    const moved = moveRest(c, effect, others);
    for (const id of candidates) permission(id);
    if (candidates.length > 0) {
      g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: candidates[0]!, playerId: caster.id, declined: declinedOf(effect), ...(moved.length > 0 ? { randomBottom: moved } : {}), ...(candidates.length > 1 ? { queue: candidates.slice(1) } : {}), ...extra, ...onDecline };
      log(g, null, `${caster.name} peut lancer ${plural(candidates.length, "sort")} sans payer leur coût de mana (${sourceName}).`);
    } else {
      log(g, null, `${caster.name} n'a aucun sort à lancer (${sourceName}).`);
      if (effect.ifNotCast) applySpellEffects(g, source, effect.ifNotCast, targets, legal);
    }
    return;
  }

  // River Song's Diary : « choose one of them at random. You may cast it without paying its mana cost » : la carte est tirée au hasard
  // parmi toutes (706.2 : choix aléatoire), puis proposée seulement si c'est un sort qui convient ; le lanceur peut y renoncer.
  if (effect.random) {
    if (pool.length === 0) return;
    const drawn = [...pool];
    g.rngState = shuffleInPlace(drawn, g.rngState);
    const chosen = drawn[0]!;
    log(g, null, `${sourceName} : ${cardName(g, g.cards[chosen]!)} est choisi(e) au hasard.`);
    if (!candidates.includes(chosen)) return;
    permission(chosen);
    g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: chosen, playerId: caster.id, declined: declinedOf(effect), ...onDecline };
    log(g, null, `${caster.name} peut lancer ${cardName(g, g.cards[chosen]!)} sans payer son coût de mana (${sourceName}).`);
    return;
  }

  // Un seul terrain à jouer : le joueur décide (« you may play »).
  if (candidates.length === 1 && estTerrain(candidates[0]!)) {
    const nom = cardName(g, g.cards[candidates[0]!]!);
    if (askReplacementChoice(caster.id, `${sourceName} : jouer ${nom} ?`, [{ id: "yes", label: `Jouer ${nom}` }, { id: "no", label: "Ne pas le jouer" }], "yes", effect.from === "libraryTop" && !effect.reveal) !== "yes") candidates.pop();
  }
  // Un seul sort : le lanceur le choisit parmi les candidats (choix privé si les cartes sont cachées : sa main, le dessus regardé).
  let pick: CardInstanceId | undefined;
  if (candidates.length === 1) pick = candidates[0];
  else if (candidates.length > 1) {
    const best = [...candidates].sort((a, b) => (g.cardData[g.cards[b]!.cardId]?.manaValue ?? 0) - (g.cardData[g.cards[a]!.cardId]?.manaValue ?? 0))[0]!;
    // Anrakyr : ne pas conseiller un sort qui laisserait à 5 PV ou moins.
    const conseille = effect.vie ? [...candidates].sort((a, b) => valeur(b) - valeur(a)).find((id) => valeur(id) <= caster.life - 6) ?? "none" : best;
    const secret = effect.from === "hand" || effect.from === "handOrGraveyard" || effect.from === "eventHand" || (effect.from === "libraryTop" && !effect.reveal);
    const answer = askReplacementChoice(
      caster.id,
      `${sourceName} : quel${effect.play ? "le carte jouer" : " sort lancer"}${gratuit} ?`,
      [...candidates.map((id) => ({ id, cardId: id, label: cardName(g, g.cards[id]!) })), { id: "none", label: "Aucun" }],
      conseille,
      secret,
    );
    pick = answer === "none" ? undefined : answer;
  }
  const moved = [...moveRest(c, effect, pool.filter((id) => id !== pick)), ...(effect.rest === "bottom" && effect.from === "thisWay" ? (state.revealedToBottom ?? []) : [])];
  if (!pick) {
    log(g, null, `${caster.name} ne lance aucun sort ainsi (${sourceName}).`);
    if (effect.ifNotCast) applySpellEffects(g, source, effect.ifNotCast, targets, legal);
    return;
  }
  if (estTerrain(pick)) {
    jouerTerrain(pick);
    return;
  }
  permission(pick);
  g.pendingCast = { stackBefore: resolvingStack(g, source), cardId: pick, playerId: caster.id, declined: declinedOf(effect), ...(moved.length > 0 ? { randomBottom: moved } : {}), ...onDecline };
  log(g, null, `${caster.name} peut lancer ${cardName(g, g.cards[pick]!)}${gratuit} (${sourceName}).`);
}

/** Le joueur ciblé dont on prend les cartes (`de`), si la cible est légale. */
function joueurDe(c: EffectContext, de: number | undefined) {
  return de !== undefined && c.legal[de] ? c.player(de) : undefined;
}

/** Ce que devient la carte proposée si le lanceur y renonce : « the rest » la suit, sinon elle reste où elle est. */
function declinedOf(effect: CastFree): "stay" | "bottom" | "hand" | "graveyard" | "exile" {
  return effect.sortsEnMain ? "hand" : (effect.rest ?? "stay");
}

/** « Put the rest on the bottom of your library in a random order » / « into your hand » : les cartes non proposées ; rend celles mises dessous. */
function moveRest(c: EffectContext, effect: CastFree, ids: CardInstanceId[]): CardInstanceId[] {
  const { g } = c;
  if (!effect.rest) return [];
  let rest = ids.filter((id) => g.cards[id] && (g.cards[id]!.zone === "exile" || g.cards[id]!.zone === "library"));
  if (effect.sortsEnMain) {
    const sorts = rest.filter((id) => /\b(?:Instant|Sorcery)\b/.test(cardTypeLine(g, g.cards[id]!)));
    for (const id of sorts) moveCardTo(g, id, "hand", "top");
    rest = rest.filter((id) => !sorts.includes(id));
  }
  if (effect.rest === "bottom") {
    g.rngState = shuffleInPlace(rest, g.rngState);
    for (const id of rest) moveCardTo(g, id, "library", "bottom");
    return rest;
  }
  for (const id of rest) moveCardTo(g, id, effect.rest, "top");
  return [];
}

/** Les cartes exilées par l'effet précédent (« exiled this way ») et encore en exil. */
export function exileesAinsi(c: EffectContext): CardInstanceId[] {
  const { g, state } = c;
  return (state.revealHits?.length ? state.revealHits : state.exiledThisWay).filter((id) => g.cards[id]?.zone === "exile");
}

/** Le joueur peut-il jouer un terrain pendant cette résolution (305.2, 305.3 : pendant son tour, s'il lui reste un jeu de terrain) ? */
function peutJouerTerrain(g: GameState, playerId: PlayerId): boolean {
  return isActivePlayer(g, playerId) && g.players[playerId]!.landsPlayed < landPlaysAllowed(g, playerId) && !cantPlayLands(g, playerId);
}

function jouerTerrainAinsi(c: EffectContext, id: CardInstanceId): void {
  const { g, caster, sourceName } = c;
  const played = terrainJoue(id, () => moveCardTo(g, id, "battlefield", "top", { controllerId: caster.id }));
  caster.landsPlayed += 1;
  log(g, caster.id, `${caster.name} joue ${cardName(g, played)} (${sourceName}).`);
  emit(g, { type: "landPlayed", playerId: caster.id, cardId: played.instanceId });
}

function declineOf(c: EffectContext, effect: CastFree) {
  const { ability, source } = c;
  return effect.ifNotCast ? { onDecline: { sourceId: ability?.sourceId ?? source.instanceId, effects: effect.ifNotCast } } : {};
}

/** Filtre d'une carte à lancer ou à jouer (types, sous-type, couleurs, borne de valeur de mana, parité, type partagé) ; les bornes sont lues une fois (608.2h). */
export function filtreCartes(c: EffectContext, f: FiltreLancerGratuit): (id: CardInstanceId) => boolean {
  const { g, ability, amountOf } = c;
  const typeOf = (x: CardInstance) => g.cardData[x.cardId]?.faces?.[0]?.typeLine ?? g.cardData[x.cardId]?.typeLine ?? "";
  const bound = f.mv ? amountOf(f.mv.amount) : 0;
  const eventCard = ability?.eventCardId ? g.cards[ability.eventCardId] : undefined;
  const otherLine = f.sharesTypeWith === "event" ? (eventCard ? typeOf(eventCard) : "") : f.sharesTypeWith !== undefined ? (c.typeLinesAtStart[f.sharesTypeWith] ?? "") : "";
  const sharedTypes = CARD_TYPES.filter((t) => new RegExp(`\\b${t}\\b`, "i").test(otherLine));
  // Le nom du sort au lancement : la capacité le garde s'il a quitté la pile entre-temps (608.2h).
  const nom = f.memeNom ? ability?.sourceName : undefined;
  return (id) => {
    const x = g.cards[id];
    const d = x ? g.cardData[x.cardId] : undefined;
    if (!x || !d) return false;
    if (nom !== undefined && ![d.name, ...(d.faces ?? []).map((face) => face.name)].includes(nom)) return false;
    const line = typeOf(x);
    if (f.types && !typeLineMatches(line, f.types)) return false;
    if (f.notTypes && typeLineMatches(line, f.notTypes)) return false;
    if (f.parmi && !f.parmi.some((mots) => mots.every((t) => new RegExp(`\\b${t}\\b`, "i").test(line)))) return false;
    if (f.subtype && !new RegExp(`\\b${f.subtype}\\b`).test(line)) return false;
    const mv = d.manaValue ?? 0;
    if (f.mv && !(f.mv.cmp === "lt" ? mv < bound : f.mv.cmp === "eq" ? mv === bound : f.mv.cmp === "ge" ? mv >= bound : mv <= bound)) return false;
    if (f.mvParmi && !f.mvParmi.includes(mv)) return false;
    if (f.odd && mv % 2 === 0) return false;
    if (f.sharesTypeWith !== undefined && !sharedTypes.some((t) => new RegExp(`\\b${t}\\b`, "i").test(line))) return false;
    if (f.colors && !f.colors.some((color) => (d.colors as string[]).includes(color))) return false;
    return true;
  };
}

/** Les cartes en exil liées à une source (607.2a) ; une empreinte ne vaut que pour l'objet qui l'a faite (`moves`, 400.7). */
export function cartesLiees(g: GameState, holder: CardInstanceId, moves?: number): CardInstance[] {
  const m = moves ?? g.cards[holder]?.moves ?? 0;
  return Object.values(g.cards).filter((x) => x.zone === "exile" && x.exiledWith === holder && !x.isToken && (x.exiledWithMoves === undefined || x.exiledWithMoves === m));
}

/**
 * Brique « lancer une copie d'une carte » (707.12) : une copie de chaque carte est créée en exil, puis proposée pendant la résolution (608.2g).
 * Les règles d'un lancer normal s'appliquent (cibles, modes, coûts supplémentaires) ; une copie non lancée cesse d'exister (704.5e, `reducer.ts`).
 */
export function lancerCopies(c: EffectContext, effect: Extract<Effect, { type: "castCopies" }>, /** Les cartes copiées, quand l'effet les a déjà trouvées (Zethi, Spellweaver Helix). */ cartes?: CardInstanceId[]): void {
  const { g, source, ability, sourceName, amountOf } = c;
  const caster = effect.who === "event" ? c.eventPlayer : c.caster;
  if (!caster) return;
  const holder = ability?.sourceId ?? source.instanceId;
  const convient = filtreCartes(c, effect.filter ?? {});
  const estTerrain = (id: CardInstanceId) => /\bLand\b/.test(g.cardData[g.cards[id]!.cardId]?.faces?.[0]?.typeLine ?? g.cardData[g.cards[id]!.cardId]?.typeLine ?? "");
  let pool = cartes ?? (typeof effect.from === "object" ? [...(c.player(effect.from.mainDe)?.zones.hand ?? [])] : effect.from === "thisWay" ? exileesAinsi(c) : cartesLiees(g, holder, ability?.sourceMoves).map((x) => x.instanceId));
  // 305.9 : un terrain ne se lance pas, sa copie non plus.
  pool = pool.filter((id) => convient(id) && !estTerrain(id));
  if (effect.une && pool.length > 1) {
    const id = askReplacementChoice(caster.id, `${sourceName} : quelle carte copier ?`, pool.map((x) => ({ id: x, cardId: x, label: cardName(g, g.cards[x]!) })), pool[0]!);
    pool = pool.filter((x) => x === id);
  }
  const fois = effect.nombre === undefined ? 1 : Math.max(0, amountOf(effect.nombre));
  pool = pool.flatMap((id) => Array.from({ length: fois }, () => id));
  const total = effect.totalMv !== undefined ? amountOf(effect.totalMv) : undefined;
  const copies: CardInstanceId[] = [];
  for (const id of pool) {
    const card = g.cards[id]!;
    const data = g.cardData[card.cardId]!;
    if (total !== undefined && (data.manaValue ?? 0) > total) continue;
    const copy = newInstance(g, card.cardId, caster.id, "exile");
    copy.isToken = true;
    copy.spellCopy = true;
    copy.castPermission = { free: !effect.pay && !effect.altCost, ...(effect.altCost ? { altCost: effect.altCost } : {}), turn: g.turn.number, step: g.turn.step, ignoreTiming: true, reason: sourceName, caster: caster.id, copy: true };
    caster.zones.exile.push(copy.instanceId);
    addRevealed(g, copy, g.turnOrder);
    copies.push(copy.instanceId);
  }
  if (copies.length === 0) {
    log(g, null, `${sourceName} : aucune carte à copier.`);
    return;
  }
  g.pendingCast = {
    stackBefore: resolvingStack(g, source),
    cardId: copies[0]!,
    playerId: caster.id,
    declined: "stay",
    ...(copies.length > 1 ? { queue: copies.slice(1) } : {}),
    ...(total !== undefined ? { totalMv: total } : {}),
    ...(effect.max !== undefined ? { left: effect.max } : {}),
    ...(effect.must ? { must: true } : {}),
    ...(effect.ifCast ? { onCast: { sourceId: holder, effects: effect.ifCast } } : {}),
  };
  log(g, null, `${caster.name} ${effect.must ? "doit" : "peut"} lancer une copie de ${copies.map((id) => cardName(g, g.cards[id]!)).join(", ")}${effect.pay ? "" : effect.altCost ? ` pour ${effect.altCost}` : " sans payer son coût de mana"}${effect.must ? " si possible" : ""} (${sourceName}).`);
}
