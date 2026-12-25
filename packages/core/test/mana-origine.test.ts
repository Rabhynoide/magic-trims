import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/index.js";
import { manaSpentCondHolds } from "../src/statics.js";
import { conditionManaDepense } from "../src/lecteurs/mana-depense.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, mana, put, settle, toMain } from "./ahoy-aide.js";

/** 601.2h : le mana dépensé pour lancer un sort garde sa sorte de source (Trésor, artefact, créature, Désert, Caverne). */

const TRESOR = fakeCard("Treasure", { typeLine: "Token Artifact — Treasure", oracleText: "{T}, Sacrifice this artifact: Add one mana of any color.", manaCost: "", manaValue: 0 });
const SMAUG = fakeCard("Dragon à Trésors", { typeLine: "Creature — Dragon", oracleText: "Whenever you cast a spell, if mana from a Treasure was spent to cast it, you draw a card and lose 1 life.", power: "4", toughness: "4", manaCost: "", manaValue: 0 });
const SORT = fakeCard("Sort", { typeLine: "Instant", oracleText: "You gain 1 life.", manaCost: "{1}", manaValue: 1 });

function avecTresor(): [GameState, string, string] {
  let g = toMain(newTestGame(2));
  [g] = put(g, "p1", SMAUG);
  let tr: string;
  [g, tr] = put(g, "p1", TRESOR, 1);
  g.cards[tr]!.isToken = true;
  const sort = g.players.p1!.zones.hand[0]!;
  g.cardData[g.cards[sort]!.cardId] = { ...SORT, id: g.cards[sort]!.cardId };
  return [g, sort, tr];
}

describe("Mana d'un Trésor dépensé pour lancer le sort (Smaug)", () => {
  it("lecture : conditions et quantités", () => {
    const c = conditionManaDepense("mana from a Treasure was spent to cast it")!;
    expect(c).toMatchObject({ from: "treasure" });
    expect(manaSpentCondHolds("R", "", c, { treasure: 1 })).toBe(true);
    expect(manaSpentCondHolds("R", "", c, { artifact: 1 })).toBe(false);
    const k = conditionManaDepense("three or more mana from creatures was spent to cast it")!;
    expect(k).toMatchObject({ from: "creature", min: 3 });
    expect(manaSpentCondHolds("RRR", "", k, { creature: 2 })).toBe(false);
    expect(conditionManaDepense("mana from a Treasure was spent to activate this ability")).toMatchObject({ from: "treasure", of: "ability" });
  });

  it("payé avec le Trésor : la capacité se déclenche et la source est notée sur le sort", () => {
    let [g, sort, tr] = avecTresor();
    const cartes = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "activateAbility", cardId: tr, index: 0, color: "R" });
    const vie = g.players.p1!.life;
    g = act(g, "p1", { type: "castSpell", cardId: sort });
    expect(g.cards[sort]!.originSpentCast).toMatchObject({ treasure: 1, artifact: 1 });
    g = settle(g);
    // Une carte piochée, un point de vie perdu (et le sort a quitté la main).
    expect(g.players.p1!.zones.hand.length).toBe(cartes - 1 + 1);
    expect(g.players.p1!.life).toBe(vie);
  });

  it("payé avec du mana de la réserve : rien ne se déclenche", () => {
    let [g, sort] = avecTresor();
    g = mana(g, "p1", "R");
    const vie = g.players.p1!.life;
    g = act(g, "p1", { type: "castSpell", cardId: sort });
    expect(g.cards[sort]!.originSpentCast).toBeUndefined();
    g = settle(g);
    expect(g.players.p1!.life).toBe(vie + 1);
  });
});

describe("Cartes lues", () => {
  it("les cartes de la source du mana sont gérées", () => {
    const cartes: [string, string, string][] = [
      ["Smaug", "Creature — Dragon", "Whenever you cast a spell, if mana from a Treasure was spent to cast it, you draw a card and lose 1 life."],
      ["Marut", "Creature — Construct", "Trample\nWhen this creature enters, if mana from a Treasure was spent to cast it, create a Treasure token for each mana from a Treasure spent to cast it. (It's an artifact with \"{T}, Sacrifice this token: Add one mana of any color.\")"],
      ["Kalain", "Legendary Creature — Kobold", "When Kalain enters, create a Treasure token.\nOther creatures you control enter with an additional +1/+1 counter on them for each mana from a Treasure spent to cast them."],
      ["Coin", "Artifact", "Each creature you control enters with an additional +1/+1 counter on it for each mana from an artifact source spent to cast it."],
      ["Prospecting", "Sorcery", "~ deals X damage to each creature. For each mana from a Desert spent to cast this spell, create a tapped Treasure token."],
      ["Bat Colony", "Enchantment", "When this enchantment enters, create a 1/1 black Bat creature token with flying for each mana from a Cave spent to cast it."],
      ["Spoils", "Instant", "Target creature you control gets +1/+0 until end of turn for each mana from a Treasure that was spent to cast this spell. Then that creature deals damage equal to its power to target creature an opponent controls."],
    ];
    for (const [name, typeLine, oracleText] of cartes) expect(cardSupport({ name, typeLine, oracleText }).level, name).toBe("full");
  });
});

describe("Coin of Mastery : un marqueur par mana d'une source artefact", () => {
  it("la créature lancée avec le mana d'un Trésor arrive avec un marqueur +1/+1, pas avec celui de la réserve", () => {
    const PIECE = fakeCard("Pièce", { typeLine: "Artifact", oracleText: "Each creature you control enters with an additional +1/+1 counter on it for each mana from an artifact source spent to cast it.", manaCost: "", manaValue: 0 });
    const OURS = fakeCard("Ours", { typeLine: "Creature — Bear", oracleText: "", power: "2", toughness: "2", manaCost: "{1}", manaValue: 1 });
    const jouer = (avecTresor: boolean) => {
      let g = toMain(newTestGame(2));
      [g] = put(g, "p1", PIECE);
      let tr = "";
      [g, tr] = put(g, "p1", TRESOR, 1);
      g.cards[tr]!.isToken = true;
      const ours = g.players.p1!.zones.hand[0]!;
      g.cardData[g.cards[ours]!.cardId] = { ...OURS, id: g.cards[ours]!.cardId };
      if (avecTresor) g = act(g, "p1", { type: "activateAbility", cardId: tr, index: 0, color: "G" });
      else g = mana(g, "p1", "G");
      g = settle(act(g, "p1", { type: "castSpell", cardId: ours }));
      return g.cards[ours]!.counters["+1/+1"] ?? 0;
    };
    expect(jouer(true)).toBe(1);
    expect(jouer(false)).toBe(0);
  });
});
