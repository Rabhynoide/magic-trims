import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import type { ManaType } from "../src/mana.js";
import type { CardData, CardInstance, GameState, ReplacementOption } from "../src/types.js";
import { applyAction, type GameAction } from "./preparation.js";
import { fakeCard, newTestGame } from "./helpers.js";
import lot1 from "./lots/peut-payer-1.json" with { type: "json" };

// « You may pay … » : coûts proposés à la résolution (608.2d), coûts alternatifs donnés (118.9), actions spéciales (116.2c) ; sur les textes Oracle exacts du lot.

const essai = (g: GameState, actorId: string, action: GameAction) => applyAction(g, { actorId, action });
function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = essai(g, actorId, action);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function vraie(name: string): CardData {
  const c = lot1.cartes.map((x) => (x as unknown as { carte: CardData }).carte).find((x) => x.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return c;
}
const ours = (name = "Ours", extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], power: "2", toughness: "2", ...extra });
const terrain = (name: string) => fakeCard(name, { typeLine: `Basic Land — ${name}`, manaCost: "", manaValue: 0 });
const carte = (id: string) => ({ kind: "card" as const, id });
const joueur = (id: string) => ({ kind: "player" as const, id });

function enMain(g: GameState, p: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[p]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}
function pose(g: GameState, p: string, card: CardData, to: "battlefield" | "graveyard" = "battlefield"): [GameState, string] {
  let id: string;
  [g, id] = enMain(g, p, card);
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

type Vue = { qui: string; quoi: string; options: string[] };
/** Résout la pile ; `choix` répond aux questions (« recommandé » par défaut), `vues` les note. */
function resoudre(g: GameState, choix: (quoi: string, options: ReplacementOption[], qui: string) => string | undefined = () => undefined, vues: Vue[] = [], cibles: (c: CardInstance) => { kind: "card" | "player"; id: string }[] = () => []): GameState {
  for (let i = 0; i < 100; i++) {
    const q = g.replacementChoice;
    if (q) {
      vues.push({ qui: q.playerId, quoi: q.what, options: q.options.map((o) => o.label) });
      g = act(g, q.playerId, { type: "chooseReplacement", optionId: choix(q.what, q.options, q.playerId) ?? q.recommended });
      continue;
    }
    if (g.triggerOrder?.length) {
      g = act(g, g.triggerOrder[0]!.playerId, { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
      continue;
    }
    const pile = g.stack.map((id) => g.cards[id]!);
    const vise = pile.find((c) => c.ability?.needsTargets);
    if (vise) {
      g = act(g, vise.controllerId, { type: "chooseTargets", cardId: vise.instanceId, targets: cibles(vise) });
      continue;
    }
    // « You may pay {X} » : X vaut 2.
    const decide = pile.find((c) => c.ability?.awaitingDecision);
    if (decide) {
      g = act(g, decide.ability!.decider ?? decide.controllerId, { type: "decideOptional", cardId: decide.instanceId, accept: true, x: 2 });
      continue;
    }
    const main = pile.find((c) => c.cardChoice);
    if (main) {
      const c = main.cardChoice!;
      const qui = c.playerId ?? main.controllerId;
      vues.push({ qui, quoi: c.label, options: c.options });
      const prendre = essai(g, qui, { type: "chooseCards", cardId: main.instanceId, cardIds: c.options.slice(0, c.max) });
      // Un paiement au-dessus de ses moyens est refusé : on ne paie pas.
      g = prendre.ok ? prendre.state : act(g, qui, { type: "chooseCards", cardId: main.instanceId, cardIds: [] });
      continue;
    }
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  throw new Error("La pile ne se vide pas");
}
const lancer = (g: GameState, p: string, id: string, extra: object = {}) => act(g, p, { type: "castSpell", cardId: id, ...extra } as GameAction);
/** Va à l'étape demandée du tour du joueur actif, sans résoudre ce qui s'y déclenche. */
const etape = (g: GameState, to: string) => act(g, g.turn.activePlayerId, { type: "nextStep", to } as GameAction);

const mainDe = (g: GameState, p: string) => g.players[p]!.zones.hand;
const activer = (g: GameState, p: string, id: string, index: number, extra: object = {}) => act(g, p, { type: "activateAbility", cardId: id, index, ...extra } as GameAction);
/** Répond « oui » (ou la première façon de payer) aux paiements, et `nombre` aux quantités. */
const payer = (nombre: string) => (_: string, o: ReplacementOption[]) => (o.some((x) => x.id === "yes") ? "yes" : o.some((x) => x.id === nombre) ? nombre : undefined);
const refuser = (_: string, o: ReplacementOption[]) => (o.some((x) => x.id === "no") ? "no" : undefined);

/** L'entretien suivant de ce joueur, capacités déclenchées pas encore résolues. */
function entretienDe(g: GameState, p: string): GameState {
  const tour = g.turn.number;
  for (let i = 0; i < 60; i++) {
    if (g.turn.number > tour && g.turn.activePlayerId === p && g.turn.step === "upkeep") return g;
    g = act(resoudre(g), g.turn.activePlayerId, { type: "nextStep" });
  }
  throw new Error("Entretien jamais atteint");
}

describe("Licides : une créature devient une Aura (116.2c)", () => {
  function licide(): [GameState, string, string] {
    let [g, l] = pose(debut(), "p1", vraie("Quickening Licid"));
    let o: string;
    [g, o] = pose(g, "p2", ours());
    g = resoudre(activer(mana(g, "p1", "WC"), "p1", l, 0, { targets: [carte(o)] }));
    return [g, l, o];
  }
  it("devient une Aura attachée à la cible, puis redevient une créature sans passer par la pile", () => {
    let [g, l, o] = licide();
    expect(g.cards[l]!.attachedTo).toBe(o);
    expect(g.cardData[g.cards[l]!.cardId]!.typeLine).toBe("Enchantment — Aura");
    // L'Aura a perdu sa capacité : il ne reste que l'action spéciale.
    expect(essai(g, "p2", { type: "activateAbility", cardId: l, index: 0 } as GameAction).ok).toBe(false);
    g = activer(mana(g, "p1", "W"), "p1", l, 0);
    expect(g.stack).toHaveLength(0);
    expect(g.cards[l]!.attachedTo).toBeUndefined();
    expect(g.cardData[g.cards[l]!.cardId]!.typeLine).toMatch(/^Creature — Licid/);
    expect(zone(g, l)).toBe("battlefield");
  });
  it("quitte le jeu avec la créature enchantée, et la carte du cimetière est de nouveau une créature (704.5m)", () => {
    let [g, l, o] = licide();
    g = act(g, "p2", { type: "moveCard", cardId: o, to: "graveyard", force: true });
    expect(zone(g, l)).toBe("graveyard");
    expect(g.cardData[g.cards[l]!.cardId]!.typeLine).toMatch(/^Creature — Licid/);
  });
  it("cible partie : le Licide reste une créature", () => {
    let [g, l] = pose(debut(), "p1", vraie("Quickening Licid"));
    let o: string;
    [g, o] = pose(g, "p2", ours());
    g = activer(mana(g, "p1", "WC"), "p1", l, 0, { targets: [carte(o)] });
    g = resoudre(act(g, "p2", { type: "moveCard", cardId: o, to: "graveyard", force: true }));
    expect(g.cardData[g.cards[l]!.cardId]!.typeLine).toMatch(/^Creature — Licid/);
  });
});

describe("coûts alternatifs donnés par un permanent (118.9)", () => {
  const gros = () => fakeCard("Colosse", { typeLine: "Creature — Giant", manaCost: "{8}{G}{G}", manaValue: 10, colors: ["G"], power: "9", toughness: "9" });
  it("Fist of Suns : {W}{U}{B}{R}{G} à la place du coût de mana ; sans lui, refusé", () => {
    let [g, c] = enMain(mana(debut(), "p1", "WUBRG"), "p1", gros());
    expect(essai(g, "p1", { type: "castSpell", cardId: c, grantedAlt: "mana" } as GameAction).ok).toBe(false);
    [g] = pose(g, "p1", vraie("Fist of Suns"));
    [g, c] = enMain(g, "p1", gros());
    g = resoudre(lancer(g, "p1", c, { grantedAlt: "mana" }));
    expect(zone(g, c)).toBe("battlefield");
    expect(Object.values(g.players.p1!.manaPool).reduce((a, b) => a + b, 0)).toBe(0);
  });
  it("Nissa, Worldsoul Speaker : huit {E} pour un sort de permanent", () => {
    let [g] = pose(debut(), "p1", vraie("Nissa, Worldsoul Speaker"));
    let c: string;
    [g, c] = enMain(g, "p1", gros());
    expect(essai(g, "p1", { type: "castSpell", cardId: c, grantedAlt: "energy" } as GameAction).ok).toBe(false);
    g = structuredClone(g);
    g.players.p1!.counters.energy = 9;
    g = resoudre(lancer(g, "p1", c, { grantedAlt: "energy" }));
    expect(zone(g, c)).toBe("battlefield");
    expect(g.players.p1!.counters.energy).toBe(1);
  });
  it("Marshland Bloodcaster : le prochain sort seulement, des PV égaux à sa valeur de mana", () => {
    let [g, b] = pose(debut(), "p1", vraie("Marshland Bloodcaster"));
    let c: string, d: string;
    [g, c] = enMain(g, "p1", gros());
    [g, d] = enMain(g, "p1", ours(), 1);
    g = resoudre(activer(mana(g, "p1", "BC"), "p1", b, 0));
    const vie = g.players.p1!.life;
    g = resoudre(lancer(g, "p1", c, { grantedAlt: "life" }));
    expect(g.players.p1!.life).toBe(vie - 10);
    expect(essai(g, "p1", { type: "castSpell", cardId: d, grantedAlt: "life" } as GameAction).ok).toBe(false);
  });
  it("Gavi : le premier recyclage de chaque tour pour {0}, pas le deuxième", () => {
    let [g] = pose(debut(), "p1", vraie("Gavi, Nest Warden"));
    const recyclable = fakeCard("Recyclable", { typeLine: "Creature — Beast", manaCost: "{4}{G}", manaValue: 5, oracleText: "Cycling {3}" });
    let a: string, b: string;
    [g, a] = enMain(g, "p1", recyclable);
    [g, b] = enMain(g, "p1", recyclable, 1);
    g = resoudre(activer(g, "p1", a, 0));
    expect(zone(g, a)).toBe("graveyard");
    expect(essai(g, "p1", { type: "activateAbility", cardId: b, index: 0 } as GameAction).ok).toBe(false);
  });
});

describe("paiement proposé pendant la résolution (608.2d)", () => {
  const cercle = (nom: string, pool: string, cible: (g: GameState) => { kind: "card" | "player"; id: string }[] = () => []) => {
    let g: GameState, id: string;
    [g, id] = enMain(debut(), "p1", vraie(nom));
    return [resoudre.bind(null, lancer(mana(g, "p1", pool), "p1", id, { targets: cible(g) })), id] as const;
  };
  it("Intrepid Adversary : payé deux fois, deux marqueurs", () => {
    const [suite, id] = cercle("Intrepid Adversary", "WCWCWC");
    expect(suite(payer("2")).cards[id]!.counters.valor ?? 0).toBe(2);
    const [non, id2] = cercle("Intrepid Adversary", "WCWCWC");
    expect(non(refuser).cards[id2]!.counters.valor ?? 0).toBe(0);
  });
  it("Harnessed Lightning : autant de blessures que de {E} payés, sur la créature choisie", () => {
    for (const [n, attendu] of [["1", "battlefield"], ["2", "graveyard"]] as const) {
      let [g, o] = pose(debut(), "p2", ours());
      let e: string;
      [g, e] = enMain(g, "p1", vraie("Harnessed Lightning"));
      g = resoudre(lancer(mana(g, "p1", "RC"), "p1", e, { targets: [carte(o)] }), (_, op) => (op.some((x) => x.id === n) ? n : undefined));
      expect(g.players.p1!.counters.energy ?? 0).toBe(3 - Number(n));
      expect(zone(g, o)).toBe(attendu);
    }
  });
  it("Wrath of the Skies : la valeur de mana suit les {E} payés, pas le X du sort", () => {
    let [g, o] = pose(debut(), "p2", ours());
    let gros: string, w: string;
    [g, gros] = pose(g, "p2", ours("Grand ours", { manaValue: 3 }));
    [g, w] = enMain(g, "p1", vraie("Wrath of the Skies"));
    g = resoudre(lancer(mana(g, "p1", "WWCCC"), "p1", w, { x: 3 }), (_, op) => (op.some((x) => x.id === "2") ? "2" : undefined));
    expect(zone(g, o)).toBe("graveyard");
    expect(zone(g, gros)).toBe("battlefield");
    expect(g.players.p1!.counters.energy).toBe(1);
  });
  it("Minds Aglow : chacun paie à son tour, chacun pioche le total", () => {
    let [g, m] = enMain(debut(3), "p1", vraie("Minds Aglow"));
    g = mana(mana(g, "p1", "UCC"), "p2", "C");
    const avant = ["p1", "p2", "p3"].map((p) => mainDe(g, p).length);
    const vues: Vue[] = [];
    g = resoudre(lancer(g, "p1", m), (_, op, qui) => (op.some((x) => x.id === "1") ? (qui === "p1" ? "2" : "1") : undefined), vues);
    expect(vues.map((v) => v.qui)).toEqual(["p1", "p2"]);
    expect(["p1", "p2", "p3"].map((p, i) => mainDe(g, p).length - avant[i]!)).toEqual([2, 3, 3]);
  });
  it("Dash Hopes : chaque joueur peut payer 5 PV ; le premier qui paie contre le sort", () => {
    let g = debut();
    const sort = fakeCard("Sort", { typeLine: "Instant", manaCost: "{C}", manaValue: 1, oracleText: "Draw a card." });
    let s: string, d: string;
    [g, s] = enMain(g, "p2", sort);
    [g, d] = enMain(g, "p1", vraie("Dash Hopes"));
    g = mana(mana(g, "p1", "BB"), "p2", "C");
    // Le sort de l'adversaire en réponse à celui du joueur actif.
    let appat: string;
    [g, appat] = enMain(g, "p1", sort, 2);
    g = lancer(mana(g, "p1", "C"), "p1", appat);
    g = act(g, "p1", { type: "passPriority" });
    g = act(g, "p2", { type: "castSpell", cardId: s } as GameAction);
    g = act(g, "p2", { type: "passPriority" });
    g = lancer(g, "p1", d, { targets: [carte(s)] });
    const vie = g.players.p2!.life;
    const paye = resoudre(g, (_, op, qui) => (qui === "p2" && op.some((x) => x.id === "yes") ? "yes" : op.some((x) => x.id === "no") ? "no" : undefined));
    expect(paye.players.p2!.life).toBe(vie - 5);
    expect(paye.log.some((l) => /contré/.test(l.message) && /Dash Hopes/.test(l.message))).toBe(true);
  });
  it("Rhystic Circle : la blessure n'est prévenue que si personne ne paie", () => {
    let [g, c] = pose(debut(), "p1", vraie("Rhystic Circle"));
    g = mana(mana(g, "p1", "C"), "p2", "C");
    g = activer(g, "p1", c, 0);
    const vues: Vue[] = [];
    resoudre(g, refuser, vues);
    expect(vues.map((v) => v.qui)).toContain("p2");
    const vues2: Vue[] = [];
    const paye = resoudre(g, (_, op, qui) => (qui === "p2" && op.some((x) => x.id === "yes") ? "yes" : op.some((x) => x.id === "no") ? "no" : undefined), vues2);
    expect(paye.players.p2!.manaPool.C).toBe(0);
  });
  it("Umbilicus : le joueur de l'entretien paie 2 PV, sinon renvoie un permanent", () => {
    let [g] = pose(debut(), "p2", vraie("Umbilicus"));
    let a: string;
    [g, a] = pose(g, "p1", ours());
    g = resoudre(entretienDe(g, "p2"), payer("0"));
    const p1 = entretienDe(g, "p1");
    expect(p1.turn.activePlayerId).toBe("p1");
    const vie = p1.players.p1!.life;
    expect(resoudre(p1, payer("0")).players.p1!.life).toBe(vie - 2);
    expect(zone(resoudre(p1, refuser), a)).toBe("hand");
  });
  it("Crosis et Dromar : la couleur est choisie à la résolution", () => {
    const degats = (g: GameState, attaquant: string): GameState => {
      g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
      g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: attaquant, defender: "p2" }] } as unknown as GameAction);
      return etape(g, "combatDamage");
    };
    let [g, crosis] = pose(debut(), "p1", vraie("Crosis, the Purger"));
    g = structuredClone(g);
    const [rouge, vert] = mainDe(g, "p2").slice(0, 2);
    for (const id of mainDe(g, "p2")) g.cardData[g.cards[id]!.cardId] = { ...ours("Vert"), id: g.cards[id]!.cardId };
    g.cardData[`rouge`] = { ...ours("Rouge", { colors: ["R"] }), id: "rouge" };
    g.cards[rouge!]!.cardId = "rouge";
    g = mana(degats(g, crosis), "p1", "BCC");
    g = resoudre(g, (_, o) => (o.some((x) => x.id === "R") ? "R" : o.some((x) => x.id === "yes") ? "yes" : undefined));
    expect(g.players.p2!.zones.graveyard.map((id) => g.cardData[g.cards[id]!.cardId]!.name)).toEqual(["Rouge"]);
    expect(mainDe(g, "p2")).toContain(vert);
  });
  it("Tester of the Tangential : au plus les marqueurs qu'il porte", () => {
    let [g, t] = pose(debut(), "p1", vraie("Tester of the Tangential"));
    let o: string;
    [g, o] = pose(g, "p1", ours());
    g = structuredClone(g);
    g.cards[t]!.counters["+1/+1"] = 1;
    g = resoudre(mana(etape(g, "beginCombat"), "p1", "CC"), undefined, [], () => [carte(o)]);
    expect(g.cards[o]!.counters["+1/+1"]).toBe(1);
    expect(g.cards[t]!.counters["+1/+1"] ?? 0).toBe(0);
  });
  it("Relentless Dead : le prix est la valeur de mana du Zombie ciblé", () => {
    let [g, r] = pose(debut(), "p1", vraie("Relentless Dead"));
    let z: string;
    [g, z] = pose(g, "p1", ours("Zombie", { typeLine: "Creature — Zombie", manaValue: 3 }), "graveyard");
    g = mana(g, "p1", "BCCC");
    g = act(g, "p1", { type: "moveCard", cardId: r, to: "graveyard", force: true });
    g = resoudre(g, payer("0"), [], (c) => (/Zombie/.test(c.ability?.text ?? "") ? [carte(z)] : []));
    expect(zone(g, z)).toBe("battlefield");
  });
  it("Leonin Arbiter : payer {2} lève l'interdiction de chercher pour ce joueur, ce tour", () => {
    let [g, l] = pose(debut(), "p2", vraie("Leonin Arbiter"));
    const index = 0;
    g = activer(mana(g, "p1", "CC"), "p1", l, index);
    expect(g.stack).toHaveLength(0);
    expect(g.players.p1!.ignoreInterditRecherche).toEqual({ turn: g.turn.number, sources: [l] });
  });
  void joueur;
});

it("les cartes du lot sont gérées", () => {
  for (const { carte: c } of lot1.cartes) expect(cardSupport(c as unknown as CardData).level, c.name).toBe("full");
});
