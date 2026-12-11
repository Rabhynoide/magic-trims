import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { colorsOf, protectedFromObject } from "../src/combat.js";
import { fakeCard, endTurn, newTestGame } from "./helpers.js";
import { act, inHand, inLibrary, mana, pending, put, resolveAll, toMain } from "./argentum-helpers.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import type { CardData, GameState } from "../src/types.js";

// Phrases seules non lues les plus fréquentes du bulk (lot 1 de la nuit du 11/12) : texte Oracle exact de Scryfall.

const HEAL = fakeCard("Heal", { typeLine: "Instant", manaCost: "{W}", colors: ["W"], oracleText: "Prevent the next 1 damage that would be dealt to any target this turn.\nDraw a card at the beginning of the next turn's upkeep." });
const WATERKNOT = fakeCard("Waterknot", { typeLine: "Enchantment — Aura", manaCost: "{1}{U}{U}", colors: ["U"], oracleText: "Enchant creature\nWhen this Aura enters, tap enchanted creature.\nEnchanted creature doesn't untap during its controller's untap step." });
const HEMORRHAGE = fakeCard("Reality Hemorrhage", { typeLine: "Instant", manaCost: "{1}{R}", colors: [], oracleText: "Devoid (This card has no color.)\nReality Hemorrhage deals 2 damage to any target." });
const NEEDLEBUG = fakeCard("Needlebug", { typeLine: "Artifact Creature — Insect", manaCost: "{4}", power: "2", toughness: "2", colors: [], oracleText: "Flash\nProtection from artifacts" });
const CAMPGROUND = fakeCard("Abandoned Campground", { typeLine: "Land", oracleText: "This land enters tapped unless a player has 13 or less life.\n{T}: Add {W} or {U}." });
const REEF_ROADS = fakeCard("Reef Roads", { typeLine: "Land", oracleText: "This land enters tapped unless you control a Mount or Vehicle.\n{T}: Add {U}.\n{1}{U}, {T}, Sacrifice this land: Create a 1/1 colorless Pilot creature token with \"This token saddles Mounts and crews Vehicles as though its power were 2 greater.\" Activate only as a sorcery." });
const EATER = fakeCard("Adventurous Eater // Have a Bite", {
  typeLine: "Creature — Human Warlock // Sorcery",
  manaCost: "{2}{B} // {B}",
  colors: ["B"],
  oracleText: "This creature enters prepared. (While it's prepared, you may cast a copy of its spell. Doing so unprepares it.)\n//\nPut a +1/+1 counter on target creature. You gain 1 life.",
  faces: [
    { name: "Adventurous Eater", typeLine: "Creature — Human Warlock", manaCost: "{2}{B}", power: "3", toughness: "2", oracleText: "This creature enters prepared. (While it's prepared, you may cast a copy of its spell. Doing so unprepares it.)" },
    { name: "Have a Bite", typeLine: "Sorcery", manaCost: "{B}", oracleText: "Put a +1/+1 counter on target creature. You gain 1 life." },
  ] as NonNullable<CardData["faces"]>,
});
const BEAR = fakeCard("Grizzly Bears", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", colors: ["G"], oracleText: "" });
const MOUNT = fakeCard("Test Mount", { typeLine: "Creature — Horse Mount", power: "2", toughness: "2", manaCost: "{1}{W}", colors: ["W"], oracleText: "" });

describe("Phrases seules (lot 1)", () => {
  it("les cartes sont gérées", () => {
    for (const c of [HEAL, WATERKNOT, HEMORRHAGE, NEEDLEBUG, CAMPGROUND, REEF_ROADS, EATER]) expect(cardSupport(c), c.name).toEqual({ level: "full", unknown: [] });
  });

  it("Heal : la pioche se fait à l'entretien du tour suivant", () => {
    let g = toMain(newTestGame(2));
    let heal: string;
    [g, heal] = inHand(g, "p1", HEAL);
    g = mana(g, "p1", "W");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: heal, targets: [{ kind: "player", id: "p2" }] }));
    const hand = g.players.p1!.zones.hand.length;
    expect(g.delayedTriggers?.length).toBe(1);
    g = resolveAll(endTurn(g, "p1"));
    expect(g.turn.activePlayerId).toBe("p2");
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
  });

  it("Waterknot : la créature enchantée s'engage à l'arrivée de l'Aura", () => {
    let g = toMain(newTestGame(2));
    let bear: string, knot: string;
    [g, bear] = put(g, "p2", BEAR);
    [g, knot] = inHand(g, "p1", WATERKNOT);
    g = mana(g, "p1", "UUU");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: knot, targets: [{ kind: "card", id: bear }] }));
    expect(g.cards[knot]!.attachedTo).toBe(bear);
    expect(g.cards[bear]!.tapped).toBe(true);
  });

  it("Devoid : le sort est incolore sur la pile", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", { ...HEMORRHAGE, colors: ["R"] });
    g = mana(g, "p1", "RR");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] });
    expect(colorsOf(g, g.cards[spell]!)).toEqual([]);
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(38);
  });

  it("Protection contre les artefacts : une source artefact ne la touche pas, une autre si", () => {
    let g = toMain(newTestGame(2));
    let bug: string, art: string, bear: string;
    [g, bug] = put(g, "p1", NEEDLEBUG);
    [g, art] = put(g, "p2", fakeCard("Ornithopter", { typeLine: "Artifact Creature — Thopter", power: "0", toughness: "2", colors: [], oracleText: "Flying" }));
    [g, bear] = put(g, "p2", BEAR, 1);
    expect(protectedFromObject(g, g.cards[bug]!, g.cards[art]!)).toBe(true);
    expect(protectedFromObject(g, g.cards[bug]!, g.cards[bear]!)).toBe(false);
  });

  it("Abandoned Campground : engagé tant qu'aucun joueur n'a 13 PV ou moins", () => {
    let g = toMain(newTestGame(2));
    let land: string;
    [g, land] = inHand(g, "p1", CAMPGROUND);
    let a = act(g, "p1", { type: "playLand", cardId: land });
    expect(a.cards[land]!.tapped).toBe(true);
    g = structuredClone(g);
    g.players.p2!.life = 13;
    a = act(g, "p1", { type: "playLand", cardId: land });
    expect(a.cards[land]!.tapped).toBe(false);
  });

  it("Reef Roads : dégagé si l'on contrôle une Monture", () => {
    let g = toMain(newTestGame(2));
    let land: string;
    [g, land] = inHand(g, "p1", REEF_ROADS);
    expect(act(g, "p1", { type: "playLand", cardId: land }).cards[land]!.tapped).toBe(true);
    [g] = put(g, "p1", MOUNT, 1);
    const land2 = g.players.p1!.zones.hand.find((id) => g.cardData[g.cards[id]!.cardId]?.name === "Reef Roads")!;
    expect(act(g, "p1", { type: "playLand", cardId: land2 }).cards[land2]!.tapped).toBe(false);
  });

  it("Adventurous Eater arrive préparé : la copie de Have a Bite se lance depuis l'exil", () => {
    let g = toMain(newTestGame(2));
    let eater: string;
    [g, eater] = inHand(g, "p1", EATER);
    g = mana(g, "p1", "BBB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: eater }));
    expect(g.cards[eater]!.zone).toBe("battlefield");
    const copy = g.cards[eater]!.prepared!;
    expect(g.cards[copy]!.zone).toBe("exile");
    g = mana(g, "p1", "B");
    const life = g.players.p1!.life;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: copy, face: 1, targets: [{ kind: "card", id: eater }] }) as GameState);
    expect(g.cards[eater]!.prepared).toBeUndefined();
    expect(g.cards[eater]!.counters["+1/+1"]).toBe(1);
    expect(g.players.p1!.life).toBe(life + 1);
  });
});

const ADMIN = fakeCard("Cruel Administrator", { typeLine: "Creature — Human Soldier", manaCost: "{3}{B}{R}", power: "5", toughness: "4", colors: ["B", "R"], oracleText: "Raid — This creature enters with a +1/+1 counter on it if you attacked this turn.\nWhenever this creature attacks, create a 2/2 red Soldier creature token with firebending 1. (Whenever it attacks, add {R}. This mana lasts until end of combat.)" });
const THRESHER = fakeCard("Sawtooth Thresher", { typeLine: "Artifact Creature — Construct", manaCost: "{6}", power: "1", toughness: "1", colors: [], oracleText: "Sunburst (This creature enters with a +1/+1 counter on it for each color of mana spent to cast it.)\nRemove two +1/+1 counters from this creature: It gets +4/+4 until end of turn." });
const BRIGADE = fakeCard("Nightblade Brigade", { typeLine: "Creature — Goblin Soldier", manaCost: "{2}{B}", power: "1", toughness: "3", colors: ["B"], oracleText: "Deathtouch\nMobilize 1 (Whenever this creature attacks, create a tapped and attacking 1/1 red Warrior creature token. Sacrifice it at the beginning of the next end step.)\nWhen this creature enters, surveil 1. (Look at the top card of your library. You may put it into your graveyard.)" });
const RUFFIANS = fakeCard("Grenzo's Ruffians", { typeLine: "Creature — Goblin", manaCost: "{2}{R}{R}", power: "2", toughness: "2", colors: ["R"], oracleText: "Melee (Whenever this creature attacks, it gets +1/+1 until end of turn for each opponent you attacked this combat.)\nWhenever this creature deals combat damage to an opponent, it deals that much damage to each other opponent." });
const BARDICHE = fakeCard("Mirran Bardiche", { typeLine: "Artifact — Equipment", manaCost: "{4}{W}", colors: ["W"], oracleText: "For Mirrodin! (When this Equipment enters, create a 2/2 red Rebel creature token, then attach this to it.)\nEquipped creature gets +2/+1 and has vigilance.\nEquip {3}{W} ({3}{W}: Attach to target creature you control. Equip only as a sorcery.)" });
const CAPTAIN = fakeCard("Ramosian Captain", { typeLine: "Creature — Human Rebel", manaCost: "{1}{W}{W}", power: "2", toughness: "2", colors: ["W"], oracleText: "First strike\n{5}, {T}: Search your library for a Rebel permanent card with mana value 4 or less, put it onto the battlefield, then shuffle." });

function attack(g: GameState, ids: string[], defender = "p2"): GameState {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender })) });
  if (g.triggerOrder?.length) g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
  return resolveAll(g);
}

describe("Phrases seules (lot 2)", () => {
  it("les cartes sont gérées", () => {
    for (const c of [ADMIN, THRESHER, BRIGADE, RUFFIANS, BARDICHE, CAPTAIN]) expect(cardSupport(c), c.name).toEqual({ level: "full", unknown: [] });
  });

  it("Sunburst : un marqueur +1/+1 par couleur de mana dépensée", () => {
    let g = toMain(newTestGame(2));
    let t: string;
    [g, t] = inHand(g, "p1", THRESHER);
    g = mana(g, "p1", "WUBCCC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: t }));
    expect(g.cards[t]!.zone).toBe("battlefield");
    expect(g.cards[t]!.counters["+1/+1"]).toBe(3);
  });

  it("Raid : le marqueur seulement si l'on a attaqué ce tour", () => {
    let g = toMain(newTestGame(2));
    let a: string;
    [g, a] = inHand(g, "p1", ADMIN);
    g = mana(g, "p1", "BRCCC");
    const before = resolveAll(act(g, "p1", { type: "castSpell", cardId: a }));
    expect(before.cards[a]!.counters["+1/+1"] ?? 0).toBe(0);
    const raided = structuredClone(g);
    raided.players.p1!.attackedTurn = raided.turn.number;
    expect(resolveAll(act(raided, "p1", { type: "castSpell", cardId: a })).cards[a]!.counters["+1/+1"]).toBe(1);
  });

  it("Mobilize 1 : un Guerrier engagé et attaquant", () => {
    let g = toMain(newTestGame(2));
    let b: string;
    [g, b] = put(g, "p1", { ...BRIGADE, oracleText: BRIGADE.oracleText.split("\n")[1]! });
    const before = g.players.p1!.zones.battlefield.length;
    g = attack(g, [b]);
    expect(g.players.p1!.zones.battlefield.length).toBe(before + 1);
    const token = g.players.p1!.zones.battlefield.find((id) => g.cards[id]!.isToken)!;
    expect(g.cards[token]!.tapped).toBe(true);
    expect(g.combat?.attackers[token]).toBe("p2");
  });

  it("Melee : +1/+1 par adversaire attaqué pendant ce combat", () => {
    let g = toMain(newTestGame(3));
    let r: string, o: string;
    [g, r] = put(g, "p1", RUFFIANS);
    [g, o] = put(g, "p1", BEAR, 1);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: r, defender: "p2" }, { cardId: o, defender: "p3" }] });
    g = resolveAll(g);
    expect(creatureStats(g, g.cards[r]!).power).toBe(4);
  });

  it("For Mirrodin! : un Rebelle 2/2 équipé", () => {
    let g = toMain(newTestGame(2));
    let e: string;
    [g, e] = inHand(g, "p1", BARDICHE);
    g = mana(g, "p1", "WCCCC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: e }));
    const rebel = g.cards[e]!.attachedTo!;
    expect(g.cardData[g.cards[rebel]!.cardId]!.typeLine).toMatch(/Rebel/);
    expect(creatureStats(g, g.cards[rebel]!).power).toBe(4);
  });

  it("Ramosian Captain : seulement un permanent Rebelle de valeur de mana 4 ou moins", () => {
    let g = toMain(newTestGame(2));
    let c: string, rebel: string, big: string, other: string;
    [g, c] = put(g, "p1", CAPTAIN);
    [g, rebel] = inLibrary(g, "p1", fakeCard("Lin Sivvi", { typeLine: "Legendary Creature — Human Rebel", manaCost: "{1}{W}{W}", manaValue: 3, power: "2", toughness: "3", oracleText: "" }), 0);
    [g, big] = inLibrary(g, "p1", fakeCard("Big Rebel", { typeLine: "Creature — Human Rebel", manaCost: "{4}{W}", manaValue: 5, power: "5", toughness: "5", oracleText: "" }), 1);
    [g, other] = inLibrary(g, "p1", BEAR, 2);
    g = mana(g, "p1", "CCCCC");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: c, index: 0 }));
    const id = pending(g)!;
    const options = g.cards[id]!.cardChoice!.options;
    expect(options).toContain(rebel);
    expect(options).not.toContain(big);
    expect(options).not.toContain(other);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: id, cardIds: [rebel] }));
    expect(g.cards[rebel]!.zone).toBe("battlefield");
  });

  it("Backup 1 : la créature ciblée reçoit le marqueur et, si c'en est une autre, les capacités qui suivent jusqu'à la fin du tour", () => {
    const VALKYRIE = fakeCard("Boon-Bringer Valkyrie", { typeLine: "Creature — Angel Warrior", manaCost: "{3}{W}{W}", power: "4", toughness: "4", colors: ["W"], oracleText: "Backup 1 (When this creature enters, put a +1/+1 counter on target creature. If that's another creature, it gains the following abilities until end of turn.)\nFlying, first strike, lifelink" });
    expect(cardSupport(VALKYRIE)).toEqual({ level: "full", unknown: [] });
    let g = toMain(newTestGame(2));
    let v: string, bear: string;
    [g, bear] = put(g, "p1", BEAR);
    [g, v] = inHand(g, "p1", VALKYRIE);
    g = mana(g, "p1", "WWCCC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: v }));
    const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets)!;
    g = resolveAll(act(g, "p1", { type: "chooseTargets", cardId: trigger.instanceId, targets: [{ kind: "card", id: bear }] }));
    expect(g.cards[bear]!.counters["+1/+1"]).toBe(1);
    for (const k of ["Flying", "First strike", "Lifelink"]) expect(hasKeyword(g, g.cards[bear]!, k as never), k).toBe(true);
    g = resolveAll(endTurn(g, "p1"));
    expect(hasKeyword(g, g.cards[bear]!, "Flying" as never)).toBe(false);
  });
});

describe("Phrases seules (lot 3)", () => {
  const GUARDMOUSE = fakeCard("Veteran Guardmouse", { typeLine: "Creature — Mouse Soldier", manaCost: "{3}{R/W}", power: "3", toughness: "4", colors: ["R", "W"], oracleText: "Valiant — Whenever this creature becomes the target of a spell or ability you control for the first time each turn, it gets +1/+0 and gains first strike until end of turn. Scry 1. (Look at the top card of your library. You may put that card on the bottom.)" });
  const GUIDE = fakeCard("Ruination Guide", { typeLine: "Creature — Eldrazi Drone", manaCost: "{2}{U}", power: "3", toughness: "2", colors: [], oracleText: "Devoid (This card has no color.)\nIngest (Whenever this creature deals combat damage to a player, that player exiles the top card of their library.)\nOther colorless creatures you control get +1/+0." });
  const LEYLINE = fakeCard("Leyline of Sanctity", { typeLine: "Enchantment", manaCost: "{2}{W}{W}", colors: ["W"], oracleText: "If this card is in your opening hand, you may begin the game with it on the battlefield.\nYou have hexproof. (You can't be the target of spells or abilities your opponents control.)" });
  const GIANT_GROWTH = fakeCard("Giant Growth", { typeLine: "Instant", manaCost: "{G}", colors: ["G"], oracleText: "Target creature gets +3/+3 until end of turn." });

  it("les cartes sont gérées", () => {
    for (const c of [GUARDMOUSE, GUIDE, LEYLINE]) expect(cardSupport(c), c.name).toEqual({ level: "full", unknown: [] });
  });

  it("Valiant : seulement la première fois du tour qu'un de ses sorts la cible", () => {
    let g = toMain(newTestGame(2));
    let m: string, a: string, b: string;
    [g, m] = put(g, "p1", GUARDMOUSE);
    [g, a] = inHand(g, "p1", GIANT_GROWTH, 0);
    [g, b] = inHand(g, "p1", GIANT_GROWTH, 1);
    g = mana(g, "p1", "GG");
    g = act(g, "p1", { type: "castSpell", cardId: a, targets: [{ kind: "card", id: m }] });
    expect(g.stack.length).toBe(2);
    g = act(g, "p1", { type: "castSpell", cardId: b, targets: [{ kind: "card", id: m }] });
    expect(g.stack.length).toBe(3);
  });

  it("Ingest : le joueur blessé exile la carte du dessus de sa bibliothèque", () => {
    let g = toMain(newTestGame(2));
    let guide: string;
    [g, guide] = put(g, "p1", GUIDE);
    const top = g.players.p2!.zones.library[0]!;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: guide, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "combatDamage" }));
    expect(g.cards[top]!.zone).toBe("exile");
  });

  it("Leyline of Sanctity : proposée une fois toutes les mains gardées", () => {
    let g = newTestGame(2);
    g = structuredClone(g);
    for (const p of Object.values(g.players)) p.handKept = false;
    let ley: string;
    [g, ley] = inHand(g, "p2", LEYLINE);
    g = act(g, "p1", { type: "keepHand" });
    g = act(g, "p2", { type: "keepHand" });
    expect(g.replacementChoice?.playerId).toBe("p2");
    g = act(g, "p2", { type: "chooseReplacement", optionId: "yes" });
    expect(g.cards[ley]!.zone).toBe("battlefield");
    expect(g.openingHandActionsDone).toBe(true);
  });
});

describe("Phrases seules (lot 4)", () => {
  const AERONAUTS = fakeCard("Airdrop Aeronauts", { typeLine: "Creature — Dwarf Scout", manaCost: "{3}{W}{W}", power: "4", toughness: "3", colors: ["W"], oracleText: "Flying\nRevolt — When this creature enters, if a permanent left the battlefield under your control this turn, you gain 5 life." });
  const WARDENS = fakeCard("Dawnhart Wardens", { typeLine: "Creature — Human Warlock", manaCost: "{1}{G}{W}", power: "3", toughness: "3", colors: ["G", "W"], oracleText: "Vigilance\nCoven — At the beginning of combat on your turn, if you control three or more creatures with different powers, creatures you control get +1/+0 until end of turn." });
  const IMPULSE = fakeCard("Reckless Impulse", { typeLine: "Sorcery", manaCost: "{1}{R}", colors: ["R"], oracleText: "Exile the top two cards of your library. Until the end of your next turn, you may play those cards." });

  it("les cartes sont gérées", () => {
    for (const c of [AERONAUTS, WARDENS, IMPULSE]) expect(cardSupport(c), c.name).toEqual({ level: "full", unknown: [] });
  });

  it("Révolte : 5 PV seulement si un permanent a quitté le champ de bataille sous son contrôle ce tour", () => {
    let g = toMain(newTestGame(2));
    let a: string;
    [g, a] = inHand(g, "p1", AERONAUTS);
    g = mana(g, "p1", "WWCCC");
    const life = g.players.p1!.life;
    expect(resolveAll(act(g, "p1", { type: "castSpell", cardId: a })).players.p1!.life).toBe(life);
    const revolt = structuredClone(g);
    revolt.players.p1!.leftBattlefieldTurn = revolt.turn.number;
    expect(resolveAll(act(revolt, "p1", { type: "castSpell", cardId: a })).players.p1!.life).toBe(life + 5);
  });

  it("Coven : +1/+0 au début du combat avec trois forces différentes", () => {
    let g = toMain(newTestGame(2));
    let w: string, bear: string;
    [g, w] = put(g, "p1", WARDENS);
    [g, bear] = put(g, "p1", BEAR, 1);
    const alone = resolveAll(act(g, "p1", { type: "nextStep", to: "beginCombat" }));
    expect(creatureStats(alone, alone.cards[w]!).power).toBe(3);
    [g] = put(g, "p1", fakeCard("Ornithopter", { typeLine: "Artifact Creature — Thopter", power: "0", toughness: "2", colors: [], oracleText: "Flying" }), 2);
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "beginCombat" }));
    expect(creatureStats(g, g.cards[w]!).power).toBe(4);
    expect(creatureStats(g, g.cards[bear]!).power).toBe(3);
  });

  it("Reckless Impulse : les cartes restent jouables jusqu'à la fin du prochain tour du lanceur", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g, spell] = inHand(g, "p1", IMPULSE);
    const top = g.players.p1!.zones.library.slice(0, 2);
    g = mana(g, "p1", "RR");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    for (const id of top) expect(g.cards[id]!.castPermission?.untilNextTurnEnd).toBe(true);
    g = resolveAll(endTurn(g, "p1"));
    for (const id of top) expect(g.cards[id]!.castPermission).toBeTruthy();
    g = resolveAll(endTurn(g, "p2"));
    expect(g.turn.activePlayerId).toBe("p1");
    for (const id of top) expect(g.cards[id]!.castPermission).toBeTruthy();
    g = resolveAll(endTurn(g, "p1"));
    for (const id of top) expect(g.cards[id]!.castPermission).toBeUndefined();
  });
});

