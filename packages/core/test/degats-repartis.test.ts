import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Texte Oracle exact (Scryfall, 2026-12-01), sans le texte de rappel. */
const CARDS: Record<string, { typeLine: string; oracleText: string; manaCost: string }> = {
  "Fire Covenant": { typeLine: "Instant", manaCost: "{1}{R}{R}", oracleText: "As an additional cost to cast this spell, pay X life.\nFire Covenant deals X damage divided as you choose among any number of target creatures." },
  Electrolyze: { typeLine: "Instant", manaCost: "{3}{U}{R}", oracleText: "Electrolyze deals 2 damage divided as you choose among one or two targets.\nDraw a card." },
  "Arc Lightning": { typeLine: "Sorcery", manaCost: "{2}{R}", oracleText: "Arc Lightning deals 3 damage divided as you choose among one, two, or three targets." },
  "Mythos of Vadrok": { typeLine: "Sorcery", manaCost: "{4}{R}{R}", oracleText: "Mythos of Vadrok deals 5 damage divided as you choose among any number of target creatures and/or planeswalkers." },
  Conflagrate: { typeLine: "Sorcery", manaCost: "{X}{R}{R}", oracleText: "Conflagrate deals X damage divided as you choose among any number of targets.\nFlashback—{R}{R}, Discard X cards." },
};

describe("Blessures réparties : lecture", () => {
  for (const [name, c] of Object.entries(CARDS)) {
    it(`${name} : la ligne de blessures est lue`, () => {
      const r = parseSpellEffects(c.oracleText, name);
      expect(r.effects.some((e) => e.type === "damageDivided")).toBe(true);
      expect(r.unknown.filter((u) => /divided/.test(u))).toEqual([]);
    });
  }
  it("Electrolyze : deux emplacements obligatoires, répétables", () => {
    const r = parseSpellEffects(CARDS.Electrolyze!.oracleText, "Electrolyze");
    expect(r.targets).toHaveLength(2);
    expect(r.targets.every((t) => !t.upTo)).toBe(true);
  });
  it("Fire Covenant : un emplacement « n'importe quel nombre » répétable", () => {
    const r = parseSpellEffects(CARDS["Fire Covenant"]!.oracleText, "Fire Covenant");
    expect(r.targets).toMatchObject([{ anyNumber: true, repeatable: true }]);
  });
  it("moins de cibles permises que de blessures : au plus deux cibles différentes", () => {
    const lu = parseSpellEffects("~ deals 4 damage divided as you choose among one or two targets.", "X");
    expect(lu.unknown).toHaveLength(0);
    expect(lu.targets[0]).toMatchObject({ max: 4, repeatable: true, maxDistinct: 2 });
  });
  it("Arc Lightning est « full »", () => {
    expect(cardSupport({ name: "Arc Lightning", ...CARDS["Arc Lightning"]! }).level).toBe("full");
  });
});

const bear = (name: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", ...extra });

function put(g: GameState, playerId: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  return [g, id];
}

describe("Blessures réparties : résolution", () => {
  it("Arc Lightning : 2 blessures sur un ours et 1 sur le joueur", () => {
    let g = newTestGame(2);
    let victim: string;
    [g, victim] = put(g, "p2", bear("Ours", { toughness: "2" }));
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = structuredClone(g);
    const id = g.players.p1!.zones.hand[0]!;
    g.cardData[g.cards[id]!.cardId] = { ...fakeCard("Arc Lightning", { ...CARDS["Arc Lightning"]! }), id: g.cards[id]!.cardId };
    g.players.p1!.manaPool.R = 3;
    g = act(g, "p1", {
      type: "castSpell",
      cardId: id,
      targets: [
        { kind: "card", id: victim },
        { kind: "card", id: victim },
        { kind: "player", id: "p2" },
      ],
    });
    for (let i = 0; i < 10 && g.stack.length > 0; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.cards[victim]!.zone).toBe("graveyard");
    expect(g.players.p2!.life).toBe(39);
  });
});
