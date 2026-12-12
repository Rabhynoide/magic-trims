import { describe, expect, it } from "vitest";
import type { CardView } from "@magic-trims/core";
import { groupIdentical } from "../src/renderer/src/screens/table/piles";

const land = (id: string, over: Record<string, unknown> = {}) =>
  ({ hidden: false, instanceId: id, cardId: "forest", ownerId: "a", controllerId: "a", zone: "battlefield", tapped: false, faceDown: false, faceIndex: 0, counters: {}, isToken: false, isCommander: false, revealedTo: [], timestamp: Number(id.slice(1)), moves: 1, ...over }) as unknown as CardView;
const none = () => "";

describe("regroupement des permanents identiques", () => {
  it("range les exemplaires identiques en une pile", () => {
    const g = groupIdentical([land("c1"), land("c2"), land("c3")], none);
    expect(g).toHaveLength(1);
    expect(g[0]!.cards).toHaveLength(3);
  });
  it("sépare engagés, marqueurs, jetons et autres cartes", () => {
    const g = groupIdentical(
      [land("c1"), land("c2", { tapped: true }), land("c3", { counters: { "+1/+1": 1 } }), land("c4", { isToken: true }), land("c5", { cardId: "island" }), land("c6")],
      none,
    );
    expect(g.map((x) => x.cards.length)).toEqual([2, 1, 1, 1, 1]);
  });
  it("laisse à part les cartes exclues, cachées, attachées ou commandants", () => {
    const g = groupIdentical([land("c1"), land("c2"), land("c3", { attachedTo: "c1" }), land("c4", { isCommander: true }), land("c5", { hidden: true })], (c) => (c.instanceId === "c2" ? null : ""));
    expect(g.map((x) => x.cards.length)).toEqual([1, 1, 1, 1, 1]);
  });
  it("ne regroupe rien quand le regroupement est coupé", () => {
    expect(groupIdentical([land("c1"), land("c2")], none, false)).toHaveLength(2);
  });
});
