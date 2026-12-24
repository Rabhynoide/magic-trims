import { describe, expect, it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { creatureStats } from "../src/combat.js";
import { cardName } from "../src/reducer.js";
import type { CardData, GameState } from "../src/types.js";
import { advanceUntil, endTurn, fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, named, put, resolveAll, toMain } from "./argentum-helpers.js";
import oracle from "./ecarts-retardes-si-oracle.json" with { type: "json" };

// Écarts §4 de l'issue #231 : déclencheurs retardés, conditions « si » et marqueurs (textes Oracle exacts).

function real(name: string, extra: Partial<CardData> = {}): CardData {
  const c = (oracle as Partial<CardData>[]).find((d) => d.name === name);
  if (!c) throw new Error(`Carte absente : ${name}`);
  return fakeCard(name, { ...c, ...extra });
}
const card = (id: string) => ({ kind: "card" as const, id });
const land = (name: string, typeLine: string) => fakeCard(name, { typeLine, oracleText: "" });
const KILL = fakeCard("Meurtre", { typeLine: "Instant", oracleText: "Destroy target creature.", manaCost: "" });

/** Lance un sort gratuit de la main. */
function cast(g: GameState, player: string, data: CardData, targets: { kind: "card"; id: string }[] = [], extra: Record<string, unknown> = {}): GameState {
  let id: string;
  [g, id] = inHand(g, player, { ...data, manaCost: data.manaCost?.includes("X") ? data.manaCost : "" });
  return act(g, player, { type: "castSpell", cardId: id, targets, ...extra } as Parameters<typeof act>[2]);
}
/** Répond au choix demandé pendant la résolution par l'option de ce libellé. */
function choose(g: GameState, label: string | RegExp): GameState {
  const c = g.replacementChoice!;
  const o = c.options.find((x) => (typeof label === "string" ? x.label.includes(label) : label.test(x.label)));
  if (!o) throw new Error(`Option absente : ${c.options.map((x) => x.label).join(" | ")}`);
  return act(g, c.playerId, { type: "chooseReplacement", optionId: o.id });
}
const kill = (g: GameState, id: string) => resolveAll(cast(g, "p1", KILL, [card(id)]));
const main = () => toMain(newTestGame(2));
const triggersOf = (g: GameState, id: string) => g.stack.filter((s) => g.cards[s]!.ability?.sourceId === id);

describe("écarts §4 : les cartes restent gérées", () => {
  it.each((oracle as { name: string }[]).map((c) => c.name))("%s", (name) => {
    expect(cardSupport(real(name))).toEqual({ level: "full", unknown: [] });
  });
});

describe("condition « si » en tête du corps vérifiée au déclenchement (603.4)", () => {
  const upkeep = (hand: number) => {
    let g = newTestGame(2);
    let damia: string;
    [g, damia] = put(g, "p2", real("Damia, Sage of Stone"));
    const z = g.players.p2!.zones;
    while (z.hand.length > hand) { const id = z.hand.pop()!; z.library.push(id); g.cards[id]!.zone = "library"; }
    while (z.hand.length < hand) { const id = z.library.pop()!; z.hand.push(id); g.cards[id]!.zone = "hand"; }
    g = endTurn(g, "p1");
    return { g, damia };
  };
  it("Damia : aucun déclenchement avec sept cartes en main", () => {
    const { g, damia } = upkeep(7);
    expect(g.turn.step).toBe("upkeep");
    expect(triggersOf(g, damia)).toEqual([]);
  });
  it("Damia : avec quatre cartes, elle en pioche trois", () => {
    const { g, damia } = upkeep(4);
    expect(triggersOf(g, damia)).toHaveLength(1);
    expect(resolveAll(g).players.p2!.zones.hand).toHaveLength(7);
  });

  const warfare = (deserts: number) => {
    let g = main();
    let src: string;
    [g, src] = put(g, "p1", real("Desert Warfare"));
    for (let i = 0; i < deserts; i++) [g] = put(g, "p1", land(`Désert ${i}`, "Land — Desert"));
    return { g: act(g, "p1", { type: "nextStep", to: "beginCombat" }), src };
  };
  it("Desert Warfare : quatre Déserts ne déclenchent rien, cinq oui", () => {
    const four = warfare(4), five = warfare(5);
    expect(triggersOf(four.g, four.src)).toEqual([]);
    expect(triggersOf(five.g, five.src)).toHaveLength(1);
    expect(named(resolveAll(five.g), "p1", "Sand Warrior")).toHaveLength(5);
  });

  it("Emeria : « seven or more Plains » compte les Plaines (sept oui, six non)", () => {
    for (const n of [6, 7]) {
      let g = newTestGame(2);
      let src: string, dead: string;
      [g, src] = put(g, "p2", real("Emeria, the Sky Ruin"));
      [g, dead] = put(g, "p2", creature("Ours", 2, 2));
      g = act(g, "p2", { type: "moveCard", cardId: dead, to: "graveyard", force: true });
      // La main ne suffit pas pour sept Plaines : les suivantes viennent de la bibliothèque.
      for (let i = 0; i < n; i++) {
        const id = g.players.p2!.zones.library[0]!;
        g.cardData[g.cards[id]!.cardId] = { ...land(`Plaine ${i}`, "Basic Land — Plains"), id: g.cards[id]!.cardId };
        g = act(g, "p2", { type: "moveCard", cardId: id, to: "battlefield", force: true });
      }
      g = endTurn(g, "p1");
      expect(triggersOf(g, src)).toHaveLength(n === 7 ? 1 : 0);
    }
  });
});

describe("dernière information connue", () => {
  it("Hulkling : la créature arrivée meurt avant la résolution, sa force d'alors est comparée (608.2h)", () => {
    let g = main();
    let hulk: string, big: string;
    [g, hulk] = put(g, "p1", real("Hulkling, Burgeoning Bruiser"));
    [g, big] = put(g, "p1", creature("Géant", 5, 5));
    expect(triggersOf(g, hulk)).toHaveLength(1);
    g = kill(g, big);
    expect(g.cards[big]!.zone).toBe("graveyard");
    expect(g.cards[hulk]!.counters["+1/+1"]).toBe(1);
  });

  it("Monstrous Vortex : la force « * » d'un sort est calculée sur la pile (208.2a)", () => {
    const STAR = (lands: number) => {
      let g = main();
      let src: string;
      [g, src] = put(g, "p1", real("Monstrous Vortex"));
      for (let i = 0; i < lands; i++) [g] = put(g, "p1", land(`Forêt ${i}`, "Basic Land — Forest"));
      g = cast(g, "p1", creature("Colosse", 0, 0, { power: "*", toughness: "*", oracleText: "Colosse's power and toughness are each equal to the number of lands you control." }));
      return triggersOf(g, src).length;
    };
    expect(STAR(4)).toBe(0);
    expect(STAR(5)).toBe(1);
  });
});

describe("marqueurs (122.6, 614)", () => {
  const WALKER = fakeCard("Stratège", { typeLine: "Legendary Planeswalker — Test", oracleText: "+1: You gain 1 life.\n−2: You gain 2 life.", loyalty: "3" } as Partial<CardData>);
  it("Doubling Season : loyauté d'arrivée doublée, coût de loyauté non doublé", () => {
    let g = main();
    let pw: string;
    [g] = put(g, "p1", real("Doubling Season"));
    [g, pw] = put(g, "p1", WALKER);
    expect(g.cards[pw]!.counters.loyalty).toBe(6);
    g = act(g, "p1", { type: "activateAbility", cardId: pw, index: 0, targets: [] });
    expect(g.cards[pw]!.counters.loyalty).toBe(7);
  });

  it("Doubling Season : les marqueurs d'arrivée d'une créature et d'une Saga sont doublés (614.16)", () => {
    let g = main();
    let hydra: string, saga: string;
    [g] = put(g, "p1", real("Doubling Season"));
    [g, hydra] = put(g, "p1", creature("Hydre", 0, 0, { oracleText: "This creature enters with two +1/+1 counters on it." }));
    expect(g.cards[hydra]!.counters["+1/+1"]).toBe(4);
    [g, saga] = put(g, "p1", fakeCard("Épopée", { typeLine: "Enchantment — Saga", oracleText: "I — You gain 1 life.\nII — You gain 10 life.\nIII — Draw a card." }));
    expect(g.cards[saga]!.counters.lore).toBe(2);
    // 714.2b : les chapitres I et II se déclenchent tous les deux.
    const life = g.players.p1!.life;
    for (let i = 0; i < 4 && g.triggerOrder?.length; i++) g = act(g, "p1", { type: "orderTriggers", ids: g.triggerOrder[0]!.ids });
    expect(resolveAll(g).players.p1!.life).toBe(life + 11);
  });

  it("les marqueurs d'arrivée sont « mis » sur la créature une fois arrivée (122.6)", () => {
    let g = main();
    [g] = put(g, "p1", fakeCard("Témoin", { typeLine: "Enchantment", oracleText: "Whenever you put one or more +1/+1 counters on a creature you control, you gain 1 life." }));
    const life = g.players.p1!.life;
    [g] = put(g, "p1", creature("Hydre", 0, 0, { oracleText: "This creature enters with two +1/+1 counters on it." }));
    expect(resolveAll(g).players.p1!.life).toBe(life + 1);
  });

  it("deux sortes de marqueurs mises par un même effet : « one or more counters » se déclenche une fois (603.2c)", () => {
    let g = main();
    let bear: string;
    [g] = put(g, "p1", fakeCard("Témoin", { typeLine: "Enchantment", oracleText: "Whenever you put one or more counters on a creature, you gain 1 life." }));
    [g, bear] = put(g, "p1", creature("Ours", 2, 2));
    const life = g.players.p1!.life;
    g = resolveAll(cast(g, "p1", fakeCard("Don", { typeLine: "Instant", oracleText: "Put a +1/+1 counter and a flying counter on target creature." }), [card(bear)]));
    expect(g.cards[bear]!.counters).toMatchObject({ "+1/+1": 1, flying: 1 });
    expect(g.players.p1!.life).toBe(life + 1);
  });
});

describe("déclencheurs retardés sur les objets de l'effet précédent (603.7)", () => {
  it("Skeletonize : la créature blessée qui meurt ce tour-ci donne un Squelette, une autre non", () => {
    let g = main();
    let hurt: string, other: string;
    [g, hurt] = put(g, "p2", creature("Blessée", 5, 5));
    [g, other] = put(g, "p2", creature("Autre", 5, 5));
    g = resolveAll(cast(g, "p1", real("Skeletonize"), [card(hurt)]));
    expect(g.cards[hurt]!.damage).toBe(3);
    g = kill(g, other);
    expect(named(g, "p1", "Skeleton")).toHaveLength(0);
    g = kill(g, hurt);
    expect(named(g, "p1", "Skeleton")).toHaveLength(1);
  });

  it("Skeletonize : trois blessures mortelles déclenchent aussi", () => {
    let g = main();
    let hurt: string;
    [g, hurt] = put(g, "p2", creature("Petite", 2, 2));
    g = resolveAll(cast(g, "p1", real("Skeletonize"), [card(hurt)]));
    expect(g.cards[hurt]!.zone).toBe("graveyard");
    expect(named(g, "p1", "Skeleton")).toHaveLength(1);
  });

  it("Skeletonize : plus rien au tour suivant", () => {
    let g = main();
    let hurt: string;
    [g, hurt] = put(g, "p2", creature("Blessée", 5, 5));
    g = resolveAll(cast(g, "p1", real("Skeletonize"), [card(hurt)]));
    g = toMain(endTurn(g, "p1"));
    g = act(g, "p2", { type: "moveCard", cardId: hurt, to: "graveyard", force: true });
    expect(named(resolveAll(g), "p1", "Skeleton")).toHaveLength(0);
  });

  it("Reincarnation : une carte du cimetière du propriétaire revient quand la créature meurt", () => {
    let g = main();
    let victim: string, old: string;
    [g, victim] = put(g, "p2", creature("Victime", 2, 2));
    [g, old] = put(g, "p2", creature("Ancêtre", 4, 4));
    g = act(g, "p2", { type: "moveCard", cardId: old, to: "graveyard", force: true });
    g = resolveAll(cast(g, "p1", real("Reincarnation"), [card(victim)]));
    g = kill(g, victim);
    // Le choix entre les deux cartes de créature (la victime y est aussi) revient au contrôleur du sort.
    expect(g.replacementChoice?.playerId).toBe("p1");
    g = resolveAll(choose(g, "Ancêtre"));
    expect(g.cards[old]).toMatchObject({ zone: "battlefield", controllerId: "p2" });
    expect(g.cards[victim]!.zone).toBe("graveyard");
  });

  it("T'Pring : le combat est facultatif ; la morte du combat fait piocher", () => {
    let g = main();
    let mine: string, foe: string, tp: string;
    [g, mine] = put(g, "p1", creature("Championne", 5, 5));
    [g, foe] = put(g, "p2", creature("Rivale", 2, 2));
    [g, tp] = put(g, "p1", real("T'Pring, Never Parted"));
    const hand = g.players.p1!.zones.hand.length;
    const ab = triggersOf(g, tp)[0]!;
    if (g.cards[ab]!.ability!.needsTargets) g = act(g, "p1", { type: "chooseTargets", cardId: ab, targets: [card(mine), card(foe)] });
    g = resolveAll(g);
    expect(g.replacementChoice?.playerId).toBe("p1");
    const refused = resolveAll(choose(g, /^(?:Non|Ne pas|Refuser)/));
    expect(refused.cards[foe]!.zone).toBe("battlefield");
    g = resolveAll(choose(g, /^(?:Oui|Se battre|Elles se battent|Combattre)/));
    expect(g.cards[foe]!.zone).toBe("graveyard");
    expect(g.cards[mine]!.damage).toBe(2);
    expect(g.players.p1!.zones.hand).toHaveLength(hand + 1);
  });
});

describe("copies « until your next turn » (611.2b, 707.9)", () => {
  it("Volrath devient la copie jusqu'au prochain tour de son contrôleur, puis redevient lui-même", () => {
    let g = main();
    let vol: string, foe: string;
    [g, vol] = put(g, "p1", real("Volrath, the Shapestealer"));
    [g, foe] = put(g, "p2", creature("Modèle", 2, 2));
    g = act(g, "p1", { type: "adjustCardCounter", cardId: foe, kind: "+1/+1", delta: 1 });
    g = mana(g, "p1", "CC");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: vol, index: 0, targets: [card(foe)] }));
    expect(cardName(g, g.cards[vol]!)).toBe("Modèle");
    expect(creatureStats(g, g.cards[vol]!)).toMatchObject({ power: 7, toughness: 5 });
    // La copie garde la capacité : elle s'active encore, sous son nouveau nom (201.5).
    const again = resolveAll(act(g, "p1", { type: "activateAbility", cardId: vol, index: 0, targets: [card(foe)] }));
    expect(cardName(again, again.cards[vol]!)).toBe("Modèle");
    g = endTurn(again, "p1");
    expect(cardName(g, g.cards[vol]!)).toBe("Modèle");
    g = advanceUntil(g, (s) => s.turn.step === "main1");
    g = endTurn(g, "p2");
    expect(g.turn.activePlayerId).toBe("p1");
    expect(cardName(g, g.cards[vol]!)).toBe("Volrath, the Shapestealer");
  });

  it("Shapesharer : la cible redevient elle-même au prochain tour du lanceur", () => {
    let g = main();
    let shape: string, foe: string;
    [g, shape] = put(g, "p1", real("Shapesharer", { keywords: ["Changeling"] }));
    [g, foe] = put(g, "p2", creature("Modèle", 4, 4));
    g = mana(g, "p1", "UCC");
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: shape, index: 0, targets: [card(shape), card(foe)] }));
    expect(cardName(g, g.cards[shape]!)).toBe("Modèle");
    g = endTurn(advanceUntil(endTurn(g, "p1"), (s) => s.turn.step === "main1"), "p2");
    expect(cardName(g, g.cards[shape]!)).toBe("Shapesharer");
  });
});

describe("une capacité activée peut cibler le permanent qui la porte (115.5)", () => {
  it("« {T}: Target creature gets +1/+1 » sur elle-même", () => {
    let g = main();
    let self: string;
    [g, self] = put(g, "p1", creature("Entraîneuse", 1, 1, { oracleText: "{T}: Target creature gets +1/+1 until end of turn." }));
    g = resolveAll(act(g, "p1", { type: "activateAbility", cardId: self, index: 0, targets: [card(self)] }));
    expect(creatureStats(g, g.cards[self]!).power).toBe(2);
  });
  it("« another target creature » l'exclut toujours", () => {
    let g = main();
    let self: string;
    [g, self] = put(g, "p1", creature("Entraîneuse", 1, 1, { oracleText: "{T}: Another target creature gets +1/+1 until end of turn." }));
    expect(() => act(g, "p1", { type: "activateAbility", cardId: self, index: 0, targets: [card(self)] })).toThrow(/Cible invalide/);
  });
});

describe("blessures successives d'une même résolution (603.2c)", () => {
  it("deux phrases : deux événements ; une seule phrase : un seul", () => {
    const TEMOIN = creature("Porte-malheur", 1, 9, { oracleText: "Whenever this creature is dealt damage, you gain that much life." });
    const once = (oracleText: string) => {
      let g = main();
      let foe: string;
      [g, foe] = put(g, "p1", TEMOIN);
      g = cast(g, "p1", fakeCard("Foudres", { typeLine: "Instant", oracleText }), [card(foe)]);
      g = act(act(g, "p1", { type: "passPriority" }), "p2", { type: "passPriority" });
      return triggersOf(g, foe).length + (g.triggerOrder ?? []).flatMap((o) => o.ids).filter((id) => !g.stack.includes(id)).length;
    };
    expect(once("Foudres deals 3 damage to target creature.")).toBe(1);
    expect(once("Foudres deals 1 damage to target creature. Foudres deals 1 damage to that creature.")).toBe(2);
  });
});
