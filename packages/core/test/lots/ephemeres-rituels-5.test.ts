// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « ephemeres-rituels-5 » (cartes et lectures dans ephemeres-rituels-5.json).
import lot from "./ephemeres-rituels-5.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
