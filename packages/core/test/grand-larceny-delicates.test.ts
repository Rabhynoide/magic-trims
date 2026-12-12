import { describe, expect, it } from "vitest";
import { hasKeyword } from "../src/combat.js";
import { cardSupport } from "../src/effects.js";
import { canSee } from "../src/reducer-zones.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, inLibrary, mana, put, resolveAll, toMain } from "./argentum-helpers.js";
import deck from "./grand-larceny-delicates-oracle.json" with { type: "json" };

// Deck Grand Larceny (groupe « délicates ») : texte Oracle exact (`grand-larceny-delicates-oracle.json`, bulk Scryfall du 11/12).

type OracleCard = { name: string; typeLine: string; oracleText: string; manaCost?: string; power?: string; toughness?: string };
function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost ?? "", ...(c.power !== undefined ? { power: c.power, toughness: c.toughness } : {}), ...extra });
}
const bear = (name = "Grizzly Bears", extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], power: "2", toughness: "2", ...extra });
const NAMES = ["Brainstealer Dragon", "Felix Five-Boots", "The Mimeoplasm", "Siphon Insight", "Predators' Hour", "Cunning Rhetoric"];

/** Lance une carte de la main (rang 0) et résout la pile, sans répondre aux choix. */
function cast(g: GameState, playerId: string, card: CardData, pool: string, targets?: { kind: "card" | "player"; id: string }[]): GameState {
  let id: string;
  [g, id] = inHand(g, playerId, card);
  g = mana(g, playerId, pool);
  return resolveAll(act(g, playerId, { type: "castSpell", cardId: id, ...(targets ? { targets } : {}) }));
}

/** Met une carte de la main (rang 0) au cimetière avec les données voulues. */
function inGraveyard(g: GameState, playerId: string, card: CardData): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, playerId, card);
  return [act(g, playerId, { type: "moveCard", cardId: id, to: "graveyard", force: true }), id];
}

/** Attaque `defender` avec `attackers`, sans bloqueur, jusqu'à la fin du combat (pile résolue). */
function attack(g: GameState, attackers: string[], defender: string): GameState {
  g = act(g, g.turn.activePlayerId, { type: "nextStep", to: "declareAttackers" });
  g = act(g, g.turn.activePlayerId, { type: "declareAttackers", attackers: attackers.map((cardId) => ({ cardId, defender })) });
  return advanceUntil(g, (s) => s.turn.step === "main2" && s.stack.length === 0, 40);
}

describe("Grand Larceny, cartes délicates", () => {
  it("les six cartes sont gérées", () => {
    for (const name of NAMES) expect(cardSupport(real(name)), name).toEqual({ level: "full", unknown: [] });
  });

  it("Siphon Insight : le lanceur choisit en secret la carte exilée face cachée, l'autre va dessous ; il peut la jouer tant qu'elle reste exilée", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string;
    [g, a] = inLibrary(g, "p2", bear("Ours A"), 0);
    [g, b] = inLibrary(g, "p2", bear("Ours B"), 1);
    g = cast(g, "p1", real("Siphon Insight"), "UB", [{ kind: "player", id: "p2" }]);
    expect(g.replacementChoice?.playerId).toBe("p1");
    expect(g.replacementChoice?.options.map((o) => o.id)).toEqual([a, b]);
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: b }));
    expect(g.cards[b]!.zone).toBe("exile");
    expect(g.cards[b]!.faceDown).toBe(true);
    expect(canSee(g, g.cards[b]!, "p1")).toBe(true);
    expect(canSee(g, g.cards[b]!, "p2")).toBe(false);
    expect(g.players.p2!.zones.library.at(-1)).toBe(a);
    expect(g.cards[b]!.castPermission).toMatchObject({ caster: "p1", lasting: true, lands: true, anyColor: true, free: false });
    // Payé avec du mana de n'importe quelle couleur ({B}{B} pour un sort {1}{G}), même au tour suivant.
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = toMain(g);
    g = mana(g, "p1", "BB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: b }));
    expect(g.cards[b]!.zone).toBe("battlefield");
    expect(g.cards[b]!.controllerId).toBe("p1");
  });

  it("Brainstealer Dragon : à son étape de fin, le dessus de chaque bibliothèque adverse est exilé et jouable ; un permanent adverse qui arrive sous son contrôle fait perdre sa valeur de mana à son propriétaire", () => {
    let g = toMain(newTestGame(3));
    [g] = put(g, "p1", real("Brainstealer Dragon"));
    let top2: string, top3: string;
    [g, top2] = inLibrary(g, "p2", bear("Ours de p2"), 0);
    [g, top3] = inLibrary(g, "p3", fakeCard("Forêt", { typeLine: "Basic Land — Forest" }), 0);
    const own = g.players.p1!.zones.library[0]!;
    g = advanceUntil(g, (s) => s.turn.step === "end" && s.stack.length === 0 && s.cards[top2]!.zone !== "library", 20);
    g = resolveAll(g);
    for (const id of [top2, top3]) {
      expect(g.cards[id]!.zone).toBe("exile");
      expect(g.cards[id]!.castPermission).toMatchObject({ caster: "p1", lasting: true, lands: true, anyColor: true });
    }
    expect(g.cards[own]!.zone).toBe("library");
    g = endTurn(g, "p1");
    g = endTurn(g, "p2");
    g = endTurn(g, "p3");
    g = toMain(g);
    const life = g.players.p2!.life;
    g = mana(g, "p1", "BB");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: top2 }));
    expect(g.cards[top2]!.zone).toBe("battlefield");
    expect(g.players.p2!.life).toBe(life - 2);
    // Un terrain exilé ainsi se joue avec le jeu de terrain du tour (305.2).
    g = act(g, "p1", { type: "playLand", cardId: top3 });
    expect(g.cards[top3]!.zone).toBe("battlefield");
    expect(g.players.p3!.life).toBe(40);
  });

  it("Brainstealer Dragon : un permanent qu'il possède lui-même ne déclenche rien", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Brainstealer Dragon"));
    const life = g.players.p1!.life;
    g = cast(g, "p1", bear(), "GG");
    expect(g.players.p1!.life).toBe(life);
    expect(g.players.p2!.life).toBe(40);
  });

  it("Cunning Rhetoric : quand un adversaire l'attaque, le dessus de la bibliothèque de l'attaquant est exilé et jouable par son contrôleur", () => {
    let g = toMain(newTestGame(3));
    [g] = put(g, "p1", real("Cunning Rhetoric"));
    g = endTurn(g, "p1");
    g = toMain(g);
    let attacker: string;
    [g, attacker] = put(g, "p2", bear());
    const top2 = g.players.p2!.zones.library[0]!;
    const top3 = g.players.p3!.zones.library[0]!;
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: attacker, defender: "p1" }] });
    g = resolveAll(g);
    expect(g.cards[top2]!.zone).toBe("exile");
    expect(g.cards[top2]!.castPermission).toMatchObject({ caster: "p1", lasting: true, lands: true, anyColor: true });
    expect(g.cards[top3]!.zone).toBe("library");
  });

  it("Cunning Rhetoric : rien quand l'adversaire attaque un autre joueur", () => {
    let g = toMain(newTestGame(3));
    [g] = put(g, "p1", real("Cunning Rhetoric"));
    g = endTurn(g, "p1");
    g = toMain(g);
    let attacker: string;
    [g, attacker] = put(g, "p2", bear());
    const top2 = g.players.p2!.zones.library[0]!;
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: attacker, defender: "p3" }] });
    g = resolveAll(g);
    expect(g.cards[top2]!.zone).toBe("library");
  });

  it("Felix Five-Boots : une capacité déclenchée par des blessures de combat infligées à un joueur se déclenche une fois de plus (603.2d)", () => {
    let g = toMain(newTestGame(2));
    let ninja: string;
    [g] = put(g, "p1", real("Felix Five-Boots"));
    [g, ninja] = put(g, "p1", bear("Ninja", { oracleText: "Whenever this creature deals combat damage to a player, draw a card." }));
    const hand = g.players.p1!.zones.hand.length;
    g = attack(g, [ninja], "p2");
    expect(g.players.p1!.zones.hand.length).toBe(hand + 2);
  });

  it("Felix Five-Boots : rien de plus pour une créature adverse", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p2", real("Felix Five-Boots"));
    let ninja: string;
    [g, ninja] = put(g, "p1", bear("Ninja", { oracleText: "Whenever this creature deals combat damage to a player, draw a card." }));
    const hand = g.players.p1!.zones.hand.length;
    g = attack(g, [ninja], "p2");
    expect(g.players.p1!.zones.hand.length).toBe(hand + 1);
  });

  it("Predators' Hour : ses créatures gagnent la menace et exilent face cachée le dessus de la bibliothèque du joueur blessé, jouable par elle seule", () => {
    let g = toMain(newTestGame(2));
    let wolf: string;
    [g, wolf] = put(g, "p1", bear("Loup"), 1);
    g = cast(g, "p1", real("Predators' Hour"), "BC");
    expect(hasKeyword(g, g.cards[wolf]!, "Menace")).toBe(true);
    const top = g.players.p2!.zones.library[0]!;
    g = attack(g, [wolf], "p2");
    expect(g.cards[top]!.zone).toBe("exile");
    expect(g.cards[top]!.faceDown).toBe(true);
    expect(canSee(g, g.cards[top]!, "p1")).toBe(true);
    expect(canSee(g, g.cards[top]!, "p2")).toBe(false);
    expect(g.cards[top]!.castPermission).toMatchObject({ caster: "p1", lasting: true, anyColor: true });
    // Jusqu'à la fin du tour seulement.
    g = endTurn(g, "p1");
    expect(hasKeyword(g, g.cards[wolf]!, "Menace")).toBe(false);
  });

  it("The Mimeoplasm : exile deux cartes de créature des cimetières, arrive en copie de l'une avec autant de marqueurs +1/+1 que la force de l'autre", () => {
    let g = toMain(newTestGame(2));
    let big: string, small: string;
    [g, big] = inGraveyard(g, "p2", bear("Géant", { power: "5", toughness: "6", manaValue: 6 }));
    [g, small] = inGraveyard(g, "p1", bear("Lutin", { power: "3", toughness: "1" }));
    let mimeo: string;
    [g, mimeo] = inHand(g, "p1", real("The Mimeoplasm", { manaValue: 5 }));
    g = mana(g, "p1", "GUBCC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: mimeo }));
    expect(g.replacementChoice?.playerId).toBe("p1");
    g = act(g, "p1", { type: "chooseReplacement", optionId: "yes" });
    g = act(g, "p1", { type: "chooseReplacement", optionId: big });
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: small }));
    expect(g.cards[mimeo]!.zone).toBe("battlefield");
    expect(g.cardData[g.cards[mimeo]!.cardId]!.name).toBe("Géant");
    expect(g.cards[mimeo]!.counters["+1/+1"]).toBe(3);
    expect(g.cards[big]!.zone).toBe("exile");
    expect(g.cards[small]!.zone).toBe("exile");
  });

  it("The Mimeoplasm : le remplacement s'applique aussi quand il revient du cimetière, et une force « * » se lit avec sa caractéristique définie (604.3)", () => {
    let g = toMain(newTestGame(2));
    let big: string, goyf: string, mimeo: string;
    [g, big] = inGraveyard(g, "p2", bear("Géant", { power: "5", toughness: "6", manaValue: 6 }));
    [g, goyf] = inGraveyard(g, "p2", fakeCard("Tarmogoyf", { typeLine: "Creature — Lhurgoyf", manaCost: "{1}{G}", manaValue: 2, power: "*", toughness: "1+*", oracleText: "Tarmogoyf's power is equal to the number of card types among cards in all graveyards and its toughness is equal to that number plus 1." }));
    [g] = inGraveyard(g, "p1", fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", oracleText: "Éclair deals 3 damage to any target." }));
    [g, mimeo] = inGraveyard(g, "p1", real("The Mimeoplasm", { manaValue: 5 }));
    g = cast(g, "p1", fakeCard("Réanimation", { typeLine: "Sorcery", manaCost: "{B}", oracleText: "Return target creature card from your graveyard to the battlefield." }), "B", [{ kind: "card", id: mimeo }]);
    expect(g.replacementChoice?.playerId).toBe("p1");
    g = act(g, "p1", { type: "chooseReplacement", optionId: "yes" });
    g = act(g, "p1", { type: "chooseReplacement", optionId: big });
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: goyf }));
    expect(g.cards[mimeo]!.zone).toBe("battlefield");
    expect(g.cardData[g.cards[mimeo]!.cardId]!.name).toBe("Géant");
    // Créature et éphémère dans les cimetières (la Mimeoplasm qui arrive n'y est plus) : Tarmogoyf a 2 de force.
    expect(g.cards[mimeo]!.counters["+1/+1"]).toBe(2);
    expect(g.cards[goyf]!.zone).toBe("exile");
  });

  it("The Mimeoplasm : le joueur peut refuser, et sans deux cartes de créature il arrive tel quel", () => {
    let g = toMain(newTestGame(2));
    let one: string;
    [g, one] = inGraveyard(g, "p2", bear("Géant", { power: "5", toughness: "6" }));
    let mimeo: string;
    [g, mimeo] = inHand(g, "p1", real("The Mimeoplasm", { manaValue: 5 }));
    g = mana(g, "p1", "GUBCC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: mimeo }));
    expect(g.replacementChoice).toBeUndefined();
    // 0/0 sans copie : il meurt aussitôt (actions d'état).
    expect(g.cards[mimeo]!.zone).toBe("graveyard");
    expect(g.cards[one]!.zone).toBe("graveyard");
  });
});
