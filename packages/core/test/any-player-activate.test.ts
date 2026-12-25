import { describe, expect, it } from "vitest";
import { advanceUntil, fakeCard, newTestGame } from "./helpers.js";
import { act, mana, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";
import { cardSupport } from "../src/effects.js";
import { creatureStats } from "../src/combat.js";
import { abilitiesOfCard } from "../src/triggers-acces.js";

// « Any player may activate this ability » (602.2) : tout joueur peut l'activer ; il contrôle alors la capacité.
const OGRE = fakeCard("Flailing Ogre", { typeLine: "Creature — Ogre", oracleText: "{1}: This creature gets +1/+1 until end of turn. Any player may activate this ability.\n{1}: This creature gets -1/-1 until end of turn. Any player may activate this ability.", power: "4", toughness: "4" });
const CLUSTER = fakeCard("Saproling Cluster", { typeLine: "Enchantment", oracleText: "{1}, Discard a card: Create a 1/1 green Saproling creature token. Any player may activate this ability." });
const CLOCK = fakeCard("Infinite Hourglass", { typeLine: "Artifact", oracleText: "{3}: Remove a time counter from this artifact. Any player may activate this ability but only during any upkeep step." });
const WELL = fakeCard("Well of Knowledge", { typeLine: "Enchantment", oracleText: "{2}: Draw a card. Any player may activate this ability but only during their draw step." });
const STORM = fakeCard("Aether Storm", { typeLine: "Enchantment", oracleText: "Creature spells can't be cast.\nPay 4 life: Destroy this enchantment. It can't be regenerated. Any player may activate this ability." });

describe("capacités activables par tous", () => {
  it("la capacité est lue avec anyPlayer", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", OGRE);
    expect(abilitiesOfCard(g, g.cards[id]!).activated.map((a) => a.anyPlayer)).toEqual([true, true]);
  });

  it("un adversaire active la capacité du Flailing Ogre de p1 ; la force change", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", OGRE);
    g = mana(g, "p2", "C");
    const avant = creatureStats(g, g.cards[id]!);
    g = act(g, "p2", { type: "activateAbility", cardId: id, index: 0 });
    g = resolveAll(g);
    expect(creatureStats(g, g.cards[id]!).power).toBe(avant.power + 1);
  });

  it("sans « Any player », un adversaire ne peut pas activer", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", fakeCard("Ogre simple", { typeLine: "Creature — Ogre", oracleText: "{1}: This creature gets +1/+1 until end of turn.", power: "2", toughness: "2" }));
    g = mana(g, "p2", "C");
    expect(refuse(g, "p2", { type: "activateAbility", cardId: id, index: 0 })).toMatch(/contrôles pas/);
  });

  it("Saproling Cluster : le jeton arrive chez celui qui active", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", CLUSTER);
    g = mana(g, "p2", "C");
    const carte = g.players["p2"]!.zones.hand[0]!;
    g = act(g, "p2", { type: "activateAbility", cardId: id, index: 0, discard: [carte] });
    g = resolveAll(g);
    const jetons = g.players["p2"]!.zones.battlefield.filter((c) => g.cards[c]!.isToken);
    expect(jetons.length).toBe(1);
    expect(g.players["p1"]!.zones.battlefield.filter((c) => g.cards[c]!.isToken).length).toBe(0);
  });

  it("restrictions de moment : pas à l'entretien d'un autre pour « pendant leur étape de pioche »", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", WELL);
    g = mana(g, "p2", "CC");
    expect(abilitiesOfCard(g, g.cards[id]!).activated[0]!.onlyDraw).toBe(true);
    // p2 n'est pas le joueur actif : refus
    expect(refuse(g, "p2", { type: "activateAbility", cardId: id, index: 0 })).toBeTruthy();
    void CLOCK;
  });

  it("Aether Storm : détruit la source en payant 4 PV", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", STORM);
    const pv = g.players["p2"]!.life;
    g = act(g, "p2", { type: "activateAbility", cardId: id, index: 0 });
    g = resolveAll(g);
    expect(g.cards[id]!.zone).toBe("graveyard");
    expect(g.players["p2"]!.life).toBe(pv - 4);
  });
});

describe("« Destroy this creature at the beginning of the next end step » reste jouée", () => {
  it("Crazed Armodon : détruite à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", fakeCard("Crazed Armodon", { typeLine: "Creature — Elephant", oracleText: "{G}: This creature gets +3/+0 and gains trample until end of turn. Destroy this creature at the beginning of the next end step. Activate only once each turn.", power: "3", toughness: "3" }));
    g = mana(g, "p1", "G");
    g = act(g, "p1", { type: "activateAbility", cardId: id, index: 0 });
    g = resolveAll(g);
    g = advanceUntil(g, (x) => x.cards[id]!.zone === "graveyard", 30);
    expect(g.cards[id]!.zone).toBe("graveyard");
  });
});

describe("The Tabernacle at Pendrell Vale (« destroy this creature unless you pay {1} » donné)", () => {
  it("est lue « full » (la source de la capacité donnée est détruite)", () => {
    const tab = fakeCard("The Tabernacle at Pendrell Vale", { typeLine: "Legendary Land", oracleText: 'All creatures have "At the beginning of your upkeep, destroy this creature unless you pay {1}."' });
    expect(cardSupport(tab).level).toBe("full");
  });
});
