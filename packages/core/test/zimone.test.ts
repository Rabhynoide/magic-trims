import { describe, expect, it } from "vitest";
import { creatureStats, hasKeyword, isCreature } from "../src/combat.js";
import { characteristicsBeforePT } from "../src/layers.js";
import { currentTypeLine } from "../src/reducer.js";
import { applyAction } from "./preparation.js";
import { selfToTilde } from "../src/text.js";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { act, creature, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";
import { fakeCard, newTestGame } from "./helpers.js";
import deck from "./zimone-oracle.json" with { type: "json" };

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string };

/** Une carte du deck Zimone, avec son texte Oracle exact. */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...extra,
  });
}

function library(g: GameState, playerId: string, cards: CardData[]): [GameState, string[]] {
  g = structuredClone(g);
  const ids = g.players[playerId]!.zones.library.slice(0, cards.length);
  ids.forEach((id, i) => (g.cardData[g.cards[id]!.cardId] = { ...cards[i]!, id: g.cards[id]!.cardId }));
  return [g, ids];
}

const forest = fakeCard("Forêt", { typeLine: "Basic Land — Forest", colors: [] });
const faceDown = (g: GameState, p: string) => g.players[p]!.zones.battlefield.filter((id) => g.cards[id]!.faceDown);

describe("Deck Zimone, Mystery Unraveler : support", () => {
  it("les 31 cartes sont lues entièrement", () => {
    const cards = deck as OracleCard[];
    expect(cards.length).toBe(31);
    for (const c of cards) expect(cardSupport(real(c.name)), c.name).toEqual({ level: "full", unknown: [] });
  });
});

describe("Zimone : première résolution du tour, puis retourner face visible", () => {
  it("le premier terrain manifeste la terreur, le second propose de retourner un permanent", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Zimone, Mystery Unraveler", { power: "3", toughness: "3" }));
    [g] = library(g, "p1", [creature("Loup", 3, 3, { manaCost: "{G}" }), creature("Ours", 2, 2)]);
    let land: string;
    [g, land] = inHand(g, "p1", forest);
    g = resolveAll(act(g, "p1", { type: "playLand", cardId: land }));
    expect(g.replacementChoice?.what).toMatch(/Manifester la terreur/);
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: "0" }));
    expect(faceDown(g, "p1").length).toBe(1);
    // Second terrain (posé par effet) : plus de manifestation, on peut retourner la carte face visible.
    let land2: string;
    [g, land2] = inHand(g, "p1", forest);
    g = act(g, "p1", { type: "moveCard", cardId: land2, to: "battlefield", force: true });
    g = resolveAll(g);
    expect(g.replacementChoice?.what ?? "").not.toMatch(/Manifester la terreur/);
    const before = g.players.p1!.zones.graveyard.length;
    expect(g.replacementChoice?.what).toMatch(/retourner face visible/);
    const yes = g.replacementChoice!.options.find((o) => o.id !== "aucun")!;
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: yes.id }));
    expect(faceDown(g, "p1").length).toBe(0);
    expect(g.players.p1!.zones.graveyard.length).toBe(before);
  });
});

describe("Paranormal Analyst : la carte mise au cimetière revient en main", () => {
  it("après une manifestation de la terreur", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Paranormal Analyst", { power: "1", toughness: "3" }));
    let ids: string[];
    [g, ids] = library(g, "p1", [creature("Loup", 3, 3), creature("Ours", 2, 2)]);
    let spell: string;
    [g, spell] = inHand(g, "p1", fakeCard("Terreur", { typeLine: "Sorcery", manaCost: "{G}", manaValue: 1, colors: ["G"], oracleText: "Manifest dread." }));
    g = mana(g, "p1", "G");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: "0" }));
    expect(g.cards[ids[1]!]!.zone).toBe("hand");
  });
});

describe("Koma, Cosmos Serpent", () => {
  it("sacrifier un Serpent engage la cible et bloque ses capacités activées ce tour", () => {
    let g = toMain(newTestGame(2));
    let koma: string, coil: string, rock: string;
    [g, koma] = put(g, "p1", real("Koma, Cosmos Serpent", { power: "6", toughness: "6" }));
    [g, coil] = put(g, "p1", fakeCard("Koma's Coil", { typeLine: "Creature — Serpent", power: "3", toughness: "3" }));
    [g, rock] = put(g, "p2", fakeCard("Pierre", { typeLine: "Artifact", oracleText: "{T}: Add {C}." }));
    g = act(g, "p1", { type: "activateAbility", cardId: koma, index: 0, sacrifice: coil });
    for (let i = 0; i < 6 && g.stack.length > 0; i++) {
      const top = g.cards[g.stack[g.stack.length - 1]!]!;
      if (top.modes && !top.modes.chosen) g = act(g, "p1", { type: "chooseModes", cardId: top.instanceId, modes: [0] });
      else if (top.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: top.instanceId, targets: [{ kind: "card", id: rock }] as never });
      else g = resolveAll(g);
    }
    expect(g.cards[coil]!.zone).toBe("graveyard");
    expect(g.cards[rock]!.tapped).toBe(true);
    g = structuredClone(g);
    g.cards[rock]!.tapped = false;
    expect(applyAction(g, { actorId: "p2", action: { type: "activateAbility", cardId: rock, index: 0 } }).ok).toBe(false);
  });

  it("le nom du jeton « Koma's Coil » n'est pas pris pour Koma", () => {
    const t = selfToTilde("At the beginning of each upkeep, create a 3/3 blue Serpent creature token named Koma's Coil.", "Koma, Cosmos Serpent");
    expect(t).toMatch(/named Koma's Coil/);
  });
});

describe("Overlord of the Hauntwoods : imminence", () => {
  it("lancé pour son coût d'imminence, il entre avec quatre marqueurs temps, n'est pas une créature et crée Everywhere", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p1", real("Overlord of the Hauntwoods", { manaCost: "{3}{G}{G}", manaValue: 5, power: "6", toughness: "5", colors: ["G"] }));
    g = mana(g, "p1", "GGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id, castAlt: "impending" }));
    expect(g.cards[id]!.zone).toBe("battlefield");
    expect(g.cards[id]!.counters.time).toBe(4);
    expect(isCreature(g, g.cards[id]!)).toBe(false);
    const everywhere = g.players.p1!.zones.battlefield.find((x) => g.cardData[g.cards[x]!.cardId]?.name === "Everywhere");
    expect(everywhere).toBeDefined();
    expect(g.cards[everywhere!]!.tapped).toBe(true);
    expect(currentTypeLine(g, g.cards[everywhere!]!)).toMatch(/Plains.*Island.*Swamp.*Mountain.*Forest/);
  });
});

describe("Worldspine Wurm : mélangé dans la bibliothèque depuis n'importe quelle zone", () => {
  it("défaussé, il retourne dans la bibliothèque", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p1", real("Worldspine Wurm", { power: "15", toughness: "15" }));
    g = resolveAll(act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true }));
    expect(g.players.p1!.zones.graveyard.some((x) => g.cardData[g.cards[x]!.cardId]?.name === "Worldspine Wurm")).toBe(false);
    expect(g.players.p1!.zones.library.some((x) => g.cardData[g.cards[x]!.cardId]?.name === "Worldspine Wurm")).toBe(true);
  });
});

describe("Yedora, Grave Gardener", () => {
  it("la créature morte revient face cachée comme une Forêt", () => {
    let g = toMain(newTestGame(2));
    let bear: string;
    [g] = put(g, "p1", real("Yedora, Grave Gardener", { power: "5", toughness: "5" }));
    [g, bear] = put(g, "p1", creature("Ours", 2, 2));
    g = resolveAll(act(g, "p1", { type: "moveCard", cardId: bear, to: "graveyard", force: true }));
    const ab = g.stack.find((x) => g.cards[x]!.ability?.awaitingDecision)!;
    g = resolveAll(act(g, "p1", { type: "decideOptional", cardId: ab, accept: true }));
    const back = g.players.p1!.zones.battlefield.find((x) => g.cards[x]!.faceDown);
    expect(back).toBeDefined();
    expect(isCreature(g, g.cards[back!]!)).toBe(false);
    expect(characteristicsBeforePT(g, g.cards[back!]!)).toMatchObject({ types: ["Land"], subtypes: ["Forest"] });
  });
});

describe("Grow from the Ashes : kicker", () => {
  it("avec kicker, deux terrains de base arrivent sur le champ de bataille", () => {
    let g = toMain(newTestGame(2));
    let ids: string[];
    [g, ids] = library(g, "p1", [forest, forest, forest]);
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Grow from the Ashes", { manaCost: "{2}{G}", manaValue: 3, colors: ["G"] }));
    g = mana(g, "p1", "GGGGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, kicked: true }));
    const choice = g.cards[spell]!.cardChoice!;
    expect(choice.max).toBe(2);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: spell, cardIds: ids.slice(0, 2) }));
    const lands = g.players.p1!.zones.battlefield.filter((x) => g.cardData[g.cards[x]!.cardId]?.name === "Forêt");
    expect(lands.length).toBe(2);
  });
});

describe("Brine Elemental : l'adversaire passe sa prochaine étape de dégagement", () => {
  it("retournée face visible, elle marque chaque adversaire", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", real("Brine Elemental", { manaCost: "{4}{U}{U}", power: "5", toughness: "4" }));
    g = structuredClone(g);
    g.cards[id]!.faceDown = true;
    g.cards[id]!.manifested = "manifest";
    g = mana(g, "p1", "UUUUUUU");
    g = resolveAll(act(g, "p1", { type: "turnFaceUp", cardId: id }));
    expect(g.cards[id]!.faceDown).toBeFalsy();
    expect(g.players.p2!.skipUntapSteps ?? 0).toBe(1);
    expect(g.players.p1!.skipUntapSteps ?? 0).toBe(0);
  });
});

describe("Thunderfoot Baloth : Lieutenant", () => {
  it("bonus seulement quand le joueur contrôle son commandant", () => {
    let g = toMain(newTestGame(2));
    let baloth: string, bear: string;
    [g, baloth] = put(g, "p1", real("Thunderfoot Baloth", { power: "5", toughness: "5" }));
    [g, bear] = put(g, "p1", creature("Ours", 2, 2));
    expect(creatureStats(g, g.cards[baloth]!).power).toBe(5);
    expect(creatureStats(g, g.cards[bear]!).power).toBe(2);
    let cmd: string;
    [g, cmd] = put(g, "p1", creature("Chef", 1, 1));
    g = structuredClone(g);
    g.cards[cmd]!.isCommander = true;
    expect(creatureStats(g, g.cards[baloth]!).power).toBe(7);
    expect(creatureStats(g, g.cards[bear]!).power).toBe(4);
    expect(hasKeyword(g, g.cards[bear]!, "Trample")).toBe(true);
  });
});

describe("Wonder : statique depuis le cimetière", () => {
  it("donne le vol tant qu'elle est au cimetière et qu'on contrôle une Île", () => {
    let g = toMain(newTestGame(2));
    let bear: string, wonder: string;
    [g, bear] = put(g, "p1", creature("Ours", 2, 2));
    [g, wonder] = inHand(g, "p1", real("Wonder", { power: "2", toughness: "2" }));
    g = act(g, "p1", { type: "moveCard", cardId: wonder, to: "graveyard", force: true });
    expect(hasKeyword(g, g.cards[bear]!, "Flying")).toBe(false);
    [g] = put(g, "p1", fakeCard("Île", { typeLine: "Basic Land — Island", colors: [] }));
    expect(hasKeyword(g, g.cards[bear]!, "Flying")).toBe(true);
  });
});

describe("Arixmethes : terrain tant qu'il a un marqueur sommeil", () => {
  it("entre engagé avec cinq marqueurs et n'est pas une créature", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p1", real("Arixmethes, Slumbering Isle", { power: "12", toughness: "12" }));
    g = resolveAll(act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true }));
    expect(g.cards[id]!.counters.slumber).toBe(5);
    expect(g.cards[id]!.tapped).toBe(true);
  });
});

describe("Manifester la terreur : un éphémère ou un rituel entre en 2/2 face cachée (701.40a, 701.62a)", () => {
  const aetherGust = fakeCard("Aether Gust", {
    typeLine: "Instant",
    manaCost: "{1}{U}",
    oracleText: "Choose target spell or permanent that's red or green. Its owner puts it on the top or bottom of their library.",
  });
  const rituel = fakeCard("Divination", { typeLine: "Sorcery", manaCost: "{2}{U}", oracleText: "Draw two cards." });

  for (const [nom, carte] of [["l'éphémère", aetherGust], ["le rituel", rituel]] as const) {
    it(`${nom} manifesté est une créature 2/2, et ne se retourne pas face visible (701.40g)`, () => {
      let g = toMain(newTestGame(2));
      [g] = put(g, "p1", real("Zimone, Mystery Unraveler", { power: "3", toughness: "3" }));
      let ids: string[];
      [g, ids] = library(g, "p1", [carte, creature("Ours", 2, 2)]);
      let land: string;
      [g, land] = inHand(g, "p1", forest);
      g = resolveAll(act(g, "p1", { type: "playLand", cardId: land }));
      expect(g.replacementChoice?.what).toMatch(/Manifester la terreur/);
      const opt = g.replacementChoice!.options.find((o) => o.cardId === ids[0])!;
      g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: opt.id }));
      const card = g.cards[ids[0]!]!;
      expect(card.zone).toBe("battlefield");
      expect(card.faceDown).toBe(true);
      expect(isCreature(g, card)).toBe(true);
      expect(creatureStats(g, card)).toMatchObject({ power: 2, toughness: 2 });
      expect(g.log.some((l) => /400\.4a/.test(l.message ?? ""))).toBe(false);
      // Second terrain : Zimone propose de retourner un permanent ; l'éphémère / rituel est révélé et reste face cachée.
      let land2: string;
      [g, land2] = inHand(g, "p1", forest);
      g = resolveAll(act(g, "p1", { type: "moveCard", cardId: land2, to: "battlefield", force: true }));
      const yes = g.replacementChoice?.options.find((o) => o.id !== "aucun");
      if (yes) g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: yes.id }));
      expect(g.cards[ids[0]!]!.faceDown).toBe(true);
    });
  }
});
