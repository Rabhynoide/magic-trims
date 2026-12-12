import { describe, expect, it } from "vitest";
import { BACKGROUNDS, backgroundCss, parseBackgroundPrefs } from "../../app/src/renderer/src/table-bg.js";

const IMAGES = { stone: "/assets/stone-abc.webp", wood: "/assets/wood-abc.webp" };

describe("fond de table", () => {
  it("défaut : aucun style", () => {
    expect(backgroundCss({ id: "defaut", image: null }, IMAGES)).toBeNull();
  });
  it("fonds en image", () => {
    expect(BACKGROUNDS.map((b) => b.id)).toEqual(["defaut", "stone", "wood", "perso"]);
    expect(backgroundCss({ id: "stone", image: null }, IMAGES)).toMatch(/url\(".*stone.*\.webp"\)/);
    expect(backgroundCss({ id: "wood", image: null }, IMAGES)).toMatch(/url\(".*wood.*\.webp"\)/);
  });
  it("image perso : seulement une data URL d'image", () => {
    expect(backgroundCss({ id: "perso", image: "data:image/jpeg;base64,AAA" }, IMAGES)).toContain("url(");
    expect(backgroundCss({ id: "perso", image: "https://x/y.png" }, IMAGES)).toBeNull();
    expect(backgroundCss({ id: "perso", image: null }, IMAGES)).toBeNull();
  });
  it("réglage illisible ou ancien fond retiré : défaut", () => {
    expect(parseBackgroundPrefs("{oops").id).toBe("defaut");
    expect(parseBackgroundPrefs('{"id":"inconnu"}').id).toBe("defaut");
    expect(parseBackgroundPrefs('{"id":"nuit"}').id).toBe("defaut");
    expect(parseBackgroundPrefs('{"id":"perso","image":"data:image/png;base64,AA"}').id).toBe("perso");
    expect(parseBackgroundPrefs('{"id":"wood"}').id).toBe("wood");
  });
});
