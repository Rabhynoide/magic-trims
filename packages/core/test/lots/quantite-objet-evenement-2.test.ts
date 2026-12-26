// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « quantite-objet-evenement-2 » (cartes et lectures dans quantite-objet-evenement-2.json).
import lot from "./quantite-objet-evenement-2.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
