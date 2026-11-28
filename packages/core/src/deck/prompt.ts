import { cardSupport, type SupportCardData } from "../effects.js";
import { cardsSupport, deckSupportPercent } from "./support.js";

/**
 * « Prompt moteur » : texte à coller à Claude pour lui dire quoi faire sur un
 * deck, sans qu'il relise toutes les cartes. Il ne contient que les cartes que
 * le moteur ne gère pas entièrement, avec leur texte Oracle et les phrases qui
 * manquent, regroupées par famille d'effet (avec l'issue GitHub `effet`).
 */

/** Famille d'effet manquant, et issue GitHub `effet:<slug>` quand elle existe. */
interface Family {
  slug: string;
  label: string;
  issue?: number;
}

const OTHER: Family = { slug: "autre", label: "Autre (non classé)" };

const F = (slug: string, issue: number | undefined, label: string): Family => (issue ? { slug, label, issue } : { slug, label });

/** Règles de classement, dans l'ordre (la première qui correspond gagne). Même logique que l'inventaire des préconstruits. */
const RULES: [Family, RegExp][] = [
  [F("partenaire", 81, "Partenaire / Historique"), /can be your commander|^choose a background|^partner\b|^friends forever|^doctor's companion/],
  [F("modes-avances", 84, "Modes avancés (« choisissez… », même mode plusieurs fois)"), /^choose (one|two|three|four|five|any number|one or both|one or more|up to)|same mode more than once|choose both instead/],
  [F("terrain-engage-conditionnel", 88, "Terrain engagé sauf si…"), /enters tapped unless|enters tapped if|this land enters tapped|^as this land enters, you may/],
  [F("terrain-karoo", 99, "Terrain « karoo »"), /return a land you control to its owner's hand/],
  [F("choix-en-arrivant", 86, "Choisir une couleur / un type / un nom en arrivant"), /as (this|~|it) \w* ?enters, choose|choose a (color|creature type|card name|basic land type)|of the chosen (color|type)|the chosen (color|creature type|name)/],
  [F("arrive-avec-marqueurs", 74, "Arrive avec des marqueurs"), /enters with .*counters?/],
  [F("copier-sort", 85, "Copier un sort ou une capacité"), /copy (target|that|it|this|the|each|those)\b[^.]*spell|copies? of (that|this|target|each)\b[^.]*spell|new targets for the cop|copy that ability|copy target (activated|triggered)|copy it\b/],
  [F("copies", 66, "Jetons copies / devenir une copie"), /copy of|copies of|becomes? a copy/],
  [F("modif-cout", 53, "Réduction / augmentation de coût"), /costs? (\{[^}]+\}|\w+) (less|more)|^(?!.*exiled this way).*without paying (its|their) mana cost/],
  [F("enqueter", 90, "Action : enquêter"), /\binvestigates?\b/],
  [F("surveillance", 93, "Action : surveiller"), /\bsurveil\b/],
  [F("actions-motscles", undefined, "Actions de mot-clé (amass, connive, explore, monstrosity, goad, tenter par l'Anneau…)"), /\b(populate|amass|support \d|connives?|monstrosity|adapt \d|bolster|manifest|explores?|fateseal|learn|discovers?|incubate|forage|endure|collect evidence|suspect|cloak|time travel|goad|level up|roll a d|flip a coin|vote|tempts? you|the ring|clash|planeswalk|villainous choice|seek|conjure|exert|transform)\b/],
  [F("animer-caracteristiques", 69, "Animer / changer les caractéristiques"), /becomes? (a|an|artifact|\d+\/\d+|\w+ \d)|become (artifact|\d|a)|loses? all abilities|switch .*power|base power and toughness|in addition to its other (types|colors)/],
  [F("timing-flash", 71, "Timing d'éphémère (« comme s'il avait le flash »)"), /as though (it|they) had flash|any time you could cast an instant|only (during|any time)|activate only|cast spells only/],
  [F("incontrecarrable", undefined, "Ne peut pas être contrecarré"), /can't be countered/],
  [F("cout-supplementaire", undefined, "Coût supplémentaire"), /^as an additional cost/],
  [F("jouer-depuis-exil", 61, "Jouer des cartes exilées / depuis une autre zone"), /you may (play|cast) (those|that|it|them|the exiled|cards exiled|spells? from|lands? from|the top|a card|one of)|may (play|cast) .* (this turn|until)|cast .* from (exile|your graveyard|the top|among)|play lands from/],
  [F("dessus-bibliotheque", 51, "Regarder / révéler le dessus de la bibliothèque"), /look at the top|reveal the top|reveal cards from the top|until you reveal|exile the top|\bmill\b|put the rest on the bottom/],
  [F("monarque-initiative", 94, "Monarque / initiative / donjon"), /monarch|initiative|dungeon|venture/],
  [F("proliferation-poison", 72, "Prolifération / poison / marqueurs de joueur"), /proliferate|poison counter|energy|experience counter|\{e\}|rad counter/],
  [F("marqueurs-speciaux", 62, "Marqueurs spéciaux (temps, charge, bouclier…)"), /\b(?!(?:a|an|the|one|two|three|four|five|x|those|that|its|of|more|additional|each|with|no|any|their|these|all|many|target|spell|ability|and|or|kind)\b)[a-z]+ counters?\b/],
  [F("tours-supplementaires", 97, "Terrain / combat / tour en plus"), /additional land|additional combat|extra turn|additional turn/],
  [F("restrictions-combat", 63, "Restrictions d'attaque / blocage / évasion"), /can't be blocked|can't block|attacks each (combat|turn) if able|must be blocked|blocks each combat|can block an additional|can't attack|each combat if able/],
  [F("remplacement-prevention", 65, "Effets de remplacement / prévention / « au lieu de »"), /\binstead\b|\bwould\b|prevent|damage can't be prevented/],
  [F("mana-speciale", 68, "Capacités de mana spéciales"), /\badd\b .*(mana|\{)|^\{t\}: add/],
  [F("defausse-main", 57, "Défausse / main / cycle"), /discard|cycle|hand size|from your hand onto|reveal (your|their|a card from)/],
  [F("quantite-egal-a", 54, "Quantités « égal à »"), /equal to/],
  [F("quantite-pour-chaque", 50, "Quantités « pour chaque » / « le nombre de »"), /for each|number of/],
  [F("quantite-x", 64, "Quantités X"), /\bx\b/],
  [F("jetons-variantes", 58, "Jetons (variantes)"), /\btoken/],
  [F("retour-cimetiere", 52, "Retour depuis le cimetière"), /graveyard/],
  [F("tuteur", 87, "Recherche dans la bibliothèque (tuteur)"), /search/],
  [F("exil", 67, "Exil (ciblé, temporaire, clignotement)"), /exile/],
  [F("prendre-controle", 95, "Prendre le contrôle / échanger"), /gain control|exchange control|control of/],
  [F("sacrifice-impose", 70, "Sacrifice imposé"), /sacrific/],
  [F("blessures", 76, "Blessures"), /damage/],
  [F("bonus-temporaires", 56, "Bonus temporaires (jusqu'à la fin du tour)"), /until end of turn|this turn/],
  [F("seigneurs-statiques", 55, "Seigneurs / bonus statiques filtrés"), /(you control|equipped creature|enchanted creature|other \w+).*(gets? [+-]|have |has )|(get|gets) [+-]\d+\/[+-]\d+ (for each|as long)/],
  [F("capacites-conferees", 60, "Bonus / capacités conférées"), /gets? [+-]|gains? |have |has |\+\d\/\+\d|-\d\/-\d/],
  [F("marqueurs-plus1", undefined, "Marqueurs +1/+1 (posés, déplacés, doublés)"), /\+1\/\+1 counter|counter on/],
  [F("pioche-pv-variantes", 78, "Pioche / PV (variantes)"), /draw|life/],
  [F("engager-degager", 79, "Engager / dégager"), /\btap|untap/],
  [F("renvoyer-main-bibliotheque", 91, "Renvoyer en main / dessus de bibliothèque"), /return .* (hand|top of)|owner's hand|on top of/],
  [F("detruire-variantes", 82, "Détruire (variantes)"), /destroy/],
  [F("contrecarrer", undefined, "Contrecarrer"), /counter target/],
];

/** Déclencheurs non reconnus, d'après la condition (avant la virgule). */
const TRIGGERS: [Family, RegExp][] = [
  [F("declencheur-attaque", 59, "Déclencheur : attaque"), /attacks?|attacking/],
  [F("declencheur-meurt", 73, "Déclencheur : meurt / quitte le champ de bataille"), /dies|put into a graveyard|leaves the battlefield|is put into/],
  [F("declencheur-blessures", 83, "Déclencheur : blessures infligées"), /deals (combat )?damage|is dealt damage/],
  [F("declencheur-lancer-sort", 80, "Déclencheur : lancer un sort"), /cast|copy/],
  [F("declencheur-arrivee-autre", 77, "Déclencheur : arrivée (autre créature / jeton)"), /enters/],
  [F("declencheur-pioche", 89, "Déclencheur : pioche"), /draw/],
  [F("declencheur-etape", undefined, "Déclencheur : début d'étape"), /^at the beginning|^at end of/],
  [F("declencheur-autre", 75, "Déclencheur : autre condition"), /./],
];

/** Mots-clés à une ligne qui ont leur issue. */
const KEYWORDS: [RegExp, Family][] = [
  [/^crew\b/, F("equipage", 92, "Mot-clé : Équipage (Crew)")],
  [/^flashback\b/, F("flashback", 96, "Mot-clé : Flashback")],
  [/cycling\b/, F("cyclage", 98, "Mot-clé : Cyclage (et variantes)")],
  [/^overload\b/, F("surcharge", 103, "Mot-clé : Surcharge")],
  [/^channel\b/, F("canalisation", 105, "Mot-clé : Canalisation")],
  [/^ward\b/, F("ward", 106, "Mot-clé : Ward")],
  [/^equip\b/, F("equiper-variantes", 104, "Équipement (variantes)")],
];

/** Famille d'une phrase d'Oracle que le moteur ne gère pas. */
export function classifyGap(line: string): Family {
  const t = line.replace(/^\s*•\s*/, "").replace(/^[A-Z][\w'’ ,-]{0,30} — (?=[A-Z{])/, "");
  const low = t.toLowerCase();
  if (!/[.:"]/.test(t) && t.length < 60 && !/^(when|whenever|at |if )/.test(low)) {
    for (const [re, fam] of KEYWORDS) if (re.test(low)) return fam;
    return F(`mot-cle-${low.replace(/\s.*$/, "")}`, undefined, `Mot-clé : ${t.replace(/\s*\{.*$/, "").replace(/\s+\d+$/, "")}`);
  }
  for (const [fam, re] of RULES.slice(0, 13)) if (re.test(low)) return fam;
  const trig = /^(when|whenever|at )([^,]*),(.*)$/.exec(low);
  const body = trig ? trig[3]!.trim() : low;
  const text = trig ? body : low;
  for (const [fam, re] of RULES.slice(13)) if (re.test(text)) return fam;
  if (trig && !low.startsWith("{")) {
    for (const [fam, re] of TRIGGERS) if (re.test(trig[0]!)) return fam;
  }
  if (/^(as long as|during|if )/.test(low)) return F("conditions-statiques", undefined, "Conditions statiques (« tant que », « si »)");
  return OTHER;
}

export interface GapCard {
  name: string;
  quantity: number;
  level: "partial" | "manual";
  typeLine: string;
  oracleText: string;
  /** Phrases que le moteur n'applique pas. */
  unknown: string[];
}

export interface GapFamily {
  family: Family;
  /** Cartes concernées par cette famille, avec leurs phrases manquantes. */
  cards: { card: GapCard; lines: string[] }[];
}

/** Cartes non entièrement gérées d'une liste, regroupées par famille d'effet (les plus fréquentes d'abord). */
export function engineGaps(
  entries: { card: SupportCardData; quantity: number }[],
): { total: number; full: number; gaps: GapCard[]; families: GapFamily[] } {
  const support = cardsSupport(entries);
  const gaps: GapCard[] = [];
  const seen = new Set<string>();
  for (const { card, quantity } of entries) {
    if (seen.has(card.name)) continue;
    seen.add(card.name);
    const s = cardSupport(card);
    if (s.level === "full") continue;
    const faces = card.faces && card.faces.length > 0 ? card.faces : [card];
    gaps.push({
      name: card.name,
      quantity: entries.filter((e) => e.card.name === card.name).reduce((n, e) => n + e.quantity, 0) || quantity,
      level: s.level,
      typeLine: faces.map((f) => f.typeLine ?? card.typeLine).join(" // "),
      oracleText: faces.map((f) => f.oracleText ?? "").join("\n//\n"),
      unknown: s.unknown,
    });
  }
  const byFamily = new Map<string, GapFamily>();
  for (const card of gaps) {
    const lines = new Map<string, string[]>();
    for (const u of card.unknown.length > 0 ? card.unknown : [card.oracleText]) {
      const fam = classifyGap(u);
      lines.set(fam.slug, [...(lines.get(fam.slug) ?? []), u]);
      if (!byFamily.has(fam.slug)) byFamily.set(fam.slug, { family: fam, cards: [] });
    }
    for (const [slug, ls] of lines) byFamily.get(slug)!.cards.push({ card, lines: ls });
  }
  const families = [...byFamily.values()].sort((a, b) => b.cards.length - a.cards.length || a.family.label.localeCompare(b.family.label));
  return { total: support.total, full: support.full, gaps, families };
}

export interface EnginePromptInput {
  name: string;
  commanders: string;
  entries: { card: SupportCardData; quantity: number }[];
}

/** Texte du « Prompt moteur » d'un deck (voir plus haut). */
export function enginePrompt(input: EnginePromptInput): string {
  const { total, full, gaps, families } = engineGaps(input.entries);
  const percent = deckSupportPercent({ total, full, partial: 0, manual: 0, partialNames: [], manualNames: [] });
  const out: string[] = [];
  out.push(`# Prompt moteur : ${input.name}`);
  out.push(``);
  out.push(`Consigne : fais gérer par le moteur les effets ci-dessous, pour que ce deck soit entièrement automatique. Lis le texte Oracle par motifs (aucune carte codée à la main), commence par les familles qui touchent le plus de cartes, ajoute des tests. Les cartes ci-dessous sont déjà analysées : ne relis pas tout le deck. Pour une issue \`effet\` : « Refs #N » si la PR est partielle, « Closes #N » seulement quand plus aucune carte des préconstruits n'est concernée.`);
  out.push(``);
  out.push(`Deck : ${input.name}${input.commanders ? ` (commandant : ${input.commanders})` : ""}`);
  out.push(`Gérées automatiquement : ${full} cartes sur ${total}${percent === null ? "" : ` (${percent} %)`}. Non entièrement gérées : ${gaps.length} cartes uniques.`);
  if (gaps.length === 0) {
    out.push(``);
    out.push(`Tout est géré, rien à faire.`);
    return out.join("\n") + "\n";
  }
  out.push(``);
  out.push(`## Effets manquants, par famille`);
  const placed = new Set<string>();
  for (const { family, cards } of families) {
    out.push(``);
    out.push(`### ${family.label}${family.issue ? ` (issue #${family.issue}, effet:${family.slug})` : family.slug === "autre" ? "" : " (pas d'issue)"} : ${cards.length} carte${cards.length > 1 ? "s" : ""}`);
    for (const { card, lines } of cards) {
      out.push(`- ${card.name}${card.level === "manual" ? " [rien de géré]" : ""} — manque : ${lines.map((l) => `« ${l.replace(/\s*\n\s*/g, " ")} »`).join(" ; ")}`);
      placed.add(card.name);
    }
  }
  out.push(``);
  out.push(`## Texte Oracle des cartes concernées`);
  for (const c of gaps) {
    out.push(``);
    out.push(`${c.name}${c.quantity > 1 ? ` (×${c.quantity})` : ""} — ${c.typeLine}`);
    out.push(c.oracleText);
  }
  return out.join("\n") + "\n";
}
