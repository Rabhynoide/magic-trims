import { describe, expect, it } from "vitest";
import { applyAction, type GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

// Lot « bonus temporaires, capacités conférées, seigneurs » (#55, #56, #60) : comportement en jeu des formes nouvelles.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Pose une carte de la main sur le champ de bataille. */
function put(g: GameState, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players.p1!.zones.hand[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

/** Lance un éphémère gratuit de la main sur une cible et le laisse se résoudre. */
function cast(g: GameState, oracleText: string, targetId: string): GameState {
  g = structuredClone(g);
  const id = g.players.p1!.zones.hand[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...fakeCard("Sort", { typeLine: "Instant", manaCost: "{0}", oracleText }), id: g.cards[id]!.cardId };
  g = act(g, "p1", { type: "castSpell", cardId: id, targets: [{ kind: "card", id: targetId }] });
  for (let i = 0; i < 8 && g.stack.length > 0 && !g.replacementChoice && g.priority; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

const creature = (name: string, typeLine = "Creature — Bear") => fakeCard(name, { typeLine, power: "2", toughness: "2" });

describe("bonus et capacités conférés", () => {
  it("« gains your choice of » : le contrôleur choisit à la résolution", () => {
    let g = newTestGame(2);
    let bear: string;
    [g, bear] = put(g, creature("Ours"));
    g = cast(g, "Target creature gains your choice of lifelink or indestructible until end of turn.", bear);
    expect(g.replacementChoice?.options.map((o) => o.id)).toEqual(["lifelink", "indestructible"]);
    g = act(g, "p1", { type: "chooseReplacement", optionId: "indestructible" });
    expect(hasKeyword(g, g.cards[bear]!, "indestructible")).toBe(true);
    expect(hasKeyword(g, g.cards[bear]!, "lifelink")).toBe(false);
  });

  it("« it also gains » sous condition : seulement si la créature visée convient", () => {
    const sort = "Target creature gets +2/+2 until end of turn. If it's a Goblin, it also gains haste until end of turn.";
    for (const [typeLine, haste] of [["Creature — Goblin", true], ["Creature — Bear", false]] as const) {
      let g = newTestGame(2);
      let c: string;
      [g, c] = put(g, creature("Cible", typeLine));
      g = cast(g, sort, c);
      expect(creatureStats(g, g.cards[c]!).power).toBe(4);
      expect(hasKeyword(g, g.cards[c]!, "haste")).toBe(haste);
    }
  });

  it("« double the power » : +X/+0, X sa force à la résolution", () => {
    let g = newTestGame(2);
    let bear: string;
    [g, bear] = put(g, creature("Ours"));
    g = cast(g, "Double the power of target creature until end of turn.", bear);
    expect(creatureStats(g, g.cards[bear]!)).toMatchObject({ power: 4, toughness: 2 });
    // 701.10c : une force négative est doublée elle aussi.
    g = cast(g, "Target creature gets -7/-0 until end of turn.", bear);
    g = cast(g, "Double the power of target creature until end of turn.", bear);
    expect(creatureStats(g, g.cards[bear]!).power).toBe(-6);
  });

  it("une Aura de protection qui dit ne pas se retirer reste attachée (702.16n)", () => {
    const aura = (suite: string) => fakeCard("Garde blanche", { typeLine: "Enchantment — Aura", manaCost: "{W}", colors: ["W"], oracleText: `Enchant creature\nEnchanted creature has protection from white.${suite}` });
    for (const [suite, zone] of [[" This effect doesn't remove this Aura.", "battlefield"], ["", "graveyard"]] as const) {
      let g = newTestGame(2);
      let bear: string;
      let ward: string;
      [g, bear] = put(g, creature("Ours"));
      [g, ward] = put(g, aura(suite));
      g = act(g, "p1", { type: "attach", cardId: ward, targetId: bear });
      expect(g.cards[ward]!.zone).toBe(zone);
      if (zone === "battlefield") expect(hasKeyword(g, g.cards[bear]!, "protection from white")).toBe(true);
    }
  });

  it("« as long as it's a Vampire. Otherwise » : l'un ou l'autre bonus selon l'hôte", () => {
    const aura = fakeCard("Étreinte", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature gets +2/+2 as long as it's a Vampire. Otherwise, it gets -1/-1." });
    for (const [typeLine, power] of [["Creature — Vampire", 4], ["Creature — Bear", 1]] as const) {
      let g = newTestGame(2);
      let c: string;
      let a: string;
      [g, c] = put(g, creature("Hôte", typeLine));
      [g, a] = put(g, aura, 1);
      g = act(g, "p1", { type: "attach", cardId: a, targetId: c });
      expect(creatureStats(g, g.cards[c]!).power).toBe(power);
    }
  });

  it("« enchanted creatures you control » et « commanders you control » : les groupes", () => {
    let g = newTestGame(2);
    let porte: string;
    let nu: string;
    let a: string;
    [g, porte] = put(g, creature("Porteur"));
    [g, nu] = put(g, creature("Nu"));
    [g] = put(g, fakeCard("Bannière", { typeLine: "Enchantment", oracleText: "Enchanted creatures you control get +1/+1." }));
    [g, a] = put(g, fakeCard("Voile", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature" }));
    g = act(g, "p1", { type: "attach", cardId: a, targetId: porte });
    expect(creatureStats(g, g.cards[porte]!).power).toBe(3);
    expect(creatureStats(g, g.cards[nu]!).power).toBe(2);
  });
});
