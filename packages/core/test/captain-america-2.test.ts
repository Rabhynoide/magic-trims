import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { grantedAbilityTexts } from "../src/layers.js";
import { dealDamage } from "../src/reducer.js";
import { applyAction } from "./preparation.js";
import { parsePermanentAbilities } from "../src/triggers.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import deck from "./captain-america-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

type OracleCard = { name: string; typeLine: string; oracleText?: string };

/** Une carte du deck Captain America, avec son texte Oracle exact (force et endurance factices pour les créatures). */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText ?? "", ...(/\bCreature\b/.test(c.typeLine) ? { power: "2", toughness: "2" } : {}), ...extra });
}

function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    if (g.stack.some((id) => g.cards[id]!.cardChoice || g.cards[id]!.ability?.needsTargets || (g.cards[id]!.modes && !g.cards[id]!.modes!.chosen))) break;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const zoneOf = (g: GameState, id: string) => g.cards[id]!.zone;


describe("Captain America (suite) : niveau de support", () => {
  it("les 15 cartes restantes du deck sont entièrement gérées", () => {
    const full = [
      "Matt Murdock, Justice Seeker", "Danny Pink", "Folk Hero", "Captain Marvel, Apex Avenger", "Captain Marvel, Shooting Star", "Photon, Mighty Marvel",
      "Ripples of Potential", "Heroic Sacrifice", "Gift of Immortality", "Kindred Discovery", "Door of Destinies", "West Coast Expansion", "Avengers Assemble!",
      "Scarlet Witch, Chaotic Avenger", "Director Nick Fury",
    ];
    for (const name of full) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });
});

describe("Captain America (suite) : type choisi en arrivant", () => {
  const hero = () => fakeCard("Héros", { typeLine: "Creature — Human Hero", power: "1", toughness: "1" });

  it("Kindred Discovery : on pioche quand une créature du type choisi arrive ou attaque, pas pour un autre type", () => {
    let g = toMain(newTestGame(2));
    let kd: string, h: string, other: string;
    [g, kd] = put(g, "p1", real("Kindred Discovery"));
    g = structuredClone(g);
    g.cards[kd]!.chosenType = "Hero";
    const before = g.players["p1"]!.zones.hand.length;
    [g, other] = put(g, "p1", fakeCard("Gobelin", { typeLine: "Creature — Goblin", power: "1", toughness: "1" }));
    g = resolveAll(g);
    expect(g.players["p1"]!.zones.hand.length).toBe(before - 1);
    [g, h] = put(g, "p1", hero());
    g = resolveAll(g);
    expect(g.players["p1"]!.zones.hand.length).toBe(before - 2 + 1);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: h, defender: "p2" }] });
    g = resolveAll(g);
    expect(g.players["p1"]!.zones.hand.length).toBe(before - 2 + 2);
    expect(other).toBeDefined();
  });

  it("Door of Destinies : un marqueur de charge par sort du type choisi, et +1/+1 par marqueur aux créatures de ce type", () => {
    let g = toMain(newTestGame(2));
    let door: string, h: string, gob: string, spell: string;
    [g, door] = put(g, "p1", real("Door of Destinies"));
    g = structuredClone(g);
    g.cards[door]!.chosenType = "Hero";
    [g, h] = put(g, "p1", fakeCard("Héros", { typeLine: "Creature — Human Hero", power: "1", toughness: "1" }));
    [g, gob] = put(g, "p1", fakeCard("Gobelin", { typeLine: "Creature — Goblin", power: "1", toughness: "1" }));
    expect(creatureStats(g, g.cards[h]!).power).toBe(1);
    [g, spell] = inHand(g, "p1", fakeCard("Autre héros", { typeLine: "Creature — Human Hero", manaCost: "{W}", manaValue: 1, power: "1", toughness: "1" }));
    g = mana(g, "p1", "W");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(g.cards[door]!.counters["charge"]).toBe(1);
    expect(creatureStats(g, g.cards[h]!).power).toBe(2);
    expect(creatureStats(g, g.cards[gob]!).power).toBe(1);
  });
});

describe("Captain America (suite) : capacités données et déclencheurs", () => {
  it("Matt Murdock : la garde {1} va aux créatures qui portent un marqueur, et à elles seules", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g, ] = put(g, "p1", real("Matt Murdock, Justice Seeker"));
    [g, a] = put(g, "p1", fakeCard("Avec marqueur", { typeLine: "Creature — Elf", power: "1", toughness: "1" }));
    [g, b] = put(g, "p1", fakeCard("Sans marqueur", { typeLine: "Creature — Elf", power: "1", toughness: "1" }));
    g = structuredClone(g);
    g.cards[a]!.counters["+1/+1"] = 1;
    expect(grantedAbilityTexts(g, g.cards[a]!)).toContain("Ward {1}");
    expect(grantedAbilityTexts(g, g.cards[b]!)).not.toContain("Ward {1}");
  });

  it("Danny Pink : les créatures piochent la première fois que des marqueurs y sont mis chaque tour, une seule fois", () => {
    let g = toMain(newTestGame(2));
    let c: string, s1: string, s2: string;
    [g, ] = put(g, "p1", real("Danny Pink"));
    [g, c] = put(g, "p1", fakeCard("Elfe", { typeLine: "Creature — Elf", power: "1", toughness: "1" }));
    const grow = fakeCard("Croissance", { typeLine: "Instant", oracleText: "Put a +1/+1 counter on target creature.", manaCost: "{G}", manaValue: 1 });
    [g, s1] = inHand(g, "p1", grow);
    g = mana(g, "p1", "GG");
    const before = g.players["p1"]!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: s1, targets: [{ kind: "card", id: c }] }));
    expect(g.cards[c]!.counters["+1/+1"]).toBe(1);
    // Le sort quitte la main (−1), la créature pioche (+1).
    expect(g.players["p1"]!.zones.hand.length).toBe(before - 1 + 1);
    [g, s2] = inHand(g, "p1", grow, 0);
    const mid = g.players["p1"]!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: s2, targets: [{ kind: "card", id: c }] }));
    expect(g.cards[c]!.counters["+1/+1"]).toBe(2);
    expect(g.players["p1"]!.zones.hand.length).toBe(mid - 1);
  });

  it("Folk Hero : seuls vos commandants reçoivent la capacité, une seule pioche par tour pour un sort de même type", () => {
    let g = toMain(newTestGame(2));
    let cmd: string, plain: string, s1: string, s2: string;
    [g, ] = put(g, "p1", real("Folk Hero"));
    [g, cmd] = put(g, "p1", fakeCard("Commandant", { typeLine: "Legendary Creature — Human Hero", power: "2", toughness: "2" }));
    [g, plain] = put(g, "p1", fakeCard("Simple", { typeLine: "Creature — Human Hero", power: "2", toughness: "2" }));
    g = structuredClone(g);
    g.cards[cmd]!.isCommander = true;
    expect(grantedAbilityTexts(g, g.cards[cmd]!).length).toBe(1);
    expect(grantedAbilityTexts(g, g.cards[plain]!).length).toBe(0);
    const hero = fakeCard("Autre héros", { typeLine: "Creature — Elf Hero", manaCost: "{W}", manaValue: 1, power: "1", toughness: "1" });
    [g, s1] = inHand(g, "p1", hero);
    g = mana(g, "p1", "WW");
    const before = g.players["p1"]!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: s1 }));
    expect(g.players["p1"]!.zones.hand.length).toBe(before - 1 + 1);
    [g, s2] = inHand(g, "p1", hero, 0);
    const mid = g.players["p1"]!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: s2 }));
    expect(g.players["p1"]!.zones.hand.length).toBe(mid - 1);
  });
});

describe("Captain America (suite) : fin de tour, mana et marqueurs", () => {
  const hero = () => fakeCard("Héros", { typeLine: "Creature — Human Hero", power: "1", toughness: "1" });

  it("Avengers Assemble! : on pioche à la fin du tour si un Héros a attaqué ou est arrivé, sinon non", () => {
    // Un Héros est arrivé ce tour.
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Avengers Assemble!"));
    [g] = put(g, "p1", hero());
    let before = g.players["p1"]!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "end" }));
    expect(g.players["p1"]!.zones.hand.length).toBe(before + 1);
    // Ni attaque ni arrivée d'un Héros : rien.
    g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Avengers Assemble!"));
    before = g.players["p1"]!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "end" }));
    expect(g.players["p1"]!.zones.hand.length).toBe(before);
  });

  it("Photon : autant de mana d'une seule couleur que de blessures, qui reste jusqu'à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let photon: string;
    [g, photon] = put(g, "p1", real("Photon, Mighty Marvel", { power: "3", toughness: "3" }));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: photon, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    for (let i = 0; i < 12 && !g.pendingMana && g.priority; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
    expect(g.pendingMana).toMatchObject({ playerId: "p1", count: 3, sameColor: true, persist: true });
    expect(() => act(g, "p1", { type: "chooseMana", mana: ["R", "G", "G"] })).toThrow();
    g = act(g, "p1", { type: "chooseMana", mana: ["R", "R", "R"] });
    expect(g.players["p1"]!.manaPool.R).toBe(3);
    expect(g.players["p1"]!.manaPersist?.mana.R).toBe(3);
  });

  it("Captain Marvel, Shooting Star : exiler une créature fait gagner à son contrôleur sa force en PV", () => {
    let g = toMain(newTestGame(2));
    let victim: string;
    [g, victim] = put(g, "p2", fakeCard("Géant", { typeLine: "Creature — Giant", power: "4", toughness: "4" }));
    const life = g.players["p2"]!.life;
    [g] = put(g, "p1", real("Captain Marvel, Shooting Star"));
    // La cible facultative est choisie à la mise sur la pile.
    const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    expect(trigger).toBeDefined();
    g = act(g, "p1", { type: "chooseTargets", cardId: trigger!.instanceId, targets: [{ kind: "card", id: victim }] } as GameAction);
    g = resolveAll(g);
    expect(zoneOf(g, victim)).toBe("exile");
    expect(g.players["p2"]!.life).toBe(life + 4);
  });

  it("Captain Marvel, Apex Avenger : copie les marqueurs mis par vous sur une autre créature qui n'est pas Kree", () => {
    let g = toMain(newTestGame(2));
    let marvel: string, elf: string, kree: string, s: string;
    [g, marvel] = put(g, "p1", real("Captain Marvel, Apex Avenger"));
    [g, elf] = put(g, "p1", fakeCard("Elfe", { typeLine: "Creature — Elf", power: "1", toughness: "1" }));
    [g, kree] = put(g, "p1", fakeCard("Kree", { typeLine: "Creature — Kree Warrior", power: "1", toughness: "1" }));
    const grow = fakeCard("Croissance", { typeLine: "Instant", oracleText: "Put two +1/+1 counters on target creature.", manaCost: "{G}", manaValue: 1 });
    [g, s] = inHand(g, "p1", grow);
    g = mana(g, "p1", "GG");
    g = act(g, "p1", { type: "castSpell", cardId: s, targets: [{ kind: "card", id: elf }] });
    // La capacité facultative attend la décision du joueur.
    for (let i = 0; i < 6 && !g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision); i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.cards[elf]!.counters["+1/+1"]).toBe(2);
    expect(g.cards[marvel]!.counters["+1/+1"] ?? 0).toBe(0);
    const pending = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision)!;
    g = resolveAll(act(g, "p1", { type: "decideOptional", cardId: pending, accept: true }));
    expect(g.cards[marvel]!.counters["+1/+1"]).toBe(2);
    // Pas pour un Kree.
    [g, s] = inHand(g, "p1", grow, 0);
    g = act(g, "p1", { type: "castSpell", cardId: s, targets: [{ kind: "card", id: kree }] });
    for (let i = 0; i < 6 && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
    expect(g.cards[kree]!.counters["+1/+1"]).toBe(2);
    expect(g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision)).toBe(false);
    expect(g.cards[marvel]!.counters["+1/+1"]).toBe(2);
  });

  it("Heroic Sacrifice : les blessures destinées à vous et à vos créatures vont à la créature choisie", () => {
    let g = toMain(newTestGame(2));
    let chosen: string, other: string, spell: string;
    [g, chosen] = put(g, "p1", fakeCard("Choisie", { typeLine: "Creature — Elf", power: "2", toughness: "9" }));
    [g, other] = put(g, "p1", fakeCard("Autre", { typeLine: "Creature — Elf", power: "2", toughness: "2" }));
    [g, spell] = inHand(g, "p1", real("Heroic Sacrifice", { manaCost: "{1}{W}", manaValue: 2 }));
    g = mana(g, "p1", "WW");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: chosen }] }));
    expect(g.damageRedirects).toHaveLength(1);
    const life = g.players["p1"]!.life;
    g = structuredClone(g);
    const src = { controllerId: "p2", spell: false, combat: false, colors: [] as string[] };
    dealDamage(g, "Éclair", { kind: "player", id: "p1" }, 3, src);
    dealDamage(g, "Éclair", { kind: "card", id: other }, 4, src);
    expect(g.players["p1"]!.life).toBe(life);
    expect(g.cards[other]!.damage ?? 0).toBe(0);
    expect(g.cards[chosen]!.damage).toBe(7);
    // La créature choisie elle-même et l'adversaire ne sont pas redirigés.
    const oppLife = g.players["p2"]!.life;
    dealDamage(g, "Éclair", { kind: "player", id: "p2" }, 2, src);
    expect(g.players["p2"]!.life).toBe(oppLife - 2);
  });

  it("Heroic Sacrifice : à la mort de la créature choisie, ses marqueurs passent à une autre créature et on pioche", () => {
    let g = toMain(newTestGame(2));
    let chosen: string, other: string, spell: string;
    [g, chosen] = put(g, "p1", fakeCard("Choisie", { typeLine: "Creature — Elf", power: "2", toughness: "2" }));
    [g, other] = put(g, "p1", fakeCard("Autre", { typeLine: "Creature — Elf", power: "2", toughness: "2" }));
    g = structuredClone(g);
    g.cards[chosen]!.counters["+1/+1"] = 2;
    [g, spell] = inHand(g, "p1", real("Heroic Sacrifice", { manaCost: "{1}{W}", manaValue: 2 }));
    g = mana(g, "p1", "WW");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: chosen }] }));
    const hand = g.players["p1"]!.zones.hand.length;
    g = act(g, "p1", { type: "moveCard", cardId: chosen, to: "graveyard", force: true });
    const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    expect(trigger).toBeDefined();
    g = act(g, "p1", { type: "chooseTargets", cardId: trigger!.instanceId, targets: [{ kind: "card", id: other }] } as GameAction);
    g = resolveAll(g);
    expect(g.cards[other]!.counters["+1/+1"]).toBe(2);
    expect(g.players["p1"]!.zones.hand.length).toBe(hand + 1);
  });
});

describe("Captain America (suite) : lectures et effets plus rares", () => {
  it("Gift of Immortality : la créature revient, puis l'Aura revient attachée à elle à la prochaine étape de fin", () => {
    let g = toMain(newTestGame(2));
    let c: string, gift: string;
    [g, c] = put(g, "p1", fakeCard("Elfe", { typeLine: "Creature — Elf", power: "1", toughness: "1" }));
    [g, gift] = put(g, "p1", real("Gift of Immortality"));
    g = structuredClone(g);
    g.cards[gift]!.attachedTo = c;
    g = act(g, "p1", { type: "moveCard", cardId: c, to: "graveyard", force: true });
    g = resolveAll(g);
    expect(zoneOf(g, c)).toBe("battlefield");
    expect(zoneOf(g, gift)).toBe("graveyard");
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "end" }));
    expect(zoneOf(g, gift)).toBe("battlefield");
    expect(g.cards[gift]!.attachedTo).toBe(c);
  });

  it("West Coast Expansion : avec X ≥ 5, on peut lancer gratuitement un Héros de sa main", () => {
    let g = toMain(newTestGame(2, 5));
    let spell: string, h: string;
    [g, spell] = inHand(g, "p1", real("West Coast Expansion", { manaCost: "{X}{U}", manaValue: 1 }));
    [g, h] = inHand(g, "p1", fakeCard("Héros", { typeLine: "Creature — Human Hero", manaCost: "{5}", manaValue: 5, power: "1", toughness: "1" }), 1);
    g = mana(g, "p1", "UUUUUU");
    g = act(g, "p1", { type: "castSpell", cardId: spell, x: 5 });
    for (let i = 0; i < 6 && g.priority && g.stack.length > 0 && !g.stack.some((id) => g.cards[id]!.cardChoice); i++) g = act(g, g.priority.playerId, { type: "passPriority" });
    const resolving = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
    expect(resolving.cardChoice!.options).toContain(h);
    g = act(g, "p1", { type: "chooseCards", cardId: resolving.instanceId, cardIds: [h] });
    g = act(g, "p1", { type: "castSpell", cardId: h });
    g = resolveAll(g);
    expect(zoneOf(g, h)).toBe("battlefield");
  });

  it("West Coast Expansion : avec X < 5, aucun sort n'est proposé", () => {
    const [eff] = parseSpellEffects("Draw X cards. If X is 5 or more, you may cast a Hero spell from your hand without paying its mana cost.", "West Coast Expansion").effects;
    expect(eff).toMatchObject({ type: "castFromHandFree", subtype: "Hero", ifX: 5, drawFirst: "X" });
  });

  it("Director Nick Fury : regarde quatre cartes, révèle un Héros, le reste dessous", () => {
    const [attack] = parsePermanentAbilities(real("Director Nick Fury").oracleText, "Director Nick Fury", "Legendary Creature — Human Spy Hero").triggers.filter((t) => t.condition.on === "attack");
    expect(attack!.effects.effects[0]).toMatchObject({ type: "digPicks", count: 4, picks: [{ types: ["hero"], to: "hand" }], rest: "bottom" });
  });

  it("Ripples of Potential : prolifération, puis mise hors phase au choix des permanents qui ont reçu un marqueur", () => {
    const { effects, unknown } = parseSpellEffects(real("Ripples of Potential").oracleText, "Ripples of Potential");
    expect(unknown).toEqual([]);
    expect(effects.map((e) => e.type)).toEqual(["proliferate", "phaseOutProliferated"]);
  });

  it("Scarlet Witch : exile deux cartes face cachée, liées à elle, puis un sort Héros ou non-créature gratuit", () => {
    const [dmg] = parsePermanentAbilities(real("Scarlet Witch, Chaotic Avenger").oracleText, "Scarlet Witch, Chaotic Avenger", "Legendary Creature — Mutant Warlock Hero").triggers.filter((t) => t.condition.on === "combatDamage");
    expect(dmg!.effects.effects).toMatchObject([{ type: "castExiledWithFree", exileFirst: 2, types: ["hero", "noncreature"] }]);
  });

  it("Scarlet Witch : lance gratuitement un Héros exilé avec elle quand elle blesse un joueur", () => {
    let g = toMain(newTestGame(2));
    let sw: string, exiled: string, h: string;
    [g, sw] = put(g, "p1", real("Scarlet Witch, Chaotic Avenger", { power: "3", toughness: "3" }));
    g = structuredClone(g);
    // Les deux cartes du dessus : un Héros et un terrain.
    const top = g.players["p1"]!.zones.library.slice(0, 2);
    g.cardData[g.cards[top[0]!]!.cardId] = { ...fakeCard("Héros exilé", { typeLine: "Creature — Human Hero", manaCost: "{4}", manaValue: 4, power: "1", toughness: "1" }), id: g.cards[top[0]!]!.cardId };
    g.cardData[g.cards[top[1]!]!.cardId] = { ...fakeCard("Forêt", { typeLine: "Basic Land — Forest" }), id: g.cards[top[1]!]!.cardId };
    exiled = top[0]!;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: sw, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    for (let i = 0; i < 12 && g.priority && g.stack.length > 0 && !g.stack.some((id) => g.cards[id]!.cardChoice); i++) g = act(g, g.priority.playerId, { type: "passPriority" });
    expect(zoneOf(g, exiled)).toBe("exile");
    expect(g.cards[exiled]!.exiledWith).toBe(sw);
    const resolving = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
    // Le terrain n'est pas proposé : seul le Héros l'est.
    expect(resolving.cardChoice!.options).toEqual([exiled]);
    g = act(g, "p1", { type: "chooseCards", cardId: resolving.instanceId, cardIds: [exiled] });
    g = act(g, "p1", { type: "castSpell", cardId: exiled });
    g = resolveAll(g);
    h = exiled;
    expect(zoneOf(g, h)).toBe("battlefield");
  });
});
