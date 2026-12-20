// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « seuils-objet-evenement-1 » (cartes et lectures dans seuils-objet-evenement-1.json).
import lot from "./seuils-objet-evenement-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
