import { describe, expect, it } from "vitest";
import { creatureStats, isCreature } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { currentTypeLine } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { act, creature, inHand, inLibrary, mana, pending, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";
import { fakeCard, newTestGame } from "./helpers.js";
import deck from "./blast-oracle.json" with { type: "json" };

type OracleCard = { name: string; typeLine: string; oracleText?: string };

/** Une carte du deck Blast from the Past, avec son texte Oracle exact (fichier monté hors ligne depuis les préconstruits). */
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText ?? "", ...extra });
}

const relic = (name: string, mv = 2) => fakeCard(name, { typeLine: "Artifact", manaCost: `{${mv}}`, manaValue: mv, colors: [] });
const field = (g: GameState, p: string, name: string) => g.players[p]!.zones.battlefield.filter((id) => g.cardData[g.cards[id]!.cardId]?.name === name);

describe("Deck Blast from the Past : support", () => {
  it("les 37 cartes sont lues entièrement", () => {
    const cards = deck as OracleCard[];
    expect(cards.length).toBe(37);
    for (const c of cards) expect(cardSupport(real(c.name)), c.name).toEqual({ level: "full", unknown: [] });
  });
});

describe("The Fourth Doctor : une fois par tour depuis le dessus de la bibliothèque", () => {
  it("lance un sort historique du dessus, crée une Nourriture, puis plus rien ce tour", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("The Fourth Doctor", { power: "2", toughness: "4" }));
    let top: string;
    [g, top] = inLibrary(g, "p1", relic("Montre à gousset", 1), 0);
    [g] = inLibrary(g, "p1", relic("Tournevis", 1), 1);
    g = mana(g, "p1", "C");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: top }));
    expect(g.cards[top]!.zone).toBe("battlefield");
    expect(field(g, "p1", "Food").length + field(g, "p1", "Nourriture").length).toBe(1);
    const next = g.players.p1!.zones.library[0]!;
    g = mana(g, "p1", "C");
    expect(refuse(g, "p1", { type: "castSpell", cardId: next })).toMatch(/main/);
  });

  it("refuse un sort non historique", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("The Fourth Doctor", { power: "2", toughness: "4" }));
    let top: string;
    [g, top] = inLibrary(g, "p1", creature("Ours", 2, 2, { manaCost: "{1}", manaValue: 1 }), 0);
    g = mana(g, "p1", "C");
    expect(refuse(g, "p1", { type: "castSpell", cardId: top })).toMatch(/main/);
  });
});

describe("The Eighth Doctor : un permanent historique du cimetière, exilé s'il part", () => {
  it("lance un artefact du cimetière ; détruit, il est exilé", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("The Eighth Doctor", { power: "3", toughness: "3" }));
    let art: string;
    [g, art] = inHand(g, "p1", relic("Clé du temps", 1));
    g = resolveAll(act(g, "p1", { type: "moveCard", cardId: art, to: "graveyard", force: true }));
    g = mana(g, "p1", "C");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: art }));
    expect(g.cards[art]!.zone).toBe("battlefield");
    expect(g.cards[art]!.exileIfLeavesBattlefield).toBe(true);
    g = act(g, "p1", { type: "moveCard", cardId: art, to: "graveyard" });
    expect(g.cards[art]!.zone).toBe("exile");
  });
});

describe("Displaced Dinosaurs : un permanent historique arrive en créature 7/7 Dinosaure", () => {
  it("un artefact devient 7/7 en plus de ses types", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Displaced Dinosaurs", { power: "7", toughness: "7" }));
    let art: string;
    [g, art] = put(g, "p1", relic("Cabine"), 0);
    expect(isCreature(g, g.cards[art]!)).toBe(true);
    expect(creatureStats(g, g.cards[art]!)).toMatchObject({ power: 7, toughness: 7 });
    expect(currentTypeLine(g, g.cards[art]!)).toMatch(/Artifact.*Creature.*Dinosaur|Creature.*Artifact.*Dinosaur/);
  });
});

describe("The Five Doctors : chercher des Docteurs, kicker sur le champ de bataille", () => {
  it("kickée, les Docteurs trouvés arrivent sur le champ de bataille", () => {
    let g = toMain(newTestGame(2));
    let doc: string, spell: string;
    [g, doc] = inLibrary(g, "p1", fakeCard("Un Docteur", { typeLine: "Legendary Creature — Time Lord Doctor", power: "2", toughness: "2" }), 3);
    [g, spell] = inHand(g, "p1", real("The Five Doctors", { manaCost: "{2}{G}", manaValue: 3, colors: ["G"] }));
    g = mana(g, "p1", "GCCCCCCC");
    g = act(g, "p1", { type: "castSpell", cardId: spell, kicked: true });
    g = resolveAll(g);
    g = act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: ["choix:Bibliothèque"] });
    g = act(g, "p1", { type: "chooseCards", cardId: pending(g)!, cardIds: [doc] });
    g = resolveAll(g);
    expect(g.cards[doc]!.zone).toBe("battlefield");
  });
});

describe("The Seventh Doctor : pari du joueur défenseur", () => {
  it("pari faux : le sort se lance gratuitement ; refus : enquête", () => {
    let g = toMain(newTestGame(2));
    let doc: string, card: string;
    [g, doc] = put(g, "p1", real("The Seventh Doctor", { power: "3", toughness: "6" }));
    [g, card] = inHand(g, "p1", creature("Grand Ours", 5, 5, { manaCost: "{4}{G}", manaValue: 5 }), 0);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: doc, defender: "p2" }] });
    g = resolveAll(g);
    expect(g.replacementChoice?.what).toMatch(/choisis une carte de ta main/);
    g = act(g, "p1", { type: "chooseReplacement", optionId: card });
    expect(g.replacementChoice?.what).toMatch(/supérieure à 0/);
    // Le défenseur parie « pas supérieure » : il se trompe (valeur de mana 5).
    g = act(g, "p2", { type: "chooseReplacement", optionId: "moins" });
    expect(g.pendingCast?.cardId).toBe(card);
    g = act(g, "p1", { type: "declineCast", cardId: card });
    g = resolveAll(g);
    expect(g.cards[card]!.zone).toBe("hand");
    expect(field(g, "p1", "Clue").length + field(g, "p1", "Indice").length).toBe(1);
  });

  it("pari juste : pas de lancer, enquête", () => {
    let g = toMain(newTestGame(2));
    let doc: string, card: string;
    [g, doc] = put(g, "p1", real("The Seventh Doctor", { power: "3", toughness: "6" }));
    [g, card] = inHand(g, "p1", creature("Grand Ours", 5, 5, { manaCost: "{4}{G}", manaValue: 5 }), 0);
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: doc, defender: "p2" }] });
    g = resolveAll(g);
    g = act(g, "p1", { type: "chooseReplacement", optionId: card });
    g = act(g, "p2", { type: "chooseReplacement", optionId: "plus" });
    g = resolveAll(g);
    expect(g.pendingCast).toBeUndefined();
    expect(field(g, "p1", "Clue").length + field(g, "p1", "Indice").length).toBe(1);
  });
});

describe("Time Lord Regeneration : capacité donnée jusqu'à la fin du tour", () => {
  it("le Seigneur du Temps qui meurt révèle jusqu'à une créature Time Lord", () => {
    let g = toMain(newTestGame(2));
    let lord: string, spell: string, next: string;
    [g, lord] = put(g, "p1", fakeCard("Seigneur", { typeLine: "Creature — Time Lord", power: "2", toughness: "2" }));
    [g, next] = inLibrary(g, "p1", fakeCard("Autre Seigneur", { typeLine: "Creature — Time Lord", power: "3", toughness: "3" }), 2);
    [g, spell] = inHand(g, "p1", real("Time Lord Regeneration", { manaCost: "{U}", manaValue: 1, colors: ["U"] }));
    g = mana(g, "p1", "U");
    g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: lord }] });
    g = resolveAll(g);
    g = act(g, "p1", { type: "moveCard", cardId: lord, to: "graveyard" });
    g = resolveAll(g);
    expect(g.cards[next]!.zone).toBe("battlefield");
  });
});

describe("Sacrifier un nombre quelconque de permanents (Nyssa of Traken, Pitiless Carnage)", () => {
  it("« then draw that many cards » pioche autant que de permanents sacrifiés", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, spell: string;
    [g, a] = put(g, "p1", relic("Rouage"));
    [g, b] = put(g, "p1", relic("Engrenage"));
    [g, spell] = inHand(g, "p1", fakeCard("Carnage", { typeLine: "Sorcery", manaCost: "{B}", manaValue: 1, colors: ["B"], oracleText: "Sacrifice any number of permanents you control, then draw that many cards." }));
    g = mana(g, "p1", "B");
    const hand = g.players.p1!.zones.hand.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    g = act(g, "p1", { type: "chooseReplacement", optionId: a });
    // Plus aucun autre permanent : le choix s'arrête de lui-même.
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: b }));
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.players.p1!.zones.hand.length).toBe(hand - 1 + 2);
  });
});
