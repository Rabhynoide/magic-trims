import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };
import argentum from "./argentum-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

const real = (name: string): CardData => {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o });
};

const effectsOf = (text: string) => parseSpellEffects(text, "Carte test");
const WHO = { all: "all", opponents: "opponents" } as const;

// Normalisation, lot 2 : verbes supplémentaires, phrases doubles, quantités, filtres « your opponents control », bonus de groupe.
describe("Sujet joueur : autres verbes, quantités et phrases doubles", () => {
  it.each([
    ["Each player sacrifices a creature.", { type: "sacrificeMany", who: WHO.all, count: 1, filter: { types: ["creature"], notTypes: [], controller: "you" } }],
    ["Defending player sacrifices a creature.", { type: "sacrificeMany", who: "defending", count: 1, filter: { types: ["creature"], notTypes: [], controller: "you" } }],
    ["Each player shuffles.", { type: "shuffle", who: "all" }],
    ["Target player shuffles.", { type: "shuffle", who: { target: 0 } }],
    ["Each opponent gets a poison counter.", { type: "poison", who: "opponents", count: 1 }],
    ["Target player gets two poison counters.", { type: "poison", who: { target: 0 }, count: 2 }],
    ["Each player discards their hand.", { type: "discardHand", who: "all" }],
    ["Each opponent discards their hand.", { type: "discardHand", who: "opponents" }],
    ["Each opponent loses X life.", { type: "life", who: "opponents", amount: "-X" }],
    ["Target player draws X cards.", { type: "draw", who: { target: 0 }, count: "X" }],
  ])("« %s »", (text, effect) => {
    const r = effectsOf(text);
    expect(r.unknown).toEqual([]);
    expect(r.effects).toEqual([effect]);
  });

  it("jetons : « each player creates a 1/1 white Soldier creature token »", () => {
    const r = effectsOf("Each player creates a 1/1 white Soldier creature token.");
    expect(r.unknown).toEqual([]);
    expect(r.effects).toMatchObject([{ type: "token", count: 1, who: "all", tapped: false, token: { power: "1", toughness: "1", subtypes: ["Soldier"] } }]);
  });

  it("phrases doubles : le sujet est partagé, ou change (« and you gain »)", () => {
    expect(effectsOf("Each player draws two cards and loses 2 life.").effects).toEqual([
      { type: "draw", who: "all", count: 2 },
      { type: "life", who: "all", amount: -2 },
    ]);
    // Une seule cible, même quand les deux verbes la nomment.
    const r = effectsOf("Target player draws a card and loses 1 life.");
    expect(r.targets).toHaveLength(1);
    expect(r.effects).toEqual([
      { type: "draw", who: { target: 0 }, count: 1 },
      { type: "life", who: { target: 0 }, amount: -1 },
    ]);
    expect(effectsOf("Target player loses 2 life and you gain 2 life.").effects).toEqual([
      { type: "life", who: { target: 0 }, amount: -2 },
      { type: "life", who: "you", amount: 2 },
    ]);
  });

  it("une phrase double dont la seconde moitié n'est pas lue ne crée aucune cible", () => {
    const r = effectsOf("Target player draws a card and does something strange.");
    expect(r.unknown).toHaveLength(1);
    expect(r.targets).toEqual([]);
  });

  it("quantités : « equal to », « where X is », « for each » avec un sujet joueur", () => {
    expect(effectsOf("Target player draws cards equal to the number of creatures you control.").effects).toMatchObject([{ type: "draw", who: { target: 0 }, count: { perPermanent: { types: ["creature"], controller: "you" } } }]);
    expect(effectsOf("Each opponent loses life equal to the number of creatures you control.").effects).toMatchObject([{ type: "life", who: "opponents", amount: { negative: true } }]);
    expect(effectsOf("Target opponent gains 2 life for each creature you control.").effects).toMatchObject([{ type: "life", who: { target: 0 }, amount: { times: 2 } }]);
  });

  it("une quantité qui dépend de chaque joueur (« they control ») est lue séparément pour chacun", () => {
    expect(effectsOf("Each player draws a card for each creature they control.").effects).toMatchObject([{ type: "draw", who: "all", count: { perPlayer: { permanents: { types: ["creature"] } } } }]);
    expect(effectsOf("Each player loses life equal to the number of cards in their hand.").effects).toMatchObject([{ type: "life", who: "all", amount: { perPlayer: { cards: "hand" }, negative: true } }]);
  });

  it("« that player » reprend le joueur ciblé juste avant (Pulling Teeth), sinon le joueur de l'événement", () => {
    const pulling = (argentum as { name: string; oracleText: string }[]).find((c) => c.name === "Pulling Teeth")!;
    const r = parseSpellEffects(pulling.oracleText, "Pulling Teeth");
    expect(r.unknown).toEqual([]);
    expect(r.effects.filter((e) => e.type === "discardPlayers").map((e) => (e as { who: unknown }).who)).toEqual([{ target: 0 }, { target: 0 }]);
    expect(effectsOf("That player discards a card.").effects).toEqual([{ type: "discardPlayers", who: "event", count: 1 }]);
  });

  it("le sujet est repris après une virgule : « Target player draws three cards, discards three cards »", () => {
    const r = effectsOf("Target player draws three cards, then discards three cards.");
    expect(r.unknown).toEqual([]);
    expect(r.effects).toEqual([
      { type: "draw", who: { target: 0 }, count: 3 },
      { type: "discardPlayers", who: { target: 0 }, count: 3 },
    ]);
  });

  it("« each player sacrifices » : chacun choisit, dans l'ordre du tour", () => {
    let g = newTestGame(2, 11);
    g = structuredClone(g);
    const put = (pid: string, name: string) => {
      const id = g.players[pid]!.zones.hand[0]!;
      const cardId = g.cards[id]!.cardId;
      g.cardData[cardId] = { ...fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{0}" }), id: cardId };
      g = act(g, pid, { type: "moveCard", cardId: id, to: "battlefield", force: true });
      return id;
    };
    const a = put("p1", "Ours A");
    const b = put("p2", "Ours B");
    const spell = g.players.p1!.zones.hand[0]!;
    const sid = g.cards[spell]!.cardId;
    g.cardData[sid] = { ...fakeCard("Fléau", { typeLine: "Sorcery", manaCost: "{0}", oracleText: "Each player sacrifices a creature." }), id: sid };
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    for (let i = 0; i < 20 && g.cards[spell]!.zone === "stack"; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[b]!.zone).toBe("graveyard");
  });

  it("des cartes réelles passent en « full »", () => {
    for (const name of ["Mindwrack Harpy", "Grave Pact", "Reforge the Soul", "Wheel of Fate", "Camaraderie", "Massacre Wurm", "Ruinous Ultimatum"]) {
      expect(cardSupport(real(name)), name).toMatchObject({ level: "full", unknown: [] });
    }
  });
});

describe("Filtres « your opponents control » et bonus de groupe", () => {
  it.each([
    ["Destroy all creatures your opponents control.", "destroyAll"],
    ["Exile all creatures your opponents control.", "exileAll"],
    ["Put a -1/-1 counter on each creature your opponents control.", "counterAll"],
  ])("« %s »", (text, type) => {
    const r = effectsOf(text);
    expect(r.unknown).toEqual([]);
    expect(r.effects).toMatchObject([{ type, filter: { types: ["creature"], controller: "opponent" } }]);
  });

  it("« an opponent controls », « your opponents control » donnent le même filtre, « you don't control » compte aussi un coéquipier (102.3)", () => {
    const filters = ["Destroy all creatures an opponent controls.", "Destroy all creatures your opponents control.", "Destroy all creatures you don't control."].map(
      (t) => (effectsOf(t).effects[0] as { filter: unknown }).filter,
    );
    expect(filters[1]).toEqual(filters[0]);
    expect(filters[0]).toMatchObject({ controller: "opponent" });
    expect(filters[2]).toMatchObject({ controller: "notYou" });
  });

  it("« creatures get », « each creature gets », « all creatures get » : un seul effet de groupe", () => {
    const base = { type: "grantAll", filter: { types: ["creature"], notTypes: [], controller: "you" }, keywords: [], power: 1, toughness: 1 };
    for (const text of ["Creatures you control get +1/+1 until end of turn.", "Each creature you control gets +1/+1 until end of turn."]) {
      const r = effectsOf(text);
      expect(r.unknown, text).toEqual([]);
      expect(r.effects, text).toEqual([base]);
    }
    expect(effectsOf("Each creature gets +1/+1 until end of turn.").effects).toEqual([{ type: "grantAll", filter: { types: ["creature"], notTypes: [] }, keywords: [], power: 1, toughness: 1 }]);
    expect(effectsOf("Creatures your opponents control get -1/-1 until end of turn.").effects).toMatchObject([{ type: "grantAll", filter: { controller: "opponent" }, power: -1, toughness: -1 }]);
    expect(effectsOf("Each creature you control gains trample until end of turn.").effects).toMatchObject([{ type: "grantAll", keywords: ["trample"] }]);
  });

  it("un nom ou un pronom n'est jamais lu comme un type de créature (« He gains indestructible »)", () => {
    expect(effectsOf("He gains indestructible until end of turn.").unknown).toHaveLength(1);
    expect(effectsOf("Hercules gains indestructible until end of turn.").unknown).toHaveLength(1);
  });

  it("une cible n'est pas un groupe", () => {
    expect(effectsOf("Target creature gets +2/+2 until end of turn.").effects).toMatchObject([{ type: "pumpTarget" }]);
    expect(effectsOf("Target creatures get +1/+1 until end of turn.").unknown).toHaveLength(1);
  });
});
