import { toutFletrit } from "./combat.js";
import { infecteSansPv, loyautePerdue, plafonnerPerte, pvSousZero } from "./remplacements-actifs.js";
import { editCard, editCardOf } from "./etat-copie.js";
import { noteDamageStat } from "./recap.js";
import { quiDeclareLesBlocages } from "./combat-choisi.js";
import { isActivePlayer, lifeSharers, poisonSharers, teamOf } from "./modes.js";
import { type Target } from "./effects.js";
import { autresDeLaBande, blockedBy, blockersOf, colorsOf, creatureStats, hasKeyword, totalToxic, isCreature, lethalDamage, type CombatState } from "./combat.js";
import { type CardInstance, type CardInstanceId, type GameState, type PlayerId, type PlayerState } from "./types.js";
import { attachmentsOf, emit } from "./reducer-instances.js";
import { currentTypeLine } from "./reducer-mana.js";
import { ASSIGNS_NO_DAMAGE, ASSIGNS_TOUGHNESS, ASSIGNS_TOUGHNESS_IF_GREATER } from "./text.js";
import { cantGainLife, lifeLossMultiplier, mayAssignAsUnblocked, modifyDamage, preventionApplies, type DamageSource, isChangeling, grantedTo } from "./statics.js";
import { cardName, log, names, plural, setMonarch } from "./reducer-divers.js";
import { withDamageEvent } from "./reducer-effets.js";
import { destroyLethal } from "./reducer-verification.js";
import { checkStateBasedActions } from "./reducer-joueurs.js";
import { isReplacedDamage, noteDamagedPlayer, noterBlessuresRecues, routeDamage } from "./reducer-degats.js";
import { addCounters, addPoison, avecPoseur, removeCounters } from "./reducer-marqueurs.js";
import { lifeLocked, pairedPartner } from "./reducer-permanents.js";
import { subtypesOf } from "./reducer-sorts.js";
import { askReplacementChoice } from "./replacement.js";

/** Les joueurs qui peuvent bloquer pour `playerId` (lui, ou son équipe en tours partagés). */
export function defendingSide(g: GameState, playerId: PlayerId): PlayerId[] {
  return g.settings.sharedTurns ? teamOf(g, playerId) : [playerId];
}


/** Joueurs attaqués (ou leurs coéquipiers en tours partagés) qui n'ont pas encore déclaré leurs bloqueurs. */
export function pendingBlockers(g: GameState): PlayerState[] {
  const combat = g.combat;
  if (!combat) return [];
  const attacked = new Set(
    Object.entries(combat.attackers)
      .filter(([id]) => g.cards[id]?.zone === "battlefield")
      .flatMap(([, defender]) => defendingSide(g, defender)),
  );
  return [...attacked]
    .filter((id) => !combat.blocksDeclared.includes(id))
    .map((id) => g.players[id]!)
    .filter((p) => !p.hasConceded);
}


/** Les joueurs qui doivent encore déclarer des bloqueurs : ces défenseurs, ou ceux qui choisissent à leur place (Master Warcraft). */
export function declarantsAttendus(g: GameState): PlayerState[] {
  return [...new Set(pendingBlockers(g).map((p) => quiDeclareLesBlocages(g, p.id)))].map((id) => g.players[id]!);
}


/**
 * Le joueur a déclaré ses bloqueurs (ou n'en a aucun). Quand tout le camp d'un joueur attaqué
 * l'a fait, ses attaquants non bloqués le font savoir (Coveted Jewel).
 */
export function markBlocksDeclared(g: GameState, playerId: PlayerId): void {
  const combat = g.combat!;
  combat.blocksDeclared.push(playerId);
  // « Whenever one or more creatures block » (509.1) : une seule fois, quand tous les défenseurs ont déclaré, avec tous les bloqueurs.
  const bloqueurs = Object.keys(combat.blockers);
  if (bloqueurs.length > 0 && pendingBlockers(g).length === 0) emit(g, { type: "blockersDeclared", playerId, blockers: bloqueurs });
  for (const defender of new Set(Object.values(combat.attackers))) {
    const side = defendingSide(g, defender);
    if (!side.includes(playerId) || !side.every((id) => combat.blocksDeclared.includes(id) || g.players[id]?.hasConceded)) continue;
    const unblocked = Object.entries(combat.attackers)
      .filter(([id, d]) => d === defender && onBattlefield(g, id) && !combat.blocked.includes(id))
      .map(([id]) => id);
    if (unblocked.length > 0) emit(g, { type: "unblocked", playerId: g.cards[unblocked[0]!]!.controllerId, defender, cardIds: unblocked });
  }
}


export function newCombat(): CombatState {
  return { attackersDeclared: false, attackers: {}, attackTargets: {}, blockers: {}, blocked: [], blocksDeclared: [] };
}


/** Une créature cesse d'attaquer (et de viser un planeswalker ou une bataille). */
export function removeAttacker(combat: CombatState, id: CardInstanceId): void {
  const defender = combat.attackers[id];
  if (defender) (combat.formerAttackers ??= {})[id] = defender;
  const blocked = blockedBy(combat, id);
  if (blocked.length > 0) (combat.formerBlockers ??= {})[id] = blocked;
  // Revenue au combat, ce serait un nouvel attaquant ou bloqueur (510.4).
  if (combat.firstStrikers) combat.firstStrikers = combat.firstStrikers.filter((x) => x !== id);
  delete combat.attackers[id];
  delete combat.attackTargets?.[id];
  // 702.22f : retirée du combat, elle quitte aussi sa bande.
  if (combat.bands) combat.bands = combat.bands.map((b) => b.filter((x) => x !== id)).filter((b) => b.length > 1);
}


/**
 * Bandes d'attaquants (702.22c-d) : pour chaque attaquant avec le regroupement, le joueur dit avec quels autres attaquants du même
 * joueur, planeswalker ou de la même bataille il attaque en bande. Une bande a au plus une créature sans le regroupement.
 */
export function formerLesBandes(g: GameState, playerId: PlayerId, attackers: { cardId: CardInstanceId; defender: PlayerId; permanent?: CardInstanceId }[]): void {
  const combat = g.combat!;
  const regroupe = (id: CardInstanceId) => hasKeyword(g, g.cards[id]!, "Banding");
  const cible = new Map(attackers.map((a) => [a.cardId, a.permanent ?? a.defender]));
  // Une créature qui a déjà refusé toute autre compagne n'est plus proposée.
  const closes = new Set<CardInstanceId>();
  for (const { cardId } of attackers) {
    if (!regroupe(cardId) || closes.has(cardId)) continue;
    const bande = [cardId];
    for (;;) {
      const libres = attackers.map((a) => a.cardId).filter((id) => !bande.includes(id) && !closes.has(id) && cible.get(id) === cible.get(cardId) && (regroupe(id) || bande.every(regroupe)));
      if (libres.length === 0) break;
      const nom = bande.map((id) => cardName(g, g.cards[id]!)).join(", ");
      const choix = askReplacementChoice(playerId, bande.length > 1 ? `Bande (${nom}) : ajouter une autre créature ?` : `${nom} a le regroupement : attaquer en bande avec une autre créature ? (bloquer l'une bloque toute la bande)`, [
        { id: "non", label: bande.length > 1 ? "Non, la bande est complète" : "Non, attaquer sans bande" },
        ...libres.map((id) => ({ id, label: cardName(g, g.cards[id]!), cardId: id })),
      ], "non");
      if (choix === "non") break;
      bande.push(choix);
    }
    for (const id of bande) closes.add(id);
    if (bande.length < 2) continue;
    (combat.bands ??= []).push(bande);
    log(g, playerId, `${bande.map((id) => cardName(g, g.cards[id]!)).join(", ")} attaquent en bande.`);
  }
}


/**
 * 509.4 : cette créature arrive sur le champ de bataille en bloquant `attackerId`, sans avoir été déclarée (pas de déclencheur « blocks », 509.3a).
 * 506.3e : seulement si cet attaquant attaque encore son contrôleur, l'un de ses planeswalkers ou une bataille qu'il protège.
 */
export function arriverBloquante(g: GameState, entree: CardInstance, attackerId: CardInstanceId): void {
  const combat = g.combat;
  if (!combat || combat.attackers[attackerId] !== entree.controllerId) return;
  combat.blockers[entree.instanceId] = [attackerId];
  // 509.3c, 509.3d : l'attaquant devient bloqué (une fois).
  emit(g, { type: "blockedBy", cardId: attackerId, blockerId: entree.instanceId });
  if (!combat.blocked.includes(attackerId)) {
    combat.blocked.push(attackerId);
    emit(g, { type: "blocked", cardId: attackerId });
  }
  bloquerLaBande(g, entree.instanceId, attackerId);
  log(g, null, `${cardName(g, entree)} bloque ${cardName(g, g.cards[attackerId]!)}.`);
}


/** 702.22h : chaque autre attaquant de la bande devient bloqué par ce même bloqueur (sans compter comme une déclaration, 509.3a). */
export function bloquerLaBande(g: GameState, blockerId: CardInstanceId, attackerId: CardInstanceId): void {
  const combat = g.combat!;
  for (const id of autresDeLaBande(combat, attackerId)) {
    const deja = blockedBy(combat, blockerId);
    if (deja.includes(id) || combat.attackers[id] === undefined) continue;
    combat.blockers[blockerId] = [...deja, id];
    emit(g, { type: "blockedBy", cardId: id, blockerId });
    if (combat.blocked.includes(id)) continue;
    combat.blocked.push(id);
    emit(g, { type: "blocked", cardId: id });
  }
}


/**
 * Le joueur qui répartit à la place du joueur habituel (702.22j-k) : le défenseur pour un attaquant bloqué par une créature avec le
 * regroupement, le joueur actif pour un bloqueur qui bloque une telle créature. Sinon `undefined`.
 */
function repartiteurDeBande(g: GameState, id: CardInstanceId): PlayerId | undefined {
  const regroupe = (x: CardInstanceId) => hasKeyword(g, g.cards[x]!, "Banding");
  const defenseur = g.combat!.attackers[id];
  if (defenseur !== undefined) return blockersOfAttacker(g, id).some(regroupe) ? defenseur : undefined;
  return attackersBlockedBy(g, id).some(regroupe) ? g.turn.activePlayerId : undefined;
}


/** Proposition de l'adversaire de la créature (702.22j-k) : tout à une créature qui y survit, sinon tout à la moins chère. */
function repartitionAdverse(g: GameState, id: CardInstanceId, cibles: CardInstanceId[]): { blockers: Record<CardInstanceId, number>; defender: number } {
  const power = Math.max(0, combatDamagePower(g, g.cards[id]!));
  const deathtouch = hasKeyword(g, g.cards[id]!, "Deathtouch");
  const valeur = (x: CardInstanceId) => g.cardData[g.cards[x]!.cardId]?.manaValue ?? 0;
  const choisie = cibles.find((x) => lethalDamage(g, g.cards[x]!, deathtouch) > power) ?? [...cibles].sort((a, b) => valeur(a) - valeur(b))[0];
  return { blockers: Object.fromEntries(cibles.map((x) => [x, x === choisie ? power : 0])), defender: 0 };
}


/** Le joueur qui défend un permanent attaqué : le contrôleur d'un planeswalker, le protecteur d'une bataille. */
export function permanentDefender(g: GameState, target: CardInstance): PlayerId | null {
  const type = currentTypeLine(g, target);
  if (/\bBattle\b/.test(type)) return target.protectorId ?? null;
  if (/\bPlaneswalker\b/.test(type)) return target.controllerId;
  return null;
}


export function onBattlefield(g: GameState, id: CardInstanceId): boolean {
  return g.cards[id]?.zone === "battlefield";
}


/** Blessures de combat qu'une créature assigne (510.1a) : sa force, ou son endurance si un effet le dit (Baldin, Bark of Doran). Jamais négatif. */
function combatDamagePower(g: GameState, card: CardInstance): number {
  const st = creatureStats(g, card);
  const kws = grantedTo(g, card).keywords;
  if (kws.includes(ASSIGNS_NO_DAMAGE)) return 0;
  const byToughness = kws.includes(ASSIGNS_TOUGHNESS) || (kws.includes(ASSIGNS_TOUGHNESS_IF_GREATER) && st.toughness > st.power);
  return byToughness ? st.toughness : st.power;
}


function blockersOfAttacker(g: GameState, attackerId: CardInstanceId): CardInstanceId[] {
  return blockersOf(g.combat, attackerId).filter((b) => onBattlefield(g, b));
}


/** Les attaquants que ce bloqueur bloque encore (510.1d : ni partis, ni retirés du combat). */
export function attackersBlockedBy(g: GameState, blockerId: CardInstanceId): CardInstanceId[] {
  return blockedBy(g.combat, blockerId).filter((a) => g.combat!.attackers[a] !== undefined && onBattlefield(g, a));
}


/** Qui répartit les blessures de cette créature (510.1) : le joueur attaquant pour un attaquant, son contrôleur pour un bloqueur. */
export function assignsDamageOf(g: GameState, id: CardInstanceId, playerId: PlayerId): boolean {
  const autre = g.combat?.damageAssigners?.[id];
  if (autre !== undefined) return autre === playerId || (isActivePlayer(g, autre) && isActivePlayer(g, playerId));
  return g.combat?.attackers[id] !== undefined ? isActivePlayer(g, playerId) : g.cards[id]?.controllerId === playerId;
}


/**
 * Blessures mortelles encore à assigner à ce bloqueur par un attaquant avec le piétinement (702.19b) : celles que lui assignent les
 * autres attaquants qu'il bloque, dans la même étape, comptent (une blessure d'une source avec le contact mortel suffit, 702.2c).
 * Les attaquants dont la répartition est encore attendue ne comptent pas.
 */
function lethalLeft(g: GameState, attackerId: CardInstanceId, blockerId: CardInstanceId, deathtouch: boolean): number {
  const lethal = lethalDamage(g, g.cards[blockerId]!, deathtouch);
  const combat = g.combat!;
  const pass = combat.damagePasses?.[0];
  if (!pass || lethal === 0) return lethal;
  let others = 0;
  for (const other of attackersBlockedBy(g, blockerId)) {
    if (other === attackerId || combat.damagePending?.includes(other) || !strikesInPass(g, other, pass)) continue;
    // Une créature qui n'a rien à répartir donne tout à son seul bloqueur.
    const given = combat.damageConfirmed?.includes(other) ? (combat.damageSplit?.[other]?.blockers[blockerId] ?? 0) : needsDamageAssignment(g, other, pass) ? 0 : Math.max(0, combatDamagePower(g, g.cards[other]!));
    if (given > 0 && hasKeyword(g, g.cards[other]!, "Deathtouch")) return 0;
    others += given;
  }
  return Math.max(0, lethal - others);
}


/** 510.1d : un bloqueur de plusieurs attaquants répartit ses blessures entre eux ; proposition : le létal à chacun, le reste au dernier. */
function defaultBlockerSplit(g: GameState, blockerId: CardInstanceId): { blockers: Record<CardInstanceId, number>; defender: number } {
  const card = g.cards[blockerId]!;
  if (repartiteurDeBande(g, blockerId) !== undefined) return repartitionAdverse(g, blockerId, attackersBlockedBy(g, blockerId));
  const deathtouch = hasKeyword(g, card, "Deathtouch");
  const split: Record<CardInstanceId, number> = {};
  let left = Math.max(0, combatDamagePower(g, card));
  attackersBlockedBy(g, blockerId).forEach((a, i, all) => {
    split[a] = i === all.length - 1 ? left : Math.min(left, lethalDamage(g, g.cards[a]!, deathtouch));
    left -= split[a]!;
  });
  return { blockers: split, defender: 0 };
}


/** La répartition proposée d'une créature, attaquante ou bloqueuse. */
export function proposedSplit(g: GameState, id: CardInstanceId): { blockers: Record<CardInstanceId, number>; defender: number; asUnblocked?: true } {
  return g.combat?.attackers[id] !== undefined ? defaultDamageSplit(g, id) : defaultBlockerSplit(g, id);
}


/** Répartition proposée : le létal à chaque bloqueur dans l'ordre de déclaration, le reste au dernier (ou au joueur attaqué avec le piétinement). */
function defaultDamageSplit(g: GameState, attackerId: CardInstanceId): { blockers: Record<CardInstanceId, number>; defender: number; asUnblocked?: true } {
  const attacker = g.cards[attackerId]!;
  const power = Math.max(0, combatDamagePower(g, attacker));
  const trample = hasKeyword(g, attacker, "Trample");
  const deathtouch = hasKeyword(g, attacker, "Deathtouch");
  const blockers = blockersOfAttacker(g, attackerId);
  const split: Record<CardInstanceId, number> = {};
  // Thorn Elemental, Zilortha : la proposition par défaut est « comme si elle n'était pas bloquée » (le joueur peut répartir autrement).
  if (mayAssignAsUnblocked(g, attacker)) return { blockers: Object.fromEntries(blockers.map((b) => [b, 0])), defender: power, asUnblocked: true };
  if (repartiteurDeBande(g, attackerId) !== undefined) return repartitionAdverse(g, attackerId, blockers);
  let left = power;
  blockers.forEach((b, i) => {
    const last = i === blockers.length - 1;
    const amount = last && !trample ? left : Math.min(left, lethalLeft(g, attackerId, b, deathtouch));
    split[b] = amount;
    left -= amount;
  });
  return { blockers: split, defender: trample ? left : 0 };
}


/** Pourquoi cette répartition est refusée (null si elle est valide) : règle 510.1c, sans ordre des bloqueurs. */
export function damageSplitError(g: GameState, attackerId: CardInstanceId, split: { blockers: Record<CardInstanceId, number>; defender: number }): string | null {
  const attacker = g.cards[attackerId]!;
  const power = Math.max(0, combatDamagePower(g, attacker));
  const attacks = g.combat?.attackers[attackerId] !== undefined;
  const live = attacks ? blockersOfAttacker(g, attackerId) : attackersBlockedBy(g, attackerId);
  const entries = Object.entries(split.blockers);
  if (entries.some(([b, n]) => !live.includes(b) || !Number.isInteger(n) || n < 0) || !Number.isInteger(split.defender) || split.defender < 0) {
    return `Répartition invalide : seul${attacks ? "s les bloqueurs de cet attaquant" : "s les attaquants bloqués par cette créature"} reçoivent des nombres entiers positifs.`;
  }
  const total = entries.reduce((sum, [, n]) => sum + n, 0) + split.defender;
  // 510.1c : plus aucun bloqueur, rien à assigner (sauf « as though it weren't blocked », ci-dessous).
  if (live.length === 0 && total === 0) return null;
  if (total !== power) return `Il faut répartir exactement ${power} blessure${power > 1 ? "s" : ""} (${total} réparties).`;
  // 510.1d : un bloqueur n'assigne qu'aux attaquants qu'il bloque, comme il veut.
  if (!attacks) return split.defender > 0 ? `${cardName(g, attacker)} bloque : ses blessures vont aux créatures qu'elle bloque.` : null;
  // Thorn Elemental, Zilortha : « as though it weren't blocked » : toutes les blessures au joueur ou permanent attaqué (510.1b), sans partage.
  if (split.defender > 0 && split.defender === power && entries.every(([, n]) => n === 0) && mayAssignAsUnblocked(g, attacker)) return null;
  // 702.22j : le défenseur répartit entre les bloqueurs seulement, comme il veut (même contre le piétinement).
  if (repartiteurDeBande(g, attackerId) !== undefined) return split.defender > 0 ? "Regroupement : toutes les blessures vont aux créatures qui bloquent." : null;
  if (split.defender > 0) {
    if (!hasKeyword(g, attacker, "Trample")) return `${cardName(g, attacker)} n'a pas le piétinement : tout va aux bloqueurs.`;
    const deathtouch = hasKeyword(g, attacker, "Deathtouch");
    for (const b of live) {
      if ((split.blockers[b] ?? 0) < lethalLeft(g, attackerId, b, deathtouch)) {
        return `Piétinement : il faut assigner des blessures mortelles à ${cardName(g, g.cards[b]!)} avant d'en envoyer au joueur.`;
      }
    }
  }
  return null;
}


/** 510.4 : l'étape des blessures de l'initiative est faite, une seconde étape des blessures de combat doit suivre. */
export function secondDamageStepNext(g: GameState): boolean {
  const passes = g.combat?.damagePasses;
  return g.turn.step === "combatDamage" && passes?.length === 1 && !g.combat?.damagePending?.length;
}


/**
 * Début d'une étape des blessures de combat (règle 510). Avec l'initiative ou la double initiative (510.4), il y a deux étapes :
 * d'abord ces créatures, puis, après la priorité des joueurs, les autres (et de nouveau la double initiative).
 */
export function dealCombatDamage(g: GameState): void {
  const combat = g.combat;
  if (!combat) return;
  const second = secondDamageStepNext(g);
  const attackers = Object.keys(combat.attackers).filter((id) => onBattlefield(g, id));
  if (attackers.length === 0) {
    delete combat.damagePasses;
    return;
  }
  delete combat.damagePending;
  delete combat.damageConfirmed;
  if (second) {
    log(g, null, "Seconde étape des blessures de combat (blessures normales).");
    continueCombatDamage(g);
    return;
  }
  const firstStriker = (id: CardInstanceId) => hasKeyword(g, g.cards[id]!, "First strike") || hasKeyword(g, g.cards[id]!, "Double strike");
  const participants = [...attackers, ...Object.keys(combat.blockers).filter((id) => onBattlefield(g, id))];
  const first = participants.filter(firstStriker);
  if (first.length > 0) combat.firstStrikers = first;
  combat.damagePasses = first.length > 0 ? ["first", "regular"] : ["regular"];
  continueCombatDamage(g);
}


/** La créature inflige-t-elle des blessures de combat pendant ce passage ? */
function strikesInPass(g: GameState, id: CardInstanceId, pass: "first" | "regular"): boolean {
  if (!onBattlefield(g, id)) return false;
  // 510.4 / 702.7c : l'initiative gagnée ou perdue entre les deux étapes ne change rien, seule la double initiative actuelle compte.
  const struckFirst = g.combat!.firstStrikers?.includes(id) ?? false;
  return pass === "first" ? struckFirst : !struckFirst || hasKeyword(g, g.cards[id]!, "Double strike");
}


/** Cette créature doit-elle répartir ses blessures (attaquant : plusieurs bloqueurs ou piétinement ; bloqueur : plusieurs attaquants) ? */
function needsDamageAssignment(g: GameState, attackerId: CardInstanceId, pass: "first" | "regular"): boolean {
  const combat = g.combat!;
  if (combat.attackers[attackerId] === undefined) return strikesInPass(g, attackerId, pass) && attackersBlockedBy(g, attackerId).length > 1 && combatDamagePower(g, g.cards[attackerId]!) > 0;
  if (!combat.blocked.includes(attackerId) || !strikesInPass(g, attackerId, pass)) return false;
  if (combatDamagePower(g, g.cards[attackerId]!) <= 0) return false;
  const live = blockersOfAttacker(g, attackerId).length;
  // Thorn Elemental, Zilortha : le joueur choisit s'il assigne ses blessures comme si l'attaquant n'était pas bloqué (même sans bloqueur restant).
  if (mayAssignAsUnblocked(g, g.cards[attackerId]!) && (combat.attackTargets?.[attackerId] ? onBattlefield(g, combat.attackTargets[attackerId]!) : true)) return true;
  return live > 1 || (live > 0 && repartiteurDeBande(g, attackerId) === undefined && hasKeyword(g, g.cards[attackerId]!, "Trample"));
}


/**
 * 506.4 / 800.4a : un attaquant qui attend la répartition de ses blessures mais a quitté le combat entre-temps (il a quitté le
 * champ de bataille, ou le joueur qu'il attaquait a quitté la partie) n'a plus rien à répartir. Si plus personne n'attend,
 * les blessures reprennent.
 */
export function pruneDamagePending(g: GameState): boolean {
  const combat = g.combat;
  if (!combat?.damagePending || !combat.damagePasses?.length) return false;
  const pass = combat.damagePasses[0]!;
  const still = combat.damagePending.filter((a) => (a in combat.attackers || a in combat.blockers) && onBattlefield(g, a) && needsDamageAssignment(g, a, pass));
  if (still.length === combat.damagePending.length) return false;
  for (const a of combat.damagePending) if (!still.includes(a)) delete combat.damageSplit?.[a];
  if (still.length > 0) {
    combat.damagePending = still;
    return true;
  }
  delete combat.damagePending;
  continueCombatDamage(g);
  return true;
}


/**
 * Inflige les blessures de l'étape en cours. S'arrête quand un attaquant doit répartir ses blessures
 * (règle 510.1c) : `damagePending` liste ces attaquants, avec la répartition proposée dans `damageSplit`.
 */
export function continueCombatDamage(g: GameState): void {
  const combat = g.combat;
  if (!combat) return;
  const pass = combat.damagePasses?.[0];
  if (!pass) return;
  const toAssign = (ids: CardInstanceId[]) => ids.filter((a) => onBattlefield(g, a) && !(combat.damageConfirmed ?? []).includes(a) && needsDamageAssignment(g, a, pass));
  // 510.1 : le joueur actif d'abord, pour ses attaquants, puis les défenseurs pour leurs bloqueurs.
  let needing = toAssign(Object.keys(combat.attackers));
  if (needing.length === 0) needing = toAssign(Object.keys(combat.blockers).filter((b) => combat.attackers[b] === undefined));
  if (needing.length > 0) {
    combat.damagePending = needing;
    delete combat.damageAssigners;
    for (const a of needing) {
      (combat.damageSplit ??= {})[a] = proposedSplit(g, a);
      // Un attaquant qui peut agir « comme s'il n'était pas bloqué » laisse ce choix à son contrôleur.
      const autre = combat.attackers[a] !== undefined && mayAssignAsUnblocked(g, g.cards[a]!) ? undefined : repartiteurDeBande(g, a);
      if (autre !== undefined) (combat.damageAssigners ??= {})[a] = autre;
    }
    log(g, null, `Répartition des blessures de ${names(needing.map((a) => g.players[combat.damageAssigners?.[a] ?? g.cards[a]!.controllerId]!).filter((p, i, all) => all.indexOf(p) === i))} : ${needing.map((a) => cardName(g, g.cards[a]!)).join(", ")}.`);
    return;
  }
  runDamagePass(g, pass);
  // La partie peut s'arrêter ou le combat disparaître avec ces blessures (joueur actif éliminé).
  if (g.combat !== combat || !combat.damagePasses) return;
  delete combat.damageConfirmed;
  delete combat.damageSplit;
  delete combat.damageAssigners;
  // 510.4 : les blessures normales attendent la seconde étape, après la priorité des joueurs.
  combat.damagePasses.shift();
  if (combat.damagePasses.length === 0) delete combat.damagePasses;
}


/** Le monarque au début d'un passage de blessures de combat (simultanées : le changement de monarque ne compte qu'après). */
let monarchAtDamage: PlayerId | undefined;

function runDamagePass(g: GameState, pass: "first" | "regular"): void {
  const combat = g.combat!;
  const attackers = Object.keys(combat.attackers).filter((id) => onBattlefield(g, id));
  const blockersOf = (attackerId: CardInstanceId) => blockersOfAttacker(g, attackerId);
  const strikes = (id: CardInstanceId) => strikesInPass(g, id, pass);
  {
    type Hit = { source: CardInstanceId; card?: CardInstanceId; player?: PlayerId; amount: number };
    const hits: Hit[] = [];
    for (const a of attackers) {
      if (!strikes(a)) continue;
      const power = combatDamagePower(g, g.cards[a]!);
      if (power <= 0) continue;
      const defender = combat.attackers[a]!;
      // Attaque d'un planeswalker ou d'une bataille : les blessures vont à ce permanent (rien s'il a quitté le champ de bataille).
      const targetId = combat.attackTargets?.[a];
      const toDefender = (amount: number): Hit | null =>
        targetId ? (onBattlefield(g, targetId) ? { source: a, card: targetId, amount } : null) : { source: a, player: defender, amount };
      if (!combat.blocked.includes(a)) {
        const hit = toDefender(power);
        if (hit) hits.push(hit);
        continue;
      }
      // Répartition choisie par l'attaquant si elle est encore valide (puissance, bloqueurs), sinon la proposée.
      const chosen = combat.damageSplit?.[a];
      const split = chosen && !damageSplitError(g, a, chosen) ? chosen : defaultDamageSplit(g, a);
      for (const b of blockersOf(a)) {
        const amount = split.blockers[b] ?? 0;
        if (amount > 0) hits.push({ source: a, card: b, amount });
      }
      if (split.defender > 0) {
        const hit = toDefender(split.defender);
        if (hit) hits.push(hit);
      }
    }
    for (const b of Object.keys(combat.blockers)) {
      if (!strikes(b)) continue;
      const live = attackersBlockedBy(g, b);
      const power = combatDamagePower(g, g.cards[b]!);
      if (power <= 0 || live.length === 0) continue;
      // 510.1d : un seul attaquant bloqué reçoit tout ; plusieurs, la répartition du contrôleur du bloqueur.
      const chosen = combat.damageSplit?.[b];
      const split = live.length === 1 ? { [live[0]!]: power } : (chosen && !damageSplitError(g, b, chosen) ? chosen : defaultBlockerSplit(g, b)).blockers;
      for (const a of live) if ((split[a] ?? 0) > 0) hits.push({ source: b, card: a, amount: split[a]! });
    }
    // Toutes les blessures d'un même passage sont infligées en même temps : un seul événement (615.8).
    monarchAtDamage = g.monarch;
    withDamageEvent(g, () => {
      for (const hit of ordreDePrevention(g, hits)) applyCombatHit(g, hit);
    });
    monarchAtDamage = undefined;
    // 510.4 : avant la seconde étape (initiative), toutes les actions d'état ont lieu, pas seulement les destructions.
    if (combat.damagePasses!.length > 1) checkStateBasedActions(g);
    else destroyLethal(g);
  }
}


/**
 * 615.7 : un bouclier « the next N damage » trop petit pour toutes les blessures infligées en même temps : le joueur visé (ou le contrôleur
 * du permanent visé) choisit lesquelles il prévient. Ces blessures passent les premières, le bouclier s'y use.
 */
function ordreDePrevention<H extends { source: CardInstanceId; card?: CardInstanceId; player?: PlayerId; amount: number }>(g: GameState, hits: H[]): H[] {
  let ordre = hits;
  for (const p of g.damagePreventions ?? []) {
    if (p.remaining === undefined || p.remaining <= 0) continue;
    const touchees = ordre.filter((h) => preventionApplies(g, p, combatDamageSource(g, g.cards[h.source]!), h.card ? { card: g.cards[h.card]! } : { player: h.player! }));
    if (touchees.length < 2 || touchees.reduce((n, h) => n + h.amount, 0) <= p.remaining) continue;
    const vise = touchees[0]!;
    const joueur = vise.player ?? g.cards[vise.card!]!.controllerId;
    const premieres: H[] = [];
    let reste = p.remaining;
    while (reste > 0 && premieres.length < touchees.length - 1) {
      const libres = touchees.filter((h) => !premieres.includes(h)).sort((a, b) => b.amount - a.amount);
      const id = (h: H) => `${h.source}>${h.card ?? h.player!}`;
      const cible = (h: H) => (h.card ? cardName(g, g.cards[h.card]!) : g.players[h.player!]!.name);
      const choix = askReplacementChoice(
        joueur,
        `${p.sourceName} : quelles blessures prévenir d'abord (encore ${reste}) ?`,
        libres.map((h) => ({ id: id(h), label: `${cardName(g, g.cards[h.source]!)} : ${plural(h.amount, "blessure")} à ${cible(h)}` })),
        id(libres[0]!),
      );
      const prise = libres.find((h) => id(h) === choix) ?? libres[0]!;
      premieres.push(prise);
      reste -= prise.amount;
    }
    ordre = [...premieres, ...ordre.filter((h) => !premieres.includes(h))];
  }
  return ordre;
}


function combatDamageSource(g: GameState, source: CardInstance): DamageSource {
  return { controllerId: source.controllerId, spell: false, creature: source, combat: true, colors: colorsOf(g, source) };
}


function applyCombatHit(g: GameState, hit: { source: CardInstanceId; card?: CardInstanceId; player?: PlayerId; amount: number }): void {
  const source = g.cards[hit.source]!;
  const to: Target = hit.card ? { kind: "card", id: hit.card } : { kind: "player", id: hit.player! };
  for (const piece of routeDamage(g, cardName(g, source), combatDamageSource(g, source), to, hit.amount)) {
    applyRoutedCombatHit(g, { source: hit.source, ...(piece.t.kind === "card" ? { card: piece.t.id } : { player: piece.t.id }), amount: piece.amount }, piece.skip);
  }
}


function applyRoutedCombatHit(g: GameState, hit: { source: CardInstanceId; card?: CardInstanceId; player?: PlayerId; amount: number }, skip?: ReadonlySet<string>): void {
  const source = g.cards[hit.source]!;
  const sourceName = cardName(g, source);
  const infect = hasKeyword(g, source, "Infect") || (!!hit.player && infecteSansPv(g, hit.player));
  // Prévention et blessures doublées (Statecraft, Glacial Chasm, Goldnight Castigator…).
  const applied: string[] = [];
  const modified = modifyDamage(
    g,
    combatDamageSource(g, source),
    hit.card ? { card: g.cards[hit.card] } : { player: hit.player },
    hit.amount,
    { ...(skip ? { skip } : {}), applied },
  );
  if (modified <= 0) {
    if (!applied.some(isReplacedDamage)) log(g, null, `Les blessures de ${sourceName} sont prévenues.`);
    return;
  }
  hit = { ...hit, amount: modified };
  // 120.4a : le surplus au-delà des blessures mortelles (contact mortel : 1 suffit, 702.2c), compte tenu des blessures déjà marquées.
  const struck = hit.card ? g.cards[hit.card] : undefined;
  const excess = struck && isCreature(g, struck) ? Math.max(0, hit.amount - (hasKeyword(g, source, "Deathtouch") ? Math.min(1, Math.max(0, creatureStats(g, struck).toughness - (struck.damage ?? 0))) : Math.max(0, creatureStats(g, struck).toughness - (struck.damage ?? 0)))) : 0;
  if (source.aBlesse !== (source.moves ?? 0)) editCard(g, hit.source).aBlesse = source.moves ?? 0;
  if (source.aBlesseAuCombat !== (source.moves ?? 0)) editCard(g, hit.source).aBlesseAuCombat = source.moves ?? 0;
  emit(g, { type: "damageDealt", cardId: source.instanceId, controllerId: source.controllerId, amount: hit.amount, combat: true, ...(excess > 0 ? { excess } : {}), ...(hit.card ? { targetId: hit.card } : { playerId: hit.player! }), ...(!source.faceDown ? { was: { dataId: source.cardId, faceIndex: source.faceIndex } } : {}), ...attachmentsOf(g, source) });
  if (hit.card) {
    let target = editCard(g, hit.card);
    // Planeswalker : les blessures retirent des marqueurs de loyauté ; bataille : des marqueurs de défense.
    target = editCardOf(g, target);
    if (target.hasLoyalty) removeCounters(g, target, "loyalty", loyautePerdue(g, target, hit.amount));
    target = editCardOf(g, target);
    if (target.hasDefense) target.counters["défense"] = Math.max(0, (target.counters["défense"] ?? 0) - hit.amount);
    if (isCreature(g, target) || (!target.hasLoyalty && !target.hasDefense)) {
      if (infect || hasKeyword(g, source, "Wither") || toutFletrit(g)) {
        avecPoseur(source.controllerId, () => addCounters(g, g.cards[hit.card!]!, "-1/-1", hit.amount));
      } else {
        target.damage = (target.damage ?? 0) + hit.amount;
      }
      if (isCreature(g, target)) noterBlessuresRecues(g, target, source.controllerId, hit.amount, source);
      if (isCreature(g, target) && !target.damagedBy?.includes(source.instanceId)) (target.damagedBy ??= []).push(source.instanceId);
      if (isCreature(g, target) && !target.blesseePar?.includes(source.controllerId)) target.blesseePar = [...(target.blesseePar ?? []), source.controllerId];
    }
    if (hasKeyword(g, source, "Deathtouch")) target.deathtouched = true;
    const partner = pairedPartner(g, target);
    emit(g, { type: "damaged", cardId: target.instanceId, sourceControllerId: source.controllerId, amount: hit.amount, ...(partner ? { pairedWith: partner.instanceId } : {}), first: target.lastDamagedTurn !== g.turn.number, combat: true, ...(!target.faceDown ? { was: { controllerId: target.controllerId, dataId: target.cardId, faceIndex: target.faceIndex } } : {}) });
    target.lastDamagedTurn = g.turn.number;
    log(g, null, `${sourceName} inflige ${plural(hit.amount, "blessure")} à ${cardName(g, target)}.`);
  } else if (hit.player) {
    const sharers = lifeSharers(g, hit.player).filter((p) => !p.hasConceded);
    const locked = lifeLocked(g, hit.player);
    const perte = hit.amount * lifeLossMultiplier(g, hit.player);
    const loss = infect || locked ? perte : plafonnerPerte(g, g.players[hit.player]!, perte);
    // 904.13c (Archenemy) : poison et blessures de commandant restent au joueur blessé quand l'équipe ne partage que ses points de vie.
    const counted = new Set(poisonSharers(g, hit.player).map((p) => p.id));
    for (const p of sharers) {
      if (infect) {
        if (counted.has(p.id)) addPoison(g, [p], hit.amount);
      } else if (!locked) p.life -= loss;
      if (source.isCommander && counted.has(p.id)) {
        p.commanderDamage[source.instanceId] = (p.commanderDamage[source.instanceId] ?? 0) + hit.amount;
      }
    }
    if (!infect && !locked) pvSousZero(g, g.players[hit.player]!);
    if (!infect && !locked && sharers.length > 0 && loss > 0) emit(g, { type: "lifeLoss", playerId: hit.player, amount: loss });
    // Toxique N (702.164) : le joueur blessé par cette créature au combat reçoit aussi N marqueurs poison (cumulatif).
    const toxic = totalToxic(g, source);
    const poisoned = sharers.filter((p) => counted.has(p.id));
    if (toxic > 0 && hit.amount > 0 && poisoned.length > 0) {
      addPoison(g, poisoned, toxic);
      log(g, null, `${sourceName} (toxique ${toxic}) : ${names(poisoned)} ${poisoned.length > 1 ? "reçoivent" : "reçoit"} ${plural(toxic, "marqueur poison", "marqueurs poison")}.`);
    }
    if (sharers.length > 0) emit(g, { type: "combatDamage", cardId: source.instanceId, controllerId: source.controllerId, playerId: hit.player, amount: hit.amount, ...(monarchAtDamage && monarchAtDamage === hit.player ? { wasMonarch: true } : {}) });
    // Rôder (702.76a) : les types de créature des sources qui ont infligé des blessures de combat à un joueur ce tour.
    if (sharers.length > 0 && hit.amount > 0) {
      const ctrl = g.players[source.controllerId]!;
      const known = ctrl.combatDamageTypes?.turn === g.turn.number ? ctrl.combatDamageTypes.types : [];
      const types = isChangeling(g, source) ? ["*"] : subtypesOf(currentTypeLine(g, source));
      // Course libre (702.173a) : un Assassin (ou changelin) ou un commandant, au moment des blessures.
      const libre = source.isCommander || types.includes("*") || types.includes("Assassin") || (ctrl.combatDamageTypes?.turn === g.turn.number && ctrl.combatDamageTypes.freerunning);
      ctrl.combatDamageTypes = { turn: g.turn.number, types: [...new Set([...known, ...types])], ...(libre ? { freerunning: true } : {}) };
    }
    if (sharers.length > 0 && hit.amount > 0) noteDamagedPlayer(g, source, hit.player, true);
    if (sharers.length > 0) noteDamageStat(g, sourceName, source.controllerId, hit.player, hit.amount);
    // Admiral Beckett Brass : « a player who was dealt combat damage by three or more Pirates this turn » (types de la source au moment des blessures).
    if (sharers.length > 0 && hit.amount > 0 && g.players[hit.player]) {
      const hurt = g.players[hit.player]!;
      const known = hurt.combatDamagedBy?.turn === g.turn.number ? hurt.combatDamagedBy.sources : [];
      if (!known.some((s) => s.id === source.instanceId)) {
        const types = isChangeling(g, source) ? ["*"] : subtypesOf(currentTypeLine(g, source));
        hurt.combatDamagedBy = { turn: g.turn.number, sources: [...known, { id: source.instanceId, subtypes: types, ...(/\bLegendary\b/.test(currentTypeLine(g, source)) ? { legendaire: true as const } : {}) }] };
      }
    }
    if (sharers.length > 0) emit(g, { type: "playerDamaged", playerId: hit.player, amount: hit.amount, combat: true });
    const what = infect ? plural(hit.amount, "marqueur poison", "marqueurs poison") : plural(hit.amount, "blessure");
    log(g, null, `${sourceName} inflige ${what} à ${names(sharers)}${infect ? "" : ` (${sharers[0]?.life ?? 0} PV)`}.`);
    // Monarque : le contrôleur d'une créature qui inflige des blessures de combat au monarque le devient (règle 724.2).
    if (g.monarch && sharers.some((p) => p.id === g.monarch)) setMonarch(g, source.controllerId);
    // Initiative (725.2) : le joueur dont des créatures blessent au combat celui qui l'a la prend.
    // C'est une capacité déclenchée de la désignation (« Whenever one or more creatures a player controls deal combat damage to you »),
    // une seule fois par joueur et par étape de dégâts.
    if (g.initiative && g.initiative !== source.controllerId && sharers.some((p) => p.id === g.initiative)) {
      const key = `${g.turn.number}:${g.turn.combats ?? 0}:${g.combat?.damagePasses?.length ?? 0}:${g.initiative}`;
      const marks = ((g.initiativeHitMarks ??= {}) as Record<string, string>);
      if (marks[source.controllerId] !== key) {
        marks[source.controllerId] = key;
        emit(g, { type: "initiativeHit", playerId: source.controllerId, holderId: g.initiative });
      }
    }
  }
  if (hasKeyword(g, source, "Lifelink") && (cantGainLife(g, source.controllerId) || lifeLocked(g, source.controllerId))) {
    log(g, null, `${g.players[source.controllerId]!.name} ne peut pas gagner de points de vie.`);
  } else if (hasKeyword(g, source, "Lifelink")) {
    const gainers = lifeSharers(g, source.controllerId);
    for (const p of gainers) p.life += hit.amount;
    emit(g, { type: "lifeGain", playerId: source.controllerId, amount: hit.amount });
    log(g, null, `${names(gainers)} ${gainers.length > 1 ? "gagnent" : "gagne"} ${hit.amount} PV (lien de vie).`);
  }
}


/**
 * Ninjutsu (702.49c), sournoiserie (702.190b) : la créature arrivée attaque ce qu'attaquait la créature renvoyée, sans avoir été déclarée attaquante.
 * 506.3a : un permanent qui n'est pas une créature n'attaque pas ; 506.3c : un joueur parti ou un planeswalker disparu n'est plus attaqué, la créature arrive seulement engagée.
 */
export function arriveAttaquant(g: GameState, entered: CardInstance, as: { player: PlayerId; target?: CardInstanceId }): boolean {
  if (!g.combat || entered.zone !== "battlefield" || !isCreature(g, entered) || !g.players[as.player] || g.players[as.player]!.hasConceded) return false;
  if (as.target && g.cards[as.target]?.zone !== "battlefield") return false;
  if (!isActivePlayer(g, entered.controllerId)) return false;
  g.combat.attackers[entered.instanceId] = as.player;
  if (as.target) (g.combat.attackTargets ??= {})[entered.instanceId] = as.target;
  return true;
}
