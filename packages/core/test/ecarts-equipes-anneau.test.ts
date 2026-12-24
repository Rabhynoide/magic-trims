import { describe, expect, it } from "vitest";
import { cardSupport, matchesPermanent } from "../src/effects.js";
import { parsePermanentFilter } from "../src/effects-filters.js";
import { expandTargetSpecs } from "../src/effects.js";
import { comptesDeJoueurs } from "../src/modes.js";
import { staticConditionHolds } from "../src/statics.js";
import { maxHandSizeOf } from "../src/statics-mots-cles.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, pending, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";

// Écarts §5 et §6 de l'issue #231 : un coéquipier n'est pas un adversaire (102.3), l'emblème de l'Anneau (701.54c).

const card = (id: string) => ({ kind: "card" as const, id });
/** Partie à quatre, p1 et p2 contre p3 et p4 (tours séparés). */
function equipes(): GameState {
  const g = structuredClone(toMain(newTestGame(4)));
  g.teams = [["p1", "p2"], ["p3", "p4"]];
  return g;
}
const sort = (name: string, oracleText: string, typeLine = "Sorcery"): CardData => fakeCard(name, { typeLine, manaCost: "", oracleText });
const permanent = (name: string, oracleText: string, typeLine = "Enchantment"): CardData => fakeCard(name, { typeLine, oracleText });

describe("102.3 : un coéquipier n'est pas un adversaire", () => {
  it("« an opponent controls » exclut le coéquipier, « you don't control » le compte", () => {
    let g = equipes();
    let mien: string, allie: string, adverse: string;
    [g, mien] = put(g, "p1", creature("Mienne", 2, 2));
    [g, allie] = put(g, "p2", creature("Alliée", 2, 2));
    [g, adverse] = put(g, "p3", creature("Adverse", 2, 2));
    const vus = (texte: string) => [mien, allie, adverse].map((id) => matchesPermanent(g, g.cards[id]!, parsePermanentFilter(texte)!, "p1"));
    for (const t of ["creature an opponent controls", "creatures your opponents control"]) expect(vus(t), t).toEqual([false, false, true]);
    expect(vus("creature you don't control")).toEqual([false, true, true]);
    expect(vus("creature you control")).toEqual([true, false, false]);
  });

  it("chacun pour soi : « an opponent controls » compte tous les autres joueurs", () => {
    let g = toMain(newTestGame(3));
    const ids: string[] = [];
    for (const p of ["p1", "p2", "p3"]) {
      let id: string;
      [g, id] = put(g, p, creature(p, 1, 1));
      ids.push(id);
    }
    expect(ids.map((id) => matchesPermanent(g, g.cards[id]!, parsePermanentFilter("creature an opponent controls")!, "p1"))).toEqual([false, true, true]);
  });

  it("une cible « an opponent controls » : la créature du coéquipier est refusée", () => {
    let g = equipes();
    let allie: string, adverse: string, s: string;
    [g, allie] = put(g, "p2", creature("Alliée", 2, 2));
    [g, adverse] = put(g, "p3", creature("Adverse", 2, 2));
    [g, s] = inHand(g, "p1", sort("Trait", "Destroy target creature an opponent controls."));
    expect(refuse(g, "p1", { type: "castSpell", cardId: s, targets: [card(allie)] })).toMatch(/Cible invalide/);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: s, targets: [card(adverse)] }));
    expect([allie, adverse].map((id) => g.cards[id]!.zone)).toEqual(["battlefield", "graveyard"]);
  });

  it("« each creature your opponents control » épargne le coéquipier, pas « each creature you don't control »", () => {
    for (const [texte, zone] of [["~ deals 3 damage to each creature your opponents control.", "battlefield"], ["~ deals 3 damage to each creature you don't control.", "graveyard"]] as const) {
      let g = equipes();
      let allie: string, adverse: string, s: string;
      [g, allie] = put(g, "p2", creature("Alliée", 2, 2));
      [g, adverse] = put(g, "p3", creature("Adverse", 2, 2));
      [g, s] = inHand(g, "p1", sort("Brasier", texte.replace("~", "Brasier")));
      g = resolveAll(act(g, "p1", { type: "castSpell", cardId: s }));
      expect(g.cards[adverse]!.zone).toBe("graveyard");
      expect(g.cards[allie]!.zone, texte).toBe(zone);
    }
  });

  it("« each opponent sacrifices a creature » : le coéquipier ne sacrifie rien", () => {
    let g = equipes();
    const ids: string[] = [];
    for (const p of ["p2", "p3", "p4"]) {
      let id: string;
      [g, id] = put(g, p, creature(p, 1, 1));
      ids.push(id);
    }
    let s: string;
    [g, s] = inHand(g, "p1", sort("Édit", "Each opponent sacrifices a creature of their choice."));
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: s }));
    expect(ids.map((id) => g.cards[id]!.zone)).toEqual(["battlefield", "graveyard", "graveyard"]);
  });

  it("taille de main des adversaires, monarque adverse", () => {
    let g = equipes();
    let t: string;
    [g, t] = put(g, "p1", permanent("Étau", "Each opponent's maximum hand size is reduced by four."));
    expect(["p1", "p2", "p3", "p4"].map((id) => maxHandSizeOf(g, id))).toEqual([7, 7, 3, 3]);
    const adverse = () => staticConditionHolds(g, { kind: "designation", which: "opponentMonarch" }, g.cards[t]!);
    g = structuredClone(g);
    g.monarch = "p2";
    expect(adverse()).toBe(false);
    g = structuredClone(g);
    g.monarch = "p3";
    expect(adverse()).toBe(true);
  });

  it("une bataille n'est jamais protégée par un coéquipier (310.11a)", () => {
    let g = equipes();
    let b: string;
    [g, b] = put(g, "p1", fakeCard("Siège", { typeLine: "Battle — Siege", defense: "3" } as Partial<CardData>));
    expect(["p3", "p4"]).toContain(g.cards[b]!.protectorId);
  });

  it("« for each opponent » : un emplacement par adversaire ; « for each player » : un par joueur, coéquipier compris", () => {
    const g = equipes();
    const { adversaires, joueurs } = comptesDeJoueurs(g, "p1");
    expect([adversaires, joueurs]).toEqual([2, 4]);
    const base = { label: "x", upTo: true };
    expect(expandTargetSpecs([{ ...base, perOpponent: true }], adversaires, 9, joueurs)).toHaveLength(2);
    expect(expandTargetSpecs([{ ...base, perPlayer: true }], adversaires, 9, joueurs)).toHaveLength(4);
  });
});

describe("601.2c : « for each opponent » d'un sort lancé", () => {
  it("Windgrace's Judgment : une cible par adversaire, pas deux chez le même", () => {
    let g = toMain(newTestGame(3));
    let a: string, b: string, c: string, s: string;
    [g, a] = put(g, "p2", creature("A", 1, 1));
    [g, b] = put(g, "p2", creature("B", 1, 1));
    [g, c] = put(g, "p3", creature("C", 1, 1));
    [g, s] = inHand(g, "p1", sort("Windgrace's Judgment", "For any number of opponents, destroy target nonland permanent that player controls.", "Instant"));
    expect(refuse(g, "p1", { type: "castSpell", cardId: s, targets: [card(a), card(b)] })).toMatch(/par adversaire/);
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: s, targets: [card(a), card(c)] }));
    expect([a, b, c].map((id) => g.cards[id]!.zone)).toEqual(["graveyard", "battlefield", "graveyard"]);
  });
});

describe("701.54 : l'emblème de l'Anneau", () => {
  const tentation = sort("Tentation", "The Ring tempts you.");
  /** p1 est tenté `n` fois, avec `porteur` pour porteur. */
  function tenter(g: GameState, n: number, porteur?: string): GameState {
    for (let i = 0; i < n; i++) {
      let s: string;
      [g, s] = inHand(g, "p1", tentation);
      g = resolveAll(act(g, "p1", { type: "castSpell", cardId: s }));
      const p = pending(g);
      if (p) g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: p, cardIds: [porteur!] }));
    }
    return g;
  }
  const emblemes = (g: GameState) => g.players.p1!.zones.command.filter((id) => g.cardData[g.cards[id]!.cardId]?.typeLine === "Emblem");
  const attaquer = (g: GameState, id: string) => {
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    return act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: id, defender: "p2" }] });
  };

  it("un seul emblème, qui gagne une capacité par tentation (quatre au plus), même sans créature", () => {
    let g = tenter(toMain(newTestGame(2)), 1);
    const [id] = emblemes(g);
    expect(emblemes(g)).toHaveLength(1);
    g = tenter(g, 4);
    expect(emblemes(g)).toEqual([id]);
    const data = g.cardData[g.cards[id!]!.cardId]!;
    expect(data.oracleText.split("\n")).toHaveLength(4);
    expect(g.players.p1!.ring!.tempted).toBe(5);
  });

  it("niveau 2 : l'emblème se déclenche même si le porteur a perdu toutes ses capacités", () => {
    let g = toMain(newTestGame(2));
    let p: string;
    [g, p] = put(g, "p1", creature("Porteur", 2, 2));
    [g] = put(g, "p2", permanent("Humilité", "All creatures lose all abilities and have base power and toughness 1/1."));
    g = attaquer(tenter(g, 2, p), p);
    expect(g.stack).toHaveLength(1);
    const capacite = g.cards[g.stack[0]!]!;
    expect(capacite.ability!.sourceId).toBe(emblemes(g)[0]);
    expect(capacite.controllerId).toBe("p1");
  });

  it("une autre créature qui attaque ne déclenche pas l'emblème", () => {
    let g = toMain(newTestGame(2));
    let p: string, autre: string;
    [g, p] = put(g, "p1", creature("Porteur", 2, 2));
    [g, autre] = put(g, "p1", creature("Autre", 2, 2));
    g = attaquer(tenter(g, 2, p), autre);
    expect(g.stack).toHaveLength(0);
  });

  it("niveau 3 : le bloqueur est sacrifié par une capacité retardée, à la fin du combat (603.7) ; niveau 4 : 3 PV par adversaire", () => {
    let g = toMain(newTestGame(3));
    let p: string, mur: string;
    [g, p] = put(g, "p1", creature("Porteur", 2, 9));
    [g, mur] = put(g, "p2", creature("Mur", 0, 9));
    let bloque = resolveAll(attaquer(tenter(g, 3, p), p));
    const defausse = (x: GameState) => {
      const c = pending(x);
      return c ? resolveAll(act(x, "p1", { type: "chooseCards", cardId: c, cardIds: [x.cards[c]!.cardChoice!.options[0]!] })) : x;
    };
    bloque = act(defausse(bloque), "p1", { type: "nextStep", to: "declareBlockers" });
    bloque = resolveAll(act(bloque, "p2", { type: "declareBlockers", blocks: [{ cardId: mur, attackerId: p }] }));
    expect(bloque.delayedTriggers).toHaveLength(1);
    expect(bloque.cards[mur]!.zone).toBe("battlefield");
    bloque = act(bloque, "p1", { type: "nextStep", to: "endCombat" });
    expect(bloque.stack).toHaveLength(1);
    bloque = resolveAll(bloque);
    expect(bloque.cards[mur]!.zone).toBe("graveyard");

    let libre = defausse(resolveAll(attaquer(tenter(g, 4, p), p)));
    libre = act(libre, "p1", { type: "nextStep", to: "declareBlockers" });
    if (libre.turn.step === "declareBlockers") libre = act(libre, "p2", { type: "declareBlockers", blocks: [] });
    if (libre.turn.step !== "combatDamage") libre = act(libre, "p1", { type: "nextStep", to: "combatDamage" });
    libre = resolveAll(libre);
    expect([libre.players.p2!.life, libre.players.p3!.life]).toEqual([35, 37]);
  });

  it("le porteur cesse de l'être quand un autre joueur en prend le contrôle, même s'il revient (701.54a)", () => {
    let g = toMain(newTestGame(2));
    let p: string;
    [g, p] = put(g, "p1", creature("Porteur", 2, 2));
    g = tenter(g, 1, p);
    expect(g.players.p1!.ring!.bearer).toBe(p);
    // Une seule cible possible : la capacité la prend d'office.
    [g] = put(g, "p2", permanent("Emprise", "When Emprise enters, gain control of target creature."));
    g = resolveAll(g);
    expect(g.cards[p]!.controllerId).toBe("p2");
    expect(g.players.p1!.ring).toEqual({ tempted: 1 });
  });

  it("Mardu Blazebringer : « sacrifice it at end of combat » passe par la pile", () => {
    const mardu = fakeCard("Mardu Blazebringer", { typeLine: "Creature — Ogre Warrior", power: "4", toughness: "4", oracleText: "When Mardu Blazebringer attacks or blocks, sacrifice it at end of combat." });
    expect(cardSupport(mardu).level).toBe("full");
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", mardu);
    g = resolveAll(attaquer(g, id));
    g = act(g, "p1", { type: "nextStep", to: "endCombat" });
    expect(g.cards[id]!.zone).toBe("battlefield");
    expect(g.stack).toHaveLength(1);
    expect(resolveAll(g).cards[id]!.zone).toBe("graveyard");
  });
});
