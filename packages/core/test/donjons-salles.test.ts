import { describe, expect, it } from "vitest";
import { DUNGEON_TEXTS, dungeonRooms, roomTriggerText } from "../src/dungeons.js";
import { cardSupport } from "../src/effects.js";
import { hasKeyword } from "../src/combat.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, inLibrary, pending, put, resolveAll, toMain } from "./argentum-helpers.js";

const venture = fakeCard("S'aventurer", { typeLine: "Sorcery", manaCost: "{0}", oracleText: "Venture into the dungeon." });

/** Entre dans le donjon voulu, puis place le marqueur dans la salle donnée et s'aventure une fois de plus. */
function venturePast(dungeon: string, room: string, setup: (g: GameState) => GameState = (g) => g): { g: GameState; spell: string } {
  let g = toMain(newTestGame(2));
  let spell: string;
  [g, spell] = inHand(g, "p1", venture);
  g = setup(g);
  g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
  const p = pending(g)!;
  g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: p, cardIds: [`choix:${dungeon === "Undercity" ? "Dungeon of the Mad Mage" : dungeon}`] }));
  g = structuredClone(g);
  g.players.p1!.dungeon = { ...g.players.p1!.dungeon!, name: dungeon, room };
  g = act(g, "p1", { type: "moveCard", cardId: spell, to: "hand", force: true });
  g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
  return { g, spell };
}

/** Répond à la question de salle suivante quand il y a un embranchement. */
function goTo(g: GameState, room: string): GameState {
  return resolveAll(act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: [`choix:${room}`] }));
}

describe("Salles de donjon (309)", () => {
  it("toutes les salles des quatre donjons sont lues", () => {
    for (const name of Object.keys(DUNGEON_TEXTS))
      for (const room of dungeonRooms(name))
        expect(cardSupport(fakeCard(name, { typeLine: "Enchantment", oracleText: roomTriggerText(room) })), room.name).toEqual({ level: "full", unknown: [] });
  });

  it("Veils of Fear : chaque joueur, lanceur compris, défausse une carte ou perd 2 PV", () => {
    let { g } = venturePast("Tomb of Annihilation", "Trapped Entry");
    g = goTo(g, "Veils of Fear");
    const first = g.cards[pending(g)!]!.cardChoice!;
    expect(first.playerId).toBe("p1");
    const card = first.options[1]!;
    expect(g.cards[card]!.zone).toBe("hand");
    const life = g.players.p2!.life;
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: [card] }));
    // 101.4 : rien n'a lieu avant le choix de tous.
    expect(g.cards[card]!.zone).toBe("hand");
    // p2 choisit la capacité : il perd les PV.
    const second = pending(g)!;
    expect(g.cards[second]!.cardChoice!.playerId).toBe("p2");
    g = resolveAll(act(g, "p2", { type: "chooseCards", cardId: second, cardIds: [second] }));
    expect(g.players.p2!.life).toBe(life - 2);
    expect(g.cards[card]!.zone).toBe("graveyard");
  });

  it("Oubliette : défausser une carte, puis sacrifier une créature, un artefact et un terrain", () => {
    let beast = "", rock = "", land = "";
    let { g } = venturePast("Tomb of Annihilation", "Trapped Entry", (g) => {
      [g, beast] = put(g, "p1", creature("Bête", 2, 2), 1);
      [g, rock] = put(g, "p1", fakeCard("Caillou", { typeLine: "Artifact" }), 1);
      [g, land] = put(g, "p1", fakeCard("Terre", { typeLine: "Basic Land — Forest" }), 1);
      return g;
    });
    const hand = g.players.p1!.zones.hand.length;
    g = goTo(g, "Oubliette");
    expect(g.replacementChoice!.options).toHaveLength(hand);
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: g.replacementChoice!.options[0]!.id }));
    for (const id of [beast, rock, land]) expect(g.cards[id]!.zone).toBe("graveyard");
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1);
  });

  it("Oubliette : une créature-artefact ne sert de créature que si un autre artefact reste à sacrifier (101.3)", () => {
    let golem = "", beast = "";
    let { g } = venturePast("Tomb of Annihilation", "Trapped Entry", (g) => {
      [g, golem] = put(g, "p1", creature("Golem", 2, 2, { typeLine: "Artifact Creature — Golem" }), 1);
      [g, beast] = put(g, "p1", creature("Bête", 2, 2), 1);
      return g;
    });
    g = goTo(g, "Oubliette");
    // Seul le choix de la carte à défausser est posé : la Bête est la créature, le Golem l'artefact.
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: g.replacementChoice!.options[0]!.id }));
    expect(g.replacementChoice).toBeFalsy();
    for (const id of [golem, beast]) expect(g.cards[id]!.zone).toBe("graveyard");
  });

  it("Runestone Caverns : les deux cartes exilées restent jouables", () => {
    let { g } = venturePast("Dungeon of the Mad Mage", "Lost Level");
    g = goTo(g, "Runestone Caverns");
    const exiled = g.players.p1!.zones.exile;
    expect(exiled).toHaveLength(2);
    for (const id of exiled) expect(g.cards[id]!.castPermission, id).toBeDefined();
  });

  it("Mad Wizard's Lair : trois cartes piochées et révélées, une seule peut être lancée gratuitement", () => {
    const { g } = venturePast("Dungeon of the Mad Mage", "Deep Mines", (g) => {
      for (let n = 0; n < 6; n++) [g] = inLibrary(g, "p1", creature(`Piochée ${n}`, 1, 1), n);
      return g;
    });
    const choice = g.cards[pending(g)!]!.cardChoice!;
    expect(choice.options).toHaveLength(3);
    for (const id of choice.options) expect(g.cards[id]!.zone).toBe("hand");
  });

  it("Throne of the Dead Three : la créature arrive avec trois marqueurs +1/+1 et la défense talismanique", () => {
    let { g } = venturePast("Undercity", "Archives", (g) => {
      for (let n = 0; n < 4; n++) [g] = inLibrary(g, "p1", creature(`Élue ${n}`, 2, 2), n);
      return g;
    });
    // Le choix se fait pendant la résolution, parmi les dix cartes révélées.
    const choice = g.replacementChoice!;
    expect(choice.playerId).toBe("p1");
    const picked = choice.options[0]!.id;
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: picked }));
    expect(g.cards[picked]!.zone).toBe("battlefield");
    expect(g.cards[picked]!.counters["+1/+1"]).toBe(3);
    expect(hasKeyword(g, g.cards[picked]!, "Hexproof")).toBe(true);
    expect(g.players.p1!.completedDungeons).toEqual(["Undercity"]);
  });
});
