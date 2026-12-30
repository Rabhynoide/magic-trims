// Capacités activées, lot 2 : comportement en jeu des cas délicats (textes Oracle exacts : test/lots/activees-2.json).
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { colorsOf, creatureStats, hasKeyword } from "../src/combat.js";
import { grantedAltCosts } from "../src/statics.js";
import { currentTypeLine } from "../src/reducer.js";
import type { Target } from "../src/effects.js";
import type { CardData, CardInstance, GameState } from "../src/types.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import lot from "./lots/activees-2.json" with { type: "json" };

const vraie = (nom: string): CardData => {
  const c = (lot as unknown as { cartes: { carte: CardData }[] }).cartes.find((x) => x.carte.name.split(" // ")[0] === nom);
  if (!c) throw new Error(`Carte absente : ${nom}`);
  return c.carte;
};
const act = (g: GameState, joueur: string, action: GameAction): GameState => {
  const r = applyAction(g, { actorId: joueur, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const creature = (nom: string, plus: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: "", ...plus });
const terrain = (nom = "Terrain", typeLine = "Land") => fakeCard(nom, { typeLine, oracleText: "", manaCost: "", manaValue: 0 });
const nomDe = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.name;

/** Une carte (la première de la main) prend les données voulues, puis va dans la zone voulue, sans mal d'invocation. */
function pose(g: GameState, carte: CardData, joueur = "p1", ou: "battlefield" | "graveyard" | "hand" = "battlefield"): [GameState, string] {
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
/** Les cartes du dessus de la bibliothèque, dans cet ordre. */
function dessus(g: GameState, joueur: string, cartes: CardData[]): GameState {
  g = structuredClone(g);
  cartes.forEach((c, i) => {
    const id = g.players[joueur]!.zones.library[i]!;
    g.cardData[`dessus-${id}`] = { ...c, id: `dessus-${id}` };
    g.cards[id]!.cardId = `dessus-${id}`;
  });
  return g;
}

type Reponses = { accepte?: boolean; cible?: (c: CardInstance, g: GameState) => Target[]; choix?: (question: string, options: { id: string; label: string }[], joueur: string) => string | undefined; cartes?: (options: string[], g: GameState) => string[]; vues?: string[] };
/** Résout la pile, en répondant à chaque question. */
function resous(g: GameState, r: Reponses = {}): GameState {
  for (let i = 0; i < 300; i++) {
    g = keepTriggerOrder(g);
    if (g.replacementChoice) {
      const q = g.replacementChoice;
      r.vues?.push(`${q.playerId} ${q.what} [${q.options.map((o) => o.label).join(" | ")}]`);
      g = act(g, q.playerId, { type: "chooseReplacement", optionId: r.choix?.(q.what, q.options, q.playerId) ?? q.recommended });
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
      g = act(g, attente.controllerId, { type: "decideOptional", cardId: attente.instanceId, accept: r.accepte ?? true });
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
const partie = (n = 2): GameState => act(newTestGame(n, 7), "p1", { type: "nextStep", to: "main1" });
const tourSuivant = (g: GameState): GameState => keepTriggerOrder(endTurn(g, g.turn.activePlayerId));
const stats = (g: GameState, id: string) => { const s = creatureStats(g, g.cards[id]!); return `${s.power}/${s.toughness}`; };
const pv = (g: GameState, j: string) => g.players[j]!.life;
const enJeu = (g: GameState, j: string) => g.players[j]!.zones.battlefield.map((id) => nomDe(g, id));
const main = (g: GameState, j: string) => g.players[j]!.zones.hand.length;
const type = (g: GameState, id: string) => currentTypeLine(g, g.cards[id]!);
const aMot = (g: GameState, id: string, mot: string) => hasKeyword(g, g.cards[id]!, mot as Parameters<typeof hasKeyword>[2]);
const surCarte = (...ids: string[]): Target[] => ids.map((id) => ({ kind: "card", id }));
const surJoueur = (id: string): Target[] => [{ kind: "player", id }];
/** Répond l'option dont le libellé (ou l'identifiant) contient ce texte, sinon ce qui est recommandé. */
const prend = (...textes: string[]) => (_q: string, o: { id: string; label: string }[]) => o.find((x) => textes.some((t) => x.label.includes(t) || x.id === t))?.id;
function mana(g: GameState): GameState {
  g = structuredClone(g);
  for (const p of Object.values(g.players)) p.manaPool = { ...p.manaPool, W: 20, U: 20, B: 20, R: 20, G: 20, C: 20 };
  return g;
}
type Plus = Partial<Extract<GameAction, { type: "activateAbility" }>>;
const essaie = (g: GameState, id: string, index: number, plus: Plus = {}, joueur = "p1") => applyAction(mana(g), { actorId: joueur, action: { type: "activateAbility", cardId: id, index, ...plus } as GameAction });
/** Active la capacité et résout la pile. */
const active = (g: GameState, id: string, index = 0, plus: Plus = {}, r: Reponses = {}, joueur = "p1"): GameState => resous(act(mana(g), joueur, { type: "activateAbility", cardId: id, index, ...plus } as GameAction), r);
/** Pose une carte du lot et la créature ou les créatures voulues. */
const avec = (nom: string, joueur = "p1") => pose(partie(), vraie(nom), joueur);

describe("Capacités activées, lot 2 : la carte donnée pour le coût", () => {
  it("Holistic Wisdom : la cible doit partager un type avec la carte exilée", () => {
    for (const [exilee, revient] of [["Creature — Bear", true], ["Artifact", false]] as const) {
      let [g, id] = avec("Holistic Wisdom");
      let cout: string, cible: string;
      [g, cible] = pose(g, creature("Morte"), "p1", "graveyard");
      [g, cout] = pose(g, fakeCard("Payée", { typeLine: exilee, oracleText: "" }), "p1", "hand");
      g = active(g, id, 0, { discard: [cout], targets: surCarte(cible) });
      expect(g.cards[cout]!.zone).toBe("exile");
      expect(g.cards[cible]!.zone).toBe(revient ? "hand" : "graveyard");
    }
  });
  it("Jhoira of the Ghitu : la carte exilée reçoit quatre marqueurs temps et la suspension ; pas un terrain", () => {
    let [g, id] = avec("Jhoira of the Ghitu");
    let carte: string, land: string;
    [g, carte] = pose(g, creature("Dragon"), "p1", "hand");
    [g, land] = pose(g, terrain(), "p1", "hand");
    expect(essaie(g, id, 0, { discard: [land] }).ok).toBe(false);
    g = active(g, id, 0, { discard: [carte] });
    expect(g.cards[carte]!.zone).toBe("exile");
    expect(g.cards[carte]!.counters.time).toBe(4);
    g = tourSuivant(tourSuivant(g));
    g = resous(g);
    expect(g.cards[carte]!.counters.time).toBe(3);
  });
  it("Jarad : un Marais et une Forêt, pas deux Marais", () => {
    let g = partie();
    let jarad: string, m1: string, m2: string, f: string;
    [g, jarad] = pose(g, vraie("Jarad, Golgari Lich Lord"), "p1", "graveyard");
    [g, m1] = pose(g, terrain("Marais", "Basic Land — Swamp"));
    [g, m2] = pose(g, terrain("Marais", "Basic Land — Swamp"));
    [g, f] = pose(g, terrain("Forêt", "Basic Land — Forest"));
    expect(essaie(g, jarad, 1, { sacrifice: m1, sacrifices: [m2] }).ok).toBe(false);
    g = active(g, jarad, 1, { sacrifice: m1, sacrifices: [f] });
    expect(g.cards[jarad]!.zone).toBe("hand");
    expect(g.cards[f]!.zone).toBe("graveyard");
    expect(g.cards[m2]!.zone).toBe("battlefield");
  });
  it("Knollspine Invocation : la carte défaussée a la valeur de mana X", () => {
    let [g, id] = avec("Knollspine Invocation");
    let trois: string;
    [g, trois] = pose(g, creature("Trois", { manaCost: "{3}", manaValue: 3 }), "p1", "hand");
    expect(essaie(g, id, 0, { x: 2, discard: [trois], targets: surJoueur("p2") }).ok).toBe(false);
    const avant = pv(g, "p2");
    g = active(g, id, 0, { x: 3, discard: [trois], targets: surJoueur("p2") });
    expect(pv(g, "p2")).toBe(avant - 3);
  });
});

describe("Capacités activées, lot 2 : mana", () => {
  it("Charmed Pendant : un mana par symbole coloré de la carte meulée, sans passer par la pile", () => {
    let [g, id] = avec("Charmed Pendant");
    g = dessus(g, "p1", [creature("Bleue", { manaCost: "{3}{U}{U}{B}", manaValue: 6 })]);
    const r = applyAction(g, { actorId: "p1", action: { type: "activateAbility", cardId: id, index: 0 } });
    if (!r.ok) throw new Error(r.error);
    g = r.state;
    expect(g.stack).toHaveLength(0);
    expect(g.players.p1!.manaPool).toMatchObject({ U: 2, B: 1, C: 0, R: 0 });
  });
  it("Foraging Wickermaw : devient de la couleur du mana produit", () => {
    let [g, id] = avec("Foraging Wickermaw");
    const r = applyAction(mana(g), { actorId: "p1", action: { type: "activateAbility", cardId: id, index: 0, color: "R" } as GameAction });
    if (!r.ok) throw new Error(r.error);
    g = resous(r.state);
    expect(colorsOf(g, g.cards[id]!)).toEqual(["R"]);
    expect(colorsOf(tourSuivant(g), tourSuivant(g).cards[id]!)).toEqual([]);
  });
});

describe("Capacités activées, lot 2 : les autres joueurs", () => {
  it("Detention Vortex : seul un adversaire peut l'activer, en rituel", () => {
    let [g, id] = avec("Detention Vortex", "p2");
    let ours: string;
    [g, ours] = pose(g, creature("Ours"));
    g = structuredClone(g);
    g.cards[id]!.attachedTo = ours;
    expect(essaie(g, id, 0, {}, "p2").ok).toBe(false);
    g = active(g, id, 0, {}, {}, "p1");
    expect(g.cards[id]!.zone).toBe("graveyard");
  });
  it("Arcum Dagsson : le contrôleur de la cible sacrifie, puis cherche un artefact non-créature", () => {
    let [g, id] = avec("Arcum Dagsson");
    let golem: string;
    [g, golem] = pose(g, fakeCard("Golem", { typeLine: "Artifact Creature — Golem", power: "1", toughness: "1", oracleText: "" }), "p2");
    g = dessus(g, "p2", [fakeCard("Relique", { typeLine: "Artifact", oracleText: "" })]);
    g = active(g, id, 0, { targets: surCarte(golem) }, { choix: prend("Chercher", "Relique") });
    expect(g.cards[golem]!.zone).toBe("graveyard");
    expect(enJeu(g, "p2")).toContain("Relique");
  });
  it("Cybernetica Datasmith : une carte à l'un, un Robot à un autre", () => {
    let [g, id] = avec("Cybernetica Datasmith");
    const n = main(g, "p1");
    expect(essaie(g, id, 0, { targets: [...surJoueur("p1"), ...surJoueur("p1")] }).ok).toBe(false);
    g = active(g, id, 0, { targets: [...surJoueur("p1"), ...surJoueur("p2")] });
    expect(main(g, "p1")).toBe(n + 1);
    expect(enJeu(g, "p2")).toHaveLength(1);
  });
  it("Rakdos Augermage : chacun choisit la carte que l'autre défausse", () => {
    let [g, id] = avec("Rakdos Augermage");
    const [a, b] = [main(g, "p1"), main(g, "p2")];
    const vues: string[] = [];
    g = active(g, id, 0, { targets: surJoueur("p2") }, { vues });
    expect([main(g, "p1"), main(g, "p2")]).toEqual([a - 1, b - 1]);
    expect(vues.map((v) => v.slice(0, 2))).toEqual(["p2", "p1"]);
  });
});

describe("Capacités activées, lot 2 : permanents", () => {
  it("Thanos : détruit les autres créatures de la parité choisie, zéro étant pair", () => {
    let [g, id] = avec("Thanos, the Mad Titan");
    let zero: string, un: string;
    [g, zero] = pose(g, creature("Zéro", { manaCost: "{0}", manaValue: 0 }), "p2");
    [g, un] = pose(g, creature("Un", { manaCost: "{1}", manaValue: 1 }), "p2");
    g = active(g, id, 0, {}, { choix: prend("Pair", "pair") });
    expect(g.cards[id]!.zone).toBe("battlefield");
    expect(stats(g, id)).toBe("6/6");
    expect([g.cards[zero]!.zone, g.cards[un]!.zone]).toEqual(["graveyard", "battlefield"]);
  });
  it("Arcane Lighthouse : perd la défense talismanique, et ne peut pas la regagner ce tour", () => {
    let [g, id] = avec("Arcane Lighthouse");
    let ours: string;
    [g, ours] = pose(g, creature("Ours", { oracleText: "Hexproof" }), "p2");
    expect(aMot(g, ours, "hexproof")).toBe(true);
    g = active(g, id, 0);
    expect(aMot(g, ours, "hexproof")).toBe(false);
    expect(aMot(tourSuivant(g), ours, "hexproof")).toBe(true);
  });
  it("Hall of Storm Giants : 7/7 avec garde, reste un terrain", () => {
    let [g, id] = avec("Hall of Storm Giants");
    g = active(g, id, 0);
    expect(stats(g, id)).toBe("7/7");
    expect(type(g, id)).toMatch(/Land/);
    expect(type(g, id)).toMatch(/Giant/);
    expect(type(tourSuivant(g), id)).not.toMatch(/Creature/);
  });
  it("Crawling Barrens : les marqueurs restent, devenir une créature se refuse", () => {
    for (const reponse of ["oui", "non"]) {
      let [g, id] = avec("Crawling Barrens");
      g = active(g, id, 0, {}, { choix: prend(reponse) });
      expect(g.cards[id]!.counters["+1/+1"]).toBe(2);
      expect(/Creature/.test(type(g, id))).toBe(reponse === "oui");
      expect(type(g, id)).toMatch(/Land/);
    }
  });
  it("Banshee : la moitié de X arrondie à l'inférieur à la cible, à l'autre moitié à toi", () => {
    let [g, id] = avec("Banshee");
    const [a, b] = [pv(g, "p1"), pv(g, "p2")];
    g = active(g, id, 0, { x: 5, targets: surJoueur("p2") });
    expect([pv(g, "p1"), pv(g, "p2")]).toEqual([a - 3, b - 2]);
  });
  it("Blood Age General : seulement les Esprits attaquants", () => {
    let [g, id] = avec("Blood Age General");
    let esprit: string, ours: string;
    [g, esprit] = pose(g, creature("Esprit", { typeLine: "Creature — Spirit" }));
    [g, ours] = pose(g, creature("Ours"));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = resous(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: esprit, defender: "p2" }, { cardId: ours, defender: "p2" }] }));
    g = active(g, id);
    expect([stats(g, esprit), stats(g, ours), stats(g, id)]).toEqual(["3/2", "2/2", "2/2"]);
  });
  it("Cellar Door : la carte du dessous de la bibliothèque, un Zombie si c'est une créature", () => {
    let [g, id] = avec("Cellar Door");
    g = structuredClone(g);
    const fond = g.players.p2!.zones.library.at(-1)!;
    g.cardData.fond = { ...creature("Fond"), id: "fond" };
    g.cards[fond]!.cardId = "fond";
    g = active(g, id, 0, { targets: surJoueur("p2") });
    expect(g.cards[fond]!.zone).toBe("graveyard");
    expect(g.players.p1!.zones.battlefield).toHaveLength(2);
  });
  it("Mordenkainen : la main et la bibliothèque s'échangent", () => {
    let [g, id] = avec("Mordenkainen");
    g = structuredClone(g);
    g.cards[id]!.counters.loyalty = 10;
    const [m, b] = [main(g, "p1"), g.players.p1!.zones.library.length];
    g = active(g, id, 2);
    expect([main(g, "p1"), g.players.p1!.zones.library.length]).toEqual([b, m]);
  });
  it("Liliana, Untouched by Death : des Zombies lancés depuis le cimetière, ce tour seulement", () => {
    let [g, id] = avec("Liliana, Untouched by Death");
    g = structuredClone(g);
    g.cards[id]!.counters.loyalty = 4;
    let zombie: string, ours: string;
    [g, zombie] = pose(g, creature("Zombie", { typeLine: "Creature — Zombie", manaCost: "{B}", manaValue: 1 }), "p1", "graveyard");
    [g, ours] = pose(g, creature("Ours", { manaCost: "{G}", manaValue: 1 }), "p1", "graveyard");
    const lance = (e: GameState, c: string) => applyAction(mana(e), { actorId: "p1", action: { type: "castSpell", cardId: c } as GameAction }) as { ok: boolean; error?: string };
    expect(lance(g, zombie).ok).toBe(false);
    g = active(g, id, 2);
    expect(lance(g, zombie).error ?? "lancé").toBe("lancé");
    expect(lance(g, ours).ok).toBe(false);
  });
  it("Chandra, Flame's Catalyst : les sorts de la main sans payer leur coût, ce tour seulement", () => {
    let [g, id] = avec("Chandra, Flame's Catalyst");
    g = structuredClone(g);
    g.cards[id]!.counters.loyalty = 8;
    const i = 2;
    g = active(g, id, i);
    expect(main(g, "p1")).toBe(7);
    let ours: string;
    [g, ours] = pose(g, creature("Ours", { manaCost: "{9}{G}", manaValue: 10 }), "p1", "hand");
    const gratuit = (e: GameState) => grantedAltCosts(e, "p1", e.cards[ours]!, "Creature — Bear").some((x) => x.cost === "free");
    expect(gratuit(g)).toBe(true);
    expect(gratuit(tourSuivant(g))).toBe(false);
  });
  it("Suki : seuls les Guerriers attaquants que tu contrôles", () => {
    let [g, id] = avec("Suki, Kyoshi Captain");
    g = active(g, id);
    expect(aMot(g, id, "double strike")).toBe(false);
  });
  it("Rakdos Riteknife : un permanent sacrifié par marqueur sang", () => {
    let [g, id] = avec("Rakdos Riteknife");
    for (let i = 0; i < 3; i++) [g] = pose(g, creature(`Ours ${i}`), "p2");
    g = structuredClone(g);
    g.cards[id]!.counters.blood = 2;
    g = active(g, id, 0, { targets: surJoueur("p2") });
    expect(enJeu(g, "p2")).toHaveLength(1);
  });
  it("Radiant : seule une créature avec le vol paie le coût", () => {
    let [g, id] = avec("Radiant, Serra Archangel");
    let sol: string, vol: string;
    [g, sol] = pose(g, creature("Sol"));
    [g, vol] = pose(g, creature("Vol", { oracleText: "Flying" }));
    expect(essaie(g, id, 0, { tap: [sol] }).ok).toBe(false);
    expect(essaie(g, id, 0, { tap: [vol] }).ok).toBe(true);
  });
});
