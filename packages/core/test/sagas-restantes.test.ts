import { describe, expect, it } from "vitest";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { parseSpellEffects } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, CardInstance, GameState, ReplacementOption } from "../src/types.js";
import { applyAction, type GameAction } from "./preparation.js";
import { fakeCard, newTestGame } from "./helpers.js";
import lot from "./lots/sagas-1.json" with { type: "json" };

// Sagas : ce que fait chaque chapitre délicat (choix, capacités retardées, cartes liées à la Saga), sur les textes Oracle exacts du lot.

const essai = (g: GameState, actorId: string, action: GameAction) => applyAction(g, { actorId, action });
function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = essai(g, actorId, action);
  if (!r.ok) throw new Error(`${action.type} : ${r.error}`);
  return r.state;
}
function vraie(name: string): CardData {
  const c = lot.cartes.map((x) => (x as unknown as { carte: CardData }).carte).find((x) => x.name.split(" // ")[0] === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return c;
}
const bete = (name: string, sub = "Bear", force = 2, mv = 2, extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: `Creature — ${sub}`, manaCost: `{${mv}}`, manaValue: mv, power: String(force), toughness: String(force), ...extra });
const artefact = (name: string, mv = 1, extra: Partial<CardData> = {}) => fakeCard(name, { manaCost: `{${mv}}`, manaValue: mv, ...extra });
const ephemere = (name: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Instant", manaCost: "{1}", manaValue: 1, oracleText: "You gain 1 life.", ...extra });
const carte = (id: string) => ({ kind: "card" as const, id });
const joueur = (id: string) => ({ kind: "player" as const, id });
type Cible = { kind: "card" | "player"; id: string };

/** Remplace la carte `n` d'une zone par `card`. */
function dans(g: GameState, p: string, card: CardData, zone: "hand" | "library" = "hand", n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[p]!.zones[zone].at(n)!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}
function pose(g: GameState, p: string, card: CardData, to: "battlefield" | "graveyard" = "battlefield"): [GameState, string] {
  let id: string;
  [g, id] = dans(g, p, card, "library", -1);
  g = act(g, p, { type: "moveCard", cardId: id, to, force: true });
  if (to === "battlefield") {
    delete g.cards[id]!.summoningSick;
    g.cards[id]!.enteredTurn = -1;
  }
  return [g, id];
}
function mana(g: GameState, p: string, pool: string): GameState {
  for (const m of pool) g = act(g, p, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
const debut = (n = 2) => act(newTestGame(n), "p1", { type: "nextStep", to: "main1" });
const zone = (g: GameState, id: string) => g.cards[id]?.zone;
const pv = (g: GameState, p: string) => g.players[p]!.life;
const main = (g: GameState, p: string) => g.players[p]!.zones.hand.length;
const nomDe = (g: GameState, id: string) => g.cardData[g.cards[id]!.cardId]!.faces?.[g.cards[id]!.faceIndex]?.name ?? g.cardData[g.cards[id]!.cardId]!.name;
const surTable = (g: GameState, p: string, name: string) => g.players[p]!.zones.battlefield.filter((id) => nomDe(g, id) === name);

type Vue = { qui: string; quoi: string; options: string[] };
interface Reponses {
  choix?: (quoi: string, options: ReplacementOption[], qui: string) => string | undefined;
  cibles?: Cible[] | ((c: CardInstance) => Cible[]);
  cartes?: (options: string[], quoi: string, qui: string) => string[] | undefined;
  accepte?: boolean;
  vues?: Vue[];
}
/** Résout la pile en répondant aux questions. */
function resoudre(g: GameState, r: Reponses = {}): GameState {
  for (let i = 0; i < 200; i++) {
    const q = g.replacementChoice;
    if (q) {
      r.vues?.push({ qui: q.playerId, quoi: q.what, options: q.options.map((o) => o.label) });
      g = act(g, q.playerId, { type: "chooseReplacement", optionId: r.choix?.(q.what, q.options, q.playerId) ?? q.recommended });
      continue;
    }
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      continue;
    }
    const pile = g.stack.map((id) => g.cards[id]!);
    const vise = pile.find((c) => c.ability?.needsTargets);
    if (vise) {
      g = act(g, vise.controllerId, { type: "chooseTargets", cardId: vise.instanceId, targets: typeof r.cibles === "function" ? r.cibles(vise) : (r.cibles ?? []) });
      continue;
    }
    const decide = pile.find((c) => c.ability?.awaitingDecision);
    if (decide) {
      g = act(g, decide.ability!.decider ?? decide.controllerId, { type: "decideOptional", cardId: decide.instanceId, accept: r.accepte ?? true });
      continue;
    }
    const regard = pile.find((c) => c.scry && !c.scry.done);
    if (regard) {
      g = act(g, regard.controllerId, { type: "scry", cardId: regard.instanceId, top: g.players[regard.controllerId]!.zones.library.slice(0, regard.scry!.count), bottom: [] });
      continue;
    }
    const choisit = pile.find((c) => c.cardChoice);
    if (choisit) {
      const c = choisit.cardChoice!;
      const qui = c.playerId ?? choisit.controllerId;
      r.vues?.push({ qui, quoi: c.label, options: c.options });
      g = act(g, qui, { type: "chooseCards", cardId: choisit.instanceId, cardIds: r.cartes?.(c.options, c.label, qui) ?? c.options.slice(0, c.max) });
      continue;
    }
    if (!g.priority || g.stack.length === 0 || g.pendingCast) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  throw new Error("La pile ne se vide pas");
}
/** La Saga reçoit le marqueur de son chapitre `n` (714.3b : au début de la phase principale) ; ce chapitre attend sur la pile. */
function chapitre(g: GameState, saga: string, n: number): GameState {
  g = structuredClone(g);
  g.cards[saga]!.counters.lore = n - 1;
  g.turn.step = "draw";
  return act(g, "p1", { type: "nextStep", to: "main1" });
}
const lancer = (g: GameState, p: string, id: string, extra: object = {}) => act(g, p, { type: "castSpell", cardId: id, ...extra } as GameAction);
const etape = (g: GameState, to: string) => act(g, g.turn.activePlayerId, { type: "nextStep", to } as GameAction);
/** `att` attaque `def` : va jusqu'à la fin du combat. */
function attaque(g: GameState, att: string[], def = "p2", r: Reponses = {}): GameState {
  g = etape(g, "declareAttackers");
  g = resoudre(act(g, g.turn.activePlayerId, { type: "declareAttackers", attackers: att.map((cardId) => ({ cardId, defender: def })) } as GameAction), r);
  for (let i = 0; i < 6 && !["endCombat", "main2"].includes(g.turn.step); i++) g = resoudre(act(g, g.turn.activePlayerId, { type: "nextStep" }), r);
  return g;
}
/** Passe au tour suivant, jusqu'à la phase principale. */
function tourSuivant(g: GameState, r: Reponses = {}): GameState {
  const tour = g.turn.number;
  for (let i = 0; i < 40 && !(g.turn.number > tour && g.turn.step === "main1"); i++) {
    const p = g.turn.activePlayerId;
    const trop = main(g, p) - 7;
    if (g.turn.step === "end" && trop > 0) for (const id of g.players[p]!.zones.hand.slice(0, trop)) g = act(g, p, { type: "moveCard", cardId: id, to: "library", force: true });
    g = resoudre(act(g, p, { type: "nextStep" }), r);
  }
  return g;
}
/** La Saga en jeu, son premier chapitre résolu. */
function saga(g: GameState, name: string, r: Reponses = {}): [GameState, string] {
  let id: string;
  [g, id] = pose(g, "p1", vraie(name));
  return [resoudre(g, r), id];
}

describe("choix de chaque joueur (101.4)", () => {
  it("Yangchen I : chacun choisit, à partir de son contrôleur, parmi les permanents de ses adversaires ; un joueur peut ne rien choisir", () => {
    let g = debut(3);
    let [loup, ogre, petit, mien] = ["", "", "", ""];
    [g, loup] = pose(g, "p2", bete("Loup", "Wolf", 4, 4));
    [g, ogre] = pose(g, "p3", bete("Ogre", "Ogre", 3, 3));
    [g, petit] = pose(g, "p3", bete("Rat", "Rat", 1, 1));
    [g, mien] = pose(g, "p1", bete("Géant", "Giant", 7, 7));
    const vues: Vue[] = [];
    [g] = saga(g, "The Legend of Yangchen", { vues, choix: (_, o, qui) => (qui === "p3" ? "fin" : qui === "p2" ? ogre : o[0]!.id) });
    expect(vues.map((v) => v.qui)).toEqual(["p1", "p2", "p3"]);
    expect(vues.flatMap((v) => v.options).some((o) => /Rat|Géant/.test(o))).toBe(false);
    expect([loup, ogre, petit, mien].map((id) => zone(g, id))).toEqual(["exile", "exile", "battlefield", "battlefield"]);
  });
  it("The Horus Heresy : les créatures reviennent quand la Saga part ; III détruit chaque créature choisie", () => {
    let g = debut(3);
    let [a, b, c] = ["", "", ""];
    [g, a] = pose(g, "p2", bete("Loup"));
    [g, b] = pose(g, "p3", bete("Ogre"));
    [g, c] = pose(g, "p1", bete("Ours"));
    let heresie: string;
    [g, heresie] = saga(g, "The Horus Heresy", { cibles: [carte(a), carte(b)] });
    expect([a, b].map((id) => g.cards[id]!.controllerId)).toEqual(["p1", "p1"]);
    const avant = main(g, "p1");
    g = resoudre(chapitre(g, heresie, 2));
    expect(main(g, "p1")).toBe(avant + 2);
    g = resoudre(chapitre(g, heresie, 3), { choix: () => c });
    expect(zone(g, c)).toBe("graveyard");
    expect([a, b].map((id) => g.cards[id]!.controllerId)).toEqual(["p2", "p3"]);
  });
  it("Fall of the First Civilization III : trois permanents non-terrain gardés par joueur, le reste détruit, les terrains épargnés", () => {
    let [g, chute] = saga(debut(), "Fall of the First Civilization", { cibles: [joueur("p2")] });
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      let id: string;
      [g, id] = pose(g, "p2", bete(`Bête ${i}`, "Bear", 1, i + 1));
      ids.push(id);
    }
    let foret: string;
    [g, foret] = pose(g, "p2", fakeCard("Forest", { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0 }));
    g = resoudre(chapitre(g, chute, 3), { choix: (_, o, qui) => (qui === "p2" ? o.at(-1)!.id : undefined) });
    expect(g.players.p2!.zones.battlefield.filter((id) => ids.includes(id))).toHaveLength(3);
    expect(zone(g, foret)).toBe("battlefield");
  });
  it("Summon: Valefor : chaque adversaire renvoie une créature de plus grande valeur de mana parmi les siennes", () => {
    let g = debut();
    let [a, b, c] = ["", "", ""];
    [g, a] = pose(g, "p2", bete("Loup", "Wolf", 1, 5));
    [g, b] = pose(g, "p2", bete("Ogre", "Ogre", 6, 5));
    [g, c] = pose(g, "p2", bete("Rat", "Rat", 1, 1));
    const vues: Vue[] = [];
    [g] = saga(g, "Summon: Valefor", { vues, choix: () => a });
    expect(vues.find((v) => v.qui === "p2")!.options).toHaveLength(2);
    expect([a, b, c].map((id) => zone(g, id))).toEqual(["hand", "battlefield", "battlefield"]);
  });
});

describe("cartes exilées avec la Saga (607.2a)", () => {
  it("The Creation of Avacyn : cherchée face cachée, retournée (perte de PV), puis mise sur le champ de bataille", () => {
    let [g, ange] = dans(debut(), "p1", bete("Ange", "Angel", 5, 5), "library", 4);
    let s: string;
    [g, s] = saga(g, "The Creation of Avacyn", { cartes: () => [ange] });
    // Face cachée : seul le joueur qui l'a cherchée peut la regarder (406.3).
    expect(g.cards[ange]).toMatchObject({ zone: "exile", revealedTo: ["p1"] });
    const vie = pv(g, "p1");
    g = resoudre(chapitre(g, s, 2));
    expect([...g.cards[ange]!.revealedTo].sort()).toEqual(["p1", "p2"]);
    expect(pv(g, "p1")).toBe(vie - 5);
    expect(zone(resoudre(chapitre(g, s, 3), { choix: () => "non" }), ange)).toBe("hand");
    expect(zone(resoudre(chapitre(g, s, 3), { choix: () => "oui" }), ange)).toBe("battlefield");
  });
  it("All Good Things... : 10 PV seulement si toutes les cartes exilées partagent un type", () => {
    for (const memes of [true, false]) {
      let g = debut();
      let [a, b] = ["", ""];
      [g, a] = dans(g, "p1", bete("Ours"), "hand", 0);
      [g, b] = dans(g, "p1", memes ? bete("Loup") : ephemere("Éclair"), "hand", 1);
      let s: string;
      [g, s] = saga(g, "All Good Things...", { cartes: () => [a] });
      g = resoudre(chapitre(g, s, 2), { cartes: () => [b] });
      const vie = pv(g, "p1");
      expect(pv(resoudre(chapitre(g, s, 4)), "p1")).toBe(vie + (memes ? 10 : 0));
    }
  });
  it("Roads Go Ever, Ever On : les Plaines exilées reviennent une à une dans la main", () => {
    let g = debut();
    const plaine = fakeCard("Plains", { typeLine: "Basic Land — Plains", manaCost: "", manaValue: 0 });
    let [a, b] = ["", ""];
    [g, a] = dans(g, "p1", plaine, "library", 3);
    [g, b] = dans(g, "p1", plaine, "library", 6);
    let s: string;
    [g, s] = saga(g, "Roads Go Ever, Ever On", { cartes: () => [a, b] });
    expect([a, b].map((id) => zone(g, id))).toEqual(["exile", "exile"]);
    g = resoudre(chapitre(g, s, 2), { choix: () => b });
    expect([a, b].map((id) => zone(g, id))).toEqual(["exile", "hand"]);
    expect(zone(resoudre(chapitre(g, s, 3)), a)).toBe("hand");
  });
  it("Vault 13 III : deux cartes reviennent, les autres vont sous la bibliothèque de leur propriétaire", () => {
    let g = debut(3);
    let [a, b, c] = ["", "", ""];
    [g, a] = pose(g, "p1", bete("Ours"));
    [g, b] = pose(g, "p2", bete("Loup"));
    [g, c] = pose(g, "p3", bete("Ogre"));
    let s: string;
    [g, s] = saga(g, "Vault 13: Dweller's Journey", { cibles: [carte(a), carte(b), carte(c)] });
    expect([a, b, c].map((id) => zone(g, id))).toEqual(["exile", "exile", "exile"]);
    g = resoudre(chapitre(g, s, 3), { choix: (_, o) => o.find((x) => x.id === b || x.id === c)?.id });
    expect(g.cards[b]).toMatchObject({ zone: "battlefield", controllerId: "p2" });
    expect(g.cards[c]).toMatchObject({ zone: "battlefield", controllerId: "p3" });
    expect(nomDe(g, g.players.p1!.zones.library.at(-1)!)).toBe("Ours");
  });
  it("The Aesir Escape Valhalla : PV et marqueurs selon la carte exilée, puis la Saga et la carte en main", () => {
    let g = debut();
    let [mort, ours] = ["", ""];
    [g, mort] = pose(g, "p1", bete("Mort", "Zombie", 2, 4), "graveyard");
    [g, ours] = pose(g, "p1", bete("Ours"));
    const vie = pv(g, "p1");
    let s: string;
    [g, s] = saga(g, "The Aesir Escape Valhalla");
    expect(pv(g, "p1")).toBe(vie + 4);
    g = resoudre(chapitre(g, s, 2), { cibles: [carte(ours)] });
    expect(g.cards[ours]!.counters["+1/+1"]).toBe(4);
    g = resoudre(chapitre(g, s, 3));
    expect([s, mort].map((id) => zone(g, id))).toEqual(["hand", "hand"]);
  });
});

describe("noms et types choisis", () => {
  it("Medomai's Prophecy : le premier sort du nom choisi ce tour fait piocher deux cartes, pas les autres sorts ni le second", () => {
    let g = debut();
    let [a, b, c] = ["", "", ""];
    [g, a] = dans(g, "p1", ephemere("Prophétie"), "hand", 0);
    [g, b] = dans(g, "p1", ephemere("Prophétie"), "hand", 1);
    [g, c] = dans(g, "p1", ephemere("Autre"), "hand", 2);
    let s: string;
    [g, s] = saga(g, "Medomai's Prophecy");
    g = resoudre(chapitre(g, s, 2), { cartes: (o) => o.filter((x) => /:Prophétie$/.test(x)).slice(0, 1) });
    expect(g.cards[s]!.nomChoisi).toBe("Prophétie");
    g = mana(resoudre(chapitre(g, s, 3)), "p1", "CCC");
    const n = main(g, "p1");
    g = resoudre(lancer(g, "p1", c));
    expect(main(g, "p1")).toBe(n - 1);
    g = resoudre(lancer(g, "p1", a));
    expect(main(g, "p1")).toBe(n);
    g = resoudre(lancer(g, "p1", b));
    expect(main(g, "p1")).toBe(n - 1);
  });
  it("Medomai's Prophecy : si un sort de ce nom a déjà été lancé ce tour, ce n'est plus la première fois", () => {
    let g = debut();
    let [a, b] = ["", ""];
    [g, a] = dans(g, "p1", ephemere("Prophétie"), "hand", 0);
    [g, b] = dans(g, "p1", ephemere("Prophétie"), "hand", 1);
    let s: string;
    [g, s] = saga(g, "Medomai's Prophecy");
    g = resoudre(chapitre(g, s, 2), { cartes: (o) => o.filter((x) => /:Prophétie$/.test(x)).slice(0, 1) });
    g = resoudre(lancer(mana(g, "p1", "CC"), "p1", a));
    g = mana(resoudre(chapitre(g, s, 3)), "p1", "CC");
    const n = main(g, "p1");
    g = resoudre(lancer(g, "p1", b));
    expect(main(g, "p1")).toBe(n - 1);
  });
  it("The Clone Saga : II copie le prochain sort de créature ; III une carte par créature du nom choisi qui blesse un joueur", () => {
    let g = debut();
    let ours: string;
    [g, ours] = dans(g, "p1", bete("Ours", "Bear", 2, 2, { typeLine: "Legendary Creature — Bear" }));
    let s: string;
    [g, s] = saga(g, "The Clone Saga");
    g = resoudre(chapitre(g, s, 2));
    g = resoudre(lancer(mana(g, "p1", "CC"), "p1", ours));
    const deux = surTable(g, "p1", "Ours");
    expect(deux).toHaveLength(2);
    let loup: string;
    [g, loup] = pose(g, "p1", bete("Loup"));
    g = resoudre(chapitre(g, s, 3), { cartes: (o) => o.filter((x) => /:Ours$/.test(x)).slice(0, 1) });
    g = structuredClone(g);
    for (const id of deux) (delete g.cards[id]!.summoningSick, (g.cards[id]!.enteredTurn = -1));
    const n = main(g, "p1");
    g = attaque(g, [...deux, loup]);
    expect(main(g, "p1")).toBe(n + 2);
  });
  it("Long List of the Ents : le type noté ne peut plus l'être ; la prochaine créature de ce type arrive avec un marqueur de plus", () => {
    let g = debut();
    let [elfe, elfe2, ours] = ["", "", ""];
    [g, elfe] = dans(g, "p1", bete("Elfe", "Elf"), "hand", 0);
    [g, elfe2] = dans(g, "p1", bete("Elfe bis", "Elf"), "hand", 1);
    [g, ours] = dans(g, "p1", bete("Ours", "Bear"), "hand", 2);
    let s: string;
    [g, s] = saga(g, "Long List of the Ents", { choix: () => "Elf" });
    g = mana(g, "p1", "CCCCCC");
    for (const id of [ours, elfe, elfe2]) g = resoudre(lancer(g, "p1", id));
    expect([ours, elfe, elfe2].map((id) => g.cards[id]!.counters["+1/+1"] ?? 0)).toEqual([0, 1, 0]);
    const vues: Vue[] = [];
    resoudre(chapitre(g, s, 2), { vues });
    expect(vues[0]!.options).not.toContain("Elf");
    expect(vues[0]!.options).toContain("Bear");
  });
});

describe("effets sur le tour", () => {
  it("Urza Assembles the Titans III : deux activations par planeswalker ce tour, pas trois", () => {
    let g = debut();
    let pw: string;
    [g, pw] = pose(g, "p1", fakeCard("Ajani", { typeLine: "Legendary Planeswalker — Ajani", oracleText: "+1: You gain 1 life.", loyalty: "4" }));
    let s: string;
    [g, s] = saga(g, "Urza Assembles the Titans", { choix: () => undefined });
    const active = (x: GameState) => essai(x, "p1", { type: "activateAbility", cardId: pw, index: 0 } as GameAction);
    g = resoudre(chapitre(g, s, 3));
    for (let i = 0; i < 2; i++) {
      const r = active(g);
      expect(r.ok, r.ok ? "" : r.error).toBe(true);
      if (r.ok) g = resoudre(r.state);
    }
    expect(active(g).ok).toBe(false);
  });
  it("World War Hulk I : le prochain sort de créature rouge ou vert est gratuit, une seule fois", () => {
    let g = debut();
    let [bleu, vert, rouge] = ["", "", ""];
    [g, bleu] = dans(g, "p1", bete("Bleu", "Bird", 1, 3, { colors: ["U"] }), "hand", 0);
    [g, vert] = dans(g, "p1", bete("Vert", "Bear", 5, 6, { colors: ["G"] }), "hand", 1);
    [g, rouge] = dans(g, "p1", bete("Rouge", "Goblin", 5, 6, { colors: ["R"] }), "hand", 2);
    let hulk: string;
    [g, hulk] = saga(g, "World War Hulk");
    expect(essai(g, "p1", { type: "castSpell", cardId: bleu } as GameAction).ok).toBe(false);
    const gratuit = { grantedAlt: "free", grantedBy: hulk };
    expect(essai(g, "p1", { type: "castSpell", cardId: bleu, ...gratuit } as GameAction).ok).toBe(false);
    g = resoudre(lancer(g, "p1", vert, gratuit));
    expect(zone(g, vert)).toBe("battlefield");
    expect(essai(g, "p1", { type: "castSpell", cardId: rouge, ...gratuit } as GameAction).ok).toBe(false);
  });
  it("Ascent of the Worthy : les blessures vont à la créature choisie, tours adverses compris, jusqu'à son prochain tour (614.9)", () => {
    let g = debut();
    let [mur, ours] = ["", ""];
    [g, mur] = pose(g, "p1", bete("Mur", "Wall", 9, 3));
    [g, ours] = pose(g, "p1", bete("Ours"));
    [g] = saga(g, "Ascent of the Worthy", { choix: () => mur });
    g = tourSuivant(g);
    expect(g.turn.activePlayerId).toBe("p2");
    const choc = fakeCard("Choc", { typeLine: "Instant", manaCost: "{1}", oracleText: "Choc deals 2 damage to target creature." });
    let sort: string;
    [g, sort] = dans(g, "p2", choc);
    g = resoudre(lancer(mana(g, "p2", "C"), "p2", sort, { targets: [carte(ours)] }));
    expect(zone(g, ours)).toBe("battlefield");
    expect(g.cards[mur]!.damage).toBe(2);
  });
  it("The Wrath of Khan I : le contrôle change au prochain combat, dégagée et avec la célérité, jusqu'à la fin du tour", () => {
    let g = debut();
    let geant: string;
    [g, geant] = pose(g, "p2", bete("Géant", "Giant", 6, 6));
    g.cards[geant]!.tapped = true;
    [g] = saga(g, "The Wrath of Khan", { cibles: [carte(geant)] });
    expect(g.cards[geant]).toMatchObject({ controllerId: "p2", damage: 4 });
    g = resoudre(etape(g, "beginCombat"));
    expect(g.cards[geant]).toMatchObject({ controllerId: "p1", tapped: false });
    expect(hasKeyword(g, g.cards[geant]!, "Haste")).toBe(true);
    g = tourSuivant(g);
    expect(g.cards[geant]!.controllerId).toBe("p2");
  });
  it("Summon: Brynhildr : la carte exilée ne se joue que les tours où la Saga reçoit un marqueur de savoir de son contrôleur", () => {
    let [g, dessus] = dans(debut(), "p1", artefact("Babiole", 1), "library", 0);
    [g] = saga(g, "Summon: Brynhildr");
    expect(zone(g, dessus)).toBe("exile");
    const joue = (x: GameState) => essai(mana(x, "p1", "C"), "p1", { type: "castSpell", cardId: dessus } as GameAction).ok;
    expect(joue(g)).toBe(true);
    g = tourSuivant(g);
    expect(essai(mana(g, "p1", "C"), "p1", { type: "castSpell", cardId: dessus } as GameAction).ok).toBe(false);
    g = tourSuivant(g);
    expect(g.turn.activePlayerId).toBe("p1");
    expect(joue(g)).toBe(true);
    const sansSavoir = structuredClone(g);
    for (const p of Object.values(sansSavoir.players)) delete p.savoirMis;
    expect(joue(sansSavoir)).toBe(false);
  });
  it("Niko Defies Destiny : 2 PV par carte présagée ; {W}{U} seulement pour présager ou lancer un sort avec le présage", () => {
    const presage = bete("Augure", "Bird", 1, 2, { oracleText: "Foretell {W}", keywords: ["Foretell"], manaCost: "{W}{U}" });
    let g = debut();
    let [a, b] = ["", ""];
    [g, a] = dans(g, "p1", presage, "hand", 0);
    [g, b] = dans(g, "p1", bete("Autre", "Bird", 1, 2, { manaCost: "{W}{U}" }), "hand", 1);
    g = act(mana(g, "p1", "CC"), "p1", { type: "foretell", cardId: a } as GameAction);
    const vie = pv(g, "p1");
    let s: string;
    [g, s] = saga(g, "Niko Defies Destiny");
    expect(pv(g, "p1")).toBe(vie + 2);
    g = resoudre(chapitre(g, s, 2));
    let c: string;
    [g, c] = dans(g, "p1", presage, "hand", 2);
    expect(essai(g, "p1", { type: "castSpell", cardId: b } as GameAction).ok).toBe(false);
    const lance = essai(g, "p1", { type: "castSpell", cardId: c } as GameAction);
    expect(lance.ok, lance.ok ? "" : lance.error).toBe(true);
    const presager = essai(g, "p1", { type: "foretell", cardId: c } as GameAction);
    expect(presager.ok, presager.ok ? "" : presager.error).toBe(true);
  });
  it("Nightmares and Daydreams : « jusqu'à votre prochain tour », sorts lancés pendant le tour adverse compris", () => {
    let [g] = saga(debut(), "Nightmares and Daydreams");
    g = tourSuivant(g);
    let sort: string;
    [g, sort] = dans(g, "p1", ephemere("Songe", { manaValue: 3, manaCost: "{3}" }));
    const cim = g.players.p2!.zones.graveyard.length;
    g = resoudre(lancer(mana(g, "p1", "CCC"), "p1", sort), { cibles: [joueur("p2")] });
    expect(g.players.p2!.zones.graveyard.length).toBe(cim + 3);
  });
  it("Invasion of the Giants : un Géant révélé inflige 2 blessures ; III réduit le prochain sort de Géant de {2}", () => {
    let g = debut();
    let geant: string;
    [g, geant] = dans(g, "p1", bete("Géant", "Giant", 4, 4));
    let s: string;
    [g, s] = saga(g, "Invasion of the Giants");
    const vie = pv(g, "p2");
    const vues: Vue[] = [];
    expect(pv(resoudre(chapitre(g, s, 2), { choix: () => "fin", vues }), "p2")).toBe(vie);
    expect(vues).toHaveLength(1);
    g = resoudre(chapitre(g, s, 2), { choix: () => geant, cibles: [joueur("p2")] });
    expect(pv(g, "p2")).toBe(vie - 2);
    g = resoudre(chapitre(g, s, 3));
    g = resoudre(lancer(mana(g, "p1", "CC"), "p1", geant));
    expect(zone(g, geant)).toBe("battlefield");
  });
});

describe("créatures", () => {
  it("The Best of Both Worlds : assimilée (Borg artefact, seul type de créature), puis rendue à son propriétaire", () => {
    let g = debut();
    let loup: string;
    [g, loup] = pose(g, "p2", bete("Loup", "Wolf"));
    let s: string;
    [g, s] = saga(g, "The Best of Both Worlds", { cibles: [carte(loup)] });
    expect(g.cards[loup]!.controllerId).toBe("p1");
    expect(creatureStats(g, g.cards[loup]!).power).toBe(3);
    const boost = resoudre(chapitre(g, s, 2));
    expect(creatureStats(boost, boost.cards[loup]!).power).toBe(5);
    g = resoudre(chapitre(g, s, 3));
    expect(g.cards[loup]).toMatchObject({ zone: "battlefield", controllerId: "p2" });
    expect(g.cards[loup]!.counters["+1/+1"] ?? 0).toBe(0);
  });
  it("The Apprentice's Folly : copie de la créature ciblée ; une créature du même nom qu'un jeton n'est plus une cible", () => {
    let g = debut();
    let [elfe, ours] = ["", ""];
    [g, elfe] = pose(g, "p1", bete("Elfe", "Elf"));
    [g, ours] = pose(g, "p1", bete("Ours"));
    let s: string;
    [g, s] = saga(g, "The Apprentice's Folly", { cibles: [carte(elfe)] });
    const copie = surTable(g, "p1", "Elfe").find((id) => id !== elfe)!;
    expect(hasKeyword(g, g.cards[copie]!, "Haste")).toBe(true);
    // La seule cible possible est prise d'office.
    g = resoudre(chapitre(g, s, 2));
    expect(surTable(g, "p1", "Ours")).toHaveLength(2);
    g = resoudre(chapitre(g, s, 3));
    expect([...surTable(g, "p1", "Elfe"), ...surTable(g, "p1", "Ours")].sort()).toEqual([elfe, ours].sort());
  });
  it("Triumph of Gerrard : seulement une créature à la plus grande force", () => {
    let g = debut();
    let [petit, a, b] = ["", "", ""];
    [g, petit] = pose(g, "p1", bete("Petit", "Bear", 1));
    [g, a] = pose(g, "p1", bete("Grand", "Bear", 4));
    [g, b] = pose(g, "p1", bete("Grand bis", "Bear", 4));
    [g] = pose(g, "p2", bete("Énorme", "Bear", 9));
    let s: string;
    [g, s] = pose(g, "p1", vraie("Triumph of Gerrard"));
    const vise = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets)!;
    expect(essai(g, "p1", { type: "chooseTargets", cardId: vise.instanceId, targets: [carte(petit)] }).ok).toBe(false);
    g = resoudre(g, { cibles: [carte(b)] });
    expect([a, b].map((id) => g.cards[id]!.counters["+1/+1"] ?? 0)).toEqual([0, 1]);
    expect(zone(g, s)).toBe("battlefield");
  });
  it("Unification I : le propriétaire pioche deux cartes puis mélange la créature dans sa bibliothèque", () => {
    let g = debut();
    let loup: string;
    [g, loup] = pose(g, "p2", bete("Loup"));
    const n = main(g, "p2");
    [g] = saga(g, "Unification", { cibles: [carte(loup)] });
    expect(zone(g, loup)).not.toBe("battlefield");
    expect([...g.players.p2!.zones.library, ...g.players.p2!.zones.hand].filter((id) => nomDe(g, id) === "Loup")).toHaveLength(1);
    expect(main(g, "p2")).toBe(n + 2);
  });
  it("The Bears of Littjara III : chaque créature de force 4 ou plus inflige ses blessures", () => {
    let g = debut();
    let mur: string;
    [g] = pose(g, "p1", bete("Ours", "Bear", 5));
    [g] = pose(g, "p1", bete("Rat", "Rat", 1));
    [g, mur] = pose(g, "p2", bete("Mur", "Wall", 9));
    let s: string;
    [g, s] = saga(g, "The Bears of Littjara");
    g = resoudre(chapitre(g, s, 3), { cibles: [carte(mur)] });
    expect(g.cards[mur]!.damage).toBe(5);
  });
  it("Old Fat Spider Can't See Me : défense talismanique et blessures prévenues tant que la Saga reste", () => {
    let g = debut();
    let [ours, loup] = ["", ""];
    [g, ours] = pose(g, "p1", bete("Ours"));
    [g, loup] = pose(g, "p1", bete("Loup", "Wolf", 3));
    let s: string;
    [g, s] = saga(g, "Old Fat Spider Can't See Me", { cibles: [carte(ours)] });
    expect(hasKeyword(g, g.cards[ours]!, "Hexproof")).toBe(true);
    g = resoudre(chapitre(g, s, 2), { cibles: [carte(loup)] });
    const vie = pv(g, "p2");
    expect(pv(attaque(g, [loup, ours]), "p2")).toBe(vie - 2);
    g = act(g, "p1", { type: "moveCard", cardId: s, to: "graveyard", force: true });
    expect(hasKeyword(g, g.cards[ours]!, "Hexproof")).toBe(false);
    expect(pv(attaque(g, [loup, ours]), "p2")).toBe(vie - 5);
  });
  it("The Inner Light II : autant de cartes que de blessures de combat ; Fall of Gil-galad III : pioche quand la créature meurt", () => {
    let g = debut();
    let ours: string;
    [g, ours] = pose(g, "p1", bete("Ours", "Bear", 3));
    let s: string;
    [g, s] = saga(g, "The Inner Light");
    g = resoudre(chapitre(g, s, 2), { cibles: [carte(ours)] });
    const n = main(g, "p1");
    expect(main(attaque(g, [ours]), "p1")).toBe(n + 3);
    let loup: string;
    [g, loup] = pose(g, "p2", bete("Loup", "Wolf", 5));
    [g, s] = saga(g, "Fall of Gil-galad");
    g = resoudre(chapitre(g, s, 3), { cibles: [carte(ours), carte(loup)] });
    expect(zone(g, ours)).toBe("graveyard");
    expect(g.cards[loup]!.damage).toBe(3);
    expect(main(g, "p1")).toBe(n + 2);
  });
  it("Welcome to . . . III : la Saga devient Jurassic Park ; un Dinosaure du cimetière se lance pour son coût et trois autres cartes", () => {
    let g = debut();
    let dino: string;
    [g, dino] = pose(g, "p1", bete("Rex", "Dinosaur", 6, 3), "graveyard");
    for (let i = 0; i < 3; i++) [g] = pose(g, "p1", artefact(`Reste ${i}`), "graveyard");
    let s: string;
    [g, s] = saga(g, "Welcome to . . .");
    g = resoudre(chapitre(g, s, 3));
    expect(surTable(g, "p1", "Jurassic Park")).toHaveLength(1);
    g = resoudre(lancer(mana(g, "p1", "CCC"), "p1", dino, { graveyardCast: "escape", escapeExile: g.players.p1!.zones.graveyard.filter((id) => nomDe(g, id).startsWith("Reste")) }));
    expect(zone(g, dino)).toBe("battlefield");
    expect(g.players.p1!.zones.exile).toHaveLength(3);
  });
});

describe("jetons et trésors", () => {
  it("Battle for Bretagard III : des jetons de noms différents, chacun copié une fois", () => {
    let [g, s] = saga(debut(), "Battle for Bretagard");
    for (const n of [1, 2, 3]) g = resoudre(chapitre(g, s, n));
    expect(["Human Warrior", "Elf Warrior"].map((n) => surTable(g, "p1", n).length)).toEqual([3, 2]);
  });
  it("Vault 21 III : un Trésor par carte de même valeur de mana qu'une autre carte révélée", () => {
    let g = debut();
    const ids: string[] = [];
    for (const [i, mv] of [3, 3, 5, 2].entries()) {
      let id: string;
      [g, id] = dans(g, "p1", artefact(`A${i}`, mv), "hand", i);
      ids.push(id);
    }
    let s: string;
    [g, s] = pose(g, "p1", vraie("Vault 21: House Gambit"));
    g = structuredClone(g);
    g.stack = [];
    const aReveler = [...ids];
    g = resoudre(chapitre(g, s, 3), { choix: () => "x" && (aReveler.shift() ?? "fin") });
    expect(surTable(g, "p1", "Treasure")).toHaveLength(2);
  });
  it("The Tale of Tamiyo : meule et pioche tant que deux cartes partagent un type", () => {
    let g = debut();
    [g] = dans(g, "p1", bete("Ours"), "library", 0);
    [g] = dans(g, "p1", bete("Loup"), "library", 1);
    [g] = dans(g, "p1", ephemere("Piochée"), "library", 2);
    [g] = dans(g, "p1", bete("Elfe"), "library", 3);
    [g] = dans(g, "p1", ephemere("Éclair"), "library", 4);
    const n = main(g, "p1");
    [g] = saga(g, "The Tale of Tamiyo");
    expect(g.players.p1!.zones.graveyard).toHaveLength(4);
    expect(main(g, "p1")).toBe(n + 1);
  });
  it("Recruter (The Mountain-king's Return) : un Humain seulement si la carte défaussée n'est pas un terrain", () => {
    for (const terrain of [true, false]) {
      let [g, c] = dans(debut(), "p1", terrain ? fakeCard("Plains", { typeLine: "Basic Land — Plains", manaCost: "", manaValue: 0 }) : bete("Ours"));
      [g] = saga(g, "The Mountain-king's Return", { cartes: () => [c] });
      expect(zone(g, c)).toBe("graveyard");
      expect(surTable(g, "p1", "Human Soldier")).toHaveLength(terrain ? 0 : 1);
    }
  });
  it("Fugitive of the Judoon : deux jetons ; III deux permanents différents exilés pour chercher un Docteur", () => {
    let [g, docteur] = dans(debut(), "p1", bete("Onzième", "Time Lord Doctor", 3, 4), "library", 5);
    let s: string;
    [g, s] = saga(g, "Fugitive of the Judoon");
    expect(["Human", "Alien Rhino"].map((n) => surTable(g, "p1", n).length)).toEqual([1, 1]);
    g = resoudre(chapitre(g, s, 2));
    const refus = resoudre(chapitre(g, s, 3), { choix: () => "fin" });
    expect(zone(refus, docteur)).toBe("library");
    g = resoudre(chapitre(g, s, 3), { cartes: () => [docteur] });
    expect(zone(g, docteur)).toBe("battlefield");
    expect(["Human", "Clue"].map((n) => surTable(g, "p1", n).length)).toEqual([0, 0]);
  });
  it("Vault 101 II : un Équipement mis sur le champ de bataille s'attache à une créature", () => {
    let g = debut();
    let epee: string;
    [g, epee] = pose(g, "p1", artefact("Épée", 2, { typeLine: "Artifact — Equipment", oracleText: "Equipped creature gets +2/+0.\nEquip {2}" }), "graveyard");
    let s: string;
    [g, s] = saga(g, "Vault 101: Birthday Party");
    const soldat = surTable(g, "p1", "Human Soldier")[0]!;
    g = resoudre(chapitre(g, s, 2), { cartes: () => [epee], choix: (_, o) => o.find((x) => x.id === soldat)?.id });
    expect(g.cards[epee]).toMatchObject({ zone: "battlefield", attachedTo: soldat });
  });
  it("Dáin Ironfoot : la Hache créée s'attache à la créature visée", () => {
    let g = debut();
    let ours: string;
    [g, ours] = pose(g, "p1", bete("Ours"));
    [g] = pose(g, "p1", vraie("Dáin Ironfoot"));
    g = resoudre(g, { cibles: [carte(ours)] });
    expect(g.cards[surTable(g, "p1", "Axe")[0]!]!.attachedTo).toBe(ours);
    expect(creatureStats(g, g.cards[ours]!).power).toBe(3);
  });
  it("Prolifération : un marqueur de savoir mis par un autre effet déclenche le chapitre franchi (714.2b)", () => {
    let g = debut();
    let sort: string;
    [g] = pose(g, "p1", fakeCard("Petite Saga", { typeLine: "Enchantment — Saga", oracleText: "I — You gain 1 life.\nII, III — You gain 5 life." }));
    g = resoudre(g);
    [g, sort] = dans(g, "p1", ephemere("Essor", { oracleText: "Proliferate." }));
    const vie = pv(g, "p1");
    g = resoudre(lancer(mana(g, "p1", "C"), "p1", sort));
    expect(pv(g, "p1")).toBe(vie + 5);
  });
  it("Esper Terra : la copie d'une Saga reçoit des marqueurs de savoir et ses chapitres franchis se déclenchent ; IV la rend face recto", () => {
    let g = debut();
    let [autre, terra] = ["", ""];
    [g, autre] = pose(g, "p1", fakeCard("Petite Saga", { typeLine: "Enchantment — Saga", oracleText: "I, II — You gain 1 life.\nIII — You gain 5 life." }));
    g = resoudre(g);
    [g, terra] = pose(g, "p1", vraie("Terra, Magical Adept"));
    g = resoudre(g);
    g = structuredClone(g);
    g.cards[terra]!.faceIndex = 1;
    delete g.cards[autre]!.counters.lore;
    g.cards[autre]!.counters.lore = 1;
    const vie = pv(g, "p1");
    // Le chapitre II de l'originale (1 PV), puis la copie : chapitre I à l'arrivée, chapitres II et III avec deux marqueurs.
    g = resoudre(chapitre(g, terra, 1), { cibles: [carte(autre)], choix: (q) => (/combien de marqueurs/.test(q) ? "2" : undefined) });
    expect(pv(g, "p1")).toBe(vie + 1 + 1 + 1 + 5);
    g = resoudre(chapitre(g, terra, 4));
    expect(nomDe(g, terra)).toBe("Terra, Magical Adept");
    expect(zone(g, terra)).toBe("battlefield");
  });
  it("Ifrit : au troisième marqueur, exilé puis de retour côté Clive ; au deuxième, il reste", () => {
    let [g, clive] = pose(debut(), "p1", vraie("Clive, Ifrit's Dominant"));
    g = structuredClone(resoudre(g, { accepte: false }));
    g.cards[clive]!.faceIndex = 1;
    g = resoudre(chapitre(g, clive, 2));
    expect(nomDe(g, clive)).toBe("Ifrit, Warden of Inferno");
    g = resoudre(chapitre(g, clive, 3), { accepte: false });
    expect(nomDe(g, clive)).toBe("Clive, Ifrit's Dominant");
    expect(zone(g, clive)).toBe("battlefield");
  });
  it("Roar of the Fifth People II : tes créatures font du mana, y compris aux tours suivants", () => {
    let [g, huatli] = pose(debut(), "p1", vraie("Huatli, Poet of Unity"));
    g = structuredClone(resoudre(g));
    g.cards[huatli]!.faceIndex = 1;
    let ours: string;
    [g, ours] = pose(g, "p1", bete("Ours"));
    g = resoudre(chapitre(g, huatli, 2));
    const fait = (x: GameState) => essai(x, "p1", { type: "tapForMana", cardId: ours, choice: 0 } as unknown as GameAction);
    const a = fait(g);
    expect(a.ok, a.ok ? "" : a.error).toBe(true);
    g = structuredClone(tourSuivant(tourSuivant(g)));
    expect(fait(g).ok).toBe(true);
  });
});

describe("lancer autrement", () => {
  it("Maîtrise de l'air (701.65) : le permanent est exilé, son propriétaire peut le lancer pour {2}, et lui seul", () => {
    let g = debut();
    let geant: string;
    [g, geant] = pose(g, "p2", bete("Géant", "Giant", 8, 8));
    [g] = pose(g, "p1", vraie("Aang, the Last Airbender"));
    g = resoudre(g, { cibles: [carte(geant)] });
    expect(zone(g, geant)).toBe("exile");
    expect(essai(mana(g, "p1", "CC"), "p1", { type: "castSpell", cardId: geant } as GameAction).ok).toBe(false);
    g = mana(tourSuivant(g), "p2", "CC");
    g = resoudre(lancer(g, "p2", geant));
    expect(g.cards[geant]).toMatchObject({ zone: "battlefield", controllerId: "p2" });
  });
  it("Dragon-Kami's Egg : un sort de créature exilé avec un marqueur d'éclosion se lance gratuitement quand l'Œuf meurt", () => {
    let g = debut();
    let [dragon, a, b] = ["", "", ""];
    [g, dragon] = dans(g, "p1", bete("Dragon", "Dragon", 7, 7), "library", 0);
    [g, a] = dans(g, "p1", artefact("Caillou"), "library", 1);
    [g, b] = dans(g, "p1", artefact("Roche"), "library", 2);
    let s: string;
    [g, s] = saga(g, "The Dragon-Kami Reborn", { choix: (q, o) => (/exiler/.test(q) ? dragon : o[0]!.id) });
    expect(g.cards[dragon]).toMatchObject({ zone: "exile", faceDown: true, counters: { hatching: 1 } });
    expect([a, b].map((id) => zone(g, id))).toEqual(["library", "library"]);
    g = resoudre(chapitre(g, s, 3));
    expect(nomDe(g, s)).toBe("Dragon-Kami's Egg");
    g = act(g, "p1", { type: "moveCard", cardId: s, to: "graveyard", force: true });
    g = resoudre(g, { cartes: () => [dragon] });
    if (g.pendingCast) g = resoudre(lancer(g, "p1", g.pendingCast.cardId));
    expect(zone(g, dragon)).toBe("battlefield");
  });
  it("Vault 112 III : l'énergie payée exile autant de cartes ; une seule se joue gratuitement", () => {
    let g = debut();
    for (let i = 0; i < 12; i++) [g] = dans(g, "p1", bete(`Bête ${i}`, "Bear", 2, 9), "library", i);
    let ours: string;
    [g, ours] = pose(g, "p2", bete("Ours"));
    let s: string;
    [g, s] = saga(g, "Vault 112: Sadistic Simulation", { cibles: [carte(ours)] });
    g = structuredClone(g);
    g.stack = [];
    const exil = g.players.p1!.zones.exile.length;
    g = resoudre(chapitre(g, s, 3), { choix: (_, o) => o.find((x) => /^2 /.test(x.label))?.id });
    if (g.pendingCast) g = resoudre(lancer(g, "p1", g.pendingCast.cardId));
    const apres = g.players.p1!.zones.exile.length - exil;
    expect(g.log.some((l) => /2 cartes du dessus de la bibliothèque de Alice exilée/.test(l.message))).toBe(true);
    expect(apres).toBe(1);
  });
  it("Jace −2 et Visions of Beyond : trois cartes si un cimetière en compte vingt, une sinon", () => {
    for (const plein of [true, false]) {
      let g = debut();
      if (plein) for (let i = 0; i < 20; i++) [g] = pose(g, "p2", artefact(`Reste ${i}`), "graveyard");
      let v: string;
      [g, v] = dans(g, "p1", vraie("Visions of Beyond"));
      const n = main(g, "p1");
      g = resoudre(lancer(mana(g, "p1", "U"), "p1", v));
      expect(main(g, "p1")).toBe(n - 1 + (plein ? 3 : 1));
    }
  });
  it("Mascot Exhibition, Wurmcoil Engine, Triplicate Titan : « créez un jeton A, un jeton B et un jeton C » crée tous les jetons", () => {
    const jetons = (texte: string) => parseSpellEffects(texte, "Carte").effects.map((e) => (e.type === "token" ? `${e.token.power}/${e.token.toughness} ${e.token.subtypes.join(" ")} ${e.token.keywords.join(", ")}`.trim() : e.type));
    expect(jetons("Create a 2/1 white and black Inkling creature token with flying, a 3/2 red and white Spirit creature token, and a 4/4 blue and red Elemental creature token.")).toEqual(["2/1 Inkling Flying", "3/2 Spirit", "4/4 Elemental"]);
    expect(jetons("Create a 3/3 colorless Phyrexian Wurm artifact creature token with deathtouch and a 3/3 colorless Phyrexian Wurm artifact creature token with lifelink.")).toEqual(["3/3 Phyrexian Wurm Deathtouch", "3/3 Phyrexian Wurm Lifelink"]);
    const wurm = bete("Ver d'acier", "Wurm", 6, 6, { oracleText: "When this creature dies, create a 3/3 colorless Phyrexian Wurm artifact creature token with deathtouch and a 3/3 colorless Phyrexian Wurm artifact creature token with lifelink." });
    let g = debut();
    let w: string;
    [g, w] = pose(g, "p1", wurm);
    g = resoudre(act(g, "p1", { type: "moveCard", cardId: w, to: "graveyard", force: true }));
    const crees = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken);
    expect(crees).toHaveLength(2);
    expect(crees.filter((id) => hasKeyword(g, g.cards[id]!, "Deathtouch"))).toHaveLength(1);
    expect(crees.filter((id) => hasKeyword(g, g.cards[id]!, "Lifelink"))).toHaveLength(1);
  });
});
