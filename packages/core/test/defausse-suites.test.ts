// Défausse, lot 1 : comportement en jeu des cas délicats (textes Oracle exacts : test/lots/defausse-1.json).
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import type { Target } from "../src/effects.js";
import type { CardData, CardInstance, GameState } from "../src/types.js";
import { parseSpellEffects } from "../src/effects.js";
import { fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import lot from "./lots/defausse-1.json" with { type: "json" };
import suite from "./lots/defausse-1-suite.json" with { type: "json" };

const vraie = (nom: string): CardData => {
  const c = [lot, suite].flatMap((l) => (l as unknown as { cartes: { carte: CardData }[] }).cartes).find((x) => x.carte.name === nom);
  if (!c) throw new Error(`Carte absente : ${nom}`);
  return c.carte;
};
const act = (g: GameState, joueur: string, action: GameAction): GameState => {
  const r = applyAction(g, { actorId: joueur, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const creature = (nom: string, plus: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: "", ...plus });
const terrain = (nom: string, typeLine = "Land") => fakeCard(nom, { typeLine, oracleText: "", manaCost: "", manaValue: 0 });

/** Une carte (la première de la main) prend les données voulues, puis va dans la zone voulue, sans mal d'invocation. */
function pose(g: GameState, carte: CardData, joueur = "p1", ou: "battlefield" | "graveyard" | "hand" = "battlefield"): [GameState, string] {
  g = structuredClone(g);
  const pris = new Set(Object.keys(g.cards).filter((id) => g.cardData[g.cards[id]!.cardId]?.id.startsWith("posee-")));
  const id = g.players[joueur]!.zones.hand.find((x) => !pris.has(x))!;
  const cle = `posee-${id}`;
  g.cardData[cle] = { ...carte, id: cle };
  g.cards[id]!.cardId = cle;
  if (ou !== "hand") g = act(g, joueur, { type: "moveCard", cardId: id, to: ou, force: true });
  g.stack = [];
  delete g.triggerOrder;
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

type Reponses = { accepte?: boolean; sacrifie?: string; cible?: (c: CardInstance, g: GameState) => Target[]; choix?: (question: string, options: { id: string; label: string }[]) => string | undefined; cartes?: (options: string[], g: GameState) => string[] };
/** Résout la pile, en répondant à chaque question. */
function resous(g: GameState, r: Reponses = {}): GameState {
  for (let i = 0; i < 300; i++) {
    g = keepTriggerOrder(g);
    if (g.replacementChoice) {
      const q = g.replacementChoice;
      g = act(g, q.playerId, { type: "chooseReplacement", optionId: r.choix?.(q.what, q.options) ?? q.recommended });
      continue;
    }
    const pile = g.stack.map((id) => g.cards[id]!);
    const cibles = pile.find((c) => c.ability?.needsTargets);
    if (cibles) {
      g = act(g, cibles.controllerId, { type: "chooseTargets", cardId: cibles.instanceId, targets: r.cible?.(cibles, g) ?? [] });
      continue;
    }
    const attente = pile.find((c) => c.ability?.awaitingDecision);
    if (attente) {
      g = act(g, attente.controllerId, { type: "decideOptional", cardId: attente.instanceId, accept: r.accepte ?? true, ...(r.sacrifie ? { choice: r.sacrifie } : {}) });
      continue;
    }
    const choix = pile.find((c) => c.cardChoice);
    if (choix) {
      const k = choix.cardChoice!;
      g = act(g, k.playerId ?? choix.controllerId, { type: "chooseCards", cardId: choix.instanceId, cardIds: r.cartes?.(k.options, g) ?? k.options.slice(0, k.min) });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  throw new Error("la pile ne se vide pas");
}
const attaque = (g: GameState, ids: string[], defender = "p2"): GameState => {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  return act(g, "p1", { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender })) });
};
const stats = (g: GameState, id: string) => { const s = creatureStats(g, g.cards[id]!); return `${s.power}/${s.toughness}`; };
const main = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const visee = (id: string): Target[] => [{ kind: "card", id }];

const gratuite = (nom: string): CardData => ({ ...vraie(nom), manaCost: "{0}" });
/** Lance la carte (coût ramené à {0}) depuis la main de p1, sans résoudre ses déclencheurs ciblés autrement que par `r`. */
const lance = (g: GameState, nom: string, r: Reponses = {}, targets: Target[] = []): GameState => {
  let id: string;
  [g, id] = pose(g, gratuite(nom), "p1", "hand");
  return resous(act(g, "p1", { type: "castSpell", cardId: id, targets } as GameAction), r);
};
const partie = (): GameState => main(newTestGame(2, 7));
const mainDe = (g: GameState, j = "p1") => g.players[j]!.zones.hand.length;
const jetonsDe = (g: GameState, j: string, nom: RegExp) => g.players[j]!.zones.battlefield.filter((id) => nom.test(g.cardData[g.cards[id]!.cardId]!.name)).length;
const vers = (id: string) => () => visee(id);
const source = (g: GameState, nom: string) => Object.values(g.cards).find((c) => c.zone === "battlefield" && g.cardData[c.cardId]?.name === nom)!;

const pvDe = (g: GameState, j: string) => g.players[j]!.life;
/** La main du joueur devient exactement ces cartes (le reste repart sous la bibliothèque). */
function mainExacte(g: GameState, joueur: string, cartes: CardData[]): [GameState, string[]] {
  g = structuredClone(g);
  const p = g.players[joueur]!;
  while (p.zones.hand.length > cartes.length) {
    const id = p.zones.hand.pop()!;
    g.cards[id]!.zone = "library";
    p.zones.library.push(id);
  }
  p.zones.hand.forEach((id, i) => {
    const cle = `main-${id}-${i}`;
    g.cardData[cle] = { ...cartes[i]!, id: cle };
    g.cards[id]!.cardId = cle;
    g.cards[id]!.faceIndex = 0;
  });
  return [g, [...p.zones.hand]];
}
const sort = (nom: string, plus: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Sorcery", oracleText: "", ...plus });
/** Un sort de p2 qui fait défausser p1, lancé et résolu. */
const force = (g: GameState, texte: string, r: Reponses = {}): GameState => {
  let id: string;
  [g, id] = pose(g, fakeCard("Contrainte", { typeLine: "Instant", manaCost: "{0}", manaValue: 0, oracleText: texte }), "p2", "hand");
  return resous(act(g, "p2", { type: "castSpell", cardId: id, targets: [{ kind: "player", id: "p1" }] } as GameAction), r);
};
const joueur = (id: string): Target[] => [{ kind: "player", id }];
const noms = (g: GameState, j: string, zone: "hand" | "graveyard" | "battlefield") => g.players[j]!.zones[zone].map((id) => g.cardData[g.cards[id]!.cardId]!.name).sort();

describe("Remplacements et déclencheurs d'une défausse causée par un adversaire", () => {
  it("Loxodon Smiter, Dodecapod : sur le champ de bataille si un adversaire en est la cause", () => {
    for (const nom of ["Loxodon Smiter", "Dodecapod"]) {
      let [g, [id]] = mainExacte(partie(), "p1", [vraie(nom)]);
      g = force(g, "Target player discards a card.");
      expect(g.cards[id!]!.zone).toBe("battlefield");
      expect(g.cards[id!]!.controllerId).toBe("p1");
      expect(g.cards[id!]!.counters["+1/+1"] ?? 0).toBe(nom === "Dodecapod" ? 2 : 0);
    }
  });
  it("Loxodon Smiter : au cimetière si son propre joueur le défausse", () => {
    let [g, [id]] = mainExacte(partie(), "p1", [vraie("Loxodon Smiter"), sort("Aucune")]);
    g = lance(mainExacte(g, "p1", [vraie("Loxodon Smiter"), sort("Aucune")])[0], "Flux", { choix: (_q, o) => o.find((x) => x.label.includes("Smiter"))?.id });
    expect(g.cards[id!]!.zone).not.toBe("battlefield");
  });
  it("Psychic Purge : l'adversaire qui fait défausser perd 5 PV", () => {
    let [g] = mainExacte(partie(), "p1", [vraie("Psychic Purge")]);
    const [a, b] = [pvDe(g, "p1"), pvDe(g, "p2")];
    g = force(g, "Target player discards a card.");
    expect([pvDe(g, "p1") - a, pvDe(g, "p2") - b]).toEqual([0, -5]);
  });
  it("Edgar's Awakening : lancé, une seule créature revient (la capacité de défausse n'est pas un effet du sort)", () => {
    let g = partie();
    let a: string, b: string;
    [g, a] = pose(g, creature("Ours A"), "p1", "graveyard");
    [g, b] = pose(g, creature("Ours B"), "p1", "graveyard");
    g = lance(g, "Edgar's Awakening", {}, visee(a));
    expect([g.cards[a]!.zone, g.cards[b]!.zone]).toEqual(["battlefield", "graveyard"]);
  });
  it("Nephalia Academy : la carte défaussée peut aller, révélée, sur la bibliothèque", () => {
    for (const oui of [true, false]) {
      let g = partie();
      [g] = pose(g, vraie("Nephalia Academy"));
      let id: string;
      [g, [id]] = mainExacte(g, "p1", [creature("Gardée")]) as [GameState, [string]];
      g = force(g, "Target player discards a card.", { choix: (_q, o) => o.find((x) => x.id === (oui ? "revelee" : "graveyard"))?.id });
      expect(noms(g, "p1", "graveyard").includes("Gardée")).toBe(!oui);
      expect(g.cardData[g.cards[g.players.p1!.zones.library[0]!]!.cardId]!.name === "Gardée").toBe(oui);
      expect(id).toBeTruthy();
    }
  });
});

describe("Défausses de chaque joueur", () => {
  it("Kroxa : 3 PV pour l'adversaire qui n'a pas défaussé de carte non-terrain, main vide comprise", () => {
    for (const [cartes, perte] of [[[terrain("T")], 3], [[creature("C")], 0], [[], 3]] as [CardData[], number][]) {
      let [g] = mainExacte(partie(), "p2", cartes);
      const pv = pvDe(g, "p2");
      let k: string;
      [g, k] = pose(g, { ...vraie("Kroxa, Titan of Death's Hunger") }, "p1", "hand");
      g = structuredClone(g);
      g.cardData[g.cards[k]!.cardId]!.manaCost = "{0}";
      g = resous(act(g, "p1", { type: "castSpell", cardId: k, targets: [] } as GameAction));
      expect(pv - pvDe(g, "p2")).toBe(perte);
      expect(mainDe(g, "p2")).toBe(0);
    }
  });
  it("Mind Bomb : 3 blessures moins les cartes que ce joueur a défaussées", () => {
    let [g] = mainExacte(partie(), "p2", [sort("a"), sort("b"), sort("c"), sort("d")]);
    const [a, b] = [pvDe(g, "p1"), pvDe(g, "p2")];
    let reste = 2;
    g = lance(g, "Mind Bomb", { cartes: (o, h) => (h.stack.length && h.cards[h.stack.at(-1)!]!.cardChoice?.playerId === "p2" ? o.slice(0, reste) : []) });
    reste = mainDe(g, "p2");
    expect(pvDe(g, "p2") - b).toBe(-(3 - (4 - reste)));
    expect(pvDe(g, "p1") - a).toBeLessThanOrEqual(0);
  });
  it("Skull Raid : une carte piochée par défausse manquante", () => {
    for (const n of [0, 1, 2]) {
      let [g] = mainExacte(partie(), "p2", Array.from({ length: n }, (_, i) => sort(`s${i}`)));
      const m = mainDe(g);
      g = lance(g, "Skull Raid", {}, joueur("p2"));
      expect(mainDe(g) - m).toBe(2 - n - 1);
    }
  });
  it("Strongarm Tactics : 4 PV pour qui n'a pas défaussé de créature", () => {
    let [g] = mainExacte(partie(), "p2", [creature("Bête")]);
    const [a, b] = [pvDe(g, "p1"), pvDe(g, "p2")];
    [g] = mainExacte(g, "p1", [sort("Rituel"), sort("Rituel 2")]);
    g = lance(g, "Strongarm Tactics");
    expect([pvDe(g, "p1") - a, pvDe(g, "p2") - b]).toEqual([-4, 0]);
  });
});

describe("La carte défaussée, à la résolution ou pour un coût", () => {
  it("Hellhole Rats : blessures égales à la valeur de mana de la carte défaussée", () => {
    let [g] = mainExacte(partie(), "p2", [sort("Chère", { manaValue: 6 })]);
    const pv = pvDe(g, "p2");
    g = lance(g, "Hellhole Rats", { cible: () => joueur("p2") });
    expect(pvDe(g, "p2") - pv).toBe(-6);
  });
  it("Cragganwick Cremator : seulement si c'est une créature", () => {
    for (const cree of [true, false]) {
      let [g] = mainExacte(partie(), "p1", [cree ? creature("Grosse", { power: "5" }) : sort("Rituel"), sort("x")]);
      const pv = pvDe(g, "p2");
      let id: string;
      [g, id] = pose(g, gratuite("Cragganwick Cremator"), "p1", "hand");
      const autre = g.players.p1!.zones.hand.find((x) => x !== id)!;
      g = structuredClone(g);
      g.cardData[g.cards[autre]!.cardId] = { ...(cree ? creature("Grosse", { power: "5" }) : sort("Rituel")), id: g.cards[autre]!.cardId };
      g = resous(act(g, "p1", { type: "castSpell", cardId: id, targets: [] } as GameAction), { cible: () => joueur("p2") });
      expect(pvDe(g, "p2") - pv).toBe(cree ? -5 : 0);
    }
  });
  it("Moria Scavenger, Slumbering Tora : la carte défaussée pour payer le coût est reconnue", () => {
    for (const cree of [true, false]) {
      let g = partie();
      let s: string;
      [g, s] = pose(g, vraie("Moria Scavenger"));
      let ids: string[];
      [g, ids] = mainExacte(g, "p1", [cree ? creature("C") : sort("S")]);
      g = resous(act(g, "p1", { type: "activateAbility", cardId: s, index: 0, discard: [ids[0]!] } as GameAction));
      expect(jetonsDe(g, "p1", /Orc|Army|Armée/i)).toBe(cree ? 1 : 0);
    }
    let g = partie();
    let t: string;
    [g, t] = pose(g, { ...vraie("Slumbering Tora"), oracleText: vraie("Slumbering Tora").oracleText.replace("{2}, Discard", "Discard") });
    let ids: string[];
    [g, ids] = mainExacte(g, "p1", [sort("Arcane", { typeLine: "Instant — Arcane", manaValue: 4 }), sort("Autre")]);
    expect(applyAction(g, { actorId: "p1", action: { type: "activateAbility", cardId: t, index: 0, discard: [ids[1]!] } as GameAction }).ok).toBe(false);
    g = resous(act(g, "p1", { type: "activateAbility", cardId: t, index: 0, discard: [ids[0]!] } as GameAction));
    expect(stats(g, t)).toBe("4/4");
  });
});

describe("« the discarded card's mana value » : la carte défaussée, pas l'objet de l'événement (correctif)", () => {
  it("capacité activée (Mercurial Chemister, Volrath) et effet d'avant (Spellbound Dragon)", () => {
    let g = partie();
    let v: string, ids: string[];
    [g, v] = pose(g, creature("Volrath bis", { oracleText: "Discard a card: Volrath bis gets +X/+X until end of turn, where X is the discarded card's mana value." }));
    [g, ids] = mainExacte(g, "p1", [sort("Six", { manaValue: 6 })]);
    g = resous(act(g, "p1", { type: "activateAbility", cardId: v, index: 0, discard: [ids[0]!] } as GameAction));
    expect(stats(g, v)).toBe("8/8");
    g = partie();
    [g, v] = pose(g, creature("Dragon bis", { manaValue: 5, oracleText: "Whenever this creature attacks, draw a card, then discard a card. This creature gets +X/+0 until end of turn, where X is the discarded card's mana value." }));
    [g, ids] = mainExacte(g, "p1", [sort("Trois", { manaValue: 3 })]);
    g = resous(attaque(g, [v]), { cartes: (o) => o.filter((x) => x === ids[0]), choix: (_q, o) => o.find((x) => x.label.includes("Trois"))?.id });
    expect(stats(g, v)).toBe("5/2");
  });
});

describe("Défausse au hasard pour payer un coût", () => {
  it("la carte tirée est « the discarded card » (Pyromancy)", () => {
    let g = partie();
    let p: string;
    [g, p] = pose(g, fakeCard("Pyromancie bis", { typeLine: "Enchantment", oracleText: "{0}, Discard a card at random: This enchantment deals damage to any target equal to the mana value of the discarded card." }));
    [g] = mainExacte(g, "p1", [sort("Sept", { manaValue: 7 })]);
    const pv = pvDe(g, "p2");
    g = resous(act(g, "p1", { type: "activateAbility", cardId: p, index: 0, targets: joueur("p2") } as GameAction));
    expect(pvDe(g, "p2") - pv).toBe(-7);
  });
});

describe("Capacité réflexe après une défausse", () => {
  it("la valeur de mana de la carte défaussée est encore connue (The Ancient One)", () => {
    let g = partie();
    let a: string, ids: string[];
    [g, a] = pose(g, creature("Ancien bis", { oracleText: "{0}: Draw a card, then discard a card. When you discard a card this way, target player mills cards equal to its mana value." }));
    [g, ids] = mainExacte(g, "p1", [sort("Quatre", { manaValue: 4 })]);
    const n = g.players.p2!.zones.library.length;
    g = resous(act(g, "p1", { type: "activateAbility", cardId: a, index: 0 } as GameAction), { cible: () => joueur("p2"), cartes: (o) => o.filter((x) => x === ids[0]), choix: (_q, o) => o.find((x) => x.label.includes("Quatre"))?.id });
    expect(n - g.players.p2!.zones.library.length).toBe(4);
  });
});

describe("« you may pay {X}. If you do, that player reveals X cards »", () => {
  it("Hollow Specter : X payé, une des X cartes révélées est défaussée", () => {
    let g = partie();
    let s: string;
    [g, s] = pose(g, creature("Spectre bis", { oracleText: "Whenever this creature deals combat damage to a player, you may pay {X}. If you do, that player reveals X cards from their hand and you choose one of them. That player discards that card." }));
    [g] = pose(g, terrain("T1", "Basic Land — Swamp"));
    [g] = pose(g, terrain("T2", "Basic Land — Swamp"));
    [g] = mainExacte(g, "p2", [sort("a"), sort("b"), sort("c")]);
    g = attaque(g, [s]);
    g = act(g, "p1", { type: "nextStep", to: "combatDamage" });
    const cap = g.stack.map((id) => g.cards[id]!).find((c) => c.ability);
    expect(cap).toBeTruthy();
    for (let i = 0; i < 4 && !g.cards[cap!.instanceId]?.ability?.awaitingDecision && g.priority; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
    g = act(g, "p1", { type: "decideOptional", cardId: cap!.instanceId, accept: true, x: 2 } as GameAction);
    g = resous(g);
    expect(mainDe(g, "p2")).toBe(2);
    expect(g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.tapped).length).toBeGreaterThanOrEqual(2);
  });
});

describe("Plusieurs défausseurs comparés", () => {
  it("Scythe Specter : seul le joueur à la plus grande valeur de mana perd autant de PV", () => {
    let g = act(newTestGame(3, 7), "p1", { type: "nextStep", to: "main1" });
    let s: string;
    [g, s] = pose(g, vraie("Scythe Specter"));
    [g] = mainExacte(g, "p2", [sort("Deux", { manaValue: 2 })]);
    [g] = mainExacte(g, "p3", [sort("Cinq", { manaValue: 5 })]);
    const [b, c] = [pvDe(g, "p2"), pvDe(g, "p3")];
    g = resous(attaque(g, [s]));
    g = resous(act(g, "p1", { type: "nextStep", to: "combatDamage" }));
    expect([pvDe(g, "p2") - b, pvDe(g, "p3") - c]).toEqual([-4, -5]);
  });
  it("Creeping Dread : seulement l'adversaire dont la carte partage un type avec la tienne", () => {
    for (const [carte, perte] of [[sort("Rituel adverse"), 3], [creature("Bête adverse"), 0]] as [CardData, number][]) {
      let g = partie();
      [g] = pose(g, { ...vraie("Creeping Dread"), oracleText: vraie("Creeping Dread").oracleText.replace("your upkeep", "combat on your turn") });
      [g] = mainExacte(g, "p1", [sort("Mien")]);
      [g] = mainExacte(g, "p2", [carte]);
      const pv = pvDe(g, "p2");
      g = resous(act(g, "p1", { type: "nextStep", to: "beginCombat" }));
      expect(pv - pvDe(g, "p2")).toBe(perte);
    }
  });
});

describe("Coûts", () => {
  it("Discordant Dirge : les marqueurs de l'enchantement sacrifié comptent encore", () => {
    let g = partie();
    let d: string;
    [g, d] = pose(g, { ...vraie("Discordant Dirge"), oracleText: vraie("Discordant Dirge").oracleText.replace("{B}, Sacrifice", "Sacrifice") });
    g.cards[d]!.counters["verse"] = 2;
    [g] = mainExacte(g, "p2", [sort("a"), sort("b"), sort("c")]);
    g = resous(act(g, "p1", { type: "activateAbility", cardId: d, index: 0, targets: joueur("p2") } as GameAction), { choix: (_q, o) => o[0]!.id });
    expect(mainDe(g, "p2")).toBe(1);
  });
  it("Ruthless Disposal : défausser et sacrifier, les deux sont exigés", () => {
    let g = partie();
    let a: string, b: string, mien: string, id: string;
    [g, mien] = pose(g, creature("Sacrifiée"));
    [g, a] = pose(g, creature("A"), "p2");
    [g, b] = pose(g, creature("B"), "p2");
    [g, id] = pose(g, gratuite("Ruthless Disposal"), "p1", "hand");
    const jetee = g.players.p1!.zones.hand.find((x) => x !== id)!;
    const cast = (extraCosts: unknown) => ({ type: "castSpell", cardId: id, targets: [...visee(a), ...visee(b)], extraCosts }) as GameAction;
    expect(applyAction(g, { actorId: "p1", action: cast([{ cards: [jetee] }]) }).ok).toBe(false);
    g = resous(act(g, "p1", cast([{ cards: [jetee] }, { cards: [mien] }])));
    expect([a, b, mien, jetee].map((x) => g.cards[x]!.zone)).toEqual(["graveyard", "graveyard", "graveyard", "graveyard"]);
  });
});

describe("Quantités lues chez le joueur ciblé", () => {
  it("Cerebral Vortex et Inquisition", () => {
    let g = partie();
    let pv = pvDe(g, "p2");
    g = lance(g, "Cerebral Vortex", {}, joueur("p2"));
    expect(pvDe(g, "p2") - pv).toBe(-2);
    [g] = mainExacte(partie(), "p2", [sort("b1", { colors: ["W"] }), sort("b2", { colors: ["W"] }), sort("n", { colors: ["B"] })]);
    pv = pvDe(g, "p2");
    g = lance(g, "Inquisition", {}, joueur("p2"));
    expect(pvDe(g, "p2") - pv).toBe(-2);
  });
  it("Bala Ged Thief : autant de cartes révélées que d'Alliés (elle comprise)", () => {
    let [g] = mainExacte(partie(), "p2", [sort("a"), sort("b")]);
    g = lance(g, "Bala Ged Thief", { cible: () => joueur("p2") });
    expect(mainDe(g, "p2")).toBe(1);
  });
});

describe("Choix laissés au joueur", () => {
  it("Colossus of the Blood Age : zéro carte défaussée, une carte piochée", () => {
    let g = partie();
    let c: string;
    [g, c] = pose(g, vraie("Colossus of the Blood Age"));
    const m = mainDe(g);
    g = resous(act(g, "p1", { type: "moveCard", cardId: c, to: "graveyard", force: true }), { cartes: () => [] });
    expect(mainDe(g) - m).toBe(1);
  });
  it("Borborygmos and Fblthp : sans terrain défaussé, pas de capacité réflexe", () => {
    let g = partie();
    let c: string;
    [g, c] = pose(g, creature("Cible", { toughness: "9" }), "p2");
    g = lance(g, "Borborygmos and Fblthp", { cartes: () => [], cible: vers(c) });
    expect(g.cards[c]!.damage ?? 0).toBe(0);
  });
  it("Sindbad : le terrain pioché est gardé, une autre carte est défaussée", () => {
    for (const land of [true, false]) {
      let g = partie();
      let s: string;
      [g, s] = pose(g, vraie("Sindbad"));
      g = structuredClone(g);
      const haut = g.players.p1!.zones.library[0]!;
      g.cardData["haut"] = { ...(land ? terrain("Haut") : sort("Haut")), id: "haut" };
      g.cards[haut]!.cardId = "haut";
      g = resous(act(g, "p1", { type: "activateAbility", cardId: s, index: 0 } as GameAction));
      expect(g.cards[haut]!.zone).toBe(land ? "hand" : "graveyard");
    }
  });
  it("Monomania : le joueur garde une carte", () => {
    let [g] = mainExacte(partie(), "p2", [sort("a"), sort("b"), sort("c")]);
    g = lance(g, "Monomania", {}, joueur("p2"));
    expect(mainDe(g, "p2")).toBe(1);
  });
  it("Persecute : seulement les cartes de la couleur choisie", () => {
    let [g] = mainExacte(partie(), "p2", [sort("r", { colors: ["R"] }), sort("r2", { colors: ["R"] }), sort("v", { colors: ["G"] })]);
    g = lance(g, "Persecute", { choix: (_q, o) => o.find((x) => x.id === "R" || /rouge/i.test(x.label))?.id }, joueur("p2"));
    expect(noms(g, "p2", "hand")).toEqual(["v"]);
  });
  it("Nightsnare : refuser le choix fait défausser deux cartes", () => {
    for (const prend of [true, false]) {
      let [g] = mainExacte(partie(), "p2", [sort("a"), sort("b"), sort("c")]);
g = lance(g, "Nightsnare", { choix: (_q, o) => (prend ? o[0]!.id : "fin") }, joueur("p2"));
      expect(mainDe(g, "p2")).toBe(prend ? 2 : 1);
    }
  });
});
