import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, put, toMain } from "./argentum-helpers.js";
import { staticConditionHolds } from "../src/statics.js";
import { parseStaticCondition } from "../src/statics.js";

// Lot « marqueurs de joueur, marqueurs sur la carte, pioche / PV » (#72, #74, #62, #78) : texte Oracle exact de Scryfall.

const MEDIC = fakeCard("Barrenton Medic", { typeLine: "Creature — Kithkin Cleric", manaCost: "{3}{W}", colors: ["W"], power: "1", toughness: "3", oracleText: "{T}: Prevent the next 1 damage that would be dealt to any target this turn.\nPut a -1/-1 counter on this creature: Untap this creature." });
const CUTTHROAT = fakeCard("Cindering Cutthroat", { typeLine: "Creature — Lizard Assassin", manaCost: "{2}{B}", colors: ["B"], power: "3", toughness: "2", oracleText: "This creature enters with a +1/+1 counter on it if an opponent lost life this turn.\n{1}{B/R}: This creature gains menace until end of turn. (It can't be blocked except by two or more creatures.)" });

const LIGNES: Record<string, [string, string]> = {
  "Patched Plaything": ["Artifact Creature — Toy", "Double strike\nThis creature enters with two -1/-1 counters on it if you cast it from your hand."],
  "Hired Claw": ["Creature — Lizard Mercenary", "Whenever you attack with one or more Lizards, this creature deals 1 damage to target opponent.\n{1}{R}: Put a +1/+1 counter on this creature. Activate only if an opponent lost life this turn and only once each turn."],
  "Infernal Contract": ["Sorcery", "Draw four cards. You lose half your life, rounded up."],
  "Quietus Spike": ["Artifact — Equipment", "Equipped creature has deathtouch.\nWhenever equipped creature deals combat damage to a player, that player loses half their life, rounded up.\nEquip {3}"],
  "Glistening Sphere": ["Artifact", "This artifact enters tapped.\nWhen this artifact enters, proliferate.\n{T}: Add one mana of any color.\nCorrupted — {T}: Add three mana of any one color. Activate only if an opponent has three or more poison counters."],
  "Vivisection Evangelist": ["Creature — Phyrexian Cleric", "Vigilance\nCorrupted — When this creature enters, if an opponent has three or more poison counters, destroy target creature or planeswalker an opponent controls."],
  "The Seedcore": ["Land — Sphere", "{T}: Add {C}.\n{T}: Add one mana of any color. Spend this mana only to cast Phyrexian creature spells.\nCorrupted — {T}: Target 1/1 creature gets +2/+1 until end of turn. Activate only if an opponent has three or more poison counters."],
  "Distorted Curiosity": ["Sorcery", "Corrupted — This spell costs {2} less to cast if an opponent has three or more poison counters.\nDraw two cards."],
  "Fleshless Gladiator": ["Creature — Phyrexian Skeleton", "Corrupted — {2}{B}: Return this card from your graveyard to the battlefield tapped. You lose 1 life. Activate only if an opponent has three or more poison counters."],
  "Chittering Skitterling": ["Creature — Phyrexian Rat", "Corrupted — Sacrifice an artifact or creature: Draw a card. Activate only if an opponent has three or more poison counters and only once each turn."],
  "Viridian Betrayers": ["Creature — Phyrexian Elf Warrior", "This creature has infect as long as an opponent is poisoned. (It deals damage to creatures in the form of -1/-1 counters and to players in the form of poison counters.)"],
};

describe("lot marqueurs de joueur et marqueurs de carte", () => {
  for (const [name, [typeLine, oracleText]] of Object.entries(LIGNES)) {
    it(`${name} est gérée`, () => {
      expect(cardSupport(fakeCard(name, { typeLine, oracleText })).level).toBe("full");
    });
  }
  it("Barrenton Medic et Cindering Cutthroat sont gérées", () => {
    expect(cardSupport(MEDIC).level).toBe("full");
    expect(cardSupport(CUTTHROAT).level).toBe("full");
  });

  it("Corrompu : trois marqueurs de poison chez un adversaire", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", MEDIC);
    const cond = parseStaticCondition("an opponent has three or more poison counters")!;
    expect(cond).toBeTruthy();
    expect(staticConditionHolds(g, cond, g.cards[id]!)).toBe(false);
    g = structuredClone(g);
    g.players["p2"]!.poison = 3;
    expect(staticConditionHolds(g, cond, g.cards[id]!)).toBe(true);
    const poisoned = parseStaticCondition("an opponent is poisoned")!;
    g.players["p2"]!.poison = 0;
    expect(staticConditionHolds(g, poisoned, g.cards[id]!)).toBe(false);
    g.players["p2"]!.poison = 1;
    expect(staticConditionHolds(g, poisoned, g.cards[id]!)).toBe(true);
  });

  it("Barrenton Medic : poser un marqueur -1/-1 en coût dégage la créature", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", MEDIC);
    g = structuredClone(g);
    g.cards[id]!.tapped = true;
    g = act(g, "p1", { type: "activateAbility", cardId: id, index: 1 });
    expect(g.cards[id]!.counters["-1/-1"]).toBe(1);
    expect(g.stack.length).toBe(1);
  });

  it("Cindering Cutthroat arrive avec un marqueur seulement si un adversaire a perdu des PV ce tour", () => {
    let g = toMain(newTestGame(2));
    let a: string;
    [g, a] = put(g, "p1", CUTTHROAT);
    expect(g.cards[a]!.counters["+1/+1"] ?? 0).toBe(0);
    g = structuredClone(g);
    g.players["p2"]!.lifeLost = { turn: g.turn.number, amount: 2 };
    let b: string;
    [g, b] = put(g, "p1", CUTTHROAT, 1);
    expect(g.cards[b]!.counters["+1/+1"]).toBe(1);
  });
});
