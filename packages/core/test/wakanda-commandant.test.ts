import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSupport } from "../src/effects.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import deck from "./wakanda-oracle.json" with { type: "json" };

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

/** Une carte du deck Wakanda Forever, avec son texte Oracle exact. */
function real(name: string): CardData {
  const c = (deck as CardData[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    manaValue: c.manaValue,
    colors: c.colors,
    keywords: c.keywords,
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
  });
}

/** Donne ces données à la n-ième carte de la main du joueur (qui reste en main). */
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}

/** Met la n-ième carte de la main du joueur sur le champ de bataille avec ces données (sans mal d'invocation). */
function put(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card, n);
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

/** Le commandant du joueur, mis sur le champ de bataille. */
function commanderIn(g: GameState, playerId: string): [GameState, string] {
  const id = g.players[playerId]!.zones.command[0]!;
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

const waiting = (g: GameState) =>
  g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice || g.cards[id]!.newTargets);

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !waiting(g); i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

function withMana(g: GameState, playerId: string): GameState {
  g = structuredClone(g);
  const pool = g.players[playerId]!.manaPool;
  for (const k of Object.keys(pool) as (keyof typeof pool)[]) pool[k] = 10;
  return g;
}

const bear = (name: string) => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", colors: ["G"], power: "2", toughness: "2" });
const counters = (g: GameState, id: string) => g.cards[id]!.counters["+1/+1"] ?? 0;
const creaturesOf = (g: GameState, p: string, name: string) =>
  g.players[p]!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]?.name === name);

describe("Wakanda : conditions liées au commandant", () => {
  it("les cartes du lot sont reconnues", () => {
    for (const name of ["Loyal Guardian", "W'Kabi, Shield of the Nation", "Hatut Zeraze Strike Force"]) {
      expect(cardSupport(real(name)).level, name).toBe("full");
    }
    // Ancestral Communion : la copie est gérée ; le retour depuis le cimetière reste à faire (famille cimetière).
    expect(cardSupport(real("Ancestral Communion")).unknown).toEqual(["Return target permanent card from your graveyard to your hand."]);
  });

  it("Loyal Guardian (Lieutenant) : un marqueur sur chaque créature au début du combat, seulement avec le commandant", () => {
    let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
    let guardian: string, other: string;
    [g, guardian] = put(g, "p1", real("Loyal Guardian"));
    [g, other] = put(g, "p1", bear("Ours"));
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "beginCombat" }));
    expect(counters(g, guardian)).toBe(0);
    expect(counters(g, other)).toBe(0);

    // Tour suivant de p1, avec son commandant.
    g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
    [g, guardian] = put(g, "p1", real("Loyal Guardian"));
    [g, other] = put(g, "p1", bear("Ours"));
    let cmd: string;
    [g, cmd] = commanderIn(g, "p1");
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "beginCombat" }));
    expect(counters(g, guardian)).toBe(1);
    expect(counters(g, other)).toBe(1);
    expect(counters(g, cmd)).toBe(1);
  });

  it("W'Kabi : un Rhinocéros quand on attaque avec son commandant, s'il y a un artefact de valeur de mana 4 ou plus", () => {
    const setup = (bigArtifact: boolean, withCommander: boolean) => {
      let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
      let wkabi: string;
      [g, wkabi] = put(g, "p1", real("W'Kabi, Shield of the Nation"));
      [g] = put(g, "p1", fakeCard(bigArtifact ? "Gros artefact" : "Petit artefact", { typeLine: "Artifact", manaCost: bigArtifact ? "{4}" : "{1}", manaValue: bigArtifact ? 4 : 1 }));
      let attacker = wkabi;
      if (withCommander) [g, attacker] = commanderIn(g, "p1");
      g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
      g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: attacker, defender: "p2" }] });
      return resolveAll(g);
    };
    expect(creaturesOf(setup(true, true), "p1", "Rhino")).toHaveLength(1);
    expect(creaturesOf(setup(false, true), "p1", "Rhino")).toHaveLength(0);
    // Sans le commandant parmi les attaquants : rien.
    expect(creaturesOf(setup(true, false), "p1", "Rhino")).toHaveLength(0);
  });

  it("Hatut Zeraze Strike Force : une copie par lancement du commandant depuis la zone de commandement", () => {
    let g = withMana(act(newTestGame(2), "p1", { type: "nextStep", to: "main1" }), "p1");
    let hatut: string;
    [g, hatut] = inHand(g, "p1", real("Hatut Zeraze Strike Force"));
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: hatut }));
    expect(creaturesOf(g, "p1", "Hatut Zeraze Strike Force")).toHaveLength(1);
    expect(g.log.some((l) => /n'est pas copié/.test(l.message))).toBe(true);

    g = withMana(act(newTestGame(2), "p1", { type: "nextStep", to: "main1" }), "p1");
    g.players.p1!.commanderCasts[g.players.p1!.zones.command[0]!] = 2;
    [g, hatut] = inHand(g, "p1", real("Hatut Zeraze Strike Force"));
    g = act(g, "p1", { type: "castSpell", cardId: hatut });
    // Le déclencheur, puis deux copies au-dessus du sort.
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "passPriority" });
    const copies = g.stack.filter((id) => g.cards[id]!.spellCopy);
    expect(copies).toHaveLength(2);
    expect(g.stack.indexOf(hatut)).toBeLessThan(g.stack.indexOf(copies[0]!));
    g = resolveAll(g);
    const all = creaturesOf(g, "p1", "Hatut Zeraze Strike Force");
    expect(all).toHaveLength(3);
    expect(all.filter((id) => g.cards[id]!.isToken)).toHaveLength(2);
    expect(all.every((id) => !g.cards[id]!.spellCopy)).toBe(true);
  });

  it("copie d'un sort « tant que vous contrôlez votre commandant » : nouvelle cible au choix, la copie disparaît après", () => {
    const spell = fakeCard("Communion d'essai", {
      typeLine: "Sorcery",
      manaCost: "{1}{G}",
      manaValue: 2,
      oracleText: "When you cast this spell while you control your commander, copy this spell. You may choose a new target for the copy.\nTarget player gains 3 life.",
    });
    expect(cardSupport(spell).level).toBe("full");
    // Sans commandant : pas de copie.
    let g = withMana(act(newTestGame(2), "p1", { type: "nextStep", to: "main1" }), "p1");
    let id: string;
    [g, id] = inHand(g, "p1", spell);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id, targets: [{ kind: "player", id: "p1" }] }));
    expect(g.players.p1!.life).toBe(43);
    expect(g.players.p2!.life).toBe(40);

    // Avec le commandant : une copie, dont p1 change la cible pour p2.
    g = withMana(act(newTestGame(2), "p1", { type: "nextStep", to: "main1" }), "p1");
    [g] = commanderIn(g, "p1");
    [g, id] = inHand(g, "p1", spell);
    g = act(g, "p1", { type: "castSpell", cardId: id, targets: [{ kind: "player", id: "p1" }] });
    g = resolveAll(g);
    const copy = g.stack.find((s) => g.cards[s]!.spellCopy)!;
    expect(g.cards[copy]!.newTargets).toBe(true);
    expect(refuse(g, "p1", { type: "passPriority" })).toMatch(/cibles de la copie/);
    expect(refuse(g, "p1", { type: "chooseTargets", cardId: copy, targets: [{ kind: "card", id }] })).toMatch(/Cible invalide/);
    g = act(g, "p1", { type: "chooseTargets", cardId: copy, targets: [{ kind: "player", id: "p2" }] });
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(43);
    expect(g.players.p2!.life).toBe(43);
    expect(g.cards[copy]).toBeUndefined();
    expect(g.players.p1!.zones.graveyard).toContain(id);
    expect(g.players.p1!.zones.graveyard).toHaveLength(1);
  });
});
