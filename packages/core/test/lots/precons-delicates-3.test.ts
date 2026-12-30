// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « precons-delicates-3 » (cartes et lectures dans precons-delicates-3.json).
import lot from "./precons-delicates-3.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
