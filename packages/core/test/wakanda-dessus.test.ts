import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { hasKeyword } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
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
  if (r.ok) throw new Error("L'action aurait dû être refusée.");
  return r.error;
}

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; manaValue?: number; power?: string; toughness?: string; colors?: string[]; keywords?: string[] };

/** Une carte du deck Wakanda Forever, avec son texte Oracle exact. */
function real(name: string): CardData {
  const c = (deck as OracleCard[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(c.name, {
    typeLine: c.typeLine,
    oracleText: c.oracleText ?? "",
    manaCost: c.manaCost ?? "",
    manaValue: c.manaValue ?? 0,
    colors: c.colors ?? [],
    keywords: c.keywords ?? [],
    ...(c.power ? { power: c.power, toughness: c.toughness } : {}),
  });
}

function setData(g: GameState, id: string, card: CardData): void {
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
}

function inHand(g: GameState, playerId: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[n]!;
  setData(g, id, card);
  return [g, id];
}

/** Les cartes du dessus de la bibliothèque du joueur reçoivent ces données (la 1re est dessus). */
function stackLibrary(g: GameState, playerId: string, cards: CardData[]): string[] {
  const lib = g.players[playerId]!.zones.library;
  cards.forEach((c, i) => setData(g, lib[i]!, c));
  return lib.slice(0, cards.length);
}

const choosing = (g: GameState) => g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
const waiting = (g: GameState) => g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice);

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0 && !waiting(g); i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

function mana(g: GameState, playerId: string, pool: string): GameState {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, playerId, { type: "adjustMana", mana: m as "W", delta: 1 });
  return g;
}

const toMain = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const nameOf = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]?.name;
const creature = (name: string) => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, power: "2", toughness: "2" });
const artifact = (name: string) => fakeCard(name, { typeLine: "Artifact", manaCost: "{2}", manaValue: 2 });
const land = (name: string) => fakeCard(name, { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0, oracleText: "({T}: Add {G}.)" });
const instant = (name: string) => fakeCard(name, { typeLine: "Instant", manaCost: "{G}", manaValue: 1 });

describe("Dessus de la bibliothèque (Wakanda) : lecture", () => {
  it("Ingenious Smith, Wakanda Forever! et N'Yami-Class Mother Ship sont gérés en entier", () => {
    for (const name of ["Ingenious Smith", "Wakanda Forever!", "N'Yami-Class Mother Ship"]) expect(cardSupport(real(name)), name).toMatchObject({ level: "full" });
  });

  it("T'Chaka est géré en entier (sa capacité depuis le cimetière vient de la famille cimetière)", () => {
    expect(cardSupport(real("T'Chaka, Venerable King"))).toMatchObject({ level: "full" });
  });

  it("la forme habituelle « You may reveal a creature or land card from among them » est lue", () => {
    const e = parseSpellEffects("Look at the top five cards of your library. You may reveal a creature or land card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.", "~");
    expect(e.unknown).toEqual([]);
    expect(e.effects).toEqual([{ type: "digPicks", count: 5, reveal: false, picks: [{ types: ["creature", "land"], to: "hand" }], rest: "bottom", randomOrder: true }]);
  });
});

describe("Dessus de la bibliothèque (Wakanda) : en partie", () => {
  it("Ingenious Smith : un artefact parmi les quatre du dessus en main, le reste dessous", () => {
    let g = toMain(newTestGame(2));
    const top = stackLibrary(g, "p1", [creature("Ours"), artifact("Rouage"), land("Forêt"), artifact("Engrenage"), creature("Cinquième")]);
    let smith: string;
    [g, smith] = inHand(g, "p1", real("Ingenious Smith"));
    g = mana(g, "p1", "WC");
    const libSize = g.players.p1!.zones.library.length;
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: smith }));
    expect(g.cards[smith]!.zone).toBe("battlefield");
    const choice = choosing(g)!;
    // Seuls les artefacts se choisissent, au plus un, et c'est facultatif ; seul le joueur les voit.
    expect(choice.cardChoice).toMatchObject({ options: [top[1], top[3]], min: 0, max: 1 });
    expect(g.cards[top[0]!]!.revealedTo).toEqual(["p1"]);
    expect(refuse(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [top[0]!] })).toBeTruthy();
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [top[3]!] }));
    expect(g.cards[top[3]!]!.zone).toBe("hand");
    const lib = g.players.p1!.zones.library;
    expect(lib).toHaveLength(libSize - 1);
    expect(nameOf(g, lib[0]!)).toBe("Cinquième");
    expect(lib.slice(-3).map((id) => nameOf(g, id)).sort()).toEqual(["Forêt", "Ours", "Rouage"]);
  });

  it("Ingenious Smith : sans artefact parmi les quatre, les cartes regardées sont montrées au joueur seul, puis tout part dessous", () => {
    let g = toMain(newTestGame(2));
    const top = stackLibrary(g, "p1", [creature("A"), creature("B"), land("C"), creature("D"), creature("E")]);
    let smith: string;
    [g, smith] = inHand(g, "p1", real("Ingenious Smith"));
    g = mana(g, "p1", "WC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: smith }));
    const view = choosing(g)!;
    expect(view.cardChoice).toMatchObject({ options: [], min: 0, max: 0, shown: top.slice(0, 4) });
    expect(g.cards[top[0]!]!.revealedTo).toEqual(["p1"]);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: view.instanceId, cardIds: [] }));
    expect(choosing(g)).toBeUndefined();
    expect(nameOf(g, g.players.p1!.zones.library[0]!)).toBe("E");
  });

  it("Wakanda Forever! : un permanent en jeu avec un marqueur indestructible, un autre en main, le reste au cimetière", () => {
    let g = toMain(newTestGame(2));
    const top = stackLibrary(g, "p1", [creature("Ours"), instant("Croissance"), artifact("Rouage"), land("Forêt"), creature("Panthère"), instant("Éclair")]);
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Wakanda Forever!"));
    g = mana(g, "p1", "GGCCCC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    let choice = choosing(g)!;
    // Les cartes sont révélées à tous ; les éphémères ne se choisissent pas.
    expect(g.cards[top[1]!]!.revealedTo).toEqual(g.turnOrder);
    expect(choice.cardChoice).toMatchObject({ options: [top[0], top[2], top[3], top[4]], min: 0, max: 1 });
    expect(choice.cardChoice!.label).toMatch(/champ de bataille avec un marqueur indestructible/);
    g = act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [top[4]!] });
    choice = choosing(g)!;
    // La deuxième prise exclut la carte déjà prise.
    expect(choice.cardChoice).toMatchObject({ options: [top[0], top[2], top[3]], min: 0, max: 1 });
    expect(choice.cardChoice!.label).toMatch(/dans ta main/);
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [top[2]!] }));
    const panther = g.cards[top[4]!]!;
    expect(panther.zone).toBe("battlefield");
    expect(panther.counters.indestructible).toBe(1);
    expect(hasKeyword(g, panther, "Indestructible")).toBe(true);
    expect(g.cards[top[2]!]!.zone).toBe("hand");
    for (const id of [top[0]!, top[1]!, top[3]!, top[5]!]) expect(g.cards[id]!.zone).toBe("graveyard");
    expect(g.cards[spell]!.zone).toBe("graveyard");
  });

  it("Wakanda Forever! : les deux prises sont facultatives", () => {
    let g = toMain(newTestGame(2));
    const top = stackLibrary(g, "p1", [creature("Ours"), land("Forêt"), creature("C"), creature("D"), creature("E"), creature("F")]);
    let spell: string;
    [g, spell] = inHand(g, "p1", real("Wakanda Forever!"));
    g = mana(g, "p1", "GGCCCC");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: spell }));
    g = act(g, "p1", { type: "chooseCards", cardId: choosing(g)!.instanceId, cardIds: [] });
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: choosing(g)!.instanceId, cardIds: [top[1]!] }));
    expect(g.cards[top[1]!]!.zone).toBe("hand");
    expect(g.players.p1!.zones.graveyard).toHaveLength(6);
  });

  it("T'Chaka : meule trois cartes puis peut reprendre un artefact ou un terrain parmi elles", () => {
    let g = toMain(newTestGame(2));
    const top = stackLibrary(g, "p1", [creature("Ours"), land("Forêt"), artifact("Rouage"), creature("Quatrième")]);
    let tchaka: string;
    [g, tchaka] = inHand(g, "p1", real("T'Chaka, Venerable King"));
    g = mana(g, "p1", "GW");
    g = resolveAll(act(g, "p1", { type: "castSpell", cardId: tchaka }));
    const choice = choosing(g)!;
    expect(choice.cardChoice).toMatchObject({ options: [top[1], top[2]], min: 0, max: 1 });
    g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [top[2]!] }));
    expect(g.cards[top[2]!]!.zone).toBe("hand");
    expect(g.cards[top[0]!]!.zone).toBe("graveyard");
    expect(g.cards[top[1]!]!.zone).toBe("graveyard");
    expect(nameOf(g, g.players.p1!.zones.library[0]!)).toBe("Quatrième");
  });

  describe("N'Yami-Class Mother Ship : blessures de combat à un joueur", () => {
    function attack(topCard: CardData): { g: GameState; top: string } {
      let g = toMain(newTestGame(2));
      const [top] = stackLibrary(g, "p1", [topCard]);
      let ship: string;
      [g, ship] = inHand(g, "p1", real("N'Yami-Class Mother Ship"));
      g = act(g, "p1", { type: "moveCard", cardId: ship, to: "battlefield", force: true });
      g.cards[ship]!.crewed = true;
      g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
      g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ship, defender: "p2" }] });
      g = resolveAll(act(g, "p1", { type: "nextStep", to: "combatDamage" }));
      return { g, top: top! };
    }

    it("une carte de permanent peut aller sur le champ de bataille, dégagée", () => {
      let { g, top } = attack(creature("Panthère"));
      const choice = choosing(g)!;
      expect(choice.cardChoice).toMatchObject({ options: [top], min: 0, max: 1 });
      g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: choice.instanceId, cardIds: [top] }));
      expect(g.cards[top]!.zone).toBe("battlefield");
      expect(g.cards[top]!.tapped).toBeFalsy();
    });

    it("si on ne la met pas en jeu, elle va en main", () => {
      let { g, top } = attack(artifact("Rouage"));
      g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: choosing(g)!.instanceId, cardIds: [] }));
      expect(g.cards[top]!.zone).toBe("hand");
    });

    it("un éphémère va directement en main", () => {
      let { g, top } = attack(instant("Croissance"));
      // La carte regardée est montrée, sans choix possible.
      expect(choosing(g)!.cardChoice).toMatchObject({ options: [], max: 0, shown: [top] });
      g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: choosing(g)!.instanceId, cardIds: [] }));
      expect(g.cards[top]!.zone).toBe("hand");
    });
  });
});
