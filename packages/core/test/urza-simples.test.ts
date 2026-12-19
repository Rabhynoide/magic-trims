import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { cantBeCountered } from "../src/statics.js";
import { topPlayOption } from "../src/statics-zones-de-jeu.js";
import { applyAction } from "./preparation.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import deck from "./urza-simples-oracle.json" with { type: "json" };

// Deck Urza, Lord High Artificer : les cartes simples (14), leur texte Oracle exact.
function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function fails(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée.");
  return r.error;
}

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string; loyalty?: string };
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  const mv = (c.manaCost ?? "").match(/\{[^}]+\}/g)?.reduce((n, s) => n + (/^\{\d+\}$/.test(s) ? parseInt(s.slice(1), 10) : 1), 0) ?? 0;
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    manaValue: mv,
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
    ...(c.loyalty ? { loyalty: c.loyalty } : {}),
  });
}
function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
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
const waiting = (g: GameState) => g.stack.some((id) => (g.cards[id]!.modes && !g.cards[id]!.modes!.chosen) || g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice);
function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && ((g.priority && g.stack.length > 0 && !waiting(g)) || g.replacementChoice); i++) {
    // Choix d'ordre ou de remplacement en attente : on garde l'option conseillée.
    if (g.replacementChoice) g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: g.replacementChoice.recommended });
    else g = act(g, g.priority!.playerId, { type: "passPriority" });
  }
  return g;
}
const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const rock = (name = "Rocher", mv = 1) => fakeCard(name, { typeLine: "Artifact", manaCost: `{${mv}}`, manaValue: mv, oracleText: "" });
const bear = (name = "Ours") => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{2}", manaValue: 2, power: "2", toughness: "2" });
const zone = (g: GameState, p: string, z: "battlefield" | "hand" | "graveyard" | "library") => g.players[p]!.zones[z].map((id) => g.cardData[g.cards[id]!.cardId]!.name);

describe("Deck Urza : cartes simples", () => {
  it("les 14 cartes sont gérées automatiquement", () => {
    for (const c of deck as OracleCard[]) expect(cardSupport(real(c.name)), c.name).toMatchObject({ level: "full" });
  });

  it("Mox Opal : métalcraft, trois artefacts pour produire du mana", () => {
    let g = toMain(newTestGame(2));
    let opal: string;
    [g, opal] = put(g, "p1", real("Mox Opal"));
    expect(fails(g, "p1", { type: "tapForMana", cardId: opal, choice: 0 })).toMatch(/contrôler|artefact|mana/i);
    [g] = put(g, "p1", rock("A"), 1);
    [g] = put(g, "p1", rock("B"), 2);
    g = act(g, "p1", { type: "tapForMana", cardId: opal, choice: 0 });
    expect(g.cards[opal]!.tapped).toBe(true);
    expect(Object.values(g.players.p1!.manaPool).reduce((a, b) => a + b, 0)).toBe(1);
  });

  it("Desynchronization : renvoie en main les permanents non-terrain qui ne sont pas historiques", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    [g] = put(g, "p1", bear("Ours à moi"), 0);
    [g] = put(g, "p1", rock("Artefact à moi"), 1);
    [g] = put(g, "p1", fakeCard("Forêt", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" }), 2);
    [g] = put(g, "p2", bear("Ours adverse"), 0);
    [g] = put(g, "p2", fakeCard("Roi", { typeLine: "Legendary Creature — Human", manaCost: "{1}", manaValue: 1, power: "1", toughness: "1" }), 1);
    [g, spell] = inHand(g, "p1", real("Desynchronization"), 3);
    g = mana(g, "p1", "UUUU");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    expect(zone(g, "p1", "battlefield").sort()).toEqual(["Artefact à moi", "Forêt"]);
    expect(zone(g, "p2", "battlefield")).toEqual(["Roi"]);
    expect(zone(g, "p2", "hand")).toContain("Ours adverse");
  });

  it("Karn, Legacy Reforged : force et endurance égales à la plus grande valeur de mana parmi tes artefacts", () => {
    let g = toMain(newTestGame(2));
    let karn: string;
    [g, karn] = put(g, "p1", real("Karn, Legacy Reforged"));
    expect(creatureStats(g, g.cards[karn]!)).toMatchObject({ power: 5, toughness: 5 });
    [g] = put(g, "p1", rock("Gros", 7), 1);
    expect(creatureStats(g, g.cards[karn]!)).toMatchObject({ power: 7, toughness: 7 });
  });

  it("Karn, Legacy Reforged : au début de l'entretien, {C} par artefact, réservé aux sorts d'artefact et gardé jusqu'à la fin du tour", () => {
    let g = newTestGame(2);
    [g] = put(g, "p1", real("Karn, Legacy Reforged"));
    [g] = put(g, "p1", rock("A"), 1);
    g = endTurn(endTurn(g, "p1"), "p2");
    expect(g.turn.activePlayerId).toBe("p1");
    g = resolveAll(g);
    // Karn et le rocher : 2 mana incolores réservés (ils n'entrent pas dans la réserve ordinaire).
    expect(g.players.p1!.restrictedMana?.length).toBe(2);
    expect(g.players.p1!.manaPool.C).toBe(0);
    // Il reste après le changement d'étape.
    g = act(g, "p1", { type: "nextStep" });
    expect(g.players.p1!.restrictedMana?.length).toBe(2);
    // Il paie un sort d'artefact, pas un sort de créature.
    let art: string;
    let cre: string;
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    [g, art] = inHand(g, "p1", rock("Bibelot", 2), 0);
    [g, cre] = inHand(g, "p1", bear(), 1);
    expect(fails(g, "p1", { type: "castSpell", cardId: cre })).toMatch(/mana/);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: art }));
    expect(zone(g, "p1", "battlefield")).toContain("Bibelot");
  });

  it("Forensic Gadgeteer : les capacités des artefacts coûtent {1} de moins, jamais moins d'un mana", () => {
    let g = toMain(newTestGame(2));
    let a: string;
    let b: string;
    [g] = put(g, "p1", real("Forensic Gadgeteer"));
    [g, a] = put(g, "p1", fakeCard("Pompe", { typeLine: "Artifact", oracleText: "{2}, {T}: You gain 2 life." }), 1);
    [g, b] = put(g, "p1", fakeCard("Pompe bis", { typeLine: "Artifact", oracleText: "{1}, {T}: You gain 3 life." }), 2);
    g = mana(g, "p1", "C");
    const life = g.players.p1!.life;
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: a, index: 0 }));
    expect(g.players.p1!.life).toBe(life + 2);
    expect(g.players.p1!.manaPool.C).toBe(0);
    // {1} reste à {1} : un mana minimum.
    expect(fails(g, "p1", { type: "activateAbility", cardId: b, index: 0 })).toMatch(/mana/);
    g = mana(g, "p1", "C");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: b, index: 0 }));
    expect(g.players.p1!.life).toBe(life + 5);
  });

  it("Radiant Lotus : sacrifier des artefacts donne trois mana de la couleur choisie par artefact au joueur visé", () => {
    let g = toMain(newTestGame(2));
    let lotus: string;
    let a1: string;
    let a2: string;
    [g, lotus] = put(g, "p1", real("Radiant Lotus"));
    [g, a1] = put(g, "p1", rock("A"), 1);
    [g, a2] = put(g, "p1", rock("B"), 2);
    g = act(g, "p1", { type: "activateAbility", cardId: lotus, index: 0, sacrifice: a1, sacrifices: [a2], targets: [{ kind: "player", id: "p2" }], color: "R" });
    g = resolveAll(g);
    expect(g.players.p2!.manaPool.R).toBe(6);
    expect(g.players.p1!.manaPool.R).toBe(0);
    expect(zone(g, "p1", "graveyard").sort()).toEqual(["A", "B"]);
  });

  it("Drafna's Restoration : les artefacts du cimetière du joueur visé remontent sur sa bibliothèque", () => {
    let g = toMain(newTestGame(2));
    let spell: string;
    let r1: string;
    let r2: string;
    [g, r1] = put(g, "p2", rock("Vieux A"), 0);
    [g, r2] = put(g, "p2", rock("Vieux B"), 1);
    g = act(g, "p2", { type: "moveCard", cardId: r1, to: "graveyard", force: true });
    g = act(g, "p2", { type: "moveCard", cardId: r2, to: "graveyard", force: true });
    [g, spell] = inHand(g, "p1", real("Drafna's Restoration"), 0);
    g = mana(g, "p1", "UU");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "player", id: "p2" }, { kind: "card", id: r1 }, { kind: "card", id: r2 }] });
    g = resolveAll(g);
    expect(zone(g, "p2", "graveyard")).not.toContain("Vieux A");
    expect(zone(g, "p2", "library").slice(0, 2).sort()).toEqual(["Vieux A", "Vieux B"]);
  });

  it("Mistrise Village : le prochain sort lancé ce tour ne peut pas être contré (et pas le suivant)", () => {
    let g = toMain(newTestGame(2));
    let village: string;
    let first: string;
    let second: string;
    [g, village] = put(g, "p1", real("Mistrise Village"));
    g.cards[village]!.tapped = false;
    [g, first] = inHand(g, "p1", fakeCard("Sort A", { typeLine: "Instant", manaCost: "", oracleText: "You gain 1 life." }), 0);
    [g, second] = inHand(g, "p1", fakeCard("Sort B", { typeLine: "Instant", manaCost: "", oracleText: "You gain 1 life." }), 1);
    g = mana(g, "p1", "U");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: village, index: 0 }));
    g = act(g, "p1", { type: "castSpell", cardId: first });
    expect(cantBeCountered(g, g.cards[first]!)).toBe(true);
    g = resolveAll(g);
    g = act(g, "p1", { type: "castSpell", cardId: second });
    expect(cantBeCountered(g, g.cards[second]!)).toBe(false);
  });

  it("Archway of Innovation : le prochain sort lancé ce tour a l'amélioration (improvise)", () => {
    let g = toMain(newTestGame(2));
    let archway: string;
    let spell: string;
    let r1: string;
    let r2: string;
    [g, archway] = put(g, "p1", real("Archway of Innovation"));
    g.cards[archway]!.tapped = false;
    [g, r1] = put(g, "p1", rock("A"), 1);
    [g, r2] = put(g, "p1", rock("B"), 2);
    [g, spell] = inHand(g, "p1", bear("Ours à trois"), 0);
    g.cardData[g.cards[spell]!.cardId]!.manaCost = "{2}";
    // Sans l'effet : refus.
    expect(fails(g, "p1", { type: "castSpell", cardId: spell, improvise: [r1, r2] })).toMatch(/Improvise/);
    g = mana(g, "p1", "U");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: archway, index: 0 }));
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell, improvise: [r1, r2] }));
    expect(g.cards[spell]!.zone).toBe("battlefield");
    expect(g.cards[r1]!.tapped && g.cards[r2]!.tapped).toBe(true);
  });

  it("Jin-Gitaxias, Progress Tyrant : contre le premier sort d'artefact, d'éphémère ou de rituel d'un adversaire chaque tour", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Jin-Gitaxias, Progress Tyrant"));
    g = endTurn(g, "p1");
    g = act(g, "p2", { type: "nextStep", to: "main1" });
    let a: string;
    let b: string;
    let c: string;
    [g, a] = inHand(g, "p2", fakeCard("Artefact A", { typeLine: "Artifact", manaCost: "", oracleText: "" }), 0);
    [g, b] = inHand(g, "p2", fakeCard("Artefact B", { typeLine: "Artifact", manaCost: "", oracleText: "" }), 1);
    [g, c] = inHand(g, "p2", bear(), 2);
    g.cardData[g.cards[c]!.cardId]!.manaCost = "";
    g = resolveAll(act(g, "p2", { type: "castSpell", cardId: a }));
    expect(g.cards[a]!.zone).toBe("graveyard");
    // Une seule fois par tour : le second sort d'artefact se résout.
    g = resolveAll(act(g, "p2", { type: "castSpell", cardId: b }));
    expect(g.cards[b]!.zone).toBe("battlefield");
    // Un sort de créature n'est jamais contré.
    g = resolveAll(act(g, "p2", { type: "castSpell", cardId: c }));
    expect(g.cards[c]!.zone).toBe("battlefield");
  });

  it("Urza, Lord High Artificer : {5} mélange, exile le dessus et permet de le jouer sans payer son coût", () => {
    let g = toMain(newTestGame(2));
    let urza: string;
    [g, urza] = put(g, "p1", real("Urza, Lord High Artificer"));
    g = mana(g, "p1", "CCCCC");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: urza, index: 1 }));
    const exiled = g.players.p1!.zones.exile.map((id) => g.cards[id]!).filter((c) => c.castPermission);
    expect(exiled).toHaveLength(1);
    expect(exiled[0]!.castPermission).toMatchObject({ free: true });
    // Le sort exilé se lance sans payer son coût de mana (la carte exilée est une carte d'essai).
    const id = exiled[0]!.instanceId;
    g.cardData[g.cards[id]!.cardId] = { ...bear("Ours exilé"), manaCost: "{3}{G}", manaValue: 4, id: g.cards[id]!.cardId };
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id }));
    expect(g.cards[id]!.zone).toBe("battlefield");
  });

  it("The Reality Chip : attachée à une créature, elle permet de jouer terrains et sorts du dessus de la bibliothèque", () => {
    let g = toMain(newTestGame(2));
    let chip: string;
    let host: string;
    [g, chip] = put(g, "p1", real("The Reality Chip"));
    [g, host] = put(g, "p1", bear("Hôte"), 1);
    const top = g.players.p1!.zones.library[0]!;
    g.cardData[g.cards[top]!.cardId] = { ...bear("Dessus"), id: g.cards[top]!.cardId };
    expect(topPlayOption(g, g.cards[top]!, "p1")).toBeNull();
    g = act(g, "p1", { type: "attach", cardId: chip, targetId: host });
    expect(topPlayOption(g, g.cards[top]!, "p1")).toMatchObject({ mana: true });
    // Détachée, plus rien.
    g = act(g, "p1", { type: "attach", cardId: chip, targetId: null });
    expect(topPlayOption(g, g.cards[top]!, "p1")).toBeNull();
  });

  it("Liberator, Urza's Battlethopter : un marqueur +1/+1 quand le mana dépensé dépasse sa force", () => {
    let g = toMain(newTestGame(2));
    let lib: string;
    let big: string;
    let small: string;
    [g, lib] = put(g, "p1", real("Liberator, Urza's Battlethopter"));
    [g, big] = inHand(g, "p1", bear("Gros"), 0);
    g.cardData[g.cards[big]!.cardId]!.manaCost = "{3}";
    [g, small] = inHand(g, "p1", bear("Petit"), 1);
    g.cardData[g.cards[small]!.cardId]!.manaCost = "{1}";
    // Force 1 : un sort payé 1 mana ne suffit pas.
    g = mana(g, "p1", "C");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: small }));
    expect(g.cards[lib]!.counters["+1/+1"] ?? 0).toBe(0);
    // Trois mana dépensés > force 1 : un marqueur.
    g = mana(g, "p1", "CCC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: big }));
    expect(g.cards[lib]!.counters["+1/+1"]).toBe(1);
  });

  it("Tezzeret, Artifice Master : −9, un emblème qui met un permanent de la bibliothèque sur le champ de bataille à chaque fin de tour", () => {
    let g = toMain(newTestGame(2));
    let tez: string;
    [g, tez] = put(g, "p1", real("Tezzeret, Artifice Master"));
    g.cards[tez]!.counters["loyalty"] = 9;
    const top = g.players.p1!.zones.library[0]!;
    g.cardData[g.cards[top]!.cardId] = { ...rock("Trouvaille", 3), id: g.cards[top]!.cardId };
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: tez, index: 2 }));
    const emblems = Object.values(g.cards).filter((c) => c.zone === "command" && g.cardData[c.cardId]?.typeLine === "Emblem");
    expect(emblems.length).toBeGreaterThan(0);
    g = act(g, "p1", { type: "nextStep", to: "end" });
    g = resolveAll(g);
    // La recherche propose les permanents de la bibliothèque : on prend la trouvaille.
    const choice = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
    expect(choice?.cardChoice?.options).toContain(top);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: choice!.instanceId, cardIds: [top] }));
    expect(zone(g, "p1", "battlefield")).toContain("Trouvaille");
  });

  it("Fomori Vault : regarde autant de cartes que d'artefacts, en prend une et met le reste dessous", () => {
    let g = toMain(newTestGame(2));
    let vault: string;
    [g, vault] = put(g, "p1", real("Fomori Vault"));
    [g] = put(g, "p1", rock("A"), 1);
    [g] = put(g, "p1", rock("B"), 2);
    const lib = g.players.p1!.zones.library;
    const [c1, c2, c3] = [lib[0]!, lib[1]!, lib[2]!];
    const handBefore = g.players.p1!.zones.hand.length;
    g = mana(g, "p1", "CCC");
    g = act(g, "p1", { type: "activateAbility", cardId: vault, index: 0, discard: [g.players.p1!.zones.hand[0]!] });
    g = resolveAll(g);
    // Deux artefacts : les deux premières cartes sont regardées ; le choix est demandé.
    const choice = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
    expect(choice?.cardChoice?.options.slice().sort()).toEqual([c1, c2].sort());
    g = act(g, "p1", { type: "chooseCards", cardId: choice!.instanceId, cardIds: [c2] });
    g = resolveAll(g);
    expect(g.cards[c2]!.zone).toBe("hand");
    expect(g.cards[c1]!.zone).toBe("library");
    expect(g.players.p1!.zones.library[0]).toBe(c3);
    expect(g.players.p1!.zones.hand.length).toBe(handBefore - 1 + 1);
  });
});
