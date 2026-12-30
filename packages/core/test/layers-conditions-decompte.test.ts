import { describe, expect, it } from "vitest";
import { creatureStats, hasKeyword, isCreature } from "../src/combat.js";
import { type LayerEffect, layerOrder } from "../src/layer-engine.js";
import { characteristics, withLayerScope, withReadOnlyLayers } from "../src/layers.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

/** Textes Oracle exacts des cartes de la partie qui a gelé (Zedruu v2#9, benchmark du moteur 224). */
const starfield: CardData = fakeCard("Starfield of Nyx", {
  manaCost: "{4}{W}", manaValue: 5, typeLine: "Enchantment",
  oracleText: "At the beginning of your upkeep, you may return target enchantment card from your graveyard to the battlefield.\nAs long as you control five or more enchantments, each other non-Aura enchantment you control is a creature in addition to its other types and has base power and base toughness each equal to its mana value.",
});
const archangel: CardData = fakeCard("Indomitable Archangel", {
  manaCost: "{2}{W}{W}", manaValue: 4, typeLine: "Creature — Angel", power: "4", toughness: "4",
  oracleText: "Flying\nMetalcraft — Artifacts you control have shroud as long as you control three or more artifacts.",
});
const finality: CardData = fakeCard("Archetype of Finality", {
  manaCost: "{4}{B}{B}", manaValue: 6, typeLine: "Enchantment Creature — Gorgon", power: "2", toughness: "3",
  oracleText: "Creatures you control have deathtouch.\nCreatures your opponents control lose deathtouch and can't have or gain deathtouch.",
});
const relique: CardData = fakeCard("Relique", { manaCost: "{3}", manaValue: 3, typeLine: "Artifact", oracleText: "" });
const voeu: CardData = fakeCard("Voeu", { manaCost: "{1}{W}", manaValue: 2, typeLine: "Enchantment", oracleText: "" });
const plaine: CardData = fakeCard("Plains", { manaCost: "", manaValue: 0, typeLine: "Basic Land — Plains", oracleText: "" });

/** Ces cartes posées directement sur le champ de bataille du premier joueur. */
function boardWith(cards: [CardData, number][]): GameState {
  const g = newTestGame(2, 7);
  const pid = g.turnOrder[0]!;
  const p = g.players[pid]!;
  const template = g.cards[p.zones.library[0]!]!;
  let n = 0;
  for (const [data, count] of cards) {
    g.cardData[data.id] = data;
    for (let i = 0; i < count; i++) {
      const id = `${data.name}-${i}`;
      g.cards[id] = { ...template, instanceId: id, cardId: data.id, zone: "battlefield", controllerId: pid, ownerId: pid, timestamp: ++n, counters: {} };
      p.zones.battlefield.push(id);
    }
  }
  return g;
}

describe("Couches : conditions qui comptent des permanents (#848)", () => {
  it("cinq enchantements : les autres deviennent des créatures ; quatre : rien ne change", () => {
    const five = boardWith([[starfield, 1], [voeu, 4]]);
    expect(isCreature(five, five.cards["Voeu-0"]!)).toBe(true);
    expect(creatureStats(five, five.cards["Voeu-0"]!)).toMatchObject({ power: 2, toughness: 2 });
    expect(isCreature(five, five.cards["Starfield of Nyx-0"]!)).toBe(false);
    const four = boardWith([[starfield, 1], [voeu, 3]]);
    expect(isCreature(four, four.cards["Voeu-0"]!)).toBe(false);
  });

  it("trois artefacts : ils ont le linceul ; deux : non", () => {
    const three = boardWith([[archangel, 1], [relique, 3]]);
    expect(hasKeyword(three, three.cards["Relique-0"]!, "Shroud")).toBe(true);
    const two = boardWith([[archangel, 1], [relique, 2]]);
    expect(hasKeyword(two, two.cards["Relique-0"]!, "Shroud")).toBe(false);
  });

  it("un enchantement animé par la couche 4 reçoit un mot-clé de la couche 6 et sa force de la couche 7b", () => {
    const g = boardWith([[starfield, 1], [finality, 1], [voeu, 3]]);
    expect(hasKeyword(g, g.cards["Voeu-0"]!, "Deathtouch")).toBe(true);
    expect(creatureStats(g, g.cards["Archetype of Finality-0"]!)).toMatchObject({ power: 6, toughness: 6 });
  });

  it("soixante permanents : mêmes résultats isolés, en lecture seule et dans une portée, et vite", { timeout: 60_000 }, () => {
    const g = boardWith([[starfield, 2], [finality, 2], [archangel, 1], [voeu, 15], [relique, 15], [plaine, 25]]);
    const field = g.players[g.turnOrder[0]!]!.zones.battlefield.map((id) => g.cards[id]!);
    const t = performance.now();
    const alone = field.map((c) => characteristics(g, c));
    const ms = performance.now() - t;
    expect(withReadOnlyLayers(g, () => field.map((c) => characteristics(g, c)))).toEqual(alone);
    expect(withLayerScope(g, () => field.map((c) => characteristics(g, c)))).toEqual(alone);
    expect(alone.filter((s) => s.types.includes("Creature"))).toHaveLength(20);
    // Environ 8 s avant ce correctif (#848), 0,5 s après ; marge large pour ne pas dépendre de la machine.
    expect(ms).toBeLessThan(5_000);
  });

  it("le troisième artefact est la source elle-même, devenue artefact (#1207) : même réponse dans tous les ordres", () => {
    const reconfiguration: CardData = fakeCard("Swift Reconfiguration", {
      manaCost: "{W}", manaValue: 1, typeLine: "Enchantment — Aura",
      oracleText: "Flash\nEnchant creature or Vehicle\nEnchanted permanent is a Vehicle artifact with crew 5 and it loses all other card types. (It's not a creature unless it's crewed.)",
    });
    const g = boardWith([[archangel, 1], [relique, 2], [reconfiguration, 1], [voeu, 1]]);
    g.cards["Swift Reconfiguration-0"]!.attachedTo = "Indomitable Archangel-0";
    const ids = ["Indomitable Archangel-0", "Relique-0", "Relique-1", "Voeu-0"];
    const attendu = { "Indomitable Archangel-0": true, "Relique-0": true, "Relique-1": true, "Voeu-0": false };
    const lire = (ordre: string[]) => Object.fromEntries(ordre.map((id) => [id, hasKeyword(g, g.cards[id]!, "Shroud")]));
    for (const ordre of [ids, [...ids].reverse(), [ids[1]!, ids[0]!, ids[3]!, ids[2]!]]) {
      expect(lire(ordre)).toEqual(attendu);
      expect(withLayerScope(g, () => lire(ordre))).toEqual(attendu);
      expect(withReadOnlyLayers(g, () => lire(ordre))).toEqual(attendu);
    }
    delete g.cards["Swift Reconfiguration-0"]!.attachedTo;
    expect(withLayerScope(g, () => lire(ids))).toEqual({ "Indomitable Archangel-0": false, "Relique-0": false, "Relique-1": false, "Voeu-0": false });
  });

  it("moteur générique : un effet « discret » ne fait attendre personne, un effet lu par un autre si (613.8a)", () => {
    interface O { flying: boolean; n: number }
    const w = new Map<string, O>([["a", { flying: false, n: 0 }]]);
    const read: LayerEffect<O> = { id: "lit", layer: 6, timestamp: 1, affects: (m) => [...m].filter(([, o]) => o.flying).map(([k]) => k), apply: (o) => ({ ...o, n: o.n + 1 }) };
    const give: LayerEffect<O> = { id: "donne", layer: 6, timestamp: 2, affects: () => ["a"], apply: (o) => ({ ...o, flying: true }) };
    expect(layerOrder(w, [read, give])).toEqual(["donne", "lit"]);
    expect(layerOrder(w, [{ ...read, affects: () => ["a"] }, { ...give, discret: true }])).toEqual(["lit", "donne"]);
  });
});
