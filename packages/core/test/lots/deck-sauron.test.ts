// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « deck-sauron » (cartes et lectures dans deck-sauron.json).
import lot from "./deck-sauron.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
