// Copie à l'écriture des cartes (#469) : MAGIC_PARTAGE=1 l'active pour toute la suite, en mode strict (une écriture
// oubliée sur une carte partagée fait échouer le test au lieu d'être rejouée avec une copie complète).
import { cardSharing } from "../src/etat-copie.js";

// Le cœur n'a pas les types de Node : la variable est lue sans eux.
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
if (env.MAGIC_PARTAGE === "1") {
  cardSharing.enabled = true;
  cardSharing.strict = true;
}
