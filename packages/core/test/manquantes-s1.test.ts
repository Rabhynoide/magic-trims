// Comportement des effets du lot S1 des cartes manquantes (la lecture et la fumée sont dans `lots/manquantes-1`).
import { describe, expect, it } from "vitest";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { parseSpellEffects } from "../src/effects.js";
import { applySpellEffects } from "../src/reducer-effets.js";
import type { CardData, CardInstance, GameState, Zone } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import lot from "./lots/manquantes-1.json" with { type: "json" };

const donnee = (nom: string): CardData => {
  const c = (lot.cartes as unknown as { carte: CardData }[]).find((x) => x.carte.name === nom);
  if (!c) throw new Error(`Carte absente : ${nom}`);
  return c.carte;
};
const creature = (nom: string, force: number, endurance: number, extra: Partial<CardData> = {}): CardData =>
  fakeCard(nom, { typeLine: "Creature — Bear", power: String(force), toughness: String(endurance), manaValue: 2, ...extra });

/** Place une nouvelle carte dans une zone d'un joueur (la première carte de sa bibliothèque est renommée). */
function poser(g: GameState, joueur: string, data: CardData, zone: Zone = "battlefield"): string {
  const p = g.players[joueur]!;
  const id = p.zones.library.pop()!;
  const c = g.cards[id]!;
  g.cardData[c.cardId] = { ...data, id: c.cardId };
  c.zone = zone;
  (p.zones as unknown as Record<string, string[]>)[zone]!.push(id);
  return id;
}
const dessus = (g: GameState, joueur: string, data: CardData): string => {
  const p = g.players[joueur]!;
  const id = p.zones.library[p.zones.library.length - 1]!;
  g.cardData[g.cards[id]!.cardId] = { ...data, id: g.cards[id]!.cardId };
  p.zones.library.unshift(p.zones.library.pop()!);
  return id;
};
const noms = (g: GameState, ids: string[]) => ids.map((id) => g.cardData[g.cards[id]!.cardId]!.name);

/** Résout les effets d'un texte comme un sort de `p1`. */
function resoudre(g: GameState, texte: string, cibles: ({ kind: "card"; id: string } | { kind: "player"; id: string })[] = [], source?: string): GameState {
  const lu = parseSpellEffects(texte, "~");
  expect(lu.unknown).toEqual([]);
  const src: CardInstance = g.cards[source ?? g.players["p1"]!.zones.library.at(-1)!]!;
  applySpellEffects(g, src, lu.effects, cibles, cibles.map(() => true));
  return g;
}
const texte = (nom: string) => donnee(nom).oracleText;

describe("cartes manquantes, lot S1", () => {
  it("Vicious Rivalry détruit les artefacts et créatures de valeur de mana X ou moins", () => {
    const g = newTestGame(2);
    const petit = poser(g, "p2", creature("Petit", 1, 1, { manaValue: 2 }));
    const gros = poser(g, "p2", creature("Gros", 5, 5, { manaValue: 6 }));
    const src = g.players["p1"]!.zones.library.at(-1)!;
    g.cards[src]!.xValue = 3;
    resoudre(g, "Destroy all artifacts and creatures with mana value X or less.", [], src);
    expect(g.cards[petit]!.zone).toBe("graveyard");
    expect(g.cards[gros]!.zone).toBe("battlefield");
  });

  it("Self-Destruct inflige la force à l'autre cible et à la créature elle-même", () => {
    const g = newTestGame(2);
    const a = poser(g, "p1", creature("Bombe", 3, 4));
    const vie = g.players["p2"]!.life;
    resoudre(g, texte("Self-Destruct"), [{ kind: "card", id: a }, { kind: "player", id: "p2" }]);
    expect(g.players["p2"]!.life).toBe(vie - 3);
    expect(g.cards[a]!.damage).toBe(3);
  });

  it("Bartz and Boko : les autres Oiseaux mordent la créature ciblée", () => {
    const g = newTestGame(2);
    poser(g, "p1", creature("Oiseau A", 2, 1, { typeLine: "Creature — Bird" }));
    poser(g, "p1", creature("Oiseau B", 3, 1, { typeLine: "Creature — Bird" }));
    poser(g, "p1", creature("Ours", 9, 9));
    const t = poser(g, "p2", creature("Cible", 1, 10));
    resoudre(g, "Each other Bird you control deals damage equal to its power to target creature an opponent controls.", [{ kind: "card", id: t }]);
    expect(g.cards[t]!.damage).toBe(5);
  });

  it("Parker Luck : chacun perd la valeur de mana de la carte de l'autre et prend la sienne", () => {
    const g = newTestGame(2);
    const a = dessus(g, "p1", creature("A", 1, 1, { manaValue: 5 }));
    const b = dessus(g, "p2", creature("B", 1, 1, { manaValue: 2 }));
    const [v1, v2] = [g.players["p1"]!.life, g.players["p2"]!.life];
    resoudre(g, "Two target players each reveal the top card of their library. They each lose life equal to the mana value of the card revealed by the other player. Then they each put the card they revealed into their hand.", [{ kind: "player", id: "p1" }, { kind: "player", id: "p2" }]);
    expect(g.players["p1"]!.life).toBe(v1 - 2);
    expect(g.players["p2"]!.life).toBe(v2 - 5);
    expect([g.cards[a]!.zone, g.cards[b]!.zone]).toEqual(["hand", "hand"]);
  });

  it("Chain Assassination ne pioche pas si seule la créature visée est morte", () => {
    const g = newTestGame(2);
    const t = poser(g, "p2", creature("Victime", 2, 2));
    const main = g.players["p1"]!.zones.hand.length;
    resoudre(g, texte("Chain Assassination").split("\n").at(-1)!, [{ kind: "card", id: t }]);
    expect(g.cards[t]!.zone).toBe("graveyard");
    expect(g.players["p1"]!.zones.hand.length).toBe(main);
  });

  it("Getaway Glamer ne détruit que la créature la plus forte", () => {
    const g = newTestGame(2);
    const petit = poser(g, "p2", creature("Petit", 1, 1));
    const grand = poser(g, "p2", creature("Grand", 4, 4));
    const mode = "Destroy target creature if no other creature has greater power.";
    resoudre(g, mode, [{ kind: "card", id: petit }]);
    expect(g.cards[petit]!.zone).toBe("battlefield");
    resoudre(g, mode, [{ kind: "card", id: grand }]);
    expect(g.cards[grand]!.zone).toBe("graveyard");
  });

  it("Tifa triple la force et l'endurance", () => {
    const g = newTestGame(2);
    const a = poser(g, "p1", creature("Tifa", 2, 3));
    resoudre(g, "Triple target creature's power and toughness until end of turn.", [{ kind: "card", id: a }]);
    expect(creatureStats(g, g.cards[a]!)).toMatchObject({ power: 6, toughness: 9 });
  });

  it("Bringer of the Last Gift : les créatures sacrifiées par l'effet ne reviennent pas", () => {
    const g = newTestGame(2);
    const vivante = poser(g, "p2", creature("Vivante", 2, 2));
    const ancienne = poser(g, "p2", creature("Ancienne", 2, 2), "graveyard");
    const source = poser(g, "p1", donnee("Bringer of the Last Gift"));
    resoudre(g, "Each player sacrifices all other creatures they control. Then each player returns all creature cards from their graveyard that weren't put there this way to the battlefield.", [], source);
    expect(g.cards[vivante]!.zone).toBe("graveyard");
    expect(g.cards[ancienne]!.zone).toBe("battlefield");
    expect(g.cards[ancienne]!.controllerId).toBe("p2");
    expect(g.cards[source]!.zone).toBe("battlefield");
  });

  it("Ashcoat ne meule rien si la bibliothèque a moins de quatre cartes (701.17b)", () => {
    const g = newTestGame(2);
    g.players["p1"]!.zones.library.splice(3);
    resoudre(g, "You may mill four cards. If you do, return up to two Rat creature cards from your graveyard to your hand.");
    expect(g.players["p1"]!.zones.library.length).toBe(3);
  });

  it("Scion of Draco donne les mots-clés selon la couleur", () => {
    const g = newTestGame(2);
    poser(g, "p1", donnee("Scion of Draco"));
    const blanche = poser(g, "p1", creature("Blanche", 2, 2, { colors: ["W"] }));
    expect(hasKeyword(g, g.cards[blanche]!, "Vigilance")).toBe(true);
    expect(hasKeyword(g, g.cards[blanche]!, "Trample")).toBe(false);
  });

  it("Omnath compte le mana vert en réserve", () => {
    const g = newTestGame(2);
    const o = poser(g, "p1", donnee("Omnath, Locus of Mana"));
    g.players["p1"]!.manaPool.G = 3;
    expect(creatureStats(g, g.cards[o]!)).toMatchObject({ power: 4, toughness: 4 });
  });

  it("Lobelia crée autant de Trésors que la force de la carte exilée", () => {
    const g = newTestGame(2);
    const morte = poser(g, "p2", creature("Morte", 3, 1), "graveyard");
    resoudre(g, "Exile target creature card from an opponent's graveyard that was put there from the battlefield this turn, then create X Treasure tokens, where X is the exiled card's power.", [{ kind: "card", id: morte }]);
    expect(g.cards[morte]!.zone).toBe("exile");
    expect(g.players["p1"]!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]!.name === "Treasure")).toHaveLength(3);
    expect(noms(g, g.players["p1"]!.zones.battlefield)).toContain("Treasure");
  });
});
