import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import { castTimingRestriction } from "../src/statics.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("action acceptée");
  return r.error;
}

const CARDS: Record<string, CardData> = {
  "Defiant Stand": fakeCard("Defiant Stand", { typeLine: "Instant", manaCost: "{1}{W}", colors: ["W"], oracleText: "Cast this spell only during the declare attackers step and only if you've been attacked this step.\nTarget creature gets +1/+3 until end of turn. Untap that creature." }),
  "Angelic Favor": fakeCard("Angelic Favor", { typeLine: "Instant", manaCost: "{3}{W}", colors: ["W"], oracleText: "If you control a Plains, you may tap an untapped creature you control rather than pay this spell's mana cost.\nCast this spell only during combat.\nCreate a 4/4 white Angel creature token with flying. Exile it at the beginning of the next end step." }),
  "Necrologia": fakeCard("Necrologia", { typeLine: "Instant", manaCost: "{3}{B}{B}", colors: ["B"], oracleText: "Cast this spell only during your end step.\nAs an additional cost to cast this spell, pay X life.\nDraw X cards." }),
  "Asinine Antics": fakeCard("Asinine Antics", { typeLine: "Sorcery", manaCost: "{2}{U}{U}", manaValue: 4, colors: ["U"], oracleText: "You may cast this spell as though it had flash if you pay {2} more to cast it.\nFor each creature your opponents control, create a Cursed Role token attached to that creature. (If you control another Role on it, put that one into the graveyard. Enchanted creature is 1/1.)" }),
  "Spider Climb": fakeCard("Spider Climb", { typeLine: "Enchantment — Aura", manaCost: "{G}", colors: ["G"], oracleText: "You may cast this spell as though it had flash. If you cast it any time a sorcery couldn't have been cast, the controller of the permanent it becomes sacrifices it at the beginning of the next cleanup step.\nEnchant creature\nEnchanted creature gets +0/+3 and has reach. (It can block creatures with flying.)" }),
  "Alchemist's Refuge": fakeCard("Alchemist's Refuge", { typeLine: "Land", manaCost: "", manaValue: 0, oracleText: "{T}: Add {C}.\n{G}{U}, {T}: You may cast spells this turn as though they had flash." }),
  "Savage Summoning": fakeCard("Savage Summoning", { typeLine: "Instant", manaCost: "{G}", colors: ["G"], oracleText: "This spell can't be countered.\nThe next creature spell you cast this turn can be cast as though it had flash. That spell can't be countered. That creature enters with an additional +1/+1 counter on it." }),
  "Quick Sliver": fakeCard("Quick Sliver", { typeLine: "Creature — Sliver", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], power: "1", toughness: "1", oracleText: "Flash\nAny player may cast Sliver spells as though they had flash." }),
  "Dosan the Falling Leaf": fakeCard("Dosan the Falling Leaf", { typeLine: "Legendary Creature — Human Monk", manaCost: "{1}{G}{G}", manaValue: 3, colors: ["G"], power: "3", toughness: "3", oracleText: "Players can cast spells only during their own turns." }),
  "Teferi, Mage of Zhalfir": fakeCard("Teferi, Mage of Zhalfir", { typeLine: "Legendary Creature — Human Wizard", manaCost: "{2}{U}{U}{U}", manaValue: 5, colors: ["U"], power: "3", toughness: "4", oracleText: "Flash\nCreature cards you own that aren't on the battlefield have flash.\nEach opponent can cast spells only any time they could cast a sorcery." }),
  "Yeva, Nature's Herald": fakeCard("Yeva, Nature's Herald", { typeLine: "Legendary Creature — Elf Shaman", manaCost: "{2}{G}{G}", manaValue: 4, colors: ["G"], power: "4", toughness: "4", oracleText: "Flash (You may cast this spell any time you could cast an instant.)\nYou may cast green creature spells as though they had flash." }),
  "Silver Scrutiny": fakeCard("Silver Scrutiny", { typeLine: "Sorcery", manaCost: "{X}{U}{U}", manaValue: 2, colors: ["U"], oracleText: "You may cast this spell as though it had flash if X is 3 or less.\nDraw X cards." }),
  "Illusory Angel": fakeCard("Illusory Angel", { typeLine: "Creature — Angel Illusion", manaCost: "{2}{U}", manaValue: 3, colors: ["U"], power: "4", toughness: "4", oracleText: "Cast this spell only if you've cast another spell this turn.\nFlying" }),
  "Grizzly": fakeCard("Grizzly", { typeLine: "Creature — Bear", manaCost: "{G}", colors: ["G"], power: "2", toughness: "2" }),
  "Bolt": fakeCard("Bolt", { typeLine: "Instant", manaCost: "{R}", colors: ["R"], oracleText: "Bolt deals 3 damage to any target." }),
};

function setup(name: string, hand: CardData[], seed = 1): { g: GameState; ids: string[] } {
  let g = newTestGame(2, seed);
  g = structuredClone(g);
  const ids = hand.map((card, i) => {
    const id = g.players.p1!.zones.hand[i]!;
    g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
    return id;
  });
  void name;
  return { g, ids };
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}
function putBf(g: GameState, playerId: string, card: CardData, n: number): { g: GameState; id: string } {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return { g, id };
}

describe("Timing flash : niveau de support", () => {
  it("les cartes de la famille sont lues en entier", () => {
    for (const name of ["Defiant Stand", "Necrologia", "Asinine Antics", "Spider Climb", "Alchemist's Refuge", "Quick Sliver", "Dosan the Falling Leaf", "Teferi, Mage of Zhalfir", "Yeva, Nature's Herald", "Silver Scrutiny", "Illusory Angel"]) {
      expect(cardSupport(CARDS[name]!).unknown, name).toEqual([]);
    }
  });
});

const step = (g: GameState, to: string) => act(g, "p1", { type: "nextStep", to } as GameAction);
const resolveAll = (g: GameState) => {
  for (let i = 0; i < 50 && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
};

describe("« Cast ~ only … » (restrictions de moment)", () => {
  it("Necrologia : seulement pendant sa propre étape de fin de tour", () => {
    let { g, ids } = setup("n", [CARDS["Necrologia"]!]);
    g = step(g, "main1");
    g = mana(g, "p1", "BBBBB");
    expect(refuse(g, "p1", { type: "castSpell", cardId: ids[0]! })).toMatch(/étape de fin/);
    g = step(g, "end");
    g = mana(g, "p1", "BBBBB");
    g = act(g, "p1", { type: "castSpell", cardId: ids[0]!, x: 0 });
    expect(g.stack).toContain(ids[0]);
  });

  it("Angelic Favor : refusé en phase principale, permis pendant le combat", () => {
    let { g, ids } = setup("a", [CARDS["Angelic Favor"]!]);
    g = step(g, "main1");
    g = mana(g, "p1", "WWWW");
    expect(refuse(g, "p1", { type: "castSpell", cardId: ids[0]! })).toMatch(/pendant le combat/);
    g = step(g, "beginCombat");
    g = mana(g, "p1", "WWWW");
    g = act(g, "p1", { type: "castSpell", cardId: ids[0]! });
    expect(g.stack).toContain(ids[0]);
  });

  it("Illusory Angel : seulement après avoir lancé un autre sort ce tour", () => {
    let { g, ids } = setup("i", [CARDS["Illusory Angel"]!, CARDS["Grizzly"]!]);
    g = step(g, "main1");
    g = mana(g, "p1", "UUUG");
    expect(refuse(g, "p1", { type: "castSpell", cardId: ids[0]! })).toMatch(/ne se lance que/);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: ids[1]! }));
    g = mana(g, "p1", "UUU");
    g = act(g, "p1", { type: "castSpell", cardId: ids[0]! });
    expect(g.stack).toContain(ids[0]);
  });
});

describe("« as though it had flash » sur le sort lui-même", () => {
  it("Asinine Antics : {2} de plus pour le lancer hors vitesse de rituel, coût normal sinon", () => {
    let { g, ids } = setup("s", [CARDS["Asinine Antics"]!]);
    g = step(g, "beginCombat");
    g = mana(g, "p1", "UUCC");
    expect(refuse(g, "p1", { type: "castSpell", cardId: ids[0]! })).toMatch(/mana/);
    g = mana(g, "p1", "CC");
    g = act(g, "p1", { type: "castSpell", cardId: ids[0]! });
    expect(g.stack).toContain(ids[0]);
    let h = setup("s2", [CARDS["Asinine Antics"]!]);
    let g2 = step(h.g, "main1");
    g2 = mana(g2, "p1", "UUCC");
    g2 = act(g2, "p1", { type: "castSpell", cardId: h.ids[0]! });
    expect(g2.stack).toContain(h.ids[0]);
  });

  it("Silver Scrutiny : le flash seulement si X vaut 3 ou moins", () => {
    let { g, ids } = setup("x", [CARDS["Silver Scrutiny"]!]);
    g = step(g, "beginCombat");
    g = mana(g, "p1", "UUCCCC");
    expect(refuse(g, "p1", { type: "castSpell", cardId: ids[0]!, x: 4 })).toBeTruthy();
    g = act(g, "p1", { type: "castSpell", cardId: ids[0]!, x: 3 });
    expect(g.stack).toContain(ids[0]);
  });
});

describe("flash donné par un permanent ou un effet", () => {
  it("Spider Climb lancé hors vitesse de rituel : sacrifié au nettoyage", () => {
    let { g, ids } = setup("c", [CARDS["Grizzly"]!, CARDS["Spider Climb"]!]);
    const b = putBf(g, "p1", CARDS["Grizzly"]!, 0);
    g = step(b.g, "beginCombat");
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "castSpell", cardId: ids[1]!, targets: [{ kind: "card", id: b.id }] });
    g = resolveAll(g);
    expect(g.cards[ids[1]!]!.zone).toBe("battlefield");
    g = step(g, "cleanup");
    expect(g.cards[ids[1]!]!.zone).toBe("graveyard");
  });

  it("Alchemist's Refuge : les sorts se lancent avec le flash jusqu'à la fin du tour", () => {
    let { g, ids } = setup("r", [CARDS["Alchemist's Refuge"]!, CARDS["Grizzly"]!]);
    const r = putBf(g, "p1", CARDS["Alchemist's Refuge"]!, 0);
    g = step(r.g, "beginCombat");
    g = mana(g, "p1", "G");
    expect(refuse(g, "p1", { type: "castSpell", cardId: ids[1]! })).toBeTruthy();
    g = mana(g, "p1", "U");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: r.id, index: 0 }));
    expect(g.players.p1!.flashGrants?.length).toBe(1);
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "castSpell", cardId: ids[1]! });
    expect(g.stack).toContain(ids[1]);
  });

  it("Yeva : le flash ne vaut que pour les créatures vertes", () => {
    let { g, ids } = setup("y", [CARDS["Yeva, Nature's Herald"]!, CARDS["Grizzly"]!, CARDS["Asinine Antics"]!]);
    const y = putBf(g, "p1", CARDS["Yeva, Nature's Herald"]!, 0);
    g = step(y.g, "beginCombat");
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "castSpell", cardId: ids[1]! });
    expect(g.stack).toContain(ids[1]);
  });

  it("Dosan : ses deux joueurs sont limités à leur propre tour ; Teferi : seulement les adversaires, à vitesse de rituel", () => {
    let { g } = setup("d", []);
    g = putBf(g, "p1", CARDS["Dosan the Falling Leaf"]!, 0).g;
    expect(castTimingRestriction(g, "p1")).toBe("ownTurn");
    expect(castTimingRestriction(g, "p2")).toBe("ownTurn");
    let h = setup("t", []).g;
    h = putBf(h, "p1", CARDS["Teferi, Mage of Zhalfir"]!, 0).g;
    expect(castTimingRestriction(h, "p1")).toBeNull();
    expect(castTimingRestriction(h, "p2")).toBe("sorcery");
  });
});
