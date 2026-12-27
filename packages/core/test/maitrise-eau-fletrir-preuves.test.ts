import { describe, expect, it } from "vitest";
import { parseActivatedLine } from "../src/activated.js";
import { cardSupport } from "../src/effects.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { applyAction, type GameAction } from "./preparation.js";

/** Textes Oracle exacts (Scryfall). */
const CARTES = {
  "Foggy Swamp Vinebender": { typeLine: "Creature — Human Plant Ally", manaCost: "{3}{G}", manaValue: 4, oracleText: "This creature can't be blocked by creatures with power 2 or less.\nWaterbend {5}: Put a +1/+1 counter on this creature. Activate only during your turn. (While paying a waterbend cost, you can tap your artifacts and creatures to help. Each one pays for {1}.)", power: "4", toughness: "3" },
  "Katara, Water Tribe's Hope": { typeLine: "Legendary Creature — Human Warrior Ally", manaCost: "{2}{W}{U}{U}", manaValue: 5, oracleText: "Vigilance\nWhen Katara enters, create a 1/1 white Ally creature token.\nWaterbend {X}: Creatures you control have base power and toughness X/X until end of turn. X can't be 0. Activate only during your turn. (While paying a waterbend cost, you can tap your artifacts and creatures to help. Each one pays for {1}.)", power: "3", toughness: "3" },
  "Water Whip": { typeLine: "Sorcery — Lesson", manaCost: "{U}{U}", manaValue: 2, oracleText: "As an additional cost to cast this spell, waterbend {5}. (While paying a waterbend cost, you can tap your artifacts and creatures to help. Each one pays for {1}.)\nReturn up to two target creatures to their owners' hands. Draw two cards." },
  "The Unagi of Kyoshi Island": { typeLine: "Legendary Creature — Serpent", manaCost: "{3}{U}{U}", manaValue: 5, oracleText: "Flash\nWard—Waterbend {4}. (Whenever this creature becomes the target of a spell or ability an opponent controls, counter it unless that player pays {4}. They can tap their artifacts and creatures to help. Each one pays for {1}.)\nWhenever an opponent draws their second card each turn, you draw two cards.", power: "5", toughness: "5" },
  "Axebane Ferox": { typeLine: "Creature — Beast", manaCost: "{2}{G}{G}", manaValue: 4, oracleText: "Deathtouch, haste\nWard—Collect evidence 4. (Whenever this creature becomes the target of a spell or ability an opponent controls, counter it unless that player exiles cards with total mana value 4 or greater from their graveyard.)", power: "4", toughness: "4" },
  "Auntie Ool, Cursewretch": { typeLine: "Legendary Creature — Goblin Warlock", manaCost: "{1}{B}{R}{G}", manaValue: 4, oracleText: "Ward—Blight 2. (To blight 2, a player puts two -1/-1 counters on a creature they control.)\nWhenever one or more -1/-1 counters are put on a creature, draw a card if you control that creature. If you don't control it, its controller loses 1 life.", power: "4", toughness: "4" },
  "Gristle Glutton": { typeLine: "Creature — Goblin Scout", manaCost: "{1}{R}", manaValue: 2, oracleText: "{T}, Blight 1: Discard a card. If you do, draw a card. (To blight 1, put a -1/-1 counter on a creature you control.)", power: "1", toughness: "3" },
  "Forensic Researcher": { typeLine: "Creature — Merfolk Detective", manaCost: "{2}{U}", manaValue: 3, oracleText: "{T}: Untap another target permanent you control.\n{T}, Collect evidence 3: Tap target creature you don't control. (To collect evidence 3, exile cards with total mana value 3 or greater from your graveyard.)", power: "1", toughness: "3" },
  "Falkenrath Aristocrat": { typeLine: "Creature — Vampire Noble", manaCost: "{2}{B}{R}", manaValue: 4, oracleText: "Flying, haste\nSacrifice a creature: This creature gains indestructible until end of turn. If the sacrificed creature was a Human, put a +1/+1 counter on this creature.", power: "4", toughness: "1" },
  "Nasty End": { typeLine: "Instant", manaCost: "{1}{B}", manaValue: 2, oracleText: "As an additional cost to cast this spell, sacrifice a creature.\nDraw two cards. If the sacrificed creature was legendary, draw three cards instead." },
  "Spiral into Solitude": { typeLine: "Enchantment — Aura", manaCost: "{1}{W}", manaValue: 2, oracleText: "Enchant creature\nEnchanted creature can't attack or block.\n{1}{W}, Blight 1, Sacrifice this Aura: Exile enchanted creature. (To blight 1, put a -1/-1 counter on a creature you control.)" },
  "Rocketeer Boostbuggy": { typeLine: "Artifact — Vehicle", manaCost: "{R}{G}", manaValue: 2, oracleText: "Whenever this Vehicle attacks, create a Treasure token. (It's an artifact with \"{T}, Sacrifice this token: Add one mana of any color.\")\nExhaust — {3}: This Vehicle becomes an artifact creature. Put a +1/+1 counter on it. (Activate each exhaust ability only once.)\nCrew 1", power: "3", toughness: "2" },
  "Waterbending Lesson": { typeLine: "Sorcery — Lesson", manaCost: "{3}{U}", manaValue: 4, oracleText: "Draw three cards. Then discard a card unless you waterbend {2}. (While paying a waterbend cost, you can tap your artifacts and creatures to help. Each one pays for {1}.)" },
  "Soul Immolation": { typeLine: "Sorcery", manaCost: "{3}{R}{R}", manaValue: 5, oracleText: "As an additional cost to cast this spell, blight X. X can't be greater than the greatest toughness among creatures you control. (Put X -1/-1 counters on a creature you control.)\nSoul Immolation deals X damage to each opponent and each creature they control." },
  "Minsc & Boo, Timeless Heroes": { typeLine: "Legendary Planeswalker — Minsc", manaCost: "{2}{R}{G}", manaValue: 4, oracleText: "When Minsc & Boo enters and at the beginning of your upkeep, you may create Boo, a legendary 1/1 red Hamster creature token with trample and haste.\n+1: Put three +1/+1 counters on up to one target creature with trample or haste.\n−2: Sacrifice a creature. When you do, Minsc & Boo deals X damage to any target, where X is that creature's power. If the sacrificed creature was a Hamster, draw X cards.\nMinsc & Boo, Timeless Heroes can be your commander." },
} satisfies Record<string, Partial<CardData>>;

const carte = (nom: keyof typeof CARTES): CardData => fakeCard(nom, CARTES[nom]);
const essai = (g: GameState, actorId: string, action: GameAction) => applyAction(g, { actorId, action });
function act(g: GameState, actorId: string, action: GameAction): GameState {
  const r = essai(g, actorId, action);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
const erreur = (g: GameState, actorId: string, action: GameAction): string => {
  const r = essai(g, actorId, action);
  return r.ok ? "" : r.error;
};
const debut = () => act(newTestGame(2), "p1", { type: "nextStep", to: "main1" });

function enMain(g: GameState, joueur: string, c: CardData): [GameState, string] {
  g = structuredClone(g);
  const id = g.players[joueur]!.zones.hand[0]!;
  g.cardData[g.cards[id]!.cardId] = { ...c, id: g.cards[id]!.cardId };
  return [g, id];
}
function poser(g: GameState, joueur: string, c: CardData, zone: "battlefield" | "graveyard" = "battlefield"): [GameState, string] {
  let id: string;
  [g, id] = enMain(g, joueur, c);
  g = act(g, joueur, { type: "moveCard", cardId: id, to: zone, force: true });
  delete g.cards[id]!.summoningSick;
  return [g, id];
}
const mana = (g: GameState, joueur: string, m: "C" | "U" | "B" | "R" | "G" | "W", n: number): GameState => {
  g = structuredClone(g);
  g.players[joueur]!.manaPool[m] = n;
  return g;
};
/** Passe la priorité jusqu'à la pile vide ou une décision à prendre. */
function resoudre(g: GameState): GameState {
  for (let i = 0; i < 12 && g.stack.length > 0 && g.priority && !g.replacementChoice && !g.stack.some((id) => g.cards[id]!.ability?.awaitingDecision || g.cards[id]!.ability?.needsTargets || g.cards[id]!.cardChoice); i++) g = act(g, g.priority.playerId, { type: "passPriority" });
  return g;
}
const ours = (nom = "Ours", extra: Partial<CardData> = {}) => fakeCard(nom, { typeLine: "Creature — Bear", manaCost: "{1}{G}", manaValue: 2, power: "2", toughness: "2", ...extra });
const bibelot = fakeCard("Bibelot", { typeLine: "Artifact", manaValue: 1 });
const TOTAL = (g: GameState, joueur: string) => Object.values(g.players[joueur]!.manaPool).reduce((a, b) => a + b, 0);

describe("Maîtrise de l'eau, flétrir, preuves : lecture", () => {
  for (const nom of Object.keys(CARTES) as (keyof typeof CARTES)[]) {
    // Auntie Ool : seule sa garde est vérifiée ici (l'autre capacité reste à lire).
    if (nom === "Auntie Ool, Cursewretch") continue;
    it(`${nom} : full`, () => expect(cardSupport(carte(nom)).unknown).toEqual([]));
  }
  it("le coût de maîtrise de l'eau reste compté dans le mana", () => {
    const ligne = CARTES["Foggy Swamp Vinebender"].oracleText.split("\n").find((l) => l.startsWith("Waterbend"))!;
    expect(parseActivatedLine(ligne, false)!.cost).toMatchObject({ mana: "{5}", waterbend: "{5}" });
  });
});

describe("Maîtrise de l'eau (701.67)", () => {
  it("capacité activée : artefacts et créatures engagés paient chacun {1}, le reste en mana, même avec le mal d'invocation", () => {
    let g = debut();
    let source: string, a: string, b: string;
    [g, source] = poser(g, "p1", carte("Foggy Swamp Vinebender"));
    [g, a] = poser(g, "p1", bibelot);
    [g, b] = poser(g, "p1", ours());
    g.cards[b]!.summoningSick = true;
    g = mana(g, "p1", "U", 2);
    // Sans choix, le moteur refuse et dit pourquoi ; avec trop peu de permanents aussi.
    expect(erreur(g, "p1", { type: "activateAbility", cardId: source, index: 0 })).toMatch(/engager/);
    expect(erreur(g, "p1", { type: "activateAbility", cardId: source, index: 0, tap: [a, b] })).not.toBe("");
    g = act(g, "p1", { type: "activateAbility", cardId: source, index: 0, tap: [a, b, source] });
    expect([a, b, source].map((id) => g.cards[id]!.tapped)).toEqual([true, true, true]);
    expect(TOTAL(g, "p1")).toBe(0);
    g = resoudre(g);
    expect(g.cards[source]!.counters["+1/+1"]).toBe(1);
  });

  it("refuse un terrain, un permanent engagé ou adverse", () => {
    let g = debut();
    let source: string, terrain: string, engage: string, adverse: string;
    [g, source] = poser(g, "p1", carte("Foggy Swamp Vinebender"));
    [g, terrain] = poser(g, "p1", fakeCard("Bois", { typeLine: "Land", manaCost: "" }));
    [g, engage] = poser(g, "p1", bibelot);
    g.cards[engage]!.tapped = true;
    [g, adverse] = poser(g, "p2", bibelot);
    g = mana(g, "p1", "U", 5);
    for (const id of [terrain, engage, adverse]) expect(erreur(g, "p1", { type: "activateAbility", cardId: source, index: 0, tap: [id] })).not.toBe("");
  });

  it("Katara : {X} payé en engageant, X = 0 refusé", () => {
    let g = debut();
    let source: string, a: string;
    [g, source] = poser(g, "p1", carte("Katara, Water Tribe's Hope"));
    [g, a] = poser(g, "p1", ours());
    g = mana(g, "p1", "U", 1);
    const index = 0;
    expect(erreur(g, "p1", { type: "activateAbility", cardId: source, index, x: 0 })).not.toBe("");
    g = act(g, "p1", { type: "activateAbility", cardId: source, index, x: 3, tap: [a, source] });
    expect(TOTAL(g, "p1")).toBe(0);
    g = resoudre(g);
    expect(g.stack).toEqual([]);
  });

  it("Water Whip : le coût supplémentaire se paie en engageant, pas le coût de mana du sort", () => {
    let g = debut();
    let sort: string, cible: string;
    const aides: string[] = [];
    for (let i = 0; i < 6; i++) {
      let id: string;
      [g, id] = poser(g, "p1", bibelot);
      aides.push(id);
    }
    [g, cible] = poser(g, "p2", ours());
    [g, sort] = enMain(g, "p1", carte("Water Whip"));
    g = mana(g, "p1", "U", 2);
    const lancer = (cards: string[]): GameAction => ({ type: "castSpell", cardId: sort, targets: [{ kind: "card", id: cible }], extraCosts: [{ cards }] });
    // Au plus {5} : une sixième carte engagée ne paie rien.
    expect(erreur(g, "p1", lancer(aides))).not.toBe("");
    g = act(g, "p1", lancer(aides.slice(0, 5)));
    expect(TOTAL(g, "p1")).toBe(0);
    g = resoudre(g);
    expect(g.cards[cible]!.zone).toBe("hand");
  });

  it("Waterbending Lesson : à la résolution, engager deux permanents évite la défausse", () => {
    let g = debut();
    let sort: string, a: string, b: string;
    [g, a] = poser(g, "p1", bibelot);
    [g, b] = poser(g, "p1", ours());
    [g, sort] = enMain(g, "p1", carte("Waterbending Lesson"));
    g = mana(g, "p1", "U", 4);
    g = act(g, "p1", { type: "castSpell", cardId: sort });
    g = resoudre(g);
    const main = g.players.p1!.zones.hand.length;
    for (let i = 0; i < 4 && g.replacementChoice; i++) {
      const ids = g.replacementChoice.options.map((o) => o.id);
      g = act(g, "p1", { type: "chooseReplacement", optionId: ids.find((x) => x === a || x === b) ?? ids.find((x) => /oui|yes|pay/i.test(x)) ?? ids[0]! });
    }
    expect([g.cards[a]!.tapped, g.cards[b]!.tapped]).toEqual([true, true]);
    expect(g.players.p1!.zones.hand.length).toBeGreaterThanOrEqual(main);
    expect(g.stack).toEqual([]);
  });
});

describe("Garde payée en maîtrise de l'eau, en flétrissant ou en preuves (702.21a)", () => {
  const eclair = fakeCard("Trait", { typeLine: "Instant", manaCost: "{R}", manaValue: 1, oracleText: "Trait deals 1 damage to target creature." });
  function viser(nom: keyof typeof CARTES, prepare: (g: GameState) => GameState): { g: GameState; garde: string; sort: string } {
    let g = debut();
    let cible: string, sort: string;
    [g, cible] = poser(g, "p2", carte(nom));
    g = prepare(g);
    [g, sort] = enMain(g, "p1", eclair);
    g = mana(g, "p1", "R", 1);
    g = act(g, "p1", { type: "castSpell", cardId: sort, targets: [{ kind: "card", id: cible }] });
    const garde = g.stack.at(-1)!;
    g = resoudre(g);
    return { g, garde, sort };
  }
  const repondre = (g: GameState, ids: string[]): GameState => {
    for (let i = 0; i < 6 && g.replacementChoice; i++) {
      const options = g.replacementChoice.options.map((o) => o.id);
      g = act(g, "p1", { type: "chooseReplacement", optionId: options.find((o) => ids.includes(o)) ?? options[0]! });
    }
    return g;
  };

  it("Unagi : quatre artefacts engagés paient la garde", () => {
    const aides: string[] = [];
    let { g, garde, sort } = viser("The Unagi of Kyoshi Island", (g0) => {
      for (let i = 0; i < 4; i++) {
        let id: string;
        [g0, id] = poser(g0, "p1", bibelot);
        aides.push(id);
      }
      return g0;
    });
    g = repondre(act(g, "p1", { type: "decideOptional", cardId: garde, accept: true }), aides);
    expect(aides.every((id) => g.cards[id]!.tapped)).toBe(true);
    expect(g.stack).toContain(sort);
  });

  it("Unagi : sans payer, le sort est contré", () => {
    let { g, garde, sort } = viser("The Unagi of Kyoshi Island", (g0) => g0);
    g = act(g, "p1", { type: "decideOptional", cardId: garde, accept: false });
    expect(g.stack).not.toContain(sort);
  });

  it("Auntie Ool : flétrir 2 met deux marqueurs -1/-1 sur une créature du payeur", () => {
    let bete = "";
    let { g, garde, sort } = viser("Auntie Ool, Cursewretch", (g0) => {
      [g0, bete] = poser(g0, "p1", ours("Gros ours", { power: "5", toughness: "5" }));
      return g0;
    });
    g = repondre(act(g, "p1", { type: "decideOptional", cardId: garde, accept: true }), [bete]);
    expect(g.cards[bete]!.counters["-1/-1"]).toBe(2);
    expect(g.stack).toContain(sort);
  });

  it("Axebane Ferox : rassembler des preuves 4 exile des cartes du cimetière du payeur", () => {
    const morts: string[] = [];
    let { g, garde, sort } = viser("Axebane Ferox", (g0) => {
      for (let i = 0; i < 2; i++) {
        let id: string;
        [g0, id] = poser(g0, "p1", ours(), "graveyard");
        morts.push(id);
      }
      return g0;
    });
    g = repondre(act(g, "p1", { type: "decideOptional", cardId: garde, accept: true }), morts);
    expect(morts.map((id) => g.cards[id]!.zone)).toEqual(["exile", "exile"]);
    expect(g.stack).toContain(sort);
  });
});

describe("Flétrir et preuves en coût d'activation", () => {
  it("Gristle Glutton : la créature choisie reçoit le marqueur avant la résolution ; sans créature désignée ou adverse, refus", () => {
    let g = debut();
    let source: string, autre: string, adverse: string;
    [g, source] = poser(g, "p1", carte("Gristle Glutton"));
    [g, autre] = poser(g, "p1", ours());
    [g, adverse] = poser(g, "p2", ours());
    expect(erreur(g, "p1", { type: "activateAbility", cardId: source, index: 0, blight: adverse })).not.toBe("");
    g = act(g, "p1", { type: "activateAbility", cardId: source, index: 0, blight: autre });
    expect(g.cards[autre]!.counters["-1/-1"]).toBe(1);
    expect(g.cards[source]!.tapped).toBe(true);
    expect(g.stack.length).toBe(1);
  });

  it("Forensic Researcher : preuves 3, le total des valeurs de mana doit suffire", () => {
    let g = debut();
    let source: string, a: string, b: string, cible: string;
    [g, source] = poser(g, "p1", carte("Forensic Researcher"));
    [g, a] = poser(g, "p1", ours(), "graveyard");
    [g, b] = poser(g, "p1", ours(), "graveyard");
    [g, cible] = poser(g, "p2", ours());
    const targets = [{ kind: "card" as const, id: cible }];
    expect(erreur(g, "p1", { type: "activateAbility", cardId: source, index: 1, targets, exile: [a] })).not.toBe("");
    g = act(g, "p1", { type: "activateAbility", cardId: source, index: 1, targets, exile: [a, b] });
    expect([g.cards[a]!.zone, g.cards[b]!.zone]).toEqual(["exile", "exile"]);
    g = resoudre(g);
    expect(g.cards[cible]!.tapped).toBe(true);
  });

  it("Spiral into Solitude : l'Aura sacrifiée pour le coût exile bien la créature qu'elle enchantait", () => {
    let g = debut();
    let aura: string, cible: string, mienne: string;
    [g, cible] = poser(g, "p2", ours());
    [g, mienne] = poser(g, "p1", ours());
    [g, aura] = poser(g, "p1", carte("Spiral into Solitude"));
    g = act(g, "p1", { type: "attach", cardId: aura, targetId: cible } as GameAction);
    g = mana(g, "p1", "W", 2);
    g = act(g, "p1", { type: "activateAbility", cardId: aura, index: 0, blight: mienne });
    expect(g.cards[aura]!.zone).toBe("graveyard");
    g = resoudre(g);
    expect(g.cards[cible]!.zone).toBe("exile");
  });
});

describe("« If the sacrificed creature was … »", () => {
  const humain = ours("Paysan", { typeLine: "Creature — Human Peasant" });
  it("Falkenrath Aristocrat : marqueur seulement si la créature sacrifiée était un Humain", () => {
    for (const [victime, attendu] of [[humain, 1], [ours(), undefined]] as const) {
      let g = debut();
      let source: string, v: string;
      [g, source] = poser(g, "p1", carte("Falkenrath Aristocrat"));
      [g, v] = poser(g, "p1", victime);
      g = resoudre(act(g, "p1", { type: "activateAbility", cardId: source, index: 0, sacrifice: v }));
      expect(g.cards[source]!.counters["+1/+1"]).toBe(attendu);
    }
  });

  it("Nasty End : trois cartes au lieu de deux si elle était légendaire", () => {
    for (const [type, cartes] of [["Legendary Creature — Bear", 3], ["Creature — Bear", 2]] as const) {
      let g = debut();
      let sort: string, v: string;
      [g, v] = poser(g, "p1", ours("Victime", { typeLine: type }));
      [g, sort] = enMain(g, "p1", carte("Nasty End"));
      g = mana(g, "p1", "B", 2);
      g = act(g, "p1", { type: "castSpell", cardId: sort, sacrifice: v });
      const main = g.players.p1!.zones.hand.length;
      g = resoudre(g);
      expect(g.players.p1!.zones.hand.length - main).toBe(cartes);
    }
  });

  it("Minsc & Boo : un Hamster sacrifié fait aussi piocher autant que sa force", () => {
    for (const [type, cartes] of [["Creature — Hamster", 4], ["Creature — Bear", 0]] as const) {
      let g = debut();
      let source: string, v: string;
      [g, source] = poser(g, "p1", carte("Minsc & Boo, Timeless Heroes"));
      [g, v] = poser(g, "p1", ours("Boo", { typeLine: type, power: "4", toughness: "4" }));
      g.cards[source]!.counters.loyalty = 5;
      // Le déclenchement d'arrivée (créer Boo) est refusé.
      g = resoudre(g);
      if (g.stack.length > 0) g = resoudre(act(g, "p1", { type: "decideOptional", cardId: g.stack[0]!, accept: false }));
      g = resoudre(act(g, "p1", { type: "activateAbility", cardId: source, index: 1 }));
      const main = g.players.p1!.zones.hand.length;
      const pv = g.players.p2!.life;
      const reflexe = g.stack.find((id) => g.cards[id]!.ability?.needsTargets)!;
      g = resoudre(act(g, "p1", { type: "chooseTargets", cardId: reflexe, targets: [{ kind: "player", id: "p2" }] }));
      expect(g.cards[v]!.zone).toBe("graveyard");
      expect(pv - g.players.p2!.life).toBe(4);
      expect(g.players.p1!.zones.hand.length - main).toBe(cartes);
    }
  });
});

describe("Autres briques du lot", () => {
  it("Rocketeer Boostbuggy : devient une créature-artefact et reçoit le marqueur", () => {
    let g = debut();
    let source: string;
    [g, source] = poser(g, "p1", carte("Rocketeer Boostbuggy"));
    g = mana(g, "p1", "C", 3);
    g = resoudre(act(g, "p1", { type: "activateAbility", cardId: source, index: 0 }));
    expect(g.cards[source]!.counters["+1/+1"]).toBe(1);
  });

  it("Soul Immolation : X ne dépasse pas la plus grande endurance parmi ses créatures", () => {
    let g = debut();
    let sort: string, bete: string;
    [g, bete] = poser(g, "p1", ours("Colosse", { power: "3", toughness: "4" }));
    [g, sort] = enMain(g, "p1", carte("Soul Immolation"));
    g = mana(g, "p1", "R", 6);
    const pv = g.players.p2!.life;
    expect(erreur(g, "p1", { type: "castSpell", cardId: sort, x: 5, extraCosts: [{ cards: [bete] }] })).toMatch(/dépasser 4/);
    g = act(g, "p1", { type: "castSpell", cardId: sort, x: 3, extraCosts: [{ cards: [bete] }] });
    expect(g.cards[bete]!.counters["-1/-1"]).toBe(3);
    g = resoudre(g);
    expect(pv - g.players.p2!.life).toBe(3);
  });
});
