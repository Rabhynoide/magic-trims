import { describe, expect, it } from "vitest";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { parseToken } from "../src/effects-helpers.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, put, resolveAll, toMain } from "./argentum-helpers.js";

const card = (name: string, typeLine: string, oracleText: string, extra = {}) => fakeCard(name, { typeLine, oracleText, ...extra });

const incubatorDrone = card("Incubator Drone", "Creature — Eldrazi Drone", 'Devoid (This card has no color.)\nWhen this creature enters, create a 1/1 colorless Eldrazi Scion creature token. It has "Sacrifice this token: Add {C}."', { power: "2", toughness: "3", manaCost: "{3}{U}", manaValue: 4 });
const kozilekPredator = card("Kozilek's Predator", "Creature — Eldrazi Drone", 'When this creature enters, create two 0/1 colorless Eldrazi Spawn creature tokens. They have "Sacrifice this token: Add {C}."', { power: "3", toughness: "3", manaCost: "{3}{G}", manaValue: 4 });
const sparkspitter = card("Sparkspitter", "Creature — Elemental Spellshaper", '{R}, {T}, Discard a card: Create a 3/1 red Elemental creature token named Spark Elemental. It has trample, haste, and "At the beginning of the end step, sacrifice this token."', { power: "1", toughness: "3", manaCost: "{2}{R}", manaValue: 3 });
const godmaw = card("Glacier Godmaw", "Creature — Leviathan", "Trample\nWhen this creature enters, create a Lander token. (It's an artifact with \"{2}, {T}, Sacrifice this token: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.\")\nLandfall — Whenever a land you control enters, creatures you control get +1/+1 and gain vigilance and haste until end of turn.", { power: "6", toughness: "6", manaCost: "{5}{G}{G}", manaValue: 7 });

describe("Variantes de jetons", () => {
  it("les cartes sont gérées", () => {
    for (const c of [incubatorDrone, kozilekPredator, sparkspitter, godmaw]) expect(cardSupport(c).unknown, c.name).toEqual([]);
  });

  it("parseToken lit « legendary » et « named »", () => {
    expect(parseToken("legendary 4/4 white Angel creature token")).toMatchObject({ legendary: true, subtypes: ["Angel"] });
    expect(parseToken("2/2 black Wizard Soldier creature token named Cadet")).toMatchObject({ name: "Cadet", subtypes: ["Wizard", "Soldier"] });
  });

  it("« It has … » ajoute mots-clés et capacités au jeton créé", () => {
    const r = parseSpellEffects('Create a 3/1 red Elemental creature token named Spark Elemental. It has trample, haste, and "At the beginning of the end step, sacrifice this token."', "Sparkspitter");
    expect(r.unknown).toEqual([]);
    expect(r.effects[0]).toMatchObject({ type: "token", token: { name: "Spark Elemental", keywords: ["Trample", "Haste"], abilities: ["At the beginning of the end step, sacrifice this token."] } });
  });

  it("Incubator Drone : le jeton Scion se sacrifie pour du mana incolore", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", incubatorDrone);
    g = resolveAll(g);
    const scion = g.players.p1!.zones.battlefield.find((x) => g.cards[x]!.isToken)!;
    expect(scion).toBeTruthy();
    expect(g.cardData[g.cards[scion]!.cardId]!.oracleText).toContain("Sacrifice Eldrazi Scion: Add {C}.");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: scion, index: 0 }));
    expect(g.players.p1!.zones.battlefield).not.toContain(scion);
    expect(g.players.p1!.manaPool.C ?? 0).toBe(1);
    expect(id).toBeTruthy();
  });

  it("Kozilek's Predator : deux jetons Spawn avec la capacité donnée", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", kozilekPredator);
    g = resolveAll(g);
    const spawns = g.players.p1!.zones.battlefield.filter((x) => g.cards[x]!.isToken);
    expect(spawns).toHaveLength(2);
    for (const s of spawns) expect(g.cardData[g.cards[s]!.cardId]!.power).toBe("0");
  });

  it("Glacier Godmaw : un jeton Lander (artefact prédéfini, 111.10u)", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", godmaw);
    g = resolveAll(g);
    const lander = g.players.p1!.zones.battlefield.find((x) => g.cardData[g.cards[x]!.cardId]!.name === "Lander")!;
    expect(lander).toBeTruthy();
    expect(g.cardData[g.cards[lander]!.cardId]!.typeLine).toBe("Token Artifact — Lander");
    expect(g.cardData[g.cards[lander]!.cardId]!.oracleText).toContain("Search your library for a basic land card");
  });
});
