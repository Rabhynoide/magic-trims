import { describe, expect, it } from "vitest";
import type { GameAction } from "../src/actions.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { chooseTestAction } from "../src/ia/bot-test.js";
import { characteristics } from "../src/layers.js";
import { applyAction } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import deck from "./jodah-oracle.json" with { type: "json" };

type OracleCard = { name: string; typeLine: string; oracleText?: string; manaCost?: string; power?: string; toughness?: string };

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Les créatures légendaires du deck Jodah (texte Oracle exact) : Jodah (+X/+X), Shanid (menace), Odric… */
const legends = (deck as OracleCard[]).filter((c) => /^Legendary Creature/.test(c.typeLine));
const TREASURE = { typeLine: "Artifact — Treasure", oracleText: "{T}, Sacrifice this token: Add one mana of any color." };

/**
 * #670 : la partie de bots qui « gelait » (Wakanda Forever, graine 1419917085) n'était pas une boucle : Old Gnawbone
 * donne ~800 Trésors au joueur de Jodah, puis chaque décision du bot relisait tous les Trésors pour chaque symbole de
 * mana et chaque paire d'effets des couches. Les cartes arrivent directement sur le champ de bataille.
 */
function board(treasures: number, extra: (Partial<CardData> & { name: string })[] = [], withLegends = true): GameState {
  let g = newTestGame(2, 670, false);
  g = act(g, "p1", { type: "nextStep", to: "main1" });
  let stamp = 1000;
  const put = (pid: string, data: Partial<CardData> & { name: string }) => {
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
    card.summoningSick = false;
    p.zones.battlefield.push(id);
    return id;
  };
  if (withLegends) for (const c of legends) put("p1", { name: c.name, typeLine: c.typeLine, oracleText: c.oracleText ?? "", manaCost: c.manaCost ?? "", ...(c.power ? { power: c.power, toughness: c.toughness } : {}) });
  for (const c of extra) put("p1", c);
  // Les Trésors : des jetons (une seule donnée de carte), clonés d'une carte de la bibliothèque comme le ferait un effet.
  const first = put("p1", { name: "Treasure", ...TREASURE });
  for (let i = 1; i < treasures; i++) {
    const instanceId = `tresor-${i}`;
    g.cards[instanceId] = { ...g.cards[first]!, instanceId, isToken: true, timestamp: ++stamp };
    g.players.p1!.zones.battlefield.push(instanceId);
  }
  g.cards[first]!.isToken = true;
  for (let i = 0; i < 4; i++) put("p2", { name: `Soldat ${i}`, typeLine: "Creature — Human Soldier", power: "2", toughness: "2" });
  return g;
}

const byName = (g: GameState, name: string) => Object.values(g.cards).filter((c) => c.zone === "battlefield" && g.cardData[c.cardId]?.name === name);

describe("Des centaines de Trésors ne figent plus le moteur (#670)", () => {
  it("les couches restent justes : +X/+X de Jodah, menace de Shanid, Trésors intacts", () => {
    const g = board(300);
    const x = legends.length;
    const reki = byName(g, "Reki, the History of Kamigawa")[0]!;
    expect(creatureStats(g, reki)).toEqual({ power: 1 + x, toughness: 2 + x });
    expect(hasKeyword(g, reki, "Menace")).toBe(true);
    for (const t of byName(g, "Treasure").slice(0, 20)) expect(characteristics(g, t).types).toEqual(["Artifact"]);
  });

  it("un effet qui touche un jeton par un autre (couches 4 puis 7c) s'applique toujours : Opalescence et Mirari's Wake", () => {
    // Opalescence (texte Oracle) rend créature 0/0 chaque autre enchantement non-Aura ; Mirari's Wake, devenu créature
    // lui aussi, lui donne +1/+1 et le piétinement.
    const g = board(0, [
      { name: "Opalescence", typeLine: "Enchantment", manaCost: "{2}{W}{W}", manaValue: 4, oracleText: "Each other non-Aura enchantment is a creature in addition to its other types and has base power and base toughness each equal to its mana value." },
      { name: "Mirari's Wake", typeLine: "Enchantment", manaCost: "{3}{G}{W}", manaValue: 5, oracleText: "Creatures you control get +1/+1 and have trample.\nFlashback {1}{G}{W}" },
      ...Array.from({ length: 40 }, () => ({ name: "Shard", manaCost: "", manaValue: 0, typeLine: "Enchantment — Shard", oracleText: "{2}, Sacrifice this token: Scry 1, then draw a card." })),
    ], false);
    const shard = byName(g, "Shard")[0]!;
    expect(characteristics(g, shard).types).toContain("Creature");
    expect(creatureStats(g, shard)).toEqual({ power: 1, toughness: 1 });
    expect(hasKeyword(g, shard, "Trample")).toBe(true);
    expect(creatureStats(g, byName(g, "Mirari's Wake")[0]!)).toEqual({ power: 6, toughness: 6 });
  });

  it("le bot « test » décide en un temps raisonnable avec 400 Trésors", { timeout: 120_000 }, () => {
    const g = board(400);
    const t0 = performance.now();
    chooseTestAction(g, "p1");
    const ms = performance.now() - t0;
    console.log(`chooseTestAction, 400 Trésors et ${legends.length} légendes : ${ms.toFixed(0)} ms`);
    // Avant la correction : plusieurs dizaines de secondes ; marge très large pour ne pas dépendre de la machine.
    expect(ms).toBeLessThan(30_000);
  });
});
