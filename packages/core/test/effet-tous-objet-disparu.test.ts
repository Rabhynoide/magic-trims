import { describe, expect, it } from "vitest";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, put, resolveAll, toMain } from "./argentum-helpers.js";

// #500 : un effet « tous » fait sa liste avant la boucle. Une Aura-jeton attachée à un permanent exilé (ou détruit) avant
// elle tombe (704.5m) et cesse d'exister (111.7) : la boucle doit la sauter au lieu de lever « Carte introuvable ».
// Oracle exact (Scryfall) : Urza's Ruinous Blast.
const RUINOUS_BLAST = fakeCard("Urza's Ruinous Blast", { typeLine: "Legendary Sorcery", oracleText: "(You may cast a legendary sorcery only if you control a legendary creature or planeswalker.)\nExile all nonland permanents that aren't legendary.", manaCost: "{4}{W}", manaValue: 5, colors: ["W"] });
const DESTROY_ALL = fakeCard("Destruction de masse", { typeLine: "Sorcery", oracleText: "Destroy all nonland permanents.", manaCost: "{4}{B}", manaValue: 5, colors: ["B"] });
const AURA = fakeCard("Mark of the Rani", { typeLine: "Token Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature gets +2/+2.", manaCost: "", manaValue: 0 });
const BOUNCE_ALL = fakeCard("Retour de masse", { typeLine: "Sorcery", oracleText: "Return all nonland permanents to their owners' hands.", manaCost: "{4}{U}", manaValue: 5, colors: ["U"] });

/** p2 contrôle une créature, puis une Aura-jeton qui lui est attachée (après elle dans l'ordre du champ de bataille). */
function setup(): { g: GameState; host: string; aura: string } {
  let g = toMain(newTestGame(2));
  let host: string, aura: string;
  [g, host] = put(g, "p2", creature("Hôte", 2, 2));
  [g, aura] = put(g, "p2", AURA);
  g = structuredClone(g);
  g.cards[aura]!.isToken = true;
  g.cards[aura]!.attachedTo = host;
  return { g, host, aura };
}

describe("Effets « tous » : objet disparu en cours de boucle (#500)", () => {
  it("Urza's Ruinous Blast exile l'hôte ; son Aura-jeton, tombée entre-temps, est sautée", () => {
    let { g, host, aura } = setup();
    let spell: string;
    [g] = put(g, "p1", creature("Chef", 1, 1, { typeLine: "Legendary Creature — Human" }));
    [g, spell] = inHand(g, "p1", RUINOUS_BLAST);
    g = mana(g, "p1", "WCCCC");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    expect(g.stack).toEqual([]);
    expect(g.cards[host]!.zone).toBe("exile");
    expect(g.cards[aura]).toBeUndefined();
  });

  it("Destruction de masse : même chose pour « Destroy all »", () => {
    let { g, host, aura } = setup();
    let spell: string;
    [g, spell] = inHand(g, "p1", DESTROY_ALL);
    g = mana(g, "p1", "BCCCC");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    expect(g.stack).toEqual([]);
    expect(g.cards[host]!.zone).toBe("graveyard");
    expect(g.cards[aura]).toBeUndefined();
  });

  it("Retour de masse : même chose pour « Return all »", () => {
    let { g, host, aura } = setup();
    let spell: string;
    [g, spell] = inHand(g, "p1", BOUNCE_ALL);
    g = mana(g, "p1", "UCCCC");
    g = act(g, "p1", { type: "castSpell", cardId: spell });
    g = resolveAll(g);
    expect(g.stack).toEqual([]);
    expect(g.cards[host]!.zone).toBe("hand");
    expect(g.cards[aura]).toBeUndefined();
  });
});
