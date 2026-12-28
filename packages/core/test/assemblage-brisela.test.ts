import { describe, expect, it } from "vitest";
import { checkInvariants, deckBaseline } from "../src/invariants.js";
import { performRestart } from "../src/reducer-restart.js";
import { commanderColors } from "../src/reducer-sorts.js";
import type { CardData, CardInstance, GameState } from "../src/types.js";
import { act, inHand, mana, named, resolveAll, toMain } from "./argentum-helpers.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import deck from "./giada-oracle.json" with { type: "json" };

const giada = (name: string): CardData => {
  const c = (deck as CardData[]).find((d) => d.name === name)!;
  return fakeCard(name, { ...c, colors: ["W"], colorIdentity: ["W"], manaValue: name.startsWith("Bruna") ? 7 : name.startsWith("Gisela") ? 4 : 1 });
};
const banisher = fakeCard("Banisher Priest", { typeLine: "Creature — Human Cleric", manaCost: "{1}{W}{W}", power: "2", toughness: "2", oracleText: "When this creature enters, exile target creature an opponent controls until this creature leaves the battlefield." });
const journey = fakeCard("Otherworldly Journey", { typeLine: "Instant — Arcane", manaCost: "{1}{W}", oracleText: "Exile target creature. At the beginning of the next end step, return that card to the battlefield under its owner's control with a +1/+1 counter on it." });
const clone = fakeCard("Clone", { typeLine: "Creature — Shapeshifter", manaCost: "{3}{U}", power: "0", toughness: "0", oracleText: "You may have this creature enter as a copy of any creature on the battlefield." });
const unsummon = fakeCard("Unsummon", { typeLine: "Instant", manaCost: "{U}", oracleText: "Return target creature to its owner's hand." });
const grip = fakeCard("Griptide", { typeLine: "Instant", manaCost: "{3}{U}", oracleText: "Put target creature on top of its owner's library." });
const GISELA = "Gisela, the Broken Blade";
const BRUNA = "Bruna, the Fading Light";
const BRISELA = "Brisela, Voice of Nightmares";

/** Pose une carte de la main sur le champ de bataille, sans toucher aux données des autres. */
function poser(g: GameState, player: string, card: CardData, n = 0): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, player, card, n);
  return [act(g, player, { type: "moveCard", cardId: id, to: "battlefield", force: true }), id];
}

/** Gisela et Bruna assemblées à l'étape de fin de p1. `prepare` : ce qui change juste avant. */
function assembler(prepare: (g: GameState, gisela: string, bruna: string) => void = () => {}): { g: GameState; brisela: CardInstance; base: ReturnType<typeof deckBaseline>; bruna: string } {
  let g = toMain(newTestGame(2));
  const base = deckBaseline(g);
  let gisela: string, bruna: string;
  [g, gisela] = poser(g, "p1", giada(GISELA));
  [g, bruna] = poser(g, "p1", giada(BRUNA));
  g = structuredClone(g);
  prepare(g, gisela, bruna);
  g = resolveAll(act(g, "p1", { type: "nextStep", to: "end" }));
  const brisela = g.cards[named(g, "p1", BRISELA)[0]!]!;
  return { g, brisela, base, bruna };
}

function lancer(g: GameState, player: string, card: CardData, target: string): GameState {
  let id: string;
  [g, id] = inHand(g, player, card, 3);
  g = mana(g, player, "WWWUUUU");
  while (g.priority && g.priority.playerId !== player) g = act(g, g.priority.playerId, { type: "passPriority" });
  return resolveAll(act(g, player, { type: "castSpell", cardId: id, targets: [{ kind: "card", id: target }] }));
}

const zone = (g: GameState, player: string, z: "hand" | "exile" | "graveyard" | "library" | "command" | "battlefield") => g.players[player]!.zones[z].map((id) => g.cardData[g.cards[id]!.cardId]!.name);

describe("Assemblage (701.42, 712) : Gisela et Bruna en Brisela", () => {
  it("Brisela compte pour ses deux cartes (fausse alerte du benchmark : 98 cartes sur 100)", () => {
    const { g, brisela, base } = assembler();
    expect(brisela).toBeDefined();
    expect(checkInvariants(g, base)).toEqual([]);
    // 712.8g : la somme des valeurs de mana des deux cartes.
    expect(g.cardData[brisela.cardId]!.manaValue).toBe(11);
  });

  it("712.21 : elle meurt une seule fois, mais deux cartes vont au cimetière", () => {
    let { g, brisela, base } = assembler();
    const avant = g.players.p1!.creatureCardsToGraveyardThisTurn?.count ?? 0;
    g = act(g, "p1", { type: "moveCard", cardId: brisela.instanceId, to: "graveyard", force: true });
    expect(zone(g, "p1", "graveyard")).toEqual(expect.arrayContaining([GISELA, BRUNA]));
    expect(g.players.p1!.creatureCardsToGraveyardThisTurn!.count).toBe(avant + 2);
    expect(checkInvariants(g, base)).toEqual([]);
  });

  it("712.21c : Cloudshift fait revenir les deux cartes, séparées", () => {
    let { g, brisela, base } = assembler();
    g = lancer(g, "p1", giada("Cloudshift"), brisela.instanceId);
    expect(zone(g, "p1", "battlefield")).toEqual(expect.arrayContaining([GISELA, BRUNA]));
    expect(zone(g, "p1", "exile")).toEqual([]);
    expect(checkInvariants(g, base)).toEqual([]);
  });

  it("712.21c : Otherworldly Journey rend les deux cartes à l'étape de fin suivante, chacune avec un marqueur", () => {
    let { g, brisela } = assembler();
    g = lancer(g, "p1", journey, brisela.instanceId);
    expect(zone(g, "p1", "exile").sort()).toEqual([BRUNA, GISELA]);
    g = resolveAll(endTurn(g, "p1"));
    g = resolveAll(keepTriggerOrder(act(g, "p2", { type: "nextStep", to: "end" })));
    for (const name of [GISELA, BRUNA]) {
      const id = named(g, "p1", name)[0];
      expect(id, name).toBeDefined();
      expect(g.cards[id!]!.counters["+1/+1"], name).toBe(1);
    }
  });

  it("610.3 / 712.21c : exilée jusqu'au départ de Banisher Priest, elle rend ses deux cartes", () => {
    let { g } = assembler();
    let priest: string;
    [g, priest] = poser(g, "p2", banisher);
    g = resolveAll(g);
    expect(zone(g, "p1", "exile").sort()).toEqual([BRUNA, GISELA]);
    g = resolveAll(act(g, "p2", { type: "moveCard", cardId: priest, to: "graveyard", force: true }));
    expect(zone(g, "p1", "exile")).toEqual([]);
    expect(zone(g, "p1", "battlefield")).toEqual(expect.arrayContaining([GISELA, BRUNA]));
  });

  it("712.21a : mise sur la bibliothèque, son propriétaire choisit l'ordre", () => {
    let { g, brisela, base } = assembler();
    g = lancer(g, "p1", grip, brisela.instanceId);
    expect(g.replacementChoice).toBeDefined();
    const voulue = g.replacementChoice!.options.find((o) => o.label === GISELA)!;
    g = act(g, "p1", { type: "chooseReplacement", optionId: voulue.id });
    expect(zone(g, "p1", "library").slice(0, 2)).toEqual([GISELA, BRUNA]);
    expect(checkInvariants(g, base)).toEqual([]);
  });

  it("903.3b : assemblée avec un commandant, elle est ce commandant ; 903.9c : lui seul va en zone de commandement", () => {
    let { g, brisela, bruna } = assembler((s, _, b) => {
      s.cards[b]!.isCommander = true;
      s.players.p1!.commanderCasts[b] = 2;
      s.players.p2!.commanderDamage[b] = 7;
    });
    expect(brisela.isCommander).toBe(true);
    expect(g.players.p2!.commanderDamage).toEqual({ [brisela.instanceId]: 7 });
    expect(commanderColors(g, "p1")).toContain("W");
    expect(g.cards[bruna]).toBeUndefined();
    g = lancer(g, "p1", unsummon, brisela.instanceId);
    g = act(g, "p1", { type: "chooseReplacement", optionId: "command" });
    expect(zone(g, "p1", "command")).toContain(BRUNA);
    expect(zone(g, "p1", "hand")).toContain(GISELA);
    const revenue = g.cards[g.players.p1!.zones.command.find((id) => g.cards[id]!.isCommander && g.cardData[g.cards[id]!.cardId]!.name === BRUNA)!]!;
    expect(g.players.p1!.commanderCasts[revenue.instanceId]).toBe(2);
    expect(g.players.p2!.commanderDamage[revenue.instanceId]).toBe(7);
    expect(Object.values(g.cards).filter((c) => c.isCommander && g.cardData[c.cardId]!.name === GISELA)).toEqual([]);
  });

  it("903.9c : si Gisela est le commandant, Bruna va quand même en main", () => {
    let { g, brisela } = assembler((s, a) => void (s.cards[a]!.isCommander = true));
    g = lancer(g, "p1", unsummon, brisela.instanceId);
    g = act(g, "p1", { type: "chooseReplacement", optionId: "command" });
    expect(zone(g, "p1", "command")).toContain(GISELA);
    expect(zone(g, "p1", "hand")).toContain(BRUNA);
  });

  it("701.42b-c : une copie de Bruna ne s'assemble pas ; les deux cartes sont exilées et y restent", () => {
    const { g, brisela, base } = assembler((s, _, b) => {
      // Un Clone devenu Bruna : sa vraie carte est Clone.
      s.cardData["clone"] = { ...clone, id: "clone" };
      s.cards[b]!.copyBaseId = "clone";
    });
    expect(brisela).toBeUndefined();
    expect(zone(g, "p1", "exile").sort()).toEqual(["Clone", GISELA]);
    expect(base).toBeDefined();
  });

  it("701.42b : un jeton copie de Bruna cesse d'exister, Gisela reste en exil", () => {
    const { g, brisela } = assembler((s, _, b) => void (s.cards[b]!.isToken = true));
    expect(brisela).toBeUndefined();
    expect(zone(g, "p1", "exile")).toEqual([GISELA]);
  });

  it("202.3c : une copie de Brisela a une valeur de mana de 0", () => {
    let { g, brisela } = assembler();
    let id: string;
    [g, id] = inHand(g, "p1", clone, 3);
    g = resolveAll(endTurn(g, "p1"));
    g = resolveAll(endTurn(g, "p2"));
    g = mana(toMain(g), "p1", "UUUU");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: id }));
    const choix = g.cards[id]!.cardChoice!;
    expect(choix).toBeDefined();
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: id, cardIds: [brisela.instanceId] }));
    const copie = Object.values(g.cards).find((c) => c.copyBaseId && g.cardData[c.cardId]!.name === BRISELA)!;
    expect(copie).toBeDefined();
    expect(g.cardData[copie.cardId]!.manaValue).toBe(0);
  });

  it("727.2 : quand la partie recommence, les deux cartes reviennent dans le deck", () => {
    const { g, base } = assembler();
    const s = structuredClone(g);
    s.restartPending = { controllerId: "p1", keep: [], putOnBattlefield: false };
    performRestart(s);
    expect(checkInvariants(s, base)).toEqual([]);
    expect([...zone(s, "p1", "library"), ...zone(s, "p1", "hand")]).toEqual(expect.arrayContaining([GISELA, BRUNA]));
  });
});
