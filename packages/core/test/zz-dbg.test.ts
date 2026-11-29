import { it } from "vitest";
import { cardSupport } from "../src/effects.js";
import { real } from "./mister-fantastic-helpers.js";
it("d", () => { console.log("RES", JSON.stringify(cardSupport(real("Immortus, Master of Eternity")))); });
