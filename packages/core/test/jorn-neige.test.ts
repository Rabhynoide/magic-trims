import { describe, expect, it } from "vitest";
import { applyAction, type GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { parseManaCost, payFromPool, emptyPool } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, keepTriggerOrder } from "./helpers.js";
import deck from "./jorn-oracle.json" with { type: "json" };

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
/** Une carte du deck Jorn, avec son texte Oracle exact. */
export function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText ?? "", manaCost: c.manaCost ?? "", ...(c.power ? { power: c.power, toughness: c.toughness } : {}), ...extra });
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
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    g = keepTriggerOrder(g);
    if (waiting(g)) break;
    g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}
const setData = (g: GameState, id: string, card: CardData) => {
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
};
/** Les cartes du dessus de la bibliothèque du joueur reçoivent ces données (la 1re est dessus). */
function stackLibrary(g: GameState, playerId: string, cards: CardData[]): string[] {
  const lib = g.players[playerId]!.zones.library;
  cards.forEach((c, i) => setData(g, lib[i]!, c));
  return lib.slice(0, cards.length);
}
const waiting = (g: GameState) => g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice || g.cards[id]!.scry);
const choosing = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const snowIsland = () => fakeCard("Snow-Covered Island", { typeLine: "Basic Snow Land — Island", oracleText: "({T}: Add {U}.)", manaCost: "" });
const island = () => fakeCard("Island", { typeLine: "Basic Land — Island", oracleText: "({T}: Add {U}.)", manaCost: "" });

describe("Mana {S} (107.4h) : sources neige", () => {
  it("{S} se lit comme un symbole propre, payé seulement par du mana de source neige", () => {
    const cost = parseManaCost("{1}{S}");
    expect(cost).toEqual([{ kind: "generic", amount: 1 }, { kind: "snow" }]);
    const pool = { ...emptyPool(), U: 2 };
    expect(payFromPool(pool, cost).ok).toBe(false);
    expect(payFromPool(pool, cost, 0, 0, { ...emptyPool(), U: 1 })).toMatchObject({ ok: true, snowSpent: ["U"] });
    expect(payFromPool({ ...emptyPool(), U: 1 }, [{ kind: "snow" }], 0, 0, { ...emptyPool(), U: 1 })).toMatchObject({ ok: true, snowSpent: ["U"] });
  });

  it("une capacité à {S} refuse un terrain non neige et accepte un terrain neige", () => {
    let g = toMain(newTestGame(2));
    let eyes: string;
    [g, eyes] = put(g, "p1", real("Frost Augur"));
    const [g1] = put(g, "p1", island());
    expect(refuse(g1, "p1", { type: "activateAbility", cardId: eyes, index: 0 })).toMatch(/mana|neige/i);
    const [g2] = put(g, "p1", snowIsland());
    expect(() => act(g2, "p1", { type: "activateAbility", cardId: eyes, index: 0 })).not.toThrow();
  });

  it("« the amount of {S} spent to cast ~ » compte le mana neige dépensé, pas l'autre", () => {
    let g = toMain(newTestGame(2));
    let lore: string;
    for (let i = 0; i < 3; i++) [g] = put(g, "p1", snowIsland());
    for (let i = 3; i < 5; i++) [g] = put(g, "p1", island());
    [g, lore] = inHand(g, "p1", real("Graven Lore"));
    g = act(g, "p1", { type: "castSpell", cardId: lore });
    expect(g.cards[lore]!.snowSpentCast?.length).toBe(3);
    g = resolveAll(g);
    expect(cardSupport(real("Graven Lore")).level).toBe("full");
  });
});

describe("Dessus de la bibliothèque : cartes de neige", () => {
  const snowCreature = (name: string) => fakeCard(name, { typeLine: "Snow Creature — Elf", manaCost: "{1}", power: "1", toughness: "1" });
  const plain = (name: string) => fakeCard(name, { typeLine: "Creature — Elf", manaCost: "{1}", power: "1", toughness: "1" });

  it("Frost Augur : une carte de neige au dessus peut être révélée et mise en main, pas une autre", () => {
    for (const [top, inHandAfter] of [[snowCreature("Neige"), true], [plain("Normale"), false]] as const) {
      let g = toMain(newTestGame(2));
      let augur: string;
      [g, augur] = put(g, "p1", real("Frost Augur"));
      [g] = put(g, "p1", snowIsland());
      const [first] = stackLibrary(g, "p1", [top]);
      g = act(g, "p1", { type: "activateAbility", cardId: augur, index: 0 });
      g = resolveAll(g);
      const choice = choosing(g);
      if (inHandAfter) {
        expect(choice?.cardChoice).toMatchObject({ options: [first], min: 0, max: 1 });
        g = act(g, "p1", { type: "chooseCards", cardId: choice!.instanceId, cardIds: [first!] });
        g = resolveAll(g);
        expect(g.cards[first!]!.zone).toBe("hand");
      } else {
        expect(choice).toBeUndefined();
        expect(g.cards[first!]!.zone).toBe("library");
      }
    }
  });

  it("Glacial Revelation : les permanents de neige parmi les six cartes en main, le reste au cimetière", () => {
    let g = toMain(newTestGame(2));
    const top = stackLibrary(g, "p1", [snowCreature("S1"), plain("N1"), fakeCard("Neige-Terrain", { typeLine: "Basic Snow Land — Forest", manaCost: "" }), fakeCard("Éclair-Neige", { typeLine: "Snow Instant", manaCost: "{R}" }), plain("N2"), snowCreature("S2")]);
    let rev: string;
    for (let i = 0; i < 3; i++) [g] = put(g, "p1", snowIsland());
    [g] = put(g, "p1", fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)", manaCost: "" }));
    [g, rev] = inHand(g, "p1", real("Glacial Revelation"));
    g = act(g, "p1", { type: "castSpell", cardId: rev });
    g = resolveAll(g);
    const choice = choosing(g)!;
    expect(choice.cardChoice).toMatchObject({ options: [top[0], top[2], top[5]], min: 0, max: 3 });
    g = act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [top[0]!, top[5]!] });
    g = resolveAll(g);
    expect(g.cards[top[0]!]!.zone).toBe("hand");
    expect(g.cards[top[5]!]!.zone).toBe("hand");
    for (const id of [top[1]!, top[2]!, top[3]!, top[4]!]) expect(g.cards[id]!.zone).toBe("graveyard");
  });
});

describe("Blessing of Frost : marqueurs répartis selon le mana neige dépensé", () => {
  it("quatre mana neige = quatre marqueurs, attribués un par un, puis une carte par créature de force 4", () => {
    let g = toMain(newTestGame(2));
    const forest = (snow: boolean) => fakeCard(snow ? "Snow-Covered Forest" : "Forest", { typeLine: snow ? "Basic Snow Land — Forest" : "Basic Land — Forest", oracleText: "({T}: Add {G}.)", manaCost: "" });
    const bear = (n: string) => fakeCard(n, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}" });
    let a: string, b: string, blessing: string;
    [g, a] = put(g, "p1", bear("Ours A"));
    [g, b] = put(g, "p1", bear("Ours B"));
    for (let i = 0; i < 4; i++) [g] = put(g, "p1", forest(true));
    [g, blessing] = inHand(g, "p1", real("Blessing of Frost"));
    const handBefore = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "castSpell", cardId: blessing });
    expect(g.cards[blessing]!.snowSpentCast).toBe("GGGG");
    g = resolveAll(g);
    for (const pick of [a, a, b, b]) {
      const choice = choosing(g)!;
      expect(choice.cardChoice).toMatchObject({ options: [a, b], min: 1, max: 1 });
      g = act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [pick] });
      g = resolveAll(g);
    }
    expect(g.cards[a]!.counters["+1/+1"]).toBe(2);
    expect(g.cards[b]!.counters["+1/+1"]).toBe(2);
    // Deux créatures de force 4 : deux cartes piochées (la main perd le sort).
    expect(g.players.p1!.zones.hand.length).toBe(handBefore - 1 + 2);
  });
});

describe("Blood on the Snow : retour selon le mana neige dépensé", () => {
  it("mode 2 : détruit les planeswalkers, puis ramène une carte de valeur de mana au plus égale au mana neige dépensé", () => {
    let g = toMain(newTestGame(2));
    const swamp = (snow: boolean) => fakeCard(snow ? "Snow-Covered Swamp" : "Swamp", { typeLine: snow ? "Basic Snow Land — Swamp" : "Basic Land — Swamp", oracleText: "({T}: Add {B}.)", manaCost: "" });
    const creature = (n: string, mv: number) => fakeCard(n, { typeLine: "Creature — Bear", power: "1", toughness: "1", manaCost: `{${mv}}`, manaValue: mv });
    let walker: string, blood: string;
    g = structuredClone(g);
    walker = g.players.p1!.zones.library[5]!;
    setData(g, walker, fakeCard("Jace", { typeLine: "Legendary Planeswalker — Jace", loyalty: "3", manaCost: "{2}{U}", manaValue: 3 }));
    g = act(g, "p1", { type: "moveCard", cardId: walker, to: "battlefield", force: true });
    for (let i = 0; i < 3; i++) [g] = put(g, "p1", swamp(true));
    for (let i = 0; i < 3; i++) [g] = put(g, "p1", swamp(false));
    // Deux cartes au cimetière : valeur de mana 3 (ramenable) et 4 (trop chère).
    const gy = g.players.p1!.zones.library.slice(0, 2);
    setData(g, gy[0]!, creature("Petit", 3));
    setData(g, gy[1]!, creature("Grand", 4));
    for (const id of gy) g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
    [g, blood] = inHand(g, "p1", real("Blood on the Snow"));
    g = act(g, "p1", { type: "castSpell", cardId: blood });
    expect(g.cards[blood]!.snowSpentCast?.length).toBe(3);
    // Les modes se choisissent sur la pile (700.2) : le mode 2.
    for (let i = 0; i < 6 && g.cards[blood]!.zone === "stack" && !g.replacementChoice; i++) {
      const c = g.cards[blood]!;
      if (c.modes && !c.modes.chosen) g = act(g, "p1", { type: "chooseModes", cardId: blood, modes: [1] });
      else g = act(g, g.priority!.playerId, { type: "passPriority" });
    }
    // Le planeswalker détruit est lui aussi ramenable (valeur de mana 3) : le joueur choisit parmi deux cartes ; « Grand » (4) n'est pas proposée.
    const ask = g.replacementChoice!;
    expect(ask.options.map((o) => o.id).sort()).toEqual([gy[0]!, walker].sort());
    g = act(g, "p1", { type: "chooseReplacement", optionId: gy[0]! });
    g = resolveAll(g);
    expect(g.cards[walker]!.zone).toBe("graveyard");
    expect(g.cards[gy[0]!]!.zone).toBe("battlefield");
    expect(g.cards[gy[1]!]!.zone).toBe("graveyard");
  });
});

describe("Into the North : recherche d'un terrain de neige", () => {
  it("seul un terrain de neige peut être cherché, il arrive engagé", () => {
    let g = toMain(newTestGame(2));
    let north: string;
    [g] = put(g, "p1", snowIsland());
    [g] = put(g, "p1", fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)", manaCost: "" }));
    [g, north] = inHand(g, "p1", real("Into the North"));
    g = structuredClone(g);
    const lib = g.players.p1!.zones.library;
    setData(g, lib[3]!, fakeCard("Forêt", { typeLine: "Basic Land — Forest", manaCost: "" }));
    setData(g, lib[7]!, fakeCard("Forêt de neige", { typeLine: "Basic Snow Land — Forest", manaCost: "" }));
    g = act(g, "p1", { type: "castSpell", cardId: north });
    g = resolveAll(g);
    const choice = choosing(g)!;
    expect(choice.cardChoice!.options).toEqual([lib[7]!]);
    g = act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [lib[7]!] });
    g = resolveAll(g);
    expect(g.cards[lib[7]!]!.zone).toBe("battlefield");
    expect(g.cards[lib[7]!]!.tapped).toBe(true);
  });
});
