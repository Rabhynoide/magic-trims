import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { cardSharing } from "../src/etat-copie.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, CardInstance, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";

/**
 * Benchmark du 28/12 (moteur 302), Zedruu v2 #27 : Najeela avec 460 permanents, une seule action (les blessures de combat) prenait plus de
 * 10 s, parce que le champ de bataille entier était relu pour chaque permanent, à chaque attaquant. On compte les lectures d'un
 * permanent témoin plutôt que le temps, qui dépend de la machine.
 */
const guerrier: CardData = fakeCard("Guerrier", { typeLine: "Creature — Warrior", power: "1", toughness: "1", keywords: ["Lifelink"], oracleText: "Lifelink" });
const seigneur: CardData = fakeCard("Seigneur", { typeLine: "Creature — Warrior Lord", power: "2", toughness: "2", oracleText: "Other Warriors you control get +1/+1." });
const eclaireur: CardData = fakeCard("Éclaireur", { typeLine: "Creature — Scout", power: "1", toughness: "1", oracleText: "Whenever a Warrior you control deals combat damage to a player, you gain 1 life." });

function poser(g: GameState, joueur: string, data: CardData): CardInstance {
  const p = g.players[joueur]!;
  const card = g.cards[p.zones.library.shift()!]!;
  g.cardData[data.id] = data;
  Object.assign(card, { cardId: data.id, zone: "battlefield", controllerId: joueur, summoningSick: false });
  p.zones.battlefield.push(card.instanceId);
  return card;
}

const jouer = (g: GameState, actorId: string, action: GameAction): GameState => {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
};

/** `n` Guerriers attaquent p2 (`statiques` autres permanents ont une capacité statique), qui bloque avec une créature ; renvoie la partie après les blessures et les lectures du témoin. */
function attaque(n: number, statiques = 0): { g: GameState; blocage: number; blessures: number; bloque: string } {
  let g = newTestGame(2);
  poser(g, "p1", seigneur);
  poser(g, "p1", eclaireur);
  const attaquants = Array.from({ length: n }, () => poser(g, "p1", guerrier).instanceId);
  const bloqueur = poser(g, "p2", fakeCard("Mur", { typeLine: "Creature — Wall", power: "0", toughness: "9" }));
  for (let i = 0; i < statiques; i++) poser(g, "p1", fakeCard(`Reliquaire ${i}`, { oracleText: "Your maximum hand size is increased by one." }));
  const temoin = poser(g, "p2", fakeCard("Témoin", { oracleText: "Your maximum hand size is increased by one." })).instanceId;
  /** Joue l'action et compte les lectures de la zone du témoin (lue chaque fois que ses capacités statiques sont cherchées). */
  const compter = (actorId: string, action: GameAction): number => {
    let lectures = 0;
    g.cards[temoin] = Object.defineProperty({ ...g.cards[temoin]! }, "zone", { enumerable: true, configurable: true, get: () => (lectures++, "battlefield") });
    g = jouer(g, actorId, action);
    return lectures;
  };
  while (g.turn.step !== "declareAttackers") g = jouer(g, "p1", { type: "nextStep" });
  g = jouer(g, "p1", { type: "declareAttackers", attackers: attaquants.map((cardId) => ({ cardId, defender: "p2" })) });
  g = jouer(g, "p1", { type: "nextStep" });
  const blocage = compter("p2", { type: "declareBlockers", blocks: [{ cardId: bloqueur.instanceId, attackerId: attaquants[0]! }] });
  const blessures = compter("p1", { type: "nextStep" });
  return { g, blocage, blessures, bloque: bloqueur.instanceId };
}

describe("Combat avec beaucoup d'attaquants (#848)", () => {
  // Partage réel des cartes entre les états, comme en partie : en mode vérification, chaque état recopie le témoin et perd son compteur.
  const reglages = { ...cardSharing };
  beforeAll(() => void Object.assign(cardSharing, { strict: false, thaw: false }));
  afterAll(() => void Object.assign(cardSharing, reglages));

  it("les blessures, le lien de vie et les déclencheurs sont ceux des règles", () => {
    const { g, bloque } = attaque(12);
    // 510.2 : 11 attaquants 2/2 non bloqués, le douzième blesse le bloqueur ; lien de vie pour les 12 (702.15b).
    expect(g.players.p2!.life).toBe(40 - 22);
    expect(g.players.p1!.life).toBe(40 + 24);
    expect(g.cards[bloque]!.damage).toBe(2);
    // 603.2 : la capacité de l'Éclaireur se déclenche une fois par Guerrier qui a blessé un joueur.
    expect(g.stack.length + (g.triggerOrder?.[0]?.ids.length ?? 0)).toBeGreaterThanOrEqual(11);
  });

  it("les lectures du champ de bataille ne grandissent pas avec le nombre de permanents à capacité statique", () => {
    const peu = attaque(10, 5);
    const beaucoup = attaque(10, 45);
    // Avant : 975 → 2 575 lectures au blocage, 4 011 → 14 891 aux blessures.
    expect(beaucoup.blocage).toBeLessThanOrEqual(peu.blocage * 1.1);
    expect(beaucoup.blessures).toBeLessThanOrEqual(peu.blessures * 1.1);
  });
});
