import { describe, expect, it } from "vitest";
import { nombreSaisi } from "../src/renderer/src/ui-store";

describe("nombre demandé au joueur", () => {
  it("accepte 0 quand le minimum est 0, le refuse sinon", () => {
    expect(nombreSaisi("0", 0)).toBe(0);
    expect(nombreSaisi("0", 1)).toBeNull();
  });
  it("refuse ce qui dépasse, manque ou n'est pas entier", () => {
    expect(nombreSaisi("4", 0, 3)).toBeNull();
    expect(nombreSaisi("3", 0, 3)).toBe(3);
    expect(nombreSaisi("-1", 0)).toBeNull();
    expect(nombreSaisi("", 0)).toBeNull();
    expect(nombreSaisi("1.5", 0)).toBeNull();
  });
});
