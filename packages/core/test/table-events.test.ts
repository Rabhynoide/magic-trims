import { describe, expect, it } from "vitest";
import { tableEventFromLog } from "../src/table-events.js";

describe("Événements publics de la table", () => {
  it("pile ou face", () => {
    expect(tableEventFromLog("Alice tire à pile ou face et gagne.")).toMatchObject({ kind: "coin", won: true });
    expect(tableEventFromLog("Bob tire à pile ou face et perd.")).toMatchObject({ kind: "coin", won: false });
    expect(tableEventFromLog("Alice lance une pièce pour Frenetic Efreet : perdu.")).toMatchObject({ kind: "coin", won: false });
  });
  it("dé", () => {
    expect(tableEventFromLog("Alice lance un d20 : 13.")).toMatchObject({ kind: "die", sides: 20, value: 13 });
  });
  it("dé avec dé ignoré et modificateur", () => {
    expect(tableEventFromLog("Alice lance un d20 : 13 (13, 4 : 1 plus faible ignoré).")).toMatchObject({ kind: "die", sides: 20, value: 13, values: [13] });
    expect(tableEventFromLog("Alice lance un d20 : 13 + 3 = 16.")).toMatchObject({ kind: "die", sides: 20, value: 13, total: 16 });
  });
  it("plusieurs dés et action de la barre", () => {
    expect(tableEventFromLog("Alice lance 3 d6 : 2, 5, 6.")).toMatchObject({ kind: "die", sides: 6, values: [2, 5, 6], value: 6 });
    expect(tableEventFromLog("Alice lance un dé à 12 faces : 7.")).toMatchObject({ kind: "die", sides: 12, values: [7] });
  });
  it("dé planaire", () => {
    expect(tableEventFromLog("Alice lance le dé planaire : planeswalk !")).toMatchObject({ kind: "planar", face: "planeswalk" });
    expect(tableEventFromLog("Alice lance le dé planaire (coût : {1}) : chaos (Plan X) !")).toMatchObject({ kind: "planar", face: "chaos" });
    expect(tableEventFromLog("Alice lance le dé planaire : rien.")).toMatchObject({ kind: "planar", face: "blank" });
  });
  it("vote", () => {
    expect(tableEventFromLog("Résultat du vote : sprout 2, harvest 1.")).toMatchObject({ kind: "vote", text: "Vote : sprout 2, harvest 1" });
  });
  it("le reste du journal est ignoré", () => {
    expect(tableEventFromLog("Alice pioche une carte.")).toBeNull();
  });

  it("reconnaît chaque jet d'une même résolution (l'interface les montre l'un après l'autre)", () => {
    const messages = ["Alice lance un d20 : 17.", "Alice crée un jeton copie.", "Alice lance un d20 : 5."];
    const events = messages.map((m) => tableEventFromLog(m)).filter(Boolean);
    expect(events.map((e) => e!.value)).toEqual([17, 5]);
  });
});
