import { describe, expect, it } from "vitest";
import { chooseBotAction } from "../src/bot.js";
import { apresSaut, choisiesPourMot, expandTargetSpecs, parseSpellEffects, placerCible, targetGroup, type Target } from "../src/effects.js";
import { legalActions } from "../src/ia/coups.js";
import type { CardData, GameState } from "../src/types.js";
import { applyAction, type GameAction } from "./preparation.js";
import { fakeCard, newTestGame } from "./helpers.js";

// 601.2c : « any number of target » suivi d'un autre « target » (`Target.slot` = le rang du mot « target » pour ces listes).
// 118.9d / 601.2f : les hausses de coût s'ajoutent à un coût alternatif, même nul. Oracle exact des cartes.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
function setData(g: GameState, id: string, card: CardData): GameState {
  g = structuredClone(g);
  const cardId = g.cards[id]!.cardId;
  g.cardData[cardId] = { ...card, id: cardId };
  return g;
}
/** Une carte de la main de `playerId`, devenue `card`, mise dans cette zone. */
function put(g: GameState, playerId: string, card: CardData, to: "battlefield" | "graveyard" | "hand" = "battlefield"): { g: GameState; id: string } {
  const id = g.players[playerId]!.zones.hand.find((x) => g.cardData[g.cards[x]!.cardId]!.name.startsWith("Vierge"))!;
  g = setData(g, id, card);
  if (to === "hand") return { g, id };
  g = structuredClone(act(g, playerId, { type: "moveCard", cardId: id, to, force: true }));
  g.cards[id]!.summoningSick = false;
  return { g, id };
}
function resolve(g: GameState): GameState {
  for (let i = 0; i < 40 && g.priority && g.stack.length > 0 && !g.replacementChoice && !g.pendingCast && !g.stack.some((id) => g.cards[id]!.ability?.needsTargets); i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
function debut(): GameState {
  let g = act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });
  for (const id of ["p1", "p2"].flatMap((p) => g.players[p]!.zones.hand)) g = setData(g, id, fakeCard(`Vierge ${id}`, { typeLine: "Land", manaCost: "", manaValue: 0 }));
  return g;
}
function mana(g: GameState, pool: string): GameState {
  for (const m of pool) g = act(g, "p1", { type: "adjustMana", mana: m as "R", delta: 1 });
  return g;
}
const ours = (name: string) => fakeCard(name, { typeLine: "Creature — Bear", power: "2", toughness: "2", manaCost: "{1}{G}", manaValue: 2 });
const vise = (id: string, slot?: number): Target => ({ kind: "card", id, ...(slot !== undefined ? { slot } : {}) });

const joueur = (id: string, slot?: number): Target => ({ kind: "player", id, ...(slot !== undefined ? { slot } : {}) });
const essai = (g: GameState, action: GameAction) => applyAction(g, { actorId: "p1", action }).ok;

const justice = fakeCard("Fiery Justice", { typeLine: "Sorcery", manaCost: "{R}{G}{W}", manaValue: 3, oracleText: "Fiery Justice deals 5 damage divided as you choose among any number of targets. Target opponent gains 5 life." });
const dechets = fakeCard("Waste Management", { typeLine: "Instant", manaCost: "{2}{B}", manaValue: 3, oracleText: "Kicker {3}{B} (You may pay an additional {3}{B} as you cast this spell.)\nExile up to two target cards from a single graveyard. If this spell was kicked, instead exile target player's graveyard. Create a 2/2 black Rogue creature token for each creature card exiled this way." });
const cesse = fakeCard("Cease", { typeLine: "Instant", manaCost: "{1}{B/G}", manaValue: 2, oracleText: "Exile up to two target cards from a single graveyard. Target player gains 2 life and draws a card." });
const vecteur = fakeCard("Filigree Vector", { typeLine: "Artifact Creature — Phyrexian Construct", manaCost: "{3}{W}", manaValue: 4, power: "1", toughness: "1", oracleText: "When this creature enters, put a +1/+1 counter on each of any number of target creatures and a charge counter on each of any number of target artifacts.\n{1}, {T}, Sacrifice another artifact: Proliferate. (Choose any number of permanents and/or players, then give each another counter of each kind already there.)" });

describe("« any number of target » suivi d'une autre cible (601.2c)", () => {
  it("Fiery Justice : blessures réparties entre plusieurs cibles, l'adversaire gagne 5 PV", () => {
    let { g, id: sort } = put(debut(), "p1", justice, "hand");
    const a = put(g, "p2", ours("A"));
    const b = put(a.g, "p2", ours("B"));
    g = mana(b.g, "RGW");
    const lance = (targets: Target[]) => ({ type: "castSpell", cardId: sort, targets }) as GameAction;
    const parts = [vise(a.id), vise(a.id, 0), vise(b.id, 0), vise(b.id, 0), joueur("p2", 0)];
    // L'adversaire est obligatoire, unique, et ne passe pas avant les autres.
    expect(essai(g, lance(parts))).toBe(false);
    expect(essai(g, lance([...parts, joueur("p2", 1), joueur("p2", 1)]))).toBe(false);
    expect(essai(g, lance([joueur("p2", 1), vise(a.id, 0)]))).toBe(false);
    expect(essai(g, lance([...parts, joueur("p1", 1)]))).toBe(false);
    const fin = resolve(act(g, "p1", lance([...parts, joueur("p2", 1)])));
    expect([a.id, b.id].map((id) => fin.cards[id]!.zone)).toEqual(["graveyard", "graveyard"]);
    expect(fin.players.p2!.life).toBe(g.players.p2!.life - 1 + 5);
    // Une seule cible : les 5 blessures vont à elle, jamais à l'adversaire du second « target ».
    const seule = resolve(act(g, "p1", lance([vise(a.id), joueur("p2")])));
    expect(seule.cards[a.id]!.zone).toBe("graveyard");
    expect(seule.players.p2!.life).toBe(g.players.p2!.life + 5);
    // Aucune cible de blessures (zéro est permis).
    expect(resolve(act(g, "p1", lance([joueur("p2", 1)]))).players.p2!.life).toBe(g.players.p2!.life + 5);
  });

  it("Cease : zéro, une ou deux cartes d'un même cimetière, puis le joueur", () => {
    let { g, id: sort } = put(debut(), "p1", cesse, "hand");
    const cartes: string[] = [];
    for (const p of ["p2", "p2", "p2", "p1"]) {
      const r = put(g, p, ours(`Carte ${cartes.length}`), "graveyard");
      g = r.g;
      cartes.push(r.id);
    }
    g = mana(g, "CB");
    const lance = (n: number[], fin = true) => ({ type: "castSpell", cardId: sort, targets: [...n.map((k) => vise(cartes[k]!, 0)), ...(fin ? [joueur("p1", 1)] : [])] }) as GameAction;
    expect([lance([0, 1, 2]), lance([0, 0]), lance([0, 3]), lance([0, 1], false)].map((a) => essai(g, a))).toEqual([false, false, false, false]);
    for (const n of [[], [0], [0, 1]]) {
      const fin = resolve(act(g, "p1", lance(n)));
      expect(cartes.filter((id) => fin.cards[id]!.zone === "exile")).toEqual(n.map((k) => cartes[k]));
      expect(fin.players.p1!.life).toBe(g.players.p1!.life + 2);
    }
  });

  it("Waste Management : deux cartes sans kicker, le cimetière entier avec", () => {
    let { g, id: sort } = put(debut(), "p1", dechets, "hand");
    const a = put(g, "p2", ours("A"), "graveyard");
    const b = put(a.g, "p2", ours("B"), "graveyard");
    g = mana(b.g, "CCBCCCB");
    const rogues = (x: GameState) => x.players.p1!.zones.battlefield.filter((id) => x.cards[id]!.isToken).length;
    expect(rogues(resolve(act(g, "p1", { type: "castSpell", cardId: sort, targets: [vise(a.id), vise(b.id)] })))).toBe(2);
    expect(rogues(resolve(act(g, "p1", { type: "castSpell", cardId: sort, targets: [vise(a.id)] })))).toBe(1);
    expect(rogues(resolve(act(g, "p1", { type: "castSpell", cardId: sort, kicked: true, targets: [joueur("p2")] })))).toBe(2);
  });

  it("Filigree Vector : une créature-artefact peut être visée une fois par chaque « target »", () => {
    let g = debut();
    const a = put(g, "p1", ours("Bête"));
    const b = put(a.g, "p1", fakeCard("Relique", { typeLine: "Artifact", manaCost: "{1}", manaValue: 1 }));
    const v = put(b.g, "p1", vecteur);
    g = v.g;
    const capacite = g.stack.find((x) => g.cards[x]!.ability?.needsTargets)!;
    const choix = (targets: Target[]) => ({ type: "chooseTargets", cardId: capacite, targets }) as GameAction;
    expect(essai(g, choix([vise(a.id, 0), vise(a.id, 0)]))).toBe(false);
    expect(essai(g, choix([vise(b.id, 0)]))).toBe(false);
    const fin = resolve(act(g, "p1", choix([vise(a.id), vise(v.id, 0), vise(b.id, 1), vise(v.id, 1)])));
    expect([a.id, b.id, v.id].map((id) => fin.cards[id]!.counters)).toEqual([{ "+1/+1": 1 }, { charge: 1 }, { "+1/+1": 1, charge: 1 }]);
    // Seulement des artefacts.
    expect(resolve(act(g, "p1", choix([vise(b.id, 1)]))).cards[b.id]!.counters).toEqual({ charge: 1 });
    // Les bots proposent des choix acceptés par le moteur.
    const actions = legalActions(g, "p1").actions.filter((x) => x.type === "chooseTargets");
    expect(actions.some((x) => x.type === "chooseTargets" && x.targets.filter((t, i) => (t.slot ?? i) === 0).length === 2 && x.targets.some((t) => t.slot === 1))).toBe(true);
    for (const x of actions) expect(essai(g, x)).toBe(true);
    const bot = chooseBotAction(g, "p1");
    expect(bot && essai(g, bot)).toBe(true);
  });

  it("parcours de l'interface : « Passer » mène au mot suivant, et le groupe se choisit d'un coup", () => {
    const specs = expandTargetSpecs(parseSpellEffects(cesse.oracleText, "Cease").targets, 1, 9);
    expect(specs.map((s) => s.mot)).toEqual([0, 0, 1]);
    expect(targetGroup(specs, 0)).toEqual({ count: 2, min: 0 });
    expect([0, 1, 2].map((i) => apresSaut(specs, i))).toEqual([2, 2, null]);
    const a = placerCible(specs, 0, 0, vise("a"));
    const b = placerCible(specs, 1, 1, vise("b"));
    const j = placerCible(specs, 2, 2, joueur("p1"));
    expect([a, b, j]).toEqual([vise("a"), vise("b", 0), joueur("p1", 1)]);
    expect(choisiesPourMot(specs, 2, [a, b])).toEqual([]);
    expect(choisiesPourMot(specs, 1, [a])).toEqual([a]);
  });
});

describe("hausses de coût sur un sort lancé sans payer son coût de mana (118.9d, 601.2f)", () => {
  const thalia = fakeCard("Thalia, Guardian of Thraben", { typeLine: "Legendary Creature — Human Soldier", manaCost: "{1}{W}", manaValue: 2, power: "2", toughness: "1", oracleText: "First strike\nNoncreature spells cost {1} more to cast." });
  const familier = fakeCard("Goblin Electromancer", { typeLine: "Creature — Goblin Wizard", manaCost: "{U}{R}", manaValue: 2, power: "2", toughness: "2", oracleText: "Instant and sorcery spells you cast cost {1} less to cast." });
  const omni = fakeCard("Omniscience", { typeLine: "Enchantment", manaCost: "{7}{U}{U}{U}", manaValue: 10, oracleText: "You may cast spells from your hand without paying their mana costs." });
  const pioche = fakeCard("Divination", { typeLine: "Sorcery", manaCost: "{2}{U}", manaValue: 3, oracleText: "Draw two cards." });
  const table = (...cartes: CardData[]) => {
    let g = debut();
    for (const c of cartes) g = put(g, c === thalia ? "p2" : "p1", c).g;
    return put(g, "p1", pioche, "hand");
  };
  const gratuit = (id: string) => ({ type: "castSpell", cardId: id, grantedAlt: "free" }) as GameAction;

  it("Omniscience et Thalia : le sort coûte {1}", () => {
    const { g, id } = table(omni, thalia);
    expect(essai(g, gratuit(id))).toBe(false);
    const paye = act(mana(g, "C"), "p1", gratuit(id));
    expect(paye.players.p1!.manaPool.C).toBe(0);
    expect(paye.cards[id]!.zone).toBe("stack");
  });
  it("une réduction compense la hausse, sans descendre sous {0}", () => {
    for (const cartes of [[omni], [omni, familier], [omni, familier, thalia]]) {
      const { g, id } = table(...cartes);
      expect(essai(g, gratuit(id))).toBe(true);
    }
  });
  it("permission gratuite (complot, cascade…) : la hausse est due aussi", () => {
    const { g: g0, id } = table(thalia);
    const g = structuredClone(g0);
    g.cards[id]!.castPermission = { free: true, turn: g.turn.number, ignoreTiming: true, fromHand: true, reason: "essai", caster: "p1" };
    expect(essai(g, { type: "castSpell", cardId: id })).toBe(false);
    expect(essai(mana(g, "C"), { type: "castSpell", cardId: id })).toBe(true);
  });
});
