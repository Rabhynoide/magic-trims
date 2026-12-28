import { describe, expect, it } from "vitest";
import { cardSupport, isLegalTarget } from "../src/effects.js";
import { grantKeywords } from "../src/reducer-sorts.js";
import { keywordBadges } from "../src/keyword-badges.js";
import { createGame } from "../src/setup.js";
import type { CardData, GameState } from "../src/types.js";
import { act, creature, mana, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";
import { endTurn, fakeCard, fakeDeck, keepAllHands, newTestGame, openingTestGame } from "./helpers.js";

const journal = (g: GameState) => g.log.map((l) => l.message);

describe("103.5c : premier mulligan (#1142)", () => {
  it("en duel, il coûte une carte", () => {
    const g = act(openingTestGame(2), "p1", { type: "mulligan" });
    expect(g.players.p1!.mulliganBottom).toBe(1);
    expect(journal(g).at(-1)).toContain("1 carte au-dessous");
  });
  it("à trois joueurs et plus, il reste gratuit", () => {
    const g = act(openingTestGame(3), "p1", { type: "mulligan" });
    expect(g.players.p1!.mulliganBottom).toBe(0);
    expect(journal(g).at(-1)).toContain("gratuit");
  });
});

describe("508.8 : quitter la déclaration sans attaquer (#1140)", () => {
  const pret = () => {
    const [g, id] = put(toMain(newTestGame(2)), "p1", creature("Ours", 2, 2));
    return { g: act(g, "p1", { type: "nextStep", to: "declareAttackers" }), id };
  };
  it("mène droit à la fin de combat", () => {
    const g = act(pret().g, "p1", { type: "nextStep" });
    expect(g.turn.step).toBe("endCombat");
    expect(journal(g).some((m) => m.includes("n'attaque pas"))).toBe(true);
  });
  it("même en demandant une étape sautée", () => {
    expect(act(pret().g, "p1", { type: "nextStep", to: "combatDamage" }).turn.step).toBe("endCombat");
  });
  it("une attaque déclarée garde ses étapes", () => {
    const { g, id } = pret();
    const attaque = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: id, defender: "p2" }] });
    expect(act(attaque, "p1", { type: "nextStep" }).turn.step).toBe("declareBlockers");
  });
  it("une créature qui doit attaquer bloque toujours l'avancée (508.1d)", () => {
    const [g0] = put(toMain(newTestGame(2)), "p1", creature("Enragé", 2, 2, { oracleText: "Enragé attacks each combat if able." }));
    const g = act(g0, "p1", { type: "nextStep", to: "declareAttackers" });
    expect(refuse(g, "p1", { type: "nextStep" })).toMatch(/attaque à chaque combat/);
  });
});

describe("702.11d : « hexproof from [qualité] » (#1128)", () => {
  /** p2 contrôle la créature ; un sort de p1 de ces couleurs et de ce type peut-il la cibler ? */
  const ciblable = (texte: string, source: Partial<CardData>, joueur = "p1") => {
    let g: GameState, cible: string, src: string;
    [g, cible] = put(toMain(newTestGame(2)), "p2", creature("Cible", 2, 2, { oracleText: texte, keywords: ["Hexproof from", "Hexproof"] }));
    [g, src] = put(g, joueur, fakeCard("Source", { typeLine: "Artifact", colors: [], ...source }));
    return isLegalTarget(g, { label: "créature", permanent: { types: ["creature"], notTypes: [] } }, { kind: "card", id: cible }, joueur, src);
  };
  it("Knight of Grace : seul le noir des adversaires est arrêté", () => {
    const noir = "First strike\nHexproof from black (This creature can't be the target of black spells or abilities your opponents control.)";
    expect(ciblable(noir, { colors: ["B"] })).toBe(false);
    expect(ciblable(noir, { colors: ["W", "B"] })).toBe(false);
    expect(ciblable(noir, { colors: ["R"] })).toBe(true);
    expect(ciblable(noir, {})).toBe(true);
    expect(ciblable(noir, { colors: ["B"] }, "p2")).toBe(true);
  });
  it("monocolore, multicolore, chaque couleur", () => {
    expect(ciblable("Flying, hexproof from monocolored", { colors: ["R"] })).toBe(false);
    expect(ciblable("Flying, hexproof from monocolored", { colors: ["R", "G"] })).toBe(true);
    expect(ciblable("Flying, hexproof from multicolored", { colors: ["R", "G"] })).toBe(false);
    expect(ciblable("Hexproof from each color", { colors: ["R"] })).toBe(false);
    expect(ciblable("Hexproof from each color", {})).toBe(true);
  });
  it("Nevinyrral : une liste de types", () => {
    const liste = "Hexproof from artifacts, creatures, and enchantments";
    expect(ciblable(liste, { typeLine: "Artifact" })).toBe(false);
    expect(ciblable(liste, { typeLine: "Creature — Elf", power: "1", toughness: "1" })).toBe(false);
    expect(ciblable(liste, { typeLine: "Enchantment" })).toBe(false);
    expect(ciblable(liste, { typeLine: "Planeswalker — Test" })).toBe(true);
  });
  it("Volatile Stormdrake : les capacités, quelle que soit la source", () => {
    expect(ciblable("Flying, hexproof from activated and triggered abilities", {})).toBe(false);
  });
  it("la défense talismanique entière arrête tout", () => {
    expect(ciblable("Hexproof", {})).toBe(false);
    expect(ciblable("Hexproof\nHexproof from black", { colors: ["R"] })).toBe(false);
  });
  it("la forme partielle donnée par un effet compte, avec son icône", () => {
    let g: GameState, porteur: string, noir: string, rouge: string;
    [g, porteur] = put(toMain(newTestGame(2)), "p2", creature("Porteur", 2, 2));
    [g, noir] = put(g, "p1", fakeCard("Noir", { typeLine: "Artifact", colors: ["B"] }));
    [g, rouge] = put(g, "p1", fakeCard("Rouge", { typeLine: "Artifact", colors: ["R"] }));
    const spec = { label: "créature", permanent: { types: ["creature" as const], notTypes: [] } };
    const cible = (src: string) => isLegalTarget(g, spec, { kind: "card", id: porteur }, "p1", src);
    grantKeywords(g, g.cards[porteur]!, ["hexproof from black"]);
    expect([cible(noir), cible(rouge)]).toEqual([false, true]);
    expect(keywordBadges(g, g.cards[porteur]!)).toContainEqual({ id: "hexproof", from: ["black"] });
  });
  it("les cartes sont gérées", () => {
    for (const texte of ["First strike\nHexproof from black", "Hexproof from artifacts, creatures, and enchantments", "Flying, lifelink, hexproof from planeswalkers", "Reach, hexproof from blue"]) {
      expect(cardSupport(creature("Test", 2, 2, { oracleText: texte })), texte).toEqual({ level: "full", unknown: [] });
    }
    expect(cardSupport(creature("Test", 2, 2, { oracleText: "Hexproof from nonsense" })).level).not.toBe("full");
  });
});

describe("700.4 : « meurt » seulement au cimetière (#1141)", () => {
  const blesser = (finalite: boolean) => {
    let [g, id] = put(toMain(newTestGame(2)), "p2", creature("Blessée", 2, 2));
    if (finalite) g = act(g, "p2", { type: "adjustCardCounter", cardId: id, kind: "finality", delta: 1 });
    g = structuredClone(g);
    g.cards[id]!.damage = 5;
    return { g: act(g, "p1", { type: "adjustLife", playerId: "p1", delta: 1 }), id };
  };
  it("marqueur de finalité : exilée, sans « meurt »", () => {
    const { g, id } = blesser(true);
    expect(g.cards[id]!.zone).toBe("exile");
    expect(journal(g).some((m) => m.includes("Blessée est exilé"))).toBe(true);
    expect(journal(g).some((m) => m.includes("Blessée meurt"))).toBe(false);
  });
  it("sans remplacement, elle meurt", () => {
    const { g, id } = blesser(false);
    expect(g.cards[id]!.zone).toBe("graveyard");
    expect(journal(g).some((m) => m.includes("Blessée meurt"))).toBe(true);
  });
});

describe("901 : dé planaire (#1122)", () => {
  const plan = (n: string, phenomene = false) => fakeCard(n, { typeLine: phenomene ? "Phenomenon" : "Plane — Test" });
  const partie = (plans = Array.from({ length: 10 }, (_, i) => plan(`Plan ${i}`)), seed = 42) =>
    keepAllHands(createGame({ id: "t", seed, randomTurnOrder: false, planarDeck: plans, players: ["Alice", "Bruno", "Chloé"].map((name, i) => ({ id: `p${i + 1}`, name, deck: fakeDeck(name), priorityStops: [] })) }));
  const lancer = (g: GameState) => act(g, "p1", { type: "rollPlanarDie" });

  it("seulement le joueur actif, pendant une phase principale", () => {
    const g = partie();
    expect(refuse(g, "p1", { type: "rollPlanarDie" })).toMatch(/phase principale/);
    expect(refuse(toMain(g), "p2", { type: "rollPlanarDie" })).toMatch(/pendant ton tour/);
    const opening = createGame({ id: "t", seed: 1, randomTurnOrder: false, planarDeck: [plan("A"), plan("B")], players: ["A", "B"].map((name, i) => ({ id: `p${i + 1}`, name, deck: fakeDeck(name) })) });
    expect(refuse(opening, "p1", { type: "rollPlanarDie" })).toBeTruthy();
  });

  it("le premier lancer est gratuit, le suivant coûte {1}, puis {2} ; le compte repart au tour suivant", () => {
    let g = resolveAll(lancer(toMain(partie())));
    expect(refuse(g, "p1", { type: "rollPlanarDie" })).toBeTruthy();
    g = resolveAll(lancer(mana(g, "p1", "C")));
    expect(g.players.p1!.manaPool.C).toBe(0);
    expect(refuse(mana(g, "p1", "C"), "p1", { type: "rollPlanarDie" })).toBeTruthy();
    g = resolveAll(lancer(mana(g, "p1", "CC")));
    expect(g.turn.planarDieRolls).toBe(3);
    expect(endTurn(g, "p1").turn.planarDieRolls).toBe(0);
  });

  it("le symbole de Planeswalker met la capacité de transplanation sur la pile (901.8)", () => {
    for (let seed = 1; seed < 200; seed++) {
      let g = toMain(partie(undefined, seed));
      const avant = g.plane[0];
      g = lancer(g);
      if (!journal(g).some((m) => m.includes(": planeswalk !"))) continue;
      expect(g.stack).toHaveLength(1);
      expect(g.plane[0]).toBe(avant);
      expect(refuse(g, "p1", { type: "rollPlanarDie" })).toBeTruthy();
      g = resolveAll(g);
      expect(g.stack).toHaveLength(0);
      expect(g.plane).toHaveLength(1);
      expect(g.plane[0]).not.toBe(avant);
      return;
    }
    throw new Error("Aucune graine ne donne le symbole de Planeswalker.");
  });

  it("la partie commence sur un plan et un phénomène ne reste pas face visible (901.5, 704.6f)", () => {
    for (let seed = 1; seed < 12; seed++) {
      let g = toMain(partie([plan("P1"), plan("P2"), ...Array.from({ length: 6 }, (_, i) => plan(`Phénomène ${i}`, true))], seed));
      const type = () => g.cardData[g.cards[g.plane[0]!]!.cardId]!.typeLine;
      expect(type()).toContain("Plane");
      for (let i = 0; i < 6; i++) g = resolveAll(lancer(mana(g, "p1", "CCCCCC")));
      expect(type()).toContain("Plane");
      expect(g.plane).toHaveLength(1);
    }
  });
});
