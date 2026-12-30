// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « ephemeres-rituels-4 » (cartes et lectures dans ephemeres-rituels-4.json).
import lot from "./ephemeres-rituels-4.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
