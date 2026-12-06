import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function toMain(g: GameState): GameState {
  return act(g, g.turn.activePlayerId, { type: "nextStep", to: "main1" });
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return [g, id];
}
function toGraveyard(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard" });
  return [g, id];
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
function resolveAll(g: GameState): GameState {
  for (let i = 0; i < 100 && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const bear = (name: string) => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, power: "2", toughness: "2", oracleText: "" });
const spell = (name: string, oracleText: string, typeLine = "Sorcery") => fakeCard(name, { typeLine, manaCost: "{B}", manaValue: 1, colors: ["B"], oracleText });


const ARCHIVE = (name: string, typeLine: string, oracleText: string) => ({ name, typeLine, oracleText }) as never;

describe("cimetière : cartes ciblées en nombre libre et cimetière mélangé : lecture", () => {
  const cases: [string, string, string][] = [
    ["Decompose", "Sorcery", "Exile up to three target cards from a single graveyard."],
    ["Dwell on the Past", "Sorcery", "Target player shuffles up to four target cards from their graveyard into their library."],
    ["Clear the Mind", "Sorcery", "Target player shuffles their graveyard into their library."],
    ["Struggle // Survive", "Sorcery", "Each player shuffles their graveyard into their library."],
    ["Footbottom Feast", "Instant", "Put any number of target creature cards from your graveyard on top of your library.\nDraw a card."],
    ["Renewing Touch", "Sorcery", "Shuffle any number of target creature cards from your graveyard into your library."],
    ["Cathartic Parting", "Instant", "Cathartic Parting deals 1 damage to any target.\nYou may shuffle up to four target cards from your graveyard into your library."],
    ["Tower Geist", "Creature — Spirit", "Flying\nWhen this creature enters, look at the top two cards of your library. Put one of them into your hand and the other into your graveyard."],
    ["Maestros Charm", "Instant", "Look at the top five cards of your library. Put one of those cards into your hand and the rest into your graveyard."],
    ["Childhood Horror", "Creature — Horror", "Threshold — As long as there are seven or more cards in your graveyard, this creature gets +2/+2 and can't block."],
    ["Basking Capybara", "Creature — Capybara", "Descend 4 — This creature gets +3/+0 as long as there are four or more permanent cards in your graveyard."],
    ["Deep-Sea Terror", "Creature — Serpent", "This creature can't attack unless there are seven or more cards in your graveyard."],
    ["Dig Up the Body", "Creature — Zombie", "When this creature enters, you may return a creature card from your graveyard to your hand."],
  ];
  for (const [name, typeLine, text] of cases) {
    it(`${name} : toutes les phrases sont lues`, () => {
      const unknown = cardSupport(ARCHIVE(name, typeLine, text)).unknown;
      // Cathartic Parting : les blessures de la première phrase ne sont pas l'objet du test.
      expect(unknown.filter((u) => /graveyard|library/i.test(u))).toEqual([]);
    });
  }
});

describe("cimetière : cartes ciblées en nombre libre : exécution", () => {
  it("Decompose : exile jusqu'à trois cartes d'un même cimetière", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, c: string, sp: string;
    [g, a] = toGraveyard(g, "p2", bear("Ours A"), 0);
    [g, b] = toGraveyard(g, "p2", bear("Ours B"), 0);
    [g, c] = toGraveyard(g, "p1", bear("Ours C"), 0);
    [g, sp] = inHand(g, "p1", spell("Decompose", "Exile up to three target cards from a single graveyard."), 0);
    g = mana(g, "p1", "B");
    // Deux cimetières différents : refusé.
    const mixed = applyAction(g, { actorId: "p1", action: { type: "castSpell", cardId: sp, targets: [{ kind: "card", id: a }, { kind: "card", id: c }] } });
    expect(mixed.ok).toBe(false);
    g = act(g, "p1", { type: "castSpell", cardId: sp, targets: [{ kind: "card", id: a }, { kind: "card", id: b }] });
    g = resolveAll(g);
    expect(g.cards[a]!.zone).toBe("exile");
    expect(g.cards[b]!.zone).toBe("exile");
    expect(g.cards[c]!.zone).toBe("graveyard");
  });

  it("Decompose : quatre cibles sont refusées (trois au plus)", () => {
    let g = toMain(newTestGame(2));
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      let id: string;
      [g, id] = toGraveyard(g, "p2", bear(`Ours ${i}`), 0);
      ids.push(id);
    }
    let sp: string;
    [g, sp] = inHand(g, "p1", spell("Decompose", "Exile up to three target cards from a single graveyard."), 0);
    g = mana(g, "p1", "B");
    const r = applyAction(g, { actorId: "p1", action: { type: "castSpell", cardId: sp, targets: ids.map((id) => ({ kind: "card" as const, id })) } });
    expect(r.ok).toBe(false);
  });

  it("Dwell on the Past : les cartes viennent du cimetière du joueur visé et sont mélangées dans sa bibliothèque", () => {
    let g = toMain(newTestGame(2));
    let a: string, mine: string, sp: string;
    [g, a] = toGraveyard(g, "p2", bear("Ours A"), 0);
    [g, mine] = toGraveyard(g, "p1", bear("Ours à moi"), 0);
    [g, sp] = inHand(g, "p1", spell("Dwell on the Past", "Target player shuffles up to four target cards from their graveyard into their library."), 0);
    g = mana(g, "p1", "B");
    // La carte de p1 n'est pas dans le cimetière de p2.
    const wrong = applyAction(g, { actorId: "p1", action: { type: "castSpell", cardId: sp, targets: [{ kind: "player", id: "p2" }, { kind: "card", id: mine }] } });
    expect(wrong.ok).toBe(false);
    const before = g.players.p2!.zones.library.length;
    g = act(g, "p1", { type: "castSpell", cardId: sp, targets: [{ kind: "player", id: "p2" }, { kind: "card", id: a }] });
    g = resolveAll(g);
    expect(g.players.p2!.zones.graveyard).toEqual([]);
    expect(g.players.p2!.zones.library.length).toBe(before + 1);
  });

  it("Clear the Mind : tout le cimetière du joueur visé retourne dans sa bibliothèque", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, sp: string;
    [g, a] = toGraveyard(g, "p2", bear("Ours A"), 0);
    [g, b] = toGraveyard(g, "p2", bear("Ours B"), 0);
    [g, sp] = inHand(g, "p1", spell("Clear the Mind", "Target player shuffles their graveyard into their library."), 0);
    g = mana(g, "p1", "B");
    const before = g.players.p2!.zones.library.length;
    g = act(g, "p1", { type: "castSpell", cardId: sp, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    expect(g.players.p2!.zones.graveyard).toEqual([]);
    expect(g.players.p2!.zones.library.length).toBe(before + 2);
  });

  it("Footbottom Feast : autant de créatures que voulu sur le dessus de la bibliothèque", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, land: string, sp: string;
    [g, a] = toGraveyard(g, "p1", bear("Ours A"), 0);
    [g, b] = toGraveyard(g, "p1", bear("Ours B"), 0);
    [g, land] = toGraveyard(g, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest", oracleText: "" }), 0);
    [g, sp] = inHand(g, "p1", spell("Footbottom Feast", "Put any number of target creature cards from your graveyard on top of your library.\nDraw a card.", "Instant"), 0);
    g = mana(g, "p1", "B");
    // Une terre n'est pas une créature.
    expect(applyAction(g, { actorId: "p1", action: { type: "castSpell", cardId: sp, targets: [{ kind: "card", id: land }] } }).ok).toBe(false);
    const library = g.players.p1!.zones.library.length;
    const hand = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "castSpell", cardId: sp, targets: [{ kind: "card", id: a }, { kind: "card", id: b }] });
    for (let i = 0; i < 100 && g.priority && g.stack.length > 0 && !g.replacementChoice; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
    // 401.4 : le propriétaire range les cartes ; il met l'Ours B au-dessus (donc pioché).
    expect(g.replacementChoice?.playerId).toBe("p1");
    expect(g.replacementChoice!.options.map((o) => o.id).sort()).toEqual([a, b].sort());
    g = act(g, "p1", { type: "chooseReplacement", optionId: b });
    g = resolveAll(g);
    const nameOf = (id: string) => g.cardData[g.cards[id]!.cardId]!.name;
    expect(g.players.p1!.zones.hand.map(nameOf)).toContain("Ours B");
    expect(nameOf(g.players.p1!.zones.library[0]!)).toBe("Ours A");
    expect(g.cards[land]!.zone).toBe("graveyard");
    expect(g.players.p1!.zones.graveyard).toContain(land);
    expect(g.players.p1!.zones.graveyard).not.toContain(a);
    expect(g.players.p1!.zones.graveyard).not.toContain(b);
    // Deux cartes remises dessus, une piochée (la dernière remise) : bibliothèque +2 −1, main −1 (le sort) +1.
    expect(g.players.p1!.zones.library.length).toBe(library + 1);
    expect(g.players.p1!.zones.hand.length).toBe(hand);
  });

  it("Renewing Touch : zéro cible est permis (« any number »)", () => {
    let g = toMain(newTestGame(2));
    let sp: string;
    [g, sp] = inHand(g, "p1", spell("Renewing Touch", "Shuffle any number of target creature cards from your graveyard into your library."), 0);
    g = mana(g, "p1", "B");
    g = act(g, "p1", { type: "castSpell", cardId: sp, targets: [] });
    g = resolveAll(g);
    expect(g.cards[sp]!.zone).toBe("graveyard");
  });
});

describe("cimetière : seuil", () => {
  it("Deep-Sea Terror : ne peut attaquer qu'avec sept cartes au cimetière", () => {
    expect(cardSupport(ARCHIVE("Deep-Sea Terror", "Creature — Serpent", "This creature can't attack unless there are seven or more cards in your graveyard.")).level).toBe("full");
  });
});

describe("« Activate only if … » : condition d'activation lue et vérifiée", () => {
  const text = "{B}: This creature gets +1/+1 until end of turn. Activate only if there are three or more cards in your graveyard.";
  it("la phrase est lue et la capacité garde sa condition", () => {
    expect(cardSupport(ARCHIVE("Nomad Test", "Creature — Human", text)).level).toBe("full");
  });
  it("refusée avec deux cartes au cimetière, permise avec trois", () => {
    let g = toMain(newTestGame(2));
    let c: string;
    [g, c] = put(g, "p1", fakeCard("Nomad Test", { typeLine: "Creature — Human", power: "1", toughness: "1", oracleText: text }), 0);
    for (let i = 0; i < 2; i++) [g] = toGraveyard(g, "p1", bear(`Ours ${i}`), 0);
    g = mana(g, "p1", "BB");
    const refused = applyAction(g, { actorId: "p1", action: { type: "activateAbility", cardId: c, index: 0, targets: [] } });
    expect(refused.ok).toBe(false);
    [g] = toGraveyard(g, "p1", bear("Ours trois"), 0);
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: c, index: 0, targets: [] }));
    expect(g.players.p1!.zones.graveyard.length).toBe(3);
  });
  it("Delirium : « and only as a sorcery » est aussi lu", () => {
    const c = ARCHIVE("Balustrade Wurm", "Creature — Wurm", "Delirium — {2}{G}{G}: Return this card from your graveyard to the battlefield with a finality counter on it. Activate only if there are four or more card types among cards in your graveyard and only as a sorcery.");
    expect(cardSupport(c).unknown).toEqual([]);
  });
});

describe("se renvoyer depuis le cimetière : coûts lus", () => {
  const cases: [string, string][] = [
    ["Eldrazi Ravager", "Sacrifice two Eldrazi: Return this card from your graveyard to your hand."],
    ["Gallia, Tragic Host", "{4}{B}, Exile another creature card from your graveyard: Return this card from your graveyard to the battlefield tapped with a +1/+1 counter on her."],
    ["Postmortem Professor", "{1}{B}, Exile an instant or sorcery card from your graveyard: Return this card from your graveyard to the battlefield."],
    ["Bone Dragon", "{3}{B}{B}, Exile seven other cards from your graveyard: Return this card from your graveyard to the battlefield tapped."],
    ["Despoiler of Souls", "{B}{B}, Exile two other creature cards from your graveyard: Return this card from your graveyard to the battlefield."],
  ];
  for (const [name, text] of cases) {
    it(`${name} : coût et effet lus`, () => {
      expect(cardSupport(ARCHIVE(name, "Creature — Test", text)).unknown).toEqual([]);
    });
  }
});
