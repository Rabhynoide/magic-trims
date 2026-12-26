import { describe, expect, it } from "vitest";
import { classifyGap, enginePrompt, isDelicateGap, transverseNotions, type GapCard } from "../src/index.js";

describe("prompt moteur", () => {
  it("classe les phrases par famille et issue", () => {
    expect(classifyGap("Ward {2}").issue).toBe(106);
    expect(classifyGap("Whenever you cast a spell, draw a card.").slug).toBe("pioche-pv-variantes");
    expect(classifyGap("Whenever a creature dies, scry 1.").slug).toBe("declencheur-meurt");
    expect(classifyGap("Spells you cast cost {1} less to cast.").issue).toBe(53);
    // Gix : « jouer sans payer » après un exil n'est pas une réduction de coût.
    expect(classifyGap("{4}{B}{B}{B}, Discard X cards: Exile the top X cards of target opponent's library. You may play lands and cast spells from among cards exiled this way without paying their mana costs.").issue).toBe(61);
    expect(classifyGap("You may cast target card without paying its mana cost.").issue).toBe(53);
  });

  it("ne liste que les cartes non gérées", () => {
    const text = enginePrompt({
      name: "Test",
      commanders: "Mon Chef",
      entries: [
        { card: { name: "Grizzly Bears", typeLine: "Creature — Bear", oracleText: "" }, quantity: 1 },
        { card: { name: "Weird Thing", typeLine: "Creature — Wizard", oracleText: "Whenever you vote, monstrosity 2." }, quantity: 1 },
      ],
    });
    expect(text).toContain("Weird Thing");
    expect(text.split("## Liste du deck")[0]).not.toContain("Grizzly Bears");
    expect(text).toContain("Refs #N");
  });
});

describe("prompt moteur : sections utiles à l'IA", () => {
  const entries = [
    { card: { name: "Hero One", typeLine: "Legendary Creature — Human Hero", oracleText: "Vigilance\nWhenever another Hero you control enters, it gains vigilance and haste until end of turn. Put a +1/+1 counter on that Hero." }, quantity: 1 },
    { card: { name: "Hero Two", typeLine: "Creature — Human Hero", oracleText: "Whenever a modified Hero you control deals combat damage to a player, exile the top card of your library. You may play that card this turn." }, quantity: 1 },
    { card: { name: "Hero Three", typeLine: "Creature — Hero", oracleText: "Whenever Hero Three attacks, other attacking modified creatures gain flying until end of turn." }, quantity: 1 },
    { card: { name: "Odd Spell", typeLine: "Sorcery", oracleText: "Those permanents phase out." }, quantity: 1 },
  ];

  it("indique le commit, les notions transverses, le texte une seule fois et les effets uniques", () => {
    const text = enginePrompt({ name: "Test", commanders: "", entries, engine: { version: "0.1.5", commit: "abcdef1234567" } });
    expect(text).toContain("commit abcdef1");
    expect(text).toContain("## Vue d'ensemble");
    expect(text).toContain("## Notions transverses");
    expect(text).toContain("type de créature « Hero »");
    expect(text).toContain("Commander");
    // Une phrase manquante n'apparaît qu'une fois (pas de seconde section Oracle).
    expect(text.split("Those permanents phase out").length - 1).toBe(1);
    expect(text).toContain("## À faire en dernier");
    expect(text.indexOf("## À faire en dernier")).toBeLessThan(text.lastIndexOf("Odd Spell") + 1);
  });

  it("ne mentionne pas le moteur quand il est inconnu", () => {
    expect(enginePrompt({ name: "Test", commanders: "", entries })).not.toContain("Analyse faite avec le moteur");
  });
});

describe("prompt moteur : modèle, vérification, règles", () => {
  const entries = [
    { card: { name: "Simple One", typeLine: "Creature — Bear", oracleText: "Whenever Simple One attacks, the permanents phase out." }, quantity: 1 },
    { card: { name: "Tricky One", typeLine: "Enchantment", oracleText: "If a creature would phase out, you may exile it instead." }, quantity: 1 },
  ];

  it("classe délicat / simple", () => {
    expect(isDelicateGap("If a creature would phase out, you may exile it instead.")).toBe(true);
    expect(isDelicateGap("Gain control of target creature.")).toBe(true);
    expect(isDelicateGap("Ward {2}")).toBe(false);
  });

  it("propose la répartition par modèle, le benchmark, la version et les règles", () => {
    const text = enginePrompt({ name: "Mon Deck", commanders: "", entries });
    expect(text).toContain("## Modèle conseillé");
    expect(text).toContain("Opus");
    expect(text).toContain("deux fils séparés");
    expect(text).toContain('--decks "Mon Deck" --adversaires 3');
    expect(text).not.toMatch(/<dossier>|<3 autres/);
    expect(text).toContain("D:/benchmark-mon-deck");
    expect(text).toContain("ENGINE_VERSION");
    // Un seul groupe de modèle ? Non ici : simples et délicates se partagent la version (seule la dernière PR fusionnée la monte).
    expect(text).toContain("dernière PR fusionnée");
    expect(text).toContain("Liste du deck");
    expect(text).toContain("je prends");
    expect(text).toContain("règles officielles");
  });
});

describe("notions transverses", () => {
  // Cartes fabriquées : le test ne dépend pas de ce que le moteur sait déjà lire.
  const gap = (name: string, line: string): GapCard => ({ name, quantity: 1, level: "manual", typeLine: "Creature", oracleText: line, unknown: [line] });

  it("repère « modified » sur plusieurs cartes de familles différentes", () => {
    const notions = transverseNotions([
      gap("A", "Whenever a modified creature you control deals combat damage to a player, exile the top card of your library."),
      gap("B", "Whenever A attacks, other attacking modified creatures gain flying until end of turn."),
    ]);
    expect(notions.map((n) => n.label)).toContain("créature « modified »");
  });
});

describe("liste du deck dans le prompt", () => {
  it("joint la liste (commandant séparé) pour le test de bots", () => {
    const entries = [
      { card: { name: "Chef, Le Grand", typeLine: "Legendary Creature — Human", oracleText: "Vigilance" }, quantity: 1 },
      { card: { name: "Forest", typeLine: "Basic Land — Forest", oracleText: "" }, quantity: 30 },
      { card: { name: "Odd Spell", typeLine: "Sorcery", oracleText: "Those permanents phase out." }, quantity: 1 },
    ];
    const text = enginePrompt({ name: "Mon Deck : v2", commanders: "Chef, Le Grand", entries });
    expect(text).toContain("```\nCommander\n1 Chef, Le Grand\n\nDeck\n30 Forest\n1 Odd Spell\n```");
    expect(text).toContain('--decks "Chef, Le Grand" --adversaires 3');
    expect(text).toContain("/tmp/listes-mon-deck-v2/mon-deck-v2.txt");
  });
});
