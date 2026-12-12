import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { costReductions, parseStaticLine, selfCostReduction } from "../src/statics.js";
import { creatureStats } from "../src/combat.js";
import { hasKeyword } from "../src/combat.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, put, resolveAll, toMain } from "./argentum-helpers.js";
import { manaOptionsDetailed } from "../src/mana.js";
import { parseSpellEffects } from "../src/effects.js";

// Lot « coûts, bonus, seigneurs, mana » (issues #53, #55, #56, #68) : texte Oracle exact de Scryfall.

const ANCIEN_SORT = fakeCard("Fortune Teller's Talent", { typeLine: "Enchantment — Class", oracleText: "Spells you cast from anywhere other than your hand cost {1} less to cast." });
const LAMIA = fakeCard("Patrician Geist", { typeLine: "Creature — Spirit", power: "2", toughness: "2", oracleText: "Spells you cast from your graveyard cost {1} less to cast." });
const NAIAD = fakeCard("Naiad of Hidden Coves", { typeLine: "Creature — Nymph", power: "2", toughness: "2", oracleText: "During turns other than yours, spells you cast cost {1} less to cast." });
const WATCHER = fakeCard("Watcher of the Spheres", { typeLine: "Creature — Bird", power: "1", toughness: "1", oracleText: "Creature spells with flying you cast cost {1} less to cast." });
const GRAVITATIONAL = fakeCard("Gravitational Shift", { typeLine: "Enchantment", oracleText: "Creatures with flying get +2/+0.\nCreatures without flying get -2/-0." });
const CROVAX = fakeCard("Crovax, Ascendant Hero", { typeLine: "Legendary Creature — Human", power: "4", toughness: "4", colors: ["W"], oracleText: "Other white creatures get +1/+1." });
const BANNER = fakeCard("Heraldic Banner", { typeLine: "Artifact", oracleText: "As this artifact enters, choose a color.\nCreatures you control of the chosen color get +1/+0.\n{T}: Add one mana of the chosen color." });
const STARFORGED = fakeCard("Starforged Sword", { typeLine: "Artifact — Equipment", oracleText: "Equipped creature gets +3/+3 and loses flying.\nEquip {3}" });
const JAVELIN = fakeCard("Javelin of Lightning", { typeLine: "Artifact — Equipment", oracleText: "During your turn, equipped creature gets +2/+0 and has first strike.\nEquip {2}" });
const CLEARCUTTER = fakeCard("Goblin Clearcutter", { typeLine: "Creature — Goblin", power: "3", toughness: "3", oracleText: "{T}, Sacrifice a Forest: Add three mana in any combination of {R} and/or {G}." });
const AXEBANE = fakeCard("Axebane Guardian", { typeLine: "Creature — Wall", power: "0", toughness: "3", oracleText: "Defender\n{T}: Add X mana in any combination of colors, where X is the number of creatures you control with defender." });
const ROWDY = fakeCard("Rowdy Research", { typeLine: "Sorcery", manaCost: "{3}{U}", colors: ["U"], oracleText: "This spell costs {1} less to cast for each creature that attacked this turn.\nDraw three cards." });
const OISEAU = fakeCard("Oiseau", { typeLine: "Creature — Bird", power: "1", toughness: "1", manaCost: "{2}", oracleText: "Flying" });
const OURS = fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{2}", colors: ["G"], oracleText: "" });
const BLANC = fakeCard("Chevalier", { typeLine: "Creature — Knight", power: "2", toughness: "2", manaCost: "{1}{W}", colors: ["W"], oracleText: "" });

describe("Coûts : zone d'origine, tour, mot-clé (#53)", () => {
  it("lit les lignes", () => {
    expect(parseStaticLine("Spells you cast from your graveyard cost {1} less to cast")).toMatchObject({ kind: "costReduction", amount: 1, fromZone: "graveyard" });
    expect(parseStaticLine("Spells you cast from anywhere other than your hand cost {1} less to cast")).toMatchObject({ fromZone: "notHand" });
    expect(parseStaticLine("During turns other than yours, spells you cast cost {1} less to cast")).toMatchObject({ kind: "costReduction", turn: "others" });
    expect(parseStaticLine("Creature spells with flying you cast cost {1} less to cast")).toMatchObject({ types: ["creature"], keyword: "Flying" });
    for (const c of [ANCIEN_SORT, LAMIA, NAIAD, WATCHER, ROWDY]) expect(cardSupport(c), c.name).toEqual({ level: "full", unknown: [] });
  });

  it("sorts lancés du cimetière ou hors de la main", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", LAMIA);
    const sort = { typeLine: "Sorcery", colors: [] as string[] };
    expect(costReductions(g, "p1", { ...sort, zone: "hand" }).generic).toBe(0);
    expect(costReductions(g, "p1", { ...sort, zone: "graveyard" }).generic).toBe(1);
    [g] = put(g, "p1", ANCIEN_SORT, 1);
    expect(costReductions(g, "p1", { ...sort, zone: "hand" }).generic).toBe(0);
    expect(costReductions(g, "p1", { ...sort, zone: "exile" }).generic).toBe(1);
    expect(costReductions(g, "p1", { ...sort, zone: "graveyard" }).generic).toBe(2);
  });

  it("seulement pendant les tours des autres", () => {
    let g = newTestGame(2);
    [g] = put(g, "p2", NAIAD);
    const sort = { typeLine: "Instant", colors: [] as string[] };
    // Le tour est celui de p1 : p2 joue pendant un tour qui n'est pas le sien.
    expect(g.turn.activePlayerId).toBe("p1");
    expect(costReductions(g, "p2", sort).generic).toBe(1);
    g = structuredClone(g);
    g.turn.activePlayerId = "p2";
    expect(costReductions(g, "p2", sort).generic).toBe(0);
  });

  it("créatures avec le vol", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", WATCHER);
    expect(costReductions(g, "p1", { typeLine: "Creature — Bird", colors: [], oracleText: "Flying" }).generic).toBe(1);
    expect(costReductions(g, "p1", { typeLine: "Creature — Bear", colors: [], oracleText: "" }).generic).toBe(0);
    expect(costReductions(g, "p1", { typeLine: "Creature — Bird", colors: [], oracleText: "Vigilance, flying" }).generic).toBe(1);
  });

  it("Rowdy Research : un de moins par créature qui a attaqué ce tour", () => {
    let g = newTestGame(2);
    let spell: string;
    [g] = put(g, "p1", OURS);
    [g, spell] = put(g, "p1", ROWDY, 1);
    g = structuredClone(g);
    g.cards[spell]!.zone = "hand";
    expect(selfCostReduction(g, "p1", g.cards[spell]!, 0)).toBe(0);
    const [, ours] = [0, g.players.p1!.zones.battlefield.find((i) => g.cardData[g.cards[i]!.cardId]?.name === "Ours")!];
    g.cards[ours]!.attackedTurn = g.turn.number;
    expect(selfCostReduction(g, "p1", g.cards[spell]!, 0)).toBe(1);
  });
});

describe("Seigneurs et bonus (#55, #56)", () => {
  it("Gravitational Shift et Crovax : sans « you control »", () => {
    expect(cardSupport(GRAVITATIONAL)).toEqual({ level: "full", unknown: [] });
    expect(cardSupport(CROVAX)).toEqual({ level: "full", unknown: [] });
    let g = newTestGame(2);
    let o: string;
    let b: string;
    let k: string;
    [g, o] = put(g, "p1", OISEAU);
    [g, b] = put(g, "p2", OURS);
    [g] = put(g, "p1", CROVAX, 1);
    [g, k] = put(g, "p2", BLANC, 1);
    expect(creatureStats(g, g.cards[k]!)).toMatchObject({ power: 3, toughness: 3 });
    expect(creatureStats(g, g.cards[b]!)).toMatchObject({ power: 2, toughness: 2 });
    [g] = put(g, "p1", GRAVITATIONAL, 2);
    expect(creatureStats(g, g.cards[o]!)).toMatchObject({ power: 3, toughness: 1 });
    expect(creatureStats(g, g.cards[b]!)).toMatchObject({ power: 0, toughness: 2 });
  });

  it("Heraldic Banner : la couleur choisie", () => {
    expect(cardSupport(BANNER)).toEqual({ level: "full", unknown: [] });
    expect(parseStaticLine("Creatures you control of the chosen color get +1/+0")).toMatchObject({ kind: "anthem", filters: [{ chosenColor: true }], power: 1 });
    let g = newTestGame(2);
    let b: string;
    let w: string;
    [g, b] = put(g, "p1", BANNER);
    [g, w] = put(g, "p1", BLANC, 1);
    let o: string;
    [g, o] = put(g, "p1", OURS, 1);
    g = structuredClone(g);
    g.cards[b]!.chosenType = "W";
    expect(creatureStats(g, g.cards[w]!)).toMatchObject({ power: 3, toughness: 2 });
    expect(creatureStats(g, g.cards[o]!)).toMatchObject({ power: 2, toughness: 2 });
  });

  it("Starforged Sword : +3/+3 et perd le vol", () => {
    expect(cardSupport(STARFORGED)).toEqual({ level: "full", unknown: [] });
    let g = newTestGame(2);
    let s: string;
    let o: string;
    [g, o] = put(g, "p1", OISEAU);
    [g, s] = put(g, "p1", STARFORGED, 1);
    expect(hasKeyword(g, g.cards[o]!, "Flying")).toBe(true);
    g = structuredClone(g);
    g.cards[s]!.attachedTo = o;
    expect(creatureStats(g, g.cards[o]!)).toMatchObject({ power: 4, toughness: 4 });
    expect(hasKeyword(g, g.cards[o]!, "Flying")).toBe(false);
  });

  it("Javelin of Lightning : seulement pendant son tour", () => {
    expect(cardSupport(JAVELIN)).toEqual({ level: "full", unknown: [] });
    let g = newTestGame(2);
    let j: string;
    let o: string;
    [g, o] = put(g, "p1", OURS);
    [g, j] = put(g, "p1", JAVELIN, 1);
    g = structuredClone(g);
    g.cards[j]!.attachedTo = o;
    expect(g.turn.activePlayerId).toBe("p1");
    expect(creatureStats(g, g.cards[o]!)).toMatchObject({ power: 4, toughness: 2 });
    expect(hasKeyword(g, g.cards[o]!, "First strike")).toBe(true);
    g.turn.activePlayerId = "p2";
    expect(creatureStats(g, g.cards[o]!)).toMatchObject({ power: 2, toughness: 2 });
    expect(hasKeyword(g, g.cards[o]!, "First strike")).toBe(false);
  });
});

describe("Mana spécial (#68)", () => {
  it("lit « any combination of {R} and/or {G} » et le X de Axebane Guardian", () => {
    expect(cardSupport(CLEARCUTTER)).toEqual({ level: "full", unknown: [] });
    expect(cardSupport(AXEBANE)).toEqual({ level: "full", unknown: [] });
  });

  it("Relic of Sauron : chaque combinaison de deux mana parmi {U}, {B}, {R}", () => {
    const opts = manaOptionsDetailed("Artifact", "{T}: Add two mana in any combination of {U}, {B}, and/or {R}.");
    expect(opts.map((o) => o.mana.join("")).sort()).toEqual(["BB", "BR", "RR", "UB", "UR", "UU"]);
  });

  it("Axebane Guardian : ajoute autant de mana que de créatures avec le défenseur", () => {
    let g = toMain(newTestGame(2));
    let ax: string;
    [g, ax] = put(g, "p1", AXEBANE);
    [g] = put(g, "p1", fakeCard("Mur", { typeLine: "Creature — Wall", power: "0", toughness: "4", oracleText: "Defender" }), 1);
    g = act(g, "p1", { type: "activateAbility", cardId: ax, index: 0 });
    g = resolveAll(g);
    expect(g.pendingMana).toMatchObject({ playerId: "p1", count: 2 });
  });
});

describe("Dégager puis bonus (#56)", () => {
  it("Synchronized Strike : les deux créatures dégagées gagnent +2/+2", () => {
    const e = parseSpellEffects("Untap up to two target creatures. They each get +2/+2 until end of turn.", "Synchronized Strike");
    expect(e.unknown).toEqual([]);
    expect(e.effects.filter((x) => x.type === "pumpTarget")).toHaveLength(2);
  });
});
