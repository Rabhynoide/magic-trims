import { describe, expect, it } from "vitest";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame, advanceUntil, nextStepNoBlocks } from "./helpers.js";
import { act, creature, inHand, inLibrary, named, put, toMain } from "./argentum-helpers.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { characteristics } from "../src/layers.js";
import { abilitiesOfCard } from "../src/triggers.js";
import precons from "../../app/src/renderer/src/data/precon-oracle.json" with { type: "json" };

// Préconstruits, lot 5a : copies, contrôle, détournement de jetons, marqueurs qui restent (textes Oracle exacts).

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
    if (!g.priority || g.stack.length === 0 || g.pendingCast) return g;
    const attente = g.stack.map((id) => g.cards[id]!).find((k) => k.ability?.needsTargets);
    if (attente || g.stack.some((id) => g.cards[id]!.cardChoice || g.cards[id]!.ability?.awaitingDecision)) return g;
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

const mana = (g: GameState, pool: Record<string, number>) => Object.entries(pool).reduce((s, [m, delta]) => act(s, "p1", { type: "adjustMana", mana: m, delta } as never), g);
const auCimetiere = (g: GameState, joueurId: string, c: CardData, n = 0): [GameState, string] => {
  let id: string;
  [g, id] = inLibrary(g, joueurId, c, n);
  g = act(g, joueurId, { type: "moveCard", cardId: id, to: "graveyard" } as never);
  return [g, id];
};
/** Choisit les cibles puis accepte les « you may » en attente. */
const repondre = (g: GameState, targets: Cible[]): GameState => {
  for (let i = 0; i < 6; i++) {
    const vise = g.stack.find((id) => g.cards[id]!.ability?.needsTargets);
    const decide = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision);
    if (vise) g = regler(act(g, "p1", { type: "chooseTargets", cardId: vise, targets } as never), oui);
    else if (decide) g = regler(act(g, "p1", { type: "decideOptional", cardId: decide, accept: true } as never), oui);
    else break;
  }
  return g;
};
const viderMain = (g: GameState) => g.players.p1!.zones.hand.slice(2).reduce((s, id) => act(s, "p1", { type: "moveCard", cardId: id, to: "library" } as never), g);
const enJeu = (g: GameState, id: string) => g.cards[id]!.zone === "battlefield";
const oui: Choix = (c) => c.options.find((o) => o.id === "oui")?.id ?? conseil(c);
const defausse = () => fakeCard("Rummage", { typeLine: "Sorcery", oracleText: "Discard a card.", manaCost: "{0}" });

const aura = (g: GameState, joueurId: string, c: CardData, hote: Cible): [GameState, string] => {
  let id: string;
  if (joueurId === "p1") {
    [g, id] = inHand(g, "p1", c);
    g = regler(act(g, "p1", { type: "castSpell", cardId: id, targets: [hote] } as never));
    return [g, id];
  }
  throw new Error("Seul p1 lance");
};
/** Une carte à deux faces (Aventure). */
const aventure = (name: string): CardData => {
  const c = (precons as unknown as { cards: Record<string, { t: string; f: { n: string; t: string; o: string }[] }> }).cards[name]!;
  const plus = [{ manaCost: "{1}{W}", power: "2", toughness: "2" }, { manaCost: "{2}{B}" }];
  return fakeCard(name, { typeLine: c.t, manaCost: "{1}{W}", manaValue: 2, layout: "adventure", ...corps(2, 2), faces: c.f.map((f, i) => ({ name: f.n, typeLine: f.t, oracleText: f.o, ...plus[i] })) } as never);
};
/** Résout la pile en répondant aux cartes à choisir et aux « you may » (`cartes` d'abord, sinon la première possible). */
const toutResoudre = (g: GameState, choix: Choix = conseil, cartes: string[] = []): GameState => {
  for (let i = 0; i < 40 && (g.stack.length || g.replacementChoice); i++) {
    g = regler(g, choix);
    const pick = g.stack.map((id) => g.cards[id]!).find((k) => k.cardChoice);
    const decide = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision);
    if (pick) {
      const c = pick.cardChoice!;
      const pris = cartes.filter((x) => c.options.includes(x));
      g = act(g, c.playerId ?? pick.controllerId, { type: "chooseCards", cardId: pick.instanceId, cardIds: pris.length ? pris : c.options.slice(0, Math.max(1, c.min ?? 1)) } as never);
    } else if (decide) g = act(g, g.cards[decide]!.controllerId, { type: "decideOptional", cardId: decide, accept: true } as never);
    else break;
  }
  return g;
};
/** Les capacités que ce permanent a en ce moment, en plus de celles imprimées. */
const donnees = (g: GameState, id: string) => characteristics(g, g.cards[id]!).abilities.join();
const jetons = (g: GameState, j: string) => g.players[j]!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
const nomDe = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;
const main = (g: GameState, j: string) => g.players[j]!.zones.hand.length;
/** Donne son texte à un choix par question (motif), sinon le conseil. */
const selon = (...regles: [RegExp, string][]): Choix => (c) => {
  for (const [motif, id] of regles) if (motif.test(c.what) && c.options.some((o) => o.id === id)) return id;
  return conseil(c);
};
const bibliotheque = (g: GameState, j: string, cartes: CardData[]): [GameState, string[]] => {
  const ids: string[] = [];
  cartes.forEach((c, i) => {
    let id: string;
    [g, id] = inLibrary(g, j, c, i);
    ids.push(id);
  });
  return [g, ids];
};
const rituel = (nom: string, mv = 1) => fakeCard(nom, { typeLine: "Sorcery", oracleText: "You gain 1 life.", manaCost: `{${mv}}`, manaValue: mv });
const ours = (nom = "Ours", f = 2, e = 2, plus: Partial<CardData> = {}) => creature(nom, f, e, { manaCost: "{0}", ...plus });
const poisson = () => fakeCard("Pêche", { typeLine: "Sorcery", oracleText: "Create a 1/1 blue Fish creature token.", manaCost: "{0}" });
const jetonOurs = () => fakeCard("Appel", { typeLine: "Sorcery", oracleText: "Create a 2/2 green Bear creature token.", manaCost: "{0}" });

describe("lot 5a : sorts", () => {
  it("March of Progress : copie de la créature-artefact ciblée ; surcharge : une de chacune", () => {
    let a: string, g = toMain(newTestGame(2));
    const golem = (n: string) => ours(n, 3, 3, { typeLine: "Artifact Creature — Golem" });
    [g, a] = put(g, "p1", golem("Golem"));
    [g] = put(g, "p1", golem("Automate"));
    const un = lancer(g, real("March of Progress"), [carte(a)]);
    expect(jetons(un, "p1").map((id) => nomDe(un, id))).toEqual(["Golem"]);
    g = mana(g, { U: 1, C: 6 });
    g = lancer(g, real("March of Progress"), [], { alternative: true });
    expect(jetons(g, "p1").map((id) => nomDe(g, id)).sort()).toEqual(["Automate", "Golem"]);
  });

  it("Manifold Insights : chaque adversaire choisit une carte non-terrain, le reste dessous", () => {
    let ids: string[], g = toMain(newTestGame(3));
    [g, ids] = bibliotheque(g, "p1", [rituel("A", 1), rituel("B", 2), fakeCard("Forêt", { typeLine: "Basic Land — Forest" }), ...Array.from({ length: 7 }, (_, i) => fakeCard(`Île ${i}`, { typeLine: "Basic Land — Island" }))]);
    const avant = g.players.p1!.zones.library.length;
    g = lancer(g, real("Manifold Insights"));
    expect(g.cards[ids[0]!]!.zone).toBe("hand");
    expect(g.cards[ids[1]!]!.zone).toBe("hand");
    expect(g.cards[ids[2]!]!.zone).toBe("library");
    expect(g.players.p1!.zones.library).toHaveLength(avant - 2);
    expect(g.players.p1!.zones.library.slice(-8)).toContain(ids[2]!);
  });

  it("Seize the Spotlight : gloire = créature volée et célérité, fortune = carte et Trésor", () => {
    let a: string, g = toMain(newTestGame(3));
    [g, a] = put(g, "p2", ours());
    g.cards[a]!.tapped = true;
    const n = main(g, "p1");
    g = lancer(g, real("Seize the Spotlight"), [], {}, (c) => (/gloire ou fortune/.test(c.what) ? (c.playerId === "p2" ? "gloire" : "fortune") : conseil(c)));
    expect(g.cards[a]).toMatchObject({ controllerId: "p1", tapped: false });
    expect(hasKeyword(g, g.cards[a]!, "Haste")).toBe(true);
    expect(jetons(g, "p1")).toHaveLength(1);
    expect(main(g, "p1")).toBe(n); // le sort part, une carte piochée
    g = avancer(g, (s) => s.turn.activePlayerId === "p2");
    expect(g.cards[a]!.controllerId).toBe("p2");
  });

  it("Order of Succession : chacun prend une créature de son voisin, tous en même temps", () => {
    let a: string, b: string, c: string, g = toMain(newTestGame(3));
    [g, a] = put(g, "p1", ours("A"));
    [g, b] = put(g, "p2", ours("B"));
    [g, c] = put(g, "p3", ours("C"));
    const gauche = lancer(g, real("Order of Succession"), [], {}, selon([/sens/, "left"]));
    expect([a, b, c].map((id) => gauche.cards[id]!.controllerId)).toEqual(["p3", "p1", "p2"]);
    const droite = lancer(g, real("Order of Succession"), [], {}, selon([/sens/, "right"]));
    expect([a, b, c].map((id) => droite.cards[id]!.controllerId)).toEqual(["p2", "p3", "p1"]);
  });

  it("Hoarder's Greed : recommence tant que l'affrontement est gagné", () => {
    let g = toMain(newTestGame(2));
    // Pioche 2, affronte avec la 3e (gagne), repioche 2, affronte (égalité : perdu).
    [g] = bibliotheque(g, "p1", [rituel("a"), rituel("b"), rituel("Gros", 7), rituel("c"), rituel("d", 0), rituel("e", 0), rituel("f", 0)]);
    [g] = bibliotheque(g, "p2", [rituel("x", 3), rituel("y", 3)]);
    const pv = g.players.p1!.life;
    const n = main(g, "p1");
    g = lancer(g, real("Hoarder's Greed"));
    expect(g.players.p1!.life).toBe(pv - 4);
    expect(main(g, "p1")).toBe(n - 1 + 4);
  });

  it("Muse Vortex : lance un sort de valeur X ou moins, les autres éphémères et rituels en main, le reste dessous", () => {
    let ids: string[], g = toMain(newTestGame(2));
    [g, ids] = bibliotheque(g, "p1", [rituel("Petit", 2), rituel("Trop cher", 6), ours("Bête")]);
    g = mana(g, { C: 3, U: 2 });
    const pv = g.players.p1!.life;
    const oracle = real("Muse Vortex", { manaCost: "{X}{U}{U}" });
    g = lancer(g, oracle, [], { x: 3 }, (c) => c.options.find((o) => o.id === ids[0] || o.id === "yes" || o.id === "oui")?.id ?? conseil(c));
    for (const id of [ids[0]!]) if (g.cards[id]!.zone === "exile") g = regler(act(g, "p1", { type: "castSpell", cardId: id } as never));
    expect(g.players.p1!.life).toBe(pv + 1);
    const noms = (zone: "graveyard" | "hand" | "library") => g.players.p1!.zones[zone].map((id) => nomDe(g, id));
    expect(noms("graveyard")).toContain("Petit");
    expect(noms("hand")).toContain("Trop cher");
    expect(noms("library").at(-1)).toBe("Bête");
  });
});

describe("lot 5a : combat", () => {
  it("Mirror Match : seulement à l'étape des bloqueurs ; une copie bloque chaque attaquant, exilées à la fin du combat", () => {
    let a: string, id: string, g = newTestGame(2);
    g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "main1");
    [g, a] = put(g, "p2", ours("Attaquant", 4, 4));
    [g, id] = inHand(g, "p1", real("Mirror Match"));
    g = attaquer(g, { [a]: "p1" });
    if (g.priority?.playerId === "p2") g = act(g, "p2", { type: "passPriority" });
    expect(() => act(g, "p1", { type: "castSpell", cardId: id } as never)).toThrow();
    g = jusqua(g, "declareBlockers");
    if (g.priority?.playerId === "p2") g = act(g, "p2", { type: "passPriority" });
    g = regler(act(g, "p1", { type: "castSpell", cardId: id } as never));
    const [copie] = jetons(g, "p1");
    expect(nomDe(g, copie!)).toBe("Attaquant");
    expect(g.combat!.blockers[copie!]).toEqual([a]);
    const pv = g.players.p1!.life;
    g = avancer(g, (s) => s.turn.step === "main2");
    expect(g.players.p1!.life).toBe(pv);
    expect(jetons(g, "p1")).toHaveLength(0);
    expect(g.cards[a]!.zone).toBe("graveyard");
  });

  it("Curse of Inertia : l'attaquant choisit d'engager ou de dégager un permanent", () => {
    let a: string, m: string, g = toMain(newTestGame(3));
    [g, a] = put(g, "p1", ours());
    [g, m] = put(g, "p2", ours("Mur", 0, 4));
    [g] = aura(g, "p1", real("Curse of Inertia"), joueur("p2"));
    g = attaquer(g, { [a]: "p2" });
    for (let i = 0; i < 4 && g.stack.length; i++) {
      const vise = g.stack.find((id) => g.cards[id]!.ability?.needsTargets);
      g = regler(vise ? act(g, "p1", { type: "chooseTargets", cardId: vise, targets: [carte(m)] } as never) : g, selon([/que faire de/, "tap"]));
    }
    expect(g.cards[m]!.tapped).toBe(true);
  });

  it("Gavel of the Righteous : un marqueur par combat, équipe en retirant un marqueur, double initiative à quatre", () => {
    let a: string, m: string, g = toMain(newTestGame(2));
    [g, a] = put(g, "p1", ours());
    [g, m] = put(g, "p1", real("Gavel of the Righteous"));
    g.cards[m]!.counters = { charge: 5 };
    const equiper = abilitiesOfCard(g, g.cards[m]!).activated;
    expect(equiper).toHaveLength(2);
    g = regler(act(g, "p1", { type: "activateAbility", cardId: m, index: 1, targets: [carte(a)], counters: [{ id: m, kind: "charge" }] } as never));
    expect(g.cards[m]).toMatchObject({ attachedTo: a, counters: { charge: 4 } });
    expect(force(g, a)).toEqual([6, 6]);
    expect(hasKeyword(g, g.cards[a]!, "Double strike")).toBe(true);
    g = regler(jusqua(g, "beginCombat"));
    expect(g.cards[m]!.counters.charge).toBe(5);
  });

  it("Tenuous Truce : pioche à l'étape de fin de l'adversaire, sacrifiée quand il t'attaque", () => {
    let a: string, t: string, g = toMain(newTestGame(3));
    [g, a] = put(g, "p2", ours());
    [g, t] = aura(g, "p1", real("Tenuous Truce"), joueur("p2"));
    expect(g.cards[t]!.zone).toBe("battlefield");
    g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "declareAttackers");
    const ailleurs = regler(act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p3" }] } as never));
    expect(ailleurs.cards[t]!.zone).toBe("battlefield");
    const n = [main(ailleurs, "p1"), main(ailleurs, "p2")];
    const fin = regler(avancer(ailleurs, (s) => s.turn.step === "end"));
    expect([main(fin, "p1"), main(fin, "p2")]).toEqual([n[0]! + 1, n[1]! + 1]);
    g = regler(act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p1" }] } as never));
    expect(g.cards[t]!.zone).toBe("graveyard");
  });

  it("Tenuous Truce : sacrifiée quand tu attaques le joueur enchanté, pas un autre", () => {
    let a: string, t: string, g = toMain(newTestGame(3));
    [g, a] = put(g, "p1", ours());
    [g, t] = aura(g, "p1", real("Tenuous Truce"), joueur("p2"));
    expect(regler(attaquer(g, { [a]: "p3" })).cards[t]!.zone).toBe("battlefield");
    expect(regler(attaquer(g, { [a]: "p2" })).cards[t]!.zone).toBe("graveyard");
  });

  it("Three Dog : paie {2} et sacrifie une Aura, chaque autre attaquant reçoit une copie", () => {
    let dog: string, b: string, au: string, g = toMain(newTestGame(2));
    [g, dog] = put(g, "p1", real("Three Dog, Galaxy News DJ", corps(3, 3)));
    [g, b] = put(g, "p1", ours());
    [g, au] = aura(g, "p1", fakeCard("Force", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature gets +2/+2.", manaCost: "{0}" }), carte(dog));
    g = attaquer(g, { [dog]: "p2", [b]: "p2" });
    g = mana(g, { C: 2 });
    g = repondre(regler(g, selon([/./, "yes"])), []);
    expect(g.cards[au]!.zone).toBe("graveyard");
    const [copie] = jetons(g, "p1");
    expect(g.cards[copie!]!.attachedTo).toBe(b);
    expect(force(g, b)).toEqual([4, 4]);
  });

  it("Animal Friend : un Écureuil avec un marqueur par autre Aura ou Équipement attaché", () => {
    let a: string, g = toMain(newTestGame(2));
    [g, a] = put(g, "p1", ours());
    [g] = aura(g, "p1", real("Animal Friend"), carte(a));
    [g] = aura(g, "p1", fakeCard("Force", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature gets +2/+2.", manaCost: "{0}" }), carte(a));
    g = regler(attaquer(g, { [a]: "p2" }));
    const [ecu] = jetons(g, "p1");
    expect(force(g, ecu!)).toEqual([2, 2]);
  });
});

describe("lot 5a : jetons", () => {
  it("Fisher's Talent : au niveau 3, un Poisson devient un Requin puis une Pieuvre 8/8", () => {
    let t: string, g = toMain(newTestGame(2));
    [g, t] = put(g, "p1", real("Fisher's Talent"));
    let un = lancer(g, poisson());
    expect(force(un, jetons(un, "p1")[0]!)).toEqual([1, 1]);
    g = mana(g, { G: 1, U: 1 });
    g = regler(act(g, "p1", { type: "activateAbility", cardId: t, index: 0 } as never));
    un = lancer(g, poisson());
    expect(force(un, jetons(un, "p1")[0]!)).toEqual([3, 3]);
    g = mana(g, { G: 1, U: 1, C: 2 });
    g = regler(act(g, "p1", { type: "activateAbility", cardId: t, index: 0 } as never));
    g = lancer(g, poisson());
    expect(force(g, jetons(g, "p1")[0]!)).toEqual([8, 8]);
    g = lancer(g, jetonOurs());
    expect(force(g, jetons(g, "p1")[1]!)).toEqual([2, 2]);
  });

  it("Fisher's Talent : révèle un terrain à l'entretien, crée le Poisson, puis pioche", () => {
    let ids: string[], g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Fisher's Talent"));
    g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "main1");
    [g, ids] = bibliotheque(g, "p1", [fakeCard("Forêt", { typeLine: "Basic Land — Forest" })]);
    g = regler(avancer(g, (s) => s.turn.activePlayerId === "p1" && s.turn.step === "upkeep"));
    expect(jetons(g, "p1")).toHaveLength(1);
    expect(g.cards[ids[0]!]!.zone).toBe("hand");
  });

  it("Crafty Cutpurse : les jetons de l'adversaire arrivent chez toi, sans son doublement", () => {
    let id: string, s: string, g = newTestGame(2);
    g = avancer(g, (x) => x.turn.activePlayerId === "p2" && x.turn.step === "main1");
    [g] = put(g, "p2", fakeCard("Procession", { typeLine: "Enchantment", oracleText: "If one or more tokens would be created under your control, twice that many of those tokens are created instead." }));
    [g, s] = inHand(g, "p2", jetonOurs());
    [g, id] = put(g, "p1", real("Crafty Cutpurse", corps(2, 2)), 1);
    expect(g.cards[id]!.zone).toBe("battlefield");
    g = regler(g);
    g = regler(act(g, "p2", { type: "castSpell", cardId: s } as never));
    expect(jetons(g, "p2")).toHaveLength(0);
    expect(jetons(g, "p1")).toHaveLength(1);
    expect(g.cards[jetons(g, "p1")[0]!]).toMatchObject({ controllerId: "p1", ownerId: "p1" });
    // Le tour suivant, l'effet est fini.
    g = avancer(g, (x) => x.turn.number > g.turn.number && x.turn.activePlayerId === "p2" && x.turn.step === "main1");
    [g, s] = inHand(g, "p2", jetonOurs());
    g = regler(act(g, "p2", { type: "castSpell", cardId: s } as never));
    expect(jetons(g, "p2")).toHaveLength(2);
  });

  it("Crafty Cutpurse : tes propres doublements s'appliquent ; tes jetons restent à toi", () => {
    let s: string, g = toMain(newTestGame(2));
    [g] = put(g, "p1", fakeCard("Procession", { typeLine: "Enchantment", oracleText: "If one or more tokens would be created under your control, twice that many of those tokens are created instead." }));
    g = lancer(g, real("Crafty Cutpurse", corps(2, 2)));
    g = lancer(g, jetonOurs());
    expect(jetons(g, "p1")).toHaveLength(2);
    [g, s] = inHand(g, "p2", fakeCard("Appel vif", { typeLine: "Instant", oracleText: "Create a 2/2 green Bear creature token.", manaCost: "{0}" }));
    g = lancer(g, rituel("Rien", 0), [], {}, conseil, false);
    g = act(g, "p1", { type: "passPriority" });
    g = regler(act(g, "p2", { type: "castSpell", cardId: s } as never));
    expect(jetons(g, "p1")).toHaveLength(4);
    expect(jetons(g, "p2")).toHaveLength(0);
  });

  it("Sequence Engine : exile la créature de valeur X et crée une Fractale avec X marqueurs", () => {
    let m: string, c: string, g = toMain(newTestGame(2));
    [g, m] = put(g, "p1", real("Sequence Engine"));
    [g, c] = auCimetiere(g, "p2", ours("Mort", 3, 3, { manaValue: 3 }));
    g = mana(g, { C: 3 });
    g = regler(act(g, "p1", { type: "activateAbility", cardId: m, index: 0, x: 3, targets: [carte(c)] } as never));
    expect(g.cards[c]!.zone).toBe("exile");
    expect(force(g, jetons(g, "p1")[0]!)).toEqual([3, 3]);
  });

  it("Rose Room Treasurer : deux Trésors, puis {X} pour X blessures", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Rose Room Treasurer", corps(4, 3)));
    g = lancer(g, ours("A"));
    g = lancer(g, ours("B"));
    expect(jetons(g, "p1")).toHaveLength(2);
    g = mana(g, { C: 3 });
    const pv = g.players.p2!.life;
    g = lancer(g, ours("C"), [], {}, (c) => c.options.find((o) => o.id === "3" || o.id === "yes")?.id ?? conseil(c));
    g = repondre(g, [joueur("p2")]);
    expect(jetons(g, "p1").filter((id) => /Treasure/.test(nomDe(g, id)) || g.cards[id]!.isToken)).toHaveLength(2);
    expect(g.players.p2!.life).toBe(pv - 3);
  });

  it("Forum Filibuster : un Encreau volant, puis une Aura du cimetière attachée à lui", () => {
    let au: string, g = toMain(newTestGame(2));
    [g] = put(g, "p1", real("Forum Filibuster"));
    [g, au] = auCimetiere(g, "p1", fakeCard("Force", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature gets +2/+2.", manaCost: "{0}" }));
    g = regler(avancer(g, (s) => s.turn.activePlayerId === "p2"));
    g = regler(avancer(g, (s) => s.turn.activePlayerId === "p1" && s.turn.step === "upkeep"));
    g = repondre(g, [carte(au)]);
    const [enc] = jetons(g, "p1");
    expect(g.cards[au]).toMatchObject({ zone: "battlefield", attachedTo: enc });
    expect(force(g, enc!)).toEqual([4, 3]);
  });
});

describe("lot 5a : Auras et permanents", () => {
  it("Scriv : le Contrat pousse à attaquer tes adversaires, coûte 2 PV sinon", () => {
    let a: string, g = toMain(newTestGame(3));
    [g, a] = put(g, "p2", ours());
    g = lancer(g, real("Scriv, the Obligator", corps(2, 4)));
    g = repondre(g, [carte(a)]);
    const [contrat] = jetons(g, "p1");
    expect(nomDe(g, contrat!)).toBe("Contract");
    expect(g.cards[contrat!]!.attachedTo).toBe(a);
    g = avancer(g, (x) => x.turn.activePlayerId === "p2" && x.turn.step === "declareAttackers");
    const autre = regler(act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p3" }] } as never));
    expect(force(autre, a)).toEqual([4, 2]);
    expect(autre.players.p2!.life).toBe(g.players.p2!.life);
    const toi = regler(act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p1" }] } as never));
    expect(force(toi, a)).toEqual([2, 2]);
    expect(toi.players.p2!.life).toBe(g.players.p2!.life - 2);
  });

  it("Shifting Shadow : détruit la créature, l'Aura passe sur la créature révélée", () => {
    let a: string, au: string, ids: string[], g = toMain(newTestGame(2));
    [g, a] = put(g, "p1", ours());
    [g, au] = aura(g, "p1", real("Shifting Shadow"), carte(a));
    expect(hasKeyword(g, g.cards[a]!, "Haste")).toBe(true);
    g = avancer(g, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "main1");
    [g, ids] = bibliotheque(g, "p1", [rituel("r"), ours("Nouvelle", 5, 5)]);
    g = regler(avancer(g, (s) => s.turn.activePlayerId === "p1" && s.turn.step === "upkeep"));
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[ids[1]!]!.zone).toBe("battlefield");
    expect(g.cards[au]).toMatchObject({ zone: "battlefield", attachedTo: ids[1] });
    expect(g.players.p1!.zones.library.at(-1)).toBe(ids[0]);
  });

  it("Flickerform : exile la créature et ses Auras, tout revient attaché à l'étape de fin", () => {
    let a: string, f: string, x: string, g = toMain(newTestGame(2));
    [g, a] = put(g, "p1", ours());
    [g, f] = aura(g, "p1", real("Flickerform"), carte(a));
    [g, x] = aura(g, "p1", fakeCard("Force", { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature gets +2/+2.", manaCost: "{0}" }), carte(a));
    g = mana(g, { W: 2, C: 2 });
    g = regler(act(g, "p1", { type: "activateAbility", cardId: f, index: 0 } as never));
    expect([a, f, x].map((id) => g.cards[id]!.zone)).toEqual(["exile", "exile", "exile"]);
    g = regler(avancer(g, (s) => s.turn.step === "end"));
    expect([a, f, x].map((id) => g.cards[id]!.zone)).toEqual(["battlefield", "battlefield", "battlefield"]);
    expect([g.cards[f]!.attachedTo, g.cards[x]!.attachedTo]).toEqual([a, a]);
  });

  it("Depthshaker Titan : les artefacts deviennent des 3/3 avec mêlée, piétinement et célérité, puis sont sacrifiés", () => {
    let r: string, g = toMain(newTestGame(2));
    [g, r] = put(g, "p1", fakeCard("Relique", { typeLine: "Artifact" }));
    g = lancer(g, real("Depthshaker Titan", corps(5, 5)));
    g = repondre(g, [carte(r)]);
    expect(force(g, r)).toEqual([3, 3]);
    for (const k of ["Trample", "Haste"] as const) expect(hasKeyword(g, g.cards[r]!, k)).toBe(true);
    expect(characteristics(g, g.cards[r]!).keywords.join()).toMatch(/melee/i);
    g = regler(avancer(g, (s) => s.turn.step === "end"));
    expect(g.cards[r]!.zone).toBe("graveyard");
    expect(named(g, "p1", "Depthshaker Titan")).toHaveLength(1);
  });

  it("Sewer Nemesis : force et meule du joueur choisi seulement", () => {
    let s: string, g = toMain(newTestGame(3));
    g = lancer(g, real("Sewer Nemesis", { power: "*", toughness: "*" }), [], {}, (c) => c.options.find((o) => o.id === "p2")?.id ?? conseil(c));
    const n = named(g, "p1", "Sewer Nemesis");
    // 0/0 : elle meurt si le cimetière est vide.
    expect(n).toHaveLength(0);
    [g] = auCimetiere(g, "p2", rituel("a"));
    [g] = auCimetiere(g, "p2", rituel("b"));
    g = lancer(g, real("Sewer Nemesis", { power: "*", toughness: "*" }), [], {}, (c) => c.options.find((o) => o.id === "p2")?.id ?? conseil(c));
    const nem = named(g, "p1", "Sewer Nemesis")[0]!;
    expect(force(g, nem)).toEqual([2, 2]);
    g = lancer(g, rituel("à moi", 0));
    expect(g.players.p2!.zones.graveyard).toHaveLength(2);
    g = avancer(g, (x) => x.turn.activePlayerId === "p2" && x.turn.step === "main1");
    [g, s] = inHand(g, "p2", rituel("à lui", 0));
    g = regler(act(g, "p2", { type: "castSpell", cardId: s } as never));
    expect(g.players.p2!.zones.graveyard).toHaveLength(4);
    expect(force(g, nem)).toEqual([4, 4]);
  });

  it("Feasting Hobbit : dévore des Nourritures, trois marqueurs chacune ; les moins fortes ne la bloquent pas", () => {
    let g = toMain(newTestGame(2));
    g = lancer(g, fakeCard("Pain", { typeLine: "Sorcery", oracleText: "Create two Food tokens.", manaCost: "{0}" }));
    const [n1, n2] = jetons(g, "p1");
    let id: string;
    [g, id] = inHand(g, "p1", real("Feasting Hobbit", corps(1, 1)));
    g = toutResoudre(act(g, "p1", { type: "castSpell", cardId: id } as never), (c) => c.options.find((o) => o.id === n1 || o.id === n2)?.id ?? conseil(c), [n1!, n2!]);
    expect(g.cards[id]!.counters["+1/+1"]).toBe(6);
  });

  it("Deep Gnome Terramancer : pas pour un terrain joué, mais pour un terrain mis en jeu ; une fois par tour", () => {
    let t: string, s: string, g = newTestGame(2);
    g = toMain(g);
    [g] = put(g, "p1", real("Deep Gnome Terramancer", corps(2, 2)));
    g = avancer(g, (x) => x.turn.activePlayerId === "p2" && x.turn.step === "main1");
    [g] = inLibrary(g, "p1", fakeCard("Plains", { typeLine: "Basic Land — Plains" }), 5);
    [g, t] = inHand(g, "p2", fakeCard("Forest", { typeLine: "Basic Land — Forest" }));
    g = act(g, "p2", { type: "playLand", cardId: t } as never);
    expect(g.stack).toHaveLength(0);
    [g] = inLibrary(g, "p2", fakeCard("Forest", { typeLine: "Basic Land — Forest" }), 0);
    [g, s] = inHand(g, "p2", fakeCard("Pousse", { typeLine: "Sorcery", oracleText: "Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.", manaCost: "{0}" }));
    g = act(g, "p2", { type: "castSpell", cardId: s } as never);
    g = toutResoudre(g);
    expect(named(g, "p2", "Forest")).toHaveLength(2);
    expect(named(g, "p1", "Plains")).toHaveLength(1);
    expect(g.cards[named(g, "p1", "Plains")[0]!]!.tapped).toBe(true);
  });

  it("Auspicious Starrix : à la mutation, exile jusqu'à X permanents et les met en jeu", () => {
    let a: string, id: string, ids: string[], g = toMain(newTestGame(2));
    [g, a] = put(g, "p1", ours());
    [g, ids] = bibliotheque(g, "p1", [rituel("r"), ours("Trouvée", 3, 3), ours("Suivante")]);
    g = mana(g, { G: 1, C: 5 });
    [g, id] = inHand(g, "p1", real("Auspicious Starrix", corps(6, 6)));
    g = toutResoudre(act(g, "p1", { type: "castSpell", cardId: id, castAlt: "mutate", targets: [carte(a)] } as never), conseil, ["choix:Au-dessus"]);
    expect(ids.map((x) => g.cards[x]!.zone)).toEqual(["exile", "battlefield", "library"]);
  });
});

describe("lot 5a : zones", () => {
  it("Skullbriar : ses marqueurs restent au cimetière, en exil et en zone de commandement, pas en main", () => {
    let s: string, g = toMain(newTestGame(2));
    [g, s] = put(g, "p1", real("Skullbriar, the Walking Grave", corps(1, 1)));
    g.cards[s]!.counters = { "+1/+1": 3 };
    for (const zone of ["graveyard", "exile", "graveyard", "battlefield"]) {
      g = act(g, "p1", { type: "moveCard", cardId: s, to: zone, force: true } as never);
      expect([zone, g.cards[s]!.zone, g.cards[s]!.counters["+1/+1"]]).toEqual([zone, zone, 3]);
    }
    expect(force(g, s)).toEqual([4, 4]);
    g = act(g, "p1", { type: "moveCard", cardId: s, to: "hand" } as never);
    expect(g.cards[s]!.counters["+1/+1"] ?? 0).toBe(0);
  });

  it("Skullbriar relancée depuis la zone de commandement garde ses marqueurs", () => {
    let s: string, g = toMain(newTestGame(2));
    [g, s] = put(g, "p1", real("Skullbriar, the Walking Grave", corps(1, 1)));
    g.cards[s]!.isCommander = true;
    g.cards[s]!.counters = { "+1/+1": 2, stun: 1 };
    g = act(g, "p1", { type: "moveCard", cardId: s, to: "command", force: true } as never);
    expect(g.cards[s]!.counters).toEqual({ "+1/+1": 2, stun: 1 });
    g = mana(g, { C: 4 });
    g = regler(act(g, "p1", { type: "castSpell", cardId: s } as never));
    expect(g.cards[s]).toMatchObject({ zone: "battlefield", counters: { "+1/+1": 2, stun: 1 } });
  });

  it("Skullbriar sans ses capacités perd ses marqueurs", () => {
    let s: string, g = toMain(newTestGame(2));
    [g, s] = put(g, "p1", real("Skullbriar, the Walking Grave", corps(1, 1)));
    [g] = put(g, "p2", fakeCard("Humilité", { typeLine: "Enchantment", oracleText: "All creatures lose all abilities and have base power and toughness 1/1." }));
    g.cards[s]!.counters = { "+1/+1": 3 };
    g = act(g, "p1", { type: "moveCard", cardId: s, to: "graveyard" } as never);
    expect(g.cards[s]!.counters["+1/+1"] ?? 0).toBe(0);
  });

  it("Skyway Robber : échappée, elle lance un sort parmi les cartes exilées avec elle", () => {
    let r: string, g = toMain(newTestGame(2));
    [g, r] = auCimetiere(g, "p1", real("Skyway Robber", { ...corps(3, 3), manaCost: "{3}{U}" }));
    const autres: string[] = [];
    for (let i = 0; i < 5; i++) {
      let x: string;
      [g, x] = auCimetiere(g, "p1", rituel(`Sort ${i}`, 3));
      autres.push(x);
    }
    g = mana(g, { U: 1, C: 3 });
    g = regler(act(g, "p1", { type: "castSpell", cardId: r, graveyardCast: "escape", escapeExile: autres } as never));
    expect(g.cards[r]).toMatchObject({ zone: "battlefield", escaped: true });
    expect(autres.map((x) => g.cards[x]!.exiledWith)).toEqual(autres.map(() => r));
    expect(donnees(g, r)).toMatch(/exiled with/);
    delete g.cards[r]!.summoningSick;
    const pv = g.players.p1!.life;
    g = attaquer(g, { [r]: "p2" });
    const choix: Choix = (c) => c.options.find((o) => o.id === autres[0] || o.id === "yes" || o.id === "oui")?.id ?? conseil(c);
    for (let i = 0; i < 30 && g.turn.step !== "main2" && g.players.p1!.life === pv; i++) {
      g = repondre(regler(g, choix), []);
      const donnee = autres.find((x) => g.cards[x]!.zone === "exile" && g.pendingCast?.cardId === x);
      if (donnee) g = regler(act(g, "p1", { type: "castSpell", cardId: donnee } as never), choix);
      else if (g.players.p1!.life === pv) g = nextStepNoBlocks(g);
    }
    expect(g.players.p1!.life).toBe(pv + 1);
    expect(autres.filter((x) => g.cards[x]!.zone !== "exile")).toHaveLength(1);
  });

  it("Skyway Robber lancée normalement n'a pas la capacité", () => {
    let r: string, g = toMain(newTestGame(2));
    [g, r] = put(g, "p1", real("Skyway Robber", corps(3, 3)));
    expect(donnees(g, r)).not.toMatch(/exiled with/);
  });

  it("Hildibrand Manderville : à sa mort, se lance du cimetière comme Aventure seulement", () => {
    let h: string, g = toMain(newTestGame(2));
    [g, h] = put(g, "p1", aventure("Hildibrand Manderville // Gentleman's Rise"));
    g = act(g, "p1", { type: "moveCard", cardId: h, to: "graveyard" } as never);
    g = repondre(regler(g), []);
    expect(g.cards[h]!.zone).toBe("graveyard");
    g = mana(g, { B: 1, W: 1, C: 4 });
    expect(() => act(g, "p1", { type: "castSpell", cardId: h, face: 0 } as never)).toThrow();
    const plusTard = avancer(g, (s) => s.turn.activePlayerId === "p1" && s.turn.number > g.turn.number && s.turn.step === "main1");
    expect(plusTard.cards[h]!.castPermission).toBeDefined();
    const fini = avancer(plusTard, (s) => s.turn.activePlayerId === "p2" && s.turn.step === "main1");
    expect(fini.cards[h]!.castPermission).toBeUndefined();
    g = regler(act(g, "p1", { type: "castSpell", cardId: h, face: 1 } as never));
    expect(jetons(g, "p1")).toHaveLength(1);
    expect(g.cards[h]!.zone).toBe("exile");
  });
});
