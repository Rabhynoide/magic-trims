// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « azusa-delicates-1 » (cartes et lectures dans azusa-delicates-1.json).
import lot from "./azusa-delicates-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
