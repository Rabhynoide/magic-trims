// 508.1, 509.1 : les attaquants et les bloqueurs se déclarent avant que quiconque reçoive la priorité (issue #1216).
import { describe, expect, it } from "vitest";
import { ENGINE_VERSION } from "../src/engine-version.js";
import { playableIds, timingBlockedIds } from "../src/playable.js";
import { GameReplay } from "../src/replay.js";
import type { ActionEnvelope } from "../src/actions.js";
import type { CardData, GameState } from "../src/types.js";
import { viewFor } from "../src/view.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, inHand, mana, put, refuse, resolveAll, toMain } from "./argentum-helpers.js";

const creature = (name: string, oracleText = "", extra: Partial<CardData> = {}) =>
  fakeCard(name, { typeLine: "Creature — Beast", manaCost: "{1}", power: "2", toughness: "2", oracleText, ...extra });
const BEAR = creature("Ours");
const PINGER = creature("Prodigal Sorcerer", "{T}: This creature deals 1 damage to any target.");
const SAGE = creature("Sage", "{0}: You gain 1 life.");
const ELF = creature("Llanowar Elves", "{T}: Add {G}.");
const VISCERA = creature("Blood Artist", "Whenever Blood Artist or another creature dies, target player loses 1 life and you gain 1 life.");
const ALTAR = fakeCard("Ashnod's Altar", { typeLine: "Artifact", oracleText: "Sacrifice a creature: Add {C}{C}." });
const PRISON = fakeCard("Ghostly Prison", { typeLine: "Enchantment", oracleText: "Creatures can't attack you unless their controller pays {2} for each creature they control that's attacking you." });
const SOUVENIR = fakeCard("Healing Salve", { typeLine: "Instant", manaCost: "{0}", oracleText: "You gain 3 life." });
const BLOQUEUR = creature("Bloqueur", "Whenever this creature blocks, you gain 1 life.");

const aLAttaque = (g: GameState) => act(g, "p1", { type: "nextStep", to: "declareAttackers" });
const activer = (cardId: string) => ({ type: "activateAbility", cardId, index: 0 }) as const;

describe("Déclaration des attaquants (508.1)", () => {
  it("personne n'agit avant la déclaration ; le joueur actif puis les autres agissent après (508.2)", () => {
    let g = newTestGame(2);
    let ours: string, sage: string, soin: string, autre: string;
    [g, ours] = put(g, "p1", BEAR);
    [g, sage] = put(g, "p1", SAGE);
    [g, soin] = inHand(g, "p1", SOUVENIR);
    [g, autre] = put(g, "p2", SAGE);
    g = aLAttaque(g);
    expect(refuse(g, "p1", activer(sage))).toMatch(/^Déclare d'abord tes attaquants .* début de combat/);
    expect(refuse(g, "p1", { type: "castSpell", cardId: soin })).toMatch(/^Déclare d'abord tes attaquants/);
    expect(refuse(g, "p2", activer(autre))).toMatch(/^Attends la déclaration des attaquants de Alice/);
    const vue = viewFor(g, "p1");
    expect(playableIds(vue).has(soin)).toBe(false);
    expect(timingBlockedIds(vue).has(soin)).toBe(true);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ours, defender: "p2" }] });
    g = act(g, "p1", activer(sage));
    expect(g.stack).toHaveLength(1);
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(41);
    expect(g.combat!.attackers[ours]).toBe("p2");
  });

  it("agir avant l'attaque : au début de combat, puis les attaquants se déclarent", () => {
    let g = newTestGame(2);
    let ours: string, pinger: string;
    [g, ours] = put(g, "p1", BEAR);
    [g, pinger] = put(g, "p1", PINGER);
    g = act(toMain(g), "p1", { type: "nextStep" });
    expect(g.turn.step).toBe("beginCombat");
    g = resolveAll(act(g, "p1", { ...activer(pinger), targets: [{ kind: "player", id: "p2" }] }));
    expect(g.players.p2!.life).toBe(39);
    expect(g.turn.step).toBe("beginCombat");
    g = act(g, "p1", { type: "nextStep" });
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ours, defender: "p2" }] });
    expect(g.combat!.attackersDeclared).toBe(true);
  });

  it("aucun attaquant : les joueurs agissent encore à cette étape", () => {
    let g = newTestGame(2);
    let sage: string;
    [g, sage] = put(g, "p1", SAGE);
    g = act(aLAttaque(g), "p1", { type: "declareAttackers", attackers: [] });
    g = resolveAll(act(g, "p1", activer(sage)));
    expect(g.players.p1!.life).toBe(41);
  });

  it("capacités de mana : seulement si attaquer peut coûter du mana (508.1i)", () => {
    let g = newTestGame(2);
    let ours: string, elfe: string;
    [g, ours] = put(g, "p1", BEAR);
    [g, elfe] = put(g, "p1", ELF);
    expect(refuse(aLAttaque(g), "p1", { type: "tapForMana", cardId: elfe })).toMatch(/^Déclare d'abord/);
    [g] = put(g, "p2", PRISON);
    g = act(aLAttaque(g), "p1", { type: "tapForMana", cardId: elfe });
    expect(g.players.p1!.manaPool.G).toBe(1);
    g = mana(g, "p1", "C");
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ours, defender: "p2" }] });
    expect(g.combat!.attackers[ours]).toBe("p2");
  });

  it("ce qui se déclenche en payant attend la fin de la déclaration (508.2b)", () => {
    let g = newTestGame(2);
    let ours: string, victime: string, autel: string;
    [g, ours] = put(g, "p1", BEAR);
    [g, victime] = put(g, "p1", creature("Victime"));
    [g] = put(g, "p1", VISCERA);
    [g, autel] = put(g, "p1", ALTAR);
    [g] = put(g, "p2", PRISON);
    g = act(aLAttaque(g), "p1", { ...activer(autel), sacrifice: victime });
    expect(g.players.p1!.manaPool.C).toBe(2);
    expect(g.stack).toHaveLength(0);
    expect(g.priority).toBeNull();
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ours, defender: "p2" }] });
    expect(g.stack).toHaveLength(1);
    // Même chose si le joueur quitte l'étape sans attaquer.
    let h = newTestGame(2);
    [h] = put(h, "p1", BEAR);
    [h, victime] = put(h, "p1", creature("Victime"));
    [h] = put(h, "p1", VISCERA);
    [h, autel] = put(h, "p1", ALTAR);
    [h] = put(h, "p2", PRISON);
    h = act(aLAttaque(h), "p1", { ...activer(autel), sacrifice: victime });
    h = act(h, "p1", { type: "passTurn" });
    expect(h.turn.step).toBe("declareAttackers");
    expect(h.stack).toHaveLength(1);
  });

  it("partie enregistrée avec un objet sur la pile avant la déclaration : la pile se résout, puis on attaque", () => {
    let g = newTestGame(2);
    let ours: string, sage: string;
    [g, ours] = put(g, "p1", BEAR);
    [g, sage] = put(g, "p1", SAGE);
    g = aLAttaque(g);
    g = act({ ...g, declarationLibre: true }, "p1", activer(sage));
    delete g.declarationLibre;
    g = resolveAll(g);
    g = act(g, "p1", { type: "declareAttackers", attackers: [{ cardId: ours, defender: "p2" }] });
    expect(g.combat!.attackers[ours]).toBe("p2");
  });

  it("replay : une partie d'avant le moteur 337 se revoit telle quelle, une partie récente suit la règle", () => {
    let g = newTestGame(2);
    let sage: string;
    [g, sage] = put(g, "p1", SAGE);
    const actions: ActionEnvelope[] = [
      { actorId: "p1", action: { type: "nextStep", to: "declareAttackers" } },
      { actorId: "p1", action: activer(sage) },
      { actorId: "p1", action: { type: "passPriority" } },
    ];
    const revoir = (engine: number) => {
      const r = new GameReplay({ start: g, actions, engine });
      while (!r.prepare());
      return r;
    };
    expect(revoir(336)).toMatchObject({ stopped: null, ready: 3 });
    expect(revoir(ENGINE_VERSION).stopped).toMatchObject({ at: 1 });
  });
});

describe("Déclaration des bloqueurs (509.1)", () => {
  it("personne n'agit avant ; les capacités « quand elle bloque » attendent tous les défenseurs", () => {
    let g = newTestGame(3);
    const ids: Record<string, string> = {};
    for (const [nom, joueur, carte] of [["a", "p1", BEAR], ["b", "p1", BEAR], ["sage", "p1", SAGE], ["x", "p2", BLOQUEUR], ["y", "p3", BLOQUEUR], ["s2", "p2", SAGE], ["s3", "p3", SAGE]] as const) [g, ids[nom]] = put(g, joueur, carte);
    g = act(aLAttaque(g), "p1", { type: "declareAttackers", attackers: [{ cardId: ids.a!, defender: "p2" }, { cardId: ids.b!, defender: "p3" }] });
    g = act(g, "p1", { type: "nextStep", to: "declareBlockers" });
    expect(refuse(g, "p2", activer(ids.s2!))).toMatch(/^Déclare d'abord tes bloqueurs/);
    expect(refuse(g, "p1", activer(ids.sage!))).toMatch(/^Attends la déclaration des bloqueurs/);
    g = act(g, "p2", { type: "declareBlockers", blocks: [{ cardId: ids.x!, attackerId: ids.a! }] });
    expect(g.stack).toHaveLength(0);
    expect(refuse(g, "p2", activer(ids.s2!))).toMatch(/^Attends la déclaration des bloqueurs/);
    g = act(g, "p3", { type: "declareBlockers", blocks: [{ cardId: ids.y!, attackerId: ids.b! }] });
    expect(g.stack).toHaveLength(2);
    expect(g.priority!.playerId).toBe("p1");
    g = resolveAll(act(g, "p1", activer(ids.sage!)));
    expect([g.players.p1!.life, g.players.p2!.life, g.players.p3!.life]).toEqual([41, 41, 41]);
  });
});
