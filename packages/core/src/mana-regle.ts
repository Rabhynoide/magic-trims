/**
 * Mana à usage restreint (106.6) : « Spend this mana only … », « This mana can't be spent to cast … ».
 *
 * Une seule brique pour toutes les façons d'ajouter du mana (`{T}` ordinaire, capacité activée ou déclenchée, sort) :
 * `lireRegleMana` lit la phrase, `regleTient` dit si le mana peut payer ce coût, `RegleMana.texte` est le libellé montré au joueur.
 */

/** Ce qu'on paie, vu par la règle : un sort, une capacité, ou autre chose (déverrouiller une porte, entretien cumulatif). */
export interface CoutPaye {
  typeLine: string;
  oracleText: string;
  ability?: boolean;
  commander?: boolean;
  /** Valeur de mana du sort (Ashling, Rimebound : « only to cast spells with mana value 4 or greater »). */
  manaValue?: number;
  /** Draugr Necromancer : mana de source neige dépensé comme s'il était de n'importe quelle couleur. */
  snowAnyColor?: boolean;
  /** Couleurs du sort. */
  colors?: readonly string[];
  /** Zone d'où le sort est lancé. */
  depuis?: string;
  /** Kicker payé (Throne of Makindi). */
  kicke?: boolean;
  /** Le coût de mana imprimé du sort contient {X}. */
  xImprime?: boolean;
  /** Action spéciale : déverrouiller une porte de Salle (Smoky Lounge). */
  porte?: boolean;
  /** Action spéciale : présager une carte (702.143a). */
  presager?: boolean;
  /** Texte de la capacité activée (« Spend only black mana on X »). */
  texteCapacite?: string;
  /** Manascape Refractor : tout mana (`true`) paie cette capacité comme s'il était de toute couleur ; Grell Philosopher : seulement le mana de cette couleur. */
  libre?: true | string;
  /** Couleur choisie par la source de la capacité (« Spend only mana of the chosen color to activate this ability »). */
  couleurChoisie?: string;
}

/** Une sorte de sort que le mana peut payer ; toutes les conditions présentes doivent tenir. */
export interface SortPayable {
  /** Au moins un de ces mots de la ligne de types (type, supertype ou sous-type). */
  mots?: string[];
  /** Vizier, Immortus : « noncreature spells ». */
  sauf?: string;
  minMv?: number;
  /** « with {X} in their mana costs » (vrai) ou « without {X} in its mana cost » (faux). */
  x?: boolean;
  couleurs?: "une" | "plusieurs" | "uneOuPlus";
  /** Throne of Eldraine : « monocolored spells of that color ». */
  couleur?: string;
  depuis?: string;
  pasDepuis?: string;
  commandant?: true;
  kicke?: true;
  /** Niko Defies Destiny : « spells that have foretell ». */
  presage?: true;
}

export interface RegleMana {
  /** Les sortes de sorts permises (l'une d'elles suffit) ; absent : aucun sort. */
  sorts?: SortPayable[];
  /** Capacités permises : toutes, ou celles d'une source d'un de ces types ; absent : aucune. */
  capacites?: true | string[];
  portes?: true;
  /** « only to foretell cards » : l'action spéciale de présager (702.143a). */
  presager?: true;
  /** Libellé français : « réservé : … ». */
  texte: string;
}

const TYPES_FR: Record<string, string> = { Artifact: "d'artefact", Creature: "de créature", Enchantment: "d'enchantement", Land: "de terrain", Planeswalker: "de planeswalker", Instant: "d'éphémère", Sorcery: "de rituel", Legendary: "légendaires", Battle: "de bataille" };
const COULEURS_FR: Record<string, string> = { W: "blancs", U: "bleus", B: "noirs", R: "rouges", G: "verts" };
const mot = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const singulier = (s: string) => (s === "Elves" ? "Elf" : s === "Sorceries" ? "Sorcery" : s.replace(/s$/, ""));

/** « Vampire, Cleric, and/or Demon », « instant and sorcery », « a Dragon » : la liste de mots, ou `null` si autre chose s'y trouve. */
function motsDe(texte: string): string[] | null {
  const mots = texte.trim().replace(/^(?:an? |the )/i, "").split(/,? and\/or |,? and |,? or |, /).map((w) => w.trim().replace(/^an? /i, "")).filter(Boolean);
  if (mots.length === 0) return null;
  const connus = /^(?:artifact|creature|enchantment|instant|sorcery|sorceries|planeswalker|battle|land|legendary)s?$/i;
  // Un sous-type porte une majuscule (Dragon, Room, Phyrexian) ; un mot en minuscules inconnu (« historic », « multicolored »…) n'est pas lu ici.
  if (!mots.every((w) => connus.test(w) || /^[A-Z][a-z'-]+$/.test(w))) return null;
  return mots.map((w) => mot(connus.test(w) ? singulier(mot(w)) : w));
}

const motsFr = (mots: string[]) => mots.map((w) => TYPES_FR[w] ?? `de type ${w}`).join(" ou ");

/** « creature spells with mana value 4 or greater », « a spell from your graveyard », « your commander »… */
function lireSort(texte: string): { sort: SortPayable; fr: string } | null {
  const t = texte.trim();
  let m: RegExpExecArray | null;
  if (/^spells?$|^a spell$/i.test(t)) return { sort: {}, fr: "sorts" };
  if (/^(?:your commander|a commander)$/i.test(t)) return { sort: { commandant: true }, fr: "ton commandant" };
  if (/^(?:a )?kicked spells?$/i.test(t)) return { sort: { kicke: true }, fr: "sorts kickés" };
  if (/^(?:a )?multicolored spells?$/i.test(t)) return { sort: { couleurs: "plusieurs" }, fr: "sorts multicolores" };
  if (/^(?:a )?monocolored spells?$/i.test(t)) return { sort: { couleurs: "une" }, fr: "sorts monocolores" };
  // Throne of Eldraine : la couleur choisie par la source est connue à l'activation (`spell-exec/mana.ts`).
  if (/^(?:a )?monocolored spells? of that color$/i.test(t)) return { sort: { couleurs: "une", couleur: "chosen" }, fr: "sorts monocolores de la couleur choisie" };
  if ((m = /^(?:a )?monocolored spells? of the color ([WUBRG])$/i.exec(t))) return { sort: { couleurs: "une", couleur: m[1]!.toUpperCase() }, fr: `sorts monocolores ${COULEURS_FR[m[1]!.toUpperCase()]!}` };
  if (/^a spell that's one or more colors without \{X\} in its mana cost$/i.test(t)) return { sort: { couleurs: "uneOuPlus", x: false }, fr: "sorts colorés sans {X}" };
  if ((m = /^(.*?spells?) from your (graveyard|hand)$/i.exec(t))) {
    const s = lireSort(m[1]!);
    return s && { sort: { ...s.sort, depuis: m[2]!.toLowerCase() }, fr: `${s.fr} depuis ${m[2]!.toLowerCase() === "hand" ? "ta main" : "ton cimetière"}` };
  }
  if ((m = /^(.*?spells?) with mana value (\d+) or greater$/i.exec(t))) {
    const s = lireSort(m[1]!);
    return s && { sort: { ...s.sort, minMv: Number(m[2]) }, fr: `${s.fr} de valeur de mana ${m[2]} ou plus` };
  }
  if ((m = /^(.*?spells?) with \{X\} in (?:their|its) mana costs?$/i.exec(t))) {
    const s = lireSort(m[1]!);
    return s && { sort: { ...s.sort, x: true }, fr: `${s.fr} avec {X}` };
  }
  if ((m = /^(?:a )?non(artifact|creature|enchantment|instant|sorcery|planeswalker) spells?$/i.exec(t))) return { sort: { sauf: mot(m[1]!.toLowerCase()) }, fr: `sorts autres que ${TYPES_FR[mot(m[1]!.toLowerCase())]!}` };
  if ((m = /^(.+?) spells?$/i.exec(t))) {
    const mots = motsDe(m[1]!);
    return mots && { sort: { mots }, fr: `sorts ${motsFr(mots)}` };
  }
  return null;
}

/** « abilities », « an ability of an artifact source », « abilities of Dragons », « abilities of land sources ». */
function lireCapacites(texte: string): { capacites: true | string[]; fr: string } | null {
  if (/^(?:abilities|an ability)$/i.test(texte)) return { capacites: true, fr: "capacités" };
  const m = /^(?:abilities|an ability) of (?:an? )?(.+?)(?: sources?)?$/i.exec(texte);
  const mots = m && motsDe(m[1]!.replace(/\b(Elves|[A-Z][a-z]+s|artifacts|creatures|lands|enchantments|planeswalkers)\b/g, (w) => singulier(w)));
  return mots && { capacites: mots, fr: `capacités de sources ${motsFr(mots)}` };
}

/** La phrase de restriction d'un mana ajouté, ou `null` si elle n'est pas lue en entier. */
export function lireRegleMana(phrase: string): RegleMana | null {
  const p = phrase.trim().replace(/\.$/, "");
  if (/^this mana can't be spent to cast spells$/i.test(p)) return { capacites: true, portes: true, texte: "tout sauf des sorts" };
  if (/^this mana can't be spent to cast spells from your hand$/i.test(p)) return { sorts: [{ pasDepuis: "hand" }], capacites: true, portes: true, texte: "tout sauf des sorts lancés de ta main" };
  const m = /^spend (?:this|that) mana only to (.+)$/i.exec(p);
  if (!m) return null;
  if (/^foretell cards or cast spells that have foretell$/i.test(m[1]!)) return { sorts: [{ presage: true }], presager: true, texte: "présager ou lancer des sorts avec présage" };
  const regle: RegleMana = { texte: "" };
  const textes: string[] = [];
  for (const morceau of m[1]!.split(/,? (?:or|and|and\/or) (?=(?:to )?(?:activate|unlock|cast) )/i)) {
    const c = /^(?:to )?(cast|activate|unlock) (.+)$/i.exec(morceau.trim());
    if (!c) return null;
    if (/^unlock$/i.test(c[1]!)) {
      if (!/^doors?$/i.test(c[2]!)) return null;
      regle.portes = true;
      textes.push("déverrouiller des portes");
    } else if (/^activate$/i.test(c[1]!)) {
      const cap = lireCapacites(c[2]!);
      if (!cap) return null;
      regle.capacites = cap.capacites;
      textes.push(cap.fr);
    } else {
      // « creature spells with mana value 4 or greater or creature spells with {X} in their mana costs » : deux sortes de sorts.
      for (const s of c[2]!.split(/ or (?=(?:an? )?\w+ spells? with )/i)) {
        const sort = lireSort(s);
        if (!sort) return null;
        (regle.sorts ??= []).push(sort.sort);
        textes.push(sort.fr);
      }
    }
  }
  regle.texte = textes.join(" ou ");
  return regle;
}

const aUnMot = (typeLine: string, oracleText: string, mots: string[]) =>
  mots.some((w) => new RegExp(`(?:^|[\\s—])${w}(?![\\w'-])`).test(typeLine) || (!TYPES_FR[w] && /\b(?:Creature|Kindred|Tribal)\b/.test(typeLine) && /^Changeling\b/m.test(oracleText)));

/** Ce mana peut-il payer ce coût ? */
export function regleTient(r: RegleMana, paye: CoutPaye | undefined): boolean {
  if (!paye) return false;
  if (paye.porte) return !!r.portes;
  if (paye.presager) return !!r.presager;
  if (paye.ability) return r.capacites === true || (!!r.capacites && aUnMot(paye.typeLine, paye.oracleText, r.capacites));
  return (r.sorts ?? []).some((s) => {
    if (s.mots && !aUnMot(paye.typeLine, paye.oracleText, s.mots)) return false;
    if (s.sauf && aUnMot(paye.typeLine, "", [s.sauf])) return false;
    if (s.minMv !== undefined && (paye.manaValue ?? 0) < s.minMv) return false;
    if (s.x !== undefined && !!paye.xImprime !== s.x) return false;
    const n = paye.colors?.length ?? 0;
    if (s.couleurs && !(s.couleurs === "une" ? n === 1 : s.couleurs === "plusieurs" ? n > 1 : n > 0)) return false;
    if (s.couleur && !paye.colors?.includes(s.couleur)) return false;
    if (s.depuis && paye.depuis !== s.depuis) return false;
    if (s.pasDepuis && paye.depuis === s.pasDepuis) return false;
    if (s.commandant && !paye.commander) return false;
    if (s.presage && !/^Foretell\b/m.test(paye.oracleText)) return false;
    return !s.kicke || !!paye.kicke;
  });
}
