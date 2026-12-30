// Permanents qui meurent (« … dies »), lot 1 : comportement en jeu des cas délicats (textes Oracle exacts : test/lots/morts-1.json).
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { currentTypeLine } from "../src/reducer.js";
import type { Target } from "../src/effects.js";
import type { CardData, CardInstance, GameState } from "../src/types.js";
import { endTurn, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import lot from "./lots/morts-1.json" with { type: "json" };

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

/** La carte va au cimetière depuis le champ de bataille, puis la pile se résout. */
const meurt = (g: GameState, id: string, r: Reponses = {}): GameState => resous(act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard" }), r);
/** Lance un sort inventé depuis la main et résout la pile. */
function lance(g: GameState, texte: string, cibles: Target[] = [], r: Reponses = {}): GameState {
  let id: string;
  [g, id] = pose(g, fakeCard("Sort", { typeLine: "Sorcery", oracleText: texte, manaCost: "", manaValue: 0 }), "p1", "hand");
  return resous(act(mana(g), "p1", { type: "castSpell", cardId: id, targets: cibles } as GameAction), r);
}
const zone = (g: GameState, id: string) => g.cards[id]!.zone;
const present = (g: GameState, nom: string, j = "p1") => enJeu(g, j).includes(nom);
const deNom = (g: GameState, j: string, nom: string) => g.players[j]!.zones.battlefield.find((id) => nomDe(g, id) === nom)!;

describe("La condition porte sur ce que l'objet était (608.2h, 603.10a)", () => {
  it("Bogardan Phoenix : revient avec un marqueur mort, puis part en exil", () => {
    let [g, id] = avec("Bogardan Phoenix");
    g = meurt(g, id);
    const revenu = deNom(g, "p1", "Bogardan Phoenix");
    expect(g.cards[revenu]!.counters.death).toBe(1);
    g = meurt(g, revenu);
    expect(present(g, "Bogardan Phoenix")).toBe(false);
    expect(g.players.p1!.zones.exile.map((x) => nomDe(g, x))).toContain("Bogardan Phoenix");
  });
  it("Taborax : pioche seulement si la créature morte était un Clerc", () => {
    for (const [type_, pioche] of [["Creature — Cleric", 1], ["Creature — Bear", 0]] as const) {
      let [g, id] = avec("Taborax, Hope's Demise");
      let c: string;
      [g, c] = pose(g, creature("Victime", { typeLine: type_ }));
      const avant = main(g, "p1");
      g = meurt(g, c);
      expect(g.cards[id]!.counters["+1/+1"]).toBe(1);
      expect(main(g, "p1") - avant).toBe(pioche);
      expect(pv(g, "p1")).toBe(40 - pioche);
    }
  });
  it("Zurgo Stormrender : sans attaquer, le jeton parti fait perdre 1 point de vie", () => {
    let [g] = avec("Zurgo Stormrender");
    g = lance(g, "Create a 1/1 red Warrior creature token.");
    const jeton = g.players.p1!.zones.battlefield.at(-1)!;
    const avant = main(g, "p1");
    g = meurt(g, jeton);
    expect([pv(g, "p2"), main(g, "p1") - avant]).toEqual([39, 0]);
  });
  it("Rushing-Tide Zubera : 4 blessures ce tour font piocher trois cartes, un sacrifice non", () => {
    let [g, id] = avec("Rushing-Tide Zubera");
    let avant = main(g, "p1");
    g = lance(g, "Sort deals 4 damage to target creature.", surCarte(id));
    expect(zone(g, id)).toBe("graveyard");
    expect(main(g, "p1") - avant).toBe(2); // la carte Sort a quitté la main
    [g, id] = avec("Rushing-Tide Zubera");
    avant = main(g, "p1");
    g = meurt(g, id);
    expect(main(g, "p1")).toBe(avant);
  });
  it("Urza's Miter : rien si l'artefact a été sacrifié", () => {
    for (const [comment, pioche] of [["Destroy target artifact.", 1], ["Sacrifice an artifact.", 0]] as const) {
      let [g] = avec("Urza's Miter");
      let a: string;
      [g, a] = pose(g, fakeCard("Bibelot", { typeLine: "Artifact", oracleText: "" }));
      const avant = main(g, "p1");
      g = lance(g, comment, comment.startsWith("Destroy") ? surCarte(a) : [], { cartes: () => [a] });
      expect(zone(g, a)).toBe("graveyard");
      expect(main(g, "p1") - avant).toBe(pioche - 1);
    }
  });
});

describe("Ce que la carte devient en revenant", () => {
  it("Bronzehide Lion : revient en Aura attachée, sans sa capacité de mort", () => {
    let [g, id] = avec("Bronzehide Lion");
    let c: string;
    [g, c] = pose(g, creature("Hôte"));
    g = meurt(g, id, { choix: prend("Hôte") });
    const aura = deNom(g, "p1", "Bronzehide Lion");
    expect(type(g, aura)).toBe("Enchantment — Aura");
    expect(g.cards[aura]!.attachedTo).toBe(c);
    g = meurt(g, aura);
    expect(present(g, "Bronzehide Lion")).toBe(false);
  });
  it("Bronzehide Lion : sans créature à enchanter, reste au cimetière (303.4g)", () => {
    let [g, id] = avec("Bronzehide Lion");
    g = meurt(g, id);
    expect(zone(g, id)).toBe("graveyard");
  });
  it("Vraska : la créature adverse revient engagée, en Trésor et plus en créature", () => {
    let [g] = avec("Vraska, the Silencer");
    let c: string;
    [g, c] = pose(g, creature("Proie"), "p2");
    g = meurt(mana(g), c);
    const t = deNom(g, "p1", "Proie");
    expect(type(g, t)).toBe("Artifact — Treasure");
    expect(g.cards[t]!.tapped).toBe(true);
  });
  it("Valkyrie's Call : revient en Ange volant avec un marqueur, et un Ange ne revient pas", () => {
    let [g] = avec("Valkyrie's Call");
    let c: string;
    [g, c] = pose(g, creature("Ours"));
    g = meurt(g, c);
    const o = deNom(g, "p1", "Ours");
    expect(type(g, o)).toBe("Creature — Bear Angel");
    expect([stats(g, o), aMot(g, o, "flying")]).toEqual(["3/3", true]);
    g = meurt(g, o);
    expect(present(g, "Ours")).toBe(false);
  });
  it("Vengeful Strangler : revient transformé, attaché à la cible", () => {
    let [g, id] = avec("Vengeful Strangler");
    let c: string;
    [g, c] = pose(g, creature("Proie"), "p2");
    g = meurt(g, id, { cible: () => surCarte(c) });
    const aura = g.players.p1!.zones.battlefield.find((x) => g.cards[x]!.attachedTo === c)!;
    expect(type(g, aura)).toBe("Enchantment — Aura");
  });
  it("Infectious Rage : revient sur une créature au hasard", () => {
    let [g, c] = pose(partie(), creature("Porteur"));
    let autre: string, id: string;
    [g, autre] = pose(g, creature("Suivant"), "p2");
    [g, id] = pose(g, vraie("Infectious Rage"));
    g = structuredClone(g);
    g.cards[id]!.attachedTo = c;
    g = meurt(g, c);
    expect(g.cards[deNom(g, "p1", "Infectious Rage")]!.attachedTo).toBe(autre);
    expect(stats(g, autre)).toBe("4/1");
  });
});

describe("Événements lus en entier", () => {
  it("Syr Konrad : une mort, une carte de créature défaussée, une carte de créature qui quitte ton cimetière", () => {
    let [g] = avec("Syr Konrad, the Grim");
    let a: string, b: string;
    [g, a] = pose(g, creature("Ours"));
    [g, b] = pose(g, creature("Loup"), "p1", "hand");
    g = meurt(g, a);
    expect(pv(g, "p2")).toBe(39);
    g = meurt(g, b);
    expect(pv(g, "p2")).toBe(38);
    g = resous(act(g, "p1", { type: "moveCard", cardId: a, to: "exile" }));
    expect(pv(g, "p2")).toBe(37);
  });
  it("Colfenor : seulement une carte d'endurance strictement inférieure à celle du mort", () => {
    let [g] = avec("Colfenor, the Last Yew");
    let c: string, petit: string, egal: string;
    [g, petit] = pose(g, creature("Petit", { toughness: "1" }), "p1", "graveyard");
    [g, egal] = pose(g, creature("Égal"), "p1", "graveyard");
    [g, c] = pose(g, creature("Ours"));
    g = keepTriggerOrder(act(g, "p1", { type: "moveCard", cardId: c, to: "graveyard" }));
    const trig = g.stack.find((x) => g.cards[x]!.ability?.needsTargets)!;
    expect(applyAction(g, { actorId: "p1", action: { type: "chooseTargets", cardId: trig, targets: surCarte(egal) } }).ok).toBe(false);
    g = resous(g, { cible: () => surCarte(petit) });
    expect(zone(g, petit)).toBe("hand");
  });
  it("Verity Circle : une créature engagée par un effet fait piocher, un attaquant non", () => {
    let [g] = avec("Verity Circle");
    let c: string;
    [g, c] = pose(g, creature("Proie"), "p2");
    const avant = main(g, "p1");
    g = lance(g, "Tap target creature.", surCarte(c));
    expect(main(g, "p1")).toBe(avant);
    g = tourSuivant(g);
    const enMain = main(g, "p1");
    g = act(g, "p2", { type: "nextStep", to: "declareAttackers" });
    g = resous(act(g, "p2", { type: "declareAttackers", attackers: [{ cardId: c, defender: "p1" }] }));
    expect(g.cards[c]!.tapped).toBe(true);
    expect(main(g, "p1")).toBe(enMain);
  });
  it("Opal Avenger, Veiled Crocodile, Hidden Predators : déclencheurs d'état (603.8), une seule fois", () => {
    let [g, id] = avec("Opal Avenger");
    expect(type(g, id)).toBe("Enchantment");
    g = lance(g, "You lose 30 life.");
    expect([type(g, id), stats(g, id)]).toEqual(["Creature — Soldier", "3/5"]);
    [g, id] = avec("Hidden Predators");
    [g] = pose(g, creature("Colosse", { power: "4", toughness: "4" }), "p2");
    g = lance(g, "You gain 1 life.");
    expect([type(g, id), stats(g, id)]).toEqual(["Creature — Beast", "4/4"]);
    [g, id] = avec("Veiled Crocodile");
    g = lance(g, "Target player discards their hand.", surJoueur("p2"));
    expect([type(g, id), stats(g, id)]).toEqual(["Creature — Crocodile", "4/4"]);
  });
  it("Phyrexian Devourer : sacrifié dès que sa force atteint 7", () => {
    let [g, id] = avec("Phyrexian Devourer");
    g = dessus(g, "p1", [creature("Gros", { manaValue: 5 }), creature("Petit", { manaValue: 1 })]);
    g = active(g, id);
    expect(stats(g, id)).toBe("6/6");
    g = active(g, id);
    expect(zone(g, id)).toBe("graveyard");
  });
  it("Tergrid : reprend le permanent sacrifié par l'adversaire", () => {
    let [g] = avec("Tergrid, God of Fright");
    let c: string;
    [g, c] = pose(g, creature("Offrande"), "p2");
    g = lance(g, "Target player sacrifices a creature.", surJoueur("p2"), { cartes: () => [c] });
    expect(present(g, "Offrande")).toBe(true);
  });
});

describe("Cartes exilées, bibliothèque et cimetière", () => {
  it("Realm Razer : tous les terrains partent, puis reviennent engagés", () => {
    let g = partie(), id: string;
    [g] = pose(g, terrain("Île", "Basic Land — Island"));
    [g] = pose(g, terrain("Mont", "Basic Land — Mountain"), "p2");
    [g, id] = pose(g, vraie("Realm Razer"), "p1", "hand");
    g = resous(act(g, "p1", { type: "moveCard", cardId: id, to: "battlefield", force: true }));
    expect([present(g, "Île"), present(g, "Mont", "p2")]).toEqual([false, false]);
    g = meurt(g, id);
    expect(g.cards[deNom(g, "p1", "Île")]!.tapped).toBe(true);
    expect(g.cards[deNom(g, "p2", "Mont")]!.tapped).toBe(true);
  });
  it("Elvish Soultiller : le type choisi seulement retourne dans la bibliothèque", () => {
    let [g, id] = avec("Elvish Soultiller");
    [g] = pose(g, creature("Ours"), "p1", "graveyard");
    [g] = pose(g, creature("Loup", { typeLine: "Creature — Wolf" }), "p1", "graveyard");
    g = meurt(g, id, { choix: (_q, o) => (o.find((x) => /wolf/i.test(x.id) || /loup|wolf/i.test(x.label)) ?? o[0])?.id });
    const noms = (z: "graveyard" | "library") => g.players.p1!.zones[z].map((x) => nomDe(g, x)).filter((n) => n === "Ours" || n === "Loup");
    expect([noms("library").length, noms("graveyard").length]).toEqual([1, 1]);
  });
  it("Ao : la valeur de mana totale choisie ne dépasse pas 4", () => {
    let [g, id] = avec("Ao, the Dawn Sky");
    g = dessus(g, "p1", [creature("Trois", { manaValue: 3 }), creature("Un", { manaValue: 1 }), creature("Cinq", { manaValue: 5 })]);
    const [trois, un, cinq] = g.players.p1!.zones.library;
    g = keepTriggerOrder(act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard" }));
    const m = g.stack.find((x) => g.cards[x]!.ability)!;
    g = act(g, "p1", { type: "chooseModes", cardId: m, modes: [0] });
    g = resous(g, { cartes: () => [trois!, un!] });
    expect([zone(g, trois!), zone(g, un!), zone(g, cinq!)]).toEqual(["battlefield", "battlefield", "library"]);
  });
  it("Flitting Guerrilla : s'exile du cimetière, puis remet une créature sur la bibliothèque", () => {
    let [g, id] = avec("Flitting Guerrilla");
    let c: string;
    [g, c] = pose(g, creature("Ours"), "p1", "graveyard");
    g = meurt(g, id, { cible: () => surCarte(c), choix: prend("Oui", "yes", "oui") });
    expect(zone(g, id)).toBe("exile");
    expect(nomDe(g, g.players.p1!.zones.library[0]!)).toBe("Ours");
  });
  it("Donatello : les marqueurs de l'artefact mort passent sur un autre artefact", () => {
    let [g] = avec("Donatello, Mutant Mechanic");
    let a: string, b: string;
    [g, a] = pose(g, fakeCard("Bibelot", { typeLine: "Artifact", oracleText: "" }));
    [g, b] = pose(g, fakeCard("Autre", { typeLine: "Artifact", oracleText: "" }));
    g = structuredClone(g);
    g.cards[a]!.counters = { "+1/+1": 2, charge: 1 };
    g = meurt(g, a, { cible: () => surCarte(b) });
    expect(g.cards[b]!.counters).toMatchObject({ "+1/+1": 2, charge: 1 });
  });
  it("Kadena's Silencer : contrecarre les capacités adverses seulement", () => {
    let g = partie(), id: string, mien: string, sien: string;
    const texte = "When this creature dies, you gain 5 life.";
    [g, mien] = pose(g, creature("Mien", { oracleText: texte }));
    [g, sien] = pose(g, creature("Sien", { oracleText: texte }), "p2");
    [g, id] = pose(g, vraie("Kadena's Silencer"));
    g = structuredClone(g);
    g.cards[id]!.faceDown = true;
    g = act(g, "p1", { type: "moveCard", cardId: mien, to: "graveyard" });
    g = keepTriggerOrder(act(g, "p1", { type: "moveCard", cardId: sien, to: "graveyard" }));
    g = resous(act(mana(g), "p1", { type: "turnFaceUp", cardId: id } as GameAction));
    expect([pv(g, "p1"), pv(g, "p2")]).toEqual([45, 40]);
  });
  it("Death to Our Enemies : 7 blessures réparties au quatrième marqueur", () => {
    let [g, id] = avec("Death to Our Enemies");
    g = structuredClone(g);
    g.cards[id]!.counters = { plan: 3 };
    g = lance(g, "You gain 1 life.", [], { cible: () => surJoueur("p2") });
    expect(zone(g, id)).toBe("graveyard");
    expect(pv(g, "p2")).toBe(33);
  });
  it("Death to Our Enemies : trois cibles différentes sont refusées (601.2c)", () => {
    let [g, id] = avec("Death to Our Enemies");
    let c: string;
    [g, c] = pose(g, creature("Ours"), "p2");
    g = structuredClone(g);
    g.cards[id]!.counters = { plan: 3 };
    const trois = [...surJoueur("p1"), ...surJoueur("p2"), ...surCarte(c)];
    expect(() => lance(g, "You gain 1 life.", [], { cible: () => trois })).toThrow(/Au plus 2 cibles différentes/);
  });
  it("Kira : seul le premier sort qui vise la créature dans le tour est contrecarré", () => {
    let [g] = avec("Kira, Great Glass-Spinner");
    let c: string;
    [g, c] = pose(g, creature("Ours"));
    g = lance(g, "Tap target creature.", surCarte(c));
    expect(g.cards[c]!.tapped).toBe(false);
    g = lance(g, "Tap target creature.", surCarte(c));
    expect(g.cards[c]!.tapped).toBe(true);
  });
});
