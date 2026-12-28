import { describe, expect, it } from "vitest";
import { applyAction, type GameAction } from "./preparation.js";
import { chooseBotAction } from "../src/bot.js";
import { chooseSearchAction } from "../src/ia/recherche.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, openingTestGame } from "./helpers.js";

function agir(g: GameState, acteur: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId: acteur, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Met la carte dans une zone de ce joueur (à la place d'une carte de sa bibliothèque). */
function mettre(g0: GameState, qui: string, data: CardData, zone: "battlefield" | "hand" = "battlefield"): [GameState, string] {
  let g = structuredClone(g0);
  const id = g.players[qui]!.zones.library[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...data, id: g.cards[id]!.cardId };
  g = structuredClone(agir(g, qui, { type: "moveCard", cardId: id, to: zone, force: true }));
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

const bete = (n: number, texte = "") => fakeCard(`Bête ${n}`, { typeLine: "Creature — Beast", power: String(n), toughness: String(n), oracleText: texte, keywords: texte ? [texte] : [] });

describe("bot : bloquer une créature avec la menace (702.111b, #1138)", () => {
  function attaque(force: number, pv: number, bloqueurs: number[]): { g: GameState; armee: string; ids: string[] } {
    let g = newTestGame(2);
    let armee: string;
    [g, armee] = mettre(g, "p1", bete(force, "Menace"));
    const ids: string[] = [];
    for (const n of bloqueurs) {
      let id: string;
      [g, id] = mettre(g, "p2", bete(n));
      ids.push(id);
    }
    g.players.p2!.life = pv;
    g = agir(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = agir(g, "p1", { type: "declareAttackers", attackers: [{ cardId: armee, defender: "p2" }] });
    g = agir(g, "p1", { type: "nextStep" });
    return { g, armee, ids };
  }
  const bloqueursChoisis = (g: GameState) => {
    const a = chooseBotAction(g, "p2");
    if (a?.type !== "declareBlockers") throw new Error(JSON.stringify(a));
    agir(g, "p2", a);
    return a.blocks.map((b) => b.cardId).sort();
  };

  it("blessures mortelles : deux bloqueurs, ceux qui tuent l'attaquant", () => {
    const { g, ids } = attaque(10, 9, [1, 5, 1, 5]);
    expect(bloqueursChoisis(g)).toEqual([ids[1], ids[3]].sort());
  });
  it("blessures mortelles, rien ne peut la tuer : les deux plus faibles", () => {
    const { g, ids } = attaque(10, 9, [3, 1, 2]);
    expect(bloqueursChoisis(g)).toEqual([ids[1], ids[2]].sort());
  });
  it("un seul bloqueur possible, ou pas de danger : aucun blocage", () => {
    expect(bloqueursChoisis(attaque(10, 9, [5]).g)).toEqual([]);
    expect(bloqueursChoisis(attaque(10, 40, [5, 5]).g)).toEqual([]);
  });
  it("sans danger mais sans risque : les deux bloqueurs survivent", () => {
    expect(bloqueursChoisis(attaque(2, 40, [3, 3]).g)).toHaveLength(2);
  });
});

describe("bot Difficile : main de départ (#1087)", () => {
  it("avec un seul terrain, il refait sa main au lieu de chercher", () => {
    const g = openingTestGame(2, 7);
    g.players.p2!.zones.hand.forEach((id, i) => {
      const cardId = g.cards[id]!.cardId;
      g.cardData[cardId] = i < 1 ? fakeCard("Île", { id: cardId, typeLine: "Basic Land — Island", manaCost: "", manaValue: 0 }) : fakeCard(`Sort ${i}`, { id: cardId, typeLine: "Creature — Bear", manaCost: "{1}{U}", manaValue: 2 });
    });
    expect(chooseSearchAction(g, "p2", { timeMs: 200 })).toEqual({ type: "mulligan" });
  });
});

describe("couleur choisie en arrivant, sans réponse du joueur (#1139)", () => {
  const thriving = fakeCard("Thriving Isle", { typeLine: "Land", manaCost: "", manaValue: 0, oracleText: "This land enters tapped. As it enters, choose a color other than blue.\n{T}: Add {U} or one mana of the chosen color." });
  /** p1 : commandant bleu, noir et rouge, et un deck où le rouge est le plus demandé. */
  function partie(): GameState {
    const g = structuredClone(newTestGame(2));
    for (const c of Object.values(g.cards)) {
      if (c.ownerId !== "p1") continue;
      const d = g.cardData[c.cardId]!;
      g.cardData[c.cardId] = c.isCommander ? { ...d, colorIdentity: ["U", "B", "R"], manaCost: "{U}{B}{R}" } : { ...d, manaCost: "{1}{R}" };
    }
    return g;
  }
  it("Thriving Isle : la couleur la plus demandée de l'identité du commandant, écrite en français", () => {
    const [g0, id] = mettre(partie(), "p1", thriving, "hand");
    const g = agir(agir(g0, "p1", { type: "nextStep", to: "main1" }), "p1", { type: "playLand", cardId: id });
    expect(g.cards[id]!.chosenType).toBe("R");
    expect(g.log.some((l) => l.message.includes("couleur choisie « rouge »"))).toBe(true);
  });
  it("protection contre la couleur choisie : la couleur des adversaires", () => {
    let g = partie();
    [g] = mettre(g, "p2", { ...bete(2), colors: ["W"] });
    let id: string;
    [g, id] = mettre(g, "p1", fakeCard("Voice of All", { typeLine: "Creature — Angel", power: "2", toughness: "2", oracleText: "Flying\nAs this creature enters, choose a color.\nThis creature has protection from the chosen color." }));
    expect(g.cards[id]!.chosenType).toBe("W");
  });
});

describe("journal : un sort lancé avec un coût alternatif donné par un permanent (#1144)", () => {
  it("Omniscience : une seule ligne, avec la source", () => {
    let g = newTestGame(2);
    [g] = mettre(g, "p1", fakeCard("Omniscience", { typeLine: "Enchantment", manaCost: "{7}{U}{U}{U}", manaValue: 10, oracleText: "You may cast spells from your hand without paying their mana costs." }));
    let id: string;
    [g, id] = mettre(g, "p1", fakeCard("Divination", { typeLine: "Sorcery", manaCost: "{2}{U}", manaValue: 3, oracleText: "Draw two cards." }), "hand");
    g = agir(g, "p1", { type: "nextStep", to: "main1" });
    g = agir(g, "p1", { type: "castSpell", cardId: id, grantedAlt: "free" });
    const lignes = g.log.filter((l) => l.message.includes("lance Divination"));
    expect(lignes).toHaveLength(1);
    expect(lignes[0]!.message).toContain("(coût alternatif : Omniscience) sans payer de mana");
  });
});
