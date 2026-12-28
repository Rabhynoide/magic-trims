import { describe, expect, it } from "vitest";
import { applyAction, type GameAction } from "./preparation.js";
import { chooseBotAction } from "../src/bot.js";
import { suggestPayment, tryAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

// Capacités de mana qui coûtent du mana (Signets, terrains filtres) pendant un paiement : 601.2g, 605.3a (#1143).

function agir(g: GameState, action: GameAction, acteur = "p1"): GameState {
  const r = applyAction(g, { actorId: acteur, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function mettre(g0: GameState, data: CardData, zone: "battlefield" | "hand" = "battlefield"): [GameState, string] {
  let g = structuredClone(g0);
  const id = g.players.p1!.zones.library[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...data, id: g.cards[id]!.cardId };
  g = structuredClone(agir(g, { type: "moveCard", cardId: id, to: zone, force: true }));
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
const terrain = (nom: string, texte: string) => fakeCard(nom, { typeLine: "Land", manaCost: "", manaValue: 0, oracleText: texte });
const artefact = (nom: string, texte: string) => fakeCard(nom, { typeLine: "Artifact", manaCost: "{2}", manaValue: 2, oracleText: texte });
const CARTES = {
  swamp: terrain("Swamp", "{T}: Add {B}."),
  mountain: terrain("Mountain", "{T}: Add {R}."),
  passage: terrain("Rogue's Passage", "{T}: Add {C}."),
  solRing: artefact("Sol Ring", "{T}: Add {C}{C}."),
  dimir: artefact("Dimir Signet", "{1}, {T}: Add {U}{B}."),
  izzet: artefact("Izzet Signet", "{1}, {T}: Add {U}{R}."),
  ruins: terrain("Sunken Ruins", "{T}: Add {C}.\n{U/B}, {T}: Add {U}{U}, {U}{B}, or {B}{B}."),
  prism: artefact("Prophetic Prism", "{1}, {T}: Add one mana of any color."),
} satisfies Record<string, CardData>;
type Nom = keyof typeof CARTES;

/** Ces permanents dégagés, et un sort de créature de ce coût en main. */
function table(noms: Nom[], cout: string): { g: GameState; ids: string[]; sort: string } {
  let g = agir(newTestGame(2), { type: "nextStep", to: "main1" });
  const ids: string[] = [];
  for (const n of noms) {
    let id: string;
    [g, id] = mettre(g, CARTES[n]);
    ids.push(id);
  }
  let sort: string;
  [g, sort] = mettre(g, fakeCard("Sort", { typeLine: "Creature — Bear", manaCost: cout, manaValue: 2, power: "2", toughness: "2" }), "hand");
  return { g, ids, sort };
}
const lancer = (t: { g: GameState; sort: string }) => agir(t.g, { type: "castSpell", cardId: t.sort });
const engages = (g: GameState, ids: string[]) => ids.filter((id) => g.cards[id]!.tapped);
const reserve = (g: GameState) => Object.values(g.players.p1!.manaPool).reduce((a, b) => a + b, 0);

describe("paiement automatique avec une capacité de mana payante", () => {
  it("Dimir Signet payé par Rogue's Passage : {1}{U}, le Marais reste dégagé", () => {
    const t = table(["swamp", "passage", "dimir"], "{1}{U}");
    const g = lancer(t);
    expect(g.cards[t.sort]!.zone).toBe("stack");
    expect(engages(g, t.ids)).toEqual([t.ids[1], t.ids[2]]);
    expect(reserve(g)).toBe(0);
  });
  it("{2}{U}{B}{R} avec Marais, Rogue's Passage, Montagne, Sol Ring et Dimir Signet : tout est engagé", () => {
    const t = table(["swamp", "passage", "mountain", "solRing", "dimir"], "{2}{U}{B}{R}");
    const g = lancer(t);
    expect(g.cards[t.sort]!.zone).toBe("stack");
  });
  it("la bonne source paie le Signet : la Montagne reste pour {R}", () => {
    const t = table(["mountain", "swamp", "dimir"], "{U}{R}{B}");
    const g = lancer(t);
    expect(engages(g, t.ids)).toHaveLength(3);
    expect(reserve(g)).toBe(0);
  });
  it("deux Signets à la suite : un Marais finit par donner {U}{U}{R}", () => {
    const g = lancer(table(["swamp", "dimir", "izzet"], "{U}{R}{B}"));
    expect(reserve(g)).toBe(0);
  });
  it("terrain filtre : Marais et Sunken Ruins donnent {U}{U}, sans question en attente", () => {
    const t = table(["swamp", "ruins"], "{U}{U}");
    const g = lancer(t);
    expect(g.pendingMana).toBeUndefined();
    expect(reserve(g)).toBe(0);
  });
  it("Prophetic Prism change la couleur d'un mana, sans en ajouter", () => {
    expect(lancer(table(["swamp", "passage", "prism"], "{1}{U}")).players.p1!.manaPool.B).toBe(0);
    const t = table(["swamp", "prism"], "{1}{U}");
    expect(tryAction(t.g, { actorId: "p1", action: { type: "castSpell", cardId: t.sort } }).ok).toBe(false);
  });
  it("sans rien pour payer le {1}, le Signet ne sert à rien ; quand les terrains suffisent, il n'est pas engagé", () => {
    const seul = table(["dimir"], "{U}");
    expect(tryAction(seul.g, { actorId: "p1", action: { type: "castSpell", cardId: seul.sort } }).ok).toBe(false);
    const t = table(["swamp", "passage", "dimir"], "{1}{B}");
    expect(engages(lancer(t), t.ids)).toEqual([t.ids[0], t.ids[1]]);
  });
  it("un Signet déjà engagé, ou engagé par le coût de sa propre capacité, ne paie pas", () => {
    const t = table(["swamp", "passage", "dimir"], "{1}{U}");
    t.g.cards[t.ids[2]!]!.tapped = true;
    expect(tryAction(t.g, { actorId: "p1", action: { type: "castSpell", cardId: t.sort } }).ok).toBe(false);
  });
});

describe("proposition de paiement et choix du joueur", () => {
  it("la proposition nomme la capacité du Signet, et le moteur l'accepte telle quelle", () => {
    const t = table(["swamp", "passage", "dimir"], "{1}{U}");
    const plan = suggestPayment(t.g, "p1", { type: "castSpell", cardId: t.sort })!;
    expect(plan.cost).toBe("{1}{U}");
    expect(plan.sources).toEqual([{ cardId: t.ids[1], choice: 0 }, { cardId: t.ids[2], ability: 0, mana: ["U", "B"] }]);
    const g = agir(t.g, { type: "castSpell", cardId: t.sort, payWith: plan.sources });
    expect(g.cards[t.sort]!.zone).toBe("stack");
  });
  it("un Signet choisi sans mana pour le payer est refusé, sans rien engager d'autre", () => {
    const t = table(["swamp", "passage", "dimir"], "{1}{U}");
    const r = applyAction(t.g, { actorId: "p1", action: { type: "castSpell", cardId: t.sort, payWith: [{ cardId: t.ids[2]!, ability: 0 }] } });
    expect(r.ok).toBe(false);
  });
});

describe("bot", () => {
  it("lance sa créature bleue grâce au Signet (partie du 28 décembre 2026)", () => {
    const t = table(["swamp", "passage", "dimir"], "{1}{U}");
    let g = structuredClone(t.g);
    for (const id of g.players.p1!.zones.hand) if (id !== t.sort) g.cardData[g.cards[id]!.cardId] = fakeCard("Rituel", { id: g.cards[id]!.cardId, typeLine: "Sorcery", manaCost: "{9}", manaValue: 9 });
    const a = chooseBotAction(g, "p1");
    expect(a).toEqual({ type: "castSpell", cardId: t.sort });
    g = agir(g, a!);
    expect(g.cards[t.sort]!.zone).toBe("stack");
  });
});
