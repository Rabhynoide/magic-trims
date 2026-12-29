import { describe, expect, it } from "vitest";
import { cardSupport, parsePermanentAbilities, parseSpellEffects } from "../src/index.js";
import { rewriteLine, rewriteSentence, LINE_SYNONYMS, SENTENCE_SYNONYMS } from "../src/effects-synonyms.js";

// Un test par synonyme : l'exemple Oracle exact doit se lire (aucune phrase non reconnue) après réécriture.

describe("synonymes de ligne", () => {
  it("« enters or dies » : deux déclencheurs, un par évènement (603.2)", () => {
    const a = parsePermanentAbilities("When this creature enters or dies, surveil 1.", "Exemple", "Creature — Bird");
    expect(a.unknown).toEqual([]);
    expect(a.triggers).toHaveLength(2);
    expect(a.triggers.map((t) => t.condition.on).sort()).toEqual(["dies", "enters"]);
  });
  it("Scrap Trawler : « ~ dies or another artifact … is put into a graveyard » : un déclencheur par sujet (603.2)", () => {
    const a = parsePermanentAbilities("Whenever this creature dies or another artifact you control is put into a graveyard from the battlefield, return to your hand target artifact card in your graveyard with lesser mana value.", "Exemple", "Artifact Creature — Construct");
    expect(a.unknown).toEqual([]);
    expect(a.triggers).toHaveLength(2);
    expect(a.triggers[0]!.effects.targets[0]!.graveyard?.lesserThanEvent).toBe(true);
  });
  it("Frenzied Fugue : « When this Aura enters and at the beginning of your upkeep » : deux déclencheurs (603.2)", () => {
    const a = parsePermanentAbilities("When this Aura enters and at the beginning of your upkeep, gain control of enchanted permanent until end of turn. Untap that permanent. It gains haste until end of turn.", "Exemple", "Enchantment — Aura");
    expect(a.unknown).toEqual([]);
    expect(a.triggers.map((t) => t.condition.on)).toEqual(["enters", "step"]);
  });
  it("Prosper : « you play a card from exile » : un sort lancé ou un terrain joué depuis l'exil (deux déclencheurs)", () => {
    const a = parsePermanentAbilities("Pact Boon — Whenever you play a card from exile, create a Treasure token.", "Exemple", "Legendary Creature — Tiefling Warlock");
    expect(a.unknown).toEqual([]);
    expect(a.triggers.map((t) => t.condition.on)).toEqual(["cast", "landPlayed"]);
  });
  it("Klaw : « Mana of any type can be spent to cast a spell this way » rejoint la permission de jeu", () => {
    const a = parsePermanentAbilities("Whenever this creature deals combat damage to a player, look at the top card of that player's library, then exile it face down. You may play it for as long as it remains exiled. Mana of any type can be spent to cast a spell this way.", "Exemple", "Creature — Human");
    expect(a.unknown).toEqual([]);
  });
  it("Disa : « create a Tarmogoyf token »", () => {
    expect(parseSpellEffects("Create a Tarmogoyf token.", "Exemple").unknown).toEqual([]);
  });
  it("Kang Dynasty III : « gets +1/+1 … for each … and can't be blocked this turn » : deux propositions sur la même cible", () => {
    const r = parseSpellEffects("Target creature you control gets +1/+1 until end of turn for each card in your hand and can't be blocked this turn.", "Exemple");
    expect(r.unknown).toEqual([]);
    expect(r.targets).toHaveLength(1);
  });
  it("ne change pas une ligne déjà lue telle quelle", () => {
    const a = parsePermanentAbilities("Whenever this creature attacks or blocks, you gain 1 life.", "Exemple", "Creature — Bird");
    expect(a.unknown).toEqual([]);
    expect(a.triggers.length).toBeGreaterThan(0);
  });
  it("garde la ligne telle quelle si la réécriture ne se lit pas entière", () => {
    const line = "When this creature enters or dies, frobnicate the widget.";
    expect(parsePermanentAbilities(line, "Exemple", "Creature — Bird").unknown).toEqual([line]);
  });
  it("Unbound Flourishing : « a mana cost that contains {X} » = « with {X} in its mana cost »", () => {
    const a = parsePermanentAbilities("Whenever you cast a permanent spell with a mana cost that contains {X}, double the value of X.", "Exemple", "Enchantment");
    expect(a.unknown).toEqual([]);
    expect(a.triggers[0]!.effects.effects[0]!.type).toBe("doubleEventX");
  });
  it("Unbound Flourishing : « cast an instant or sorcery spell or activate an ability » : deux déclencheurs (603.2)", () => {
    const a = parsePermanentAbilities("Whenever you cast an instant or sorcery spell or activate an ability, if that spell's mana cost or that ability's activation cost contains {X}, copy that spell or ability. You may choose new targets for the copy.", "Exemple", "Enchantment");
    expect(a.unknown).toEqual([]);
    expect(a.triggers.map((t) => t.condition.on)).toEqual(["cast", "activated"]);
  });
  it("Brainstealer Dragon : « If you cast a spell this way, you may spend mana as though … » rejoint la permission de jouer les cartes exilées", () => {
    const a = parsePermanentAbilities("At the beginning of your end step, exile the top card of each opponent's library. You may play those cards for as long as they remain exiled. If you cast a spell this way, you may spend mana as though it were mana of any color to cast it.", "Exemple", "Creature — Dragon");
    expect(a.unknown).toEqual([]);
    expect(a.triggers[0]!.effects.effects.at(-1)).toMatchObject({ type: "playExiledFree", paid: true, anyColor: true });
  });
  it("Brainstealer Dragon : dans un déclencheur d'arrivée, « its mana value » est celle du permanent arrivé", () => {
    const a = parsePermanentAbilities("Whenever a nonland permanent an opponent owns enters the battlefield under your control, they lose life equal to its mana value.", "Exemple", "Creature — Dragon");
    expect(a.unknown).toEqual([]);
    expect(a.triggers[0]!.effects.effects[0]).toMatchObject({ type: "life", who: "event", amount: { q: { eventManaValue: true }, negative: true } });
  });
  it("rewriteLine : une seule ligne quand rien ne s'applique", () => {
    expect(rewriteLine("Flying")).toEqual(["Flying"]);
  });
});

describe("synonymes de phrase", () => {
  const read = (text: string) => {
    const p = parseSpellEffects(text, "Exemple");
    return p.unknown.length === 0 && p.effects.length > 0;
  };
  it("« one or two » = « up to two »", () => {
    expect(read("Tap one or two target creatures.")).toBe(true);
  });
  it("« that card » = « it »", () => {
    expect(rewriteSentence("Return that card to its owner's hand.")).toBe("Return it to its owner's hand.");
  });
  it("« target X other than ~ » = « another target X »", () => {
    expect(rewriteSentence("You may exile target nonland permanent other than ~.")).toBe("You may exile another target nonland permanent.");
    expect(rewriteSentence("Exile up to one target creature other than ~.")).toBe("Exile up to one other target creature.");
  });
  it("« all creatures except for ~ », « sacrifice a creature other than ~ »", () => {
    expect(rewriteSentence("Destroy all creatures except for ~.")).toBe("Destroy all other creatures.");
    expect(rewriteSentence("Sacrifice a creature other than ~.")).toBe("Sacrifice another creature.");
  });
  it("une phrase sans synonyme n'est pas réécrite", () => {
    expect(rewriteSentence("Draw a card.")).toBeNull();
  });
  it("chaque synonyme a un exemple et une forme valide", () => {
    for (const s of [...LINE_SYNONYMS, ...SENTENCE_SYNONYMS]) {
      expect(s.id).toMatch(/^[a-z-]+$/);
      expect(s.example.length).toBeGreaterThan(10);
    }
  });
  it("l'exemple de chaque synonyme est lu entier (aucune phrase non reconnue)", () => {
    for (const s of [...LINE_SYNONYMS, ...SENTENCE_SYNONYMS]) {
      const text = s.example;
      const unknown = /^(?:When|Whenever|At|Enchanted|Equipped) /.test(text) || /^[^.]*: /.test(text)
        // Une capacité statique suivie d'un déclencheur (première carte piochée révélée) : une ligne de permanent, pas un sort.
        || /\. Whenever /.test(text)
        ? parsePermanentAbilities(text, "Exemple", "Enchantment").unknown
        : parseSpellEffects(text, "Exemple").unknown;
      expect(unknown, s.id).toEqual([]);
    }
  });
  it("niveau de support : une carte à deux évènements est « full »", () => {
    expect(cardSupport({ name: "Exemple", typeLine: "Creature — Bird", oracleText: "When this creature enters or dies, surveil 1." } as any).level).toBe("full");
  });
});

it("« Counter target spell or ability » : un sort, une capacité activée ou déclenchée", () => {
  const s = parseSpellEffects("Counter target spell or ability.", "Exemple");
  expect(s.unknown).toEqual([]);
  expect(s.targets[0]).toMatchObject({ spell: {}, stackAbility: { activated: true, triggered: true } });
});

describe("synonyme « for each opponent dealt damage » (Malcolm)", () => {
  it("Malcolm, Keen-Eyed Navigator : un Trésor par adversaire blessé, lu sans phrase inconnue", () => {
    const a = parsePermanentAbilities("Whenever one or more Pirates you control deal damage to your opponents, you create a Treasure token for each opponent dealt damage.", "Malcolm, Keen-Eyed Navigator", "Legendary Creature — Siren Pirate");
    expect(a.unknown).toEqual([]);
    expect(a.triggers[0]!.condition).toMatchObject({ on: "combatDamage", subtype: "Pirate", player: "opponent", batched: true });
  });
});
