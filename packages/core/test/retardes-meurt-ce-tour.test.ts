import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";

// Capacités retardées jusqu'à la fin du tour (603.7c) : « When that creature dies this turn, … » (la créature ciblée, une fois),
// « Whenever a creature dies this turn, … » (à chaque fois). Texte Oracle exact.

const DEFIANCE = fakeCard("Blessed Defiance", { typeLine: "Instant", manaCost: "{W}", manaValue: 1, colors: ["W"], oracleText: "Target creature you control gets +2/+0 and gains lifelink until end of turn. When that creature dies this turn, create a 1/1 white Spirit creature token with flying." });
const FRENZY = fakeCard("Death Frenzy", { typeLine: "Sorcery", manaCost: "{3}{B}{G}", manaValue: 5, colors: ["B", "G"], oracleText: "All creatures get -2/-2 until end of turn. Whenever a creature dies this turn, you gain 1 life." });
const CRESCENDO = fakeCard("Gnawing Crescendo", { typeLine: "Instant", manaCost: "{2}{R}", manaValue: 3, colors: ["R"], oracleText: "Creatures you control get +2/+0 until end of turn. Whenever a nontoken creature you control dies this turn, create a 1/1 black Rat creature token with \"This token can't block.\"" });
// Sort d'appoint (pas une carte testée).
const KILL = fakeCard("Tuer", { typeLine: "Instant", manaCost: "{B}", manaValue: 1, colors: ["B"], oracleText: "Destroy target creature." });

const tokens = (g: ReturnType<typeof newTestGame>, playerId: string) => g.players[playerId]!.zones.battlefield.filter((id) => g.cards[id]!.isToken).length;

describe("Capacités retardées « dies this turn »", () => {
  it("les cartes passent en « full »", () => {
    for (const c of [DEFIANCE, FRENZY, CRESCENDO]) expect(cardSupport(c).level, c.name).toBe("full");
  });

  it("Blessed Defiance : seulement la créature ciblée, et seulement ce tour", () => {
    let g = toMain(newTestGame(2));
    let bear: string, other: string;
    [g, bear] = put(g, "p1", creature("Ours", 2, 2));
    [g, other] = put(g, "p1", creature("Autre", 2, 2));
    let spell: string;
    [g, spell] = inHand(g, "p1", DEFIANCE);
    g = resolveAll(act(mana(g, "p1", "W"), "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: bear }] }));
    let kill: string;
    [g, kill] = inHand(g, "p1", KILL);
    g = resolveAll(act(mana(g, "p1", "B"), "p1", { type: "castSpell", cardId: kill, targets: [{ kind: "card", id: other }] }));
    expect(tokens(g, "p1")).toBe(0);
    [g, kill] = inHand(g, "p1", KILL);
    g = resolveAll(act(mana(g, "p1", "B"), "p1", { type: "castSpell", cardId: kill, targets: [{ kind: "card", id: bear }] }));
    expect(tokens(g, "p1")).toBe(1);
    expect(g.delayedTriggers ?? []).toEqual([]);
  });

  it("Blessed Defiance : la capacité disparaît à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let bear: string;
    [g, bear] = put(g, "p1", creature("Ours", 2, 2));
    let spell: string;
    [g, spell] = inHand(g, "p1", DEFIANCE);
    g = resolveAll(act(mana(g, "p1", "W"), "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: bear }] }));
    g = endTurn(g, "p1");
    let kill: string;
    [g, kill] = inHand(g, "p2", KILL);
    g = resolveAll(act(mana(g, "p2", "B"), "p2", { type: "castSpell", cardId: kill, targets: [{ kind: "card", id: bear }] }));
    expect(g.cards[bear]!.zone).toBe("graveyard");
    expect(tokens(g, "p1")).toBe(0);
  });

  it("Death Frenzy : 1 PV pour chaque créature qui meurt, y compris celles que le sort tue", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", creature("Ours", 2, 2));
    [g] = put(g, "p2", creature("Ours", 2, 2));
    [g] = put(g, "p2", creature("Mastodonte", 4, 4), 1);
    let spell: string;
    [g, spell] = inHand(g, "p1", FRENZY);
    const life = g.players.p1!.life;
    g = act(mana(g, "p1", "BBBGG"), "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    if (g.triggerOrder?.length) g = resolveAll(act(g, "p1", { type: "orderTriggers", ids: g.triggerOrder[0]!.ids }));
    expect(g.players.p1!.life).toBe(life + 2);
  });
});
