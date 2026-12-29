// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « capacite-retardee-suite-1 » (cartes et lectures dans capacite-retardee-suite-1.json).
import lot from "./capacite-retardee-suite-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
