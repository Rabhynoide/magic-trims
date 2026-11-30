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

/** Texte Oracle exact (Scryfall, 2026-11-30), sans le texte de rappel. */
const CARDS: Record<string, { typeLine: string; oracleText: string; manaCost?: string; power?: string; toughness?: string }> = {
  "Thunder Dragon": { typeLine: "Creature — Dragon", oracleText: "Flying\nWhen this creature enters, it deals 3 damage to each creature without flying.", power: "5", toughness: "5" },
  "Chaos Maw": { typeLine: "Creature — Elemental", oracleText: "When this creature enters, it deals 3 damage to each other creature.", power: "3", toughness: "3" },
  "Goblin Chainwhirler": { typeLine: "Creature — Goblin Warrior", oracleText: "First strike\nWhen this creature enters, it deals 1 damage to each opponent and each creature and planeswalker they control.", power: "3", toughness: "3" },
  "Pestilence Demon": { typeLine: "Creature — Demon", oracleText: "Flying\n{B}: This creature deals 1 damage to each creature and each player.", power: "6", toughness: "6" },
  "Blasphemous Act": { typeLine: "Sorcery", oracleText: "This spell costs {1} less to cast for each creature on the battlefield.\nBlasphemous Act deals 13 damage to each creature.", manaCost: "{8}{R}" },
};

const real = (name: string): CardData => {
  const c = CARDS[name]!;
  return fakeCard(name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost ?? "", ...(c.power ? { power: c.power, toughness: c.toughness } : {}) });
};

function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

const bear = (name: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", ...extra });
const zone = (g: GameState, id: string) => g.cards[id]!.zone;

describe("Blessures de zone : support", () => {
  for (const [name, c] of Object.entries(CARDS)) {
    it(`${name} est gérée`, () => {
      expect(cardSupport({ name, typeLine: c.typeLine, oracleText: c.oracleText }).level).toBe("full");
    });
  }
  it("lit les listes de victimes", () => {
    const eff = (t: string) => parseSpellEffects(t, "Test").effects[0];
    expect(eff("Test deals 2 damage to each creature and each player.")).toMatchObject({ type: "damageGroup", players: "all" });
    expect(eff("Test deals 1 damage to each creature your opponents control.")).toMatchObject({ type: "damageGroup", permanents: [{ types: ["creature"], controller: "notYou" }] });
    expect(eff("Test deals 3 damage to each opponent and you gain 3 life.")).toMatchObject({ type: "damageGroup", players: "opponents" });
    expect(parseSpellEffects("Test deals 3 damage to each opponent and you gain 3 life.", "Test").effects[1]).toMatchObject({ type: "life", who: "you" });
    // Une cible ou un joueur désigné par ailleurs n'est pas une blessure de zone.
    expect(parseSpellEffects("Test deals 1 damage to each creature that player controls.", "Test").unknown.length).toBeGreaterThan(0);
  });
});

describe("Blessures infligées à chaque permanent qui correspond", () => {
  it("Thunder Dragon épargne les créatures volantes et lui-même", () => {
    let g = newTestGame(2);
    let sol: string, flyer: string, dragon: string;
    [g, sol] = put(g, "p2", bear("Ours"));
    [g, flyer] = put(g, "p2", bear("Oiseau", { oracleText: "Flying", toughness: "5" }));
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    [g, dragon] = inHand(g, "p1", real("Thunder Dragon"));
    g = act(g, "p1", { type: "castSpell", cardId: dragon });
    g = resolveAll(g);
    expect(zone(g, dragon)).toBe("battlefield");
    expect(zone(g, sol)).toBe("graveyard");
    expect(zone(g, flyer)).toBe("battlefield");
    expect(g.cards[flyer]!.damage ?? 0).toBe(0);
  });

  it("Chaos Maw : « each other creature » n'inclut pas la source", () => {
    let g = newTestGame(2);
    let mine: string, theirs: string, maw: string;
    [g, mine] = put(g, "p1", bear("Mon ours"));
    [g, theirs] = put(g, "p2", bear("Ours adverse", { toughness: "4" }));
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    [g, maw] = inHand(g, "p1", real("Chaos Maw"));
    g = act(g, "p1", { type: "castSpell", cardId: maw });
    g = resolveAll(g);
    expect(zone(g, maw)).toBe("battlefield");
    expect(g.cards[maw]!.damage ?? 0).toBe(0);
    expect(zone(g, mine)).toBe("graveyard");
    expect(g.cards[theirs]!.damage).toBe(3);
  });

  it("Goblin Chainwhirler : l'adversaire et ses créatures seulement", () => {
    let g = newTestGame(2);
    let mine: string, theirs: string, whirler: string;
    [g, mine] = put(g, "p1", bear("Mon ours"));
    [g, theirs] = put(g, "p2", bear("Ours adverse", { toughness: "1" }));
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    [g, whirler] = inHand(g, "p1", real("Goblin Chainwhirler"));
    g = act(g, "p1", { type: "castSpell", cardId: whirler });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(39);
    expect(g.players.p1!.life).toBe(40);
    expect(zone(g, theirs)).toBe("graveyard");
    expect(zone(g, mine)).toBe("battlefield");
    expect(g.cards[mine]!.damage ?? 0).toBe(0);
  });

  it("Pestilence Demon : chaque créature et chaque joueur, y compris le contrôleur", () => {
    let g = newTestGame(2);
    let demon: string, other: string;
    [g, demon] = put(g, "p1", real("Pestilence Demon"));
    [g, other] = put(g, "p2", bear("Ours adverse"));
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = structuredClone(g);
    g.players.p1!.manaPool.B = 2;
    g = act(g, "p1", { type: "activateAbility", cardId: demon, index: 0 });
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(39);
    expect(g.players.p2!.life).toBe(39);
    expect(g.cards[demon]!.damage).toBe(1);
    expect(g.cards[other]!.damage).toBe(1);
  });

  it("Blasphemous Act inflige 13 blessures à chaque créature, pas aux joueurs", () => {
    let g = newTestGame(2);
    let spell: string, a: string, b: string;
    [g, a] = put(g, "p1", bear("Mon ours", { toughness: "20" }));
    [g, b] = put(g, "p2", bear("Ours adverse"));
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    [g, spell] = inHand(g, "p1", real("Blasphemous Act"));
    g = structuredClone(g);
    g.players.p1!.manaPool.R = 10;
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    expect(g.cards[a]!.damage).toBe(13);
    expect(zone(g, b)).toBe("graveyard");
    expect(g.players.p2!.life).toBe(40);
  });
});
