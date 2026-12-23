import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { cardSupport, parseSpellEffects } from "../src/index.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, newTestGame } from "./helpers.js";

// Dessus de la bibliothèque, lot 3 : brique commune (`lecteurs/dessus.ts`, `spell-exec/dessus.ts`) : regarder ou révéler, prendre, ranger le reste,
// conditions sur la carte (« If it's a … », « Otherwise », « If you do », « If you don't »), parenté (kinship), « until », bibliothèque d'un adversaire.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function setData(g: GameState, id: string, card: CardData): GameState {
  g = structuredClone(g);
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return g;
}

function resolve(g: GameState, max = 30): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !g.replacementChoice; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

/** Répond au choix en cours, puis continue la résolution. */
function reponds(g: GameState, optionId: string): GameState {
  const choix = g.replacementChoice;
  if (!choix) throw new Error("Aucun choix en cours");
  expect(choix.options.map((o) => o.id)).toContain(optionId);
  return resolve(act(g, choix.playerId, { type: "chooseReplacement", optionId }));
}

const options = (g: GameState) => g.replacementChoice?.options.map((o) => o.id);
const zone = (g: GameState, id: string | undefined) => g.cards[id!]!.zone;

const creature = (name: string, mv: number, sous = "Bear") => fakeCard(name, { typeLine: `Creature — ${sous}`, manaCost: `{${mv}}`, manaValue: mv, power: "2", toughness: "2" });
const land = (name: string) => fakeCard(name, { typeLine: "Land", manaCost: "", manaValue: 0 });
const rituel = (name: string, mv = 1) => fakeCard(name, { typeLine: "Sorcery", manaCost: `{${mv}}`, manaValue: mv, oracleText: "Draw a card." });

function dessus(g: GameState, playerId: string, top: CardData[]): [GameState, string[]] {
  const lib = g.players[playerId]!.zones.library.slice(0, top.length);
  top.forEach((c, i) => (g = setData(g, lib[i]!, c)));
  return [g, lib];
}

/** Lance le sort d'essai (première carte de la main) avec ces cartes au-dessus de la bibliothèque de p1. */
function cast(text: string, top: CardData[]): [GameState, string[]] {
  let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
  for (const id of g.players.p1!.zones.hand) g = setData(g, id, land(`Terrain ${id}`));
  let ids: string[];
  [g, ids] = dessus(g, "p1", top);
  const spell = g.players.p1!.zones.hand[0]!;
  g = setData(g, spell, fakeCard("Sort d'essai", { typeLine: "Sorcery", manaCost: "{1}", manaValue: 1, oracleText: text }));
  g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 1 });
  return [resolve(act(g, "p1", { type: "castSpell", cardId: spell })), ids];
}

/** Un permanent d'essai de p1 (posé depuis la main) et le début de son entretien suivant, ces cartes au-dessus de sa bibliothèque. */
function entretien(card: CardData, top: CardData[]): [GameState, string[], string] {
  let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
  const id = g.players.p1!.zones.hand[0]!;
  g = setData(g, id, card);
  g = resolve(act(act(g, "p1", { type: "adjustMana", mana: "C", delta: 1 }), "p1", { type: "castSpell", cardId: id }));
  g = endTurn(g, "p1");
  let ids: string[];
  [g, ids] = dessus(g, "p1", top);
  g = endTurn(g, "p2");
  g = advanceUntil(g, (x) => x.stack.length > 0 || !!x.replacementChoice);
  return [resolve(g), ids, id];
}

describe("Dessus de la bibliothèque, lot 3 : lecture", () => {
  it("prises et reste", () => {
    expect(parseSpellEffects("Look at the top four cards of your library. You may reveal a creature card and/or a land card from among them and put the revealed cards into your hand. Put the rest on the bottom of your library in any order.", "Gift of the Gargantuan")).toMatchObject({
      unknown: [],
      effects: [{ type: "topLook", count: 4 }, { type: "topTake", chacune: true, max: 2, may: true, reveal: true, to: "hand" }, { type: "topRest", to: "bottom" }],
    });
    expect(parseSpellEffects("Target player reveals cards from the top of their library until they reveal a land card, then puts those cards into their graveyard.", "X").effects).toMatchObject([{ type: "topLook", until: [{ mots: ["land"] }] }, { type: "topRest", to: "graveyard" }]);
  });

  it("ce qui n'est pas compris reste signalé", () => {
    for (const t of [
      "Look at the top four cards of your library. You may put a card with two or more colors from among them into your hand. Put the rest on the bottom of your library in any order.",
      "Reveal the top card of your library. If it's a Booster Fun card, you may put it into your hand.",
      "Reveal the top card of your library. If it's a land card, untap target creature and it gets +1/+1 until end of turn.",
    ])
      expect(parseSpellEffects(t, "X").unknown, t).not.toEqual([]);
  });

  it("une carte de créature : la phrase entière est gérée", () => {
    expect(cardSupport(fakeCard("Delver", { typeLine: "Creature — Human Wizard", oracleText: "At the beginning of your upkeep, look at the top card of your library. You may reveal that card. If an instant or sorcery card is revealed this way, transform this creature." })).level).toBe("full");
  });
});

describe("Dessus de la bibliothèque, lot 3 : jeu", () => {
  const DEUX = "Reveal the top four cards of your library. You may put a creature card and/or a land card from among them into your hand. Put the rest into your graveyard.";

  it("« a creature card and/or a land card » : au plus une de chaque", () => {
    let [g, [o1, o2, f, r]] = cast(DEUX, [creature("Ours", 2), creature("Loup", 3), land("Forêt"), rituel("Rituel")]);
    expect(options(g)?.sort()).toEqual([o1, o2, f, "stop"].sort());
    g = reponds(g, o1!);
    expect(options(g)?.sort()).toEqual([f, "stop"].sort());
    g = reponds(g, f!);
    expect([o1, o2, f, r].map((id) => zone(g, id))).toEqual(["hand", "graveyard", "hand", "graveyard"]);
  });

  it("une créature-terrain compte pour l'une ou l'autre", () => {
    let [g, [d, o, f]] = cast(DEUX, [fakeCard("Tonnelle", { typeLine: "Land Creature — Forest Dryad", manaCost: "", manaValue: 0, power: "1", toughness: "1" }), creature("Ours", 2), land("Forêt")]);
    g = reponds(g, d!);
    expect(options(g)?.sort()).toEqual([o, f, "stop"].sort());
    g = reponds(g, o!);
    expect(options(g)).toBeUndefined();
    expect([d, o, f].map((id) => zone(g, id))).toEqual(["hand", "hand", "graveyard"]);
  });

  it("refus de prendre : « If you don't » a lieu, le reste est rangé", () => {
    const texte = "Look at the top four cards of your library. You may put a land card from among them onto the battlefield tapped. If you don't, put a card from among them into your hand. Put the rest on the bottom of your library in a random order.";
    let [g, [f, o, a, b]] = cast(texte, [land("Forêt"), creature("Ours", 2), creature("Loup", 2), creature("Lynx", 2)]);
    g = reponds(g, "stop");
    g = reponds(g, o!);
    expect(zone(g, o)).toBe("hand");
    expect(g.players.p1!.zones.library.slice(-3).sort()).toEqual([f, a, b].sort());
    let [h, [f2, o2]] = cast(texte, [land("Forêt"), creature("Ours", 2), creature("Loup", 2), creature("Lynx", 2)]);
    h = reponds(h, f2!);
    expect(h.cards[f2!]).toMatchObject({ zone: "battlefield", tapped: true });
    expect(zone(h, o2)).toBe("library");
  });

  it("401.4 : le reste va au-dessous dans l'ordre choisi par le joueur", () => {
    let [g, [o, a, b]] = cast("Look at the top three cards of your library. You may reveal a creature card from among them and put it into your hand. Put the rest on the bottom of your library in any order. You gain 1 life. If you didn't put a card into your hand this way, draw a card.", [creature("Ours", 2), rituel("A"), rituel("B")]);
    if (!g.replacementChoice) throw new Error("choix attendu");
    g = reponds(g, o!);
    expect(options(g)?.sort()).toEqual([a, b].sort());
    expect(g.replacementChoice?.playerId).toBe("p1");
    g = reponds(g, b!);
    expect(zone(g, o)).toBe("hand");
    expect(g.players.p1!.zones.library.slice(-2)).toEqual([b, a]);
  });

  it("« until » : « it » est la carte trouvée, pas une autre carte révélée", () => {
    const texte = "Reveal cards from the top of your library until you reveal a creature card. If its mana value is 3 or less, put it onto the battlefield. Otherwise, put it into your hand. Put the rest on the bottom of your library in a random order.";
    const [g, [f, o]] = cast(texte, [land("Forêt"), creature("Géant", 6)]);
    expect([zone(g, f), zone(g, o)]).toEqual(["library", "hand"]);
    const [h, [, p]] = cast(texte, [land("Forêt"), creature("Ours", 2)]);
    expect(zone(h, p)).toBe("battlefield");
  });

  it("valeur de mana de la carte révélée ; « If it's » sur la carte choisie seulement", () => {
    const [g] = cast("Reveal the top card of your library. If it's a creature card, you gain life equal to that card's mana value. Otherwise, draw a card.", [creature("Géant", 6)]);
    expect(g.players.p1!.life).toBe(46);
    let [h, [, l]] = cast("Look at the top two cards of your library. You may reveal a creature card from among them and put it into your hand. If it's legendary, you gain 3 life. Put the rest on the bottom of your library in a random order.", [fakeCard("Roi", { typeLine: "Legendary Creature — Bear", manaValue: 3 }), creature("Ours", 2)]);
    h = reponds(h, l!);
    expect(h.players.p1!.life).toBe(40);
  });

  it("« repeat this process » s'arrête à la première carte qui n'est pas un terrain", () => {
    const [g, [a, b, o, d]] = cast("Reveal the top card of your library. If it's a land card, put it into your graveyard and repeat this process.", [land("A"), land("B"), creature("Ours", 2), land("D")]);
    expect([a, b, o, d].map((id) => zone(g, id))).toEqual(["graveyard", "graveyard", "library", "library"]);
  });

  it("bibliothèque d'un adversaire : le lanceur choisit, l'exil est le sien", () => {
    let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
    let ids: string[];
    [g, ids] = dessus(g, "p2", [creature("Ours", 2), rituel("Rituel")]);
    const s = g.players.p1!.zones.hand[0]!;
    g = setData(g, s, fakeCard("Sort d'essai", { typeLine: "Sorcery", manaCost: "{1}", manaValue: 1, oracleText: "Look at the top two cards of target opponent's library, then exile one of them." }));
    g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 1 });
    g = resolve(act(g, "p1", { type: "castSpell", cardId: s, targets: [{ kind: "player", id: "p2" }] }));
    expect(g.replacementChoice).toMatchObject({ playerId: "p1", secret: true });
    g = reponds(g, ids[1]!);
    expect(ids.map((id) => zone(g, id))).toEqual(["library", "exile"]);
  });
});

describe("Parenté (Kinship)", () => {
  const guerrier = fakeCard("Essai", { typeLine: "Creature — Elf Warrior", manaCost: "{1}", manaValue: 1, power: "2", toughness: "2", oracleText: "Kinship — At the beginning of your upkeep, you may look at the top card of your library. If it shares a creature type with this creature, you may reveal it. If you do, put a +1/+1 counter on this creature." });

  it("même type : regarder, révéler, puis l'effet ; la carte reste au-dessus", () => {
    let [g, [e], id] = entretien(guerrier, [creature("Elfe", 1, "Elf Druid")]);
    g = reponds(g, "oui");
    g = reponds(g, "oui");
    expect(g.cards[id]!.counters["+1/+1"]).toBe(1);
    expect(g.players.p1!.zones.library[0]).toBe(e);
  });

  it("refus de révéler, ou aucun type commun : rien", () => {
    let [g, , id] = entretien(guerrier, [creature("Elfe", 1, "Elf Druid")]);
    g = reponds(reponds(g, "oui"), "non");
    expect(g.cards[id]!.counters["+1/+1"] ?? 0).toBe(0);
    let [h, , id2] = entretien(guerrier, [creature("Ours", 2)]);
    h = reponds(h, "oui");
    expect(h.replacementChoice).toBeUndefined();
    expect(h.cards[id2]!.counters["+1/+1"] ?? 0).toBe(0);
  });
});
