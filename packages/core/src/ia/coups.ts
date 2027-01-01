/**
 * Étape 2 des bots (docs/etudes/bots.md) : la liste des coups légaux d'un joueur, maintenant.
 *
 * Un coup est une action du moteur (`GameAction`) que `tryAction` accepte : chaque candidat est essayé sur l'état
 * gelé (un refus se voit sans copier la partie), donc la liste respecte les règles exactement comme le moteur.
 * Elle couvre la décision en cours, quelle qu'elle soit : main de départ, choix pendant la résolution (cibles
 * d'une capacité déclenchée, « may », modes, cartes à choisir, regard, ordre des déclencheurs, remplacements,
 * mana « any combination », règle des légendes, commandant qui change de zone), sorts et capacités avec leurs
 * variantes (face, X, modes, cibles, coût alternatif, kicker, coûts de sacrifice / défausse / exil / engagement),
 * attaquants, bloqueurs, répartition des blessures de combat, défausse au nettoyage, avancée du tour.
 *
 * Les combinaisons sont bornées (`limit` par famille de choix) : au-delà, la liste est tronquée et `complete`
 * vaut `false`. La recherche (étape 3) s'en sert telle quelle ; elle n'a pas besoin de toutes les attaques
 * possibles de 15 créatures vers 4 adversaires.
 *
 * Non énumérés (le moteur les fait lui-même ou ils ne changent pas la partie) : le choix des sources de mana
 * (paiement automatique du moteur), les capacités de mana activées à la main, l'abandon, les réglages (arrêts de priorité).
 */
import { blocageAFaire } from "../combat-choisi.js";
import { attaqueImposee } from "../reducer-attaque-choisie.js";
import { requiredBlocks } from "../reducer-cibles.js";
import { ensembleConvient, type EnsembleDeCout } from "../couts-ensembles.js";
import type { GameAction } from "../actions.js";
import { coutEnX } from "../activated.js";
import { activeTurnControl } from "../clock.js";
import { blockLimit, blockersOf, canAttackFree, canBlockFree, cantBlock, creatureStats, isCreature } from "../combat.js";
import { attackersBlockedBy } from "../reducer-combat.js";
import { flashTapNeeded } from "../reducer-mana.js";
import { coutSupplementaireEnX, fixerNombresDeCibles, isLegalTarget, matchesCardInHand, spellEffectsOf, type Target } from "../effects.js";
import { flattenModes, kickerEffects, modesAtCast, modesDuLanceur, modesMax } from "../effects-match.js";
import { apresSaut, expandTargetSpecs, placerCible, type AdditionalCost, type TargetSpec } from "../effects-types.js";
import { filtreCimetiereX, matchesPermanent } from "../effects-match.js";
import { freezeState } from "../etat-copie.js";
import type { ManaType } from "../mana.js";
import { comptesDeJoueurs, isActivePlayer, playersChoosingOpeningHand } from "../modes.js";
import { ciblesDeLActivateur, filtreASacrifier } from "../activation-choix.js";
import { abilityEffects, controlsCommander, stackTargetSpecs, handSizeDiscards, legalModes, refusalWithoutCopy, tryAction, tryActionThrough } from "../reducer.js";
import { creaturesAFletrir, engageablesMaitriseEau, manaGenerique } from "../reducer-mots-cles-cout.js";
import { auraTarget, printedAdditionalCost } from "../effects-support.js";
import { paiementsAltPay } from "../cout-mot-cle-paiement.js";
import { ALT_KEYWORDS, altKeywordCosts, altKeywordError, altKeywordFromGraveyard, isAltKeyword, type AltKeyword, type AltKeywordCost } from "../statics-cout-mot-cle.js";
import { CANT_CREW } from "../restrictions-combat.js";
import { blitzDonne, coutsDeLaPermission, graveyardPlayOption, grantedTo, typeLineHasCreatureType, crewCost, crewPower, flashbackCompose, kickerInfo, mutateTarget } from "../statics.js";
import { abilitiesOfCard, stackAbilityEffects, stackTrigger } from "../triggers.js";
import { damageToAssign, defaultNameType, waitingForDamage, mustDeclareBlockers, waitingForBlockers } from "../bot.js";
import type { CardInstance, CardInstanceId, GameState, PlayerId } from "../types.js";
import { RE_TYPE_PERMANENT_NON_TERRAIN } from "../motifs-types.js";
import { copieDePileExcessive } from "./garde-copies.js";

interface LegalActionsOptions {
  /** Nombre maximal de variantes par famille de choix (cibles d'un sort, attaques, ordres…). Défaut : 64. */
  limit?: number;
  /**
   * `false` : ne pas essayer chaque candidat sur le moteur (la liste peut alors contenir des coups que le moteur
   * refusera). Pour un appelant qui applique de toute façon chaque coup (la recherche), cela évite de copier la
   * partie deux fois par coup. Défaut : `true`.
   */
  validate?: boolean;
}

interface LegalActions {
  actions: GameAction[];
  /** `false` quand une famille de choix a été tronquée par `limit`. */
  complete: boolean;
}

interface Ctx {
  g: GameState;
  playerId: PlayerId;
  /** Celui qui soumet les actions (le contrôleur du tour, 722). */
  actorId: PlayerId;
  limit: number;
  validate: boolean;
  complete: boolean;
  out: GameAction[];
  seen: Set<string>;
}

/** Les coups légaux de `playerId` maintenant (aucun si la partie attend un autre joueur). */
export function legalActions(g: GameState, playerId: PlayerId, options: LegalActionsOptions = {}): LegalActions {
  freezeState(g);
  const control = activeTurnControl(g);
  const ctx: Ctx = {
    g,
    playerId,
    actorId: control?.controlledId === playerId ? control.controllerId : playerId,
    limit: options.limit ?? 64,
    validate: options.validate ?? true,
    complete: true,
    out: [],
    seen: new Set(),
  };
  collect(ctx);
  return { actions: ctx.out, complete: ctx.complete };
}

/** Ajoute le coup s'il est accepté par le moteur (et pas déjà dans la liste). */
function offer(ctx: Ctx, action: GameAction): boolean {
  const key = JSON.stringify(action);
  if (ctx.seen.has(key)) return false;
  ctx.seen.add(key);
  if (ctx.validate) {
    if (!tryActionThrough(ctx.g, { actorId: ctx.actorId, action }).ok) return false;
  } else {
    // Sans validation complète : on écarte quand même les refus visibles sans copier la partie (timing, priorité, mana).
    const refusal = refusalWithoutCopy(ctx.g, { actorId: ctx.actorId, action });
    if (refusal) return false;
  }
  ctx.out.push(action);
  return true;
}

function offerAll(ctx: Ctx, actions: Iterable<GameAction>): void {
  for (const a of actions) offer(ctx, a);
}

/**
 * « Cast the copies if able » (Spelltwine) : un lancer possible de la carte proposée, que le joueur ne peut donc pas refuser (101.3), sinon
 * `null`. Il n'est pas tenu de payer un coût supplémentaire qui demande de produire du mana (il n'est jamais obligé d'activer une capacité
 * de mana), ni un coût qui porte sur des cartes d'une qualité donnée dans une zone cachée (118.8c).
 */
export function lancerObligatoire(state: GameState, playerId: PlayerId): GameAction | null {
  const pending = state.pendingCast;
  if (!pending?.must || pending.playerId !== playerId) return null;
  const effects = spellEffectsOf(state, state.cards[pending.cardId]!);
  if (effects?.additionalCosts?.some((c) => c.kind === "reveal" || c.kind === "beholdExile" || (c.kind === "discard" && c.land))) return null;
  // Copie : l'état reçu n'est pas gelé.
  const g = structuredClone(state);
  freezeState(g);
  const control = activeTurnControl(g);
  const ctx: Ctx = { g, playerId, actorId: control?.controlledId === playerId ? control.controllerId : playerId, limit: 64, validate: true, complete: true, out: [], seen: new Set() };
  castVariants(ctx, g.cards[pending.cardId]!);
  return ctx.out.find((action) => {
    const after = tryActionThrough(g, { actorId: ctx.actorId, action });
    if (!after.ok) return false;
    const chosen = JSON.stringify(action);
    return !g.players[playerId]!.zones.battlefield.some((id) => {
      const c = after.state.cards[id];
      return !g.cards[id]!.tapped && (!c || c.zone !== "battlefield" || c.tapped) && !chosen.includes(`"${id}"`);
    });
  }) ?? null;
}

// --- Combinatoire bornée -------------------------------------------------------------------------

/** Les sous-ensembles de `items` de taille `min` à `max`, dans l'ordre, au plus `limit` (drapeau de troncature). */
function subsets<T>(items: T[], min: number, max: number, limit: number, ctx: Ctx): T[][] {
  const out: T[][] = [];
  const hi = Math.min(max, items.length);
  for (let k = Math.max(0, min); k <= hi; k++) {
    const pick: T[] = [];
    const rec = (start: number): boolean => {
      if (pick.length === k) {
        out.push([...pick]);
        return out.length < limit;
      }
      for (let i = start; i <= items.length - (k - pick.length); i++) {
        pick.push(items[i]!);
        const go = rec(i + 1);
        pick.pop();
        if (!go) return false;
      }
      return true;
    };
    if (!rec(0)) {
      ctx.complete = false;
      break;
    }
  }
  return out;
}

/** Les permutations de `items`, au plus `limit`. */
function permutations<T>(items: T[], limit: number, ctx: Ctx): T[][] {
  const out: T[][] = [];
  const rec = (rest: T[], acc: T[]): boolean => {
    if (rest.length === 0) {
      out.push(acc);
      return out.length < limit;
    }
    for (let i = 0; i < rest.length; i++) {
      if (!rec([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, rest[i]!])) return false;
    }
    return true;
  };
  if (!rec(items, [])) ctx.complete = false;
  return out;
}

/** Produit cartésien de listes, au plus `limit`. */
function product<T>(lists: T[][], limit: number, ctx: Ctx): T[][] {
  let acc: T[][] = [[]];
  for (const list of lists) {
    const next: T[][] = [];
    for (const a of acc) {
      for (const x of list) {
        next.push([...a, x]);
        if (next.length >= limit) break;
      }
      if (next.length >= limit) break;
    }
    if (next.length >= limit && acc.length * list.length > limit) ctx.complete = false;
    acc = next;
  }
  return acc;
}

// --- Cibles --------------------------------------------------------------------------------------

/** Tous les objets qu'une spécification de cible accepte (joueurs, cartes de toutes zones), au regard du moteur. */
function targetCandidates(g: GameState, spec: TargetSpec, casterId: PlayerId, sourceId: string | undefined, x?: number): Target[] {
  const out: Target[] = [];
  for (const id of g.turnOrder) {
    const t: Target = { kind: "player", id };
    if (isLegalTarget(g, spec, t, casterId, sourceId, x)) out.push(t);
  }
  // Les permanents les plus forts d'abord : à évaluation égale (un bonus de mot-clé « jusqu'à la fin du tour », Kotori), la cible est la meilleure et non la plus ancienne.
  const strength = (c: CardInstance) => (c.zone === "battlefield" && isCreature(g, c) ? creatureStats(g, c).power : -1);
  for (const card of Object.values(g.cards).sort((a, b) => strength(b) - strength(a))) {
    // Une carte cachée (main, bibliothèque d'un autre) n'est jamais candidate ; la main du lanceur l'est pour « hand ».
    if (card.zone === "library") continue;
    if (card.zone === "hand" && card.ownerId !== casterId) continue;
    const t: Target = { kind: "card", id: card.instanceId };
    if (isLegalTarget(g, spec, t, casterId, sourceId, x)) out.push(t);
  }
  return out;
}

/**
 * Les suites de cibles possibles pour des spécifications (déjà développées par `expandTargetSpecs`) : un objet
 * légal par emplacement ; les emplacements facultatifs (« up to », « any number ») peuvent rester vides, et les cibles
 * choisies ensuite disent alors le leur (`slot`). Bornées par `limit`.
 */
const specKey = (s: TargetSpec): string => JSON.stringify({ ...s, upTo: undefined });

function targetSequences(ctx: Ctx, specs: TargetSpec[], casterId: PlayerId, sourceId: string | undefined, x?: number): Target[][] {
  if (specs.length === 0) return [[]];
  const { g, limit } = ctx;
  const cache = new Map<TargetSpec, Target[]>();
  const candidates = (spec: TargetSpec) => {
    let list = cache.get(spec);
    if (!list) cache.set(spec, (list = targetCandidates(g, spec, casterId, sourceId, x)));
    return list;
  };
  const out: Target[][] = [];
  const picked: Target[] = [];
  const rangs: number[] = [];
  const rec = (i: number): boolean => {
    if (i === specs.length) {
      out.push([...picked]);
      return out.length < limit;
    }
    const spec = specs[i]!;
    const optional = !!(spec.upTo || spec.anyNumber);
    // Un emplacement facultatif laissé vide : la liste s'arrête là, ou reprend au « target » suivant.
    if (optional) {
      const next = apresSaut(specs, i) ?? specs.length;
      if (next < specs.length) {
        if (!rec(next)) return false;
      } else {
        out.push([...picked]);
        if (out.length >= limit) return false;
      }
    }
    for (const t of candidates(spec)) {
      // Même objet deux fois pour une même spécification développée : seulement si elle le permet (blessures réparties).
      // Emplacements « distincts » issus d'un même mot « target » (Aether Gale : « six target nonland permanents », 115.3) : jamais deux fois le même objet.
      if (!spec.repeatable && picked.some((p, j) => p.kind === t.kind && p.id === t.id && (specs[rangs[j]!] === spec || (spec.distinct && specs[rangs[j]!]!.distinct && specKey(specs[rangs[j]!]!) === specKey(spec))))) continue;
      if (spec.differentControllers && picked.some((p, j) => specs[rangs[j]!]!.differentControllers && g.cards[p.id]?.controllerId === g.cards[t.id]?.controllerId)) continue;
      if (spec.memeControleurs && picked.some((p, j) => specs[rangs[j]!]!.memeControleurs && g.cards[p.id]?.controllerId !== g.cards[t.id]?.controllerId)) continue;
      picked.push(placerCible(specs, i, picked.length, t));
      rangs.push(i);
      const go = rec(i + 1);
      picked.pop();
      rangs.pop();
      if (!go) return false;
    }
    return true;
  };
  if (!rec(0)) ctx.complete = false;
  // Les suites trop courtes pour une spécification obligatoire seront refusées par le moteur.
  return out;
}

/** Les emplacements d'une liste de spécifications « pour chaque adversaire / any number » (bornés pour l'énumération). */
function expand(g: GameState, specs: TargetSpec[], playerId: PlayerId): TargetSpec[] {
  const { adversaires, joueurs } = comptesDeJoueurs(g, playerId);
  const slots = Math.min(6, Object.values(g.cards).filter((c) => c.zone === "battlefield" || c.zone === "stack").length + g.turnOrder.length);
  return expandTargetSpecs(specs, adversaires, slots, joueurs);
}

// --- Décisions en attente ------------------------------------------------------------------------

function collect(ctx: Ctx): void {
  const { g, playerId } = ctx;
  const me = g.players[playerId];
  if (!me || me.hasConceded || me.lostReason) return;

  // Main de départ (103.5).
  if (me.mulliganBottom > 0) {
    for (const ids of subsets(me.zones.hand, me.mulliganBottom, me.mulliganBottom, ctx.limit, ctx)) offer(ctx, { type: "bottomMulligan", cardIds: ids });
    return;
  }
  if (me.handKept === false) {
    offerAll(ctx, [{ type: "keepHand" }, { type: "mulligan" }]);
    return;
  }
  if (playersChoosingOpeningHand(g).length > 0) return;

  // Le moteur exige le choix de mana avant tout autre (#669).
  if (g.pendingMana?.playerId === playerId) return manaChoices(ctx);
  if (g.pendingMana) return;

  // Pendant un lancer en attente, le choix attend la fin de la résolution (903.9a, 704.3, #875).
  const cmd = g.pendingCast ? undefined : g.commanderChoices?.find((c) => g.cards[c.cardId]?.ownerId === playerId);
  if (cmd) return offerAll(ctx, [true, false].map((accept) => ({ type: "commanderZone", cardId: cmd.cardId, accept }) as GameAction));
  if (g.commanderChoices?.length && !g.pendingCast) return;

  if (g.nameTypeChoice?.playerId === playerId) {
    // Le nom et le type se choisissent dans des listes longues : seul le choix par défaut est proposé.
    const d = defaultNameType(g);
    if (d) offer(ctx, d);
    ctx.complete = false;
    return;
  }
  if (g.nameTypeChoice) return;

  // Le choix d'ordre des remplacements passe avant un lancer gratuit en attente (sinon interblocage : « declineCast » refusé).
  if (g.replacementChoice?.playerId === playerId) {
    return offerAll(ctx, g.replacementChoice.options.map((o) => ({ type: "chooseReplacement", optionId: o.id }) as GameAction));
  }
  if (g.replacementChoice) return;

  if (g.pendingCast?.playerId === playerId) {
    if (!g.pendingCast.must || !lancerObligatoire(g, playerId)) offer(ctx, { type: "declineCast", cardId: g.pendingCast.cardId });
    castVariants(ctx, g.cards[g.pendingCast.cardId]!);
    return;
  }
  if (g.pendingCast) return;

  const order = g.triggerOrder?.find((o) => o.playerId === playerId);
  if (order) {
    for (const ids of permutations(order.ids, ctx.limit, ctx)) offer(ctx, { type: "orderTriggers", ids });
    return;
  }
  if (g.triggerOrder?.length) return;

  const legend = g.legendChoices?.find((c) => c.playerId === playerId);
  if (legend) return offerAll(ctx, legend.ids.map((id) => ({ type: "keepLegend", cardId: id }) as GameAction));
  if (g.legendChoices?.length) return;

  if (stackChoices(ctx)) return;

  if (g.priority) {
    const holder = g.priority.playerId;
    if (holder !== playerId && !(g.settings.sharedTurns && g.teams.some((t) => t.includes(holder) && t.includes(playerId)))) return;
    offer(ctx, { type: "passPriority" });
    spellsAndAbilities(ctx);
    return;
  }

  if (mustDeclareBlockers(g, playerId)) return blockChoices(ctx);
  const pendingDamage = g.turn.step === "combatDamage" ? damageToAssign(g, playerId)?.attackerId : undefined;
  if (pendingDamage) return damageChoices(ctx, pendingDamage);
  if (!isActivePlayer(g, playerId)) return;
  if (Object.values(g.players).some((p) => !p.hasConceded && p.mulliganBottom > 0)) return;
  if (g.turn.step === "combatDamage" && waitingForDamage(g)) return;
  if (g.turn.step === "declareBlockers" && waitingForBlockers(g)) return;

  if (g.turn.step === "declareAttackers" && g.combat && !g.combat.attackersDeclared) return attackChoices(ctx);
  if (g.turn.step === "cleanup") {
    const excess = handSizeDiscards(g, playerId);
    if (excess > 0) {
      for (const ids of subsets(me.zones.hand, excess, excess, ctx.limit, ctx)) offer(ctx, { type: "discardToHandSize", cardIds: ids });
      return;
    }
  }
  // Pile vide, son tour : sorts, capacités, actions spéciales, puis avancer.
  spellsAndAbilities(ctx);
  offer(ctx, { type: "nextStep" });
  offer(ctx, { type: "passTurn" });
}

/** « Add N mana in any combination of colors » : les combinaisons (multiensembles) de couleurs permises. */
function manaChoices(ctx: Ctx): void {
  const pending = ctx.g.pendingMana!;
  const colors = [...new Set(pending.allowed)];
  if (pending.sameColor) {
    for (const c of colors) offer(ctx, { type: "chooseMana", mana: Array(pending.count).fill(c) });
    return;
  }
  const out: ManaType[][] = [];
  const rec = (start: number, acc: ManaType[]): boolean => {
    if (acc.length === pending.count) {
      out.push(acc);
      return out.length < ctx.limit;
    }
    for (let i = pending.distinct ? start : start; i < colors.length; i++) {
      if (pending.distinct && acc.includes(colors[i]!)) continue;
      if (!rec(pending.distinct ? i + 1 : i, [...acc, colors[i]!])) return false;
    }
    return true;
  };
  if (!rec(0, [])) ctx.complete = false;
  for (const mana of out) offer(ctx, { type: "chooseMana", mana });
}

/** Les choix demandés pendant une résolution ou une mise sur la pile ; `true` si l'un d'eux est en cours pour ce joueur. */
function stackChoices(ctx: Ctx): boolean {
  const { g, playerId } = ctx;
  const stack = g.stack.map((id) => g.cards[id]!);

  // Cibles d'une capacité déclenchée qu'il contrôle (603.3d).
  const waiting = stack.find((c) => c.ability?.needsTargets && (c.ability.targetChooser ?? c.controllerId) === playerId);
  if (waiting) {
    // Avec les cibles des modes choisis (Retreat to Kazandu, Grenzo).
    const specs = fixerNombresDeCibles(abilityEffects(g, waiting)?.targets ?? [], waiting.ability!.nombresDeCibles);
    for (const targets of targetSequences(ctx, expand(g, specs, playerId), playerId, waiting.instanceId)) {
      offer(ctx, { type: "chooseTargets", cardId: waiting.instanceId, targets });
    }
    return true;
  }

  // Copie d'un sort dont il peut changer les cibles (707.10c) : les mêmes, ou d'autres.
  // 115.7 : le joueur qui change les cibles (`retargetBy`) les choisit ; la légalité se lit du point de vue du contrôleur du sort.
  const copy = stack.find((c) => c.newTargets && (c.retargetBy ?? c.controllerId) === playerId);
  if (copy) {
    const viewer = copy.retargetBy !== undefined ? copy.controllerId : playerId;
    // Mysterious Stranger : une copie lancée sans cibles doit en choisir.
    if ((copy.targets ?? []).length > 0) offer(ctx, { type: "chooseTargets", cardId: copy.instanceId, targets: copy.targets ?? [] });
    const specs = stackTargetSpecs(g, copy);
    if (specs.length > 0) {
      for (const targets of targetSequences(ctx, expand(g, specs, viewer), viewer, copy.instanceId)) {
        offer(ctx, { type: "chooseTargets", cardId: copy.instanceId, targets });
      }
    }
    return true;
  }

  // « You may … » : oui ou non, avec le permanent choisi ou la valeur payée quand il y en a.
  const deciding = stack.find((c) => c.ability?.awaitingDecision && (c.ability.decider ?? c.controllerId) === playerId);
  if (deciding) {
    const id = deciding.instanceId;
    offer(ctx, { type: "decideOptional", cardId: id, accept: false });
    const trigger = stackTrigger(g.cardData[deciding.cardId], deciding.ability!);
    // #864 : une copie facultative d'une pile déjà grande n'est pas proposée aux bots (Ulalek : la pile double à chaque paiement).
    if (copieDePileExcessive(g, trigger?.effects.effects)) return true;
    const before = ctx.out.length;
    offer(ctx, { type: "decideOptional", cardId: id, accept: true });
    // Un permanent à choisir (sacrifice…) : chacun des siens, puis tous les permanents.
    if (ctx.out.length === before) {
      const mine = g.players[playerId]!.zones.battlefield;
      for (const choice of mine) offer(ctx, { type: "decideOptional", cardId: id, accept: true, choice });
    }
    if (trigger?.payMana && /\{X\}/i.test(trigger.payMana)) {
      for (let x = 0; x <= Math.min(20, availableManaUpperBound(g, playerId)); x++) offer(ctx, { type: "decideOptional", cardId: id, accept: true, x });
    }
    offer(ctx, { type: "decideOptional", cardId: id, accept: true, faceDown: true });
    return true;
  }

  // Fenêtre de choix de cartes (recherche, main révélée, tas, vote, prolifération…).
  const picking = stack.find((c) => c.cardChoice && (c.cardChoice.playerId ?? c.controllerId) === playerId);
  if (picking) {
    const choice = picking.cardChoice!;
    const max = choice.perPlayer ? choice.options.length : choice.max;
    for (const ids of subsets(choice.options, choice.min, max, ctx.limit, ctx)) offer(ctx, { type: "chooseCards", cardId: picking.instanceId, cardIds: ids });
    // Ordre (401.4) : les permutations de toutes les options.
    if (choice.kind === "order") {
      for (const ids of permutations(choice.options, ctx.limit, ctx)) offer(ctx, { type: "chooseCards", cardId: picking.instanceId, cardIds: ids });
    }
    return true;
  }

  // Modes d'un sort ou d'une capacité, choisis sur la pile.
  const choosing = stack.find((c) => c.modes && !c.modes.chosen && c.controllerId === playerId);
  if (choosing) {
    // Survivor's Med Kit : une capacité activée modale se relit aussi (`stackAbilityEffects`), avec ses modes déjà pris exclus.
    const effects = choosing.ability ? stackAbilityEffects(g.cardData[choosing.cardId], choosing.ability) : spellEffectsOf(g, choosing);
    const spec = effects?.modes;
    if (spec) {
      const max = modesMax(spec, controlsCommander(g, playerId));
      // 700.2b : un mode sans cible légale ne peut pas être choisi.
      const indices = choosing.ability && (choosing.modes?.atStack || choosing.ability.activated) ? legalModes(g, choosing) : spec.list.map((_, i) => i);
      // Doomsday Confluence : « Choose X » : exactement X modes (aucun si X = 0).
      const x = choosing.xValue ?? 0;
      const lists = spec.aucun ? [[], ...subsets(indices, 1, max, ctx.limit, ctx)] : spec.countX ? (x === 0 ? [[]] : subsets(indices, x, x, ctx.limit, ctx)) : spec.repeat ? repeatedModes(indices, Math.max(1, spec.min), ctx) : subsets(indices, Math.max(1, spec.min), max, ctx.limit, ctx);
      for (const modes of lists) offer(ctx, { type: "chooseModes", cardId: choosing.instanceId, modes });
    }
    return true;
  }

  // Regard / surveillance : chaque partage dessus / dessous, dans chaque ordre (les cartes regardées sont connues du joueur).
  const scrying = stack.find((c) => c.scry && !c.scry.done && c.controllerId === playerId);
  if (scrying) {
    const seen = g.players[playerId]!.zones.library.slice(0, scrying.scry!.count);
    const keepSets = scrying.scry!.topOnly ? [seen] : subsets(seen, 0, seen.length, ctx.limit, ctx);
    for (const top of keepSets) {
      const bottom = seen.filter((id) => !top.includes(id));
      for (const topOrder of permutations(top, Math.max(1, Math.floor(ctx.limit / keepSets.length)), ctx)) {
        offer(ctx, { type: "scry", cardId: scrying.instanceId, top: topOrder, bottom });
        if (scrying.scry!.mayShuffle) offer(ctx, { type: "scry", cardId: scrying.instanceId, top: topOrder, bottom, shuffle: true });
      }
    }
    return true;
  }
  return false;
}

/** « You may choose the same mode more than once » : exactement `n` modes, répétitions permises (multiensembles). */
function repeatedModes(indices: number[], n: number, ctx: Ctx): number[][] {
  const out: number[][] = [];
  const rec = (start: number, acc: number[]): boolean => {
    if (acc.length === n) {
      out.push(acc);
      return out.length < ctx.limit;
    }
    for (let i = start; i < indices.length; i++) if (!rec(i, [...acc, indices[i]!])) return false;
    return true;
  };
  if (!rec(0, [])) ctx.complete = false;
  return out;
}

/** Borne haute du mana qu'il peut produire (réserve + permanents dégagés), pour énumérer X. */
export function availableManaUpperBound(g: GameState, playerId: PlayerId): number {
  const p = g.players[playerId]!;
  const pool = Object.values(p.manaPool as unknown as Record<string, number>).reduce((n, v) => n + (typeof v === "number" ? v : 0), 0);
  const untapped = p.zones.battlefield.filter((id) => !g.cards[id]!.tapped).length;
  return pool + untapped;
}

// --- Sorts, capacités, actions spéciales --------------------------------------------------------

const ALT_KEYWORDS_SIMPLES: Record<Exclude<NonNullable<Extract<GameAction, { type: "castSpell" }>["castAlt"]>, AltKeyword>, RegExp> = {
  dash: /^Dash\b/m,
  blitz: /^Blitz\b/m,
  spectacle: /^Spectacle\b/m,
  surge: /^Surge\b/m,
  mutate: /^Mutate\b/m,
  prototype: /^Prototype\b/m,
  emerge: /^Emerge\b/m,
  prowl: /^Prowl\b/m,
  bestow: /^Bestow\b/m,
  warp: /^Warp\b/m,
  impending: /^Impending\b/m,
};

function oracleOf(g: GameState, card: CardInstance): string {
  const data = g.cardData[card.cardId];
  return [data?.oracleText ?? "", ...(data?.faces ?? []).map((f) => f.oracleText ?? "")].join("\n");
}

/**
 * Pour le bot de test des benchmarks (`ia/bot-test.ts`) : les lancers d'éphémères et de rituels depuis la main, les
 * sorts lançables depuis le cimetière, et les
 * activations de capacités de ses permanents (ou de son cimetière), que le bot simple ne tente jamais. `limit` borne
 * les variantes par carte (cibles, modes, X).
 */
export function testBotExtras(g: GameState, playerId: PlayerId, limit = 6): { spells: GameAction[]; abilities: GameAction[] } {
  const { spells, abilities } = testBotSources(g, playerId);
  return { spells: spells.flatMap((id) => testBotVariantes(g, playerId, id, "spells", limit)), abilities: abilities.flatMap((id) => testBotVariantes(g, playerId, id, "abilities", limit)) };
}

/** Les cartes dont le bot test peut essayer un sort (`spells`) ou une capacité (`abilities`), sans rien essayer : ~700 essais par décision sinon (#1169). */
export function testBotSources(g: GameState, playerId: PlayerId): { spells: CardInstanceId[]; abilities: CardInstanceId[] } {
  const me = g.players[playerId]!;
  return {
    spells: [...me.zones.hand.filter((id) => testBotCastsFromHand(g, g.cards[id]!)), ...me.zones.graveyard.filter((id) => testBotCastsFromGraveyard(g, playerId, g.cards[id]!))],
    abilities: [...me.zones.battlefield.filter((id) => g.cards[id]!.controllerId === playerId), ...me.zones.graveyard, ...me.zones.command],
  };
}

/** Les coups légaux d'une seule de ces cartes : chaque variante (cibles, X, coûts) est essayée pour de vrai. */
export function testBotVariantes(g: GameState, playerId: PlayerId, id: CardInstanceId, quoi: "spells" | "abilities", limit = 6): GameAction[] {
  freezeState(g);
  const control = activeTurnControl(g);
  const ctx: Ctx = { g, playerId, actorId: control?.controlledId === playerId ? control.controllerId : playerId, limit, validate: true, complete: true, out: [], seen: new Set() };
  if (quoi === "spells") castVariants(ctx, g.cards[id]!);
  else activationVariants(ctx, g.cards[id]!);
  return ctx.out;
}

/**
 * Cartes de la main que le bot test lance en plus du bot simple : éphémères et rituels, mais aussi les Auras (cible
 * à choisir, 303.4a), les permanents dont le coût contient {X} et les cartes à deux faces (faces arrière : face
 * d'éphémère ou de permanent d'une carte bifaces à double usage, 712.12). Le bot simple ne lance ni l'un ni l'autre.
 */
function testBotCastsFromHand(g: GameState, card: CardInstance): boolean {
  const data = g.cardData[card.cardId];
  const faces = data?.faces && data.faces.length > 1 ? data.faces : null;
  const types = faces ? faces.map((f) => f.typeLine) : [data?.typeLine ?? ""];
  const permanent = (t: string) => RE_TYPE_PERMANENT_NON_TERRAIN.test(t);
  const nonLand = types.filter((t) => !/\bLand\b/.test(t));
  if (nonLand.length === 0) return false;
  if (faces) return true;
  const type = nonLand[0]!;
  if (!permanent(type)) return true;
  if (/\bAura\b/.test(type)) return true;
  // Abhorrent Oculus : « As an additional cost to cast this spell, exile six cards from your graveyard » : le bot simple ne choisit pas les cartes (#578).
  if (/as an additional cost to cast this spell/i.test(data?.oracleText ?? "")) return true;
  return /\{X\}/.test(data?.manaCost ?? "");
}

/**
 * Cartes du cimetière que le bot test essaie de lancer (#1167) : rétrospective et mots-clés voisins, ou une permission
 * (Haakon, Gravecrawler, Muldrotha…). Le moteur juge ensuite chaque variante. Le tri évite d'essayer tout le cimetière.
 */
function testBotCastsFromGraveyard(g: GameState, playerId: PlayerId, card: CardInstance): boolean {
  const data = g.cardData[card.cardId];
  const types = data?.faces && data.faces.length > 1 ? data.faces.map((f) => f.typeLine) : [data?.typeLine ?? ""];
  if (types.every((t) => /\bLand\b/.test(t))) return false;
  return /\b(Flashback|Escape|Disturb|Aftermath|Jump-start|Retrace)\b/.test(oracleOf(g, card)) || !!graveyardPlayOption(g, card, playerId);
}

function spellsAndAbilities(ctx: Ctx): void {
  const { g, playerId } = ctx;
  const me = g.players[playerId]!;
  // Sorts : main, zone de commandement, cimetière (rétrospective…), exil et dessus de bibliothèque (permissions).
  const castable = [
    ...me.zones.hand,
    ...me.zones.command.filter((id) => g.cards[id]?.isCommander),
    ...me.zones.graveyard,
    // Coram : une carte du cimetière d'un autre joueur, si un permanent le permet.
    ...g.turnOrder.flatMap((id) => (id === playerId ? [] : g.players[id]!.zones.graveyard.filter((k) => !!graveyardPlayOption(g, g.cards[k]!, playerId)))),
    ...Object.values(g.cards).filter((c) => c.zone === "exile" && ((c.castPermission && (c.castPermission.caster ?? c.ownerId) === playerId) || !!graveyardPlayOption(g, c, playerId))).map((c) => c.instanceId),
    ...(me.zones.library[0] ? [me.zones.library[0]] : []),
  ];
  for (const id of castable) {
    const card = g.cards[id]!;
    const data = g.cardData[card.cardId];
    const land = /\bLand\b/.test(data?.faces?.[0]?.typeLine ?? data?.typeLine ?? "");
    if (card.zone === "hand" || card.zone === "library" || card.zone === "exile" || (card.zone === "graveyard" && land && !!graveyardPlayOption(g, card, playerId))) {
      if (land || data?.faces?.some((f) => /\bLand\b/.test(f.typeLine))) landVariants(ctx, card);
    }
    if (!land || data?.faces?.some((f) => !/\bLand\b/.test(f.typeLine))) castVariants(ctx, card);
    if (card.zone === "hand") specialActions(ctx, card);
  }
  // Capacités activées : permanents qu'il contrôle, cartes de son cimetière et de sa main, commandant (ninjutsu).
  const sources = [
    ...g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield).filter((id) => g.cards[id]!.controllerId === playerId),
    ...me.zones.graveyard,
    ...me.zones.hand,
    ...me.zones.command,
  ];
  for (const id of sources) activationVariants(ctx, g.cards[id]!);
  // Retourner face visible une créature face cachée (702.37e), déverrouiller une porte (709.5e).
  for (const id of me.zones.battlefield) {
    const c = g.cards[id]!;
    if (c.faceDown && c.controllerId === playerId) {
      offer(ctx, { type: "turnFaceUp", cardId: id });
      for (const choice of me.zones.hand) offer(ctx, { type: "turnFaceUp", cardId: id, choice });
    }
    offer(ctx, { type: "unlockDoor", cardId: id, door: 0 });
    offer(ctx, { type: "unlockDoor", cardId: id, door: 1 });
  }
}

function landVariants(ctx: Ctx, card: CardInstance): void {
  const data = ctx.g.cardData[card.cardId];
  const faces = data?.faces && data.faces.length > 1 ? data.faces.map((_, i) => i) : [undefined];
  for (const face of faces) {
    const base: GameAction = { type: "playLand", cardId: card.instanceId, ...(face !== undefined ? { face } : {}) };
    offer(ctx, base);
    offer(ctx, { ...base, untap: true } as GameAction);
  }
}

function specialActions(ctx: Ctx, card: CardInstance): void {
  const text = oracleOf(ctx.g, card);
  const id = card.instanceId;
  if (/\bForetell\b/.test(text)) offer(ctx, { type: "foretell", cardId: id });
  if (/\bPlot\b/.test(text)) offer(ctx, { type: "plot", cardId: id });
  if (/\bSuspend X\b/.test(text)) for (let x = 1; x <= Math.min(4, availableManaUpperBound(ctx.g, ctx.playerId)); x++) offer(ctx, { type: "suspend", cardId: id, x });
  else if (/\bSuspend\b/.test(text)) offer(ctx, { type: "suspend", cardId: id });
  if (/\b(Morph|Megamorph|Disguise)\b/.test(text)) offer(ctx, { type: "castMorph", cardId: id });
  if (/\bMiracle\b/.test(text)) offer(ctx, { type: "revealMiracle", cardId: id });
}

type Cast = Extract<GameAction, { type: "castSpell" }>;

/** Les façons de lancer cette carte : face, coût (normal, alternatif, mot-clé, rétrospective…), X, kicker, modes, cibles. */
function castVariants(ctx: Ctx, card: CardInstance): void {
  const { g, playerId } = ctx;
  const data = g.cardData[card.cardId];
  if (!data) return;
  const text = oracleOf(g, card);
  const faces = data.faces && data.faces.length > 1 ? data.faces.map((_, i) => i) : [undefined];
  // Façons de payer : un essai sans cible ni X (refus « Choisis… » attendus) ne dit pas si la façon existe ; on garde la liste courte par les mots-clés.
  const ways: Partial<Cast>[] = [{}];
  if (card.zone === "graveyard") {
    ways.length = 0;
    for (const kind of ["flashback", "disturb", "escape", "aftermath"] as const) ways.push({ graveyardCast: kind });
    // Permissions données par un permanent (Underworld Breach, Lurrus…) : le lancer normal depuis le cimetière.
    ways.push({});
  }
  if (/\bEvoke\b/.test(text)) ways.push({ evoke: true });
  if (/\bKicker\b|\bMultikicker\b/.test(text)) ways.push({ kicked: true });
  for (const [alt, re] of Object.entries(ALT_KEYWORDS_SIMPLES)) if (re.test(text)) ways.push({ castAlt: alt as Cast["castAlt"] });
  // Henzie : le blitz donné (X compris dans la valeur de mana).
  if (blitzDonne(g, playerId, data.faces?.[0]?.typeLine ?? data.typeLine ?? "", data.faces?.[0]?.manaCost ?? data.manaCost ?? "", 9)) ways.push({ castAlt: "blitz", ...(ALT_KEYWORDS_SIMPLES.blitz.test(text) ? { grantedCost: true } : {}) });
  // Sneak, mayhem, freerunning, web-slinging : coût imprimé, puis coût donné par un permanent, si la condition tient maintenant.
  for (const kind of ALT_KEYWORDS) {
    if ((card.zone === "graveyard" && !altKeywordFromGraveyard(g, playerId, card, card.faceIndex, kind)) || altKeywordError(g, playerId, card, kind)) continue;
    altKeywordCosts(g, playerId, card, card.faceIndex, kind).slice(0, 2).forEach((_, rang) => ways.push({ castAlt: kind, ...(rang > 0 ? { grantedCost: true } : {}) }));
  }
  if (/rather than pay (this spell's|its) mana cost/i.test(text)) ways.push({ alternative: true });
  if (/\bFuse\b/.test(text)) ways.push({ fuse: true });

  // Toxic Deluge : « As an additional cost to cast this spell, pay X life » : X hors du coût de mana (#578).
  // Skeletal Scrying, Firestorm : « exile / discard X cards » de même, X borné par les cartes qui restent (petites valeurs).
  const objetsX = coutSupplementaireEnX(spellEffectsOf(g, card)?.additionalCosts) && !/\{X\}/.test(data.manaCost ?? "");
  const lifeX = !!spellEffectsOf(g, card)?.payLifeX || objetsX;
  const hasX = lifeX || /\{X\}/.test(data.manaCost ?? "") || (data.faces ?? []).some((f) => /\{X\}/.test(f.manaCost ?? ""));
  // Permanent à X : X petit et non nul (0 ne montre rien) ; éphémère ou rituel : toutes les valeurs jusqu'à 16.
  const permanentX = hasX && RE_TYPE_PERMANENT_NON_TERRAIN.test(data.typeLine ?? "");
  const xs = hasX
    ? lifeX
      ? Array.from({ length: Math.max(0, Math.min(objetsX ? 3 : 5, g.players[playerId]!.life - 1)) }, (_, i) => i + 1)
      : permanentX
      ? Array.from({ length: Math.min(3, availableManaUpperBound(g, playerId)) }, (_, i) => i + 1)
      : Array.from({ length: Math.min(16, availableManaUpperBound(g, playerId)) + 1 }, (_, i) => i)
    : [undefined];

  let budget = ctx.limit;
  for (const face of faces) {
    for (const way of ways) {
      const faceIndex = face ?? card.faceIndex;
      // Kicker (702.33g) : les cibles dépendent du kicker payé ou non.
      const kick = { kicked: !!way.kicked, kickCount: way.kicked ? 1 : 0 };
      const effects = spellEffectsOf(g, card, faceIndex, way.alternative ?? false, false, kick);
      const spec = effects?.modes;
      const modeLists: (number[] | undefined)[] = [undefined];
      if (spec && modesAtCast(effects)) {
        modeLists.length = 0;
        const max = modesMax(modesDuLanceur(g, spec, card, playerId), controlsCommander(g, playerId), kick.kicked);
        modeLists.push(...subsets(spec.list.map((_, i) => i), Math.max(1, spec.min), max, ctx.limit, ctx).filter((l) => !spec.entwine || l.length <= spec.max || l.length === spec.list.length));
      }
      for (const modes of modeLists) {
        const flat = effects && modes ? kickerEffects(flattenModes(effects, modes), kick) : effects;
        let specs = ciblesDeLActivateur(flat?.targets ?? []);
        // Aura (303.4a) et mutation (702.140a) : la cible se choisit en lançant le sort.
        if (!flat) {
          const typeLine = data.faces?.[faceIndex]?.typeLine ?? data.typeLine;
          const aura = auraTarget(typeLine, data.faces?.[faceIndex]?.oracleText ?? data.oracleText);
          // Animate Dead : « Enchant creature card in a graveyard » (#578).
          if (aura?.permanent || aura?.player || aura?.graveyard) specs = [aura];
        }
        if (way.castAlt === "mutate") specs = [mutateTarget()];
        // Kicker {X} (Verdeloth, Thieving Skydiver) : X se choisit seulement si le kicker est payé, petit et non nul.
        const kickX = !!way.kicked && !hasX && /\{X\}/.test(kickerInfo(data, faceIndex)?.mana ?? "");
        // Monastery Raid : X est dans le coût de course libre, pas dans le coût de mana.
        const altMana = coutMotCle(g, playerId, card, way, faceIndex)?.mana;
        const altX = altMana !== undefined && !hasX && /\{X\}/.test(altMana);
        for (const x of altMana !== undefined && !lifeX && !/\{X\}/.test(altMana) ? [undefined] : kickX || altX ? Array.from({ length: Math.min(3, availableManaUpperBound(g, playerId)) }, (_, i) => i + 1) : xs) {
          const seqs = targetSequences(ctx, expand(g, specs, playerId), playerId, card.instanceId, x);
          for (const targets of seqs) {
            const action: Cast = {
              type: "castSpell",
              cardId: card.instanceId,
              ...(face !== undefined ? { face } : {}),
              ...way,
              ...(x !== undefined ? { x } : {}),
              ...(modes ? { modes } : {}),
              ...(targets.length > 0 ? { targets } : {}),
            };
            costVariants(ctx, card, flat, action);
            if (--budget <= 0) {
              ctx.complete = false;
              return;
            }
          }
        }
      }
    }
  }
}

/** Le coût de sneak, mayhem, freerunning ou web-slinging que paie ce lancer. */
function coutMotCle(g: GameState, playerId: PlayerId, card: CardInstance, action: Partial<Cast>, faceIndex: number): AltKeywordCost | undefined {
  return isAltKeyword(action.castAlt) ? altKeywordCosts(g, playerId, card, faceIndex, action.castAlt)[action.grantedCost ? 1 : 0] : undefined;
}

/** Coûts supplémentaires d'un sort : sacrifier ou engager un permanent (choix parmi les siens), sinon le sort tel quel. */
function costVariants(ctx: Ctx, card: CardInstance, effects: ReturnType<typeof spellEffectsOf>, action: Cast): void {
  const { g, playerId } = ctx;
  const mine = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield).filter((id) => g.cards[id]!.controllerId === playerId && id !== card.instanceId);
  // Sneak, web-slinging : la créature à renvoyer (une variante par créature), puis les autres coûts du sort.
  const motCle = action.altPay ? undefined : coutMotCle(g, playerId, card, action, action.face ?? card.faceIndex);
  if (motCle && motCle.parts.length > 0) {
    for (const altPay of paiementsAltPay(g, playerId, card, motCle.parts, ctx.limit)) costVariants(ctx, card, effects, { ...action, altPay });
    return;
  }
  // Tegwyll's Scouring hors vitesse de rituel : engager les créatures volantes qui donnent le flash (les premières qui conviennent).
  const flash = flashTapNeeded(g, playerId, card, action.face ?? card.faceIndex ?? 0);
  if (flash && !action.flashTap) {
    const flashTap = mine.filter((id) => !g.cards[id]!.tapped && matchesPermanent(g, g.cards[id]!, { ...flash.filter, controller: "you" }, playerId)).slice(0, flash.count);
    if (flashTap.length === flash.count) costVariants(ctx, card, effects, { ...action, flashTap });
    return;
  }
  // Sephara : coût alternatif « engager N créatures dégagées » : les N premières qui conviennent (pas toutes les combinaisons).
  if (action.alternative && effects?.alternativeTap) {
    const { filter, count } = effects.alternativeTap;
    const altTap = mine.filter((id) => !g.cards[id]!.tapped && matchesPermanent(g, g.cards[id]!, filter, playerId)).slice(0, count);
    if (altTap.length === count) offer(ctx, { ...action, altTap });
    return;
  }
  // Sort de permanent (Goremand) : pas d'effets de sort, le coût est lu sur le texte imprimé (comme `castSpell`).
  const faceData = g.cardData[card.cardId]?.faces?.[action.face ?? card.faceIndex] ?? g.cardData[card.cardId];
  const printed = effects ? null : printedAdditionalCost(faceData?.oracleText ?? "");
  const sacrificeFilter = effects?.sacrifice ?? printed?.sacrifice;
  if (sacrificeFilter) {
    for (const sacrifice of mine.filter((id) => matchesPermanent(g, g.cards[id]!, sacrificeFilter, playerId))) offer(ctx, { ...action, sacrifice });
    return;
  }
  const tapFilter = effects?.tapCost ?? printed?.tapCost;
  if (tapFilter) {
    for (const tapCost of mine.filter((id) => !g.cards[id]!.tapped && matchesPermanent(g, g.cards[id]!, tapFilter, playerId))) offer(ctx, { ...action, tapCost });
    return;
  }
  // Thrill of Possibility : « discard a card » seul est lu par `discardCost`, pas par `additionalCosts`.
  if (effects?.discardCost || printed?.discard) {
    for (const discardCost of g.players[playerId]!.zones.hand.filter((id) => id !== card.instanceId)) offer(ctx, { ...action, discardCost });
    return;
  }
  // Kicker à coût composé : ses coûts s'ajoutent à ceux du texte.
  const kickerExtra = action.kicked ? kickerInfo(g.cardData[card.cardId], action.face ?? 0)?.extra : undefined;
  const additional = [...(effects?.additionalCosts ?? printed?.additional ?? []), ...(kickerExtra ?? []), ...(action.graveyardCast === "flashback" && !action.grantedCost ? flashbackCompose(faceData?.oracleText ?? "")?.extra ?? [] : []), ...(action.graveyardCast ? [] : coutsDeLaPermission(g, card, playerId, action.face ?? 0))];
  if (additional.length) {
    // Coûts supplémentaires (défausse, exil, sacrifice de plusieurs permanents, renvoi en main…) : les cartes à choisir
    // pour chaque coût (la variante « payer le mana à la place » quand elle existe, puis quelques choix de cartes).
    ctx.complete = false;
    if (additional.some((c) => c.orMana)) offer(ctx, { ...action, extraCosts: additional.map(() => ({ mana: true })) });
    const choices = additional.map((cost) => additionalCostChoices(ctx, card, cost, mine, action.x));
    // Produit borné (un choix par coût, dans l'ordre).
    let combos: NonNullable<Cast["extraCosts"]>[] = [[]];
    for (const options of choices) combos = combos.flatMap((c) => options.map((o) => [...c, o])).slice(0, ctx.limit);
    for (const extraCosts of combos) offer(ctx, { ...action, extraCosts });
  }
  offer(ctx, action);
}

/** Les choix de cartes possibles pour un coût supplémentaire (borné par `ctx.limit`) : exiler, défausser, renvoyer, sacrifier, engager, révéler. */
function additionalCostChoices(ctx: Ctx, card: CardInstance, cost: AdditionalCost, mine: CardInstanceId[], x = 0): { cards?: CardInstanceId[]; mana?: boolean; option?: number }[] {
  const { g, playerId } = ctx;
  const me = g.players[playerId]!;
  // Un coût en X multiplie déjà les coups par ses valeurs : trois choix de cartes par valeur suffisent (Channeled Force : X, joueur et créature visés).
  const limite = "count" in cost && cost.count === "X" ? Math.min(3, ctx.limit) : ctx.limit;
  const pick = (pool: CardInstanceId[], n: number) => subsets(pool, n, n, limite, ctx).map((cards) => ({ cards }));
  // « Discard X cards » : le X de l'action.
  const nombre = (n: number | "X" | "any" | undefined) => (n === "X" ? x : n === "any" ? 1 : n ?? 1);
  switch (cost.kind) {
    case "exileGraveyard":
      return pick(me.zones.graveyard.filter((id) => id !== card.instanceId && (!cost.types || cost.types.some((t) => new RegExp(`\\b${t}\\b`, "i").test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? ""))) && (!cost.color || (g.cardData[g.cards[id]!.cardId]?.colors ?? []).includes(cost.color))), nombre(cost.count));
    case "discard":
      if (cost.random) return [{}];
      return pick(me.zones.hand.filter((id) => id !== card.instanceId && (!cost.land || /\bLand\b/.test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "")) && (!cost.colors || cost.colors.some((k) => (g.cardData[g.cards[id]!.cardId]?.colors ?? []).includes(k))) && (!cost.cardType || new RegExp(`\\b${cost.cardType}\\b`, "i").test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? ""))), nombre(cost.count));
    case "bounce":
    case "sacrificeMany":
      // « Any number » : le bot n'en sacrifie qu'un seul (ou aucun).
      if (cost.kind === "sacrificeMany" && cost.count === "any") return [{ cards: [] }, ...pick(mine.filter((id) => matchesPermanent(g, g.cards[id]!, cost.filter, playerId)), 1)];
      return pick(mine.filter((id) => matchesPermanent(g, g.cards[id]!, cost.filter, playerId)), nombre(cost.count));
    case "exileHand":
      // March of Otherworldly Light : le bot exile au plus une carte (ou aucune).
      return [{ cards: [] }, ...pick(me.zones.hand.filter((id) => id !== card.instanceId && (!cost.color || (g.cardData[g.cards[id]!.cardId]?.colors ?? []).includes(cost.color))), 1)];
    case "tapMany":
      if (cost.count === "any") return [{ cards: [] }];
      return pick(mine.filter((id) => !g.cards[id]!.tapped && matchesPermanent(g, g.cards[id]!, cost.filter, playerId)), cost.count);
    case "reveal":
      return pick(me.zones.hand.filter((id) => new RegExp(`\\b${cost.subtype}\\b`).test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "") && (!cost.incolore || (id !== card.instanceId && (g.cardData[g.cards[id]!.cardId]?.colors ?? []).length === 0))).sort((a, b) => (cost.incolore ? (g.cardData[g.cards[b]!.cardId]?.manaValue ?? 0) - (g.cardData[g.cards[a]!.cardId]?.manaValue ?? 0) : 0)), 1);
    case "exilePermanent":
      return pick(mine.filter((id) => matchesPermanent(g, g.cards[id]!, cost.filter, playerId)), 1);
    case "blight":
      return pick(mine.filter((id) => isCreature(g, g.cards[id]!)), 1);
    case "choice":
      // Chaque option, avec son rang (`option`) : les choix de cartes de cette option.
      return cost.options.flatMap((o, option) => additionalCostChoices(ctx, card, o, mine, x).map((c) => ({ ...c, option })));
    case "behold":
    case "beholdExile":
      return pick([...mine, ...me.zones.hand].filter((id) => id !== card.instanceId && typeLineHasCreatureType(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "", g.cardData[g.cards[id]!.cardId]?.oracleText ?? "", cost.subtype)), 1);
    case "payMana":
      return cost.waterbend ? engagementsMaitriseEau(g, playerId, manaGenerique(cost.mana, x)).map((cards) => ({ cards })) : [{}];
    case "payLife":
      return [{}];
    // Coûts facultatifs : le bot ne les paie pas (jamais proposés ici).
    case "collectEvidence":
    case "tapPower":
      return [];
  }
}

/** Maîtrise de l'eau (701.67) : ne rien engager, ou engager jusqu'à `max` artefacts et créatures, les moins forts d'abord. */
function engagementsMaitriseEau(g: GameState, playerId: PlayerId, max: number, exclude?: CardInstanceId): CardInstanceId[][] {
  const force = (c: CardInstance) => (isCreature(g, c) ? creatureStats(g, c).power : 0);
  const pool = engageablesMaitriseEau(g, playerId, exclude).sort((a, b) => force(a) - force(b)).slice(0, max);
  return pool.length > 0 ? [[], pool.map((c) => c.instanceId)] : [[]];
}

/** Preuves (701.59) : un seul choix, les cartes les plus chères du cimetière jusqu'à la valeur demandée (le moins de cartes possible) ; aucun si le cimetière ne suffit pas. */
function preuvesMinimales(g: GameState, playerId: PlayerId, n: number, exclude: CardInstanceId): CardInstanceId[][] {
  const valeur = (id: CardInstanceId) => g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0;
  const out: CardInstanceId[] = [];
  let total = 0;
  for (const id of g.players[playerId]!.zones.graveyard.filter((k) => k !== exclude).sort((a, b) => valeur(b) - valeur(a))) {
    if (total >= n) break;
    out.push(id);
    total += valeur(id);
  }
  return total >= n ? [out] : [];
}

/** Les choix de `n` objets ; un coût « ensemble » (un de chaque couleur, noms différents) ne garde que ceux qui le paient. */
function ensembles(ctx: Ctx, pool: CardInstanceId[], n: number, ensemble: EnsembleDeCout | undefined): CardInstanceId[][] {
  if (!ensemble) return subsets(pool, n, n, ctx.limit, ctx);
  return subsets(pool, n, n, 500, ctx).filter((ids) => ensembleConvient(ctx.g, ensemble, ids.map((id) => ctx.g.cards[id]!), ctx.playerId)).slice(0, ctx.limit);
}

type Activate = Extract<GameAction, { type: "activateAbility" }>;

/** Les activations possibles d'une carte : chaque capacité (hors mana), X, cibles et choix des coûts. */
function activationVariants(ctx: Ctx, card: CardInstance): void {
  const { g, playerId } = ctx;
  if (card.faceDown) return;
  let abilities;
  try {
    abilities = abilitiesOfCard(g, card).activated;
  } catch {
    return;
  }
  const mine = g.turnOrder.flatMap((pid) => g.players[pid]!.zones.battlefield).filter((id) => g.cards[id]!.controllerId === playerId);
  abilities.forEach((ability, index) => {
    if (ability.mana) return;
    if (ability.zone === "battlefield" ? card.zone !== "battlefield" && !(ability.aussiCimetiere && card.zone === "graveyard") : card.zone !== ability.zone && !(ability.commandZone && card.zone === "command")) return;
    const base: Activate = { type: "activateAbility", cardId: card.instanceId, index };
    // Un premier essai sans rien de plus : écarte vite une capacité hors timing ou déjà utilisée.
    const quick = tryAction(g, { actorId: ctx.actorId, action: base });
    if (!quick.ok && !/^(Choisis|Cible|Il faut|Valeur de X|X ne|Au plus)/.test(quick.error)) return;
    const { cost } = ability;
    // Choix des coûts, pour un X donné (« Sacrifice X Squirrels » : X objets).
    const choixDesCouts = (x: number): Partial<Activate>[] => {
      const costChoices: Partial<Activate>[][] = [];
      if (cost.sacrifice) {
        const n = cost.sacrificeX ? x : cost.sacrificeCount ?? 1;
        const pool = mine.filter((id) => matchesPermanent(g, g.cards[id]!, filtreASacrifier(g, card, cost, playerId)!, playerId) && !(id === card.instanceId && (cost.sacrificeOther || cost.sacrificeSelf || cost.exileSelf)));
        costChoices.push(ensembles(ctx, pool, n, cost.sacrificeEnsemble).map(([first, ...rest]) => ({ ...(first ? { sacrifice: first } : {}), ...(rest.length ? { sacrifices: rest } : {}) })));
      }
      if (cost.discardCards && !cost.discardRandom && !cost.discardHand) {
        const n = cost.discardCards;
        const hand = g.players[playerId]!.zones.hand.filter((id) => id !== card.instanceId && (!cost.discardMvX || (g.cardData[g.cards[id]!.cardId]?.manaValue ?? 0) === x));
        costChoices.push(ensembles(ctx, hand, n, cost.discardEnsemble).map((discard) => ({ discard })));
      }
      if (cost.discardX) {
        const hand = g.players[playerId]!.zones.hand.filter((id) => id !== card.instanceId);
        costChoices.push(subsets(hand, x, x, ctx.limit, ctx).map((discard) => ({ discard })));
      }
      if (cost.revealCards) {
        const hand = g.players[playerId]!.zones.hand.filter((id) => id !== card.instanceId && matchesCardInHand(g, g.cards[id]!, cost.revealCards!.filter, playerId));
        costChoices.push(subsets(hand, x, x, ctx.limit, ctx).map((reveal) => ({ reveal })));
      }
      if (cost.exileFromGraveyard) {
        const n = cost.exileFromGraveyard.countX ? x : cost.exileFromGraveyard.count;
        const spec = { label: "", graveyard: filtreCimetiereX(cost.exileFromGraveyard.filter, x) };
        const gy = g.players[playerId]!.zones.graveyard.filter((id) => id !== card.instanceId && isLegalTarget(g, spec, { kind: "card", id }, playerId));
        const tas = cost.exileFromGraveyard.memeCimetiere ? g.turnOrder.map((j) => g.players[j]!.zones.graveyard.filter((id) => id !== card.instanceId && isLegalTarget(g, spec, { kind: "card", id }, playerId))) : [gy];
        costChoices.push(tas.flatMap((cartes) => subsets(cartes, n, n, ctx.limit, ctx)).map((exile) => ({ exile })));
      }
      // Preuves (701.59) : le moins de cartes possible.
      if (cost.evidence) costChoices.push(preuvesMinimales(g, playerId, cost.evidence, card.instanceId).map((exile) => ({ exile })));
      // Flétrir (701.68) : la créature qui survit d'abord.
      if (cost.blight) costChoices.push(creaturesAFletrir(g, playerId).sort((a, b) => creatureStats(g, b).toughness - creatureStats(g, a).toughness).slice(0, ctx.limit).map((c) => ({ blight: c.instanceId })));
      // Maîtrise de l'eau (701.67) : tout en mana, ou le plus possible en engageant ses permanents (les moins forts d'abord).
      if (cost.waterbend) costChoices.push(engagementsMaitriseEau(g, playerId, manaGenerique(cost.waterbend, x), cost.tap ? card.instanceId : undefined).map((tap) => (tap.length ? { tap } : {})));
      if (cost.exileToGraveyard) {
        const spec = { label: "", exiledOfOpponent: true };
        const ex = Object.values(g.cards).filter((c) => c.zone === "exile" && isLegalTarget(g, spec, { kind: "card", id: c.instanceId }, playerId)).map((c) => c.instanceId);
        costChoices.push(ex.slice(0, 4).map((id) => ({ exile: [id] })));
      }
      if (cost.lieeAuCimetiere) {
        const spec = { label: "", exiledWithSource: { faceCachee: true as const, ...(cost.lieeAuCimetiere.types.length > 0 ? { types: cost.lieeAuCimetiere.types } : {}) } };
        const ex = Object.values(g.cards).filter((c) => c.zone === "exile" && isLegalTarget(g, spec, { kind: "card", id: c.instanceId }, playerId, card.instanceId)).map((c) => c.instanceId);
        costChoices.push(ex.slice(0, 4).map((id) => ({ exile: [id] })));
      }
      if (cost.tapOthers) {
        const { filter } = cost.tapOthers;
        const count = cost.tapOthers.countX ? x : cost.tapOthers.count;
        const pool = mine.filter((id) => ((!cost.tap && !cost.tapOthers!.another) || id !== card.instanceId) && !g.cards[id]!.tapped && matchesPermanent(g, g.cards[id]!, filter, playerId));
        costChoices.push(subsets(pool, count, count, ctx.limit, ctx).map((tap) => ({ tap })));
      }
      // Tekuthal, O'aka : les marqueurs à retirer, un élément par marqueur ; les combinaisons identiques (même permanent, même sorte) ne comptent qu'une fois.
      if (cost.removeCountersAmong) {
        const { filter, kind, kinds, other, single, soi } = cost.removeCountersAmong;
        const count = cost.removeCountersAmong.countX ? x : cost.removeCountersAmong.count;
        const pool = mine
          .filter((id) => (!soi || id === card.instanceId) && !(other && id === card.instanceId) && matchesPermanent(g, g.cards[id]!, filter, playerId))
          .flatMap((id) => Object.entries(g.cards[id]!.counters).filter(([k, n]) => n > 0 && (!kind || k === kind) && (!kinds || kinds.includes(k))).flatMap(([k, n]) => Array.from({ length: Math.min(n, count) }, () => ({ id, kind: k }))));
        const seen = new Set<string>();
        const picks: { id: CardInstanceId; kind: string }[][] = [];
        for (const set of subsets(pool, count, count, ctx.limit * 4, ctx)) {
          const key = set.map((p) => `${p.id}|${p.kind}`).sort().join(",");
          if (seen.has(key) || (single && new Set(set.map((p) => p.id)).size > 1)) continue;
          seen.add(key);
          picks.push(set);
          if (picks.length >= ctx.limit) break;
        }
        costChoices.push(picks.map((counters) => ({ counters })));
      }
      if (cost.crew !== undefined) costChoices.push(crewChoices(ctx, card, cost.crew).map((crew) => ({ crew })));
      return product(costChoices, ctx.limit, ctx).map((parts) => Object.assign({}, ...parts) as Partial<Activate>);
    };
    const objetX = coutEnX(cost) && !cost.energyX;
    const hasX = (/\{X\}/.test(cost.mana ?? "") && cost.xDe === undefined) || cost.loyaltyX || cost.energyX;
    const xs = hasX ? Array.from({ length: Math.min(16, Math.max(availableManaUpperBound(g, playerId), card.counters.loyalty ?? 0, g.players[playerId]!.counters.energy ?? 0)) + 1 }, (_, i) => i) : objetX ? [1, 2, 3, 4, 0] : [undefined];
    const specs = expand(g, ciblesDeLActivateur(ability.effects.targets), playerId);
    let budget = ctx.limit;
    const costsFixes = objetX ? null : choixDesCouts(0);
    for (const x of xs) {
      // « Remove X counters from ~ » : pas plus que la source n'en porte.
      if (cost.removeCounter?.any && (x ?? 0) > (card.counters[cost.removeCounter.kind] ?? 0)) continue;
      const costs = costsFixes ?? choixDesCouts(x ?? 0);
      if (costs.length === 0) continue;
      for (const targets of targetSequences(ctx, specs, playerId, card.instanceId, x)) {
        for (const c of costs) {
          offer(ctx, { ...base, ...c, ...(x !== undefined ? { x } : {}), ...(targets.length ? { targets } : {}) });
          if (--budget <= 0) {
            ctx.complete = false;
            return;
          }
        }
      }
    }
  });
}

/** Équipages possibles : les ensembles minimaux de créatures dégagées dont la force suffit. */
function crewChoices(ctx: Ctx, vehicle: CardInstance, crew: number): CardInstanceId[][] {
  const { g, playerId } = ctx;
  const needed = crewCost(g, vehicle, crew);
  const pool = g.players[playerId]!.zones.battlefield
    .map((id) => g.cards[id]!)
    .filter((c) => c.instanceId !== vehicle.instanceId && !c.tapped && isCreature(g, c) && !grantedTo(g, c).keywords.includes(CANT_CREW))
    .map((c) => ({ id: c.instanceId, power: crewPower(g, c, creatureStats(g, c).power) }))
    .filter((c) => c.power > 0);
  const out: CardInstanceId[][] = [];
  for (const set of subsets(pool, 1, pool.length, ctx.limit * 4, ctx)) {
    const total = set.reduce((n, c) => n + c.power, 0);
    // Minimal : retirer n'importe laquelle ferait passer sous le seuil.
    if (total >= needed && set.every((c) => total - c.power < needed)) out.push(set.map((c) => c.id));
    if (out.length >= ctx.limit) break;
  }
  return out;
}

// --- Combat --------------------------------------------------------------------------------------

/**
 * Attaques : pour chaque créature qui peut attaquer, ne pas attaquer ou attaquer l'un des joueurs ou planeswalkers
 * / batailles attaquables. Toutes les combinaisons quand elles tiennent dans `limit`, sinon une sélection
 * structurée (aucune, toutes vers chaque cible, chaque créature seule vers chaque cible, toutes sauf une).
 */
function attackChoices(ctx: Ctx): void {
  const { g, playerId } = ctx;
  const attackers = g.players[playerId]!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => c.controllerId === playerId && canAttackFree(g, c));
  const defenders: { defender: PlayerId; permanent?: CardInstanceId }[] = [];
  for (const pid of g.turnOrder) {
    if (pid === playerId || g.players[pid]!.hasConceded || g.teams.some((t) => t.includes(pid) && t.includes(playerId))) continue;
    defenders.push({ defender: pid });
    for (const id of g.players[pid]!.zones.battlefield) {
      const type = g.cardData[g.cards[id]!.cardId]?.typeLine ?? "";
      if (/\b(Planeswalker|Battle)\b/.test(type)) defenders.push({ defender: pid, permanent: id });
    }
  }
  // Les batailles protégées par un adversaire (310.5) : le moteur valide.
  for (const pid of g.turnOrder) {
    for (const id of g.players[pid]!.zones.battlefield) {
      const c = g.cards[id]!;
      if (c.protectorId && c.protectorId !== playerId && !defenders.some((d) => d.permanent === id)) defenders.push({ defender: c.protectorId, permanent: id });
    }
  }
  type Attack = { cardId: CardInstanceId; defender: PlayerId; permanent?: CardInstanceId };
  const imposee = attaqueImposee(g, g.players[playerId]!);
  if (imposee) offer(ctx, { type: "declareAttackers", attackers: imposee });
  const options = attackers.map((a) => [null, ...defenders.map((d) => ({ cardId: a.instanceId, ...d }))] as (Attack | null)[]);
  const total = options.reduce((n, o) => n * o.length, 1);
  const combos: (Attack | null)[][] = [];
  if (total <= ctx.limit) combos.push(...product(options, ctx.limit, ctx));
  else {
    ctx.complete = false;
    combos.push(attackers.map(() => null));
    defenders.forEach((_, d) => {
      combos.push(options.map((o) => o[d + 1]!));
      attackers.forEach((_, i) => combos.push(options.map((o, j) => (j === i ? o[d + 1]! : null))));
      attackers.forEach((_, i) => combos.push(options.map((o, j) => (j === i ? null : o[d + 1]!))));
    });
  }
  for (const combo of combos) offer(ctx, { type: "declareAttackers", attackers: combo.filter((a): a is Attack => a !== null) });
}

/** Blocages : chaque créature dégagée bloque un attaquant qui la menace, ou rien. Même borne que les attaques. */
function blockChoices(ctx: Ctx): void {
  const { g } = ctx;
  const combat = g.combat!;
  // Master Warcraft : le défenseur dont on choisit les blocages n'est pas forcément soi.
  const playerId = blocageAFaire(g, ctx.playerId) ?? ctx.playerId;
  const pour = playerId !== ctx.playerId ? { pour: playerId } : {};
  const attackers = Object.keys(combat.attackers).filter((id) => g.cards[id]?.zone === "battlefield").map((id) => g.cards[id]!);
  const blockers = g.players[playerId]!.zones.battlefield
    .map((id) => g.cards[id]!)
    .filter((c) => c.controllerId === playerId && isCreature(g, c) && !c.tapped && !cantBlock(g, c));
  type Block = { cardId: CardInstanceId; attackerId: CardInstanceId };
  const options = blockers.map((b) => {
    const singles = attackers.filter((a) => canBlockFree(g, b, a)).map((a) => [{ cardId: b.instanceId, attackerId: a.instanceId }]);
    // « can block an additional creature » (509.1a) : les groupes d'attaquants aussi (tous essayés jusqu'à quatre, sinon le plus grand).
    const limit = singles.length > 1 ? Math.min(blockLimit(g, b), singles.length) : 1;
    const groups = limit < 2 ? [] : singles.length > 4 ? [singles.slice(0, limit).flat()] : Array.from({ length: 1 << singles.length }, (_, mask) => singles.filter((_, k) => mask & (1 << k)).flat()).filter((x) => x.length > 1 && x.length <= limit);
    return [null, ...singles, ...groups] as (Block[] | null)[];
  });
  const total = options.reduce((n, o) => n * o.length, 1);
  const combos: (Block[] | null)[][] = [];
  if (total <= ctx.limit) combos.push(...product(options, ctx.limit, ctx));
  else {
    ctx.complete = false;
    combos.push(blockers.map(() => null));
    // Chaque bloqueur seul sur chaque attaquant, puis chaque attaquant bloqué par tous ceux qui le peuvent.
    options.forEach((o, i) => o.slice(1).forEach((b) => combos.push(options.map((_, j) => (j === i ? b : null)))));
    for (const a of attackers) combos.push(options.map((o) => o.find((b) => b?.[0]!.attackerId === a.instanceId) ?? null));
  }
  for (const combo of combos) offer(ctx, { type: "declareBlockers", blocks: combo.flatMap((b) => b ?? []), ...pour });
  if (pour.pour) offer(ctx, { type: "declareBlockers", blocks: requiredBlocks(g, playerId).blocks, ...pour });
}

/**
 * Répartition des blessures d'un attaquant (510.1c-d) : la proposition du moteur, et pour chaque ordre des
 * bloqueurs, les blessures mortelles dans cet ordre puis le reste au dernier (ou au joueur, avec piétinement).
 */
function damageChoices(ctx: Ctx, attackerId: CardInstanceId): void {
  const { g } = ctx;
  const split = g.combat!.damageSplit?.[attackerId];
  if (split) offer(ctx, { type: "assignCombatDamage", attackerId, blockers: split.blockers, defender: split.defender });
  const attacker = g.cards[attackerId]!;
  const power = Math.max(0, creatureStats(g, attacker).power);
  const attacks = g.combat!.attackers[attackerId] !== undefined;
  const blockerIds = attacks ? blockersOf(g.combat, attackerId) : attackersBlockedBy(g, attackerId);
  const trample = attacks && (split ? split.defender !== undefined : false);
  for (const order of permutations(blockerIds, ctx.limit, ctx)) {
    let left = power;
    const blockers: Record<CardInstanceId, number> = {};
    for (const id of order) {
      const c = g.cards[id]!;
      const lethal = Math.max(0, creatureStats(g, c).toughness - (c.damage ?? 0));
      const dealt = Math.min(left, lethal);
      blockers[id] = dealt;
      left -= dealt;
    }
    if (trample) offer(ctx, { type: "assignCombatDamage", attackerId, blockers, defender: left });
    if (order.length > 0) {
      const last = order[order.length - 1]!;
      offer(ctx, { type: "assignCombatDamage", attackerId, blockers: { ...blockers, [last]: blockers[last]! + left }, ...(trample ? { defender: 0 } : {}) });
    }
  }
}
