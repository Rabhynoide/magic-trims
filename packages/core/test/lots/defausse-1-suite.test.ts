// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « defausse-1-suite » (cartes et lectures dans defausse-1-suite.json).
import lot from "./defausse-1-suite.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
