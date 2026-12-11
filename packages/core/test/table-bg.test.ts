import { describe, expect, it } from "vitest";
import { BACKGROUNDS, backgroundCss, parseBackgroundPrefs } from "../../app/src/renderer/src/table-bg.js";

const IMAGES = { stone: "/assets/stone-abc.webp", wood: "/assets/wood-abc.webp" };

describe("fond de table", () => {
  it("défaut : aucun style", () => {
    expect(backgroundCss({ id: "defaut" }, IMAGES)).toBeNull();
  });
  it("fonds en image", () => {
    expect(BACKGROUNDS.map((b) => b.id)).toEqual(["defaut", "stone", "wood"]);
    expect(backgroundCss({ id: "stone" }, IMAGES)).toMatch(/url\(".*stone.*\.webp"\)/);
    expect(backgroundCss({ id: "wood" }, IMAGES)).toMatch(/url\(".*wood.*\.webp"\)/);
  });
  it("réglage illisible ou ancien fond retiré : défaut", () => {
    expect(parseBackgroundPrefs("{oops").id).toBe("defaut");
    expect(parseBackgroundPrefs('{"id":"inconnu"}').id).toBe("defaut");
    expect(parseBackgroundPrefs('{"id":"nuit"}').id).toBe("defaut");
    expect(parseBackgroundPrefs('{"id":"perso","image":"data:image/png;base64,AA"}').id).toBe("defaut");
    expect(parseBackgroundPrefs('{"id":"wood"}').id).toBe("wood");
  });
});
