// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « cout-capacites-activees-1 » (cartes et lectures dans cout-capacites-activees-1.json).
import lot from "./cout-capacites-activees-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
