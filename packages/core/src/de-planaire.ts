import { cardName, log } from "./reducer.js";
import { askReplacementChoice } from "./replacement.js";
import { nextRandom } from "./rng.js";
import { annoncerDes, declencherTransplanation } from "./reducer-divers.js";
import { staticsOf } from "./statics.js";

import type { GameState, PlayerState } from "./types.js";

type Face = "planeswalk" | "chaos" | "rien";

/** Un lancer du dé planaire (901.9), par l'action spéciale ou par une capacité ; `cout` : ce que l'action a coûté, pour le journal. */
export function lancerLeDePlanaire(g: GameState, actor: PlayerState, cout = ""): void {
  const tirer = (): Face => {
    const r = nextRandom(g.rngState);
    g.rngState = r.state;
    // Dé planaire : une face planeswalk, une face chaos, quatre faces vierges (901.3a).
    const face = Math.floor(r.value * 6);
    return face === 0 ? "planeswalk" : face === 1 ? "chaos" : "rien";
  };
  // Ichor Elixir (614.1a, 706.5) : un dé de plus par effet, et autant de dés ignorés, au choix du joueur ; un dé ignoré n'a jamais été lancé (706.6).
  const enPlus = actor.zones.battlefield.reduce((n, id) => n + staticsOf(g, g.cards[id]!).filter((s) => s.kind === "dePlanaireEnPlus").length, 0);
  const faces = [tirer()];
  for (let i = 0; i < enPlus; i++) faces.push(tirer());
  const differentes = [...new Set(faces)];
  const conseil = (["chaos", "planeswalk", "rien"] as const).find((f) => differentes.includes(f))!;
  const face = differentes.length === 1 ? faces[0]! : (askReplacementChoice(actor.id, "Dé planaire : quel résultat garder ?", differentes.map((f) => ({ id: f, label: f === "rien" ? "Face vierge" : f === "chaos" ? "Chaos" : "Planeswalk" })), conseil) as Face);
  // 706.7 : « whenever a player rolls one or more dice » se déclenche aussi (les effets qui lisent un nombre, comme « ignore the lowest roll », l'ignorent).
  annoncerDes(g, actor, [undefined]);
  if (face === "planeswalk") {
    log(g, actor.id, `${actor.name} lance le dé planaire${cout} : planeswalk !`);
    if (g.settings.planechase) declencherTransplanation(g, actor);
  } else if (face === "chaos") {
    const plane = g.plane[0];
    log(g, actor.id, `${actor.name} lance le dé planaire${cout} : chaos${plane ? ` (${cardName(g, g.cards[plane]!)})` : ""} !`);
  } else log(g, actor.id, `${actor.name} lance le dé planaire${cout} : rien.`);
}
