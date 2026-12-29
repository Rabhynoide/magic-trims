// « Deals combat damage », lot 1 : comportement en jeu des cas délicats (textes Oracle exacts : test/lots/blessures-de-combat-1.json).
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats } from "../src/combat.js";
import type { Target } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import lot from "./lots/blessures-de-combat-1.json" with { type: "json" };

const vraie = (nom: string): CardData => {
  const c = (lot as unknown as { cartes: { carte: CardData }[] }).cartes.find((x) => x.carte.name.split(" // ")[0] === nom);
  if (!c) throw new Error(`Carte absente : ${nom}`);
  return c.carte;
};
const essaie = (g: GameState, joueur: string, action: GameAction) => applyAction(g, { actorId: joueur, action });
const act = (g: GameState, joueur: string, action: GameAction): GameState => {
  const r = essaie(g, joueur, action);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const creature = (nom: string, colors: string[] = [], plus: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: "", colors, ...plus });
const terrain = (nom: string, typeLine = "Land", oracleText = "") => fakeCard(nom, { typeLine, oracleText, manaCost: "", manaValue: 0, colors: [] });
const foret = () => terrain("Forest", "Basic Land — Forest");

/** Une carte (la première de la main) prend les données voulues, puis va dans la zone voulue, sans mal d'invocation. */
function pose(g: GameState, carte: CardData, joueur = "p1", ou: "battlefield" | "hand" = "battlefield"): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[joueur]!.zones.hand.find((x) => !g.cards[x]!.cardId.startsWith("posee-"))!;
  const cle = `posee-${id}`;
  g.cardData[cle] = { ...carte, id: cle };
  g.cards[id]!.cardId = cle;
  if (ou !== "hand") g = act(g, joueur, { type: "moveCard", cardId: id, to: ou, force: true });
  g.stack = [];
  delete g.triggerOrder;
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
type Reponses = { choix?: (question: string, options: { id: string; label: string }[], joueur: string) => string | undefined; vues?: string[]; cible?: Target[]; cartes?: (options: string[]) => string[]; paye?: string };
/** Résout la pile, en répondant à chaque question. */
function resous(g: GameState, r: Reponses = {}): GameState {
  for (let i = 0; i < 200; i++) {
    g = keepTriggerOrder(g);
    if (g.replacementChoice) {
      const q = g.replacementChoice;
      r.vues?.push(`${q.playerId} ${q.options.map((o) => o.label).join("|")}`);
      g = act(g, q.playerId, { type: "chooseReplacement", optionId: r.choix?.(q.what, q.options, q.playerId) ?? q.recommended });
      continue;
    }
    const pile = g.stack.map((id) => g.cards[id]!);
    const choix = Object.values(g.cards).find((c) => c.cardChoice);
    if (choix) {
      const k = choix.cardChoice!;
      const par = k.playerId ?? choix.controllerId;
      r.vues?.push(`${par} ${k.options.map((id) => g.cardData[g.cards[id]!.cardId]!.name).join("|")}`);
      g = act(g, par, { type: "chooseCards", cardId: choix.instanceId, cardIds: r.cartes?.(k.options) ?? k.options.slice(0, k.min) });
      continue;
    }
    const cibles = pile.find((c) => c.ability?.needsTargets);
    if (cibles) {
      g = act(g, cibles.controllerId, { type: "chooseTargets", cardId: cibles.instanceId, targets: r.cible ?? [] });
      continue;
    }
    const attente = pile.find((c) => c.ability?.awaitingDecision);
    if (attente) {
      g = act(g, attente.controllerId, { type: "decideOptional", cardId: attente.instanceId, accept: true, ...(r.paye ? { choice: r.paye } : {}) });
      continue;
    }
    if (g.pendingCast) {
      g = act(g, g.pendingCast.playerId, { type: "castSpell", cardId: g.pendingCast.cardId, targets: [] } as GameAction);
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  throw new Error("la pile ne se vide pas");
}
const partie = (n = 2): GameState => {
  const g = structuredClone(act(newTestGame(n, 7), "p1", { type: "nextStep", to: "main1" }));
  for (const p of Object.values(g.players)) p.manaPool = { ...p.manaPool, W: 9, U: 9, B: 9, R: 9, G: 9, C: 9 };
  return g;
};
const surCarte = (...ids: string[]): Target[] => ids.map((id) => ({ kind: "card", id }));
/** Lance une carte de la main de p1 sans payer (réserve pleine) et résout. */
function lance(g: GameState, nom: string, targets: Target[], r: Reponses = {}, plus: object = {}): GameState {
  let id;
  [g, id] = pose(g, vraie(nom), "p1", "hand");
  return resous(act(g, "p1", { type: "castSpell", cardId: id, targets, ...plus } as GameAction), r);
}
/** Déclare ces attaquants (créature, joueur, planeswalker éventuel) puis résout les déclencheurs. */
function declare(g: GameState, attaques: [string, string, string?][], joueur = "p1", r: Reponses = {}): GameState {
  g = act(g, joueur, { type: "nextStep", to: "declareAttackers" });
  return resous(act(g, joueur, { type: "declareAttackers", attackers: attaques.map(([cardId, defender, permanent]) => ({ cardId, defender, ...(permanent ? { permanent } : {}) })) }), r);
}
const stats = (g: GameState, id: string) => {
  const s = creatureStats(g, g.cards[id]!);
  return `${s.power}/${s.toughness}`;
};
const main = (g: GameState, j: string) => g.players[j]!.zones.hand.length;
const jetons = (g: GameState, j: string, nom: RegExp) => g.players[j]!.zones.battlefield.filter((id) => nom.test(g.cardData[g.cards[id]!.cardId]!.name));

/** p1 attaque avec ces créatures ; les blocages éventuels, puis les blessures et ce qu'elles déclenchent. */
function frappe(g: GameState, attaques: [string, string][], r: Reponses = {}, blocs: [string, string][] = [], joueur = "p1"): GameState {
  g = declare(g, attaques, joueur, r);
  if (blocs.length > 0) {
    g = act(g, joueur, { type: "nextStep", to: "declareBlockers" });
    g = resous(act(g, g.cards[blocs[0]![0]]!.controllerId, { type: "declareBlockers", blocks: blocs.map(([cardId, attackerId]) => ({ cardId, attackerId })) }), r);
  }
  g = act(g, joueur, { type: "nextStep", to: "combatDamage" });
  // Une créature qui peut faire comme si elle n'était pas bloquée : toutes ses blessures au joueur.
  for (const id of [...(g.combat?.damagePending ?? [])]) {
    const bloqueurs = Object.fromEntries(blocs.filter(([, a]) => a === id).map(([b]) => [b, 0]));
    g = act(g, joueur, { type: "assignCombatDamage", attackerId: id, blockers: bloqueurs, defender: creatureStats(g, g.cards[id]!).power });
  }
  return resous(g, r);
}
const vie = (g: GameState, j: string) => g.players[j]!.life;
const nom = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;
const oui = (_q: string, o: { id: string; label: string }[]) => o.find((x) => x.id === "yes")?.id;
/** Place cette carte au-dessus de la bibliothèque (les données de la première carte sont remplacées). */
function dessus(g: GameState, joueur: string, cartes: CardData[]): [GameState, string[]] {
  g = structuredClone(g);
  const ids = g.players[joueur]!.zones.library.slice(0, cartes.length);
  ids.forEach((id, i) => {
    g.cardData[`dessus-${id}`] = { ...cartes[i]!, id: `dessus-${id}` };
    g.cards[id]!.cardId = `dessus-${id}`;
  });
  return [g, ids];
}

describe("la créature qui blesse inflige elle-même les autres blessures", () => {
  it("Super State : autant à chaque autre adversaire, pas à celui qui vient d'être blessé", () => {
    let g = partie(4), ours, aura;
    [g, ours] = pose(g, creature("Ourson"));
    [g, aura] = pose(g, vraie("Super State"));
    g = act(g, "p1", { type: "attach", cardId: aura, targetId: ours } as GameAction);
    g = frappe(g, [[ours, "p2"]]);
    expect([vie(g, "p2"), vie(g, "p3"), vie(g, "p4")]).toEqual([31, 31, 31]);
  });
  it("Kediss : seulement un commandant", () => {
    let g = partie(3), ours;
    [g] = pose(g, vraie("Kediss, Emberclaw Familiar"));
    [g, ours] = pose(g, creature("Ourson"));
    g = frappe(g, [[ours, "p2"]]);
    expect([vie(g, "p2"), vie(g, "p3")]).toEqual([38, 40]);
  });
});

describe("quantités et conditions", () => {
  it("Souls of the Faultless : le joueur attaquant perd ce que tu gagnes", () => {
    let g = partie(), mur, ours;
    [g, mur] = pose(g, vraie("Souls of the Faultless"), "p2");
    [g, ours] = pose(g, creature("Ourson", [], { power: "3" }));
    g = frappe(g, [[ours, "p2"]], {}, [[mur, ours]]);
    expect([vie(g, "p1"), vie(g, "p2")]).toEqual([37, 43]);
  });
  it("Magmatic Galleon : seulement les blessures au-delà des mortelles, hors combat", () => {
    let g = partie(), petit, gros, id;
    [g, petit] = pose(g, creature("Petit"), "p2");
    [g, gros] = pose(g, creature("Gros", [], { toughness: "5" }), "p2");
    [g, id] = pose(g, vraie("Magmatic Galleon"), "p1", "hand");
    let sur = resous(act(g, "p1", { type: "castSpell", cardId: id, targets: [] } as GameAction), { cible: surCarte(petit) });
    expect(jetons(sur, "p1", /Treasure/)).toHaveLength(1);
    sur = resous(act(g, "p1", { type: "castSpell", cardId: id, targets: [] } as GameAction), { cible: surCarte(gros) });
    expect(sur.cards[gros]!.zone).toBe("graveyard");
    expect(jetons(sur, "p1", /Treasure/)).toHaveLength(0);
  });
  it("Whispering Specter : une carte par marqueur poison du joueur blessé", () => {
    let g = partie(), spectre;
    [g, spectre] = pose(g, vraie("Whispering Specter"));
    g.players["p2"]!.poison = 2;
    const avant = main(g, "p2");
    g = frappe(g, [[spectre, "p2"]]);
    expect(g.players["p2"]!.poison).toBe(3);
    expect(main(g, "p2")).toBe(avant - 3);
    expect(g.cards[spectre]!.zone).toBe("graveyard");
  });
  it("Raphael : une fois par tour, malgré la phase de combat supplémentaire", () => {
    let g = partie(), raph;
    [g, raph] = pose(g, vraie("Raphael, Tag Team Tough"));
    g = frappe(g, [[raph, "p2"]]);
    expect(g.cards[raph]!.tapped).toBe(false);
    for (let i = 0; i < 5 && g.turn.step !== "beginCombat"; i++) g = resous(act(g, "p1", { type: "nextStep" } as GameAction));
    g = frappe(g, [[raph, "p2"]]);
    expect(vie(g, "p2")).toBe(30);
    expect(g.cards[raph]!.tapped).toBe(true);
  });
  it("Broodcaller Scourge : la valeur de mana ne dépasse pas les blessures", () => {
    let g = partie(), dragon, cher, bon;
    [g, dragon] = pose(g, vraie("Broodcaller Scourge"));
    [g, cher] = pose(g, creature("Trop cher", [], { manaValue: 6, manaCost: "{6}" }), "p1", "hand");
    [g, bon] = pose(g, creature("Juste", [], { manaValue: 5, manaCost: "{5}" }), "p1", "hand");
    g = frappe(g, [[dragon, "p2"]], { cartes: (o) => [o.includes(cher) ? cher : bon] });
    expect([g.cards[cher]!.zone, g.cards[bon]!.zone]).toEqual(["hand", "battlefield"]);
  });
});

describe("bibliothèque, main et cimetière du joueur blessé", () => {
  it("Scalpelexis : recommence tant que deux cartes ont le même nom", () => {
    let g = partie(), scalp, ids;
    [g, scalp] = pose(g, vraie("Scalpelexis"));
    const carte = (n: string) => creature(n);
    [g, ids] = dessus(g, "p2", ["A", "B", "A", "C", "D", "E", "F", "G", "H"].map(carte));
    g = frappe(g, [[scalp, "p2"]]);
    expect(ids.map((id) => g.cards[id]!.zone)).toEqual([...Array(8).fill("exile"), "library"]);
  });
  it("Mindleech Mass : lance gratuitement un sort de la main du joueur blessé, sous ton contrôle", () => {
    let g = partie(), masse, proie;
    [g, masse] = pose(g, vraie("Mindleech Mass"));
    [g, proie] = pose(g, creature("Proie"), "p2", "hand");
    g = frappe(g, [[masse, "p2"]], { cartes: (o) => (o.includes(proie) ? [proie] : []) });
    expect(g.cards[proie]!.zone).toBe("battlefield");
    expect(g.cards[proie]!.controllerId).toBe("p1");
  });
  it("The Weaver King : une créature meulée ce tour par adversaire", () => {
    let g = partie(3), roi, ancien, ids;
    [g, roi] = pose(g, vraie("The Weaver King"));
    [g, ancien] = pose(g, creature("Morte avant"), "p2");
    g = act(g, "p2", { type: "moveCard", cardId: ancien, to: "graveyard" } as GameAction);
    [g, ids] = dessus(g, "p2", [creature("Meulée"), foret(), foret()]);
    g = frappe(g, [[roi, "p2"]], { cartes: (o) => [o[0]!] });
    expect(g.cards[ids[0]!]!.controllerId).toBe("p1");
    expect(g.cards[ids[0]!]!.zone).toBe("battlefield");
    expect(g.cards[ancien]!.zone).toBe("graveyard");
  });
  it("Sphinx of Clear Skies : autant de cartes que de types de terrain de base", () => {
    let g = partie(), sphinx, ids;
    [g, sphinx] = pose(g, vraie("Sphinx of Clear Skies"));
    [g] = pose(g, foret());
    [g] = pose(g, terrain("Island", "Basic Land — Island"));
    [g, ids] = dessus(g, "p1", [creature("A"), creature("B"), creature("C")]);
    g = frappe(g, [[sphinx, "p2"]]);
    expect(ids.slice(0, 2).every((id) => ["hand", "graveyard"].includes(g.cards[id]!.zone))).toBe(true);
    expect(g.cards[ids[2]!]!.zone).toBe("library");
  });
});

describe("changements de zone et de contrôle", () => {
  it("Etrata : trois cartes au marqueur « hit » exilées, et le joueur perd", () => {
    let g = partie(3), etrata;
    [g, etrata] = pose(g, vraie("Etrata, the Silencer"));
    const proies: string[] = [];
    for (let i = 0; i < 3; i++) {
      let id;
      [g, id] = pose(g, creature(`Proie ${i}`), "p2");
      proies.push(id);
    }
    for (const id of proies.slice(0, 2)) {
      g = act(g, "p2", { type: "moveCard", cardId: id, to: "exile" } as GameAction);
      g = structuredClone(g);
      g.cards[id]!.counters["hit"] = 1;
    }
    g = frappe(g, [[etrata, "p2"]], { cible: surCarte(proies[2]!) });
    expect(g.players["p2"]!.hasConceded).toBe(true);
    expect(g.players["p1"]!.zones.library.some((id) => nom(g, id) === "Etrata, the Silencer")).toBe(true);
  });
  it("Soul Seizer : transformée, elle enchante la créature et en prend le contrôle", () => {
    let g = partie(), ame, proie;
    [g, ame] = pose(g, vraie("Soul Seizer"));
    [g, proie] = pose(g, creature("Proie"), "p2");
    g = frappe(g, [[ame, "p2"]], { cible: surCarte(proie) });
    expect(g.cards[ame]!.attachedTo).toBe(proie);
    expect(g.cards[proie]!.controllerId).toBe("p1");
  });
  it("Jeskai Infiltrator : elle et la carte du dessus, manifestées", () => {
    let g = partie(), moine, ids;
    [g, moine] = pose(g, vraie("Jeskai Infiltrator"));
    [g, ids] = dessus(g, "p1", [creature("Dessus")]);
    g = frappe(g, [[moine, "p2"]]);
    for (const id of [moine, ids[0]!]) {
      expect(g.cards[id]!.zone).toBe("battlefield");
      expect(g.cards[id]!.faceDown).toBe(true);
      expect(stats(g, id)).toBe("2/2");
    }
  });
  it("Breath of Fury : sacrifie la créature, change d'hôte et donne un autre combat", () => {
    let g = partie(), a, b, aura;
    [g, a] = pose(g, creature("A"));
    [g, b] = pose(g, creature("B"));
    [g, aura] = pose(g, vraie("Breath of Fury"));
    g = act(g, "p1", { type: "attach", cardId: aura, targetId: a } as GameAction);
    g = frappe(g, [[a, "p2"], [b, "p2"]]);
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[aura]!.attachedTo).toBe(b);
    expect(g.cards[b]!.tapped).toBe(false);
  });
  it("Blim : chacun paie pour ce qu'il contrôle sans le posséder", () => {
    let g = partie(), blim, don;
    [g, blim] = pose(g, vraie("Blim, Comedic Genius"));
    [g, don] = pose(g, creature("Cadeau"));
    const avant = main(g, "p2");
    g = frappe(g, [[blim, "p2"]], { cible: surCarte(don) });
    expect(g.cards[don]!.controllerId).toBe("p2");
    expect([vie(g, "p1"), vie(g, "p2")]).toEqual([40, 35]);
    expect(main(g, "p2")).toBe(avant - 1);
  });
  it("Witch-king of Angmar : seulement une créature qui t'a blessé ce tour", () => {
    let g = partie(), a, b, c, roi;
    [g, roi] = pose(g, vraie("Witch-king of Angmar"), "p2");
    g.cards[roi]!.tapped = true;
    [g, a] = pose(g, creature("Restée"));
    [g, b] = pose(g, creature("Frappeuse"));
    [g, c] = pose(g, creature("Autre restée"));
    g = frappe(g, [[b, "p2"]]);
    expect([a, b, c].map((id) => g.cards[id]!.zone)).toEqual(["battlefield", "graveyard", "battlefield"]);
  });
  it("S.S. Botany Bay : les créatures que tu possèdes, exilées avec elle", () => {
    let g = partie(), nef, ours, sort, leur;
    [g, nef] = pose(g, vraie("S.S. Botany Bay"));
    [g, ours] = pose(g, creature("Ourson"));
    [g, sort] = pose(g, fakeCard("Sort", { typeLine: "Sorcery", oracleText: "" }), "p1", "hand");
    [g, leur] = pose(g, creature("À eux"), "p2");
    for (const [id, j] of [[ours, "p1"], [sort, "p1"], [leur, "p2"]] as const) g = act(g, j, { type: "moveCard", cardId: id, to: "exile" } as GameAction);
    g = structuredClone(g);
    for (const id of [ours, sort, leur]) g.cards[id]!.exiledWith = nef;
    g.cards[nef]!.counters["charge"] = 8;
    g = frappe(g, [[nef, "p2"]]);
    expect([ours, sort, leur].map((id) => g.cards[id]!.zone)).toEqual(["battlefield", "exile", "exile"]);
  });
});

describe("sorts à venir", () => {
  const eclair = () => fakeCard("Éclair", { typeLine: "Instant", oracleText: "Lightning deals 3 damage to any target.", manaCost: "{R}", manaValue: 1 });
  it("Storm : le prochain éphémère ou rituel seulement a le déluge", () => {
    let g = partie(), storm, ours, a, b;
    [g, storm] = pose(g, vraie("Storm, Force of Nature"));
    [g, ours] = pose(g, creature("Ourson", [], { manaCost: "{1}", manaValue: 1 }), "p1", "hand");
    [g, a] = pose(g, fakeCard("Bouclier", { typeLine: "Instant", oracleText: "You gain 3 life.", manaCost: "{W}", manaValue: 1 }), "p1", "hand");
    [g, b] = pose(g, fakeCard("Bouclier", { typeLine: "Instant", oracleText: "You gain 3 life.", manaCost: "{W}", manaValue: 1 }), "p1", "hand");
    g = frappe(g, [[storm, "p2"]]);
    g = resous(act(g, "p1", { type: "nextStep", to: "main2" }));
    const lancer = (id: string) => {
      g = structuredClone(g);
      g.players["p1"]!.manaPool = { ...g.players["p1"]!.manaPool, W: 9, C: 9 };
      g = resous(act(g, "p1", { type: "castSpell", cardId: id, targets: [] } as GameAction));
    };
    lancer(ours);
    lancer(a);
    expect(vie(g, "p1")).toBe(46);
    lancer(b);
    expect(vie(g, "p1")).toBe(49);
  });
  it("Yidris : la cascade seulement pour un sort lancé de la main", () => {
    let g = partie(), yidris, gros, ids;
    [g, yidris] = pose(g, vraie("Yidris, Maelstrom Wielder"));
    [g, gros] = pose(g, creature("Gros", [], { manaCost: "{3}", manaValue: 3 }), "p1", "hand");
    [g, ids] = dessus(g, "p1", [foret(), creature("Petit", [], { manaCost: "{1}", manaValue: 1 })]);
    g = frappe(g, [[yidris, "p2"]]);
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    g = structuredClone(g);
    g.players["p1"]!.manaPool = { ...g.players["p1"]!.manaPool, C: 9 };
    const vues: string[] = [];
    g = resous(act(g, "p1", { type: "castSpell", cardId: gros, targets: [] } as GameAction), { vues });
    expect(g.cards[ids[1]!]!.zone).toBe("battlefield");
  });
  it("Archmage's Newt : flashback {0} si elle est sellée, le coût de mana sinon", () => {
    for (const sellee of [false, true]) {
      let g = partie(), newt, sort;
      [g, newt] = pose(g, vraie("Archmage's Newt"));
      [g, sort] = pose(g, eclair());
      g = act(g, "p1", { type: "moveCard", cardId: sort, to: "graveyard" } as GameAction);
      g = structuredClone(g);
      if (sellee) g.cards[newt]!.saddled = true;
      g = frappe(g, [[newt, "p2"]], { cible: surCarte(sort) });
      expect(g.cards[sort]!.flashbackGrant?.cout).toBe(sellee ? "{0}" : undefined);
      expect(g.cards[sort]!.flashbackGrant?.turn).toBe(g.turn.number);
    }
  });
});

describe("restrictions et permissions", () => {
  it("Willie Lumpkin : piocher interdit d'attaquer à son prochain tour seulement", () => {
    let g = partie(), willie, ours;
    [g, willie] = pose(g, vraie("Willie Lumpkin, Postman"));
    [g, ours] = pose(g, creature("Ourson"), "p2");
    const avant = main(g, "p2");
    g = frappe(g, [[willie, "p2"]], { choix: oui });
    expect(main(g, "p2")).toBe(avant + 1);
    const tente = (x: GameState) => {
      x = act(x, "p2", { type: "nextStep", to: "declareAttackers" });
      return essaie(x, "p2", { type: "declareAttackers", attackers: [{ cardId: ours, defender: "p1" }] }).ok;
    };
    g = endTurn(g, "p1");
    expect(tente(g)).toBe(false);
    g = endTurn(endTurn(g, "p2"), "p1");
    expect(tente(g)).toBe(true);
  });
  it("Siege Behemoth : une créature bloquée peut blesser le joueur comme sans blocage", () => {
    let g = partie(), bete, ours, mur;
    [g, bete] = pose(g, vraie("Siege Behemoth"));
    [g, ours] = pose(g, creature("Ourson"));
    [g, mur] = pose(g, creature("Mur", [], { toughness: "9" }), "p2");
    g = frappe(g, [[bete, "p2"], [ours, "p2"]], {}, [[mur, ours]]);
    expect(g.cards[mur]!.zone).toBe("battlefield");
    expect(vie(g, "p2")).toBe(31);
  });
  it("Nettling Nuisance : le jeton reste provoqué", () => {
    let g = partie(3), fee;
    [g, fee] = pose(g, { ...vraie("Nettling Nuisance") });
    g = frappe(g, [[fee, "p2"]]);
    const [pirate] = jetons(g, "p2", /Pirate/);
    expect(pirate).toBeDefined();
    expect(g.cards[pirate!]!.goadedForever).toEqual(["p1"]);
    expect(nom(g, pirate!)).toBe("Pirate");
  });
});

const marqueurs = (g: GameState, id: string, sorte: string) => g.cards[id]!.counters[sorte] ?? 0;
const auCimetiere = (g: GameState, joueur: string, carte: CardData): [GameState, string] => {
  let id;
  [g, id] = pose(g, carte, joueur, "hand");
  return [act(g, joueur, { type: "moveCard", cardId: id, to: "graveyard" } as GameAction), id];
};

describe("marqueurs et seuils", () => {
  it("Ayara's Oathsworn : le quatrième marqueur fait chercher une carte", () => {
    for (const [n, cherche] of [[2, 0], [3, 1], [4, 0]] as const) {
      let g = partie(), elle;
      [g, elle] = pose(g, vraie("Ayara's Oathsworn"));
      g.cards[elle]!.counters["+1/+1"] = n;
      const avant = main(g, "p1");
      g = frappe(g, [[elle, "p2"]], { cartes: (o) => [o[0]!] });
      expect(marqueurs(g, elle, "+1/+1")).toBe(n === 4 ? 4 : n + 1);
      expect(main(g, "p1")).toBe(avant + cherche);
    }
  });
  it("Strixhaven Stadium : au dixième marqueur, le joueur blessé perd", () => {
    let g = partie(3), stade, ours;
    [g, stade] = pose(g, vraie("Strixhaven Stadium"));
    [g, ours] = pose(g, creature("Ourson"));
    g.cards[stade]!.counters["point"] = 9;
    g = frappe(g, [[ours, "p2"]]);
    expect(g.players["p2"]!.hasConceded).toBe(true);
    expect(marqueurs(g, stade, "point")).toBe(0);
  });
  it("Skyship Plunderer : une sorte de plus de chaque, sur un permanent ou un joueur", () => {
    let g = partie(), pillard, ours;
    [g, pillard] = pose(g, vraie("Skyship Plunderer"));
    [g, ours] = pose(g, creature("Ourson"));
    g.cards[ours]!.counters = { "+1/+1": 2, charge: 1 };
    g = frappe(g, [[pillard, "p2"]], { cible: surCarte(ours) });
    expect([marqueurs(g, ours, "+1/+1"), marqueurs(g, ours, "charge")]).toEqual([3, 2]);
  });
  it("Vulture : chaque créature volante qui a blessé, et une seule carte", () => {
    let g = partie(), vautour, ours;
    [g, vautour] = pose(g, vraie("Vulture, Feathered Fiend"));
    [g, ours] = pose(g, creature("Ourson"));
    const avant = main(g, "p1");
    g = frappe(g, [[vautour, "p2"], [ours, "p2"]]);
    expect([marqueurs(g, vautour, "+1/+1"), marqueurs(g, ours, "+1/+1")]).toEqual([1, 0]);
    expect(main(g, "p1")).toBe(avant + 1);
  });
  it("Nashi : un marqueur si aucune carte n'est reprise", () => {
    for (const legende of [true, false]) {
      let g = partie(), nashi, ids;
      [g, nashi] = pose(g, vraie("Nashi, Searcher in the Dark"));
      [g, ids] = dessus(g, "p1", [creature("Légende", [], { typeLine: "Legendary Creature — Bear" }), foret()]);
      g = frappe(g, [[nashi, "p2"]], { choix: (_q, o) => (legende ? undefined : o.find((x) => !ids.includes(x.id))?.id) });
      expect(g.cards[ids[0]!]!.zone).toBe(legende ? "hand" : "graveyard");
      expect(marqueurs(g, nashi, "+1/+1")).toBe(legende ? 0 : 1);
    }
  });
});

describe("choix du joueur blessé et de l'attaquant", () => {
  it("Kaito : une seule des créatures qui ont blessé revient, et Kaito s'active deux fois", () => {
    let g = partie(), kaito, a, b;
    [g, kaito] = pose(g, vraie("Kaito, Dancing Shadow"));
    [g, a] = pose(g, creature("A"));
    [g, b] = pose(g, creature("B"));
    g = frappe(g, [[a, "p2"]], { choix: (_q, o) => o.find((x) => x.id === a)?.id ?? oui(_q, o), cartes: (o) => [o.includes(a) ? a : o[0]!] });
    expect([g.cards[a]!.zone, g.cards[b]!.zone]).toEqual(["hand", "battlefield"]);
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    for (let i = 0; i < 2; i++) g = resous(act(g, "p1", { type: "activateAbility", cardId: kaito, index: 1, targets: [] } as GameAction));
    expect(essaie(g, "p1", { type: "activateAbility", cardId: kaito, index: 1, targets: [] } as GameAction).ok).toBe(false);
  });
  it("Isperia : la recherche seulement si la carte nommée est révélée", () => {
    for (const juste of [true, false]) {
      let g = partie(), sphinx, ids;
      [g, sphinx] = pose(g, vraie("Isperia the Inscrutable"));
      [g] = pose(g, creature("Nommée"), "p2", "hand");
      [g, ids] = dessus(g, "p1", [creature("Oiseau", [], { oracleText: "Flying", keywords: ["Flying"] })]);
      g = frappe(g, [[sphinx, "p2"]], { choix: (_q, o) => (o.some((x) => x.id === "Nommée") ? (juste ? "Nommée" : o.find((x) => !g.players["p2"]!.zones.hand.some((id) => nom(g, id) === x.id))!.id) : undefined), cartes: (o) => [o[0]!] });
      expect(g.players["p1"]!.zones.hand.some((id) => nom(g, id) === "Oiseau")).toBe(juste);
      expect(ids).toHaveLength(1);
    }
  });
  it("Master of Predicaments : gratuit si l'adversaire se trompe", () => {
    for (const pari of ["plus", "moins"]) {
      let g = partie(), maitre, petit;
      [g, maitre] = pose(g, vraie("Master of Predicaments"));
      [g, petit] = pose(g, creature("Petit", [], { manaValue: 2, manaCost: "{2}" }), "p1", "hand");
      g = frappe(g, [[maitre, "p2"]], { cartes: (o) => [o.includes(petit) ? petit : o[0]!], choix: (_q, o, j) => (j === "p2" ? (o.find((x) => x.id === pari) ?? o.find((x) => x.id !== "plus"))?.id : o.find((x) => x.id === petit)?.id) });
      expect(g.cards[petit]!.zone).toBe(pari === "plus" ? "battlefield" : "hand");
    }
  });
  it("Neyam Shai Murad : un échange de cartes de permanent entre les deux cimetières", () => {
    let g = partie(), neyam, leur, mienne;
    [g, neyam] = pose(g, vraie("Neyam Shai Murad"));
    [g, leur] = auCimetiere(g, "p2", creature("La leur"));
    [g, mienne] = auCimetiere(g, "p1", creature("La mienne"));
    g = frappe(g, [[neyam, "p2"]], { cible: surCarte(leur) });
    expect(g.cards[leur]!.zone).toBe("hand");
    expect([g.cards[mienne]!.zone, g.cards[mienne]!.controllerId]).toEqual(["battlefield", "p1"]);
  });
  it("Kheru Mind-Eater : la carte exilée face cachée se joue ensuite", () => {
    let g = partie(), kheru, id;
    [g, kheru] = pose(g, vraie("Kheru Mind-Eater"));
    [g, id] = pose(g, creature("Volée", [], { manaCost: "{1}", manaValue: 1 }), "p2", "hand");
    g = frappe(g, [[kheru, "p2"]], { cartes: () => [id], choix: (_q, o) => o.find((x) => x.id === id)?.id });
    expect([g.cards[id]!.zone, g.cards[id]!.faceDown]).toEqual(["exile", true]);
    g = act(g, "p1", { type: "nextStep", to: "main2" });
    g.players["p1"]!.manaPool = { ...g.players["p1"]!.manaPool, C: 9 };
    g = resous(act(g, "p1", { type: "castSpell", cardId: id, targets: [] } as GameAction));
    expect([g.cards[id]!.zone, g.cards[id]!.controllerId]).toEqual(["battlefield", "p1"]);
  });
  it("Staff Room : retourner la créature face cachée ou lui mettre un marqueur", () => {
    let g = partie(), salle, ours;
    [g, salle] = pose(g, vraie("Experimental Lab"));
    g = resous(act(g, "p1", { type: "unlockDoor", cardId: salle, door: 1 }));
    [g, ours] = pose(g, creature("Ourson"));
    g = frappe(g, [[ours, "p2"]]);
    expect(marqueurs(g, ours, "+1/+1")).toBe(1);
  });
  it("Memory Vampire : plusieurs joueurs ciblés, et la carte vient du cimetière du joueur blessé", () => {
    let g = partie(3), vampire;
    [g, vampire] = pose(g, vraie("Memory Vampire"));
    const avant = ["p2", "p3"].map((j) => g.players[j]!.zones.library.length);
    g = frappe(g, [[vampire, "p2"]], { cible: [{ kind: "player", id: "p2" }, { kind: "player", id: "p3" }], choix: (_q, o) => o.find((x) => x.id === "no")?.id });
    expect(["p2", "p3"].map((j) => g.players[j]!.zones.library.length)).toEqual(avant.map((n) => n - 4));
  });
});

describe("grands effets", () => {
  it("Hellcarver Demon : sacrifie tout le reste et défausse la main", () => {
    let g = partie(), demon, ours;
    [g, demon] = pose(g, vraie("Hellcarver Demon"));
    [g, ours] = pose(g, creature("Ourson"));
    [g] = dessus(g, "p1", Array.from({ length: 6 }, foret));
    g = frappe(g, [[demon, "p2"]]);
    expect(g.cards[ours]!.zone).toBe("graveyard");
    expect(g.players["p1"]!.zones.battlefield).toEqual([demon]);
    expect(main(g, "p1")).toBe(0);
    expect(g.players["p1"]!.zones.exile).toHaveLength(6);
  });
  it("Saskia : la créature inflige autant au joueur choisi", () => {
    let g = partie(3), saskia, ours;
    [g, ours] = pose(g, creature("Ourson"));
    [g, saskia] = pose(g, vraie("Saskia the Unyielding"));
    g = resous(g, { choix: (_q, o) => o.find((x) => x.label === "Chloé")?.id });
    expect(g.cards[saskia]!.chosenPlayers).toEqual(["p3"]);
    g = frappe(g, [[ours, "p2"]]);
    expect([vie(g, "p2"), vie(g, "p3")]).toEqual([38, 38]);
  });
  it("Vraska the Unseen : détruit la créature qui l'a blessée au combat", () => {
    let g = partie(), vraska, ours;
    [g, vraska] = pose(g, vraie("Vraska the Unseen"));
    [g, ours] = pose(g, creature("Ourson"), "p2");
    g.cards[vraska]!.counters["loyalty"] = 5;
    g = resous(act(g, "p1", { type: "activateAbility", cardId: vraska, index: 0, targets: [] } as GameAction));
    g = endTurn(g, "p1");
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    g = resous(act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: ours, defender: "p1", permanent: vraska }] }));
    g = resous(act(g, "p2", { type: "nextStep", to: "combatDamage" }));
    expect(marqueurs(g, vraska, "loyalty")).toBe(4);
    expect(g.cards[ours]!.zone).toBe("graveyard");
  });
  it("Gurzigost : garder la créature met deux cartes du cimetière sous la bibliothèque, pas en exil", () => {
    let g = partie(), gurzi;
    [g, gurzi] = pose(g, vraie("Gurzigost"));
    [g] = auCimetiere(g, "p1", creature("A"));
    [g] = auCimetiere(g, "p1", creature("B"));
    g = resous(endTurn(resous(endTurn(g, "p1")), "p2"), { choix: oui });
    expect(g.cards[gurzi]!.zone).toBe("battlefield");
    expect(g.players["p1"]!.zones.graveyard).toHaveLength(0);
    expect(g.players["p1"]!.zones.exile).toHaveLength(0);
    expect(g.players["p1"]!.zones.library.slice(-2).map((id) => nom(g, id)).sort()).toEqual(["A", "B"]);
  });
  it("Azra Oddsmaker : la créature choisie à la résolution fait piocher deux cartes", () => {
    let g = partie(), azra, ours;
    [g, azra] = pose(g, vraie("Azra Oddsmaker"));
    [g, ours] = pose(g, creature("Ourson"));
    g = resous(act(g, "p1", { type: "nextStep", to: "beginCombat" } as GameAction), { choix: oui, cible: surCarte(ours) });
    const avant = main(g, "p1");
    g = frappe(g, [[ours, "p2"], [azra, "p2"]]);
    expect(main(g, "p1")).toBe(avant + 2);
  });
});
