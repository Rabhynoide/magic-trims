// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « blessures-de-combat-1 » (cartes et lectures dans blessures-de-combat-1.json).
import lot from "./blessures-de-combat-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
