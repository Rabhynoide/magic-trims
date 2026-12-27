// Généré par scripts/outils/tests-lot/generer.mts : tests du lot « prises-de-controle-1 » (cartes et lectures dans prises-de-controle-1.json).
import lot from "./prises-de-controle-1.json" with { type: "json" };
import { testerLot, type FichierLot } from "./lot.js";

testerLot(lot as unknown as FichierLot);
