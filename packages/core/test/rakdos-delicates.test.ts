import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { flipCoin } from "../src/pile-ou-face.js";
import { nextRandom } from "../src/rng.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, fakeCard, newTestGame } from "./helpers.js";

// Deck Rakdos, the Showstopper : les cartes délicates (pile ou face remplacé, copies, remplacements, exil lié).
// Oracle exact (Scryfall), généré par scripts/deck-oracle.mts.
const DECK: CardData[] = JSON.parse(readFileSync(new URL("./rakdos-delicates-oracle.json", import.meta.url), "utf8"));

function real(name: string): CardData {
  const c = DECK.find((d) => d.name === name);
  if (!c) throw new Error(`carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost ?? "", manaValue: 0, power: c.power, toughness: c.toughness });
}

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Une carte de la main du joueur, réécrite avec `card`, déplacée dans `to`. */
function place(g: GameState, playerId: string, card: CardData, to: "battlefield" | "hand" | "graveyard", n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  if (to !== "hand") g = act(g, playerId, { type: "moveCard", cardId: id, to, force: true });
  if (to === "battlefield") delete g.cards[id]!.summoningSick;
  return [g, id];
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}

const resolveAll = (g: GameState) => advanceUntil(g, (s) => s.stack.length === 0 && !s.replacementChoice, 60);
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
void mana; void resolveAll; void toMain;

/** Cartes déjà gérées (les autres suivent dans la PR suivante du lot). */
const GEREES = ["Krark's Thumb"];

describe("Rakdos, the Showstopper : cartes délicates", () => {
  it("toutes les cartes délicates sont gérées", () => {
    const manques = DECK.filter((c) => GEREES.includes(c.name)).map((c) => [c.name, cardSupport(c)] as const).filter(([, s]) => s.level !== "full");
    expect(manques.map(([n, s]) => `${n} : ${s.unknown.join(" | ")}`)).toEqual([]);
  });

  it("Krark's Thumb : deux pièces, le joueur garde celle qu'il veut (gagnée par défaut)", () => {
    let g = newTestGame(2);
    [g] = place(g, "p1", real("Krark's Thumb"), "battlefield");
    for (let seed = 1; seed < 30; seed++) {
      const h = structuredClone(g);
      h.rngState = seed;
      const a = nextRandom(seed);
      const b = nextRandom(a.state);
      const won = flipCoin(h, "p1");
      expect(won).toBe(a.value < 0.5 || b.value < 0.5);
      expect(h.rngState).toBe(b.state);
      // Préférence « perdre » : le joueur garde une pièce perdue s'il y en a une.
      const k = structuredClone(g);
      k.rngState = seed;
      expect(flipCoin(k, "p1", { prefer: false })).toBe(a.value < 0.5 && b.value < 0.5);
    }
    // Sans le Pouce : une seule pièce.
    const solo = newTestGame(2);
    solo.rngState = 7;
    expect(flipCoin(solo, "p1")).toBe(nextRandom(7).value < 0.5);
  });

  it("« Whenever you win a coin flip » se déclenche sur un tirage gagné", () => {
    let g = newTestGame(2);
    [g] = place(g, "p1", fakeCard("Chanceux", { typeLine: "Enchantment", oracleText: "Whenever you win a coin flip, you gain 1 life." }), "battlefield");
    let seed = 1;
    while (nextRandom(seed).value >= 0.5) seed++;
    g = toMain(g);
    let spell: string;
    [g, spell] = place(g, "p1", fakeCard("Pièce", { typeLine: "Sorcery", oracleText: "Flip a coin.", manaCost: "", manaValue: 0 }), "hand");
    g.rngState = seed;
    const life = g.players.p1!.life;
    g = act(g, "p1", { type: "castSpell", cardId: spell } as GameAction);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 1);
  });
});
