import { editCardOf } from "./etat-copie.js";
import { ATTACKS_A_PLAYER, ATTACKS_EACH_COMBAT } from "./text.js";
import { isActivePlayer } from "./modes.js";
import { formatMana } from "./mana.js";
import { goadersOf, attackTaxPerCreature, attackTaxFor, combatTaxOn, blockTaxFor, canAttackAsThoughHaste, maxOneCreature, maxAttackersOnPlayer, mayExert, hasEnlist, combatDuties } from "./statics.js";
import { withLayerScope } from "./layers.js";
import { blockersOf, blockLimit, blockRestriction, cantAttackAlone, canOnlyAttackAlone, cantBlockAlone, maxBlockersOf, minBlockersOf, canAttack, canAttackFree, defenderBlocksAttack, cantAttack, cantAttackPlayer, cantBlock, creatureStats, hasKeyword, isCreature } from "./combat.js";
import { type CardInstanceId } from "./types.js";
import type { ResolutionCost } from "./effects-types-cibles.js";
import type { CardInstance } from "./types.js";
import { payerCoutsDeCombat } from "./spell-exec/cout-resolution.js";
import { ActionError, type Handler } from "./reducer-types.js";
import { assertActive, currentTypeLine } from "./reducer-mana.js";
import { assertStackEmpty, emit } from "./reducer-instances.js";
import { getCard, getPlayer } from "./reducer-zones.js";
import { cardName, log, names } from "./reducer-divers.js";
import { assignsDamageOf, bloquerLaBande, formerLesBandes, proposedSplit, continueCombatDamage, damageSplitError, defendingSide, markBlocksDeclared, pendingBlockers, permanentDefender } from "./reducer-combat.js";
import { attackDutyBreach, attackRequirementsObeyed, bestSingleAttack, forcedAttackFor, forcedPlayerAttackFor, goadViolationUnavoidable, lesPlusRiches } from "./reducer-tour.js";
import { payMana } from "./reducer-pile.js";
import { payLife, tapCard } from "./reducer-permanents.js";
import { blockRequirementsOf, planBlockRequirements, requirementObeyed } from "./reducer-cibles.js";

export const actions_combat: { [T in "declareAttackers" | "assignCombatDamage" | "declareBlockers"]: Handler<T> } = {


  declareAttackers(g, actor, { attackers, phyrexianLife }) {
    assertActive(g, actor);
    if (g.turn.step !== "declareAttackers" || !g.combat) {
      throw new ActionError("Les attaquants se déclarent à l'étape de déclaration des attaquants.");
    }
    if (g.combat.attackersDeclared) throw new ActionError("Les attaquants sont déjà déclarés.");
    assertStackEmpty(g);
    // Vérifications en lecture seule : une portée de couches pour toutes (chaque créature est relue par chaque règle).
    withLayerScope(g, () => {
      const seen = new Set<CardInstanceId>();
      for (const { cardId, defender, permanent, exert, enlist } of attackers) {
        const card = getCard(g, cardId);
        const name = cardName(g, card);
        if (seen.has(cardId)) throw new ActionError(`${name} est déclaré deux fois.`);
        if (exert && !mayExert(g.cardData[card.cardId], card.faceIndex)) throw new ActionError(`${name} ne peut pas être épuisé en attaquant.`);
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
        if (card.summoningSick && !hasKeyword(g, card, "Haste") && !canAttackAsThoughHaste(g, card)) {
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
    // Taxes d'attaque (Ghostly Prison, Propaganda…) : payées d'office, en engageant des terrains au besoin.
    let tax = 0;
    let taxMana = "";
    let taxLife = 0;
    const coutsDus: { card: CardInstance; cout: ResolutionCost }[] = [];
    for (const { cardId, defender, permanent } of attackers) {
      const attacker = g.cards[cardId]!;
      const t = attackTaxFor(g, defender, !!permanent && /\bPlaneswalker\b/.test(currentTypeLine(g, g.cards[permanent]!)), attacker);
      // « ~ can't attack unless you pay … » (Qal Sisma Behemoth, Brainwash…) : la taxe de la créature elle-même ou de son Aura.
      const own = combatTaxOn(g, attacker, "attack");
      tax += t.generic + own.generic;
      taxMana += t.mana;
      taxLife += t.life;
      for (const cout of own.couts) coutsDus.push({ card: attacker, cout });
    }
    if (taxLife > 0) {
      if (actor.life < taxLife) throw new ActionError(`Tu n'as que ${actor.life} PV : tu ne peux pas payer ${taxLife} PV pour la taxe d'attaque.`);
    }
    if (tax > 0 || taxMana) {
      // Norn's Annex : {W/P} se paie avec {W} ou 2 points de vie (107.4f) : le joueur dit combien il en paie en PV (`phyrexianLife`),
      // les autres se paient en mana s'il en a (sinon en PV, comme pour un sort).
      const total = taxMana.match(/\{[WUBRG]\/P\}/g)?.length ?? 0;
      const asLife = Math.max(0, Math.min(total, Math.floor(phyrexianLife ?? 0)));
      let rest = taxMana;
      for (let i = 0; i < asLife; i++) rest = rest.replace(/\{[WUBRG]\/P\}/, "");
      if (asLife > 0 && actor.life < 2 * asLife) throw new ActionError(`Tu n'as que ${actor.life} PV : tu ne peux pas payer ${2 * asLife} PV pour la taxe d'attaque.`);
      const paid = rest || tax > 0 ? payMana(g, actor, rest, 0, tax, undefined, `attaquer (taxe de ${taxMana}${tax > 0 ? `{${tax}}` : ""})`) : { spent: [], life: 0 };
      if (asLife > 0) payLife(g, actor, 2 * asLife);
      const life = paid.life + 2 * asLife;
      log(g, actor.id, `${actor.name} paie ${paid.spent.length > 0 ? formatMana(paid.spent) : ""}${life > 0 ? `${paid.spent.length > 0 ? " et " : ""}${life} PV` : ""} pour attaquer.`);
    }
    // Sivitri, Dragon Master : « … unless their controller pays 2 life for each of those creatures » (119.4 : possible seulement avec assez de PV).
    if (taxLife > 0) {
      payLife(g, actor, taxLife);
      log(g, actor.id, `${actor.name} paie ${taxLife} PV pour attaquer.`);
    }
    payerCoutsDeCombat(g, actor, coutsDus);
    // 508.1j : un attaquant parti pour payer un coût n'attaque plus.
    if (coutsDus.length > 0) for (let i = attackers.length - 1; i >= 0; i--) if (g.cards[attackers[i]!.cardId]?.zone !== "battlefield") attackers.splice(i, 1);
    const combat = g.combat;
    combat.attackersDeclared = true;
    combat.attackTargets ??= {};
    if (attackers.length > 0) g.players[g.turn.activePlayerId]!.attackedTurn = g.turn.number;
    const forceAvant = actor.attackedPlayersTurn?.turn === g.turn.number ? actor.attackedPlayersTurn.forceMax : undefined;
    if (attackers.length > 0) {
      const me = g.players[g.turn.activePlayerId]!;
      const before = me.attackedPlayersTurn?.turn === g.turn.number ? me.attackedPlayersTurn.ids : [];
      const creatures = (me.attackedPlayersTurn?.turn === g.turn.number ? (me.attackedPlayersTurn.creatures ?? 0) : 0) + attackers.length;
      const same = me.attackedPlayersTurn?.turn === g.turn.number ? me.attackedPlayersTurn : undefined;
      const token = same?.token || attackers.some((a) => g.cards[a.cardId]?.isToken);
      const commander = same?.commander || attackers.some((a) => g.cards[a.cardId]?.isCommander);
      me.attackedPlayersTurn = { turn: g.turn.number, ids: [...new Set([...before, ...attackers.filter((a) => !a.permanent).map((a) => a.defender)])], creatures, ...(token ? { token } : {}), ...(commander ? { commander } : {}), forceMax: Math.max(same?.forceMax ?? -Infinity, attackers.reduce((n, a) => n + creatureStats(g, g.cards[a.cardId]!).power, 0)) };
    }
    for (const { cardId } of attackers) {
      const c = g.cards[cardId]!;
      const total = (combat.declaredPower ??= {});
      total[c.controllerId] = (total[c.controllerId] ?? 0) + creatureStats(g, c).power;
    }
    formerLesBandes(g, actor.id, attackers);
    for (const { cardId, defender, permanent, exert } of attackers) {
      combat.attackers[cardId] = defender;
      (combat.declared ??= []).push(cardId);
      if (permanent) combat.attackTargets[cardId] = permanent;
      let card = g.cards[cardId]!;
      card = editCardOf(g, card);
      const firstAttack = card.attackedTurn !== g.turn.number;
      card.attackedTurn = g.turn.number;
      card.attackedPlayers = { turn: g.turn.number, ids: [...(card.attackedPlayers?.turn === g.turn.number ? card.attackedPlayers.ids : []), defender] };
      const combat_ = g.turn.combats ?? 0;
      const memeCombat = card.attaquesAuCombat?.turn === g.turn.number && card.attaquesAuCombat.combat === combat_;
      if (!permanent) card.attaquesAuCombat = { turn: g.turn.number, combat: combat_, ids: [...(memeCombat ? card.attaquesAuCombat!.ids : []), defender] };
      if (!hasKeyword(g, card, "Vigilance")) tapCard(g, card, false, true);
      emit(g, { type: "attacks", cardId, ...(firstAttack ? { first: true } : {}) });
      // Épuiser (701.43a, 508.1g) : coût facultatif d'attaque ; la créature ne se dégage pas lors de la prochaine étape de dégagement
      // de son contrôleur (701.43b : épuisée plusieurs fois, l'effet prend fin à la même étape).
      if (exert) {
        card.skipUntap = { player: card.controllerId, steps: card.skipUntap?.player === card.controllerId ? card.skipUntap.steps : 1 };
        log(g, actor.id, `${actor.name} épuise ${cardName(g, card)} : elle ne se dégagera pas lors de sa prochaine étape de dégagement.`);
        emit(g, { type: "exerted", cardId, playerId: actor.id });
      }
    }
    // Enrôlement (702.154a) : la créature enrôlée est engagée en payant le coût d'attaque, puis la capacité réflexe se déclenche.
    for (const { cardId, enlist } of attackers) {
      if (enlist === undefined) continue;
      const other = g.cards[enlist]!;
      tapCard(g, other);
      (combat.enlisted ??= {})[cardId] = enlist;
      log(g, actor.id, `${cardName(g, g.cards[cardId]!)} enrôle ${cardName(g, other)}.`);
      emit(g, { type: "enlisted", cardId, amount: isCreature(g, other) ? creatureStats(g, other).power : 0 });
    }
    if (attackers.length === 0) {
      log(g, actor.id, `${actor.name} n'attaque pas.`);
      return;
    }
    emit(g, { type: "attackDeclared", playerId: actor.id, attackers: Object.fromEntries(attackers.map((a) => [a.cardId, a.defender])), ...(forceAvant !== undefined ? { forceAvant } : {}) });
    for (const defender of new Set(attackers.filter((a) => !a.permanent).map((a) => a.defender))) emit(g, { type: "playerAttacked", playerId: defender, attackerId: actor.id, cardIds: attackers.filter((a) => !a.permanent && a.defender === defender).map((a) => a.cardId) });
    const byDefender = new Map<string, string[]>();
    for (const { cardId, defender, permanent } of attackers) {
      const who = permanent ? `${cardName(g, g.cards[permanent]!)} (${g.players[defender]!.name})` : g.players[defender]!.name;
      byDefender.set(who, [...(byDefender.get(who) ?? []), cardName(g, g.cards[cardId]!)]);
    }
    const parts = [...byDefender].map(([who, list]) => `${who} avec ${list.join(", ")}`);
    log(g, actor.id, `${actor.name} attaque ${parts.join(" ; ")}.`);
  },

  assignCombatDamage(g, actor, { attackerId, blockers, defender = 0 }) {
    const combat = g.combat;
    if (!combat || g.turn.step !== "combatDamage" || !combat.damagePending?.includes(attackerId)) {
      throw new ActionError("Aucune répartition de blessures n'est attendue pour cette créature.");
    }
    const attacker = getCard(g, attackerId);
    if (!assignsDamageOf(g, attackerId, actor.id)) throw new ActionError(combat.damageAssigners?.[attackerId] !== undefined ? `Regroupement : ${g.players[combat.damageAssigners[attackerId]!]!.name} répartit ces blessures.` : combat.attackers[attackerId] !== undefined ? "Seul l'attaquant répartit les blessures de ses créatures." : "Seul le contrôleur de ce bloqueur répartit ses blessures.");
    const error = damageSplitError(g, attackerId, { blockers, defender });
    if (error) throw new ActionError(error);
    (combat.damageSplit ??= {})[attackerId] = { blockers: { ...blockers }, defender };
    const parts = Object.entries(blockers).filter(([, n]) => n > 0).map(([b, n]) => `${n} à ${cardName(g, g.cards[b]!)}`);
    if (defender > 0) parts.push(`${defender} au joueur ou permanent attaqué`);
    log(g, actor.id, `${actor.name} répartit les blessures de ${cardName(g, attacker)} : ${parts.join(", ")}.`);
    combat.damagePending = combat.damagePending.filter((id) => id !== attackerId);
    (combat.damageConfirmed ??= []).push(attackerId);
    // 702.19b : les blessures mortelles restantes d'un bloqueur commun à plusieurs attaquants dépendent de ce qui vient d'être assigné.
    for (const id of combat.damagePending) (combat.damageSplit ??= {})[id] = proposedSplit(g, id);
    if (combat.damagePending.length === 0) {
      delete combat.damagePending;
      continueCombatDamage(g);
    }
  },

  declareBlockers(g, actor, { blocks }) {
    const combat = g.combat;
    if (g.turn.step !== "declareBlockers" || !combat) {
      throw new ActionError("Les bloqueurs se déclarent à l'étape de déclaration des bloqueurs.");
    }
    if (!pendingBlockers(g).some((p) => p.id === actor.id)) {
      throw new ActionError("Tu n'as pas de bloqueurs à déclarer.");
    }
    assertStackEmpty(g);
    if (maxOneCreature(g, false)) {
      const already = Object.keys(combat.blockers).length;
      if (already + new Set(blocks.map((b) => b.cardId)).size > 1) throw new ActionError("Une seule créature peut bloquer à chaque combat.");
    }
    // « ~ can't block alone » (509.1b) : une autre créature doit aussi bloquer (avec les autres bloqueurs déjà déclarés).
    if (blocks.length > 0 && Object.keys(combat.blockers).length + new Set(blocks.map((b) => b.cardId)).size === 1) {
      const solo = g.cards[blocks[0]!.cardId];
      if (solo && cantBlockAlone(g, solo)) throw new ActionError(`${cardName(g, solo)} ne peut pas bloquer seule.`);
    }
    // 509.1a : un attaquant par bloqueur, sauf « can block an additional creature » (`blockLimit`).
    const seen = new Map<CardInstanceId, CardInstanceId[]>();
    for (const { cardId, attackerId } of blocks) {
      const card = getCard(g, cardId);
      const name = cardName(g, card);
      const already = seen.get(cardId) ?? [];
      if (already.includes(attackerId)) throw new ActionError(`${name} bloque déjà cette créature.`);
      if (already.length > 0) {
        const limit = blockLimit(g, card);
        if (already.length >= limit) throw new ActionError(`${name} ne peut bloquer ${limit === 1 ? "qu'une créature" : `que ${limit} créatures`}.`);
      }
      seen.set(cardId, [...already, attackerId]);
      if (card.zone !== "battlefield" || card.controllerId !== actor.id) {
        throw new ActionError(`${name} n'est pas une de tes créatures sur le champ de bataille.`);
      }
      if (!isCreature(g, card)) throw new ActionError(`${name} n'est pas une créature.`);
      if (card.tapped) throw new ActionError(`${name} est engagé et ne peut pas bloquer.`);
      if (cantBlock(g, card)) throw new ActionError(`${name} ne peut pas bloquer.`);
      const attacker = getCard(g, attackerId);
      const defender = combat.attackers[attackerId];
      if (!defender || attacker.zone !== "battlefield") throw new ActionError(`${cardName(g, attacker)} n'attaque pas.`);
      if (!defendingSide(g, defender).includes(actor.id)) {
        throw new ActionError(`${cardName(g, attacker)} n'attaque pas ton camp.`);
      }
      const restriction = blockRestriction(g, card, attacker);
      if (restriction) throw new ActionError(restriction);
    }
    // Taxes de blocage (509.1d, 509.1h) : « ~ can't block unless you pay … » (Qal Sisma Behemoth), Archangel of Tithes, Heat Wave. Payées d'office.
    let blockTax = 0;
    let blockLife = 0;
    const coutsDus: { card: CardInstance; cout: ResolutionCost }[] = [];
    for (const [cardId, bloques] of seen) {
      // Une fois par bloqueur, même s'il bloque plusieurs attaquants (« for each blocking creature »).
      const blocker = g.cards[cardId]!;
      const own = combatTaxOn(g, blocker, "block", bloques.map((a) => g.cards[a]!));
      for (const cout of own.couts) coutsDus.push({ card: blocker, cout });
      const taxes = bloques.map((a) => blockTaxFor(g, blocker, g.cards[a]!));
      blockTax += own.generic + Math.max(...taxes.map((t) => t.generic));
      blockLife += Math.max(...taxes.map((t) => t.life));
    }
    if (blockLife > 0 && actor.life < blockLife) throw new ActionError(`Tu n'as que ${actor.life} PV : tu ne peux pas payer ${blockLife} PV pour la taxe de blocage.`);
    if (blockTax > 0) {
      const paid = payMana(g, actor, "", 0, blockTax, undefined, `bloquer (taxe de {${blockTax}})`);
      log(g, actor.id, `${actor.name} paie ${formatMana(paid.spent)}${paid.life > 0 ? ` et ${paid.life} PV` : ""} pour bloquer.`);
    }
    if (blockLife > 0) {
      payLife(g, actor, blockLife);
      log(g, actor.id, `${actor.name} paie ${blockLife} PV pour bloquer.`);
    }
    payerCoutsDeCombat(g, actor, coutsDus);
    for (const [cardId, bloques] of seen) combat.blockers[cardId] = bloques;
    for (const { cardId, attackerId } of blocks) {
      const bloques = seen.get(cardId)!;
      emit(g, { type: "blocks", cardId, attackerId, ...(bloques[0] !== attackerId ? { suite: true as const } : {}), bloques: bloques.length });
      // 509.3d : « becomes blocked by a creature » se déclenche une fois par bloqueur.
      emit(g, { type: "blockedBy", cardId: attackerId, blockerId: cardId });
    }
    // La menace : bloquée par deux créatures ou plus, ou pas du tout.
    // Seulement les attaquants de son camp : ailleurs, un autre joueur a déjà bloqué, ou un jeton est arrivé en bloquant (Nature Shields Its Own, 509.4).
    for (const [attackerId, defender] of Object.entries(combat.attackers)) {
      if (!defendingSide(g, defender).includes(actor.id)) continue;
      const count = blockersOf(combat, attackerId).length;
      if (count === 0) continue;
      const attacker = g.cards[attackerId]!;
      const min = minBlockersOf(g, attacker);
      if (count < min) {
        throw new ActionError(hasKeyword(g, attacker, "Menace") && min === 2 ? `${cardName(g, attacker)} a la menace : il faut au moins deux bloqueurs.` : `${cardName(g, attacker)} ne peut être bloqué(e) que par ${min} créatures ou plus.`);
      }
      if (count > maxBlockersOf(g, attacker)) throw new ActionError(`${cardName(g, attacker)} ne peut pas être bloqué(e) par plus de ${maxBlockersOf(g, attacker)} créature${maxBlockersOf(g, attacker) > 1 ? "s" : ""}.`);
    }
    // Exigences de blocage (509.1c) : la déclaration est illégale si elle en respecte moins que le maximum possible sans enfreindre de restriction.
    const requirements = blockRequirementsOf(g, actor.id);
    if (requirements.length > 0) {
      const obeyed = requirements.filter((r) => requirementObeyed(g, combat, r)).length;
      const best = planBlockRequirements(g, actor.id, requirements, maxOneCreature(g, false)).best;
      if (obeyed < best) {
        const missing = requirements.find((r) => !requirementObeyed(g, combat, r))!;
        const who = missing.blockerId ? cardName(g, g.cards[missing.blockerId]!) : "";
        const what = missing.attackerId ? cardName(g, g.cards[missing.attackerId]!) : "";
        const why = missing.blockerId && missing.attackerId ? `${who} doit bloquer ${what} si elle le peut` : missing.blockerId ? `${who} doit bloquer à ce combat si elle le peut` : missing.bySubtype ? `${what} doit être bloqué(e) par un ${missing.bySubtype} si possible` : `${what} doit être bloqué(e) si possible`;
        throw new ActionError(`${why} (${best} exigence${best > 1 ? "s" : ""} à respecter, ${obeyed} respectée${obeyed > 1 ? "s" : ""}).`);
      }
    }
    for (const { attackerId } of blocks) {
      if (combat.blocked.includes(attackerId)) continue;
      combat.blocked.push(attackerId);
      emit(g, { type: "blocked", cardId: attackerId });
    }
    // 702.22h : une bande bloquée par une créature l'est tout entière.
    for (const { cardId, attackerId } of blocks) bloquerLaBande(g, cardId, attackerId);
    markBlocksDeclared(g, actor.id);
    if (blocks.length === 0) {
      log(g, actor.id, `${actor.name} ne bloque pas.`);
    } else {
      const list = [...seen].map(([b, bloques]) => `${cardName(g, g.cards[b]!)} bloque ${bloques.map((a) => cardName(g, g.cards[a]!)).join(" et ")}`);
      log(g, actor.id, `${actor.name} : ${list.join(", ")}.`);
    }
  }
};

