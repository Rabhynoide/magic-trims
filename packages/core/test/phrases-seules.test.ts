import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { colorsOf, protectedFromObject } from "../src/combat.js";
import { fakeCard, endTurn, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";
import type { CardData, GameState } from "../src/types.js";

// Phrases seules non lues les plus fréquentes du bulk (lot 1 de la nuit du 11/12) : texte Oracle exact de Scryfall.

const HEAL = fakeCard("Heal", { typeLine: "Instant", manaCost: "{W}", colors: ["W"], oracleText: "Prevent the next 1 damage that would be dealt to any target this turn.\nDraw a card at the beginning of the next turn's upkeep." });
const WATERKNOT = fakeCard("Waterknot", { typeLine: "Enchantment — Aura", manaCost: "{1}{U}{U}", colors: ["U"], oracleText: "Enchant creature\nWhen this Aura enters, tap enchanted creature.\nEnchanted creature doesn't untap during its controller's untap step." });
const HEMORRHAGE = fakeCard("Reality Hemorrhage", { typeLine: "Instant", manaCost: "{1}{R}", colors: [], oracleText: "Devoid (This card has no color.)\nReality Hemorrhage deals 2 damage to any target." });
const NEEDLEBUG = fakeCard("Needlebug", { typeLine: "Artifact Creature — Insect", manaCost: "{4}", power: "2", toughness: "2", colors: [], oracleText: "Flash\nProtection from artifacts" });
const CAMPGROUND = fakeCard("Abandoned Campground", { typeLine: "Land", oracleText: "This land enters tapped unless a player has 13 or less life.\n{T}: Add {W} or {U}." });
const REEF_ROADS = fakeCard("Reef Roads", { typeLine: "Land", oracleText: "This land enters tapped unless you control a Mount or Vehicle.\n{T}: Add {U}.\n{1}{U}, {T}, Sacrifice this land: Create a 1/1 colorless Pilot creature token with \"This token saddles Mounts and crews Vehicles as though its power were 2 greater.\" Activate only as a sorcery." });
const EATER = fakeCard("Adventurous Eater // Have a Bite", {
  typeLine: "Creature — Human Warlock // Sorcery",
  manaCost: "{2}{B} // {B}",
  colors: ["B"],
  oracleText: "This creature enters prepared. (While it's prepared, you may cast a copy of its spell. Doing so unprepares it.)\n//\nPut a +1/+1 counter on target creature. You gain 1 life.",
  faces: [
    { name: "Adventurous Eater", typeLine: "Creature — Human Warlock", manaCost: "{2}{B}", power: "3", toughness: "2", oracleText: "This creature enters prepared. (While it's prepared, you may cast a copy of its spell. Doing so unprepares it.)" },
    { name: "Have a Bite", typeLine: "Sorcery", manaCost: "{B}", oracleText: "Put a +1/+1 counter on target creature. You gain 1 life." },
  ] as NonNullable<CardData["faces"]>,
});
const BEAR = fakeCard("Grizzly Bears", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", colors: ["G"], oracleText: "" });
const MOUNT = fakeCard("Test Mount", { typeLine: "Creature — Horse Mount", power: "2", toughness: "2", manaCost: "{1}{W}", colors: ["W"], oracleText: "" });

describe("Phrases seules (lot 1)", () => {
  it("les cartes sont gérées", () => {
    for (const c of [HEAL, WATERKNOT, HEMORRHAGE, NEEDLEBUG, CAMPGROUND, REEF_ROADS, EATER]) expect(cardSupport(c), c.name).toEqual({ level: "full", unknown: [] });
  });

  it("Heal : la pioche se fait à l'entretien du tour suivant", () => {
    let g = toMain(newTestGame(2));
    let heal: string;
    [g, heal] = inHand(g, "p1", HEAL);
    g = mana(g, "p1", "W");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: heal, targets: [{ kind: "player", id: "p2" }] }));
    const hand = g.players.p1!.zones.hand.length;
    expect(g.delayedTriggers?.length).toBe(1);
    g = resolveAll(endTurn(g, "p1"));
    expect(g.turn.activePlayerId).toBe("p2");
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
  });

  it("Waterknot : la créature enchantée s'engage à l'arrivée de l'Aura", () => {
    let g = toMain(newTestGame(2));
    let bear: string, knot: string;
    [g, bear] = put(g, "p2", BEAR);
    [g, knot] = inHand(g, "p1", WATERKNOT);
    g = mana(g, "p1", "UUU");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: knot, targets: [{ kind: "card", id: bear }] }));
    expect(g.cards[knot]!.attachedTo).toBe(bear);
    expect(g.cards[bear]!.tapped).toBe(true);
  });

  it("Devoid : le sort est incolore sur la pile", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", { ...HEMORRHAGE, colors: ["R"] });
    g = mana(g, "p1", "RR");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] });
    expect(colorsOf(g, g.cards[spell]!)).toEqual([]);
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(38);
  });

  it("Protection contre les artefacts : une source artefact ne la touche pas, une autre si", () => {
    let g = toMain(newTestGame(2));
    let bug: string, art: string, bear: string;
    [g, bug] = put(g, "p1", NEEDLEBUG);
    [g, art] = put(g, "p2", fakeCard("Ornithopter", { typeLine: "Artifact Creature — Thopter", power: "0", toughness: "2", colors: [], oracleText: "Flying" }));
    [g, bear] = put(g, "p2", BEAR, 1);
    expect(protectedFromObject(g, g.cards[bug]!, g.cards[art]!)).toBe(true);
    expect(protectedFromObject(g, g.cards[bug]!, g.cards[bear]!)).toBe(false);
  });

  it("Abandoned Campground : engagé tant qu'aucun joueur n'a 13 PV ou moins", () => {
    let g = toMain(newTestGame(2));
    let land: string;
    [g, land] = inHand(g, "p1", CAMPGROUND);
    let a = act(g, "p1", { type: "playLand", cardId: land });
    expect(a.cards[land]!.tapped).toBe(true);
    g = structuredClone(g);
    g.players.p2!.life = 13;
    a = act(g, "p1", { type: "playLand", cardId: land });
    expect(a.cards[land]!.tapped).toBe(false);
  });

  it("Reef Roads : dégagé si l'on contrôle une Monture", () => {
    let g = toMain(newTestGame(2));
    let land: string;
    [g, land] = inHand(g, "p1", REEF_ROADS);
    expect(act(g, "p1", { type: "playLand", cardId: land }).cards[land]!.tapped).toBe(true);
    [g] = put(g, "p1", MOUNT, 1);
    const land2 = g.players.p1!.zones.hand.find((id) => g.cardData[g.cards[id]!.cardId]?.name === "Reef Roads")!;
    expect(act(g, "p1", { type: "playLand", cardId: land2 }).cards[land2]!.tapped).toBe(false);
  });

  it("Adventurous Eater arrive préparé : la copie de Have a Bite se lance depuis l'exil", () => {
    let g = toMain(newTestGame(2));
    let eater: string;
    [g, eater] = inHand(g, "p1", EATER);
    g = mana(g, "p1", "BBB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: eater }));
    expect(g.cards[eater]!.zone).toBe("battlefield");
    const copy = g.cards[eater]!.prepared!;
    expect(g.cards[copy]!.zone).toBe("exile");
    g = mana(g, "p1", "B");
    const life = g.players.p1!.life;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: copy, face: 1, targets: [{ kind: "card", id: eater }] }) as GameState);
    expect(g.cards[eater]!.prepared).toBeUndefined();
    expect(g.cards[eater]!.counters["+1/+1"]).toBe(1);
    expect(g.players.p1!.life).toBe(life + 1);
  });
});
