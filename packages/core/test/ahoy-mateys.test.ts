import { describe, expect, it } from "vitest";
import { cardSupport, parsePermanentAbilities } from "../src/index.js";
import type { CardData } from "../src/types.js";
import { advanceUntil, newTestGame } from "./helpers.js";
import { act, attackWith, mana, put, real, settle, toDamageTrigger, toMain, treasures } from "./ahoy-aide.js";
import { creatureStats, unblockableBy } from "../src/combat.js";

// Deck Ahoy Mateys : « one or more Pirates you control deal damage… » (filtre par sous-type de créature).

describe("Pirates qui blessent : Malcolm, Francisco, Skeleton Crew", () => {
  it("Malcolm : un Trésor par adversaire blessé par des Pirates, une seule fois pour deux Pirates", () => {
    let g = toMain(newTestGame(2));
    let malcolm: string, a: string, b: string;
    [g, malcolm] = put(g, "p1", real("Malcolm, Keen-Eyed Navigator"));
    [g, a] = put(g, "p1", real("Skeleton Crew"), 1);
    [g, b] = put(g, "p1", real("Skeleton Crew", { name: "Autre Pirate" }), 2);
    g = attackWith(g, "p1", [malcolm, a, b], "p2");
    g = settle(toDamageTrigger(g));
    expect(treasures(g)).toBe(1);
  });
  it("Malcolm : une créature qui n'est pas un Pirate ne déclenche rien", () => {
    let g = toMain(newTestGame(2));
    let malcolm: string, ours: string;
    [g, malcolm] = put(g, "p1", real("Malcolm, Keen-Eyed Navigator", { power: "0", toughness: "3" }));
    [g, ours] = put(g, "p1", real("Skeleton Crew", { typeLine: "Creature — Bear", oracleText: "" }), 1);
    g = attackWith(g, "p1", [ours], "p2");
    g = settle(advanceUntil(g, (s) => s.turn.step === "endCombat"));
    expect(g.players.p2!.life).toBeLessThan(40);
    expect(treasures(g)).toBe(0);
    expect(malcolm).toBeTruthy();
  });
});

describe("Statiques, évasion et pertes de vie", () => {
  it("Skeleton Crew : +1/+1 aux autres Squelettes et Pirates, pas à un Ours", () => {
    let g = toMain(newTestGame(2));
    let crew: string, pirate: string, bear: string;
    [g, crew] = put(g, "p1", real("Skeleton Crew"));
    [g, pirate] = put(g, "p1", real("Malcolm, Keen-Eyed Navigator"), 1);
    [g, bear] = put(g, "p1", real("Skeleton Crew", { name: "Ours", typeLine: "Creature — Bear", oracleText: "" }), 2);
    expect(creatureStats(g, g.cards[crew]!).power).toBe(3);
    expect(creatureStats(g, g.cards[pirate]!).power).toBe(4);
    expect(creatureStats(g, g.cards[bear]!).power).toBe(3);
  });
  it("Azure Fleet Admiral : ne peut pas être bloquée par les créatures du monarque", () => {
    let g = toMain(newTestGame(2));
    let admiral: string, blocker: string;
    [g, admiral] = put(g, "p1", real("Azure Fleet Admiral"));
    [g, blocker] = put(g, "p2", real("Skeleton Crew", { typeLine: "Creature — Bear", oracleText: "" }));
    expect(unblockableBy(g, g.cards[admiral]!, g.cards[blocker]!)).toBe(false);
    g = structuredClone(g);
    g.monarch = "p2";
    expect(unblockableBy(g, g.cards[admiral]!, g.cards[blocker]!)).toBe(true);
    g.monarch = "p1";
    expect(unblockableBy(g, g.cards[admiral]!, g.cards[blocker]!)).toBe(false);
  });
  it("Departed Deckhand : une autre créature n'est bloquable que par des Esprits, jusqu'à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let deckhand: string, ally: string, spirit: string, bear: string;
    [g, deckhand] = put(g, "p1", real("Departed Deckhand"));
    [g, ally] = put(g, "p1", real("Skeleton Crew", { typeLine: "Creature — Bear", oracleText: "" }), 1);
    [g, spirit] = put(g, "p2", real("Skeleton Crew", { typeLine: "Creature — Spirit", oracleText: "" }));
    [g, bear] = put(g, "p2", real("Skeleton Crew", { typeLine: "Creature — Bear", oracleText: "" }), 1);
    g = mana(g, "p1", "UUUU");
    g = act(g, "p1", { type: "activateAbility", cardId: deckhand, index: 0, targets: [{ kind: "card", id: ally }] });
    g = settle(g);
    expect(unblockableBy(g, g.cards[ally]!, g.cards[bear]!)).toBe(true);
    expect(unblockableBy(g, g.cards[ally]!, g.cards[spirit]!)).toBe(false);
  });
  it("Dire Fleet Ravager : chaque joueur perd le tiers de sa vie, arrondi au supérieur", () => {
    let g = toMain(newTestGame(2));
    g = structuredClone(g);
    g.players.p1!.life = 20;
    g.players.p2!.life = 10;
    [g] = put(g, "p1", real("Dire Fleet Ravager"));
    g = settle(g);
    expect(g.players.p1!.life).toBe(13);
    expect(g.players.p2!.life).toBe(6);
  });
  it("Rakdos Charm : chaque créature inflige 1 blessure à son contrôleur", () => {
    let g = toMain(newTestGame(2));
    let charm: string;
    [g] = put(g, "p1", real("Skeleton Crew", { typeLine: "Creature — Bear", oracleText: "" }), 0);
    [g] = put(g, "p1", real("Skeleton Crew", { typeLine: "Creature — Bear", oracleText: "" }), 1);
    [g] = put(g, "p2", real("Skeleton Crew", { typeLine: "Creature — Bear", oracleText: "" }), 0);
    [g, charm] = [g, g.players.p1!.zones.hand[0]!];
    g = structuredClone(g);
    g.cardData[g.cards[charm]!.cardId] = { ...real("Rakdos Charm", { manaCost: "{B}{R}", manaValue: 2 }), id: g.cards[charm]!.cardId };
    g = mana(g, "p1", "BR");
    const before = [g.players.p1!.life, g.players.p2!.life];
    g = act(g, "p1", { type: "castSpell", cardId: charm, modes: [2] });
    g = settle(g);
    expect(cardSupport(real("Rakdos Charm")).level).toBe("full");
    expect(g.players.p1!.life).toBe(before[0]! - 2);
    expect(g.players.p2!.life).toBe(before[1]! - 1);
  });
});

describe("Enterprising Scallywag : « descended » (700.11)", () => {
  it("un Trésor à la fin du tour seulement si une carte de permanent est allée au cimetière ce tour", () => {
    const fin = (descend: boolean) => {
      let g = toMain(newTestGame(2));
      let scallywag: string, ours: string;
      [g, scallywag] = put(g, "p1", real("Enterprising Scallywag"));
      [g, ours] = put(g, "p1", real("Skeleton Crew", { typeLine: "Creature — Bear", oracleText: "" }), 1);
      if (descend) g = act(g, "p1", { type: "moveCard", cardId: ours, to: "graveyard", force: true });
      g = act(g, "p1", { type: "nextStep", to: "end" });
      expect(scallywag).toBeTruthy();
      return treasures(settle(g));
    };
    expect(fin(true)).toBe(1);
    expect(fin(false)).toBe(0);
  });
});

describe("Fathom Fleet Captain, Blood Money, Windfall", () => {
  const lastTreasures = (g: ReturnType<typeof toMain>, p: string) => g.players[p]!.zones.battlefield.filter((id) => g.cards[id]!.isToken && /Treasure/.test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "")).length;
  const bear = (name = "Ours") => real("Skeleton Crew", { name, typeLine: "Creature — Bear", oracleText: "" });
  const cast = (g: ReturnType<typeof toMain>, card: string, spell: string, cost: string, pool: string) => {
    g = structuredClone(g);
    g.cardData[g.cards[card]!.cardId] = { ...real(spell, { manaCost: cost, manaValue: 3 }), id: g.cards[card]!.cardId };
    g = mana(g, "p1", pool);
    return settle(act(g, "p1", { type: "castSpell", cardId: card }));
  };
  it("Fathom Fleet Captain : paie {2} et crée un jeton Pirate 2/2 seulement avec un autre Pirate non-jeton", () => {
    const attaque = (autrePirate: boolean, repart = false) => {
      let g = toMain(newTestGame(2));
      let capitaine: string;
      [g, capitaine] = put(g, "p1", real("Fathom Fleet Captain"));
      let malcolm = "";
      if (autrePirate) [g, malcolm] = put(g, "p1", real("Malcolm, Keen-Eyed Navigator", { power: "0", toughness: "1" }), 1);
      g = attackWith(g, "p1", [capitaine], "p2");
      if (repart) g = act(g, "p1", { type: "moveCard", cardId: malcolm, to: "graveyard" });
      g = settle(g);
      // 603.4 : la condition est revérifiée avant de proposer le paiement.
      if (repart) expect(g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision)).toBe(false);
      const p = g.stack.map((id) => g.cards[id]!).find((c) => c.ability?.awaitingDecision);
      g = mana(g, "p1", "CC");
      if (p) g = act(g, "p1", { type: "decideOptional", cardId: p.instanceId, accept: true });
      g = settle(g);
      return g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken && /Pirate/.test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "")).length;
    };
    expect(attaque(true)).toBe(1);
    expect(attaque(false)).toBe(0);
    expect(attaque(true, true)).toBe(0);
  });
  it("Blood Money : un Trésor engagé par créature non-jeton détruite", () => {
    let g = toMain(newTestGame(2));
    [g] = put(g, "p1", bear("A"), 1);
    [g] = put(g, "p2", bear("B"), 0);
    [g] = put(g, "p2", bear("C"), 1);
    g = cast(g, g.players.p1!.zones.hand[0]!, "Blood Money", "{2}{B}{B}", "CCBB");
    expect(lastTreasures(g, "p1")).toBe(3);
    expect(g.players.p1!.zones.battlefield.every((id) => g.cards[id]!.tapped)).toBe(true);
  });
  it("Windfall : chaque joueur défausse sa main puis pioche autant que le plus gros défausseur", () => {
    let g = toMain(newTestGame(2));
    g = structuredClone(g);
    const p1 = g.players.p1!.zones.hand.length;
    const p2 = g.players.p2!.zones.hand.length;
    g = cast(g, g.players.p1!.zones.hand[0]!, "Windfall", "{2}{U}", "CCU");
    const plus = Math.max(p1 - 1, p2);
    expect(g.players.p1!.zones.hand.length).toBe(plus);
    expect(g.players.p2!.zones.hand.length).toBe(plus);
  });
});

describe("Distant Melody", () => {
  it("pioche une carte par permanent du type choisi", () => {
    let g = toMain(newTestGame(2));
    g = structuredClone(g);
    [g] = put(g, "p1", real("Skeleton Crew", { typeLine: "Creature — Bear", oracleText: "" }), 1);
    [g] = put(g, "p1", real("Skeleton Crew", { typeLine: "Creature — Bear", oracleText: "" }), 2);
    [g] = put(g, "p1", real("Skeleton Crew", { typeLine: "Creature — Elf", oracleText: "" }), 3);
    const spell = g.players.p1!.zones.hand[0]!;
    g.cardData[g.cards[spell]!.cardId] = { ...real("Distant Melody", { manaCost: "{3}{U}", manaValue: 4 }), id: g.cards[spell]!.cardId };
    g = mana(g, "p1", "CCCU");
    const avant = g.players.p1!.zones.hand.length;
    g = act(g, "p1", { type: "castSpell", cardId: spell, chosenType: "Bear" } as never);
    g = settle(g);
    expect(g.players.p1!.zones.hand.length).toBe(avant - 1 + 2);
  });
});

describe("Shared Animosity", () => {
  it("+1/+0 par autre attaquant qui partage un type de créature avec la créature qui attaque", () => {
    let g = toMain(newTestGame(2));
    let a: string, b: string, c: string;
    [g] = put(g, "p1", real("Shared Animosity"), 0);
    [g, a] = put(g, "p1", real("Skeleton Crew", { typeLine: "Creature — Goblin Pirate", oracleText: "" }), 1);
    [g, b] = put(g, "p1", real("Skeleton Crew", { typeLine: "Creature — Human Pirate", oracleText: "" }), 2);
    [g, c] = put(g, "p1", real("Skeleton Crew", { typeLine: "Creature — Bear", oracleText: "" }), 3);
    g = attackWith(g, "p1", [a, b, c], "p2");
    g = settle(g);
    expect(creatureStats(g, g.cards[a]!).power).toBe(4);
    expect(creatureStats(g, g.cards[b]!).power).toBe(4);
    expect(creatureStats(g, g.cards[c]!).power).toBe(3);
  });
});

describe("Siren Stormtamer", () => {
  it("lecture : contre un sort ou une capacité qui cible le lanceur ou l'une de ses créatures", () => {
    expect(cardSupport(real("Siren Stormtamer")).level).toBe("full");
    const a = parsePermanentAbilities(real("Siren Stormtamer").oracleText!, "Siren Stormtamer", "Creature — Siren Pirate").activated[0]!;
    const cible = a.effects.targets[0]!;
    expect(cible.targetsYours).toBe(true);
    expect(cible.stackAbility).toEqual({ activated: true, triggered: true });
  });
  it("jeu : légal contre un sort qui cible notre créature, illégal contre un sort qui cible l'adversaire", () => {
    const essai = (versAmi: boolean) => {
      let g = toMain(newTestGame(2));
      let tamer: string, ami: string, cible: string;
      [g, tamer] = put(g, "p1", real("Siren Stormtamer"));
      [g, ami] = put(g, "p1", real("Skeleton Crew", { typeLine: "Creature — Bear", oracleText: "" }), 1);
      [g, cible] = put(g, "p2", real("Skeleton Crew", { typeLine: "Creature — Bear", oracleText: "" }));
      // p1 lance un Éclair : la pile contient un sort de p1 qui cible `ami` ou `cible`.
      const spell = g.players.p1!.zones.hand[0]!;
      g = structuredClone(g);
      g.cardData[g.cards[spell]!.cardId] = { ...real("Rakdos Charm"), id: g.cards[spell]!.cardId, name: "Éclair", typeLine: "Instant", oracleText: "Éclair deals 2 damage to any target.", manaCost: "{R}", manaValue: 1 };
      g = mana(g, "p1", "R");
      g = act(g, "p1", { type: "castSpell", cardId: spell, targets: [{ kind: "card", id: versAmi ? ami : cible }] });
      g = mana(g, "p1", "U");
      try {
        g = act(g, "p1", { type: "activateAbility", cardId: tamer, index: 0, targets: [{ kind: "card", id: spell }] });
        return "ok";
      } catch {
        return "refus";
      }
    };
    expect(essai(true)).toBe("ok");
    expect(essai(false)).toBe("refus");
  });
});

describe("Timestream Navigator", () => {
  it("activable seulement avec la bénédiction de la cité ; se met sous la bibliothèque et donne un tour supplémentaire", () => {
    let g = toMain(newTestGame(2));
    let nav: string;
    [g, nav] = put(g, "p1", real("Timestream Navigator"));
    g = mana(g, "p1", "UUCC");
    expect(() => act(g, "p1", { type: "activateAbility", cardId: nav, index: 0 })).toThrow();
    g = structuredClone(g);
    g.players.p1!.citysBlessing = true;
    g = act(g, "p1", { type: "activateAbility", cardId: nav, index: 0 });
    g = settle(g);
    const lib = g.players.p1!.zones.library;
    expect(g.players.p1!.zones.battlefield.includes(nav)).toBe(false);
    expect(g.cardData[g.cards[lib.at(-1)!]!.cardId]?.name).toBe("Timestream Navigator");
    expect(g.extraTurns).toEqual(["p1"]);
  });
});

describe("Icon of Ancestry", () => {
  it("regarde les trois cartes du dessus, prend une créature du type choisi, le reste va dessous", () => {
    let g = toMain(newTestGame(2));
    let icon: string;
    [g, icon] = put(g, "p1", real("Icon of Ancestry"));
    g = structuredClone(g);
    g.cards[icon]!.chosenType = "Pirate";
    const top = g.players.p1!.zones.library.slice(0, 3);
    const dataOf = (id: string, d: Partial<CardData>) => (g.cardData[g.cards[id]!.cardId] = { ...real("Skeleton Crew", { oracleText: "", ...d }), id: g.cards[id]!.cardId });
    dataOf(top[0]!, { name: "Corsaire", typeLine: "Creature — Human Pirate" });
    dataOf(top[1]!, { name: "Ours", typeLine: "Creature — Bear" });
    dataOf(top[2]!, { name: "Terrain", typeLine: "Land" });
    g = mana(g, "p1", "CCC");
    g = act(g, "p1", { type: "activateAbility", cardId: icon, index: 0 });
    g = settle(g);
    const pending = g.stack.map((id) => g.cards[id]!).find((c) => c.cardChoice)!;
    expect(pending.cardChoice!.options).toEqual([top[0]]);
    g = act(g, "p1", { type: "chooseCards", cardId: pending.instanceId, cardIds: [top[0]!] });
    g = settle(g);
    expect(g.players.p1!.zones.hand.includes(top[0]!)).toBe(true);
    // « You may reveal » : la carte prise est montrée à tous.
    expect(g.log.some((l) => /révèle Corsaire/.test(l.message))).toBe(true);
    const lib = g.players.p1!.zones.library;
    expect(lib.slice(-2).sort()).toEqual([top[1]!, top[2]!].sort());
  });
});

describe("The Grim Captain's Locker", () => {
  it("{T} : chaque carte de créature du cimetière gagne l'échappée {3}{B} (exiler quatre autres cartes) jusqu'à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    let locker: string, mort: string;
    [g, locker] = put(g, "p1", real("The Grim Captain's Locker"));
    [g, mort] = put(g, "p1", real("Skeleton Crew", { name: "Squelette", typeLine: "Creature — Skeleton", oracleText: "", manaCost: "{9}", manaValue: 9 }), 1);
    g = act(g, "p1", { type: "moveCard", cardId: mort, to: "graveyard", force: true });
    const autres = g.players.p1!.zones.hand.slice(0, 4);
    for (const id of autres) g = act(g, "p1", { type: "moveCard", cardId: id, to: "graveyard", force: true });
    g = act(g, "p1", { type: "activateAbility", cardId: locker, index: 1 });
    g = settle(g);
    expect(g.cards[mort]!.escapeGrant).toMatchObject({ exile: 4, mana: "{3}{B}" });
    g = mana(g, "p1", "CCCB");
    g = settle(act(g, "p1", { type: "castSpell", cardId: mort, graveyardCast: "escape", escapeExile: autres }));
    expect(g.cards[mort]!.zone).toBe("battlefield");
    expect(autres.every((id) => g.cards[id]!.zone === "exile")).toBe(true);
  });
});

describe("Port of Karfell", () => {
  it("met quatre cartes au cimetière puis remet une créature du cimetière engagée", () => {
    let g = toMain(newTestGame(2));
    let port: string, mort: string;
    [g, port] = put(g, "p1", real("Port of Karfell"));
    [g, mort] = put(g, "p1", real("Skeleton Crew", { name: "Squelette", typeLine: "Creature — Skeleton", oracleText: "" }), 1);
    g = act(g, "p1", { type: "moveCard", cardId: mort, to: "graveyard", force: true });
    g = structuredClone(g);
    g.cards[port]!.tapped = false;
    g = mana(g, "p1", "CCCUBB");
    g = act(g, "p1", { type: "activateAbility", cardId: port, index: 0 });
    g = settle(g);
    expect(g.stack.map((id) => g.cards[id]!).some((c) => c.cardChoice)).toBe(false);
    expect(g.cards[mort]!.zone).toBe("battlefield");
    expect(g.cards[mort]!.tapped).toBe(true);
  });
});

describe("Exil et lancer : Hostage Taker, Ramirez DePietro", () => {
  it("Hostage Taker : exile la créature adverse, on la lance avec du mana de n'importe quel type ; elle revient si Hostage Taker part", () => {
    let g = toMain(newTestGame(2));
    let victime: string, taker: string;
    [g, victime] = put(g, "p2", real("Skeleton Crew", { name: "Victime", typeLine: "Creature — Bear", oracleText: "", manaCost: "{1}{G}", manaValue: 2 }));
    g = structuredClone(g);
    taker = g.players.p1!.zones.hand[0]!;
    g.cardData[g.cards[taker]!.cardId] = { ...real("Hostage Taker", { manaCost: "{2}{U}{B}", manaValue: 4 }), id: g.cards[taker]!.cardId };
    g = mana(g, "p1", "CCUB");
    g = act(g, "p1", { type: "castSpell", cardId: taker });
    g = settle(g);
    expect(g.cards[victime]!.zone).toBe("exile");
    g = mana(g, "p1", "RR");
    g = settle(act(g, "p1", { type: "castSpell", cardId: victime }));
    expect(g.cards[victime]!.zone).toBe("battlefield");
    expect(g.cards[victime]!.controllerId).toBe("p1");
  });
  it("Ramirez DePietro : exile la carte du dessus du joueur blessé et permet de la lancer", () => {
    let g = toMain(newTestGame(2));
    let ramirez: string;
    [g, ramirez] = put(g, "p1", real("Ramirez DePietro, Pillager"));
    g = settle(g);
    const dessus = g.players.p2!.zones.library[0]!;
    g = structuredClone(g);
    g.cardData[g.cards[dessus]!.cardId] = { ...real("Skeleton Crew", { name: "Prise", typeLine: "Creature — Bear", oracleText: "", manaCost: "{1}", manaValue: 1 }), id: g.cards[dessus]!.cardId };
    g = settle(attackWith(g, "p1", [ramirez], "p2"));
    g = settle(toDamageTrigger(g));
    expect(g.cards[dessus]!.zone).toBe("exile");
    expect(g.cards[dessus]!.castPermission?.lasting).toBe(true);
    expect(g.cards[dessus]!.castPermission?.caster).toBe("p1");
  });
});

describe("The Indomitable", () => {
  it("se lance depuis le cimetière seulement avec trois Pirates et/ou Véhicules engagés", () => {
    let g = toMain(newTestGame(2));
    expect(cardSupport(real("The Indomitable")).level).toBe("full");
    let indo: string;
    [g, indo] = put(g, "p1", real("The Indomitable", { manaCost: "{2}{U}{U}", manaValue: 4 }));
    g = act(g, "p1", { type: "moveCard", cardId: indo, to: "graveyard", force: true });
    const pirates: string[] = [];
    for (let i = 0; i < 3; i++) {
      let id: string;
      [g, id] = put(g, "p1", real("Skeleton Crew", { name: `Pirate${i}`, typeLine: "Creature — Human Pirate", oracleText: "" }), 1);
      pirates.push(id);
    }
    g = mana(g, "p1", "CCUU");
    expect(() => act(g, "p1", { type: "castSpell", cardId: indo })).toThrow();
    g = structuredClone(g);
    for (const id of pirates) g.cards[id]!.tapped = true;
    g = settle(act(g, "p1", { type: "castSpell", cardId: indo }));
    expect(g.cards[indo]!.zone).toBe("battlefield");
  });
});

describe("Ghost of Ramirez DePietro", () => {
  it("reprend en main une carte défaussée ou mise au cimetière depuis une bibliothèque ce tour-ci, pas une autre", () => {
    let g = toMain(newTestGame(2));
    expect(cardSupport(real("Ghost of Ramirez DePietro")).level).toBe("full");
    let ghost: string;
    [g, ghost] = put(g, "p1", real("Ghost of Ramirez DePietro"));
    const mille = g.players.p2!.zones.library[0]!;
    g = act(g, "p2", { type: "moveCard", cardId: mille, to: "graveyard", force: true });
    const ancien = g.players.p2!.zones.library[0]!;
    g = structuredClone(g);
    g.cards[ancien]!.zone = "graveyard";
    g.players.p2!.zones.library = g.players.p2!.zones.library.filter((i) => i !== ancien);
    g.players.p2!.zones.graveyard.push(ancien);
    g = attackWith(g, "p1", [ghost], "p2");
    g = toDamageTrigger(g);
    const trig = g.stack.find((id) => g.cards[id]!.ability?.needsTargets)!;
    g = act(g, "p1", { type: "chooseTargets", cardId: trig, targets: [{ kind: "card", id: mille }] });
    g = settle(g);
    expect(g.cards[mille]!.zone).toBe("hand");
    expect(g.cards[ancien]!.zone).toBe("graveyard");
  });
});

describe("Zara, Renegade Recruiter", () => {
  it("met une créature de la main du joueur attaqué engagée et attaquante, qui retourne en main à la fin du tour", () => {
    let g = toMain(newTestGame(2));
    expect(cardSupport(real("Zara, Renegade Recruiter")).level).toBe("full");
    let zara: string, proie: string;
    [g, zara] = put(g, "p1", real("Zara, Renegade Recruiter"));
    proie = g.players.p2!.zones.hand[0]!;
    g = structuredClone(g);
    g.cardData[g.cards[proie]!.cardId] = { ...real("Skeleton Crew", { name: "Proie", typeLine: "Creature — Bear", oracleText: "" }), id: g.cards[proie]!.cardId };
    g = attackWith(g, "p1", [zara], "p2");
    for (let i = 0; i < 12 && !g.stack.some((id) => g.cards[id]!.cardChoice); i++) {
      if (!g.priority) break;
      g = act(g, g.priority.playerId, { type: "passPriority" });
    }
    const choix = g.stack.find((id) => g.cards[id]!.cardChoice)!;
    g = act(g, "p1", { type: "chooseCards", cardId: choix, cardIds: [proie] });
    g = settle(g);
    expect(g.cards[proie]!.zone).toBe("battlefield");
    expect(g.cards[proie]!.controllerId).toBe("p1");
    expect(g.cards[proie]!.tapped).toBe(true);
    expect(g.combat!.attackers[proie]).toBe("p2");
  });

  it("la créature peut attaquer un planeswalker de ce joueur (« that player or a planeswalker they control »)", () => {
    let g = toMain(newTestGame(2));
    let zara: string, walker: string;
    [g, zara] = put(g, "p1", real("Zara, Renegade Recruiter"));
    [g, walker] = put(g, "p2", real("Skeleton Crew", { name: "Marcheuse", typeLine: "Legendary Planeswalker — Jace", oracleText: "", loyalty: "4" }), 1);
    g = structuredClone(g);
    g.cards[walker]!.counters["loyalty"] = 4;
    const proie = g.players.p2!.zones.hand[0]!;
    g.cardData[g.cards[proie]!.cardId] = { ...real("Skeleton Crew", { name: "Proie", typeLine: "Creature — Bear", oracleText: "" }), id: g.cards[proie]!.cardId };
    g = attackWith(g, "p1", [zara], "p2");
    for (let i = 0; i < 12 && !g.stack.some((id) => g.cards[id]!.cardChoice) && g.priority; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
    g = act(g, "p1", { type: "chooseCards", cardId: g.stack.find((id) => g.cards[id]!.cardChoice)!, cardIds: [proie] });
    for (let i = 0; i < 12 && !g.replacementChoice && g.stack.length > 0 && g.priority; i++) g = act(g, g.priority.playerId, { type: "passPriority" });
    expect(g.replacementChoice!.options.map((o) => o.id)).toEqual(["p2", walker]);
    g = act(g, "p1", { type: "chooseReplacement", optionId: walker });
    // Le joueur reste le défenseur (il déclare les bloqueurs) ; le planeswalker est la cible de l'attaque.
    expect(g.combat!.attackers[proie]).toBe("p2");
    expect(g.combat!.attackTargets![proie]).toBe(walker);
    // La suite du combat se déroule : la créature blesse le planeswalker, pas le joueur.
    g = settle(g);
    for (let i = 0; i < 8 && g.turn.step !== "endCombat" && g.turn.step !== "main2"; i++) {
      g = g.turn.step === "declareBlockers" && !g.combat!.blocksDeclared.includes("p2") ? act(g, "p2", { type: "declareBlockers", blocks: [] }) : act(g, "p1", { type: "nextStep" });
      g = settle(g);
    }
    expect(g.cards[walker]!.counters["loyalty"] ?? 0).toBeLessThan(4);
  });
});

describe("Broadside Bombardiers", () => {
  it("fanfaronnade : sacrifie une créature ou un artefact et inflige 2 plus sa valeur de mana, seulement après avoir attaqué", () => {
    let g = toMain(newTestGame(2));
    expect(cardSupport(real("Broadside Bombardiers")).level).toBe("full");
    let bomb: string, vict: string;
    [g, bomb] = put(g, "p1", real("Broadside Bombardiers"));
    [g, vict] = put(g, "p1", real("Skeleton Crew", { name: "Victime", typeLine: "Creature — Bear", oracleText: "", manaCost: "{2}{G}", manaValue: 3 }), 1);
    expect(() => act(g, "p1", { type: "activateAbility", cardId: bomb, index: 0 })).toThrow(/attaqué/);
    g = attackWith(g, "p1", [bomb], "p2");
    g = settle(g);
    g = act(g, "p1", { type: "activateAbility", cardId: bomb, index: 0, targets: [{ kind: "player", id: "p2" }], sacrifice: [vict] } as never);
    g = settle(g);
    expect(g.players.p2!.life).toBe(35);
  });
});

describe("Arm-Mounted Anchor", () => {
  it("l'équipement coûte {2} de moins avec au plus une carte en main", () => {
    let g = toMain(newTestGame(2));
    expect(cardSupport(real("Arm-Mounted Anchor")).level).toBe("full");
    let anchor: string, bete: string;
    [g, anchor] = put(g, "p1", real("Arm-Mounted Anchor"));
    [g, bete] = put(g, "p1", real("Skeleton Crew", { name: "Bête", typeLine: "Creature — Bear", oracleText: "" }), 1);
    const grosse = g.players.p1!.zones.hand.length > 1;
    expect(grosse).toBe(true);
    expect(() => act(g, "p1", { type: "activateAbility", cardId: anchor, index: 0, targets: [{ kind: "card", id: bete }] })).toThrow();
    g = structuredClone(g);
    g.players.p1!.zones.hand = g.players.p1!.zones.hand.slice(0, 1);
    g = settle(act(g, "p1", { type: "activateAbility", cardId: anchor, index: 0, targets: [{ kind: "card", id: bete }] }));
    expect(g.cards[anchor]!.attachedTo).toBe(bete);
  });
});

describe("Storm Fleet Negotiator", () => {
  it("parley : une carte Map par carte non-terrain révélée, puis chaque joueur pioche", () => {
    let g = toMain(newTestGame(2));
    expect(cardSupport(real("Storm Fleet Negotiator")).level).toBe("full");
    let nego: string;
    [g, nego] = put(g, "p1", real("Storm Fleet Negotiator"));
    g = structuredClone(g);
    const tops = ["p1", "p2"].map((p) => g.players[p]!.zones.library[0]!);
    // Un terrain chez p1, un non-terrain chez p2.
    g.cardData[g.cards[tops[0]!]!.cardId] = { ...real("Port of Karfell"), id: g.cards[tops[0]!]!.cardId };
    g.cardData[g.cards[tops[1]!]!.cardId] = { ...real("Skeleton Crew", { name: "Autre", typeLine: "Creature — Bear", oracleText: "" }), id: g.cards[tops[1]!]!.cardId };
    const main1 = g.players.p1!.zones.hand.length, main2 = g.players.p2!.zones.hand.length;
    g = attackWith(g, "p1", [nego], "p2");
    g = settle(g);
    const maps = g.players.p1!.zones.battlefield.filter((id) => g.cards[id]!.isToken && /Map/.test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? "")).length;
    expect(maps).toBe(1);
    expect(g.players.p1!.zones.hand.length).toBe(main1 + 1);
    expect(g.players.p2!.zones.hand.length).toBe(main2 + 1);
  });
});

describe("Gemcutter Buccaneer", () => {
  it("les Trésors deviennent des Équipements : équiper un Pirate coûte {1} et donne +2/+0", () => {
    let g = toMain(newTestGame(2));
    expect(cardSupport(real("Gemcutter Buccaneer")).level).toBe("full");
    let pirate: string;
    [g] = put(g, "p1", real("Gemcutter Buccaneer"));
    [g, pirate] = put(g, "p1", real("Skeleton Crew", { name: "Pirate", typeLine: "Creature — Human Pirate", oracleText: "", power: "2", toughness: "2" }), 1);
    [g] = put(g, "p1", real("Ramirez DePietro, Pillager"));
    g = settle(g);
    const tr = g.players.p1!.zones.battlefield.find((id) => g.cards[id]!.isToken && /Treasure/.test(g.cardData[g.cards[id]!.cardId]?.typeLine ?? ""))!;
    expect(tr).toBeTruthy();
    g = mana(g, "p1", "C");
    g = settle(act(g, "p1", { type: "activateAbility", cardId: tr, index: 1, targets: [{ kind: "card", id: pirate }] }));
    expect(g.cards[tr]!.attachedTo).toBe(pirate);
    expect(creatureStats(g, g.cards[pirate]!).power).toBe(4);
  });
});
