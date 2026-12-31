import { describe, expect, it } from "vitest";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, fakeDeck, keepAllHands, keepTriggerOrder, newTestGame, advanceUntil, nextStepNoBlocks } from "./helpers.js";
import { act, creature, inHand, inLibrary, put, refuse, toMain } from "./argentum-helpers.js";
import { creatureStats } from "../src/combat.js";
import { characteristics } from "../src/layers.js";
import { createGame } from "../src/setup.js";
import { validateCommanderDeck } from "../src/deck/validate.js";
import { cardSupport } from "../src/effects.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Préconstruits, partie 5e : une carte (ou une règle) par test, textes Oracle exacts.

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

describe("partie 5e : face cachée", () => {
  it("Hooded Hydra : cinq marqueurs en se retournant, avec X en arrivant ; un Snake par marqueur à sa mort", () => {
    let g = partie(2), h: string;
    [g, h] = faceCachee(g, real("Hooded Hydra", { manaCost: "{X}{G}{G}", ...corps(0, 0) }));
    expect(force(g, h)).toEqual([2, 2]);
    g = retourner(mana(g, { G: 5 }), h);
    expect([g.cards[h]!.faceDown ?? false, g.cards[h]!.counters["+1/+1"]]).toEqual([false, 5]);
    expect(force(g, h)).toEqual([5, 5]);
    g = lancer(g, detruire(), [carte(h)]);
    expect(jetons(g, "p1", "Snake")).toHaveLength(5);
  });

  it("Vesuvan Shapeshifter : copie en arrivant, redevient face cachée à son entretien, copie autre chose en se retournant", () => {
    let g = partie(2), v: string, a: string, b: string;
    [g, a] = put(g, "p2", ours("Géant", 7, 7));
    [g, b] = put(g, "p2", ours("Nain", 1, 3), 1);
    [g, v] = inHand(g, "p1", real("Vesuvan Shapeshifter", { ...corps(0, 0), manaCost: "{3}{U}{U}" }));
    g = regler(act(mana(g, { U: 5 }), "p1", { type: "castSpell", cardId: v }), selon([/copie/, a]), [a]);
    expect([nomDe(g, v), ...force(g, v)]).toEqual(["Géant", 7, 7]);
    g = avancer(g, (s) => s.turn.activePlayerId === "p2");
    g = avancer(g, (s) => s.turn.activePlayerId === "p1" && s.stack.some((id) => s.cards[id]!.ability?.awaitingDecision));
    const cap = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision)!;
    g = regler(act(g, "p1", { type: "decideOptional", cardId: cap, accept: true }));
    expect([g.cards[v]!.faceDown, ...force(g, v)]).toEqual([true, 2, 2]);
    g = retourner(mana(g, { U: 2 }), v, selon([/copie/, b]));
    expect([nomDe(g, v), ...force(g, v)]).toEqual(["Nain", 1, 3]);
  });

  it("Vesuvan Shapeshifter : lancé face cachée ne pose aucune question ; retourné sans copier, 0/0 il meurt", () => {
    let g = partie(2), v: string;
    [g] = put(g, "p2", ours("Géant", 7, 7), 1);
    let questions = 0;
    [g, v] = inHand(g, "p1", real("Vesuvan Shapeshifter", corps(0, 0)));
    g = regler(act(mana(g, { C: 3 }), "p1", { type: "castMorph", cardId: v }), (c) => (questions++, conseil(c)));
    expect([questions, zone(g, v), g.cards[v]!.faceDown]).toEqual([0, "battlefield", true]);
    g = retourner(mana(g, { U: 2 }), v, selon([/copie/, "aucune"]));
    expect(zone(g, v)).toBe("graveyard");
  });

  it("Gift of Doom : se retourne en sacrifiant une AUTRE créature, puis s'attache ; sans hôte, elle va au cimetière", () => {
    let g = partie(2), d: string, a: string, b: string;
    [g, d] = faceCachee(g, real("Gift of Doom"));
    refuse(g, "p1", { type: "turnFaceUp", cardId: d });
    refuse(g, "p1", { type: "turnFaceUp", cardId: d, choice: d } as never);
    [g, a] = put(g, "p1", ours("Offert"));
    [g, b] = put(g, "p1", ours("Hôte"), 1);
    const avec = retourner(g, d, selon([/attacher/, b]), { choice: a });
    expect([zone(avec, a), avec.cards[d]!.attachedTo]).toEqual(["graveyard", b]);
    expect(characteristics(avec, avec.cards[b]!).keywords.map((k) => k.toLowerCase())).toEqual(expect.arrayContaining(["deathtouch", "indestructible"]));
    const sans = retourner(g, d, selon([/attacher/, "aucune"]), { choice: a });
    expect(zone(sans, d)).toBe("graveyard");
  });

  it("Boltbender : de nouvelles cibles pour un sort de la pile, choisies par son contrôleur", () => {
    let g = partie(2), b: string, a: string, sort: string;
    [g, b] = faceCachee(g, real("Boltbender", corps(4, 2)));
    [g, a] = put(g, "p2", ours("Cible 2"));
    [g, sort] = inHand(g, "p1", fakeCard("Trait", { typeLine: "Instant", oracleText: "Trait deals 3 damage to any target.", manaCost: "{0}" }));
    g = act(g, "p1", { type: "castSpell", cardId: sort, targets: [joueur("p1")] } as never);
    g = act(mana(g, { R: 2 }), "p1", { type: "turnFaceUp", cardId: b });
    for (let i = 0; i < 6 && !g.cards[sort]!.newTargets; i++) {
      if (g.replacementChoice) g = act(g, "p1", { type: "chooseReplacement", optionId: g.replacementChoice.options.find((o) => o.id === sort)?.id ?? conseil(g.replacementChoice) });
      else if (g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision)) g = act(g, "p1", { type: "decideOptional", cardId: g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision)!, accept: true });
      else g = act(g, g.priority!.playerId, { type: "passPriority" });
    }
    expect(g.cards[sort]!.newTargets).toBe(true);
    g = regler(act(g, "p1", { type: "chooseTargets", cardId: sort, targets: [carte(a)] }));
    expect([zone(g, a), pv(g, "p1")]).toEqual(["graveyard", 40]);
  });

  it("Showstopping Surprise : la créature se retourne, puis blesse chaque AUTRE créature de sa nouvelle force", () => {
    let g = partie(2), h: string, a: string, b: string;
    [g, h] = faceCachee(g, real("Hooded Hydra", { manaCost: "{X}{G}{G}", ...corps(0, 0) }));
    [g, a] = put(g, "p2", ours("Cinq", 5, 5));
    [g, b] = put(g, "p1", ours("Six", 6, 6), 1);
    g = lancer(g, real("Showstopping Surprise"), [carte(h)]);
    expect(zones(g, h, a, b)).toEqual(["battlefield", "graveyard", "battlefield"]);
    expect([g.cards[h]!.damage ?? 0, g.cards[b]!.damage]).toEqual([0, 5]);
  });

  it("Panoptic Projektor : le prochain sort de créature face cachée coûte {3} de moins, et le déclencheur « turned face up » se déclenche deux fois", () => {
    let g = partie(2), p: string, c: string, d: string;
    [g, p] = put(g, "p1", real("Panoptic Projektor"));
    g = regler(activer(g, p));
    const morph = (nom: string) => ours(nom, 3, 3, { oracleText: "Morph {0}\nWhen this creature is turned face up, you gain 2 life." });
    [g, c] = inHand(g, "p1", morph("Un"));
    [g, d] = inHand(g, "p1", morph("Deux"), 1);
    g = regler(act(g, "p1", { type: "castMorph", cardId: c }));
    expect(zone(g, c)).toBe("battlefield");
    refuse(g, "p1", { type: "castMorph", cardId: d });
    g = regler(keepTriggerOrder(act(g, "p1", { type: "turnFaceUp", cardId: c })));
    expect(pv(g, "p1")).toBe(44);
  });
});

describe("partie 5e : permanents", () => {
  it("Foreboding Steamboat : chacun choisit deux créatures, exilées jusqu'au départ du véhicule ; en attaquant, une carte va au cimetière et tu enquêtes", () => {
    let g = partie(2), s: string;
    const m: string[] = [], e: string[] = [];
    for (let i = 0; i < 3; i++) {
      let id: string;
      [g, id] = put(g, "p1", ours(`M${i}`, 2, 2, { manaValue: i }), i);
      m.push(id);
      [g, id] = put(g, "p2", ours(`E${i}`, 2, 2, { manaValue: i }), i);
      e.push(id);
    }
    [g, s] = inHand(g, "p1", real("Foreboding Steamboat", corps(5, 5)));
    g = regler(act(g, "p1", { type: "castSpell", cardId: s }));
    expect(m.concat(e).filter((id) => zone(g, id) === "exile")).toHaveLength(4);
    delete (g = structuredClone(g)).cards[s]!.summoningSick;
    const reste = m.find((id) => zone(g, id) === "battlefield")!;
    const equipage = act(g, "p1", { type: "activateAbility", cardId: s, index: 0, crew: [reste] } as never);
    const att = regler(attaquer(regler(equipage), { [s]: "p2" }));
    expect(m.concat(e).filter((id) => zone(att, id) === "graveyard")).toHaveLength(1);
    expect(jetons(att, "p1", "Clue")).toHaveLength(1);
    // Elle part : les cartes encore exilées reviennent.
    g = lancer(g, rituel("Rebut", 0, "Destroy target artifact."), [carte(s)]);
    expect(m.concat(e).filter((id) => zone(g, id) === "battlefield")).toHaveLength(6);
  });

  it("Case of the Shifting Visage : résolue à ton étape de fin avec quinze cartes au cimetière, puis copie les sorts de créature non légendaires", () => {
    const poser = (n: number): [GameState, string] => {
      let g = partie(2), c: string;
      [g, c] = put(g, "p1", real("Case of the Shifting Visage"));
      return [avancer(terrainsAuCimetiere(g, n), (s) => s.turn.step === "cleanup" || s.turn.activePlayerId === "p2"), c];
    };
    const [pas, c1] = poser(14);
    expect(pas.cards[c1]!.solved).toBeUndefined();
    let [g, c] = poser(15);
    expect(g.cards[c]!.solved).toBe(true);
    g = avancer(avancer(g, (s) => s.turn.activePlayerId === "p2"), (s) => s.turn.activePlayerId === "p1" && s.turn.step === "main1");
    g = lancer(g, ours("Copié"));
    expect(jetons(g, "p1", "Copié")).toHaveLength(1);
    g = lancer(g, ours("Légende", 2, 2, { typeLine: "Legendary Creature — Bear" }));
    expect(jetons(g, "p1", "Légende")).toHaveLength(0);
    // Elle quitte le champ de bataille : c'est une nouvelle Affaire, non résolue.
    g = act(deplacer(g, c, "hand"), "p1", { type: "moveCard", cardId: c, to: "battlefield", force: true } as never);
    expect(g.cards[c]!.solved).toBeUndefined();
  });

  it("autres Affaires : la statique et l'activée ne valent qu'une fois résolues", () => {
    let g = partie(2), c: string, o: string;
    [g, c] = put(g, "p1", fakeCard("Case of the Gateway Express", { typeLine: "Enchantment — Case", oracleText: "To solve — Three or more creatures attacked this turn.\nSolved — Creatures you control get +1/+0." }));
    [g, o] = put(g, "p1", ours());
    expect(force(g, o)).toEqual([2, 2]);
    g = structuredClone(g);
    g.cards[c]!.solved = true;
    expect(force(g, o)).toEqual([3, 2]);
    let f: string;
    [g, f] = put(g, "p1", fakeCard("Case of the Stashed Skeleton", { typeLine: "Enchantment — Case", oracleText: "To solve — You control no suspected Skeletons.\nSolved — {1}{B}, Sacrifice this Case: Draw a card." }), 1);
    g = mana(g, { B: 2 });
    refuse(g, "p1", { type: "activateAbility", cardId: f, index: 0 } as never);
    g = structuredClone(g);
    g.cards[f]!.solved = true;
    const avant = main(g, "p1");
    g = regler(activer(g, f));
    expect(main(g, "p1")).toBe(avant + 1);
  });

  it("Stilt-Man : prend un permanent ni créature ni terrain du joueur blessé, impossible à sacrifier, jusqu'à la fin de ton prochain tour", () => {
    let g = partie(2), s: string, a: string, l: string;
    [g, s] = put(g, "p1", real("Stilt-Man, Towering Terror", corps(4, 4)));
    [g, a] = put(g, "p2", artefact("Relique", { oracleText: "Sacrifice this artifact: You gain 5 life." }));
    [g, l] = put(g, "p2", terrain("Mine"), 1);
    g = attaquer(g, { [s]: "p2" });
    g = avancer(g, (x) => x.turn.step !== "declareAttackers" && (x.stack.length > 0 || x.cards[a]!.controllerId === "p1" || x.turn.step === "main2"));
    g = viserEnAttente(g, [carte(a)]);
    expect([g.cards[a]!.controllerId, g.cards[l]!.controllerId]).toEqual(["p1", "p2"]);
    refuse(g, "p1", { type: "activateAbility", cardId: a, index: 0 } as never);
    g = avancer(g, (x) => x.turn.activePlayerId === "p2" && x.turn.step === "main1");
    expect(g.cards[a]!.controllerId).toBe("p1");
    g = avancer(g, (x) => x.turn.activePlayerId === "p1" && x.turn.step === "main1");
    expect(g.cards[a]!.controllerId).toBe("p1");
    g = avancer(g, (x) => x.turn.activePlayerId === "p2" && x.turn.step === "main1");
    expect(g.cards[a]!.controllerId).toBe("p2");
    g = act(g, "p2", { type: "activateAbility", cardId: a, index: 0 } as never);
    expect(zone(g, a)).toBe("graveyard");
  });

  it("Typhoid Mary : au hasard ; après une défausse ce tour-ci, tu choisis", () => {
    let g = partie(2), t: string;
    [g, t] = put(g, "p1", real("Typhoid Mary, Fractured", corps(3, 3)));
    const hasard = attaquer(g, { [t]: "p2" });
    const cap = hasard.stack.map((id) => hasard.cards[id]!).find((c) => c.ability)!;
    // 700.2b : tiré dès la mise sur la pile, sans question au joueur.
    expect(cap.modes?.chosen).toHaveLength(1);
    const apres = regler(hasard);
    const bilan = (x: GameState) => [jetons(x, "p1", "Treasure").length, main(x, "p1") - main(hasard, "p1"), pv(x, "p1") - 40];
    expect([[1, 0, 0], [0, 1, 0], [0, 0, 2]]).toContainEqual(bilan(apres));
    g = lancer(g, rituel("Rebut", 0, "Discard a card."));
    g = attaquer(g, { [t]: "p2" });
    const id = g.stack.find((x) => g.cards[x]!.ability)!;
    g = regler(act(g, "p1", { type: "chooseModes", cardId: id, modes: [2] } as never));
    expect([pv(g, "p1"), pv(g, "p2")]).toEqual([42, 38]);
  });

  it("Bill Potts : copie un sort ou une capacité qui ne vise que lui, une seule fois par tour en tout", () => {
    let g = partie(2), b: string, o: string, eq: string;
    [g, b] = put(g, "p1", real("Bill Potts", corps(2, 2)));
    [g, o] = put(g, "p1", ours(), 1);
    [g, eq] = put(g, "p1", artefact("Fer", { oracleText: "{0}: Target creature you control gets +1/+0 until end of turn." }), 2);
    const boost = () => fakeCard("Élan", { typeLine: "Instant", oracleText: "Target creature gets +3/+3 until end of turn.", manaCost: "{0}" });
    const finir = (s: GameState): GameState => {
      for (let i = 0; i < 6; i++) {
        s = regler(s);
        const copie = s.stack.find((id) => s.cards[id]!.newTargets);
        if (!copie) return s;
        s = act(s, "p1", { type: "chooseTargets", cardId: copie, targets: [carte(o)] } as never);
      }
      return s;
    };
    let h = finir(lancer(g, boost(), [carte(b)]));
    expect([force(h, b), force(h, o)]).toEqual([[5, 5], [5, 5]]);
    h = finir(activer(h, eq, 0, [carte(b)]));
    expect([force(h, b), force(h, o)]).toEqual([[6, 5], [5, 5]]);
    h = finir(activer(g, eq, 0, [carte(b)]));
    expect([force(h, b), force(h, o)]).toEqual([[3, 2], [3, 2]]);
    h = finir(activer(g, eq, 0, [carte(o)]));
    expect([force(h, b), force(h, o)]).toEqual([[2, 2], [3, 2]]);
  });

  it("Endless Ranks of HYDRA : un Villain par adversaire, et la carte revient du cimetière quand ton commandant arrive", () => {
    let g = partie(3), r: string;
    g = lancer(g, real("Endless Ranks of HYDRA"));
    expect(jetons(g, "p1", "Villain")).toHaveLength(2);
    r = g.players.p1!.zones.graveyard.find((id) => nomDe(g, id) === "Endless Ranks of HYDRA")!;
    const cmd = g.players.p1!.zones.command[0]!;
    g = mana(act(g, "p1", { type: "moveCard", cardId: cmd, to: "battlefield", force: true } as never), { B: 2 });
    for (let i = 0; i < 6 && zone(g, r) === "graveyard"; i++) {
      const cap = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision);
      if (cap) g = act(g, "p1", { type: "decideOptional", cardId: cap, accept: true });
      g = regler(g, (c) => c.options.find((o) => /pay/i.test(o.label))?.id ?? conseil(c));
    }
    expect(zone(g, r)).toBe("hand");
    expect(g.players.p1!.manaPool.B).toBe(0);
  });

  it("Eye of Duskmantle : seulement les cartes surveillées ce tour-ci, pour des points de vie égaux à la valeur de mana", () => {
    let g = partie(2), s: string, vieux: string;
    [g] = put(g, "p1", real("Eye of Duskmantle", corps(4, 4)));
    [g, vieux] = auCimetiere(g, "p1", ours("Vieux", 2, 2, { manaCost: "{3}", manaValue: 3 }), 5);
    [g, s] = inLibrary(g, "p1", ours("Surveillé", 2, 2, { manaCost: "{3}", manaValue: 3 }));
    let guet: string;
    [g, guet] = inHand(g, "p1", rituel("Guet", 0, "Surveil 1."));
    g = regler(act(g, "p1", { type: "castSpell", cardId: guet }), conseil, [], true);
    expect(zone(g, s)).toBe("graveyard");
    refuse(g, "p1", { type: "castSpell", cardId: vieux } as never);
    g = regler(act(g, "p1", { type: "castSpell", cardId: s } as never));
    expect([zone(g, s), pv(g, "p1")]).toEqual(["battlefield", 37]);
  });

  it("Molecule Man : la première carte non-terrain piochée se lance pour {0}", () => {
    let g = partie(2), m: string, c: string;
    [g, m] = put(g, "p2", real("Molecule Man", corps(4, 4)));
    [g, c] = inLibrary(g, "p2", ours("Colosse", 9, 9, { manaCost: "{9}", manaValue: 9 }));
    g = avancer(g, (s) => !!s.players.p2!.miracleOffer);
    expect(g.players.p2!.miracleOffer?.cardId).toBe(c);
    g = regler(act(g, "p2", { type: "revealMiracle", cardId: c }));
    // Le coût est fixé en révélant : Molecule Man peut partir entre-temps.
    g = act(g, "p2", { type: "decideOptional", cardId: g.stack[0]!, accept: true });
    g = regler(act(g, "p2", { type: "castSpell", cardId: c }));
    expect(zones(g, c, m)).toEqual(["battlefield", "battlefield"]);
  });

  it("Lunar Hatchling : s'échappe en exilant un terrain contrôlé et cinq autres cartes du cimetière", () => {
    let g = partie(2), l: string, t: string;
    [g, l] = auCimetiere(g, "p1", real("Lunar Hatchling", corps(6, 6)), 9);
    [g, t] = put(g, "p1", terrain("Forest"));
    g = mana(terrainsAuCimetiere(g, 5), { G: 5, U: 1 });
    const autres = g.players.p1!.zones.graveyard.filter((id) => id !== l);
    refuse(g, "p1", { type: "castSpell", cardId: l, graveyardCast: "escape", escapeExile: autres } as never);
    g = regler(act(g, "p1", { type: "castSpell", cardId: l, graveyardCast: "escape", escapeExile: autres, extraCosts: [{ cards: [t] }] } as never));
    expect(zones(g, l, t, ...autres)).toEqual(["battlefield", "exile", "exile", "exile", "exile", "exile", "exile"]);
  });
});

describe("partie 5e : sorts et commandant", () => {
  it("Dispersal : le permanent non-terrain de plus grande valeur parmi TOUS les permanents, puis chacun défausse", () => {
    const { faces } = { faces: (precons as unknown as { cards: Record<string, { f?: { n: string; t: string; o: string }[] }> }).cards["Discovery // Dispersal"]!.f! };
    let g = partie(3), a: string, b: string, c: string;
    [g, a] = put(g, "p2", artefact("Petit"));
    [g, b] = put(g, "p2", ours("Grand", 2, 2, { manaValue: 6 }), 1);
    [g, c] = put(g, "p3", ours("Seul", 2, 2, { manaValue: 3 }));
    const [m2, m3, m1] = [main(g, "p2"), main(g, "p3"), main(g, "p1")];
    g = lancer(g, fakeCard("Dispersal", { typeLine: "Instant", oracleText: faces[1]!.o, manaCost: "{0}" }));
    expect(zone(g, a)).toBe("battlefield");
    expect([b, c].every((id) => ["hand", "graveyard"].includes(zone(g, id)!))).toBe(true);
    expect([main(g, "p2"), main(g, "p3"), main(g, "p1")]).toEqual([m2, m3, m1 - 1]);
  });

  it("Sudden Substitution : échange le sort et la créature ; le nouveau contrôleur du sort peut en changer les cibles", () => {
    let g = partie(2), c: string, sort: string, sub: string;
    [g, c] = put(g, "p2", ours("Géant", 7, 7));
    [g, sort] = inHand(g, "p1", rituel("Pioche", 0, "Target player draws two cards."));
    [g, sub] = inHand(g, "p1", real("Sudden Substitution"), 1);
    g = act(g, "p1", { type: "castSpell", cardId: sort, targets: [joueur("p1")] } as never);
    g = act(g, "p1", { type: "castSpell", cardId: sub, targets: [carte(sort), carte(c)] } as never);
    for (let i = 0; i < 4 && !g.cards[sort]!.newTargets; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect([g.cards[sort]!.controllerId, g.cards[c]!.controllerId]).toEqual(["p2", "p1"]);
    const m = main(g, "p2");
    refuse(g, "p1", { type: "chooseTargets", cardId: sort, targets: [joueur("p1")] } as never);
    g = regler(act(g, "p2", { type: "chooseTargets", cardId: sort, targets: [joueur("p2")] } as never));
    expect(main(g, "p2")).toBe(m + 2);
    expect(zone(g, sort)).toBe("graveyard");
  });

  it("Sudden Substitution : même contrôleur, rien n'est échangé, mais les cibles peuvent changer", () => {
    let g = partie(2), c: string, sort: string, sub: string;
    [g, c] = put(g, "p1", ours("Géant", 7, 7));
    [g, sort] = inHand(g, "p1", rituel("Pioche", 0, "Target player draws two cards."));
    [g, sub] = inHand(g, "p1", real("Sudden Substitution"), 1);
    g = act(g, "p1", { type: "castSpell", cardId: sort, targets: [joueur("p2")] } as never);
    g = act(g, "p1", { type: "castSpell", cardId: sub, targets: [carte(sort), carte(c)] } as never);
    for (let i = 0; i < 4 && !g.cards[sort]!.newTargets; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect([g.cards[sort]!.controllerId, g.cards[c]!.controllerId, g.cards[sort]!.newTargets]).toEqual(["p1", "p1", true]);
  });

  it("Clara Oswald : la couleur demandée par le deck compte dans l'identité ; sinon son joueur la choisit avant de commencer", () => {
    const clara = real("Clara Oswald", { ...corps(2, 2), colors: [], colorIdentity: [] });
    const docteur = fakeCard("The Tenth Doctor", { typeLine: "Legendary Creature — Time Lord Doctor", oracleText: "", colorIdentity: ["U", "R"], colors: ["U", "R"] });
    const jeu = (couleur: string) => ({ ...fakeDeck("Clara"), commanders: [docteur, clara], cards: [{ card: fakeCard("Carte", { colorIdentity: [couleur], colors: [couleur] }), quantity: 1 }, { card: terrain("Island", "Basic Land — Island"), quantity: 97 }] });
    const erreurs = (couleurs: string[]) => validateCommanderDeck({ ...jeu("G"), cards: [...couleurs.map((c, i) => ({ card: fakeCard(`Carte ${i}`, { colorIdentity: [c] }), quantity: 1 })), { card: terrain("Island", "Basic Land — Island"), quantity: 98 - couleurs.length }] } as never).filter((e) => /identit/i.test(JSON.stringify(e)));
    expect(erreurs(["G", "U"])).toEqual([]);
    expect(erreurs(["G", "W"])).not.toEqual([]);
    const creer = (couleur: string) => createGame({ id: "t", seed: 1, players: [{ id: "p1", name: "Un", deck: jeu(couleur) }, { id: "p2", name: "Deux", deck: fakeDeck("B") }] } as never);
    const couleurDe = (g: GameState) => g.players.p1!.zones.command.map((id) => g.cards[id]!).filter((k) => nomDe(g, k.instanceId) === "Clara Oswald").map((k) => characteristics(g, k).colors)[0];
    expect(couleurDe(creer("G"))).toEqual(["G"]);
    let libre = creer("U");
    expect(couleurDe(libre)).toEqual([]);
    libre = act(libre, "p1", { type: "keepHand" } as never);
    expect(libre.replacementChoice?.what).toMatch(/quelle couleur/);
    libre = act(libre, "p1", { type: "chooseReplacement", optionId: "W" });
    expect(couleurDe(libre)).toEqual(["W"]);
  });

  it("les cartes de la partie 5e sont gérées", () => {
    const noms = ["Eye of Duskmantle", "Foreboding Steamboat", "Case of the Shifting Visage", "Molecule Man", "Stilt-Man, Towering Terror", "Typhoid Mary, Fractured", "Endless Ranks of HYDRA", "Bill Potts", "Clara Oswald", "Lunar Hatchling", "Me, the Immortal", "Hooded Hydra", "Vesuvan Shapeshifter", "Sudden Substitution", "Gift of Doom", "Boltbender", "Showstopping Surprise", "Panoptic Projektor"];
    expect(noms.map((n) => [n, cardSupport(real(n)).level])).toEqual(noms.map((n) => [n, "full"]));
  });
});
