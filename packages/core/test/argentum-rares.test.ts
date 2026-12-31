import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, put, real, refuse, resolveAll, toMain } from "./argentum-helpers.js";

/** Un « pinger » : capacité activée ciblée. */
const pinger = () => creature("Spark Mage", 1, 1, { oracleText: "{T}: This creature deals 1 damage to any target." });
const shock = () => fakeCard("Shock", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, oracleText: "Shock deals 2 damage to any target." });

/** Passe la priorité une fois (le joueur qui l'a). */
const pass = (g: GameState) => act(g, g.priority!.playerId, { type: "passPriority" });

describe("Changer les cibles et copier (mécaniques rares d'argentum)", () => {
  it("les cartes sont gérées", () => {
    for (const name of ["Deflecting Swat", "Spellskite", "Misdirection", "Lithoform Engine", "Twincast", "Rings of Brighthearth", "Illusionist's Bracers"]) {
      expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
    }
  });

  it("Deflecting Swat : nouvelle cible pour une capacité activée adverse", () => {
    let g = toMain(newTestGame(2));
    let mage: string, bear: string, mine: string, swat: string;
    [g, mage] = put(g, "p1", pinger());
    [g, bear] = put(g, "p1", creature("Bear", 2, 1));
    [g, mine] = put(g, "p2", creature("Elf", 1, 1));
    [g, swat] = inHand(g, "p2", real("Deflecting Swat"));
    g = act(g, "p1", { type: "activateAbility", cardId: mage, index: 0, targets: [{ kind: "card", id: mine }] });
    const ab = g.stack[0]!;
    g = pass(g);
    g = mana(g, "p2", "RRR");
    g = act(g, "p2", { type: "castSpell", cardId: swat, targets: [{ kind: "card", id: ab }] });
    g = pass(pass(g));
    expect(g.cards[ab]!.newTargets).toBe(true);
    // Seul le joueur de Deflecting Swat choisit.
    expect(refuse(g, "p1", { type: "chooseTargets", cardId: ab, targets: [{ kind: "card", id: mage }] })).toBeTruthy();
    g = act(g, "p2", { type: "chooseTargets", cardId: ab, targets: [{ kind: "card", id: bear }] });
    g = resolveAll(g);
    expect(g.cards[bear]!.zone).toBe("graveyard");
    expect(g.cards[mine]!.zone).toBe("battlefield");
  });

  it("Spellskite : la cible du sort devient Spellskite", () => {
    let g = toMain(newTestGame(2));
    let skite: string, bear: string, bolt: string;
    [g, skite] = put(g, "p2", real("Spellskite"));
    [g, bear] = put(g, "p2", creature("Bear", 2, 3));
    [g, bolt] = inHand(g, "p1", shock());
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: bolt, targets: [{ kind: "card", id: bear }] });
    g = pass(g);
    g = mana(g, "p2", "U");
    g = act(g, "p2", { type: "activateAbility", cardId: skite, index: 0, targets: [{ kind: "card", id: bolt }] });
    g = act(g, "p2", { type: "chooseReplacement", optionId: "0" }); // {U/P} payé en mana (107.4f)
    g = resolveAll(g);
    expect(g.cards[skite]!.damage).toBe(2);
    expect(g.cards[bear]!.damage ?? 0).toBe(0);
  });

  it("Spellskite sur un sort à plusieurs cibles : son contrôleur choisit laquelle devient Spellskite (115.7c)", () => {
    let g = toMain(newTestGame(2));
    let skite: string, bear: string, wolf: string, spell: string;
    [g, skite] = put(g, "p2", real("Spellskite"));
    [g, bear] = put(g, "p2", creature("Bear", 4, 4));
    [g, wolf] = put(g, "p2", creature("Wolf", 4, 4));
    [g, spell] = inHand(g, "p1", fakeCard("Twin Shock", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, oracleText: "Twin Shock deals 1 damage to target creature and 1 damage to target creature." }));
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: bear }, { kind: "card", id: wolf }] });
    g = pass(g);
    g = mana(g, "p2", "U");
    g = act(g, "p2", { type: "activateAbility", cardId: skite, index: 0, targets: [{ kind: "card", id: spell }] });
    g = act(g, "p2", { type: "chooseReplacement", optionId: "0" }); // {U/P} payé en mana (107.4f)
    for (let i = 0; i < 6 && g.stack.length > 0 && !g.cards[g.stack[g.stack.length - 1]!]!.cardChoice; i++) g = pass(g);
    const top = g.cards[g.stack[g.stack.length - 1]!]!;
    expect(top.cardChoice).toMatchObject({ playerId: "p2" });
    expect([...top.cardChoice!.options].sort()).toEqual([bear, wolf].sort());
    g = resolveAll(act(g, "p2", { type: "chooseCards", cardId: top.instanceId, cardIds: [wolf] }));
    // Le loup n'est plus ciblé : Spellskite reçoit sa blessure, l'ours garde la sienne.
    expect(g.cards[skite]!.damage).toBe(1);
    expect(g.cards[bear]!.damage).toBe(1);
    expect(g.cards[wolf]!.damage ?? 0).toBe(0);
  });

  it("Misdirection : la cible doit changer s'il en existe une autre", () => {
    let g = toMain(newTestGame(2));
    let bolt: string, mis: string;
    [g, bolt] = inHand(g, "p1", shock());
    [g, mis] = inHand(g, "p2", real("Misdirection"));
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: bolt, targets: [{ kind: "player", id: "p2" }] });
    g = pass(g);
    g = mana(g, "p2", "UUUUU");
    g = act(g, "p2", { type: "castSpell", cardId: mis, targets: [{ kind: "card", id: bolt }] });
    g = pass(pass(g));
    expect(refuse(g, "p2", { type: "chooseTargets", cardId: bolt, targets: [{ kind: "player", id: "p2" }] })).toMatch(/changer la cible/);
    g = resolveAll(act(g, "p2", { type: "chooseTargets", cardId: bolt, targets: [{ kind: "player", id: "p1" }] }));
    expect(g.players.p1!.life).toBe(38);
    expect(g.players.p2!.life).toBe(40);
  });

  it("Lithoform Engine : copie une capacité activée qu'on contrôle, avec une nouvelle cible", () => {
    let g = toMain(newTestGame(2));
    let engine: string, mage: string, a: string, b: string;
    [g, engine] = put(g, "p1", real("Lithoform Engine"));
    [g, mage] = put(g, "p1", pinger());
    [g, a] = put(g, "p2", creature("Elf", 1, 1));
    [g, b] = put(g, "p2", creature("Elf 2", 1, 1));
    g = act(g, "p1", { type: "activateAbility", cardId: mage, index: 0, targets: [{ kind: "card", id: a }] });
    const ab = g.stack[0]!;
    g = mana(g, "p1", "CC");
    g = act(g, "p1", { type: "activateAbility", cardId: engine, index: 0, targets: [{ kind: "card", id: ab }] });
    g = pass(pass(g));
    const copy = g.stack.find((id) => id !== ab)!;
    // 707.10 : la copie garde la cible de l'original, son contrôleur peut la changer (707.10c).
    expect(g.cards[copy]!.newTargets).toBe(true);
    expect(g.cards[copy]!.targets).toEqual([{ kind: "card", id: a }]);
    g = act(g, "p1", { type: "chooseTargets", cardId: copy, targets: [{ kind: "card", id: b }] });
    g = resolveAll(g);
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[b]!.zone).toBe("graveyard");
  });

  it("Lithoform Engine : ne copie pas le sort d'un adversaire", () => {
    let g = toMain(newTestGame(2));
    let engine: string, bolt: string;
    [g, engine] = put(g, "p2", real("Lithoform Engine"));
    [g, bolt] = inHand(g, "p1", shock());
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: bolt, targets: [{ kind: "player", id: "p2" }] });
    g = pass(g);
    g = mana(g, "p2", "CCC");
    expect(refuse(g, "p2", { type: "activateAbility", cardId: engine, index: 1, targets: [{ kind: "card", id: bolt }] })).toBeTruthy();
  });

  it("Twincast : copie un éphémère, nouvelle cible au choix", () => {
    let g = toMain(newTestGame(2));
    let bolt: string, twin: string;
    [g, bolt] = inHand(g, "p1", shock());
    [g, twin] = inHand(g, "p2", real("Twincast"));
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: bolt, targets: [{ kind: "player", id: "p2" }] });
    g = pass(g);
    g = mana(g, "p2", "UU");
    g = act(g, "p2", { type: "castSpell", cardId: twin, targets: [{ kind: "card", id: bolt }] });
    g = pass(pass(g));
    const copy = g.stack.find((id) => g.cards[id]!.newTargets)!;
    g = resolveAll(act(g, "p2", { type: "chooseTargets", cardId: copy, targets: [{ kind: "player", id: "p1" }] }));
    expect(g.players.p1!.life).toBe(38);
    expect(g.players.p2!.life).toBe(38);
  });

  it("Rings of Brighthearth : payer {2} pour copier la capacité activée", () => {
    let g = toMain(newTestGame(2));
    let rings: string, mage: string, a: string, b: string;
    [g, rings] = put(g, "p1", real("Rings of Brighthearth"));
    [g, mage] = put(g, "p1", pinger());
    [g, a] = put(g, "p2", creature("Elf", 1, 1));
    [g, b] = put(g, "p2", creature("Elf 2", 1, 1));
    g = act(g, "p1", { type: "activateAbility", cardId: mage, index: 0, targets: [{ kind: "card", id: a }] });
    expect(g.stack.length).toBe(2);
    g = mana(g, "p1", "CC");
    // Le déclencheur : accepter et payer.
    const trig = g.stack[1]!;
    g = pass(pass(g));
    expect(g.cards[trig]!.ability?.awaitingDecision).toBe(true);
    g = act(g, "p1", { type: "decideOptional", cardId: trig, accept: true });
    const copy = g.stack.find((id) => id !== g.stack[0] && g.cards[id]!.newTargets);
    expect(copy, JSON.stringify(g.log.slice(-5))).toBeTruthy();
    g = resolveAll(act(g, "p1", { type: "chooseTargets", cardId: copy!, targets: [{ kind: "card", id: b }] }));
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[b]!.zone).toBe("graveyard");
    void rings;
  });
});
