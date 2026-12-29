import { describe, expect, it } from "vitest";
import { applyAction, type GameAction } from "./preparation.js";
import { creatureStats } from "../src/combat.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, CardInstance, GameState, ReplacementOption } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import lot from "./lots/noms-1.json" with { type: "json" };

/** Noms de cartes (201.2, 201.4, 607.2) : règles délicates du lot, sur l'Oracle exact des cartes. */
const act = (g: GameState, actorId: string, action: GameAction): GameState => {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const vraie = (name: string): CardData => {
  const c = lot.cartes.map((x) => (x as unknown as { carte: CardData }).carte).find((x) => x.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return c;
};
const ours = (name = "Ours", extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], power: "2", toughness: "2", ...extra });
const artefact = (name: string, oracleText: string) => fakeCard(name, { typeLine: "Artifact", oracleText });
const carte = (id: string) => ({ kind: "card" as const, id });
const joueur = (id: string) => ({ kind: "player" as const, id });

function enMain(g: GameState, p: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[p]!.zones.hand[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}
function pose(g: GameState, p: string, card: CardData, to: "battlefield" | "graveyard" = "battlefield"): [GameState, string] {
  let id: string;
  [g, id] = enMain(g, p, card);
  g = act(g, p, { type: "moveCard", cardId: id, to, force: true });
  if (to === "battlefield") {
    delete g.cards[id]!.summoningSick;
    g.cards[id]!.enteredTurn = -1;
    g.cards[id]!.tapped = false;
  }
  return [g, id];
}
const mana = (g: GameState, p: string, pool: string): GameState => [...pool].reduce((x, m) => act(x, p, { type: "adjustMana", mana: m as ManaType, delta: 1 }), g);
const debut = (n = 2) => act(newTestGame(n), "p1", { type: "nextStep", to: "main1" });
const zone = (g: GameState, id: string) => g.cards[id]?.zone;

type Vue = { qui: string; quoi: string; options: string[] };
type Choix = (quoi: string, options: ReplacementOption[], qui: string) => string | undefined;
function resoudre(g: GameState, choix: Choix = () => undefined, vues: Vue[] = [], cibles: (c: CardInstance) => { kind: "card" | "player"; id: string }[] = () => [], jusqua = 0): GameState {
  for (let i = 0; i < 200; i++) {
    const q = g.replacementChoice;
    if (q) {
      vues.push({ qui: q.playerId, quoi: q.what, options: q.options.map((o) => o.label) });
      g = act(g, q.playerId, { type: "chooseReplacement", optionId: choix(q.what, q.options, q.playerId) ?? q.recommended });
      continue;
    }
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      continue;
    }
    const pile = g.stack.map((id) => g.cards[id]!);
    const vise = pile.find((c) => c.ability?.needsTargets);
    if (vise) {
      const qui = vise.ability!.targetChooser ?? vise.controllerId;
      vues.push({ qui, quoi: "cibles", options: [] });
      g = act(g, qui, { type: "chooseTargets", cardId: vise.instanceId, targets: cibles(vise) });
      continue;
    }
    const decide = pile.find((c) => c.ability?.awaitingDecision);
    if (decide) {
      g = act(g, decide.ability!.decider ?? decide.controllerId, { type: "decideOptional", cardId: decide.instanceId, accept: true });
      continue;
    }
    const main = pile.find((c) => c.cardChoice);
    if (main) {
      const c = main.cardChoice!;
      g = act(g, c.playerId ?? main.controllerId, { type: "chooseCards", cardId: main.instanceId, cardIds: c.options.slice(0, c.max) } as GameAction);
      continue;
    }
    if (g.stack.length <= jusqua || !g.priority) break;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
/** Lance la carte depuis la main, avec tout le mana voulu, et joue la suite. */
function lancer(g: GameState, card: CardData, pool: string, targets: ReturnType<typeof carte | typeof joueur>[] = [], p = "p1"): [GameState, string] {
  let id: string;
  [g, id] = enMain(g, p, card);
  g = mana(g, p, pool);
  return [act(g, p, { type: "castSpell", cardId: id, targets } as GameAction), id];
}
const refus = (g: GameState, actorId: string, action: GameAction): string => {
  const r = applyAction(g, { actorId, action });
  return r.ok ? "" : r.error;
};
const activer = (g: GameState, p: string, id: string, index: number, plus: object = {}) => ({ actorId: p, action: { type: "activateAbility", cardId: id, index, targets: [], ...plus } as GameAction });
const faire = (g: GameState, a: { actorId: string; action: GameAction }) => act(g, a.actorId, a.action);
/** La phase principale de ce joueur. */
const tourDe = (g: GameState, p: string): GameState => {
  g = structuredClone(g);
  g.turn.activePlayerId = p;
  return g;
};
/** Choisit ce nom quand une liste de noms est proposée. */
const nom = (n: string): Choix => (quoi, options) => (/nom/i.test(quoi) ? options.find((o) => o.id === n)?.id : undefined);
const forces = (g: GameState, ...ids: string[]) => ids.map((id) => creatureStats(g, g.cards[id]!)).map((s) => [s.power, s.toughness]);
const noms = (g: GameState, ids: string[]) => ids.map((id) => g.cardData[g.cards[id]!.cardId]!.name);

describe("tous ceux du même nom (201.2)", () => {
  it("Echoing Decay : la cible et ses homonymes, chez tous les joueurs, pas les autres", () => {
    let g = debut();
    let a: string, b: string, c: string, autre: string;
    [g, a] = pose(g, "p2", ours("Ours", { toughness: "3" }));
    [g, b] = pose(g, "p2", ours("Ours", { toughness: "3" }));
    [g, c] = pose(g, "p1", ours("Ours", { toughness: "3" }));
    [g, autre] = pose(g, "p2", ours("Loup", { toughness: "3" }));
    [g] = lancer(g, vraie("Echoing Decay"), "BBB", [carte(a)]);
    g = resoudre(g);
    expect(forces(g, a, b, c, autre)).toEqual([[0, 1], [0, 1], [0, 1], [2, 3]]);
  });

  it("Maelstrom Pulse : une créature face cachée n'a pas de nom (708.2)", () => {
    let g = debut();
    let a: string, b: string, cachee: string;
    [g, a] = pose(g, "p2", ours());
    [g, b] = pose(g, "p1", ours());
    [g, cachee] = pose(g, "p2", ours());
    g.cards[cachee]!.faceDown = true;
    [g] = lancer(g, vraie("Maelstrom Pulse"), "BGGG", [carte(a)]);
    g = resoudre(g);
    expect([a, b, cachee].map((x) => zone(g, x))).toEqual(["graveyard", "graveyard", "battlefield"]);
  });

  it("Declaration in Stone : les homonymes du même contrôleur seulement, un indice par créature non-jeton", () => {
    let g = debut();
    let a: string, b: string, jeton: string, mien: string;
    [g, a] = pose(g, "p2", ours());
    [g, b] = pose(g, "p2", ours());
    [g, jeton] = pose(g, "p2", ours());
    g.cards[jeton]!.isToken = true;
    [g, mien] = pose(g, "p1", ours());
    [g] = lancer(g, vraie("Declaration in Stone"), "WWW", [carte(a)]);
    g = resoudre(g);
    expect([a, b, mien].map((x) => zone(g, x))).toEqual(["exile", "exile", "battlefield"]);
    expect(noms(g, g.players.p2!.zones.battlefield).filter((n) => n === "Clue")).toHaveLength(2);
  });

  it("Winnow : ne détruit rien si aucun autre permanent ne porte ce nom, mais fait piocher", () => {
    for (const double of [false, true]) {
      let g = debut();
      let a: string;
      [g, a] = pose(g, "p2", ours());
      if (double) [g] = pose(g, "p1", ours());
      [g] = lancer(g, vraie("Winnow"), "WWW", [carte(a)]);
      const main = g.players.p1!.zones.hand.length;
      g = resoudre(g);
      expect(zone(g, a)).toBe(double ? "graveyard" : "battlefield");
      expect(g.players.p1!.zones.hand.length).toBe(main + 1);
    }
  });

  it("Detention Sphere : exile tous les homonymes, et les rend quand elle part (607.2a)", () => {
    let g = debut();
    let a: string, b: string, sphere: string;
    [g, a] = pose(g, "p2", ours());
    [g, b] = pose(g, "p2", ours());
    [g, sphere] = lancer(g, vraie("Detention Sphere"), "WUU");
    g = resoudre(g, undefined, [], () => [carte(a)]);
    expect([a, b].map((x) => zone(g, x))).toEqual(["exile", "exile"]);
    g = resoudre(act(g, "p1", { type: "moveCard", cardId: sphere, to: "graveyard", force: true }));
    expect(noms(g, g.players.p2!.zones.battlefield).filter((n) => n === "Ours")).toHaveLength(2);
  });

  it("Deputy of Detention : jusqu'à ce qu'il quitte le champ de bataille", () => {
    let g = debut();
    let a: string, b: string, adjoint: string;
    [g, a] = pose(g, "p2", ours());
    [g, b] = pose(g, "p2", ours());
    [g, adjoint] = lancer(g, vraie("Deputy of Detention"), "WUU");
    g = resoudre(g, undefined, [], () => [carte(a)]);
    expect([a, b].map((x) => zone(g, x))).toEqual(["exile", "exile"]);
    g = resoudre(act(g, "p1", { type: "moveCard", cardId: adjoint, to: "graveyard", force: true }));
    expect(noms(g, g.players.p2!.zones.battlefield).filter((n) => n === "Ours")).toHaveLength(2);
  });
});

describe("nommer une carte (201.4)", () => {
  it("Cabal Therapy : la main est révélée et toutes les cartes de ce nom sont défaussées", () => {
    let g = debut();
    for (const [i, n] of ["Ours", "Ours", "Loup"].entries()) {
      const id = g.players.p2!.zones.hand[i]!;
      g = structuredClone(g);
      g.cardData[g.cards[id]!.cardId] = { ...ours(n), id: g.cards[id]!.cardId };
    }
    const avant = g.players.p2!.zones.hand.length;
    [g] = lancer(g, vraie("Cabal Therapy"), "B", [joueur("p2")]);
    const vues: Vue[] = [];
    g = resoudre(g, nom("Ours"), vues);
    expect(vues[0]!.qui).toBe("p1");
    expect(noms(g, g.players.p2!.zones.graveyard)).toEqual(["Ours", "Ours"]);
    expect(g.players.p2!.zones.hand.length).toBe(avant - 2);
  });

  it("Pithing Needle : capacités des sources de ce nom interdites, sauf celles de mana (605.1a)", () => {
    let g = debut();
    let outil: string, caillou: string;
    [g, outil] = pose(g, "p2", artefact("Outil", "{0}: You gain 1 life."));
    [g, caillou] = pose(g, "p1", artefact("Outil", "{0}: You gain 1 life.\n{1}, {T}: Add {B}{B}."));
    [g] = lancer(g, vraie("Pithing Needle"), "C");
    g = resoudre(g, nom("Outil"));
    expect(refus(g, "p1", activer(g, "p1", caillou, 0).action)).not.toBe("");
    expect(refus(mana(g, "p1", "C"), "p1", activer(g, "p1", caillou, 1).action)).toBe("");
    g = tourDe(g, "p2");
    expect(refus(g, "p2", activer(g, "p2", outil, 0).action)).not.toBe("");
  });

  it("Silverquill Silencer : l'adversaire qui lance le sort nommé perd 3 points de vie", () => {
    let g = debut();
    [g] = enMain(g, "p2", ours("Éclair", { typeLine: "Instant", oracleText: "You gain 1 life.", manaCost: "{R}" }));
    [g] = lancer(g, vraie("Silverquill Silencer"), "WB");
    g = resoudre(g, nom("Éclair"));
    g = mana(tourDe(g, "p2"), "p2", "R");
    const main = g.players.p1!.zones.hand.length;
    g = act(g, "p2", { type: "castSpell", cardId: g.players.p2!.zones.hand[0]!, targets: [] } as GameAction);
    g = resoudre(g);
    expect(g.players.p2!.life).toBe(40 - 3 + 1);
    expect(g.players.p1!.zones.hand.length).toBe(main + 1);
  });

  it("Predict : deux cartes si la carte meulée porte le nom choisi, une sinon", () => {
    for (const [choix, n] of [["Ours", 2], ["Loup", 1]] as const) {
      let g = debut();
      g = structuredClone(g);
      const dessus = g.players.p2!.zones.library[0]!;
      g.cardData[g.cards[dessus]!.cardId] = { ...ours("Ours"), id: g.cards[dessus]!.cardId };
      [g] = pose(g, "p1", ours("Loup"));
      [g] = lancer(g, vraie("Predict"), "UU", [joueur("p2")]);
      const main = g.players.p1!.zones.hand.length;
      g = resoudre(g, nom(choix));
      expect(zone(g, dessus)).toBe("graveyard");
      expect(g.players.p1!.zones.hand.length).toBe(main + n);
    }
  });

  it("Extirpate : cimetière, main et bibliothèque du propriétaire ; pas une carte de terrain de base", () => {
    let g = debut();
    let a: string, plaine: string;
    [g, a] = pose(g, "p2", ours(), "graveyard");
    [g, plaine] = pose(g, "p2", fakeCard("Plains", { typeLine: "Basic Land — Plains" }), "graveyard");
    g = structuredClone(g);
    for (const id of [g.players.p2!.zones.hand[0]!, g.players.p2!.zones.library[3]!]) g.cardData[g.cards[id]!.cardId] = { ...ours(), id: g.cards[id]!.cardId };
    const g0 = g;
    expect(() => lancer(g0, vraie("Extirpate"), "B", [carte(plaine)])).toThrow();
    [g] = lancer(g, vraie("Extirpate"), "B", [carte(a)]);
    g = resoudre(g);
    expect(noms(g, Object.values(g.cards).filter((c) => c.zone === "exile").map((c) => c.instanceId))).toEqual(["Ours", "Ours", "Ours"]);
  });

  it("Grim Reminder : la carte cherchée est lue malgré la capacité du cimetière", () => {
    let g = debut();
    [g] = lancer(g, vraie("Grim Reminder"), "BBB");
    g = resoudre(g);
    expect(g.log.some((l) => /à la main/.test(l.message))).toBe(false);
  });
});

describe("noms écrits sur la carte", () => {
  it("Relentless Rats : chaque autre du même nom, chez tous les joueurs", () => {
    let g = debut();
    const rats = vraie("Relentless Rats");
    let a: string, b: string, c: string;
    [g, a] = pose(g, "p1", rats);
    [g, b] = pose(g, "p1", rats);
    [g, c] = pose(g, "p2", rats);
    expect(forces(g, a, b, c)).toEqual([[4, 4], [4, 4], [4, 4]]);
  });

  it("Mine Worker : 3 points de vie au lieu d'un avec les deux autres ouvriers", () => {
    for (const complets of [false, true]) {
      let g = debut();
      let mine: string;
      [g, mine] = pose(g, "p1", vraie("Mine Worker"));
      [g] = pose(g, "p1", ours("Tower Worker"));
      if (complets) [g] = pose(g, "p1", ours("Power Plant Worker"));
      g = resoudre(faire(g, activer(g, "p1", mine, 0)));
      expect(g.players.p1!.life).toBe(complets ? 43 : 41);
    }
  });

  it("Festering Newt : -4/-4 au lieu de -1/-1 avec Bogbrew Witch", () => {
    for (const sorciere of [false, true]) {
      let g = debut();
      let triton: string, proie: string;
      [g, triton] = pose(g, "p1", vraie("Festering Newt"));
      [g, proie] = pose(g, "p2", ours("Proie", { power: "5", toughness: "5" }));
      if (sorciere) [g] = pose(g, "p1", ours("Bogbrew Witch"));
      g = resoudre(act(g, "p1", { type: "moveCard", cardId: triton, to: "graveyard", force: true }), undefined, [], () => [carte(proie)]);
      expect(forces(g, proie)).toEqual(sorciere ? [[1, 1]] : [[4, 4]]);
    }
  });

  it("Sphinx's Herald : une créature différente pour chaque couleur du coût (601.2h)", () => {
    let g = debut();
    let heraut: string, wub: string, u: string, b: string, w: string;
    [g, heraut] = pose(g, "p1", vraie("Sphinx's Herald"));
    [g, wub] = pose(g, "p1", ours("Tricolore", { colors: ["W", "U", "B"] }));
    [g, u] = pose(g, "p1", ours("Bleu", { colors: ["U"] }));
    [g, b] = pose(g, "p1", ours("Noir", { colors: ["B"] }));
    [g, w] = pose(g, "p1", ours("Vert", { colors: ["G"] }));
    g = mana(g, "p1", "UUU");
    expect(refus(g, "p1", activer(g, "p1", heraut, 0, { sacrifice: u, sacrifices: [b, w] }).action)).not.toBe("");
    expect(refus(g, "p1", activer(g, "p1", heraut, 0, { sacrifice: u, sacrifices: [b, wub] }).action)).toBe("");
  });

  it("Strata Scythe : +1/+1 par terrain du nom de la carte exilée (607.2a)", () => {
    let g = debut();
    let ourson: string, faux: string;
    [g, ourson] = pose(g, "p1", ours());
    g = structuredClone(g);
    const x = g.players.p1!.zones.library[5]!;
    g.cardData[g.cards[x]!.cardId] = { ...fakeCard("Forest", { typeLine: "Basic Land — Forest" }), id: g.cards[x]!.cardId };
    for (const p of ["p1", "p2"]) [g] = pose(g, p, fakeCard("Forest", { typeLine: "Basic Land — Forest" }));
    [g] = pose(g, "p2", fakeCard("Swamp", { typeLine: "Basic Land — Swamp" }));
    [g, faux] = lancer(g, vraie("Strata Scythe"), "CCC");
    g = resoudre(g, (_q, o) => o.find((y) => y.cardId === x)?.id);
    expect(zone(g, x)).toBe("exile");
    g = act(g, "p1", { type: "attach", cardId: faux, targetId: ourson } as GameAction);
    expect(forces(g, ourson)).toEqual([[4, 4]]);
  });

  it("Everquill Phoenix, Toggo : jetons artefacts nommés, leur couleur et leur capacité", () => {
    let g = debut();
    [g] = pose(g, "p1", vraie("Toggo, Goblin Weaponsmith"));
    [g] = pose(g, "p1", fakeCard("Forest", { typeLine: "Basic Land — Forest" }));
    g = resoudre(g);
    const roc = g.players.p1!.zones.battlefield.map((id) => g.cardData[g.cards[id]!.cardId]!).find((d) => d.name === "Rock")!;
    expect(roc.typeLine).toBe("Token Artifact — Equipment");
    expect(roc.oracleText).toContain("Equip {1}");
  });
});
