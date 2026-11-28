import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport } from "../src/effects.js";
import { abilitiesOf } from "../src/triggers.js";
import { applyAction } from "../src/reducer.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import deck from "./wakanda-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; manaValue?: number; power?: string; toughness?: string; colors?: string[] };

/** Une carte du deck Wakanda Forever, avec son texte Oracle exact. */
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    manaValue: c.manaValue ?? 0,
    colors: c.colors ?? [],
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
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

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}


function toGraveyard(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard", force: true });
  return [g, id];
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const trinket = (name: string) => fakeCard(name, { typeLine: "Artifact", manaCost: "{1}", manaValue: 1, colors: [] });
const legend = (name: string) => fakeCard(name, { typeLine: "Legendary Creature — Human", power: "3", toughness: "3", manaCost: "{2}{W}", manaValue: 3, colors: ["W"] });
const bear = (name: string) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2, colors: ["G"] });
const forest = fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)", manaCost: "", manaValue: 0, colors: [] });
const abilityIndex = (card: CardData, zone: string) => abilitiesOf(card).activated.findIndex((a) => a.zone === zone);

describe("Wakanda : retour depuis le cimetière", () => {
  it("les six cartes de la famille sont lues (hors copie d'Ancestral Communion et meule de T'Chaka)", () => {
    for (const n of ["Loyal Retainers", "Shuri's Fabricator", "Conduit of Worlds", "Metalwork Colossus"]) expect(cardSupport(real(n)).level).toBe("full");
    expect(cardSupport(real("Ancestral Communion")).unknown).not.toContain("Return target permanent card from your graveyard to your hand.");
    expect(cardSupport(real("T'Chaka, Venerable King")).unknown.some((u) => u.includes("Exile this card"))).toBe(false);
  });

  it("Loyal Retainers : se sacrifie pour rendre une créature légendaire, pendant son tour avant les attaquants", () => {
    let g = toMain(newTestGame(2));
    let retainers: string, hero: string, common: string;
    [g, retainers] = put(g, "p1", real("Loyal Retainers"), 0);
    [g, hero] = toGraveyard(g, "p1", legend("Héros"), 0);
    [g, common] = toGraveyard(g, "p1", bear("Ours"), 0);
    const index = abilityIndex(real("Loyal Retainers"), "battlefield");
    expect(applyAction(g, { actorId: "p1", action: { type: "activateAbility", cardId: retainers, index, targets: [{ kind: "card", id: common }] } }).ok).toBe(false);
    // Après la déclaration des attaquants : refusé.
    const late = act(g, "p1", { type: "nextStep", to: "main2" });
    expect(applyAction(late, { actorId: "p1", action: { type: "activateAbility", cardId: retainers, index, targets: [{ kind: "card", id: hero }] } }).ok).toBe(false);
    g = act(g, "p1", { type: "activateAbility", cardId: retainers, index, targets: [{ kind: "card", id: hero }] });
    expect(g.cards[retainers]!.zone).toBe("graveyard");
    g = resolveAll(g);
    expect(g.cards[hero]!.zone).toBe("battlefield");
  });

  it("Shuri's Fabricator : rend un artefact avec un marqueur de finalité, exilé au lieu d'aller au cimetière", () => {
    let g = toMain(newTestGame(2));
    let fab: string, gadget: string;
    [g, fab] = put(g, "p1", real("Shuri's Fabricator"), 0);
    g = resolveAll(g);
    [g, gadget] = toGraveyard(g, "p1", trinket("Gadget"), 0);
    g = mana(g, "p1", "CCCCCC");
    const index = abilityIndex(real("Shuri's Fabricator"), "battlefield");
    g = act(g, "p1", { type: "activateAbility", cardId: fab, index, targets: [{ kind: "card", id: gadget }] });
    g = resolveAll(g);
    expect(g.cards[gadget]!.zone).toBe("battlefield");
    expect(g.cards[gadget]!.counters["finalité"]).toBe(1);
    g = act(g, "p1", { type: "moveCard", cardId: gadget, to: "graveyard", force: true });
    expect(g.cards[gadget]!.zone).toBe("exile");
  });

  it("Metalwork Colossus : sacrifier deux artefacts le rend du cimetière à la main", () => {
    let g = toMain(newTestGame(2));
    let colossus: string, a: string, b: string, creature: string;
    [g, colossus] = toGraveyard(g, "p1", real("Metalwork Colossus"), 0);
    [g, a] = put(g, "p1", trinket("A"), 0);
    [g, b] = put(g, "p1", trinket("B"), 0);
    [g, creature] = put(g, "p1", bear("Ours"), 0);
    const ability = abilitiesOf(real("Metalwork Colossus")).activated.findIndex((x) => x.zone === "graveyard");
    expect(abilitiesOf(real("Metalwork Colossus")).activated[ability]!.cost.sacrificeCount).toBe(2);
    expect(applyAction(g, { actorId: "p1", action: { type: "activateAbility", cardId: colossus, index: ability, sacrifice: a } }).ok).toBe(false);
    expect(applyAction(g, { actorId: "p1", action: { type: "activateAbility", cardId: colossus, index: ability, sacrifice: a, sacrifices: [a] } }).ok).toBe(false);
    expect(applyAction(g, { actorId: "p1", action: { type: "activateAbility", cardId: colossus, index: ability, sacrifice: a, sacrifices: [creature] } }).ok).toBe(false);
    g = act(g, "p1", { type: "activateAbility", cardId: colossus, index: ability, sacrifice: a, sacrifices: [b] });
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[b]!.zone).toBe("graveyard");
    g = resolveAll(g);
    expect(g.cards[colossus]!.zone).toBe("hand");
  });

  it("T'Chaka : {3}, s'exiler du cimetière pour devenir le monarque, seulement en contrôlant son commandant", () => {
    let g = toMain(newTestGame(2));
    let tchaka: string;
    [g, tchaka] = toGraveyard(g, "p1", real("T'Chaka, Venerable King"), 0);
    const index = abilityIndex(real("T'Chaka, Venerable King"), "graveyard");
    expect(index).toBeGreaterThanOrEqual(0);
    g = mana(g, "p1", "CCC");
    expect(applyAction(g, { actorId: "p1", action: { type: "activateAbility", cardId: tchaka, index } }).ok).toBe(false);
    const commander = g.players.p1!.zones.command[0]!;
    g = act(g, "p1", { type: "moveCard", cardId: commander, to: "battlefield", force: true });
    g = act(g, "p1", { type: "activateAbility", cardId: tchaka, index });
    expect(g.cards[tchaka]!.zone).toBe("exile");
    g = resolveAll(g);
    expect(g.monarch).toBe("p1");
  });

  it("Ancestral Communion : rend une carte de permanent du cimetière à la main", () => {
    let g = toMain(newTestGame(2));
    let spell: string, gadget: string, other: string;
    [g, spell] = inHand(g, "p1", real("Ancestral Communion"), 0);
    [g, gadget] = toGraveyard(g, "p1", trinket("Gadget"), 1);
    [g, other] = toGraveyard(g, "p1", fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, colors: ["R"] }), 1);
    g = mana(g, "p1", "GG");
    expect(applyAction(g, { actorId: "p1", action: { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: other }] } }).ok).toBe(false);
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: gadget }] });
    g = resolveAll(g);
    expect(g.cards[gadget]!.zone).toBe("hand");
  });

  it("Conduit of Worlds : jouer des terrains depuis le cimetière", () => {
    let g = toMain(newTestGame(2));
    let land: string;
    [g, land] = toGraveyard(g, "p1", forest, 0);
    expect(applyAction(g, { actorId: "p1", action: { type: "playLand", cardId: land } }).ok).toBe(false);
    [g] = put(g, "p1", real("Conduit of Worlds"), 0);
    g = act(g, "p1", { type: "playLand", cardId: land });
    expect(g.cards[land]!.zone).toBe("battlefield");
  });

  it("Conduit of Worlds : lancer une carte de permanent non-terrain du cimetière si aucun sort ce tour, puis plus de sort", () => {
    let g = toMain(newTestGame(2));
    let conduit: string, bearId: string, land: string, other: string;
    [g, conduit] = put(g, "p1", real("Conduit of Worlds"), 0);
    [g, bearId] = toGraveyard(g, "p1", bear("Ours"), 0);
    [g, land] = toGraveyard(g, "p1", forest, 0);
    [g, other] = inHand(g, "p1", bear("Autre ours"), 0);
    const index = abilityIndex(real("Conduit of Worlds"), "battlefield");
    expect(applyAction(g, { actorId: "p1", action: { type: "activateAbility", cardId: conduit, index, targets: [{ kind: "card", id: land }] } }).ok).toBe(false);
    g = act(g, "p1", { type: "activateAbility", cardId: conduit, index, targets: [{ kind: "card", id: bearId }] });
    g = resolveAll(g);
    expect(g.cards[bearId]!.castPermission).toMatchObject({ alone: true });
    g = mana(g, "p1", "GGGG");
    g = act(g, "p1", { type: "castSpell", cardId: bearId });
    g = resolveAll(g);
    expect(g.cards[bearId]!.zone).toBe("battlefield");
    expect(applyAction(g, { actorId: "p1", action: { type: "castSpell", cardId: other } }).ok).toBe(false);
  });

  it("Conduit of Worlds : rien si un sort a déjà été lancé ce tour", () => {
    let g = toMain(newTestGame(2));
    let conduit: string, bearId: string, first: string;
    [g, conduit] = put(g, "p1", real("Conduit of Worlds"), 0);
    [g, bearId] = toGraveyard(g, "p1", bear("Ours"), 0);
    [g, first] = inHand(g, "p1", bear("Premier"), 0);
    g = mana(g, "p1", "GG");
    g = act(g, "p1", { type: "castSpell", cardId: first });
    g = resolveAll(g);
    const index = abilityIndex(real("Conduit of Worlds"), "battlefield");
    g = act(g, "p1", { type: "activateAbility", cardId: conduit, index, targets: [{ kind: "card", id: bearId }] });
    g = resolveAll(g);
    expect(g.cards[bearId]!.castPermission).toBeUndefined();
  });
});
