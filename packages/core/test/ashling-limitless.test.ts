import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, keepTriggerOrder } from "./helpers.js";
import deck from "./ashling-limitless-oracle.json" with { type: "json" };

// Les 13 cartes non gérées du deck Ashling, the Limitless (Oracle exact, Scryfall).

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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string };

function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...extra,
  });
}

/** Une carte à deux faces (la face avant donne le nom et les caractéristiques). */
function dfc(front: string, back: string, extra: Partial<CardData> = {}): CardData {
  const f = (deck as OracleCard[]).find((d) => d.name === front)!;
  const b = (deck as OracleCard[]).find((d) => d.name === back)!;
  const face = (c: OracleCard) => ({ name: c.name, manaCost: c.manaCost ?? "", typeLine: c.typeLine, oracleText: c.oracleText ?? "", ...(c.power ? { power: c.power, toughness: c.toughness } : {}) });
  return { ...real(front, extra), faces: [face(f), face(b)] };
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

function inGraveyard(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard", force: true });
  return [g, id];
}

function onTopOfLibrary(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "library", position: "top", force: true });
  return [g, g.players[playerId]!.zones.library[0]!];
}

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    g = keepTriggerOrder(g);
    if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice || (g.cards[id]!.modes && !g.cards[id]!.modes!.chosen))) break;
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const bear = (name = "Bear") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2 });
const pending = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets || c.cardChoice || c.ability?.awaitingDecision);

describe("Deck Ashling : les 13 cartes sont gérées", () => {
  it("chaque carte est « full »", () => {
    for (const name of ["Beza, the Bounding Spring", "Blasphemous Edict", "Champion of the Path", "Deceit", "Eclipsed Realms", "Emptiness", "Gathering Stone", "Jegantha, the Wellspring", "Muldrotha, the Gravetide", "Sunderflock", "Vibrance"]) {
      expect(cardSupport(real(name)).level, name).toBe("full");
    }
    expect(cardSupport(dfc("Ashling, Rekindled", "Ashling, Rimebound")).level).toBe("full");
    expect(cardSupport(dfc("Eirdu, Carrier of Dawn", "Isilu, Carrier of Twilight")).level).toBe("full");
  });
});

describe("Incarnations : « if {X}{X} was spent to cast it »", () => {
  it("Vibrance payée RR blesse 3, payée GG cherche un terrain et fait gagner 2 PV, payée RG ne fait rien", () => {
    let g = toMain(newTestGame(2));
    let v: string;
    [g, v] = inHand(g, "p1", real("Vibrance"));
    g = mana(g, "p1", "RRCCC");
    g = act(g, "p1", { type: "castSpell", cardId: v });
    g = resolveAll(g);
    const etb = pending(g);
    expect(etb?.ability?.needsTargets).toBe(true);
    g = act(g, "p1", { type: "chooseTargets", cardId: etb!.instanceId, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(37);
    // GG : le terrain, puis 2 PV.
    let g2 = toMain(newTestGame(2));
    [g2, v] = inHand(g2, "p1", real("Vibrance"));
    g2 = mana(g2, "p1", "GGCCC");
    const life = g2.players.p1!.life;
    g2 = act(g2, "p1", { type: "castSpell", cardId: v });
    g2 = resolveAll(g2);
    expect(g2.players.p1!.life).toBe(life + 2);
    expect(g2.players.p2!.life).toBe(40);
    // RG : aucun des deux déclencheurs.
    let g3 = toMain(newTestGame(2));
    [g3, v] = inHand(g3, "p1", real("Vibrance"));
    g3 = mana(g3, "p1", "RGCCC");
    g3 = act(g3, "p1", { type: "castSpell", cardId: v });
    g3 = resolveAll(g3);
    expect(g3.stack).toHaveLength(0);
    expect(g3.players.p1!.life).toBe(life);
    expect(g3.players.p2!.life).toBe(40);
  });

  it("Emptiness évoquée avec BB met trois marqueurs -1/-1 sur une créature", () => {
    let g = toMain(newTestGame(2));
    let e: string, victim: string;
    [g, e] = inHand(g, "p1", real("Emptiness"));
    [g, victim] = put(g, "p2", fakeCard("Victime", { typeLine: "Creature — Bear", power: "5", toughness: "5", manaCost: "{3}{G}{G}" }));
    g = mana(g, "p1", "BB");
    g = act(g, "p1", { type: "castSpell", cardId: e, evoke: true });
    g = resolveAll(g);
    const etb = pending(g);
    expect(etb?.ability?.needsTargets).toBe(true);
    g = act(g, "p1", { type: "chooseTargets", cardId: etb!.instanceId, targets: [{ kind: "card", id: victim }] });
    g = resolveAll(g);
    expect(g.cards[victim]!.counters["-1/-1"] ?? 0).toBe(3);
    expect(g.players.p1!.zones.graveyard).toContain(e);
  });

  it("Emptiness payée WW ramène du cimetière une créature de valeur de mana 3 ou moins", () => {
    let g = toMain(newTestGame(2));
    let e: string, dead: string;
    [g, e] = inHand(g, "p1", real("Emptiness"));
    [g, dead] = inGraveyard(g, "p1", bear("Défunt"), 1);
    g = mana(g, "p1", "WWCCCC");
    g = act(g, "p1", { type: "castSpell", cardId: e });
    g = resolveAll(g);
    const etb = pending(g);
    if (etb?.ability?.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: etb.instanceId, targets: [{ kind: "card", id: dead }] });
    g = resolveAll(g);
    expect(g.players.p1!.zones.battlefield).toContain(dead);
  });

  it("Deceit payée BB fait défausser une carte non-terrain choisie dans la main de l'adversaire", () => {
    let g = toMain(newTestGame(2));
    let d: string, spell: string;
    [g, d] = inHand(g, "p1", real("Deceit"));
    [g, spell] = inHand(g, "p2", bear("Cible"));
    g = mana(g, "p1", "BBCCCC");
    g = act(g, "p1", { type: "castSpell", cardId: d });
    g = resolveAll(g);
    let etb = pending(g);
    if (etb?.ability?.needsTargets) {
      g = act(g, "p1", { type: "chooseTargets", cardId: etb.instanceId, targets: [{ kind: "player", id: "p2" }] });
      g = resolveAll(g);
      etb = pending(g);
    }
    expect(etb?.cardChoice?.options).toContain(spell);
    g = act(g, "p1", { type: "chooseCards", cardId: etb!.instanceId, cardIds: [spell] });
    g = resolveAll(g);
    expect(g.players.p2!.zones.graveyard).toContain(spell);
  });

  it("Deceit payée UU renvoie un autre permanent non-terrain dans la main de son propriétaire", () => {
    let g = toMain(newTestGame(2));
    let d: string, other: string;
    [g, d] = inHand(g, "p1", real("Deceit"));
    [g, other] = put(g, "p2", bear("Autre"));
    g = mana(g, "p1", "UUCCCC");
    g = act(g, "p1", { type: "castSpell", cardId: d });
    g = resolveAll(g);
    const etb = pending(g);
    expect(etb?.ability?.needsTargets).toBe(true);
    g = act(g, "p1", { type: "chooseTargets", cardId: etb!.instanceId, targets: [{ kind: "card", id: other }] });
    g = resolveAll(g);
    expect(g.players.p2!.zones.hand).toContain(other);
  });
});

describe("Eclipsed Realms, Gathering Stone", () => {
  it("Eclipsed Realms : le type choisi parmi la liste, un autre est refusé", () => {
    let g = toMain(newTestGame(2));
    let land: string;
    [g, land] = inHand(g, "p1", real("Eclipsed Realms"));
    expect(refuse(g, "p1", { type: "playLand", cardId: land, chosenType: "Dragon" })).toMatch(/Choisis/);
    g = act(g, "p1", { type: "playLand", cardId: land, chosenType: "Elemental" });
    expect(g.cards[land]!.chosenType).toBe("Elemental");
  });

  it("Gathering Stone : une carte du type choisi en haut de la bibliothèque va en main (au choix)", () => {
    let g = toMain(newTestGame(2));
    let stone: string, top: string;
    [g, top] = onTopOfLibrary(g, "p1", real("Vibrance"), 1);
    [g, stone] = inHand(g, "p1", real("Gathering Stone"));
    g = mana(g, "p1", "CCCC");
    g = act(g, "p1", { type: "castSpell", cardId: stone, chosenType: "Elemental" });
    g = resolveAll(g);
    const etb = pending(g);
    expect(etb?.cardChoice?.options).toEqual([top]);
    g = act(g, "p1", { type: "chooseCards", cardId: etb!.instanceId, cardIds: [top] });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand).toContain(top);
  });

  it("Gathering Stone : une carte d'un autre type peut aller au cimetière, sinon elle reste dessus", () => {
    let g = toMain(newTestGame(2));
    let stone: string, top: string;
    [g, top] = onTopOfLibrary(g, "p1", bear(), 1);
    [g, stone] = inHand(g, "p1", real("Gathering Stone"));
    g = mana(g, "p1", "CCCC");
    g = act(g, "p1", { type: "castSpell", cardId: stone, chosenType: "Elemental" });
    g = resolveAll(g);
    let etb = pending(g);
    expect(etb?.cardChoice?.options).toEqual([top]);
    g = act(g, "p1", { type: "chooseCards", cardId: etb!.instanceId, cardIds: [top] });
    g = resolveAll(g);
    expect(g.players.p1!.zones.graveyard).toContain(top);
    etb = pending(g);
    expect(etb).toBeUndefined();
  });

  it("Gathering Stone réduit de {1} le coût des sorts du type choisi", () => {
    let g = toMain(newTestGame(2));
    let stone: string, v: string;
    [g, stone] = put(g, "p1", real("Gathering Stone"));
    g.stack.length = 0;
    g.cards[stone]!.chosenType = "Elemental";
    [g, v] = inHand(g, "p1", real("Vibrance"));
    g = mana(g, "p1", "RRCC");
    g = act(g, "p1", { type: "castSpell", cardId: v });
    expect(g.stack).toContain(v);
  });
});

describe("Eirdu, Sunderflock", () => {
  it("Eirdu donne la convocation aux sorts de créature", () => {
    let g = toMain(newTestGame(2));
    let c: string, a: string, b: string;
    [g] = put(g, "p1", real("Eirdu, Carrier of Dawn", { faces: dfc("Eirdu, Carrier of Dawn", "Isilu, Carrier of Twilight").faces }));
    [g, a] = put(g, "p1", { ...bear("A"), colors: ["G"] }, 1);
    [g, b] = put(g, "p1", { ...bear("B"), colors: ["G"] }, 2);
    [g, c] = inHand(g, "p1", fakeCard("Grosse bête", { typeLine: "Creature — Beast", manaCost: "{1}{G}", manaValue: 2, power: "3", toughness: "3" }), 3);
    expect(g.players.p1!.manaPool.G).toBe(0);
    g = act(g, "p1", { type: "castSpell", cardId: c, convoke: [a, b] });
    expect(g.cards[a]!.tapped).toBe(true);
    expect(g.cards[b]!.tapped).toBe(true);
    expect(g.stack).toContain(c);
  });

  it("Sunderflock coûte {X} de moins, X = plus grande valeur de mana parmi tes Élémentaux", () => {
    let g = toMain(newTestGame(2));
    let s: string;
    [g, s] = inHand(g, "p1", real("Sunderflock", { manaValue: 9 }));
    g = mana(g, "p1", "UUC");
    expect(refuse(g, "p1", { type: "castSpell", cardId: s })).toBeTruthy();
    [g] = put(g, "p1", real("Emptiness", { manaValue: 6 }), 1);
    g = act(g, "p1", { type: "castSpell", cardId: s });
    expect(g.stack).toContain(s);
    g = resolveAll(g);
    // Seuls les non-Élémentaux rentrent en main : Emptiness reste.
    expect(g.players.p1!.zones.battlefield.length).toBeGreaterThan(1);
  });
});

describe("Champion of the Path", () => {
  it("exile un Élémental (main ou permanent) en coût, le rend à son propriétaire quand il part", () => {
    let g = toMain(newTestGame(2));
    let champ: string, elem: string, notElem: string;
    [g, champ] = inHand(g, "p1", real("Champion of the Path"));
    [g, elem] = inHand(g, "p1", real("Vibrance"), 1);
    [g, notElem] = inHand(g, "p1", bear(), 2);
    g = mana(g, "p1", "CCCR");
    expect(refuse(g, "p1", { type: "castSpell", cardId: champ })).toBeTruthy();
    expect(refuse(g, "p1", { type: "castSpell", cardId: champ, extraCosts: [{ cards: [notElem] }] })).toMatch(/Elemental/);
    g = act(g, "p1", { type: "castSpell", cardId: champ, extraCosts: [{ cards: [elem] }] });
    expect(g.players.p1!.zones.exile).toContain(elem);
    g = resolveAll(g);
    expect(g.players.p1!.zones.battlefield).toContain(champ);
    // Le Champion quitte le champ de bataille : la carte exilée revient en main.
    g = act(g, "p1", { type: "moveCard", cardId: champ, to: "graveyard", force: true });
    g = resolveAll(g);
    expect(g.players.p1!.zones.hand).toContain(elem);
  });

  it("peut exiler un Élémental qu'on contrôle", () => {
    let g = toMain(newTestGame(2));
    let champ: string, elem: string;
    [g, champ] = inHand(g, "p1", real("Champion of the Path"));
    [g, elem] = put(g, "p1", real("Vibrance"), 1);
    g = mana(g, "p1", "CCCR");
    g = act(g, "p1", { type: "castSpell", cardId: champ, extraCosts: [{ cards: [elem] }] });
    expect(g.players.p1!.zones.exile).toContain(elem);
  });

  it("inflige à chaque adversaire des blessures égales à la force d'un autre Élémental qui arrive", () => {
    let g = toMain(newTestGame(2));
    let v: string;
    [g] = put(g, "p1", real("Champion of the Path"));
    [g, v] = inHand(g, "p1", real("Vibrance"), 1);
    g = mana(g, "p1", "GGCCC");
    g = act(g, "p1", { type: "castSpell", cardId: v });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(36);
  });
});

describe("Muldrotha", () => {
  it("un terrain et un sort de permanent de chaque type depuis le cimetière, une fois chacun", () => {
    let g = toMain(newTestGame(2));
    let land: string, creature: string, creature2: string, artifact: string;
    [g] = put(g, "p1", real("Muldrotha, the Gravetide"));
    [g, land] = inGraveyard(g, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest", manaCost: "" }), 0);
    [g, creature] = inGraveyard(g, "p1", bear("Ours 1"), 0);
    [g, creature2] = inGraveyard(g, "p1", bear("Ours 2"), 0);
    [g, artifact] = inGraveyard(g, "p1", fakeCard("Bibelot", { typeLine: "Artifact", manaCost: "{1}", manaValue: 1 }), 0);
    g = mana(g, "p1", "GGGGG");
    g = act(g, "p1", { type: "playLand", cardId: land });
    expect(g.players.p1!.zones.battlefield).toContain(land);
    g = act(g, "p1", { type: "castSpell", cardId: creature });
    g = resolveAll(g);
    expect(g.players.p1!.zones.battlefield).toContain(creature);
    // Une seconde créature : le type est déjà utilisé ce tour.
    expect(refuse(g, "p1", { type: "castSpell", cardId: creature2 })).toBeTruthy();
    g = act(g, "p1", { type: "castSpell", cardId: artifact });
    g = resolveAll(g);
    expect(g.players.p1!.zones.battlefield).toContain(artifact);
  });

  it("une carte à plusieurs types n'en utilise qu'un : un artefact-créature laisse l'autre type libre", () => {
    let g = toMain(newTestGame(2));
    let both: string, creature: string;
    [g] = put(g, "p1", real("Muldrotha, the Gravetide"));
    [g, both] = inGraveyard(g, "p1", fakeCard("Golem", { typeLine: "Artifact Creature — Golem", manaCost: "{1}", manaValue: 1, power: "1", toughness: "1" }), 0);
    [g, creature] = inGraveyard(g, "p1", bear(), 0);
    g = mana(g, "p1", "GGG");
    g = act(g, "p1", { type: "castSpell", cardId: both });
    // Le joueur choisit le type que le Golem utilise : ici « Artifact ».
    expect(g.replacementChoice?.options.map((o) => o.id).sort()).toEqual(["Artifact", "Creature"]);
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: "Artifact" }));
    expect(g.players.p1!.zones.battlefield).toContain(both);
    // Le type « Créature » reste libre : l'ours peut être lancé.
    g = act(g, "p1", { type: "castSpell", cardId: creature });
    g = resolveAll(g);
    expect(g.players.p1!.zones.battlefield).toContain(creature);
  });

  it("pas pendant le tour d'un autre joueur", () => {
    let g = toMain(newTestGame(2));
    let creature: string;
    [g] = put(g, "p1", real("Muldrotha, the Gravetide"));
    [g, creature] = inGraveyard(g, "p1", bear(), 0);
    g = act(g, "p1", { type: "passTurn" } as GameAction);
    expect(refuse(g, "p1", { type: "castSpell", cardId: creature })).toBeTruthy();
  });
});

describe("Blasphemous Edict", () => {
  it("coûte {B} avec treize créatures ou plus sur le champ de bataille, pas avec douze", () => {
    let g = toMain(newTestGame(2));
    let edict: string;
    for (let i = 0; i < 12; i++) [g] = put(g, i % 2 ? "p2" : "p1", bear(`Ours ${i}`), 0);
    [g, edict] = inHand(g, "p1", real("Blasphemous Edict"));
    g = mana(g, "p1", "B");
    expect(refuse(g, "p1", { type: "castSpell", cardId: edict, alternative: true })).toMatch(/13|treize|au moins/);
    [g] = put(g, "p2", bear("Ours 13"), 0);
    g = act(g, "p1", { type: "castSpell", cardId: edict, alternative: true });
    expect(g.stack).toContain(edict);
  });
});

describe("Beza, the Bounding Spring", () => {
  it("rattrape un adversaire en terrains, PV, créatures et cartes en main", () => {
    let g = toMain(newTestGame(2));
    let beza: string;
    [g, beza] = inHand(g, "p1", real("Beza, the Bounding Spring"));
    g = mana(g, "p1", "WWCC");
    // L'adversaire a plus de tout : terrains, PV, créatures, cartes en main.
    [g] = put(g, "p2", fakeCard("Terre", { typeLine: "Basic Land — Plains", manaCost: "" }), 0);
    [g] = put(g, "p2", bear("Ours 1"), 0);
    [g] = put(g, "p2", bear("Ours 2"), 0);
    g.players.p2!.life = 45;
    g.players.p1!.life = 20;
    // Beza sera seule dans la main de son contrôleur : l'adversaire en a plus.
    for (let i = 0; i < 6; i++) g = act(g, "p1", { type: "moveCard", cardId: g.players.p1!.zones.hand.find((id) => id !== beza)!, to: "graveyard", force: true });
    g = act(g, "p1", { type: "castSpell", cardId: beza });
    g = resolveAll(g);
    const mine = g.players.p1!;
    expect(mine.life).toBe(24);
    expect(mine.zones.battlefield.filter((id) => g.cards[id]!.isToken).map((id) => g.cardData[g.cards[id]!.cardId]!.name).sort()).toEqual(["Fish", "Fish", "Treasure"].sort());
    expect(mine.zones.hand).toHaveLength(1);
  });

  it("ne fait rien quand l'adversaire n'a plus que toi", () => {
    let g = toMain(newTestGame(2));
    let beza: string;
    [g, beza] = inHand(g, "p1", real("Beza, the Bounding Spring"));
    g = mana(g, "p1", "WWCC");
    g.players.p2!.life = 10;
    g = act(g, "p1", { type: "castSpell", cardId: beza });
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(40);
    expect(g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken)).toHaveLength(0);
  });
});

describe("Ashling, Rimebound", () => {
  it("au début de la première phase principale : deux mana d'une couleur, réservés aux sorts de valeur de mana 4 ou plus", () => {
    let g = newTestGame(2);
    let ash: string, small: string, big: string;
    [g, ash] = put(g, "p1", dfc("Ashling, Rekindled", "Ashling, Rimebound"));
    g = structuredClone(g);
    g.stack.length = 0;
    g.cards[ash]!.faceIndex = 1;
    g = toMain(g);
    for (let i = 0; i < 10 && g.stack.length > 0 && !g.pendingMana; i++) {
      const asking = pending(g);
      g = asking?.ability?.awaitingDecision ? act(g, "p1", { type: "decideOptional", cardId: asking.instanceId, accept: false }) : resolveAll(g);
    }
    expect(g.pendingMana?.restrictMinMv).toBe(4);
    expect(g.pendingMana?.sameColor).toBe(true);
    expect(refuse(g, "p1", { type: "chooseMana", mana: ["R", "G"] })).toMatch(/même couleur/);
    g = act(g, "p1", { type: "chooseMana", mana: ["R", "R"] });
    expect(g.players.p1!.restrictedMana).toHaveLength(2);
    [g, small] = inHand(g, "p1", fakeCard("Petit", { typeLine: "Creature — Goblin", manaCost: "{1}{R}", manaValue: 2, power: "1", toughness: "1" }), 0);
    [g, big] = inHand(g, "p1", fakeCard("Grand", { typeLine: "Creature — Goblin", manaCost: "{2}{R}{R}", manaValue: 4, power: "4", toughness: "4" }), 1);
    expect(refuse(g, "p1", { type: "castSpell", cardId: small })).toBeTruthy();
    g = mana(g, "p1", "CC");
    g = act(g, "p1", { type: "castSpell", cardId: big });
    expect(g.stack).toContain(big);
    expect(g.players.p1!.restrictedMana ?? []).toHaveLength(0);
  });
});
