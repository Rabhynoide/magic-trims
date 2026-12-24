import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { isLegalTarget } from "../src/effects.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./fynn-v2-oracle.json" with { type: "json" };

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

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string | null; toughness?: string | null; colors?: string[]; keywords?: string[] };

/** Une carte du deck Fynn v2, avec son texte Oracle exact. */
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    colors: c.colors ?? [],
    keywords: c.keywords ?? [],
    ...(c.power ? { power: c.power, toughness: c.toughness ?? undefined } : {}),
  });
}

/** Met une carte de la main sur le champ de bataille (sans mal d'invocation). */
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

/** Donne à une carte de la main les données voulues (elle reste en main). */
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

/** Remplace les cartes du dessus de la bibliothèque par celles voulues. */
function library(g: GameState, playerId: string, cards: CardData[]): [GameState, string[]] {
  g = structuredClone(g);
  const ids = g.players[playerId]!.zones.library.slice(0, cards.length);
  ids.forEach((id, i) => (g.cardData[g.cards[id]!.cardId] = { ...cards[i]!, id: g.cards[id]!.cardId }));
  return [g, ids];
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
}

function resolveAll(g: GameState, max = 100): GameState {
  // S'arrête aussi sur une capacité qui attend ses cibles.
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) {
    if (g.stack.some((id) => g.cards[id]!.cardChoice || g.cards[id]!.ability?.needsTargets)) break;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}

const creature = (name: string, power: number, colors: string[] = ["G"], extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Beast", manaValue: 2, manaCost: "{2}", power: String(power), toughness: "2", colors, ...extra });
const pending = (g: GameState) => g.stack.find((id) => g.cards[id]!.cardChoice);
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const toAttackers = (g: GameState) => act(g, "p1", { type: "nextStep", to: "declareAttackers" });

describe("Fynn v2 : coûts alternatifs, mana de la main, lancer gratuit", () => {
  it("les quatre cartes sont entièrement lues", () => {
    for (const name of ["Force of Vigor", "Invigorate", "Elvish Spirit Guide", "Rishkar's Expertise"]) {
      expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
    }
  });

  it("Force of Vigor : hors de son tour, en exilant une carte verte ; jusqu'à deux artefacts et/ou enchantements", () => {
    let g = toMain(newTestGame(2));
    let art: string, ench: string, bear: string;
    [g, art] = put(g, "p2", fakeCard("Relique", { typeLine: "Artifact" }));
    [g, ench] = put(g, "p2", fakeCard("Glyphe", { typeLine: "Enchantment" }));
    [g, bear] = put(g, "p2", creature("Ours", 2));
    let force: string, green: string, red: string;
    [g, force] = inHand(g, "p1", real("Force of Vigor"));
    [g, green] = inHand(g, "p1", creature("Vert", 2), 1);
    [g, red] = inHand(g, "p1", creature("Rouge", 2, ["R"]), 2);
    const targets = [{ kind: "card" as const, id: art }, { kind: "card" as const, id: ench }];
    // Pendant son propre tour : pas de coût alternatif.
    expect(refuse(g, "p1", { type: "castSpell", cardId: force, alternative: true, evokeExile: green, targets })).toMatch(/pendant ton tour/);
    expect(refuse(g, "p1", { type: "castSpell", cardId: force, targets: [{ kind: "card", id: bear }] })).toBeTruthy();
    g = endTurn(g, "p1");
    expect(g.turn.activePlayerId).toBe("p2");
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    expect(refuse(g, "p1", { type: "castSpell", cardId: force, alternative: true, evokeExile: red, targets })).toMatch(/verte/);
    g = act(g, "p1", { type: "castSpell", cardId: force, alternative: true, evokeExile: green, targets });
    expect(g.cards[green]!.zone).toBe("exile");
    g = resolveAll(g);
    expect(g.cards[art]!.zone).toBe("graveyard");
    expect(g.cards[ench]!.zone).toBe("graveyard");
  });

  it("Invigorate : sans Forêt, pas de coût alternatif ; avec une Forêt, l'adversaire gagne 3 PV et la créature +4/+4", () => {
    let g = toMain(newTestGame(2));
    let bear: string, inv: string;
    [g, bear] = put(g, "p1", creature("Ours", 2));
    [g, inv] = inHand(g, "p1", real("Invigorate"));
    expect(refuse(g, "p1", { type: "castSpell", cardId: inv, alternative: true, targets: [{ kind: "card", id: bear }] })).toMatch(/Forêt|Forest/);
    [g] = put(g, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest" }), 1);
    const life = g.players.p2!.life;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: inv, alternative: true, targets: [{ kind: "card", id: bear }] }));
    expect(g.players.p2!.life).toBe(life + 3);
    expect(creatureStats(g, g.cards[bear]!)).toMatchObject({ power: 6, toughness: 6 });
  });

  it("Invigorate à trois joueurs : il faut choisir l'adversaire", () => {
    let g = toMain(newTestGame(3));
    let bear: string, inv: string;
    [g, bear] = put(g, "p1", creature("Ours", 2));
    [g] = put(g, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest" }));
    [g, inv] = inHand(g, "p1", real("Invigorate"));
    expect(refuse(g, "p1", { type: "castSpell", cardId: inv, alternative: true, targets: [{ kind: "card", id: bear }] })).toMatch(/Choisis l'adversaire/);
    const life = g.players.p3!.life;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: inv, alternative: true, lifeOpponent: "p3", targets: [{ kind: "card", id: bear }] }));
    expect(g.players.p3!.life).toBe(life + 3);
  });

  it("Invigorate : coût refusé si l'adversaire ne peut pas gagner de PV (119.7)", () => {
    let g = toMain(newTestGame(2));
    let bear: string, inv: string;
    [g, bear] = put(g, "p1", creature("Ours", 2));
    [g] = put(g, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest" }));
    [g] = put(g, "p1", fakeCard("Sulfurique", { typeLine: "Enchantment", oracleText: "Your opponents can't gain life." }));
    [g, inv] = inHand(g, "p1", real("Invigorate"));
    expect(refuse(g, "p1", { type: "castSpell", cardId: inv, alternative: true, targets: [{ kind: "card", id: bear }] })).toMatch(/ne peut pas gagner/);
    expect(g.cards[inv]!.zone).toBe("hand");
  });

  it("Elvish Spirit Guide : exilée de la main pour {G}, à tout moment", () => {
    let g = toMain(newTestGame(2));
    let guide: string;
    [g, guide] = inHand(g, "p1", real("Elvish Spirit Guide"));
    g = act(g, "p1", { type: "activateAbility", cardId: guide, index: 0 });
    expect(g.cards[guide]!.zone).toBe("exile");
    expect(g.players.p1!.manaPool.G).toBe(1);
    expect(g.log.some((l) => /en l'exilant de sa main/.test(l.message))).toBe(true);
  });

  it("Rishkar's Expertise : pioche selon la plus grande force, puis lance gratuitement un sort de valeur de mana 5 ou moins", () => {
    let g = toMain(newTestGame(2));
    let rishkar: string, big: string, cheap: string;
    [g] = put(g, "p1", creature("Costaud", 4));
    [g, rishkar] = inHand(g, "p1", real("Rishkar's Expertise"));
    [g, big] = inHand(g, "p1", fakeCard("Gros", { typeLine: "Creature — Wurm", manaValue: 7, manaCost: "{7}", power: "7", toughness: "7" }), 1);
    [g, cheap] = inHand(g, "p1", fakeCard("Moyen", { typeLine: "Creature — Bear", manaValue: 5, manaCost: "{5}", power: "5", toughness: "5" }), 2);
    const hand = g.players.p1!.zones.hand.length;
    g = mana(g, "p1", "GGGGGG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: rishkar }));
    // 4 cartes piochées avant le choix.
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1 + 4);
    const top = g.cards[pending(g)!]!;
    expect(top.cardChoice?.options).toContain(cheap);
    expect(top.cardChoice?.options).not.toContain(big);
    g = act(g, "p1", { type: "chooseCards", cardId: top.instanceId, cardIds: [cheap] });
    expect(g.pendingCast?.cardId).toBe(cheap);
    expect(refuse(g, "p1", { type: "castSpell", cardId: big })).toBeTruthy();
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: cheap }));
    expect(g.cards[cheap]!.zone).toBe("battlefield");
    expect(g.players.p1!.manaPool.G ?? 0).toBe(0);
  });

  it("608.2g : les capacités déclenchées pendant la résolution de Rishkar's Expertise vont sur la pile après le sort lancé gratuitement (603.3)", () => {
    let g = toMain(newTestGame(2));
    let rishkar: string, cheap: string;
    [g] = put(g, "p1", creature("Costaud", 2));
    [g] = put(g, "p1", fakeCard("Bibliothécaire", { typeLine: "Enchantment", oracleText: "Whenever you draw a card, you gain 1 life." }));
    [g, rishkar] = inHand(g, "p1", real("Rishkar's Expertise"));
    [g, cheap] = inHand(g, "p1", fakeCard("Moyen", { typeLine: "Sorcery", manaValue: 1, manaCost: "{1}", oracleText: "Draw a card." }), 1);
    g = mana(g, "p1", "GGGGGG");
    g = act(g, "p1", { type: "castSpell", cardId: rishkar });
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    const top = g.cards[pending(g)!]!;
    g = act(g, "p1", { type: "chooseCards", cardId: top.instanceId, cardIds: [cheap] });
    // La résolution n'est pas finie : les deux pioches ont déclenché, mais personne ne va recevoir la priorité.
    expect(g.stack.filter((id) => g.cards[id]!.ability)).toHaveLength(0);
    g = act(g, "p1", { type: "castSpell", cardId: cheap });
    const triggers = g.stack.filter((id) => g.cards[id]!.ability);
    expect(triggers).toHaveLength(2);
    // Le sort est sous les deux capacités de pioche : elles se résolvent d'abord.
    expect(g.stack).toEqual([cheap, ...triggers]);
  });
});
