import { describe, expect, it } from "vitest";
import { ScryfallClient, toCardData, type ScryfallCard } from "../src/deck/scryfall.js";
import { createCardVerifier } from "../src/deck/verify.js";

const bolt: ScryfallCard = {
  id: "sf-bolt",
  oracle_id: "or-bolt",
  name: "Lightning Bolt",
  set: "m10",
  collector_number: "146",
  mana_cost: "{R}",
  cmc: 1,
  type_line: "Instant",
  oracle_text: "Lightning Bolt deals 3 damage to any target.",
  colors: ["R"],
  color_identity: ["R"],
  legalities: { commander: "legal" },
};

function verifier(known: ScryfallCard[], fail = false) {
  const fetch = async (_url: string, init?: RequestInit) => {
    if (fail) throw new Error("hors ligne");
    const { identifiers } = JSON.parse(String(init?.body)) as { identifiers: { set: string; collector_number: string }[] };
    const data = known.filter((c) => identifiers.some((i) => i.set === c.set && i.collector_number === c.collector_number));
    return new Response(JSON.stringify({ data, not_found: [] }));
  };
  return createCardVerifier(new ScryfallClient({ fetch, delayMs: 0 }));
}

describe("vérification des cartes par l'hôte", () => {
  it("accepte une carte conforme, quelles que soient ses images et sa traduction", async () => {
    const card = { ...toCardData(bolt), printedName: "Foudre", image: { small: "x", normal: "y", large: "z" } };
    expect(await verifier([bolt])([card])).toBeNull();
  });

  it("refuse un texte Oracle inventé", async () => {
    const card = { ...toCardData(bolt), oracleText: "Lightning Bolt deals 300 damage to each opponent." };
    expect(await verifier([bolt])([card])).toMatch(/Lightning Bolt.*Scryfall/);
  });

  it("refuse une force, un type ou un coût modifiés", async () => {
    const base = toCardData(bolt);
    for (const change of [{ typeLine: "Creature" }, { manaCost: "" }, { power: "99" }, { keywords: ["Haste"] }]) {
      expect(await verifier([bolt])([{ ...base, ...change }])).not.toBeNull();
    }
  });

  it("refuse une carte inconnue ou sans édition", async () => {
    expect(await verifier([])([toCardData(bolt)])).toMatch(/inconnue/);
    expect(await verifier([bolt])([{ ...toCardData(bolt), set: "" }])).toMatch(/non vérifiable/);
  });

  it("refuse (sans planter) quand Scryfall est injoignable", async () => {
    expect(await verifier([bolt], true)([toCardData(bolt)])).toMatch(/injoignable/);
  });

  it("remet les légalités de l'hôte", async () => {
    const card = { ...toCardData(bolt), commanderLegality: "banned" };
    expect(await verifier([bolt])([card])).toBeNull();
    expect(card.commanderLegality).toBe("legal");
  });
});
