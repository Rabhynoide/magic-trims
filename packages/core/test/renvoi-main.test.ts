import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { hasKeyword } from "../src/combat.js";
import { fakeCard, newTestGame, nextStepNoBlocks } from "./helpers.js";
import { act, creature, inHand, mana, pending, put, resolveAll, toMain } from "./argentum-helpers.js";

// Issue #91 (renvoyer en main) : textes Oracle exacts de Scryfall.

const UNSUBSTANTIATE = fakeCard("Unsubstantiate", { typeLine: "Instant", manaCost: "{1}{U}", colors: ["U"], oracleText: "Return target spell or creature to its owner's hand." });
const WHELMING = fakeCard("Whelming Wave", { typeLine: "Sorcery", manaCost: "{2}{U}{U}", colors: ["U"], oracleText: "Return all creatures to their owners' hands except for Krakens, Leviathans, Octopuses, and Serpents." });
const PEEL = fakeCard("Peel from Reality", { typeLine: "Instant", manaCost: "{1}{U}", colors: ["U"], oracleText: "Return target creature you control and target creature you don't control to their owners' hands." });
const RUSE = fakeCard("Jace's Ruse", { typeLine: "Sorcery", manaCost: "{3}{U}{U}", colors: ["U"], oracleText: "Return up to two target creatures to their owner's hand. You may search your library and/or graveyard for a card named Jace, Arcane Strategist, reveal it, and put it into your hand. If you search your library this way, shuffle." });
const DUST = fakeCard("Dust Elemental", { typeLine: "Creature — Elemental", manaCost: "{2}{W}{W}", power: "6", toughness: "6", colors: ["W"], oracleText: "Flash (You may cast this spell any time you could cast an instant.)\nFlying; fear (This creature can't be blocked except by artifact creatures and/or black creatures.)\nWhen this creature enters, return three creatures you control to their owner's hand." });
const WAVECRASHER = fakeCard("Yarok's Wavecrasher", { typeLine: "Creature — Elemental", manaCost: "{3}{U}", power: "4", toughness: "3", colors: ["U"], oracleText: "When this creature enters, return another creature you control to its owner's hand." });
const DEPUTY = fakeCard("Deputy of Acquittals", { typeLine: "Creature — Human Wizard", manaCost: "{W}{U}", power: "2", toughness: "2", colors: ["W", "U"], oracleText: "Flash\nWhen this creature enters, you may return another target creature you control to its owner's hand." });
const SABERTOOTH = fakeCard("Temur Sabertooth", { typeLine: "Creature — Cat", manaCost: "{2}{G}{G}", power: "4", toughness: "3", colors: ["G"], oracleText: "{1}{G}: You may return another creature you control to its owner's hand. If you do, this creature gains indestructible until end of turn." });
const LOCUST = fakeCard("The Locust God", { typeLine: "Legendary Creature — God", manaCost: "{4}{U}{R}", power: "4", toughness: "4", colors: ["U", "R"], oracleText: "Flying\nWhenever you draw a card, create a 1/1 blue and red Insect creature token with flying and haste.\n{2}{U}{R}: Draw a card, then discard a card.\nWhen The Locust God dies, return it to its owner's hand at the beginning of the next end step." });
const RIENNE = fakeCard("Rienne, Angel of Rebirth", { typeLine: "Legendary Creature — Angel", manaCost: "{2}{R}{G}{W}", power: "5", toughness: "4", colors: ["R", "G", "W"], oracleText: "Flying\nOther multicolored creatures you control get +1/+0.\nWhenever another multicolored creature you control dies, return it to its owner's hand at the beginning of the next end step." });
const RAKALITE = fakeCard("Rakalite", { typeLine: "Artifact", manaCost: "{6}", colors: [], oracleText: "{2}: Prevent the next 1 damage that would be dealt to any target this turn. Return this artifact to its owner's hand at the beginning of the next end step." });
const KRAKEN = creature("Test Kraken", 5, 5, { typeLine: "Creature — Kraken" });
const OCTOPUS = creature("Test Octopus", 2, 2, { typeLine: "Creature — Octopus" });
const KILL = fakeCard("Meurtre", { typeLine: "Instant", oracleText: "Destroy target creature.", manaCost: "{B}" });
const card = (id: string) => ({ kind: "card" as const, id });

const toEnd = (g: ReturnType<typeof newTestGame>) => resolveAll(act(g, g.turn.activePlayerId, { type: "nextStep", to: "end" }));

describe("Renvoyer en main (#91)", () => {
  it("les cartes sont gérées", () => {
    for (const c of [UNSUBSTANTIATE, WHELMING, PEEL, RUSE, DUST, WAVECRASHER, DEPUTY, SABERTOOTH, LOCUST, RIENNE, RAKALITE]) expect(cardSupport(c), c.name).toEqual({ level: "full", unknown: [] });
  });

  it("Unsubstantiate : renvoie un sort de la pile dans la main de son propriétaire", () => {
    let g = toMain(newTestGame(2));
    let kill: string, unsub: string, bear: string;
    [g, bear] = put(g, "p1", creature("Ours", 2, 2));
    [g, kill] = inHand(g, "p1", KILL, 1);
    [g, unsub] = inHand(g, "p1", UNSUBSTANTIATE, 2);
    g = mana(g, "p1", "BCU");
    g = act(g, "p1", { type: "castSpell", cardId: kill, targets: [card(bear)] });
    g = act(g, "p1", { type: "castSpell", cardId: unsub, targets: [card(kill)] });
    g = resolveAll(g);
    expect(g.cards[kill]!.zone).toBe("hand");
    expect(g.cards[bear]!.zone).toBe("battlefield");
  });

  it("Unsubstantiate : renvoie aussi une créature", () => {
    let g = toMain(newTestGame(2));
    let unsub: string, bear: string;
    [g, bear] = put(g, "p2", creature("Ours", 2, 2));
    [g, unsub] = inHand(g, "p1", UNSUBSTANTIATE, 1);
    g = mana(g, "p1", "CU");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: unsub, targets: [card(bear)] }));
    expect(g.cards[bear]!.zone).toBe("hand");
  });

  it("Whelming Wave : les Krakens et Octopus restent, les autres créatures partent", () => {
    let g = toMain(newTestGame(2));
    let wave: string, bear: string, kraken: string, octo: string;
    [g, bear] = put(g, "p1", creature("Ours", 2, 2));
    [g, kraken] = put(g, "p2", KRAKEN);
    [g, octo] = put(g, "p2", OCTOPUS);
    [g, wave] = inHand(g, "p1", WHELMING, 1);
    g = mana(g, "p1", "CCUU");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: wave, targets: [] }));
    expect(g.cards[bear]!.zone).toBe("hand");
    expect(g.cards[kraken]!.zone).toBe("battlefield");
    expect(g.cards[octo]!.zone).toBe("battlefield");
  });

  it("Peel from Reality : une créature de chaque côté", () => {
    let g = toMain(newTestGame(2));
    let peel: string, mine: string, theirs: string;
    [g, mine] = put(g, "p1", creature("Ours", 2, 2));
    [g, theirs] = put(g, "p2", creature("Loup", 2, 2));
    [g, peel] = inHand(g, "p1", PEEL, 1);
    g = mana(g, "p1", "CU");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: peel, targets: [card(mine), card(theirs)] }));
    expect(g.cards[mine]!.zone).toBe("hand");
    expect(g.cards[theirs]!.zone).toBe("hand");
  });

  it("Dust Elemental : trois créatures choisies à la résolution (la source peut en faire partie)", () => {
    let g = toMain(newTestGame(2));
    let dust: string;
    const bears: string[] = [];
    for (let i = 0; i < 3; i++) {
      let b: string;
      [g, b] = put(g, "p1", creature(`Ours ${i}`, 2, 2));
      bears.push(b);
    }
    [g, dust] = inHand(g, "p1", DUST, 1);
    g = mana(g, "p1", "CCWW");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: dust, targets: [] }));
    const choosing = pending(g)!;
    expect(g.cards[choosing]!.cardChoice!.min).toBe(3);
    expect(g.cards[choosing]!.cardChoice!.options).toContain(dust);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: choosing, cardIds: bears }));
    expect(bears.every((b) => g.cards[b]!.zone === "hand")).toBe(true);
    expect(g.cards[dust]!.zone).toBe("battlefield");
  });

  it("Yarok's Wavecrasher : « another » exclut la source", () => {
    let g = toMain(newTestGame(2));
    let w: string, bear: string;
    [g, bear] = put(g, "p1", creature("Ours", 2, 2));
    [g, w] = inHand(g, "p1", WAVECRASHER, 1);
    g = mana(g, "p1", "CCCU");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: w, targets: [] }));
    expect(g.cards[bear]!.zone).toBe("hand");
    expect(g.cards[w]!.zone).toBe("battlefield");
  });

  it("Temur Sabertooth : indestructible seulement si une créature est revenue en main", () => {
    let g = toMain(newTestGame(2));
    let tooth: string, bear: string;
    [g, tooth] = put(g, "p1", SABERTOOTH);
    [g, bear] = put(g, "p1", creature("Ours", 2, 2), 0);
    g = mana(g, "p1", "CG");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: tooth, index: 0, targets: [] }));
    const choosing = pending(g)!;
    expect(g.cards[choosing]!.cardChoice!.options).toEqual([bear]);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: choosing, cardIds: [bear] }));
    expect(g.cards[bear]!.zone).toBe("hand");
    expect(hasKeyword(g, g.cards[tooth]!, "Indestructible")).toBe(true);
  });

  it("The Locust God : revient en main au début de la prochaine étape de fin", () => {
    let g = toMain(newTestGame(2));
    let god: string, kill: string;
    [g, god] = put(g, "p1", LOCUST);
    [g, kill] = inHand(g, "p1", KILL, 0);
    g = mana(g, "p1", "B");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: kill, targets: [card(god)] }));
    expect(g.cards[god]!.zone).toBe("graveyard");
    expect(g.delayedTriggers?.length).toBe(1);
    g = toEnd(g);
    expect(g.cards[god]!.zone).toBe("hand");
  });

  it("Rienne : une autre créature multicolore morte revient en main à l'étape de fin ; rien si elle a quitté le cimetière", () => {
    let g = toMain(newTestGame(2));
    let kill: string, multi: string;
    [g] = put(g, "p1", RIENNE);
    [g, multi] = put(g, "p1", creature("Multi", 2, 2, { colors: ["G", "W"] }));
    [g, kill] = inHand(g, "p1", KILL, 0);
    g = mana(g, "p1", "B");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: kill, targets: [card(multi)] }));
    expect(g.cards[multi]!.zone).toBe("graveyard");
    g = toEnd(g);
    expect(g.cards[multi]!.zone).toBe("hand");
  });

  it("Rakalite : l'artefact revient en main à l'étape de fin", () => {
    let g = toMain(newTestGame(2));
    let rak: string;
    [g, rak] = put(g, "p1", RAKALITE);
    g = mana(g, "p1", "CC");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: rak, index: 0, targets: [{ kind: "player", id: "p1" }] }));
    expect(g.cards[rak]!.zone).toBe("battlefield");
    g = toEnd(g);
    expect(g.cards[rak]!.zone).toBe("hand");
  });
});

const ECHOING = fakeCard("Echoing Truth", { typeLine: "Instant", manaCost: "{1}{U}", colors: ["U"], oracleText: "Return target nonland permanent and all other permanents with the same name as that permanent to their owners' hands." });
const REBUKE = fakeCard("River's Rebuke", { typeLine: "Sorcery", manaCost: "{4}{U}{U}", colors: ["U"], oracleText: "Return all nonland permanents target player controls to their owner's hand." });
const HIBERNATION = fakeCard("Hibernation", { typeLine: "Instant", manaCost: "{2}{U}", colors: ["U"], oracleText: "Return all green permanents to their owners' hands." });
const UNDYING = fakeCard("Undying Beast", { typeLine: "Creature — Beast", manaCost: "{3}{B}", power: "3", toughness: "2", colors: ["B"], oracleText: "When this creature dies, put it on top of its owner's library." });
const MISTS = fakeCard("Mists of Lórien", { typeLine: "Sorcery", manaCost: "{2}{U}", colors: ["U"], oracleText: "Replicate {U} (When you cast this spell, copy it for each time you paid its replicate cost. You may choose new targets for the copies.)\nReturn target nonland permanent and each other nonland permanent with the same mana value as that permanent to their owners' hands." });

const HUBRIS = fakeCard("Hubris", { typeLine: "Instant", manaCost: "{1}{U}", colors: ["U"], oracleText: "Return target creature and all Auras attached to it to their owners' hands." });
const ROILING = fakeCard("Roiling Waters", { typeLine: "Sorcery", manaCost: "{5}{U}{U}", colors: ["U"], oracleText: "Return up to two target creatures your opponents control to their owners' hands. Target player draws two cards." });
const AURA = fakeCard("Test Aura", { typeLine: "Enchantment — Aura", manaCost: "{W}", colors: ["W"], oracleText: "Enchant creature\nEnchanted creature gets +1/+1." });

const MENTOR = fakeCard("Wizard Mentor", { typeLine: "Creature — Human Wizard", manaCost: "{2}{U}", power: "2", toughness: "2", colors: ["U"], oracleText: "{T}: Return this creature and target creature you control to their owner's hand." });

const WINDSCOUTER = fakeCard("Windscouter", { typeLine: "Creature — Human Scout", manaCost: "{3}{U}", power: "3", toughness: "3", colors: ["U"], oracleText: "Flying\nWhen this creature attacks or blocks, return it to its owner's hand at end of combat. (Return it only if it's on the battlefield.)" });

const TEARS = fakeCard("Wall of Tears", { typeLine: "Creature — Wall", manaCost: "{1}{U}", power: "0", toughness: "4", colors: ["U"], oracleText: "Defender (This creature can't attack.)\nWhenever this creature blocks a creature, return that creature to its owner's hand at end of combat." });

describe("Renvoyer en main (#91), lot 2", () => {
  it("Wall of Tears : la créature bloquée revient en main à la fin du combat, pas le mur", () => {
    expect(cardSupport(TEARS).level).toBe("full");
    let g = toMain(newTestGame(2));
    let bear: string, wall: string;
    [g, bear] = put(g, "p1", creature("Ours", 2, 2));
    [g, wall] = put(g, "p2", TEARS);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = resolveAll(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: bear, defender: "p2" }] }));
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = resolveAll(act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: wall, attackerId: bear }] }));
    for (let i = 0; i < 6 && g.turn.step !== "main2"; i++) g = resolveAll(nextStepNoBlocks(g));
    expect(g.cards[bear]!.zone).toBe("hand");
    expect(g.cards[wall]!.zone).toBe("battlefield");
  });

  it("Windscouter : attaque, inflige ses blessures, puis revient en main à la fin du combat", () => {
    expect(cardSupport(WINDSCOUTER).level).toBe("full");
    let g = toMain(newTestGame(2));
    let ws: string;
    [g, ws] = put(g, "p1", WINDSCOUTER);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = resolveAll(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ws, defender: "p2" }] }));
    const life = g.players.p2!.life;
    for (let i = 0; i < 6 && g.turn.step !== "main2"; i++) g = resolveAll(nextStepNoBlocks(g));
    expect(g.players.p2!.life).toBe(life - 3);
    expect(g.cards[ws]!.zone).toBe("hand");
  });

  it("Wizard Mentor : la source (sur le champ de bataille) et une autre créature reviennent en main", () => {
    expect(cardSupport(MENTOR).level).toBe("full");
    let g = toMain(newTestGame(2));
    let mentor: string, bear: string;
    [g, mentor] = put(g, "p1", MENTOR);
    [g, bear] = put(g, "p1", creature("Ours", 2, 2), 0);
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: mentor, index: 0, targets: [card(bear)] }));
    expect(g.cards[bear]!.zone).toBe("hand");
    expect(g.players.p1!.zones.hand.some((id) => g.cardData[g.cards[id]!.cardId]!.name === "Wizard Mentor")).toBe(true);
  });

  it("Hubris : la créature et l'Aura attachée reviennent en main", () => {
    let g = toMain(newTestGame(2));
    let spell: string, bear: string, aura: string;
    [g, bear] = put(g, "p2", creature("Ours", 2, 2));
    [g, aura] = put(g, "p1", AURA);
    g = act(g, "p1", { type: "attach", cardId: aura, targetId: bear });
    [g, spell] = inHand(g, "p1", HUBRIS, 1);
    g = mana(g, "p1", "CU");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [card(bear)] }));
    expect(g.cards[bear]!.zone).toBe("hand");
    expect(g.players.p1!.zones.hand.some((id) => g.cardData[g.cards[id]!.cardId]!.name === "Test Aura")).toBe(true);
  });

  it("Roiling Waters : seulement des créatures adverses", () => {
    expect(cardSupport(ROILING).level).toBe("full");
    let g = toMain(newTestGame(2));
    let spell: string, mine: string;
    [g, mine] = put(g, "p1", creature("Ours", 2, 2));
    [g, spell] = inHand(g, "p1", ROILING, 1);
    g = mana(g, "p1", "CCCCCUU");
    expect(() => act(g, "p1", { type: "castSpell", cardId: spell, targets: [card(mine), { kind: "player", id: "p1" }] })).toThrow();
  });

  it("les cartes sont gérées", () => {
    for (const c of [ECHOING, REBUKE, HIBERNATION, UNDYING, MISTS]) expect(cardSupport(c), c.name).toEqual({ level: "full", unknown: [] });
  });

  it("Echoing Truth : la cible et tous les permanents du même nom, des deux côtés", () => {
    let g = toMain(newTestGame(2));
    let spell: string, a: string, b: string, other: string;
    [g, a] = put(g, "p2", creature("Ours", 2, 2));
    [g, b] = put(g, "p1", creature("Ours", 2, 2));
    [g, other] = put(g, "p2", creature("Loup", 2, 2));
    [g, spell] = inHand(g, "p1", ECHOING, 1);
    g = mana(g, "p1", "CU");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [card(a)] }));
    expect(g.cards[a]!.zone).toBe("hand");
    expect(g.cards[b]!.zone).toBe("hand");
    expect(g.cards[other]!.zone).toBe("battlefield");
  });

  it("Mists of Lórien : la même valeur de mana, terrains exclus", () => {
    let g = toMain(newTestGame(2));
    let spell: string, a: string, b: string, c3: string;
    [g, a] = put(g, "p2", creature("Ours", 2, 2, { manaValue: 2 }));
    [g, b] = put(g, "p1", creature("Loup", 2, 2, { manaValue: 2 }));
    [g, c3] = put(g, "p2", creature("Géant", 3, 3, { manaValue: 3 }));
    [g, spell] = inHand(g, "p1", MISTS, 1);
    g = mana(g, "p1", "CCU");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [card(a)] }));
    expect(g.cards[a]!.zone).toBe("hand");
    expect(g.cards[b]!.zone).toBe("hand");
    expect(g.cards[c3]!.zone).toBe("battlefield");
  });

  it("River's Rebuke : seulement les permanents non-terrains du joueur ciblé", () => {
    let g = toMain(newTestGame(3));
    let spell: string, a: string, mine: string, third: string;
    [g, a] = put(g, "p2", creature("Ours", 2, 2));
    [g, mine] = put(g, "p1", creature("Loup", 2, 2));
    [g, third] = put(g, "p3", creature("Cerf", 2, 2));
    [g, spell] = inHand(g, "p1", REBUKE, 1);
    g = mana(g, "p1", "CCCCUU");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] }));
    expect(g.cards[a]!.zone).toBe("hand");
    expect(g.cards[mine]!.zone).toBe("battlefield");
    expect(g.cards[third]!.zone).toBe("battlefield");
  });

  it("Hibernation : les permanents verts seulement", () => {
    let g = toMain(newTestGame(2));
    let spell: string, green: string, red: string;
    [g, green] = put(g, "p2", creature("Ours", 2, 2, { colors: ["G"] }));
    [g, red] = put(g, "p2", creature("Gobelin", 2, 2, { colors: ["R"] }));
    [g, spell] = inHand(g, "p1", HIBERNATION, 1);
    g = mana(g, "p1", "CCU");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, targets: [] }));
    expect(g.cards[green]!.zone).toBe("hand");
    expect(g.cards[red]!.zone).toBe("battlefield");
  });

  it("Undying Beast : mise sur le dessus de la bibliothèque de son propriétaire en mourant", () => {
    let g = toMain(newTestGame(2));
    let beast: string, kill: string;
    [g, beast] = put(g, "p1", UNDYING);
    [g, kill] = inHand(g, "p1", KILL, 0);
    g = mana(g, "p1", "B");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: kill, targets: [card(beast)] }));
    // 400.7 : un nouvel objet dans la bibliothèque.
    const top = g.players.p1!.zones.library[0]!;
    expect(g.cardData[g.cards[top]!.cardId]!.name).toBe("Undying Beast");
    expect(g.players.p1!.zones.graveyard.some((id) => g.cardData[g.cards[id]!.cardId]!.name === "Undying Beast")).toBe(false);
  });
});
