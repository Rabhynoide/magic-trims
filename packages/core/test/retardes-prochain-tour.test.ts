import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { cantAttackPlayer } from "../src/combat.js";
import { characteristics } from "../src/layers.js";
import { attackTaxPerCreature, combatDuties } from "../src/statics.js";
import { ATTACKS_EACH_COMBAT } from "../src/text.js";
import { fakeCard, endTurn, newTestGame, nextStepNoBlocks } from "./helpers.js";
import { act, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";
import type { CardData, GameState } from "../src/types.js";

// « Until your next turn, … » (611.2a) : effets statiques portés par un emblème temporaire, retiré au début du prochain tour du lanceur.
// Textes Oracle exacts de Scryfall (chapitres de saga repris tels quels dans un rituel pour isoler la phrase).

const ESCAPE = fakeCard("Chronomantic Escape", {
  typeLine: "Sorcery",
  manaCost: "{4}{W}{W}",
  colors: ["W"],
  oracleText: "Until your next turn, creatures can't attack you. Exile Chronomantic Escape with three time counters on it.\nSuspend 3—{2}{W} (Rather than cast this card from your hand, you may pay {2}{W} and exile it with three time counters on it. At the beginning of your upkeep, remove a time counter. When the last is removed, you may cast it without paying its mana cost.)",
});
const sorcery = (name: string, text: string): CardData => fakeCard(name, { typeLine: "Sorcery", manaCost: "{W}", colors: ["W"], oracleText: text });
const AKROAN = sorcery("Akroan II", "Until your next turn, creatures your opponents control attack each combat if able.");
const YOJIMBO = sorcery("Yojimbo II", "Until your next turn, creatures can't attack you unless their controller pays {2} for each of those creatures.");
const SONG = sorcery("Song I", 'Until your next turn, creatures you control gain "{T}: Add one mana of any color."');
const BEAR = fakeCard("Grizzly Bears", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", colors: ["G"], oracleText: "" });

function cast(g: GameState, card: CardData, pool = "W"): GameState {
  let id: string;
  [g, id] = inHand(g, "p1", card);
  g = mana(g, "p1", pool);
  return resolveAll(act(g, "p1", { type: "castSpell", cardId: id }));
}
/** Les emblèmes temporaires du lanceur. */
const effects = (g: GameState) => g.players.p1!.zones.command.filter((id) => g.cardData[g.cards[id]!.cardId]?.typeLine === "Emblem").length;

describe("Jusqu'à ton prochain tour : statiques d'un emblème temporaire", () => {
  it("les phrases sont lues", () => {
    expect(cardSupport(ESCAPE)).toEqual({ level: "full", unknown: [] });
    for (const c of [AKROAN, YOJIMBO, SONG]) expect(cardSupport(c), c.name).toEqual({ level: "full", unknown: [] });
  });

  it("Chronomantic Escape : les créatures ne peuvent pas attaquer le lanceur jusqu'à son prochain tour", () => {
    let g = toMain(newTestGame(3));
    let bear: string;
    [g, bear] = put(g, "p2", BEAR);
    g = cast(g, ESCAPE, "WWWWWW");
    expect(cantAttackPlayer(g, g.cards[bear]!, "p1")).toMatch(/ne peuvent pas attaquer/);
    expect(cantAttackPlayer(g, g.cards[bear]!, "p3")).toBeNull();
    g = resolveAll(endTurn(g, "p1"));
    expect(cantAttackPlayer(g, g.cards[bear]!, "p1")).not.toBeNull();
    g = resolveAll(endTurn(g, "p2"));
    g = resolveAll(endTurn(g, "p3"));
    expect(g.turn.activePlayerId).toBe("p1");
    expect(effects(g)).toBe(0);
    expect(cantAttackPlayer(g, g.cards[bear]!, "p1")).toBeNull();
  });

  it("The Akroan War II : les créatures des adversaires attaquent à chaque combat si possible, pas les siennes", () => {
    let g = toMain(newTestGame(2));
    let theirs: string, ours: string;
    [g, theirs] = put(g, "p2", BEAR);
    [g, ours] = put(g, "p1", BEAR, 1);
    g = cast(g, AKROAN);
    expect(combatDuties(g, g.cards[theirs]!).has(ATTACKS_EACH_COMBAT)).toBe(true);
    expect(combatDuties(g, g.cards[ours]!).has(ATTACKS_EACH_COMBAT)).toBe(false);
    g = resolveAll(endTurn(g, "p1"));
    // Au tour de p2, l'ours doit attaquer : la déclaration s'arrête sur lui.
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: theirs, defender: "p1" }] });
    g = resolveAll(endTurn(nextStepNoBlocks(nextStepNoBlocks(g)), "p2"));
    expect(g.turn.activePlayerId).toBe("p1");
    expect(combatDuties(g, g.cards[theirs]!).has(ATTACKS_EACH_COMBAT)).toBe(false);
  });

  it("Summon: Yojimbo II, III : taxe de {2} par créature qui attaque le lanceur", () => {
    let g = toMain(newTestGame(2));
    expect(attackTaxPerCreature(g, "p1")).toBe(0);
    g = cast(g, YOJIMBO);
    expect(attackTaxPerCreature(g, "p1")).toBe(2);
    expect(attackTaxPerCreature(g, "p2")).toBe(0);
    g = resolveAll(endTurn(g, "p1"));
    expect(attackTaxPerCreature(g, "p1")).toBe(2);
    g = resolveAll(endTurn(g, "p2"));
    expect(attackTaxPerCreature(g, "p1")).toBe(0);
  });

  it("Song of Freyalise I, II : les créatures du lanceur ont « {T}: Add one mana of any color. »", () => {
    let g = toMain(newTestGame(2));
    let ours: string, theirs: string;
    [g, ours] = put(g, "p1", BEAR);
    [g, theirs] = put(g, "p2", BEAR, 1);
    g = cast(g, SONG);
    expect(characteristics(g, g.cards[ours]!).abilities).toContain("{T}: Add one mana of any color.");
    expect(characteristics(g, g.cards[theirs]!).abilities).not.toContain("{T}: Add one mana of any color.");
    g = resolveAll(endTurn(g, "p1"));
    g = resolveAll(endTurn(g, "p2"));
    expect(characteristics(g, g.cards[ours]!).abilities).not.toContain("{T}: Add one mana of any color.");
  });
});
