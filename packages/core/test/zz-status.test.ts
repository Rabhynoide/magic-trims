import { it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { real } from "./mister-fantastic-helpers.js";
it("s", () => {
  for (const n of ["Collective Effort","Quantum Misalignment","Council of Reeds","Dragon Man, Reformed Robot","Human Torch","Power Pack","Annie Joins Up","Hurkyl, Master Wizard","Immortus, Master of Eternity","Shark Typhoon","Veil of Summer","Improvisation Capstone","Malevolent Hermit // Benevolent Geist"]) {
    const s = cardSupport(real(n)); console.log(n, JSON.stringify(s));
  }
});
