// Cartes manquantes, lot O1 (remplacements) : une carte (ou une règle) par test ; la lecture et la fumée sont dans `lots/manquantes-o1`.
import { describe, expect, it } from "vitest";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, keepTriggerOrder, newTestGame, advanceUntil, nextStepNoBlocks } from "./helpers.js";
import { act, creature, inHand, inLibrary, put, refuse, toMain } from "./argentum-helpers.js";
import { colorsOf, creatureStats, hasKeyword } from "../src/combat.js";
import { currentTypeLine } from "../src/reducer.js";
import { parsePermanentAbilities } from "../src/triggers.js";
import lot from "./lots/manquantes-o1.json" with { type: "json" };


type Cible = { kind: "card" | "player"; id: string };
type Choix = (c: NonNullable<GameState["replacementChoice"]>) => string;
const conseil: Choix = (c) => c.recommended ?? c.options[0]!.id;

function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (lot.cartes as unknown as { carte: CardData }[]).find((x) => x.carte.name === name)?.carte;
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { typeLine: c.typeLine, oracleText: c.oracleText, keywords: c.keywords, power: c.power, toughness: c.toughness, manaCost: "{0}", ...extra });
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

/** Lance un sort proposé pendant une résolution (`pendingCast`). */
const lancerPropose = (g: GameState, id: string, choix: Choix = conseil, targets: Cible[] = []) => regler(act(g, "p1", { type: "castSpell", cardId: id, ...(targets.length ? { targets } : {}) } as never), choix);
/** Qui prend les décisions de ce joueur (723). */
const decideur = (g: GameState, j: string) => (g.turnControl?.controlledId === j ? g.turnControl.controllerId : j);
/** `p1` ne peut pas lancer ce sort sur ces cibles. */
const refuseSort = (g: GameState, k: CardData, targets: Cible[]) => {
  const [h, id] = inHand(g, "p1", k);
  refuse(h, "p1", { type: "castSpell", cardId: id, targets } as never);
};

describe("cartes manquantes, lot O1 : sorts et capacités", () => {
  it("#1249 : « If you do, A, then B » : B n'a pas lieu si le coût n'est pas payé", () => {
    const texte = "You may sacrifice a creature. If you do, draw a card, then you gain 5 life.";
    // La carte lancée quitte la main : - 1.
    const k = rituel("Marché", 0, texte);
    const [g] = put(partie(), "p1", ours());
    const [avant, vie] = [main(g, "p1"), pv(g, "p1")];
    const non = lancer(g, k, [], {}, selon([/./, "no"]));
    expect([main(non, "p1") - avant, pv(non, "p1") - vie]).toEqual([-1, 0]);
    const oui = lancer(g, k, [], {}, selon([/./, "yes"]));
    expect([main(oui, "p1") - avant, pv(oui, "p1") - vie]).toEqual([0, 5]);
  });

  it("Lord Skitter's Butcher : le deuxième mode ne regarde ni ne pioche sans sacrifice", () => {
    const lu = parsePermanentAbilities(real("Lord Skitter's Butcher").oracleText, "Lord Skitter's Butcher", "Creature").triggers[0]!;
    expect(lu.effects.modes!.list[1]!.effects.slice(1).every((e) => e.ifPaid === true)).toBe(true);
  });

  it("Gandalf's Sanction : l'excès va au contrôleur de la créature", () => {
    let g = partie();
    for (let i = 0; i < 5; i++) g = auCimetiere(g, "p1", rituel(`R${i}`), i)[0];
    let a: string;
    [g, a] = put(g, "p2", ours("Cible", 2, 2));
    const vie = pv(g, "p2");
    g = lancer(g, real("Gandalf's Sanction"), [carte(a)]);
    expect(zone(g, a)).toBe("graveyard");
    expect(pv(g, "p2")).toBe(vie - 3);
  });

  it("Delay : le sort contrecarré est exilé avec trois marqueurs et gagne la suspension", () => {
    let g = partie();
    let s: string, d: string;
    [g, s] = inHand(g, "p1", rituel("Sort", 0));
    [g, d] = inHand(g, "p2", real("Delay"));
    g = act(g, "p1", { type: "castSpell", cardId: s } as never);
    g = act(g, "p1", { type: "passPriority" });
    g = regler(act(g, "p2", { type: "castSpell", cardId: d, targets: [carte(s)] } as never));
    expect(zone(g, s)).toBe("exile");
    expect(g.cards[s]!.counters["time"]).toBe(3);
    const vie = pv(g, "p1");
    g = avancer(g, (x) => x.turn.activePlayerId === "p1" && x.turn.step === "upkeep" && x.stack.length === 0 && x.turn.number > 1);
    expect(g.cards[s]!.counters["time"]).toBe(2);
    expect(pv(g, "p1")).toBe(vie);
  });

  it("Green Sun's Twilight : X + 1 cartes révélées, la créature et le terrain en main", () => {
    let g = partie();
    let c: string, t: string;
    [g, c] = inLibrary(g, "p1", ours("Trouvée"), 0);
    [g, t] = inLibrary(g, "p1", terrain("Forêt"), 1);
    g = lancer(mana(g, { G: 4 }), real("Green Sun's Twilight", { manaCost: "{X}" }), [], { x: 2 });
    const pris = regler(g, conseil, [c, t]);
    expect(zones(pris, c, t)).toEqual(["hand", "hand"]);
  });

  it("Cut Propulsion : le double si la créature vole", () => {
    let g = partie();
    let a: string, b: string;
    [g, a] = put(g, "p2", ours("Marcheur", 3, 9));
    [g, b] = put(g, "p2", ours("Volant", 3, 9, { oracleText: "Flying", keywords: ["Flying"] }), 1);
    g = lancer(g, real("Cut Propulsion"), [carte(a)]);
    g = lancer(g, real("Cut Propulsion"), [carte(b)]);
    expect([g.cards[a]!.damage, g.cards[b]!.damage]).toEqual([3, 6]);
  });

  it("Goblin Charbelcher : le double si le terrain révélé est une montagne", () => {
    for (const [type, mal] of [["Mountain", 4], ["Forest", 2]] as const) {
      let g = partie();
      let c: string;
      [g, c] = put(g, "p1", real("Goblin Charbelcher"));
      [g] = inLibrary(g, "p1", rituel("A"), 0);
      [g] = inLibrary(g, "p1", rituel("B"), 1);
      [g] = inLibrary(g, "p1", terrain(type, `Basic Land — ${type}`), 2);
      const vie = pv(g, "p2");
      g = regler(activer(mana(g, { C: 3 }), c, 0, [joueur("p2")]));
      expect(pv(g, "p2")).toBe(vie - mal);
    }
  });

  it("Anoint with Affliction : valeur de mana 3 ou moins, sauf contrôleur corrompu", () => {
    let g = partie();
    let a: string;
    [g, a] = put(g, "p2", ours("Grosse", 5, 5, { manaValue: 6, manaCost: "{6}" }));
    expect(zone(lancer(g, real("Anoint with Affliction"), [carte(a)]), a)).toBe("battlefield");
    const h = structuredClone(g);
    h.players["p2"]!.poison = 3;
    expect(zone(lancer(h, real("Anoint with Affliction"), [carte(a)]), a)).toBe("exile");
  });

  it("Bane's Contingency : regard et pioche seulement si le sort visait un commandant", () => {
    let g = partie();
    let cible: string, s: string, b: string;
    [g, cible] = put(g, "p1", ours("Ours"));
    [g, s] = inHand(g, "p2", rituel("Meurtre", 0, "Destroy target creature."));
    [g, b] = inHand(g, "p1", real("Bane's Contingency"));
    const essai = (g0: GameState) => {
      let h = structuredClone(g0);
      h.cardData[h.cards[s]!.cardId] = { ...h.cardData[h.cards[s]!.cardId]!, typeLine: "Instant" };
      h = act(h, "p2", { type: "castSpell", cardId: s, targets: [carte(cible)] } as never);
      while (h.priority!.playerId !== "p1") h = act(h, h.priority!.playerId, { type: "passPriority" });
      const avant = main(h, "p1");
      h = regler(act(h, "p1", { type: "castSpell", cardId: b, targets: [carte(s)] } as never));
      expect(zones(h, s, cible)).toEqual(["graveyard", "battlefield"]);
      return main(h, "p1") - avant;
    };
    expect(essai(g)).toBe(-1);
    const avecCommandant = structuredClone(g);
    avecCommandant.cards[cible]!.isCommander = true;
    expect(essai(avecCommandant)).toBe(0);
  });

  it("Teachings of the Archaics : deux cartes, ou trois avec quatre cartes d'écart, sinon rien", () => {
    const essai = (plus: number) => {
      let g = partie();
      const voulu = main(g, "p1") + plus;
      g = structuredClone(g);
      for (const p of ["p2", "p3"]) g.players[p]!.zones.hand.splice(0);
      while (g.players["p2"]!.zones.hand.length < voulu) {
        const id = g.players["p2"]!.zones.library.pop()!;
        g.cards[id]!.zone = "hand";
        g.players["p2"]!.zones.hand.push(id);
      }
      const k = real("Teachings of the Archaics");
      const avant = main(g, "p1");
      return main(lancer(g, k), "p1") - avant;
    };
    // La carte lancée quitte la main : - 1.
    expect([essai(-1), essai(1), essai(5)]).toEqual([-1, 1, 2]);
  });

  it("Mythos of Snapdax : chacun garde un permanent de chaque type", () => {
    let g = partie();
    const mis: string[] = [];
    for (const k of [ours("A"), ours("B"), artefact("C"), artefact("D"), terrain("Forêt")]) {
      let id: string;
      [g, id] = put(g, "p2", k);
      mis.push(id);
    }
    g = lancer(g, real("Mythos of Snapdax"));
    const reste = mis.filter((id) => zone(g, id) === "battlefield");
    expect(reste).toHaveLength(3);
    expect(reste).toContain(mis[4]);
  });

  it("Fblthp : mélangé quand un sort le vise ; une carte piochée depuis la main", () => {
    let g = partie();
    const avant = main(g, "p1");
    g = lancer(g, real("Fblthp, the Lost", corps(1, 1)));
    expect(main(g, "p1")).toBe(avant);
    const f = g.players["p1"]!.zones.battlefield.find((id) => nomDe(g, id).startsWith("Fblthp"))!;
    g = lancer(g, detruire(), [carte(f)]);
    expect(g.players["p1"]!.zones.library.some((id) => nomDe(g, id).startsWith("Fblthp"))).toBe(true);
  });

  it("Yidaro : mélangé, puis mis en jeu au quatrième recyclage", () => {
    let g = partie();
    for (let n = 1; n <= 4; n++) {
      let y: string;
      [g, y] = inHand(g, "p1", real("Yidaro, Wandering Monster", corps(8, 8)));
      g = regler(act(mana(g, { R: 1, C: 1 }), "p1", { type: "activateAbility", cardId: y, index: 0 } as never));
      const ou = (["library", "battlefield", "graveyard"] as const).find((z) => g.players["p1"]!.zones[z].some((id) => nomDe(g, id).startsWith("Yidaro")));
      expect([n, n < 4 || zone(g, y) === "battlefield" ? ou : "absent"]).toEqual([n, "library"]);
    }
  });

  it("Back for Seconds : marchandé, une des cartes peut aller sur le champ de bataille", () => {
    let g = partie();
    let a: string, b: string, art: string;
    [g, a] = auCimetiere(g, "p1", ours("Petite", 2, 2, { manaValue: 3 }), 0);
    [g, b] = auCimetiere(g, "p1", ours("Grosse", 7, 7, { manaValue: 7 }), 1);
    [g, art] = put(g, "p1", artefact("Offrande"));
    const sans = lancer(g, real("Back for Seconds"), [carte(a), carte(b)]);
    expect(zones(sans, a, b)).toEqual(["hand", "hand"]);
    const avec = lancer(g, real("Back for Seconds"), [carte(a), carte(b)], { bargain: art }, (c) => c.options.find((o) => o.id === a)?.id ?? c.options.find((o) => o.id === "yes")?.id ?? conseil(c));
    expect(zones(avec, a, b, art)).toEqual(["battlefield", "hand", "graveyard"]);
  });

  it("Shilgengar : autant de Sang que l'endurance de l'Ange sacrifié, un seul sinon", () => {
    let g = partie();
    let s: string, ange: string, o: string;
    [g, s] = put(g, "p1", real("Shilgengar, Sire of Famine", corps(6, 6)));
    [g, ange] = put(g, "p1", ours("Ange", 4, 5, { typeLine: "Creature — Angel" }), 1);
    [g, o] = put(g, "p1", ours("Ours"), 2);
    g = regler(activer(g, s, 0, [], { sacrifice: [o] }));
    expect(jetons(g, "p1")).toHaveLength(1);
    g = regler(activer(g, s, 0, [], { sacrifice: [ange] }));
    expect(jetons(g, "p1")).toHaveLength(6);
  });

  it("The Eagles Are Coming! : plusieurs créatures si kické, un jeton par créature au prochain entretien", () => {
    let g = partie();
    let a: string, b: string, k: string;
    [g, a] = put(g, "p1", ours("A"));
    [g, b] = put(g, "p1", ours("B"));
    [g, k] = inHand(g, "p1", real("The Eagles Are Coming!"));
    g = mana(g, { W: 2, C: 2 });
    g = regler(act(g, "p1", { type: "castSpell", cardId: k, kicked: true, targets: [carte(a), carte(b)] } as never));
    expect(zones(g, a, b)).toEqual(["hand", "hand"]);
    expect(jetons(g, "p1")).toHaveLength(0);
    g = avancer(g, (x) => x.turn.number === 2 && x.turn.step === "draw");
    expect(jetons(g, "p1", "Bird")).toHaveLength(2);
  });

  it("Dragon's Fire : la force du Dragon révélé à la place de 3", () => {
    let g = partie();
    let a: string, d: string, k: string;
    [g, a] = put(g, "p2", ours("Cible", 9, 9));
    [g, k] = inHand(g, "p1", real("Dragon's Fire"));
    [g, d] = inHand(g, "p1", ours("Dragon", 6, 6, { typeLine: "Creature — Dragon" }), 1);
    const sans = regler(act(g, "p1", { type: "castSpell", cardId: k, targets: [carte(a)] } as never));
    expect(sans.cards[a]!.damage).toBe(3);
    const avec = regler(act(g, "p1", { type: "castSpell", cardId: k, targets: [carte(a)], payOptional: true, extraCosts: [{ cards: [d] }] } as never));
    expect([avec.cards[a]!.damage, zone(avec, d)]).toEqual([6, "hand"]);
  });

  it("Secret of Bloodbending : contrôle la phase de combat seulement, le tour entier si payé", () => {
    let g = partie();
    g = lancer(g, real("Secret of Bloodbending"), [joueur("p2")]);
    g = avancer(g, (x) => x.turn.activePlayerId === "p2" && x.turn.step === "main1");
    expect(decideur(g, "p2")).toBe("p2");
    g = avancer(g, (x) => x.turn.activePlayerId === "p2" && x.turn.step === "beginCombat");
    expect(decideur(g, "p2")).toBe("p1");
    for (let i = 0; i < 8 && g.turn.step !== "main2"; i++) g = act(g, "p1", { type: "nextStep" } as never);
    expect(g.turn.step).toBe("main2");
    expect(decideur(g, "p2")).toBe("p2");
  });
});

describe("cartes manquantes, lot O1 : permanents", () => {
  it("Nowhere to Run : l'anti-sort et le talisman adverses ne protègent plus", () => {
    let g = partie();
    let a: string, b: string;
    [g, a] = put(g, "p2", ours("Talisman", 2, 5, { oracleText: "Hexproof", keywords: ["Hexproof"] }));
    [g, b] = put(g, "p2", ours("Gardée", 2, 2, { oracleText: "Ward {3}", keywords: ["Ward"] }), 1);
    refuseSort(g, detruire(), [carte(a)]);
    [g] = put(g, "p1", real("Nowhere to Run"));
    g = viserEnAttente(g, [carte(a)]);
    expect(zone(lancer(g, detruire(), [carte(a)]), a)).toBe("graveyard");
    expect(zone(lancer(g, detruire(), [carte(b)]), b)).toBe("graveyard");
  });

  it("Glaring Spotlight : seulement pour tes sorts", () => {
    let g = partie();
    let a: string;
    [g, a] = put(g, "p2", ours("Talisman", 2, 2, { oracleText: "Hexproof", keywords: ["Hexproof"] }));
    [g] = put(g, "p1", real("Glaring Spotlight"));
    expect(zone(lancer(g, detruire(), [carte(a)]), a)).toBe("graveyard");
    let s: string;
    [g, s] = inHand(g, "p3", { ...detruire(), typeLine: "Instant" });
    refuse(g, "p3", { type: "castSpell", cardId: s, targets: [carte(a)] } as never);
  });

  it("Damping Sphere : un terrain à deux mana ne donne que {C} ; chaque sort coûte un de plus par autre sort", () => {
    let g = partie();
    let t: string;
    [g] = put(g, "p2", real("Damping Sphere"));
    [g, t] = put(g, "p1", fakeCard("Temple", { typeLine: "Land", oracleText: "{T}: Add {C}{C}.", manaCost: "" }));
    g = act(g, "p1", { type: "tapForMana", cardId: t } as never);
    expect(Object.values(g.players["p1"]!.manaPool).reduce((a, b) => a + b, 0)).toBe(1);
    g = lancer(mana(g, { C: 2 }), rituel("Un", 0));
    let s: string;
    [g, s] = inHand(g, "p1", rituel("Deux", 0));
    const pauvre = mana(g, { C: -3 });
    expect(() => act(pauvre, "p1", { type: "castSpell", cardId: s } as never)).toThrow();
    g = regler(act(g, "p1", { type: "castSpell", cardId: s } as never));
    expect(g.players["p1"]!.manaPool.C).toBe(2);
  });

  it("Phyrexian Unlife : à 0 PV ou moins, les blessures deviennent du poison", () => {
    let g = partie();
    [g] = put(g, "p1", real("Phyrexian Unlife"));
    g = structuredClone(g);
    g.players["p1"]!.life = 2;
    const eclair = (n: number) => rituel("Éclair", 0, `~ deals ${n} damage to target player.`.replace("~", "Éclair"));
    g = lancer(g, eclair(3), [joueur("p1")]);
    expect([pv(g, "p1"), g.players["p1"]!.hasConceded]).toEqual([-1, false]);
    g = lancer(g, eclair(4), [joueur("p1")]);
    expect([pv(g, "p1"), g.players["p1"]!.poison]).toEqual([-1, 4]);
  });

  it("Zur's Weirding : un autre joueur paie 2 PV pour envoyer la carte au cimetière", () => {
    let g = partie();
    let c: string;
    [g] = put(g, "p1", real("Zur's Weirding"));
    [g, c] = inLibrary(g, "p1", ours("Révélée"), 0);
    const pioche = rituel("Pioche", 0, "Draw a card.");
    const vies = () => ["p2", "p3"].reduce((s, j) => s + pv(g, j), 0);
    const avant = vies();
    expect(zone(lancer(g, pioche, [], {}, selon([/./, "no"])), c)).toBe("hand");
    g = lancer(g, pioche, [], {}, selon([/./, "oui"]));
    expect(zone(g, c)).toBe("graveyard");
    expect(vies()).toBe(avant - 2);
  });

  it("Uba Mask : la carte piochée est exilée face visible et se joue ce tour", () => {
    let g = partie();
    let c: string;
    [g] = put(g, "p2", real("Uba Mask"));
    [g, c] = inLibrary(g, "p1", rituel("Éphémère chance", 0), 0);
    g = lancer(g, rituel("Pioche", 0, "Draw a card."));
    expect(zone(g, c)).toBe("exile");
    const vie = pv(g, "p1");
    g = regler(act(g, "p1", { type: "castSpell", cardId: c } as never));
    expect(pv(g, "p1")).toBe(vie + 1);
  });

  it("Scion of Halaster : la première pioche du tour trie deux cartes, pas la seconde", () => {
    let g = partie();
    let chef: string, a: string, b: string;
    [g] = put(g, "p1", real("Scion of Halaster"));
    [g, chef] = put(g, "p1", ours("Chef"), 1);
    g = structuredClone(g);
    g.cards[chef]!.isCommander = true;
    delete g.players["p1"]!.drawReplacedOnce;
    [g, a] = inLibrary(g, "p1", ours("Dessus"), 0);
    [g, b] = inLibrary(g, "p1", ours("Dessous"), 1);
    const pioche = rituel("Pioche", 0, "Draw a card.");
    const avant = g.players["p1"]!.zones.graveyard.length;
    g = lancer(g, pioche);
    expect([zone(g, a), zone(g, b)].sort()).toEqual(["graveyard", "hand"]);
    g = lancer(g, pioche);
    expect(g.players["p1"]!.zones.graveyard.length).toBe(avant + 3);
  });

  it("Pulmonic Sliver : un Slivoïde qui meurt peut aller sur la bibliothèque, pas une autre créature", () => {
    let g = partie();
    let s: string, o: string;
    [g] = put(g, "p2", real("Pulmonic Sliver", corps(3, 3)));
    [g, s] = put(g, "p1", ours("Slivoïde", 1, 1, { typeLine: "Creature — Sliver" }));
    [g, o] = put(g, "p1", ours("Ours"), 1);
    const oui = lancer(g, detruire(), [carte(s)], {}, selon([/./, "yes"]));
    expect(nomDe(oui, oui.players["p1"]!.zones.library[0]!)).toBe("Slivoïde");
    expect(zone(lancer(g, detruire(), [carte(s)], {}, selon([/./, "no"])), s)).toBe("graveyard");
    expect(zone(lancer(g, detruire(), [carte(o)], {}, selon([/./, "yes"])), o)).toBe("graveyard");
  });

  it("Guile : le sort contrecarré est exilé et se joue gratuitement", () => {
    let g = partie();
    let s: string, c: string;
    [g] = put(g, "p1", real("Guile", corps(6, 6)));
    [g, s] = inHand(g, "p2", { ...rituel("Gain", 3, "You gain 4 life."), typeLine: "Instant" });
    [g, c] = inHand(g, "p1", { ...rituel("Contresort", 0, "Counter target spell."), typeLine: "Instant" });
    g = mana(g, { C: 3 }, "p2");
    g = act(g, "p2", { type: "castSpell", cardId: s } as never);
    while (g.priority!.playerId !== "p1") g = act(g, g.priority!.playerId, { type: "passPriority" });
    g = regler(act(g, "p1", { type: "castSpell", cardId: c, targets: [carte(s)] } as never));
    expect(zone(g, s)).toBe("exile");
    const vie = pv(g, "p1");
    if (g.pendingCast) g = lancerPropose(g, s);
    else g = regler(act(g, "p1", { type: "castSpell", cardId: s } as never));
    expect(pv(g, "p1")).toBe(vie + 4);
  });

  it("Agatha's Soul Cauldron : les créatures avec un marqueur ont la capacité de la carte exilée", () => {
    let g = partie();
    let ch: string, a: string, m: string;
    [g, ch] = put(g, "p1", real("Agatha's Soul Cauldron"));
    [g, a] = put(g, "p1", ours("Ours", 2, 2), 1);
    [g, m] = auCimetiere(g, "p2", ours("Savante", 1, 1, { oracleText: "{G}: You gain 3 life." }), 0);
    g = viserEnAttente(regler(activer(g, ch, 0, [carte(m)])), [carte(a)]);
    expect(zone(g, m)).toBe("exile");
    expect(force(g, a)).toEqual([3, 3]);
    const vie = pv(g, "p1");
    // Du mana bleu paie {G} : « as though it were mana of any color ».
    g = regler(activer(mana(g, { U: 1 }), a, 0));
    expect(pv(g, "p1")).toBe(vie + 3);
  });

  it("Drana and Linvala : a les capacités activées des créatures adverses, qui ne s'activent plus", () => {
    let g = partie();
    let d: string, a: string;
    [g, a] = put(g, "p2", ours("Savante", 1, 1, { oracleText: "{G}: You gain 3 life." }));
    [g, d] = put(g, "p1", real("Drana and Linvala", corps(3, 4)));
    const vie = pv(g, "p1");
    const h = regler(activer(mana(g, { B: 1 }), d, 0));
    expect(pv(h, "p1")).toBe(vie + 3);
    const chezP2 = mana(g, { G: 1 }, "p2");
    expect(() => activer(chezP2, a, 0, [], {}, "p2")).toThrow();
  });

  it("Omnath : le mana perdu devient noir", () => {
    let g = partie();
    [g] = put(g, "p1", real("Omnath, Locus of All", corps(4, 4)));
    g = mana(g, { G: 2 });
    g = avancer(g, (x) => x.turn.step === "beginCombat");
    expect([g.players["p1"]!.manaPool.G, g.players["p1"]!.manaPool.B]).toEqual([0, 2]);
  });

  it("Ozai : vole et indestructible avec six manas en réserve", () => {
    let g = partie();
    let o: string;
    [g, o] = put(g, "p1", real("Ozai, the Phoenix King", corps(7, 7)));
    expect(hasKeyword(g, g.cards[o]!, "Flying")).toBe(false);
    g = mana(g, { R: 6 });
    expect([hasKeyword(g, g.cards[o]!, "Flying"), hasKeyword(g, g.cards[o]!, "Indestructible")]).toEqual([true, true]);
  });

  it("Mycosynth Lattice : tout est artefact et incolore", () => {
    let g = partie();
    let a: string;
    [g, a] = put(g, "p2", ours("Ourse verte", 2, 2, { colors: ["G"] }));
    [g] = put(g, "p1", real("Mycosynth Lattice"));
    expect(currentTypeLine(g, g.cards[a]!)).toMatch(/Artifact/);
    expect(colorsOf(g, g.cards[a]!)).toEqual([]);
  });

  it("Frenzied Saddlebrute : une créature tout juste arrivée attaque un adversaire de son contrôleur, pas lui", () => {
    let g = partie();
    let a: string;
    [g] = put(g, "p2", real("Frenzied Saddlebrute", corps(5, 4)));
    [g, a] = inHand(g, "p1", ours("Neuve"));
    g = regler(act(g, "p1", { type: "castSpell", cardId: a } as never));
    expect(() => attaquer(g, { [a]: "p2" })).toThrow();
    expect(attaquer(g, { [a]: "p3" }).combat!.attackers[a]).toBe("p3");
  });

  it("Masako : une créature engagée peut bloquer", () => {
    let g = partie();
    let a: string, b: string;
    [g, a] = put(g, "p1", ours("Attaquante"));
    [g, b] = put(g, "p2", ours("Bloqueuse"));
    g = structuredClone(g);
    g.cards[a]!.summoningSick = false;
    g.cards[b]!.tapped = true;
    const bloquer = (h: GameState) => act(advanceUntil(attaquer(h, { [a]: "p2" }), (s) => s.turn.step === "declareBlockers"), "p2", { type: "declareBlockers", blocks: [{ cardId: b, attackerId: a }] } as never);
    expect(() => bloquer(g)).toThrow();
    [g] = put(g, "p2", real("Masako the Humorless", corps(2, 1)), 1);
    expect(() => bloquer(g)).not.toThrow();
  });

  it("Deification : le planeswalker garde une loyauté si tu as une créature", () => {
    let g = partie();
    let w: string;
    [g, w] = put(g, "p1", fakeCard("Jace", { typeLine: "Legendary Planeswalker — Jace", oracleText: "", loyalty: "3", manaCost: "{0}" } as never));
    g = structuredClone(g);
    g.cards[w]!.counters = { loyalty: 3 };
    g = lancer(g, real("Deification"), [], {}, selon([/./, "Jace"]));
    const d = g.players["p1"]!.zones.battlefield.find((id) => nomDe(g, id) === "Deification")!;
    g = structuredClone(g);
    g.cards[d]!.chosenType = "Jace";
    const pluie = (h: GameState) => lancer(h, rituel("Pluie", 0, "Pluie deals 5 damage to each planeswalker."));
    expect(zone(pluie(g), w)).toBe("graveyard");
    [g] = put(g, "p1", ours("Fidèle"), 1);
    const sauve = pluie(g);
    expect([zone(sauve, w), sauve.cards[w]!.counters["loyalty"]]).toEqual(["battlefield", 1]);
  });

  it("Intellect Devourer : les cartes exilées reviennent en main quand il part", () => {
    let g = partie();
    const [m2, m3] = [main(g, "p2"), main(g, "p3")];
    g = lancer(g, real("Intellect Devourer", corps(2, 4)));
    expect([main(g, "p2"), main(g, "p3")]).toEqual([m2 - 1, m3 - 1]);
    const i = g.players["p1"]!.zones.battlefield.find((id) => nomDe(g, id) === "Intellect Devourer")!;
    g = lancer(g, detruire(), [carte(i)]);
    expect([main(g, "p2"), main(g, "p3")]).toEqual([m2, m3]);
  });

  it("Curse of Hospitality : trample contre le joueur enchanté, et sa carte du dessus se joue", () => {
    let g = partie();
    let a: string, c: string, m: string;
    [g, a] = put(g, "p1", ours("Attaquante", 3, 3));
    [g, m] = put(g, "p1", real("Curse of Hospitality"), 1);
    [g, c] = inLibrary(g, "p2", rituel("Volée", 0), 0);
    g = structuredClone(g);
    g.cards[a]!.summoningSick = false;
    g.cards[m]!.attachedPlayer = "p2";
    g = attaquer(g, { [a]: "p2" });
    expect(hasKeyword(g, g.cards[a]!, "Trample")).toBe(true);
    g = avancer(g, (x) => x.turn.step === "main2");
    expect(zone(g, c)).toBe("exile");
    const vie = pv(g, "p1");
    g = regler(act(g, "p1", { type: "castSpell", cardId: c } as never));
    expect(pv(g, "p1")).toBe(vie + 1);
  });

  it("Taii Wakeen : X de plus aux blessures hors combat ; une carte si elles égalent l'endurance", () => {
    let g = partie();
    let t: string, a: string;
    [g, t] = put(g, "p1", real("Taii Wakeen, Perfect Shot", corps(2, 3)));
    [g, a] = put(g, "p2", ours("Cible", 4, 4));
    g = structuredClone(g);
    g.cards[t]!.summoningSick = false;
    g = regler(activer(mana(g, { C: 2 }), t, 0, [], { x: 2 }));
    const avant = main(g, "p1");
    g = lancer(g, rituel("Éclair", 0, "Éclair deals 2 damage to target creature."), [carte(a)]);
    expect(zone(g, a)).toBe("graveyard");
    expect(main(g, "p1")).toBe(avant);
  });

  it("Mavinda : {8} de plus si le sort ne vise pas une créature à toi", () => {
    let g = partie();
    let m: string, s: string, ami: string, autre: string;
    [g, m] = put(g, "p1", real("Mavinda, Students' Advocate", corps(2, 3)));
    [g, ami] = put(g, "p1", ours("Amie"), 1);
    [g, autre] = put(g, "p2", ours("Autre"));
    [g, s] = auCimetiere(g, "p1", rituel("Bénédiction", 1, "Target creature gets +1/+1 until end of turn."));
    g = regler(activer(g, m, 0, [carte(s)]));
    g = mana(g, { C: 1 });
    expect(() => act(g, "p1", { type: "castSpell", cardId: s, targets: [carte(autre)] } as never)).toThrow();
    g = regler(act(g, "p1", { type: "castSpell", cardId: s, targets: [carte(ami)] } as never));
    expect(force(g, ami)).toEqual([3, 3]);
    expect(zone(g, s)).toBe("exile");
  });

  it("The Blue Spirit et Radagast : la première créature du tour a le flash", () => {
    for (const nom of ["The Blue Spirit", "Radagast of Rhosgobel"]) {
      let g = partie();
      let a: string, b: string;
      [g] = put(g, "p2", real(nom, corps(2, 4)));
      [g, a] = inHand(g, "p2", ours("Une"));
      [g, b] = inHand(g, "p2", ours("Deux"), 1);
      g = act(g, "p2", { type: "castSpell", cardId: a } as never);
      expect(() => act(g, "p2", { type: "castSpell", cardId: b } as never)).toThrow();
    }
  });

  it("Fated Clash : tout détruire sauf les deux créatures visées ; hors combat, pas de flash", () => {
    let g = partie();
    const ids: string[] = [];
    for (const [i, [j, nom]] of ([["p1", "A"], ["p2", "B"], ["p1", "C"], ["p2", "D"]] as const).entries()) {
      let id: string;
      [g, id] = put(g, j, ours(nom), i);
      ids.push(id);
    }
    g = lancer(g, real("Fated Clash"), [carte(ids[0]!), carte(ids[1]!)]);
    expect(zones(g, ...ids)).toEqual(["battlefield", "battlefield", "graveyard", "graveyard"]);
  });

  it("Archmage Ascension : six marqueurs, et la pioche devient une recherche", () => {
    let g = partie();
    let e: string;
    [g, e] = put(g, "p1", real("Archmage Ascension"));
    g = structuredClone(g);
    g.cards[e]!.counters = { quest: 6 };
    [g] = inLibrary(g, "p1", ours("Trésor caché"), 30);
    const cachee = g.players["p1"]!.zones.library[30]!;
    g = lancer(g, rituel("Pioche", 0, "Draw a card."), [], {}, (c) => c.options.find((o) => o.id === "yes" || o.id === cachee || /Trésor caché/.test(o.label))?.id ?? conseil(c));
    const pose = g.players["p1"]!.zones.hand.map((id) => nomDe(g, id));
    expect(pose).toContain("Trésor caché");
  });

  it("Island Sanctuary : pas de pioche, et seuls le vol ou la traversée des îles passent", () => {
    let g = partie(2);
    let v: string, m: string;
    [g] = put(g, "p2", real("Island Sanctuary"));
    [g, v] = put(g, "p1", ours("Volante", 2, 2, { oracleText: "Flying", keywords: ["Flying"] }));
    [g, m] = put(g, "p1", ours("Marcheuse"));
    const avant = main(g, "p2");
    g = avancer(g, (x) => x.turn.activePlayerId === "p2" && x.turn.step === "main1", selon([/./, "yes"]));
    expect(main(g, "p2")).toBe(avant);
    g = avancer(g, (x) => x.turn.activePlayerId === "p1" && x.turn.step === "main1");
    expect(() => attaquer(g, { [m]: "p2" })).toThrow();
    expect(attaquer(g, { [v]: "p2" }).combat!.attackers[v]).toBe("p2");
  });

  it("Azula : les cartes exilées avec elle se lancent pendant ton tour", () => {
    let g = partie();
    let a: string, c: string, s: string;
    [g, c] = put(g, "p2", ours("Captive"));
    [g, s] = auCimetiere(g, "p2", rituel("Souvenir", 0));
    [g, a] = inHand(g, "p1", real("Azula, Cunning Usurper", corps(4, 4)));
    g = viserEnAttente(regler(act(g, "p1", { type: "castSpell", cardId: a } as never)), [joueur("p2")]);
    expect(zones(g, c, s)).toEqual(["exile", "exile"]);
    const vie = pv(g, "p1");
    expect(pv(regler(act(g, "p1", { type: "castSpell", cardId: s } as never)), "p1")).toBe(vie + 1);
    const plusTard = avancer(g, (x) => x.turn.activePlayerId === "p2" && x.turn.step === "main1");
    expect(() => act(plusTard, "p1", { type: "castSpell", cardId: s } as never)).toThrow();
  });

  it("Quicksilver Elemental : gagne les capacités activées, payées avec du mana bleu", () => {
    let g = partie();
    let q: string, a: string;
    [g, q] = put(g, "p1", real("Quicksilver Elemental", corps(3, 4)));
    [g, a] = put(g, "p2", ours("Savante", 1, 1, { oracleText: "{G}: You gain 3 life." }));
    g = regler(activer(mana(g, { U: 2 }), q, 0, [carte(a)]));
    const vie = pv(g, "p1");
    expect(pv(regler(activer(g, q, 1)), "p1")).toBe(vie + 3);
  });

  it("Biomancer's Familiar : {2} de moins, et l'adaptation malgré les marqueurs", () => {
    let g = partie();
    let f: string, a: string;
    [g, f] = put(g, "p1", real("Biomancer's Familiar", corps(2, 2)));
    [g, a] = put(g, "p1", ours("Adaptable", 2, 2, { oracleText: "{3}{G}: Adapt 2." }));
    g = structuredClone(g);
    g.cards[a]!.counters = { "+1/+1": 1 };
    const adapter = (h: GameState) => regler(activer(mana(h, { C: 1, G: 1 }), a, 0)).cards[a]!.counters["+1/+1"];
    expect(adapter(g)).toBe(1);
    expect(adapter(regler(activer(g, f, 0, [carte(a)])))).toBe(3);
  });

  it("Detection Tower : le talisman adverse ne compte plus ce tour", () => {
    let g = partie();
    let t: string, a: string;
    [g, t] = put(g, "p1", real("Detection Tower", { manaCost: "" }));
    [g, a] = put(g, "p2", ours("Talisman", 2, 2, { oracleText: "Hexproof", keywords: ["Hexproof"] }));
    refuseSort(g, detruire(), [carte(a)]);
    for (const i of [0, 1]) {
      let h: GameState;
      try {
        h = regler(activer(mana(g, { C: 1 }), t, i));
      } catch {
        continue;
      }
      if (!h.cards[t]!.tapped) continue;
      expect(zone(lancer(h, detruire(), [carte(a)]), a)).toBe("graveyard");
      return;
    }
    throw new Error("Capacité de Detection Tower introuvable");
  });

  it("Judgment of Alexander : blessures prévenues, le commandant frappe la source", () => {
    let g = partie();
    let a: string, chef: string;
    [g, a] = put(g, "p1", ours("Attaquante", 3, 3));
    [g, chef] = put(g, "p2", ours("Chef", 5, 5));
    g = structuredClone(g);
    g.cards[chef]!.isCommander = true;
    g = attaquer(g, { [a]: "p2" });
    let k: string;
    [g, k] = inHand(g, "p2", { ...real("Judgment of Alexander"), typeLine: "Instant" });
    g = regler(act(g, "p2", { type: "castSpell", cardId: k } as never));
    const vie = pv(g, "p2");
    g = avancer(g, (x) => x.turn.step === "main2");
    expect([pv(g, "p2"), zone(g, a)]).toEqual([vie, "graveyard"]);
  });

  it("Robber of the Rich : la carte volée se lance pendant le tour de l'attaque", () => {
    let g = partie();
    let r: string, c: string;
    [g, r] = put(g, "p1", real("Robber of the Rich", corps(2, 2)));
    [g, c] = inLibrary(g, "p2", rituel("Butin", 0), 0);
    g = structuredClone(g);
    g.players["p1"]!.zones.hand.splice(2).forEach((id) => {
      g.cards[id]!.zone = "graveyard";
      g.players["p1"]!.zones.graveyard.push(id);
    });
    g = regler(attaquer(g, { [r]: "p2" }));
    expect(zone(g, c)).toBe("exile");
    g = avancer(g, (x) => x.turn.step === "main2");
    const vie = pv(g, "p1");
    expect(pv(regler(act(g, "p1", { type: "castSpell", cardId: c } as never)), "p1")).toBe(vie + 1);
  });

  it("Jeska : 0, les blessures de combat triplées contre un adversaire", () => {
    let g = partie();
    let j: string, a: string;
    [g, j] = put(g, "p1", real("Jeska, Thrice Reborn"));
    [g, a] = put(g, "p1", ours("Attaquante", 3, 3));
    g = structuredClone(g);
    g.cards[j]!.counters = { loyalty: 2 };
    g = regler(activer(g, j, 0, [carte(a)]));
    const vie = pv(g, "p2");
    g = avancer(attaquer(g, { [a]: "p2" }), (x) => x.turn.step === "main2");
    expect(pv(g, "p2")).toBe(vie - 9);
  });

  it("Desperate Gambit : double ou rien", () => {
    const vus = new Set<number>();
    for (let graine = 1; graine <= 12 && vus.size < 2; graine++) {
      let g = toMain(newTestGame(3, graine));
      let a: string;
      [g, a] = put(g, "p1", ours("Attaquante", 3, 3));
      g = lancer(g, real("Desperate Gambit"), [], {}, (c) => c.options.find((o) => o.id === a)?.id ?? conseil(c));
      const vie = pv(g, "p2");
      g = avancer(attaquer(g, { [a]: "p2" }), (x) => x.turn.step === "main2");
      vus.add(vie - pv(g, "p2"));
    }
    expect([...vus].sort()).toEqual([0, 6]);
  });

  it("Increasing Confusion : le double depuis le cimetière", () => {
    let g = partie();
    let k: string;
    [g, k] = auCimetiere(g, "p1", real("Increasing Confusion"));
    const b = g.players["p2"]!.zones.library.length;
    g = mana(g, { U: 1, C: 3 });
    g = regler(act(g, "p1", { type: "castSpell", cardId: k, graveyardCast: "flashback", x: 3, targets: [joueur("p2")] } as never));
    expect(b - g.players["p2"]!.zones.library.length).toBe(6);
  });

  it("Urdnan : initiative, ou double initiative avec deux marqueurs", () => {
    for (const n of [1, 2]) {
      let g = partie();
      let a: string;
      [g] = put(g, "p1", real("Urdnan, Dromoka Warrior", corps(1, 1)));
      [g, a] = put(g, "p1", ours("Attaquante", 2, 2));
      g = viserEnAttente(g, [carte(a)]);
      g = structuredClone(g);
      g.cards[a]!.counters = { "+1/+1": n };
      g = viserEnAttente(attaquer(g, { [a]: "p2" }), [carte(a)]);
      expect([hasKeyword(g, g.cards[a]!, "First strike"), hasKeyword(g, g.cards[a]!, "Double strike")]).toEqual([n === 1, n === 2]);
    }
  });

  it("Ravenous Tyrannosaurus : l'excès au contrôleur de la créature", () => {
    let g = partie();
    let r: string, a: string;
    [g, r] = put(g, "p1", real("Ravenous Tyrannosaurus", corps(6, 6)));
    [g, a] = put(g, "p3", ours("Proie", 2, 2));
    const vie = pv(g, "p3");
    g = viserEnAttente(attaquer(g, { [r]: "p2" }), [carte(a)]);
    expect([zone(g, a), pv(g, "p3")]).toEqual(["graveyard", vie - 4]);
  });

  it("Invoke Calamity : deux sorts d'une valeur de mana totale de 6, exilés ensuite", () => {
    let g = partie();
    let a: string, b: string, trop: string;
    [g, a] = auCimetiere(g, "p1", rituel("Premier", 4), 0);
    [g, b] = auCimetiere(g, "p1", rituel("Second", 2), 1);
    [g, trop] = auCimetiere(g, "p1", rituel("Trop cher", 7), 2);
    const vie = pv(g, "p1");
    let k: string;
    [g, k] = inHand(g, "p1", real("Invoke Calamity"));
    g = regler(act(g, "p1", { type: "castSpell", cardId: k } as never), conseil, [a, b, trop]);
    for (let i = 0; i < 3 && g.pendingCast; i++) g = lancerPropose(g, g.pendingCast.cardId!);
    expect(pv(g, "p1")).toBe(vie + 2);
    expect(zones(g, a, b, trop, k)).toEqual(["exile", "exile", "graveyard", "exile"]);
  });

  it("Abstruse Appropriation : le permanent exilé se lance avec du mana incolore", () => {
    let g = partie();
    let a: string;
    [g, a] = put(g, "p2", ours("Volée", 4, 4, { manaCost: "{G}{G}" }));
    g = lancer(g, real("Abstruse Appropriation"), [carte(a)]);
    expect(zone(g, a)).toBe("exile");
    expect(() => act(mana(g, { R: 2 }), "p1", { type: "castSpell", cardId: a } as never)).toThrow();
    g = regler(act(mana(g, { C: 2 }), "p1", { type: "castSpell", cardId: a } as never));
    expect([zone(g, a), g.cards[a]!.controllerId]).toEqual(["battlefield", "p1"]);
  });
});
