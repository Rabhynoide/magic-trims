/**
 * Conditions des capacités de début d'entretien que `parseStaticCondition` ne lisait pas : ce qui s'est passé au tour précédent (« if you lost life last turn »),
 * depuis votre dernier tour ou votre dernier entretien, ce qu'on avait au début du tour, et quelques états de la partie.
 * « … last turn » est lue comme la même condition dite de « this turn », puis évaluée sur la photo du tour fini (`GameState.tourPasse`, prise au changement de tour).
 */
import { creatureStats, isCreature } from "./combat.js";
import { numberOf, staticConditionHolds } from "./statics-conditions.js";
import { joueursEnTete } from "./statics-conditions-tour.js";
import { filterHooks, type ConditionEntretien, type StaticCondition } from "./statics-types.js";
import { stateOf } from "./statics-comptage.js";
import type { CardInstance, GameState, PlayerId } from "./types.js";

type Lire = (text: string) => StaticCondition | null;

const non = (cond: StaticCondition | null): StaticCondition | null => cond && { kind: "not", cond };
const BASE = ["Plains", "Island", "Swamp", "Mountain", "Forest"];

export function parseConditionEntretien(texte: string, lire: Lire): StaticCondition | null {
  const t = texte.trim().replace(/\bthis (?:creature|artifact|enchantment|equipment|aura|vehicle|land|permanent)\b/gi, "~");
  let m: RegExpExecArray | null;
  // Marchesa, Resolute Monarch.
  if (/^you haven't been dealt combat damage since your last turn$/i.test(t)) return { kind: "sansBlessureDepuis" };
  // Avenge.
  if (/^a player attacked you during their last turn$/i.test(t)) return { kind: "attaqueDernierTour" };
  if ((m = /^(.+) last turn$/i.exec(t))) {
    const cond = lire(`${m[1]!} this turn`);
    return cond && { kind: "tourPrecedent", cond };
  }
  // Rivalry, Greener Pastures (dit de « that player ») : seul en tête.
  if ((m = /^you control more ([^,]+?) than each other player$/i.exec(t))) {
    const filtre = filterHooks.parse?.(m[1]!.replace(/s$/, "")) ?? null;
    return filtre && { kind: "seulEnTete", filtre };
  }
  if ((m = /^(your devotion to .+?) is (\w+) or greater$/i.exec(t))) return non(lire(`${m[1]!} is less than ${m[2]!}`));
  if ((m = /^~ (is|isn't) prepared$/i.exec(t))) return /n't$/i.test(m[1]!) ? non({ kind: "preparee" }) : { kind: "preparee" };
  // Thopter Assembly, Barren Glory.
  if ((m = /^you control no (\w+?)s other than ~(?: and have no cards in hand)?$/i.exec(t))) {
    const seul = non(lire(`you control another ${m[1]!}`));
    return seul && (/hand$/i.test(t) ? { kind: "all", conds: [seul, { kind: "player", whose: "you", stat: "hand", max: 0 }] } : seul);
  }
  if ((m = /^your opponents control no (\w+?)s with (\w+) counters on them$/i.exec(t))) return non(lire(`an opponent controls a ${m[1]!} with a ${m[2]!} counter on it`));
  if ((m = /^all nonland permanents you control are (white|blue|black|red|green)$/i.exec(t))) return non(lire(`you control a non${m[1]!} nonland permanent`));
  // Abzan Beastmaster.
  if (/^you control the creature with the greatest toughness or tied for the greatest toughness$/i.test(t)) return { kind: "laPlusEndurante" };
  // Tovolar, Dire Overlord ; Quest for the Nihil Stone.
  if ((m = /^you control (\w+) or more (\w+) and\/or (\w+)$/i.exec(t)) && numberOf(m[1]!)) {
    const filtre = filterHooks.parse?.(`${m[2]!} and/or ${m[3]!}`) ?? null;
    return filtre && { kind: "nombreControle", filtre, min: numberOf(m[1]!)! };
  }
  if ((m = /^(you have no cards in hand) and (~ has .+)$/i.exec(t))) {
    const conds = [lire(m[1]!), lire(m[2]!)];
    return conds.every((c) => c !== null) ? { kind: "all", conds: conds as StaticCondition[] } : null;
  }
  if ((m = /^(?:there are|you control) (\w+) or more basic land types among lands(?: you control)?$/i.exec(t)) && numberOf(m[1]!)) return { kind: "typesDeBase", min: numberOf(m[1]!)! };
  if ((m = /^there are (\w+) or more card types among permanents you control and\/or cards in your graveyard$/i.exec(t)) && numberOf(m[1]!)) return { kind: "typesEnTout", min: numberOf(m[1]!)! };
  if (/^your library has no cards in it$/i.test(t)) return { kind: "bibliothequeVide" };
  // Mindstorm Crown : ce que tu avais au début du tour, pas à présent.
  if (/^you had no cards in hand at the beginning of this turn$/i.test(t)) return { kind: "mainVideAuDebut" };
  if (/^you had a card in hand at the beginning of this turn$/i.test(t)) return non({ kind: "mainVideAuDebut" });
  if ((m = /^(~|enchanted creature) (?:(attacked or blocked)|has blocked or been blocked) since your last upkeep$/i.exec(t))) return { kind: "combatDepuisEntretien", qui: m[1] === "~" ? "soi" : "hote", quoi: m[2] ? "attaqueOuBloque" : "bloqueOuEteBloquee" };
  // Nether Shadow (404.2 : l'ordre du cimetière).
  if ((m = /^~ is in your graveyard with (\w+) or more creature cards above it$/i.exec(t))) return lire(`${m[1]!} or more creature cards are above ~`);
  // Artificer's Hex.
  if (/^enchanted Equipment is attached to a creature$/i.test(t)) return { kind: "hoteAttache" };
  // Happily Ever After : une énumération de conditions, chacune lue seule.
  if ((m = /^(.+?), (.+), and (.+)$/i.exec(t))) {
    const conds = [m[1]!, m[2]!, m[3]!].map(lire);
    return conds.every((c) => c !== null) ? { kind: "all", conds: conds as StaticCondition[] } : null;
  }
  return null;
}

/** La partie telle qu'elle était à la fin du tour précédent, pour ce que les conditions « this turn » regardent. */
function auTourPrecedent(g: GameState): GameState | null {
  const passe = g.tourPasse;
  if (!passe || passe.turn !== g.turn.number - 1) return null;
  const players = Object.fromEntries(Object.entries(g.players).map(([id, p]) => {
    const { lifeLost: _l, damageTakenThisTurn: _d, ...reste } = p;
    return [id, { ...reste, ...passe.joueurs[id] }];
  })) as GameState["players"];
  return { ...g, players, turn: { ...g.turn, number: passe.turn }, journalTour: { turn: passe.turn, faits: passe.faits } };
}

const lignes = (g: GameState, ids: string[]): string[] => ids.map((id) => {
  const d = g.cardData[g.cards[id]!.cardId];
  return (d?.faces?.[g.cards[id]!.faceIndex]?.typeLine ?? d?.typeLine ?? "").split(/—|\/\//)[0]!;
});
const TYPES = ["artifact", "battle", "creature", "enchantment", "instant", "kindred", "land", "planeswalker", "sorcery"];

export function conditionEntretienHolds(g: GameState, cond: ConditionEntretien, source: CardInstance): boolean {
  const moi: PlayerId = source.controllerId;
  const p = g.players[moi]!;
  const enJeu = p.zones.battlefield.map((id) => g.cards[id]!);
  // « your last turn » : le numéro de ton dernier tour fini, où était aussi ton dernier entretien ; 0 si tu n'en as pas encore eu.
  const dernier = p.lastTurnEnded ?? 0;
  switch (cond.kind) {
    case "tourPrecedent": {
      const avant = auTourPrecedent(g);
      return !!avant && staticConditionHolds(avant, cond.cond, source);
    }
    case "attaqueDernierTour":
      return g.turnOrder.some((id) => id !== moi && (g.players[id]!.attaquesDernierTour ?? []).includes(moi));
    case "sansBlessureDepuis":
      return (p.combatSubiTour ?? 0) <= dernier;
    case "seulEnTete": {
      const tete = joueursEnTete(g, cond.filtre);
      return tete.length === 1 && tete[0] === moi;
    }
    case "preparee":
      return !!source.prepared;
    case "laPlusEndurante": {
      const creatures = Object.values(g.cards).filter((c) => c.zone === "battlefield" && isCreature(g, c));
      const max = Math.max(...creatures.map((c) => creatureStats(g, c).toughness));
      return creatures.some((c) => c.controllerId === moi && creatureStats(g, c).toughness === max);
    }
    case "typesDeBase": {
      const terrains = enJeu.map((c) => stateOf(g, c)).filter((s) => s.types.some((x) => /^land$/i.test(x)));
      return BASE.filter((b) => terrains.some((s) => s.subtypes.includes(b))).length >= cond.min;
    }
    case "typesEnTout": {
      const vus = new Set(enJeu.flatMap((c) => stateOf(g, c).types.map((x) => x.toLowerCase())));
      for (const l of lignes(g, p.zones.graveyard)) for (const x of TYPES) if (new RegExp(`\\b${x}\\b`, "i").test(l)) vus.add(x);
      return TYPES.filter((x) => vus.has(x)).length >= cond.min;
    }
    case "nombreControle":
      return enJeu.filter((c) => filterHooks.match?.(g, c, cond.filtre, moi)).length >= cond.min;
    case "bibliothequeVide":
      return p.zones.library.length === 0;
    case "mainVideAuDebut":
      return g.debutTour?.turn === g.turn.number && (g.debutTour.joueurs[moi]?.main ?? 1) === 0;
    case "combatDepuisEntretien": {
      const objet = cond.qui === "soi" ? source : source.attachedTo ? g.cards[source.attachedTo] : undefined;
      if (!objet) return false;
      const depuis = (tour: number | undefined) => tour !== undefined && tour >= dernier;
      return cond.quoi === "attaqueOuBloque" ? depuis(objet.attackedTurn) || depuis(objet.bloqueTour) : depuis(objet.bloqueTour) || depuis(objet.bloqueeTour);
    }
    case "hoteAttache": {
      const hote = source.attachedTo ? g.cards[source.attachedTo] : undefined;
      const porteur = hote?.attachedTo ? g.cards[hote.attachedTo] : undefined;
      return !!porteur && porteur.zone === "battlefield" && isCreature(g, porteur);
    }
  }
}

/** Au changement de tour, avant que son numéro n'avance : ce que « last turn » regardera. */
export function photoDuTour(g: GameState): void {
  const turn = g.turn.number;
  g.tourPasse = {
    turn,
    faits: g.journalTour?.turn === turn ? g.journalTour.faits : [],
    joueurs: Object.fromEntries(Object.entries(g.players).map(([id, p]) => [id, { ...(p.lifeLost?.turn === turn ? { lifeLost: p.lifeLost } : {}), ...(p.damageTakenThisTurn?.turn === turn ? { damageTakenThisTurn: p.damageTakenThisTurn } : {}) }])),
  };
}

/** Le tour commence (avant l'étape de dégagement) : la main et les terrains dégagés de chacun (Mindstorm Crown, Power Surge). */
export function noteDebutDuTour(g: GameState): void {
  g.debutTour = {
    turn: g.turn.number,
    joueurs: Object.fromEntries(Object.entries(g.players).map(([id, p]) => [id, { main: p.zones.hand.length, pv: p.life, terrainsDegages: p.zones.battlefield.filter((x) => !g.cards[x]!.tapped && stateOf(g, g.cards[x]!).types.some((y) => /^land$/i.test(y))).length }])),
  };
}

