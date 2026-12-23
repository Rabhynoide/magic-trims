import { describe, expect, it } from "vitest";
import { chooseBotAction } from "../src/bot.js";
import { timeoutAction } from "../src/clock.js";
import type { Target } from "../src/effects.js";
import { legalActions } from "../src/ia/coups.js";
import type { CardData, GameState } from "../src/types.js";
import { viewFor } from "../src/view.js";
import { applyAction, type GameAction } from "./preparation.js";
import { fakeCard, newTestGame } from "./helpers.js";

// 601.2c : un « up to one target » peut rester vide même s'il est suivi d'autres cibles (`Target.slot` dit l'emplacement rempli).
// 101.3 / 707.12 : « Cast the copies if able » (Spelltwine) oblige à lancer les copies qui peuvent l'être. Oracle exact des cartes.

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

describe("« up to one target » laissé vide avant d'autres cibles (601.2c)", () => {
  const stunningShot = fakeCard("Stunning Shot", { typeLine: "Sorcery", manaCost: "{1}{W}", manaValue: 2, oracleText: "Put two +1/+1 counters on up to one target creature you control. Tap up to one target creature an opponent controls and put a stun counter on it. (If a permanent with a stun counter would become untapped, remove one from it instead.)" });
  const boomBox = fakeCard("Boom Box", { typeLine: "Artifact", manaCost: "{2}", manaValue: 2, oracleText: "{6}, {T}, Sacrifice this artifact: Destroy up to one target artifact, up to one target creature, and up to one target land." });
  const deathmark = fakeCard("Necron Deathmark", { typeLine: "Artifact Creature — Necron", manaCost: "{3}{B}{B}", manaValue: 5, power: "5", toughness: "3", oracleText: "Flash\nSynaptic Disintegrator — When this creature enters, destroy up to one target creature and target player mills three cards." });

  it("sort (Stunning Shot) : seulement la créature adverse", () => {
    let { g, id: sort } = put(debut(), "p1", stunningShot, "hand");
    const mienne = put(g, "p1", ours("Mienne"));
    const sienne = put(mienne.g, "p2", ours("Sienne"));
    g = mana(sienne.g, "WC");
    expect(applyAction(g, { actorId: "p1", action: { type: "castSpell", cardId: sort, targets: [vise(sienne.id)] } }).ok).toBe(false);
    g = resolve(act(g, "p1", { type: "castSpell", cardId: sort, targets: [vise(sienne.id, 1)] }));
    expect(g.cards[sienne.id]).toMatchObject({ tapped: true, counters: { stun: 1 } });
    expect(g.cards[mienne.id]!.counters).toEqual({});
  });

  it("capacité activée (Boom Box) : seulement la créature, ou seulement le terrain", () => {
    for (const slot of [1, 2]) {
      const boite = put(debut(), "p1", boomBox);
      const bete = put(boite.g, "p2", ours("Bête"));
      const terre = put(bete.g, "p2", fakeCard("Tour", { typeLine: "Land", manaCost: "", manaValue: 0 }));
      const g = resolve(act(mana(terre.g, "CCCCCC"), "p1", { type: "activateAbility", cardId: boite.id, index: 0, targets: [vise(slot === 1 ? bete.id : terre.id, slot)] }));
      expect([bete.id, terre.id].map((id) => g.cards[id]!.zone)).toEqual(slot === 1 ? ["graveyard", "battlefield"] : ["battlefield", "graveyard"]);
    }
  });

  it("déclenchée (Necron Deathmark) : le joueur est obligatoire, la créature non", () => {
    let { g, id } = put(debut(), "p1", deathmark);
    const capacite = g.stack.find((x) => g.cards[x]!.ability?.needsTargets)!;
    const essai = (targets: Target[]) => applyAction(g, { actorId: "p1", action: { type: "chooseTargets", cardId: capacite, targets } });
    // Sans la cible obligatoire, ou le joueur à la place de la créature : refusé.
    expect([essai([]).ok, essai([vise(id)]).ok, essai([{ kind: "player", id: "p2" }]).ok]).toEqual([false, false, false]);
    const reste = g.players.p2!.zones.library.length;
    g = resolve(act(g, "p1", { type: "chooseTargets", cardId: capacite, targets: [{ kind: "player", id: "p2", slot: 1 }] }));
    expect(g.players.p2!.zones.library.length).toBe(reste - 3);
    expect(g.cards[id]!.zone).toBe("battlefield");
  });

  it("608.2b : la seule cible devenue illégale, le sort ne fait rien", () => {
    let { g, id: sort } = put(debut(), "p1", stunningShot, "hand");
    const sienne = put(g, "p2", ours("Sienne"));
    g = act(mana(sienne.g, "WC"), "p1", { type: "castSpell", cardId: sort, targets: [vise(sienne.id, 1)] });
    g = resolve(act(g, "p2", { type: "moveCard", cardId: sienne.id, to: "graveyard", force: true }));
    expect(g.log.some((l) => /n'a plus de cible valide/.test(l.message))).toBe(true);
  });

  it("les coups légaux proposent chaque combinaison, toutes acceptées", () => {
    let { g, id: sort } = put(debut(), "p1", stunningShot, "hand");
    const mienne = put(g, "p1", ours("Mienne"));
    const sienne = put(mienne.g, "p2", ours("Sienne"));
    g = mana(sienne.g, "WC");
    const listes = legalActions(g, "p1").actions.flatMap((a) => (a.type === "castSpell" && a.cardId === sort ? [a.targets ?? []] : []));
    expect(listes).toHaveLength(4);
    expect(listes).toEqual(expect.arrayContaining([[], [vise(mienne.id)], [vise(sienne.id, 1)], [vise(mienne.id), vise(sienne.id)]]));
  });
});

describe("« Cast the copies if able » (Spelltwine)", () => {
  const spelltwine = fakeCard("Spelltwine", { typeLine: "Sorcery", manaCost: "{5}{U}", manaValue: 6, oracleText: "Exile target instant or sorcery card from your graveyard and target instant or sorcery card from an opponent's graveyard. Copy those cards. Cast the copies if able without paying their mana costs. Exile Spelltwine." });
  const rituel = (name: string, oracleText: string) => fakeCard(name, { typeLine: "Sorcery", manaCost: "{3}", manaValue: 3, oracleText });
  const soin = rituel("Soin", "You gain 5 life.");

  function lancer(mien: CardData, sien: CardData, avant: (g: GameState) => GameState = (g) => g): GameState {
    const a = put(avant(debut()), "p1", mien, "graveyard");
    const b = put(a.g, "p2", sien, "graveyard");
    const s = put(b.g, "p1", spelltwine, "hand");
    return resolve(act(mana(s.g, "UCCCCC"), "p1", { type: "castSpell", cardId: s.id, targets: [vise(a.id), vise(b.id)] }));
  }
  const refus = (g: GameState) => applyAction(g, { actorId: "p1", action: { type: "declineCast", cardId: g.pendingCast!.cardId } });

  it("une copie qui peut être lancée ne se refuse pas, la seconde non plus", () => {
    let g = lancer(soin, rituel("Sagesse", "Draw a card."));
    expect(viewFor(g, "p1").pendingCast?.must).toBe(true);
    expect(refus(g)).toMatchObject({ ok: false, error: expect.stringMatching(/Tu dois lancer Soin/) });
    expect(legalActions(g, "p1").actions.some((a) => a.type === "declineCast")).toBe(false);
    const vie = g.players.p1!.life;
    g = act(g, "p1", { type: "castSpell", cardId: g.pendingCast!.cardId });
    expect(g.pendingCast?.must).toBe(true);
    expect(refus(g).ok).toBe(false);
    g = resolve(act(g, "p1", { type: "castSpell", cardId: g.pendingCast!.cardId }));
    expect(g.players.p1!.life).toBe(vie + 5);
  });

  it("sans cible légale, la copie ne se lance pas : le joueur y renonce", () => {
    const g = lancer(rituel("Meurtre", "Destroy target creature."), soin);
    const r = refus(g);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.state.pendingCast?.must).toBe(true);
  });

  it("un coût supplémentaire à payer en engageant ses terrains n'oblige pas à lancer ; avec le mana déjà en réserve, si", () => {
    const folie = rituel("Folie", "Spree (Choose one or more additional costs.)\n+ {1} — You gain 3 life.\n+ {2} — Draw a card.");
    const ile = fakeCard("Island", { typeLine: "Basic Land — Island", oracleText: "({T}: Add {U}.)", manaCost: "", manaValue: 0 });
    const g = lancer(folie, soin, (d) => put(d, "p1", ile).g);
    expect(applyAction(g, { actorId: "p1", action: { type: "castSpell", cardId: g.pendingCast!.cardId, modes: [0] } }).ok).toBe(true);
    expect(refus(g).ok).toBe(true);
    const riche = structuredClone(g);
    riche.players.p1!.manaPool.C = 1;
    expect(refus(riche).ok).toBe(false);
  });

  it("temps écoulé et bot : la copie est lancée", () => {
    const g = lancer(soin, soin);
    expect(timeoutAction(g, "p1")).toMatchObject({ type: "castSpell", cardId: g.pendingCast!.cardId });
    expect(chooseBotAction(g, "p1")).toMatchObject({ type: "castSpell", cardId: g.pendingCast!.cardId });
  });

  it("« You may cast the copy » reste un choix (Flawless Forgery)", () => {
    const forgery = fakeCard("Flawless Forgery", { typeLine: "Sorcery", manaCost: "{1}", manaValue: 1, oracleText: "Exile target instant or sorcery card from an opponent's graveyard. Copy that card. You may cast the copy without paying its mana cost." });
    const b = put(debut(), "p2", soin, "graveyard");
    const s = put(b.g, "p1", forgery, "hand");
    const g = resolve(act(mana(s.g, "C"), "p1", { type: "castSpell", cardId: s.id, targets: [vise(b.id)] }));
    expect(refus(g).ok).toBe(true);
  });
});
