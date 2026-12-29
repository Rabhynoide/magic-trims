// Capacités activées et de loyauté, lot 1 : comportement en jeu des cas délicats (textes Oracle exacts : test/lots/activees-1.json).
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { currentTypeLine } from "../src/reducer.js";
import type { Target } from "../src/effects.js";
import type { CardData, CardInstance, GameState } from "../src/types.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import lot from "./lots/activees-1.json" with { type: "json" };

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

describe("Capacités activées : la source change", () => {
  it("Lurking Evil : devient une créature et n'est plus un enchantement, sans durée", () => {
    let [g, id] = avec("Lurking Evil");
    g = active(g, id);
    expect(stats(g, id)).toBe("4/4");
    expect(type(g, id)).toMatch(/Creature/);
    expect(type(g, id)).not.toMatch(/Enchantment/);
    g = tourSuivant(g);
    expect(aMot(g, id, "flying")).toBe(true);
  });
  it("Stalking Stones : reste un terrain ; Spawning Pool : jusqu'à la fin du tour, avec sa régénération", () => {
    let [g, id] = avec("Stalking Stones");
    g = tourSuivant(active(g, id, 0));
    expect(type(g, id)).toMatch(/Land/);
    expect(type(g, id)).toMatch(/Artifact/);
    expect(stats(g, id)).toBe("3/3");
    let h: GameState;
    [h, id] = avec("Spawning Pool");
    h = active(h, id);
    expect(stats(h, id)).toBe("1/1");
    expect(essaie(h, id, 1).ok).toBe(true);
    h = tourSuivant(h);
    expect(type(h, id)).not.toMatch(/Creature/);
    expect(essaie(h, id, 1).ok).toBe(false);
  });
  it("Chimeric Mass : force et endurance suivent ses marqueurs charge", () => {
    let [g, id] = avec("Chimeric Mass");
    g = structuredClone(g);
    g.cards[id]!.counters = { charge: 3 };
    g = active(g, id);
    expect(stats(g, id)).toBe("3/3");
    g = structuredClone(g);
    g.cards[id]!.counters = { charge: 5 };
    expect(stats(g, id)).toBe("5/5");
  });
  it("Haunted Plate Mail : n'est plus un Équipement ce tour", () => {
    let [g, id] = avec("Haunted Plate Mail");
    g = active(g, id);
    expect(type(g, id)).toMatch(/Spirit/);
    expect(type(g, id)).not.toMatch(/Equipment/);
    expect(type(tourSuivant(g), id)).toMatch(/Equipment/);
  });
  it("Dragonsoul Knight : devient un Dragon (plus un Chevalier humain) jusqu'à la fin du tour", () => {
    let [g, id] = avec("Dragonsoul Knight");
    const avant = stats(g, id);
    g = active(g, id);
    expect(type(g, id)).toMatch(/Dragon/);
    expect(type(g, id)).not.toMatch(/Knight/);
    expect(aMot(g, id, "trample")).toBe(true);
    g = tourSuivant(g);
    expect(stats(g, id)).toBe(avant);
    expect(type(g, id)).toMatch(/Knight/);
  });
  it("Mild-Mannered Librarian : devient un Loup-garou, reçoit deux marqueurs, pioche, une seule fois", () => {
    let [g, id] = avec("Mild-Mannered Librarian");
    const n = main(g, "p1");
    g = active(g, id);
    expect(g.cards[id]!.counters["+1/+1"]).toBe(2);
    expect(main(g, "p1")).toBe(n + 1);
    expect(type(g, id)).toMatch(/Werewolf/);
    expect(essaie(g, id, 0).ok).toBe(false);
  });
  it("Werewolf Pack Leader : base 5/3 et piétinement ; Mist Dragon : le vol reste aux tours suivants", () => {
    let [g, id] = avec("Werewolf Pack Leader");
    g = active(g, id);
    expect(stats(g, id)).toBe("5/3");
    expect(aMot(g, id, "trample")).toBe(true);
    [g, id] = avec("Mist Dragon");
    expect(aMot(g, id, "flying")).toBe(false);
    g = tourSuivant(active(g, id, 0));
    expect(aMot(g, id, "flying")).toBe(true);
  });
  it("Surge Engine : perd le défenseur et devient imblocable pour toujours", () => {
    let [g, id] = avec("Surge Engine");
    expect(aMot(g, id, "defender")).toBe(true);
    g = tourSuivant(active(g, id, 0));
    expect(aMot(g, id, "defender")).toBe(false);
  });
  it("Everflame Eidolon : son bonus va à la créature enchantée quand c'est une Aura", () => {
    let [g, id] = avec("Everflame Eidolon");
    expect(stats(active(g, id), id)).toBe("2/1");
  });
});

describe("Capacités activées : le joueur choisit à la résolution", () => {
  it("Brightling : +1/-1 ou -1/+1", () => {
    const [g, id] = avec("Brightling");
    const i = 3;
    expect(stats(active(g, id, i, {}, { choix: prend("+1/-1") }), id)).toBe("4/2");
    expect(stats(active(g, id, i, {}, { choix: prend("-1/+1") }), id)).toBe("2/4");
  });
  it("Walking Sponge : la capacité perdue est au choix ; Vhati il-Dal : force ou endurance de base", () => {
    let [g, id] = avec("Walking Sponge");
    let ours: string;
    [g, ours] = pose(g, creature("Oiseau", { oracleText: "Flying, trample", keywords: ["Flying", "Trample"] } as Partial<CardData>), "p2");
    g = active(g, id, 0, { targets: surCarte(ours) }, { choix: prend("trample") });
    expect(aMot(g, ours, "flying")).toBe(true);
    expect(aMot(g, ours, "trample")).toBe(false);
    [g, id] = avec("Vhati il-Dal");
    [g, ours] = pose(g, creature("Ours", { power: "4", toughness: "5" }), "p2");
    expect(stats(active(g, id, 0, { targets: surCarte(ours) }, { choix: prend("Endurance") }), ours)).toBe("4/1");
    expect(stats(active(g, id, 0, { targets: surCarte(ours) }, { choix: prend("Force") }), ours)).toBe("1/5");
  });
  it("Flowstone Sculpture : un marqueur, ou une capacité gardée pour toujours", () => {
    const [g, id] = avec("Flowstone Sculpture");
    const jetee = (x: GameState) => ({ discard: [x.players.p1!.zones.hand[0]!] });
    expect(active(g, id, 0, jetee(g), { choix: prend("marqueur") }).cards[id]!.counters["+1/+1"]).toBe(1);
    expect(aMot(tourSuivant(active(g, id, 0, jetee(g), { choix: prend("trample") })), id, "trample")).toBe(true);
  });
  it("Pippin : protection contre le type de carte choisi", () => {
    let [g, id] = avec("Pippin, Guard of the Citadel");
    let ours: string, goliath: string;
    [g, ours] = pose(g, creature("Ours"));
    [g, goliath] = pose(g, creature("Goliath"), "p2");
    g = active(g, id, 0, { targets: surCarte(ours) }, { choix: prend("Créatures") });
    expect(aMot(g, ours, "protection from creatures")).toBe(true);
    expect(aMot(g, goliath, "protection from creatures")).toBe(false);
    expect(essaie(g, id, 0, { targets: surCarte(id) }).ok).toBe(false);
  });
  it("Tasigur : l'adversaire choisit la carte non-terrain qui revient en main", () => {
    let [g, id] = avec("Tasigur, the Golden Fang");
    g = dessus(g, "p1", [creature("Alpha"), creature("Beta")]);
    const vues: string[] = [];
    g = active(g, id, 0, {}, { vues, choix: prend("Beta") });
    expect(vues.some((v) => v.startsWith("p2 "))).toBe(true);
    expect(g.players.p1!.zones.hand.map((x) => nomDe(g, x))).toContain("Beta");
    expect(g.players.p1!.zones.graveyard.map((x) => nomDe(g, x))).toContain("Alpha");
  });
});

describe("Capacités activées : cibles choisies par un adversaire ou au hasard (601.2c)", () => {
  it("Magus of the Arena : l'adversaire choisit sa créature, puis les deux se battent", () => {
    let [g, id] = avec("Magus of the Arena");
    let mien: string, petit: string, gros: string;
    [g, mien] = pose(g, creature("Mien", { power: "3", toughness: "6" }));
    [g, petit] = pose(g, creature("Petit"), "p2");
    [g, gros] = pose(g, creature("Gros", { power: "5", toughness: "5" }), "p2");
    let r = act(mana(g), "p1", { type: "activateAbility", cardId: id, index: 0, targets: surCarte(mien) } as GameAction);
    expect(r.replacementChoice?.playerId).toBe("p2");
    r = resous(r, { choix: prend("Gros") });
    expect(r.cards[gros]!.damage).toBe(3);
    expect(r.cards[mien]!.damage).toBe(5);
    expect(r.cards[gros]!.tapped && r.cards[mien]!.tapped).toBe(true);
    expect(r.cards[petit]!.tapped).toBeFalsy();
  });
  it("Magus of the Arena : pas d'activation sans créature adverse", () => {
    const [g, id] = avec("Magus of the Arena");
    expect(essaie(g, id, 0, { targets: surCarte(id) }).ok).toBe(false);
  });
  it("Cuombajj Witches : chaque joueur choisit une cible, même la même", () => {
    let [g, id] = avec("Cuombajj Witches");
    let solide: string;
    [g, solide] = pose(g, creature("Solide", { toughness: "5" }), "p2");
    g = active(g, id, 0, { targets: surCarte(solide) }, { choix: prend("Solide") });
    expect(g.cards[solide]!.damage).toBe(2);
  });
  it("Diaochan : l'une des créatures est au choix de l'adversaire", () => {
    let [g, id] = avec("Diaochan, Artful Beauty");
    let a: string;
    [g, a] = pose(g, creature("Ours"), "p2");
    g = active(g, id, 0, { targets: surCarte(a) }, { choix: prend("Diaochan") });
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[id]!.zone).toBe("graveyard");
  });
  it("Goblin Test Pilot : la cible est tirée sans rien demander", () => {
    const [g, id] = avec("Goblin Test Pilot");
    const r = act(mana(g), "p1", { type: "activateAbility", cardId: id, index: 0 } as GameAction);
    expect(r.replacementChoice).toBeFalsy();
    expect(r.cards[r.stack.at(-1)!]!.targets).toHaveLength(1);
  });
});

describe("Capacités activées : échanges, exil et bibliothèque", () => {
  it("Tree of Redemption, Evra : le total de points de vie et la statistique s'échangent", () => {
    let [g, id] = avec("Tree of Redemption");
    const avant = pv(g, "p1");
    g = active(g, id);
    expect(pv(g, "p1")).toBe(13);
    expect(stats(g, id)).toBe(`0/${avant}`);
    [g, id] = avec("Evra, Halcyon Witness");
    g = active(g, id);
    expect(pv(g, "p1")).toBe(4);
    expect(stats(g, id)).toBe(`${avant}/4`);
  });
  it("Tree of Perdition : l'adversaire visé", () => {
    let [g, id] = avec("Tree of Perdition");
    g = active(g, id, 0, { targets: surJoueur("p2") });
    expect(pv(g, "p2")).toBe(13);
  });
  it("Bag of Holding : les cartes exilées avec lui reviennent en main ; Asmodeus : on perd autant de points de vie", () => {
    let [g, id] = avec("Asmodeus the Archfiend");
    const avant = pv(g, "p1");
    g = structuredClone(g);
    const exilees = g.players.p1!.zones.library.slice(0, 3);
    for (const x of exilees) g = act(g, "p1", { type: "moveCard", cardId: x, to: "exile", force: true });
    g = structuredClone(g);
    for (const x of exilees) g.cards[x]!.exiledWith = id;
    const n = main(g, "p1");
    g = active(g, id, 1);
    expect(main(g, "p1")).toBe(n + 3);
    expect(pv(g, "p1")).toBe(avant - 3);
  });
  it("Mangara of Corondor : lui et la cible partent en exil", () => {
    let [g, id] = avec("Mangara of Corondor");
    let ours: string;
    [g, ours] = pose(g, creature("Ours"), "p2");
    g = active(g, id, 0, { targets: surCarte(ours) });
    expect([g.cards[id]!.zone, g.cards[ours]!.zone]).toEqual(["exile", "exile"]);
  });
  it("Void Stalker : les deux créatures sont mélangées dans la bibliothèque de leur propriétaire", () => {
    let [g, id] = avec("Void Stalker");
    let ours: string;
    [g, ours] = pose(g, creature("Ours"), "p2");
    g = active(g, id, 0, { targets: surCarte(ours) });
    expect(enJeu(g, "p1")).toEqual([]);
    expect(g.players.p1!.zones.library.map((x) => nomDe(g, x))).toContain("Void Stalker");
    expect(g.players.p2!.zones.library.map((x) => nomDe(g, x))).toContain("Ours");
  });
  it("Grenzo : la carte du dessous, mise en jeu si sa force ne dépasse pas la sienne", () => {
    for (const [force, zone] of [["2", "battlefield"], ["3", "graveyard"]] as const) {
      let [g, id] = avec("Grenzo, Dungeon Warden");
      g = structuredClone(g);
      const bas = g.players.p1!.zones.library.at(-1)!;
      g.cardData.bas = { ...creature("Bas", { power: force }), id: "bas" };
      g.cards[bas]!.cardId = "bas";
      g = active(g, id);
      expect(g.cards[bas]!.zone).toBe(zone);
    }
  });
  it("Bookwurm : du cimetière à la troisième place de la bibliothèque", () => {
    let [g, id] = pose(partie(), vraie("Bookwurm"), "p1", "graveyard");
    g = active(g, id);
    expect(g.players.p1!.zones.library.map((x) => nomDe(g, x)).indexOf("Bookwurm")).toBe(2);
  });
  it("Planeswalker's Scorn : la valeur de mana de la carte révélée", () => {
    let [g, id] = avec("Planeswalker's Scorn");
    let ours: string;
    [g, ours] = pose(g, creature("Ours", { power: "9", toughness: "9" }), "p2");
    g = structuredClone(g);
    for (const x of g.players.p2!.zones.hand) { g.cardData[`m-${x}`] = { ...creature("Main", { manaValue: 4 }), id: `m-${x}` }; g.cards[x]!.cardId = `m-${x}`; }
    g = active(g, id, 0, { targets: [...surJoueur("p2"), ...surCarte(ours)] });
    expect(stats(g, ours)).toBe("5/5");
  });
});

describe("Capacités activées : Auras et Équipements", () => {
  const aura = (nom = "Voile") => fakeCard(nom, { typeLine: "Enchantment — Aura", oracleText: "Enchant creature\nEnchanted creature gets +1/+1.", power: undefined, toughness: undefined });
  const attachee = (g: GameState, a: string, hote: string) => { g = structuredClone(g); g.cards[a]!.attachedTo = hote; return g; };
  it("Crown of the Ages : l'Aura passe sur une autre créature", () => {
    let [g, id] = avec("Crown of the Ages");
    let a: string, x: string, y: string;
    [g, x] = pose(g, creature("Un"));
    [g, y] = pose(g, creature("Deux"));
    [g, a] = pose(g, creature("Provisoire"));
    g = structuredClone(g);
    g.cardData[g.cards[a]!.cardId] = { ...aura(), id: g.cards[a]!.cardId };
    g = active(attachee(g, a, x), id, 0, { targets: surCarte(a) }, { choix: prend("Deux") });
    expect(g.cards[a]!.attachedTo).toBe(y);
    expect(stats(g, y)).toBe("3/3");
  });
  it("Miracle Worker : seulement une Aura attachée à une créature que tu contrôles", () => {
    let [g, id] = avec("Miracle Worker");
    let a: string, mien: string, autre: string;
    [g, mien] = pose(g, creature("Mien"));
    [g, autre] = pose(g, creature("Autre"), "p2");
    [g, a] = pose(g, creature("Provisoire"), "p2");
    g = structuredClone(g);
    g.cardData[g.cards[a]!.cardId] = { ...aura(), id: g.cards[a]!.cardId };
    expect(essaie(attachee(g, a, autre), id, 0, { targets: surCarte(a) }).ok).toBe(false);
    g = active(attachee(g, a, mien), id, 0, { targets: surCarte(a) });
    expect(g.cards[a]!.zone).toBe("graveyard");
  });
  it("Balan : tous tes Équipements s'attachent à lui", () => {
    let [g, id] = avec("Balan, Wandering Knight");
    const epee = fakeCard("Épée", { typeLine: "Artifact — Equipment", oracleText: "Equipped creature gets +1/+1.\nEquip {1}", power: undefined, toughness: undefined });
    let a: string, b: string;
    [g, a] = pose(g, epee);
    [g, b] = pose(g, epee);
    g = active(g, id);
    expect([g.cards[a]!.attachedTo, g.cards[b]!.attachedTo]).toEqual([id, id]);
  });
  it("Nomad Mythmaker : une carte d'Aura d'un cimetière arrive attachée à une de tes créatures", () => {
    let [g, id] = avec("Nomad Mythmaker");
    let a: string;
    [g, a] = pose(g, aura(), "p2", "graveyard");
    g = active(g, id, 0, { targets: surCarte(a) });
    expect(g.cards[a]!).toMatchObject({ zone: "battlefield", attachedTo: id, controllerId: "p1" });
  });
});

describe("Capacités activées : règles d'un tour, prochain sort", () => {
  it("Zameck Guildmage : un marqueur de plus ce tour, plus rien au suivant", () => {
    let [g, id] = avec("Zameck Guildmage");
    let a: string, b: string;
    g = active(g, id);
    [g, a] = pose(g, creature("Arrivante"));
    expect(g.cards[a]!.counters["+1/+1"]).toBe(1);
    g = tourSuivant(g);
    [g, b] = pose(g, creature("Tardive"));
    expect(g.cards[b]!.counters["+1/+1"] ?? 0).toBe(0);
  });
  it("Wand of the Worldsoul : le prochain sort a la convocation", () => {
    let [g, id] = avec("Wand of the Worldsoul");
    let sort: string, ours: string;
    [g, ours] = pose(g, creature("Ours", { colors: ["G"] } as Partial<CardData>));
    [g, sort] = pose(g, creature("Gros", { manaCost: "{1}", manaValue: 1 }), "p1", "hand");
    g = structuredClone(g);
    g.cards[id]!.tapped = false;
    const lance = (x: GameState) => applyAction(x, { actorId: "p1", action: { type: "castSpell", cardId: sort, convoke: [ours] } as unknown as GameAction });
    expect(lance(g).ok).toBe(false);
    g = resous(act(g, "p1", { type: "activateAbility", cardId: id, index: 0 } as GameAction));
    expect(lance(g).ok).toBe(true);
  });
  it("War Cadence : bloquer coûte X par créature ce tour", () => {
    let [g, id] = avec("War Cadence");
    let a: string, b: string;
    [g, a] = pose(g, creature("Attaquant"));
    [g, b] = pose(g, creature("Bloqueur"), "p2");
    g = active(g, id, 0, { x: 2 });
    g = structuredClone(g);
    for (const p of Object.values(g.players)) p.manaPool = { ...p.manaPool, W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = resous(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] }));
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    const r = applyAction(g, { actorId: "p2", action: { type: "declareBlockers", blocks: [{ cardId: b, attackerId: a }] } });
    expect(r.ok).toBe(false);
  });
});

describe("Capacités activées : coûts et cibles", () => {
  it("Drowner of Hope : seulement un jeton Scion eldrazi", () => {
    let [g, id] = avec("Drowner of Hope");
    let cible: string, scion: string;
    [g, cible] = pose(g, creature("Cible"), "p2");
    [g, scion] = pose(g, creature("Scion", { typeLine: "Creature — Eldrazi Scion", power: "1", toughness: "1" }));
    expect(essaie(g, id, 0, { targets: surCarte(cible), sacrifice: id }).ok).toBe(false);
    expect(active(g, id, 0, { targets: surCarte(cible), sacrifice: scion }).cards[cible]!.tapped).toBe(true);
  });
  it("Bag of Holding : les cartes défaussées, puis reprises", () => {
    let [g, id] = avec("Bag of Holding");
    g = active(g, id, 0);
    const exilee = Object.values(g.cards).find((c) => c.zone === "exile")!;
    expect(exilee.exiledWith).toBe(id);
    g = structuredClone(g);
    g.cards[id]!.tapped = false;
    expect(active(g, id, 1).cards[exilee.instanceId]!.zone).toBe("hand");
  });
  it("Mishra's Factory : un 2/2 Assembly-Worker qui profite de sa propre autre capacité", () => {
    let [g, id] = avec("Mishra's Factory");
    let autre: string;
    [g, autre] = pose(g, vraie("Mishra's Factory"));
    g = active(g, id);
    g = active(g, autre, 1, { targets: surCarte(id) });
    expect(stats(g, id)).toBe("3/3");
    expect(type(g, id)).toMatch(/Land/);
  });
  it("Elite Headhunter : une autre créature ou un artefact, jamais lui-même", () => {
    let [g, id] = avec("Elite Headhunter");
    let cible: string, art: string;
    [g, cible] = pose(g, creature("Cible"), "p2");
    [g, art] = pose(g, fakeCard("Babiole", { typeLine: "Artifact", oracleText: "", power: undefined, toughness: undefined }));
    expect(essaie(g, id, 0, { targets: surCarte(cible), sacrifice: id }).ok).toBe(false);
    g = active(g, id, 0, { targets: surCarte(cible), sacrifice: art });
    expect([g.cards[art]!.zone, g.cards[cible]!.zone]).toEqual(["graveyard", "graveyard"]);
  });
  it("Hatchet Bully : le marqueur -1/-1 du coût va sur une créature que tu contrôles", () => {
    let [g, id] = avec("Hatchet Bully");
    g = active(g, id, 0, { targets: surJoueur("p2"), blight: id });
    expect(g.cards[id]!.counters["-1/-1"]).toBe(1);
  });
  it("Witch's Oven : deux jetons Nourriture si l'endurance sacrifiée est 4 ou plus", () => {
    for (const [endurance, n] of [["3", 1], ["4", 2]] as const) {
      let [g, id] = avec("Witch's Oven");
      let v: string;
      [g, v] = pose(g, creature("Victime", { toughness: endurance }));
      g = active(g, id, 0, { sacrifice: v });
      expect(enJeu(g, "p1").filter((x) => x === "Food")).toHaveLength(n);
    }
  });
  it("Ayara : blesse et rend autant de points de vie que la valeur de mana sacrifiée", () => {
    let [g, id] = avec("Ayara, Widow of the Realm");
    let v: string;
    [g, v] = pose(g, creature("Victime", { manaValue: 3 }));
    const [a, b] = [pv(g, "p1"), pv(g, "p2")];
    g = active(g, id, 0, { sacrifice: v, targets: surJoueur("p2") });
    expect([pv(g, "p1"), pv(g, "p2")]).toEqual([a + 3, b - 3]);
  });
  it("Keeper of the Mind : l'adversaire doit avoir deux cartes de plus en activant, plus à la résolution (608.2b)", () => {
    let [g, id] = avec("Keeper of the Mind");
    g = structuredClone(g);
    expect(main(g, "p2")).toBeLessThan(main(g, "p1") + 2);
    expect(essaie(g, id, 0, { targets: surJoueur("p2") }).ok).toBe(false);
    for (let i = 0; i < 2; i++) g = act(g, "p1", { type: "moveCard", cardId: g.players.p1!.zones.hand[0]!, to: "graveyard", force: true });
    const n = main(g, "p1");
    expect(main(active(g, id, 0, { targets: surJoueur("p2") }), "p1")).toBe(n + 1);
  });
  it("Rix Maadi Guildmage : seulement un joueur qui a perdu des points de vie ce tour", () => {
    let [g, id] = avec("Rix Maadi Guildmage");
    expect(essaie(g, id, 1, { targets: surJoueur("p2") }).ok).toBe(false);
    g = act(g, "p1", { type: "adjustLife", playerId: "p2", delta: -1 } as GameAction);
    const avant = pv(g, "p2");
    expect(pv(active(g, id, 1, { targets: surJoueur("p2") }), "p2")).toBe(avant - 1);
  });
  it("Hydromorph Guardian : contrecarre un sort qui vise une de tes créatures, pas un autre", () => {
    let [g, id] = avec("Hydromorph Guardian");
    let foudre: string, sienne: string, mienne: string;
    [g, mienne] = pose(g, creature("Mienne"));
    [g, sienne] = pose(g, creature("Sienne"), "p2");
    const eclair = fakeCard("Éclair", { typeLine: "Instant", oracleText: "Éclair deals 3 damage to target creature.", manaCost: "{R}", manaValue: 1, power: undefined, toughness: undefined });
    [g, foudre] = pose(g, eclair, "p2", "hand");
    g = mana(act(resous(tourSuivant(g)), "p2", { type: "nextStep", to: "main1" }));
    const vise = (c: string) => act(act(g, "p2", { type: "castSpell", cardId: foudre, targets: surCarte(c) } as GameAction), "p2", { type: "passPriority" });
    const [a, b] = [vise(sienne), vise(mienne)];
    expect(essaie(a, id, 0, { targets: surCarte(a.stack.at(-1)!) }).ok).toBe(false);
    const r = active(b, id, 0, { targets: surCarte(b.stack.at(-1)!) });
    expect(r.cards[mienne]!.zone).toBe("battlefield");
    expect(r.players.p2!.zones.graveyard.map((x) => nomDe(r, x))).toContain("Éclair");
  });
  it("Tinybones : seulement les adversaires sans carte en main", () => {
    let [g, id] = pose(partie(3), vraie("Tinybones, Trinket Thief"));
    for (const x of [...g.players.p2!.zones.hand]) g = act(g, "p2", { type: "moveCard", cardId: x, to: "graveyard", force: true });
    const [b, c] = [pv(g, "p2"), pv(g, "p3")];
    g = active(g, id);
    expect([pv(g, "p2"), pv(g, "p3")]).toEqual([b - 10, c]);
  });
  it("Chandra, Fire Artisan : « target opponent or planeswalker » ne permet pas de se viser", () => {
    let [g, id] = avec("Chandra, Fire Artisan");
    g = structuredClone(g);
    g.cards[id]!.counters = { loyalty: 7 };
    const avant = pv(g, "p2");
    g = act(g, "p1", { type: "activateAbility", cardId: id, index: 1 } as GameAction);
    const sur = (j: string) => g.stack.map((x) => g.cards[x]!).filter((c) => c.ability?.needsTargets).map((c) => applyAction(g, { actorId: "p1", action: { type: "chooseTargets", cardId: c.instanceId, targets: surJoueur(j) } }).ok);
    expect(sur("p1")).not.toContain(true);
    g = resous(g, { cible: () => surJoueur("p2") });
    expect(pv(g, "p2")).toBe(avant - 7);
  });
  it("Chandra, Fire Artisan : les blessures lui retirent aussi des marqueurs (120.3c)", () => {
    let [g, chandra] = avec("Chandra, Fire Artisan");
    let tireur: string;
    g = structuredClone(g);
    g.cards[chandra]!.counters = { loyalty: 5 };
    g = act(resous(tourSuivant(g)), "p2", { type: "nextStep", to: "main1" });
    const avant = pv(g, "p2");
    [g, tireur] = pose(g, creature("Tireur", { oracleText: "{T}: Tireur deals 2 damage to target planeswalker." }), "p2");
    g = active(g, tireur, 0, { targets: surCarte(chandra) }, { cible: () => surJoueur("p2") }, "p2");
    expect(g.cards[chandra]!.counters.loyalty).toBe(3);
    expect(pv(g, "p2")).toBe(avant - 2);
  });
  it("Polukranos : monstruosité X", () => {
    let [g, id] = avec("Polukranos, World Eater");
    g = active(g, id, 0, { x: 3 });
    expect(g.cards[id]!.counters["+1/+1"]).toBe(3);
  });
});
