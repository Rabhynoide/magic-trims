// Mots-clés de combat gagnés jusqu'à la fin du tour : ombre, intimidation, cavalerie, traversées (702.14),
// protection contre une couleur (702.16). Le combat les gérait déjà ; ils sont maintenant lus quand un effet les donne.
import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { blockRestriction, hasKeyword, protectedFrom } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Textes Oracle exacts (Scryfall). */
const ORACLE: Record<string, { typeLine: string; oracleText: string }> = {
  "River Merfolk": { typeLine: "Creature — Merfolk", oracleText: "{U}: This creature gains mountainwalk until end of turn. (It can't be blocked as long as defending player controls a Mountain.)" },
  "Dauthi Embrace": { typeLine: "Enchantment", oracleText: "{B}{B}: Target creature gains shadow until end of turn. (It can block or be blocked by only creatures with shadow.)" },
  "Nature's Cloak": { typeLine: "Sorcery", oracleText: "Green creatures you control gain forestwalk until end of turn. (They can't be blocked as long as defending player controls a Forest.)" },
  "Crimson Acolyte": { typeLine: "Creature — Human Cleric", oracleText: "Protection from red\n{W}: Target creature gains protection from red until end of turn." },
  "Mother of Runes": { typeLine: "Creature — Human Cleric", oracleText: "{T}: Target creature you control gains protection from the color of your choice until end of turn." },
  "Gods Willing": { typeLine: "Instant", oracleText: "Target creature you control gains protection from the color of your choice until end of turn. (It can't be blocked, targeted, dealt damage, enchanted, or equipped by anything of that color.)\nScry 1." },
  "Hideous Visage": { typeLine: "Sorcery", oracleText: "Creatures you control gain intimidate until end of turn. (Each of those creatures can't be blocked except by artifact creatures and/or creatures that share a color with it.)" },
};

function real(name: string): CardData {
  const c = ORACLE[name]!;
  return fakeCard(name, { ...c, ...(/\bCreature\b/.test(c.typeLine) ? { power: "1", toughness: "1" } : {}) });
}

function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

function resolveAll(g: GameState, max = 50): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const BEAR = fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" });

describe("Mots-clés de combat gagnés", () => {
  it("les cartes qui donnent ombre, intimidation, traversée ou protection contre une couleur sont entièrement gérées", () => {
    for (const name of Object.keys(ORACLE)) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("River Merfolk gagne la traversée des montagnes jusqu'à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let merfolk: string;
    [g, merfolk] = put(g, "p1", real("River Merfolk"));
    expect(hasKeyword(g, g.cards[merfolk]!, "Mountainwalk")).toBe(false);
    g = resolveAll(act(mana(g, "p1", "U"), "p1", { type: "activateAbility", cardId: merfolk, index: 0 }));
    expect(hasKeyword(g, g.cards[merfolk]!, "Mountainwalk")).toBe(true);
  });

  it("Dauthi Embrace : la créature ciblée gagne l'ombre et ne peut plus être bloquée par une créature sans ombre", () => {
    let g = toMain(newTestGame(2));
    let embrace: string, bear: string, foe: string;
    [g, embrace] = put(g, "p1", real("Dauthi Embrace"));
    [g, bear] = put(g, "p1", BEAR);
    [g, foe] = put(g, "p2", BEAR);
    g = resolveAll(act(mana(g, "p1", "BB"), "p1", { type: "activateAbility", cardId: embrace, index: 0, targets: [{ kind: "card", id: bear }] }));
    expect(hasKeyword(g, g.cards[bear]!, "Shadow")).toBe(true);
    expect(blockRestriction(g, g.cards[foe]!, g.cards[bear]!)).not.toBeNull();
  });

  it("Crimson Acolyte donne la protection contre le rouge", () => {
    let g = toMain(newTestGame(2));
    let acolyte: string, bear: string;
    [g, acolyte] = put(g, "p1", real("Crimson Acolyte"));
    [g, bear] = put(g, "p1", BEAR);
    expect(protectedFrom(g, g.cards[bear]!, ["R"])).toBe(false);
    g = resolveAll(act(mana(g, "p1", "W"), "p1", { type: "activateAbility", cardId: acolyte, index: 0, targets: [{ kind: "card", id: bear }] }));
    expect(protectedFrom(g, g.cards[bear]!, ["R"])).toBe(true);
  });

  it("Mother of Runes : son contrôleur choisit la couleur à la résolution (608.2d), la protection ne vaut que contre elle", () => {
    let g = toMain(newTestGame(2));
    let mother: string, bear: string;
    [g, mother] = put(g, "p1", real("Mother of Runes"));
    [g, bear] = put(g, "p1", BEAR);
    g = act(g, "p1", { type: "activateAbility", cardId: mother, index: 0, targets: [{ kind: "card", id: bear }] });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    expect(g.replacementChoice?.playerId).toBe("p1");
    expect(g.replacementChoice?.options.map((o) => o.id)).toEqual(["white", "blue", "black", "red", "green"]);
    g = act(g, "p1", { type: "chooseReplacement", optionId: "black" });
    expect(g.replacementChoice).toBeUndefined();
    expect(protectedFrom(g, g.cards[bear]!, ["B"])).toBe(true);
    expect(protectedFrom(g, g.cards[bear]!, ["R"])).toBe(false);
  });
});
