// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « faldorn-delicates-1 » (cartes et lectures dans faldorn-delicates-1.json).
import lot from "./faldorn-delicates-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
