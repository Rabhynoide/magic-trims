import { describe, expect, it } from "vitest";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, fakeDeck, keepAllHands, keepTriggerOrder, newTestGame, advanceUntil, nextStepNoBlocks } from "./helpers.js";
import { act, creature, inHand, inLibrary, put, refuse, toMain } from "./argentum-helpers.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { characteristics } from "../src/layers.js";
import { createGame } from "../src/setup.js";
import { validateCommanderDeck } from "../src/deck/validate.js";
import { cardSupport } from "../src/effects.js";
import { viewFor } from "../src/view.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Préconstruits, partie 5f : une carte (ou une règle) par test, textes Oracle exacts.

type Cible = { kind: "card" | "player"; id: string };
type Choix = (c: NonNullable<GameState["replacementChoice"]>) => string;
const conseil: Choix = (c) => c.recommended ?? c.options[0]!.id;

function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o ?? "", manaCost: "{0}", ...extra });
}
const corps = (power: number, toughness: number): Partial<CardData> => ({ power: String(power), toughness: String(toughness) });

/** Résout la pile en répondant aux choix ; s'arrête sur des cibles à choisir ou un sort proposé. */
function regler(g: GameState, choix: Choix = conseil, prises: string[] = [], dessous = false): GameState {
  for (let i = 0; i < 160; i++) {
    const pose = g.stack.map((id) => g.cards[id]!).find((k) => k.cardChoice);
    if (pose) {
      const { options, min = 0, playerId } = pose.cardChoice!;
      const voulues = options.filter((o) => prises.includes(o));
      g = act(g, playerId ?? pose.controllerId, { type: "chooseCards", cardId: pose.instanceId, cardIds: voulues.length ? voulues : options.slice(0, min) });
      continue;
    }
    const regard = g.stack.map((id) => g.cards[id]!).find((k) => k.scry);
    if (regard) {
      const vues = g.players[regard.controllerId]!.zones.library.slice(0, regard.scry!.count);
      g = act(g, regard.controllerId, { type: "scry", cardId: regard.instanceId, top: dessous ? [] : vues, bottom: dessous ? vues : [] });
      continue;
    }
    const ordre = keepTriggerOrder(g);
    if (ordre !== g) {
      g = ordre;
      continue;
    }
    if (g.replacementChoice) {
      g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: choix(g.replacementChoice) });
      continue;
    }
    if (!g.priority || g.stack.length === 0 || g.pendingCast) return g;
    if (g.stack.some((id) => g.cards[id]!.newTargets || g.cards[id]!.ability?.needsTargets || g.cards[id]!.ability?.awaitingDecision)) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
const lancer = (g: GameState, k: CardData, targets: Cible[] = [], plus: object = {}, choix: Choix = conseil): GameState => {
  let id: string;
  [g, id] = inHand(g, "p1", k);
  return regler(act(g, "p1", { type: "castSpell", cardId: id, ...(targets.length ? { targets } : {}), ...plus } as never), choix);
};
const carte = (id: string): Cible => ({ kind: "card", id });
const joueur = (id: string): Cible => ({ kind: "player", id });
const mana = (g: GameState, pool: Record<string, number>, p = "p1") => Object.entries(pool).reduce((s, [m, delta]) => act(s, p, { type: "adjustMana", mana: m, delta } as never), g);
const deplacer = (g: GameState, id: string, to: string, p = "p1") => act(g, p, { type: "moveCard", cardId: id, to } as never);
const auCimetiere = (g: GameState, p: string, c: CardData, n = 0): [GameState, string] => {
  let id: string;
  [g, id] = inLibrary(g, p, c, n);
  return [deplacer(g, id, "graveyard", p), id];
};
const viserEnAttente = (g: GameState, targets: Cible[], choix: Choix = conseil, p = "p1"): GameState => {
  // Une seule cible possible : elle est déjà choisie.
  const id = g.stack.find((x) => g.cards[x]!.ability?.needsTargets);
  if (!id) return regler(g, choix);
  return regler(act(g, p, { type: "chooseTargets", cardId: id, targets } as never), choix);
};
const activer = (g: GameState, id: string, abilityIndex = 0, targets: Cible[] = [], plus: object = {}, p = "p1") => act(g, p, { type: "activateAbility", cardId: id, index: abilityIndex, ...(targets.length ? { targets } : {}), ...plus } as never);
const avancer = (g: GameState, fin: (s: GameState) => boolean, choix: Choix = conseil): GameState => {
  for (let i = 0; i < 120 && !fin(g); i++) {
    g = regler(g, choix);
    if (fin(g)) break;
    const p = g.players[g.turn.activePlayerId]!;
    if (g.turn.step === "cleanup" && p.zones.hand.length > 7) g = act(g, p.id, { type: "discardToHandSize", cardIds: p.zones.hand.slice(7) } as never);
    else g = nextStepNoBlocks(g);
  }
  if (!fin(g)) throw new Error(`Étape non atteinte (${g.turn.step}, ${g.turn.activePlayerId})`);
  return g;
};
const attaquer = (g: GameState, ids: Record<string, string>) =>
  act(advanceUntil(g, (s) => s.turn.step === "declareAttackers"), g.turn.activePlayerId, { type: "declareAttackers", attackers: Object.entries(ids).map(([cardId, defender]) => ({ cardId, defender })) } as never);
const force = (g: GameState, id: string) => [creatureStats(g, g.cards[id]!).power, creatureStats(g, g.cards[id]!).toughness];
const zone = (g: GameState, id: string) => g.cards[id]?.zone;
const zones = (g: GameState, ...ids: string[]) => ids.map((id) => zone(g, id));
const pv = (g: GameState, j: string) => g.players[j]!.life;
const main = (g: GameState, j: string) => g.players[j]!.zones.hand.length;
const nomDe = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;
const jetons = (g: GameState, j: string, nom = "") => g.players[j]!.zones.battlefield.filter((id) => g.cards[id]!.isToken && nomDe(g, id).includes(nom));
const selon = (...regles: [RegExp, string][]): Choix => (c) => {
  for (const [motif, id] of regles) if (motif.test(c.what) && c.options.some((o) => o.id === id)) return id;
  return conseil(c);
};
const ours = (nom = "Ours", f = 2, e = 2, plus: Partial<CardData> = {}) => creature(nom, f, e, { manaCost: "{0}", ...plus });
const artefact = (nom: string, plus: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Artifact", oracleText: "", manaCost: "{1}", manaValue: 1, ...plus });
const terrain = (nom: string, type = "Basic Land — Forest") => fakeCard(nom, { typeLine: type, oracleText: "", manaCost: "" });
const rituel = (nom: string, mv = 1, texte = "You gain 1 life.") => fakeCard(nom, { typeLine: "Sorcery", oracleText: texte, manaCost: mv ? `{${mv}}` : "{0}", manaValue: mv });
const detruire = () => rituel("Meurtre", 0, "Destroy target creature.");
const partie = (n = 3) => toMain(newTestGame(n));
/** Un terrain de chaque nom pour p1. */
const trois = (g: GameState): GameState => ["Forest", "Island", "Plains"].reduce((s, t, i) => put(s, "p1", terrain(t, `Basic Land — ${t}`), i)[0], g);

/** Met sur le champ de bataille face cachée (`castMorph`, payé {3}). */
const faceCachee = (g: GameState, k: CardData, n = 0): [GameState, string] => {
  let id: string;
  [g, id] = inHand(g, "p1", k, n);
  return [regler(act(mana(g, { C: 3 }), "p1", { type: "castMorph", cardId: id })), id];
};
const retourner = (g: GameState, id: string, choix: Choix = conseil, plus: object = {}) => regler(act(g, "p1", { type: "turnFaceUp", cardId: id, ...plus } as never), choix);
const terrainsAuCimetiere = (g: GameState, n: number): GameState => Array.from({ length: n }).reduce<GameState>((s) => auCimetiere(s, "p1", terrain("Forest"))[0], g);

const LOYAUTE = (n: number): Partial<CardData> => ({ loyalty: String(n) }) as never;
const faces = (nom: string, couts: string[]): CardData => {
  const c = (precons as unknown as { cards: Record<string, { t: string; f: { n: string; t: string; o: string }[] }> }).cards[nom]!;
  return fakeCard(nom, { typeLine: c.t, manaCost: couts.join(" // "), layout: "split", faces: c.f.map((f, i) => ({ name: f.n, typeLine: f.t, oracleText: f.o, manaCost: couts[i]! })) } as never);
};
/** Lance un sort proposé pendant une résolution (`pendingCast`). */
const lancerPropose = (g: GameState, id: string, choix: Choix = conseil, targets: Cible[] = []) => regler(act(g, "p1", { type: "castSpell", cardId: id, ...(targets.length ? { targets } : {}) } as never), choix);

describe("partie 5f : Merciless Rage", () => {
  it("K'rrik : chaque {B} d'un coût peut se payer 2 PV ; jamais le mana générique ni sans assez de PV", () => {
    let g = partie(2), k: string, s: string;
    [g, k] = put(g, "p1", real("K'rrik, Son of Yawgmoth", corps(2, 2)));
    [g, s] = inHand(g, "p1", rituel("Noir", 3, "You gain 1 life."));
    g = structuredClone(g);
    Object.assign(g.cardData[g.cards[s]!.cardId]!, { manaCost: "{1}{B}{B}", colors: ["B"] });
    refuse(g, "p1", { type: "castSpell", cardId: s } as never);
    const g1 = act(mana(g, { C: 1 }), "p1", { type: "castSpell", cardId: s } as never);
    expect([pv(g1, "p1"), g1.replacementChoice ?? null]).toEqual([36, null]);
    expect(regler(g1).cards[k]!.counters["+1/+1"]).toBe(1);
    // Trois mana noirs : au joueur de dire combien de {B} il paie en PV.
    let g2 = act(mana(g, { B: 3 }), "p1", { type: "castSpell", cardId: s } as never);
    expect(g2.replacementChoice?.options.map((o) => o.id)).toEqual(["0", "1", "2"]);
    g2 = act(g2, "p1", { type: "chooseReplacement", optionId: "1" });
    expect([pv(g2, "p1"), g2.players.p1!.manaPool.B]).toEqual([38, 1]);
    const pauvre = structuredClone(mana(g, { C: 1 }));
    pauvre.players.p1!.life = 3;
    refuse(pauvre, "p1", { type: "castSpell", cardId: s } as never);
    const juste = structuredClone(mana(g, { C: 1, B: 1 }));
    juste.players.p1!.life = 3;
    expect(pv(act(juste, "p1", { type: "castSpell", cardId: s } as never), "p1")).toBe(1);
  });

  it("K'rrik : vaut aussi pour le coût d'une capacité", () => {
    let g = partie(2), a: string;
    [g] = put(g, "p1", real("K'rrik, Son of Yawgmoth", corps(2, 2)));
    [g, a] = put(g, "p1", artefact("Fiole", { oracleText: "{1}{B}: You gain 5 life." }), 1);
    g = regler(activer(mana(g, { C: 1 }), a));
    expect(pv(g, "p1")).toBe(43);
  });

  it("Archfiend of Spite : le contrôleur de la source perd autant de PV, sauf s'il sacrifie autant de permanents", () => {
    let g = partie(2), a: string, o: string;
    [g, a] = put(g, "p1", real("Archfiend of Spite", corps(6, 6)));
    g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "main1");
    [g, o] = put(g, "p2", ours("Griffe", 2, 2));
    [g] = put(g, "p2", terrain("Forest"), 1);
    const brule = (choix: Choix) => {
      let id: string, h = structuredClone(g);
      [h, id] = inHand(h, "p2", fakeCard("Éclair", { typeLine: "Instant", oracleText: "Éclair deals 2 damage to target creature.", manaCost: "{0}" }), 2);
      return regler(act(h, "p2", { type: "castSpell", cardId: id, targets: [carte(a)] } as never), choix);
    };
    const perd = brule(selon([/perdre/i, "vie"]));
    expect([pv(perd, "p2"), zone(perd, o)]).toEqual([38, "battlefield"]);
    const sacrifie = brule(selon([/perdre/i, "sacrifice"]));
    expect([pv(sacrifie, "p2"), zone(sacrifie, o), sacrifie.players.p2!.zones.battlefield.length]).toEqual([40, "graveyard", 0]);
  });

  it("Chainer : un seul sort de créature du cimetière, puis la hâte à ce qui n'est pas lancé de la main", () => {
    let g = partie(2), c: string, a: string, b: string, m: string;
    [g, c] = put(g, "p1", real("Chainer, Nightmare Adept", corps(3, 2)));
    [g, a] = auCimetiere(g, "p1", ours("Un"));
    [g, b] = auCimetiere(g, "p1", ours("Deux"));
    refuse(g, "p1", { type: "castSpell", cardId: a } as never);
    m = g.players.p1!.zones.hand[0]!;
    g = regler(activer(g, c, 0, [], { discard: [m] }), conseil, [m]);
    expect(zone(g, m)).toBe("graveyard");
    refuse(g, "p1", { type: "activateAbility", cardId: c, index: 0 } as never);
    g = regler(act(g, "p1", { type: "castSpell", cardId: a } as never));
    expect([zone(g, a), characteristics(g, g.cards[a]!).keywords.map((x) => x.toLowerCase()).includes("haste")]).toEqual(["battlefield", true]);
    refuse(g, "p1", { type: "castSpell", cardId: b } as never);
    g = lancer(g, ours("De la main"));
    const main1 = g.players.p1!.zones.battlefield.find((id) => nomDe(g, id) === "De la main")!;
    expect(characteristics(g, g.cards[main1]!).keywords.map((x) => x.toLowerCase())).not.toContain("haste");
  });

  it("Boneyard Parley : un adversaire fait deux piles, j'en garde une", () => {
    let g = partie(2), a: string, b: string, d: string;
    [g, a] = auCimetiere(g, "p1", ours("A"));
    [g, b] = auCimetiere(g, "p2", ours("B"));
    [g, d] = auCimetiere(g, "p2", ours("D"));
    g = lancer(g, real("Boneyard Parley"), [carte(a), carte(b), carte(d)], {}, (c) => (/première pile/.test(c.what) ? (c.options.find((o) => o.id === b)?.id ?? c.options.find((o) => !g.cards[o.id])?.id ?? conseil(c)) : /quelle pile/.test(c.what) ? "une" : conseil(c)));
    const garde = [a, b, d].filter((id) => zone(g, id) === "battlefield");
    expect(garde).toEqual([b]);
    expect([g.cards[b]!.controllerId, g.players.p1!.zones.graveyard.includes(a), g.players.p2!.zones.graveyard.includes(d)]).toEqual(["p1", true, true]);
  });

  it("From Under the Floorboards : trois Zombies engagés et 3 PV ; payée pour sa folie, X", () => {
    let g = partie(2), id: string;
    const g1 = lancer(g, real("From Under the Floorboards"));
    expect([jetons(g1, "p1", "Zombie").length, g1.cards[jetons(g1, "p1", "Zombie")[0]!]!.tapped, pv(g1, "p1")]).toEqual([3, true, 43]);
    [g, id] = inHand(g, "p1", real("From Under the Floorboards"), 1);
    g = lancer(mana(g, { B: 7 }), rituel("Défausse", 0, "Discard a card."), [], {}, (c) => c.options.find((o) => o.id === id || o.id === "madness")?.id ?? conseil(c));
    for (let i = 0; i < 5 && !g.pendingCast; i++) g = regler(g, (c) => c.options.find((o) => o.id === id || o.id === "madness")?.id ?? conseil(c), [id]);
    g = regler(act(g, "p1", { type: "castSpell", cardId: id, x: 5 } as never));
    expect([jetons(g, "p1", "Zombie").length, pv(g, "p1")]).toEqual([5, 45]);
  });

  it("Hedonist's Trove : les terrains et un seul sort par tour parmi les cartes exilées", () => {
    let g = partie(2), a: string, b: string, t: string;
    [g, a] = auCimetiere(g, "p2", ours("A"));
    [g, b] = auCimetiere(g, "p2", ours("B"));
    [g, t] = auCimetiere(g, "p2", terrain("Forest"));
    g = viserEnAttente(lancer(g, real("Hedonist's Trove")), [joueur("p2")]);
    expect(zones(g, a, b, t)).toEqual(["exile", "exile", "exile"]);
    g = regler(act(g, "p1", { type: "castSpell", cardId: a } as never));
    refuse(g, "p1", { type: "castSpell", cardId: b } as never);
    g = act(g, "p1", { type: "playLand", cardId: t } as never);
    expect([zones(g, a, t), g.cards[a]!.controllerId]).toEqual([["battlefield", "battlefield"], "p1"]);
  });
});

describe("partie 5f : Revival Trance", () => {
  it("Kefka : à ma étape de fin, une carte au hasard de chaque cimetière adverse, lancée gratuitement ; son propriétaire perd sa valeur", () => {
    let g = partie(3), a: string, b: string;
    [g] = put(g, "p1", real("Kefka, Dancing Mad", corps(6, 6)));
    [g, a] = auCimetiere(g, "p2", ours("A", 2, 2, { manaCost: "{4}", manaValue: 4 }));
    [g, b] = auCimetiere(g, "p3", ours("B", 2, 2, { manaCost: "{3}", manaValue: 3 }));
    g = avancer(g, (s) => !!s.pendingCast);
    expect(zones(g, a, b)).toEqual(["exile", "exile"]);
    g = lancerPropose(g, a);
    if (g.pendingCast) g = regler(act(g, "p1", { type: "declineCast", cardId: g.pendingCast.cardId } as never));
    expect([zone(g, a), zone(g, b), pv(g, "p2"), pv(g, "p3")]).toEqual(["battlefield", "exile", 36, 40]);
  });

  it("Kefka : indestructible pendant mon tour seulement", () => {
    let g = partie(2), k: string;
    [g, k] = put(g, "p1", real("Kefka, Dancing Mad", corps(6, 6)));
    expect(zone(lancer(g, detruire(), [carte(k)]), k)).toBe("battlefield");
    g = avancer(g, (s) => s.turn.activePlayerId === "p2");
    expect(characteristics(g, g.cards[k]!).keywords.map((x) => x.toLowerCase())).not.toContain("indestructible");
  });

  it("Locke : ne peut pas être bloqué par plus fort ; un seul sort parmi les cartes meulées, un Trésor si un terrain est meulé", () => {
    let g = partie(2), l: string, a: string, t: string, gros: string, petit: string;
    [g, l] = put(g, "p1", real("Locke, Treasure Hunter", corps(2, 3)));
    [g, gros] = put(g, "p2", ours("Gros", 3, 3));
    [g, petit] = put(g, "p2", ours("Petit", 2, 2), 1);
    g = avancer(g, (s) => s.turn.step === "beginCombat");
    [g, a] = inLibrary(g, "p1", ours("Meulée"));
    [g, t] = inLibrary(g, "p2", terrain("Forest"));
    g = regler(attaquer(g, { [l]: "p2" }));
    expect([zones(g, a, t), jetons(g, "p1", "Treasure").length]).toEqual([["graveyard", "graveyard"], 1]);
    g = advanceUntil(g, (s) => s.turn.step === "declareBlockers");
    refuse(g, "p2", { type: "declareBlockers", blocks: [{ cardId: gros, attackerId: l }] } as never);
    act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: petit, attackerId: l }] } as never);
    g = avancer(g, (s) => s.turn.step === "main2");
    refuse(g, "p1", { type: "playLand", cardId: t } as never);
    g = regler(act(g, "p1", { type: "castSpell", cardId: a } as never));
    expect(zone(g, a)).toBe("battlefield");
  });

  it("Strago and Relm : exile jusqu'à un sort ou une créature, la créature lancée a la hâte et meurt à l'étape de fin", () => {
    let g = partie(2), s: string, t: string, o: string;
    [g, s] = put(g, "p1", real("Strago and Relm", corps(1, 3)));
    [g, t] = inLibrary(g, "p2", terrain("Forest"));
    [g, o] = inLibrary(g, "p2", ours("Volé", 5, 5), 1);
    g = regler(activer(mana(g, { R: 3 }), s, 0, [joueur("p2")]));
    expect(zones(g, t, o)).toEqual(["exile", "exile"]);
    expect(g.pendingCast?.cardId).toBe(o);
    g = lancerPropose(g, o);
    expect([zone(g, o), g.cards[o]!.controllerId, characteristics(g, g.cards[o]!).keywords.map((x) => x.toLowerCase()).includes("haste")]).toEqual(["battlefield", "p1", true]);
    g = avancer(g, (x) => x.turn.activePlayerId === "p2");
    expect(g.players.p2!.zones.graveyard).toContain(o);
  });

  it("Espers to Magicite : le jeton est un artefact et plus une créature", () => {
    let g = partie(3), a: string, b: string;
    [g, a] = auCimetiere(g, "p2", ours("Esper", 4, 4, { typeLine: "Legendary Creature — Spirit", oracleText: "{T}: Add {R}." }));
    [g, b] = auCimetiere(g, "p3", rituel("Autre"));
    g = lancer(g, real("Espers to Magicite", { manaCost: "{0}" }));
    g = viserEnAttente(g, [carte(a)]);
    expect(zones(g, a, b)).toEqual(["exile", "exile"]);
    const [j] = jetons(g, "p1", "Esper");
    expect(characteristics(g, g.cards[j!]!).types).toEqual(["Artifact"]);
  });

  it("Rejoin the Fight : chaque adversaire choisit une créature différente", () => {
    let g = partie(3), a: string, b: string, d: string;
    [g, a] = auCimetiere(g, "p1", ours("A"));
    [g, b] = auCimetiere(g, "p1", ours("B"));
    [g, d] = auCimetiere(g, "p1", ours("D"));
    for (let i = 0; i < 3; i++) [g] = inLibrary(g, "p1", rituel(`R${i}`), i);
    const vus: string[] = [];
    g = lancer(g, real("Rejoin the Fight"), [], {}, (c) => {
      vus.push(`${c.playerId}:${c.options.length}`);
      return c.options.find((o) => o.id === a || o.id === b)?.id ?? conseil(c);
    });
    expect(vus).toEqual(["p2:3", "p3:2"]);
    expect(zones(g, a, b, d)).toEqual(["battlefield", "battlefield", "graveyard"]);
    expect(g.players.p1!.zones.graveyard.length).toBe(5);
  });
});

describe("partie 5f : Cabaretti Cacophony", () => {
  it("Life of the Party : chaque adversaire en crée une copie provoquée pour toujours, qui n'en crée pas d'autre", () => {
    let g = partie(3);
    g = lancer(g, real("Life of the Party", corps(0, 1)));
    expect(["p1", "p2", "p3"].map((p) => jetons(g, p, "Life of the Party").length)).toEqual([0, 1, 1]);
    const j = jetons(g, "p2", "Life of the Party")[0]!;
    expect(g.cards[j]!.goadedForever).toEqual(["p1"]);
    g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "declareAttackers");
    refuse(g, "p2", { type: "declareAttackers", attackers: [{ cardId: j, defender: "p1" }] } as never);
    refuse(g, "p2", { type: "declareAttackers", attackers: [] } as never);
    g = regler(act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: j, defender: "p3" }] } as never));
    expect(force(g, j)).toEqual([1, 1]);
  });

  it("Master of Ceremonies : chaque choix profite à moi et à celui qui l'a fait", () => {
    let g = partie(4);
    [g] = put(g, "p2", real("Master of Ceremonies", corps(3, 4)));
    const quoi: Record<string, string> = { p1: "argent", p3: "amis", p4: "secrets" };
    const ordre: string[] = [];
    g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "upkeep", conseil);
    const avant = ["p1", "p2", "p3", "p4"].map((p) => main(g, p));
    g = regler(g, (c) => (ordre.push(c.playerId), quoi[c.playerId]!));
    expect(ordre).toEqual(["p3", "p4", "p1"]);
    expect(["p1", "p2", "p3", "p4"].map((p) => [jetons(g, p, "Treasure").length, jetons(g, p, "Citizen").length])).toEqual([[1, 0], [1, 1], [0, 1], [0, 0]]);
    expect(["p1", "p2", "p3", "p4"].map((p, i) => main(g, p) - avant[i]!)).toEqual([0, 1, 0, 1]);
  });

  it("Zurzoth : la première carte piochée hors de son tour ; les Diables qui attaquent font piocher et défausser", () => {
    let g = partie(3), z: string;
    [g, z] = put(g, "p1", real("Zurzoth, Chaos Rider", corps(2, 3)));
    g = lancer(g, rituel("Cadeau", 0, "Each opponent draws two cards."));
    expect(jetons(g, "p1", "Devil")).toHaveLength(2);
    g = lancer(g, rituel("Encore", 0, "Each opponent draws a card."));
    expect(jetons(g, "p1", "Devil")).toHaveLength(2);
    const avant = ["p1", "p2", "p3"].map((p) => [main(g, p), g.players[p]!.zones.graveyard.length]);
    g = regler(attaquer(g, { [z]: "p2" }));
    expect(["p1", "p2", "p3"].map((p, i) => [main(g, p) - avant[i]![0]!, g.players[p]!.zones.graveyard.length - avant[i]![1]!])).toEqual([[0, 1], [0, 1], [0, 0]]);
  });

  it("Indulge // Excess : un Citoyen attaquant par attaquant, puis un Trésor par créature qui a blessé un joueur", () => {
    let g = partie(2), a: string, s: string;
    [g, a] = put(g, "p1", ours("Ours", 2, 2));
    [g, s] = inHand(g, "p1", faces("Indulge // Excess", ["{0}", "{0}"]), 1);
    g = regler(act(g, "p1", { type: "castSpell", cardId: s, faceIndex: 0 } as never));
    expect(zone(g, s)).toBe("graveyard");
    g = regler(attaquer(g, { [a]: "p2" }));
    const [j] = jetons(g, "p1", "Citizen");
    expect([jetons(g, "p1", "Citizen").length, g.cards[j!]!.tapped]).toEqual([1, true]);
    g = avancer(g, (x) => x.turn.step === "main2");
    expect(pv(g, "p2")).toBe(37);
    g = regler(act(g, "p1", { type: "castSpell", cardId: s, graveyardCast: "aftermath" } as never));
    expect([jetons(g, "p1", "Treasure").length, zone(g, s)]).toEqual([2, "exile"]);
  });
});

describe("partie 5f : Odds and Ends", () => {
  it("Void Winnower : les adversaires ne lancent ni ne bloquent avec une valeur de mana paire (0 compris)", () => {
    let g = partie(2), v: string, pair: string, impair: string, n: string, m: string;
    [g, v] = put(g, "p2", real("Void Winnower", { ...corps(11, 9), manaValue: 9 }));
    [g, pair] = inHand(g, "p1", rituel("Zéro", 0), 0);
    [g, impair] = inHand(g, "p1", rituel("Un", 1), 1);
    [g, n] = inHand(g, "p1", real("Hooded Hydra", { manaCost: "{X}{G}{G}", ...corps(0, 0), manaValue: 2 }), 2);
    refuse(g, "p1", { type: "castSpell", cardId: pair } as never);
    refuse(mana(g, { C: 3 }), "p1", { type: "castMorph", cardId: n } as never);
    refuse(mana(g, { G: 4 }), "p1", { type: "castSpell", cardId: n, x: 2 } as never);
    act(mana(g, { G: 3 }), "p1", { type: "castSpell", cardId: n, x: 1 } as never);
    g = lancer(mana(g, { C: 1 }), rituel("Trois", 1), [], {});
    expect(pv(g, "p1")).toBe(41);
    expect(impair).toBeTruthy();
    [g, m] = put(g, "p1", ours("Pair", 2, 2, { manaValue: 2 }), 3);
    [g, n] = put(g, "p1", ours("Impair", 2, 2, { manaValue: 3 }), 2);
    g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "beginCombat");
    g = regler(attaquer(g, { [v]: "p1" }));
    g = advanceUntil(g, (s) => s.turn.step === "declareBlockers");
    refuse(g, "p1", { type: "declareBlockers", blocks: [{ cardId: m, attackerId: v }] } as never);
    act(g, "p1", { type: "declareBlockers", blocks: [{ cardId: n, attackerId: v }] } as never);
  });

  it("Vesuvan Drifter : devient jusqu'à la fin du tour une copie de la carte de créature révélée, avec le vol", () => {
    let g = partie(2), d: string;
    [g, d] = put(g, "p1", real("Vesuvan Drifter", corps(2, 4)));
    [g] = inLibrary(g, "p1", ours("Géant", 7, 7));
    const oui: Choix = (c) => c.options.find((o) => o.id === "oui")?.id ?? conseil(c);
    g = regler(avancer(g, (s) => s.turn.step === "beginCombat", oui), oui);
    expect([nomDe(g, d), ...force(g, d), hasKeyword(g, g.cards[d]!, "Flying")]).toEqual(["Géant", 7, 7, true]);
    g = avancer(g, (s) => s.turn.activePlayerId === "p2");
    expect([nomDe(g, d), ...force(g, d)]).toEqual(["Vesuvan Drifter", 2, 4]);
  });

  it("Space Beleren : chaque créature reçoit un secteur, les adversaires d'abord ; blocage dans le même secteur seulement", () => {
    let g = partie(2), a: string, b1: string, b2: string, s: string;
    [g, a] = put(g, "p1", ours("Attaquant"));
    [g, b1] = put(g, "p2", ours("Même"));
    [g, b2] = put(g, "p2", ours("Autre"), 1);
    [g, s] = inHand(g, "p1", real("Space Beleren", LOYAUTE(5)), 1);
    const ordre: string[] = [];
    const secteurs: Choix = (c) => (/Dans quel secteur/.test(c.what) ? (ordre.push(c.playerId), /Autre/.test(c.what) ? "beta" : "alpha") : conseil(c));
    g = regler(act(g, "p1", { type: "castSpell", cardId: s } as never), secteurs);
    expect(ordre).toEqual(["p2", "p2", "p1"]);
    expect([a, b1, b2].map((id) => g.cards[id]!.secteur)).toEqual(["alpha", "alpha", "beta"]);
    const detruit = structuredClone(g);
    detruit.cards[s]!.counters.loyalty = 5;
    const g5 = regler(activer(detruit, s, 2), selon([/quel secteur/, "alpha"]));
    expect(zones(g5, a, b1, b2)).toEqual(["graveyard", "graveyard", "battlefield"]);
    // Plus de sculpteur d'espace : les désignations sont perdues.
    expect([zone(g5, s), g5.cards[b2]!.secteur ?? null]).toEqual(["graveyard", null]);
    const g1 = regler(activer(g, s, 1), selon([/quel secteur/, "beta"]));
    expect([a, b1, b2].map((id) => g1.cards[id]!.counters["+1/+1"] ?? 0)).toEqual([0, 0, 1]);
    g = regler(activer(g, s, 0));
    g = regler(attaquer(g, { [a]: "p2" }));
    g = advanceUntil(g, (x) => x.turn.step === "declareBlockers");
    refuse(g, "p2", { type: "declareBlockers", blocks: [{ cardId: b2, attackerId: a }] } as never);
    act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: b1, attackerId: a }] } as never);
  });

  it("Space Beleren : le secteur se voit sur la carte, même face cachée chez l'adversaire", () => {
    let g = partie(2), a: string;
    [g, a] = put(g, "p1", ours("Masquée"));
    g = structuredClone(g);
    Object.assign(g.cards[a]!, { secteur: "beta", faceDown: true });
    const vue = (j: string) => viewFor(g, j).players.p1!.zones.battlefield.find((c) => c.instanceId === a)!;
    expect(["p1", "p2"].map((j) => [vue(j).hidden, vue(j).effects?.map((e) => e.badge)])).toEqual([[false, ["Bêta"]], [true, ["Bêta"]]]);
  });

  it("Planeswalker's Mischief : le sort révélé est lancé gratuitement ou revient en main à l'étape de fin", () => {
    let g = partie(2), e: string;
    [g, e] = put(g, "p1", real("Planeswalker's Mischief"));
    g = structuredClone(g);
    for (const id of g.players.p2!.zones.hand) g.cardData[g.cards[id]!.cardId] = { ...rituel("Grâce", 5), id: g.cards[id]!.cardId };
    g = regler(activer(mana(g, { U: 4 }), e, 0, [joueur("p2")]));
    const [x] = Object.keys(g.cards).filter((id) => g.cards[id]!.zone === "exile" && g.cards[id]!.ownerId === "p2");
    expect([main(g, "p2"), nomDe(g, x!)]).toEqual([6, "Grâce"]);
    const lance = regler(act(g, "p1", { type: "castSpell", cardId: x } as never));
    expect([pv(lance, "p1"), zone(lance, x!)]).toEqual([41, "graveyard"]);
    g = avancer(g, (s) => s.turn.activePlayerId === "p2");
    expect(g.players.p2!.zones.hand).toContain(x);
  });

  it("Psychic Battle : la plus grande valeur révélée peut changer les cibles, une égalité ne change rien, pas de boucle", () => {
    const base = (a: number, b: number): [GameState, string, string, string] => {
      let g = partie(2), o1: string, o2: string, m: string;
      [g] = put(g, "p2", real("Psychic Battle"));
      [g, o1] = put(g, "p2", ours("Visé"), 1);
      [g, o2] = put(g, "p1", ours("Autre"));
      [g] = inLibrary(g, "p1", rituel("Haut 1", a));
      [g] = inLibrary(g, "p2", rituel("Haut 2", b));
      [g, m] = inHand(g, "p1", detruire(), 2);
      g = act(g, "p1", { type: "castSpell", cardId: m, targets: [carte(o1)] } as never);
      return [regler(g), o1, o2, m];
    };
    const [egal, e1, e2] = base(3, 3);
    expect(zones(egal, e1, e2)).toEqual(["graveyard", "battlefield"]);
    let [g, o1, o2, m] = base(1, 5);
    expect([g.cards[m]!.newTargets, g.cards[m]!.retargetBy]).toEqual([true, "p2"]);
    g = act(g, "p2", { type: "chooseTargets", cardId: m, targets: [carte(o2)] } as never);
    expect(g.stack).toEqual([m]);
    expect(zones(regler(g), o1, o2)).toEqual(["battlefield", "graveyard"]);
  });

  it("Shared Fate : toute pioche devient l'exil d'une carte adverse, que son exileur peut jouer", () => {
    let g = partie(2), o: string, t: string;
    [g] = put(g, "p1", real("Shared Fate"));
    [g, o] = inLibrary(g, "p2", ours("Volé", 4, 4));
    [g, t] = inLibrary(g, "p1", terrain("Forest"));
    const mains = [main(g, "p1"), main(g, "p2")];
    g = lancer(g, rituel("Cadeau", 0, "Each player draws a card."));
    expect([main(g, "p1"), main(g, "p2")]).toEqual([mains[0]! - 1, mains[1]]);
    expect([zones(g, o, t), g.cards[o]!.faceDown, g.cards[o]!.exiledBy, g.cards[t]!.exiledBy]).toEqual([["exile", "exile"], true, "p1", "p2"]);
    refuse(g, "p1", { type: "playLand", cardId: t } as never);
    g = regler(act(g, "p1", { type: "castSpell", cardId: o } as never));
    expect([zone(g, o), g.cards[o]!.controllerId, force(g, o)]).toEqual(["battlefield", "p1", [4, 4]]);
  });

  it("les cartes de la partie 5f sont gérées", () => {
    const noms = ["Kefka, Dancing Mad", "Locke, Treasure Hunter", "Strago and Relm", "Espers to Magicite", "Rejoin the Fight", "Life of the Party", "Master of Ceremonies", "Zurzoth, Chaos Rider", "Archfiend of Spite", "Chainer, Nightmare Adept", "K'rrik, Son of Yawgmoth", "Boneyard Parley", "From Under the Floorboards", "Hedonist's Trove", "Vesuvan Drifter", "Void Winnower", "Space Beleren", "Planeswalker's Mischief", "Psychic Battle", "Shared Fate"];
    expect(noms.map((n) => [n, cardSupport(real(n)).level])).toEqual(noms.map((n) => [n, "full"]));
    expect(cardSupport(faces("Indulge // Excess", ["{2}{R}", "{1}{R}"])).level).toBe("full");
  });
});
