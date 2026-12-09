// Copie à l'écriture des cartes (#469) : la suite tourne en mode vérification (une écriture oubliée sur une carte
// partagée, ou une lecture périmée, fait échouer le test avec la ligne en cause, au lieu d'être rejouée avec une copie
// complète comme en jeu). MAGIC_PARTAGE=0 : copie complète des cartes à chaque action (comparaison avec l'ancien comportement).
import { cardSharing } from "../src/etat-copie.js";

// Le cœur n'a pas les types de Node : la variable est lue sans eux.
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
if (env.MAGIC_PARTAGE === "0") cardSharing.enabled = false;
else cardSharing.strict = true;
