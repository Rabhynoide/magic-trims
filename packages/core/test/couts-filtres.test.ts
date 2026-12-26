import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { parseSpellEffects } from "../src/effects.js";
import type { TurnCostReduction } from "../src/effects-types-effets-3.js";
import { consumeNextReductions, costReductions, parseStaticLine, selfCostColored, selfCostReduction } from "../src/statics.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  return [g, id];
}

function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

const sort = (colors: string[], typeLine = "Creature — Bear") => ({ typeLine, colors, oracleText: "" });

describe("Réductions et hausses de coût filtrées", () => {
  it("lit les nouvelles formes", () => {
    expect(parseStaticLine("Black spells you cast cost {B} more to cast.")).toMatchObject({ kind: "costReduction", amount: 0, colors: ["B"], extraColored: "{B}" });
    expect(parseStaticLine("Multicolored spells cost {2} less to cast.")).toMatchObject({ kind: "costReduction", amount: 2, multicolored: true, everyone: true });
    expect(parseStaticLine("Face-down creature spells you cast cost {1} less to cast.")).toMatchObject({ kind: "costReduction", types: ["creature"], faceDown: true });
    expect(parseStaticLine("Red creature spells and green creature spells cost {1} more to cast.")).toMatchObject({ kind: "costReduction", amount: -1, colors: ["R", "G"], types: ["creature"], everyone: true });
    expect(parseStaticLine("Each spell costs {3} more to cast except during its controller's turn.")).toMatchObject({ kind: "costReduction", amount: -3, turn: "others", everyone: true });
    expect(parseStaticLine("~ costs {2} less to cast if it's bargained.")).toMatchObject({ kind: "selfCost", amount: 2, bargained: true });
    expect(parseStaticLine("~ costs {2} less to cast during your end step.")).toMatchObject({ kind: "selfCost", amount: 2, when: { kind: "self", state: "yourEndStep" } });
  });

  it("Leech : un mana coloré en plus pour les sorts de la couleur seulement", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", fakeCard("Jade Leech", { typeLine: "Creature — Leech", manaCost: "{G}{G}", oracleText: "Green spells you cast cost {G} more to cast.", power: "3", toughness: "3" }));
    expect(costReductions(g, "p1", sort(["G"])).extra).toBe("{G}");
    expect(costReductions(g, "p1", sort(["R"])).extra).toBe("");
    expect(costReductions(g, "p2", sort(["G"])).extra).toBe("");
  });

  it("Gran-Gran : la réduction ne vaut qu'avec trois Leçons au cimetière", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", fakeCard("Gran-Gran", { typeLine: "Legendary Creature — Human Peasant", manaCost: "{1}{U}", oracleText: "Noncreature spells you cast cost {1} less to cast as long as there are three or more Lesson cards in your graveyard.", power: "1", toughness: "2" }));
    const rituel = sort([], "Sorcery");
    expect(costReductions(g, "p1", rituel).generic).toBe(0);
    for (let i = 0; i < 3; i++) {
      g = structuredClone(g);
      const id = g.players.p1!.zones.library.shift()!;
      g.cardData[g.cards[id]!.cardId] = { ...fakeCard(`Leçon ${i}`, { typeLine: "Sorcery — Lesson" }), id: g.cards[id]!.cardId };
      g.players.p1!.zones.graveyard.push(id);
      g.cards[id]!.zone = "graveyard";
    }
    expect(costReductions(g, "p1", rituel).generic).toBe(1);
    expect(costReductions(g, "p1", sort([], "Creature — Bear")).generic).toBe(0);
  });

  it("Defense Grid : {3} de plus, sauf pendant le tour du lanceur", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", fakeCard("Defense Grid", { typeLine: "Artifact", manaCost: "{3}", oracleText: "Each spell costs {3} more to cast except during its controller's turn." }));
    const actif = g.turn.activePlayerId;
    const autre = actif === "p1" ? "p2" : "p1";
    expect(costReductions(g, actif, sort([])).generic).toBe(0);
    expect(costReductions(g, autre, sort([])).generic).toBe(-3);
  });

  it("Moonrager's Slash et Ice Out : la nuit, et si le sort est baptisé", () => {
    let g = newTestGame(2);
    let night: string;
    [g, night] = inHand(g, "p1", fakeCard("Moonrager's Slash", { typeLine: "Instant", manaCost: "{2}{B}", oracleText: "~ costs {2} less to cast if it's night.\nDestroy target creature." }));
    expect(selfCostReduction(g, "p1", g.cards[night]!, 0)).toBe(0);
    g.dayNight = "night";
    expect(selfCostReduction(g, "p1", g.cards[night]!, 0)).toBe(2);
    let ice: string;
    [g, ice] = inHand(g, "p1", fakeCard("Ice Out", { typeLine: "Instant", manaCost: "{1}{U}", oracleText: "Bargain\n~ costs {1} less to cast if it's bargained.\nCounter target spell." }), 1);
    expect(selfCostReduction(g, "p1", g.cards[ice]!, 0)).toBe(0);
    expect(selfCostReduction(g, "p1", g.cards[ice]!, 0, undefined, true)).toBe(1);
  });

  it("Mistform Warchief : seulement un sort qui partage un type de créature", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", fakeCard("Mistform Warchief", { typeLine: "Creature — Illusion Warrior", manaCost: "{2}{U}", oracleText: "Creature spells you cast that share a creature type with this creature cost {1} less to cast.", power: "1", toughness: "3" }));
    expect(costReductions(g, "p1", sort(["R"], "Creature — Human Warrior")).generic).toBe(1);
    expect(costReductions(g, "p1", sort(["R"], "Creature — Human Wizard")).generic).toBe(0);
  });

  it("Hardened Berserker : « le prochain sort » ne vaut que pour un sort puis disparaît", () => {
    const lu = parseSpellEffects("The next spell you cast this turn costs {1} less to cast.", "Hardened Berserker");
    expect(lu.unknown).toEqual([]);
    const reduction = (lu.effects[0] as { reduction: TurnCostReduction }).reduction;
    expect(reduction).toMatchObject({ amount: 1, next: true });
    const g = newTestGame(2);
    g.players.p1!.costReductionsTurn = { turn: g.turn.number, list: [reduction] };
    expect(costReductions(g, "p1", sort(["R"])).generic).toBe(1);
    consumeNextReductions(g, "p1", sort(["R"]));
    expect(costReductions(g, "p1", sort(["R"])).generic).toBe(0);
  });

  it("Kaza : seul un éphémère ou un rituel consomme la réduction", () => {
    const lu = parseSpellEffects("The next instant or sorcery spell you cast this turn costs {X} less to cast, where X is the number of Wizards you control as this ability resolves.", "Kaza, Roil Chaser");
    expect(lu.unknown).toEqual([]);
    const reduction = (lu.effects[0] as { reduction: TurnCostReduction }).reduction;
    const g = newTestGame(2);
    g.players.p1!.costReductionsTurn = { turn: g.turn.number, list: [{ ...reduction, amount: 2, x: undefined }] };
    consumeNextReductions(g, "p1", sort(["R"], "Creature — Bear"));
    expect(costReductions(g, "p1", sort(["U"], "Instant")).generic).toBe(2);
    consumeNextReductions(g, "p1", sort(["U"], "Instant"));
    expect(costReductions(g, "p1", sort(["U"], "Instant")).generic).toBe(0);
  });

  it("Killian : seulement un sort qui vise une créature", () => {
    let g = newTestGame(2);
    let cible: string;
    [g] = put(g, "p1", fakeCard("Killian, Ink Duelist", { typeLine: "Legendary Creature — Human Warlock", manaCost: "{W}{B}", oracleText: "Menace\nSpells you cast that target a creature cost {2} less to cast.", power: "3", toughness: "2" }));
    [g, cible] = put(g, "p2", fakeCard("Ours", { typeLine: "Creature — Bear", manaCost: "{1}{G}", power: "2", toughness: "2" }));
    expect(costReductions(g, "p1", { ...sort(["B"], "Instant"), targets: [{ kind: "card", id: cible }] }).generic).toBe(2);
    expect(costReductions(g, "p1", sort(["B"], "Instant")).generic).toBe(0);
  });

  it("Khalni Hydra : un {G} de moins par créature verte", () => {
    let g = newTestGame(2);
    let hydre: string;
    [g, hydre] = inHand(g, "p1", fakeCard("Khalni Hydra", { typeLine: "Creature — Hydra", manaCost: "{G}{G}{G}{G}{G}{G}{G}{G}", oracleText: "This spell costs {G} less to cast for each green creature you control.\nTrample", power: "8", toughness: "8", colors: ["G"] }));
    expect(selfCostColored(g, "p1", g.cards[hydre]!, 0)).toEqual([]);
    [g] = put(g, "p1", fakeCard("Elfe", { typeLine: "Creature — Elf", manaCost: "{G}", power: "1", toughness: "1", colors: ["G"] }), 1);
    [g] = put(g, "p1", fakeCard("Ours vert", { typeLine: "Creature — Bear", manaCost: "{1}{G}", power: "2", toughness: "2", colors: ["G"] }), 1);
    expect(selfCostColored(g, "p1", g.cards[hydre]!, 0)).toEqual([{ color: "G", toGeneric: false }, { color: "G", toGeneric: false }]);
  });
});
