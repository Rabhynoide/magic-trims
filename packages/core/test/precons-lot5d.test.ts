import { describe, expect, it } from "vitest";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, keepTriggerOrder, newTestGame, advanceUntil, nextStepNoBlocks } from "./helpers.js";
import { act, creature, inHand, inLibrary, put, refuse, toMain } from "./argentum-helpers.js";
import { chooseBotAction as botAction } from "../src/bot.js";
import { controlledToAct } from "../src/clock.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { characteristics } from "../src/layers.js";
import { suspendInfo } from "../src/statics.js";
import { stateFromView, viewFor } from "../src/view.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Préconstruits, partie 5d : une carte (ou une règle) par test, textes Oracle exacts.

type Cible = { kind: "card" | "player"; id: string };
type Choix = (c: NonNullable<GameState["replacementChoice"]>) => string;
const conseil: Choix = (c) => c.recommended ?? c.options[0]!.id;

function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (precons as unknown as { cards: Record<string, { o: string; t: string }> }).cards[name];
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.t, oracleText: c.o, manaCost: "{0}", ...extra });
}
const corps = (power: number, toughness: number): Partial<CardData> => ({ power: String(power), toughness: String(toughness) });

/** Résout la pile en répondant aux choix ; s'arrête sur des cibles à choisir ou un sort proposé. */
function regler(g: GameState, choix: Choix = conseil): GameState {
  for (let i = 0; i < 160; i++) {
    if (g.replacementChoice) {
      g = act(g, g.replacementChoice.playerId, { type: "chooseReplacement", optionId: choix(g.replacementChoice) });
      continue;
    }
    if (!g.priority || g.stack.length === 0 || g.pendingCast) return g;
    if (g.stack.some((id) => g.cards[id]!.cardChoice || g.cards[id]!.ability?.needsTargets || g.cards[id]!.ability?.awaitingDecision)) return g;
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

describe("partie 5d : sorts", () => {
  it("Volcanic Offering : l'adversaire de chaque effet choisit sa cible, qui peut être la même que la tienne", () => {
    let g = partie(), t2: string, c2: string, t3: string, c3: string, mien: string;
    [g, t2] = put(g, "p2", terrain("Mine 2", "Land"));
    [g, c2] = put(g, "p2", ours("Géant 2", 7, 7), 1);
    [g, t3] = put(g, "p3", terrain("Mine 3", "Land"));
    [g, c3] = put(g, "p3", ours("Géant 3", 7, 7), 1);
    [g, mien] = put(g, "p1", ours("Mien", 7, 7));
    const questions: string[] = [];
    const choix: Choix = (c) => {
      questions.push(c.playerId);
      if (/quel adversaire/.test(c.what)) return questions.filter((p) => p === "p1").length === 1 ? "p2" : "p3";
      const vise = c.playerId === "p2" ? t3 : c2;
      expect(c.options.some((o) => o.id === `card:${mien}`)).toBe(false);
      return `card:${vise}`;
    };
    g = lancer(g, real("Volcanic Offering"), [carte(t2), carte(c2)], {}, choix);
    expect(questions).toEqual(["p1", "p2", "p1", "p3"]);
    expect(zones(g, t2, t3, c2, c3, mien)).toEqual(["graveyard", "graveyard", "graveyard", "battlefield", "battlefield"]);
  });

  it("Ghastly Conscription : les créatures du cimetière ciblé sont manifestées sous ton contrôle, le reste n'y touche pas", () => {
    let g = partie(2), a: string, b: string, s: string;
    [g, a] = auCimetiere(g, "p2", ours("A", 5, 5));
    [g, b] = auCimetiere(g, "p2", ours("B", 6, 6), 1);
    [g, s] = auCimetiere(g, "p2", rituel("Sort"), 2);
    g = lancer(g, real("Ghastly Conscription"), [joueur("p2")]);
    expect(zones(g, a, b, s)).toEqual(["battlefield", "battlefield", "graveyard"]);
    for (const id of [a, b]) {
      expect([g.cards[id]!.controllerId, g.cards[id]!.faceDown, g.cards[id]!.manifested]).toEqual(["p1", true, "manifest"]);
      expect(force(g, id)).toEqual([2, 2]);
      expect(g.cards[id]!.revealedTo).toEqual(["p1"]);
    }
  });

  it("Calamity of the Titans : révèle une créature incolore, exile les valeurs de mana strictement inférieures", () => {
    let g = partie(2), petit: string, egal: string, eldrazi: string, rouge: string, sort: string;
    [g, petit] = put(g, "p2", ours("Petit", 2, 2, { manaValue: 4 }));
    [g, egal] = put(g, "p1", ours("Égal", 2, 2, { manaValue: 5 }));
    [g, eldrazi] = inHand(g, "p1", ours("Eldrazi", 7, 7, { colors: [], manaValue: 5 }), 1);
    [g, rouge] = inHand(g, "p1", ours("Rouge", 7, 7, { manaValue: 8, colors: ["R"] }), 2);
    [g, sort] = inHand(g, "p1", real("Calamity of the Titans"));
    refuse(g, "p1", { type: "castSpell", cardId: sort } as never);
    refuse(g, "p1", { type: "castSpell", cardId: sort, extraCosts: [{ cards: [rouge] }] } as never);
    g = regler(act(g, "p1", { type: "castSpell", cardId: sort, extraCosts: [{ cards: [eldrazi] }] } as never));
    expect(zones(g, petit, egal, eldrazi)).toEqual(["exile", "battlefield", "hand"]);
  });

  it("Titan's Presence : n'exile que si la force ne dépasse pas celle de la carte révélée", () => {
    const essai = (f: number) => {
      let g = partie(2), cible: string, eldrazi: string, sort: string;
      [g, cible] = put(g, "p2", ours("Cible", f, 5));
      [g, eldrazi] = inHand(g, "p1", ours("Eldrazi", 4, 4, { colors: [] }), 1);
      [g, sort] = inHand(g, "p1", real("Titan's Presence"));
      g = act(g, "p1", { type: "castSpell", cardId: sort, targets: [carte(cible)], extraCosts: [{ cards: [eldrazi] }] } as never);
      // La carte révélée peut avoir quitté la main avant la résolution.
      return zone(regler(deplacer(g, eldrazi, "library")), cible);
    };
    expect([essai(4), essai(5)]).toEqual(["exile", "battlefield"]);
  });

  it("Fevered Suspicion : chaque adversaire exile jusqu'à une carte non-terrain, à lancer gratuitement ; rebond", () => {
    let g = partie(), t: string, a: string, b: string, sort: string;
    [g, t] = inLibrary(g, "p2", terrain("Forêt"), 0);
    [g, a] = inLibrary(g, "p2", rituel("A", 3), 1);
    [g, b] = inLibrary(g, "p3", rituel("B", 5), 0);
    [g, sort] = inHand(g, "p1", real("Fevered Suspicion"));
    g = regler(act(g, "p1", { type: "castSpell", cardId: sort } as never));
    expect(zones(g, t, a, b)).toEqual(["exile", "exile", "exile"]);
    expect([g.pendingCast?.cardId, ...(g.pendingCast?.queue ?? [])].sort()).toEqual([a, b].sort());
    g = act(g, "p1", { type: "castSpell", cardId: g.pendingCast!.cardId } as never);
    g = act(g, "p1", { type: "castSpell", cardId: g.pendingCast!.cardId } as never);
    g = regler(g);
    expect(pv(g, "p1")).toBe(42);
    expect(zone(g, sort)).toBe("exile");
  });

  it("Not of This World : {7} de moins si le sort visé cible ta créature de force 7 ou plus", () => {
    const essai = (f: number) => {
      let g = partie(2), gros: string, meurtre: string, non: string;
      [g, gros] = put(g, "p2", ours("Gros", f, 7));
      [g, non] = inHand(g, "p2", real("Not of This World", { manaCost: "{7}", manaValue: 7 }));
      [g, meurtre] = inHand(g, "p1", detruire());
      g = act(g, "p1", { type: "castSpell", cardId: meurtre, targets: [carte(gros)] } as never);
      g = act(g, "p1", { type: "passPriority" });
      const riposte = { type: "castSpell", cardId: non, targets: [carte(meurtre)] } as never;
      if (f < 7) return refuse(g, "p2", riposte) && "refusé";
      return zone(regler(act(g, "p2", riposte)), gros);
    };
    expect([essai(7), essai(6)]).toEqual(["battlefield", "refusé"]);
  });

  it("Cruel Entertainment : chacun contrôle le prochain tour de l'autre ; le lanceur peut être visé", () => {
    let g = partie();
    g = lancer(g, real("Cruel Entertainment"), [joueur("p1"), joueur("p2")]);
    expect(g.turnControl).toBeUndefined();
    g = avancer(g, (s) => s.turn.activePlayerId === "p2");
    expect(g.turnControl).toMatchObject({ controllerId: "p1", controlledId: "p2" });
    expect(g.turnControlPending).toEqual([{ controllerId: "p2", controlledId: "p1" }]);
  });

  it("Tour contrôlé : une capacité facultative du joueur contrôlé attend son contrôleur, sans tourner en rond", () => {
    let g = partie();
    g = put(g, "p2", ours("Guide", 2, 2, { oracleText: "Whenever this creature attacks, you may draw a card." }))[0];
    const guide = g.players.p2!.zones.battlefield[0]!;
    g = lancer(g, real("Cruel Entertainment"), [joueur("p1"), joueur("p2")]);
    g = avancer(g, (s) => s.turn.activePlayerId === "p2");
    for (let i = 0; i < 8 && g.turn.step !== "declareAttackers"; i++) g = act(g, "p1", { type: "nextStep" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: guide, defender: "p3" }] } as never);
    for (let i = 0; i < 6 && !g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision); i++) g = act(g, controlledToAct(g) ? "p1" : g.priority!.playerId, { type: "passPriority" });
    expect(controlledToAct(g)).toBe("p2");
    const choix = botAction(g, "p1");
    expect(choix).toMatchObject({ type: "decideOptional", accept: true });
    const avant = main(g, "p2");
    expect(main(regler(act(g, "p1", choix!)), "p2")).toBe(avant + 1);
  });

  it("Cruel Entertainment : deux fois le même joueur est refusé", () => {
    let g = partie(), id: string;
    [g, id] = inHand(g, "p1", real("Cruel Entertainment"));
    refuse(g, "p1", { type: "castSpell", cardId: id, targets: [joueur("p2"), joueur("p2")] } as never);
  });

  it("Whims of the Fates : trois piles par joueur, une au hasard est sacrifiée", () => {
    let g = partie(2);
    const miens: string[] = [], siens: string[] = [];
    for (let i = 0; i < 3; i++) {
      let id: string;
      [g, id] = put(g, "p1", ours(`Mien ${i}`), i);
      miens.push(id);
      [g, id] = put(g, "p2", ours(`Sien ${i}`), i);
      siens.push(id);
    }
    // p1 : une créature par pile ; p2 : tout dans la première pile.
    let k = 0;
    const choix: Choix = (c) => {
      if (c.playerId === "p2") return c.options.find((o) => o.id !== "fin")!.id;
      return k++ % 2 === 0 ? c.options.find((o) => o.id !== "fin")!.id : "fin";
    };
    g = lancer(g, real("Whims of the Fates"), [], {}, choix);
    expect(miens.filter((id) => zone(g, id) === "graveyard")).toHaveLength(1);
    expect([0, 3]).toContain(siens.filter((id) => zone(g, id) === "graveyard").length);
  });

  it("Impact Resonance : X est le plus gros total d'une source à un même permanent ou joueur, fixé au lancement", () => {
    let g = partie(), a: string, b: string, sort: string;
    [g, a] = put(g, "p2", ours("A", 1, 9));
    [g, b] = put(g, "p2", ours("B", 1, 9), 1);
    // 3 blessures à chaque joueur : la plus grande est 3, pas 9.
    g = lancer(g, rituel("Séisme", 0, "Séisme deals 3 damage to each opponent."));
    [g, sort] = inHand(g, "p1", real("Impact Resonance"));
    // L'interface, qui ne voit que la vue du joueur, propose assez de cibles.
    expect(stateFromView(viewFor(g, "p1")).blessuresParPaire).toEqual(g.blessuresParPaire);
    refuse(g, "p1", { type: "castSpell", cardId: sort, targets: [a, a, b, b].map(carte) } as never);
    g = act(g, "p1", { type: "castSpell", cardId: sort, targets: [a, a, b].map(carte) } as never);
    expect(g.cards[sort]!.nombreAuLancement).toBe(3);
    g = regler(g);
    expect([g.cards[a]!.damage, g.cards[b]!.damage]).toEqual([2, 1]);
  });
});

describe("partie 5d : créatures", () => {
  it("Curie : devient pour de bon une copie de la créature exilée, avec sa capacité", () => {
    let g = partie(2), curie: string, robot: string;
    [g, robot] = put(g, "p1", creature("Robot", 5, 5, { typeLine: "Artifact Creature — Golem", oracleText: "Trample", keywords: ["Trample"] }));
    [g, curie] = put(g, "p1", real("Curie, Emergent Intelligence", corps(1, 3)), 1);
    g = mana(g, { U: 1, C: 1 });
    g = regler(activer(g, curie, 0, [], { sacrifice: [robot] }));
    expect(zone(g, robot)).toBe("exile");
    expect([nomDe(g, curie), ...force(g, curie), hasKeyword(g, g.cards[curie]!, "Trample")]).toEqual(["Robot", 5, 5, true]);
    g = avancer(g, (s) => s.turn.number === 3 && s.turn.step === "main1");
    expect(nomDe(g, curie)).toBe("Robot");
    const avant = main(g, "p1");
    g = avancer(attaquer(g, { [curie]: "p2" }), (s) => s.turn.step === "main2" && s.stack.length === 0);
    expect([pv(g, "p2"), main(g, "p1") - avant]).toEqual([35, 5]);
  });

  it("Synth Eradicator : {E}{E}, ou la carte exilée jouable ce tour", () => {
    const essai = (rep: string) => {
      let g = partie(2), synth: string, dessus: string;
      [g, synth] = put(g, "p1", real("Synth Eradicator", corps(3, 3)));
      [g, dessus] = inLibrary(g, "p1", rituel("Dessus", 0), 0);
      g = regler(attaquer(g, { [synth]: "p2" }), selon([/\{E\}/, rep]));
      expect(zone(g, dessus)).toBe("exile");
      return [g.players.p1!.counters.energy ?? 0, !!g.cards[dessus]!.castPermission];
    };
    expect([essai("oui"), essai("non")]).toEqual([[2, false], [0, true]]);
  });

  it("Hofri Ghostforge : le jeton parti renvoie sa carte exilée, et elle seule, au cimetière", () => {
    let g = partie(2), a: string, b: string;
    [g] = put(g, "p1", real("Hofri Ghostforge", corps(4, 5)));
    [g, a] = put(g, "p1", ours("A"), 1);
    [g, b] = put(g, "p1", ours("B"), 2);
    g = lancer(g, detruire(), [carte(a)]);
    g = lancer(g, detruire(), [carte(b)]);
    expect(zones(g, a, b)).toEqual(["exile", "exile"]);
    const [ja] = jetons(g, "p1", "A");
    expect(force(g, ja!)).toEqual([3, 3]);
    expect(characteristics(g, g.cards[ja!]!).subtypes).toContain("Spirit");
    g = lancer(g, detruire(), [carte(ja!)]);
    expect(zones(g, a, b)).toEqual(["graveyard", "exile"]);
  });

  it("Hofri Ghostforge : une copie du jeton n'est pas liée à la carte exilée", () => {
    let g = partie(2), a: string;
    [g] = put(g, "p1", real("Hofri Ghostforge", corps(4, 5)));
    [g, a] = put(g, "p1", ours("A"), 1);
    g = lancer(g, detruire(), [carte(a)]);
    const [ja] = jetons(g, "p1", "A");
    g = lancer(g, rituel("Copie", 0, "Create a token that's a copy of target creature you control."), [carte(ja!)]);
    const copie = jetons(g, "p1", "A").find((id) => id !== ja)!;
    g = lancer(g, detruire(), [carte(copie)]);
    expect(zone(g, a)).toBe("exile");
  });

  it("Quintorius, Loremaster : la carte exilée se lance gratuitement ce tour et va sous la bibliothèque", () => {
    let g = partie(2), q: string, s: string, esprit: string;
    [g, s] = auCimetiere(g, "p1", rituel("Sort", 6));
    [g, q] = put(g, "p1", real("Quintorius, Loremaster", corps(3, 5)));
    g = advanceUntil(g, (x) => x.stack.length > 0);
    g = viserEnAttente(g, [carte(s)]);
    expect(zone(g, s)).toBe("exile");
    [esprit] = jetons(g, "p1") as [string];
    g = avancer(g, (x) => x.turn.number === 3 && x.turn.step === "main1");
    g = regler(activer(mana(g, { R: 1, W: 1, C: 1 }), q, 0, [carte(s)], { sacrifice: [esprit] }));
    g = regler(act(g, "p1", { type: "castSpell", cardId: s } as never));
    expect(pv(g, "p1")).toBe(41);
    expect(nomDe(g, g.players.p1!.zones.library.at(-1)!)).toBe("Sort");
  });

  it("Spirit of Resilience : un marqueur, puis copie d'une des cartes parties jusqu'à la fin du tour", () => {
    let g = partie(2), esprit: string, a: string, b: string, s: string;
    [g, esprit] = put(g, "p1", real("Spirit of Resilience", corps(2, 2)));
    [g, a] = auCimetiere(g, "p1", ours("Géant", 6, 6));
    [g, b] = auCimetiere(g, "p1", artefact("Roue"), 1);
    [g, s] = auCimetiere(g, "p1", rituel("Sort"), 2);
    let options: string[] = [];
    g = lancer(g, rituel("Balai", 0, "Exile target player's graveyard."), [joueur("p1")], {}, (c) => {
      if (!/copie/.test(c.what)) return conseil(c);
      options = c.options.map((o) => o.id);
      return a;
    });
    expect(options).toEqual(["non", a, b]);
    expect(options).not.toContain(s);
    expect([nomDe(g, esprit), ...force(g, esprit)]).toEqual(["Géant", 7, 7]);
    g = avancer(g, (x) => x.turn.number === 2);
    expect([nomDe(g, esprit), ...force(g, esprit)]).toEqual(["Spirit of Resilience", 3, 3]);
  });

  it("Commander Spock : sort assez petit proposé, terrain posé engagé, sinon pioche", () => {
    const essai = (c: CardData, choix: Choix = conseil) => {
      let g = trois(partie(2)), id: string;
      [g, id] = inLibrary(g, "p1", c, 0);
      g = lancer(g, real("Commander Spock", corps(3, 5)), [], {}, choix);
      return { g, id };
    };
    const petit = essai(rituel("Petit", 3));
    expect(petit.g.pendingCast?.cardId).toBe(petit.id);
    const lance = regler(act(petit.g, "p1", { type: "castSpell", cardId: petit.id } as never));
    expect([pv(lance, "p1"), zone(lance, petit.id)]).toEqual([41, "graveyard"]);
    const refusee = act(petit.g, "p1", { type: "declineCast", cardId: petit.id } as never);
    expect(zone(refusee, petit.id)).toBe("hand");
    expect(zone(essai(rituel("Gros", 4)).g, essai(rituel("Gros", 4)).id)).toBe("hand");
    const pose = essai(terrain("Swamp"), selon([/engagé/, "oui"]));
    expect([zone(pose.g, pose.id), pose.g.cards[pose.id]!.tapped, pose.g.players.p1!.landsPlayed]).toEqual(["battlefield", true, 0]);
    const garde = essai(terrain("Swamp"), selon([/engagé/, "non"]));
    expect(zone(garde.g, garde.id)).toBe("hand");
  });

  it("Chief Montgomery Scott : X marqueurs +1/+1 sur une créature, X marqueurs de charge sur un vaisseau", () => {
    const essai = (c: CardData) => {
      let g = trois(partie(2)), scott: string, id: string;
      [g, scott] = put(g, "p1", real("Chief Montgomery Scott", corps(3, 3)));
      [g, id] = inHand(g, "p1", c);
      g = regler(activer(mana(g, { C: 6 }), scott), (ch) => (ch.options.some((o) => o.id === id) ? id : conseil(ch)));
      return [zone(g, id), g.cards[id]!.counters["+1/+1"] ?? 0, g.cards[id]!.counters.charge ?? 0];
    };
    expect(essai(ours("Renfort"))).toEqual(["battlefield", 3, 0]);
    expect(essai(artefact("Vaisseau", { typeLine: "Artifact — Spacecraft" }))).toEqual(["battlefield", 0, 3]);
  });

  it("The Guardian of Forever : la carte sacrifiée revient chez son propriétaire à l'étape de fin", () => {
    let g = partie(2), gardien: string, mort: string;
    [g, gardien] = put(g, "p1", real("The Guardian of Forever", corps(0, 6)));
    [g, mort] = put(g, "p1", ours("Victime"), 1);
    g = regler(activer(mana(g, { C: 4 }), gardien, 0, [], { sacrifice: [mort] }));
    expect(zone(g, mort)).toBe("graveyard");
    g = avancer(g, (s) => s.turn.step === "end" && s.stack.length === 0);
    expect(zone(g, mort)).toBe("battlefield");
  });

  it("The Guardian of Forever : une carte partie du cimetière entre-temps ne revient pas (400.7)", () => {
    let g = partie(2), gardien: string, mort: string;
    [g, gardien] = put(g, "p1", real("The Guardian of Forever", corps(0, 6)));
    [g, mort] = put(g, "p1", ours("Victime"), 1);
    g = regler(activer(mana(g, { C: 4 }), gardien, 0, [], { sacrifice: [mort] }));
    g = deplacer(deplacer(g, mort, "exile"), mort, "graveyard");
    g = avancer(g, (s) => s.turn.number === 2);
    expect(zone(g, mort)).toBe("graveyard");
  });

  it("Lorcan : payer la valeur de mana en PV met la carte sous ton contrôle, Warlock en plus", () => {
    const essai = (vie: string) => {
      let g = partie(2), proie: string;
      [g] = put(g, "p1", real("Lorcan, Warlock Collector", corps(6, 6)));
      [g, proie] = put(g, "p2", ours("Proie", 3, 3, { manaValue: 5 }));
      g = lancer(g, detruire(), [carte(proie)], {}, selon([/payer/, vie]));
      return { g, proie };
    };
    const { g, proie } = essai("oui");
    expect([pv(g, "p1"), zone(g, proie), g.cards[proie]!.controllerId]).toEqual([35, "battlefield", "p1"]);
    expect(characteristics(g, g.cards[proie]!).subtypes).toEqual(expect.arrayContaining(["Warlock"]));
    const non = essai("non");
    expect([pv(non.g, "p1"), zone(non.g, non.proie)]).toEqual([40, "graveyard"]);
    // « If a Warlock you control would die, exile it instead. »
    expect(zone(lancer(g, detruire(), [carte(proie)]), proie)).toBe("exile");
  });

  it("Goblin Welder : l'échange, dans le cimetière du même joueur seulement", () => {
    let g = partie(), welder: string, art: string, bonne: string, autre: string;
    [g, welder] = put(g, "p1", real("Goblin Welder", corps(1, 1)));
    [g, art] = put(g, "p2", artefact("Vieux"));
    [g, bonne] = auCimetiere(g, "p2", artefact("Neuf"));
    [g, autre] = auCimetiere(g, "p3", artefact("Ailleurs"));
    refuse(g, "p1", { type: "activateAbility", cardId: welder, index: 0, targets: [carte(art), carte(autre)] } as never);
    const active = activer(g, welder, 0, [carte(art), carte(bonne)]);
    const fait = regler(active);
    expect([...zones(fait, art, bonne), fait.cards[bonne]!.controllerId]).toEqual(["graveyard", "battlefield", "p2"]);
    // Une cible devenue illégale : rien ne se passe.
    const rate = regler(deplacer(active, bonne, "exile", "p2"));
    expect(zones(rate, art, bonne)).toEqual(["battlefield", "exile"]);
  });

  it("Aeon Chronicler : Suspend X, X payé (au moins 1), une carte par marqueur retiré", () => {
    let g = partie(2), id: string;
    const chronique = real("Aeon Chronicler", { ...corps(0, 0), power: "*", toughness: "*", manaCost: "{3}{U}{U}", manaValue: 5 });
    expect(suspendInfo(chronique)).toEqual({ count: 1, cost: "{X}{3}{U}", x: true });
    [g, id] = inHand(g, "p1", chronique);
    g = mana(g, { U: 1, C: 5 });
    refuse(g, "p1", { type: "suspend", cardId: id } as never);
    refuse(g, "p1", { type: "suspend", cardId: id, x: 0 } as never);
    refuse(g, "p1", { type: "suspend", cardId: id, x: 3 } as never);
    g = act(g, "p1", { type: "suspend", cardId: id, x: 2 } as never);
    expect([zone(g, id), g.cards[id]!.counters.time]).toEqual(["exile", 2]);
    g = avancer(g, (s) => s.turn.number === 3 && s.turn.step === "upkeep");
    const avant = main(g, "p1");
    g = regler(keepTriggerOrder(g));
    expect([g.cards[id]!.counters.time, main(g, "p1") - avant]).toEqual([1, 1]);
  });
});

describe("partie 5d : autres permanents", () => {
  it("C.A.M.P. : Fortify, puis un Junk si la créature partage une couleur avec le mana produit", () => {
    const essai = (couleur: string) => {
      let g = partie(2), camp: string, foret: string, c: string;
      [g, camp] = put(g, "p1", real("C.A.M.P."));
      [g, foret] = put(g, "p1", terrain("Forest"), 1);
      [g, c] = put(g, "p1", ours("Colon", 2, 2, { colors: [couleur] }), 2);
      g = regler(activer(mana(g, { C: 3 }), camp, 0, [carte(foret)]));
      expect(g.cards[camp]!.attachedTo).toBe(foret);
      g = act(g, "p1", { type: "tapForMana", cardId: foret } as never);
      g = viserEnAttente(g, [carte(c)]);
      return [g.cards[c]!.counters["+1/+1"], jetons(g, "p1", "Junk").length];
    };
    expect([essai("G"), essai("U")]).toEqual([[1, 1], [1, 0]]);
  });

  it("C.A.M.P. : Fortify ne vise pas une créature et suit le rythme d'un rituel", () => {
    let g = partie(2), camp: string, c: string;
    [g, camp] = put(g, "p1", real("C.A.M.P."));
    [g, c] = put(g, "p1", ours(), 1);
    refuse(mana(g, { C: 3 }), "p1", { type: "activateAbility", cardId: camp, index: 0, targets: [carte(c)] } as never);
  });

  it("Dead Man's Chest : la force connue, la bibliothèque du propriétaire, mana de n'importe quel type", () => {
    let g = partie(2), proie: string, coffre: string, dessus: string;
    [g, proie] = put(g, "p2", ours("Proie", 3, 3));
    [g, dessus] = inLibrary(g, "p2", fakeCard("Bleu", { typeLine: "Creature — Fish", oracleText: "", manaCost: "{U}", manaValue: 1, colors: ["U"], ...corps(1, 1) }), 0);
    [g, coffre] = inHand(g, "p1", real("Dead Man's Chest"));
    g = regler(act(g, "p1", { type: "castSpell", cardId: coffre, targets: [carte(proie)] } as never));
    const avant = g.players.p2!.zones.library.length;
    g = lancer(g, detruire(), [carte(proie)]);
    expect([avant - g.players.p2!.zones.library.length, zone(g, dessus)]).toEqual([3, "exile"]);
    g = regler(act(mana(g, { C: 1 }), "p1", { type: "castSpell", cardId: dessus } as never));
    expect([zone(g, dessus), g.cards[dessus]!.controllerId]).toEqual(["battlefield", "p1"]);
  });

  it("Share the Spoils : une seule carte par tour, à toute couleur de mana, puis le joueur exile sa carte du dessus", () => {
    let g = partie(2), butin: string, a: string, b: string;
    [g, a] = inLibrary(g, "p1", rituel("Rouge", 1), 0);
    g.cardData[g.cards[a]!.cardId]!.manaCost = "{R}";
    [g, b] = inLibrary(g, "p2", terrain("Forêt adverse"), 0);
    [g, butin] = inHand(g, "p1", real("Share the Spoils"));
    g = regler(act(g, "p1", { type: "castSpell", cardId: butin } as never));
    expect(zones(g, a, b)).toEqual(["exile", "exile"]);
    const dessus = g.players.p1!.zones.library[0]!;
    // Mana incolore : pas une couleur (106.6, « mana of any color »).
    g = act(mana(g, { G: 1 }), "p1", { type: "castSpell", cardId: a } as never);
    g = regler(g);
    expect([pv(g, "p1"), zone(g, dessus)]).toEqual([41, "exile"]);
    refuse(g, "p1", { type: "playLand", cardId: b } as never);
    g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "main1");
    const sien = g.players.p2!.zones.library[0]!;
    g = regler(act(g, "p2", { type: "playLand", cardId: b } as never));
    expect([zone(g, b), g.cards[b]!.controllerId, zone(g, sien)]).toEqual(["battlefield", "p2", "exile"]);
  });

  it("Share the Spoils : revenu en jeu, il ne retrouve pas les cartes exilées avant (400.7)", () => {
    let g = partie(2), butin: string, a: string;
    [g, a] = inLibrary(g, "p1", rituel("Sort", 0), 0);
    [g, butin] = inHand(g, "p1", real("Share the Spoils"));
    g = regler(act(g, "p1", { type: "castSpell", cardId: butin } as never));
    g = regler(deplacer(deplacer(g, butin, "exile"), butin, "battlefield"));
    refuse(g, "p1", { type: "castSpell", cardId: a } as never);
  });

  it("Bitter Feud : blessures doublées entre les deux joueurs choisis seulement", () => {
    let g = partie(), c2: string;
    [g, c2] = put(g, "p2", ours("Témoin", 1, 20));
    const deux = selon([/joueur/, "p1"]);
    let premier = true;
    g = lancer(g, real("Bitter Feud"), [], {}, (c) => {
      const id = c.options.some((o) => o.id === "p1") && premier ? "p1" : c.options.some((o) => o.id === "p2") ? "p2" : deux(c);
      premier = false;
      return id;
    });
    const feud = g.players.p1!.zones.battlefield.map((id) => g.cards[id]!).find((k) => k.chosenPlayers)!;
    expect([...feud.chosenPlayers!].sort()).toEqual(["p1", "p2"]);
    const tir = (t: Cible) => (g = lancer(g, rituel("Tir", 0, "Tir deals 3 damage to any target."), [t]));
    tir(joueur("p2"));
    tir(joueur("p3"));
    tir(joueur("p1"));
    tir(carte(c2));
    expect([pv(g, "p1"), pv(g, "p2"), pv(g, "p3"), g.cards[c2]!.damage]).toEqual([37, 34, 37, 6]);
  });

  it("Ugin's Mastery : retourne une créature face cachée en attaquant avec 6 de force", () => {
    let g = partie(2), gros: string;
    [g] = put(g, "p1", real("Ugin's Mastery"));
    [g, gros] = put(g, "p1", ours("Gros", 6, 6), 1);
    [g] = inLibrary(g, "p1", ours("Surprise", 4, 4), 0);
    g = lancer(g, ours("Incolore", 1, 1, { colors: [] }));
    const cachee = g.players.p1!.zones.battlefield.find((id) => g.cards[id]!.faceDown)!;
    g = regler(attaquer(g, { [gros]: "p2" }));
    const decide = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision);
    if (decide) g = act(g, "p1", { type: "decideOptional", cardId: decide, accept: true } as never);
    g = regler(g, (c) => (c.options.some((o) => o.id === cachee) ? cachee : conseil(c)));
    expect([!!g.cards[cachee]!.faceDown, ...force(g, cachee)]).toEqual([false, 4, 4]);
  });
});
