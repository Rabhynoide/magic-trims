// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « type-choisi-1 » (cartes et lectures dans type-choisi-1.json).
import lot from "./type-choisi-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
