import type { KeywordBadge, KeywordBadgeId } from "@magic-trims/core";
import { localizer } from "../localization";

/** Dessins propres à l'appli, sur une grille de 16 × 16. */
const DESSINS: Record<KeywordBadgeId, React.ReactNode> = {
  // Aile.
  flying: <path d="M1.5 11C3 5.5 8 2.5 14.5 2.5c-.5 1.8-1.7 2.8-3.2 3.2H13c-.8 1.8-2.3 2.8-4 3h1.5c-1.2 1.8-3.2 2.6-5.3 2.3L3.5 13Z" />,
  // Deux épées croisées.
  "double strike": (
    <>
      <path d="M2 2l3 .5 7 7-2 2-7-7Z M14 2l-3 .5-7 7 2 2 7-7Z" />
      <path d="M2.5 12l1.5-1.5 1.5 1.5L4 13.5Z M10.500 12l1.5-1.500 1.5 1.500-1.5 1.500Z" />
    </>
  ),
  // Une épée dressée.
  "first strike": <path d="M8 1l2 2.500V10h2.500v1.800H9V15H7v-3.200H3.500V10H6V3.500Z" />,
  // Crâne.
  deathtouch: <path fillRule="evenodd" d="M8 1.500c3.600 0 6 2.400 6 5.600 0 1.900-.9 3.200-2.200 4V14H9.800v-1.800h-.9V14H7.100v-1.800h-.9V14H4.200v-2.900C2.900 10.300 2 9 2 7.100 2 3.900 4.400 1.500 8 1.500ZM5.400 6a1.600 1.600 0 100 3.200 1.600 1.600 0 000-3.200Zm5.200 0a1.600 1.600 0 100 3.200 1.600 1.600 0 000-3.200Z" />,
  // Sabot qui frappe le sol.
  trample: <path d="M5 1.500h5l1.800 8.500H3.800Z M3.500 11h9l.5 2.200H3Z M.8 15l1.400-2 .9.700-1 1.6Z M15.2 15l-1.4-2-.9.700 1 1.6Z" />,
  // Cœur.
  lifelink: <path d="M8 14C3.500 10.800 1.500 8.400 1.500 5.700 1.500 3.600 3 2.200 4.800 2.200c1.400 0 2.500.8 3.200 2 .7-1.200 1.800-2 3.200-2 1.800 0 3.300 1.400 3.300 3.500 0 2.700-2 5.100-6.500 8.300Z" />,
  // Trois griffes.
  menace: <path d="M3 1.500c2.500 3 2.800 8 .5 13C4 9.500 3.300 5.500 1.500 3Z M8 1.500c2.500 3 2.800 8 .5 13C9 9.500 8.300 5.500 6.500 3Z M13 1.500c2.500 3 2.800 8 .5 13 .5-5-.2-9-2-11.5Z" />,
  // Arc et flèche.
  reach: (
    <>
      <path d="M3 2c7 0 11 4 11 11h-1.800C12.2 7 9 3.800 3 3.800Z" />
      <path d="M2 14l1-3.500 1 1L10 5.500 8.500 4l5-1.500L12 7.500 10.800 6.500 5 12.3l1 1Z" />
    </>
  ),
  // Œil.
  vigilance: <path fillRule="evenodd" d="M.8 8C2.5 4.800 5 3.200 8 3.200s5.500 1.600 7.200 4.8c-1.7 3.2-4.2 4.800-7.2 4.800S2.500 11.2.8 8ZM8 5a3 3 0 100 6 3 3 0 000-6Zm0 1.700a1.3 1.3 0 110 2.6 1.3 1.3 0 010-2.6Z" />,
  // Diamant.
  indestructible: <path d="M4.500 2h7L15 6l-7 8.500L1 6Z" />,
  // Bouclier.
  hexproof: <path d="M8 1l6 2v4.500c0 3.500-2.300 6-6 7.5-3.700-1.500-6-4-6-7.5V3Z" />,
  // Œil barré.
  shroud: (
    <>
      <path d="M.8 8C2.5 4.800 5 3.200 8 3.200s5.500 1.600 7.200 4.800c-1.700 3.2-4.2 4.800-7.2 4.800S2.500 11.200.8 8Z" opacity="0.55" />
      <path d="M2 12.600L12.600 2 14 3.400 3.400 14Z" />
    </>
  ),
  // Bouclier marqué d'une croix.
  protection: <path fillRule="evenodd" d="M8 1l6 2v4.500c0 3.500-2.3 6-6 7.5-3.700-1.500-6-4-6-7.5V3ZM7 4v2.500H4.500v2H7V12h2V8.500h2.500v-2H9V4Z" />,
  // Éclair.
  haste: <path d="M9.500 1L3 9h4l-1 6 7-8.5H8.800Z" />,
  // Mur de briques.
  defender: <path d="M1.500 2.500h6v3h-6Z M8.500 2.500h6v3h-6Z M1.500 6.5h3v3h-3Z M5.5 6.5h5v3h-5Z M11.500 6.5h3v3h-3Z M1.500 10.5h6v3h-6Z M8.500 10.5h6v3h-6Z" />,
};

const NOMS: Record<KeywordBadgeId, [fr: string, en: string]> = {
  flying: ["Vol", "Flying"],
  "double strike": ["Double initiative", "Double strike"],
  "first strike": ["Initiative", "First strike"],
  deathtouch: ["Contact mortel", "Deathtouch"],
  trample: ["Piétinement", "Trample"],
  lifelink: ["Lien de vie", "Lifelink"],
  menace: ["Menace", "Menace"],
  reach: ["Portée", "Reach"],
  vigilance: ["Vigilance", "Vigilance"],
  indestructible: ["Indestructible", "Indestructible"],
  hexproof: ["Défense talismanique", "Hexproof"],
  shroud: ["Linceul", "Shroud"],
  protection: ["Protection", "Protection"],
  haste: ["Célérité", "Haste"],
  defender: ["Défenseur", "Defender"],
};

const QUALITES_FR: Record<string, string> = {
  white: "le blanc",
  blue: "le bleu",
  black: "le noir",
  red: "le rouge",
  green: "le vert",
  everything: "tout",
  "each color": "chaque couleur",
  "all colors": "toutes les couleurs",
  "each of its colors": "chacune de ses couleurs",
  monocolored: "les objets monocolores",
  multicolored: "les objets multicolores",
  colorless: "les objets incolores",
  creatures: "les créatures",
  artifacts: "les artefacts",
  enchantments: "les enchantements",
  instants: "les éphémères",
  sorceries: "les rituels",
  planeswalkers: "les planeswalkers",
};

/** Nom de la capacité dans la langue des cartes du joueur (français ou, à défaut, anglais). */
function nom(b: KeywordBadge): string {
  const fr = localizer.lang === "fr";
  const base = NOMS[b.id][fr ? 0 : 1];
  if (!b.from) return base;
  // Une qualité sans traduction (un type de créature, « your opponents »…) reste en anglais.
  return `${base} ${fr ? "contre" : "from"} ${b.from.map((q) => (fr ? (QUALITES_FR[q] ?? q) : q)).join(", ")}`;
}

/**
 * Les capacités d'une créature, en petites icônes sous son nom. `places` : combien tiennent sur la vignette ;
 * au-delà, la dernière place dit « +N » et donne les noms au survol.
 */
export function KeywordIcons(props: { keywords: KeywordBadge[]; places: number }) {
  const shown = props.keywords.length > props.places ? props.keywords.slice(0, props.places - 1) : props.keywords;
  const rest = props.keywords.slice(shown.length);
  return (
    <span className="card-keywords">
      {shown.map((b) => (
        <span key={b.id} className="card-keyword" data-testid="mot-cle" data-kind={b.id} title={nom(b)} aria-label={nom(b)} role="img">
          <svg viewBox="0 0 16 16" aria-hidden="true">
            {DESSINS[b.id]}
          </svg>
        </span>
      ))}
      {rest.length > 0 && (
        <span className="card-keyword plus" data-testid="mot-cle-reste" title={rest.map(nom).join(", ")}>
          +{rest.length}
        </span>
      )}
    </span>
  );
}
