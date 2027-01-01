/**
 * Master Warcraft : « You choose which creatures attack this turn. » Au début de la déclaration, le joueur désigné choisit le groupe complet des
 * attaquants ; le joueur actif choisit ensuite qui chacun attaque et paie les coûts (508.1a-b). Un coût d'attaque n'est jamais obligatoire
 * (508.1d) : s'il le refuse, un nouveau groupe est demandé.
 */
import { quiChoisitLesAttaques } from "./combat-choisi.js";
import { canAttack, canAttackFree, cantAttackPlayer } from "./combat.js";
import { isActivePlayer } from "./modes.js";
import { verifierAttaque } from "./verifier-attaque.js";
import { cardName, log } from "./reducer-divers.js";
import { permanentDefender } from "./reducer-combat.js";
import { forcedAttackFor, forcedPlayerAttackFor, lesPlusRiches } from "./reducer-tour.js";
import { ActionError } from "./reducer-types.js";
import { activePlayers } from "./reducer-verification.js";
import { askReplacementChoice } from "./replacement.js";
import { attackTaxPerCreature, combatDuties, goadersOf } from "./statics.js";
import { ATTACKS_EACH_COMBAT } from "./text.js";
import type { CardInstance, CardInstanceId, GameState, PlayerId, PlayerState } from "./types.js";

export type Attaque = { cardId: CardInstanceId; defender: PlayerId; permanent?: CardInstanceId };

/** Répartitions essayées au plus avant de juger un groupe illégal. */
const ESSAIS = 400;

/** Ce que cette créature peut attaquer sans rien payer, ses obligations d'abord. */
function ciblesLibres(g: GameState, c: CardInstance): Attaque[] {
  if (!canAttackFree(g, c)) return [];
  const foes = g.turnOrder.filter((id) => !g.players[id]!.hasConceded && !isActivePlayer(g, id));
  const joueurs = foes.filter((f) => !cantAttackPlayer(g, c, f) && attackTaxPerCreature(g, f, false, c) === 0).map((f): Attaque => ({ cardId: c.instanceId, defender: f }));
  const permanents = g.turnOrder.flatMap((id) => g.players[id]!.zones.battlefield).flatMap((id): Attaque[] => {
    const d = permanentDefender(g, g.cards[id]!);
    return d !== null && foes.includes(d) && !cantAttackPlayer(g, c, d, id) && attackTaxPerCreature(g, d, true, c) === 0 ? [{ cardId: c.instanceId, defender: d, permanent: id }] : [];
  });
  const force = forcedAttackFor(g, c.controllerId, c.instanceId)?.instanceId;
  const joueur = forcedPlayerAttackFor(g, c.instanceId);
  const riches = lesPlusRiches(g, c);
  const provocateurs = goadersOf(g, c);
  const rang = (a: Attaque) => (force && a.permanent === force ? 0 : !a.permanent && a.defender === joueur ? 1 : !a.permanent && riches.includes(a.defender) ? 2 : !provocateurs.includes(a.defender) ? 3 : 4) + (a.permanent && a.permanent !== force ? 5 : 0);
  return [...joueurs, ...permanents].sort((a, b) => rang(a) - rang(b));
}

/** Une déclaration légale où ces créatures, et elles seules, attaquent ; `null` s'il n'y en a pas. */
export function trouverAttaque(g: GameState, actor: PlayerState, ids: CardInstanceId[]): Attaque[] | null {
  const options = ids.map((id) => ciblesLibres(g, g.cards[id]!));
  if (options.some((o) => o.length === 0)) return null;
  const legale = (a: Attaque[]): boolean => {
    try {
      verifierAttaque(g, actor, a);
      return true;
    } catch (e) {
      if (e instanceof ActionError) return false;
      throw e;
    }
  };
  // D'abord chaque créature vers sa cible préférée, puis décalées (limites par défenseur), puis toutes les répartitions.
  const largeur = Math.max(1, ...options.map((o) => o.length));
  for (const pas of [0, 1]) {
    for (let k = 0; k < largeur; k++) {
      const a = options.map((o, i) => o[(k + pas * i) % o.length]!);
      if (legale(a)) return a;
    }
  }
  const rangs = options.map(() => 0);
  for (let essai = 0; essai < ESSAIS; essai++) {
    const a = options.map((o, i) => o[rangs[i]!]!);
    if (legale(a)) return a;
    let i = 0;
    while (i < rangs.length && ++rangs[i]! >= options[i]!.length) rangs[i++] = 0;
    if (i === rangs.length) break;
  }
  return null;
}

/** Celles du groupe choisi qui peuvent encore attaquer sans rien payer. */
function libresDuGroupe(g: GameState): CardInstanceId[] {
  return (g.combat?.attaqueChoisie?.ids ?? []).filter((id) => g.cards[id]?.zone === "battlefield" && ciblesLibres(g, g.cards[id]!).length > 0);
}

/** L'attaque que le groupe choisi impose au joueur actif (sans payer de taxe), ou `null` si personne d'autre n'a choisi. */
export function attaqueImposee(g: GameState, actor: PlayerState): Attaque[] | null {
  if (!g.combat?.attaqueChoisie || g.combat.attackersDeclared) return null;
  return trouverAttaque(g, actor, libresDuGroupe(g)) ?? [];
}

/** Le plus petit groupe légal connu, proposé d'office : les créatures obligées d'attaquer (508.1d) ; `null` si aucun n'est trouvé. */
export function groupeConseille(g: GameState, actor: PlayerState, libres: CardInstance[]): CardInstanceId[] | null {
  if (trouverAttaque(g, actor, [])) return [];
  const obliges = libres
    .filter((c) => combatDuties(g, c).has(ATTACKS_EACH_COMBAT) || goadersOf(g, c).length > 0 || !!forcedAttackFor(g, actor.id, c.instanceId) || !!forcedPlayerAttackFor(g, c.instanceId) || lesPlusRiches(g, c).length > 0)
    .map((c) => c.instanceId);
  for (let n = obliges.length; n > 0; n--) if (trouverAttaque(g, actor, obliges.slice(0, n))) return obliges.slice(0, n);
  for (const id of obliges) if (trouverAttaque(g, actor, [id])) return [id];
  // « Can't attack alone » : une créature obligée peut avoir besoin d'une autre.
  for (const c of libres) if (!obliges.includes(c.instanceId) && trouverAttaque(g, actor, [...obliges, c.instanceId])) return [...obliges, c.instanceId];
  return null;
}

/** Demande au joueur désigné le groupe des attaquants. Sans effet si le joueur actif choisit lui-même. */
export function choisirLesAttaquants(g: GameState): void {
  const combat = g.combat;
  const par = quiChoisitLesAttaques(g);
  const actor = activePlayers(g)[0];
  if (!combat || combat.attackersDeclared || !par || !actor) return;
  const refus = combat.attaqueChoisie?.refus ?? [];
  const possibles = activePlayers(g).flatMap((p) => p.zones.battlefield).map((id) => g.cards[id]!).filter((c) => canAttack(g, c) && !refus.includes(c.instanceId));
  const libres = possibles.filter((c) => ciblesLibres(g, c).length > 0);
  const conseil = groupeConseille(g, actor, libres);
  // Aucun groupe légal trouvé : le joueur actif déclare lui-même, le moteur vérifie.
  if (!conseil) {
    delete combat.attaqueChoisie;
    return;
  }
  let ids: CardInstanceId[] = [];
  for (;;) {
    const restantes = possibles.filter((c) => !ids.includes(c.instanceId));
    const legal = !!trouverAttaque(g, actor, ids.filter((id) => libres.some((c) => c.instanceId === id)));
    if (restantes.length === 0 && legal) break;
    const suivante = conseil.find((id) => !ids.includes(id));
    const pick = askReplacementChoice(par, `Tu choisis les attaquants de ${actor.name}${ids.length > 0 ? ` (déjà : ${ids.map((id) => cardName(g, g.cards[id]!)).join(", ")})` : ""}${legal ? "" : " ; ce groupe ne peut pas encore attaquer légalement"}`, [
      ...restantes.map((c) => ({ id: c.instanceId, cardId: c.instanceId, label: cardName(g, c) })),
      ...(legal ? [{ id: "fini", label: ids.length === 0 ? "Aucune créature n'attaque" : "C'est tout" }] : []),
      ...(ids.length > 0 ? [{ id: "recommencer", label: "Recommencer le choix" }] : []),
    ], !legal && suivante ? suivante : legal ? "fini" : "recommencer");
    if (pick === "fini") break;
    if (pick === "recommencer") ids = [];
    else ids.push(pick);
  }
  combat.attaqueChoisie = { par, ids, ...(refus.length > 0 ? { refus } : {}) };
  log(g, par, ids.length > 0 ? `${g.players[par]!.name} choisit les attaquants de ${actor.name} : ${ids.map((id) => cardName(g, g.cards[id]!)).join(", ")}.` : `${g.players[par]!.name} choisit qu'aucune créature de ${actor.name} n'attaque.`);
  if (ids.length === 0) combat.attackersDeclared = true;
}

/**
 * La déclaration du joueur actif respecte-t-elle le groupe choisi ? Lève une erreur sinon. Rend faux quand il laisse de côté une créature qui ne
 * peut attaquer qu'en payant : un nouveau groupe vient d'être demandé, rien n'est encore déclaré.
 */
export function respecteLeGroupe(g: GameState, actor: PlayerState, attackers: Attaque[]): boolean {
  const combat = g.combat!;
  const choisie = combat.attaqueChoisie;
  if (!choisie) return true;
  const par = g.players[choisie.par]!.name;
  const intruse = attackers.find((a) => !choisie.ids.includes(a.cardId));
  if (intruse) throw new ActionError(`${par} choisit les attaquants ce tour-ci : ${cardName(g, g.cards[intruse.cardId]!)} n'attaque pas.`);
  const absentes = choisie.ids.filter((id) => !attackers.some((a) => a.cardId === id) && g.cards[id]?.zone === "battlefield" && canAttack(g, g.cards[id]!));
  if (absentes.length === 0) return true;
  const libres = libresDuGroupe(g);
  const due = absentes.find((id) => libres.includes(id));
  if (due) {
    // Une créature du groupe partie pour payer un coût peut avoir rendu le reste illégal : le joueur actif fait alors au mieux.
    if (!trouverAttaque(g, actor, libres)) return true;
    throw new ActionError(`${par} choisit les attaquants ce tour-ci : ${cardName(g, g.cards[due]!)} doit attaquer.`);
  }
  log(g, actor.id, `${actor.name} ne paie pas pour que ${absentes.map((id) => cardName(g, g.cards[id]!)).join(", ")} attaque : ${par} choisit un nouveau groupe.`);
  combat.attaqueChoisie = { ...choisie, refus: [...(choisie.refus ?? []), ...absentes] };
  choisirLesAttaquants(g);
  return false;
}

/** Une créature du groupe choisi que le joueur actif n'a pas encore déclarée et qui doit attaquer. */
export function attaquantDu(g: GameState): CardInstance | undefined {
  if (!g.combat?.attaqueChoisie || g.combat.attackersDeclared) return undefined;
  const id = libresDuGroupe(g)[0];
  return id ? g.cards[id] : undefined;
}
