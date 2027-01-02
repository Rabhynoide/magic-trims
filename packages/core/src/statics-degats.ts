import { withReadOnlyLayers } from "./layers.js";
import { editCardOf } from "./etat-copie.js";
import { askReplacementChoice, resolveReplacements, type Replacement } from "./replacement.js";
import { areTeammates } from "./modes.js";
import { applyDamageOp, damageOpLabel, type DamageModify, type DamagePrevent } from "./damage-modify.js";
import { blockedBy, colorsOf, creatureStats, isCreature, playerProtectedFrom, protectedFrom, protectedFromObject } from "./combat.js";
import type { CardInstance, DamagePrevention, DamageRedirect, GameState, LastKnown, PlayerId } from "./types.js";
import type { ChosenSource, PermanentFilter } from "./effects-types.js";
import { typeLineOf } from "./statics-restrictions.js";
import { matchesPermanent } from "./statics-types.js";
import { hasCreatureType, typeLineHasCreatureType } from "./statics-couts.js";
import { battlefield, commandObjectsOf, staticsOf, staticsOfKind, staticsOfOrEmblem } from "./statics-acces.js";
import { staticConditionHolds } from "./statics-conditions.js";
import { countValue, matchesFilter } from "./statics-comptage.js";
import { memeNomQue, nomsDeCarte } from "./statics-noms.js";
import { controls } from "./statics-mots-cles.js";

/** Actions du moteur appelées depuis un remplacement (installées par `reducer-degats.ts`, pour éviter un cycle d'imports). */
export const damageHooks: { mill?: (g: GameState, playerId: PlayerId, n: number, note: string) => void } = {};

/** D'où viennent des blessures : pour les effets qui les modifient. */
export interface DamageSource {
  controllerId: PlayerId;
  /** Un éphémère ou un rituel (Pyromancer's Swath). */
  spell: boolean;
  /** La créature qui inflige des blessures de combat. */
  creature?: CardInstance;
  combat: boolean;
  /** Couleurs de la source (pour la protection). */
  colors?: string[];
  /** Le permanent source (ou le sort), pour les déclencheurs « deals damage ». */
  sourceId?: string;
  /** 615.12 : « The damage can't be prevented » (Combust, Pinpoint Avalanche). */
  unpreventable?: boolean;
  /** Lava Burst : « … or dealt instead to another permanent or player » : ces blessures ne sont pas redirigées. */
  sansRedirection?: boolean;
  /** 608.2h / 113.7a : la source (capacité d'un permanent) a quitté le champ de bataille : ses caractéristiques telles qu'elle y était. */
  lastKnown?: LastKnown;
}


/** 608.2h / 113.7a : la dernière information connue de la source d'une capacité (sur la pile) qui a quitté le champ de bataille depuis la naissance de la capacité ; sinon `undefined` (la source est lue telle qu'elle est). */
export function sourceLastKnown(g: GameState, obj: CardInstance | undefined): LastKnown | undefined {
  const ab = obj?.ability;
  if (!ab || ab.sourceMoves === undefined) return undefined;
  const src = g.cards[ab.sourceId];
  if (!src || (src.zone === "battlefield" && (src.moves ?? 0) === ab.sourceMoves)) return undefined;
  return src.lastKnown?.moves === ab.sourceMoves ? src.lastKnown : undefined;
}


/** Les blessures viennent-elles d'une créature (permanent ou capacité d'une créature) ? */
export function isCreatureSource(g: GameState, source: DamageSource): boolean {
  const c = source.creature ?? (source.sourceId ? g.cards[source.sourceId] : undefined);
  const perm = c?.ability ? g.cards[c.ability.sourceId] : c;
  return !!perm && !source.spell && /\bCreature\b/.test(typeLineOf(g, perm));
}


/** 609.7b / 615.9 : l'objet a-t-il les propriétés demandées pour une source choisie (une des couleurs, un des types) ? */
export function chosenSourceMatches(g: GameState, card: CardInstance, spec: { colors?: string[]; types?: string[]; creatureType?: string; filter?: PermanentFilter }): boolean {
  if (spec.filter && (card.zone !== "battlefield" || !matchesPermanent(g, card, spec.filter, card.controllerId))) return false;
  if (spec.creatureType && !hasCreatureType(g, card, spec.creatureType)) return false;
  if (spec.colors?.length && !colorsOf(g, card).some((c) => spec.colors!.includes(c))) return false;
  if (spec.types?.length && !spec.types.some((t) => new RegExp(`\\b${t}\\b`).test(typeLineOf(g, card)))) return false;
  return true;
}


/** « of the chosen color / type » (Story Circle) : le choix du permanent source (`chosenType`) devient une propriété de la source choisie ; `null` si aucun choix n'est connu. */
export function resolveChosenSource(g: GameState, spec: ChosenSource, from: CardInstance): { colors?: string[]; types?: string[]; creatureType?: string; filter?: PermanentFilter } | null {
  const { chosen, ...rest } = spec;
  if (!chosen) return rest;
  const pick = from.chosenType ?? (from.ability ? g.cards[from.ability.sourceId]?.chosenType : undefined);
  if (!pick) return null;
  return chosen === "color" ? { ...rest, colors: [pick] } : { ...rest, creatureType: pick };
}


/** Une prévention jusqu'à la fin du tour s'applique-t-elle à ces blessures (615) ? Toutes ses conditions doivent tenir. */
export function preventionApplies(g: GameState, p: DamagePrevention, source: DamageSource, target: { player?: PlayerId; card?: CardInstance }): boolean {
  if (p.tantQueReste?.some((x) => g.cards[x.id]?.zone !== "battlefield" || (g.cards[x.id]!.moves ?? 0) !== x.moves)) return false;
  if (p.remaining !== undefined && p.remaining <= 0) return false;
  // 615.8 : consommée par un événement, elle vaut encore pour ses autres destinataires (piétinement, blessures réparties en même temps).
  if (p.once && p.used && !(p.usedIn !== undefined && p.usedIn === g.damageEvent)) return false;
  if (p.combat && !source.combat) return false;
  if (p.noncombat && source.combat) return false;
  // Les destinataires : une seule clause suffit ; sans clause, toutes les blessures.
  if (p.toPlayers || p.planeswalkersOf || p.toAllPlayers || p.toCreatures || p.toCardIds) {
    let ok = false;
    if (target.player !== undefined) ok = !!p.toAllPlayers || !!p.toPlayers?.includes(target.player);
    const tc = target.card;
    if (tc) {
      ok =
        !!p.toCardIds?.includes(tc.instanceId) ||
        (!!p.planeswalkersOf && tc.controllerId === p.planeswalkersOf && /\bPlaneswalker\b/.test(typeLineOf(g, tc))) ||
        (!!p.toCreatures && matchesPermanent(g, tc, p.toCreatures, p.controllerId));
    }
    if (!ok) return false;
  }
  if (p.notControlledBy && source.controllerId === p.notControlledBy) return false;
  if (p.bySourceColors) {
    // 609.7 / 615 : la couleur de la source au moment des blessures (une capacité : le permanent qui en est la source ; parti : sa dernière information connue).
    const c = source.creature ?? (source.sourceId ? g.cards[source.sourceId] : undefined);
    const obj = c?.ability ? g.cards[c.ability.sourceId] : c;
    const colors = source.lastKnown?.colors ?? (obj ? colorsOf(g, obj) : (source.colors ?? []));
    if (!colors.some((col) => p.bySourceColors!.includes(col))) return false;
  }
  if (p.byChosen) {
    // 609.7a : la source choisie (permanent, ou sort) ; les capacités d'un permanent comptent comme ses blessures.
    const c = source.creature ?? (source.sourceId ? g.cards[source.sourceId] : undefined);
    const obj = c?.ability ? g.cards[c.ability.sourceId] : c;
    if (!obj || !p.byChosen.ids.includes(obj.instanceId) || !chosenSourceMatches(g, obj, p.byChosen)) return false;
  }
  if (p.bySources) {
    // Lithomancer's Focus, Repel the Abominable : toute source, sort compris (partie : sa dernière information connue, 608.2h).
    const c = source.creature ?? (source.sourceId ? g.cards[source.sourceId] : undefined);
    const obj = c?.ability ? g.cards[c.ability.sourceId] : c;
    const lki = source.creature ? undefined : source.lastKnown;
    if (p.bySources.colorless && (lki?.colors ?? (obj ? colorsOf(g, obj) : (source.colors ?? []))).length > 0) return false;
    const type = p.bySources.notType;
    if (type && (lki ? typeLineHasCreatureType(lki.typeLine, obj ? (g.cardData[obj.cardId]?.oracleText ?? "") : "", type) : !!obj && hasCreatureType(g, obj, type))) return false;
  }
  if (p.bySpellIds) {
    const c = source.sourceId ? g.cards[source.sourceId] : source.creature;
    const obj = c?.ability ? g.cards[c.ability.sourceId] : c;
    if (!obj || !p.bySpellIds.includes(obj.instanceId)) return false;
  }
  if (p.byCreatures || p.byCardIds) {
    const c = source.creature ?? (source.sourceId ? g.cards[source.sourceId] : undefined);
    const perm = c?.ability ? g.cards[c.ability.sourceId] : c;
    if (p.byCardIds && (!perm || source.spell || !p.byCardIds.includes(perm.instanceId))) return false;
    if (p.byCreatures) {
      if (!perm || source.spell || !/\bCreature\b/.test(typeLineOf(g, perm))) return false;
      if (p.byCreatures.notType && hasCreatureType(g, perm, p.byCreatures.notType)) return false;
      if (p.byCreatures.opponentsOf && (perm.controllerId === p.byCreatures.opponentsOf || areTeammates(g, perm.controllerId, p.byCreatures.opponentsOf))) return false;
      if (p.byCreatures.controlledBy && perm.controllerId !== p.byCreatures.controlledBy) return false;
      if (p.byCreatures.exceptIds?.includes(perm.instanceId)) return false;
      if (p.byCreatures.exceptFilter && matchesPermanent(g, perm, p.byCreatures.exceptFilter, p.controllerId)) return false;
      if (p.byCreatures.filter && !matchesPermanent(g, perm, p.byCreatures.filter, p.controllerId)) return false;
    }
  }
  return true;
}


/**
 * 614.9 : les redirections des capacités statiques du champ de bataille, recalculées à chaque blessure (`key` : identité stable pour 614.5).
 * Une redirection vers ou depuis le permanent attaché disparaît si la source n'est attachée à rien.
 */
export function activeDamageRedirects(g: GameState): DamageRedirect[] {
  return withReadOnlyLayers(g, () => activeDamageRedirectsIn(g));
}

function activeDamageRedirectsIn(g: GameState): DamageRedirect[] {
  const out: DamageRedirect[] = [];
  for (const pid of g.turnOrder) {
    for (const id of g.players[pid]?.zones.battlefield ?? []) {
      const c = g.cards[id];
      if (!c || c.faceDown) continue;
      staticsOf(g, c).forEach((st, i) => {
        if (st.kind !== "damageRedirect" || (st.when && !staticConditionHolds(g, st.when, c))) return;
        const { to, by, dest, combat } = st.spec;
        if (by?.chosenColor && !c.chosenType) return;
        const attached = c.attachedTo && g.cards[c.attachedTo]?.zone === "battlefield" ? c.attachedTo : undefined;
        if ((to?.attached || dest.attached) && !attached) return;
        const toCardIds = [...(to?.self ? [c.instanceId] : []), ...(to?.attached ? [attached!] : [])];
        out.push({
          key: `static:${c.instanceId}:${i}`,
          sourceName: g.cardData[c.cardId]?.name ?? c.cardId,
          controllerId: c.controllerId,
          ...(combat ? { combat: true } : {}),
          ...(to?.you ? { toPlayers: [c.controllerId] } : {}),
          ...(to?.opponents ? { toOpponentsOf: c.controllerId } : {}),
          ...(toCardIds.length ? { toCardIds } : {}),
          ...(to?.permanents ? { permanentsOf: c.controllerId } : {}),
          ...(to?.creatures ? { creaturesOf: c.controllerId } : {}),
          ...(by?.self ? { byCardIds: [c.instanceId] } : {}),
          ...(by?.filter ? { byFilter: by.filter } : {}),
          ...(by?.spellTypes ? { bySpellTypes: by.spellTypes } : {}),
          ...(by?.chosenColor ? { byColor: c.chosenType! } : {}),
          dest: dest.self ? { card: c.instanceId } : dest.attached ? { card: attached! } : dest.you ? { player: c.controllerId } : dest.sourceController ? { sourceController: true } : dest.victimController ? { victimController: true } : { source: true },
        });
      });
    }
  }
  return out;
}


/** 614.9 : la redirection s'applique-t-elle à ces blessures (destinataire, source, combat, bouclier pas épuisé) ? */
export function redirectApplies(g: GameState, r: DamageRedirect, source: DamageSource, victim: { player?: PlayerId; card?: CardInstance }): boolean {
  if (r.remaining !== undefined && r.remaining <= 0) return false;
  if (r.once && r.used) return false;
  if (r.combat && !source.combat) return false;
  if (r.toPlayers || r.toOpponentsOf !== undefined || r.toCardIds || r.permanentsOf !== undefined || r.creaturesOf !== undefined) {
    let ok = false;
    const p = victim.player;
    if (p !== undefined) ok = !!r.toPlayers?.includes(p) || (r.toOpponentsOf !== undefined && p !== r.toOpponentsOf && !areTeammates(g, p, r.toOpponentsOf));
    const vc = victim.card;
    if (vc) {
      ok =
        vc.zone === "battlefield" &&
        (!!r.toCardIds?.includes(vc.instanceId) || (r.permanentsOf !== undefined && vc.controllerId === r.permanentsOf) || (r.creaturesOf !== undefined && vc.controllerId === r.creaturesOf && isCreature(g, vc)));
    }
    if (!ok) return false;
  }
  const c = source.creature ?? (source.sourceId ? g.cards[source.sourceId] : undefined);
  const perm = c?.ability ? g.cards[c.ability.sourceId] : c;
  if (r.byChosen && (!perm || !r.byChosen.ids.includes(perm.instanceId) || !chosenSourceMatches(g, perm, r.byChosen))) return false;
  if (r.byCardIds && (!perm || !r.byCardIds.includes(perm.instanceId))) return false;
  if (r.byFilter && (!perm || source.spell || perm.zone !== "battlefield" || !matchesPermanent(g, perm, r.byFilter, r.controllerId))) return false;
  if (r.byColor && !(perm ? colorsOf(g, perm) : (source.colors ?? [])).includes(r.byColor)) return false;
  if (r.bySpellTypes && (!source.spell || !c || c.ability || !r.bySpellTypes.some((t) => new RegExp(`\\b${t}\\b`).test(typeLineOf(g, c))))) return false;
  return true;
}


/**
 * Les blessures réellement infligées après les effets de remplacement et de
 * prévention (Goldnight Castigator, Glacial Chasm, Statecraft, Nine Lives…).
 * Peut poser des marqueurs (Nine Lives) : appelé seulement sur l'état modifiable.
 */
interface ModifyDamageOptions {
  /** Effets déjà appliqués à cet événement avant une redirection (614.5 : un effet ne s'applique qu'une fois). */
  skip?: ReadonlySet<string>;
  /** Reçoit les identifiants des effets appliqués. */
  applied?: string[];
  /** 616.1f : n'appliquer que cet effet (le joueur vient de le choisir ; les autres effets, redirections comprises, sont reproposés ensuite). */
  only?: string;
  /** Avec `dryRun` : reçoit les effets qui changeraient ces blessures. */
  options?: { id: string; label: string }[];
  /** Ne rien appliquer : renvoie 1 si un effet changerait ces blessures (nombre ou effet de bord), 0 sinon. */
  dryRun?: boolean;
}

/**
 * Thorn Elemental, Zilortha : le contrôleur de cet attaquant peut lui faire assigner ses blessures de combat comme s'il n'était pas bloqué
 * (un permanent de ce joueur le permet : la créature elle-même, ou un effet « for each … you control »).
 */
export function mayAssignAsUnblocked(g: GameState, attacker: CardInstance): boolean {
  if (g.commeNonBloquees?.some((x) => x.turn === g.turn.number && (x.carte === attacker.instanceId || x.joueur === attacker.controllerId))) return true;
  return battlefield(g).some((c) =>
    staticsOfKind(g, c, "assignAsUnblocked").some((s) => {
      if (s.kind !== "assignAsUnblocked") return false;
      if (s.hote) return c.attachedTo === attacker.instanceId;
      if (s.groupe) return matchesFilter(g, attacker, s.groupe, c);
      if (s.siAttaque && !g.combat?.attackers[c.instanceId]) return false;
      return s.filter ? c.controllerId === attacker.controllerId && matchesPermanent(g, attacker, s.filter, c.controllerId) : c.instanceId === attacker.instanceId;
    }),
  );
}

export function modifyDamage(g: GameState, source: DamageSource, target: { player?: PlayerId; card?: CardInstance }, amount: number, opts: ModifyDamageOptions = {}): number {
  if (amount <= 0) return 0;
  // Le relevé des effets ne change rien à la partie : le champ de bataille n'est lu qu'une fois par blessure, pas une fois par permanent (#848).
  const releve = withReadOnlyLayers(g, () => effetsSurBlessures(g, source, target, opts));
  if (typeof releve === "number") return releve;
  const { effects, prevenues } = releve;
  // Le joueur concerné choisit l'ordre (616.1) : l'ordre qui lui est le plus favorable, tant que le choix n'est pas posé.
  const victim = target.card ? (g.cardData[target.card.cardId]?.name ?? "une carte") : (g.players[target.player!]?.name ?? "un joueur");
  const chooserId = target.player ?? target.card!.controllerId;
  const live = effects.filter((e) => !opts.skip?.has(e.id) && (opts.only === undefined || e.id === opts.only));
  if (opts.dryRun) {
    const useful = live.filter((e) => e.applies({ amount }) && (e.apply({ amount }).amount !== amount || (!!e.commit && !e.neutralCommit)));
    opts.options?.push(...useful.map((e) => ({ id: e.id, label: e.label })));
    return useful.length > 0 ? 1 : 0;
  }
  const outcome = resolveReplacements({ amount }, live, { score: (e) => e.amount, chooser: { playerId: chooserId, what: `${amount} blessure${amount > 1 ? "s" : ""} infligée${amount > 1 ? "s" : ""} à ${victim}` } });
  opts.applied?.push(...outcome.applied);
  const result = outcome.event.amount;
  const preventedTotal = prevenues();
  if (preventedTotal > 0 && target.player !== undefined) (g.events ??= []).push({ type: "damagePrevented", playerId: target.player, amount: preventedTotal });
  return result;
}

/** Les effets qui modifient ces blessures (614, 615), sans les appliquer ; un nombre quand la protection décide seule (702.16e). */
function effetsSurBlessures(g: GameState, source: DamageSource, target: { player?: PlayerId; card?: CardInstance }, opts: ModifyDamageOptions): number | { effects: Replacement<{ amount: number }>[]; prevenues: () => number } {
  // Questing Beast : les blessures de combat des créatures de ce joueur ne peuvent pas être prévenues (615.12 : les effets de
  // prévention s'appliquent quand même, sans rien prévenir, et leurs effets en plus ont lieu).
  // 615.12 : aussi « Damage can't be prevented this turn » (Flaring Pain), « The damage can't be prevented » (Combust), Excruciator.
  const unpreventableBy = (() => {
    const c = source.creature ?? (source.sourceId ? g.cards[source.sourceId] : undefined);
    const perm = c?.ability ? g.cards[c.ability.sourceId] : c;
    return !!perm && perm.zone === "battlefield" && !source.spell && staticsOfKind(g, perm, "selfDamageUnpreventable").some((s) => s.kind === "selfDamageUnpreventable");
  })();
  const unpreventable = (!!source.combat && !!source.creature && controls(g, source.creature.controllerId, "combatDamageUnpreventable")) || !!g.damageUnpreventableTurn || !!source.unpreventable || unpreventableBy || battlefield(g).some((c) => staticsOfKind(g, c, "allDamageUnpreventable").some((s) => s.kind === "allDamageUnpreventable" && (!s.combat || !!source.combat)));
  // Protection contre une couleur : les blessures de cette couleur sont prévenues (prévention complète : l'ordre ne change rien).
  if (target.card && !unpreventable) {
    const srcCard = source.creature ?? (source.sourceId ? g.cards[source.sourceId] : undefined);
    const srcPerm = srcCard?.ability ? g.cards[srcCard.ability.sourceId] : srcCard;
    if (srcPerm ? protectedFromObject(g, target.card, srcPerm, source.controllerId) : source.colors?.length && protectedFrom(g, target.card, source.colors)) {
      const id = `protection:${target.card.instanceId}`;
      if (!opts.skip?.has(id) && (opts.only === undefined || opts.only === id)) {
        opts.options?.push({ id, label: `Protection de ${g.cardData[target.card.cardId]?.name ?? "la carte"}` });
        return opts.dryRun ? 1 : 0;
      }
    }
  }
  // Chaque effet qui modifie ces blessures est un remplacement (614, 615) ; le cadre applique 616.1.
  const nm = (gg: GameState, c: CardInstance) => gg.cardData[c.cardId]?.name ?? c.cardId;
  const effects: Replacement<{ amount: number }>[] = [];
  const add = (id: string, label: string, apply: (n: number) => number, commit?: (before: number) => void, neutralCommit = false) =>
    effects.push({ id, label, applies: (e) => e.amount > 0, apply: (e) => ({ amount: apply(e.amount) }), ...(commit ? { commit: (e) => commit(e.amount) } : {}), ...(neutralCommit ? { neutralCommit } : {}) });
  // Un effet de prévention : sans effet sur le nombre de blessures si elles ne peuvent pas être prévenues.
  // Selfless Squire : le total prévenu pour un joueur (événement « damagePrevented » une fois les blessures fixées).
  let preventedTotal = 0;
  const prevent = (id: string, label: string, apply: (n: number) => number, commit?: (before: number) => void) =>
    add(id, label, unpreventable ? (n) => n : apply, (before) => {
      if (!unpreventable) preventedTotal += Math.max(0, before - apply(before));
      commit?.(before);
    }, !commit);
  // + 2 pour un éphémère ou un rituel (Pyromancer's Swath).
  if (source.spell) {
    for (const c of g.players[source.controllerId]!.zones.battlefield.map((id) => g.cards[id]!)) {
      staticsOf(g, c).forEach((s, i) => {
        if (s.kind === "spellDamageBonus") add(`spellDamageBonus:${c.instanceId}:${i}`, `${nm(g, c)} : +${s.amount} blessures`, (n) => n + s.amount);
      });
    }
  }
  // Thor : +1 pour toute autre source que contrôle son contrôleur (combat compris), vers un adversaire ou un permanent adverse.
  {
    const victim = target.player ?? target.card?.controllerId;
    if (victim !== undefined && victim !== source.controllerId && !areTeammates(g, victim, source.controllerId)) {
      const srcCard = source.creature ?? (source.sourceId ? g.cards[source.sourceId] : undefined);
      const srcPerm = srcCard?.ability ? g.cards[srcCard.ability.sourceId] : srcCard;
      for (const c of g.players[source.controllerId]!.zones.battlefield.map((id) => g.cards[id]!)) {
        staticsOf(g, c).forEach((s, i) => {
          if (s.kind === "otherSourceDamageBonus" && srcPerm?.instanceId !== c.instanceId) add(`otherSourceDamageBonus:${c.instanceId}:${i}`, `${nm(g, c)} : +${s.amount} blessure`, (n) => n + s.amount);
        });
      }
    }
  }
  // Artist's Talent : +N aux blessures non liées au combat qu'une source du contrôleur inflige à un adversaire ou à un permanent adverse.
  if (!source.combat) {
    const victim = target.player ?? target.card?.controllerId;
    if (victim !== undefined && victim !== source.controllerId) {
      for (const c of g.players[source.controllerId]!.zones.battlefield.map((id) => g.cards[id]!)) {
        staticsOf(g, c).forEach((s, i) => {
          if (s.kind === "noncombatDamageBonus") add(`noncombatDamageBonus:${c.instanceId}:${i}`, `${nm(g, c)} : +${s.amount} blessures`, (n) => n + s.amount);
        });
      }
    }
  }
  // Statecraft : rien de ce qu'inflige une créature (ou qu'on lui inflige) en combat.
  if (source.combat) {
    const protects = (playerId: PlayerId) => controls(g, playerId, "preventCombatCreatures");
    if ((source.creature && protects(source.creature.controllerId)) || (target.card && protects(target.card.controllerId) && /\bCreature\b/.test(typeLineOf(g, target.card)))) {
      prevent("preventCombatCreatures", "Prévention des blessures de combat entre créatures", () => 0);
    }
  }
  // 614.1a modifications générales : statiques `damageModify` (Furnace of Rath, Torbran…) et effets « this turn » résolus (Insult, Goblin Goliath).
  {
    const srcCard = source.creature ?? (source.sourceId ? g.cards[source.sourceId] : undefined);
    const srcPerm = srcCard?.ability ? g.cards[srcCard.ability.sourceId] : srcCard;
    const isOpp = (a: PlayerId, b: PlayerId) => a !== b && !areTeammates(g, a, b);
    const typed = (c: CardInstance, types: string[]) => types.some((t) => new RegExp(`\\b${t}\\b`).test(typeLineOf(g, c)));
    // 608.2h : une source partie du champ de bataille est jugée sur sa dernière information connue (type, couleurs, marqueurs).
    const lki = source.creature ? undefined : source.lastKnown;
    const srcTyped = (types: string[]) => !!srcPerm && (lki ? types.some((t) => new RegExp(`\\b${t}\\b`).test(lki.typeLine)) : typed(srcPerm, types));
    const srcColors = lki ? lki.colors : srcPerm ? colorsOf(g, srcPerm) : (source.colors ?? []);
    const srcCounters = lki ? lki.counters : srcPerm?.counters ?? {};
    const applies = (mod: DamagePrevent["who"], ctrl: PlayerId, holder?: CardInstance): boolean => {
      if ((mod.combat && !source.combat) || (mod.noncombat && source.combat)) return false;
      const s = mod.source;
      if (s.controller === "you" && source.controllerId !== ctrl) return false;
      if (s.controller === "notYou" && source.controllerId === ctrl) return false;
      if (s.controller === "opponents" && !isOpp(ctrl, source.controllerId)) return false;
      if (s.controller === "choisi" && (!holder?.chosenPlayers?.includes(source.controllerId) || (target.player ?? target.card?.controllerId) === source.controllerId)) return false;
      if (s.chosenColor && (!holder?.chosenType || !srcColors.includes(holder.chosenType))) return false;
      if (s.nomChoisi && !(srcPerm && nomsDeCarte(g, srcPerm).some((n) => memeNomQue(n, holder?.chosenType)))) return false;
      if (s.filter && (!srcPerm || source.spell || !matchesPermanent(g, srcPerm, s.filter, ctrl))) return false;
      if (s.self && (!holder || source.spell || srcPerm?.instanceId !== holder.instanceId)) return false;
      if (s.attached && (!holder?.attachedTo || source.spell || srcPerm?.instanceId !== holder.attachedTo)) return false;
      if (s.other && holder && srcPerm?.instanceId === holder.instanceId) return false;
      if (s.combatAvec) {
        if (!holder || !srcPerm || source.spell || !(s.combatAvec === "leBloque" ? blockedBy(g.combat, srcPerm.instanceId).includes(holder.instanceId) : blockedBy(g.combat, holder.instanceId).includes(srcPerm.instanceId))) return false;
      }
      if ("memeCouleur" in mod && mod.memeCouleur && (!target.card || target.card.instanceId === srcPerm?.instanceId || !colorsOf(g, target.card).some((x) => srcColors.includes(x)))) return false;
      if (s.withCounter && (!srcPerm || source.spell || (s.withCounter === "any" ? Object.values(srcCounters).every((n) => n <= 0) : (srcCounters[s.withCounter] ?? 0) <= 0))) return false;
      // Collective Inferno : la source a un type de créature choisi par le porteur (205.3) ; Obosh : valeur de mana impaire (202.3).
      if (s.chosenType && (!holder?.chosenType || !srcPerm || !(lki ? new RegExp(`\\b${holder.chosenType}\\b`, "i").test(lki.typeLine) : hasCreatureType(g, srcPerm, holder.chosenType)))) return false;
      if (s.oddManaValue && (!srcPerm || srcPerm.faceDown || (g.cardData[srcPerm.cardId]?.manaValue ?? 0) % 2 === 0)) return false;
      if (s.alts && !s.alts.some((a) => {
        if (a.kind === "spell" && !source.spell) return false;
        if ((a.kind === "creature" || a.kind === "planeswalker") && (!srcPerm || source.spell || !srcTyped([a.kind === "creature" ? "Creature" : "Planeswalker"]))) return false;
        if (a.colors && !srcColors.some((c) => a.colors!.includes(c))) return false;
        if (a.types && (!srcPerm || !srcTyped(a.types))) return false;
        if (a.notTypes && srcPerm && srcTyped(a.notTypes)) return false;
        return true;
      })) return false;
      const to = mod.to;
      if (!to) return true;
      if (target.player !== undefined) {
        const p = target.player;
        return to.player === "any" || (to.player === "you" && p === ctrl) || (to.player === "opponents" && isOpp(ctrl, p)) || (to.player === "enchanted" && holder?.attachedPlayer === p) || (to.player === "choisi" && !!holder?.chosenPlayers?.includes(p));
      }
      const tc = target.card;
      if (!tc || !to.card) return false;
      const k = to.card;
      if (k.types && !typed(tc, k.types)) return false;
      if (k.filter && !matchesPermanent(g, tc, k.filter, ctrl)) return false;
      if (k.other && tc.instanceId === holder?.instanceId) return false;
      if (k.controller === "you" && tc.controllerId !== ctrl) return false;
      if (k.controller === "opponents" && !isOpp(ctrl, tc.controllerId)) return false;
      if (k.controller === "choisi" && !holder?.chosenPlayers?.includes(tc.controllerId)) return false;
      if (k.self && tc.instanceId !== holder?.instanceId) return false;
      if (k.attached && (!holder || holder.attachedTo !== tc.instanceId)) return false;
      return true;
    };
    const op = (mod: DamageModify, holder?: CardInstance) => (n: number) => (mod.min !== undefined && n < mod.min ? n : applyDamageOp(mod.op, n, (mod.op.kind === "holderPower" || (mod.op.kind === "plusCompte" && mod.op.compte === "force")) && holder ? creatureStats(g, holder).power : mod.op.kind === "plusCompte" && mod.op.compte !== "force" && holder ? countValue(g, mod.op.compte, holder) : undefined));
    for (const c of battlefield(g)) {
      staticsOf(g, c).forEach((s, i) => {
        if (s.kind === "damageModify" && (!s.when || staticConditionHolds(g, s.when, c)) && applies(s.mod, c.controllerId, c)) add(`damageModify:${c.instanceId}:${i}`, `${nm(g, c)} : ${damageOpLabel(s.mod.op)}`, op(s.mod, c));
        // 615 préventions statiques générales, avec leur suite (615.5) ; `replace` : un remplacement (614.1a), qui ne dépend pas de 615.12.
        if (s.kind !== "damagePrevent" || (s.when && !staticConditionHolds(g, s.when, c)) || !applies(s.spec.who, c.controllerId, c)) return;
        const { allBut, replace, compte, parMarqueur } = s.spec;
        // Rock Hydra : des blessures simultanées de plusieurs sources ne comptent pas deux fois le même marqueur (la suite les retire après l'événement).
        const dejaPris = () => (g.preventionFollowUps ?? []).filter((f) => f.followUp.source.instanceId === c.instanceId && f.followUp.effects[0]?.type === "counterSelf").reduce((n, f) => n + f.amount, 0);
        const some = parMarqueur !== undefined ? Math.max(0, (c.counters[parMarqueur] ?? 0) - dejaPris()) : compte ? Math.max(0, countValue(g, compte, c)) : s.spec.amount;
        const max = s.spec.who.max;
        const left = (n: number) => (max !== undefined && n > max ? n : some !== undefined ? Math.max(0, n - some) : allBut !== undefined ? Math.min(n, allBut) : 0);
        const suite = s.then
          ? (before: number) => {
              const n = (before - left(before)) * (s.times ?? 1);
              if (n <= 0 || (unpreventable && !replace && !s.always)) return;
              const hit = target.card;
              (g.preventionFollowUps ??= []).push({
                followUp: { source: { ...c }, effects: s.then!, targets: hit ? [{ kind: "card", id: hit.instanceId }] : [], legal: hit ? [true] : [] },
                amount: n,
                // « that player » d'un remplacement : le joueur touché (Crumbling Sanctuary) ; sinon le contrôleur de la source.
                sourcePlayerId: replace && target.player !== undefined ? target.player : source.controllerId,
                ...(srcPerm ? { sourceCardId: srcPerm.instanceId } : {}),
                ...(replace ? { replaced: true } : {}),
              });
            }
          : undefined;
        if (replace) add(`damageReplace:${c.instanceId}:${i}`, `${nm(g, c)} : autre chose à la place des blessures`, left, suite);
        else prevent(`damagePrevent:${c.instanceId}:${i}`, `${nm(g, c)} : prévient ${some !== undefined ? `${some} blessure${some > 1 ? "s" : ""}` : allBut !== undefined ? `toutes les blessures sauf ${allBut}` : "les blessures"}`, left, suite);
      });
    }
    // Kill-Suit Cultist : « The next time damage would be dealt to target creature this turn, destroy that creature instead » (614.1a, une seule fois).
    for (const d of g.detruitesAuLieu ?? []) {
      const visee = target.card;
      if (visee?.instanceId !== d.cardId || (visee.moves ?? 0) !== d.moves) continue;
      add(`damageReplace:detruite:${d.cardId}:${d.sourceName}`, `${d.sourceName} : destruction à la place des blessures`, () => 0, (n) => {
        g.detruitesAuLieu = (g.detruitesAuLieu ?? []).filter((x) => x !== d);
        (g.preventionFollowUps ??= []).push({ followUp: { source: { ...visee, controllerId: d.controllerId }, effects: [{ type: "destroy", target: 0 }], targets: [{ kind: "card", id: visee.instanceId }], legal: [true] }, amount: n, sourcePlayerId: source.controllerId, replaced: true });
      });
    }
    (g.damageModifiers ?? []).forEach((d, i) => {
      const holder = d.sourceCardId ? g.cards[d.sourceCardId] : undefined;
      if (d.victime && (target.player ?? target.card?.controllerId) !== d.victime) return;
      if (d.byCardIds && (source.spell || !srcPerm || !d.byCardIds.includes(srcPerm.instanceId))) return;
      if (d.bySpellIds && !(srcPerm && d.bySpellIds.includes(srcPerm.instanceId))) return;
      // 614.1a « the next time … » : une seule fois (toutes les blessures du même événement comprises).
      if (d.once && d.used && !(d.usedIn !== undefined && d.usedIn === g.damageEvent)) return;
      if (applies(d.mod, d.controllerId, holder?.zone === "battlefield" ? holder : undefined)) add(`damageModifyTurn:${i}`, `${d.sourceName} : ${damageOpLabel(d.mod.op)}`, op(d.mod), d.once ? () => {
        d.used = true;
        if (g.damageEvent !== undefined) d.usedIn = g.damageEvent;
      } : undefined);
    });
  }
  // Préventions jusqu'à la fin du tour (615) : sorts et capacités résolus (Darkness, Take the Bait…).
  // 615.5 : la suite d'une prévention, mise en file avec les blessures prévenues (exécutée juste après l'événement).
  const followUp = (p: DamagePrevention, prevented: number) => {
    if (!p.followUp || prevented <= 0 || unpreventable) return;
    const c = source.creature ?? (source.sourceId ? g.cards[source.sourceId] : undefined);
    const obj = c?.ability ? g.cards[c.ability.sourceId] : c;
    if (p.followUp.from && (!obj || !chosenSourceMatches(g, obj, p.followUp.from))) return;
    (g.preventionFollowUps ??= []).push({ followUp: p.followUp, amount: prevented, sourcePlayerId: source.controllerId, ...(obj ? { sourceCardId: obj.instanceId } : {}) });
  };
  (g.damagePreventions ?? []).forEach((p, i) => {
    if (!preventionApplies(g, p, source, target)) return;
    // « Prevent the next N damage » : prévient au plus ce qu'il en reste ; l'effet s'épuise (615.12 : rien n'est consommé si les blessures ne peuvent pas être prévenues).
    if (p.remaining !== undefined) {
      prevent(`prevention:${i}`, `${p.sourceName} : prévient jusqu'à ${p.remaining} blessures`, (n) => Math.max(0, n - p.remaining!), (before) => {
        followUp(p, Math.min(before, p.remaining!));
        if (!unpreventable) p.remaining = Math.max(0, p.remaining! - before);
      });
    } else if (p.once) {
      // 615.8 : la prochaine fois seulement ; consommée seulement si des blessures sont prévenues (609.7b, 615.12).
      // Dark Sphere : la moitié prévenue est arrondie à l'inférieur ; Forcefield : tout sauf 1.
      const part = p.part;
      const reste = (n: number): number => (!part ? 0 : "half" in part ? n - Math.floor(n / 2) : Math.min(n, part.allBut));
      prevent(`prevention:${i}`, `${p.sourceName} : prévient ${part ? "une partie de ces" : "ces"} blessures (une fois)`, reste, (before) => {
        followUp(p, before - reste(before));
        if (reste(before) >= before) return;
        if (!unpreventable) {
          p.used = true;
          if (g.damageEvent !== undefined) p.usedIn = g.damageEvent;
        }
      });
    } else prevent(`prevention:${i}`, `${p.sourceName} : prévient les blessures`, () => 0, p.followUp ? (before) => followUp(p, before) : undefined);
  });
  // Préventions imprimées sur la source ou sur le destinataire (Guard Gomazoa, Fog Bank, Sevinne).
  const sourcePermanent = (() => {
    const c = source.creature ?? (source.sourceId ? g.cards[source.sourceId] : undefined);
    return c?.ability ? g.cards[c.ability.sourceId] : c;
  })();
  if (target.card) {
    staticsOf(g, target.card).forEach((s, i) => {
      if (s.kind === "preventDamage" && s.toSelf && (!s.when || staticConditionHolds(g, s.when, target.card!)) && (!s.combat || source.combat) && (!s.noncombat || !source.combat) && (!s.fromCreatures || isCreatureSource(g, source))) prevent(`preventDamageTo:${target.card!.instanceId}:${i}`, `${nm(g, target.card!)} : prévient les blessures qu'elle reçoit`, () => 0, s.removeCounter ? () => { const t = target.card!; const had = t.counters[s.removeCounter!] ?? 0; if (had > 1) t.counters[s.removeCounter!] = had - 1; else delete t.counters[s.removeCounter!]; } : s.then ? (before) => { if (before > 0 && !unpreventable) (g.preventionFollowUps ??= []).push({ followUp: { source: target.card!, effects: s.then!, targets: [], legal: [] }, amount: before, sourcePlayerId: source.controllerId }); } : undefined);
    });
  }
  if (sourcePermanent && sourcePermanent.zone === "battlefield" && !source.spell) {
    staticsOf(g, sourcePermanent).forEach((s, i) => {
      if (s.kind === "preventDamage" && s.bySelf && (!s.when || staticConditionHolds(g, s.when, sourcePermanent)) && (!s.combat || source.combat) && (!s.toCreatures || (!!target.card && isCreature(g, target.card)))) {
        const hit = target.card;
        prevent(`preventDamageBy:${sourcePermanent.instanceId}:${i}`, `${nm(g, sourcePermanent)} : prévient les blessures qu'elle inflige`, () => 0, s.shuffleTarget && hit ? () => { editCardOf(g, hit).shuffleIntoLibrary = true; } : undefined);
      }
    });
  }
  // Statiques de groupe (Crystal Barricade, Iroas…) : toute source qui en a une sur le champ de bataille.
  for (const c of battlefield(g)) {
    // Gisela : la moitié arrondie au supérieur est prévenue (il en reste la moitié arrondie à l'inférieur).
    if ((target.player !== undefined ? target.player === c.controllerId : target.card?.controllerId === c.controllerId)) {
      staticsOf(g, c).forEach((s, i) => {
        if (s.kind === "preventHalfToYours") prevent(`preventHalfToYours:${c.instanceId}:${i}`, `${nm(g, c)} : prévient la moitié des blessures (arrondie au supérieur)`, (n) => Math.floor(n / 2));
      });
    }
    staticsOf(g, c).forEach((s, i) => {
      if (s.kind !== "preventDamageGroup" || (s.when && !staticConditionHolds(g, s.when, c)) || (s.combat && !source.combat) || (s.noncombat && source.combat)) return;
      const hit =
        target.player !== undefined
          ? !!s.you && target.player === c.controllerId
          : !!target.card && !(s.others && target.card.instanceId === c.instanceId) && matchesPermanent(g, target.card, s.filter, c.controllerId);
      if (!hit) return;
      const allBut = s.allBut;
      const amount = s.amount;
      if (amount !== undefined) prevent(`preventDamageGroup:${c.instanceId}:${i}`, `${nm(g, c)} : prévient ${amount} blessure${amount > 1 ? "s" : ""}`, (n) => Math.max(0, n - amount));
      else if (allBut !== undefined) prevent(`preventDamageGroup:${c.instanceId}:${i}`, `${nm(g, c)} : prévient toutes les blessures sauf ${allBut}`, (n) => Math.min(n, allBut));
      else prevent(`preventDamageGroup:${c.instanceId}:${i}`, `${nm(g, c)} : prévient les blessures`, () => 0);
    });
    // Aura ou équipement : les blessures reçues ou infligées par la créature enchantée ou équipée.
    if (c.attachedTo && (c.attachedTo === target.card?.instanceId || c.attachedTo === sourcePermanent?.instanceId)) {
      staticsOf(g, c).forEach((s, i) => {
        if (s.kind === "preventDamageAttached" && s.saufHoteType && new RegExp(`\\b${s.saufHoteType}\\b`, "i").test(typeLineOf(g, g.cards[c.attachedTo!]!))) return;
        if (s.kind !== "preventDamageAttached" || (s.when && !staticConditionHolds(g, s.when, c)) || (s.combat && !source.combat)) return;
        if ((s.to && c.attachedTo === target.card?.instanceId) || (s.by && !source.spell && c.attachedTo === sourcePermanent?.instanceId)) {
          prevent(`preventDamageAttached:${c.instanceId}:${i}`, `${nm(g, c)} : prévient les blessures`, () => 0);
        }
      });
    }
  }
  // Undead Alchemist : les blessures de combat d'un Zombie qu'il contrôle à un joueur sont remplacées par autant de cartes meulées (614.1a).
  // Effet de remplacement (pas de prévention) : il s'applique même quand les blessures ne peuvent pas être prévenues ; le joueur touché en choisit l'ordre (616.1).
  if (source.combat && target.player !== undefined && sourcePermanent && sourcePermanent.zone === "battlefield" && !source.spell) {
    const hitId = target.player;
    for (const c of battlefield(g)) {
      staticsOf(g, c).forEach((s, i) => {
        if (s.kind !== "combatDamageToMill" || !matchesPermanent(g, sourcePermanent, s.filter, c.controllerId)) return;
        add(`combatDamageToMill:${c.instanceId}:${i}`, `${nm(g, c)} : meule à la place des blessures`, () => 0, (before) => {
          if (before > 0) damageHooks.mill?.(g, hitId, before, `${nm(g, c)} : à la place de ${before} blessure${before > 1 ? "s" : ""} de combat de ${nm(g, sourcePermanent)}`);
        });
      });
    }
  }
  if (target.player) {
    const owner = g.players[target.player]!;
    // Protection contre tout (Teferi's Protection) : toutes les blessures sont prévenues.
    if (playerProtectedFrom(g, target.player, source.controllerId, sourcePermanent)) prevent(`protection:${target.player}`, "Protection du joueur", () => 0);
    // Nothing Can Stop Me Now : les statiques d'une machination face visible protègent aussi son propriétaire (904.8).
    for (let c of [...owner.zones.battlefield.map((id) => g.cards[id]!), ...commandObjectsOf(g, owner.id)]) {
      (c.zone === "command" ? staticsOfOrEmblem(g, c) : staticsOf(g, c)).forEach((s, i) => {
        if (s.kind === "preventToYou" && (!s.when || staticConditionHolds(g, s.when, c))) {
          c = editCardOf(g, c);
          prevent(`preventToYou:${c.instanceId}:${i}`, `${nm(g, c)} : prévient les blessures`, () => 0, s.counter ? () => void (c.counters[s.counter!] = (c.counters[s.counter!] ?? 0) + 1) : undefined);
        } else if (s.kind === "doubleDamage" && !s.self) add(`doubleDamage:${c.instanceId}:${i}`, `${nm(g, c)} : blessures doublées`, (n) => n * 2);
        // Heart-Shaped Herb : prévient une partie des blessures des sources adverses.
        else if (s.kind === "preventSome" && source.controllerId !== target.player) prevent(`preventSome:${c.instanceId}:${i}`, `${nm(g, c)} : prévient ${s.amount} blessures`, (n) => Math.max(0, n - s.amount));
      });
    }
  }
  if (target.card) {
    let tc = target.card;
    // « prevent that damage and put that many +1/+1 counters on … » : « that many » = les blessures de l'événement (615.5) ; si elles ne peuvent pas être prévenues, elles sont infligées et les marqueurs sont mis quand même (615.12 ; même avis officiel pour Sekki et Polukranos).
    const addCountersInstead = (card: CardInstance, n: number) => {
      if (n <= 0) return;
      const cible = editCardOf(g, card);
      cible.counters["+1/+1"] = (cible.counters["+1/+1"] ?? 0) + n;
    };
    // Panther Habit : la créature équipée reçoit des marqueurs à la place des blessures.
    // Marqueur bouclier : prévient les blessures et se retire.
    const shields = tc.counters.shield ?? 0;
    if (shields > 0) {
      prevent(`shield:${tc.instanceId}`, "Marqueur bouclier", () => 0, () => {
        const cible = editCardOf(g, tc);
        if (shields > 1) cible.counters.shield = shields - 1;
        else delete cible.counters.shield;
      });
    }
    for (const c of battlefield(g).filter((c) => c.attachedTo === tc.instanceId)) {
      staticsOf(g, c).forEach((s, i) => {
        if (s.kind === "damageToCounters" && !s.self && /\bCreature\b/.test(typeLineOf(g, tc))) {
          prevent(`damageToCounters:${c.instanceId}:${i}`, `${nm(g, c)} : marqueurs à la place des blessures`, () => 0, (n) => addCountersInstead(tc, n));
        }
      });
    }
    staticsOf(g, tc).forEach((s, i) => {
      // Anti-Venom : ses propres blessures sont prévenues et deviennent autant de marqueurs +1/+1 (615.1a).
      if (s.kind === "damageToCounters" && s.self) prevent(`damageToCountersSelf:${tc.instanceId}:${i}`, `${nm(g, tc)} : marqueurs à la place des blessures`, () => 0, (n) => addCountersInstead(tc, n));
      if (s.kind === "doubleDamage" && s.self) add(`doubleDamageSelf:${tc.instanceId}:${i}`, `${nm(g, tc)} : blessures doublées`, (n) => n * 2);
      // Khârn : les blessures sont prévenues et un adversaire choisi par son contrôleur en prend le contrôle (appliqué par le moteur juste après).
      if (s.kind === "preventSelfGiveControl") {
        prevent(`preventSelfGiveControl:${tc.instanceId}:${i}`, `${nm(g, tc)} : prévient les blessures et change de contrôleur`, () => 0, () => {
          const foes = g.turnOrder.filter((id) => id !== tc.controllerId && !g.players[id]!.hasConceded && !areTeammates(g, id, tc.controllerId));
          if (foes.length === 0) return;
          const chosen =
            foes.length === 1
              ? foes[0]!
              : askReplacementChoice(tc.controllerId, `Quel adversaire prend le contrôle de ${nm(g, tc)} ?`, foes.map((id) => ({ id, label: g.players[id]!.name })), foes[0]!);
          tc = editCardOf(g, tc);
          tc.betrayedTo = chosen;
        });
      }
    });
  }
  return { effects, prevenues: () => preventedTotal };
}
