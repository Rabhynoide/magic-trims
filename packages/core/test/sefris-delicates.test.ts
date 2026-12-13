import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { abilitiesOf } from "../src/triggers.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./sefris-delicates-oracle.json" with { type: "json" };

// Deck Sefris of the Hidden Ways : les quatre cartes délicates (copies, remplacement vers l'exil, donjon), avec leur texte Oracle exact.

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
type OracleCard = { name: string; typeLine: string; oracleText: string; manaCost: string; manaValue: number; power?: string | null; toughness?: string | null };
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost, manaValue: c.manaValue, ...(c.power ? { power: c.power, toughness: c.toughness! } : {}) });
}
const shock = () => fakeCard("Shock", { typeLine: "Instant", oracleText: "Shock deals 2 damage to any target.", manaCost: "{R}", manaValue: 1 });
const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2 });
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
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !g.replacementChoice && !g.pendingCast && !g.stack.some((id) => g.cards[id]?.cardChoice || g.cards[id]?.newTargets || g.cards[id]?.ability?.needsTargets); i++) {
    if (g.triggerOrder?.length) g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
    else g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
function abilityIndex(g: GameState, cardId: string, part: string): number {
  const i = abilitiesOf(g.cardData[g.cards[cardId]!.cardId], g.cards[cardId]!.faceIndex).activated.findIndex((a) => a.text.includes(part));
  if (i < 0) throw new Error(`Capacité introuvable : ${part}`);
  return i;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const name = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;

describe("Sefris : cartes délicates", () => {
  it("les quatre cartes sont entièrement gérées", () => {
    for (const c of deck as OracleCard[]) expect(cardSupport(real(c.name)), c.name).toEqual({ level: "full", unknown: [] });
  });
});

describe("White Plume Adventurer", () => {
  /** p1 contrôle l'Aventurier et deux Ours engagés ; on va jusqu'à l'entretien de p2. */
  function setup(completed: boolean): { g: GameState; a: string; b: string; w: string } {
    let g = toMain(newTestGame(2));
    let a: string, b: string, w: string;
    [g, w] = put(g, "p1", real("White Plume Adventurer"));
    [g, a] = put(g, "p1", bear("Ours A"));
    [g, b] = put(g, "p1", bear("Ours B"));
    g = act(g, "p1", { type: "setTapped", cardIds: [a, b, w], tapped: true });
    if (completed) g.players.p1!.completedDungeons = ["Lost Mine of Phandelver"];
    // L'arrivée donne l'initiative (Undercity) : on vide la pile avant de passer le tour.
    g = resolveAll(g);
    g = endTurn(g, "p1");
    // Le dégagement de p2 ne touche pas les créatures de p1 : on avance jusqu'à l'entretien de p2.
    for (let i = 0; i < 5 && g.turn.step !== "upkeep" && g.stack.length === 0; i++) g = act(g, "p2", { type: "nextStep" });
    return { g, a, b, w };
  }

  it("à l'entretien d'un adversaire, son contrôleur choisit une créature à dégager", () => {
    let { g, a, b, w } = setup(false);
    expect(g.turn.activePlayerId).toBe("p2");
    g = resolveAll(g);
    const trig = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
    expect(trig, "le choix de la créature est demandé").toBeDefined();
    expect(trig!.cardChoice!.options).toEqual(expect.arrayContaining([a, b, w]));
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: trig!.instanceId, cardIds: [b] }));
    expect(g.cards[b]!.tapped).toBe(false);
    expect(g.cards[a]!.tapped).toBe(true);
    expect(g.cards[w]!.tapped).toBe(true);
  });

  it("donjon terminé : toutes ses créatures se dégagent à la place, sans choix", () => {
    let { g, a, b, w } = setup(true);
    g = resolveAll(g);
    expect(g.stack.some((id) => g.cards[id]!.cardChoice)).toBe(false);
    for (const id of [a, b, w]) expect(g.cards[id]!.tapped).toBe(false);
  });
});

describe("Kitsa, Otterball Elite", () => {
  it("copie un éphémère qu'on contrôle, seulement si sa force est de 3 ou plus ; nouvelle cible au choix", () => {
    let g = toMain(newTestGame(2));
    let kitsa: string, spell: string;
    [g, kitsa] = put(g, "p1", real("Kitsa, Otterball Elite"));
    [g, spell] = inHand(g, "p1", shock());
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] });
    const idx = abilityIndex(g, kitsa, "Copy target");
    g = mana(g, "p1", "CC");
    // Force 1 : la prouesse du Shock est encore sur la pile.
    expect(creatureStats(g, g.cards[kitsa]!).power).toBeLessThan(3);
    refuse(g, "p1", { type: "activateAbility", cardId: kitsa, index: idx, targets: [{ kind: "card", id: spell }] });
    g = act(g, "p1", { type: "adjustCardCounter", cardId: kitsa, kind: "+1/+1", delta: 2 });
    expect(creatureStats(g, g.cards[kitsa]!).power).toBeGreaterThanOrEqual(3);
    g = act(g, "p1", { type: "activateAbility", cardId: kitsa, index: idx, targets: [{ kind: "card", id: spell }] });
    g = resolveAll(g);
    const copy = g.stack.find((id) => g.cards[id]!.newTargets);
    if (copy) g = act(g, "p1", { type: "chooseTargets", cardId: copy, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    expect(g.players.p2!.life).toBe(36);
  });
});

describe("Likeness Looter", () => {
  it("devient une copie d'une carte de créature de son cimetière de valeur de mana X, avec le vol et cette capacité", () => {
    let g = toMain(newTestGame(2));
    let looter: string, gy: string;
    [g, looter] = put(g, "p1", real("Likeness Looter"));
    [g, gy] = inHand(g, "p1", bear("Ours du cimetière"));
    g = act(g, "p1", { type: "moveCard", cardId: gy, to: "graveyard", force: true });
    gy = g.players.p1!.zones.graveyard.at(-1)!;
    const idx = abilityIndex(g, looter, "becomes a copy");
    g = mana(g, "p1", "C");
    // X = 1 : la cible doit avoir une valeur de mana de 1 (refusé).
    refuse(g, "p1", { type: "activateAbility", cardId: looter, index: idx, x: 1, targets: [{ kind: "card", id: gy }] });
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "activateAbility", cardId: looter, index: idx, x: 2, targets: [{ kind: "card", id: gy }] });
    g = resolveAll(g);
    expect(name(g, looter)).toBe("Ours du cimetière");
    expect(creatureStats(g, g.cards[looter]!)).toMatchObject({ power: 2, toughness: 2 });
    expect(hasKeyword(g, g.cards[looter]!, "Flying")).toBe(true);
    expect(abilitiesOf(g.cardData[g.cards[looter]!.cardId], 0).activated.some((a) => /becomes a copy/.test(a.text))).toBe(true);
    // La carte copiée reste dans le cimetière.
    expect(g.cards[gy]!.zone).toBe("graveyard");
    // La copie dure : elle est toujours là au tour suivant.
    g = endTurn(g, "p1");
    expect(name(g, looter)).toBe("Ours du cimetière");
  });

  it("copie de Selfless Savior sacrifiée pour son coût : la capacité copiée se résout quand même (113.7a, #719)", () => {
    let g = toMain(newTestGame(2));
    let looter: string, gy: string, other: string;
    const savior = fakeCard("Selfless Savior", { typeLine: "Creature — Dog", manaCost: "{W}", manaValue: 1, power: "1", toughness: "1", oracleText: 'Sacrifice this creature: Another target creature you control gains indestructible until end of turn. (Damage and effects that say "destroy" don\'t destroy it.)' });
    [g, looter] = put(g, "p1", real("Likeness Looter"));
    [g, other] = put(g, "p1", bear("Ours protégé"));
    [g, gy] = inHand(g, "p1", savior);
    g = act(g, "p1", { type: "moveCard", cardId: gy, to: "graveyard", force: true });
    gy = g.players.p1!.zones.graveyard.at(-1)!;
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "activateAbility", cardId: looter, index: abilityIndex(g, looter, "becomes a copy"), x: 1, targets: [{ kind: "card", id: gy }] });
    g = resolveAll(g);
    expect(name(g, looter)).toBe("Selfless Savior");
    // Sacrifiée pour le coût, la copie redevient Likeness Looter au cimetière (400.7) ; la capacité sur la pile reste celle de Selfless Savior.
    g = act(g, "p1", { type: "activateAbility", cardId: looter, index: abilityIndex(g, looter, "Sacrifice this creature"), targets: [{ kind: "card", id: other }] });
    expect(g.cards[looter]?.zone ?? "parti").not.toBe("battlefield");
    g = resolveAll(g);
    expect(hasKeyword(g, g.cards[other]!, "Indestructible")).toBe(true);
  });

  it("copie d'une créature à « When this creature dies » : la capacité se déclenche à sa mort (603.10a)", () => {
    let g = toMain(newTestGame(2));
    let looter: string, gy: string, spell: string;
    const dier = fakeCard("Mourant", { typeLine: "Creature — Human", manaCost: "{1}", manaValue: 1, power: "1", toughness: "1", oracleText: "When this creature dies, you gain 3 life." });
    [g, looter] = put(g, "p1", real("Likeness Looter"));
    [g, gy] = inHand(g, "p1", dier);
    g = act(g, "p1", { type: "moveCard", cardId: gy, to: "graveyard", force: true });
    gy = g.players.p1!.zones.graveyard.at(-1)!;
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "activateAbility", cardId: looter, index: abilityIndex(g, looter, "becomes a copy"), x: 1, targets: [{ kind: "card", id: gy }] });
    g = resolveAll(g);
    const life = g.players.p1!.life;
    [g, spell] = inHand(g, "p1", shock());
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: looter }] });
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 3);
  });

  it("seulement en rythme de rituel", () => {
    let g = toMain(newTestGame(2));
    let looter: string, gy: string, spell: string;
    [g, looter] = put(g, "p1", real("Likeness Looter"));
    [g, gy] = inHand(g, "p1", bear());
    g = act(g, "p1", { type: "moveCard", cardId: gy, to: "graveyard", force: true });
    gy = g.players.p1!.zones.graveyard.at(-1)!;
    [g, spell] = inHand(g, "p1", shock());
    g = mana(g, "p1", "RCC");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }] });
    refuse(g, "p1", { type: "activateAbility", cardId: looter, index: abilityIndex(g, looter, "becomes a copy"), x: 2, targets: [{ kind: "card", id: gy }] });
  });
});

describe("Dauthi Voidwalker", () => {
  it("une carte d'un adversaire qui irait au cimetière est exilée avec un marqueur void ; les siennes vont au cimetière", () => {
    let g = toMain(newTestGame(2));
    let theirs: string, spell: string;
    [g] = put(g, "p1", real("Dauthi Voidwalker"));
    [g, theirs] = put(g, "p2", bear("Ours de p2"));
    [g, spell] = inHand(g, "p1", shock());
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: theirs }] });
    g = resolveAll(g);
    const exiled = Object.values(g.cards).find((c) => c.zone === "exile" && g.cardData[c.cardId]!.name === "Ours de p2");
    expect(exiled, "l'Ours de p2 est exilé").toBeDefined();
    expect(exiled!.counters.void).toBe(1);
    // Le Shock de p1 (son propriétaire) va au cimetière.
    expect(g.players.p1!.zones.graveyard.some((id) => g.cardData[g.cards[id]!.cardId]!.name === "Shock")).toBe(true);
    // Une carte d'un adversaire défaussée de sa main est aussi exilée.
    const hand = g.players.p2!.zones.hand[0]!;
    g = act(g, "p2", { type: "moveCard", cardId: hand, to: "graveyard", force: true });
    expect(g.players.p2!.zones.graveyard).toHaveLength(0);
    expect(g.cards[hand]?.zone ?? Object.values(g.cards).find((c) => c.zone === "exile" && c.counters.void && c.ownerId === "p2" && c.instanceId !== exiled!.instanceId)?.zone).toBe("exile");
  });

  it("{T}, sacrifice : jouer ce tour sans payer son coût une carte exilée d'un adversaire avec un marqueur void", () => {
    let g = toMain(newTestGame(2));
    let dauthi: string, theirs: string, spell: string;
    [g, dauthi] = put(g, "p1", real("Dauthi Voidwalker"));
    [g, theirs] = put(g, "p2", bear("Ours de p2"));
    [g, spell] = inHand(g, "p1", shock());
    g = mana(g, "p1", "R");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: theirs }] });
    g = resolveAll(g);
    const exiled = Object.values(g.cards).find((c) => c.zone === "exile" && (c.counters.void ?? 0) > 0)!;
    g = act(g, "p1", { type: "activateAbility", cardId: dauthi, index: abilityIndex(g, dauthi, "Sacrifice this creature") });
    g = resolveAll(g);
    expect(g.cards[exiled.instanceId]!.castPermission).toMatchObject({ free: true, caster: "p1" });
    // Lancée sans mana : elle arrive sous le contrôle de p1.
    g = act(g, "p1", { type: "castSpell", cardId: exiled.instanceId, targets: [] });
    g = resolveAll(g);
    const bearNow = g.players.p1!.zones.battlefield.find((id) => g.cardData[g.cards[id]!.cardId]!.name === "Ours de p2");
    expect(bearNow).toBeDefined();
    expect(g.cards[bearNow!]!.ownerId).toBe("p2");
  });

  it("sans carte marquée, la capacité ne donne rien", () => {
    let g = toMain(newTestGame(2));
    let dauthi: string;
    [g, dauthi] = put(g, "p1", real("Dauthi Voidwalker"));
    g = act(g, "p1", { type: "activateAbility", cardId: dauthi, index: abilityIndex(g, dauthi, "Sacrifice this creature") });
    g = resolveAll(g);
    expect(Object.values(g.cards).some((c) => c.castPermission)).toBe(false);
  });
});
