// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « declencheurs-1 » (cartes et lectures dans declencheurs-1.json).
import lot from "./declencheurs-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
