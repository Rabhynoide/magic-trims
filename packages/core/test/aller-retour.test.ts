import { describe, expect, it } from "vitest";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { parsePermanentAbilities } from "../src/triggers.js";

// Cartes trouvées par le test aller-retour de la lecture Oracle (#845) : comptées « full » alors qu'une phrase n'était pas lue.
const card = (name: string, typeLine: string, oracleText: string) => ({ name, typeLine, oracleText });

describe("Test aller-retour (#845) : lignes lues en partie", () => {
  it("une ligne dont une partie reste non lue n'est plus « full » (capacité donnée d'un Équipement)", () => {
    const s = cardSupport(card("Dire Flail", "Artifact — Equipment", 'Equipped creature gets +3/+0 and has "Whenever this creature attacks, you may sacrifice an artifact other than Dire Flail. When you do, frobnicate target creature."\nEquip {1}'));
    expect(s.level).toBe("partial");
  });

  it("un Siège dont la capacité d'arrivée n'est pas lue n'est plus « full » (la capacité 310.12b ne suffit pas)", () => {
    const s = cardSupport(card("Invasion fictive", "Battle — Siege", "When this Siege enters, each opponent trades places with a nearby statue."));
    expect(s.level).toBe("partial");
  });
});

describe("Test aller-retour (#845) : phrases ajoutées", () => {
  /** La capacité entre guillemets appartient à la créature équipée (613.1f) : aucune ne se déclenche en plus depuis l'équipement. */
  const donnee = (text: string, name: string) => {
    expect(parsePermanentAbilities(text, name, "Artifact — Equipment").triggers).toEqual([]);
    return parsePermanentAbilities(/"(.+)"/.exec(text)![1]!, name, "Creature").triggers[0]!;
  };
  it("Quintessential Katana : « untap it and you gain 2 life » (la créature équipée)", () => {
    const text = 'Equipped creature gets +1/+1 and has "Whenever this creature deals combat damage, untap it and you gain 2 life."\nEquip {2}';
    expect(cardSupport(card("Quintessential Katana", "Artifact — Equipment", text)).level).toBe("full");
    const t = donnee(text, "Quintessential Katana");
    expect(t.effects.effects).toEqual([{ type: "untapSelf", event: true }, { type: "life", who: "you", amount: 2 }]);
  });

  it("Hunter's Axe : « it gains your choice of trample or deathtouch » (choix à la résolution)", () => {
    const text = 'Equipped creature gets +2/+0 and has "Whenever this creature attacks, it gains your choice of trample or deathtouch until end of turn."\nEquip {2}';
    const t = donnee(text, "Hunter's Axe");
    expect(t.effects.effects[0]).toMatchObject({ type: "pumpEvent", chooseKeyword: ["trample", "deathtouch"] });
  });

  it("Voltaic Whip : « Whenever equipped creature attacks alone »", () => {
    const text = 'Equipped creature gets +2/+0 and has "Whenever this creature attacks alone, you draw a card and lose 1 life."\nEquip {2}';
    const t = donnee(text, "Voltaic Whip");
    expect(t.condition).toMatchObject({ on: "combat", attacks: true, alone: true });
  });

  it("Frontier Siege : « each of your main phases » = deux déclencheurs, et « you may have it fight » = la créature arrivée", () => {
    const text = "As this enchantment enters, choose Khans or Dragons.\n• Khans — At the beginning of each of your main phases, add {G}{G}.\n• Dragons — Whenever a creature you control with flying enters, you may have it fight target creature you don't control.";
    const p = parsePermanentAbilities(text, "Frontier Siege", "Enchantment");
    expect(p.unknown).toEqual([]);
    expect(p.triggers.filter((t) => t.onlyChosen === "Khans").map((t) => t.condition)).toEqual([{ on: "step", step: "main1", whose: "you" }, { on: "step", step: "main2", whose: "you" }]);
    const dragons = p.triggers.find((t) => t.onlyChosen === "Dragons")!;
    expect(dragons.optional).toBe(true);
    expect(dragons.effects.effects).toEqual([{ type: "fightSelf", event: true, b: 0 }]);
  });

  it("« When you do, it fights … » n'est pas la créature d'un événement (Back for More reste non lu)", () => {
    expect(parseSpellEffects("Return target creature card from your graveyard to the battlefield. When you do, it fights up to one target creature you don't control.", "Back for More").unknown.length).toBeGreaterThan(0);
  });

  it("Invasion of Ulgrotha, Tolvada, Theros : « any other target », « nonbattle permanent card », « an Aura, God, or Demigod card »", () => {
    const u = parsePermanentAbilities("When this Siege enters, it deals 3 damage to any other target and you gain 3 life.", "Invasion of Ulgrotha", "Battle — Siege");
    expect(u.unknown).toEqual([]);
    expect(u.triggers[0]!.effects.targets[0]).toMatchObject({ player: true, another: true });
    const t = parsePermanentAbilities("When this Siege enters, return target nonbattle permanent card from your graveyard to the battlefield.", "Invasion of Tolvada", "Battle — Siege");
    expect(t.triggers[0]!.effects.targets[0]!.graveyard).toMatchObject({ notTypes: ["battle"] });
    const th = parseSpellEffects("Search your library for an Aura, God, or Demigod card, reveal it, put it into your hand, then shuffle.", "Invasion of Theros");
    expect(th.effects[0]).toMatchObject({ type: "search", types: ["aura", "god", "demigod"], to: "hand", reveal: true });
  });
});
