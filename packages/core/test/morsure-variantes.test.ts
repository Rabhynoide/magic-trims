import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Texte Oracle exact (Scryfall, 2026-12-01). */
const SPELLS: Record<string, string> = {
  "Punishing Punch": "Target creature you control deals damage equal to twice its power to target creature an opponent controls.\nWhen this spell resolves, ...",
  "Fall of the Hammer": "Target creature you control deals damage equal to its power to another target creature.",
  Blood: "Target creature you control deals damage equal to its power to any target.",
};

describe("Morsure : variantes de cible et de quantité", () => {
  it("lit « twice its power », « another target creature » et « any target »", () => {
    const eff = (n: string) => parseSpellEffects(SPELLS[n]!.split("\n")[0]!, n);
    expect(eff("Punishing Punch").effects[0]).toMatchObject({ type: "bite", times: 2 });
    expect(eff("Fall of the Hammer").targets.every((t) => t.distinct)).toBe(true);
    expect(eff("Blood").unknown).toEqual([]);
    expect(cardSupport({ name: "Fall of the Hammer", typeLine: "Instant", oracleText: SPELLS["Fall of the Hammer"]! }).level).toBe("full");
  });

  const bear = (name: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "3", toughness: "3", ...extra });
  function put(g: GameState, playerId: string, card: CardData): [GameState, string] {
    g = structuredClone(g);
    const id = g.players[playerId]!.zones.hand[0]!;
    g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
    g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
    delete g.cards[id]!.summoningSick;
    return [g, id];
  }

  it("Flesh // Blood : la créature blesse un joueur à hauteur de sa force", () => {
    let g = newTestGame(2);
    let mine: string;
    [g, mine] = put(g, "p1", bear("Mon ours"));
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = structuredClone(g);
    const id = g.players.p1!.zones.hand[0]!;
    g.cardData[g.cards[id]!.cardId] = { ...fakeCard("Blood", { typeLine: "Instant", oracleText: SPELLS.Blood!, manaCost: "{2}{R}" }), id: g.cards[id]!.cardId };
    g.players.p1!.manaPool.R = 3;
    g = act(g, "p1", { type: "castSpell", cardId: id, targets: [{ kind: "card", id: mine }, { kind: "player", id: "p2" }] });
    for (let i = 0; i < 10 && g.stack.length > 0; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.players.p2!.life).toBe(37);
  });

  it("Punishing Punch : deux fois la force", () => {
    let g = newTestGame(2);
    let mine: string, theirs: string;
    [g, mine] = put(g, "p1", bear("Mon ours"));
    [g, theirs] = put(g, "p2", bear("Ours adverse", { toughness: "6" }));
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = structuredClone(g);
    const id = g.players.p1!.zones.hand[0]!;
    g.cardData[g.cards[id]!.cardId] = { ...fakeCard("Punishing Punch", { typeLine: "Instant", oracleText: SPELLS["Punishing Punch"]!.split("\n")[0]!, manaCost: "{R}" }), id: g.cards[id]!.cardId };
    g.players.p1!.manaPool.R = 1;
    g = act(g, "p1", { type: "castSpell", cardId: id, targets: [{ kind: "card", id: mine }, { kind: "card", id: theirs }] });
    for (let i = 0; i < 10 && g.stack.length > 0; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.cards[theirs]!.zone).toBe("graveyard");
  });
});
