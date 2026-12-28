// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « activation-1 » (cartes et lectures dans activation-1.json).
import lot from "./activation-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
