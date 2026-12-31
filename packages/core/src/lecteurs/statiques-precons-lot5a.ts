/** Préconstruits, partie 5a : statiques que rien d'autre ne lit (appelé par `lireStatiquesEnDernier`, après `statiques-precons-lot3.ts`). */
import type { StaticAbility } from "../statics-types.js";

type Lire = (ligne: string) => StaticAbility | null;

export function lireStatiquePreconsLot5a(ligne: string, lire: Lire): StaticAbility[] | null {
  const l = ligne.trim().replace(/\.$/, "");
  let m: RegExpExecArray | null;
  // Skyway Robber (702.138d) : « escapes with "[capacité]" » : le permanent a cette capacité s'il s'est échappé.
  if ((m = /^~ escapes with (".+")$/i.exec(l))) {
    const st = lire(`As long as there are seven or more cards in your graveyard, ~ has ${m[1]!}`);
    return st?.kind === "conditionalSelf" && st.grantText ? [{ ...st, condition: { kind: "etatSource", etat: "echappee" } }] : null;
  }
  // Skullbriar.
  if (/^counters remain on ~ as (?:it|he|she) moves to any zone other than a player's hand or library$/i.test(l)) return [{ kind: "gardeSesMarqueurs" }];
  // Fisher's Talent (614.1a, 616.1f : le Requin devient ensuite une Pieuvre).
  if ((m = /^if you would create an? ([A-Z][a-z]+) token, create (an? \d+\/\d+ .+ creature token) instead$/.exec(l.charAt(0).toLowerCase() + l.slice(1)))) {
    const st = lire(`If one or more tokens would be created under your control, that many ${m[2]!.replace(/^an? /i, "").replace(/ token$/, " tokens")} are created instead`);
    return st?.kind === "tokenReplace" ? [{ ...st, of: "sousType", sousType: m[1]! }] : null;
  }
  return null;
}
