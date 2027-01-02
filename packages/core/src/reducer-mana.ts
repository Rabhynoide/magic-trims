import { crochetMana } from "./crochet-mana.js";
import type { PermanentFilter } from "./effects-types.js";
import { activationRestriction, activationsRestreintes, flashAllowed, grantedTo, selfFlashCost } from "./statics.js";
import { CANT_ACTIVATE, DETAINED } from "./text.js";
import { objetInterdit } from "./interdits-objet.js";
import { secondDamageStepNext } from "./reducer-combat.js";
import { editCardOf, memoEtatGele } from "./etat-copie.js";
import { isActivePlayer, turnDriverId } from "./modes.js";
import { emptyPool, type CostSymbol, type ManaPool, formatMana, manaRestrictionLabel, isManaType, manaOptionsDetailed, type ManaOption, type ManaRestriction, grantedManaAbility, manaTapEffect, manaTapSourceFits, type ManaTapEffect, MANA_TYPES, MANA_ORIGINS, type ManaOrigin, type ManaNeed, type ManaType, payFromPool } from "./mana.js";
import { abilitiesAsThoughHaste, staticsOf, cardTypeLine, lostPrintedAbilities, colorsAmongPermanents, typeLineHasCreatureType, parseStaticCondition, staticConditionHolds } from "./statics.js";
import { withLayerScope, characteristicsBeforePT, memoInScope, textBoxOf, withReadOnlyLayers, ligneHorsChamp } from "./layers.js";
import { colorsOf, creatureStats, hasKeyword, isCreature } from "./combat.js";
import { STEP_LABELS, type TurnStep } from "./turn.js";
import { type AutoPass, type CardInstance, type CardInstanceId, type GameState, type PlayerId, type PendingAdvance, type PlayerState, type PriorityStops } from "./types.js";
import { lireRemplacementMana, type ManaRemplace } from "./mana-engage.js";
import { type CoutPaye, regleTient } from "./mana-regle.js";
import { ActionError } from "./reducer-types.js";
import { V } from "./reducer-variables.js";
import { cardName, log, names } from "./reducer-divers.js";
import { lifeLocked, payLife, tapCard } from "./reducer-permanents.js";
import { dealDamage, opponentsOf } from "./reducer-degats.js";
import { commanderColors } from "./reducer-sorts.js";
import { priorityUnits } from "./reducer-instances.js";
import { askReplacementChoice } from "./replacement.js";
import { apportMaximal } from "./mana-convertisseurs.js";

/** Mal d'invocation (302.6) : une créature arrivée ce tour ne peut pas s'engager ({T}) pour du mana, sauf célérité. */
export function manaTapSick(g: GameState, card: CardInstance): boolean {
  return !!card.summoningSick && isCreature(g, card) && !hasKeyword(g, card, "Haste") && !abilitiesAsThoughHaste(g, card.controllerId, card.instanceId);
}


/** Une source de mana neige : un permanent avec le supertype neige (205.4, 107.4h). */
function isSnowSource(g: GameState, card: CardInstance): boolean {
  return /\bSnow\b/.test(faceTypeLine(g, card, card.faceIndex));
}

/** Les sortes de sources d'un permanent d'après sa ligne de types (Trésor, artefact, créature, Désert, Caverne). */
export function manaOriginsOf(typeLine: string): ManaOrigin[] {
  return MANA_ORIGINS.filter((o) => new RegExp(`\\b${o[0]!.toUpperCase()}${o.slice(1)}\\b`).test(typeLine));
}

export function tapForMana(g: GameState, actor: PlayerState, card: CardInstance, choice: number): void {
  const mana = cardManaOptions(g, card)[choice];
  if (!mana) throw new ActionError("Choix de mana invalide.");
  if (/\bTreasure\b/.test(currentTypeLine(g, card))) V.treasureManaTapped++;
  if (manaTapSick(g, card)) throw new ActionError(`${cardName(g, card)} vient d'arriver : mal d'invocation.`);
  const owner = g.players[card.controllerId]!;
  // Capacité de mana avec effet supplémentaire (Ancient Tomb, terrains de douleur, terrains de l'Horizon) : appliqué à l'activation (605.3).
  const detail = cardManaDetailed(g, card)[choice];
  if (detail?.life) {
    if (lifeLocked(g, owner.id)) throw new ActionError("Tes points de vie ne peuvent pas changer : tu ne peux pas payer de points de vie.");
    if (detail.life > owner.life) throw new ActionError(`Tu n'as pas assez de points de vie pour engager ${cardName(g, card)}.`);
  }
  tapCard(g, card, [...new Set<string>(mana)].filter((m) => /^[WUBRG]$/.test(m)));
  // Mogg Hollows, Thalakos Lowlands : le terrain ne se dégage pas à la prochaine étape de dégagement de son contrôleur (502.3).
  card = editCardOf(g, card);
  if (detail?.noUntapNext) card.skipUntap = { player: owner.id, steps: (card.skipUntap?.player === owner.id ? card.skipUntap.steps : 0) + 1 };
  if (detail?.life) payLife(g, owner, detail.life);
  // Yuna, Grand Summoner : « When you next cast a creature spell this turn, … » : la capacité retardée est créée par l'activation (603.7).
  if (detail?.nextCast) {
    (g.delayedTriggers ??= []).push({ text: detail.nextCast.text, sourceId: card.instanceId, controllerId: owner.id, cardId: card.instanceId, step: "cast", playerId: owner.id, turn: g.turn.number, castTypes: detail.nextCast.types });
    log(g, null, `${owner.name} : à son prochain sort ${detail.nextCast.types.join(" ou ")} ce tour, ${detail.nextCast.text.replace(/^Whenever you cast an? \w+ spell, /, "").replace(/\.$/, "")} (${cardName(g, card)}).`);
  }
  // Le coût en points de vie (Mana Confluence, City of Brass…) est dit dans le journal : sinon la perte est invisible.
  const lifeNote = detail?.life ? ` en payant ${detail.life} PV (${owner.life} PV)` : "";
  if (detail?.damage) dealDamage(g, cardName(g, card), { kind: "player", id: owner.id }, detail.damage, { controllerId: owner.id, spell: false, combat: false, colors: g.cardData[card.cardId]?.colors ?? [], sourceId: card.instanceId });
  const pool = owner.manaPool;
  const only = cardManaRestrictions(g, card)[choice];
  const typeLine = faceTypeLine(g, card, card.faceIndex);
  const effects = manaTapEffectsFor(g, owner.id, card, typeLine).filter((e) => !e.produces || mana.includes(e.produces as ManaType));
  // Mana Reflection, Nyxbloom Ancient : le mana produit est multiplié (remplacement).
  const factor = effects.reduce((f, e) => (e.add.kind === "multiply" ? f * e.add.factor : f), 1);
  const produced = Array.from({ length: factor }, () => mana).flat();
  // Mirari's Wake, Mana Flare, Crypt Ghast : du mana en plus (capacités de mana déclenchées, sans restriction).
  const extra: ManaType[] = [];
  for (const e of effects) {
    if (e.add.kind === "mana") extra.push(e.add.mana);
    // Caged Sun : un mana de plus de la couleur choisie (déjà produite : `produces`).
    else if (e.add.kind === "choisie") extra.push(e.produces as ManaType);
    // Elvish Guidance : un mana par Elfe sur le champ de bataille.
    else if (e.add.kind === "parSousType") for (let i = permanentsDuType(g, e.add.sousType); i > 0; i--) extra.push(e.add.mana);
    // Dawn's Reflection : chaque mana, une couleur au choix du contrôleur du terrain.
    else if (e.add.kind === "combinaison") {
      for (let i = 1; i <= e.add.n; i++) extra.push(askReplacementChoice(owner.id, `${cardName(g, card)} : mana supplémentaire ${i} sur ${e.add.n}`, (["W", "U", "B", "R", "G"] as ManaType[]).map((c) => ({ id: c, label: formatMana([c]) })), mana.find((m) => m !== "C") ?? "G") as ManaType);
    }
    // Regal Behemoth : « one mana of any color » : la couleur est choisie par le joueur qui engage (605.3a).
    else if (e.add.kind === "anyColor") {
      const pick = askReplacementChoice(owner.id, `${cardName(g, card)} : un mana supplémentaire de la couleur de ton choix`, (["W", "U", "B", "R", "G"] as ManaType[]).map((c) => ({ id: c, label: formatMana([c]) })), mana.find((m) => m !== "C") ?? "G");
      extra.push(pick as ManaType);
    }
    // « one mana of any type that land produced » : au choix du joueur si plusieurs types ont été produits (le plus produit est recommandé).
    else if (e.add.kind === "sameType" && mana.length > 0) {
      const types = [...new Set(mana)].sort((a, b) => mana.filter((m) => m === b).length - mana.filter((m) => m === a).length);
      extra.push(types.length === 1 ? types[0]! : (askReplacementChoice(owner.id, `${cardName(g, card)} : quel mana supplémentaire, parmi les types produits ?`, types.map((t) => ({ id: t, label: formatMana([t]) })), types[0]!) as ManaType));
    }
  }
  // Overabundance, Barbflare Gremlin, Winter's Night : le reste de la capacité de mana déclenchée, sans la pile (605.4a).
  for (const e of effects) {
    if (e.resteEngage) {
      card = editCardOf(g, card);
      card.skipUntap = { player: owner.id, steps: (card.skipUntap?.player === owner.id ? card.skipUntap.steps : 0) + 1 };
    }
    const auteur = e.blessures?.par === "terrain" ? card : e.depuis;
    if (e.blessures && auteur) dealDamage(g, cardName(g, auteur), { kind: "player", id: owner.id }, e.blessures.n, { controllerId: auteur.controllerId, spell: false, combat: false, colors: g.cardData[auteur.cardId]?.colors ?? [], sourceId: auteur.instanceId });
  }
  if (only) {
    for (const m of produced) (owner.restrictedMana ??= []).push({ mana: m, ...only });
    for (const m of extra) pool[m] += 1;
    const plus = extra.length > 0 ? `, plus ${formatMana(extra)}` : "";
    log(g, actor.id, `${actor.name} engage ${cardName(g, card)} pour ${formatMana(produced)} (réservé : ${manaRestrictionLabel(only)})${plus}${lifeNote}.`);
    return;
  }
  // Bubbling Muck : du mana en plus pour un terrain de ce type.
  const bonus = (g.manaBonuses ?? []).filter((b) => b.turn === g.turn.number && new RegExp(`\\b${b.subtype}\\b`).test(typeLine)).map((b) => b.mana);
  const all = [...produced, ...bonus, ...extra];
  for (const m of all) pool[m] += 1;
  // Mana de source neige (107.4h) : noté par couleur dans la réserve, pour les {S} et « the amount of {S} spent ».
  if (isSnowSource(g, card)) {
    const snow = (owner.snowMana ??= emptyPool());
    for (const m of all) snow[m] += 1;
  }
  // Mana d'un Trésor, d'un artefact, d'une créature, d'un Désert, d'une Caverne : noté de même (601.2h, « mana from a Treasure was spent »).
  for (const origin of manaOriginsOf(currentTypeLine(g, card))) {
    const pools = (owner.originMana ??= {});
    const o = (pools[origin] ??= emptyPool());
    for (const m of all) o[m] += 1;
  }
  log(g, actor.id, `${actor.name} engage ${cardName(g, card)} pour ${formatMana(all)}${lifeNote}.`);
}


/**
 * Choisit un permanent dégagé à engager pour couvrir un manque de mana : de
 * préférence un terrain, et la source la moins polyvalente (pour garder les
 * terrains qui donnent plusieurs couleurs pour plus tard).
 */
export function findManaSource(
  g: GameState,
  actor: PlayerState,
  need: ManaNeed,
  exclude: CardInstanceId,
  spell?: CoutPaye,
  xCost = false,
  finish?: ManaFinish,
  /** Sources déjà prises par un paiement simulé (`planAvecConvertisseurs`). */
  prises?: ReadonlySet<CardInstanceId>,
): { card: CardInstance; choice: number } | null {
  // Lecture seule : une portée de couches pour toutes les sources de mana du joueur.
  return withLayerScope(g, () => findManaSourceIn(g, actor, need, exclude, spell, xCost, finish, prises));
}

/** Le reste du paiement en cours : la réserve utilisable et le coût, pour préférer une source qui le finit seule. */
interface ManaFinish {
  pool: ManaPool;
  cost: CostSymbol[];
  x: number;
  extraGeneric: number;
}


function findManaSourceIn(
  g: GameState,
  actor: PlayerState,
  need: ManaNeed,
  exclude: CardInstanceId,
  spell: CoutPaye | undefined,
  xCost: boolean,
  finish: ManaFinish | undefined,
  prises: ReadonlySet<CardInstanceId> | undefined,
): { card: CardInstance; choice: number } | null {
  let best: { card: CardInstance; choice: number; score: number } | null = null;
  // Une source qui finit seule le paiement, avec le moins de mana perdu (Vedalken Engineer pour un sort à {2}, plutôt
  // qu'un terrain puis l'Engineer, qui laisserait un mana inutile dans la réserve) ; à égalité, le même ordre que plus bas.
  let finishing: { card: CardInstance; choice: number; waste: number; score: number } | null = null;
  // Les capacités de mana qu'un effet interdit d'activer (605.1a : « activated abilities can't be activated ») ne paient rien.
  const verrous = activationsRestreintes(g);
  for (const id of actor.zones.battlefield) {
    const card = g.cards[id]!;
    if (card.tapped || id === exclude || prises?.has(id) || card.controllerId !== actor.id || manaTapSick(g, card)) continue;
    const muet = grantedTo(g, card).keywords;
    if (muet.includes(CANT_ACTIVATE) || muet.includes(DETAINED) || objetInterdit(muet, "activerEngager") || (verrous && activationRestriction(g, actor.id, card))) continue;
    const options = cardManaOptions(g, card);
    const restrictions = cardManaRestrictions(g, card);
    options.forEach((mana, choice) => {
      const only = restrictions[choice];
      if (only && !restrictionFits(only, spell, xCost)) return;
      if (need.kind === "snow" && !isSnowSource(g, card)) return;
      const fits = need.kind === "any" || need.kind === "snow" || mana.some((m: ManaType) => need.options.includes(m));
      if (!fits) return;
      const isLandCard = /\bLand\b/.test(faceTypeLine(g, card, card.faceIndex));
      // Pour le générique : l'incolore d'abord.
      const colorless = need.kind === "any" && mana.every((m) => m === "C");
      const score = options.length * 10 + (isLandCard ? 0 : 5) + (colorless ? 0 : 1);
      if (!best || score < best.score) best = { card, choice, score };
      if (finish) {
        const pool = { ...finish.pool };
        for (const m of mana) pool[m] += 1;
        const snow = { ...(actor.snowMana ?? emptyPool()) };
        if (isSnowSource(g, card)) for (const m of mana) snow[m] += 1;
        const paid = payFromPool(pool, finish.cost, finish.x, finish.extraGeneric, snow);
        if (paid.ok) {
          const waste = MANA_TYPES.reduce((n, m) => n + paid.pool[m], 0);
          if (!finishing || waste < finishing.waste || (waste === finishing.waste && score < finishing.score)) finishing = { card, choice, waste, score };
        }
      }
    });
  }
  return finishing ?? best;
}


/** Une possibilité de mana d'un permanent qu'on engage, telle que `tapForMana` la verse. */
export interface SourceDirecte {
  /** Rang dans `cardManaOptions`. */
  choice: number;
  mana: ManaType[];
  /** Mana en plus connu d'avance (Mirari's Wake, Crypt Ghast, Bubbling Muck), jamais réservé. */
  enPlus: ManaType[];
  /** Le mana produit est réservé (106.6) ; il convient à ce coût. */
  reserve: boolean;
  life?: number;
  /** Préférence du paiement automatique : un terrain d'abord. */
  rang: number;
}

/** Ce que ce permanent peut verser pour ce coût en s'engageant (mêmes conditions que `findManaSource`). Le mana en plus au choix n'est pas compté. */
export function manaDirect(g: GameState, actor: PlayerState, card: CardInstance, spell: CoutPaye | undefined, xCost: boolean): SourceDirecte[] {
  if (card.tapped || card.controllerId !== actor.id || manaTapSick(g, card)) return [];
  const options = cardManaDetailed(g, card);
  if (options.length === 0) return [];
  const muet = grantedTo(g, card).keywords;
  if (muet.includes(CANT_ACTIVATE) || muet.includes(DETAINED) || objetInterdit(muet, "activerEngager") || (activationsRestreintes(g) && activationRestriction(g, actor.id, card))) return [];
  const typeLine = faceTypeLine(g, card, card.faceIndex);
  const effets = manaTapEffectsFor(g, actor.id, card, typeLine);
  return options.flatMap((o, choice) => {
    if (o.only && !restrictionFits(o.only, spell, xCost)) return [];
    const actifs = effets.filter((e) => !e.produces || o.mana.includes(e.produces as ManaType));
    const facteur = actifs.reduce((f, e) => (e.add.kind === "multiply" ? f * e.add.factor : f), 1);
    const enPlus: ManaType[] = o.only ? [] : (g.manaBonuses ?? []).filter((b) => b.turn === g.turn.number && new RegExp(`\\b${b.subtype}\\b`).test(typeLine)).map((b) => b.mana);
    for (const e of actifs) {
      if (e.add.kind === "mana") enPlus.push(e.add.mana);
      else if (e.add.kind === "choisie") enPlus.push(e.produces as ManaType);
      else if (e.add.kind === "parSousType") enPlus.push(...Array<ManaType>(permanentsDuType(g, e.add.sousType)).fill(e.add.mana));
    }
    return [{ choice, mana: Array.from({ length: facteur }, () => o.mana).flat(), enPlus, reserve: !!o.only, ...(o.life ? { life: o.life } : {}), rang: /\bLand\b/.test(typeLine) ? 0 : 5 }];
  });
}


/**
 * Le paiement automatique de `payMana` échouera-t-il à coup sûr ? Majorant du mana disponible : la réserve, plus, pour
 * chaque source que `findManaSource` pourrait engager, le plus de mana qu'elle peut produire (multiplicateurs, mana en
 * plus, bonus compris). Il manque du mana si ce majorant est sous le minimum à payer (au total, ou pour une couleur
 * exigée). Ne sert qu'à refuser plus tôt un essai ; dans le doute, le paiement normal décide.
 */
export function manaSurelyShort(
  g: GameState,
  actor: PlayerState,
  pool: ManaPool,
  cost: CostSymbol[],
  x: number,
  extraGeneric: number,
  exclude: CardInstanceId,
  spell: CoutPaye | undefined,
  xCost: boolean,
): boolean {
  // Minimum à payer en mana (`payFromPool`) : chaque symbole coloré ou hybride, et le générique s'il reste positif.
  // Un symbole phyrexian peut se payer en points de vie, un {2/W} vaut au moins un mana (compté dans le générique s'il est positif).
  const need: Record<ManaType, number> = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
  let total = 0;
  let generic = x * Math.max(1, cost.filter((s) => s.kind === "x").length) + extraGeneric;
  for (const s of cost) {
    if (s.kind === "color") {
      need[s.mana] += 1;
      total += 1;
    } else if (s.kind === "hybrid") total += 1;
    else if (s.kind === "generic") generic += s.amount;
    else if (s.kind === "snow") generic += 1;
  }
  total += Math.max(0, generic);
  const avail: Record<ManaType, number> = { ...pool };
  let all = MANA_TYPES.reduce((n, m) => n + pool[m], 0);
  for (const id of actor.zones.battlefield) {
    const card = g.cards[id]!;
    if (card.tapped || id === exclude || card.controllerId !== actor.id || manaTapSick(g, card)) continue;
    const options = cardManaOptions(g, card);
    const restrictions = cardManaRestrictions(g, card);
    let most = 0;
    const colors = new Set<ManaType>();
    options.forEach((mana, choice) => {
      const only = restrictions[choice];
      if (only && !restrictionFits(only, spell, xCost)) return;
      most = Math.max(most, mana.length);
      for (const m of mana) colors.add(m);
    });
    // Signets, terrains filtres (#1143) : le gain net de la capacité payante, dans ses couleurs.
    const payant = apportMaximal(g, card);
    for (const c of payant.couleurs) colors.add(c);
    if (colors.size === 0) continue;
    const typeLine = faceTypeLine(g, card, card.faceIndex);
    // Comme `tapForMana` : le mana produit multiplié (Mana Reflection), puis le mana en plus (Mana Flare, Crypt Ghast).
    let factor = 1;
    let extra = 0;
    for (const e of manaTapEffectsFor(g, actor.id, card, typeLine)) {
      if (e.produces && !colors.has(e.produces as ManaType)) continue;
      if (e.add.kind === "multiply") factor *= e.add.factor;
      else {
        extra += e.add.kind === "combinaison" ? e.add.n : e.add.kind === "parSousType" ? permanentsDuType(g, e.add.sousType) : 1;
        if (e.add.kind === "mana" || e.add.kind === "parSousType") colors.add(e.add.mana);
        else if (e.add.kind === "anyColor" || e.add.kind === "combinaison") for (const c of ["W", "U", "B", "R", "G"] as ManaType[]) colors.add(c);
      }
    }
    let amount = Math.max(most * factor, payant.net) + extra;
    const parCouleur = Math.max(most * factor, payant.brut) + extra - amount;
    for (const b of g.manaBonuses ?? []) {
      if (b.turn !== g.turn.number || !new RegExp(`\\b${b.subtype}\\b`).test(typeLine)) continue;
      amount += 1;
      colors.add(b.mana);
    }
    all += amount;
    for (const m of colors) avail[m] += amount + parCouleur;
  }
  // Draugr Necromancer : le mana de source neige paie n'importe quelle couleur : seul le total compte ici.
  return all < total || (!spell?.snowAnyColor && MANA_TYPES.some((m) => avail[m] < need[m]));
}


/** Vitesse de rituel : son propre tour, phase principale, pile vide. */
/** Le joueur pourrait-il lancer un sort à vitesse de rituel maintenant ? */
export function sorceryTimingNow(g: GameState, actor: PlayerState): boolean {
  try {
    assertSorceryTiming(g, actor, "lancer ce sort");
    return true;
  } catch {
    return false;
  }
}


/**
 * Tegwyll's Scouring : les créatures à engager pour lancer ce sort maintenant comme s'il avait le flash, ou `null` s'il n'y en a pas à
 * engager (vitesse de rituel, autre source de flash, ou sort sans cette clause).
 */
export function flashTapNeeded(g: GameState, playerId: PlayerId, card: CardInstance, faceIndex: number): { filter: PermanentFilter; count: number } | null {
  const engager = selfFlashCost(g, playerId, card, faceIndex, 0)?.engager;
  const data = g.cardData[card.cardId];
  if (!engager || !data || sorceryTimingNow(g, g.players[playerId]!)) return null;
  if (flashAllowed(g, playerId, { typeLine: data.faces?.[faceIndex]?.typeLine ?? data.typeLine, colors: data.colors, oracleText: data.faces?.[faceIndex]?.oracleText ?? data.oracleText })) return null;
  return engager;
}


export function assertSorceryTiming(g: GameState, actor: PlayerState, what: string): void {
  if (!isActivePlayer(g, actor.id)) throw new ActionError(`Tu ne peux ${what} que pendant ton tour.`);
  assertNoResponseWindow(g);
  if (g.turn.step !== "main1" && g.turn.step !== "main2") {
    // Entretien ou pioche de son propre tour : le joueur a souvent juste oublié de passer à la phase principale.
    const early = g.turn.step === "untap" || g.turn.step === "upkeep" || g.turn.step === "draw";
    throw new ActionError(`Tu ne peux ${what} que pendant une phase principale${early ? " : passe d'abord à la phase principale (étape suivante)" : ""}.`);
  }
  if (g.stack.length > 0) throw new ActionError(`Tu ne peux ${what} que quand la pile est vide.`);
}


export function faceTypeLine(g: GameState, card: CardInstance, faceIndex: number): string {
  const data = g.cardData[card.cardId];
  if (!data) return "";
  if (faceIndex === 0 && card.zone !== "battlefield" && !card.faceDown) return ligneHorsChamp(g, card);
  return data.faces?.[faceIndex]?.typeLine ?? data.typeLine;
}


/** Mana que la carte (sur sa face visible) peut produire en s'engageant. */
/** Les restrictions des choix de mana de la carte (le type choisi remplacé par celui de la carte). */
export function cardManaRestrictions(g: GameState, card: CardInstance): (ManaRestriction | undefined)[] {
  return cardManaDetailed(g, card).map((o) => o.only);
}


/**
 * Les choix de mana d'un permanent : ceux de son texte, la capacité « For each
 * color among permanents you control » (Faeburrow Elder, Bloom Tender), et le
 * mana en plus des auras (Utopia Sprawl, Fertile Ground : un choix par couleur).
 */
function cardManaDetailed(g: GameState, card: CardInstance, textOverride?: string): ManaOption[] {
  // Sur un état gelé (essais de coups des bots), le résultat ne change plus : un calcul par carte et par état.
  // Dans une portée des couches (recherche d'une source de mana), la partie ne change pas non plus : un calcul par carte,
  // sinon chaque symbole à payer relit tous les permanents (des centaines de Trésors : #670).
  if (textOverride !== undefined) return cardManaDetailedCalc(g, card, textOverride);
  return memoEtatGele(g, card, () => (g.cards[card.instanceId] === card ? memoInScope(g, `mana:${card.instanceId}`, () => cardManaDetailedCalc(g, card)) : cardManaDetailedCalc(g, card)));
}

/** Une lecture : les caractéristiques des terrains parcourus (Exotic Orchard, Reflecting Pool) ne se calculent qu'une fois (#848). */
function cardManaDetailedCalc(g: GameState, card: CardInstance, textOverride?: string): ManaOption[] {
  return withReadOnlyLayers(g, () => cardManaDetailedIn(g, card, textOverride));
}

function cardManaDetailedIn(g: GameState, card: CardInstance, textOverride?: string): ManaOption[] {
  const data = g.cardData[card.cardId];
  if (!data) return [];
  const face = data.faces?.[card.faceIndex];
  // Les couches (613) : un terrain qui devient un type de terrain de base en prend la capacité de mana (305.6) et perd les siennes (305.7).
  const oracleText = textOverride ?? (lostPrintedAbilities(g, card) ? "" : (textBoxOf(g, card)?.join("\n") ?? face?.oracleText ?? data.oracleText));
  const typeLine = cardTypeLine(g, card);
  let options: ManaOption[] = manaOptionsDetailed(typeLine, oracleText, commanderColors(g, card.controllerId)).filter((o) => {
    // 602.5b : « Activate only if <condition> » (Tainted Isle) se juge à l'activation ; condition fausse (ou non lue) : ce mana n'est pas proposé.
    if (!o.activateIf) return true;
    const cond = parseStaticCondition(o.activateIf);
    return !!cond && staticConditionHolds(g, cond, card);
  }).map((o) => ({
    // 605.3b / 608.2e : « If you control a creature with power N or greater, add … instead » se juge à l'activation (Raucous Audience).
    mana: o.insteadIfPower && g.players[card.controllerId]!.zones.battlefield.some((id) => {
      const c = g.cards[id]!;
      return /\bCreature\b/.test(cardTypeLine(g, c)) && creatureStats(g, c).power >= o.insteadIfPower!.minPower;
    }) ? o.insteadIfPower.mana : o.insteadIfExiled && card.imprinted && g.cards[card.imprinted]?.zone === "exile" ? o.insteadIfExiled : o.mana,
    ...(o.damage ? { damage: o.damage } : {}),
    ...(o.life ? { life: o.life } : {}),
    ...(o.noUntapNext ? { noUntapNext: true } : {}),
    ...(o.nextCast ? { nextCast: o.nextCast } : {}),
    ...(o.only ? { only: { subtype: o.only.subtype === "chosen" ? (card.chosenType ?? "") : o.only.subtype, abilities: o.only.abilities, ...(o.only.anyAbility ? { anyAbility: true } : {}), ...(o.only.xCost ? { xCost: true } : {}), ...(o.only.minMv !== undefined ? { minMv: o.only.minMv } : {}), ...(o.only.regle ? { regle: o.only.regle } : {}) } } : {}),
  }));
  // Chrome Mox : une couleur de la carte exilée avec l'empreinte (rien si elle est incolore ou n'existe plus).
  if (/^\{T\}: Add one mana of any of the exiled card's colors\.?$/m.test(oracleText)) {
    const imprinted = card.imprinted ? g.cards[card.imprinted] : undefined;
    const colors = imprinted ? (g.cardData[imprinted.cardId]?.colors ?? []).filter((c): c is ManaType => ["W", "U", "B", "R", "G"].includes(c)) : [];
    for (const c of colors) options.push({ mana: [c] });
  }
  // Coldsteel Heart, Mirage Mesa, Thriving Bluff : « Add one mana of the chosen color » / « Add {R} or one mana of the chosen color » : la couleur choisie en arrivant.
  const chosen = card.chosenType;
  if (/^\{T\}: Add (?:\{[WUBRGC]\} or )?one mana of the chosen color\.?$/m.test(oracleText) && chosen && isManaType(chosen) && !options.some((o) => o.mana.length === 1 && o.mana[0] === chosen && !o.only)) {
    options.push({ mana: [chosen] });
  }
  // Reflecting Pool : « one mana of any type that a land you control could produce » (106.7 : ce que ces terrains pourraient produire maintenant).
  // Gond Gate : « that a Gate you control could produce », les seules Portes du joueur.
  // Incubation Druid (605.3b, 106.7) : « If this creature has a +1/+1 counter on it, add three mana of that type instead » : jugé à l'activation.
  const could = /^\{T\}(?:, Pay (\d+) life)?: Add one mana of any (type|color) that a (land|Gate) (you control|an opponent controls) could produce\.?(?: If (?:this creature|~) has an? (\S+) counter on it, add (two|three) mana of that (?:type|color) instead\.)?$/im.exec(oracleText);
  if (could) {
    const times = could[5] && (card.counters[could[5].toLowerCase()] ?? 0) > 0 ? (could[6]!.toLowerCase() === "two" ? 2 : 3) : 1;
    // Horizon of Progress : « {T}, Pay 1 life: Add … » (le coût en points de vie accompagne le mana, comme pour les terrains de l'Horizon).
    const life = could[1] ? Number(could[1]) : 0;
    for (const m of landsCouldProduce(g, card.controllerId, /opponent/i.test(could[4]!), /gate/i.test(could[3]!) ? "Gate" : undefined)) {
      if (could[2]!.toLowerCase() === "type" || m !== "C") options.push({ mana: Array<ManaType>(times).fill(m), ...(life > 0 ? { life } : {}) });
    }
  }
  // Plaza of Heroes, Mox Amber : les couleurs des permanents légendaires (ou créatures et planeswalkers légendaires) du joueur ;
  // The Grey Havens : celles des cartes de créature légendaires de son cimetière. Aucun mana s'il n'y en a pas.
  const among = /^\{T\}: Add one mana of any color among legendary (permanents|creatures and planeswalkers) you control\.?$/im.exec(oracleText);
  const amongGraveyard = /^\{T\}: Add one mana of any color among legendary creature cards in your graveyard\.?$/im.test(oracleText);
  if (among || amongGraveyard) {
    const found = new Set<string>();
    const player = g.players[card.controllerId]!;
    if (among) {
      for (const id of player.zones.battlefield) {
        const c = g.cards[id]!;
        const type = cardTypeLine(g, c);
        if (!/\bLegendary\b/.test(type) || (among[1]!.toLowerCase() !== "permanents" && !/\b(?:Creature|Planeswalker)\b/.test(type))) continue;
        for (const color of colorsOf(g, c)) found.add(color);
      }
    }
    if (amongGraveyard) {
      for (const id of player.zones.graveyard) {
        const data = g.cardData[g.cards[id]!.cardId];
        if (/\bLegendary\b/.test(data?.typeLine ?? "") && /\bCreature\b/.test(data?.typeLine ?? "")) for (const color of data?.colors ?? []) found.add(color);
      }
    }
    for (const m of ["W", "U", "B", "R", "G"] as const) if (found.has(m)) options.push({ mana: [m] });
  }
  if (/^(?:\w+ — )?\{T\}: For each color among permanents you control, add one mana of that color\.?$/m.test(oracleText)) {
    const colors = colorsAmongPermanents(g, card.controllerId);
    if (colors.length > 0) options.push({ mana: colors as ManaType[] });
  }
  // Capacités de mana données par d'autres permanents (Chromatic Lantern, Abundant Growth).
  for (const ability of grantedManaAbilities(g, card, typeLine)) {
    for (const o of manaOptionsDetailed("", ability, commanderColors(g, card.controllerId))) {
      const only = o.only ? { only: { subtype: o.only.subtype === "chosen" ? (card.chosenType ?? "") : o.only.subtype, abilities: o.only.abilities, ...(o.only.anyAbility ? { anyAbility: true } : {}), ...(o.only.xCost ? { xCost: true } : {}), ...(o.only.minMv !== undefined ? { minMv: o.only.minMv } : {}), ...(o.only.regle ? { regle: o.only.regle } : {}) } } : {};
      if (!options.some((x) => x.mana.join() === o.mana.join() && !x.only && !o.only && (x.damage ?? 0) === (o.damage ?? 0) && (x.life ?? 0) === (o.life ?? 0))) {
        options.push({ mana: o.mana, ...only, ...(o.damage ? { damage: o.damage } : {}), ...(o.life ? { life: o.life } : {}) });
      }
    }
  }
  if (options.length === 0) return options;
  options = remplacerMana(g, card, typeLine, options);
  // Le bonus va au contrôleur du terrain enchanté (« its controller »), même si l'aura est à un autre joueur.
  for (const aura of Object.values(g.cards)) {
    if (aura.zone !== "battlefield" || aura.attachedTo !== card.instanceId) continue;
    for (const st of staticsOf(g, aura)) {
      if (st.kind !== "auraManaBonus") continue;
      if (st.color === "chosen") {
        const c = aura.chosenType;
        if (c && isManaType(c)) options = options.map((o) => ({ ...o, mana: [...o.mana, c] }));
      } else if (st.color === "any") {
        options = options.flatMap((o) => (["W", "U", "B", "R", "G"] as ManaType[]).map((c) => ({ ...o, mana: [...o.mana, c] })));
      } else {
        const fixed = st.color;
        options = options.map((o) => ({ ...o, mana: [...o.mana, ...Array<ManaType>(st.count ?? 1).fill(fixed)] }));
      }
    }
  }
  return options;
}



/** Les « donne une capacité de mana » écrites sur les permanents, dans l'ordre des joueurs (un seul parcours par état gelé ou par portée des couches). */
function manaGrantsOnBattlefield(g: GameState): { other: CardInstance; grant: NonNullable<ReturnType<typeof grantedManaAbility>> }[] {
  return memoEtatGele(g, "dons-de-mana", () => memoInScope(g, "dons-de-mana", () => {
    const out: { other: CardInstance; grant: NonNullable<ReturnType<typeof grantedManaAbility>> }[] = [];
    for (const pid of g.turnOrder) {
      for (const id of g.players[pid]?.zones.battlefield ?? []) {
        const other = g.cards[id]!;
        if (other.faceDown) continue;
        const data = g.cardData[other.cardId];
        const text = data?.faces?.[other.faceIndex]?.oracleText ?? data?.oracleText ?? "";
        if (!text.includes(" ha")) continue;
        for (const line of text.split("\n")) {
          const grant = grantedManaAbility(line);
          if (grant) out.push({ other, grant });
        }
      }
    }
    return out;
  }));
}

/** Les capacités de mana que d'autres permanents donnent à celui-ci (« Lands you control have "…" », « Enchanted land has "…" »). */
function grantedManaAbilities(g: GameState, card: CardInstance, typeLine: string): string[] {
  // Capacités de mana gagnées par les couches (Imprisoned in the Moon : « {T}: Add {C} »).
  const abilities: string[] = card.zone === "battlefield" && !card.faceDown ? characteristicsBeforePT(g, card).abilities.filter((t) => /^\{T\}: Add /.test(t)).map((t) => t.replace(/\.?$/, ".")) : [];
  for (const { other, grant } of manaGrantsOnBattlefield(g)) {
    const fits =
      grant.to === "enchanted"
        ? other.attachedTo === card.instanceId
        : other.controllerId === card.controllerId && (grant.to === "permanent" || new RegExp(`\\b${grant.to}\\b`).test(typeLine));
    if (fits) abilities.push(grant.ability);
  }
  return abilities;
}


/** Combien de permanents de ce type de créature ou sous-type sont sur le champ de bataille. */
function permanentsDuType(g: GameState, sousType: string): number {
  return g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield).filter((id) => typeLineHasCreatureType(cardTypeLine(g, g.cards[id]!), textBoxOf(g, g.cards[id]!)?.join("\n") ?? "", sousType)).length;
}

/** Les effets « quand vous engagez un terrain pour du mana » qui s'appliquent à ce permanent engagé par ce joueur ; `depuis` : la carte qui porte l'effet. */
function manaTapEffectsFor(g: GameState, tapper: PlayerId, card: CardInstance, typeLine: string): (ManaTapEffect & { depuis?: CardInstance })[] {
  const effects: (ManaTapEffect & { depuis?: CardInstance })[] = [];
  for (const pid of g.turnOrder) {
    for (const id of g.players[pid]?.zones.battlefield ?? []) {
      const other = g.cards[id]!;
      if (other.faceDown) continue;
      const data = g.cardData[other.cardId];
      const text = data?.faces?.[other.faceIndex]?.oracleText ?? data?.oracleText ?? "";
      if (!/for (?:mana|\{[WUBRGC]\})|causes you to add/.test(text)) continue;
      for (const line of text.split("\n")) {
        const effect = manaTapEffect(line);
        if (!effect || !manaTapSourceFits(effect, typeLine) || (effect.tokenOnly && !card.isToken)) continue;
        if (effect.who === "you" && other.controllerId !== tapper) continue;
        if (effect.monarch && g.monarch !== other.controllerId) continue;
        if (effect.attache && other.attachedTo !== card.instanceId) continue;
        if (effect.siEngagee && !other.tapped) continue;
        if (effect.nomExile && !memeNomQueLExilee(g, other, card)) continue;
        if (effect.produces === "choisie") {
          if (!other.chosenType || !isManaType(other.chosenType)) continue;
          effects.push({ ...effect, produces: other.chosenType, depuis: other });
        } else effects.push({ ...effect, depuis: other });
      }
    }
  }
  // A Display of My Dark Power (« until your next turn »), Molten Tide (« until end of turn », `tour`) : effets d'une capacité résolue (611.2b).
  for (const { controllerId, effect, tour } of g.manaTapEffects ?? []) {
    if (!effect || (tour !== undefined && tour !== g.turn.number)) continue;
    if (manaTapSourceFits(effect, typeLine) && !(effect.tokenOnly && !card.isToken) && !(effect.who === "you" && controllerId !== tapper)) effects.push(effect);
  }
  return effects;
}

/** Extraplanar Lens : le terrain engagé a le nom de la carte exilée avec l'empreinte (607.2a). */
function memeNomQueLExilee(g: GameState, source: CardInstance, card: CardInstance): boolean {
  const exilee = source.imprinted ? g.cards[source.imprinted] : undefined;
  return !!exilee && exilee.zone === "exile" && !!g.cardData[exilee.cardId]?.name && g.cardData[exilee.cardId]!.name === g.cardData[card.cardId]?.name;
}

/** Les remplacements de mana en vigueur (Contamination, Naked Singularity, Deep Water…), avec la couleur choisie déjà posée. */
function remplacementsDeMana(g: GameState): { controllerId: PlayerId; effet: ManaRemplace }[] {
  return memoEtatGele(g, "remplacements-de-mana", () => memoInScope(g, "remplacements-de-mana", () => {
    const out: { controllerId: PlayerId; effet: ManaRemplace }[] = [];
    for (const pid of g.turnOrder) {
      for (const id of g.players[pid]?.zones.battlefield ?? []) {
        const other = g.cards[id]!;
        if (other.faceDown) continue;
        const data = g.cardData[other.cardId];
        const text = data?.faces?.[other.faceIndex]?.oracleText ?? data?.oracleText ?? "";
        if (!/ instead of any other /.test(text)) continue;
        for (const line of text.split("\n")) for (const effet of lireRemplacementMana(line)) out.push({ controllerId: other.controllerId, effet });
      }
    }
    for (const { controllerId, remplace, tour } of g.manaTapEffects ?? []) if (remplace && tour === g.turn.number) out.push({ controllerId, effet: remplace });
    return out;
  }));
}

/** 614.1a : ce que le permanent produirait est remplacé (« it produces {B} instead of any other type ») ; plusieurs effets s'appliquent l'un après l'autre. */
function remplacerMana(g: GameState, card: CardInstance, typeLine: string, options: ManaOption[]): ManaOption[] {
  let out = options;
  for (const { controllerId, effet } of remplacementsDeMana(g)) {
    if (effet.who === "you" && controllerId !== card.controllerId) continue;
    if (!manaTapSourceFits(effet, typeLine) || effet.par === "choisie") continue;
    const types: ManaType[] = effet.par === "choix" ? ["W", "U", "B", "R", "G"] : [effet.par];
    const vus = new Set<string>();
    out = out.flatMap((o) => (effet.deuxOuPlus && o.mana.length < 2 ? [o] : types.map((t) => ({ ...o, mana: effet.unite ? [t] : o.mana.map((m) => (effet.couleurs && m === "C" ? m : t)) })))).filter((o) => {
      const cle = JSON.stringify(o);
      return vus.has(cle) ? false : (vus.add(cle), true);
    });
  }
  return out;
}


const RESTRICTION_TYPE_WORDS = /^(Artifact|Creature|Enchantment|Instant|Sorcery|Planeswalker|Battle|Legendary|Kindred)$/i;


/** Ce mana réservé peut-il payer ce sort (ou cette capacité) ? */
export function restrictionFits(r: ManaRestriction, spell: CoutPaye | undefined, xCost = false): boolean {
  // Elementalist's Palette : seulement pour un coût qui contient {X} (601.2f : celui du sort ou de la capacité).
  if (r.xCost) return xCost;
  if (r.regle) return regleTient(r.regle, spell);
  // Ashling, Rimebound : seulement un sort dont la valeur de mana est au moins celle-ci (pas une capacité).
  if (r.minMv !== undefined) return !!spell && !spell.ability && (spell.manaValue ?? 0) >= r.minMv;
  if (!spell || !r.subtype) return false;
  if (spell.ability && r.anyAbility) return true;
  if (spell.ability && !r.abilities) return false;
  // « Spend this mana only to cast noncreature spells » (Immortus) : tout sauf ce type.
  const non = /^Non(artifact|creature|enchantment|instant|sorcery|planeswalker|land)$/i.exec(r.subtype);
  if (non) return !new RegExp(`\\b${non[1]!}\\b`, "i").test(spell.typeLine.split("—")[0]!);
  // « Spend this mana only to cast creature spells » : un type de carte, lu avant le tiret.
  // « … to cast instant or sorcery spells » (Jaya Ballard) : l'un ou l'autre type.
  if (/ or /i.test(r.subtype) && r.subtype.split(/ or /i).every((w) => RESTRICTION_TYPE_WORDS.test(w))) return r.subtype.split(/ or /i).some((w) => new RegExp(`\\b${w}\\b`, "i").test(spell.typeLine.split("—")[0]!));
  if (RESTRICTION_TYPE_WORDS.test(r.subtype)) return new RegExp(`\\b${r.subtype}\\b`, "i").test(spell.typeLine.split("—")[0]!);
  return typeLineHasCreatureType(spell.typeLine, spell.oracleText, r.subtype);
}


/**
 * Les types de mana que les terrains d'un joueur (ou de ses adversaires) pourraient produire (106.7), pour Reflecting Pool.
 * Toutes leurs capacités de mana comptent, coûts compris ; celles qui dépendent elles-mêmes de ce que d'autres terrains
 * pourraient produire sont ignorées (106.7), ce qui évite aussi de tourner en rond entre deux Reflecting Pool.
 */
function landsCouldProduce(g: GameState, playerId: PlayerId, opponents: boolean, subtype?: string): ManaType[] {
  const found = new Set<ManaType>();
  const players = opponents ? opponentsOf(g, playerId) : [g.players[playerId]!];
  for (const p of players) {
    for (const id of p.zones.battlefield) {
      const land = g.cards[id]!;
      const type = cardTypeLine(g, land);
      if (!/\bLand\b/.test(type) || (subtype && !new RegExp(`\\b${subtype}\\b`).test(type.split("—")[1] ?? ""))) continue;
      const data = g.cardData[land.cardId];
      const text = lostPrintedAbilities(g, land) ? "" : (data?.faces?.[land.faceIndex]?.oracleText ?? data?.oracleText ?? "");
      const filtered = text.split("\n").filter((l) => !/could produce/i.test(l)).join("\n");
      for (const o of cardManaDetailed(g, land, filtered)) for (const m of o.mana) found.add(m);
      // Capacités de mana avec un autre coût (« {1}, {T}: Add {W}{U} ») : les symboles qu'elles ajoutent.
      for (const line of filtered.split("\n")) {
        const add = /^[^:"]*: Add ([^.]+)\./.exec(line);
        if (!add) continue;
        // Command Tower adverse : l'identité des commandants de son contrôleur (903.4), pas les cinq couleurs.
        if (/any color in your commanders?'(?:s)? color identity/i.test(add[1]!)) for (const m of commanderColors(g, land.controllerId)) found.add(m);
        else if (/any color(?! among)/i.test(add[1]!)) for (const m of ["W", "U", "B", "R", "G"] as const) found.add(m);
        for (const sym of add[1]!.matchAll(/\{([WUBRGC])\}/g)) found.add(sym[1] as ManaType);
      }
    }
  }
  return (["W", "U", "B", "R", "G", "C"] as const).filter((m) => found.has(m));
}


export function cardManaOptions(g: GameState, card: CardInstance): ManaType[][] {
  return cardManaDetailed(g, card).map((o) => o.mana);
}


export function currentTypeLine(g: GameState, card: CardInstance): string {
  if (!g.cardData[card.cardId]) return "";
  return cardTypeLine(g, card);
}


export function assertActive(g: GameState, actor: PlayerState): void {
  if (!isActivePlayer(g, actor.id)) throw new ActionError("Ce n'est pas ton tour.");
}


/** Faire avancer le tour : le joueur actif, ou le suivant en lice si le joueur actif a quitté la partie pendant son tour (800.4j). */
export function assertTurnDriver(g: GameState, actor: PlayerState): void {
  if (isActivePlayer(g, actor.id)) return;
  if (g.players[g.turn.activePlayerId]!.hasConceded && turnDriverId(g) === actor.id) return;
  throw new ActionError("Ce n'est pas ton tour.");
}


/** Étapes où les autres joueurs peuvent répondre avant que le joueur actif avance. */
export const RESPONSE_STEPS: ReadonlySet<TurnStep> = new Set<TurnStep>([
  "upkeep",
  "draw",
  "beginCombat",
  "declareAttackers",
  "declareBlockers",
  "end",
]);


/** Le passage automatique du joueur, s'il vaut encore (il prend fin quand le tour change). */
export function currentAutoPass(g: GameState, p: Pick<PlayerState, "autoPass" | "hasConceded">): AutoPass | undefined {
  const auto = p.autoPass;
  return auto && auto.turn === g.turn.number && !p.hasConceded ? auto : undefined;
}


/** Arrêts d'un joueur : ceux qu'il a choisis, sinon toutes les étapes clés. */
export function priorityStopsOf(p: Pick<PlayerState, "priorityStops">): PriorityStops {
  return p.priorityStops ?? [...RESPONSE_STEPS];
}


/**
 * Le joueur s'arrête-t-il à cette étape du tour d'un autre ? Ne dépend que
 * de ses réglages, jamais de sa main.
 */
export function wantsToRespond(g: GameState, playerId: PlayerId, step: TurnStep = g.turn.step): boolean {
  // 510.4 : entre les blessures de l'initiative et les blessures normales, l'arrêt « Bloqueurs » (la réponse aux blocages) vaut aussi.
  const between = step === "combatDamage" && secondDamageStepNext(g);
  if (!between && !RESPONSE_STEPS.has(step)) return false;
  const p = g.players[playerId];
  if (!p || p.hasConceded) return false;
  // Passage automatique (touches 6 et 0) : les arrêts sont ignorés ; 0 s'arrête à l'étape de fin même sans arrêt.
  const auto = currentAutoPass(g, p);
  if (auto?.mode === "turn") return false;
  if (auto?.mode === "endStep") return step === "end";
  return priorityStopsOf(p).includes(between ? "declareBlockers" : step);
}


export function unitWantsToRespond(g: GameState, unit: PlayerId[], step: TurnStep): boolean {
  return unit.some((id) => wantsToRespond(g, id, step));
}


export function assertNoResponseWindow(g: GameState): void {
  if (g.priority?.pending && g.stack.length === 0) {
    throw new ActionError(`${g.players[g.priority.playerId]!.name} peut encore répondre.`);
  }
}


/**
 * Ouvre une fenêtre de réponse à l'étape en cours si un autre joueur veut
 * répondre : il reçoit la priorité, pile vide. Retourne vrai si elle s'ouvre.
 */
export function openResponseWindow(g: GameState, request: PendingAdvance): boolean {
  const [active, ...others] = priorityUnits(g);
  const responder = others.find((u) => unitWantsToRespond(g, u, g.turn.step));
  if (!active || !responder) return false;
  g.priority = { playerId: responder[0]!, passed: [...active], pending: request };
  log(g, null, `${names(responder.map((id) => g.players[id]!))} peut répondre (${STEP_LABELS[g.turn.step]}).`);
  return true;
}

crochetMana.produitDuMana = (g, card) => cardManaOptions(g, card).length > 0;
