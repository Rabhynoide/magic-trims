// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « n-importe-combien-3 » (cartes et lectures dans n-importe-combien-3.json).
import lot from "./n-importe-combien-3.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
