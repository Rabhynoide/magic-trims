// Restrictions de combat données par une Aura, un Équipement, un groupe ou un effet (508.1c, 509.1b) : `restrictions-combat.ts`,
// statiques `groupRestriction` et `ignoreLandwalk`, durée « this combat » (511.3), « can't attack you » et les planeswalkers.
import { describe, expect, it } from "vitest";
import { applyAction } from "./preparation.js";
import type { GameAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { hasKeyword } from "../src/combat.js";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { endCombatEffects } from "../src/layers.js";
import { lireRestriction, restrictionFr, restrictionKeyword } from "../src/restrictions-combat.js";
import { fakeCard, newTestGame } from "./helpers.js";

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function put(g: GameState, playerId: string, card: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[playerId]!.zones.hand[0]!;
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  g = act(g, playerId, { type: "moveCard", cardId: id, to: "battlefield", force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
const mk = (name: string, force = 2, oracle = "", extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Bear", power: String(force), toughness: "4", oracleText: oracle, keywords: [], ...extra });
const vol = (name: string) => mk(name, 2, "Flying", { keywords: ["Flying"] });
const enchantement = (name: string, oracle: string, typeLine = "Enchantment") => fakeCard(name, { typeLine, oracleText: oracle, keywords: [] });

interface Table { attaquant: CardData; bloqueurs: CardData[]; aura?: string; auraBloqueur?: string; p1?: CardData[]; p2?: CardData[] }
/** L'erreur du blocage de l'attaquant de p1 par ces bloqueurs de p2, ou null s'il passe. */
function bloquer(t: Table): string | null {
  let g = newTestGame(2);
  let a: string;
  let x: string;
  [g, a] = put(g, "p1", t.attaquant);
  const ids: string[] = [];
  for (const b of t.bloqueurs) {
    [g, x] = put(g, "p2", b);
    ids.push(x);
  }
  for (const [texte, cible] of [[t.aura, a], [t.auraBloqueur, ids[0]!]] as const)
    if (texte) {
      [g, x] = put(g, "p1", enchantement("Aura", `Enchant creature\n${texte}`, "Enchantment — Aura"));
      g = act(g, "p1", { type: "attach", cardId: x, targetId: cible });
    }
  for (const c of t.p1 ?? []) [g] = put(g, "p1", c);
  for (const c of t.p2 ?? []) [g] = put(g, "p2", c);
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2" }] });
  g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
  const r = applyAction(g, { actorId: "p2", action: { type: "declareBlockers", blocks: ids.map((cardId) => ({ cardId, attackerId: a })) } });
  return r.ok ? null : r.error;
}
/** L'erreur de l'attaque, ou null. `prep` ajuste la partie avant l'attaque ; `cible` : permanent attaqué. */
function attaquer(attaquant: CardData, autres: { p1?: CardData[]; p2?: CardData[] } = {}, prep?: (g: GameState) => void, permanent = false): string | null {
  let g = newTestGame(2);
  let a: string;
  let dernier = "";
  [g, a] = put(g, "p1", attaquant);
  for (const c of autres.p1 ?? []) [g] = put(g, "p1", c);
  for (const c of autres.p2 ?? []) [g, dernier] = put(g, "p2", c);
  g = structuredClone(g);
  prep?.(g);
  g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
  const r = applyAction(g, { actorId: "p1", action: { type: "declareAttackers", attackers: [{ cardId: a, defender: "p2", ...(permanent ? { permanent: dernier } : {}) }] } });
  return r.ok ? null : r.error;
}

describe("Restrictions données à une créature (509.1b)", () => {
  it("Kithkin Armor : pas de blocage par une force 3 ou plus", () => {
    const aura = "Enchanted creature can't be blocked by creatures with power 3 or greater.";
    expect(bloquer({ attaquant: mk("A"), bloqueurs: [mk("B", 3)], aura })).not.toBeNull();
    expect(bloquer({ attaquant: mk("A"), bloqueurs: [mk("B", 2)], aura })).toBeNull();
  });
  it("Seeker : bloquée seulement par des créatures-artefacts ou blanches", () => {
    const aura = "Enchanted creature can't be blocked except by artifact creatures and/or white creatures.";
    expect(bloquer({ attaquant: mk("A"), bloqueurs: [mk("B")], aura })).not.toBeNull();
    expect(bloquer({ attaquant: mk("A"), bloqueurs: [mk("B", 2, "", { colors: ["W"] })], aura })).toBeNull();
    expect(bloquer({ attaquant: mk("A"), bloqueurs: [mk("B", 2, "", { typeLine: "Artifact Creature — Golem" })], aura })).toBeNull();
  });
  it("Alpha Authority : pas plus d'un bloqueur", () => {
    const aura = "Enchanted creature has hexproof and can't be blocked by more than one creature.";
    expect(bloquer({ attaquant: mk("A"), bloqueurs: [mk("B"), mk("C")], aura })).not.toBeNull();
    expect(bloquer({ attaquant: mk("A"), bloqueurs: [mk("B")], aura })).toBeNull();
  });
  it("Stratus Walk : la créature enchantée ne bloque que le vol", () => {
    const auraBloqueur = "Enchanted creature can block only creatures with flying.";
    expect(bloquer({ attaquant: mk("A"), bloqueurs: [vol("B")], auraBloqueur })).not.toBeNull();
    expect(bloquer({ attaquant: vol("A"), bloqueurs: [vol("B")], auraBloqueur })).toBeNull();
  });
  it("Aether Web : bloque l'ombre comme si l'attaquant ne l'avait pas (702.28b)", () => {
    const ombre = mk("A", 2, "Shadow", { keywords: ["Shadow"] });
    expect(bloquer({ attaquant: ombre, bloqueurs: [mk("B")] })).not.toBeNull();
    expect(bloquer({ attaquant: ombre, bloqueurs: [mk("B")], auraBloqueur: "Enchanted creature gets +1/+1, has reach, and can block creatures with shadow as though they didn't have shadow." })).toBeNull();
  });
});

describe("Restrictions de groupe, évaluées au combat", () => {
  it("Bedlam : aucune créature ne bloque", () => {
    expect(bloquer({ attaquant: mk("A"), bloqueurs: [mk("B")], p1: [enchantement("Bedlam", "Creatures can't block.")] })).not.toBeNull();
  });
  it("Dense Canopy : le vol ne bloque que le vol, les autres bloquent normalement", () => {
    const p1 = [enchantement("Dense Canopy", "Creatures with flying can block only creatures with flying.")];
    expect(bloquer({ attaquant: mk("A"), bloqueurs: [vol("B")], p1 })).not.toBeNull();
    expect(bloquer({ attaquant: mk("A"), bloqueurs: [mk("B")], p1 })).toBeNull();
  });
  it("Tetsuko : force ou endurance de 1 ou moins, imblocable", () => {
    const p1 = [enchantement("Tetsuko", "Creatures you control with power or toughness 1 or less can't be blocked.")];
    expect(bloquer({ attaquant: mk("A", 1), bloqueurs: [mk("B")], p1 })).not.toBeNull();
    expect(bloquer({ attaquant: mk("A", 2), bloqueurs: [mk("B")], p1 })).toBeNull();
  });
  it("Undertow : la traversée d'îles n'empêche plus le blocage (702.14c)", () => {
    const attaquant = mk("A", 2, "Islandwalk", { keywords: ["Islandwalk", "Landwalk"] });
    const p2 = [fakeCard("Island", { typeLine: "Basic Land — Island", oracleText: "" })];
    expect(bloquer({ attaquant, bloqueurs: [mk("B")], p2 })).not.toBeNull();
    expect(bloquer({ attaquant, bloqueurs: [mk("B")], p2, p1: [enchantement("Undertow", "Creatures with islandwalk can be blocked as though they didn't have islandwalk.")] })).toBeNull();
  });
  it("Ensnaring Bridge : le seuil suit la main de son contrôleur", () => {
    const p2 = [fakeCard("Ensnaring Bridge", { typeLine: "Artifact", oracleText: "Creatures with power greater than the number of cards in your hand can't attack." })];
    const main = (n: number) => (g: GameState) => void (g.players.p2!.zones.hand.length = n);
    expect(attaquer(mk("A", 3), { p2 }, main(2))).not.toBeNull();
    expect(attaquer(mk("A", 3), { p2 }, main(3))).toBeNull();
  });
});

describe("« can't attack you » (508.1c)", () => {
  it("n'interdit que d'attaquer le joueur : son planeswalker reste attaquable", () => {
    const form = enchantement("Form of the Dragon", "Creatures without flying can't attack you.");
    const pw = fakeCard("Jace", { typeLine: "Legendary Planeswalker — Jace", oracleText: "", loyalty: "3" });
    expect(attaquer(mk("A"), { p2: [form] })).not.toBeNull();
    expect(attaquer(vol("A"), { p2: [form] })).toBeNull();
    expect(attaquer(mk("A"), { p2: [form, pw] }, (g) => { for (const c of Object.values(g.cards)) if (g.cardData[c.cardId]?.name === "Jace") c.counters = { ...c.counters, loyalty: 3 }; }, true)).toBeNull();
  });
});

describe("Durée et lecture", () => {
  const PHRASE = "This spell deals 1 damage to target creature. That creature can't block this combat."; // Forgestoker Dragon
  it("« this combat » finit avec le combat (511.3)", () => {
    const e = parseSpellEffects(PHRASE, "X");
    expect(e.unknown).toEqual([]);
    expect(e.effects[1]).toMatchObject({ type: "pumpTarget", keywords: ["can't block"], duration: "endOfCombat" });
    let g = newTestGame(2);
    let id: string;
    [g, id] = put(g, "p1", mk("A"));
    [g, id] = put(g, "p1", mk("Danseur"));
    const sort = fakeCard("Sort", { typeLine: "Instant", manaCost: "", oracleText: PHRASE });
    g = structuredClone(g);
    const main = g.players.p1!.zones.hand[0]!;
    g.cardData[g.cards[main]!.cardId] = { ...sort, id: g.cards[main]!.cardId };
    g = act(g, "p1", { type: "nextStep", to: "main1" });
    g = act(g, "p1", { type: "castSpell", cardId: main, targets: [{ kind: "card", id }] });
    for (const joueur of ["p1", "p2"]) g = act(g, joueur, { type: "passPriority" });
    expect(hasKeyword(g, g.cards[id]!, "can't block" as never)).toBe(true);
    g = structuredClone(g);
    endCombatEffects(g);
    expect(hasKeyword(g, g.cards[id]!, "can't block" as never)).toBe(false);
  });
  it("« That creature … » sans cible lue avant n'est pas un effet sans objet", () => {
    const e = parseSpellEffects("Choose target non-Wall creature the active player has controlled continuously since the beginning of the turn. That creature attacks this turn if able.", "Norritt");
    expect(e.effects.some((x) => x.type === "pumpEvent")).toBe(false);
  });
  it("une description non lue ne donne pas de mot-clé, les autres ont un libellé français", () => {
    expect(restrictionKeyword("can't be blocked by creatures of that color")).toBeNull();
    const k = restrictionKeyword("can't be blocked by creatures with power 3 or greater")!;
    expect(lireRestriction(k)).toMatchObject({ kind: "bloqueePar", except: false });
    expect(restrictionFr(k)).toBe("Ne peut pas être bloquée par les créatures de force 3 ou plus");
    expect(restrictionFr("can't crew vehicles")).toBe("Ne peut pas piloter de véhicule");
  });
  it("Revoke Privileges est gérée", () => {
    expect(cardSupport(enchantement("Revoke Privileges", "Enchant creature\nEnchanted creature can't attack, block, or crew Vehicles.", "Enchantment — Aura")).level).toBe("full");
  });
});
