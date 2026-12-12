import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";
import type { CardData, GameState } from "../src/types.js";

// « When … dies this turn, … » (603.7c) : capacités retardées liées à un objet désigné, valables ce tour. Textes Oracle exacts de Scryfall.

const VALKYRIE = fakeCard("Adarkar Valkyrie", { typeLine: "Snow Creature — Angel", manaCost: "{4}{W}{W}", power: "4", toughness: "5", colors: ["W"], oracleText: "Flying, vigilance\n{T}: When target creature other than this creature dies this turn, return that card to the battlefield under your control." });
const CRYPTEK = fakeCard("Cryptek", { typeLine: "Artifact Creature — Necron Wizard", manaCost: "{3}{B}", power: "2", toughness: "3", colors: ["B"], oracleText: "{1}{B}, {T}: Choose another target artifact creature you control. When that creature dies this turn, return it to the battlefield tapped under your control." });
const KELSIEN = fakeCard("Kelsien, the Plague", { typeLine: "Legendary Creature — Human Assassin", manaCost: "{B}{R}{G}", power: "2", toughness: "2", colors: ["B", "R", "G"], oracleText: "Vigilance, haste\nKelsien gets +1/+1 for each experience counter you have.\n{T}: Kelsien deals 1 damage to target creature you don't control. When that creature dies this turn, you get an experience counter." });
const MASSACRE = fakeCard("Massacre Girl", { typeLine: "Legendary Creature — Human Assassin", manaCost: "{3}{B}{B}", power: "4", toughness: "4", colors: ["B"], oracleText: "Menace\nWhen Massacre Girl enters, each other creature gets -1/-1 until end of turn. Whenever a creature dies this turn, each creature other than Massacre Girl gets -1/-1 until end of turn." });
const MURDER = fakeCard("Murder", { typeLine: "Instant", manaCost: "{B}", colors: ["B"], oracleText: "Destroy target creature." });
const BEAR = fakeCard("Grizzly Bears", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", colors: ["G"], oracleText: "" });
const THOPTER = fakeCard("Ornithopter", { typeLine: "Artifact Creature — Thopter", power: "0", toughness: "2", manaCost: "{0}", colors: [], oracleText: "Flying" });
const body = (name: string, p: number, t: number): CardData => fakeCard(name, { typeLine: "Creature — Beast", power: String(p), toughness: String(t), manaCost: "{1}", colors: ["G"], oracleText: "" });

function murder(g: GameState, id: string): GameState {
  let spell: string;
  [g, spell] = inHand(g, "p1", MURDER);
  g = mana(g, "p1", "B");
  return resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id }] }));
}

describe("Meurt ce tour : capacités retardées sur un objet désigné", () => {
  it("les cartes sont gérées", () => {
    for (const c of [VALKYRIE, CRYPTEK, KELSIEN, MASSACRE]) expect(cardSupport(c), c.name).toEqual({ level: "full", unknown: [] });
  });

  it("Adarkar Valkyrie : la créature ciblée revient sous le contrôle du lanceur, pas une autre", () => {
    let g = toMain(newTestGame(2));
    let valk: string, bear: string, other: string;
    [g, valk] = put(g, "p1", VALKYRIE);
    [g, bear] = put(g, "p2", BEAR);
    [g, other] = put(g, "p2", body("Other Beast", 2, 2), 1);
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: valk, index: 0, targets: [{ kind: "card", id: bear }] }));
    g = murder(g, other);
    expect(g.cards[other]!.zone).toBe("graveyard");
    g = murder(g, bear);
    const back = g.players.p1!.zones.battlefield.find((id) => g.cardData[g.cards[id]!.cardId]?.name === "Grizzly Bears");
    expect(back).toBeDefined();
  });

  it("Adarkar Valkyrie : elle ne peut pas se cibler elle-même", () => {
    let g = toMain(newTestGame(2));
    let valk: string;
    [g, valk] = put(g, "p1", VALKYRIE);
    expect(applyRefused(g, valk)).toBe(true);
  });

  it("Cryptek : l'artefact créature revient engagé", () => {
    let g = toMain(newTestGame(2));
    let cryptek: string, thopter: string;
    [g, cryptek] = put(g, "p1", CRYPTEK);
    [g, thopter] = put(g, "p1", THOPTER, 1);
    g = mana(g, "p1", "BB");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: cryptek, index: 0, targets: [{ kind: "card", id: thopter }] }));
    g = murder(g, thopter);
    const back = g.players.p1!.zones.battlefield.find((id) => g.cardData[g.cards[id]!.cardId]?.name === "Ornithopter");
    expect(back).toBeDefined();
    expect(g.cards[back!]!.tapped).toBe(true);
  });

  it("Kelsien : la créature blessée meurt, le lanceur reçoit un marqueur d'expérience", () => {
    let g = toMain(newTestGame(2));
    let kelsien: string, small: string;
    [g, kelsien] = put(g, "p1", KELSIEN);
    [g, small] = put(g, "p2", body("Squirrel", 1, 1));
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: kelsien, index: 0, targets: [{ kind: "card", id: small }] }));
    expect(g.cards[small]!.zone).toBe("graveyard");
    g = resolveAll(g);
    expect(g.players.p1!.counters.experience).toBe(1);
  });

  it("Massacre Girl : chaque mort ce tour donne -1/-1 aux autres créatures, pas à elle", () => {
    let g = toMain(newTestGame(2));
    const ids: string[] = [];
    let id: string;
    [g, id] = put(g, "p2", body("One", 1, 1)); ids.push(id);
    [g, id] = put(g, "p2", body("Two", 2, 2)); ids.push(id);
    [g, id] = put(g, "p2", body("Three", 3, 3)); ids.push(id);
    [g, id] = put(g, "p2", body("Five", 5, 5)); ids.push(id);
    let girl: string;
    [g, girl] = inHand(g, "p1", MASSACRE);
    g = mana(g, "p1", "BBBBB");
    g = act(g, "p1", { type: "castSpell", cardId: girl });
    for (let i = 0; i < 20 && g.stack.length > 0; i++) g = resolveAll(g);
    expect(ids.slice(0, 3).map((c) => g.cards[c]!.zone)).toEqual(["graveyard", "graveyard", "graveyard"]);
    expect(g.cards[ids[3]!]!.zone).toBe("battlefield");
    expect(g.cards[girl]!.zone).toBe("battlefield");
  });
});

function applyRefused(g: GameState, valk: string): boolean {
  try {
    act(g, "p1", { type: "activateAbility", cardId: valk, index: 0, targets: [{ kind: "card", id: valk }] });
    return false;
  } catch {
    return true;
  }
}
