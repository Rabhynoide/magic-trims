import { describe, expect, it } from "vitest";
import { applyAction, type GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { parseSpellEffects } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import { nextRandom } from "../src/rng.js";
import type { CardData, CardInstance, GameState, ReplacementOption } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import lot from "./lots/des-pieces-1.json" with { type: "json" };

/** Dés (706) et pile ou face (705) : règles délicates du lot, sur l'Oracle exact des cartes. */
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

/** La graine dont les premiers tirages donnent ces valeurs : `[faces, résultat]` pour un dé, `[2, 1]` pour une pièce gagnée (pile), `[2, 2]` perdue (face). */
function graine(...suite: [number, number][]): number {
  for (let s = 1; s < 20_000_000; s++) {
    let state = s;
    if (suite.every(([faces, voulu]) => ((r) => ((state = r.state), 1 + Math.floor(r.value * faces) === voulu))(nextRandom(state)))) return s;
  }
  throw new Error("graine introuvable");
}
const GAGNE: [number, number] = [2, 1];
const PERD: [number, number] = [2, 2];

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
/** Lance le sort depuis la main, avec tout le mana voulu, puis fixe la graine avant la résolution. */
function lancer(g: GameState, card: CardData, pool: string, plus: { targets?: ReturnType<typeof carte | typeof joueur>[]; x?: number } = {}): [GameState, string] {
  let id: string;
  [g, id] = enMain(g, "p1", card);
  g = mana(g, "p1", pool);
  g = act(g, "p1", { type: "castSpell", cardId: id, targets: plus.targets ?? [], ...(plus.x !== undefined ? { x: plus.x } : {}) } as GameAction);
  return [g, id];
}
const activer = (g: GameState, p: string, id: string, index: number, plus: object = {}) => act(g, p, { type: "activateAbility", cardId: id, index, targets: [], ...plus } as GameAction);
const seme = (g: GameState, ...suite: [number, number][]): GameState => ({ ...structuredClone(g), rngState: graine(...suite) });
/** Un artefact qui lance un dé pour {0}. */
const de = (faces: number) => artefact("Dé de test", `{0}: Roll a d${faces}.`);
const piece = artefact("Pièce de test", "{0}: Flip a coin.");
const DE = "Dé";

describe("tables de dés et issues", () => {
  it("Six-Sided Die : chaque rang agit sur la créature choisie", () => {
    const etat = (n: number) => {
      let g = debut();
      let proie: string;
      [g, proie] = pose(g, "p2", ours("Proie", { power: "5", toughness: "5" }));
      [g] = lancer(g, vraie("Six-Sided Die"), "BBB", { targets: [carte(proie)] });
      return [resoudre(seme(g, [6, n])), proie] as const;
    };
    for (const [n, attendu] of [[1, [5, 1]], [2, [3, 3]], [4, [1, 1]]] as const) {
      const [g, id] = etat(n);
      const s = creatureStats(g, g.cards[id]!);
      expect([s.power, s.toughness]).toEqual(attendu);
    }
    const [trois, id3] = etat(3);
    expect(trois.cards[id3]!.damage).toBe(3);
    expect(trois.players.p1!.life).toBe(43);
    const [cinq, id5] = etat(5);
    expect(zone(cinq, id5)).toBe("graveyard");
    const [six, id6] = etat(6);
    expect(zone(six, id6)).toBe("exile");
  });

  it("Aberrant Mind Sorcerer : 1—9 est facultatif, 10—20 ne l'est pas", () => {
    let g = debut();
    let sort: string;
    [g, sort] = pose(g, "p1", fakeCard("Éclair", { typeLine: "Instant", oracleText: "Draw a card." }), "graveyard");
    [g] = lancer(g, vraie("Aberrant Mind Sorcerer"), "UUUUU");
    // Le sort de créature se résout, puis la capacité vise la carte.
    const jouer = (n: number, choix: Choix = () => undefined) => {
      let h = act(structuredClone(g), "p1", { type: "passPriority" });
      h = act(h, "p2", { type: "passPriority" });
      return resoudre({ ...h, rngState: graine([20, n]) }, choix, [], () => [carte(sort)]);
    };
    expect(zone(jouer(12), sort)).toBe("hand");
    // La carte change d'identifiant en allant dans la bibliothèque (zone cachée).
    const oui = jouer(5);
    expect(oui.cardData[oui.cards[oui.players.p1!.zones.library[0]!]!.cardId]!.name).toBe("Éclair");
    expect(zone(jouer(5, () => "non"), sort)).toBe("graveyard");
  });

  it("The Deck of Many Things : la main est retranchée, 0 ou moins défausse la main", () => {
    let g = debut();
    let id: string;
    [g, id] = pose(g, "p1", vraie("The Deck of Many Things"));
    const n = g.players.p1!.zones.hand.length;
    g = activer(mana(g, "p1", "CC"), "p1", id, 0);
    const vide = resoudre(seme(g, [20, n]));
    expect(vide.players.p1!.zones.hand).toHaveLength(0);
    const deux = resoudre(seme(g, [20, n + 10]));
    expect(deux.players.p1!.zones.hand).toHaveLength(n + 2);
  });

  it("The Deck of Many Things : à 20, le propriétaire de la créature prise perd quand elle meurt", () => {
    let g = debut(3);
    let id: string, morte: string;
    [g, id] = pose(g, "p1", vraie("The Deck of Many Things"));
    [g, morte] = pose(g, "p2", ours("Géant", { manaValue: 9 }), "graveyard");
    // Main vidée pour obtenir 20 tout juste.
    g = structuredClone(g);
    for (const c of g.players.p1!.zones.hand) (g.cards[c]!.zone = "library", g.players.p1!.zones.library.push(c));
    g.players.p1!.zones.hand = [];
    g = resoudre(seme(activer(mana(g, "p1", "CC"), "p1", id, 0), [20, 20]));
    expect(g.cards[morte]!.controllerId).toBe("p1");
    g = resoudre(act(g, "p1", { type: "moveCard", cardId: morte, to: "graveyard", force: true }));
    expect(g.players.p2!.lostReason ?? "").not.toBe("");
    expect(g.players.p1!.hasConceded).toBeFalsy();
  });

  it("Lae'zel's Acrobatics : 10—20 fait aller et revenir, puis revenir à l'étape de fin", () => {
    for (const n of [5, 15]) {
      let g = debut();
      let a: string;
      [g, a] = pose(g, "p1", ours());
      const avant = g.cards[a]!.moves ?? 0;
      [g] = lancer(g, vraie("Lae'zel's Acrobatics"), "WWWW");
      g = resoudre(seme(g, [20, n]));
      expect(zone(g, a)).toBe("exile");
      expect((g.cards[a]!.moves ?? 0) - avant).toBe(n === 5 ? 1 : 3);
      g = resoudre(act(g, "p1", { type: "nextStep", to: "end" }));
      expect(zone(g, a)).toBe("battlefield");
    }
  });

  it("Ancient Brass Dragon : X est le résultat, la somme des cibles est bornée", () => {
    const lu = parseSpellEffects("Roll a d20. When you do, put any number of target creature cards with total mana value X or less from graveyards onto the battlefield under your control, where X is the result.", "Sort");
    expect(lu.unknown).toEqual([]);
    let g = debut();
    let a: string, b: string;
    const sort = fakeCard("Sort", { typeLine: "Sorcery", oracleText: "Roll a d20. When you do, put any number of target creature cards with total mana value X or less from graveyards onto the battlefield under your control, where X is the result." });
    [g, a] = pose(g, "p2", ours("A", { manaValue: 3 }), "graveyard");
    [g, b] = pose(g, "p1", ours("B", { manaValue: 3 }), "graveyard");
    [g] = lancer(g, sort, "C");
    expect(() => resoudre(seme(g, [20, 5]), undefined, [], () => [carte(a), carte(b)])).toThrow();
    const h = resoudre(seme(g, [20, 6]), undefined, [], () => [carte(a), carte(b)]);
    expect([h.cards[a]!.controllerId, h.cards[b]!.controllerId, zone(h, a)]).toEqual(["p1", "p1", "battlefield"]);
  });
});

describe("lancer de dés (706)", () => {
  it("Xenosquirrels : retirer un marqueur change le résultat, même pour un résultat naturel de 6", () => {
    let g = debut();
    let d: string, x: string;
    [g, d] = pose(g, "p1", artefact(DE, "{0}: Roll a d6."));
    [g, x] = pose(g, "p1", vraie("Xenosquirrels"));
    [g] = pose(g, "p1", vraie("Night Shift of the Living Dead"));
    const marqueurs = g.cards[x]!.counters["+1/+1"];
    const pv = g.players.p1!.life;
    const vues: Vue[] = [];
    g = resoudre(seme(activer(g, "p1", d, 0), [6, 4]), () => "plus", vues);
    expect(vues).toHaveLength(2);
    expect(g.cards[x]!.counters["+1/+1"]).toBe(marqueurs! - 1);
    expect(g.players.p1!.life).toBe(pv - 1);
    // 4 + 1 + 1 = 6 : « Whenever you roll a 6 ».
    expect(Object.values(g.cards).filter((c) => c.isToken && c.controllerId === "p1")).toHaveLength(1);
    // « Do this only once each turn » : plus que les Xenosquirrels au second lancer.
    const encore: Vue[] = [];
    resoudre(seme(activer(g, "p1", d, 0), [6, 4]), () => "non", encore);
    expect(encore).toHaveLength(1);
  });

  it("Bamboozling Beeble : un dé de plus une seule fois, et son contrôleur choisit celui à ignorer", () => {
    let g = debut();
    let d: string, b: string;
    [g, d] = pose(g, "p2", artefact(DE, "{0}: Roll a d20. You gain life equal to the result."));
    [g, b] = pose(g, "p1", vraie("Bamboozling Beeble"));
    g = resoudre(activer(mana(g, "p1", "C"), "p1", b, 0, { targets: [joueur("p2")] }));
    const vues: Vue[] = [];
    const pv = g.players.p2!.life;
    let p: string;
    [g, p] = pose(g, "p1", piece);
    g = act(activer(g, "p1", p, 0), "p1", { type: "passPriority" });
    g = resoudre(seme(activer(g, "p2", d, 0), [20, 18], [20, 3]), undefined, vues);
    expect(vues.map((v) => v.qui)).toEqual(["p1"]);
    expect(g.players.p2!.life).toBe(pv + 3);
    expect(g.players.p2!.desEnPlus).toBeUndefined();
  });

  it("Netherese Puzzle-Ward et Critical Hit : seul le résultat naturel compte (706.2)", () => {
    let g = debut();
    let d: string, coup: string;
    [g, d] = pose(g, "p1", de(20));
    [g] = pose(g, "p1", vraie("Netherese Puzzle-Ward"));
    [g, coup] = pose(g, "p1", vraie("Critical Hit"), "graveyard");
    [g] = pose(g, "p1", vraie("Xenosquirrels"));
    const n = g.players.p1!.zones.hand.length;
    // 19 porté à 20 : pas un 20 naturel.
    const faux = resoudre(seme(activer(g, "p1", d, 0), [20, 19]), () => "plus");
    expect(zone(faux, coup)).toBe("graveyard");
    expect(faux.players.p1!.zones.hand).toHaveLength(n);
    const vrai = resoudre(seme(activer(g, "p1", d, 0), [20, 20]), () => "moins");
    expect(zone(vrai, coup)).toBe("hand");
    expect(vrai.players.p1!.zones.hand).toHaveLength(n + 2);
  });

  it("Vexing Puzzlebox : le total des dés de l'instruction", () => {
    let g = debut();
    let d: string, boite: string;
    [g, d] = pose(g, "p1", artefact(DE, "{0}: Roll two six-sided dice."));
    [g, boite] = pose(g, "p1", vraie("Vexing Puzzlebox"));
    g = resoudre(seme(activer(g, "p1", d, 0), [6, 5], [6, 4]));
    expect(g.cards[boite]!.counters.charge).toBe(9);
  });

  it("Clay Golem : le dé fait partie du coût, son résultat est X", () => {
    let g = debut();
    let golem: string;
    [g, golem] = pose(g, "p1", vraie("Clay Golem"));
    g = activer(seme(mana(g, "p1", "CCCCCC"), [8, 5]), "p1", golem, 0);
    expect(g.stack).toHaveLength(1);
    g = resoudre(g, undefined, [], () => [carte(golem)], 0);
    expect(zone(g, golem)).toBe("graveyard");
  });

  it("Neverwinter Hydra : arrive avec le total de X dés", () => {
    let g = debut();
    let h: string;
    [g, h] = lancer(g, vraie("Neverwinter Hydra"), "GGGGGG", { x: 2 });
    g = resoudre(seme(g, [6, 3], [6, 6]));
    expect(g.cards[h]!.counters["+1/+1"]).toBe(9);
  });

  it("Centaur of Attention : garde ses dés, en relance, et grandit du plus grand nombre de résultats égaux", () => {
    let g = debut();
    let c: string;
    [g, c] = lancer(g, vraie("Centaur of Attention"), "GGGGG");
    for (const p of ["p1", "p2"]) g = act(g, p, { type: "passPriority" });
    g = resoudre(seme(g, [6, 2], [6, 2], [6, 5], [6, 1], [6, 3]));
    expect(creatureStats(g, g.cards[c]!).power).toBe(3 + 2);
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    g = resoudre({ ...g, rngState: graine([6, 2], [6, 2], [6, 4]) });
    expect(creatureStats(g, g.cards[c]!).power).toBe(3 + 4);
  });
});

describe("pile ou face (705)", () => {
  it("Edgar : le premier lancer du tour est gagné, toutes ses pièces comprises ; pas le suivant", () => {
    let g = debut();
    let id: string;
    [g] = pose(g, "p1", vraie("Edgar, King of Figaro"));
    g = resoudre(g);
    [g, id] = pose(g, "p1", artefact("Pièces", "{0}: Flip three coins. Draw a card for each flip you win."));
    const n = g.players.p1!.zones.hand.length;
    g = resoudre(seme(activer(g, "p1", id, 0), PERD, PERD, PERD));
    expect(g.players.p1!.zones.hand).toHaveLength(n + 3);
    g = resoudre(seme(activer(g, "p1", id, 0), PERD, PERD, PERD));
    expect(g.players.p1!.zones.hand).toHaveLength(n + 3);
  });

  it("Squee's Revenge : deux cartes par lancer si tous sont gagnés, rien sinon", () => {
    let g = debut();
    [g] = lancer(g, vraie("Squee's Revenge"), "URR");
    const n = g.players.p1!.zones.hand.length;
    expect(resoudre(seme(g, GAGNE, GAGNE, GAGNE), () => "3").players.p1!.zones.hand).toHaveLength(n + 6);
    expect(resoudre(seme(g, GAGNE, PERD), () => "3").players.p1!.zones.hand).toHaveLength(n);
    expect(resoudre(g, () => "0").players.p1!.zones.hand).toHaveLength(n);
  });

  it("Crooked Scales : payer {3} recommence, ne pas payer détruit sa propre créature", () => {
    let g = debut();
    let b: string, mien: string, sien: string;
    [g, b] = pose(g, "p1", vraie("Crooked Scales"));
    [g, mien] = pose(g, "p1", ours("Mien"));
    [g, sien] = pose(g, "p2", ours("Sien"));
    g = activer(mana(g, "p1", "CCCCCCC"), "p1", b, 0, { targets: [carte(sien), carte(mien)] });
    const paie = resoudre(seme(g, PERD, GAGNE), (_, o) => o.find((x) => /pay/i.test(x.label) && !/ne pas/i.test(x.label))?.id);
    expect([zone(paie, mien), zone(paie, sien)]).toEqual(["battlefield", "graveyard"]);
    const refuse = resoudre(seme(g, PERD, GAGNE), (_, o) => o.find((x) => /ne pas|non|refus/i.test(x.label))?.id ?? "no");
    expect([zone(refuse, mien), zone(refuse, sien)]).toEqual(["graveyard", "battlefield"]);
  });

  it("Mana Clash : recommence jusqu'à deux « pile » au même lancer", () => {
    let g = debut();
    [g] = lancer(g, vraie("Mana Clash"), "R", { targets: [joueur("p2")] });
    g = resoudre(seme(g, PERD, GAGNE, PERD, PERD, GAGNE, GAGNE));
    expect([g.players.p1!.life, g.players.p2!.life]).toEqual([38, 39]);
  });

  it("Game of Chaos : la mise double et c'est le gagnant du tirage qui décide", () => {
    let g = debut();
    [g] = lancer(g, vraie("Game of Chaos"), "RRR", { targets: [joueur("p2")] });
    const vues: Vue[] = [];
    g = resoudre(seme(g, GAGNE, PERD), (_q, _o, qui) => (qui === "p1" ? "oui" : "non"), vues);
    expect(vues.map((v) => v.qui)).toEqual(["p1", "p2"]);
    expect([g.players.p1!.life, g.players.p2!.life]).toEqual([39, 41]);
  });

  it("Yusri : cinq lancers gagnés, les sorts de la main sont gratuits ce tour", () => {
    let g = debut();
    const texte = "Choose a number between 1 and 5. Flip that many coins. For each flip you win, draw a card. For each flip you lose, ~ deals 2 damage to you. If you won five flips this way, you may cast spells from your hand this turn without paying their mana costs.";
    [g] = lancer(g, fakeCard("Sort de Yusri", { typeLine: "Sorcery", oracleText: texte.replace("~", "Sort de Yusri") }), "C");
    const perdu = resoudre(seme(g, GAGNE, GAGNE, PERD, GAGNE, PERD), () => "5");
    expect(perdu.players.p1!.life).toBe(36);
    expect(perdu.players.p1!.mainGratuite).toBeUndefined();
    let gagne = resoudre(seme(g, GAGNE, GAGNE, GAGNE, GAGNE, GAGNE), () => "5");
    expect(gagne.players.p1!.mainGratuite).toBeDefined();
    let gros: string;
    [gagne, gros] = enMain(gagne, "p1", ours("Énorme", { manaCost: "{9}", manaValue: 9 }));
    gagne = act(gagne, "p1", { type: "castSpell", cardId: gros, targets: [], grantedAlt: "free" } as unknown as GameAction);
    expect(zone(gagne, gros)).toBe("stack");
  });

  it("Karplusan Minotaur : le lancer paie l'entretien cumulatif ; un adversaire choisit la cible des lancers perdus", () => {
    let g = debut();
    let m: string, p: string;
    [g, m] = pose(g, "p1", vraie("Karplusan Minotaur"));
    [g, p] = pose(g, "p1", piece);
    const vues: Vue[] = [];
    g = resoudre(seme(activer(g, "p1", p, 0), PERD), undefined, vues, () => [joueur("p1")]);
    expect(vues.filter((v) => v.quoi === "cibles").map((v) => v.qui)).toEqual(["p2"]);
    expect(g.players.p1!.life).toBe(39);
    expect(zone(g, m)).toBe("battlefield");
  });

  it("Invert Polarity : lancer perdu, le sort est contrecarré ; gagné, il change de contrôleur et de cible", () => {
    let g = debut();
    let sort: string;
    [g, sort] = enMain(g, "p2", fakeCard("Pioche", { typeLine: "Instant", oracleText: "Target player draws two cards.", manaCost: "" }));
    let p: string;
    [g, p] = pose(g, "p1", piece);
    g = act(activer(g, "p1", p, 0), "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: sort, targets: [joueur("p2")] } as GameAction);
    g = act(g, "p2", { type: "passPriority" });
    [g] = lancer(g, vraie("Invert Polarity"), "UUR", { targets: [carte(sort)] });
    const perdu = resoudre(seme(g, PERD));
    expect(zone(perdu, sort)).toBe("graveyard");
    expect(perdu.players.p2!.zones.hand).toHaveLength(g.players.p2!.zones.hand.length);
    let gagne = seme(g, GAGNE);
    for (const _ of [1, 2]) gagne = act(gagne, gagne.priority!.playerId, { type: "passPriority" });
    expect(gagne.cards[sort]!.controllerId).toBe("p1");
    expect(gagne.cards[sort]!.newTargets).toBe(true);
    gagne = act(gagne, "p1", { type: "chooseTargets", cardId: sort, targets: [joueur("p1")] });
    const n = gagne.players.p1!.zones.hand.length;
    expect(resoudre(gagne).players.p1!.zones.hand).toHaveLength(n + 2);
  });

  it("Molten Sentry : la pièce décide de sa forme en arrivant", () => {
    for (const [cote, force, mot] of [[GAGNE, 5, "Haste"], [PERD, 2, "Defender"]] as const) {
      let g = debut();
      let s: string;
      [g, s] = lancer(g, vraie("Molten Sentry"), "RRRR");
      g = resoudre(seme(g, [cote[0], cote[1]]));
      expect(creatureStats(g, g.cards[s]!).power).toBe(force);
      expect(hasKeyword(g, g.cards[s]!, mot)).toBe(true);
    }
  });

  it("Frenetic Sliver : exilé puis de retour à l'étape de fin, ou sacrifié", () => {
    let g = debut();
    let s: string;
    [g, s] = pose(g, "p1", vraie("Frenetic Sliver"));
    const active = activer(g, "p1", s, 0);
    const exil = resoudre(seme(active, GAGNE));
    expect(zone(exil, s)).toBe("exile");
    expect(zone(resoudre(act(exil, "p1", { type: "nextStep", to: "end" })), s)).toBe("battlefield");
    expect(zone(resoudre(seme(active, PERD)), s)).toBe("graveyard");
  });

  it("Danse Macabre : l'endurance de sa créature s'ajoute, seules les créatures sacrifiées ainsi reviennent", () => {
    let g = debut();
    let mien: string, sien: string, vieux: string;
    [g, vieux] = pose(g, "p1", ours("Vieux"), "graveyard");
    [g, mien] = pose(g, "p1", ours("Mien", { toughness: "4" }));
    [g, sien] = pose(g, "p2", ours("Sien"));
    [g] = lancer(g, vraie("Danse Macabre"), "BBBBB");
    g = resoudre(seme(g, [20, 11]));
    // 11 + 4 = 15 : jusqu'à deux cartes.
    expect([g.cards[mien]!.zone, g.cards[sien]!.zone, g.cards[sien]!.controllerId, zone(g, vieux)]).toEqual(["battlefield", "battlefield", "p1", "graveyard"]);
  });
});
