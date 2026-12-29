// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « jusqu-au-tour-1 » (cartes et lectures dans jusqu-au-tour-1.json).
import lot from "./jusqu-au-tour-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
