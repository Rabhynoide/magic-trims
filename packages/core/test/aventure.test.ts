import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport } from "../src/effects.js";
import { copySpellOnStack } from "../src/reducer.js";
import { applyAction } from "./preparation.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Cartes à aventure (715) : un sort lancé comme une Aventure qui se résout est exilé, puis la créature
// (seulement elle) peut être lancée depuis l'exil tant que la carte y reste (715.3d).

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

type PreconCard = { t: string; o?: string; f?: { n: string; t: string; o: string }[] };
const cards = (precons as unknown as { cards: Record<string, PreconCard> }).cards;

/** Une carte à aventure avec son texte Oracle exact (préconstruits) ; les coûts de mana sont ceux de la carte imprimée. */
function adventurer(name: string, costs: [string, string], extra: Partial<CardData> = {}): CardData {
  const c = cards[name];
  if (!c?.f) throw new Error(`Carte absente : ${name}`);
  const mv = (cost: string) => [...cost.matchAll(/\{([^}]+)\}/g)].reduce((n, m) => n + (/^\d+$/.test(m[1]!) ? parseInt(m[1]!, 10) : 1), 0);
  return fakeCard(name, {
    typeLine: c.t,
    oracleText: c.f.map((f) => f.o).join("\n//\n"),
    manaCost: costs[0],
    manaValue: mv(costs[0]),
    faces: c.f.map((f, i) => ({ name: f.n, typeLine: f.t, oracleText: f.o, manaCost: costs[i]! })),
    ...extra,
  });
}

function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return [g, id];
}
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
/** Passe la priorité jusqu'à ce que le sort ait quitté la pile, en prenant la première carte proposée par une recherche. */
function resolveSpell(g: GameState, spellId: string): GameState {
  for (let i = 0; i < 30 && g.cards[spellId]?.zone === "stack"; i++) {
    const asking = Object.values(g.cards).find((c) => c.cardChoice);
    if (asking) g = act(g, asking.cardChoice!.playerId ?? asking.controllerId, { type: "chooseCards", cardId: asking.instanceId, cardIds: asking.cardChoice!.options.slice(0, Math.max(asking.cardChoice!.min, 1)) });
    else g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });

const beanstalk = () => adventurer("Beanstalk Giant // Fertile Footsteps", ["{6}{G}", "{2}{G}"], { colors: ["G"] });
const rider = () => adventurer("Murderous Rider // Swift End", ["{1}{B}{B}", "{1}{B}{B}"], { colors: ["B"], power: "2", toughness: "3" });
const sprite = () => adventurer("Hypnotic Sprite // Mesmeric Glare", ["{U}{U}", "{2}{U}"], { colors: ["U"], power: "1", toughness: "3" });

describe("Cartes à aventure : exil à la résolution (715.3d)", () => {
  it("Géant de tige de haricot : Pas fertiles résolu part en exil, puis la créature se lance depuis l'exil", () => {
    let g = toMain(newTestGame(2));
    // Une forêt en jeu : le géant (force et endurance = nombre de terrains) survit en arrivant.
    [g] = put(g, "p1", fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)", manaCost: "", manaValue: 0 }), 1);
    let giant: string;
    [g, giant] = inHand(g, "p1", beanstalk());
    g = mana(g, "p1", "CCG");
    g = act(g, "p1", { type: "castSpell", cardId: giant, face: 1 });
    expect(g.cards[giant]!.zone).toBe("stack");
    g = resolveSpell(g, giant);
    expect(g.cards[giant]!.zone).toBe("exile");
    expect(g.cards[giant]!.castPermission).toMatchObject({ castFace: 0, free: false, caster: "p1" });
    expect(g.log.some((l) => /exilé/i.test(l.message) && /aventure/i.test(l.message))).toBe(true);

    // L'Aventure ne se relance pas depuis l'exil.
    g = mana(g, "p1", "CCCCCCG");
    expect(refuse(g, "p1", { type: "castSpell", cardId: giant, face: 1 })).toMatch(/créature|aventure/i);
    // La créature, si, pour son coût de mana (la permission dure tant que la carte reste exilée, même au tour suivant).
    g = act(g, "p1", { type: "castSpell", cardId: giant });
    expect(g.cards[giant]!.zone).toBe("stack");
    expect(g.cards[giant]!.faceIndex).toBe(0);
    expect(g.players.p1!.manaPool.C + g.players.p1!.manaPool.G).toBe(0);
    g = resolveSpell(g, giant);
    expect(g.cards[giant]!.zone).toBe("battlefield");
    expect(g.cards[giant]!.castPermission).toBeUndefined();
  });

  it("la permission ne s'arrête pas à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let giant: string;
    [g, giant] = inHand(g, "p1", beanstalk());
    g = mana(g, "p1", "CCG");
    g = act(g, "p1", { type: "castSpell", cardId: giant, face: 1 });
    g = resolveSpell(g, giant);
    g = structuredClone(g);
    g.turn.number += 2;
    g = mana(g, "p1", "CCCCCCG");
    g = act(g, "p1", { type: "castSpell", cardId: giant });
    expect(g.cards[giant]!.zone).toBe("stack");
  });

  it("une copie du sort d'aventure ne donne aucune permission (715.3c) ; la carte, si", () => {
    let g = toMain(newTestGame(2));
    let giant: string;
    [g, giant] = inHand(g, "p1", beanstalk());
    g = mana(g, "p1", "CCG");
    g = act(g, "p1", { type: "castSpell", cardId: giant, face: 1 });
    g = structuredClone(g);
    const copy = copySpellOnStack(g, g.cards[giant]!, "p1").instanceId;
    g = resolveSpell(g, copy);
    expect(g.cards[copy]?.zone === "exile" && g.cards[copy]?.castPermission).toBeFalsy();
    expect(Object.values(g.cards).filter((c) => c.zone === "exile" && c.castPermission)).toHaveLength(0);
    g = resolveSpell(g, giant);
    expect(g.cards[giant]!.zone).toBe("exile");
    expect(g.cards[giant]!.castPermission?.reason).toBe("aventure");
  });

  it("une créature lancée normalement depuis la main n'est pas concernée", () => {
    let g = toMain(newTestGame(2));
    let s: string;
    [g, s] = inHand(g, "p1", sprite());
    g = mana(g, "p1", "UU");
    g = act(g, "p1", { type: "castSpell", cardId: s });
    g = resolveSpell(g, s);
    expect(g.cards[s]!.zone).toBe("battlefield");
  });

  it("un sort d'aventure contrecarré va au cimetière, sans permission", () => {
    let g = toMain(newTestGame(2));
    let giant: string;
    [g, giant] = inHand(g, "p1", beanstalk());
    g = mana(g, "p1", "CCG");
    g = act(g, "p1", { type: "castSpell", cardId: giant, face: 1 });
    // L'adversaire contrecarre avec un contresort ordinaire.
    let cancel: string;
    [g, cancel] = inHand(g, "p2", fakeCard("Contresort", { typeLine: "Instant", oracleText: "Counter target spell.", manaCost: "{U}", colors: ["U"] }));
    g = act(g, "p1", { type: "passPriority" });
    g = mana(g, "p2", "U");
    g = act(g, "p2", { type: "castSpell", cardId: cancel, targets: [{ kind: "card", id: giant }] });
    g = resolveSpell(g, cancel);
    expect(g.cards[giant]!.zone).toBe("graveyard");
    expect(g.cards[giant]!.castPermission).toBeUndefined();
  });

  it("un sort d'aventure sans cible légale à la résolution va au cimetière (608.2b)", () => {
    let g = toMain(newTestGame(2));
    let victim: string;
    [g, victim] = put(g, "p2", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }));
    let r: string;
    [g, r] = inHand(g, "p1", rider());
    g = mana(g, "p1", "CBB");
    g = act(g, "p1", { type: "castSpell", cardId: r, face: 1, targets: [{ kind: "card", id: victim }] });
    g = act(g, "p2", { type: "moveCard", cardId: victim, to: "graveyard", force: true });
    g = resolveSpell(g, r);
    expect(g.cards[r]!.zone).toBe("graveyard");
    expect(g.cards[r]!.castPermission).toBeUndefined();
  });

  it("Swift End résolu : Murderous Rider part en exil et se lance depuis l'exil", () => {
    let g = toMain(newTestGame(2));
    let victim: string;
    [g, victim] = put(g, "p2", fakeCard("Ours", { typeLine: "Creature — Bear", power: "2", toughness: "2" }));
    let r: string;
    [g, r] = inHand(g, "p1", rider());
    g = mana(g, "p1", "CBB");
    g = act(g, "p1", { type: "castSpell", cardId: r, face: 1, targets: [{ kind: "card", id: victim }] });
    g = resolveSpell(g, r);
    expect(g.cards[victim]!.zone).toBe("graveyard");
    expect(g.cards[r]!.zone).toBe("exile");
    g = mana(g, "p1", "CBB");
    g = act(g, "p1", { type: "castSpell", cardId: r });
    g = resolveSpell(g, r);
    expect(g.cards[r]!.zone).toBe("battlefield");
  });
});

describe("Cartes à aventure des préconstruits : niveau de support", () => {
  const all = Object.entries(cards).filter(([, c]) => c.f?.some((f) => /\bAdventure\b/.test(f.t)));
  it("toutes les cartes à aventure sont repérées", () => {
    expect(all.length).toBeGreaterThanOrEqual(20);
  });
  it("le rappel « (Then exile this card. You may cast the creature later from exile.) » n'est jamais une phrase non reconnue", () => {
    for (const [name, c] of all) {
      const data = fakeCard(name, { typeLine: c.t, oracleText: "", faces: c.f!.map((f) => ({ name: f.n, typeLine: f.t, oracleText: f.o, manaCost: "{1}" })) });
      expect(cardSupport(data).unknown.join(" "), name).not.toMatch(/exile this card|cast the creature later/i);
    }
    expect(cardSupport(adventurer("Beanstalk Giant // Fertile Footsteps", ["{6}{G}", "{2}{G}"]))).toMatchObject({ level: "full" });
  });
});
