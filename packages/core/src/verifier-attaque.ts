/** Les restrictions et exigences d'attaque (508.1a-d) d'une déclaration complète. Hors de `reducer-actions-combat.ts` : lu aussi par `reducer-attaque-choisie.ts`. */
import { ATTACKS_A_PLAYER, ATTACKS_EACH_COMBAT } from "./text.js";
import { isActivePlayer } from "./modes.js";
import { goadersOf, attackTaxPerCreature, canAttackAsThoughHaste, maxOneCreature, maxAttackersOnPlayer, mayExert, epuisableUneFois, hasEnlist, combatDuties } from "./statics.js";
import { withLayerScope } from "./layers.js";
import { cantAttackAlone, canOnlyAttackAlone, canAttackFree, defenderBlocksAttack, cantAttack, cantAttackPlayer, hasKeyword, isCreature } from "./combat.js";
import { type CardInstanceId } from "./types.js";
import type { GameState, PlayerState } from "./types.js";
import type { GameAction } from "./actions.js";
import { ActionError } from "./reducer-types.js";
import { getCard, getPlayer } from "./reducer-zones.js";
import { cardName, names } from "./reducer-divers.js";
import { currentTypeLine } from "./reducer-mana.js";
import { permanentDefender } from "./reducer-combat.js";
import { attackDutyBreach, attackRequirementsObeyed, bestSingleAttack, forcedAttackFor, forcedPlayerAttackFor, goadViolationUnavoidable, lesPlusRiches, ecarteePourSeule } from "./reducer-tour.js";

type Declaration = Extract<GameAction, { type: "declareAttackers" }>["attackers"];

/** 508.1a-d : cette déclaration est-elle légale (sans parler des coûts) ? Lève une `ActionError` sinon. Lecture seule. */
export function verifierAttaque(g: GameState, actor: PlayerState, attackers: Declaration): void {
  // Vérifications en lecture seule : une portée de couches pour toutes (chaque créature est relue par chaque règle).
  withLayerScope(g, () => {
    const seen = new Set<CardInstanceId>();
    for (const { cardId, defender, permanent, exert, enlist } of attackers) {
      const card = getCard(g, cardId);
      const name = cardName(g, card);
      if (seen.has(cardId)) throw new ActionError(`${name} est déclaré deux fois.`);
      if (exert && !mayExert(g.cardData[card.cardId], card.faceIndex)) throw new ActionError(`${name} ne peut pas être épuisé en attaquant.`);
      if (exert && card.epuiseeTour === g.turn.number && epuisableUneFois(g.cardData[card.cardId], card.faceIndex)) throw new ActionError(`${name} a déjà été épuisé ce tour-ci.`);
      if (enlist !== undefined) {
        // Enrôlement (702.154a, 508.1g) : une créature dégagée que l'on contrôle, qui n'attaque pas, avec la célérité ou contrôlée depuis le début du tour.
        if (!hasEnlist(g.cardData[card.cardId], card.faceIndex)) throw new ActionError(`${name} n'a pas l'enrôlement.`);
        const other = g.cards[enlist];
        if (!other || other.zone !== "battlefield" || other.controllerId !== actor.id || !isCreature(g, other)) throw new ActionError("Enrôlement : il faut une de tes créatures.");
        if (other.instanceId === cardId) throw new ActionError("Une créature ne peut pas s'enrôler elle-même (702.154c).");
        if (other.tapped) throw new ActionError(`Enrôlement : ${cardName(g, other)} est engagé(e).`);
        if (attackers.some((a) => a.cardId === enlist)) throw new ActionError(`Enrôlement : ${cardName(g, other)} attaque déjà.`);
        if (attackers.filter((a) => a.enlist === enlist).length > 1) throw new ActionError(`Enrôlement : ${cardName(g, other)} ne peut être engagé(e) qu'une fois.`);
        if (other.summoningSick && !hasKeyword(g, other, "Haste")) throw new ActionError(`Enrôlement : ${cardName(g, other)} vient d'arriver (mal d'invocation).`);
      }
      seen.add(cardId);
      if (card.zone !== "battlefield" || !isActivePlayer(g, card.controllerId)) {
        throw new ActionError(`${name} n'est pas une de tes créatures sur le champ de bataille.`);
      }
      if (!isCreature(g, card)) throw new ActionError(`${name} n'est pas une créature.`);
      if (card.tapped) throw new ActionError(`${name} est engagé.`);
      if (card.summoningSick && !hasKeyword(g, card, "Haste") && !canAttackAsThoughHaste(g, card, permanent && /\bBattle\b/.test(currentTypeLine(g, g.cards[permanent]!)) ? null : defender)) {
        throw new ActionError(`${name} vient d'arriver : mal d'invocation.`);
      }
      if (defenderBlocksAttack(g, card)) throw new ActionError(`${name} a le défenseur et ne peut pas attaquer.`);
      if (cantAttack(g, card)) throw new ActionError(`${name} ne peut pas attaquer.`);
      const target = getPlayer(g, defender);
      if (target.hasConceded) throw new ActionError(`${target.name} a abandonné.`);
      if (isActivePlayer(g, defender)) throw new ActionError("On n'attaque pas son propre camp.");
      if (permanent) {
        const pw = g.cards[permanent];
        if (!pw || pw.zone !== "battlefield") throw new ActionError("Cette cible d'attaque n'est plus sur le champ de bataille.");
        const owner = permanentDefender(g, pw);
        if (owner === null) throw new ActionError(`${cardName(g, pw)} n'est ni un planeswalker ni une bataille : on ne peut pas l'attaquer.`);
        if (owner !== defender) throw new ActionError(`${cardName(g, pw)} est défendu(e) par ${getPlayer(g, owner).name}.`);
      }
      const forbidden = cantAttackPlayer(g, card, defender, permanent);
      if (forbidden) throw new ActionError(`${name} ne peut pas attaquer ${target.name}. ${forbidden}`);
    }
    // « ~ can't attack alone » (508.1c) : une autre créature doit aussi attaquer.
    const attaquantes = attackers.flatMap((a) => g.cards[a.cardId] ?? []);
    for (const c of attaquantes) {
      const autres = attaquantes.filter((a) => a !== c);
      if (cantAttackAlone(g, c, autres)) throw new ActionError(autres.length === 0 ? `${cardName(g, c)} ne peut pas attaquer seule.` : `${cardName(g, c)} ne peut attaquer qu'avec une autre créature du genre demandé par sa capacité.`);
    }
    // « ~ can only attack alone » (508.1c) : elle ne peut pas attaquer avec d'autres créatures.
    if (attackers.length > 1) {
      const loner = attackers.map((a) => g.cards[a.cardId]).find((c) => c && canOnlyAttackAlone(g, c));
      if (loner) throw new ActionError(`${cardName(g, loner)} ne peut attaquer que seule.`);
    }
    if (attackers.length > 1 && maxOneCreature(g, true)) throw new ActionError("Une seule créature peut attaquer à chaque combat.");
    // Judoon Enforcers (508.1c) : au plus une créature attaque ce joueur (ses planeswalkers et batailles ne comptent pas).
    for (const id of new Set(attackers.map((a) => a.defender))) {
      if (attackers.filter((a) => a.defender === id && !a.permanent).length > maxAttackersOnPlayer(g, id)) throw new ActionError(maxAttackersOnPlayer(g, id) === 1 ? `Une seule créature peut attaquer ${g.players[id]!.name} à chaque combat.` : `Au plus ${maxAttackersOnPlayer(g, id)} créatures peuvent attaquer ${g.players[id]!.name} à chaque combat.`);
    }
    // 508.1d avec « une seule créature peut attaquer » : l'attaque déclarée doit respecter autant d'obligations (Gideon Jura,
    // provocation, « attaque à chaque combat ») que la meilleure attaque possible d'une seule créature, quelle qu'en soit la source.
    if (attackers.length === 1 && maxOneCreature(g, true)) {
      const best = bestSingleAttack(g, actor);
      if (best && attackRequirementsObeyed(g, actor, attackers[0]!) < best.obeyed) {
        const { attack } = best;
        const target = attack.permanent ? cardName(g, g.cards[attack.permanent]!) : getPlayer(g, attack.defender).name;
        throw new ActionError(`Une seule créature peut attaquer : ${cardName(g, g.cards[attack.cardId]!)} doit attaquer ${target}, qui respecte plus d'obligations d'attaque (508.1d).`);
      }
      return;
    }
    // Gideon Jura (508.1d) : les créatures qui le peuvent attaquent le planeswalker désigné.
    {
      for (const id of actor.zones.battlefield) {
        const c = g.cards[id]!;
        const forced = forcedAttackFor(g, actor.id, id);
        if (!forced) continue;
        if (!canAttackFree(g, c) || cantAttackPlayer(g, c, forced.controllerId) || attackTaxPerCreature(g, forced.controllerId, true) > 0) continue;
        if (attackers.some((a) => a.cardId === id && a.permanent === forced.instanceId)) continue;
        // 508.1d : elle ne peut pas attaquer à la fois ce planeswalker et le joueur qu'un autre effet lui désigne : l'un ou l'autre.
        const joueur = forcedPlayerAttackFor(g, id);
        if (joueur && attackers.some((a) => a.cardId === id && a.defender === joueur && !a.permanent)) continue;
        // 508.1d : avec « une seule créature peut attaquer », une créature obligée qui attaque son planeswalker remplit déjà l'obligation maximale.
        if (maxOneCreature(g, true) && attackers.some((a) => { const f = forcedAttackFor(g, actor.id, a.cardId); return !!f && a.permanent === f.instanceId; })) continue;
        throw new ActionError(`${cardName(g, c)} doit attaquer ${cardName(g, forced)} si elle le peut.`);
      }
    }
    // Ravener (508.1d) : « attacks target opponent this turn if able » : la créature attaque ce joueur si elle le peut.
    for (const id of actor.zones.battlefield) {
      const c = g.cards[id]!;
      const defender = forcedPlayerAttackFor(g, id);
      if (!defender || !canAttackFree(g, c) || cantAttackPlayer(g, c, defender) || attackTaxPerCreature(g, defender) > 0) continue;
      if (attackers.some((a) => a.cardId === id && a.defender === defender && !a.permanent)) continue;
      const planeswalker = forcedAttackFor(g, actor.id, id)?.instanceId;
      if (planeswalker && attackers.some((a) => a.cardId === id && a.permanent === planeswalker)) continue;
      if (maxOneCreature(g, true) && attackers.some((a) => forcedPlayerAttackFor(g, a.cardId) === a.defender && !a.permanent)) continue;
      // 508.1d : une créature provoquée par le joueur que Ravener lui désigne ne peut remplir les deux obligations (« un autre joueur que le provocateur »
      // et « ce joueur ») : l'une ou l'autre attaque respecte autant d'obligations, donc celle qui attaque un autre joueur est permise.
      const goaders = goadersOf(g, c);
      const declared = attackers.find((a) => a.cardId === id);
      if (goaders.includes(defender) && declared && !declared.permanent && !goaders.includes(declared.defender)) continue;
      throw new ActionError(`${cardName(g, c)} doit attaquer ${getPlayer(g, defender).name} si elle le peut.`);
    }
    // Galactus (508.1d) : l'un des adversaires qui ont le plus de PV, parmi ceux qu'il peut attaquer sans taxe.
    for (const id of actor.zones.battlefield) {
      const c = g.cards[id]!;
      const vises = lesPlusRiches(g, c).filter((d) => !cantAttackPlayer(g, c, d) && attackTaxPerCreature(g, d) === 0);
      if (vises.length === 0 || !canAttackFree(g, c) || attackers.some((a) => a.cardId === id && !a.permanent && vises.includes(a.defender))) continue;
      if (forcedPlayerAttackFor(g, id) || forcedAttackFor(g, actor.id, id) || goadersOf(g, c).length > 0) continue;
      if (maxOneCreature(g, true) && attackers.length > 0) continue;
      throw new ActionError(`${cardName(g, c)} doit attaquer ${names(vises.map((d) => g.players[d]!))} si elle le peut.`);
    }
    // Nahiri (508.1d) : « attacks a player each combat if able » : pas un planeswalker ni une bataille, si un joueur peut être attaqué sans taxe.
    for (const a of attackers) {
      const c = g.cards[a.cardId]!;
      if (!a.permanent || !combatDuties(g, c).has(ATTACKS_A_PLAYER) || forcedAttackFor(g, actor.id, a.cardId)?.instanceId === a.permanent) continue;
      if (g.turnOrder.some((f) => !g.players[f]!.hasConceded && !isActivePlayer(g, f) && !cantAttackPlayer(g, c, f) && attackTaxPerCreature(g, f) === 0)) throw new ActionError(`${cardName(g, c)} doit attaquer un joueur si elle le peut.`);
    }
    // Provocation : la créature doit attaquer, et un autre joueur que celui qui l'a provoquée si elle le peut.
    const foes = g.turnOrder.filter((id) => !g.players[id]!.hasConceded && !isActivePlayer(g, id));
    for (const id of actor.zones.battlefield) {
      const c = g.cards[id]!;
      const goaders = goadersOf(g, c);
      if (!goaders.length || !canAttackFree(g, c)) continue;
      // Queen Mother Ramonda : seulement les joueurs que la créature a le droit d'attaquer.
      // Une taxe d'attaque n'est jamais obligatoire (508.1d) : un adversaire qui en impose une ne compte pas.
      const allowed = foes.filter((f) => !cantAttackPlayer(g, c, f) && attackTaxPerCreature(g, f) === 0);
      if (allowed.length === 0) continue;
      const declared = attackers.find((a) => a.cardId === id);
      const name = cardName(g, c);
      if (!declared) {
        if (ecarteePourSeule(g, actor, c, attackers.map((a) => a.cardId))) continue;
        // 508.1d : si une seule créature peut attaquer, une autre créature obligée d'attaquer remplit déjà l'obligation maximale.
        if (maxOneCreature(g, true) && attackers.some((a) => { const o = g.cards[a.cardId]!; return goadersOf(g, o).length > 0 || combatDuties(g, o).has(ATTACKS_EACH_COMBAT); })) continue;
        throw new ActionError(`${name} est provoqué(e) : elle doit attaquer.`);
      }
      const others = allowed.filter((f) => !goaders.includes(f));
      // 508.1d : l'obligation est remplie au maximum. Une limite par défenseur (Judoon Enforcers) peut empêcher d'envoyer
      // toutes les créatures provoquées vers un autre joueur que celui qui les a provoquées : seul le surplus évitable est refusé.
      if (others.length > 0 && goaders.includes(declared.defender) && (declared.permanent || forcedPlayerAttackFor(g, id) !== declared.defender) && !goadViolationUnavoidable(g, actor, attackers, foes)) {
        throw new ActionError(`${name} est provoqué(e) : elle doit attaquer un autre joueur que ${names(goaders.map((p) => g.players[p]!))}.`);
      }
    }
    // « Attacks each combat if able » (508.1d) : la créature attaque si elle le peut ; une taxe d'attaque n'est jamais obligatoire.
    const breach = attackDutyBreach(g, actor, attackers.map((a) => a.cardId));
    if (breach) throw new ActionError(`${cardName(g, breach)} attaque à chaque combat si elle le peut.`);
  });
}
