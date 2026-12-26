// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « force-endurance-base-1 » (cartes et lectures dans force-endurance-base-1.json).
import lot from "./force-endurance-base-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
