import { describe, expect, it } from "vitest";
import { colorsOf, creatureStats } from "../src/combat.js";
import { basculer, copiable, transformPermanent } from "../src/reducer.js";
import { cardSupport } from "../src/effects.js";
import { parsePermanentAbilities } from "../src/triggers.js";
import type { CardData, GameState } from "../src/types.js";
import { applyAction, type GameAction } from "./preparation.js";
import { fakeCard, newTestGame } from "./helpers.js";

// « At the beginning of the end step, if … », lot 1 : condition au milieu d'un texte (« Otherwise », « instead », 608.2c), conditions du tour, cartes à bascule (710).
// Textes Oracle exacts.

type Cible = { kind: "card" | "player"; id: string };
function act(g: GameState, actorId: string, action: object): GameState {
  const r = applyAction(g, { actorId, action: action as GameAction });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function donner(g: GameState, p: string, card: CardData, to: "hand" | "battlefield" | "graveyard" = "battlefield", n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[p]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  if (to === "hand") return [g, id];
  g = structuredClone(act(g, p, { type: "moveCard", cardId: id, to, force: true }));
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
/** Vide la pile en répondant aux choix (`reponses`, sinon l'option recommandée) et en visant `cibles`. */
function resoudre(g: GameState, { reponses = [], cibles = [] }: { reponses?: string[]; cibles?: Cible[] } = {}): GameState {
  for (let i = 0; i < 80; i++) {
    const choix = g.replacementChoice;
    const vise = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
    const carte = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice);
    const decide = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
    if (choix) g = act(g, choix.playerId, { type: "chooseReplacement", optionId: reponses.shift() ?? choix.recommended });
    else if (vise) g = act(g, vise.controllerId, { type: "chooseTargets", cardId: vise.instanceId, targets: cibles });
    else if (decide) g = act(g, decide.controllerId, { type: "decideOptional", cardId: decide.instanceId, accept: (reponses.shift() ?? "yes") === "yes" });
    else if (carte) g = act(g, carte.cardChoice!.playerId ?? carte.controllerId, { type: "chooseCards", cardId: carte.instanceId, cardIds: carte.cardChoice!.options.slice(0, Math.max(1, carte.cardChoice!.min)) });
    else if (g.priority && g.stack.length > 0) g = act(g, g.priority.playerId, { type: "passPriority" });
    else break;
  }
  return g;
}
const etape = (g: GameState, to: string) => act(g, "p1", { type: "nextStep", to });
const mana = (g: GameState, pool: Record<string, number>): GameState => {
  g = structuredClone(g);
  Object.assign(g.players["p1"]!.manaPool, pool);
  return g;
};
const vie = (g: GameState, p = "p1") => g.players[p]!.life;
const main = (g: GameState, p = "p1") => g.players[p]!.zones.hand.length;
const ours = (nom = "Ours", extra: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], power: "2", toughness: "2", ...extra });
const mourir = (g: GameState, id: string) => act(g, g.cards[id]!.controllerId, { type: "moveCard", cardId: id, to: "graveyard", force: true });
const debut = () => etape(newTestGame(2), "main1");

describe("une condition au milieu d'un texte (608.2c)", () => {
  const flubs = fakeCard("Flubs, the Fool", { typeLine: "Legendary Creature — Frog Scout", power: "0", toughness: "5", oracleText: "You may play an additional land on each of your turns.\nWhenever you play a land or cast a spell, draw a card if you have no cards in hand. Otherwise, discard a card." });

  it("Flubs : la condition est vérifiée une seule fois ; la carte piochée n'est pas défaussée", () => {
    let [g] = donner(debut(), "p1", flubs);
    let foret: string;
    [g, foret] = donner(g, "p1", fakeCard("Forest", { typeLine: "Basic Land — Forest" }), "hand");
    for (const id of g.players["p1"]!.zones.hand.filter((x) => x !== foret)) g = act(g, "p1", { type: "moveCard", cardId: id, to: "library", force: true });
    g = resoudre(act(g, "p1", { type: "playLand", cardId: foret }));
    expect(main(g)).toBe(1);
    expect(g.players["p1"]!.zones.graveyard).toHaveLength(0);
  });

  it("Flubs : avec des cartes en main, on défausse sans piocher", () => {
    let [g] = donner(debut(), "p1", flubs);
    let foret: string;
    [g, foret] = donner(g, "p1", fakeCard("Forest", { typeLine: "Basic Land — Forest" }), "hand");
    const avant = main(g);
    g = resoudre(act(g, "p1", { type: "playLand", cardId: foret }));
    expect(main(g)).toBe(avant - 2);
    expect(g.players["p1"]!.zones.graveyard).toHaveLength(1);
  });

  it("Life Goes On : 4 points de vie, ou 8 à la place si une créature est morte ce tour", () => {
    const sort = fakeCard("Life Goes On", { typeLine: "Instant", manaCost: "{G}", oracleText: "You gain 4 life. If a creature died this turn, you gain 8 life instead." });
    for (const morte of [false, true]) {
      let [g, ourson] = donner(debut(), "p1", ours());
      if (morte) g = mourir(g, ourson);
      let id: string;
      [g, id] = donner(g, "p1", sort, "hand");
      const avant = vie(g);
      g = resoudre(act(mana(g, { G: 1 }), "p1", { type: "castSpell", cardId: id }));
      expect(vie(g)).toBe(avant + (morte ? 8 : 4));
    }
  });

  it("Soul Reap : « another black spell » ne compte pas Soul Reap elle-même", () => {
    const sort = fakeCard("Soul Reap", { typeLine: "Sorcery", manaCost: "{1}{B}", colors: ["B"], oracleText: "Destroy target nongreen creature. Its controller loses 3 life if you've cast another black spell this turn." });
    let [g, victime] = donner(debut(), "p2", ours("Zombie", { colors: ["B"] }));
    let id: string;
    [g, id] = donner(g, "p1", sort, "hand");
    const avant = vie(g, "p2");
    g = resoudre(act(mana(g, { B: 2 }), "p1", { type: "castSpell", cardId: id, targets: [{ kind: "card", id: victime }] }));
    expect(g.cards[victime]!.zone).toBe("graveyard");
    expect(vie(g, "p2")).toBe(avant);
  });

  it("une condition de tête reste celle du déclencheur (603.4)", () => {
    const t = parsePermanentAbilities("At the beginning of your end step, if you sacrificed one or more permanents this turn, this creature deals that much damage to any target.", "Sawblade Skinripper", "Creature").triggers[0]!;
    expect(t.si).toHaveLength(1);
    expect(t.effects.effects[0]).toMatchObject({ type: "damage", amount: { q: { count: { kind: "turnCount", what: "sacrificed" } } } });
  });
});

describe("au début de l'étape de fin, si …", () => {
  it("Mad Dog : sacrifié s'il n'a ni attaqué ni changé de contrôle ce tour", () => {
    const chien = fakeCard("Mad Dog", { typeLine: "Creature — Dog", power: "2", toughness: "2", oracleText: "At the beginning of your end step, if this creature didn't attack or come under your control this turn, sacrifice it." });
    let [g, id] = donner(debut(), "p1", chien);
    const arrive = structuredClone(g);
    arrive.cards[id]!.summoningSick = true; // sous ton contrôle depuis ce tour (302.6)
    expect(etape(arrive, "end").stack).toHaveLength(0);
    expect(resoudre(etape(g, "end")).cards[id]!.zone).toBe("graveyard");
  });

  it("Meren : sur le champ de bataille si la valeur de mana le permet, sinon en main", () => {
    const meren = fakeCard("Meren of Clan Nel Toth", { typeLine: "Legendary Creature — Human Shaman", power: "3", toughness: "4", oracleText: "Whenever another creature you control dies, you get an experience counter.\nAt the beginning of your end step, choose target creature card in your graveyard. If that card's mana value is less than or equal to the number of experience counters you have, return it to the battlefield. Otherwise, put it into your hand." });
    for (const morts of [1, 2]) {
      let [g] = donner(debut(), "p1", meren);
      let dernier = "";
      for (let i = 0; i < morts; i++) {
        [g, dernier] = donner(g, "p1", ours(`Ours ${i}`));
        g = resoudre(mourir(g, dernier));
      }
      g = resoudre(etape(g, "end"), { cibles: [{ kind: "card", id: dernier }] });
      expect(g.cards[dernier]!.zone).toBe(morts === 2 ? "battlefield" : "hand");
    }
  });

  it("Aerith : en main, ou sur le champ de bataille avec 7 points de vie gagnés", () => {
    const aerith = fakeCard("Aerith, Last Ancient", { typeLine: "Legendary Creature — Human Cleric Druid", power: "3", toughness: "5", oracleText: "Lifelink\nRaise — At the beginning of your end step, if you gained life this turn, return target creature card from your graveyard to your hand. If you gained 7 or more life this turn, return that card to the battlefield instead." });
    const soin = (n: number) => fakeCard(`Soin ${n}`, { typeLine: "Instant", manaCost: "{W}", oracleText: `You gain ${n} life.` });
    for (const n of [3, 7]) {
      let [g] = donner(debut(), "p1", aerith);
      let mort: string, sort: string;
      [g, mort] = donner(g, "p1", ours(), "graveyard");
      [g, sort] = donner(g, "p1", soin(n), "hand");
      g = resoudre(act(mana(g, { W: 1 }), "p1", { type: "castSpell", cardId: sort }));
      g = resoudre(etape(g, "end"), { cibles: [{ kind: "card", id: mort }] });
      expect(g.cards[mort]!.zone).toBe(n === 7 ? "battlefield" : "hand");
    }
  });

  it("Feast of the Victorious Dead : autant de points de vie et de marqueurs que de créatures mortes", () => {
    const festin = fakeCard("Feast of the Victorious Dead", { typeLine: "Enchantment", oracleText: "At the beginning of your end step, if one or more creatures died this turn, you gain that much life and distribute that many +1/+1 counters among any number of creatures you control." });
    let [g] = donner(debut(), "p1", festin);
    let a: string, b: string, reste: string;
    [g, a] = donner(g, "p1", ours("A"));
    [g, b] = donner(g, "p2", ours("B"));
    [g, reste] = donner(g, "p1", ours("C"));
    g = mourir(mourir(g, a), b);
    const avant = vie(g);
    g = resoudre(etape(g, "end"));
    expect(vie(g)).toBe(avant + 2);
    expect(g.cards[reste]!.counters["+1/+1"]).toBe(2);
  });

  it("Inferno Hellion : mélangé dans la bibliothèque de son propriétaire s'il a attaqué", () => {
    const hellion = fakeCard("Inferno Hellion", { typeLine: "Creature — Hellion", power: "7", toughness: "3", oracleText: "Trample\nAt the beginning of each end step, if this creature attacked or blocked this turn, its owner shuffles it into their library." });
    let [g, id] = donner(debut(), "p1", hellion);
    expect(resoudre(etape(g, "end")).cards[id]!.zone).toBe("battlefield");
    g = etape(g, "declareAttackers");
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: id, defender: "p2" }] });
    g = resoudre(etape(g, "end"));
    expect(g.players["p1"]!.zones.battlefield).toHaveLength(0);
    expect(g.players["p1"]!.zones.library.some((x) => g.cardData[g.cards[x]!.cardId]!.name === "Inferno Hellion")).toBe(true);
  });

  it("Noosegraf Mob : sans marqueur à retirer, pas de Zombie (« if you do »)", () => {
    const mob = fakeCard("Noosegraf Mob", { typeLine: "Creature — Zombie", power: "0", toughness: "0", oracleText: "This creature enters with five +1/+1 counters on it.\nWhenever a player casts a spell, remove a +1/+1 counter from this creature. If you do, create a 2/2 black Zombie creature token." });
    const sort = fakeCard("Soin", { typeLine: "Instant", manaCost: "{W}", oracleText: "You gain 1 life." });
    for (const n of [1, 0]) {
      let [g, id] = donner(debut(), "p1", { ...mob, toughness: "3" });
      g = structuredClone(g);
      g.cards[id]!.counters = n ? { "+1/+1": n } : {};
      let s: string;
      [g, s] = donner(g, "p1", sort, "hand");
      const avant = g.players["p1"]!.zones.battlefield.length;
      g = resoudre(act(mana(g, { W: 1 }), "p1", { type: "castSpell", cardId: s }));
      expect(g.players["p1"]!.zones.battlefield.length - avant).toBe(n);
    }
  });
});

describe("cartes à bascule de Kamigawa (710)", () => {
  const face = (name: string, typeLine: string, oracleText: string, manaCost = "", power?: string, toughness?: string) => ({ name, typeLine, oracleText, manaCost, ...(power ? { power, toughness: toughness! } : {}) });
  const eleve: CardData = fakeCard("Budoka Pupil // Ichiga, Who Topples Oaks", {
    typeLine: "Creature — Human Monk // Legendary Creature — Spirit",
    manaCost: "{1}{G}{G}",
    manaValue: 3,
    colors: ["G"],
    oracleText: "",
    faces: [
      face("Budoka Pupil", "Creature — Human Monk", "Whenever you cast a Spirit or Arcane spell, you may put a ki counter on this creature.\nAt the beginning of the end step, if there are two or more ki counters on this creature, you may flip it.", "{1}{G}{G}", "2", "2"),
      face("Ichiga, Who Topples Oaks", "Legendary Creature — Spirit", "Trample\nRemove a ki counter from Ichiga: Target creature gets +2/+2 until end of turn.", "", "4", "3"),
    ],
  });
  const marquer = (g: GameState, id: string, n: number) => {
    g = structuredClone(g);
    g.cards[id]!.counters = { ki: n };
    return g;
  };

  it("bascule au choix du joueur ; marqueurs, couleur et valeur de mana restent (710.1c)", () => {
    expect(cardSupport(eleve).level).toBe("full");
    let [g, id] = donner(debut(), "p1", eleve);
    g = marquer(g, id, 2);
    const refuse = resoudre(etape(g, "end"), { reponses: ["no"] });
    expect(refuse.cards[id]!.faceIndex).toBe(0);
    const oui = resoudre(etape(g, "end"), { reponses: ["yes"] });
    expect(oui.cards[id]!.faceIndex).toBe(1);
    expect(creatureStats(oui, oui.cards[id]!)).toMatchObject({ power: 4, toughness: 3 });
    expect(colorsOf(oui, oui.cards[id]!)).toEqual(["G"]);
    expect(oui.cards[id]!.counters["ki"]).toBe(2);
    // 110.5 : une copie n'est pas basculée.
    expect(copiable(oui, oui.cards[id]!).faceIndex).toBe(0);
    // 710.4 : hors du champ de bataille, elle redevient la carte normale.
    expect(act(oui, "p1", { type: "moveCard", cardId: id, to: "hand", force: true }).cards[id]!.faceIndex).toBe(0);
  });

  it("avec un seul marqueur ki, la capacité ne se déclenche pas (603.4)", () => {
    let [g, id] = donner(debut(), "p1", eleve);
    g = etape(marquer(g, id, 1), "end");
    expect(g.stack).toHaveLength(0);
  });

  it("une carte à bascule ne se transforme pas (701.27)", () => {
    let [g, id] = donner(debut(), "p1", eleve);
    g = structuredClone(g);
    expect(transformPermanent(g, g.cards[id]!)).toBe(false);
    expect(g.cards[id]!.faceIndex).toBe(0);
    expect(basculer(g, g.cards[id]!)).toBe(true);
    // 710.4 : une fois basculée, plus rien à faire.
    expect(basculer(g, g.cards[id]!)).toBe(false);
    expect(transformPermanent(g, g.cards[id]!)).toBe(false);
  });

  it("Student of Elements : bascule dès qu'il a le vol (déclencheur d'état, 603.8)", () => {
    const eleve2 = fakeCard("Student of Elements // Tobita, Master of Winds", {
      typeLine: "Creature — Human Wizard // Legendary Creature — Human Wizard", manaCost: "{1}{U}", manaValue: 2, colors: ["U"], oracleText: "",
      faces: [face("Student of Elements", "Creature — Human Wizard", "When this creature has flying, flip it.", "{1}{U}", "1", "1"), face("Tobita, Master of Winds", "Legendary Creature — Human Wizard", "Creatures you control have flying.", "", "3", "3")],
    });
    let [g, id] = donner(debut(), "p1", eleve2);
    expect(g.stack).toHaveLength(0);
    [g] = donner(g, "p1", fakeCard("Ailes", { typeLine: "Enchantment", oracleText: "Creatures you control have flying." }));
    g = resoudre(g);
    expect(g.cards[id]!.faceIndex).toBe(1);
  });

  it("Homura : revient basculée, sous la forme d'un enchantement", () => {
    const homura = fakeCard("Homura, Human Ascendant // Homura's Essence", {
      typeLine: "Legendary Creature — Human Monk // Legendary Enchantment", manaCost: "{4}{R}{R}", manaValue: 6, colors: ["R"], oracleText: "",
      faces: [face("Homura, Human Ascendant", "Legendary Creature — Human Monk", "Homura can't block.\nWhen Homura dies, return it to the battlefield flipped.", "{4}{R}{R}", "4", "4"), face("Homura's Essence", "Legendary Enchantment", 'Creatures you control get +2/+2 and have flying and "{R}: This creature gets +1/+0 until end of turn."')],
    });
    let [g, id] = donner(debut(), "p1", homura);
    let b: string;
    [g, b] = donner(g, "p1", ours());
    g = resoudre(mourir(g, id));
    expect(g.cards[id]).toMatchObject({ zone: "battlefield", faceIndex: 1 });
    expect(creatureStats(g, g.cards[b]!)).toMatchObject({ power: 4, toughness: 4 });
  });

  it("Erayo : le quatrième sort du tour, tous joueurs confondus", () => {
    const erayo = fakeCard("Erayo, Soratami Ascendant // Erayo's Essence", {
      typeLine: "Legendary Creature — Moonfolk Monk // Legendary Enchantment", manaCost: "{1}{U}", manaValue: 2, colors: ["U"], oracleText: "",
      faces: [face("Erayo, Soratami Ascendant", "Legendary Creature — Moonfolk Monk", "Flying\nWhenever the fourth spell of a turn is cast, flip Erayo.", "{1}{U}", "1", "1"), face("Erayo's Essence", "Legendary Enchantment", "Whenever an opponent casts their first spell each turn, counter that spell.")],
    });
    let [g, id] = donner(debut(), "p1", erayo);
    for (let i = 1; i <= 4; i++) {
      const p = i === 2 ? "p2" : "p1";
      let s: string;
      [g, s] = donner(g, p, fakeCard("Soin", { typeLine: "Instant", manaCost: "", oracleText: "You gain 1 life." }), "hand");
      if (p === "p2") g = act(g, "p1", { type: "passPriority" });
      g = act(g, p, { type: "castSpell", cardId: s });
      expect(g.cards[id]!.faceIndex).toBe(0);
      if (i === 2 || i === 3) g = resoudre(g); // le deuxième est lancé en réponse au premier
      expect(g.cards[id]!.faceIndex).toBe(0);
    }
    g = resoudre(g);
    expect(g.cards[id]!.faceIndex).toBe(1);
  });
});
