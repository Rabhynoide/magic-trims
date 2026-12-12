import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { chooseBotAction } from "../src/bot.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { applyAction } from "../src/reducer.js";
import type { GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import deck from "./jodah-oracle.json" with { type: "json" };

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Les créatures légendaires du deck Jodah (texte Oracle exact) : Jodah, Odric, Shanid, Sisay… */
const legends = (deck as OracleCard[]).filter((c) => /^Legendary Creature/.test(c.typeLine));

/**
 * Le plateau de la partie de bots qui se figeait (#411, graine 11) : toutes les créatures légendaires du deck Jodah
 * et une trentaine de Trésors d'un côté, quelques créatures de l'autre. Les cartes arrivent directement sur le champ
 * de bataille (sans leurs déclencheurs d'arrivée), comme dans `layers-perf.test.ts`.
 */
function board(): GameState {
  let g = newTestGame(2, 11, false);
  g = act(g, "p1", { type: "nextStep", to: "main1" });
  let stamp = 1000;
  const put = (pid: string, data: Partial<Parameters<typeof fakeCard>[1]> & { name: string }) => {
    const p = g.players[pid]!;
    const id = (p.zones.library[0] ?? p.zones.hand[0])!;
    const cardId = g.cards[id]!.cardId;
    g.cardData[cardId] = fakeCard(data.name, { ...data, id: cardId });
    const card = g.cards[id]!;
    p.zones.library = p.zones.library.filter((x) => x !== id);
    p.zones.hand = p.zones.hand.filter((x) => x !== id);
    card.zone = "battlefield";
    card.controllerId = pid;
    card.timestamp = ++stamp;
    p.zones.battlefield.push(id);
    return id;
  };
  for (const c of legends) put("p1", { name: c.name, typeLine: c.typeLine, oracleText: c.oracleText ?? "", manaCost: c.manaCost ?? "", ...(c.power ? { power: c.power, toughness: c.toughness } : {}) });
  for (let i = 0; i < 30; i++) put("p1", { name: `Trésor ${i}`, typeLine: "Artifact — Treasure", oracleText: "{T}, Sacrifice this artifact: Add one mana of any color." });
  for (let i = 0; i < 8; i++) put("p2", { name: `Soldat ${i}`, typeLine: "Creature — Human Soldier", power: "2", toughness: "2" });
  // Personne n'est malade d'invocation : le bot peut attaquer.
  for (const c of Object.values(g.cards)) if (c.zone === "battlefield") c.summoningSick = false;
  return g;
}

describe("Jodah, the Unifier + Odric, Lunarch Marshal : pas de gel des couches (#411)", () => {
  it("les couches restent justes : +X/+X de Jodah, menace de Shanid", () => {
    const g = board();
    const byName = (name: string) => Object.values(g.cards).find((c) => c.zone === "battlefield" && g.cardData[c.cardId]?.name === name)!;
    const x = legends.length;
    // Reki, the History of Kamigawa : 1/2 imprimé, +X/+X pour chaque créature légendaire contrôlée.
    expect(creatureStats(g, byName("Reki, the History of Kamigawa"))).toEqual({ power: 1 + x, toughness: 2 + x });
    // Shanid donne la menace aux autres créatures légendaires (couche 6).
    expect(hasKeyword(g, byName("Reki, the History of Kamigawa"), "Menace")).toBe(true);
    expect(hasKeyword(g, byName("Trésor 0"), "Menace")).toBe(false);
  });

  it("le bot passe du début du tour à ses attaquants déclarés en quelques secondes", { timeout: 120_000 }, () => {
    let g = board();
    const start = performance.now();
    // Les bots jouent la phase principale (sorts, capacités d'Odric, Trésors), puis le joueur actif déclare ses attaquants.
    let actions = 0;
    for (; actions < 60 && !g.combat?.attackersDeclared; actions++) {
      let moved = false;
      for (const pid of g.turnOrder) {
        const action = chooseBotAction(g, pid);
        if (!action) continue;
        const r = applyAction(g, { actorId: pid, action });
        if (!r.ok) continue;
        g = r.state;
        moved = true;
        break;
      }
      if (!moved) break;
    }
    const ms = performance.now() - start;
    console.log(`bots jusqu'aux attaquants déclarés, ${actions} actions : ${ms.toFixed(0)} ms`);
    expect(g.combat?.attackersDeclared).toBe(true);
    // Avant la correction : plus de 40 s (les évaluations imbriquées des couches étaient recalculées sans fin).
    expect(ms).toBeLessThan(15_000);
  });

  it("des centaines de Trésors créés d'un coup (Old Gnawbone) restent rapides", { timeout: 120_000 }, () => {
    let g = board();
    // Les soldats adverses partent : le bot attaque avec tout. Old Gnawbone et un attaquant à 150 de force.
    for (const id of [...g.players.p2!.zones.battlefield]) {
      g.players.p2!.zones.battlefield = g.players.p2!.zones.battlefield.filter((x) => x !== id);
      g.cards[id]!.zone = "graveyard";
      g.players.p2!.zones.graveyard.push(id);
    }
    const gnawbone = (deck as OracleCard[]).find((c) => c.name === "Old Gnawbone")!;
    let stamp = 5000;
    let frappeur = "";
    for (const data of [
      { name: gnawbone.name, typeLine: gnawbone.typeLine, oracleText: gnawbone.oracleText ?? "", manaCost: gnawbone.manaCost ?? "", power: gnawbone.power, toughness: gnawbone.toughness },
      { name: "Frappeur", typeLine: "Creature — Beast", oracleText: "", power: "150", toughness: "1" },
    ]) {
      const p = g.players.p1!;
      const id = p.zones.library[0]!;
      const cardId = g.cards[id]!.cardId;
      g.cardData[cardId] = fakeCard(data.name, { ...data, id: cardId });
      p.zones.library = p.zones.library.filter((x) => x !== id);
      Object.assign(g.cards[id]!, { zone: "battlefield", controllerId: "p1", timestamp: ++stamp, summoningSick: false });
      p.zones.battlefield.push(id);
      frappeur = id;
    }
    const treasures = (s: GameState) => s.players.p1!.zones.battlefield.filter((id) => s.cardData[s.cards[id]!.cardId]?.name === "Treasure").length;
    const before = treasures(g);
    // L'adversaire survit aux 300 blessures : sinon la partie s'arrêterait (104.1) avant la résolution des Trésors.
    g.players.p2!.life = 1000;
    const start = performance.now();
    for (let actions = 0; actions < 200 && g.turn.step !== "main2" && g.turn.step !== "end"; actions++) {
      let moved = false;
      for (const pid of g.turnOrder) {
        let action = chooseBotAction(g, pid);
        // Seul le Frappeur attaque : un nombre de Trésors connu.
        if (action?.type === "declareAttackers") action = { type: "declareAttackers", attackers: [{ cardId: frappeur, defender: "p2" }] };
        if (!action) continue;
        const r = applyAction(g, { actorId: pid, action });
        if (!r.ok) continue;
        g = r.state;
        moved = true;
        break;
      }
      if (!moved) break;
    }
    const ms = performance.now() - start;
    const made = treasures(g) - before;
    console.log(`${made} Trésors créés, combat compris : ${ms.toFixed(0)} ms`);
    // Old Gnawbone : autant de Trésors que de blessures infligées ; Odric donne la double initiative au Frappeur (deux fois 150).
    expect(made).toBe(300);
    // 1,6 s ici ; 8,5 s avant les raccourcis des couches (tests de dépendance, couche 7 inutile), et plus d'une minute pour 800 Trésors.
    expect(ms).toBeLessThan(8_000);
  });
});
