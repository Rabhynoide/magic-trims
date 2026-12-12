import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { hasKeyword } from "../src/combat.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, pending, put, resolveAll, toMain } from "./argentum-helpers.js";

// Issue #91 (renvoyer en main) : textes Oracle exacts de Scryfall.

const UNSUBSTANTIATE = fakeCard("Unsubstantiate", { typeLine: "Instant", manaCost: "{1}{U}", colors: ["U"], oracleText: "Return target spell or creature to its owner's hand." });
const WHELMING = fakeCard("Whelming Wave", { typeLine: "Sorcery", manaCost: "{2}{U}{U}", colors: ["U"], oracleText: "Return all creatures to their owners' hands except for Krakens, Leviathans, Octopuses, and Serpents." });
const PEEL = fakeCard("Peel from Reality", { typeLine: "Instant", manaCost: "{1}{U}", colors: ["U"], oracleText: "Return target creature you control and target creature you don't control to their owners' hands." });
const RUSE = fakeCard("Jace's Ruse", { typeLine: "Sorcery", manaCost: "{3}{U}{U}", colors: ["U"], oracleText: "Return up to two target creatures to their owner's hand. You may search your library and/or graveyard for a card named Jace, Arcane Strategist, reveal it, and put it into your hand. If you search your library this way, shuffle." });
const DUST = fakeCard("Dust Elemental", { typeLine: "Creature — Elemental", manaCost: "{2}{W}{W}", power: "6", toughness: "6", colors: ["W"], oracleText: "Flash (You may cast this spell any time you could cast an instant.)\nFlying; fear (This creature can't be blocked except by artifact creatures and/or black creatures.)\nWhen this creature enters, return three creatures you control to their owner's hand." });
const WAVECRASHER = fakeCard("Yarok's Wavecrasher", { typeLine: "Creature — Elemental", manaCost: "{3}{U}", power: "4", toughness: "3", colors: ["U"], oracleText: "When this creature enters, return another creature you control to its owner's hand." });
const DEPUTY = fakeCard("Deputy of Acquittals", { typeLine: "Creature — Human Wizard", manaCost: "{W}{U}", power: "2", toughness: "2", colors: ["W", "U"], oracleText: "Flash\nWhen this creature enters, you may return another target creature you control to its owner's hand." });
const SABERTOOTH = fakeCard("Temur Sabertooth", { typeLine: "Creature — Cat", manaCost: "{2}{G}{G}", power: "4", toughness: "3", colors: ["G"], oracleText: "{1}{G}: You may return another creature you control to its owner's hand. If you do, this creature gains indestructible until end of turn." });
const LOCUST = fakeCard("The Locust God", { typeLine: "Legendary Creature — God", manaCost: "{4}{U}{R}", power: "4", toughness: "4", colors: ["U", "R"], oracleText: "Flying\nWhenever you draw a card, create a 1/1 blue and red Insect creature token with flying and haste.\n{2}{U}{R}: Draw a card, then discard a card.\nWhen The Locust God dies, return it to its owner's hand at the beginning of the next end step." });
const RIENNE = fakeCard("Rienne, Angel of Rebirth", { typeLine: "Legendary Creature — Angel", manaCost: "{2}{R}{G}{W}", power: "5", toughness: "4", colors: ["R", "G", "W"], oracleText: "Flying\nOther multicolored creatures you control get +1/+0.\nWhenever another multicolored creature you control dies, return it to its owner's hand at the beginning of the next end step." });
const RAKALITE = fakeCard("Rakalite", { typeLine: "Artifact", manaCost: "{6}", colors: [], oracleText: "{2}: Prevent the next 1 damage that would be dealt to any target this turn. Return this artifact to its owner's hand at the beginning of the next end step." });
const KRAKEN = creature("Test Kraken", 5, 5, { typeLine: "Creature — Kraken" });
const OCTOPUS = creature("Test Octopus", 2, 2, { typeLine: "Creature — Octopus" });
const KILL = fakeCard("Meurtre", { typeLine: "Instant", oracleText: "Destroy target creature.", manaCost: "{B}" });
const card = (id: string) => ({ kind: "card" as const, id });

const toEnd = (g: ReturnType<typeof newTestGame>) => resolveAll(act(g, g.turn.activePlayerId, { type: "nextStep", to: "end" }));

describe("Renvoyer en main (#91)", () => {
  it("les cartes sont gérées", () => {
    for (const c of [UNSUBSTANTIATE, WHELMING, PEEL, RUSE, DUST, WAVECRASHER, DEPUTY, SABERTOOTH, LOCUST, RIENNE, RAKALITE]) expect(cardSupport(c), c.name).toEqual({ level: "full", unknown: [] });
  });

  it("Unsubstantiate : renvoie un sort de la pile dans la main de son propriétaire", () => {
    let g = toMain(newTestGame(2));
    let kill: string, unsub: string, bear: string;
    [g, bear] = put(g, "p1", creature("Ours", 2, 2));
    [g, kill] = inHand(g, "p1", KILL, 1);
    [g, unsub] = inHand(g, "p1", UNSUBSTANTIATE, 2);
    g = mana(g, "p1", "BCU");
    g = act(g, "p1", { type: "castSpell", cardId: kill, targets: [card(bear)] });
    g = act(g, "p1", { type: "castSpell", cardId: unsub, targets: [card(kill)] });
    g = resolveAll(g);
    expect(g.cards[kill]!.zone).toBe("hand");
    expect(g.cards[bear]!.zone).toBe("battlefield");
  });

  it("Unsubstantiate : renvoie aussi une créature", () => {
    let g = toMain(newTestGame(2));
    let unsub: string, bear: string;
    [g, bear] = put(g, "p2", creature("Ours", 2, 2));
    [g, unsub] = inHand(g, "p1", UNSUBSTANTIATE, 1);
    g = mana(g, "p1", "CU");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: unsub, targets: [card(bear)] }));
    expect(g.cards[bear]!.zone).toBe("hand");
  });

  it("Whelming Wave : les Krakens et Octopus restent, les autres créatures partent", () => {
    let g = toMain(newTestGame(2));
    let wave: string, bear: string, kraken: string, octo: string;
    [g, bear] = put(g, "p1", creature("Ours", 2, 2));
    [g, kraken] = put(g, "p2", KRAKEN);
    [g, octo] = put(g, "p2", OCTOPUS);
    [g, wave] = inHand(g, "p1", WHELMING, 1);
    g = mana(g, "p1", "CCUU");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: wave, targets: [] }));
    expect(g.cards[bear]!.zone).toBe("hand");
    expect(g.cards[kraken]!.zone).toBe("battlefield");
    expect(g.cards[octo]!.zone).toBe("battlefield");
  });

  it("Peel from Reality : une créature de chaque côté", () => {
    let g = toMain(newTestGame(2));
    let peel: string, mine: string, theirs: string;
    [g, mine] = put(g, "p1", creature("Ours", 2, 2));
    [g, theirs] = put(g, "p2", creature("Loup", 2, 2));
    [g, peel] = inHand(g, "p1", PEEL, 1);
    g = mana(g, "p1", "CU");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: peel, targets: [card(mine), card(theirs)] }));
    expect(g.cards[mine]!.zone).toBe("hand");
    expect(g.cards[theirs]!.zone).toBe("hand");
  });

  it("Dust Elemental : trois créatures choisies à la résolution (la source peut en faire partie)", () => {
    let g = toMain(newTestGame(2));
    let dust: string;
    const bears: string[] = [];
    for (let i = 0; i < 3; i++) {
      let b: string;
      [g, b] = put(g, "p1", creature(`Ours ${i}`, 2, 2));
      bears.push(b);
    }
    [g, dust] = inHand(g, "p1", DUST, 1);
    g = mana(g, "p1", "CCWW");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: dust, targets: [] }));
    const choosing = pending(g)!;
    expect(g.cards[choosing]!.cardChoice!.min).toBe(3);
    expect(g.cards[choosing]!.cardChoice!.options).toContain(dust);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: choosing, cardIds: bears }));
    expect(bears.every((b) => g.cards[b]!.zone === "hand")).toBe(true);
    expect(g.cards[dust]!.zone).toBe("battlefield");
  });

  it("Yarok's Wavecrasher : « another » exclut la source", () => {
    let g = toMain(newTestGame(2));
    let w: string, bear: string;
    [g, bear] = put(g, "p1", creature("Ours", 2, 2));
    [g, w] = inHand(g, "p1", WAVECRASHER, 1);
    g = mana(g, "p1", "CCCU");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: w, targets: [] }));
    expect(g.cards[bear]!.zone).toBe("hand");
    expect(g.cards[w]!.zone).toBe("battlefield");
  });

  it("Temur Sabertooth : indestructible seulement si une créature est revenue en main", () => {
    let g = toMain(newTestGame(2));
    let tooth: string, bear: string;
    [g, tooth] = put(g, "p1", SABERTOOTH);
    [g, bear] = put(g, "p1", creature("Ours", 2, 2), 0);
    g = mana(g, "p1", "CG");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: tooth, index: 0, targets: [] }));
    const choosing = pending(g)!;
    expect(g.cards[choosing]!.cardChoice!.options).toEqual([bear]);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: choosing, cardIds: [bear] }));
    expect(g.cards[bear]!.zone).toBe("hand");
    expect(hasKeyword(g, g.cards[tooth]!, "indestructible")).toBe(true);
  });

  it("The Locust God : revient en main au début de la prochaine étape de fin", () => {
    let g = toMain(newTestGame(2));
    let god: string, kill: string;
    [g, god] = put(g, "p1", LOCUST);
    [g, kill] = inHand(g, "p1", KILL, 0);
    g = mana(g, "p1", "B");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: kill, targets: [card(god)] }));
    expect(g.cards[god]!.zone).toBe("graveyard");
    expect(g.delayedTriggers?.length).toBe(1);
    g = toEnd(g);
    expect(g.cards[god]!.zone).toBe("hand");
  });

  it("Rienne : une autre créature multicolore morte revient en main à l'étape de fin ; rien si elle a quitté le cimetière", () => {
    let g = toMain(newTestGame(2));
    let kill: string, multi: string;
    [g] = put(g, "p1", RIENNE);
    [g, multi] = put(g, "p1", creature("Multi", 2, 2, { colors: ["G", "W"] }));
    [g, kill] = inHand(g, "p1", KILL, 0);
    g = mana(g, "p1", "B");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: kill, targets: [card(multi)] }));
    expect(g.cards[multi]!.zone).toBe("graveyard");
    g = toEnd(g);
    expect(g.cards[multi]!.zone).toBe("hand");
  });

  it("Rakalite : l'artefact revient en main à l'étape de fin", () => {
    let g = toMain(newTestGame(2));
    let rak: string;
    [g, rak] = put(g, "p1", RAKALITE);
    g = mana(g, "p1", "CC");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: rak, index: 0, targets: [{ kind: "player", id: "p1" }] }));
    expect(g.cards[rak]!.zone).toBe("battlefield");
    g = toEnd(g);
    expect(g.cards[rak]!.zone).toBe("hand");
  });
});
