// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « declencheurs-4 » (cartes et lectures dans declencheurs-4.json).
import lot from "./declencheurs-4.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
