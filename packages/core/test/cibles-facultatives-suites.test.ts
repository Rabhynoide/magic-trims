// Cibles facultatives (« up to N target … »), lot 1 : comportement en jeu des cas délicats (textes Oracle exacts : test/lots/cibles-facultatives-1.json).
import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { applyAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import type { Target } from "../src/effects.js";
import type { CardData, CardInstance, GameState } from "../src/types.js";
import { parseSpellEffects } from "../src/effects.js";
import { fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import lot from "./lots/cibles-facultatives-1.json" with { type: "json" };

const vraie = (nom: string): CardData => {
  const c = (lot as unknown as { cartes: { carte: CardData }[] }).cartes.find((x) => x.carte.name === nom);
  if (!c) throw new Error(`Carte absente : ${nom}`);
  return c.carte;
};
const act = (g: GameState, joueur: string, action: GameAction): GameState => {
  const r = applyAction(g, { actorId: joueur, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const creature = (nom: string, plus: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Creature — Bear", power: "2", toughness: "2", oracleText: "", ...plus });
const terrain = (nom: string, typeLine = "Land") => fakeCard(nom, { typeLine, oracleText: "", manaCost: "", manaValue: 0 });

/** Une carte (la première de la main) prend les données voulues, puis va dans la zone voulue, sans mal d'invocation. */
function pose(g: GameState, carte: CardData, joueur = "p1", ou: "battlefield" | "graveyard" | "hand" = "battlefield"): [GameState, string] {
  g = structuredClone(g);
  const pris = new Set(Object.keys(g.cards).filter((id) => g.cardData[g.cards[id]!.cardId]?.id.startsWith("posee-")));
  const id = g.players[joueur]!.zones.hand.find((x) => !pris.has(x))!;
  const cle = `posee-${id}`;
  g.cardData[cle] = { ...carte, id: cle };
  g.cards[id]!.cardId = cle;
  if (ou !== "hand") g = act(g, joueur, { type: "moveCard", cardId: id, to: ou, force: true });
  g.stack = [];
  delete g.triggerOrder;
  delete g.cards[id]!.summoningSick;
  return [g, id];
}

type Reponses = { accepte?: boolean; sacrifie?: string; cible?: (c: CardInstance, g: GameState) => Target[]; choix?: (question: string, options: { id: string; label: string }[]) => string | undefined; cartes?: (options: string[], g: GameState) => string[] };
/** Résout la pile, en répondant à chaque question. */
function resous(g: GameState, r: Reponses = {}): GameState {
  for (let i = 0; i < 300; i++) {
    g = keepTriggerOrder(g);
    if (g.replacementChoice) {
      const q = g.replacementChoice;
      g = act(g, q.playerId, { type: "chooseReplacement", optionId: r.choix?.(q.what, q.options) ?? q.recommended });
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
      g = act(g, attente.controllerId, { type: "decideOptional", cardId: attente.instanceId, accept: r.accepte ?? true, ...(r.sacrifie ? { choice: r.sacrifie } : {}) });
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
const attaque = (g: GameState, ids: string[], defender = "p2"): GameState => {
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  return act(g, "p1", { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender })) });
};
const stats = (g: GameState, id: string) => { const s = creatureStats(g, g.cards[id]!); return `${s.power}/${s.toughness}`; };
const main = (g: GameState) => act(g, "p1", { type: "nextStep", to: "main1" });
const visee = (id: string): Target[] => [{ kind: "card", id }];

const gratuite = (nom: string): CardData => ({ ...vraie(nom), manaCost: "{0}" });
/** Lance la carte (coût ramené à {0}) depuis la main de p1, sans résoudre ses déclencheurs ciblés autrement que par `r`. */
const lance = (g: GameState, nom: string, r: Reponses = {}, targets: Target[] = []): GameState => {
  let id: string;
  [g, id] = pose(g, gratuite(nom), "p1", "hand");
  return resous(act(g, "p1", { type: "castSpell", cardId: id, targets } as GameAction), r);
};
const partie = (): GameState => main(newTestGame(2, 7));
const mainDe = (g: GameState, j = "p1") => g.players[j]!.zones.hand.length;
const jetonsDe = (g: GameState, j: string, nom: RegExp) => g.players[j]!.zones.battlefield.filter((id) => nom.test(g.cardData[g.cards[id]!.cardId]!.name)).length;
const vers = (id: string) => () => visee(id);
const source = (g: GameState, nom: string) => Object.values(g.cards).find((c) => c.zone === "battlefield" && g.cardData[c.cardId]?.name === nom)!;

describe("Conditions sur la cible facultative", () => {
  it("Sunpearl Kirin : une carte piochée seulement si le permanent renvoyé était un jeton", () => {
    for (const jeton of [true, false, undefined]) {
      let g = partie();
      let c: string;
      [g, c] = pose(g, creature("Renvoyée"));
      g.cards[c]!.isToken = !!jeton;
      const m = mainDe(g);
      g = lance(g, "Sunpearl Kirin", { cible: () => (jeton === undefined ? [] : visee(c)) });
      expect(g.cards[c]?.zone === "battlefield").toBe(jeton === undefined);
      // La carte lancée vient de la main ; une vraie carte y revient, un jeton cesse d'exister mais fait piocher.
      expect(mainDe(g) - m).toBe(jeton === undefined ? -1 : 0);
    }
  });
  it("Mirkwood Nurturer : « If you do » demande un renvoi", () => {
    for (const vise of [true, false]) {
      let g = partie();
      let c: string;
      [g, c] = pose(g, creature("Renvoyée"));
      g = lance(g, "Mirkwood Nurturer", { cible: () => (vise ? visee(c) : []) });
      expect(source(g, "Mirkwood Nurturer").counters["+1/+1"] ?? 0).toBe(vise ? 1 : 0);
    }
  });
  it("Zephyr Sentinel : seulement un Soldat", () => {
    for (const type of ["Soldier", "Wizard"]) {
      let g = partie();
      let c: string;
      [g, c] = pose(g, creature("Renvoyée", { typeLine: `Creature — Human ${type}` }));
      g = lance(g, "Zephyr Sentinel", { cible: vers(c) });
      expect(source(g, "Zephyr Sentinel").counters["+1/+1"] ?? 0).toBe(type === "Soldier" ? 1 : 0);
    }
  });
  it("Hotshot Investigators : enquête seulement si tu contrôlais la créature", () => {
    for (const j of ["p1", "p2"]) {
      let g = partie();
      let c: string;
      [g, c] = pose(g, creature("Renvoyée"), j);
      g = lance(g, "Hotshot Investigators", { cible: vers(c) });
      expect(g.cards[c]!.zone).toBe("hand");
      expect(jetonsDe(g, "p1", /Clue|Indice/)).toBe(j === "p1" ? 1 : 0);
    }
  });
  it("Faller's Faithful : deux cartes au contrôleur, sauf si la créature avait déjà reçu des blessures ce tour", () => {
    for (const blessee of [false, true]) {
      let g = partie();
      let c: string;
      [g, c] = pose(g, creature("Détruite", { toughness: "5" }), "p2");
      if (blessee) [g.cards[c]!.damage, g.cards[c]!.lastDamagedTurn] = [1, g.turn.number];
      const m = mainDe(g, "p2");
      g = lance(g, "Faller's Faithful", { cible: vers(c) });
      expect(g.cards[c]!.zone).toBe("graveyard");
      expect(mainDe(g, "p2") - m).toBe(blessee ? 0 : 2);
    }
  });
  it("Agrus Kos : suspecte la créature, puis exile celle qui l'est déjà (jamais Agrus Kos)", () => {
    for (const deja of [false, true]) {
      let g = partie();
      let c: string;
      [g, c] = pose(g, creature("Visée"), "p2");
      if (deja) g.cards[c]!.suspected = true;
      g = lance(g, "Agrus Kos, Spirit of Justice", { cible: vers(c) });
      expect(g.cards[c]!.zone).toBe(deja ? "exile" : "battlefield");
      expect(!!g.cards[c]!.suspected).toBe(!deja);
      expect(source(g, "Agrus Kos, Spirit of Justice")).toBeDefined();
    }
  });
  it("Dreamdew Entrancer : engage, trois marqueurs, et deux cartes pour ta propre créature", () => {
    for (const j of ["p1", "p2"]) {
      let g = partie();
      let c: string;
      [g, c] = pose(g, creature("Visée"), j);
      const m = mainDe(g);
      g = lance(g, "Dreamdew Entrancer", { cible: vers(c) });
      expect([g.cards[c]!.tapped, g.cards[c]!.counters.stun]).toEqual([true, 3]);
      expect(mainDe(g) - m).toBe(j === "p1" ? 1 : -1);
    }
  });
  it("Corpse Appraiser : sans carte exilée, rien n'est regardé", () => {
    for (const vise of [true, false]) {
      let g = partie();
      let c: string;
      [g, c] = pose(g, creature("Morte"), "p2", "graveyard");
      const [m, b] = [mainDe(g), g.players.p1!.zones.library.length];
      g = lance(g, "Corpse Appraiser", { cible: () => (vise ? visee(c) : []), cartes: (o) => o.slice(0, 1) });
      expect(g.cards[c]!.zone).toBe(vise ? "exile" : "graveyard");
      expect(b - g.players.p1!.zones.library.length).toBe(vise ? 3 : 0);
      expect(mainDe(g) - m).toBe(vise ? 0 : -1);
    }
  });
  it("Aurelia : le bonus toujours, piétinement si elle est rouge", () => {
    for (const couleur of ["R", "W"]) {
      let g = newTestGame(2, 7);
      let c: string;
      [g] = pose(g, vraie("Aurelia, Exemplar of Justice"));
      [g, c] = pose(g, creature("Visée", { colors: [couleur], manaCost: `{${couleur}}` }));
      g = resous(act(main(g), "p1", { type: "nextStep", to: "beginCombat" } as GameAction), { cible: vers(c) });
      expect(stats(g, c)).toBe("4/2");
      expect(hasKeyword(g, g.cards[c]!, "Trample")).toBe(couleur === "R");
      expect(hasKeyword(g, g.cards[c]!, "Vigilance")).toBe(couleur === "W");
    }
  });
  it("Hazardroot Herbalist : « if that creature is a token » regarde le jeton, pas un type", () => {
    const lu = parseSpellEffects("Target creature you control gets +1/+0 until end of turn. If that creature is a token, it also gains deathtouch until end of turn.", "X");
    expect(lu.effects.at(-1)!.ifTargetIs).toEqual({ target: 0, filtre: { types: [], notTypes: [], token: true } });
  });
});

describe("Plusieurs cibles à la fois", () => {
  it("Gandalf : les terrains reviennent engagés, en même temps", () => {
    let g = partie();
    const t: string[] = [];
    for (let i = 0; i < 2; i++) {
      let x: string;
      [g, x] = pose(g, terrain(`Terrain ${i}`));
      t.push(x);
    }
    const avant = t.map((id) => g.cards[id]!.moves ?? 0);
    g = lance(g, "Gandalf, Shadow's Foe", { cible: () => t.flatMap(visee) });
    for (const [i, id] of t.entries()) {
      expect([g.cards[id]!.zone, g.cards[id]!.tapped]).toEqual(["battlefield", true]);
      expect(g.cards[id]!.moves ?? 0).toBeGreaterThan(avant[i]!);
    }
  });
  it("Push // Pull : les créatures revenues ont la célérité, puis sont sacrifiées à la fin du tour", () => {
    const lu = parseSpellEffects(vraie("Push // Pull").faces![1]!.oracleText, "Pull");
    expect(lu.unknown).toEqual([]);
    let g = partie();
    const t: string[] = [];
    for (let i = 0; i < 2; i++) {
      let x: string;
      [g, x] = pose(g, creature(`Morte ${i}`), "p2", "graveyard");
      t.push(x);
    }
    let s: string;
    [g, s] = pose(g, fakeCard("Pull", { typeLine: "Sorcery", manaCost: "{0}", oracleText: vraie("Push // Pull").faces![1]!.oracleText }), "p1", "hand");
    g = resous(act(g, "p1", { type: "castSpell", cardId: s, targets: t.flatMap(visee) } as GameAction));
    for (const id of t) {
      expect([g.cards[id]!.zone, g.cards[id]!.controllerId]).toEqual(["battlefield", "p1"]);
      expect(hasKeyword(g, g.cards[id]!, "Haste")).toBe(true);
    }
    g = resous(act(g, "p1", { type: "nextStep", to: "end" } as GameAction));
    for (const id of t) expect(g.cards[id]!.zone).toBe("graveyard");
  });
  it("Soul of Emancipation : un Ange pour chaque cible, même indestructible", () => {
    let g = partie();
    let a: string, b: string;
    [g, a] = pose(g, creature("Fragile"), "p2");
    [g, b] = pose(g, creature("Solide", { oracleText: "Indestructible", keywords: ["Indestructible"] }), "p2");
    g = lance(g, "Soul of Emancipation", { cible: () => [...visee(a), ...visee(b)] });
    expect([g.cards[a]!.zone, g.cards[b]!.zone]).toEqual(["graveyard", "battlefield"]);
    expect(jetonsDe(g, "p2", /Angel|Ange/)).toBe(2);
  });
  it("Arm the Cathars : trois bonus différents et la vigilance pour toutes ; « other » interdit la même créature", () => {
    let g = partie();
    const t: string[] = [];
    for (let i = 0; i < 3; i++) {
      let x: string;
      [g, x] = pose(g, creature(`Ours ${i}`));
      t.push(x);
    }
    let s: string;
    [g, s] = pose(g, gratuite("Arm the Cathars"), "p1", "hand");
    expect(applyAction(g, { actorId: "p1", action: { type: "castSpell", cardId: s, targets: [t[0]!, t[0]!].flatMap(visee) } as GameAction }).ok).toBe(false);
    g = resous(act(g, "p1", { type: "castSpell", cardId: s, targets: t.flatMap(visee) } as GameAction));
    expect(t.map((id) => stats(g, id))).toEqual(["5/5", "4/4", "3/3"]);
    for (const id of t) expect(hasKeyword(g, g.cards[id]!, "Vigilance")).toBe(true);
  });
  it("Swashbuckler Extraordinaire : autant de cibles que de Trésors sacrifiés", () => {
    let g = newTestGame(2, 7);
    let s: string, o: string;
    [g, s] = pose(g, vraie("Swashbuckler Extraordinaire"));
    [g, o] = pose(g, creature("Ours"));
    for (let i = 0; i < 2; i++) [g] = pose(g, fakeCard("Treasure", { typeLine: "Artifact — Treasure", oracleText: "" }));
    let max = -1;
    g = resous(attaque(g, [s]), { cartes: (x) => x, choix: (_q, x) => x.at(-1)!.id, accepte: true, cible: (c) => { max = c.ability?.eventAmount ?? -1; return [...visee(s), ...visee(o)].slice(0, max); } });
    expect(max).toBeGreaterThan(0);
    expect(hasKeyword(g, g.cards[s]!, "Double strike")).toBe(true);
  });
  it("Wicked Slumber : deux marqueurs stun, au choix sur l'une ou l'autre", () => {
    let g = partie();
    let a: string, b: string;
    [g, a] = pose(g, creature("A"), "p2");
    [g, b] = pose(g, creature("B"), "p2");
    const poses = [a, b];
    g = lance(g, "Wicked Slumber", { choix: (_q, o) => { const id = poses.find((x) => o.some((y) => y.id === x)); if (id) poses.splice(poses.indexOf(id), 1); return id; } }, [a, b].flatMap(visee));
    expect([g.cards[a]!.counters.stun, g.cards[b]!.counters.stun]).toEqual([1, 1]);
  });
  it("Smile at Death : les deux créatures reviennent avec un marqueur", () => {
    let g = newTestGame(2, 7);
    const t: string[] = [];
    [g] = pose(g, vraie("Smile at Death"));
    for (let i = 0; i < 2; i++) {
      let x: string;
      [g, x] = pose(g, creature(`Morte ${i}`), "p1", "graveyard");
      t.push(x);
    }
    // Le tour de p2 : sa main tient, il ne défausse pas.
    g.players.p2!.zones.hand = [];
    g.players.p1!.zones.hand = [];
    const tour = g.turn.number;
    for (let i = 0; i < 60 && !(g.turn.number > tour && g.turn.activePlayerId === "p1" && g.turn.step === "draw"); i++) g = resous(act(g, g.priority?.playerId ?? g.turn.activePlayerId, { type: "nextStep" } as GameAction), { cible: () => t.flatMap(visee) });
    for (const id of t) expect([g.cards[id]!.zone, g.cards[id]!.counters["+1/+1"]]).toEqual(["battlefield", 1]);
  });
});

describe("Effets nouveaux", () => {
  it("Abigale : la créature perd ses capacités, puis garde celles des marqueurs", () => {
    let g = partie();
    let c: string;
    [g, c] = pose(g, creature("Visée", { oracleText: "Trample", keywords: ["Trample"] }), "p2");
    g = lance(g, "Abigale, Eloquent First-Year", { cible: vers(c) });
    expect(hasKeyword(g, g.cards[c]!, "Trample")).toBe(false);
    for (const k of ["Flying", "First strike", "Lifelink"] as const) expect(hasKeyword(g, g.cards[c]!, k)).toBe(true);
  });
  it("Subtlety : le propriétaire du sort choisit le dessus ou le dessous", () => {
    for (const dessus of [true, false]) {
      let g = partie();
      let s: string, sub: string;
      [g, s] = pose(g, creature("Sort", { manaCost: "{0}" }), "p1", "hand");
      [g, sub] = pose(g, gratuite("Subtlety"), "p1", "hand");
      g = act(g, "p1", { type: "castSpell", cardId: s, targets: [] } as GameAction);
      g = act(g, "p1", { type: "castSpell", cardId: sub, targets: [] } as GameAction);
      g = resous(g, { cible: vers(s), choix: (_q, o) => o.find((x) => x.id === (dessus ? "top" : "bottom"))?.id });
      const b = g.players.p1!.zones.library;
      // Une carte qui arrive dans une zone cachée change d'identifiant : on la reconnaît à son nom.
      expect(g.cardData[g.cards[(dessus ? b[0] : b.at(-1))!]!.cardId]!.name).toBe("Sort");
    }
  });
  it("Monstrous Step : la seconde créature doit bloquer la première", () => {
    let g = partie();
    let a: string, b: string;
    [g, a] = pose(g, creature("Grande"));
    [g, b] = pose(g, creature("Bloqueuse"), "p2");
    g = lance(g, "Monstrous Step", {}, [...visee(a), ...visee(b)]);
    expect(stats(g, a)).toBe("9/9");
    expect(g.cards[b]!.blockRequirements).toEqual([{ attackerId: a, turn: g.turn.number }]);
  });
  it("Waxing Moon : le Loup-garou visé se transforme ; sans cible, les créatures piétinent quand même", () => {
    const loup: CardData = fakeCard("Villageois // Loup", { typeLine: "Creature — Human Werewolf // Creature — Werewolf", power: "1", toughness: "1", layout: "transform", faces: [
      { name: "Villageois", typeLine: "Creature — Human Werewolf", oracleText: "", manaCost: "{1}", power: "1", toughness: "1" },
      { name: "Loup", typeLine: "Creature — Werewolf", oracleText: "", manaCost: "", power: "3", toughness: "3" },
    ] } as unknown as Partial<CardData>);
    for (const vise of [true, false]) {
      let g = partie();
      let c: string;
      [g, c] = pose(g, loup);
      g = lance(g, "Waxing Moon", {}, vise ? visee(c) : []);
      expect(g.cards[c]!.faceIndex).toBe(vise ? 1 : 0);
      expect(hasKeyword(g, g.cards[c]!, "Trample")).toBe(true);
    }
  });
  it("Absolving Lammasu : plus aucune créature suspectée ; à sa mort, une suspectée", () => {
    let g = partie();
    let a: string, b: string;
    [g, a] = pose(g, creature("A"));
    [g, b] = pose(g, creature("B"), "p2");
    g.cards[a]!.suspected = g.cards[b]!.suspected = true;
    g = lance(g, "Absolving Lammasu");
    expect([g.cards[a]!.suspected, g.cards[b]!.suspected]).toEqual([undefined, undefined]);
    const l = source(g, "Absolving Lammasu").instanceId;
    const v = g.players.p1!.life;
    g = resous(act(g, "p1", { type: "moveCard", cardId: l, to: "graveyard", force: true }), { cible: vers(b) });
    expect(g.players.p1!.life - v).toBe(3);
    expect(g.cards[b]!.suspected).toBe(true);
  });
});

describe("Lectures refusées", () => {
  it("une restriction ou un joueur mal désigné n'est pas perdu en route", () => {
    for (const t of ["Tap X target creatures. ~ deals 2 damage to each of those creatures with flying.", "Target player skips their next untap step. Tap up to five target permanents that player controls."]) expect(parseSpellEffects(t, "X").unknown.length).toBeGreaterThan(0);
  });
});
