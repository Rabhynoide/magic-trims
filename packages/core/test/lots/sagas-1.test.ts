// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « sagas-1 » (cartes et lectures dans sagas-1.json).
import lot from "./sagas-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
