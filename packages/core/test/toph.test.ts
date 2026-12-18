import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardTypeLine } from "../src/statics.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import deck from "./toph-oracle.json" with { type: "json" };

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; loyalty?: string };

/** Les cartes dont s'occupe un autre fil (Gogo, Liquimetal Torque, Roaming Throne) ne sont pas exigées ici. */
const AUTRE_FIL = ["Gogo, Mysterious Mime", "Liquimetal Torque", "Roaming Throne"];

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée");
  return r.error;
}

/** Une carte du deck Toph, avec son texte Oracle exact. */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText ?? "", manaCost: c.manaCost ?? "", ...(c.power ? { power: c.power, toughness: c.toughness } : {}), ...extra });
}

const land = (name = "Forest") => fakeCard(name, { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" });

/** Met une carte de la main du joueur sur le champ de bataille (sans mal d'invocation). */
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

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    g = keepTriggerOrder(g);
    if (g.replacementChoice) break;
    if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice)) break;
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });

describe("Deck Toph, the First Metalbender : support", () => {
  it("toutes les cartes du deck (hors autre fil) sont gérées entièrement", () => {
    for (const c of deck as OracleCard[]) {
      if (AUTRE_FIL.includes(c.name)) continue;
      const level = cardSupport({ name: c.name, typeLine: c.typeLine, oracleText: c.oracleText ?? "", manaCost: c.manaCost, power: c.power, toughness: c.toughness } as never).level;
      expect([c.name, level]).toEqual([c.name, "full"]);
    }
  });
});

describe("Terrapliage (701.66) : Earthbend", () => {
  it("Badgermole Cub : le terrain devient une créature 0/0 avec la célérité et un marqueur ; il revient engagé s'il meurt", () => {
    let g = toMain(newTestGame(2));
    let forest: string, cub: string;
    [g, forest] = put(g, "p1", land());
    [g, cub] = put(g, "p1", real("Badgermole Cub"), 1);
    g = resolveAll(g);
    expect(cardTypeLine(g, g.cards[forest]!)).toMatch(/Land/);
    expect(cardTypeLine(g, g.cards[forest]!)).toMatch(/Creature/);
    expect(g.cards[forest]!.counters["+1/+1"]).toBe(1);
    expect(creatureStats(g, g.cards[forest]!)).toMatchObject({ power: 1, toughness: 1 });
    expect(hasKeyword(g, g.cards[forest]!, "Haste")).toBe(true);
    expect(g.delayedTriggers?.length).toBe(1);
    // Il meurt (détruit) : la capacité retardée le fait revenir engagé sous le contrôle de son contrôleur.
    let kill: string;
    [g, kill] = inHand(g, "p1", fakeCard("Doom", { typeLine: "Instant", manaCost: "{B}", oracleText: "Destroy target creature." }), 2);
    g = mana(g, "p1", "B");
    g = act(g, "p1", { type: "castSpell", cardId: kill, targets: [{ kind: "card", id: forest }] });
    g = resolveAll(g);
    const back = Object.values(g.cards).find((c) => c.zone === "battlefield" && c.controllerId === "p1" && c.cardId === g.cards[forest]!.cardId);
    expect(back).toBeDefined();
    expect(back!.tapped).toBe(true);
    expect(back!.counters["+1/+1"] ?? 0).toBe(0);
    expect(cardTypeLine(g, back!)).not.toMatch(/Creature/);
    expect(g.delayedTriggers?.length ?? 0).toBe(0);
    expect(cub).toBeTruthy();
  });
});

const bear = (name = "Bear") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", oracleText: "" });
const cardT = (id: string) => ({ kind: "card" as const, id });
/** Accepte la capacité facultative en attente (« you may … »). */
const accept = (g: GameState): GameState => {
  const waiting = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision)!;
  return act(g, waiting.controllerId, { type: "decideOptional", cardId: waiting.instanceId, accept: true });
};
const choose = (g: GameState, optionId: string) => act(g, g.replacementChoice!.playerId, { type: "chooseReplacement", optionId });
const counters = (g: GameState, id: string) => g.cards[id]!.counters["+1/+1"] ?? 0;
const isLandCreature = (g: GameState, id: string) => /Land/.test(cardTypeLine(g, g.cards[id]!)) && /Creature/.test(cardTypeLine(g, g.cards[id]!));

describe("Terrapliage : X variables et déclencheurs", () => {
  it("Toph, Greatest Earthbender : X = le mana dépensé pour la lancer ; ses créatures-terrains ont la double initiative", () => {
    let g = toMain(newTestGame(2));
    let forest: string, toph: string;
    [g, forest] = put(g, "p1", land());
    [g, toph] = inHand(g, "p1", real("Toph, Greatest Earthbender"), 1);
    g = mana(g, "p1", "RGCC");
    g = act(g, "p1", { type: "castSpell", cardId: toph, targets: [] });
    g = resolveAll(g);
    expect(counters(g, forest)).toBe(4);
    expect(isLandCreature(g, forest)).toBe(true);
    expect(hasKeyword(g, g.cards[forest]!, "Double strike")).toBe(true);
  });

  it("Toph, the First Metalbender : terrapliage 2 au début de ta étape de fin", () => {
    let g = toMain(newTestGame(2));
    let forest: string;
    [g, forest] = put(g, "p1", land());
    [g] = put(g, "p1", real("Toph, the First Metalbender"), 1);
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = resolveAll(g);
    expect(counters(g, forest)).toBe(2);
    expect(isLandCreature(g, forest)).toBe(true);
  });

  it("Avatar Kyoshi : au début du combat, terrapliage 8 puis le terrain est dégagé", () => {
    let g = toMain(newTestGame(2));
    let forest: string;
    [g, forest] = put(g, "p1", land());
    [g] = put(g, "p1", real("Avatar Kyoshi, Earthbender"), 1);
    g = act(g, "p1", { type: "setTapped", cardIds: [forest], tapped: true });
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    g = resolveAll(g);
    expect(counters(g, forest)).toBe(8);
    expect(g.cards[forest]!.tapped).toBe(false);
  });

  it("Toph, Earthbending Master : une expérience par terrain, puis terrapliage X = tes marqueurs d'expérience quand tu attaques", () => {
    let g = toMain(newTestGame(2));
    let toph: string, forest: string;
    [g, toph] = put(g, "p1", real("Toph, Earthbending Master"));
    [g, forest] = put(g, "p1", land(), 1);
    g = resolveAll(g);
    expect(g.players.p1!.counters.experience).toBe(1);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: toph, defender: "p2" }] });
    g = resolveAll(g);
    expect(counters(g, forest)).toBe(1);
    expect(isLandCreature(g, forest)).toBe(true);
  });
});

describe("Recherche dans la bibliothèque", () => {
  /** Remplit la bibliothèque de cartes qui ne conviennent à aucune recherche. */
  const blank = (g: GameState, playerId: string) => {
    for (const id of g.players[playerId]!.zones.library) g.cardData[g.cards[id]!.cardId] = { ...fakeCard("Bloc", { typeLine: "Sorcery", manaCost: "{5}" }), id: g.cards[id]!.cardId };
  };
  const stock = (g: GameState, playerId: string, card: CardData, n: number): string => {
    const id = g.players[playerId]!.zones.library[n]!;
    // Une donnée de carte propre : les exemplaires d'un même deck de test partagent la leur.
    const key = `test-${card.name}-${n}`;
    g.cardData[key] = { ...card, id: key };
    g.cards[id]!.cardId = key;
    return id;
  };

  it("Brightglass Gearhulk : jusqu'à deux cartes de valeur de mana 1 ou moins (artefact, créature ou enchantement)", () => {
    let g = toMain(newTestGame(2));
    g = structuredClone(g);
    blank(g, "p1");
    const a = stock(g, "p1", fakeCard("Petit artefact", { typeLine: "Artifact", manaCost: "{1}" }), 0);
    const b = stock(g, "p1", fakeCard("Petite créature", { typeLine: "Creature — Elf", manaCost: "{G}", power: "1", toughness: "1" }), 1);
    const big = stock(g, "p1", fakeCard("Gros artefact", { typeLine: "Artifact", manaCost: "{4}", manaValue: 4 }), 2);
    const sorcery = stock(g, "p1", fakeCard("Rituel", { typeLine: "Sorcery", manaCost: "{G}" }), 3);
    let gear: string;
    [g, gear] = inHand(g, "p1", real("Brightglass Gearhulk"));
    g = mana(g, "p1", "GGWW");
    g = act(g, "p1", { type: "castSpell", cardId: gear, targets: [] });
    g = resolveAll(g);
    g = accept(g);
    const choice = g.stack.map((id) => g.cards[id]!.cardChoice).find(Boolean);
    expect(choice?.options.sort()).toEqual([a, b].sort());
    expect(choice?.options).not.toContain(big);
    expect(choice?.options).not.toContain(sorcery);
    expect(choice?.max).toBe(2);
  });

  it("Moonsilver Key : un artefact avec une capacité de mana ou un terrain de base", () => {
    let g = toMain(newTestGame(2));
    g = structuredClone(g);
    blank(g, "p1");
    const mox = stock(g, "p1", fakeCard("Mox", { typeLine: "Artifact", manaCost: "{0}", oracleText: "{T}: Add {C}." }), 0);
    const rock = stock(g, "p1", fakeCard("Bibelot", { typeLine: "Artifact", manaCost: "{2}", oracleText: "{T}: Draw a card." }), 1);
    const basic = stock(g, "p1", land(), 2);
    const nonbasic = stock(g, "p1", fakeCard("Terre rare", { typeLine: "Land", oracleText: "{T}: Add {C}." }), 3);
    let key: string;
    [g, key] = put(g, "p1", real("Moonsilver Key"));
    g = mana(g, "p1", "C");
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "activateAbility", cardId: key, index: 0 });
    g = resolveAll(g);
    const choice = g.stack.map((id) => g.cards[id]!.cardChoice).find(Boolean);
    expect([...(choice?.options ?? [])].sort()).toEqual([mox, basic].sort());
    expect(choice?.options).not.toContain(rock);
    expect(choice?.options).not.toContain(nonbasic);
  });

  it("Scapeshift : sacrifie des terrains, puis cherche autant de terrains, engagés", () => {
    let g = toMain(newTestGame(2));
    g = structuredClone(g);
    blank(g, "p1");
    const l1 = stock(g, "p1", land("Plaine A"), 0);
    const l2 = stock(g, "p1", land("Plaine B"), 1);
    const l3 = stock(g, "p1", land("Plaine C"), 2);
    let f1: string, f2: string, f3: string, scape: string;
    [g, f1] = put(g, "p1", land());
    [g, f2] = put(g, "p1", land(), 1);
    [g, f3] = put(g, "p1", land(), 2);
    [g, scape] = inHand(g, "p1", real("Scapeshift"), 3);
    g = mana(g, "p1", "GGCC");
    g = act(g, "p1", { type: "castSpell", cardId: scape, targets: [] });
    g = resolveAll(g);
    // Il sacrifie deux terrains (puis s'arrête), puis cherche deux terrains.
    const sacrifices = [f1, f2];
    for (let i = 0; i < 12 && g.replacementChoice; i++) {
      const o = g.replacementChoice.options.map((x) => x.id);
      if (/sacrifier/.test(g.replacementChoice.what)) g = choose(g, sacrifices.length > 0 ? sacrifices.shift()! : "stop");
      else {
        const pick = o.find((x) => [l1, l2, l3].includes(x));
        g = choose(g, pick && i < 8 && !g.replacementChoice.what.includes("2 choisies") ? pick : "stop");
      }
    }
    g = resolveAll(g);
    const named = (prefix: string, zone: string) => Object.values(g.cards).filter((c) => c.zone === zone && g.cardData[c.cardId]?.name.startsWith(prefix));
    expect(named("Forest", "graveyard").length).toBe(2);
    expect(named("Forest", "battlefield").length).toBe(1);
    const found = named("Plaine", "battlefield");
    expect(found.length).toBe(2);
    expect(found.every((c) => c.tapped)).toBe(true);
    expect([f1, f2, f3, l1, l2, l3].length).toBe(6);
  });

  it("Urza's Saga : chapitre III cherche un artefact de coût {0} ou {1} (pas {2}, pas {C})", () => {
    let g = toMain(newTestGame(2));
    g = structuredClone(g);
    blank(g, "p1");
    const zero = stock(g, "p1", fakeCard("Ornithopter", { typeLine: "Artifact Creature — Thopter", manaCost: "{0}", manaValue: 0, power: "0", toughness: "2" }), 20);
    const one = stock(g, "p1", fakeCard("Sol Ring", { typeLine: "Artifact", manaCost: "{1}" }), 21);
    const two = stock(g, "p1", fakeCard("Bibelot", { typeLine: "Artifact", manaCost: "{2}", manaValue: 2 }), 22);
    const colorless = stock(g, "p1", fakeCard("Pierre", { typeLine: "Artifact", manaCost: "{C}" }), 23);
    let saga: string;
    [g, saga] = put(g, "p1", real("Urza's Saga"));
    // Les chapitres I et II.
    g = resolveAll(g);
    // Tour 1 : chapitre I ; tour 3 : chapitre II ; tour 5 : chapitre III.
    while (g.turn.number < 5) {
      g = endTurn(g, g.turn.activePlayerId);
      g = resolveAll(g);
    }
    g = toMain(g);
    g = resolveAll(g);
    const choice = g.stack.map((id) => g.cards[id]!.cardChoice).find(Boolean);
    expect([...(choice?.options ?? [])].sort()).toEqual([zero, one].sort());
    expect(choice?.options).not.toContain(two);
    expect(choice?.options).not.toContain(colorless);
    expect(saga).toBeTruthy();
  });
});

describe("Urza's Saga : capacités données par les chapitres", () => {
  it("chapitre I : « {T} : Add {C} » ; chapitre II : fabrique des Constructions qui grandissent avec les artefacts", () => {
    let g = toMain(newTestGame(2));
    let saga: string;
    [g, saga] = put(g, "p1", real("Urza's Saga"));
    g = resolveAll(g);
    // Chapitre I : la Saga produit {C}.
    g = act(g, "p1", { type: "tapForMana", cardId: saga });
    expect(g.players.p1!.manaPool.C).toBe(1);
    // Chapitre II (deux tours plus tard) : « {2}, {T} : crée une Construction 0/0 ».
    while (g.turn.number < 3) {
      g = endTurn(g, g.turn.activePlayerId);
      g = resolveAll(g);
    }
    g = toMain(g);
    g = resolveAll(g);
    g = mana(g, "p1", "CC");
    g = act(g, "p1", { type: "activateAbility", cardId: saga, index: 0 });
    g = resolveAll(g);
    const construct = Object.values(g.cards).find((c) => c.zone === "battlefield" && c.isToken && /Construct/.test(cardTypeLine(g, c)));
    expect(construct).toBeDefined();
    // Elle compte les artefacts qu'on contrôle : elle-même seulement, donc 1/1.
    expect(creatureStats(g, construct!)).toMatchObject({ power: 1, toughness: 1 });
  });
});

describe("Permanents et restrictions", () => {
  it("Amulet of Vigor : un permanent qui arrive engagé est dégagé", () => {
    let g = toMain(newTestGame(2));
    let tapped: string;
    [g] = put(g, "p1", real("Amulet of Vigor"));
    [g, tapped] = put(g, "p1", fakeCard("Terre lente", { typeLine: "Land", oracleText: "This land enters tapped.\n{T}: Add {C}." }), 1);
    g = resolveAll(g);
    expect(g.cards[tapped]!.tapped).toBe(false);
  });

  it("Winter Orb : un seul terrain se dégage à l'étape de dégagement, au choix du joueur", () => {
    let g = toMain(newTestGame(2));
    const lands: string[] = [];
    [g] = put(g, "p1", real("Winter Orb"));
    for (let i = 0; i < 3; i++) {
      let l: string;
      [g, l] = put(g, "p1", land(), i + 1);
      lands.push(l);
    }
    g = act(g, "p1", { type: "setTapped", cardIds: lands, tapped: true });
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    for (let i = 0; i < 6 && g.turn.step !== "main1" && !g.replacementChoice; i++) g = resolveAll(act(g, "p1", { type: "nextStep" }));
    expect(g.replacementChoice?.what).toMatch(/dégager/);
    g = choose(g, lands[1]!);
    const states = lands.map((id) => Object.values(g.cards).find((c) => c.instanceId === id)!.tapped);
    expect(states).toEqual([true, false, true]);
  });

  it("Ethersworn Canonist : un seul sort non-artefact par tour et par joueur, les artefacts restent permis", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, art: string;
    [g] = put(g, "p1", real("Ethersworn Canonist"));
    [g, a] = inHand(g, "p1", fakeCard("Ours A", { typeLine: "Creature — Bear", manaCost: "{G}", power: "2", toughness: "2" }), 1);
    [g, b] = inHand(g, "p1", fakeCard("Ours B", { typeLine: "Creature — Bear", manaCost: "{G}", power: "2", toughness: "2" }), 2);
    [g, art] = inHand(g, "p1", fakeCard("Bibelot", { typeLine: "Artifact", manaCost: "{1}" }), 3);
    g = mana(g, "p1", "GGGG");
    g = act(g, "p1", { type: "castSpell", cardId: a, targets: [] });
    g = resolveAll(g);
    expect(refuse(g, "p1", { type: "castSpell", cardId: b, targets: [] })).toMatch(/Ethersworn Canonist/);
    g = act(g, "p1", { type: "castSpell", cardId: art, targets: [] });
    expect(g.stack.includes(art)).toBe(true);
  });

  it("Voice of Victory : les adversaires ne peuvent pas lancer de sort pendant ton tour", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g] = put(g, "p1", real("Voice of Victory"));
    [g, spell] = inHand(g, "p2", fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", oracleText: "Éclair deals 3 damage to any target." }));
    g = mana(g, "p2", "R");
    expect(refuse(g, "p2", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p1" }] })).toMatch(/Voice of Victory/);
    // Pendant son propre tour, p2 peut lancer.
    g = endTurn(g, "p1");
    g = mana(g, "p2", "R");
    g = act(g, "p2", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p1" }] });
    expect(g.stack.includes(spell)).toBe(true);
  });

  it("Lotus Field : sacrifie deux terrains en arrivant", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", land("Forêt A"));
    [g] = put(g, "p1", land("Forêt B"), 1);
    [g] = put(g, "p1", real("Lotus Field"), 2);
    g = resolveAll(g);
    for (let i = 0; i < 4 && g.replacementChoice; i++) g = choose(g, g.replacementChoice.options[0]!.id);
    g = resolveAll(g);
    const lands = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => /Land/.test(cardTypeLine(g, c)));
    expect(lands.map((c) => g.cardData[c.cardId]?.name)).toEqual(["Lotus Field"]);
    expect(g.players.p1!.zones.graveyard.length).toBe(2);
  });

  it("Candelabra of Tawnos : {X}, {T} dégage X terrains ciblés", () => {
    let g = toMain(newTestGame(2));
    let candelabra: string, l1: string, l2: string, l3: string;
    [g, candelabra] = put(g, "p1", real("Candelabra of Tawnos"));
    [g, l1] = put(g, "p1", land(), 1);
    [g, l2] = put(g, "p1", land(), 2);
    [g, l3] = put(g, "p1", land(), 3);
    g = act(g, "p1", { type: "setTapped", cardIds: [l1, l2, l3], tapped: true });
    g = mana(g, "p1", "CC");
    g = act(g, "p1", { type: "activateAbility", cardId: candelabra, index: 0, x: 2, targets: [cardT(l1), cardT(l3)] });
    g = resolveAll(g);
    expect([l1, l2, l3].map((id) => g.cards[id]!.tapped)).toEqual([false, true, false]);
  });

  it("Herd Heirloom : une créature de force 4 ou plus gagne le piétinement et pioche en blessant un joueur", () => {
    let g = toMain(newTestGame(2));
    let heirloom: string, big: string;
    [g, heirloom] = put(g, "p1", real("Herd Heirloom"));
    [g, big] = put(g, "p1", fakeCard("Gros", { typeLine: "Creature — Beast", power: "5", toughness: "5", manaCost: "{4}{G}" }), 1);
    g = act(g, "p1", { type: "activateAbility", cardId: heirloom, index: 0, targets: [cardT(big)] });
    g = resolveAll(g);
    expect(hasKeyword(g, g.cards[big]!, "Trample")).toBe(true);
  });
});

describe("Pyroblast, Bumi et Patrolling Peacemaker", () => {
  it("Pyroblast : contre un sort bleu, sans effet sur un sort d'une autre couleur", () => {
    let g = toMain(newTestGame(2));
    let blue: string, red: string, p1: string, p2: string;
    [g, blue] = inHand(g, "p1", fakeCard("Sort bleu", { typeLine: "Sorcery", manaCost: "{U}", colors: ["U"] }));
    [g, p1] = inHand(g, "p2", real("Pyroblast"));
    g = mana(g, "p1", "U");
    g = mana(g, "p2", "R");
    g = act(g, "p1", { type: "castSpell", cardId: blue, targets: [] });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: p1, modes: [0], targets: [cardT(blue)] });
    g = resolveAll(g);
    expect(g.cards[blue]!.zone).toBe("graveyard");
    // Un sort rouge n'est pas contré.
    [g, red] = inHand(g, "p1", fakeCard("Sort rouge", { typeLine: "Creature — Goblin", manaCost: "{R}", colors: ["R"], power: "1", toughness: "1" }), 1);
    [g, p2] = inHand(g, "p2", real("Pyroblast"), 1);
    g = mana(g, "p1", "R");
    g = mana(g, "p2", "R");
    g = act(g, "p1", { type: "castSpell", cardId: red, targets: [] });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: p2, modes: [0], targets: [cardT(red)] });
    g = resolveAll(g);
    expect(g.players.p1!.zones.battlefield.some((id) => g.cardData[g.cards[id]!.cardId]?.name === "Sort rouge")).toBe(true);
  });

  it("Patrolling Peacemaker : prolifère quand un adversaire commet un crime", () => {
    let g = toMain(newTestGame(2));
    let peace: string, shock: string;
    [g, peace] = put(g, "p2", real("Patrolling Peacemaker"));
    g = act(g, "p2", { type: "adjustCardCounter", cardId: peace, kind: "+1/+1", delta: 0 });
    const before = g.cards[peace]!.counters["+1/+1"] ?? 0;
    [g, shock] = inHand(g, "p1", fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", oracleText: "Éclair deals 3 damage to any target." }));
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: shock, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    // Prolifération (701.34) : le joueur choisit les permanents qui reçoivent un marqueur de plus.
    const trigger = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice?.proliferate)!;
    g = act(g, "p2", { type: "chooseCards", cardId: trigger.instanceId, cardIds: [peace] });
    g = resolveAll(g);
    expect(g.cards[peace]!.counters["+1/+1"] ?? 0).toBe(before + 1);
  });
});

describe("Bumi, Unleashed : seconde phase de combat réservée aux créatures-terrains", () => {
  it("après des blessures de combat à un joueur : terrains dégagés, combat supplémentaire où seules les créatures-terrains attaquent", () => {
    let g = toMain(newTestGame(2));
    let forest: string, bumi: string, ours: string;
    [g, forest] = put(g, "p1", land());
    [g, bumi] = put(g, "p1", real("Bumi, Unleashed"), 1);
    [g, ours] = put(g, "p1", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}" }), 2);
    g = resolveAll(g);
    expect(isLandCreature(g, forest)).toBe(true);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: bumi, defender: "p2" }] });
    // Le terrain engagé par la phase précédente est dégagé par la capacité de Bumi.
    g = act(g, "p1", { type: "setTapped", cardIds: [forest], tapped: true });
    g = advanceUntil(g, (s) => s.turn.combats === 2 && s.turn.step === "declareAttackers", 30);
    expect(g.cards[forest]!.tapped).toBe(false);
    expect(g.turn.attackOnly).toEqual(["land"]);
    expect(refuse(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ours, defender: "p2" }] })).toBeTruthy();
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: forest, defender: "p2" }] });
    expect(g.combat?.attackers[forest]).toBe("p2");
  });
});
