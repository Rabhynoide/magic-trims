import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/storage", () => ({ storage: { getCardLang: () => "fr", setCardLang: () => undefined, getCentral: () => null } }));

const { session } = await import("../src/renderer/src/session");
const textes = () => session.state.toasts.map((t) => t.text);

describe("messages en bas de l'écran", () => {
  afterEach(() => vi.useRealTimers());

  it("un message répété remplace le précédent au lieu de s'empiler, et reste affiché cinq secondes de plus", () => {
    vi.useFakeTimers();
    session.toast("Défausse d'abord.");
    session.toast("Autre message");
    vi.advanceTimersByTime(3000);
    session.toast("Défausse d'abord.");
    expect(textes()).toEqual(["Autre message", "Défausse d'abord."]);
    vi.advanceTimersByTime(3000);
    expect(textes()).toEqual(["Défausse d'abord."]);
    vi.advanceTimersByTime(3000);
    expect(textes()).toEqual([]);
  });

  it("retire le préfixe technique des erreurs du processus principal", () => {
    vi.useFakeTimers();
    session.toast("Error invoking remote method 'host:start': Error: Le port est pris.");
    expect(textes()).toEqual(["Le port est pris."]);
    vi.runAllTimers();
  });
});
