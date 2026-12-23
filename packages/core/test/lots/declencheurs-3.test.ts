// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « declencheurs-3 » (cartes et lectures dans declencheurs-3.json).
import lot from "./declencheurs-3.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
