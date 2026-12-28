import { describe, expect, it } from "vitest";
import { colorsOf, hasKeyword, protectedFromObject } from "../src/combat.js";
import { isLegalTarget } from "../src/effects.js";
import { stateOf } from "../src/statics-comptage.js";
import { stateTypeLine } from "../src/layers.js";
import { cardManaOptions } from "../src/reducer-mana.js";
import type { Target } from "../src/effects-types.js";
import type { CardData, GameState } from "../src/types.js";
import { parsePermanentAbilities } from "../src/triggers.js";
import { fakeCard, newTestGame, advanceUntil } from "./helpers.js";
import { applyAction, type GameAction } from "./preparation.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

function refuse(g: GameState, actorId: string, action: GameAction): string {
  const r = applyAction(g, { actorId, action });
  if (r.ok) throw new Error("L'action aurait dû être refusée");
  return r.error;
}

/** Met une carte de la main du joueur sur le champ de bataille (sans mal d'invocation, sans capacité d'arrivée en attente). */
function put(g: GameState, playerId: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...card, id: g.cards[id]!.cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  g = structuredClone(g);
  delete g.cards[id]!.summoningSick;
  g.cards[id]!.tapped = false;
  return [g, id];
}

function resolveAll(g: GameState): GameState {
  for (let i = 0; i < 100 && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

/** Une Aura du joueur attachée à ce permanent. */
function aura(g: GameState, playerId: string, name: string, oracleText: string, hote: string, chosenType?: string): [GameState, string] {
  let id: string;
  [g, id] = put(g, playerId, fakeCard(name, { typeLine: "Enchantment — Aura", oracleText }));
  g = act(g, playerId, { type: "attach", cardId: id, targetId: hote });
  g = structuredClone(g);
  if (chosenType) g.cards[id]!.chosenType = chosenType;
  return [g, id];
}

const debut = () => act(newTestGame(3), "p1", { type: "nextStep", to: "main1" });
const creature = (name: string, power: number, toughness: number, extra: Partial<CardData> = {}) => fakeCard(name, { typeLine: "Creature — Bear", power: String(power), toughness: String(toughness), oracleText: "", ...extra });
const terrain = (name: string, lettre: string) => fakeCard(name, { typeLine: `Basic Land — ${name}`, oracleText: `({T}: Add {${lettre}}.)` });
const NON_BASIQUE = fakeCard("Reliquary Tower", { typeLine: "Land", oracleText: "You have no maximum hand size.\n{T}: Add {C}." });
const types = (g: GameState, id: string) => stateTypeLine(stateOf(g, g.cards[id]!));
const force = (g: GameState, id: string) => [stateOf(g, g.cards[id]!).power, stateOf(g, g.cards[id]!).toughness];
const carte = (id: string): Target => ({ kind: "card", id });
/** Active la seule capacité de l'Aura et la résout. */
const active = (g: GameState, id: string, plus: object = {}, joueur = "p1", index = 0) => resolveAll(act(g, joueur, { type: "activateAbility", cardId: id, index, ...plus }));

describe("Ce que l'Aura dit de son hôte", () => {
  it("Spreading Seas : le terrain est une Île, perd ses capacités et ses autres types de terrain (305.7)", () => {
    let g = debut();
    let t: string;
    [g, t] = put(g, "p2", NON_BASIQUE);
    [g] = aura(g, "p1", "Spreading Seas", "Enchant land\nWhen this Aura enters, draw a card.\nEnchanted land is an Island.", t);
    expect(types(g, t)).toMatch(/^Land — Island$/);
    expect(cardManaOptions(g, g.cards[t]!)).toEqual([["U"]]);
  });

  it("Song of the Dryads : l'hôte n'est plus une créature, seulement un terrain Forêt incolore (205.1a)", () => {
    let g = debut();
    let c: string;
    [g, c] = put(g, "p2", creature("Colosse", 7, 7, { colors: ["R"], oracleText: "Flying" }));
    [g] = aura(g, "p1", "Song of the Dryads", "Enchant permanent\nEnchanted permanent is a colorless Forest land.", c);
    expect(types(g, c)).toMatch(/^Land — Forest$/);
    expect(colorsOf(g, g.cards[c]!)).toEqual([]);
    expect(cardManaOptions(g, g.cards[c]!)).toEqual([["G"]]);
    expect(hasKeyword(g, g.cards[c]!, "Flying")).toBe(false);
  });

  it("Vastwood Zendikon : le terrain devient une créature 6/4 et reste un terrain (205.1b)", () => {
    let g = debut();
    let t: string;
    [g, t] = put(g, "p1", terrain("Forest", "G"));
    [g] = aura(g, "p1", "Vastwood Zendikon", "Enchant land\nEnchanted land is a 6/4 green Elemental creature. It's still a land.\nWhen enchanted land dies, return that card to its owner's hand.", t);
    expect(types(g, t)).toMatch(/Land/);
    expect(types(g, t)).toMatch(/Creature/);
    expect(types(g, t)).toMatch(/Forest/);
    expect(force(g, t)).toEqual([6, 4]);
    expect(colorsOf(g, g.cards[t]!)).toEqual(["G"]);
    expect(cardManaOptions(g, g.cards[t]!)).toEqual([["G"]]);
  });

  it("Pentarch Ward : protection contre la couleur choisie, l'Aura de cette couleur reste (702.16n)", () => {
    let g = debut();
    let c: string, a: string, rouge: string, bleue: string;
    [g, c] = put(g, "p1", creature("Ours", 2, 2));
    [g, rouge] = put(g, "p2", creature("Gobelin", 1, 1, { colors: ["R"], manaCost: "{R}" }));
    [g, bleue] = put(g, "p2", creature("Ondin", 1, 1, { colors: ["U"], manaCost: "{U}" }));
    [g, a] = aura(g, "p1", "Pentarch Ward", "Enchant creature\nAs this Aura enters, choose a color.\nWhen this Aura enters, draw a card.\nEnchanted creature has protection from the chosen color. This effect doesn't remove this Aura.", c, "R");
    g = structuredClone(g);
    g.cardData[g.cards[a]!.cardId]!.colors = ["R"];
    expect(protectedFromObject(g, g.cards[c]!, g.cards[rouge]!)).toBeTruthy();
    expect(protectedFromObject(g, g.cards[c]!, g.cards[bleue]!)).toBeFalsy();
    g = resolveAll(act(g, "p1", { type: "passPriority" }));
    expect(g.cards[a]!.attachedTo).toBe(c);
  });
});

describe("« enchanted creature » dans une capacité de l'Aura", () => {
  const WINGS = "Enchant creature\nEnchanted creature has flying.\nSacrifice this Aura: Return enchanted creature to its owner's hand.";

  it("Phantom Wings : l'Aura sacrifiée se souvient de son hôte (608.2h)", () => {
    let g = debut();
    let c: string, a: string;
    [g, c] = put(g, "p2", creature("Ours", 2, 2));
    [g, a] = aura(g, "p1", "Phantom Wings", WINGS, c);
    g = active(g, a);
    expect(g.cards[a]!.zone).toBe("graveyard");
    expect(g.cards[c]!.zone).toBe("hand");
    expect(g.players["p2"]!.zones.hand).toContain(c);
  });

  it("Phantom Wings : l'hôte parti entre-temps est un nouvel objet, il ne bouge plus (400.7)", () => {
    let g = debut();
    let c: string, a: string;
    [g, c] = put(g, "p2", creature("Ours", 2, 2));
    [g, a] = aura(g, "p1", "Phantom Wings", WINGS, c);
    g = act(g, "p1", { type: "activateAbility", cardId: a, index: 0 });
    g = act(g, "p2", { type: "moveCard", cardId: c, to: "graveyard", force: true });
    g = act(g, "p2", { type: "moveCard", cardId: c, to: "battlefield", force: true });
    g = resolveAll(g);
    expect(g.cards[c]!.zone).toBe("battlefield");
  });

  it("Dark Privilege : régénère l'hôte, pas la créature sacrifiée", () => {
    let g = debut();
    let c: string, a: string, autre: string;
    [g, c] = put(g, "p1", creature("Ours", 2, 2));
    [g, autre] = put(g, "p1", creature("Rat", 1, 1));
    [g, a] = aura(g, "p1", "Dark Privilege", "Enchant creature\nEnchanted creature gets +1/+1.\nSacrifice a creature: Regenerate enchanted creature.", c);
    g = active(g, a, { sacrifice: autre });
    expect(g.cards[autre]!.zone).toBe("graveyard");
    expect(g.cards[c]!.regenerationShield).toBeTruthy();
  });

  it("Dizzying Gaze : la créature est la source des blessures, pas l'Aura", () => {
    let g = debut();
    let c: string, a: string, oiseau: string;
    [g, c] = put(g, "p1", creature("Ours", 2, 2));
    [g, oiseau] = put(g, "p2", creature("Oiseau", 1, 3, { oracleText: "Flying" }));
    [g, a] = aura(g, "p1", "Dizzying Gaze", "Enchant creature you control\nSacrifice this Aura: Enchanted creature deals 1 damage to target creature with flying.", c);
    g = active(g, a, { targets: [carte(oiseau)] });
    expect(g.cards[oiseau]!.damage).toBe(1);
    expect(g.cards[oiseau]!.damagedBy).toEqual([c]);
  });

  it("Reality Acid : le contrôleur du permanent le sacrifie quand l'Aura quitte le champ de bataille", () => {
    let g = debut();
    let c: string, a: string;
    [g, c] = put(g, "p2", creature("Ours", 2, 2, { oracleText: "Indestructible" }));
    [g, a] = aura(g, "p1", "Reality Acid", "Enchant permanent\nVanishing 3\nWhen this Aura leaves the battlefield, enchanted permanent's controller sacrifices it.", c);
    g = resolveAll(act(g, "p1", { type: "moveCard", cardId: a, to: "hand", force: true }));
    expect(g.cards[c]!.zone).toBe("graveyard");
  });

  it("une capacité qui vise d'abord autre chose n'est pas relue sur l'hôte (Krovikan Plague)", () => {
    const TEXTE = "Enchant non-Wall creature you control\nTap enchanted creature: This Aura deals 1 damage to any target. Put a -0/-1 counter on enchanted creature. Activate only if enchanted creature is untapped.";
    expect(parsePermanentAbilities(TEXTE, "Krovikan Plague", "Enchantment — Aura").activated[0]!.effects.hote).toBeUndefined();
  });
});

describe("Coûts payés avec l'hôte, attache et sujets enchantés", () => {
  it("Earthlore : engage le terrain enchanté, aucun autre", () => {
    let g = debut();
    let t: string, autre: string, a: string, c: string;
    [g, t] = put(g, "p1", terrain("Forest", "G"));
    [g, autre] = put(g, "p1", terrain("Forest", "G"));
    [g, c] = put(g, "p1", creature("Ours", 2, 2));
    [g, a] = aura(g, "p1", "Aura de terre", "Enchant land you control\nTap enchanted land: Target creature gets +1/+2 until end of turn. Activate only if enchanted land is untapped.", t);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: a, index: 0, tap: [autre], targets: [carte(c)] })).toMatch(/engager/);
    // Le choix proposé à l'écran (`isLegalTarget`) ne montre que l'hôte.
    const cout = parsePermanentAbilities("Tap enchanted land: Draw a card.", "Aura de terre", "Enchantment — Aura").activated[0]!.cost.tapOthers!;
    const proposes = [t, autre].filter((id) => isLegalTarget(g, { label: "terrain", permanent: cout.filter, choice: true }, carte(id), "p1", a));
    expect(proposes).toEqual([t]);
    g = active(g, a, { tap: [t], targets: [carte(c)] });
    expect(g.cards[t]!.tapped).toBe(true);
    expect(force(g, c)).toEqual([3, 4]);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: a, index: 0, tap: [t], targets: [carte(c)] })).toBeTruthy();
  });

  it("Betrothed of Fire : sacrifie la créature enchantée, aucune autre ; celle d'un adversaire ne peut pas payer (701.21a)", () => {
    const TEXTE = "Enchant creature\nSacrifice enchanted creature: Creatures you control get +2/+0 until end of turn.";
    let g = debut();
    let c: string, autre: string, adverse: string, a: string;
    [g, c] = put(g, "p1", creature("Ours", 2, 2));
    [g, autre] = put(g, "p1", creature("Loup", 2, 2));
    [g, adverse] = put(g, "p2", creature("Rat", 1, 1));
    [g, a] = aura(g, "p1", "Betrothed of Fire", TEXTE, c);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: a, index: 0, sacrifice: autre })).toMatch(/sacrifier/);
    const g2 = act(g, "p1", { type: "attach", cardId: a, targetId: adverse });
    expect(refuse(g2, "p1", { type: "activateAbility", cardId: a, index: 0, sacrifice: adverse })).toMatch(/sacrifier/);
    g = active(g, a, { sacrifice: c });
    expect(g.cards[c]!.zone).toBe("graveyard");
    expect(force(g, autre)).toEqual([4, 2]);
  });

  it("Kjeldoran Pride : s'attache à une autre créature que son hôte", () => {
    let g = debut();
    let c: string, autre: string, a: string;
    [g, c] = put(g, "p1", creature("Ours", 2, 2));
    [g, autre] = put(g, "p2", creature("Loup", 2, 2));
    [g, a] = aura(g, "p1", "Kjeldoran Pride", "Enchant creature\nEnchanted creature gets +1/+2.\n{0}: Attach this Aura to target creature other than enchanted creature.", c);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: a, index: 0, targets: [carte(c)] })).toBeTruthy();
    g = active(g, a, { targets: [carte(autre)] });
    expect(g.cards[a]!.attachedTo).toBe(autre);
    expect(force(g, autre)).toEqual([3, 4]);
    expect(force(g, c)).toEqual([2, 2]);
  });

  it("une Aura ne s'attache pas à ce qu'elle ne peut pas enchanter (701.3b)", () => {
    let g = debut();
    let c: string, autre: string, a: string;
    [g, c] = put(g, "p1", creature("Ours", 2, 2));
    [g, autre] = put(g, "p2", creature("Loup", 2, 2));
    [g, a] = aura(g, "p1", "Aura fidèle", "Enchant creature you control\n{0}: Attach this Aura to target creature.", c);
    g = active(g, a, { targets: [carte(autre)] });
    expect(g.cards[a]!.attachedTo).toBe(c);
  });

  it("Ramses Overdark : ne vise qu'une créature qui porte une Aura", () => {
    let g = debut();
    let r: string, c: string, nue: string;
    [g, r] = put(g, "p1", creature("Ramses Overdark", 4, 3, { typeLine: "Legendary Creature — Human Assassin", oracleText: "{T}: Destroy target enchanted creature." }));
    [g, c] = put(g, "p2", creature("Ours", 2, 2));
    [g, nue] = put(g, "p2", creature("Loup", 2, 2));
    [g] = aura(g, "p2", "Aura simple", "Enchant creature\nEnchanted creature gets +1/+1.", c);
    expect(refuse(g, "p1", { type: "activateAbility", cardId: r, index: 0, targets: [carte(nue)] })).toBeTruthy();
    g = active(g, r, { targets: [carte(c)] });
    expect(g.cards[c]!.zone).toBe("graveyard");
  });

  it("Curse of Death's Hold : seulement les créatures du joueur ensorcelé", () => {
    let g = debut();
    let c2: string, c3: string, c1: string, a: string;
    [g, c1] = put(g, "p1", creature("Ours", 2, 2));
    [g, c2] = put(g, "p2", creature("Loup", 2, 2));
    [g, c3] = put(g, "p3", creature("Lion", 2, 2));
    [g, a] = put(g, "p1", fakeCard("Curse of Death's Hold", { typeLine: "Enchantment — Aura Curse", oracleText: "Enchant player\nCreatures enchanted player controls get -1/-1." }));
    g = structuredClone(g);
    g.cards[a]!.zone = "battlefield";
    g.cards[a]!.attachedPlayer = "p2";
    expect([force(g, c1), force(g, c2), force(g, c3)]).toEqual([[2, 2], [1, 1], [2, 2]]);
  });

  it("Calix, Ellivere : un déclenchement par créature enchantée ou par la source, aucun pour les autres", () => {
    let g = debut();
    let calix: string, c: string, nue: string;
    [g, calix] = put(g, "p1", creature("Ellivere", 4, 4, { oracleText: "Whenever Ellivere or an enchanted creature you control deals combat damage to a player, draw a card." }));
    [g, c] = put(g, "p1", creature("Ours", 2, 2));
    [g, nue] = put(g, "p1", creature("Loup", 2, 2));
    [g] = aura(g, "p1", "Aura simple", "Enchant creature\nEnchanted creature gets +1/+1.", c);
    const main = g.players["p1"]!.zones.hand.length;
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [calix, c, nue].map((cardId) => ({ cardId, defender: "p2" })) });
    g = advanceUntil(g, (x) => x.turn.step === "main2");
    expect(g.players["p1"]!.zones.hand.length).toBe(main + 2);
  });
});
