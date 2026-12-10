import { describe, expect, it } from "vitest";
import { formatAppVersion, sameAppVersion } from "../src/protocol.js";

describe("versions de l'appli", () => {
  it("compare le commit quand les deux le connaissent, sinon le numéro", () => {
    expect(sameAppVersion({ version: "0.1.0", commit: "abc" }, { version: "0.1.9", commit: "abc" })).toBe(true);
    expect(sameAppVersion({ version: "0.1.9", commit: "abc" }, { version: "0.1.9", commit: "def" })).toBe(false);
    expect(sameAppVersion({ version: "0.1.9", commit: "abc" }, { version: "0.1.9" })).toBe(true);
    expect(sameAppVersion({ version: "0.1.9" }, { version: "0.1.10" })).toBe(false);
  });

  it("affiche le commit en abrégé", () => {
    expect(formatAppVersion({ version: "0.1.9", commit: "3fa9c2e81b" })).toBe("0.1.9 (3fa9c2e)");
    expect(formatAppVersion({ version: "0.1.9" })).toBe("0.1.9");
  });
});

describe("version du moteur", () => {
  it("compatibilité sur la version du moteur quand les deux la connaissent", () => {
    expect(sameAppVersion({ version: "0.1.9", commit: "abc", engine: 2 }, { version: "0.1.20", commit: "def", engine: 2 })).toBe(true);
    expect(sameAppVersion({ version: "0.1.9", engine: 2 }, { version: "0.1.9", engine: 3 })).toBe(false);
  });
  it("repli sur le commit ou le numéro d'appli si l'un des deux n'a pas de version du moteur", () => {
    expect(sameAppVersion({ version: "0.1.9", engine: 2 }, { version: "0.1.9" })).toBe(true);
    expect(sameAppVersion({ version: "0.1.9", engine: 2 }, { version: "0.1.10" })).toBe(false);
  });
  it("s'affiche avec la version", () => {
    expect(formatAppVersion({ version: "0.1.9", engine: 2 })).toBe("0.1.9, moteur 2");
  });
});
