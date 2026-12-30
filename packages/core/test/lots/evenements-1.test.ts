// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « evenements-1 » (cartes et lectures dans evenements-1.json).
import lot from "./evenements-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
