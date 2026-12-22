/**
 * Quantités qui renvoient à la résolution en cours : la valeur d'un objet désigné plus tôt (« that artifact's mana value », « the exiled card's power »),
 * ce qu'un effet précédent a fait (« excess damage dealt this way », « for each permanent put into a graveyard this way, its controller … »).
 */
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats } from "../src/combat.js";
import { cardSupport, type Target } from "../src/effects.js";
import type { CardData, CardInstance, GameState } from "../src/types.js";
import { fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import oracle from "./objets-resolution-oracle.json" with { type: "json" };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
const real = (name: string): CardData => {
  const c = (oracle as Partial<CardData>[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { ...c, manaCost: c.manaCost ?? "" });
};
const creature = (name: string, power: number, toughness: number, manaValue = 2, typeLine = "Creature — Bear") =>
  fakeCard(name, { typeLine, power: String(power), toughness: String(toughness), manaCost: `{${manaValue}}`, manaValue, colors: ["G"] });
const artifact = (name: string, manaValue: number) => fakeCard(name, { typeLine: "Artifact", manaCost: `{${manaValue}}`, manaValue });
const land = (name = "Forêt", typeLine = "Basic Land — Forest") => fakeCard(name, { typeLine, manaCost: "", manaValue: 0 });

type Zone = "battlefield" | "graveyard" | "hand" | "library";
let serial = 0;
/** Pose une carte dans une zone (sans mal d'invocation). */
function put(g: GameState, playerId: string, data: CardData, to: Zone = "battlefield"): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.library.at(-1)!;
  const cardId = `o-${serial++}`;
  g.cardData[cardId] = { ...data, id: cardId };
  g.cards[id]!.cardId = cardId;
  g = act(g, playerId, { type: "moveCard", cardId: id, to, force: true } as GameAction);
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
const mana = (g: GameState, pool: string, p = "p1") => [...pool].reduce((h, m) => act(h, p, { type: "adjustMana", mana: m as "B", delta: 1 }), g);
const at = (id: string): Target => ({ kind: "card", id });
const joueur = (id: string): Target => ({ kind: "player", id });

interface Reponses {
  /** Les cibles des capacités qui en attendent, dans l'ordre où elles sont demandées. */
  cibles?: Target[][];
  /** Les cartes prises dans chaque fenêtre de choix (par défaut : le plus possible). */
  cartes?: ((c: CardInstance) => string[])[];
  /** La réponse à un choix de remplacement (par défaut : la première). */
  option?: (label: string, ids: string[]) => string;
}
/** Vide la pile en répondant aux choix. */
function resolve(g: GameState, r: Reponses = {}): GameState {
  const cibles = [...(r.cibles ?? [])];
  const cartes = [...(r.cartes ?? [])];
  for (let i = 0; i < 120; i++) {
    if (!g.replacementChoice) g = keepTriggerOrder(g);
    if (g.replacementChoice) {
      const { playerId, what, options } = g.replacementChoice;
      const ids = options.map((o) => o.id);
      g = act(g, playerId, { type: "chooseReplacement", optionId: r.option?.(what, ids) ?? ids[0]! });
      continue;
    }
    const attend = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice || c.ability?.needsTargets || c.ability?.awaitingDecision);
    if (attend?.cardChoice) {
      const c = attend.cardChoice;
      g = act(g, c.playerId ?? attend.controllerId, { type: "chooseCards", cardId: attend.instanceId, cardIds: cartes.shift()?.(attend) ?? c.options.slice(0, c.max) });
    } else if (attend?.ability?.needsTargets) g = act(g, attend.controllerId, { type: "chooseTargets", cardId: attend.instanceId, targets: cibles.shift() ?? [] });
    else if (attend) g = act(g, attend.controllerId, { type: "decideOptional", cardId: attend.instanceId, accept: true });
    else if (g.stack.length > 0 && g.priority) g = act(g, g.priority.playerId, { type: "passPriority" });
    else break;
  }
  return g;
}
const main = () => act(newTestGame(3), "p1", { type: "nextStep", to: "main1" });
function cast(g: GameState, name: string, pool: string, extra: Record<string, unknown> = {}, r: Reponses = {}): [GameState, string] {
  let id: string;
  [g, id] = put(g, "p1", real(name), "hand");
  g = mana(g, pool);
  return [resolve(act(g, "p1", { type: "castSpell", cardId: id, ...extra } as GameAction), r), id];
}
const activate = (g: GameState, cardId: string, pool: string, extra: Record<string, unknown> = {}, r: Reponses = {}, index = 0) =>
  resolve(act(mana(g, pool), "p1", { type: "activateAbility", cardId, index, ...extra } as GameAction), r);
/** L'étape de fin du joueur actif, déclencheurs résolus. */
const finDeTour = (g: GameState, r: Reponses = {}) => resolve(act(g, "p1", { type: "nextStep", to: "end" } as GameAction), r);
const life = (g: GameState) => ["p1", "p2", "p3"].map((p) => g.players[p]!.life);
const hand = (g: GameState, p = "p1") => g.players[p]!.zones.hand.length;
const grave = (g: GameState, p = "p1") => g.players[p]!.zones.graveyard.length;
const jetons = (g: GameState, p: string) => g.players[p]!.zones.battlefield.filter((id) => g.cards[id]!.isToken).length;
const pt = (g: GameState, id: string) => [creatureStats(g, g.cards[id]!).power, creatureStats(g, g.cards[id]!).toughness];
const plus = (g: GameState, id: string) => g.cards[id]!.counters["+1/+1"] ?? 0;

describe("Quantités qui renvoient à la résolution en cours", () => {
  it("toutes ces cartes sont gérées", () => {
    expect((oracle as { name: string }[]).filter((c) => cardSupport(real(c.name)).level !== "full").map((c) => c.name)).toEqual([]);
  });

  describe("la valeur d'un objet ciblé plus tôt", () => {
    it("Hoard-Smelter Dragon : +X/+0, X la valeur de mana de l'artefact détruit", () => {
      let g = main();
      let dragon: string, art: string;
      [g, dragon] = put(g, "p1", real("Hoard-Smelter Dragon"));
      [g, art] = put(g, "p2", artifact("Relique", 4));
      const [f] = pt(g, dragon);
      g = activate(g, dragon, "RRRR", { targets: [at(art)] });
      expect(g.cards[art]!.zone).toBe("graveyard");
      expect(pt(g, dragon)[0]).toBe(f! + 4);
    });
    it("Ruinous Intrusion : autant de marqueurs que la valeur de mana du permanent exilé", () => {
      let g = main();
      let art: string, ours: string;
      [g, art] = put(g, "p2", artifact("Relique", 3));
      [g, ours] = put(g, "p1", creature("Ours", 2, 2));
      [g] = cast(g, "Ruinous Intrusion", "GGGG", { targets: [at(art), at(ours)] });
      expect(g.cards[art]!.zone).toBe("exile");
      expect(plus(g, ours)).toBe(3);
    });
    it("Mirkwood Elk : gagne la force de la carte d'Elfe rendue à la main", () => {
      let g = main();
      let elfe: string;
      [g, elfe] = put(g, "p1", creature("Elfe", 5, 1, 3, "Creature — Elf"), "graveyard");
      [g] = cast(g, "Mirkwood Elk", "GGGGGG", {}, { cibles: [[at(elfe)]] });
      expect(g.cards[elfe]!.zone).toBe("hand");
      expect(life(g)[0]).toBe(45);
    });
    it("Volcanic Vision : X blessures à chaque créature adverse", () => {
      let g = main();
      let rituel: string, gros: string, petit: string, mien: string;
      [g, rituel] = put(g, "p1", fakeCard("Rituel", { typeLine: "Sorcery", manaCost: "{4}", manaValue: 4 }), "graveyard");
      [g, gros] = put(g, "p2", creature("Gros", 5, 5));
      [g, petit] = put(g, "p3", creature("Petit", 4, 4));
      [g, mien] = put(g, "p1", creature("Mien", 1, 1));
      [g] = cast(g, "Volcanic Vision", "RRRRRRR", { targets: [at(rituel)] });
      expect([gros, petit, mien].map((id) => g.cards[id]!.zone)).toEqual(["battlefield", "graveyard", "battlefield"]);
    });
    it("Soul's Grace : gagne la force de la créature ciblée", () => {
      let g = main();
      let ours: string;
      [g, ours] = put(g, "p2", creature("Ours", 6, 2));
      [g] = cast(g, "Soul's Grace", "WW", { targets: [at(ours)] });
      expect(life(g)[0]).toBe(46);
    });
    it("Weight of Spires : les terrains non-base du contrôleur de la cible", () => {
      let g = main();
      let ours: string;
      [g, ours] = put(g, "p2", creature("Ours", 2, 3));
      for (let i = 0; i < 2; i++) [g] = put(g, "p2", land(`Tour ${i}`, "Land"));
      [g] = put(g, "p2", land());
      for (let i = 0; i < 4; i++) [g] = put(g, "p1", land(`Mienne ${i}`, "Land"));
      [g] = cast(g, "Weight of Spires", "R", { targets: [at(ours)] });
      expect(g.cards[ours]!.zone).toBe("battlefield");
      expect(g.cards[ours]!.damage).toBe(2);
    });
    it("Hunter's Edge : c'est la créature qui inflige les blessures, marqueur compris", () => {
      let g = main();
      let mien: string, sien: string;
      [g, mien] = put(g, "p1", fakeCard("Buveur", { typeLine: "Creature — Vampire", power: "2", toughness: "2", manaCost: "{2}", manaValue: 2, oracleText: "Lifelink", keywords: ["Lifelink"] }));
      [g, sien] = put(g, "p2", creature("Sien", 3, 3));
      [g] = cast(g, "Hunter's Edge", "GGGG", { targets: [at(mien), at(sien)] });
      expect(g.cards[sien]!.zone).toBe("graveyard");
      expect(life(g)[0]).toBe(43);
    });
  });

  describe("les cartes payées pour le coût", () => {
    it("Corpse Explosion : la force de la carte exilée", () => {
      let g = main();
      let mort: string, gros: string, petit: string;
      [g, mort] = put(g, "p1", creature("Mort", 3, 1), "graveyard");
      [g, gros] = put(g, "p2", creature("Gros", 4, 4));
      [g, petit] = put(g, "p2", creature("Petit", 3, 3));
      [g] = cast(g, "Corpse Explosion", "BRR", { extraCosts: [{ cards: [mort] }] });
      expect([mort, gros, petit].map((id) => g.cards[id]!.zone)).toEqual(["exile", "battlefield", "graveyard"]);
    });
    it("Disaster Radius : la valeur de mana de la carte révélée", () => {
      let g = main();
      let enMain: string, gros: string, petit: string;
      [g, enMain] = put(g, "p1", creature("Révélée", 1, 1, 3), "hand");
      [g, gros] = put(g, "p2", creature("Gros", 4, 4));
      [g, petit] = put(g, "p3", creature("Petit", 3, 3));
      [g] = cast(g, "Disaster Radius", "RRRRRRR", { extraCosts: [{ cards: [enMain] }] });
      expect([enMain, gros, petit].map((id) => g.cards[id]!.zone)).toEqual(["hand", "battlefield", "graveyard"]);
    });
    it("Felothar the Steadfast : pioche l'endurance de la créature sacrifiée, défausse sa force", () => {
      let g = main();
      let felothar: string, mur: string;
      [g, felothar] = put(g, "p1", real("Felothar the Steadfast"));
      [g, mur] = put(g, "p1", creature("Mur", 2, 5));
      const avant = hand(g);
      g = activate(g, felothar, "GGG", { sacrifice: mur });
      expect(hand(g)).toBe(avant + 5 - 2);
      expect(grave(g)).toBe(3);
    });
    it("Keldon Battlewagon : la force de la créature engagée", () => {
      let g = main();
      let char: string, ours: string;
      [g, char] = put(g, "p1", real("Keldon Battlewagon"));
      [g, ours] = put(g, "p1", creature("Ours", 3, 3));
      g = activate(g, char, "", { tap: [ours] });
      expect(pt(g, char)[0]).toBe(3);
    });
    it("Shrine of Burning Rage : ses marqueurs, dernière valeur connue après le sacrifice", () => {
      let g = main();
      let autel: string;
      [g, autel] = put(g, "p1", real("Shrine of Burning Rage"));
      g = structuredClone(g);
      g.cards[autel]!.counters = { charge: 5 };
      g = activate(g, autel, "RRR", { targets: [joueur("p2")] });
      expect(life(g)).toEqual([40, 35, 40]);
    });
  });

  describe("ce que l'effet précédent a fait", () => {
    it("Terastodon : chaque contrôleur reçoit un Éléphant par permanent perdu", () => {
      let g = main();
      let a: string, b: string, c: string;
      [g, a] = put(g, "p2", artifact("A", 1));
      [g, b] = put(g, "p2", artifact("B", 1));
      [g, c] = put(g, "p3", artifact("C", 1));
      [g] = cast(g, "Terastodon", "GGGGGGGG", {}, { cibles: [[at(a), at(b), at(c)]] });
      expect(["p1", "p2", "p3"].map((p) => jetons(g, p))).toEqual([0, 2, 1]);
    });
    it("Descent of the Dragons : un Dragon par créature détruite, à son contrôleur", () => {
      let g = main();
      let a: string, b: string, c: string;
      [g, a] = put(g, "p1", creature("A", 1, 1));
      [g, b] = put(g, "p1", creature("B", 1, 1));
      [g, c] = put(g, "p2", creature("C", 1, 1));
      [g] = cast(g, "Descent of the Dragons", "RRRRRR", { targets: [at(a), at(b), at(c)] });
      expect(["p1", "p2", "p3"].map((p) => jetons(g, p))).toEqual([2, 1, 0]);
    });
    it("Goblin Negotiation : autant de Gobelins que de blessures en excès (120.4a)", () => {
      let g = main();
      let ours: string;
      [g, ours] = put(g, "p2", creature("Ours", 2, 2));
      [g] = cast(g, "Goblin Negotiation", "RRRRRRR", { x: 5, targets: [at(ours)] });
      expect(jetons(g, "p1")).toBe(3);
    });
    it("Windswift Slice : l'excès des blessures infligées par la créature", () => {
      let g = main();
      let mien: string, sien: string;
      [g, mien] = put(g, "p1", creature("Mien", 6, 6));
      [g, sien] = put(g, "p2", creature("Sien", 2, 4));
      [g] = cast(g, "Windswift Slice", "GGG", { targets: [at(mien), at(sien)] });
      expect(jetons(g, "p1")).toBe(2);
    });
    it("Builder's Bane : chaque joueur, pour les artefacts qu'il contrôlait", () => {
      let g = main();
      let a: string, b: string, c: string;
      [g, a] = put(g, "p2", artifact("A", 1));
      [g, b] = put(g, "p2", artifact("B", 1));
      [g, c] = put(g, "p3", artifact("C", 1));
      [g] = cast(g, "Builder's Bane", "RRRRRRR", { x: 3, targets: [at(a), at(b), at(c)] });
      expect(life(g)).toEqual([40, 38, 39]);
    });
    it("Audacious Reshapers : les cartes révélées", () => {
      let g = main();
      let r: string, sac: string;
      [g, r] = put(g, "p1", real("Audacious Reshapers"));
      [g, sac] = put(g, "p1", artifact("Rebut", 1));
      g = structuredClone(g);
      const dessus = g.players["p1"]!.zones.library.slice(0, 3);
      g.cardData["t-land"] = { ...land(), id: "t-land" };
      g.cardData["t-art"] = { ...artifact("Trouvaille", 2), id: "t-art" };
      dessus.forEach((id, i) => (g.cards[id]!.cardId = i === 2 ? "t-art" : "t-land"));
      g = activate(g, r, "", { sacrifice: sac });
      expect(g.cards[dessus[2]!]!.zone).toBe("battlefield");
      expect(life(g)[0]).toBe(37);
    });
    it("Swift Silence : une carte par sort contrecarré", () => {
      let g = main();
      for (const p of ["p1", "p1"]) {
        let s: string;
        [g, s] = put(g, p, fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, oracleText: "You gain 3 life." }), "hand");
        g = act(mana(g, "R", p), p, { type: "castSpell", cardId: s } as GameAction);
      }
      const avant = hand(g);
      [g] = cast(g, "Swift Silence", "WWWUU");
      expect(life(g)[0]).toBe(40);
      expect(hand(g)).toBe(avant + 2);
    });
    it("Orphans of the Wheat : les créatures engagées ainsi", () => {
      let g = main();
      let o: string, a: string, b: string;
      [g, o] = put(g, "p1", real("Orphans of the Wheat"));
      [g, a] = put(g, "p1", creature("A", 1, 1));
      [g, b] = put(g, "p1", creature("B", 1, 1));
      const [f] = pt(g, o);
      g = act(g, "p1", { type: "nextStep", to: "declareAttackers" } as GameAction);
      g = resolve(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: o, defender: "p2" }] }), { cartes: [() => [a, b]], option: (_l, ids) => ids.at(-1)! });
      expect(pt(g, o)[0]).toBe(f! + [a, b].filter((id) => g.cards[id]!.tapped).length);
      expect(g.cards[a]!.tapped).toBe(true);
    });
    it("Wanderwine Farewell : un jeton par permanent renvoyé", () => {
      let g = main();
      let a: string, b: string;
      [g] = put(g, "p1", creature("Ondin", 1, 1, 1, "Creature — Merfolk"));
      [g, a] = put(g, "p2", artifact("A", 1));
      [g, b] = put(g, "p3", artifact("B", 1));
      [g] = cast(g, "Wanderwine Farewell", "UUUUUUU", { targets: [at(a), at(b)] });
      expect(jetons(g, "p1")).toBe(2);
    });
    it("Ancient Excavation : défausse autant que la pioche", () => {
      let g = main();
      while (hand(g) > 3) g = act(g, "p1", { type: "moveCard", cardId: g.players["p1"]!.zones.hand[0]!, to: "library", force: true } as GameAction);
      [g] = cast(g, "Ancient Excavation", "UBBB");
      expect(hand(g)).toBe(3);
      expect(grave(g)).toBe(4);
    });
    it("Surrounded by Orcs : la force de l'armée amassée", () => {
      let g = main();
      [g] = cast(g, "Surrounded by Orcs", "UUUU", { targets: [joueur("p2")] });
      expect(grave(g, "p2")).toBe(3);
    });
  });

  describe("les capacités réflexes gardent la résolution qui les a créées (603.12)", () => {
    it("Ill-Timed Explosion : la plus grande valeur de mana défaussée", () => {
      let g = main();
      let cinq: string, un: string, gros: string, petit: string;
      [g, cinq] = put(g, "p1", artifact("Cinq", 5), "hand");
      [g, un] = put(g, "p1", artifact("Un", 1), "hand");
      [g, gros] = put(g, "p2", creature("Gros", 6, 6));
      [g, petit] = put(g, "p2", creature("Petit", 5, 5));
      [g] = cast(g, "Ill-Timed Explosion", "RRUU", {}, { cartes: [() => [cinq, un]] });
      expect([cinq, un, gros, petit].map((id) => g.cards[id]!.zone)).toEqual(["graveyard", "graveyard", "battlefield", "graveyard"]);
    });
    it("The Ancient One : la valeur de mana de la carte défaussée", () => {
      let g = main();
      let dieu: string, quatre: string;
      [g, dieu] = put(g, "p1", real("The Ancient One"));
      [g, quatre] = put(g, "p1", artifact("Quatre", 4), "hand");
      g = activate(g, dieu, "UBUB", {}, { cartes: [() => [quatre]], cibles: [[joueur("p2")]] });
      expect(g.cards[quatre]!.zone).toBe("graveyard");
      expect(grave(g, "p2")).toBe(4);
    });
    it("Venom, Deadly Devourer : l'endurance de la carte exilée cette fois", () => {
      let g = main();
      let venom: string, a: string, b: string;
      [g, venom] = put(g, "p1", real("Venom, Deadly Devourer"));
      [g, a] = put(g, "p2", creature("A", 1, 5), "graveyard");
      [g, b] = put(g, "p2", creature("B", 1, 2), "graveyard");
      g = activate(g, venom, "BBB", { targets: [at(a)] }, { cibles: [[at(venom)]] });
      expect(plus(g, venom)).toBe(5);
      g = activate(g, venom, "BBB", { targets: [at(b)] }, { cibles: [[at(venom)]] });
      expect(plus(g, venom)).toBe(7);
    });
  });

  describe("joueurs ciblés", () => {
    it("Biomantic Mastery : les créatures de chacun des deux joueurs", () => {
      let g = main();
      [g] = put(g, "p2", creature("A", 1, 1));
      for (let i = 0; i < 3; i++) [g] = put(g, "p3", creature(`B${i}`, 1, 1));
      const avant = hand(g);
      [g] = cast(g, "Biomantic Mastery", "GGGGGGG", { targets: [joueur("p2"), joueur("p3")] });
      expect(hand(g)).toBe(avant + 4);
    });
    it("Profane Transfusion : l'écart après l'échange des points de vie", () => {
      let g = structuredClone(main());
      g.players["p2"]!.life = 13;
      [g] = cast(g, "Profane Transfusion", "BBBBBBBBB", { targets: [joueur("p1"), joueur("p2")] });
      expect(life(g)).toEqual([13, 40, 40]);
      const jeton = g.players["p1"]!.zones.battlefield.find((id) => g.cards[id]!.isToken)!;
      expect(pt(g, jeton)).toEqual([27, 27]);
    });
    it("Clone Legion : une copie de chaque créature du joueur ciblé", () => {
      let g = main();
      for (let i = 0; i < 2; i++) [g] = put(g, "p2", creature(`A${i}`, 3, 3));
      [g] = put(g, "p3", creature("B", 1, 1));
      [g] = put(g, "p1", creature("C", 1, 1));
      [g] = cast(g, "Clone Legion", "UUUUUUUUU", { targets: [joueur("p2")] });
      expect(jetons(g, "p1")).toBe(2);
    });
    it("Knollspine Dragon : défausse sa main et pioche les blessures subies par l'adversaire ciblé", () => {
      let g = structuredClone(main());
      g.players["p2"]!.damageTakenThisTurn = { turn: g.turn.number, total: 4 };
      [g] = cast(g, "Knollspine Dragon", "RRRRRRR", {}, { cibles: [[joueur("p2")]] });
      expect(hand(g)).toBe(4);
    });
  });

  describe("cartes regardées", () => {
    it("Muzzio, Visionary Architect : la plus grande valeur de mana parmi ses artefacts", () => {
      let g = main();
      let m: string;
      [g, m] = put(g, "p1", real("Muzzio, Visionary Architect"));
      [g] = put(g, "p1", artifact("Quatre", 4));
      g = act(mana(g, "UUUU"), "p1", { type: "activateAbility", cardId: m, index: 0 } as GameAction);
      let vues = 0;
      g = resolve(g, { cartes: [(c) => ((vues = c.cardChoice!.shown?.length ?? c.cardChoice!.options.length), c.cardChoice!.options.slice(0, c.cardChoice!.max))] });
      expect(vues).toBe(4);
    });
    it("Industrial Advancement : la valeur de mana de la créature sacrifiée", () => {
      let g = main();
      let ours: string;
      [g] = put(g, "p1", real("Industrial Advancement"));
      [g, ours] = put(g, "p1", creature("Ours", 1, 1, 3));
      g = structuredClone(g);
      const trois = g.players["p1"]!.zones.library[2]!;
      g.cardData["t-gros"] = { ...creature("Trouvée", 7, 7, 7), id: "t-gros" };
      g.cards[trois]!.cardId = "t-gros";
      g = finDeTour(g, { option: (_l, ids) => ids.find((id) => id === ours) ?? ids[0]!, cartes: [(c) => c.cardChoice!.options.filter((id) => id === ours || id === trois)] });
      expect(g.cards[ours]!.zone).toBe("graveyard");
      expect(g.cards[trois]!.zone).toBe("battlefield");
    });
    it("Memory Deluge : le mana dépensé pour le lancer", () => {
      let g = main();
      const avant = hand(g);
      let vues = 0;
      [g] = cast(g, "Memory Deluge", "UUUU", {}, { cartes: [(c) => ((vues = c.cardChoice!.shown?.length ?? c.cardChoice!.options.length), c.cardChoice!.options.slice(0, 2))] });
      expect([vues, hand(g)]).toEqual([4, avant + 2]);
    });
    it("Celeborn the Wise : +1/+1 par carte regardée", () => {
      let g = main();
      let celeborn: string, sort: string;
      [g, celeborn] = put(g, "p1", real("Celeborn the Wise"));
      [g, sort] = put(g, "p1", fakeCard("Vision", { typeLine: "Sorcery", manaCost: "{U}", manaValue: 1, oracleText: "Scry 3." }), "hand");
      const [f] = pt(g, celeborn);
      g = act(mana(g, "U"), "p1", { type: "castSpell", cardId: sort } as GameAction);
      for (let i = 0; i < 6 && !g.cards[sort]!.scry; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
      g = resolve(act(g, "p1", { type: "scry", cardId: sort, top: g.players["p1"]!.zones.library.slice(0, 3), bottom: [] }));
      expect(pt(g, celeborn)[0]).toBe(f! + 3);
    });
  });

  describe("déclencheurs", () => {
    it("Bishop of Binding : la force de la carte qu'il a exilée", () => {
      let g = main();
      let gros: string, vampire: string;
      [g, gros] = put(g, "p2", creature("Gros", 4, 4));
      [g, vampire] = put(g, "p1", creature("Vampire", 1, 1, 1, "Creature — Vampire"));
      let eveque: string;
      [g, eveque] = cast(g, "Bishop of Binding", "WWWW", {}, { cibles: [[at(gros)]] });
      expect(g.cards[gros]!.zone).toBe("exile");
      g = structuredClone(g);
      delete g.cards[eveque]!.summoningSick;
      g = act(g, "p1", { type: "nextStep", to: "declareAttackers" } as GameAction);
      g = resolve(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: eveque, defender: "p2" }] }), { cibles: [[at(vampire)]] });
      expect(pt(g, vampire)).toEqual([5, 5]);
    });
    it("Jaws of Defeat : l'écart entre la force et l'endurance de la créature arrivée", () => {
      let g = main();
      let mur: string;
      [g] = put(g, "p1", real("Jaws of Defeat"));
      [g, mur] = put(g, "p1", creature("Mur", 1, 6), "hand");
      g = resolve(act(mana(g, "GG"), "p1", { type: "castSpell", cardId: mur } as GameAction), { cibles: [[joueur("p3")]] });
      expect(life(g)).toEqual([40, 40, 35]);
    });
    it("Magmablood Archaic : les couleurs de mana dépensées pour ce sort", () => {
      let g = main();
      let archaic: string, sort: string;
      [g, archaic] = put(g, "p1", real("Magmablood Archaic"));
      [g, sort] = put(g, "p1", fakeCard("Prisme", { typeLine: "Sorcery", manaCost: "{3}", manaValue: 3, oracleText: "You gain 1 life." }), "hand");
      const [f] = pt(g, archaic);
      g = resolve(act(mana(g, "UBU"), "p1", { type: "castSpell", cardId: sort } as GameAction));
      expect(pt(g, archaic)[0]).toBe(f! + 2);
    });
    it("Dwarven Shrine : deux fois les cartes de même nom dans tous les cimetières", () => {
      let g = main();
      let sort: string;
      const eclair = fakeCard("Éclair", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, oracleText: "You gain 1 life." });
      [g] = put(g, "p1", real("Dwarven Shrine"));
      [g] = put(g, "p2", eclair, "graveyard");
      [g] = put(g, "p3", eclair, "graveyard");
      [g, sort] = put(g, "p1", eclair, "hand");
      g = resolve(act(mana(g, "R"), "p1", { type: "castSpell", cardId: sort } as GameAction));
      expect(life(g)[0]).toBe(40 - 4 + 1);
    });
    it("First Responder : la force de la créature renvoyée", () => {
      let g = main();
      let r: string, ours: string;
      [g, r] = put(g, "p1", real("First Responder"));
      [g, ours] = put(g, "p1", creature("Ours", 3, 3));
      g = finDeTour(g, { cartes: [() => [ours]], option: (_l, ids) => ids.find((id) => id === ours) ?? ids[0]! });
      expect(g.cards[ours]!.zone).toBe("hand");
      expect(plus(g, r)).toBe(3);
    });
    it("Renewed Solidarity : une copie des jetons du type choisi arrivés ce tour", () => {
      let g = main();
      let s: string, a: string, b: string, c: string;
      [g, s] = put(g, "p1", real("Renewed Solidarity"));
      [g, a] = put(g, "p1", creature("Ours", 2, 2));
      [g, b] = put(g, "p1", creature("Elfe", 1, 1, 1, "Creature — Elf"));
      [g, c] = put(g, "p1", creature("Ours nontoken", 2, 2));
      g = structuredClone(g);
      g.cards[s]!.chosenType = "Bear";
      for (const id of [a, b]) g.cards[id]!.isToken = true;
      for (const id of [a, b, c]) g.cards[id]!.enteredTurn = g.turn.number;
      const avant = jetons(g, "p1");
      g = finDeTour(g);
      expect(jetons(g, "p1")).toBe(avant + 1);
    });
    it("Tomb Blade : la perte se compte chez le joueur, sauf s'il sacrifie une créature", () => {
      const partie = (choix: "vie" | "sacrifice") => {
        let g = main();
        let lame: string, x: string;
        [g, lame] = put(g, "p1", real("Tomb Blade"));
        for (let i = 0; i < 2; i++) [g] = put(g, "p2", creature(`C${i}`, 1, 1));
        [g, x] = put(g, "p2", creature("X", 1, 1));
        g = act(g, "p1", { type: "nextStep", to: "declareAttackers" } as GameAction);
        g = resolve(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: lame, defender: "p2" }] }));
        for (let i = 0; i < 6 && life(g)[1] === 40; i++) g = act(g, "p1", { type: "nextStep" } as GameAction);
        const apresCombat = life(g)[1]!;
        g = resolve(g, { cartes: [(c) => (choix === "vie" ? [c.instanceId] : [x])] });
        return [life(g)[1]! - apresCombat, g.cards[x]!.zone];
      };
      expect(partie("vie")).toEqual([-3, "battlefield"]);
      expect(partie("sacrifice")).toEqual([0, "graveyard"]);
    });
    it("Necrosynthesis et Dying Wish : la force de la créature enchantée qui meurt", () => {
      let g = main();
      let ours: string, aura: string, voeu: string;
      [g, ours] = put(g, "p1", creature("Ours", 4, 4));
      [g, aura] = put(g, "p1", real("Necrosynthesis"), "hand");
      [g, voeu] = put(g, "p1", real("Dying Wish"), "hand");
      g = resolve(act(mana(g, "BB"), "p1", { type: "castSpell", cardId: aura, targets: [at(ours)] } as GameAction));
      g = resolve(act(mana(g, "BB"), "p1", { type: "castSpell", cardId: voeu, targets: [at(ours)] } as GameAction));
      const avant = hand(g);
      g = act(g, "p1", { type: "moveCard", cardId: ours, to: "graveyard", force: true } as GameAction);
      let vues = 0;
      g = resolve(g, { cibles: [[joueur("p2")]], cartes: [(c) => ((vues = c.cardChoice!.shown?.length ?? c.cardChoice!.options.length), c.cardChoice!.options.slice(0, 1))] });
      expect([vues, hand(g)]).toEqual([4, avant + 1]);
      expect(life(g)).toEqual([44, 36, 40]);
    });
    it("Kefka, Court Mage : une carte par type parmi les cartes défaussées par tous", () => {
      let g = main();
      let a: string, b: string, c: string;
      [g, a] = put(g, "p1", artifact("A", 1), "hand");
      [g, b] = put(g, "p2", land(), "hand");
      [g, c] = put(g, "p3", fakeCard("C", { typeLine: "Artifact Creature — Golem", power: "1", toughness: "1", manaCost: "{1}", manaValue: 1 }), "hand");
      const avant = hand(g);
      const prend = (x: CardInstance) => x.cardChoice!.options.filter((id) => [a, b, c].includes(id));
      [g] = cast(g, "Kefka, Court Mage // Kefka, Ruler of Ruin", "UBRBB", {}, { cartes: [prend, prend, prend], option: (_l, ids) => ids.find((id) => [a, b, c].includes(id)) ?? ids[0]! });
      expect([a, b, c].map((id) => g.cards[id]!.zone)).toEqual(["graveyard", "graveyard", "graveyard"]);
      // Artefact, créature, terrain.
      expect(hand(g)).toBe(avant - 1 + 3);
    });
  });

  it("Skullmulcher : une carte par créature dévorée", () => {
    let g = main();
    let a: string, b: string;
    [g, a] = put(g, "p1", creature("A", 1, 1));
    [g, b] = put(g, "p1", creature("B", 1, 1));
    const avant = hand(g);
    let id: string;
    [g, id] = cast(g, "Skullmulcher", "GGGGG", {}, { cartes: [() => [a, b]], option: (_l, ids) => ids.find((x) => x === a || x === b) ?? ids.at(-1)! });
    const mangees = [a, b].filter((x) => g.cards[x]!.zone === "graveyard").length;
    expect(mangees).toBeGreaterThan(0);
    expect(plus(g, id)).toBe(mangees);
    expect(hand(g)).toBe(avant + mangees);
  });
  it("Fateful Tempest : une carte par vote", () => {
    let g = main();
    const avant = grave(g);
    [g] = cast(g, "Fateful Tempest", "RRRR", {}, { option: (_l, ids) => ids.at(-1)! });
    const exil = g.players["p1"]!.zones.exile.length;
    const meule = grave(g) - avant - 1;
    expect(exil + meule).toBe(3);
  });
  it("Chorus of Might : un bonus par créature et le piétinement", () => {
    let g = main();
    let ours: string;
    [g, ours] = put(g, "p1", creature("Ours", 2, 2));
    [g] = put(g, "p1", creature("Autre", 1, 1));
    [g] = cast(g, "Chorus of Might", "GGGG", { targets: [at(ours)] });
    expect(pt(g, ours)).toEqual([4, 4]);
  });
});
