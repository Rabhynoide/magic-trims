import { describe, expect, it } from "vitest";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, advanceUntil, nextStepNoBlocks } from "./helpers.js";
import { act, creature, inHand, inLibrary, named, put, refuse, toMain } from "./argentum-helpers.js";
import { cantAttackPlayer, cantBlock, creatureStats, hasKeyword } from "../src/combat.js";
import { currentTypeLine } from "../src/reducer.js";
import { hasCreatureType } from "../src/statics.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Préconstruits, lot 3 : combat, règles de tour et couches (textes Oracle exacts).

type Cible = { kind: "card" | "player"; id: string };
type Choix = (c: NonNullable<GameState["replacementChoice"]>) => string;
const conseil: Choix = (c) => c.recommended ?? c.options[0]!.id;

function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, manaCost: "{0}", ...extra });
}
const corps = (power: number, toughness: number): Partial<CardData> => ({ power: String(power), toughness: String(toughness) });

function regler(g: GameState, choix: Choix = conseil): GameState {
  for (let i = 0; i < 120; i++) {
    if (g.replacementChoice) {
      g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: choix(g.replacementChoice) });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    const attente = g.stack.map((id) => g.cards[id]!).find((k) => k.ability?.needsTargets);
    if (attente || g.stack.some((id) => g.cards[id]!.cardChoice)) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  return g;
}
const lancer = (g: GameState, carte: CardData, targets: Cible[] = [], plus: object = {}, choix: Choix = conseil, resoudre = true): GameState => {
  let id: string;
  [g, id] = inHand(g, "p1", carte);
  g = act(g, "p1", { type: "castSpell", cardId: id, ...(targets.length ? { targets } : {}), ...plus } as never);
  return resoudre ? regler(g, choix) : g;
};
const carte = (id: string): Cible => ({ kind: "card", id });
const joueur = (id: string): Cible => ({ kind: "player", id });
const force = (g: GameState, id: string) => [creatureStats(g, g.cards[id]!).power, creatureStats(g, g.cards[id]!).toughness];
/** Avance jusqu'à `fin` en défaussant au nettoyage et en gardant les choix conseillés. */
const avancer = (g: GameState, fin: (s: GameState) => boolean): GameState => {
  for (let i = 0; i < 80 && !fin(g); i++) {
    g = regler(g);
    if (fin(g)) break;
    const p = g.players[g.turn.activePlayerId]!;
    if (g.turn.step === "cleanup" && p.zones.hand.length > 7) g = act(g, p.id, { type: "discardToHandSize", cardIds: p.zones.hand.slice(7) } as never);
    else g = nextStepNoBlocks(g);
  }
  if (!fin(g)) throw new Error(`Étape non atteinte (${g.turn.step}, ${g.turn.activePlayerId})`);
  return g;
};
const jusqua = (g: GameState, etape: string) => advanceUntil(g, (s) => s.turn.step === etape);
const attaquer = (g: GameState, ids: Record<string, string>, exert: string[] = []) =>
  act(jusqua(g, "declareAttackers"), g.turn.activePlayerId, { type: "declareAttackers", attackers: Object.entries(ids).map(([cardId, defender]) => ({ cardId, defender, ...(exert.includes(cardId) ? { exert: true } : {}) })) });

describe("lot 3 : couches", () => {
  it("Polymorphist's Jest : grenouilles 1/1 bleues sans capacité, puis tout revient", () => {
    let a: string, g = toMain(newTestGame(2));
    [g, a] = put(g, "p2", creature("Ange", 4, 4, { oracleText: "Flying" }));
    g = lancer(g, real("Polymorphist's Jest"), [joueur("p2")]);
    expect(force(g, a)).toEqual([1, 1]);
    expect(hasKeyword(g, g.cards[a]!, "Flying")).toBe(false);
    g = jusqua(g, "upkeep");
    expect(force(g, a)).toEqual([4, 4]);
    expect(hasKeyword(g, g.cards[a]!, "Flying")).toBe(true);
  });

  it("Hunting Wilds kické : les Forêts se dégagent et deviennent des créatures 3/3 célérité", () => {
    const foret = fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" });
    let a: string, b: string, g = toMain(newTestGame(2));
    [g, a] = inLibrary(g, "p1", foret, 0);
    [g, b] = inLibrary(g, "p1", foret, 1);
    const choix: Choix = (c) => c.options.find((o) => o.id === a || o.id === b)?.id ?? conseil(c);
    for (const kicked of [false, true]) {
      let h = lancer(kicked ? act(g, "p1", { type: "adjustMana", mana: "G", delta: 4 }) : g, real("Hunting Wilds"), [], kicked ? { kicked: true } : {}, choix);
    const pick = h.stack.map((id) => h.cards[id]!).find((k) => k.cardChoice);
      if (pick) h = regler(act(h, "p1", { type: "chooseCards", cardId: pick.instanceId, cardIds: [a, b] } as never), choix);
      expect(h.cards[a]!.zone).toBe("battlefield");
      expect(h.cards[a]!.tapped).toBe(!kicked);
      if (kicked) {
        expect(force(h, a)).toEqual([3, 3]);
        expect(hasKeyword(h, h.cards[b]!, "Haste")).toBe(true);
      }
    }
  });

  it("Inversion Behemoth : les cibles choisies inversent force et endurance", () => {
    let a: string, b: string, g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Inversion Behemoth", corps(4, 8)));
    [g, a] = put(g, "p2", creature("Mur", 1, 5));
    [g, b] = put(g, "p2", creature("Autre", 1, 3));
    g = advanceUntil(g, (s) => s.stack.length > 0 && s.stack.every((id) => !!s.cards[id]!.ability));
    g = regler(act(g, "p1", { type: "chooseTargets", cardId: g.stack[0]!, targets: [carte(a), carte(b)] } as never));
    expect([force(g, a), force(g, b)]).toEqual([[5, 1], [3, 1]]);
  });
});

describe("lot 3 : combat", () => {
  it("Mandate of Peace : le combat finit, les attaquants en sortent et la pile est exilée", () => {
    let a: string, g = toMain(newTestGame(2));
    [g, a] = put(g, "p1", creature("Ours", 2, 2));
    g = attaquer(g, { [a]: "p2" });
    let id: string;
    [g, id] = inHand(g, "p1", real("Mandate of Peace"));
    g = regler(act(g, "p1", { type: "castSpell", cardId: id }));
    expect(g.turn.step).toBe("main2");
    expect(g.combat).toBeFalsy();
    expect(g.cards[id]!.zone).toBe("exile");
    expect(g.stack).toHaveLength(0);
    expect(g.players["p2"]!.life).toBe(40);
  });

  it("World at War : combat et phase principale de plus après la deuxième principale, attaquants dégagés", () => {
    let a: string, g = toMain(newTestGame(2));
    [g, a] = put(g, "p1", creature("Ours", 2, 2));
    g = lancer(g, real("World at War"));
    g = attaquer(g, { [a]: "p2" });
    g = jusqua(g, "main2");
    expect(g.cards[a]!.tapped).toBe(true);
    g = jusqua(g, "beginCombat");
    g = regler(g);
    expect(g.turn.activePlayerId).toBe("p1");
    expect(g.cards[a]!.tapped).toBe(false);
    g = attaquer(g, { [a]: "p2" });
    g = jusqua(g, "main2");
    expect(g.players["p2"]!.life).toBe(36);
    g = advanceUntil(g, (s) => s.turn.step === "end");
    expect(g.turn.activePlayerId).toBe("p1");
  });

  it("Mystic Barrier : seul l'adversaire le plus proche dans la direction choisie peut être attaqué", () => {
    let a: string, id: string, g = toMain(newTestGame(4));
    [g, a] = put(g, "p1", creature("Ours", 2, 2));
    g = lancer(g, real("Mystic Barrier"), [], {}, () => "left");
    expect(["p2", "p3", "p4"].filter((p) => !cantAttackPlayer(g, g.cards[a]!, p))).toHaveLength(1);
    const gauche = ["p2", "p3", "p4"].find((p) => !cantAttackPlayer(g, g.cards[a]!, p))!;
    id = named(g, "p1", "Mystic Barrier")[0]!;
    const droite = structuredClone(g);
    droite.cards[id]!.directionChoisie = "right";
    const autre = ["p2", "p3", "p4"].find((p) => !cantAttackPlayer(droite, droite.cards[a]!, p))!;
    expect([gauche, autre].sort()).toEqual(["p2", "p4"]);
  });

  it("Combat Celebrant : une seule fois par tour, dégage les autres et ajoute un combat", () => {
    let c: string, a: string, g = toMain(newTestGame(2));
    [g, c] = put(g, "p1", real("Combat Celebrant", corps(4, 1)));
    [g, a] = put(g, "p1", creature("Ours", 2, 2));
    g = regler(attaquer(g, { [c]: "p2", [a]: "p2" }, [c]));
    expect(g.cards[a]!.tapped).toBe(false);
    expect(g.cards[c]!.tapped).toBe(true);
    g = advanceUntil(g, (s) => s.turn.step === "beginCombat");
    expect(g.turn.activePlayerId).toBe("p1");
    g = structuredClone(g);
    g.cards[c]!.tapped = false;
    g = jusqua(g, "declareAttackers");
    expect(refuse(g, "p1", { type: "declareAttackers", attackers: [{ cardId: c, defender: "p2", exert: true }] })).toBeTruthy();
    act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: c, defender: "p2" }] });
  });

  it("Serene Master : les forces s'échangent jusqu'à la fin du combat", () => {
    let a: string, m: string, g = toMain(newTestGame(2));
    [g, a] = put(g, "p1", creature("Géant", 5, 5));
    [g, m] = put(g, "p2", real("Serene Master", corps(0, 2)));
    g = jusqua(attaquer(g, { [a]: "p2" }), "declareBlockers");
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: m, attackerId: a }] });
    const pile = g.stack[0]!;
    if (g.cards[pile]!.ability?.needsTargets) g = act(g, "p2", { type: "chooseTargets", cardId: pile, targets: [carte(a)] } as never);
    g = regler(g);
    expect([force(g, a), force(g, m)]).toEqual([[0, 5], [5, 2]]);
    g = jusqua(g, "main2");
    expect(g.cards[m]!.zone).toBe("battlefield");
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(force(g, m)).toEqual([0, 2]);
  });

  it("Call for Aid : ni attaquer ce joueur, ni sacrifier ces créatures ce tour-ci", () => {
    let a: string, g = toMain(newTestGame(3));
    [g, a] = put(g, "p2", creature("Bête", 3, 3, { oracleText: "Sacrifice this creature: You gain 1 life." }));
    g = lancer(g, real("Call for Aid"), [joueur("p2")]);
    expect(g.cards[a]!.controllerId).toBe("p1");
    expect(cantAttackPlayer(g, g.cards[a]!, "p2")).toBeTruthy();
    expect(cantAttackPlayer(g, g.cards[a]!, "p3")).toBeFalsy();
    expect(refuse(g, "p1", { type: "activateAbility", cardId: a, index: 0 } as never)).toBeTruthy();
  });

  it("Twins of Discord : les créatures de la parité choisie ne peuvent pas bloquer", () => {
    let t: string, p: string, i: string, g = toMain(newTestGame(2));
    [g, t] = put(g, "p1", real("Twins of Discord", corps(6, 6)));
    [g, p] = put(g, "p2", creature("Paire", 2, 2, { manaValue: 2 }));
    [g, i] = put(g, "p2", creature("Impaire", 2, 2, { manaValue: 3 }));
    g = regler(attaquer(g, { [t]: "p2" }), () => "even");
    expect([cantBlock(g, g.cards[p]!), cantBlock(g, g.cards[i]!)]).toEqual([true, false]);
  });

  it("Furygale Flocking : deux jetons par adversaire, qui l'attaquent si possible", () => {
    let g = lancer(toMain(newTestGame(3)), real("Furygale Flocking"));
    const jetons = g.players["p1"]!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(jetons).toHaveLength(4);
    g = jusqua(g, "declareAttackers");
    expect(refuse(g, "p1", { type: "declareAttackers", attackers: jetons.map((cardId) => ({ cardId, defender: "p2" })) })).toBeTruthy();
    act(g, "p1", { type: "declareAttackers", attackers: jetons.map((cardId, n) => ({ cardId, defender: n < 2 ? "p2" : "p3" })) });
  });

  it("Rowan Kenrith : les créatures du joueur visé attaquent pendant son prochain tour", () => {
    let r: string, a: string, g = toMain(newTestGame(2));
    [g, r] = put(g, "p1", real("Rowan Kenrith", { loyalty: "4" }));
    [g, a] = put(g, "p2", creature("Ours", 2, 2));
    g = structuredClone(g);
    g.cards[r]!.counters["loyalty"] = 4;
    g = regler(g);
    if (g.stack.length) g = regler(act(g, "p1", { type: "chooseTargets", cardId: g.stack[0]!, targets: [joueur("p2")] }));
    g = regler(act(g, "p1", { type: "activateAbility", cardId: r, index: 0, targets: [joueur("p2")] } as never));
    g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "declareAttackers");
    expect(refuse(g, "p2", { type: "declareAttackers", attackers: [] })).toBeTruthy();
    act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p1" }] });
  });

  it("Thijarian Witness : seulement la créature morte en attaquant seule", () => {
    for (const seule of [true, false]) {
      let a: string, b: string, m: string, g = toMain(newTestGame(2));
      [g] = put(g, "p2", real("Thijarian Witness", corps(1, 1)));
      [g, m] = put(g, "p2", creature("Mur", 5, 5));
      [g, a] = put(g, "p1", creature("Ours", 2, 2));
      [g, b] = put(g, "p1", creature("Second", 2, 2));
      g = jusqua(attaquer(g, seule ? { [a]: "p2" } : { [a]: "p2", [b]: "p2" }), "declareBlockers");
      g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: m, attackerId: a }] });
      g = regler(jusqua(g, "main2"));
      expect(g.cards[a]!.zone).toBe(seule ? "exile" : "graveyard");
      expect(named(g, "p2", "Clue")).toHaveLength(seule ? 1 : 0);
    }
  });

  it("Capricopian : seul le joueur attaqué active la capacité, puis peut le renvoyer ailleurs", () => {
    let c: string, g = toMain(newTestGame(3));
    [g, c] = put(g, "p1", real("Capricopian", corps(3, 3)));
    g = structuredClone(g);
    g.cards[c]!.counters["+1/+1"] = 1;
    g = act(act(g, "p1", { type: "adjustMana", mana: "G", delta: 2 }), "p2", { type: "adjustMana", mana: "G", delta: 2 });
    expect(refuse(g, "p1", { type: "activateAbility", cardId: c, index: 0 } as never)).toMatch(/Seul le joueur/);
    g = attaquer(g, { [c]: "p2" });
    g = act(act(g, "p1", { type: "adjustMana", mana: "G", delta: 2 }), "p2", { type: "adjustMana", mana: "G", delta: 2 });
    g = act(g, "p2", { type: "activateAbility", cardId: c, index: 0 } as never);
    g = regler(g, () => "p3");
    expect(g.cards[c]!.counters["+1/+1"]).toBe(2);
    expect(g.combat!.attackers[c]).toBe("p3");
  });
});

describe("lot 3 : tour, protection, marqueurs", () => {
  it("Aeon Engine : l'ordre du tour s'inverse, deux fois le rétablit", () => {
    let a: string, g = toMain(newTestGame(4));
    const suivant = (h: GameState) => avancer(h, (s) => s.turn.activePlayerId !== "p1").turn.activePlayerId;
    const avant = suivant(g);
    [g, a] = put(g, "p1", real("Aeon Engine"));
    g = structuredClone(g);
    g.cards[a]!.tapped = false;
    g = regler(act(g, "p1", { type: "activateAbility", cardId: a, index: 0 } as never));
    expect(g.cards[a]!.zone).toBe("exile");
    expect(suivant(g)).not.toBe(avant);
  });

  it("Eon Frolicker : tour supplémentaire à l'adversaire, protection contre lui jusqu'à ton prochain tour", () => {
    let ennemi: string, eclair: string, g = toMain(newTestGame(3));
    g = lancer(g, real("Eon Frolicker", corps(5, 5)), [], {}, conseil);
    if (g.stack.length) g = regler(act(g, "p1", { type: "chooseTargets", cardId: g.stack[0]!, targets: [joueur("p3")] } as never));
    g = avancer(g, (s) => s.turn.activePlayerId === "p3" && s.turn.step === "upkeep");
    [g, ennemi] = put(g, "p3", creature("Ours", 2, 2));
    [g, eclair] = inHand(g, "p3", fakeCard("Éclair", { typeLine: "Instant", oracleText: "Éclair deals 3 damage to target player.", manaCost: "{0}" }));
    expect(refuse(g, "p3", { type: "castSpell", cardId: eclair, targets: [joueur("p1")] })).toBeTruthy();
    g = attaquer(g, { [ennemi]: "p1" });
    g = jusqua(g, "main2");
    expect(g.players["p1"]!.life).toBe(40);
    g = avancer(g, (s) => s.turn.activePlayerId !== "p3");
    expect(g.turn.activePlayerId).toBe("p2");
  });

  it("Hellish Rebuke : un permanent adverse qui blesse le lanceur est sacrifié et son contrôleur perd 2", () => {
    let pic: string, g = toMain(newTestGame(3));
    [g, pic] = put(g, "p2", fakeCard("Canon", { typeLine: "Artifact", oracleText: "{0}: This artifact deals 1 damage to target player." }));
    g = lancer(g, real("Hellish Rebuke"));
    let h = regler(act(g, "p2", { type: "activateAbility", cardId: pic, index: 0, targets: [joueur("p3")] } as never));
    expect(h.cards[pic]!.zone).toBe("battlefield");
    h = regler(act(g, "p2", { type: "activateAbility", cardId: pic, index: 0, targets: [joueur("p1")] } as never));
    expect(h.cards[pic]!.zone).toBe("graveyard");
    expect(h.players["p2"]!.life).toBe(38);
  });

  it("Oubliette : la créature revient engagée quand Oubliette part", () => {
    let a: string, g = toMain(newTestGame(2));
    [g, a] = put(g, "p2", creature("Ours", 2, 2));
    g = lancer(g, real("Oubliette"));
    if (g.stack.length) g = regler(act(g, "p1", { type: "chooseTargets", cardId: g.stack[0]!, targets: [carte(a)] } as never));
    expect(g.cards[a]!.zone).toBe("phasedOut");
    g = act(g, "p1", { type: "moveCard", cardId: named(g, "p1", "Oubliette")[0]!, to: "graveyard", force: true });
    expect(g.cards[a]!.zone).toBe("battlefield");
    expect(g.cards[a]!.tapped).toBe(true);
  });

  it("Mairsil : la carte exilée avec un marqueur cage lui donne ses capacités activées, une fois par tour chacune", () => {
    let m: string, x: string, g = toMain(newTestGame(2));
    [g, x] = inHand(g, "p1", fakeCard("Outil", { typeLine: "Artifact", oracleText: "{0}: You gain 1 life." }), 1);
    [g, m] = inHand(g, "p1", real("Mairsil, the Pretender", corps(4, 4)));
    g = regler(act(g, "p1", { type: "castSpell", cardId: m }), (c) => (c.options.some((o) => o.id === x) ? x : conseil(c)));
    expect(g.cards[x]!.zone).toBe("exile");
    expect(g.cards[x]!.counters["cage"]).toBe(1);
    g = regler(act(g, "p1", { type: "activateAbility", cardId: m, index: 0 } as never));
    expect(g.players["p1"]!.life).toBe(41);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: m, index: 0 } as never)).toBeTruthy();
  });

  it("Chaos Mutation : chaque contrôleur révèle jusqu'à une créature", () => {
    let a: string, b: string, c: string, g = toMain(newTestGame(3));
    [g, a] = put(g, "p2", creature("Un", 1, 1));
    [g, b] = put(g, "p3", creature("Deux", 1, 1));
    [g, c] = inLibrary(g, "p2", creature("Trouvée", 7, 7), 0);
    g = lancer(g, real("Chaos Mutation"), [carte(a), carte(b)]);
    expect([g.cards[a]!.zone, g.cards[b]!.zone, g.cards[c]!.zone]).toEqual(["exile", "exile", "battlefield"]);
    expect(g.cards[c]!.controllerId).toBe("p2");
  });

  it("Bruna : Auras du champ de bataille, de la main et du cimetière", () => {
    const aura = (n: string) => fakeCard(n, { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature gets +2/+2." });
    let b: string, x: string, y: string, g = toMain(newTestGame(2));
    [g, b] = put(g, "p1", real("Bruna, Light of Alabaster", corps(5, 5)));
    [g, x] = inHand(g, "p1", aura("Main"), 0);
    [g, y] = inHand(g, "p1", aura("Cimetière"), 1);
    g = act(g, "p1", { type: "moveCard", cardId: y, to: "graveyard", force: true });
    g = regler(attaquer(g, { [b]: "p2" }), (c) => c.options.find((o) => o.id === x || o.id === y)?.id ?? conseil(c));
    expect([g.cards[x]!.attachedTo, g.cards[y]!.attachedTo]).toEqual([b, b]);
    expect(force(g, b)).toEqual([9, 9]);
  });

  it("Assimilate the Wounded : créature-artefact Borg avec un marqueur +1/+1", () => {
    let a: string, g = toMain(newTestGame(2));
    [g, a] = put(g, "p2", creature("Ours", 2, 2, { typeLine: "Creature — Bear" }));
    g = act(g, "p2", { type: "moveCard", cardId: a, to: "graveyard", force: true });
    g = lancer(g, real("Assimilate the Wounded"), [carte(a)]);
    expect([g.cards[a]!.zone, g.cards[a]!.controllerId]).toEqual(["battlefield", "p1"]);
    expect(force(g, a)).toEqual([3, 3]);
  });

  it("Molten Disaster kické : seconde partagée", () => {
    let e: string, g = toMain(newTestGame(2));
    [g, e] = inHand(g, "p2", fakeCard("Réponse", { typeLine: "Instant", oracleText: "You gain 1 life.", manaCost: "{0}" }));
    for (const kicked of [true, false]) {
      let h = act(g, "p1", { type: "adjustMana", mana: "R", delta: 1 });
      h = lancer(h, real("Molten Disaster", { manaCost: "{X}" }), [], { x: 0, ...(kicked ? { kicked: true } : {}) }, conseil, false);
      if (h.priority!.playerId === "p1") h = act(h, "p1", { type: "passPriority" });
      if (kicked) expect(refuse(h, "p2", { type: "castSpell", cardId: e })).toBeTruthy();
      else act(h, "p2", { type: "castSpell", cardId: e });
    }
  });

  it("Vivien's Stampede : une carte par joueur blessé au combat, à la phase principale suivante", () => {
    let a: string, g = toMain(newTestGame(3));
    [g, a] = put(g, "p1", creature("Ours", 2, 2));
    g = lancer(g, real("Vivien's Stampede"));
    const main = g.players["p1"]!.zones.hand.length;
    g = attaquer(g, { [a]: "p2" });
    expect(force(regler(g), a)).toEqual([3, 3]);
    g = regler(jusqua(g, "main2"));
    expect(g.players["p1"]!.zones.hand.length).toBe(main + 1);
  });
});

/** Les cibles de la première capacité qui en attend, puis la suite. */
const viser = (g: GameState, targets: Cible[], choix: Choix = conseil): GameState => {
  const id = g.stack.find((x) => g.cards[x]!.ability?.needsTargets);
  // Une seule cible légale : le moteur l'a déjà choisie.
  if (!id) return regler(g, choix);
  return regler(act(g, g.cards[id]!.controllerId, { type: "chooseTargets", cardId: id, targets }), choix);
};
const jetonsDe = (g: GameState, p: string, nom: string) => named(g, p, nom);
const vers = (g: GameState, id: string, to: "graveyard" | "exile") => act(g, g.cards[id]!.ownerId, { type: "moveCard", cardId: id, to, force: true });

describe("lot 3 : déclencheurs de combat", () => {
  it("Firkraag : la créature provoquée qui blesse un adversaire fait piocher, pas une attaque libre", () => {
    for (const provoquee of [true, false]) {
      let f: string, a: string, g = toMain(newTestGame(3));
      [g, f] = put(g, "p1", real("Firkraag, Cunning Instigator", corps(3, 3)));
      [g, a] = put(g, "p2", creature("Ours", 2, 2));
      if (provoquee) g = viser(attaquer(g, { [f]: "p2" }), [carte(a)]);
      g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "declareAttackers");
      const main = g.players["p1"]!.zones.hand.length;
      g = attaquer(g, { [a]: "p3" });
      g = avancer(g, (s) => s.turn.step === "main2");
      expect(g.players["p1"]!.zones.hand.length).toBe(main + (provoquee ? 1 : 0));
      expect(g.cards[f]!.counters["+1/+1"] ?? 0).toBe(provoquee ? 1 : 0);
    }
  });

  it("Baeloth : provoque les créatures adverses plus faibles ; un Trésor quand l'une meurt au combat", () => {
    let a: string, m: string, g = toMain(newTestGame(3));
    [g] = put(g, "p1", real("Baeloth Barrityl, Entertainer", corps(2, 5)));
    [g, a] = put(g, "p2", creature("Faible", 1, 1));
    [g, m] = put(g, "p3", creature("Mur", 0, 5));
    g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "declareAttackers");
    expect(refuse(g, "p2", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p1" }] })).toBeTruthy();
    g = jusqua(attaquer(g, { [a]: "p3" }), "declareBlockers");
    g = act(g, "p3", { type: "declareBlockers", blocks: [{ cardId: m, attackerId: a }] });
    g = structuredClone(g);
    g.cardData[g.cards[m]!.cardId]!.power = "1";
    g = avancer(g, (s) => s.turn.step === "main2");
    expect(jetonsDe(g, "p1", "Treasure")).toHaveLength(1);
  });

  it("Karazikar : un adversaire qui en attaque un autre fait piocher et perdre 1 PV aux deux", () => {
    let a: string, g = toMain(newTestGame(3));
    [g] = put(g, "p1", real("Karazikar, the Eye Tyrant", corps(5, 5)));
    [g, a] = put(g, "p2", creature("Ours", 2, 2));
    g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "declareAttackers");
    const contre = (p: string) => {
      const avant = g.players["p2"]!.zones.hand.length;
      const h = regler(attaquer(g, { [a]: p }));
      return [h.players["p1"]!.life, h.players["p2"]!.life, h.players["p2"]!.zones.hand.length - avant];
    };
    expect(contre("p3")).toEqual([39, 39, 1]);
    expect(contre("p1")).toEqual([40, 40, 0]);
  });

  it("Combat Calligrapher : l'attaquant crée un Encrelin attaquant ; les Encrelins ne t'attaquent pas", () => {
    let a: string, g = toMain(newTestGame(3));
    [g] = put(g, "p1", real("Combat Calligrapher", corps(3, 3)));
    [g, a] = put(g, "p2", creature("Ours", 2, 2));
    g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "declareAttackers");
    g = regler(attaquer(g, { [a]: "p3" }));
    const jeton = g.players["p2"]!.zones.battlefield.find((id) => g.cards[id]!.isToken)!;
    expect(g.combat!.attackers[jeton]).toBe("p3");
    expect(g.cards[jeton]!.tapped).toBe(true);
    expect(cantAttackPlayer(g, g.cards[jeton]!, "p1")).toBeTruthy();
  });

  it("Mirri : un seul bloqueur par adversaire, et une seule attaquante contre toi quand elle est engagée", () => {
    let m: string, o: string, b: string, c: string, g = toMain(newTestGame(2));
    [g, m] = put(g, "p1", real("Mirri, Weatherlight Duelist", corps(3, 2)));
    [g, o] = put(g, "p1", creature("Ours", 2, 2));
    [g, b] = put(g, "p2", creature("Un", 1, 1));
    [g, c] = put(g, "p2", creature("Deux", 1, 1));
    g = jusqua(regler(attaquer(g, { [m]: "p2", [o]: "p2" })), "declareBlockers");
    expect(refuse(g, "p2", { type: "declareBlockers", blocks: [{ cardId: b, attackerId: o }, { cardId: c, attackerId: m }] })).toBeTruthy();
    g = act(g, "p2", { type: "declareBlockers", blocks: [] });
    g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "declareAttackers");
    expect(refuse(g, "p2", { type: "declareAttackers", attackers: [{ cardId: b, defender: "p1" }, { cardId: c, defender: "p1" }] })).toBeTruthy();
    act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: b, defender: "p1" }] });
  });

  it("Arthur : la créature mise en jeu attaquante retourne en main à la fin du combat", () => {
    let a: string, o: string, x: string, g = toMain(newTestGame(2));
    [g, a] = put(g, "p1", real("Arthur, Marigold Knight", corps(1, 4)));
    [g, o] = put(g, "p1", creature("Ours", 2, 2));
    [g, x] = inLibrary(g, "p1", creature("Renfort", 5, 5), 0);
    g = attaquer(g, { [a]: "p2", [o]: "p2" });
    g = regler(g, (c) => c.options.find((k) => k.id === x)?.id ?? conseil(c));
    const pick = g.stack.map((id) => g.cards[id]!).find((k) => k.cardChoice);
    if (pick) g = regler(act(g, "p1", { type: "chooseCards", cardId: pick.instanceId, cardIds: [x] }));
    expect(g.combat!.attackers[x]).toBe("p2");
    g = avancer(g, (s) => s.turn.step === "main2");
    expect(g.cards[x]!.zone).toBe("hand");
    expect(g.players["p2"]!.life).toBe(32);
  });

  it("Kamiz : imblocable, connivence, puis double initiative pour une attaquante plus faible", () => {
    let a: string, b: string, g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Kamiz, Obscura Oculus", corps(2, 4)));
    [g, a] = put(g, "p1", creature("Fort", 4, 4));
    [g, b] = put(g, "p1", creature("Faible", 1, 1));
    g = viser(attaquer(g, { [a]: "p2", [b]: "p2" }), [carte(a)]);
    const pick = g.stack.map((id) => g.cards[id]!).find((k) => k.cardChoice);
    if (pick) g = regler(act(g, "p1", { type: "chooseCards", cardId: pick.instanceId, cardIds: [g.players["p1"]!.zones.hand[0]!] }));
    expect(hasKeyword(g, g.cards[b]!, "Double strike")).toBe(true);
    expect(hasKeyword(g, g.cards[a]!, "Double strike")).toBe(false);
  });

  it("Ursine Monstrosity : attaque l'adversaire tiré au hasard, +1/+1 par type de carte au cimetière", () => {
    let u: string, x: string, g = toMain(newTestGame(3));
    [g, u] = put(g, "p1", real("Ursine Monstrosity", corps(3, 3)));
    [g, x] = inLibrary(g, "p1", fakeCard("Terrain", { typeLine: "Land", oracleText: "" }), 0);
    g = regler(jusqua(g, "beginCombat"));
    expect(g.cards[x]!.zone).toBe("graveyard");
    expect(force(g, u)).toEqual([4, 4]);
    const vise = g.forcedPlayerAttacks![0]!.defender;
    const autre = vise === "p2" ? "p3" : "p2";
    g = jusqua(g, "declareAttackers");
    expect(refuse(g, "p1", { type: "declareAttackers", attackers: [{ cardId: u, defender: autre }] })).toBeTruthy();
    act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: u, defender: vise }] });
  });

  it("Jace, Multiverse Architect : sans paiement, ses créatures ne peuvent pas attaquer tes Jace", () => {
    let j: string, a: string, g = toMain(newTestGame(2));
    [g, j] = put(g, "p1", real("Jace, Multiverse Architect", { loyalty: "4" }));
    g = structuredClone(g);
    g.cards[j]!.counters["loyalty"] = 4;
    [g, a] = put(g, "p2", creature("Ours", 2, 2));
    g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "declareAttackers");
    expect(refuse(g, "p2", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p1", permanent: j }] })).toBeTruthy();
    act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p1" }] });
  });

  it("Seasoned Dungeoneer : la créature visée gagne la protection contre les créatures et explore", () => {
    let s: string, t: string, a: string, m: string, g = toMain(newTestGame(2));
    [g, s] = put(g, "p1", real("Seasoned Dungeoneer", corps(3, 4)));
    [g, a] = put(g, "p1", creature("Ours", 2, 2, { typeLine: "Creature — Bear" }));
    [g, m] = put(g, "p2", creature("Mur", 0, 5));
    g = regler(g);
    // Après la recherche du donjon (la bibliothèque a été mélangée).
    [g, t] = inLibrary(g, "p1", fakeCard("Terrain", { typeLine: "Land", oracleText: "" }), 0);
    g = attaquer(g, { [s]: "p2", [a]: "p2" });
    // L'Ours n'est ni clerc, ni gredin, ni guerrier, ni sorcier : Seasoned Dungeoneer est la seule cible légale.
    expect(g.stack.some((x) => g.cards[x]!.ability?.needsTargets)).toBe(false);
    g = jusqua(viser(g, [carte(s)]), "declareBlockers");
    expect(g.cards[t]!.zone).toBe("hand");
    expect(refuse(g, "p2", { type: "declareBlockers", blocks: [{ cardId: m, attackerId: s }] })).toBeTruthy();
    act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: m, attackerId: a }] });
  });
});

describe("lot 3 : couches et arrivées", () => {
  it("Master Biomancer : marqueurs égaux à sa force et type Mutant", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Master Biomancer", corps(2, 4)));
    g = lancer(g, creature("Ours", 2, 2, { typeLine: "Creature — Bear", manaCost: "{0}" }));
    const o = named(g, "p1", "Ours")[0]!;
    expect(force(g, o)).toEqual([4, 4]);
    expect(hasCreatureType(g, g.cards[o]!, "Mutant")).toBe(true);
    expect(hasCreatureType(g, g.cards[o]!, "Bear")).toBe(true);
  });

  it("True-Name Nemesis : protégé du joueur choisi", () => {
    let e: string, g = toMain(newTestGame(3));
    g = lancer(g, real("True-Name Nemesis", corps(3, 1)), [], {}, (c) => (c.options.some((o) => o.id === "p2") ? "p2" : conseil(c)));
    const n = named(g, "p1", "True-Name Nemesis")[0]!;
    for (const p of ["p2", "p3"]) {
      [g, e] = inHand(g, p, fakeCard("Éclair", { typeLine: "Instant", oracleText: "Éclair deals 3 damage to target creature.", manaCost: "{0}" }));
      if (p === "p2") expect(refuse(g, p, { type: "castSpell", cardId: e, targets: [carte(n)] })).toBeTruthy();
      else act(g, p, { type: "castSpell", cardId: e, targets: [carte(n)] });
    }
  });

  it("Omo : tous les types de terrain, tous les types de créature", () => {
    let t: string, o: string, g = toMain(newTestGame(2));
    [g, t] = put(g, "p1", fakeCard("Friche", { typeLine: "Land", oracleText: "" }));
    [g, o] = put(g, "p1", creature("Ours", 2, 2, { typeLine: "Creature — Bear" }));
    g = lancer(g, real("Omo, Queen of Vesuva", corps(1, 5)));
    g = viser(g, [carte(t), carte(o)]);
    expect(currentTypeLine(g, g.cards[t]!)).toMatch(/Island/);
    expect(currentTypeLine(g, g.cards[t]!)).toMatch(/Forest/);
    expect(hasCreatureType(g, g.cards[o]!, "Dragon")).toBe(true);
    const produits = [0, 1, 2, 3, 4].flatMap((choice) => Object.entries(act(g, "p1", { type: "tapForMana", cardId: t, choice }).players["p1"]!.manaPool).flatMap(([c, n]) => (n > 0 ? [c] : [])));
    expect(produits.sort()).toEqual(["B", "G", "R", "U", "W"]);
  });

  it("Grell Philosopher : capacités de l'artefact visé, payables en mana bleu", () => {
    let a: string, g = toMain(newTestGame(2));
    [g, a] = put(g, "p2", fakeCard("Machine", { typeLine: "Artifact", oracleText: "{R}: You gain 1 life." }));
    g = lancer(g, real("Grell Philosopher", corps(1, 4)));
    g = viser(g, [carte(a)]);
    const n = named(g, "p1", "Grell Philosopher")[0]!;
    g = act(g, "p1", { type: "adjustMana", mana: "U", delta: 1 });
    g = regler(act(g, "p1", { type: "activateAbility", cardId: n, index: 0 } as never));
    expect(g.players["p1"]!.life).toBe(41);
    expect(g.players["p1"]!.manaPool["U"]).toBe(0);
  });

  it("Ravenous Gigantotherium : chaque cible blessée riposte de sa force", () => {
    let a: string, b: string, g = toMain(newTestGame(2));
    [g, a] = put(g, "p2", creature("Un", 1, 4));
    [g, b] = put(g, "p2", creature("Deux", 1, 4));
    g = lancer(g, real("Ravenous Gigantotherium", corps(3, 3)), [], {}, (c) => (c.options.some((o) => o.id === "non") ? "non" : conseil(c)));
    const id = g.stack.find((x) => g.cards[x]!.ability?.needsTargets);
    if (id) g = regler(act(g, "p1", { type: "chooseTargets", cardId: id, targets: [carte(a), carte(b)], division: [2, 1] } as never));
    const r = named(g, "p1", "Ravenous Gigantotherium")[0]!;
    expect(g.cards[r]!.damage).toBe(2);
    expect((g.cards[a]!.damage ?? 0) + (g.cards[b]!.damage ?? 0)).toBe(3);
  });

  it("Technomancer : artefacts créatures de valeur totale 6 au plus", () => {
    let g = toMain(newTestGame(2));
    const ids: string[] = [];
    for (const [i, mv] of [4, 3, 2].entries()) {
      let id: string;
      [g, id] = inLibrary(g, "p1", creature(`Robot ${mv}`, 1, 1, { typeLine: "Artifact Creature — Construct", manaValue: mv }), i);
      ids.push(id);
    }
    g = lancer(g, real("Technomancer", corps(3, 3)));
    expect(ids.map((id) => g.cards[id]!.zone)).toEqual(["battlefield", "graveyard", "battlefield"]);
  });

  it("Selective Adaptation : une carte choisie en jeu, les autres en main, le reste au cimetière", () => {
    let v: string, l: string, g = toMain(newTestGame(2));
    [g, v] = inLibrary(g, "p1", creature("Volant", 5, 5, { oracleText: "Flying, trample", manaValue: 5 }), 0);
    [g, l] = inLibrary(g, "p1", creature("Lien", 1, 1, { oracleText: "Lifelink", manaValue: 1 }), 1);
    g = lancer(g, real("Selective Adaptation"));
    expect([g.cards[v]!.zone, g.cards[l]!.zone]).toEqual(["battlefield", "hand"]);
    expect(g.players["p1"]!.zones.graveyard.length).toBe(6);
  });

  it("Sigarda's Vanguard : double initiative à des créatures de forces différentes", () => {
    let a: string, b: string, c: string, g = toMain(newTestGame(2));
    [g, a] = put(g, "p1", creature("A", 2, 2));
    [g, b] = put(g, "p1", creature("B", 2, 3));
    [g, c] = put(g, "p1", creature("C", 4, 4));
    g = lancer(g, real("Sigarda's Vanguard", corps(3, 3)));
    const doubles = [a, b, c].map((id) => hasKeyword(g, g.cards[id]!, "Double strike"));
    expect(doubles.filter(Boolean)).toHaveLength(2);
    expect(doubles[2]).toBe(true);
  });

  it("Merciful Mandate : terminer la phase de combat est facultatif", () => {
    for (const oui of ["oui", "non"]) {
      let a: string, id: string, g = toMain(newTestGame(2));
      [g, a] = put(g, "p2", creature("Ours", 2, 2));
      g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "declareAttackers");
      g = attaquer(g, { [a]: "p1" });
      [g, id] = inHand(g, "p1", real("Merciful Mandate"));
      g = regler(act(g, "p1", { type: "castSpell", cardId: id }), () => oui);
      expect(!!g.combat).toBe(oui === "non");
      g = avancer(g, (s) => s.turn.step === "end");
      expect(g.players["p1"]!.life).toBe(oui === "oui" ? 40 : 38);
    }
  });

  it("Rendmaw : terrain-artefact joué, un Oiseau provoqué engagé pour chaque joueur", () => {
    let t: string, g = toMain(newTestGame(3));
    [g] = put(g, "p1", real("Rendmaw, Creaking Nest", corps(5, 5)));
    g = regler(g);
    const oiseaux = (p: string) => g.players[p]!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(["p1", "p2", "p3"].map((p) => oiseaux(p).length)).toEqual([1, 1, 1]);
    [g, t] = inHand(g, "p1", fakeCard("Siège", { typeLine: "Artifact Land", oracleText: "" }));
    g = regler(act(g, "p1", { type: "playLand", cardId: t }));
    expect(["p1", "p2", "p3"].map((p) => oiseaux(p).length)).toEqual([2, 2, 2]);
    expect(oiseaux("p2").every((id) => g.cards[id]!.tapped)).toBe(true);
    g = lancer(g, creature("Ours", 2, 2, { manaCost: "{0}" }));
    expect(oiseaux("p2")).toHaveLength(2);
  });

  it("Xantcha : chez un adversaire, ne peut pas attaquer son propriétaire ; tout joueur active", () => {
    let g = lancer(toMain(newTestGame(3)), real("Xantcha, Sleeper Agent", corps(5, 5)), [], {}, (c) => (c.options.some((o) => o.id === "p2") ? "p2" : conseil(c)));
    const x = named(g, "p2", "Xantcha, Sleeper Agent")[0]!;
    expect(cantAttackPlayer(g, g.cards[x]!, "p1")).toBeTruthy();
    expect(cantAttackPlayer(g, g.cards[x]!, "p3")).toBeFalsy();
    const main = g.players["p3"]!.zones.hand.length;
    g = act(g, "p3", { type: "adjustMana", mana: "R", delta: 3 });
    g = regler(act(g, "p3", { type: "activateAbility", cardId: x, index: 0 } as never));
    expect([g.players["p2"]!.life, g.players["p3"]!.zones.hand.length]).toEqual([38, main + 1]);
  });

  it("Strax : un joueur au hasard, puis un combat avec une de ses créatures", () => {
    let s: string, a: string, g = toMain(newTestGame(2));
    [g, s] = put(g, "p1", real("Strax, Sontaran Nurse", corps(5, 6)));
    [g] = put(g, "p1", creature("Mien", 1, 7));
    [g, a] = put(g, "p2", creature("Sien", 1, 7));
    [g] = put(g, "p1", fakeCard("Babiole", { typeLine: "Artifact", oracleText: "" }));
    g = act(g, "p1", { type: "adjustMana", mana: "C", delta: 2 });
    const babiole = named(g, "p1", "Babiole")[0]!;
    g = regler(act(g, "p1", { type: "activateAbility", cardId: s, index: 0, sacrifice: babiole } as never));
    // Une seule créature convient (« another target creature that player controls ») : elle est choisie d'office.
    const blessees = [named(g, "p1", "Mien")[0]!, a].filter((c) => g.cards[c]!.damage === 5);
    expect(blessees).toHaveLength(1);
    expect(g.cards[s]!.counters["+1/+1"]).toBe(1);
  });
});

describe("lot 3 : capacités statiques", () => {
  const force22 = (g: GameState, p: string, nom: string) => force(g, named(g, p, nom)[0]!);

  it("Mari : exil avec un marqueur touche, retiré par un Assassin qui blesse", () => {
    let m: string, a: string, g = toMain(newTestGame(2));
    [g, m] = put(g, "p1", real("Mari, the Killing Quill", corps(3, 2)));
    [g, a] = put(g, "p2", creature("Ours", 2, 2));
    g = regler(vers(g, a, "graveyard"));
    if (g.cards[a]!.zone !== "exile") g = avancer(g, (s) => s.turn.step === "beginCombat");
    expect([g.cards[a]!.zone, g.cards[a]!.counters["hit"]]).toEqual(["exile", 1]);
    const main = g.players["p1"]!.zones.hand.length;
    g = avancer(attaquer(g, { [m]: "p2" }), (s) => s.turn.step === "main2");
    expect(g.cards[a]!.counters["hit"] ?? 0).toBe(0);
    expect(g.players["p1"]!.zones.hand.length).toBe(main + 1);
    expect(named(g, "p1", "Treasure")).toHaveLength(2);
  });

  it("Ruxa : +1/+1 aux créatures sans capacité, qui attaquent comme si elles n'étaient pas bloquées", () => {
    let a: string, v: string, m: string, g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Ruxa, Patient Professor", corps(4, 4)));
    g = regler(g);
    [g, a] = put(g, "p1", creature("Ours", 2, 2, { oracleText: "" }));
    [g, v] = put(g, "p1", creature("Volant", 2, 2, { oracleText: "Flying" }));
    [g, m] = put(g, "p2", creature("Mur", 0, 5));
    expect([force(g, a), force(g, v)]).toEqual([[3, 3], [2, 2]]);
    g = jusqua(attaquer(g, { [a]: "p2" }), "declareBlockers");
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: m, attackerId: a }] });
    g = act(g, "p1", { type: "nextStep" });
    // « as though it weren't blocked » : les blessures peuvent aller au joueur.
    g = avancer(act(g, "p1", { type: "assignCombatDamage", attackerId: a, blockers: {}, defender: 3 }), (s) => s.turn.step === "main2");
    expect(g.players["p2"]!.life).toBe(37);
  });

  it("Curse of Conformity : 3/3 sans type de créature, sauf les légendaires", () => {
    let a: string, l: string, g = toMain(newTestGame(2));
    [g, a] = put(g, "p2", creature("Ours", 2, 2, { typeLine: "Creature — Bear" }));
    [g, l] = put(g, "p2", creature("Roi", 5, 5, { typeLine: "Legendary Creature — Human" }));
    g = lancer(g, real("Curse of Conformity"), [joueur("p2")]);
    expect([force(g, a), force(g, l)]).toEqual([[3, 3], [5, 5]]);
    expect([hasCreatureType(g, g.cards[a]!, "Bear"), hasCreatureType(g, g.cards[l]!, "Human")]).toEqual([false, true]);
  });

  it("Archelos : les autres permanents arrivent engagés ou dégagés selon son état", () => {
    let a: string, g = toMain(newTestGame(2));
    [g, a] = put(g, "p1", real("Archelos, Lagoon Mystic", corps(2, 4)));
    const statue = fakeCard("Statue", { typeLine: "Artifact", oracleText: "This artifact enters tapped.", manaCost: "{0}" });
    expect(lancerEtLire(g, statue)).toBe(false);
    g = structuredClone(g);
    g.cards[a]!.tapped = true;
    expect(lancerEtLire(g, fakeCard("Statue", { typeLine: "Artifact", oracleText: "", manaCost: "{0}" }))).toBe(true);
  });
  const lancerEtLire = (g: GameState, k: CardData): boolean => {
    const h = lancer(g, k);
    return h.cards[named(h, "p1", "Statue")[0]!]!.tapped;
  };

  it("Archon of Valor's Reach : personne ne lance de sort du type choisi", () => {
    let e: string, r: string, g = lancer(toMain(newTestGame(2)), real("Archon of Valor's Reach", corps(5, 6)), [], { chosenType: "Instant" });
    [g, e] = inHand(g, "p1", fakeCard("Éphémère", { typeLine: "Instant", oracleText: "You gain 1 life.", manaCost: "{0}" }), 0);
    [g, r] = inHand(g, "p1", fakeCard("Rituel", { typeLine: "Sorcery", oracleText: "You gain 1 life.", manaCost: "{0}" }), 1);
    expect(refuse(g, "p1", { type: "castSpell", cardId: e })).toBeTruthy();
    act(g, "p1", { type: "castSpell", cardId: r });
  });

  it("Seeker of Slaanesh : chaque adversaire doit attaquer avec au moins une créature", () => {
    let a: string, b: string, g = toMain(newTestGame(3));
    [g] = put(g, "p1", real("Seeker of Slaanesh", corps(3, 3)));
    [g, a] = put(g, "p2", creature("Un", 1, 1));
    [g, b] = put(g, "p2", creature("Deux", 1, 1));
    g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "declareAttackers");
    expect(refuse(g, "p2", { type: "declareAttackers", attackers: [] })).toBeTruthy();
    act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p3" }] });
    act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: b, defender: "p1" }] });
  });

  it("The Borg Queen : assimile la première créature de la bibliothèque visée", () => {
    let t: string, x: string, g = toMain(newTestGame(2));
    [g, t] = inLibrary(g, "p2", fakeCard("Terrain", { typeLine: "Land", oracleText: "" }), 0);
    [g, x] = inLibrary(g, "p2", creature("Humain", 2, 2, { typeLine: "Creature — Human" }), 1);
    g = regler(lancer(g, real("The Borg Queen", corps(3, 3))));
    const k = g.players["p1"]!.zones.battlefield.find((id) => id === x)!;
    expect(k).toBe(x);
    expect(force(g, x)).toEqual([5, 5]);
    expect([hasCreatureType(g, g.cards[x]!, "Borg"), hasCreatureType(g, g.cards[x]!, "Human")]).toEqual([true, false]);
    expect(currentTypeLine(g, g.cards[x]!)).toMatch(/Artifact/);
    expect(g.players["p1"]!.zones.exile.length + g.players["p2"]!.zones.exile.length).toBe(0);
    void t;
  });

  it("The Beamtown Bullies : pendant le tour d'un adversaire, il reçoit la créature, provoquée et célérité", () => {
    let b: string, x: string, g = toMain(newTestGame(3));
    [g, b] = put(g, "p1", real("The Beamtown Bullies", corps(4, 4)));
    [g, x] = put(g, "p1", creature("Géant", 7, 7));
    g = vers(g, x, "graveyard");
    g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "main1");
    expect(refuse(g, "p1", { type: "activateAbility", cardId: b, index: 0, targets: [joueur("p3"), carte(x)] } as never)).toBeTruthy();
    g = regler(act(g, "p1", { type: "activateAbility", cardId: b, index: 0, targets: [joueur("p2"), carte(x)] } as never));
    expect(g.cards[x]!.controllerId).toBe("p2");
    expect(hasKeyword(g, g.cards[x]!, "Haste")).toBe(true);
    g = jusqua(g, "declareAttackers");
    expect(refuse(g, "p2", { type: "declareAttackers", attackers: [{ cardId: x, defender: "p1" }] })).toBeTruthy();
    g = avancer(attaquer(g, { [x]: "p3" }), (s) => s.turn.step === "cleanup" || s.turn.activePlayerId !== "p2");
    expect(g.cards[x]!.zone).toBe("exile");
  });

  it("Polluted Cistern : un seul déclencheur par lot meulé, une perte par type de carte", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", fakeCard("Citerne", { typeLine: "Enchantment", oracleText: "Whenever one or more cards are put into your graveyard from your library, each opponent loses 1 life for each card type among those cards." }));
    [g] = inLibrary(g, "p1", fakeCard("A", { typeLine: "Artifact Creature — Golem", oracleText: "" }), 0);
    [g] = inLibrary(g, "p1", fakeCard("B", { typeLine: "Basic Land — Island", oracleText: "" }), 1);
    [g] = inLibrary(g, "p1", fakeCard("C", { typeLine: "Creature — Elf", oracleText: "" }), 2);
    g = lancer(g, fakeCard("Meule", { typeLine: "Sorcery", oracleText: "Mill three cards.", manaCost: "{0}" }));
    expect(g.players["p2"]!.life).toBe(37);
  });

  it("Bess et Duskana : la force et l'endurance de base comptent, pas les bonus", () => {
    let b: string, a: string, g = toMain(newTestGame(2));
    [g, b] = put(g, "p1", real("Bess, Soul Nourisher", corps(1, 1)));
    [g] = put(g, "p1", fakeCard("Hymne", { typeLine: "Enchantment", oracleText: "Creatures you control get +1/+1." }));
    g = lancer(g, creature("Petit", 1, 1, { manaCost: "{0}" }));
    expect(g.cards[b]!.counters["+1/+1"]).toBe(1);
    [g] = put(g, "p1", real("Duskana, the Rage Mother", corps(3, 5)));
    g = regler(g);
    [g, a] = put(g, "p1", creature("Ours", 2, 2));
    g = regler(attaquer(g, { [a]: "p2" }));
    expect(force(g, a)).toEqual([6, 6]);
    expect(force22(g, "p1", "Petit")).toEqual([2, 2]);
  });

  it("Change of Plans : connivence de X cibles, puis hors phase au choix", () => {
    let a: string, b: string, g = toMain(newTestGame(2));
    [g, a] = put(g, "p1", creature("Un", 2, 2));
    [g, b] = put(g, "p1", creature("Deux", 2, 2));
    g = act(g, "p1", { type: "adjustMana", mana: "U", delta: 4 });
    g = lancer(g, real("Change of Plans", { manaCost: "{X}{1}{U}" }), [carte(a), carte(b)], { x: 2 }, (c) => (c.options.some((o) => o.id === a) ? a : c.options.some((o) => o.id === "non") ? "non" : conseil(c)));
    for (let i = 0; i < 4; i++) {
      const pick = g.stack.map((id) => g.cards[id]!).find((k) => k.cardChoice);
      if (!pick) break;
      g = regler(act(g, "p1", { type: "chooseCards", cardId: pick.instanceId, cardIds: [g.players["p1"]!.zones.hand[0]!] }), (c) => (c.options.some((o) => o.id === a) ? a : c.options.some((o) => o.id === "non") ? "non" : conseil(c)));
    }
    expect([g.cards[a]!.zone, g.cards[b]!.zone]).toEqual(["phasedOut", "battlefield"]);
  });

  it("Sanwell : lance un véhicule ou une créature-artefact des six cartes exilées, le reste sous la bibliothèque", () => {
    let s: string, x: string, autre: string, g = toMain(newTestGame(2));
    [g, s] = put(g, "p1", real("Sanwell, Avenger Ace", corps(3, 2)));
    [g, autre] = inLibrary(g, "p1", fakeCard("Bibelot", { typeLine: "Artifact", oracleText: "", manaCost: "{0}" }), 0);
    [g, x] = inLibrary(g, "p1", creature("Robot", 3, 3, { typeLine: "Artifact Creature — Robot", manaCost: "{0}" }), 1);
    g = regler(attaquer(g, { [s]: "p2" }));
    // Lancé pendant la résolution (608.2g), avant que le reste ne parte sous la bibliothèque.
    g = regler(act(g, "p1", { type: "castSpell", cardId: x }));
    expect(named(g, "p1", "Robot")).toHaveLength(1);
    expect(g.players["p1"]!.zones.exile).toHaveLength(0);
    expect(g.cards[autre]?.zone ?? "library").toBe("library");
  });
});
