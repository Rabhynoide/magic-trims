// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « peut-payer-1 » (cartes et lectures dans peut-payer-1.json).
import lot from "./peut-payer-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
