import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword, unblockableBy } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { dealDamage } from "../src/reducer.js";
import { applyAction } from "./preparation.js";
import { entersTappedByOthers } from "../src/statics.js";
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

describe("Captain America : niveau de support", () => {
  it("les cartes du deck lues par cette PR sont entièrement gérées", () => {
    const full = [
      "Captain America, Team Leader", "Akki Battle Squad", "Araña, Heart of the Spider", "Biorganic Carapace", "Damning Verdict", "Daredevil, Man Without Fear",
      "Night Nurse, Healer of Heroes", "Wave Goodbye", "Spider-Woman, Stunning Savior", "Ant-Man, Elusive Avenger", "Black Widow, Agile Avenger", "Captain Mar-Vell, Space-Born",
      "Falcon and Redwing", "Firebird, Blazing Ranger", "Hercules, Olympian Hero", "Iron Man, Armored Avenger", "Jocasta, Automaton Avenger", "Quicksilver, Speedster",
      "Rescue, Pepper Potts", "Shang-Chi and the Ten Rings", "She-Hulk, Wallbreaker", "The Wasp, Winsome Avenger", "Thor, Asgard's Avenger", "War Machine, Avenging Arsenal",
      "Winter Soldier, Reborn Avenger", "Raise the Palisade",
    ];
    for (const name of full) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("« modified » se lit dans les filtres de permanents, les déclencheurs et les statiques", () => {
    const [attack] = parsePermanentAbilities("Whenever one or more modified creatures you control attack, untap all modified creatures you control.", "Zed").triggers;
    expect(attack!.condition).toMatchObject({ on: "attack", whose: "you", modified: true });
    expect(attack!.effects.effects[0]).toMatchObject({ type: "untapAll", filter: { modified: true, controller: "you" } });
    const [dmg] = parsePermanentAbilities("Whenever a modified creature you control deals combat damage to a player, draw a card.", "Zed").triggers;
    expect(dmg!.condition).toMatchObject({ on: "combatDamage", modified: true, creature: "you" });
  });
});

describe("Captain America : compteurs et créatures modifiées", () => {
  it("Wave Goodbye renvoie en main les créatures sans marqueur +1/+1, et seulement elles", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, c: string, wave: string;
    [g, a] = put(g, "p1", real("Hercules, Olympian Hero"));
    [g, b] = put(g, "p1", real("Black Widow, Agile Avenger"));
    [g, c] = put(g, "p2", real("Danny Pink"));
    g = structuredClone(g);
    g.cards[a]!.counters["+1/+1"] = 1;
    [g, wave] = inHand(g, "p1", real("Wave Goodbye"));
    g = mana(g, "p1", "WWWW");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: wave }));
    expect(zoneOf(g, a)).toBe("battlefield");
    expect(zoneOf(g, b)).toBe("hand");
    expect(zoneOf(g, c)).toBe("hand");
  });

  it("Damning Verdict détruit les créatures sans aucun marqueur", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, verdict: string;
    [g, a] = put(g, "p1", real("Hercules, Olympian Hero"));
    [g, b] = put(g, "p2", real("Black Widow, Agile Avenger"));
    g = structuredClone(g);
    g.cards[a]!.counters["charge"] = 1;
    [g, verdict] = inHand(g, "p1", real("Damning Verdict"));
    g = mana(g, "p1", "BBBB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: verdict }));
    expect(zoneOf(g, a)).toBe("battlefield");
    expect(zoneOf(g, b)).toBe("graveyard");
  });

  it("Raise the Palisade renvoie en main les créatures qui ne sont pas du type choisi", () => {
    let g = toMain(newTestGame(2));
    let hero: string, other: string, palisade: string;
    [g, hero] = put(g, "p1", real("Black Widow, Agile Avenger"));
    [g, other] = put(g, "p2", fakeCard("Gobelin", { typeLine: "Creature — Goblin", power: "1", toughness: "1" }));
    [g, palisade] = inHand(g, "p1", real("Raise the Palisade"));
    g = mana(g, "p1", "UUUU");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: palisade, chosenType: "Spy" }));
    expect(zoneOf(g, hero)).toBe("battlefield");
    expect(zoneOf(g, other)).toBe("hand");
  });

  it("Shang-Chi : un marqueur par carte piochée, et le dixième fait piocher cinq cartes et gagner 5 PV", () => {
    let g = toMain(newTestGame(2));
    let shang: string;
    [g, shang] = put(g, "p1", real("Shang-Chi and the Ten Rings"));
    g = structuredClone(g);
    g.cards[shang]!.counters["+1/+1"] = 8;
    const life = g.players["p1"]!.life;
    const hand = g.players["p1"]!.zones.hand.length;
    // Piocher une carte : 9 marqueurs ; une deuxième : le dixième.
    g = act(g, "p1", { type: "draw", count: 1 });
    g = resolveAll(g);
    expect(g.cards[shang]!.counters["+1/+1"]).toBe(9);
    expect(g.players["p1"]!.life).toBe(life);
    g = act(g, "p1", { type: "draw", count: 1 });
    g = resolveAll(g);
    // Dix marqueurs, puis les cinq cartes piochées en donnent cinq de plus (le « dixième » ne se déclenche qu'une fois).
    expect(g.cards[shang]!.counters["+1/+1"]).toBe(15);
    expect(g.players["p1"]!.life).toBe(life + 5);
    expect(g.players["p1"]!.zones.hand.length).toBe(hand + 2 + 5);
  });

  it("Captain America : un autre Héros qui arrive gagne vigilance et célérité et un marqueur ; Captain America aussi", () => {
    let g = toMain(newTestGame(2));
    let cap: string, hero: string;
    [g, cap] = put(g, "p1", real("Captain America, Team Leader"));
    [g, hero] = put(g, "p1", real("Black Widow, Agile Avenger"));
    g = resolveAll(g);
    expect(g.cards[hero]!.counters["+1/+1"]).toBe(1);
    expect(g.cards[cap]!.counters["+1/+1"]).toBe(1);
    expect(hasKeyword(g, g.cards[hero]!, "Vigilance")).toBe(true);
    expect(hasKeyword(g, g.cards[hero]!, "Haste")).toBe(true);
    // Un adversaire ne compte pas, ni une créature qui n'est pas un Héros.
    let spy: string;
    [g, spy] = put(g, "p1", fakeCard("Espion", { typeLine: "Creature — Human Spy", power: "1", toughness: "1" }));
    g = resolveAll(g);
    expect(g.cards[spy]!.counters["+1/+1"]).toBeUndefined();
    expect(g.cards[cap]!.counters["+1/+1"]).toBe(1);
  });
});

describe("Captain America : statiques et combat", () => {
  it("Spider-Woman : les artefacts et créatures des adversaires arrivent engagés, pas les siens", () => {
    let g = toMain(newTestGame(2));
    let theirs: string, mine: string;
    [g] = put(g, "p1", real("Spider-Woman, Stunning Savior"));
    [g, theirs] = put(g, "p2", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }));
    [g, mine] = put(g, "p1", fakeCard("Loup", { typeLine: "Creature — Wolf", power: "2", toughness: "2" }));
    expect(entersTappedByOthers(g, g.cards[theirs]!)).toBe(true);
    expect(entersTappedByOthers(g, g.cards[mine]!)).toBe(false);
    // Une Terre ne correspond ni à « artefacts », ni à « créatures ».
    let land: string;
    [g, land] = put(g, "p2", fakeCard("Forêt", { typeLine: "Basic Land — Forest" }));
    expect(entersTappedByOthers(g, g.cards[land]!)).toBe(false);
  });

  it("Ant-Man ne peut pas être bloqué par une créature de force supérieure à la sienne", () => {
    let g = toMain(newTestGame(2));
    let ant: string, big: string, small: string;
    [g, ant] = put(g, "p1", real("Ant-Man, Elusive Avenger", { power: "2", toughness: "2" }));
    [g, big] = put(g, "p2", fakeCard("Géant", { typeLine: "Creature — Giant", power: "3", toughness: "3" }));
    [g, small] = put(g, "p2", fakeCard("Souris", { typeLine: "Creature — Mouse", power: "2", toughness: "1" }));
    expect(unblockableBy(g, g.cards[ant]!, g.cards[big]!)).toBe(true);
    expect(unblockableBy(g, g.cards[ant]!, g.cards[small]!)).toBe(false);
  });

  it("Thor : +1 blessure pour une autre source que l'on contrôle, vers un adversaire ou son permanent, pas vers soi", () => {
    let g = toMain(newTestGame(2));
    let thor: string, bear: string, mine: string;
    [g, thor] = put(g, "p1", real("Thor, Asgard's Avenger", { power: "2", toughness: "2" }));
    [g, bear] = put(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }));
    [g, mine] = put(g, "p2", fakeCard("Cible", { typeLine: "Creature — Wolf", power: "2", toughness: "9" }));
    g = structuredClone(g);
    const from = { controllerId: "p1", spell: false, combat: false, creature: g.cards[bear]!, sourceId: bear };
    const life = g.players["p2"]!.life;
    expect(dealDamage(g, "Ours", { kind: "player", id: "p2" }, 2, from)).toBe(3);
    expect(g.players["p2"]!.life).toBe(life - 3);
    expect(dealDamage(g, "Ours", { kind: "card", id: mine }, 2, from)).toBe(3);
    // Thor lui-même n'est pas « une autre source ».
    expect(dealDamage(g, "Thor", { kind: "player", id: "p2" }, 2, { ...from, creature: g.cards[thor]!, sourceId: thor })).toBe(2);
    // Vers un permanent que l'on contrôle : pas de bonus.
    expect(dealDamage(g, "Ours", { kind: "card", id: thor }, 1, from)).toBe(1);
  });

  it("Quicksilver : lancer comme avec l'éclair tant qu'il est engagé", () => {
    const abilities = parsePermanentAbilities(real("Quicksilver, Speedster").oracleText!, "Quicksilver, Speedster", "Legendary Creature — Mutant Hero");
    expect(abilities.statics).toContainEqual({ kind: "flashFor", types: [], whileTapped: true });
  });

  it("Firebird : les autres attaquants gagnent +X/+0, X étant la force de Firebird", () => {
    const [t] = parsePermanentAbilities(real("Firebird, Blazing Ranger").oracleText!, "Firebird, Blazing Ranger", "Legendary Creature — Human Ranger Hero").triggers;
    expect(t!.effects.effects[0]).toMatchObject({ type: "grantAll", power: "X", toughness: 0, others: true, xFrom: { q: { stat: "power", of: "self" } } });
  });

  it("Hercules : les blessures subies la première fois du tour donnent autant de marqueurs", () => {
    let g = toMain(newTestGame(2));
    let herc: string;
    [g, herc] = put(g, "p1", real("Hercules, Olympian Hero", { power: "2", toughness: "9" }));
    g = structuredClone(g);
    const from = { controllerId: "p2", spell: true, combat: false, sourceId: undefined };
    dealDamage(g, "Éclair", { kind: "card", id: herc }, 3, from);
    g = resolveAll(act(g, "p1", { type: "adjustMana", mana: "W", delta: 1 }));
    expect(g.cards[herc]!.counters["+1/+1"]).toBe(3);
    dealDamage(g, "Éclair", { kind: "card", id: herc }, 2, from);
    g = resolveAll(act(g, "p1", { type: "adjustMana", mana: "W", delta: 1 }));
    expect(g.cards[herc]!.counters["+1/+1"]).toBe(3);
    expect(creatureStats(g, g.cards[herc]!).power).toBe(5);
  });
});

describe("Captain America : ciblage, cimetière et combat", () => {
  const waitingTargets = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);

  it("Rescue : renvoie un autre artefact ou une créature en main ; si c'était un artefact, un marqueur +1/+1", () => {
    let g = toMain(newTestGame(2));
    let robot: string, rescue: string;
    [g, robot] = put(g, "p1", fakeCard("Robot", { typeLine: "Artifact Creature — Robot", power: "1", toughness: "1" }));
    [g, rescue] = put(g, "p1", real("Rescue, Pepper Potts"));
    const trig = waitingTargets(g)!;
    g = resolveAll(act(g, "p1", { type: "chooseTargets", cardId: trig.instanceId, targets: [{ kind: "card", id: robot }] }));
    expect(zoneOf(g, robot)).toBe("hand");
    expect(g.cards[rescue]!.counters["+1/+1"]).toBe(1);
  });

  it("Rescue : si la cible n'était pas un artefact, pas de marqueur", () => {
    let g = toMain(newTestGame(2));
    let wolf: string, rescue: string;
    [g, wolf] = put(g, "p1", fakeCard("Loup", { typeLine: "Creature — Wolf", power: "1", toughness: "1" }));
    [g, rescue] = put(g, "p1", real("Rescue, Pepper Potts"));
    const trig = waitingTargets(g)!;
    g = resolveAll(act(g, "p1", { type: "chooseTargets", cardId: trig.instanceId, targets: [{ kind: "card", id: wolf }] }));
    expect(zoneOf(g, wolf)).toBe("hand");
    expect(g.cards[rescue]!.counters["+1/+1"]).toBeUndefined();
  });

  it("Night Nurse : seulement une carte mise dans le cimetière ce tour-ci", () => {
    let g = toMain(newTestGame(2));
    let fresh: string, old: string, nurse: string;
    [g, old] = put(g, "p1", fakeCard("Ancienne", { typeLine: "Creature — Elf", power: "1", toughness: "1" }));
    [g, fresh] = put(g, "p1", fakeCard("Récente", { typeLine: "Creature — Elf", power: "1", toughness: "1" }));
    g = act(g, "p1", { type: "moveCard", cardId: old, to: "graveyard", force: true });
    g = structuredClone(g);
    g.cards[old]!.graveyardTurn = g.turn.number - 1;
    g = act(g, "p1", { type: "moveCard", cardId: fresh, to: "graveyard", force: true });
    [g, nurse] = put(g, "p1", real("Night Nurse, Healer of Heroes"));
    // Une seule cible légale : la carte récente (l'ancienne n'est pas arrivée ce tour-ci).
    g = resolveAll(g);
    expect(zoneOf(g, fresh)).toBe("hand");
    expect(zoneOf(g, old)).toBe("graveyard");
    expect(zoneOf(g, nurse)).toBe("battlefield");
  });

  it("Winter Soldier : ramène une créature de valeur de mana ≤ sa force ; un Héros arrive avec un marqueur de plus", () => {
    let g = toMain(newTestGame(2));
    let hero: string, big: string, soldier: string;
    [g, hero] = put(g, "p1", real("Black Widow, Agile Avenger", { manaValue: 2 }));
    [g, big] = put(g, "p1", fakeCard("Grosse", { typeLine: "Creature — Giant", power: "5", toughness: "5", manaValue: 6 }));
    g = act(g, "p1", { type: "moveCard", cardId: hero, to: "graveyard", force: true });
    g = act(g, "p1", { type: "moveCard", cardId: big, to: "graveyard", force: true });
    [g, soldier] = put(g, "p1", real("Winter Soldier, Reborn Avenger", { power: "3", toughness: "3" }));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: soldier, defender: "p2" }] });
    // Une seule cible légale : le Héros (valeur de mana 2) ; la grosse créature (6) dépasse la force 3.
    g = resolveAll(g);
    expect(zoneOf(g, hero)).toBe("battlefield");
    expect(g.cards[hero]!.counters["+1/+1"]).toBe(1);
    expect(zoneOf(g, big)).toBe("graveyard");
  });

  it("Jocasta : revient du cimetière engagée et attaquante quand le commandant attaque", () => {
    let g = toMain(newTestGame(2));
    let jocasta: string, cmd: string;
    [g, jocasta] = put(g, "p1", real("Jocasta, Automaton Avenger"));
    g = act(g, "p1", { type: "moveCard", cardId: jocasta, to: "graveyard", force: true });
    [g, cmd] = put(g, "p1", fakeCard("Commandant", { typeLine: "Legendary Creature — Human", power: "2", toughness: "2" }));
    g = structuredClone(g);
    g.cards[cmd]!.isCommander = true;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: cmd, defender: "p2" }] });
    // La capacité (« you may ») attend la décision du joueur.
    for (let i = 0; i < 6 && !g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision); i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    const pending = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision)!;
    g = resolveAll(act(g, "p1", { type: "decideOptional", cardId: pending, accept: true }));
    expect(zoneOf(g, jocasta)).toBe("battlefield");
    expect(g.cards[jocasta]!.tapped).toBe(true);
    expect(g.combat?.attackers[jocasta]).toBe("p2");
  });
});
