import { describe, expect, it } from "vitest";
import { cardSupport, parseSpellEffects } from "../src/effects.js";
import { capacitesActiveesDeCarte } from "../src/layers.js";
import { goadersOf } from "../src/statics.js";
import type { CardData, GameState } from "../src/types.js";
import { endTurn, fakeCard, newTestGame } from "./helpers.js";
import { act, creature, inHand, mana, named, put, resolveAll, toMain } from "./argentum-helpers.js";

// Défauts du benchmark du 31/12 : #1236 (Mazemind Tome), #1241 (effets à la main), #1242 (capacités ajoutées aux copies). Oracle exact.

const tome = fakeCard("Mazemind Tome", {
  typeLine: "Artifact — Book",
  manaCost: "{2}",
  oracleText:
    "{T}, Put a page counter on this artifact: Scry 1.\n{2}, {T}, Put a page counter on this artifact: Draw a card.\nWhen there are four or more page counters on this artifact, exile it. If you do, you gain 4 life.",
});
const decree = fakeCard("Decree of Justice", {
  typeLine: "Sorcery",
  manaCost: "{X}{X}{2}{W}{W}",
  oracleText:
    "Create X 4/4 white Angel creature tokens with flying.\nCycling {2}{W} ({2}{W}, Discard this card: Draw a card.)\nWhen you cycle this card, you may pay {X}. If you do, create X 1/1 white Soldier creature tokens.",
});
const copie = (name: string, typeLine: string, texte: string) => fakeCard(name, { typeLine, manaCost: "{3}", manaValue: 3, power: "0", toughness: "0", oracleText: texte });
const mimic = copie("Progenitor Mimic", "Creature — Shapeshifter", `You may have this creature enter as a copy of any creature on the battlefield, except it has "At the beginning of your upkeep, if this creature isn't a token, create a token that's a copy of this creature."`);
const assassin = copie("Callidus Assassin", "Creature — Human Shapeshifter Assassin", `You may have this creature enter tapped as a copy of any creature on the battlefield, except it has "When this creature enters, destroy up to one other target creature with the same name as this creature."`);
const doppel = copie("Mocking Doppelganger", "Creature — Shapeshifter", `Flash\nYou may have this creature enter as a copy of a creature an opponent controls, except it has "Other creatures with the same name as this creature are goaded."`);
const estrid = copie("Estrid's Invocation", "Enchantment", `You may have this enchantment enter as a copy of an enchantment you control, except it has "At the beginning of your upkeep, you may exile this enchantment. If you do, return it to the battlefield under its owner's control."`);

/** Lance la copie et choisit le modèle. */
function lancerCopie(g: GameState, card: CardData, modele: string): [GameState, string] {
  let id: string;
  [g, id] = inHand(g, "p1", card);
  g = resolveAll(act(mana(g, "p1", "CCC"), "p1", { type: "castSpell", cardId: id }));
  if (g.cards[id]!.cardChoice) g = resolveAll(act(g, "p1", { type: "chooseCards", cardId: id, cardIds: [modele] }));
  return [g, id];
}
const journal = (g: GameState) => g.log.map((l) => l.message).join("\n");
const prochainEntretien = (g: GameState) => endTurn(resolveAll(endTurn(g, "p1")), "p2");

describe("Mazemind Tome (#1236)", () => {
  it("à quatre marqueurs, il est exilé et son contrôleur gagne 4 PV, une seule fois", () => {
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = put(g, "p1", tome);
    const vie = g.players.p1!.life;
    g = structuredClone(g);
    g.cards[id]!.counters = { page: 3 };
    g = act(g, "p1", { type: "activateAbility", cardId: id, index: 0 });
    for (let i = 0; i < 20 && g.stack.length > 0 && !g.stack.some((x) => g.cards[x]!.scry); i++) g = act(g, g.priority!.playerId, { type: "passPriority" });
    const regard = g.stack.find((x) => g.cards[x]!.scry);
    if (regard) g = resolveAll(act(g, "p1", { type: "scry", cardId: regard, top: g.players.p1!.zones.library.slice(0, 1), bottom: [] }));
    expect(g.cards[id]!.zone).toBe("exile");
    expect(g.players.p1!.life).toBe(vie + 4);
    expect(g.stack).toHaveLength(0);
  });
});

describe("Effets laissés à la main (#1241)", () => {
  it("« target Squirrel » et « target Sliver » désignent le type, même pour un objet de ce nom", () => {
    for (const [texte, nom] of [["Target Squirrel gets +1/+1 and gains trample until end of turn.", "Squirrel"], ["Regenerate target Sliver.", "Sliver"], ["Target Sliver creature gets +2/+2 until end of turn.", "Sliver"]]) {
      const r = parseSpellEffects(texte!, nom!);
      expect(r.unknown, texte).toEqual([]);
      expect(r.targets[0]!.permanent?.subtype, texte).toBe(nom);
    }
  });

  it("une capacité prise à une autre carte se nomme d'après celui qui l'a (201.5b), nom court compris", () => {
    const skithiryx = fakeCard("Skithiryx, the Blight Dragon", { typeLine: "Legendary Creature — Dragon", oracleText: "{B}: Skithiryx gains haste until end of turn.\n{B}{B}: Regenerate Skithiryx." });
    const arcanis = fakeCard("Arcanis the Omnipotent", { typeLine: "Legendary Creature — Wizard", oracleText: "{2}{U}{U}: Return Arcanis to its owner's hand." });
    expect(capacitesActiveesDeCarte(skithiryx, "Dark Impostor")).toEqual(["{B}: Dark Impostor gains haste until end of turn.", "{B}{B}: Regenerate Dark Impostor."]);
    expect(capacitesActiveesDeCarte(arcanis, "Mairsil, the Pretender")).toEqual(["{2}{U}{U}: Return Mairsil, the Pretender to its owner's hand."]);
  });

  it("Decree of Justice : lancé, il ne laisse rien à la main ; recyclé, il crée les Soldats", () => {
    expect(parseSpellEffects(decree.oracleText, decree.name).unknown).toEqual([]);
    expect(cardSupport(decree).level).toBe("full");
    let g = toMain(newTestGame(2));
    let id: string;
    [g, id] = inHand(g, "p1", decree);
    g = resolveAll(act(mana(g, "p1", "WCCCC"), "p1", { type: "activateAbility", cardId: id, index: 0 }));
    if (g.replacementChoice) g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: g.replacementChoice.recommended! }));
    expect(g.cards[id]!.zone).toBe("graveyard");
    expect(journal(g)).not.toContain("À appliquer à la main");
  });
});

describe("Capacités ajoutées aux copies (#1242)", () => {
  const ours = creature("Ours", 2, 2);

  it("les quatre capacités sont lues : la copie n'est plus annoncée à gérer à la main", () => {
    for (const carte of [mimic, assassin, doppel]) {
      let g = toMain(newTestGame(2));
      let modele: string, id: string;
      [g, modele] = put(g, "p2", ours);
      [g, id] = lancerCopie(g, carte, modele);
      expect(g.cards[id]!.zone, carte.name).toBe("battlefield");
      expect(cardSupport(g.cardData[g.cards[id]!.cardId]!).unknown, carte.name).toEqual([]);
      expect(journal(g), carte.name).not.toContain("à gérer à la main");
    }
  });

  it("Progenitor Mimic : à l'entretien, un jeton copie, et pas de jeton venant du jeton", () => {
    let g = toMain(newTestGame(2));
    let modele: string;
    [g, modele] = put(g, "p2", ours);
    [g] = lancerCopie(g, mimic, modele);
    g = resolveAll(prochainEntretien(g));
    expect(named(g, "p1", "Ours")).toHaveLength(2);
    g = resolveAll(prochainEntretien(g));
    // Toujours un seul jeton par entretien : ceux qui sont des jetons ne créent rien.
    expect(named(g, "p1", "Ours")).toHaveLength(3);
  });

  it("Callidus Assassin : détruit une autre créature du même nom, pas les autres", () => {
    let g = toMain(newTestGame(2));
    let modele: string, loup: string, id: string;
    [g, modele] = put(g, "p2", ours, 0);
    [g, loup] = put(g, "p2", creature("Loup", 2, 2), 1);
    [g, id] = lancerCopie(g, assassin, modele);
    const ab = g.stack.find((x) => g.cards[x]!.ability?.needsTargets);
    if (ab) {
      expect(() => act(g, "p1", { type: "chooseTargets", cardId: ab, targets: [{ kind: "card", id: loup }] })).toThrow();
      g = resolveAll(act(g, "p1", { type: "chooseTargets", cardId: ab, targets: [{ kind: "card", id: modele }] }));
    }
    expect(g.cards[modele]!.zone).toBe("graveyard");
    expect(g.cards[loup]!.zone).toBe("battlefield");
    expect(g.cards[id]!.zone).toBe("battlefield");
  });

  it("Mocking Doppelganger : les autres créatures du même nom sont provoquées", () => {
    let g = toMain(newTestGame(2));
    let modele: string, loup: string, id: string;
    [g, modele] = put(g, "p2", ours, 0);
    [g, loup] = put(g, "p2", creature("Loup", 2, 2), 1);
    [g, id] = lancerCopie(g, doppel, modele);
    expect(goadersOf(g, g.cards[modele]!)).toEqual(["p1"]);
    expect(goadersOf(g, g.cards[loup]!)).toEqual([]);
    expect(goadersOf(g, g.cards[id]!)).toEqual([]);
  });

  it("Estrid's Invocation : exilée à l'entretien, elle revient et peut copier de nouveau", () => {
    let g = toMain(newTestGame(2));
    let modele: string, id: string;
    [g, modele] = put(g, "p1", fakeCard("Hymne", { typeLine: "Enchantment", oracleText: "Creatures you control get +1/+1." }));
    [g, id] = lancerCopie(g, estrid, modele);
    expect(named(g, "p1", "Hymne")).toHaveLength(2);
    g = resolveAll(prochainEntretien(g));
    const decision = g.stack.find((x) => g.cards[x]!.ability?.awaitingDecision);
    expect(decision).toBeDefined();
    g = act(g, "p1", { type: "decideOptional", cardId: decision!, accept: true });
    // Elle revient : le choix de copie est reposé.
    expect(g.replacementChoice!.what).toContain("arriver en copie");
    g = resolveAll(act(g, "p1", { type: "chooseReplacement", optionId: modele }));
    expect(journal(g)).toContain("est exilé(e)");
    expect(journal(g)).toContain("revient sur le champ de bataille");
    expect(g.cards[id]!.zone).toBe("battlefield");
  });
});
