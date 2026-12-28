import { describe, expect, it } from "vitest";
import type { ManaType } from "../src/mana.js";
import { lireInterdits } from "../src/interdictions.js";
import { interditObjetFr, interditObjetKeyword } from "../src/interdits-objet.js";
import type { CardData, GameState, ReplacementOption } from "../src/types.js";
import { applyAction, type GameAction } from "./preparation.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import lot from "./lots/interdictions-1.json" with { type: "json" };

// « … can't … » (101.2) : ce que des joueurs ne peuvent pas faire et ce que des objets ne peuvent pas subir, sur les textes Oracle exacts du lot.

const essai = (g: GameState, actorId: string, action: object) => applyAction(g, { actorId, action: action as GameAction });
function act(g: GameState, actorId: string, action: object): GameState {
  const r = essai(g, actorId, action);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
/** Le message de refus, ou « accepté ». */
const refus = (g: GameState, actorId: string, action: object): string => {
  const r = essai(g, actorId, action);
  return r.ok ? "accepté" : r.error;
};
function vraie(name: string): CardData {
  const c = lot.cartes.map((x) => (x as unknown as { carte: CardData }).carte).find((x) => x.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return c;
}
const ours = (name = "Ours", extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, colors: ["G"], power: "2", toughness: "2", ...extra });
const sort = (name: string, oracleText: string, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Instant", manaCost: "{0}", manaValue: 0, colors: [], oracleText, ...extra });
const foret = fakeCard("Forest", { typeLine: "Basic Land — Forest", manaCost: "", manaValue: 0, oracleText: "({T}: Add {G}.)" });
const carte = (id: string) => ({ kind: "card" as const, id });
const joueur = (id: string) => ({ kind: "player" as const, id });

function enMain(g: GameState, p: string, card: CardData, n = 0): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[p]!.zones.hand[n]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  return [g, id];
}
function pose(g: GameState, p: string, card: CardData): [GameState, string] {
  let id: string;
  [g, id] = enMain(g, p, card);
  g = act(g, p, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  g.cards[id]!.enteredTurn = -1;
  return [g, id];
}
function mana(g: GameState, p: string, pool: string): GameState {
  for (const m of pool) g = act(g, p, { type: "adjustMana", mana: m as ManaType, delta: 1 });
  return g;
}
const debut = (n = 2) => act(newTestGame(n), "p1", { type: "nextStep", to: "main1" });
const zone = (g: GameState, id: string) => g.cards[id]?.zone;
type Choix = (quoi: string, options: ReplacementOption[]) => string | undefined;
function questions(g: GameState, choix: Choix = () => undefined, vues: string[] = []): GameState {
  while (g.replacementChoice) {
    const q = g.replacementChoice;
    vues.push(q.what);
    g = act(g, q.playerId, { type: "chooseReplacement", optionId: choix(q.what, q.options) ?? q.recommended });
  }
  return g;
}
function resoudre(g: GameState): GameState {
  for (let i = 0; i < 60; i++) {
    g = questions(g);
    if (!g.priority || g.stack.length === 0) return g;
    g = act(g, g.priority.playerId, { type: "passPriority" });
  }
  throw new Error("La pile ne se vide pas");
}
const lancer = (id: string, extra: object = {}) => ({ type: "castSpell", cardId: id, ...extra });

describe("interdictions faites aux joueurs (101.2)", () => {
  it("Rule of Law : un seul sort par tour, celui lancé avant son arrivée compris", () => {
    let g = debut();
    let a: string, b: string;
    [g, a] = enMain(g, "p1", ours("A"), 0);
    [g, b] = enMain(g, "p1", ours("B"), 1);
    g = resoudre(act(mana(g, "p1", "GGGG"), "p1", lancer(a)));
    // Posée depuis la dernière carte de la main de p2 : la main de p1 ne bouge pas.
    [g] = pose(g, "p2", vraie("Rule of Law"));
    expect(refus(g, "p1", lancer(b))).toMatch(/Rule of Law : tu ne peux pas lancer plus de 1 sort par tour/);
  });
  it("Deafening Silence : seuls les sorts non-créature sont comptés", () => {
    let g = debut();
    let a: string, b: string, c: string;
    [g] = pose(g, "p2", vraie("Deafening Silence"));
    [g, a] = enMain(g, "p1", sort("A", "You gain 1 life."), 0);
    [g, b] = enMain(g, "p1", sort("B", "You gain 1 life."), 1);
    [g, c] = enMain(g, "p1", ours("C"), 2);
    g = resoudre(act(mana(g, "p1", "GG"), "p1", lancer(a)));
    expect(refus(g, "p1", lancer(b))).toMatch(/Deafening Silence/);
    expect(refus(g, "p1", lancer(c))).toBe("accepté");
  });
  it("Lavinia, Azorius Renegade : la valeur de mana est comparée aux terrains de l'adversaire ; son contrôleur est libre", () => {
    let g = debut();
    let a: string, moi: string;
    [g] = pose(g, "p2", vraie("Lavinia, Azorius Renegade"));
    [g] = pose(g, "p1", foret);
    const gros = sort("Gros", "You gain 1 life.", { manaCost: "{2}", manaValue: 2 });
    [g, a] = enMain(g, "p1", gros);
    [g, moi] = enMain(g, "p2", gros);
    g = mana(mana(g, "p1", "CC"), "p2", "CC");
    expect(refus(g, "p1", lancer(a))).toMatch(/Lavinia/);
    let deux: GameState;
    [deux] = pose(g, "p1", foret);
    [deux, a] = enMain(deux, "p1", gros);
    expect(refus(deux, "p1", lancer(a))).toBe("accepté");
    expect(refus(g, "p2", lancer(moi))).not.toMatch(/Lavinia/);
  });
  it("Reflector Mage : le propriétaire ne relance pas une carte de ce nom avant mon prochain tour", () => {
    let g = debut();
    let mage: string, cible: string;
    [g, cible] = pose(g, "p2", ours("Ours banni", { manaCost: "{0}", manaValue: 0, oracleText: "Flash" }));
    let autre: string;
    [g, autre] = enMain(g, "p2", ours("Autre ours", { manaCost: "{0}", manaValue: 0, oracleText: "Flash" }), 0);
    [g, mage] = enMain(g, "p1", vraie("Reflector Mage"));
    g = act(mana(g, "p1", "WUC"), "p1", lancer(mage));
    for (let i = 0; i < 10 && g.stack.length > 0; i++) {
      const vise = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.needsTargets);
      if (vise) g = act(g, "p1", { type: "chooseTargets", cardId: vise.instanceId, targets: [carte(cible)] });
      else g = act(g, g.priority!.playerId, { type: "passPriority" });
    }
    expect(zone(g, cible)).toBe("hand");
    g = endTurn(g, "p1");
    g = act(questions(g), "p2", { type: "nextStep", to: "main1" });
    expect(refus(g, "p2", lancer(cible))).toMatch(/nommé « Ours banni »/);
    expect(refus(g, "p2", lancer(autre))).toBe("accepté");
    g = endTurn(g, "p2");
    expect(g.turn.activePlayerId).toBe("p1");
    expect(g.interdictions).toBeUndefined();
  });
  it("Turf Wound : pas de terrain ce tour, même par une action de jeu", () => {
    let g = debut();
    let sortilege: string, terrain: string;
    [g, sortilege] = enMain(g, "p1", { ...vraie("Turf Wound"), manaCost: "{0}" }, 0);
    [g, terrain] = enMain(g, "p1", foret, 1);
    g = resoudre(act(g, "p1", lancer(sortilege, { targets: [joueur("p1")] })));
    expect(refus(g, "p1", { type: "playLand", cardId: terrain })).not.toBe("accepté");
  });
  it("Stigma Lasher : le joueur blessé ne gagne plus de points de vie de la partie", () => {
    let g = debut();
    let id: string;
    [g, id] = pose(g, "p1", vraie("Stigma Lasher"));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: id, defender: "p2" }] });
    for (let i = 0; i < 20 && !g.interdictions; i++) {
      if (g.priority) g = act(g, g.priority.playerId, { type: "passPriority" });
      else g = act(g, "p1", { type: "nextStep" });
    }
    expect(g.interdictions).toMatchObject([{ playerId: "p2", duree: { type: "partie" } }]);
    g = endTurn(resoudre(g), "p1");
    let soin: string;
    g = act(questions(g), "p2", { type: "nextStep", to: "main1" });
    [g, soin] = enMain(g, "p2", sort("Soin", "You gain 5 life."));
    const pv = g.players.p2!.life;
    g = resoudre(act(g, "p2", lancer(soin)));
    expect(g.players.p2!.life).toBe(pv);
  });
  it("Hand to Hand : les capacités de mana restent permises pendant le combat, les éphémères non", () => {
    let g = debut();
    let f: string, e: string;
    [g] = pose(g, "p2", vraie("Hand to Hand"));
    [g, f] = pose(g, "p1", foret);
    [g, e] = enMain(g, "p1", sort("Éclair", "You gain 1 life."));
    expect(refus(g, "p1", lancer(e))).toBe("accepté");
    g = act(g, "p1", { type: "nextStep", to: "beginCombat" });
    expect(refus(g, "p1", lancer(e))).toMatch(/Hand to Hand/);
    expect(refus(g, "p1", { type: "tapForMana", cardId: f })).toBe("accepté");
  });
  it("lecture : un morceau non lu fait renoncer à toute la phrase", () => {
    expect(lireInterdits("play lands or cast spells from your hand")).toEqual([
      { quoi: "terrain", deLaMain: true },
      { quoi: "lancer", sort: { classes: [], zones: ["hand"] } },
    ]);
    expect(lireInterdits("cast spells or sing")).toBeNull();
  });
});

describe("ce que des objets ne peuvent pas subir (101.2)", () => {
  const tuer = (couleur: string) => sort(`Mort ${couleur}`, "Destroy target creature.", { colors: [couleur] });
  it("Karplusan Strider : ni les sorts bleus ni les noirs ne la ciblent, les rouges si", () => {
    let g = debut();
    let id: string, u: string, r: string;
    [g, id] = pose(g, "p2", vraie("Karplusan Strider"));
    [g, u] = enMain(g, "p1", tuer("U"), 0);
    [g, r] = enMain(g, "p1", tuer("R"), 1);
    expect(refus(g, "p1", lancer(u, { targets: [carte(id)] }))).not.toBe("accepté");
    expect(refus(g, "p1", lancer(r, { targets: [carte(id)] }))).toBe("accepté");
  });
  it("Shanna, Sisay's Legacy : seules les capacités des adversaires sont visées, pas leurs sorts", () => {
    let g = debut();
    let id: string, u: string, tireur: string;
    [g, id] = pose(g, "p2", vraie("Shanna, Sisay's Legacy"));
    [g, tireur] = pose(g, "p1", ours("Tireur", { oracleText: "{0}: Tap target creature." }));
    [g, u] = enMain(g, "p1", tuer("U"));
    expect(refus(g, "p1", { type: "activateAbility", cardId: tireur, index: 0, targets: [carte(id)] })).not.toBe("accepté");
    expect(refus(g, "p1", { type: "activateAbility", cardId: tireur, index: 0, targets: [carte(tireur)] })).toBe("accepté");
    expect(refus(g, "p1", lancer(u, { targets: [carte(id)] }))).toBe("accepté");
  });
  it("Root Sliver et Gaea's Herald : le sort n'est pas contrecarré", () => {
    let g = debut();
    let ours1: string, contre: string;
    [g] = pose(g, "p2", vraie("Gaea's Herald"));
    [g, ours1] = enMain(g, "p1", ours("Protégé", { manaCost: "{0}" }), 0);
    [g, contre] = enMain(g, "p1", sort("Contresort", "Counter target spell."), 1);
    g = act(g, "p1", lancer(ours1));
    g = resoudre(act(g, "p1", lancer(contre, { targets: [carte(ours1)] })));
    expect(zone(g, ours1)).toBe("battlefield");
  });
  it("Vexing Shusher : le sort visé ne peut plus être contrecarré", () => {
    let g = debut();
    let sh: string, s: string, contre: string;
    [g, sh] = pose(g, "p1", vraie("Vexing Shusher"));
    [g, s] = enMain(g, "p1", ours("Protégé", { manaCost: "{0}" }), 0);
    [g, contre] = enMain(g, "p1", sort("Contresort", "Counter target spell."), 1);
    g = act(mana(g, "p1", "G"), "p1", lancer(s));
    const nu = resoudre(act(g, "p1", lancer(contre, { targets: [carte(s)] })));
    expect(zone(nu, s)).toBe("graveyard");
    g = act(g, "p1", { type: "activateAbility", cardId: sh, index: 0, targets: [carte(s)] });
    for (let i = 0; i < 2; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(g.stack).toEqual([s]);
    g = resoudre(act(g, "p1", lancer(contre, { targets: [carte(s)] })));
    expect(zone(g, s)).toBe("battlefield");
  });
  it("Tatterkite : aucun marqueur", () => {
    let g = debut();
    let id: string, s: string;
    [g, id] = pose(g, "p1", vraie("Tatterkite"));
    [g, s] = enMain(g, "p1", sort("Croissance", "Put a +1/+1 counter on target creature."));
    g = resoudre(act(g, "p1", lancer(s, { targets: [carte(id)] })));
    expect(g.cards[id]!.counters["+1/+1"] ?? 0).toBe(0);
  });
  it("Damping Matrix : pas de capacité activée de créature, sauf de mana", () => {
    let g = debut();
    let tireur: string, elfe: string;
    [g] = pose(g, "p2", vraie("Damping Matrix"));
    [g, tireur] = pose(g, "p1", ours("Tireur", { oracleText: "{0}: You gain 1 life." }));
    [g, elfe] = pose(g, "p1", ours("Elfe", { oracleText: "{T}: Add {G}." }));
    expect(refus(g, "p1", { type: "activateAbility", cardId: tireur, index: 0 })).not.toBe("accepté");
    expect(refus(g, "p1", { type: "tapForMana", cardId: elfe })).toBe("accepté");
  });
  it("Platinum Emperion : le total de points de vie ne bouge pas", () => {
    let g = debut();
    let s: string;
    [g] = pose(g, "p2", vraie("Platinum Emperion"));
    [g, s] = enMain(g, "p1", sort("Foudre", "~ deals 3 damage to target player.".replace("~", "Foudre")));
    const pv = g.players.p2!.life;
    g = resoudre(act(g, "p1", lancer(s, { targets: [joueur("p2")] })));
    expect(g.players.p2!.life).toBe(pv);
  });
  it("Smoke : à l'étape de dégagement, le joueur choisit la seule créature qu'il dégage (502.3)", () => {
    let g = debut();
    const ids: string[] = [];
    [g] = pose(g, "p2", vraie("Smoke"));
    for (const n of ["A", "B", "C"]) {
      let id: string;
      [g, id] = pose(g, "p2", ours(n));
      ids.push(id);
    }
    g = structuredClone(g);
    for (const id of ids) g.cards[id]!.tapped = true;
    const vues: string[] = [];
    g = questions(endTurn(g, "p1"), (_, o) => o.find((x) => x.id.includes(ids[1]!) || x.label.startsWith("B"))?.id, vues);
    expect(vues.filter((v) => /Étape de dégagement/.test(v))).toHaveLength(1);
    expect(ids.map((id) => !!g.cards[id]!.tapped)).toEqual([true, false, true]);
  });
  it("Static Orb : deux permanents, deux questions", () => {
    let g = debut();
    const ids: string[] = [];
    [g] = pose(g, "p1", vraie("Static Orb"));
    for (const n of ["A", "B", "C"]) {
      let id: string;
      [g, id] = pose(g, "p2", ours(n));
      ids.push(id);
    }
    g = structuredClone(g);
    for (const id of ids) g.cards[id]!.tapped = true;
    const vues: string[] = [];
    g = questions(endTurn(g, "p1"), undefined, vues);
    expect(vues.filter((v) => /Étape de dégagement/.test(v))).toHaveLength(2);
    expect(ids.filter((id) => g.cards[id]!.tapped)).toHaveLength(1);
  });
  it("lecture et libellés français", () => {
    const k = interditObjetKeyword("can't be the targets of blue spells or abilities from blue sources")!;
    expect(k).toBe("can't be the target of blue spells or abilities from blue sources");
    expect(interditObjetFr(k)).toBe("Ne peut pas être la cible des sorts bleus ou des capacités de sources bleues");
    expect(interditObjetKeyword("can't be the target of silly spells")).toBeNull();
  });
});
