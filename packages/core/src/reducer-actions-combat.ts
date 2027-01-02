import { editCardOf } from "./etat-copie.js";
import { formatMana } from "./mana.js";
import { attackTaxFor, combatTaxOn, blockTaxFor, maxOneCreature, unSeulBloqueur } from "./statics.js";
import { bloqueEngagee, blockersOf, blockLimit, blockRestriction, cantBlockAlone, maxBlockersOf, minBlockersOf, cantBlock, creatureStats, hasKeyword, isCreature } from "./combat.js";
import { type CardInstanceId } from "./types.js";
import type { ResolutionCost } from "./effects-types-cibles.js";
import type { CardInstance } from "./types.js";
import { blocageAFaire, quiDeclareLesBlocages } from "./combat-choisi.js";
import { respecteLeGroupe } from "./reducer-attaque-choisie.js";
import { verifierAttaque } from "./verifier-attaque.js";
import { askReplacementChoice } from "./replacement.js";
import { payerCoutsDeCombat } from "./spell-exec/cout-resolution.js";
import { ActionError, type Handler } from "./reducer-types.js";
import { assertActive, currentTypeLine } from "./reducer-mana.js";
import { assertStackEmpty, emit } from "./reducer-instances.js";
import { devaitAttaquer } from "./reducer-tour.js";
import { getCard, getPlayer } from "./reducer-zones.js";
import { cardName, log } from "./reducer-divers.js";
import { assignsDamageOf, bloquerLaBande, formerLesBandes, proposedSplit, continueCombatDamage, damageSplitError, defendingSide, markBlocksDeclared, pendingBlockers } from "./reducer-combat.js";
import { essaiDePaiement, payMana, phyrexiansEnVie } from "./reducer-pile.js";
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
    verifierAttaque(g, actor, attackers);
    // Master Warcraft : un autre joueur a choisi le groupe des attaquants.
    if (!respecteLeGroupe(g, actor, attackers)) return;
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
      // Nombre déjà donné avec l'attaque : le reste se paie en couleur s'il le peut, sans reposer la question.
      const enCouleur = phyrexiansEnVie(rest, 0);
      if (phyrexianLife !== undefined && enCouleur !== rest && essaiDePaiement(g, actor, (essai, lui) => payMana(essai, lui, enCouleur, 0, tax, undefined, "attaquer")) !== null) rest = enCouleur;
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
    // 508.1d : les obligations se lisent avant que les attaquants soient engagés (Firkraag : « if that creature had to attack this combat »).
    const obligees = attackers.filter((a) => devaitAttaquer(g, actor, a.cardId)).map((a) => a.cardId);
    if (obligees.length > 0) combat.devaientAttaquer = [...(combat.devaientAttaquer ?? []), ...obligees];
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
        card.epuiseeTour = g.turn.number;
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

  declareBlockers(g, joueur, { blocks, pour }) {
    const combat = g.combat;
    if (g.turn.step !== "declareBlockers" || !combat) {
      throw new ActionError("Les bloqueurs se déclarent à l'étape de déclaration des bloqueurs.");
    }
    // Master Warcraft, Brutal Hordechief : un autre joueur déclare à la place du défenseur (`actor`), qui garde ses créatures et ses coûts.
    const defenseur = pour ?? blocageAFaire(g, joueur.id) ?? joueur.id;
    const actor = getPlayer(g, defenseur);
    const delegue = actor.id !== joueur.id;
    if (!pendingBlockers(g).some((p) => p.id === actor.id)) {
      throw new ActionError(delegue ? `${actor.name} n'a pas de bloqueurs à déclarer.` : "Tu n'as pas de bloqueurs à déclarer.");
    }
    const declarant = quiDeclareLesBlocages(g, actor.id);
    if (declarant !== joueur.id) throw new ActionError(`${getPlayer(g, declarant).name} choisit les blocages de ${delegue ? actor.name : "tes créatures"} ce tour-ci.`);
    assertStackEmpty(g);
    if (maxOneCreature(g, false)) {
      const already = Object.keys(combat.blockers).length;
      if (already + new Set(blocks.map((b) => b.cardId)).size > 1) throw new ActionError("Une seule créature peut bloquer à chaque combat.");
    }
    if (combat.unSeulBloqueur?.includes(actor.id) && new Set(blocks.map((b) => b.cardId)).size > 1) throw new ActionError(`${actor.name} ne peut bloquer qu'avec une seule créature à ce combat.`);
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
        throw new ActionError(`${name} n'est pas une ${delegue ? `créature de ${actor.name}` : "de tes créatures"} sur le champ de bataille.`);
      }
      if (!isCreature(g, card)) throw new ActionError(`${name} n'est pas une créature.`);
      if (card.tapped && !bloqueEngagee(g, card)) throw new ActionError(`${name} est engagé et ne peut pas bloquer.`);
      if (cantBlock(g, card)) throw new ActionError(`${name} ne peut pas bloquer.`);
      const attacker = getCard(g, attackerId);
      const defender = combat.attackers[attackerId];
      if (!defender || attacker.zone !== "battlefield") throw new ActionError(`${cardName(g, attacker)} n'attaque pas.`);
      if (!defendingSide(g, defender).includes(actor.id)) {
        throw new ActionError(`${cardName(g, attacker)} n'attaque pas ${delegue ? actor.name : "ton camp"}.`);
      }
      const restriction = blockRestriction(g, card, attacker);
      if (restriction) throw new ActionError(restriction);
    }
    // Taxes de blocage (509.1d, 509.1h) : « ~ can't block unless you pay … » (Qal Sisma Behemoth), Archangel of Tithes, Heat Wave. Payées d'office.
    let blockTax = 0;
    let blockLife = 0;
    const taxees: CardInstance[] = [];
    const coutsDus: { card: CardInstance; cout: ResolutionCost }[] = [];
    for (const [cardId, bloques] of seen) {
      // Une fois par bloqueur, même s'il bloque plusieurs attaquants (« for each blocking creature »).
      const blocker = g.cards[cardId]!;
      const own = combatTaxOn(g, blocker, "block", bloques.map((a) => g.cards[a]!));
      for (const cout of own.couts) coutsDus.push({ card: blocker, cout });
      const taxes = bloques.map((a) => blockTaxFor(g, blocker, g.cards[a]!));
      blockTax += own.generic + Math.max(...taxes.map((t) => t.generic));
      blockLife += Math.max(...taxes.map((t) => t.life));
      if (own.generic > 0 || own.couts.length > 0 || taxes.some((t) => t.generic > 0 || t.life > 0)) taxees.push(blocker);
    }
    // Le contrôleur paie s'il le veut (509.1c-d) ; sinon ces créatures ne bloquent pas et une nouvelle déclaration est attendue.
    if (delegue && taxees.length > 0) {
      const quoi = [...(blockTax > 0 ? [`{${blockTax}}`] : []), ...(blockLife > 0 ? [`${blockLife} PV`] : []), ...coutsDus.map((d) => d.cout.text)].join(", ");
      const qui = taxees.map((c) => cardName(g, c)).join(", ");
      if (askReplacementChoice(actor.id, `${joueur.name} choisit que ${qui} bloque : payer ${quoi} ?`, [{ id: "oui", label: "Payer" }, { id: "non", label: "Ne pas payer" }], "non") !== "oui") {
        (combat.blocagesRefuses ??= []).push(...taxees.map((c) => c.instanceId));
        log(g, actor.id, `${actor.name} ne paie pas : ${qui} ne peut pas bloquer à ce combat, ${joueur.name} choisit d'autres blocages.`);
        return;
      }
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
      const best = planBlockRequirements(g, actor.id, requirements, unSeulBloqueur(g, actor.id)).best;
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
      log(g, joueur.id, delegue ? `${joueur.name} choisit que ${actor.name} ne bloque pas.` : `${actor.name} ne bloque pas.`);
    } else {
      const list = [...seen].map(([b, bloques]) => `${cardName(g, g.cards[b]!)} bloque ${bloques.map((a) => cardName(g, g.cards[a]!)).join(" et ")}`);
      log(g, joueur.id, `${actor.name}${delegue ? ` (choix de ${joueur.name})` : ""} : ${list.join(", ")}.`);
    }
  }
};
