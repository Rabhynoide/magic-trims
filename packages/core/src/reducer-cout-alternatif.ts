// Coût alternatif composé (118.9, `alternativeParts`) : vérification des cartes choisies puis paiement.
// Gush, Daze (renvoyer des terrains), Sunscour (exiler des cartes de la main), Snag (défausser), Fireblast (sacrifier),
// Spinning Darkness (exiler du cimetière) : tout est payé en lançant le sort (601.2h), après les choix.
import { matchesPermanent } from "./effects.js";
import { type AltPart } from "./effects-types-sorts.js";
import { altPartChoix, libelleAltPart } from "./cout-alternatif-libelles.js";
import { colorsOf } from "./combat.js";
import { type CardInstance, type CardInstanceId, type GameState, type PlayerState } from "./types.js";
import { ActionError } from "./reducer-types.js";
import { cardName, log } from "./reducer-divers.js";
import { discardCard, getCard, moveCardTo } from "./reducer-zones.js";
import { payLife, sacrificePermanent } from "./reducer-permanents.js";

function carteDeLaMain(card: CardInstance, c: CardInstance, actor: PlayerState): boolean {
  return c.zone === "hand" && c.ownerId === actor.id && c.instanceId !== card.instanceId;
}

/**
 * Vérifie les cartes de `altPay` (dans l'ordre des parties) et renvoie, pour chaque partie, les cartes à payer.
 * Les cartes d'une même partie sont distinctes, et aucune carte ne sert deux parties.
 */
export function verifierCoutAlternatif(g: GameState, actor: PlayerState, card: CardInstance, parts: AltPart[], altPay: CardInstanceId[] | undefined, nom: string): CardInstance[][] {
  const reste = [...(altPay ?? [])];
  const used = new Set<CardInstanceId>();
  const out: CardInstance[][] = [];
  const fail = (part: AltPart): never => {
    throw new ActionError(`Coût alternatif de ${nom} : il faut ${libelleAltPart(part)}.`);
  };
  for (const part of parts) {
    const need = altPartChoix(part);
    const ids = reste.splice(0, need);
    if (ids.length !== need || new Set(ids).size !== need || ids.some((id) => used.has(id))) fail(part);
    const cards = ids.map((id) => getCard(g, id));
    for (const c of cards) used.add(c.instanceId);
    switch (part.kind) {
      case "exileHand":
        if (cards.some((c) => !carteDeLaMain(card, c, actor) || (part.color && !colorsOf(g, c).includes(part.color)))) fail(part);
        break;
      case "discard":
        if (cards.some((c) => !carteDeLaMain(card, c, actor) || (part.subtype && !new RegExp(`\\b${part.subtype}\\b`).test(g.cardData[c.cardId]?.typeLine ?? "")))) fail(part);
        break;
      case "sacrifice":
      case "bounce":
        if (cards.some((c) => c.zone !== "battlefield" || c.controllerId !== actor.id || !matchesPermanent(g, c, part.filter, actor.id))) fail(part);
        break;
      case "exileGraveyard":
        if (part.top) {
          // Les `count` cartes du dessus du cimetière qui conviennent (le dessus est la fin de la liste).
          const top = [...actor.zones.graveyard].reverse().map((id) => g.cards[id]!).filter((c) => !part.color || colorsOf(g, c).includes(part.color)).slice(0, part.count);
          if (top.length < part.count) fail(part);
          out.push(top);
          continue;
        }
        if (cards.some((c) => c.zone !== "graveyard" || c.ownerId !== actor.id || (part.type && !new RegExp(`\\b${part.type}\\b`, "i").test(g.cardData[c.cardId]?.typeLine ?? "")))) fail(part);
        break;
      case "revealHand":
        break;
      case "life":
        // 119.4 : on ne paie pas plus de PV qu'on n'en a ; 119.8 : PV figés.
        if (actor.life < part.amount) throw new ActionError(`Coût alternatif de ${nom} : il faut ${libelleAltPart(part)} (tu n'as pas assez de PV).`);
        break;
    }
    out.push(cards);
  }
  if (reste.length > 0) throw new ActionError(`Coût alternatif de ${nom} : trop de cartes choisies.`);
  return out;
}

/** Paie les parties déjà vérifiées. */
export function payerCoutAlternatif(g: GameState, actor: PlayerState, parts: AltPart[], payees: CardInstance[][], nom: string): void {
  parts.forEach((part, i) => {
    const cards = payees[i] ?? [];
    const noms = cards.map((c) => cardName(g, c)).join(", ");
    switch (part.kind) {
      case "exileHand":
      case "exileGraveyard":
        for (const c of cards) moveCardTo(g, c.instanceId, "exile", "top");
        log(g, actor.id, `${actor.name} exile ${noms} ${part.kind === "exileHand" ? "de sa main" : "de son cimetière"} (coût alternatif de ${nom}).`);
        break;
      case "discard":
        for (const c of cards) discardCard(g, c.instanceId, { cost: true });
        log(g, actor.id, `${actor.name} défausse ${noms} (coût alternatif de ${nom}).`);
        break;
      case "sacrifice":
        for (const c of cards) sacrificePermanent(g, c);
        log(g, actor.id, `${actor.name} sacrifie ${noms} (coût alternatif de ${nom}).`);
        break;
      case "bounce":
        for (const c of cards) moveCardTo(g, c.instanceId, "hand", "top");
        log(g, actor.id, `${actor.name} renvoie ${noms} dans sa main (coût alternatif de ${nom}).`);
        break;
      case "life":
        payLife(g, actor, part.amount);
        log(g, actor.id, `${actor.name} paie ${part.amount} PV (coût alternatif de ${nom}).`);
        break;
      case "revealHand":
        log(g, actor.id, `${actor.name} révèle sa main : ${actor.zones.hand.map((id) => cardName(g, g.cards[id]!)).join(", ") || "vide"} (coût alternatif de ${nom}).`);
        break;
    }
  });
}
