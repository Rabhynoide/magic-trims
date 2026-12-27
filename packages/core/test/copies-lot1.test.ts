import { describe, expect, it } from "vitest";
import { parsePermanentAbilities } from "../src/triggers.js";
import { staticsOfData } from "../src/statics.js";
import { parseCopyExcept } from "../src/effects-helpers.js";
import { parsePermanentFilter } from "../src/effects-filters.js";
import type { CardData, GameState } from "../src/types.js";
import { fakeCard, newTestGame } from "./helpers.js";
import { act, place, resolveAll, toMain } from "./mister-fantastic-helpers.js";
import lot from "./lots/copies-1.json";

const addMana = (g: GameState, pool: string): GameState => {
  for (const m of pool.match(/[WUBRGC]/g) ?? []) g = act(g, "p1", { type: "adjustMana", mana: m as "B", delta: 1 });
  return g;
};
/** La carte du lot (Oracle exact du bulk Scryfall). */
const real = (name: string): CardData => {
  const c = (lot as { cartes: { carte: { name: string; typeLine: string; manaCost?: string; oracleText: string; power?: string; toughness?: string } }[] }).cartes.find((x) => x.carte.name === name)?.carte;
  if (!c) throw new Error(`Carte absente du lot : ${name}`);
  return fakeCard(c.name, { typeLine: c.typeLine, manaCost: c.manaCost ?? "", oracleText: c.oracleText, power: c.power, toughness: c.toughness });
};
const spellOf = (name: string, mv: number) => fakeCard(name, { typeLine: "Instant", manaCost: mv > 0 ? `{${mv}}` : "", manaValue: mv, oracleText: "You gain 1 life." });

describe("Copies, lot 1 : lecture", () => {
  it("le nom de la copie se lit avec les autres exceptions", () => {
    expect(parseCopyExcept("its name is Lazav, Dimir Mastermind, it's legendary in addition to its other types, and it has hexproof and this ability")).toMatchObject({ name: "Lazav, Dimir Mastermind", legendary: true, keywords: ["hexproof"], thisAbility: true });
    expect(parseCopyExcept("his name is Absorbing Man, he's a legendary 4/4 Human Villain creature in addition to his other types, and he has vigilance")).toMatchObject({ name: "Absorbing Man", power: "4", toughness: "4", legendary: true, subtypes: ["Human", "Villain"], keywords: ["vigilance"] });
  });
  it("« nonlegendary attacking creature » est lu comme « attacking nonlegendary creature »", () => {
    expect(parsePermanentFilter("nonlegendary attacking creature")).toMatchObject({ types: ["creature"], notTypes: ["legendary"], state: "attacking" });
  });
  it("Protean Raider : le choix de copier dépend de la condition Raid", () => {
    const data = real("Protean Raider") as CardData;
    const st = staticsOfData(data, 0).find((s) => s.kind === "enterAsCopy");
    expect(st).toMatchObject({ kind: "enterAsCopy", when: { stat: "attackedThisTurn" } });
  });
  it("clones : exceptions propres (bouclier, marqueurs copiés, force imprimée)", () => {
    const extra = (oracleText: string) => (staticsOfData(fakeCard("Clone", { typeLine: "Creature — Shapeshifter", oracleText }), 0).find((s) => s.kind === "enterAsCopy") as { extra?: object } | undefined)?.extra;
    expect(extra("You may have Clone enter as a copy of an artifact or creature you control, except it's an artifact creature in addition to its other types, and its power and toughness are equal to Clone's power and toughness.")).toEqual({ ptDeSoi: true });
    expect(extra("You may have Clone enter as a copy of any creature on the battlefield, except it enters with a shield counter on it if you control that creature.")).toEqual({ shieldIfControl: true });
    expect(extra("You may have Clone enter as a copy of any artifact or creature on the battlefield, except it isn't legendary. If you do, it enters with additional counters on it equal to the same number and kinds of counters the copied permanent has on it.")).toEqual({ copyCounters: true });
  });
  it("Kimahri : « then you may have ~ become a copy of that creature » vise la créature engagée, au choix", () => {
    const lu = parsePermanentAbilities(real("Kimahri, Valiant Guardian").oracleText!, "Kimahri, Valiant Guardian", "Legendary Creature — Human Warrior");
    const e = lu.triggers.flatMap((t) => t.effects?.effects ?? []).find((x) => x.type === "becomeCopy");
    expect(e).toMatchObject({ type: "becomeCopy", optional: true, target: 0, duration: "forever" });
  });
});

describe("Copies, lot 1 : prochain sort lancé", () => {
  it("Dual Strike : seul un sort de valeur de mana 4 ou moins consomme la capacité retardée", () => {
    let g = toMain(newTestGame(2));
    let dual: string, big: string, small: string;
    [g, dual] = place(g, { ...real("Dual Strike") } as CardData, "hand", "p1", 0);
    g = addMana(g, "RR");
    g = act(g, "p1", { type: "castSpell", cardId: dual });
    g = resolveAll(g);
    expect(g.delayedTriggers?.length).toBe(1);
    const life = g.players.p1!.life;
    // Valeur de mana 5 : pas de copie, la capacité retardée attend toujours.
    [g, big] = place(g, spellOf("Gros", 5), "hand", "p1", 0);
    g = addMana(g, "CCCCC");
    g = act(g, "p1", { type: "castSpell", cardId: big });
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 1);
    expect(g.delayedTriggers?.length).toBe(1);
    // Valeur de mana 0 : copié, puis la capacité est consommée.
    [g, small] = place(g, spellOf("Petit", 0), "hand", "p1", 0);
    g = act(g, "p1", { type: "castSpell", cardId: small });
    g = resolveAll(g);
    expect(g.players.p1!.life).toBe(life + 3);
    expect(g.delayedTriggers).toBeUndefined();
  });
});
