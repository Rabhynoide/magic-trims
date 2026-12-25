import { describe, expect, it } from "vitest";
import { parseSpellEffects } from "../src/effects.js";

const lire = (texte: string) => parseSpellEffects(texte, "Test");

describe("« any number of », lot 2 : lectures", () => {
  it("Seers : cartes révélées de la main, comptées par « cards revealed this way »", () => {
    const r = lire("Reveal any number of red cards in your hand. ~ deals X damage to any target, where X is the number of cards revealed this way.");
    expect(r.unknown).toEqual([]);
    expect(r.effects[0]).toMatchObject({ type: "revealHandChoose", filter: { colors: ["R"] } });
    expect(r.effects[1]).toMatchObject({ type: "damage", amount: { q: { revealedCount: true } } });
  });
  it("Seer bleu : « pays {1} for each card revealed this way »", () => {
    const r = lire("Reveal any number of blue cards in your hand. Counter target spell unless its controller pays {1} for each card revealed this way.");
    expect(r.unknown).toEqual([]);
    expect(r.effects[1]).toMatchObject({ type: "counter", unless: { manaPer: { amount: { q: { revealedCount: true } }, each: 1 } } });
  });
  it("blessures réparties : le total est la quantité, au plus autant de cibles (maxOf)", () => {
    const r = lire("~ deals X damage divided as you choose among any number of targets, where X is the number of Mountains you control as you cast ~.");
    expect(r.unknown).toEqual([]);
    expect(r.targets[0]).toMatchObject({ anyNumber: true, repeatable: true });
    expect(r.targets[0]!.maxOf).toBeDefined();
    expect(r.effects[0]).toMatchObject({ type: "damageDivided" });
  });
  it("marqueurs répartis selon le cimetière (Undergrowth)", () => {
    const r = lire("Undergrowth — Distribute X +1/+1 counters among any number of target creatures you control, where X is the number of creature cards in your graveyard as you cast ~.");
    expect(r.unknown).toEqual([]);
    expect(r.effects[0]).toMatchObject({ type: "countersDivided" });
  });
  it("sacrifices « and/or tokens » puis « draw that many »", () => {
    const r = lire("Sacrifice any number of artifacts, enchantments, and/or tokens, then draw that many cards.");
    expect(r.unknown).toEqual([]);
    expect(r.effects[0]).toMatchObject({ type: "sacrificeAny" });
  });
  it("Brago : blink de toutes les cibles", () => {
    const r = lire("Exile any number of target nonland permanents you control, then return those cards to the battlefield under their owner's control.");
    expect(r.unknown).toEqual([]);
    expect(r.effects[0]).toMatchObject({ type: "exileTargets", thenReturn: true });
  });
  it("renvoi en main de permanents qu'on possède", () => {
    const r = lire("Return any number of target permanents you own to your hand.");
    expect(r.unknown).toEqual([]);
    expect(r.effects[0]).toMatchObject({ type: "bounce", fromIndex: true });
  });
});

describe("« any number of », lot 3 : lectures", () => {
  it("Magnetic Mountain : le joueur de l'entretien dégage des créatures en payant chacune", () => {
    const r = lire("That player may choose any number of tapped blue creatures they control and pay {4} for each creature chosen this way. If the player does, untap those creatures.");
    expect(r.unknown).toEqual([]);
    expect(r.effects[0]).toMatchObject({ type: "untapPaying", cost: "{4}", filter: { colors: ["U"] } });
  });
  it("Eerie Ultimatum et Seasons Past : autant de cartes que voulu, noms ou valeurs de mana différents", () => {
    expect(lire("Return any number of permanent cards with different names from your graveyard to the battlefield.").effects[0]).toMatchObject({ type: "returnChoose", any: "names", to: "battlefield" });
    expect(lire("Return any number of cards with different mana values from your graveyard to your hand.").effects[0]).toMatchObject({ type: "returnChoose", any: "manaValues", kinds: [] });
  });
});
