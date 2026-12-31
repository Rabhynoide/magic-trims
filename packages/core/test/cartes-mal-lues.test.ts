/**
 * Cartes annoncées gérées à 100 % mais jouées de travers (#845), trouvées par `scripts/aller-retour/` (test de mutation, effets sans conséquence) :
 * un mot du texte ignoré, « that player » ou « it » pris pour le mauvais objet, une défausse jamais demandée.
 */
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats, hasKeyword, type CombatKeyword } from "../src/combat.js";
import { graveyardGrantedAbilities } from "../src/statics-mots-cles.js";
import { cardSupport, parseSpellEffects, type Target } from "../src/effects.js";
import { parsePermanentAbilities } from "../src/triggers.js";
import type { CardData, CardInstance, GameState } from "../src/types.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import oracle from "./cartes-mal-lues-oracle.json" with { type: "json" };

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

const ours = creature("Ours", 3, 4);
/** Tous les tours jusqu'à la phase principale du prochain tour de p1. */
const tourSuivant = (g: GameState): GameState => {
  for (let i = 0; i < 3; i++) g = resolve(endTurn(g, g.turn.activePlayerId));
  return resolve(act(g, "p1", { type: "nextStep", to: "main1" } as GameAction));
};
const attaquer = (g: GameState, cardId: string, defender = "p2") =>
  resolve(act(act(g, "p1", { type: "nextStep", to: "declareAttackers" } as GameAction), "p1", { type: "declareAttackers", attackers: [{ cardId, defender }] } as GameAction));

describe("support", () => {
  it.each((oracle as { name: string }[]).map((c) => c.name))("%s reste gérée", (nom) => {
    expect(cardSupport(real(nom)).level).toBe("full");
  });
});

describe("un mot du texte était ignoré", () => {
  it("Xenagos, God of Revels : célérité et +X/+X, X la force de la créature ciblée", () => {
    let g = main();
    let a: string;
    [g] = put(g, "p1", real("Xenagos, God of Revels"));
    [g, a] = put(g, "p1", ours);
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" } as GameAction);
    g = resolve(g, { cibles: [[at(a)]] });
    expect(creatureStats(g, g.cards[a]!)).toMatchObject({ power: 6, toughness: 7 });
  });
  it("Bant Panorama : un terrain de base seulement", () => {
    let g = main();
    let r: string, duo: string, foret: string;
    [g, r] = put(g, "p1", real("Bant Panorama"));
    [g, duo] = put(g, "p1", land("Bosquet", "Land — Forest Plains"), "library");
    [g, foret] = put(g, "p1", land(), "library");
    g = activate(g, r, "C", {}, { cartes: [(c) => { expect(c.cardChoice!.options).toContain(foret); expect(c.cardChoice!.options).not.toContain(duo); return [foret]; }] });
    expect(g.cards[foret]!.zone).toBe("battlefield");
  });
  it("Tataru Taru, Zurzoth : « if it isn't that player's turn » fait partie du déclencheur", () => {
    for (const nom of ["Tataru Taru", "Zurzoth, Chaos Rider"]) {
      const c = real(nom);
      const lu = parsePermanentAbilities(c.oracleText, nom, c.typeLine);
      expect(lu.triggers.some((t) => t.condition.on === "draw" && t.condition.notTheirTurn)).toBe(true);
    }
  });
  it("Sister of Silence : contre aussi bien un éphémère qu'un rituel", () => {
    const c = real("Sister of Silence");
    const lu = parsePermanentAbilities(c.oracleText, c.name, c.typeLine);
    const cibles = [...lu.triggers.map((t) => t.effects), ...lu.activated.map((a) => a.effects)].flatMap((e) => e.targets);
    expect(cibles[0]?.spell?.types).toEqual(["instant", "sorcery"]);
  });
  it("une quantité « where X is … » qui ne trouve pas sa place laisse la phrase non lue", () => {
    const lu = parseSpellEffects("Target creature gains haste and gets +X/+X until end of turn, where X is its power.", "Essai");
    expect(lu.unknown).toEqual([]);
    expect(JSON.stringify(lu.effects)).toContain('"stat":"power","of":0');
  });
});

describe("« that player » sans événement : le joueur de la cible", () => {
  it("Dalek Drone : le contrôleur de la créature détruite perd 3 PV, pas celui de Dalek Drone", () => {
    let g = main();
    let a: string;
    [g, a] = put(g, "p2", ours);
    [g] = cast(g, "Dalek Drone", "CCCBB", {}, { cibles: [[at(a)]] });
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(life(g)).toEqual([40, 37, 40]);
  });
  it("Suspended Sentence : de même", () => {
    let g = main();
    let a: string;
    [g, a] = put(g, "p2", ours);
    [g] = cast(g, "Suspended Sentence", "CCCBB", { targets: [at(a)] });
    expect(life(g)).toEqual([40, 37, 40]);
  });
  it("Recoil : le propriétaire du permanent renvoyé défausse, même si un autre le contrôlait", () => {
    let g = main();
    let a: string;
    [g, a] = put(g, "p2", ours);
    g = structuredClone(g);
    g.cards[a]!.controllerId = "p3";
    g.players.p2!.zones.battlefield = g.players.p2!.zones.battlefield.filter((id) => id !== a);
    g.players.p3!.zones.battlefield.push(a);
    const avant = [hand(g, "p2"), hand(g, "p3")];
    [g] = cast(g, "Recoil", "CUB", { targets: [at(a)] });
    expect([hand(g, "p2"), hand(g, "p3")]).toEqual(avant);
    expect(grave(g, "p2")).toBe(1);
  });
  it("Dinrova Horror : c'est le propriétaire qui défausse, pas son contrôleur", () => {
    let g = main();
    let a: string;
    [g, a] = put(g, "p2", ours);
    [g] = cast(g, "Dinrova Horror", "CCCCUB", {}, { cibles: [[at(a)]] });
    expect([grave(g), grave(g, "p2")]).toEqual([0, 1]);
  });
  it("Red Death, Shipwrecker : le contrôleur de la créature provoquée pioche", () => {
    let g = main();
    let a: string, r: string;
    [g, a] = put(g, "p2", ours);
    [g, r] = put(g, "p1", real("Red Death, Shipwrecker"));
    const avant = hand(g, "p2");
    g = activate(g, r, "", { targets: [at(a)] });
    expect(hand(g, "p2")).toBe(avant + 1);
  });
});

describe("la défausse est demandée à tous les joueurs désignés", () => {
  it("Blightning", () => {
    let g = main();
    const avant = hand(g, "p2");
    [g] = cast(g, "Blightning", "CBR", { targets: [joueur("p2")] });
    expect(hand(g, "p2")).toBe(avant - 2);
  });
  it("Desecrated Earth", () => {
    let g = main();
    let a: string;
    [g, a] = put(g, "p2", land());
    const avant = hand(g, "p2");
    [g] = cast(g, "Desecrated Earth", "CCCCB", { targets: [at(a)] });
    expect(hand(g, "p2")).toBe(avant - 1);
  });
  it("The Haunt of Hightower", () => {
    let g = main();
    let a: string;
    [g, a] = put(g, "p1", real("The Haunt of Hightower"));
    const avant = hand(g, "p2");
    g = attaquer(g, a);
    expect(hand(g, "p2")).toBe(avant - 1);
    expect(g.cards[a]!.counters["+1/+1"]).toBe(1);
  });
});

describe("« that creature's power » : la créature sacrifiée, sans événement (608.2h)", () => {
  it("Doomgape", () => {
    let g = main();
    let a: string;
    [g, a] = put(g, "p1", ours);
    [g] = put(g, "p1", real("Doomgape"));
    g = tourSuivant(g);
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(life(g)).toEqual([44, 40, 40]);
  });
  it("Rupture", () => {
    let g = main();
    [g] = put(g, "p1", ours);
    [g] = cast(g, "Rupture", "CRR");
    expect(life(g)).toEqual([37, 37, 37]);
  });
  it("Momentous Fall : les PV aussi", () => {
    let g = main();
    let a: string;
    [g, a] = put(g, "p1", ours);
    const avant = hand(g);
    [g] = cast(g, "Momentous Fall", "CCGG", { sacrifice: [a] });
    expect(hand(g)).toBe(avant + 3);
    expect(life(g)[0]).toBe(44);
  });
  it("Rust Harvester : sa propre force, pas celle de l'artefact exilé en coût", () => {
    let g = main();
    let r: string, x: string;
    [g, r] = put(g, "p1", real("Rust Harvester"));
    [g, x] = put(g, "p1", artifact("Bidule", 1), "graveyard");
    g = activate(g, r, "CC", { targets: [joueur("p2")], exile: [x] });
    expect(life(g)).toEqual([40, 38, 40]);
  });
});

describe("« Exile it at the beginning of the next end step » sans événement", () => {
  it("Dark Maze : la source", () => {
    let g = main();
    let r: string;
    [g, r] = put(g, "p1", real("Dark Maze"));
    g = finDeTour(activate(g, r, ""));
    expect(g.cards[r]!.zone).toBe("exile");
  });
  it("Zirilan of the Claw : le Dragon trouvé, pas Zirilan", () => {
    let g = main();
    let r: string, d: string;
    [g, r] = put(g, "p1", real("Zirilan of the Claw"));
    [g, d] = put(g, "p1", creature("Drake", 4, 4, 4, "Creature — Dragon"), "library");
    g = activate(g, r, "CRR");
    expect(g.cards[d]!.zone).toBe("battlefield");
    g = finDeTour(g);
    expect([g.cards[d]!.zone, g.cards[r]!.zone]).toEqual(["exile", "battlefield"]);
  });
});

/** Pose plusieurs cartes d'un coup ; renvoie leurs numéros. */
function poser(g: GameState, ...cartes: [string, CardData, Zone?][]): [GameState, ...string[]] {
  const ids: string[] = [];
  for (const [p, d, z] of cartes) {
    let id: string;
    [g, id] = put(g, p, d, z);
    ids.push(id);
  }
  return [g, ...ids];
}
const avecMarqueurs = (g: GameState, id: string, counters: Record<string, number>) => {
  g = structuredClone(g);
  g.cards[id]!.counters = counters;
  return g;
};
const mots = (g: GameState, id: string, mot: string) => hasKeyword(g, g.cards[id]!, mot as CombatKeyword);

describe("« the number of counters on that creature » : ceux de la cible ou de l'événement", () => {
  it("Parting Thoughts : la créature détruite", () => {
    let [g, a] = poser(main(), ["p2", ours]) as [GameState, string];
    g = avecMarqueurs(g, a, { "+1/+1": 2, stun: 1 });
    const avant = hand(g);
    [g] = cast(g, "Parting Thoughts", "CCBB", { targets: [at(a)] });
    expect([g.cards[a]!.zone, hand(g) - avant, life(g)[0]]).toEqual(["graveyard", 3, 37]);
  });
  it("Study the Classics : après l'ajout et le doublement", () => {
    let [g, a] = poser(main(), ["p1", ours]) as [GameState, string];
    g = avecMarqueurs(g, a, { "+1/+1": 1 });
    [g] = cast(g, "Study the Classics", "GGWWUUCCC", { targets: [at(a)] });
    expect([plus(g, a), life(g)[0]]).toEqual([4, 44]);
  });
  it("Cleopatra : la créature morte, pas Cléopâtre", () => {
    let [g, , a] = poser(main(), ["p1", real("Cleopatra, Exiled Pharaoh")], ["p2", creature("Légende", 2, 2, 2, "Legendary Creature — Bear")]) as [GameState, string, string];
    g = avecMarqueurs(g, a, { "+1/+1": 2 });
    const avant = hand(g);
    g = resolve(act(g, "p2", { type: "moveCard", cardId: a, to: "graveyard", force: true } as GameAction));
    expect([hand(g) - avant, life(g)[0]]).toEqual([2, 38]);
  });
});

describe("mots de liaison et adjectifs pris pour des types de créature", () => {
  it("Blossoming Bogbeast : « Then creatures you control »", () => {
    let [g, b, o] = poser(main(), ["p1", real("Blossoming Bogbeast")], ["p1", ours]) as [GameState, string, string];
    g = attaquer(g, b);
    expect([pt(g, o), mots(g, o, "Trample"), life(g)[0]]).toEqual([[5, 6], true, 42]);
  });
  it("Become the Avalanche : la main comptée après la pioche", () => {
    let [g, o] = poser(main(), ["p1", creature("Géant", 4, 4)]) as [GameState, string];
    [g] = cast(g, "Become the Avalanche", "CCCCGG");
    expect(pt(g, o)).toEqual([4 + hand(g), 4 + hand(g)]);
  });
  it("Wand of Orcus : « it and Zombies you control »", () => {
    let [g, w, o, z, autre] = poser(main(), ["p1", real("Wand of Orcus")], ["p1", ours], ["p1", creature("Zombie", 2, 2, 2, "Creature — Zombie")], ["p1", ours]) as [GameState, string, string, string, string];
    g = activate(g, w, "CCC", { targets: [at(o)] });
    g = attaquer(g, o);
    expect([o, z, autre].map((id) => mots(g, id, "Deathtouch"))).toEqual([true, true, false]);
  });
  it("Festergloom : « Nonblack creatures »", () => {
    let [g, v, n] = poser(main(), ["p2", ours], ["p2", { ...ours, colors: ["B"] }]) as [GameState, string, string];
    [g] = cast(g, "Festergloom", "CCB");
    expect([pt(g, v), pt(g, n)]).toEqual([[2, 3], [3, 4]]);
  });
  it("Golden Demise : avec la bénédiction de la cité, seulement les créatures adverses", () => {
    for (const permanents of [0, 12]) {
      let [g, a, b] = poser(main(), ["p1", ours], ["p2", ours]) as [GameState, string, string];
      for (let i = 0; i < permanents; i++) [g] = put(g, "p1", land());
      [g] = cast(g, "Golden Demise", "CBB");
      expect([pt(g, a), pt(g, b)]).toEqual([permanents ? [3, 4] : [1, 2], [1, 2]]);
    }
  });
  it("Dragon Arch : une créature multicolore, pas un type de créature", () => {
    const deux = { ...creature("Hybride", 5, 5), colors: ["G", "W"] } as CardData;
    let [g, d, m] = poser(main(), ["p1", real("Dragon Arch")], ["p1", deux, "hand"], ["p1", ours, "hand"]) as [GameState, string, string];
    let vues: string[] = [];
    g = activate(g, d, "CC", {}, { cartes: [(c) => ((vues = c.cardChoice!.options), [m])] });
    expect([vues, g.cards[m]!.zone]).toEqual([[m], "battlefield"]);
  });
  it("Choking Sands : « nonbasic »", () => {
    for (const [ligne, pv] of [["Basic Land — Forest", 40], ["Land — Forest", 38]] as const) {
      let [g, t] = poser(main(), ["p2", land("T", ligne)]) as [GameState, string];
      [g] = cast(g, "Choking Sands", "CBB", { targets: [at(t)] });
      expect(life(g)[1]).toBe(pv);
    }
  });
});

describe("pluriels irréguliers et types regroupés", () => {
  const filtres = (nom: string): string => {
    const c = real(nom);
    return JSON.stringify(parsePermanentAbilities(c.oracleText!, nom, c.typeLine));
  };
  it.each([
    ["Invasion Tactics", "Ally"], ["Ox Drover", "Ox"], ["Valley Questcaller", "Mouse"],
  ])("%s : %s", (nom, type) => expect(filtres(nom)).toContain(`"subtype":"${type}"`));
  it("Boom Scholar : « Creatures and Vehicles »", () => {
    let [g, b, o] = poser(main(), ["p1", real("Boom Scholar")], ["p1", ours]) as [GameState, string, string];
    g = activate(g, b, "CCCCRG");
    expect(mots(g, o, "Trample")).toBe(true);
  });
  it("Graywater's Fixer : « outlaw creature card » donne l'encore aux cinq types", () => {
    const [g, , p, o] = poser(main(), ["p1", real("Graywater's Fixer")], ["p1", creature("Pirate", 2, 2, 3, "Creature — Human Pirate"), "graveyard"], ["p1", ours, "graveyard"]) as [GameState, string, string, string];
    const encore = (id: string) => graveyardGrantedAbilities(g, g.cards[id]!).filter((l) => /^Encore/.test(l));
    expect([encore(p), encore(o)]).toEqual([["Encore {3}"], []]);
  });
});

describe("autres phrases ignorées", () => {
  it.each(["Phage the Untouchable", "Death Pits of Rath"])("%s : « It can't be regenerated »", (nom) => {
    const c = real(nom);
    expect(JSON.stringify(parsePermanentAbilities(c.oracleText!, nom, c.typeLine))).toContain('"noRegen":true');
  });
  it("Pick Up the Pace : seulement si tu as attaqué ce tour", () => {
    const c = real("Pick Up the Pace");
    expect(JSON.stringify(parsePermanentAbilities(c.oracleText!, "Pick Up the Pace", c.typeLine).statics.find((s) => s.kind === "playExiledLinked"))).toContain('"cond"');
  });
  it("Dúnedain Rangers : pas de tentation avec un porteur de l'Anneau", () => {
    let [g, , o] = poser(main(), ["p1", real("Dúnedain Rangers")], ["p1", ours]) as [GameState, string, string];
    const terrain = (h: GameState) => {
      const [k, t] = put(h, "p1", land(), "hand");
      return resolve(act(k, "p1", { type: "moveCard", cardId: t, to: "battlefield", force: true } as GameAction));
    };
    g = terrain(g);
    const fois = g.players.p1!.ring?.tempted;
    g = terrain(g);
    expect([fois, g.players.p1!.ring?.tempted, g.cards[o] !== undefined]).toEqual([1, 1, true]);
  });
});

describe("« it », « that card » : l'objet nommé juste avant, pas celui de l'événement", () => {
  it("Restoration Angel, Displacer Kitten : la créature exilée revient", () => {
    let g: GameState, a: string, k: string;
    [g, a] = poser(main(), ["p1", ours]) as [GameState, string];
    [g] = cast(g, "Restoration Angel", "CCCW", {}, { cibles: [[at(a)]] });
    expect(g.cards[a]!.zone).toBe("battlefield");
    [g, k, a] = poser(main(), ["p1", real("Displacer Kitten")], ["p1", ours]) as [GameState, string, string];
    [g] = cast(avecMarqueurs(g, a, { "+1/+1": 1 }), "Divination", "CCU", {}, { cibles: [[at(a)]] });
    expect([g.cards[k]!.zone, g.cards[a]!.zone, plus(g, a)]).toEqual(["battlefield", "battlefield", 0]);
  });
  it("Lifebane Zombie : la carte choisie est exilée, pas le Zombie", () => {
    let [g, a] = poser(main(), ["p2", ours, "hand"]) as [GameState, string];
    let z: string;
    [g, z] = cast(g, "Lifebane Zombie", "CBB", {}, { cibles: [[joueur("p2")]] });
    expect([g.cards[a]!.zone, g.cards[z]!.zone]).toEqual(["exile", "battlefield"]);
  });
  it("Kitnap : les marqueurs « stun » vont sur la créature enchantée", () => {
    let [g, a] = poser(main(), ["p2", ours]) as [GameState, string];
    let k: string;
    [g, k] = cast(g, "Kitnap", "CCUU", { targets: [at(a)] });
    expect([g.cards[a]!.counters, g.cards[k]!.counters]).toEqual([{ stun: 3 }, {}]);
  });
  it("The Black Arrow : le Dragon blessé est détruit, pas l'Équipement", () => {
    let [g, d] = poser(main(), ["p2", creature("Drake", 5, 5, 5, "Creature — Dragon")]) as [GameState, string];
    let f: string;
    [g, f] = cast(g, "The Black Arrow", "CCCRR", {}, { cibles: [[at(d)]] });
    expect([g.cards[d]!.zone, g.cards[f]!.zone]).toEqual(["graveyard", "battlefield"]);
  });
  it("Wings of Hubris : la créature équipée est sacrifiée à l'étape de fin", () => {
    let [g, c, f] = poser(main(), ["p1", creature("Ours", 2, 2)], ["p1", real("Wings of Hubris")]) as [GameState, string, string];
    g = act(g, "p1", { type: "attach", cardId: f, targetId: c } as GameAction);
    g = activate(g, f, "");
    expect([g.cards[f]!.zone, g.cards[c]!.zone]).toEqual(["graveyard", "battlefield"]);
    g = act(g, "p1", { type: "nextStep", to: "end" } as GameAction);
    g = resolve(g);
    expect(g.cards[c]!.zone).toBe("graveyard");
  });
});
