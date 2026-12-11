import { describe, expect, it } from "vitest";
import { backgroundCss, commanderGradient, parseBackgroundPrefs } from "../../app/src/renderer/src/table-bg.js";

describe("fond de table", () => {
  it("défaut : aucun style", () => {
    expect(backgroundCss({ id: "defaut", image: null })).toBeNull();
  });
  it("fonds générés", () => {
    expect(backgroundCss({ id: "bois", image: null })).toContain("linear-gradient");
  });
  it("dégradé du commandant selon son identité", () => {
    expect(commanderGradient(["U", "R"])).toContain("linear-gradient(135deg");
    expect(commanderGradient(["G"])).toContain("radial-gradient");
    expect(commanderGradient([])).toContain("#3a3d45");
  });
  it("image perso : seulement une data URL d'image", () => {
    expect(backgroundCss({ id: "perso", image: "data:image/jpeg;base64,AAA" })).toContain("url(");
    expect(backgroundCss({ id: "perso", image: "https://x/y.png" })).toBeNull();
    expect(backgroundCss({ id: "perso", image: null })).toBeNull();
  });
  it("réglage illisible : défaut", () => {
    expect(parseBackgroundPrefs("{oops").id).toBe("defaut");
    expect(parseBackgroundPrefs('{"id":"inconnu"}').id).toBe("defaut");
    expect(parseBackgroundPrefs('{"id":"nuit"}').id).toBe("nuit");
  });
});
