import { describe, expect, it } from "vitest";
import { deckBracket } from "../src/deck/bracket.js";
import { GAME_CHANGERS } from "../src/deck/game-changers.js";
import { fakeCard } from "./helpers.js";

const deck = (...names: string[]) => ({ commanders: [], cards: names.map((n) => ({ card: fakeCard(n, {}), quantity: 1 })) });

describe("tranche Commander estimée", () => {
  it("la liste compte 53 Game Changers sans doublon", () => {
    expect(GAME_CHANGERS.length).toBe(53);
    expect(new Set(GAME_CHANGERS).size).toBe(53);
  });
  it("carte à deux faces : reconnue par son nom complet ou sa première face", () => {
    expect(deckBracket(deck("Tergrid, God of Fright // Tergrid's Lantern")).bracket).toBe(3);
    expect(deckBracket(deck("Boom // Bust")).bracket).toBe(4);
  });
  it("aucun Game Changer : tranche 2", () => expect(deckBracket(deck("Sol Ring", "Forest")).bracket).toBe(2));
  it("1 à 3 Game Changers : tranche 3", () => {
    expect(deckBracket(deck("Rhystic Study")).bracket).toBe(3);
    expect(deckBracket(deck("Rhystic Study", "Cyclonic Rift", "The One Ring")).bracket).toBe(3);
  });
  it("4 Game Changers ou plus : tranche 4", () => {
    expect(deckBracket(deck("Rhystic Study", "Cyclonic Rift", "The One Ring", "Mana Vault")).bracket).toBe(4);
  });
  it("destruction massive de terrains (nom ou texte) : tranche 4", () => {
    expect(deckBracket(deck("Armageddon")).bracket).toBe(4);
    const d = { commanders: [], cards: [{ card: fakeCard("Inconnue", { oracleText: "Destroy all lands." }), quantity: 1 }] };
    expect(deckBracket(d).bracket).toBe(4);
  });
  it("trois cartes de tour supplémentaire : tranche 4", () => {
    const e = (n: string) => ({ card: fakeCard(n, { oracleText: "Target player takes an extra turn after this one." }), quantity: 1 });
    expect(deckBracket({ commanders: [], cards: [e("A"), e("B")] }).bracket).toBe(2);
    expect(deckBracket({ commanders: [], cards: [e("A"), e("B"), e("C")] }).bracket).toBe(4);
  });
});

describe("combos à deux cartes et tours supplémentaires", () => {
  it("combo Ruthless : tranche 4", () => {
    const d = deck("Demonic Consultation", "Thassa's Oracle");
    const b = deckBracket(d);
    expect(b.combos).toEqual(["Demonic Consultation + Thassa's Oracle"]);
    expect(b.bracket).toBe(4);
  });
  it("une seule carte du combo : pas de combo", () => expect(deckBracket(deck("Thassa's Oracle")).combos).toEqual([]));
  it("deux cartes de tour supplémentaire dont une à rachat : tranche 4", () => {
    const t = (n: string, o: string) => ({ card: fakeCard(n, { oracleText: o }), quantity: 1 });
    const walk = t("Walk", "Buyback—Sacrifice three Islands. Target player takes an extra turn after this one.");
    const warp = t("Warp", "Target player takes an extra turn after this one.");
    expect(deckBracket({ commanders: [], cards: [warp, t("Warp2", "Take an extra turn after this one.")] }).bracket).toBe(2);
    expect(deckBracket({ commanders: [], cards: [walk, warp] }).bracket).toBe(4);
  });
  it("« saute ce tour » n'est pas une carte de tour supplémentaire", () => {
    const c = { card: fakeCard("Nexus", { oracleText: "If a player would begin an extra turn, that player skips that turn instead." }), quantity: 1 };
    expect(deckBracket({ commanders: [], cards: [c] }).extraTurns).toBe(0);
  });
});

describe("combos à trois cartes", () => {
  it("trois cartes présentes : combo détecté, tranche 4", () => {
    const b = deckBracket(deck("Aberrant Mind Sorcerer", "Capture of Jingzhou", "Helm of the Host"));
    expect(b.combos).toEqual(["Aberrant Mind Sorcerer + Capture of Jingzhou + Helm of the Host"]);
    expect(b.bracket).toBe(4);
  });
  it("deux cartes sur trois : pas de combo", () => {
    expect(deckBracket(deck("Aberrant Mind Sorcerer", "Capture of Jingzhou")).combos).toEqual([]);
  });
});

describe("destruction massive de terrains lue dans le texte", () => {
  const texte = (o: string) => deckBracket({ commanders: [], cards: [{ card: fakeCard("Inconnue", { oracleText: o }), quantity: 1 }] });
  it.each([
    "Each player sacrifices three lands of their choice.",
    "Each player sacrifices X lands of their choice.",
    "Each player sacrifices five lands of their choice. Destructive Force deals 5 damage to each creature.",
    "Threshold — Each player sacrifices all lands they control instead if there are seven or more cards in your graveyard.",
    "Destroy X target lands.",
    "Destroy up to X target lands, where X is the number of verse counters on this enchantment.",
    "Destroy all Islands.",
    "Destroy all Plains. For each land destroyed this way, it deals 1 damage to that land's controller unless they pay {2}.",
  ])("détecté : %s", (o) => expect(texte(o).massLandDenial).toEqual(["Inconnue"]));
  it.each([
    "Destroy two target lands.",
    "Each player sacrifices a land of their choice.",
    "Each player sacrifices two lands of their choice.",
    "Return all Nightstalker permanent cards from your graveyard to the battlefield. Then destroy all Swamps you control.",
    "Nonbasic lands don't untap during their controllers' untap steps.",
    "As long as this artifact is untapped, players can't untap more than one land during their untap steps.",
    "Destroy target land.",
  ])("non détecté : %s", (o) => expect(texte(o).massLandDenial).toEqual([]));
});

describe("terrains de son propre contrôleur", () => {
  it("« exile up to three target lands you control » (blink) n'est pas une destruction massive", () => {
    const d = { commanders: [], cards: [{ card: fakeCard("Gandalf", { oracleText: "When Gandalf enters, exile up to three target lands you control, then return them to the battlefield tapped." }), quantity: 1 }] };
    expect(deckBracket(d).massLandDenial).toEqual([]);
  });
});
