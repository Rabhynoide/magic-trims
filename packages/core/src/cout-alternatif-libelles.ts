// Libellés et nombre de cartes à désigner pour les parties d'un coût alternatif composé (`alternativeParts`) : partagés par le moteur et l'interface.
import { permanentLabel } from "./effects-filters.js";
import { type AltPart } from "./effects-types-sorts.js";

const COULEUR_FR: Record<string, string> = { W: "blanche", U: "bleue", B: "noire", R: "rouge", G: "verte" };

function nombre(n: number): string {
  return n === 1 ? "une" : String(n);
}

/** Libellé court d'une partie, pour les erreurs, le menu et le journal. */
export function libelleAltPart(part: AltPart): string {
  switch (part.kind) {
    case "exileHand":
      return `exiler ${nombre(part.count)} carte${part.count > 1 ? "s" : ""}${part.color ? ` ${COULEUR_FR[part.color] ?? part.color}${part.count > 1 ? "s" : ""}` : ""} de ta main`;
    case "discard":
      return `défausser ${nombre(part.count)} carte${part.count > 1 ? "s" : ""}${part.subtype ? ` de type ${part.subtype}` : ""}`;
    case "sacrifice":
      return `sacrifier ${part.count} × ${permanentLabel({ ...part.filter, controller: undefined })}`;
    case "bounce":
      return `renvoyer ${part.count} × ${permanentLabel({ ...part.filter, controller: undefined })} dans ta main`;
    case "exileGraveyard":
      return part.top ? `exiler les ${part.count} cartes${part.color ? ` ${COULEUR_FR[part.color] ?? part.color}s` : ""} du dessus de ton cimetière` : `exiler ${nombre(part.count)} carte${part.count > 1 ? "s" : ""}${part.type ? ` (${part.type})` : ""} de ton cimetière`;
    case "revealHand":
      return "révéler ta main";
    case "life":
      return `payer ${part.amount} PV`;
  }
}

/** Nombre de cartes que le joueur doit désigner pour une partie (`altPay`) : le dessus du cimetière et la révélation se font d'office. */
export function altPartChoix(part: AltPart): number {
  return part.kind === "revealHand" || part.kind === "life" || (part.kind === "exileGraveyard" && part.top) ? 0 : part.count;
}

