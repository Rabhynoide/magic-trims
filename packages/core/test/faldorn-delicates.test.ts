import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { hasKeyword } from "../src/combat.js";
import { colorsOfCost, manaValueOfCost } from "../src/triggers.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";
import deck from "./faldorn-delicates-oracle.json" with { type: "json" };

// Deck Faldorn, Dread Wolf Herald : les cartes délicates (Oracle exact du bulk Scryfall du 20/12).

type Oracle = { name: string; typeLine: string; oracleText: string; manaCost: string; power?: string | null; toughness?: string | null };
function real(name: string): CardData {
  const c = (deck as Oracle[]).find((d) => d.name === name)!;
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost, manaValue: manaValueOfCost(c.manaCost), colors: colorsOfCost(c.manaCost), ...(c.power ? { power: c.power, toughness: c.toughness ?? undefined } : {}) });
}

/** Une carte de la main mise en exil, que son propriétaire peut lancer depuis l'exil en payant son coût. */
function inExile(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "exile", force: true });
  g.cards[id]!.castPermission = { free: false, turn: g.turn.number, lasting: true, reason: "test", caster: playerId };
  return [g, id];
}

const life = (g: GameState, p: string) => g.players[p]!.life;

describe("Deck Faldorn : cartes délicates", () => {
  it("les cartes sont gérées", () => {
    for (const c of deck as Oracle[]) expect(cardSupport(real(c.name)), c.name).toEqual({ level: "full", unknown: [] });
  });
});

describe("Delayed Blast Fireball (608.2e : « instead »)", () => {
  it("lancé depuis la main : 2 blessures à chaque adversaire et à ses créatures, pas aux miennes", () => {
    let g = toMain(newTestGame(2));
    let mine: string, theirs: string, fb: string;
    [g, mine] = put(g, "p1", creature("Ours", 2, 3));
    [g, theirs] = put(g, "p2", creature("Loup", 4, 4));
    [g, fb] = inHand(g, "p1", real("Delayed Blast Fireball"));
    g = mana(g, "p1", "RRC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: fb, targets: [] }));
    expect(life(g, "p2")).toBe(38);
    expect(life(g, "p1")).toBe(40);
    expect(g.cards[theirs]!.damage).toBe(2);
    expect(g.cards[mine]!.damage ?? 0).toBe(0);
  });

  it("lancé depuis l'exil : 5 blessures au lieu de 2", () => {
    let g = toMain(newTestGame(2));
    let theirs: string, fb: string;
    [g, theirs] = put(g, "p2", creature("Loup", 4, 6));
    [g, fb] = inExile(g, "p1", real("Delayed Blast Fireball"));
    g = mana(g, "p1", "RRC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: fb, targets: [] }));
    expect(life(g, "p2")).toBe(35);
    expect(g.cards[theirs]!.damage).toBe(5);
  });
});

describe("Nalfeshnee (707.10, 400.7a)", () => {
  it("copie un sort de créature lancé depuis l'exil : le jeton a la célérité et est sacrifié à l'étape de fin", () => {
    let g = toMain(newTestGame(2));
    let bear: string;
    [g] = put(g, "p1", real("Nalfeshnee"));
    [g, bear] = inExile(g, "p1", creature("Ours", 2, 2, { manaCost: "{1}{G}", manaValue: 2 }));
    g = mana(g, "p1", "GC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: bear, targets: [] }));
    const tokens = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => c.isToken && g.cardData[c.cardId]?.name === "Ours");
    expect(tokens).toHaveLength(1);
    const token = tokens[0]!;
    expect(hasKeyword(g, token, "Haste")).toBe(true);
    expect(g.cards[bear]!.zone).toBe("battlefield");
    expect(hasKeyword(g, g.cards[bear]!, "Haste")).toBe(false);
    // À l'étape de fin, le jeton se sacrifie (la capacité donnée se déclenche) ; l'original reste.
    g = endTurn(g, "p1");
    g = resolveAll(g);
    expect(g.cards[token.instanceId]?.zone ?? "parti").not.toBe("battlefield");
    expect(g.cards[bear]!.zone).toBe("battlefield");
  });

  it("ne copie pas un sort lancé depuis la main", () => {
    let g = toMain(newTestGame(2));
    let bear: string;
    [g] = put(g, "p1", real("Nalfeshnee"));
    [g, bear] = inHand(g, "p1", creature("Ours", 2, 2, { manaCost: "{1}{G}", manaValue: 2 }));
    g = mana(g, "p1", "GC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: bear, targets: [] }));
    expect(g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken)).toHaveLength(0);
  });

  it("la copie d'un Delayed Blast Fireball lancé depuis l'exil n'a pas été lancée depuis l'exil : 2 blessures, et 5 pour l'original", () => {
    let g = toMain(newTestGame(2));
    let fb: string;
    [g] = put(g, "p1", real("Nalfeshnee"));
    [g, fb] = inExile(g, "p1", real("Delayed Blast Fireball"), 1);
    g = mana(g, "p1", "RRC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: fb, targets: [] }));
    expect(life(g, "p2")).toBe(33);
  });
});

describe("River Song's Diary (607.2a, 614.1a)", () => {
  const instant = (name: string) => fakeCard(name, { typeLine: "Instant", oracleText: "Draw a card.", manaCost: "{U}", manaValue: 1, colors: ["U"] });

  it("un éphémère lancé depuis la main par un joueur est exilé avec le Diary en se résolvant", () => {
    let g = toMain(newTestGame(2));
    let diary: string, spell: string;
    [g, diary] = put(g, "p1", real("River Song's Diary"));
    [g, spell] = inHand(g, "p1", instant("Idée"));
    g = mana(g, "p1", "U");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [] }));
    expect(g.cards[spell]!.zone).toBe("exile");
    expect(g.cards[spell]!.exiledWith).toBe(diary);
  });

  it("un sort lancé depuis l'exil n'est pas concerné", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g] = put(g, "p1", real("River Song's Diary"));
    [g, spell] = inExile(g, "p1", instant("Idée"));
    g = mana(g, "p1", "U");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [] }));
    expect(g.cards[spell]!.zone).toBe("graveyard");
  });

  const withExiled = (count: number): [GameState, string] => {
    let g = toMain(newTestGame(2));
    let diary: string;
    [g, diary] = put(g, "p1", real("River Song's Diary"));
    for (let i = 0; i < count; i++) {
      let id: string;
      [g, id] = inHand(g, "p1", instant(`Idée ${i}`), 0);
      g = act(g, "p1", { type: "moveCard", cardId: id, to: "exile", force: true });
      g.cards[id]!.exiledWith = diary;
    }
    return [g, diary];
  };

  it("à l'entretien, avec quatre cartes exilées avec lui : une est tirée au hasard et peut être lancée gratuitement", () => {
    let [g, diary] = withExiled(4);
    g = endTurn(g, "p1");
    g = endTurn(resolveAll(g), "p2");
    for (let i = 0; i < 10 && !g.pendingCast; i++) g = resolveAll(g);
    const offer = g.pendingCast;
    expect(offer?.playerId).toBe("p1");
    expect(g.cards[offer!.cardId]!.exiledWith).toBe(diary);
    expect(g.cards[offer!.cardId]!.castPermission?.free).toBe(true);
  });

  it("avec trois cartes seulement : rien ne se passe", () => {
    let [g] = withExiled(3);
    g = endTurn(g, "p1");
    g = resolveAll(endTurn(resolveAll(g), "p2"));
    expect(g.pendingCast).toBeUndefined();
  });
});
