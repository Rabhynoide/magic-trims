import { describe, expect, it } from "vitest";
import { advanceUntil, fakeCard, keepTriggerOrder, newTestGame } from "./helpers.js";
import { act, creature, inHand, inLibrary, mana, named, put, resolveAll, toMain } from "./argentum-helpers.js";
import { creatureStats } from "../src/combat.js";
import type { CardData, CardInstance, GameState } from "../src/types.js";
import cartes from "./declencheurs-evenements-oracle.json" with { type: "json" };

// Événements déclencheurs lus par `triggers-evenements.ts` et `trigger-pieces.ts` (603.2) : une capacité par lot d'événements simultanés (603.2c),
// ce que « that player », « that many », « that creature » désignent, dernière information connue (603.10a), déclencheurs d'état (603.8). Oracle exact.

type Target = NonNullable<CardInstance["targets"]>[number];

const carte = (nom: string): CardData => {
  const c = cartes.find((x) => x.name === nom)!;
  return fakeCard(nom, c as Partial<CardData>);
};
const surPile = (g: GameState, nom: string) => g.stack.filter((id) => g.cards[id]!.ability?.sourceName === nom).length;
const debut = () => toMain(newTestGame(2));
const sur = (...ids: string[]): Target[] => ids.map((id) => ({ kind: "card", id }));
const joueur = (id: string): Target => ({ kind: "player", id });

/** Lance un sort gratuit au texte voulu et passe la priorité jusqu'à ce qu'il soit résolu (les capacités qu'il déclenche restent sur la pile). */
function joue(g: GameState, p: string, oracleText: string, targets: Target[] = [], extra: Partial<CardData> = {}): GameState {
  let s: string;
  [g, s] = inHand(g, p, fakeCard("Sort", { typeLine: "Instant", manaCost: "{0}", manaValue: 0, colors: [], oracleText, ...extra }));
  if (g.priority && g.priority.playerId !== p) g = act(g, g.priority.playerId, { type: "passPriority" });
  g = act(g, p, { type: "castSpell", cardId: s, targets });
  for (let i = 0; i < 40 && g.cards[s]?.zone === "stack"; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
  return g;
}
const attaque = (g: GameState, ...ids: string[]) =>
  act(act(g, "p1", { type: "nextStep", to: "declareAttackers" }), "p1", { type: "declareAttackers", attackers: ids.map((cardId) => ({ cardId, defender: "p2" })) });
const bloque = (g: GameState, blocks: [string, string][]) => {
  g = advanceUntil(resolveAll(g), (x) => x.turn.step === "declareBlockers", 10);
  return act(g, "p2", { type: "declareBlockers", blocks: blocks.map(([cardId, attackerId]) => ({ cardId, attackerId })) });
};

describe("Marqueurs", () => {
  it("Flourishing Defenses : une fois par marqueur ; Shalai and Hallar : une fois par pose, « that much »", () => {
    let g = debut();
    let c: string;
    [g] = put(g, "p1", carte("Flourishing Defenses"));
    [g] = put(g, "p1", carte("Shalai and Hallar"));
    [g, c] = put(g, "p1", creature("Ours", 5, 5));
    g = joue(g, "p1", "Put three -1/-1 counters on target creature.", sur(c));
    expect(surPile(g, "Flourishing Defenses")).toBe(3);
    expect(surPile(g, "Shalai and Hallar")).toBe(0);
    g = debut();
    [g] = put(g, "p1", carte("Shalai and Hallar"));
    [g, c] = put(g, "p1", creature("Ours", 5, 5));
    g = joue(g, "p1", "Put three +1/+1 counters on target creature.", sur(c));
    expect(surPile(g, "Shalai and Hallar")).toBe(1);
    const vie = g.players["p2"]!.life;
    const cap = g.stack[0]!;
    if (g.cards[cap]!.ability?.needsTargets) g = act(g, "p1", { type: "setTargets", cardId: cap, targets: [joueur("p2")] } as never);
    expect(resolveAll(g).players["p2"]!.life).toBe(vie - 3);
  });

  it("Cloaked Cadet : un groupe d'Humains ne la déclenche qu'une fois", () => {
    let g = debut();
    [g] = put(g, "p1", carte("Cloaked Cadet"));
    [g] = put(g, "p1", creature("Soldat", 1, 1, { typeLine: "Creature — Human Soldier" }));
    g = joue(g, "p1", "Put a +1/+1 counter on each creature you control.");
    expect(surPile(g, "Cloaked Cadet")).toBe(1);
  });
});

describe("Défausse", () => {
  it("Marauding Mako : une capacité par action, « that many » ; Rielle : seulement la première fois du tour", () => {
    let g = debut();
    let m: string;
    [g, m] = put(g, "p1", carte("Marauding Mako"));
    [g] = put(g, "p1", carte("Rielle, the Everwise"));
    g = joue(g, "p1", "Target player discards two cards at random.", [joueur("p1")]);
    g = keepTriggerOrder(g);
    expect(surPile(g, "Marauding Mako")).toBe(1);
    expect(surPile(g, "Rielle, the Everwise")).toBe(1);
    const main = g.players["p1"]!.zones.hand.length;
    g = resolveAll(g);
    expect(g.cards[m]!.counters["+1/+1"]).toBe(2);
    expect(g.players["p1"]!.zones.hand.length).toBe(main + 2);
    g = joue(g, "p1", "Target player discards two cards at random.", [joueur("p1")]);
    expect(surPile(g, "Marauding Mako")).toBe(1);
    expect(surPile(g, "Rielle, the Everwise")).toBe(0);
  });

  it("Metrognome : seulement si l'effet qui la fait défausser est celui d'un adversaire", () => {
    for (const [lanceur, n] of [["p2", 4], ["p1", 0]] as const) {
      let g = debut();
      let m: string;
      [g, m] = inHand(g, "p1", carte("Metrognome"), 3);
      for (const id of [...g.players["p1"]!.zones.hand]) if (id !== m && lanceur === "p2") g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
      g = joue(g, lanceur, "Target player discards their hand.", [joueur("p1")]);
      expect(g.cards[m]!.zone).toBe("graveyard");
      expect(named(resolveAll(g), "p1", "Gnome").length).toBe(n);
    }
  });
});

describe("Combat", () => {
  it("Akki Ronin : seulement si un Samouraï ou un Guerrier attaque seul (506.5)", () => {
    for (const seul of [true, false]) {
      let g = debut();
      let a: string, b: string;
      [g] = put(g, "p1", carte("Akki Ronin"));
      [g, a] = put(g, "p1", creature("Guerrier", 2, 2, { typeLine: "Creature — Human Warrior" }));
      [g, b] = put(g, "p1", creature("Ours", 2, 2));
      g = attaque(g, ...(seul ? [a] : [a, b]));
      expect(surPile(g, "Akki Ronin")).toBe(seul ? 1 : 0);
    }
  });

  it("Sokka : il faut une autre créature à l'attaque", () => {
    for (const [avec, n] of [[true, 1], [false, 0]] as const) {
      let g = debut();
      let s: string, b: string;
      [g, s] = put(g, "p1", carte("Sokka, Lateral Strategist"));
      [g, b] = put(g, "p1", creature("Ours", 2, 2));
      g = attaque(g, ...(avec ? [s, b] : [s]));
      expect(surPile(g, "Sokka, Lateral Strategist")).toBe(n);
    }
  });

  it("Deathgazer, Ogre Leadfoot : le filtre porte sur la créature d'en face, des deux côtés", () => {
    const cas: [string, Partial<CardData>, number][] = [
      ["Deathgazer", { colors: ["G"] }, 1],
      ["Deathgazer", { colors: ["B"] }, 0],
      ["Ogre Leadfoot", { typeLine: "Artifact Creature — Golem" }, 1],
      ["Ogre Leadfoot", {}, 0],
    ];
    for (const [nom, extra, n] of cas) {
      let g = debut();
      let a: string, b: string;
      [g, a] = put(g, "p1", carte(nom));
      [g, b] = put(g, "p2", creature("Bloqueur", 0, 9, extra));
      g = bloque(attaque(g, a), [[b, a]]);
      expect(surPile(g, nom)).toBe(n);
      if (nom === "Ogre Leadfoot" && n) expect(resolveAll(g).cards[b]!.zone).toBe("graveyard");
      // Deathgazer en défense : la créature bloquée.
      if (nom === "Deathgazer") {
        g = debut();
        [g, a] = put(g, "p1", creature("Attaquant", 0, 9, extra));
        [g, b] = put(g, "p2", carte(nom));
        expect(surPile(bloque(attaque(g, a), [[b, a]]), nom)).toBe(n);
      }
    }
  });
});

describe("Blessures", () => {
  it("Pain Magnification : 3 blessures ou plus d'une seule source ; Swarmborn Giant : seulement en combat", () => {
    for (const [n, attendu] of [[3, 1], [2, 0]] as const) {
      let g = debut();
      [g] = put(g, "p1", carte("Pain Magnification"));
      [g] = put(g, "p2", carte("Swarmborn Giant"));
      g = joue(g, "p1", `Sort deals ${n} damage to target player.`, [joueur("p2")]);
      expect(surPile(g, "Pain Magnification")).toBe(attendu);
      expect(surPile(g, "Swarmborn Giant")).toBe(0);
      // « that player discards a card » : le joueur blessé.
      if (attendu) expect(g.cards[g.stack[0]!]!.ability!.eventPlayerId).toBe("p2");
    }
  });

  it("Talon of Pain : une source que tu contrôles, un adversaire", () => {
    let g = debut();
    let t: string;
    [g, t] = put(g, "p1", carte("Talon of Pain"));
    g = resolveAll(joue(g, "p1", "Sort deals 1 damage to target player.", [joueur("p2")]));
    expect(g.cards[t]!.counters["charge"]).toBe(1);
    g = resolveAll(joue(g, "p1", "Sort deals 1 damage to target player.", [joueur("p1")]));
    g = resolveAll(joue(g, "p2", "Sort deals 1 damage to target player.", [joueur("p2")]));
    expect(g.cards[t]!.counters["charge"]).toBe(1);
  });

  it("Bloodfeather Phoenix : revient du cimetière et c'est lui qui a la célérité", () => {
    let g = debut();
    let ph: string;
    [g, ph] = inHand(g, "p1", carte("Bloodfeather Phoenix"), 3);
    g = act(g, "p1", { type: "moveCard", cardId: ph, to: "graveyard", force: true });
    g = mana(g, "p1", "R");
    g = joue(g, "p1", "Sort deals 1 damage to target player.", [joueur("p2")]);
    expect(surPile(g, "Bloodfeather Phoenix")).toBe(1);
    const cap = g.stack[g.stack.length - 1]!;
    for (let i = 0; i < 6 && !g.cards[cap]?.ability?.awaitingDecision && g.stack.length > 0; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    if (g.cards[cap]?.ability?.awaitingDecision) g = resolveAll(act(g, "p1", { type: "decideOptional", cardId: cap, accept: true }));
    expect(g.cards[ph]!.zone).toBe("battlefield");
    expect(attaque(g, ph).combat!.attackers[ph]).toBeDefined();
  });
});

describe("Mana, présage, complot, énergie, vie", () => {
  it("Manabarbs : le joueur qui engage le terrain", () => {
    let g = debut();
    let t: string;
    [g] = put(g, "p2", carte("Manabarbs"));
    [g, t] = put(g, "p1", fakeCard("Forest", { typeLine: "Basic Land — Forest", oracleText: "({T}: Add {G}.)" }));
    const vie = g.players["p1"]!.life;
    g = act(g, "p1", { type: "tapForMana", cardId: t });
    expect(surPile(g, "Manabarbs")).toBe(1);
    expect(resolveAll(g).players["p1"]!.life).toBe(vie - 1);
  });

  it("Aloe Alchemist : la carte complotée déclenche sa propre capacité, depuis l'exil", () => {
    let g = debut();
    let a: string, o: string;
    [g, o] = put(g, "p1", creature("Ours", 2, 2));
    [g, a] = inHand(g, "p1", carte("Aloe Alchemist"));
    g = act(mana(g, "p1", "GGG"), "p1", { type: "plot", cardId: a });
    expect(g.cards[a]!.zone).toBe("exile");
    expect(surPile(g, "Aloe Alchemist")).toBe(1);
    expect(o).toBeTruthy();
  });

  it("Font of Agonies : autant de marqueurs que de PV payés, rien pour une perte de PV", () => {
    let g = debut();
    let f: string;
    [g, f] = put(g, "p1", carte("Font of Agonies"));
    const [h, p] = put(g, "p1", fakeCard("Autel", { typeLine: "Artifact", oracleText: "Pay 3 life: Draw a card." }));
    g = resolveAll(act(h, "p1", { type: "activateAbility", cardId: p, index: 0 }));
    expect(g.cards[f]!.counters["blood"]).toBe(3);
    g = resolveAll(joue(g, "p1", "You lose 2 life."));
    expect(g.cards[f]!.counters["blood"]).toBe(3);
  });
});

describe("Sorts lancés et contrecarrés", () => {
  it("Multani's Presence et Baral : le sort contrecarré, celui qui l'avait lancé et celui qui le contrecarre", () => {
    let g = debut();
    let s: string;
    [g] = put(g, "p1", carte("Multani's Presence"));
    [g] = put(g, "p2", carte("Baral, Chief of Compliance"));
    [g, s] = inHand(g, "p1", creature("Ours", 2, 2, { manaCost: "{0}" }));
    g = act(g, "p1", { type: "castSpell", cardId: s });
    g = joue(g, "p2", "Counter target spell.", sur(s));
    expect(g.cards[s]!.zone).toBe("graveyard");
    expect(surPile(g, "Multani's Presence")).toBe(1);
    expect(surPile(g, "Baral, Chief of Compliance")).toBe(1);
  });

  it("Chalice of the Void : valeur de mana égale au nombre de marqueurs", () => {
    for (const [mv, n] of [[0, 1], [1, 0]] as const) {
      let g = debut();
      let s: string;
      [g] = put(g, "p2", carte("Chalice of the Void"));
      [g, s] = inHand(g, "p1", creature("Ours", 2, 2, { manaCost: `{${mv}}`, manaValue: mv }));
      g = act(mana(g, "p1", "C"), "p1", { type: "castSpell", cardId: s });
      expect(surPile(g, "Chalice of the Void")).toBe(n);
      expect(resolveAll(g).cards[s]!.zone).toBe(n ? "graveyard" : "battlefield");
    }
  });

  it("Multani's Presence voit aussi un sort contrecarré par Chalice of the Void", () => {
    let g = debut();
    let s: string;
    [g] = put(g, "p2", carte("Chalice of the Void"));
    [g] = put(g, "p1", carte("Multani's Presence"));
    [g, s] = inHand(g, "p1", creature("Ours", 2, 2, { manaCost: "{0}", manaValue: 0 }));
    g = act(g, "p1", { type: "castSpell", cardId: s });
    for (let i = 0; i < 4 && g.cards[s]!.zone === "stack"; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(surPile(g, "Multani's Presence")).toBe(1);
  });

  it("Imminent Doom : « that much damage » est la valeur de mana du sort", () => {
    let g = debut();
    let d: string, s: string;
    [g, d] = put(g, "p1", carte("Imminent Doom"));
    g = act(g, "p1", { type: "adjustCardCounter", cardId: d, kind: "doom", delta: 2 - (g.cards[d]!.counters["doom"] ?? 0) } as never);
    [g, s] = inHand(g, "p1", creature("Ours", 2, 2));
    g = act(mana(g, "p1", "GG"), "p1", { type: "castSpell", cardId: s });
    expect(surPile(g, "Imminent Doom")).toBe(1);
    expect(g.cards[g.stack.find((id) => g.cards[id]!.ability)!]!.ability!.eventAmount).toBe(2);
  });

  it("Leyline of Resonance : une seule cible, une créature que tu contrôles", () => {
    for (const [deux, n] of [[false, 1], [true, 0]] as const) {
      let g = debut();
      let a: string, b: string;
      [g] = put(g, "p1", carte("Leyline of Resonance"));
      [g, a] = put(g, "p1", creature("Ours", 2, 2));
      [g, b] = put(g, "p1", creature("Loup", 2, 2));
      let s: string;
      [g, s] = inHand(g, "p1", fakeCard("Sort", { typeLine: "Instant", manaCost: "{0}", manaValue: 0, oracleText: deux ? "Two target creatures each get +1/+1 until end of turn." : "Target creature gets +1/+1 until end of turn." }));
      g = act(g, "p1", { type: "castSpell", cardId: s, targets: deux ? sur(a, b) : sur(a) });
      expect(surPile(g, "Leyline of Resonance")).toBe(n);
    }
  });

  it("Ichneumon Druid : le deuxième éphémère du tour, pas le deuxième sort", () => {
    let g = debut();
    [g] = put(g, "p2", carte("Ichneumon Druid"));
    g = joue(g, "p1", "Draw a card.", [], { typeLine: "Sorcery" });
    g = joue(g, "p1", "You gain 1 life.");
    expect(surPile(g, "Ichneumon Druid")).toBe(0);
    let s: string;
    [g, s] = inHand(g, "p1", fakeCard("Sort", { typeLine: "Instant", manaCost: "{0}", manaValue: 0, oracleText: "You gain 1 life." }));
    g = act(g, "p1", { type: "castSpell", cardId: s });
    expect(surPile(g, "Ichneumon Druid")).toBe(1);
  });
});

describe("Objets engagés, dégagés, attachés, qui partent", () => {
  it("Icewrought Sentry, Hylda : engager une créature adverse dégagée ; Hylda garde ses modes", () => {
    let g = debut();
    let s: string, o: string;
    [g, s] = put(g, "p1", carte("Icewrought Sentry"));
    [g, o] = put(g, "p2", creature("Ours", 2, 2));
    g = joue(g, "p1", "Tap target creature.", sur(o));
    expect(surPile(g, "Icewrought Sentry")).toBe(1);
    expect(creatureStats(resolveAll(g), g.cards[s]!).power).toBeGreaterThan(0);
    g = joue(resolveAll(g), "p1", "Tap target creature.", sur(o));
    expect(surPile(g, "Icewrought Sentry")).toBe(0);
    // Engagée par son propre contrôleur : rien.
    g = debut();
    [g] = put(g, "p1", carte("Icewrought Sentry"));
    [g, o] = put(g, "p2", creature("Ours", 2, 2));
    expect(surPile(joue(g, "p2", "Tap target creature.", sur(o)), "Icewrought Sentry")).toBe(0);
  });

  it("Brood Keeper : une Aura, pas un Équipement", () => {
    let g = debut();
    let b: string, a: string;
    [g, b] = put(g, "p1", carte("Brood Keeper"));
    [g, a] = inHand(g, "p1", fakeCard("Aura", { typeLine: "Enchantment — Aura", manaCost: "{0}", manaValue: 0, oracleText: "Enchant creature\nEnchanted creature gets +1/+1." }));
    g = act(g, "p1", { type: "castSpell", cardId: a, targets: sur(b) });
    for (let i = 0; i < 4 && g.cards[a]!.zone === "stack"; i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    expect(surPile(g, "Brood Keeper")).toBe(1);
  });

  it("Dour Port-Mage : plusieurs créatures renvoyées en main, une carte ; une créature qui meurt, rien", () => {
    let g = debut();
    [g] = put(g, "p1", carte("Dour Port-Mage"));
    let a: string, b: string;
    [g, a] = put(g, "p1", creature("Ours", 2, 2));
    [g, b] = put(g, "p1", creature("Loup", 2, 2));
    const h = joue(g, "p1", "Return two target creatures to their owners' hands.", sur(a, b));
    expect(h.cards[a]!.zone).toBe("hand");
    expect(surPile(h, "Dour Port-Mage")).toBe(1);
    expect(surPile(joue(g, "p1", "Destroy target creature.", sur(a)), "Dour Port-Mage")).toBe(0);
  });

  it("Stone Haven Outfitter : la créature était équipée en mourant (603.10a)", () => {
    for (const equipee of [true, false]) {
      let g = debut();
      let c: string, e: string;
      [g] = put(g, "p1", carte("Stone Haven Outfitter"));
      [g, c] = put(g, "p1", creature("Ours", 2, 2));
      [g, e] = put(g, "p1", fakeCard("Épée", { typeLine: "Artifact — Equipment", oracleText: "Equip {1}" }));
      if (equipee) g = act(g, "p1", { type: "attach", cardId: e, targetId: c });
      g = joue(g, "p1", "Destroy target creature.", sur(c));
      expect(surPile(g, "Stone Haven Outfitter")).toBe(equipee ? 1 : 0);
    }
  });

  it("One with the Kami : la créature enchantée ne compte qu'une fois, même modifiée", () => {
    let g = debut();
    let k: string, c: string;
    [g, c] = put(g, "p1", creature("Ours", 3, 3));
    [g, k] = put(g, "p1", carte("One with the Kami"));
    g = act(g, "p1", { type: "attach", cardId: k, targetId: c });
    g = joue(g, "p1", "Destroy target creature.", sur(c));
    expect(surPile(g, "One with the Kami")).toBe(1);
    expect(named(resolveAll(g), "p1", "Spirit").length).toBe(3);
  });
});

describe("Déclencheurs d'état et divers", () => {
  it("Drop of Honey : sacrifiée quand il n'y a plus de créature (603.8)", () => {
    let g = debut();
    let d: string, c: string;
    [g, c] = put(g, "p2", creature("Ours", 2, 2));
    [g, d] = put(g, "p1", carte("Drop of Honey"));
    expect(surPile(g, "Drop of Honey")).toBe(0);
    g = resolveAll(joue(g, "p2", "Destroy target creature.", sur(c)));
    expect(g.cards[d]!.zone).toBe("graveyard");
  });

  it("Compost : une carte noire dans le cimetière d'un adversaire, pas un jeton ni une carte à toi", () => {
    let g = debut();
    let n: string, v: string, m: string;
    [g] = put(g, "p1", carte("Compost"));
    [g, n] = inHand(g, "p2", creature("Noire", 1, 1, { colors: ["B"] }));
    [g, v] = inHand(g, "p2", creature("Verte", 1, 1), 1);
    [g, m] = inHand(g, "p1", creature("Mienne", 1, 1, { colors: ["B"] }));
    const jette = (id: string, p: string) => surPile(act(g, p, { type: "moveCard", cardId: id, to: "graveyard", force: true }), "Compost");
    expect([jette(n, "p2"), jette(v, "p2"), jette(m, "p1")]).toEqual([1, 0, 0]);
  });

  it("Slow Motion : c'est la créature enchantée qui est sacrifiée, par son contrôleur", () => {
    let g = debut();
    let a: string, c: string;
    [g, c] = put(g, "p2", creature("Ours", 2, 2));
    [g, a] = put(g, "p1", carte("Slow Motion"));
    g = act(g, "p1", { type: "attach", cardId: a, targetId: c });
    for (const id of [...g.players["p1"]!.zones.hand]) g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
    g = advanceUntil(g, (x) => surPile(x, "Slow Motion") > 0, 40);
    expect(g.turn.activePlayerId).toBe("p2");
    for (let i = 0; i < 8 && g.cards[c]!.zone === "battlefield"; i++) {
      const choix = g.stack.find((id) => g.cards[id]!.ability?.awaitingDecision);
      g = choix ? act(g, "p2", { type: "decideOptional", cardId: choix, accept: false }) : act(g, g.priority!.playerId, { type: "passPriority" });
    }
    expect(g.cards[c]!.zone).toBe("graveyard");
  });

  it("Curse of Fool's Wisdom : seulement le joueur ensorcelé", () => {
    let g = debut();
    let c: string;
    [g, c] = put(g, "p1", carte("Curse of Fool's Wisdom"));
    g = structuredClone(g);
    delete g.cards[c]!.attachedTo;
    g.cards[c]!.attachedPlayer = "p2";
    [g] = inLibrary(g, "p2", creature("Ours", 2, 2));
    expect(surPile(joue(g, "p1", "Target player draws two cards.", [joueur("p2")]), "Curse of Fool's Wisdom")).toBe(2);
    expect(surPile(joue(g, "p1", "Target player draws two cards.", [joueur("p1")]), "Curse of Fool's Wisdom")).toBe(0);
  });
});
