// Face cachée (708.2, 708.5-708.6) : pas de nom pour les adversaires dans le journal et les libellés ; mots-clés donnés (couche 6).
import { describe, expect, it } from "vitest";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardName } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { viewFor } from "../src/view.js";
import { act, creature, inHand, put, resolveAll, toMain } from "./argentum-helpers.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./zimone-oracle.json" with { type: "json" };

type OracleCard = { name: string; typeLine: string; oracleText?: string };
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name)!;
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText ?? "", ...extra });
}

// Oracle exact (Scryfall).
const GHALTA = fakeCard("Ghalta, Primal Hunger", {
  typeLine: "Legendary Creature — Elder Dinosaur",
  manaCost: "{10}{G}{G}",
  power: "12",
  toughness: "12",
  oracleText: "This spell costs {X} less to cast, where X is the total power of creatures you control.\nTrample (This creature can deal excess combat damage to the player or planeswalker it's attacking.)",
});

/** Zimone manifeste la terreur : Ghalta arrive face cachée sous le contrôle d'Alice ; Thunderfoot Baloth et un commandant. */
function setup(): { g: GameState; ghalta: string } {
  let g = toMain(newTestGame(2));
  [g] = put(g, "p1", real("Zimone, Mystery Unraveler", { power: "3", toughness: "3" }));
  g = structuredClone(g);
  const [top, second] = g.players.p1!.zones.library;
  g.cardData[g.cards[top!]!.cardId] = { ...GHALTA, id: g.cards[top!]!.cardId };
  g.cardData[g.cards[second!]!.cardId] = { ...creature("Ours", 2, 2), id: g.cards[second!]!.cardId };
  let land: string;
  [g, land] = inHand(g, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest" }));
  g = resolveAll(act(g, "p1", { type: "playLand", cardId: land }));
  // Choix privé d'Alice : elle voit les deux cartes regardées.
  const pick = g.replacementChoice!.options.find((o) => /Ghalta/.test(o.label))!;
  g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: pick.id }));
  const ghalta = g.players.p1!.zones.battlefield.find((id) => g.cards[id]!.faceDown)!;
  let cmd: string;
  [g] = put(g, "p1", real("Thunderfoot Baloth", { power: "5", toughness: "5" }));
  [g, cmd] = put(g, "p1", creature("Chef", 1, 1));
  g = structuredClone(g);
  g.cards[cmd]!.isCommander = true;
  return { g, ghalta };
}

describe("Créature face cachée : nom caché, bonus et piétinement donnés", () => {
  it("Thunderfoot Baloth donne +2/+2 et le piétinement à la créature manifestée (708.2 : seules ses capacités imprimées manquent)", () => {
    const { g, ghalta } = setup();
    expect(creatureStats(g, g.cards[ghalta]!)).toEqual({ power: 4, toughness: 4 });
    expect(hasKeyword(g, g.cards[ghalta]!, "Trample")).toBe(true);
  });

  it("le combat ne nomme jamais Ghalta dans le journal ; ses 4 blessures piétinent au-delà de l'Elfe", () => {
    let { g, ghalta } = setup();
    let elf: string;
    [g, elf] = put(g, "p2", creature("Elfes de Llanowar", 1, 1));
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = resolveAll(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ghalta, defender: "p2" }] }));
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = resolveAll(act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: elf, attackerId: ghalta }] }));
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    const start = g.log.length;
    // Piétinement : 1 blessure mortelle à l'Elfe, le reste à Bruno (702.19b).
    g = resolveAll(act(g, "p1", { type: "assignCombatDamage", attackerId: ghalta, blockers: { [elf]: 1 }, defender: 3 }));
    const lines = g.log.map((e) => e.message);
    expect(lines.some((l) => /attaque Bruno avec une créature face cachée/.test(l))).toBe(true);
    expect(lines.some((l) => /bloque une créature face cachée/.test(l))).toBe(true);
    expect(lines.slice(start).some((l) => /^Une créature face cachée inflige 1 blessure à Elfes de Llanowar/.test(l))).toBe(true);
    expect(lines.slice(start).some((l) => /^Une créature face cachée inflige 3 blessures à Bruno/.test(l))).toBe(true);
    // Rien de ce que reçoit Bruno ne nomme la carte cachée.
    expect(JSON.stringify(viewFor(g, "p2"))).not.toMatch(/Ghalta/);
  });

  it("révélée à tous ou retournée face visible, le nom réapparaît", () => {
    let { g, ghalta } = setup();
    expect(cardName(g, g.cards[ghalta]!)).toBe("une créature face cachée");
    g = structuredClone(g);
    g.cards[ghalta]!.revealedTo = [...g.turnOrder];
    expect(cardName(g, g.cards[ghalta]!)).toBe("Ghalta, Primal Hunger");
  });

  it("dans une fenêtre de choix, le contrôleur lit le vrai nom, l'adversaire seulement « une créature face cachée »", () => {
    let { g, ghalta } = setup();
    g = structuredClone(g);
    g.replacementChoice = { playerId: "p1", what: "Sacrifie une créature", options: [{ id: ghalta, label: cardName(g, g.cards[ghalta]!) }], recommended: ghalta } as GameState["replacementChoice"];
    expect(viewFor(g, "p1").replacementChoice!.options[0]!.label).toBe("Ghalta, Primal Hunger (face cachée)");
    expect(viewFor(g, "p2").replacementChoice!.options[0]!.label).toBe("une créature face cachée");
  });
});
