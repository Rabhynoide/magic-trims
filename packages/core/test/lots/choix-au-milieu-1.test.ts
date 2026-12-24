// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « choix-au-milieu-1 » (cartes et lectures dans choix-au-milieu-1.json).
import lot from "./choix-au-milieu-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
