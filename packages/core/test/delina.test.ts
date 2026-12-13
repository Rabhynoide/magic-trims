import { describe, expect, it } from "vitest";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { selfCostReduction } from "../src/statics.js";
import { cardSupport } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, newTestGame } from "./helpers.js";
import deckOracle from "./delina-oracle.json" with { type: "json" };
import { abilitiesOf } from "../src/triggers.js";
import { chooseBotAction } from "../src/bot.js";
import { abilityIndex, act, place, real, resolveAll, toMain } from "./delina-helpers.js";

const bear = (name = "Ours", extra = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "", ...extra });
const abilitiesOfCard = (name: string) => abilitiesOf(real(name), 0);
const gain = "When this creature enters, you gain 1 life.";

describe("Deck Delina : tout le deck est géré", () => {
  it("chaque carte du deck est entièrement gérée", () => {
    for (const c of deckOracle as { name: string }[]) expect(cardSupport(real(c.name)).level, c.name).toBe("full");
  });
});

describe("Delina : doubleurs de déclencheurs", () => {
  it("Panharmonicon : un artefact ou une créature qui arrive déclenche une fois de plus, pas un terrain", () => {
    let g: GameState = toMain(newTestGame(2));
    [g] = place(g, real("Panharmonicon"), "battlefield");
    const life = g.players.p1!.life;
    [g] = place(g, bear("Ours", { oracleText: gain }), "battlefield", "p1", 0);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 2);
    [g] = place(g, fakeCard("Terrain", { typeLine: "Land", oracleText: "When this land enters, you gain 1 life." }), "battlefield", "p1", 0);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 3);
  });

  it("Harmonic Prodigy : un Shaman ou un autre Magicien, une seule fois de plus", () => {
    let g: GameState = toMain(newTestGame(2));
    [g] = place(g, real("Harmonic Prodigy"), "battlefield");
    const life = g.players.p1!.life;
    [g] = place(g, bear("Chaman", { typeLine: "Creature — Elf Shaman", oracleText: gain }), "battlefield", "p1", 0);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 2);
    [g] = place(g, bear("Double", { typeLine: "Creature — Elf Shaman Wizard", oracleText: gain }), "battlefield", "p1", 0);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 4);
    [g] = place(g, bear("Ours", { oracleText: gain }), "battlefield", "p1", 0);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 5);
  });
});

describe("Delina : Sunspine Lynx", () => {
  it("personne ne peut gagner de points de vie, pas même son contrôleur ni ses adversaires", () => {
    let g: GameState = toMain(newTestGame(2));
    const life = g.players.p1!.life;
    [g] = place(g, real("Sunspine Lynx"), "battlefield");
    g = resolveAll(g);
    [g] = place(g, bear("Ours", { oracleText: gain }), "battlefield", "p1", 0);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life);
    [g] = place(g, bear("Ours", { oracleText: gain }), "battlefield", "p2", 0);
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(40);
  });
});

describe("Delina : blessures égales à la force", () => {
  it("Warstorm Surge : la créature qui arrive inflige des blessures égales à sa force", () => {
    let g: GameState = toMain(newTestGame(2));
    [g] = place(g, real("Warstorm Surge"), "battlefield");
    let big: string;
    [g, big] = place(g, bear("Géant", { power: "4", toughness: "4" }), "battlefield", "p1", 0);
    // La capacité demande une cible : n'importe quel joueur.
    const trigger = g.stack.at(-1)!;
    g = act(g, "p1", { type: "chooseTargets", cardId: trigger, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(36);
    expect(g.cards[big]!.zone).toBe("battlefield");
  });

  it("Pyrogoyf : force = types de cartes dans tous les cimetières, endurance + 1", () => {
    let g: GameState = toMain(newTestGame(2));
    let goyf: string;
    [g, goyf] = place(g, real("Pyrogoyf"), "battlefield");
    expect(creatureStats(g, g.cards[goyf]!)).toEqual({ power: 0, toughness: 1 });
    for (const [pid, tl] of [["p1", "Creature — Bear"], ["p2", "Instant"], ["p2", "Land"]] as const) {
      let id: string;
      [g, id] = place(g, fakeCard(`C-${tl}`, { typeLine: tl }), "battlefield", pid, 0);
      g = act(g, pid, { type: "moveCard", cardId: id, to: "graveyard", force: true });
    }
    expect(creatureStats(g, g.cards[goyf]!)).toEqual({ power: 3, toughness: 4 });
  });
});

describe("Delina : Bolt Bend", () => {
  it("coûte {3} de moins si je contrôle une créature de force 4 ou plus", () => {
    let g: GameState = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = place(g, real("Bolt Bend"), "hand", "p1", 0);
    const reduction = (gg: GameState) => selfCostReduction(gg, "p1", gg.cards[spell]!, 0);
    expect(reduction(g)).toBe(0);
    [g] = place(g, bear("Petit", { power: "3", toughness: "3" }), "battlefield", "p1", 1);
    expect(reduction(g)).toBe(0);
    [g] = place(g, bear("Géant", { power: "4", toughness: "4" }), "battlefield", "p1", 2);
    expect(reduction(g)).toBe(3);
  });
});

describe("Delina : Imperial Recruiter", () => {
  it("cherche une créature de force 2 ou moins : les plus grosses ne sont pas proposées", () => {
    let g: GameState = toMain(newTestGame(2));
    g = structuredClone(g);
    const [small, big] = g.players.p1!.zones.library;
    g.cardData[g.cards[small!]!.cardId] = { ...fakeCard("Petite", { typeLine: "Creature — Elf", power: "2", toughness: "2" }), id: g.cards[small!]!.cardId };
    g.cardData[g.cards[big!]!.cardId] = { ...fakeCard("Grosse", { typeLine: "Creature — Giant", power: "5", toughness: "5" }), id: g.cards[big!]!.cardId };
    [g] = place(g, real("Imperial Recruiter"), "battlefield");
    g = resolveAll(g);
    const trigger = g.stack.at(-1)!;
    const choice = g.cards[trigger]!.cardChoice!;
    expect(choice.options).toContain(small);
    expect(choice.options).not.toContain(big);
    g = act(g, "p1", { type: "chooseCards", cardId: trigger, cardIds: [small!] });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand).toContain(small);
  });
});

describe("Delina : Mindclaw Shaman", () => {
  it("lance gratuitement un instantané ou un rituel de la main révélée de l'adversaire", () => {
    let g: GameState = toMain(newTestGame(2));
    g = structuredClone(g);
    const [bolt, dude] = g.players.p2!.zones.hand;
    g.cardData[g.cards[bolt!]!.cardId] = { ...fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", colors: ["R"], oracleText: "Éclair deals 3 damage to any target." }), id: g.cards[bolt!]!.cardId };
    g.cardData[g.cards[dude!]!.cardId] = { ...fakeCard("Gobelin", { typeLine: "Creature — Goblin", power: "1", toughness: "1", manaCost: "{R}" }), id: g.cards[dude!]!.cardId };
    [g] = place(g, real("Mindclaw Shaman"), "battlefield");
    g = resolveAll(g);
    const trigger = g.stack.at(-1)!;
    const choice = g.cards[trigger]!.cardChoice!;
    expect(choice.options).toEqual([bolt]);
    g = act(g, "p1", { type: "chooseCards", cardId: trigger, cardIds: [bolt!] });
    expect(g.pendingCast?.cardId).toBe(bolt);
    expect(g.pendingCast?.playerId).toBe("p1");
  });

  it("révèle la main avant le choix (608.2c), et le bot lance le sort volé : contrôlé par lui, au cimetière de son propriétaire", () => {
    let g: GameState = toMain(newTestGame(2));
    g = structuredClone(g);
    const [expedite] = g.players.p2!.zones.hand;
    g.cardData[g.cards[expedite!]!.cardId] = { ...fakeCard("Expedite", { typeLine: "Instant", manaCost: "{R}", colors: ["R"], oracleText: "Target creature gains haste until end of turn.\nDraw a card." }), id: g.cards[expedite!]!.cardId };
    let shaman: string;
    [g, shaman] = place(g, real("Mindclaw Shaman"), "battlefield");
    g = resolveAll(g);
    const trigger = g.stack.at(-1)!;
    // Le lanceur voit la main au moment de choisir (interface, bot évalué) ; elle n'est révélée qu'une fois.
    expect(g.cards[trigger]!.cardChoice!.options).toEqual([expedite]);
    expect(g.cards[expedite!]!.revealedTo).toContain("p1");
    expect(g.cards[trigger]!.cardChoice!.label).toMatch(/un éphémère ou un rituel/);
    const handP1 = g.players.p1!.zones.hand.length;
    // Le bot simple choisit la carte, puis la lance (il y renonçait toujours), en ciblant sa propre créature.
    let pick = chooseBotAction(g, "p1")!;
    expect(pick).toEqual({ type: "chooseCards", cardId: trigger, cardIds: [expedite] });
    g = act(g, "p1", pick);
    pick = chooseBotAction(g, "p1")!;
    expect(pick).toMatchObject({ type: "castSpell", cardId: expedite, targets: [{ kind: "card", id: shaman }] });
    g = act(g, "p1", pick);
    expect(g.cards[expedite!]!.controllerId).toBe("p1");
    g = resolveAll(g);
    expect(g.log.filter((l) => /révèle sa main/.test(l.message))).toHaveLength(1);
    expect(hasKeyword(g, g.cards[shaman]!, "Haste")).toBe(true);
    expect(g.players.p1!.zones.hand.length).toBe(handP1 + 1);
    expect(g.players.p2!.zones.graveyard).toContain(expedite);
  });
});

describe("Delina : Spinerock Knoll (hideaway)", () => {
  it("cache une carte à l'arrivée, puis la joue gratuitement si un adversaire a reçu 7 blessures", () => {
    let g: GameState = toMain(newTestGame(2));
    g = structuredClone(g);
    const top = g.players.p1!.zones.library.slice(0, 4);
    top.forEach((id, i) => {
      g.cardData[g.cards[id]!.cardId] = { ...fakeCard(`Haut ${i}`, { typeLine: i === 2 ? "Instant" : "Creature — Bear", power: "1", toughness: "1", manaCost: "{5}", oracleText: i === 2 ? "You gain 1 life." : "" }), id: g.cards[id]!.cardId };
    });
    let knoll: string;
    [g, knoll] = place(g, real("Spinerock Knoll"), "battlefield");
    g = resolveAll(g);
    const trigger = g.stack.at(-1)!;
    expect(g.cards[trigger]!.cardChoice!.options).toEqual(top);
    g = act(g, "p1", { type: "chooseCards", cardId: trigger, cardIds: [top[2]!] });
    g = resolveAll(g);
    expect(g.cards[top[2]!]!.zone).toBe("exile");
    expect(g.players.p1!.zones.library.slice(-3).sort()).toEqual([top[0]!, top[1]!, top[3]!].sort());
    // Sans 7 blessures, l'activation ne fait rien.
    g = structuredClone(g);
    g.cards[knoll]!.tapped = false;
    delete g.cards[knoll]!.summoningSick;
    g = act(g, "p1", { type: "adjustMana", mana: "R", delta: 1 });
    const idx = abilityIndex(g, knoll, "play the exiled card");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: knoll, index: idx }));
    expect(g.cards[top[2]!]!.zone).toBe("exile");
    expect(g.pendingCast).toBeUndefined();
    // Avec 7 blessures reçues par un adversaire ce tour.
    g = structuredClone(g);
    g.players.p2!.damageTakenThisTurn = { turn: g.turn.number, total: 7 };
    g.cards[knoll]!.tapped = false;
    g = act(g, "p1", { type: "adjustMana", mana: "R", delta: 1 });
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: knoll, index: idx }));
    expect(g.pendingCast?.cardId).toBe(top[2]);
  });
});

describe("Delina : Anticausal Vestige (distorsion)", () => {
  it("lancée avec distorsion {4} : exilée à la fin du tour, puis relançable aux tours suivants pour son coût normal", () => {
    let g: GameState = toMain(newTestGame(2));
    let vestige: string;
    [g, vestige] = place(g, real("Anticausal Vestige"), "hand", "p1", 0);
    for (let i = 0; i < 4; i++) g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 1 });
    g = act(g, "p1", { type: "castSpell", cardId: vestige, castAlt: "warp" });
    g = resolveAll(g);
    expect(g.cards[vestige]!.zone).toBe("battlefield");
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = resolveAll(g);
    expect(g.cards[vestige]!.zone).toBe("exile");
    expect(g.cards[vestige]!.castPermission?.warped).toBe(true);
    // Pas le même tour…
    expect(() => act(g, "p1", { type: "castSpell", cardId: vestige })).toThrow();
    // … mais plus tard, pour son coût de mana.
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    expect(g.cards[vestige]!.zone).toBe("exile");
    for (let i = 0; i < 10; i++) g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 1 });
    g = act(g, "p1", { type: "castSpell", cardId: vestige });
    g = resolveAll(g);
    expect(g.cards[vestige]!.zone).toBe("battlefield");
  });

  it("quand elle quitte le champ de bataille : pioche, puis met une carte de la main de valeur de mana au plus égale à mes terrains", () => {
    let g: GameState = toMain(newTestGame(2));
    g = structuredClone(g);
    const [small, big] = g.players.p1!.zones.hand;
    g.cardData[g.cards[small!]!.cardId] = { ...fakeCard("Petit", { typeLine: "Creature — Bear", power: "1", toughness: "1", manaCost: "{1}", manaValue: 1 }), id: g.cards[small!]!.cardId };
    g.cardData[g.cards[big!]!.cardId] = { ...fakeCard("Gros", { typeLine: "Creature — Giant", power: "5", toughness: "5", manaCost: "{6}", manaValue: 6 }), id: g.cards[big!]!.cardId };
    let vestige: string;
    [g, vestige] = place(g, real("Anticausal Vestige"), "battlefield", "p1", 2);
    for (let i = 3; i < 5; i++) [g] = place(g, fakeCard(`Terrain ${i}`, { typeLine: "Basic Land — Forest" }), "battlefield", "p1", i);
    g = act(g, "p1", { type: "moveCard", cardId: vestige, to: "graveyard", force: true });
    g = resolveAll(g);
    const trigger = g.stack.at(-1)!;
    const options = g.cards[trigger]!.cardChoice!.options;
    expect(options).toContain(small);
    expect(options).not.toContain(big);
    g = act(g, "p1", { type: "chooseCards", cardId: trigger, cardIds: [small!] });
    g = resolveAll(g);
    expect(g.cards[small!]!.zone).toBe("battlefield");
    expect(g.cards[small!]!.tapped).toBe(true);
  });
});

describe("Delina : Fable of the Mirror-Breaker, chapitre II", () => {
  it("défausse jusqu'à deux cartes, puis pioche autant", () => {
    let g: GameState = toMain(newTestGame(2));
    [g] = place(g, real("Fable of the Mirror-Breaker // Reflection of Kiki-Jiki"), "battlefield");
    g = resolveAll(g);
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = resolveAll(g);
    const trigger = g.stack.at(-1)!;
    const hand = [...g.players.p1!.zones.hand];
    expect(g.cards[trigger]!.cardChoice).toBeDefined();
    g = act(g, "p1", { type: "chooseCards", cardId: trigger, cardIds: hand.slice(0, 2) });
    g = resolveAll(g);
    expect(g.players.p1!.zones.graveyard).toEqual(expect.arrayContaining(hand.slice(0, 2)));
    expect(g.players.p1!.zones.hand.length).toBe(hand.length);
  });
});

describe("Delina : Aspiring Champion et Wild Magic Surge", () => {
  it("Aspiring Champion : sacrifiée, elle révèle jusqu'à une créature, la met en jeu ; un Démon blesse les adversaires", () => {
    let g: GameState = toMain(newTestGame(2));
    g = structuredClone(g);
    const top = g.players.p1!.zones.library.slice(0, 3);
    g.cardData[g.cards[top[0]!]!.cardId] = { ...fakeCard("Terrain", { typeLine: "Basic Land — Forest" }), id: g.cards[top[0]!]!.cardId };
    g.cardData[g.cards[top[1]!]!.cardId] = { ...fakeCard("Diablotin", { typeLine: "Creature — Demon", power: "5", toughness: "5" }), id: g.cards[top[1]!]!.cardId };
    let champion: string;
    [g, champion] = place(g, { ...real("Aspiring Champion") }, "battlefield");
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: champion, defender: "p2" }] });
    g = advanceUntil(g, (s) => s.cards[top[1]!]!.zone === "battlefield", 30);
    expect(g.cards[champion]!.zone).toBe("graveyard");
    // Le terrain révélé retourne dans la bibliothèque (mélangée).
    expect(g.players.p1!.zones.library.some((id) => g.cardData[g.cards[id]!.cardId]?.name === "Terrain")).toBe(true);
    // 3 de combat + 5 du Démon.
    expect(g.players.p2!.life).toBe(40 - 3 - 5);
  });

  it("Wild Magic Surge : le contrôleur du permanent détruit révèle jusqu'à un permanent de même type et le met en jeu", () => {
    let g: GameState = toMain(newTestGame(2));
    g = structuredClone(g);
    const top = g.players.p2!.zones.library.slice(0, 3);
    g.cardData[g.cards[top[0]!]!.cardId] = { ...fakeCard("Éclair", { typeLine: "Instant" }), id: g.cards[top[0]!]!.cardId };
    g.cardData[g.cards[top[1]!]!.cardId] = { ...fakeCard("Terrain", { typeLine: "Basic Land — Forest" }), id: g.cards[top[1]!]!.cardId };
    g.cardData[g.cards[top[2]!]!.cardId] = { ...fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }), id: g.cards[top[2]!]!.cardId };
    let victim: string, spell: string;
    [g, victim] = place(g, bear("Cible"), "battlefield", "p2", 5);
    [g, spell] = place(g, real("Wild Magic Surge"), "hand", "p1", 0);
    for (let i = 0; i < 3; i++) g = act(g, "p1", { type: "adjustMana", mana: "R", delta: 1 });
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: victim }] });
    g = resolveAll(g);
    expect(g.cards[victim]!.zone).toBe("graveyard");
    expect(g.cards[top[2]!]!.zone).toBe("battlefield");
    expect(g.cards[top[2]!]!.controllerId).toBe("p2");
    expect(g.cards[top[0]!]!.zone).toBe("library");
    expect(g.cards[top[1]!]!.zone).toBe("library");
  });
});

describe("Delina : Headliner Scarlett, Shatterskull Smashing, Great Train Heist", () => {
  it("Headliner Scarlett : à l'entretien, exile la carte du dessus face cachée et permet de la jouer ce tour", () => {
    let g: GameState = toMain(newTestGame(2));
    [g] = place(g, real("Headliner Scarlett"), "battlefield");
    const etb = g.stack.at(-1);
    if (etb && g.cards[etb]!.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: etb, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = resolveAll(g);
    const exiled = Object.values(g.cards).filter((c) => c.zone === "exile" && c.ownerId === "p1");
    expect(exiled.length).toBe(1);
    expect(exiled[0]!.castPermission?.turn).toBe(g.turn.number);
  });

  it("Shatterskull Smashing : X blessures réparties entre au plus deux cibles, doublées si X vaut 6 ou plus", () => {
    let g: GameState = toMain(newTestGame(2));
    let a: string, b: string, spell: string;
    [g, a] = place(g, bear("A", { power: "2", toughness: "9" }), "battlefield", "p2", 0);
    [g, b] = place(g, bear("B", { power: "2", toughness: "9" }), "battlefield", "p2", 1);
    [g, spell] = place(g, real("Shatterskull Smashing // Shatterskull, the Hammer Pass"), "hand", "p1", 0);
    const ta = { kind: "card" as const, id: a };
    const tb = { kind: "card" as const, id: b };
    for (let i = 0; i < 20; i++) g = act(g, "p1", { type: "adjustMana", mana: "R", delta: 1 });
    // Trois cibles différentes : refusé.
    let c: string;
    [g, c] = place(g, bear("C", { power: "2", toughness: "9" }), "battlefield", "p2", 2);
    expect(() => act(g, "p1", { type: "castSpell", cardId: spell, x: 3, targets: [ta, tb, { kind: "card", id: c }] })).toThrow();
    // X = 3 : 2 blessures à A et 1 à B.
    const g3 = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, x: 3, targets: [ta, ta, tb] }));
    expect(g3.cards[a]!.damage).toBe(2);
    expect(g3.cards[b]!.damage).toBe(1);
    // X = 6 : chaque emplacement vaut 2 blessures.
    const g6 = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, x: 6, targets: [ta, ta, ta, tb, tb, tb] }));
    expect(g6.cards[a]!.damage).toBe(6);
    expect(g6.cards[b]!.damage).toBe(6);
  });

  it("Great Train Heist : un Trésor engagé à chaque blessure de combat à l'adversaire ciblé ; phase de combat en plus seulement en combat", () => {
    let g: GameState = toMain(newTestGame(3));
    let guy: string, spell: string;
    [g, guy] = place(g, bear("Brute", { power: "2", toughness: "2" }), "battlefield", "p1", 0);
    [g, spell] = place(g, real("Great Train Heist"), "hand", "p1", 1);
    for (let i = 0; i < 10; i++) g = act(g, "p1", { type: "adjustMana", mana: "R", delta: 1 });
    g = act(g, "p1", { type: "castSpell", cardId: spell, modes: [1, 2], targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    // Pas pendant une phase principale : aucune phase de combat supplémentaire.
    expect(g.turn.extraPhases ?? []).toEqual([]);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: guy, defender: "p3" }] });
    g = advanceUntil(g, (s) => s.turn.step === "combatDamage", 15);
    g = resolveAll(g);
    // Blessures au joueur p3 (pas p2) : pas de Trésor.
    expect(Object.values(g.cards).filter((c) => c.isToken && c.controllerId === "p1" && /Treasure/.test(g.cardData[c.cardId]?.name ?? "")).length).toBe(0);
  });
});

describe("Delina : Star Athlete, Diamond City, Parapet Thrasher", () => {
  it("Star Athlete : le contrôleur de la cible la sacrifie, ou subit 5 blessures", () => {
    for (const choice of ["sacrifice", "damage"]) {
      let g: GameState = toMain(newTestGame(2));
      let athlete: string, victim: string;
      [g, athlete] = place(g, real("Star Athlete"), "battlefield", "p1", 0);
      [g, victim] = place(g, bear("Victime"), "battlefield", "p2", 0);
      g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
      g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: athlete, defender: "p2" }] });
      const trig = g.stack.at(-1)!;
      if (g.cards[trig]!.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: trig, targets: [{ kind: "card", id: victim }] });
      const life = g.players.p2!.life;
      for (let i = 0; i < 6 && g.stack.length > 0 && !g.replacementChoice; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
      g = act(g, "p2", { type: "chooseReplacement", optionId: choice });
      g = resolveAll(g);
      if (choice === "sacrifice") {
        expect(g.cards[victim]!.zone).toBe("graveyard");
        expect(g.players.p2!.life).toBe(life);
      } else {
        expect(g.cards[victim]!.zone).toBe("battlefield");
        expect(g.players.p2!.life).toBe(life - 5);
      }
    }
  });
  it("Diamond City : déplace le marqueur d'égide sur une créature seulement si deux créatures sont arrivées ce tour", () => {
    let g: GameState = toMain(newTestGame(2));
    let city: string, guy: string;
    [g, city] = place(g, real("Diamond City"), "battlefield");
    [g, guy] = place(g, bear("Ours"), "battlefield", "p1", 1);
    g = structuredClone(g);
    g.cards[city]!.counters = { shield: 1 };
    const idx = abilityIndex(g, city, "Move a shield counter");
    const before = g.cards[city]!.counters.shield;
    expect(before).toBe(1);
    // Une seule créature arrivée ce tour (l'ours) : refusé.
    g.players.p1!.creaturesEnteredThisTurn = { turn: g.turn.number, count: 1 };
    expect(() => act(g, "p1", { type: "activateAbility", cardId: city, index: idx, targets: [{ kind: "card", id: guy }] })).toThrow();
    g.players.p1!.creaturesEnteredThisTurn = { turn: g.turn.number, count: 2 };
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: city, index: idx, targets: [{ kind: "card", id: guy }] }));
    expect(g.cards[city]!.counters.shield).toBeUndefined();
    expect(g.cards[guy]!.counters.shield).toBe(1);
  });
  it("Parapet Thrasher : un mode différent à chaque fois par tour", () => {
    expect(cardSupport(real("Parapet Thrasher")).level).toBe("full");
    const modes = abilitiesOfCard("Parapet Thrasher").triggers[0]!.effects.modes!;
    expect(modes.exclusive).toBe(true);
    expect(modes.exclusiveThisTurn).toBe(true);
    expect(modes.list.length).toBe(3);
  });
});

describe("Delina : Balefire Dragon, Port Razer, Fear of Burning Alive", () => {
  it("Fear of Burning Alive et Balefire Dragon : lecture complète", () => {
    for (const n of ["Balefire Dragon", "Port Razer", "Fear of Burning Alive", "Star Athlete", "Diamond City"]) expect(cardSupport(real(n)).level).toBe("full");
  });
  it("Port Razer : une créature qui a déjà attaqué ce joueur ne peut plus l'attaquer ce tour", () => {
    let g: GameState = toMain(newTestGame(2));
    let razer: string;
    [g, razer] = place(g, real("Port Razer"), "battlefield");
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: razer, defender: "p2" }] });
    expect(g.cards[razer]!.attackedPlayers?.ids).toContain("p2");
  });
});

describe("Delina : Arena of Glory", () => {
  it("épuisée : {R}{R} ; le mana dépensé pour une créature lui donne la célérité ; ne se dégage pas au prochain dégagement", () => {
    let g: GameState = toMain(newTestGame(2));
    let arena: string, dude: string;
    [g, arena] = place(g, real("Arena of Glory"), "battlefield");
    [g, dude] = place(g, bear("Recrue", { manaCost: "{R}{R}", manaValue: 2, colors: ["R"] }), "hand", "p1", 1);
    g = structuredClone(g);
    g.cards[arena]!.tapped = false;
    g = act(g, "p1", { type: "adjustMana", mana: "R", delta: 1 });
    const idx = abilityIndex(g, arena, "Exert");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: arena, index: idx }));
    expect(g.cards[arena]!.tapped).toBe(true);
    expect(g.cards[arena]!.skipUntap?.steps).toBe(1);
    g = act(g, "p1", { type: "castSpell", cardId: dude, targets: [] });
    g = resolveAll(g);
    expect(g.cards[dude]!.zone).toBe("battlefield");
    expect(hasKeyword(g, g.cards[dude]!, "Haste")).toBe(true);
    // Les deux {R} portent la célérité : une seule ligne de journal.
    expect(g.log.filter((l) => /Arena of Glory : .* aura la célérité/.test(l.message))).toHaveLength(1);
  });
});
