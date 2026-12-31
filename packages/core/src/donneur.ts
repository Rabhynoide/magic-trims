/**
 * 201.5a : une capacité donnée entre guillemets qui nomme l'objet qui la donne (« Equipped creature has "{T}, Sacrifice Blazing Torch: Blazing Torch deals
 * 2 damage to any target." ») parle de cet objet-là, pas de la créature qui l'a reçue. Ici, seulement les capacités activées ; une capacité déclenchée qui
 * nomme l'Équipement est lue par `capaciteNommantLEquipement` (`text.ts`).
 *
 * À la lecture, le nom entre guillemets devient la marque « ‹› » ; les couches (`layers.ts`) y écrivent l'objet qui donne (« ‹id|nom› ») : deux
 * exemplaires du même Équipement donnent donc deux capacités distinctes. Un coût payé avec lui est dans `ActivationCost.donneur` ; quand l'effet parle de
 * lui (« Blazing Torch deals … »), il en devient la source à la résolution (`resoudreDepuisLeDonneur`).
 */
import type { ActivatedAbility, ActivationCost } from "./activated.js";
import type { CardInstance, CardInstanceId, GameState } from "./types.js";

const MARQUE = "‹›";
const RE_MARQUE = /‹(?:([^|›]*)\|([^›]*))?›/;
const RE_MARQUES = new RegExp(RE_MARQUE.source, "g");

export const nommeLeDonneur = (texte: string): boolean => RE_MARQUE.test(texte);

/** « Equipped creature has "{T}, Sacrifice Blazing Torch: …" » : le nom de la carte, dans une capacité activée entre guillemets, devient la marque. */
export function marquerLeDonneur(ligne: string, cardName: string): string {
  // Grothama, All-Devouring : « Other creatures have "Whenever this creature attacks, you may have it fight Grothama, All-Devouring." » : la capacité
  // donnée nomme celui qui la donne (201.5a).
  if (cardName && /^Other creatures have "Whenever this creature attacks, you may have it fight /i.test(ligne)) return ligne.split(cardName).join(MARQUE);
  // Shifting Shadow, Animal Friend : une capacité déclenchée donnée qui parle de l'Aura qui la donne, et de la créature (« this creature ») pour le reste.
  if (cardName && /^Enchanted creature has .*"(?:When|Whenever|At) [^"]+"/.test(ligne)) {
    const marquee = ligne.split(`attach ${cardName} to it`).join(`attach ${MARQUE} to it`).split(`other than ${cardName}.`).join(`other than ${MARQUE}.`);
    if (marquee !== ligne) return marquee;
  }
  if (!cardName || !/^(?:Equipped|Enchanted) [a-z]+ .*"/.test(ligne)) return ligne;
  const noms = [cardName, cardName.split(",")[0]!].filter((n) => n.length > 2);
  return ligne.replace(/"([^"]+)"/g, (tout, cite: string) => {
    if (!/^[^:.]+: /.test(cite) || /^(?:When|Whenever|At) /.test(cite)) return tout;
    return `"${noms.reduce((t, n) => t.split(n).join(MARQUE), cite)}"`;
  });
}

/** Le texte tel qu'il se lit : la marque redevient le nom de l'objet qui donne la capacité. */
export const ecrireLeDonneur = (texte: string, cardName?: string): string => texte.replace(RE_MARQUES, (_, __, nom?: string) => nom ?? cardName ?? "~");

/** L'objet qui donne la capacité, inscrit dans son texte au moment où les couches la donnent. */
export const inscrireLeDonneur = (texte: string, id: CardInstanceId, nom: string): string => texte.replace(RE_MARQUES, `‹${id}|${nom}›`);

/**
 * Lit une capacité activée qui nomme l'objet qui la donne : son coût, puis son effet relus avec lui comme « ~ ». `null` si l'effet parle à la fois de lui et de
 * la créature (une seule source possible), ou si un coût payé avec lui n'est pas connu.
 */
export function lireCapaciteDuDonneur(ligne: string, lire: (ligne: string) => ActivatedAbility | null): ActivatedAbility | null {
  const deuxPoints = ligne.indexOf(": ");
  if (deuxPoints < 0) return null;
  const id = RE_MARQUE.exec(ligne)?.[1] ?? "";
  const effet = ligne.slice(deuxPoints + 2);
  const deLui = nommeLeDonneur(effet);
  if (deLui && /~|\b[Tt]his (?:creature|permanent|land)\b/.test(effet)) return null;
  const donneur: NonNullable<ActivationCost["donneur"]> = { id };
  const reste: string[] = [];
  for (const partie of ligne.slice(0, deuxPoints).split(", ")) {
    if (!nommeLeDonneur(partie)) {
      reste.push(partie);
      continue;
    }
    const p = partie.replace(RE_MARQUES, "~");
    const marqueurs = /^Remove all [\w+/-]+ counters from ~$/i.exec(p);
    if (/^Sacrifice ~$/i.test(p)) donneur.sacrifie = true;
    else if (/^Unattach ~$/i.test(p)) donneur.detache = true;
    else if (/^Exile ~$/i.test(p)) donneur.exile = true;
    else if (/^Tap ~$/i.test(p)) donneur.engage = true;
    else if (marqueurs) {
      donneur.marqueurs = "";
      reste.push(p);
    } else return null;
  }
  // « It deals 1 damage … Return Razor Boomerang to its owner's hand » : « it » est l'objet détaché pour le coût.
  const corps = deLui ? effet.replace(RE_MARQUES, "~").replace(/^It (?=deals )/, "~ ") : effet;
  const lue = lire(`${reste.join(", ") || "{0}"}: ${corps}`);
  if (!lue || lue.mana || lue.zone !== "battlefield") return null;
  const cost: ActivationCost = { ...lue.cost, donneur };
  if (donneur.marqueurs !== undefined) {
    if (!cost.removeCounter?.all) return null;
    donneur.marqueurs = cost.removeCounter.kind;
    delete cost.removeCounter;
  }
  return { ...lue, text: ecrireLeDonneur(ligne), texteDonne: ligne, costText: ecrireLeDonneur(ligne.slice(0, deuxPoints)), cost, ...(deLui ? { effetDuDonneur: true as const } : {}) };
}

/** L'objet qui donne la capacité, s'il est encore là. */
export function donneurDe(g: GameState, cost: ActivationCost): CardInstance | undefined {
  const c = cost.donneur && g.cards[cost.donneur.id];
  return c?.zone === "battlefield" ? c : undefined;
}

/** À la résolution, une fois les cibles vérifiées (la créature est la source de la capacité, 113.7) : ce que fait l'effet vient de l'objet nommé. */
export function resoudreDepuisLeDonneur(card: CardInstance): void {
  const ability = card.ability!;
  const d = ability.donneur;
  if (!d) return;
  ability.sourceId = d.id;
  ability.sourceMoves = d.moves;
  ability.sourceName = d.nom;
  card.cardId = d.dataId;
  card.faceIndex = d.faceIndex;
  delete ability.donneur;
}
