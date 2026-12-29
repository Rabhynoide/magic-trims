import { describe, expect, it } from "vitest";
import type { GameAction } from "./preparation.js";
import { creatureStats, hasKeyword } from "../src/combat.js";
import { cardSupport, parseSpellEffects, parseToken } from "../src/effects.js";
import { applyAction } from "./preparation.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import cartes from "./jetons-attaquants-oracle.json" with { type: "json" };

// #1187 : jetons « that's attacking » (508.4), et suites de phrase avalées comme mots-clés du jeton.

function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = applyAction(g, { actorId, action });
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** Une carte avec son texte Oracle exact (extrait du bulk Scryfall). */
function real(name: string): CardData {
  const c = cartes.find((x) => x.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  const { power, toughness } = c as { power?: string; toughness?: string };
  return fakeCard(c.name, { typeLine: c.typeLine, oracleText: c.oracleText, manaCost: c.manaCost, ...(power ? { power, toughness } : {}) });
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

function resolveAll(g: GameState, max = 100): GameState {
  for (let i = 0; i < max && g.priority && g.stack.length > 0; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}

const ours = (force: string) => fakeCard(`Ours ${force}`, { typeLine: "Creature — Bear", power: force, toughness: "2" });
const jetons = (g: GameState, p = "p1") => g.players[p]!.zones.battlefield.map((id) => g.cards[id]!).filter((c) => c.isToken);
const enMain = () => act(newTestGame(2, 4), "p1", { type: "nextStep", to: "main1" });
const effets = (texte: string) => parseSpellEffects(texte, "Exemple");

describe("Jetons attaquants et suites de phrase (#1187)", () => {
  it("toutes les cartes du lot sont gérées (sauf Jared Carthalion, −3 et −6)", () => {
    for (const { name } of cartes) if (name !== "Jared Carthalion") expect(cardSupport(real(name)), name).toMatchObject({ level: "full", unknown: [] });
  });

  it("un reste de phrase n'est jamais un mot-clé du jeton", () => {
    expect(parseToken("1/1 white Cat Soldier creature token with vigilance that's attacking")).toBeNull();
    expect(parseToken("1/1 white Spirit creature token with flying at the beginning of the next end step")).toBeNull();
    expect(parseToken("2/2 red Soldier creature token with firebending 1")).toMatchObject({ keywords: ["Firebending 1"] });
    expect(parseToken("2/2 white Knight creature token with protection from red")).toMatchObject({ keywords: ["Protection from red"] });
  });

  it("Parhelion II : deux Anges attaquants, non engagés", () => {
    expect(effets("Create two 4/4 white Angel creature tokens with flying and vigilance that are attacking.").effects).toMatchObject([
      { type: "token", count: 2, tapped: false, attacking: true, token: { keywords: ["Flying", "Vigilance"] } },
    ]);
  });

  it("Brimaz attaque : le jeton arrive dégagé, attaquant et avec la vigilance (508.4)", () => {
    let g = enMain();
    let brimaz: string;
    [g, brimaz] = put(g, "p1", real("Brimaz, King of Oreskos"));
    g = act(g, "p1", { type: "nextStep", to: "declareAttackers" });
    g = resolveAll(act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: brimaz, defender: "p2" }] }));
    const [chat, ...reste] = jetons(g);
    expect(reste).toHaveLength(0);
    expect(chat!.tapped).toBe(false);
    expect(hasKeyword(g, chat!, "Vigilance")).toBe(true);
    expect(g.combat!.attackers[chat!.instanceId]).toBe("p2");
  });

  it("Jared Carthalion : un Kavu des cinq couleurs, avec le piétinement", () => {
    expect(effets("Create a 3/3 Kavu creature token with trample that's all colors.").effects).toMatchObject([{ token: { colors: ["W", "U", "B", "R", "G"], keywords: ["Trample"] } }]);
  });

  it("la phrase qui suit la capacité entre guillemets est lue", () => {
    expect(parseSpellEffects(real("Burn Down the House").oracleText, "Burn Down the House").modes!.list[1]!.effects).toMatchObject([{ type: "token", count: 3, gainsHaste: {} }]);
    expect(parseSpellEffects(real("Song of Totentanz").oracleText, "Song of Totentanz").effects).toMatchObject([{ type: "token" }, { type: "grantAll", keywords: ["haste"] }]);
    // Les jetons créés par le sort survivent (« all other creatures »).
    expect(parseSpellEffects(real("White Sun's Twilight").oracleText, "White Sun's Twilight").effects).toMatchObject([{ type: "life" }, { type: "token" }, { type: "destroyAll", exceptCreated: true, ifXAtLeast: 5 }]);
  });

  it("Davros : le Dalek n'arrive que si un adversaire a perdu 3 points de vie ou plus", () => {
    const fin = (perte: number) => {
      let g = enMain();
      [g] = put(g, "p1", real("Davros, Dalek Creator"));
      g = structuredClone(g);
      g.players.p2!.lifeLost = { turn: g.turn.number, amount: perte };
      g = act(g, "p1", { type: "nextStep", to: "end" });
      for (let i = 0; i < 20 && g.stack.length > 0; i++) {
        const choix = g.cards[g.stack[0]!]?.cardChoice;
        // Le choix scélérat : la première option (tu pioches).
        g = choix ? act(g, choix.playerId!, { type: "chooseCards", cardId: g.stack[0]!, cardIds: [choix.options[0]!] }) : act(g, g.priority!.playerId, { type: "passPriority" });
      }
      return jetons(g).length;
    };
    expect(fin(2)).toBe(0);
    expect(fin(3)).toBe(1);
  });

  it("Rukh Egg : l'Oiseau arrive au début de la prochaine étape de fin (603.7), pas à la mort", () => {
    let g = enMain();
    let oeuf: string;
    [g, oeuf] = put(g, "p1", real("Rukh Egg"));
    g = resolveAll(act(g, "p1", { type: "moveCard", cardId: oeuf, to: "graveyard", force: true }));
    expect(jetons(g)).toHaveLength(0);
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "end" }));
    expect(jetons(g)).toHaveLength(1);
    expect(hasKeyword(g, jetons(g)[0]!, "Flying")).toBe(true);
  });

  it("Anax : deux Satyres au lieu d'un si la créature morte avait une force de 4 ou plus (608.2h)", () => {
    for (const [force, attendu] of [["2", 1], ["4", 2]] as const) {
      let g = enMain();
      let mort: string;
      [g] = put(g, "p1", real("Anax, Hardened in the Forge"));
      [g, mort] = put(g, "p1", ours(force));
      g = resolveAll(act(g, "p1", { type: "moveCard", cardId: mort, to: "graveyard", force: true }));
      expect(jetons(g), `force ${force}`).toHaveLength(attendu);
    }
  });

  it("Alien Invasion : le jeton reçoit un marqueur par marqueur invasion, puis l'enchantement en gagne un", () => {
    let g = enMain();
    let invasion: string;
    [g, invasion] = put(g, "p1", real("Alien Invasion"));
    g = structuredClone(g);
    g.cards[invasion]!.counters = { invasion: 2 };
    g = resolveAll(act(g, "p1", { type: "nextStep", to: "beginCombat" }));
    expect(jetons(g)).toHaveLength(1);
    expect(creatureStats(g, jetons(g)[0]!)).toMatchObject({ power: 3, toughness: 3 });
    expect(g.cards[invasion]!.counters.invasion).toBe(3);
  });
});
