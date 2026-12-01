import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { isLegalTarget } from "../src/effects.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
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
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const toAttackers = (g: GameState) => act(g, "p1", { type: "nextStep", to: "declareAttackers" });
const anyCreature = { label: "créature", permanent: { types: ["creature"], notTypes: [] } };

describe("Fynn v2 : combat, bonus et statiques", () => {
  it("les sept cartes sont entièrement lues", () => {
    for (const name of ["Toski, Bearer of Secrets", "Saryth, the Viper's Fang", "Questing Beast", "Berserk", "Vines of Vastwood", "Pendelhaven"]) {
      expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
    }
  });

  it("Saryth : les autres créatures engagées ont le contact mortel, les dégagées la défense talismanique ; elle dégage une autre créature", () => {
    let g = toMain(newTestGame(2));
    let saryth: string, a: string, b: string;
    [g, saryth] = put(g, "p1", real("Saryth, the Viper's Fang"));
    [g, a] = put(g, "p1", creature("Engagée", 2));
    [g, b] = put(g, "p1", creature("Dégagée", 2));
    g = act(g, "p1", { type: "setTapped", cardIds: [a], tapped: true });
    expect(hasKeyword(g, g.cards[a]!, "Deathtouch")).toBe(true);
    expect(hasKeyword(g, g.cards[a]!, "Hexproof")).toBe(false);
    expect(hasKeyword(g, g.cards[b]!, "Hexproof")).toBe(true);
    expect(hasKeyword(g, g.cards[b]!, "Deathtouch")).toBe(false);
    // Pas Saryth elle-même (« Other »).
    expect(hasKeyword(g, g.cards[saryth]!, "Hexproof")).toBe(false);
    expect(isLegalTarget(g, anyCreature, { kind: "card", id: b }, "p2")).toBe(false);
    // « another target » : Saryth ne peut pas se dégager elle-même.
    g = mana(g, "p1", "G");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: saryth, index: 0, targets: [{ kind: "card", id: saryth }] })).toBeTruthy();
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: saryth, index: 0, targets: [{ kind: "card", id: a }] }));
    expect(g.cards[a]!.tapped).toBeFalsy();
    expect(hasKeyword(g, g.cards[a]!, "Deathtouch")).toBe(false);
    expect(hasKeyword(g, g.cards[a]!, "Hexproof")).toBe(true);
  });

  it("Questing Beast : ses blessures de combat ne sont pas prévenues, puis autant de blessures à un planeswalker du joueur", () => {
    let g = toMain(newTestGame(2));
    let beast: string, walker: string;
    [g, beast] = put(g, "p1", real("Questing Beast"));
    [g] = put(g, "p2", fakeCard("Bouclier", { typeLine: "Enchantment", oracleText: "Prevent all damage that would be dealt to you." }));
    let mine: string;
    [g, walker] = put(g, "p2", fakeCard("Arpenteur", { typeLine: "Legendary Planeswalker — Test", loyalty: "6" }));
    [g, mine] = put(g, "p1", fakeCard("Mon arpenteur", { typeLine: "Legendary Planeswalker — Autre", loyalty: "6" }));
    g = structuredClone(g);
    g.cards[walker]!.counters["loyalty"] = 6;
    g.cards[mine]!.counters["loyalty"] = 6;
    const life = g.players.p2!.life;
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: beast, defender: "p2" }] });
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(life - 4);
    // Une seule cible légale (le planeswalker de Bruno, pas celui d'Alice) : choisie d'office ; 4 blessures, 4 marqueurs de loyauté en moins.
    expect(g.cards[walker]!.counters["loyalty"]).toBe(2);
    expect(g.cards[mine]!.counters["loyalty"]).toBe(6);
  });

  it("Questing Beast : sans lui, la prévention s'applique toujours", () => {
    let g = toMain(newTestGame(2));
    let bear: string;
    [g, bear] = put(g, "p1", creature("Ours", 2));
    [g] = put(g, "p2", fakeCard("Bouclier", { typeLine: "Enchantment", oracleText: "Prevent all damage that would be dealt to you." }));
    const life = g.players.p2!.life;
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: bear, defender: "p2" }] });
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "combatDamage" }));
    expect(g.players.p2!.life).toBe(life);
  });

  it("Berserk : seulement avant les blessures de combat ; +X/+0 et piétinement ; détruite à la fin du tour si elle a attaqué", () => {
    let g = toMain(newTestGame(2));
    let bear: string, berserk: string, other: string, berserk2: string;
    [g, bear] = put(g, "p1", creature("Ours", 3));
    [g, other] = put(g, "p1", creature("Resté", 2));
    [g, berserk] = inHand(g, "p1", real("Berserk"));
    [g, berserk2] = inHand(g, "p1", real("Berserk"), 1);
    g = toAttackers(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: bear, defender: "p2" }] });
    g = mana(g, "p1", "GG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: berserk, targets: [{ kind: "card", id: bear }] }));
    expect(creatureStats(g, g.cards[bear]!)).toMatchObject({ power: 6, toughness: 2 });
    expect(hasKeyword(g, g.cards[bear]!, "Trample")).toBe(true);
    // Sur une créature qui n'attaque pas : pas détruite.
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: berserk2, targets: [{ kind: "card", id: other }] }));
    expect(creatureStats(g, g.cards[other]!).power).toBe(4);
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "combatDamage" }));
    expect(g.players.p2!.life).toBe(34);
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    let third: string;
    [g, third] = inHand(g, "p1", real("Berserk"));
    g = mana(g, "p1", "G");
    expect(refuse(g, "p1", { type: "castSpell", cardId: third, targets: [{ kind: "card", id: other }] })).toMatch(/avant l'étape des blessures de combat/);
    g = act(g, "p1", { type: "nextStep", to: "end" });
    // Deux capacités retardées d'Alice : elle choisit leur ordre.
    if (g.triggerOrder?.length) g = act(g, "p1", { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
    g = resolveAll(g);
    expect(g.cards[bear]!.zone).toBe("graveyard");
    expect(g.cards[other]!.zone).toBe("battlefield");
  });

  it("Vines of Vastwood : les adversaires du lanceur ne peuvent plus la cibler ; +4/+4 seulement avec le kicker", () => {
    let g = toMain(newTestGame(3));
    let bear: string, vines: string, vines2: string;
    [g, bear] = put(g, "p2", creature("Ours adverse", 2));
    [g, vines] = inHand(g, "p1", real("Vines of Vastwood"));
    [g, vines2] = inHand(g, "p1", real("Vines of Vastwood"), 1);
    g = mana(g, "p1", "G");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: vines, targets: [{ kind: "card", id: bear }] }));
    expect(creatureStats(g, g.cards[bear]!)).toMatchObject({ power: 2, toughness: 2 });
    // « your opponents » : ceux du lanceur (p2 et p3), même le contrôleur de la créature ; le lanceur peut encore la cibler.
    expect(isLegalTarget(g, anyCreature, { kind: "card", id: bear }, "p2")).toBe(false);
    expect(isLegalTarget(g, anyCreature, { kind: "card", id: bear }, "p3")).toBe(false);
    expect(isLegalTarget(g, anyCreature, { kind: "card", id: bear }, "p1")).toBe(true);
    g = mana(g, "p1", "GG");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: vines2, kicked: true, targets: [{ kind: "card", id: bear }] }));
    expect(creatureStats(g, g.cards[bear]!)).toMatchObject({ power: 6, toughness: 6 });
    g = endTurn(g, "p1");
    expect(isLegalTarget(g, anyCreature, { kind: "card", id: bear }, "p3")).toBe(true);
    expect(creatureStats(g, g.cards[bear]!)).toMatchObject({ power: 2, toughness: 2 });
  });

  it("Pendelhaven : seulement une créature 1/1, qui gagne +1/+2", () => {
    let g = toMain(newTestGame(2));
    let land: string, small: string, big: string;
    [g, land] = put(g, "p1", real("Pendelhaven"));
    [g, small] = put(g, "p1", creature("Petit", 1, ["G"], { power: "1", toughness: "1" }));
    [g, big] = put(g, "p1", creature("Gros", 2));
    expect(refuse(g, "p1", { type: "activateAbility", cardId: land, index: 0, targets: [{ kind: "card", id: big }] })).toBeTruthy();
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: land, index: 0, targets: [{ kind: "card", id: small }] }));
    expect(creatureStats(g, g.cards[small]!)).toMatchObject({ power: 2, toughness: 3 });
  });
});
