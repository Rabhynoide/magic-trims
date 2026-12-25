import { describe, expect, it } from "vitest";
import { countOf } from "../src/effects-variable.js";

describe("filtres de quantité (lot 1)", () => {
  it("créatures dont la force est strictement inférieure à N", () => {
    expect(countOf("creature with power less than 0")).toEqual({ perPermanent: { types: ["creature"], notTypes: [], maxPower: -1 } });
  });
  it("Équipements attachés à la source (« him », « her »)", () => {
    for (const mot of ["him", "her"]) expect(countOf(`Equipment attached to ${mot}`)).toEqual(countOf("Equipment attached to ~"));
    expect(countOf("Equipment attached to him")).not.toBeNull();
  });
  it("attaquants ou bloqueurs autres que la source, attaquants non-Faerie", () => {
    expect(countOf("attacking creature other than ~")).toMatchObject({ q: { count: { filter: { attacking: true, others: true } } } });
    expect(countOf("blocking creature other than ~")).toMatchObject({ q: { count: { filter: { blocking: true, others: true } } } });
    expect(countOf("attacking non-Faerie creature")).toMatchObject({ q: { count: { filter: { attacking: true, notSubtype: "Faerie" } } } });
  });
  it("marqueurs sur « him » / « her »", () => {
    expect(countOf("+1/+1 counters on him")).toEqual({ q: { counters: "+1/+1" } });
  });
});
