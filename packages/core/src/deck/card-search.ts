import { CARD_ROLES, type CardRole } from "./roles.js";

/** Critères de la recherche de cartes de l'éditeur de deck, traduits en requête Scryfall. */
export interface CardSearchFilters {
  /** Nom (en partie) ; ou syntaxe Scryfall si elle est reconnue (« t:elf mv<3 »). */
  text: string;
  /** Mots du texte Oracle (anglais). */
  oracle: string;
  /** Types cochés : la carte a au moins l'un d'eux (« Creature », « Instant »…). */
  types: string[];
  /** Sous-type ou autre mot de la ligne de types (« Elf », « Equipment »). */
  subtype: string;
  /** Couleurs exactes demandées (WUBRG, « C » pour incolore) ; vide : toutes. */
  colors: string[];
  /** Limite d'identité couleur (celle des commandants) ; `null` : aucune limite. */
  identity: string[] | null;
  mvMin: number | null;
  mvMax: number | null;
  rarity: string;
  role: CardRole | "";
  /** Seulement les cartes qui peuvent être commandant. */
  commander: boolean;
}

export const NO_SEARCH: CardSearchFilters = {
  text: "",
  oracle: "",
  types: [],
  subtype: "",
  colors: [],
  identity: null,
  mvMin: null,
  mvMax: null,
  rarity: "",
  role: "",
  commander: false,
};

export const SEARCH_ORDERS = [
  { id: "edhrec", label: "Popularité" },
  { id: "name", label: "Nom" },
  { id: "cmc", label: "Valeur de mana" },
  { id: "released", label: "Plus récentes" },
  { id: "color", label: "Couleur" },
  { id: "rarity", label: "Rareté" },
] as const;
export type SearchOrder = (typeof SEARCH_ORDERS)[number]["id"];

export interface CardSearchRequest {
  query: string;
  order: SearchOrder;
  page: number;
  /** Chercher aussi le nom dans cette langue (code Scryfall). */
  lang?: string;
}

/** Le texte tapé est-il déjà une requête Scryfall (« t:elf », « mv<=2 », « !"Sol Ring" », « -t:land ») ? */
export function isRawQuery(text: string): boolean {
  return /(^|[\s(-])[a-z]+(?::|<=|>=|!=|=|<|>)\S/i.test(text) || /^\s*!/.test(text);
}

const quoted = (value: string) => `"${value.replace(/["\\]/g, "").trim()}"`;
const words = (text: string) => text.replace(/["\\()]/g, " ").split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));

/** Requête Scryfall des critères (cartes légales en Commander) ; sans critère : tout ce que l'identité permet, vide s'il n'y a pas d'identité. */
export function buildCardQuery(f: CardSearchFilters): string {
  const parts: string[] = [];
  const text = f.text.trim();
  if (text) parts.push(...(isRawQuery(text) ? [`(${text})`] : words(text).map((w) => `name:${quoted(w)}`)));
  parts.push(...words(f.oracle).map((w) => `o:${quoted(w)}`));
  if (f.types.length > 0) parts.push(f.types.length === 1 ? `t:${f.types[0]}` : `(${f.types.map((t) => `t:${t}`).join(" or ")})`);
  parts.push(...words(f.subtype).map((w) => `t:${quoted(w)}`));
  if (f.colors.length > 0) {
    const real = f.colors.filter((c) => c !== "C").join("").toLowerCase();
    parts.push(real ? `c=${real}` : "c=c");
  }
  if (f.mvMin !== null) parts.push(`mv>=${f.mvMin}`);
  if (f.mvMax !== null) parts.push(`mv<=${f.mvMax}`);
  if (f.rarity) parts.push(`r:${f.rarity}`);
  const role = CARD_ROLES.find((r) => r.id === f.role);
  if (role) parts.push(role.otag ? `otag:${role.otag}` : "t:land");
  if (f.commander) parts.push("is:commander");
  if (parts.length === 0) {
    if (!f.identity) return "";
    parts.push("-t:basic");
  }
  if (f.identity) parts.push(`id<=${f.identity.join("").toLowerCase() || "c"}`);
  parts.push("legal:commander");
  return parts.join(" ");
}
