import { cardSupport, type SupportCardData } from "../effects.js";
import { COMMANDER_INVENTORY, COMMANDER_INVENTORY_DATE } from "./inventory.js";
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

/** Familles dont la lecture touche aux règles délicates (remplacements, prévention, copies, cibles, couches, contrôle) : modèle Opus conseillé. */
const DELICATE_SLUGS = new Set(["remplacement-prevention", "copier-sort", "copies", "animer-caracteristiques", "prendre-controle", "modes-avances"]);
/** Phrases délicates quelle que soit leur famille : remplacement, prévention, changement de cibles, déclenchement multiplié, couches. */
const DELICATE_LINE =
  /\binstead\b|\bwould\b|prevent|redirect|new targets?|change the target|choose new targets|twice|additional time|triggers? (an )?additional|loses? all abilities|in addition to its other (types|colors)|base power and toughness|becomes? a copy|copy (target|that|it)\b[^.]*(spell|ability)|gain control|exchange control|as though/;

/** Une phrase manquante demande-t-elle un modèle plus fort (Opus) ? Sinon Sonnet suffit (famille simple et répétitive). */
export function isDelicateGap(line: string): boolean {
  return DELICATE_SLUGS.has(classifyGap(line).slug) || DELICATE_LINE.test(line.toLowerCase());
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

interface GapFamily {
  family: Family;
  /** Cartes concernées par cette famille, avec leurs phrases manquantes. */
  cards: { card: GapCard; lines: string[] }[];
}

/** Cartes non entièrement gérées d'une liste, regroupées par famille d'effet (les plus fréquentes d'abord). */
function engineGaps(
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

/** Motif normalisé d'une phrase non lue (même forme que `COMMANDER_INVENTORY`) : nom de carte, coûts et nombres remplacés. */
export function normalizeGap(line: string, cardName: string): string {
  return line
    .toLowerCase()
    .split(cardName.toLowerCase())
    .join("~")
    .replace(/\{[^}]*\}/g, "{m}")
    .replace(/\b(\d+|x|one|two|three|four|five|six|seven)\b/g, "N")
    .replace(/\s+/g, " ")
    .trim();
}

/** Notions qui reviennent dans plusieurs phrases (souvent de familles différentes) : une brique commune à écrire une fois. */
const NOTIONS: { label: string; hint: string; re: RegExp }[] = [
  { label: "créature « modified »", hint: "créature équipée, enchantée par votre aura ou portant un marqueur : un prédicat de filtre à ajouter", re: /\bmodified\b/ },
  { label: "type / couleur « choisi »", hint: "le choix fait à l'arrivée doit être relu par les autres phrases de la carte", re: /\bthe chosen (type|color|creature type|name)\b|\bof the chosen\b|\bchosen type\b/ },
  { label: "« première fois ce tour » / « une fois par tour »", hint: "limite par tour sur un déclencheur", re: /first time each turn|only once each turn|once each turn/ },
  { label: "lancer sans payer le coût de mana", hint: "lancer gratuitement une carte exilée, en main ou en bibliothèque", re: /without paying (its|their) mana cost/ },
  { label: "marqueur +1/+1 posé par un déclencheur", hint: "pose de marqueurs sur soi, une cible ou un filtre", re: /\+1\/\+1 counters? (on|from)|put (a|an|that many|one or more) \+1\/\+1/ },
  { label: "commandant", hint: "filtre « votre commandant » / « créatures commandants »", re: /\bcommanders?\b/ },
  { label: "à l'attaque : « whenever you attack »", hint: "déclencheur quand le joueur attaque (pas seulement la créature)", re: /whenever you attack|attacked with/ },
  { label: "carte exilée face cachée / « exiled with »", hint: "suivre les cartes exilées par une source donnée", re: /exiled with|face down|exile (them|it) face/ },
];

/** Sous-types de créature (après « — ») d'une ligne de types. */
function subtypes(typeLine: string): string[] {
  return (typeLine.split("//")[0] ?? "").split("—")[1]?.trim().split(/\s+/).filter(Boolean) ?? [];
}

export interface Notion {
  label: string;
  hint: string;
  cards: string[];
  families: string[];
}

/** Notions transverses : mêmes briques présentes dans au moins 3 cartes, ou 2 cartes de 2 familles. */
export function transverseNotions(gaps: GapCard[]): Notion[] {
  const lineFamilies = gaps.flatMap((card) => (card.unknown.length > 0 ? card.unknown : [card.oracleText]).map((line) => ({ card, line, slug: classifyGap(line).slug })));
  const candidates: { label: string; hint: string; test: (line: string) => boolean }[] = NOTIONS.map((n) => ({ label: n.label, hint: n.hint, test: (l: string) => n.re.test(l.toLowerCase()) }));
  // Sous-types présents dans les types des cartes et cités (avec une majuscule) dans une phrase manquante : « Hero », « Goblin »…
  const types = new Set(gaps.flatMap((g) => subtypes(g.typeLine)).filter((t) => t.length > 3));
  for (const t of types) {
    const re = new RegExp(`\\b${t}s?\\b`);
    candidates.push({ label: `type de créature « ${t} »`, hint: `filtre par sous-type (« ${t} ») dans les déclencheurs et les bonus`, test: (l) => re.test(l) });
  }
  const out: Notion[] = [];
  for (const c of candidates) {
    const hit = lineFamilies.filter((x) => c.test(x.line.split(x.card.name).join("~")));
    const cards = [...new Set(hit.map((x) => x.card.name))];
    const families = [...new Set(hit.map((x) => x.slug))];
    if (cards.length >= 3 || (cards.length >= 2 && families.length >= 2)) out.push({ label: c.label, hint: c.hint, cards, families });
  }
  return out.sort((a, b) => b.cards.length - a.cards.length || b.families.length - a.families.length);
}

/** Cartes inventoriées (Commander) d'une phrase : nombre exact si le motif est connu. */
function inventoryCount(slug: string, line: string, cardName: string): number | undefined {
  const norm = normalizeGap(line, cardName);
  return COMMANDER_INVENTORY[slug]?.patterns.find(([p]) => p === norm)?.[1];
}

interface EnginePromptInput {
  name: string;
  commanders: string;
  entries: { card: SupportCardData; quantity: number }[];
  /** Moteur utilisé pour l'analyse : permet de revérifier les manques quand `main` a avancé. */
  engine?: { version?: string; commit?: string; engineVersion?: number };
}

/** Texte Oracle d'une carte sans les phrases déjà listées comme manquantes (elles sont dans la famille). */
function handledText(card: GapCard): string {
  let text = card.oracleText;
  for (const u of card.unknown) text = text.split(u).join("");
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "" && l !== "//")
    .join("\n");
}

/** Noms des commandants (le texte des commandants est joint par « & »). */
function commanderNames(input: EnginePromptInput): Set<string> {
  return new Set(input.commanders ? [input.commanders, ...input.commanders.split(" & ")].map((n) => n.trim()) : []);
}
const firstCommander = (input: EnginePromptInput): string | undefined => input.commanders.split(" & ")[0]?.trim() || undefined;
/** Nom de fichier sûr pour un deck (liste de test hors dépôt). */
const deckFileName = (name: string): string => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "deck";

const cardsWord = (n: number) => `carte${n > 1 ? "s" : ""}`;

/** Texte du « Prompt moteur » d'un deck (voir plus haut). */
export function enginePrompt(input: EnginePromptInput): string {
  const { total, full, gaps, families } = engineGaps(input.entries);
  const percent = deckSupportPercent({ total, full, partial: 0, manual: 0, partialNames: [], manualNames: [] });
  const out: string[] = [];
  out.push(`# Prompt moteur : ${input.name}`);
  out.push(``);
  out.push(`Consigne : fais gérer par le moteur les effets ci-dessous, pour que ce deck soit entièrement automatique. Lis le texte Oracle par motifs (aucune carte codée à la main), commence par les notions transverses puis les familles les plus répandues, ajoute des tests. Les cartes ci-dessous sont déjà analysées : ne relis pas tout le deck. Pour une issue \`effet\` : « Refs #N » si la PR est partielle, « Closes #N » seulement quand plus aucune carte des préconstruits n'est concernée.`);
  out.push(``);
  out.push(`Deck : ${input.name}${input.commanders ? ` (commandant : ${input.commanders})` : ""}`);
  const eng = input.engine;
  if (eng?.commit || eng?.version || eng?.engineVersion !== undefined) {
    out.push(`Analyse faite avec le moteur ${[eng.engineVersion !== undefined ? `version du moteur ${eng.engineVersion}` : "", eng.version ? `appli v${eng.version}` : "", eng.commit ? `commit ${eng.commit.slice(0, 7)}` : ""].filter(Boolean).join(", ")} : si \`main\` a avancé (\`git log ${eng.commit ? eng.commit.slice(0, 7) + ".." : ""}origin/main\`), revérifie avec \`cardSupport(carte)\` les manques qui pourraient être déjà réglés.`);
  }
  out.push(`Gérées automatiquement : ${full} cartes sur ${total}${percent === null ? "" : ` (${percent} %)`}. Non entièrement gérées : ${gaps.length} cartes uniques.`);
  if (gaps.length === 0) {
    out.push(``);
    out.push(`Tout est géré, rien à faire.`);
    return out.join("\n") + "\n";
  }

  // Cartes dont un manque est très particulier : une seule carte du deck pour cette famille, motif absent de l'inventaire Commander et aucune notion partagée.
  const notions = transverseNotions(gaps);
  const sharedCards = new Set(notions.flatMap((n) => n.cards));
  const familySize = new Map(families.map((f) => [f.family.slug, f.cards.length]));
  const isUnique = (card: GapCard, slug: string, line: string): boolean =>
    (familySize.get(slug) ?? 0) === 1 && !sharedCards.has(card.name) && (slug === OTHER.slug || inventoryCount(slug, line, card.name) === undefined);
  const aside = new Map<string, { card: GapCard; lines: string[] }>();
  const keep: GapFamily[] = [];
  for (const g of families) {
    const kept: GapFamily["cards"] = [];
    for (const entry of g.cards) {
      const unique = entry.lines.every((l) => isUnique(entry.card, g.family.slug, l));
      if (unique && entry.card.unknown.length === entry.lines.length) {
        const prev = aside.get(entry.card.name);
        aside.set(entry.card.name, { card: entry.card, lines: [...(prev?.lines ?? []), ...entry.lines] });
      } else kept.push(entry);
    }
    if (kept.length > 0) keep.push({ ...g, cards: kept });
  }
  keep.sort((a, b) => b.cards.length - a.cards.length || (COMMANDER_INVENTORY[b.family.slug]?.cards ?? 0) - (COMMANDER_INVENTORY[a.family.slug]?.cards ?? 0));

  const manual = gaps.filter((g) => g.level === "manual").length;
  const partial = gaps.length - manual;
  const oneLine = gaps.filter((g) => g.level === "partial" && g.unknown.length === 1).length;
  out.push(``);
  out.push(`## Vue d'ensemble`);
  out.push(`- ${manual} ${cardsWord(manual)} « rien de géré » (aucune ligne lue : tout le texte est à faire).`);
  out.push(`- ${partial} ${cardsWord(partial)} partielle${partial > 1 ? "s" : ""}, dont ${oneLine} avec une seule phrase manquante (gain direct dès que le motif est lu).`);
  if (aside.size > 0) out.push(`- ${aside.size} ${cardsWord(aside.size)} avec un effet très unique, à faire en dernier (section dédiée en bas ; le deck doit finir à 100 %).`);

  // Répartition par modèle : une carte est « délicate » si une de ses phrases manquantes l'est.
  const delicate = gaps.filter((g) => (g.unknown.length > 0 ? g.unknown : [g.oracleText]).some(isDelicateGap));
  const delicateNames = new Set(delicate.map((g) => g.name));
  const simple = gaps.filter((g) => !delicateNames.has(g.name));
  out.push(``);
  out.push(`## Modèle conseillé`);
  out.push(`- Simples (Sonnet) : ${simple.length} ${cardsWord(simple.length)}${simple.length > 0 ? ` : ${simple.map((g) => g.name).join(", ")}` : ""}.`);
  out.push(`- Délicates côté règles (Opus : remplacements, prévention, copies, changement de cibles, couches) : ${delicate.length} ${cardsWord(delicate.length)}${delicate.length > 0 ? ` : ${delicate.map((g) => g.name).join(", ")}` : ""}.`);
  out.push(simple.length > 0 && delicate.length > 0 ? `Les deux groupes existent : propose au user de les répartir en deux fils séparés (un par modèle, une PR par famille) plutôt que tout faire avec le plus coûteux.` : `Un seul groupe : un seul fil suffit, avec ce modèle.`);

  if (notions.length > 0) {
    out.push(``);
    out.push(`## Notions transverses (briques communes à faire en premier)`);
    for (const n of notions) {
      out.push(`- ${n.label} : ${n.cards.length} ${cardsWord(n.cards.length)} (${n.cards.join(", ")}) réparties sur ${n.families.length} famille${n.families.length > 1 ? "s" : ""}. ${n.hint}.`);
    }
  }

  out.push(``);
  out.push(`## Effets manquants, par famille`);
  out.push(`Entre crochets : cartes légales en Commander touchées par la famille, dont celles où c'est le seul manque (inventaire du ${COMMANDER_INVENTORY_DATE}) ; un motif très répandu passe avant un motif rare.`);
  for (const { family, cards } of keep) {
    const inv = COMMANDER_INVENTORY[family.slug];
    out.push(``);
    out.push(
      `### ${family.label}${family.issue ? ` (issue #${family.issue}, effet:${family.slug})` : family.slug === "autre" ? "" : " (pas d'issue)"} : ${cards.length} ${cardsWord(cards.length)} du deck${inv ? ` [${inv.cards} Commander, ${inv.sole} seules]` : ""}`,
    );
    for (const { card, lines } of cards) {
      const text = lines
        .map((l) => {
          const n = inventoryCount(family.slug, l, card.name);
          return `« ${l.replace(/\s*\n\s*/g, " ")} »${n ? ` [motif sur ${n} cartes Commander]` : ""}`;
        })
        .join(" ; ");
      out.push(`- ${card.name} (${card.typeLine})${card.level === "manual" ? " [rien de géré]" : ""} — manque : ${text}`);
    }
  }

  if (aside.size > 0) {
    out.push(``);
    out.push(`## À faire en dernier (effets très uniques, une seule carte, aucun motif commun)`);
    out.push(`À traiter après tout le reste, mais à traiter : aucune carte n'est laissée de côté, le deck se termine à 100 %. Si un effet est vraiment hors de portée, dis-le au user au lieu de le sauter en silence.`);
    for (const { card, lines } of aside.values()) {
      out.push(`- ${card.name}${card.level === "manual" ? " [rien de géré]" : ""} — ${lines.map((l) => `« ${l.replace(/\s*\n\s*/g, " ")} »`).join(" ; ")}`);
    }
  }

  out.push(``);
  out.push(`## Avant de commencer et avant de conclure`);
  out.push(`- Issue \`effet\` : s'assigner ou commenter « je prends » avant de commencer (file commune entre les deux comptes Claude) ; ne pas prendre une issue déjà prise. Cherche aussi les issues ouvertes du benchmark de bots qui citent ce deck ou ses cartes (\`gh api -X GET search/issues -f q='repo:Rabhynoide/magic-trims is:issue is:open <nom de carte>'\`).`);
  out.push(`- Règles : respect strict des règles officielles complètes (\`docs/cr/\`, \`docs/regles.md\`), aucune carte codée en dur (lecture du texte Oracle par motifs), aucune option nommée d'après une carte sur un type d'effet (durée, joueur touché, « instead », « unless … pays » passent par les briques communes \`Effect.duration\`, \`Who\`, condition niée, \`Unless\` : voir \`moteur-motif\`), tout texte de carte affiché dans la langue du client (\`localization.ts\`). Compétences : \`prompt-moteur\`, \`moteur-motif\`, \`moteur-mesure\`, \`preparer-pr\`.`);
  out.push(`- Où coder : lecture d'une phrase dans \`packages/core/src/lecteurs/<famille>.ts\` (ordre : \`lecteurs/index.ts\`), exécution dans \`spell-exec/\`, déclencheurs \`triggers-*.ts\`, statiques \`statics-*.ts\`, actions \`reducer-*.ts\` (carte : \`.claude/skills/moteur-motif/reference.md\`). Écrire dans une carte par \`editCard(g, id)\`, jamais dans \`g.cards[id]\` directement.`);
  const deckSlug = deckFileName(input.name);
  const filter = (firstCommander(input) ?? input.name).replace(/"/g, "");
  out.push(`- Vérification finale : \`cardSupport\` doit donner « full » pour toutes les cartes, puis un test ciblé de bots : enregistre la « Liste du deck » ci-dessous dans \`/tmp/listes-${deckSlug}/${deckSlug}.txt\` (hors dépôt, rien à commiter), puis \`npx tsx scripts/bots/benchmark.mts --sortie /tmp/benchmark-${deckSlug} --listes /tmp/listes-${deckSlug} --sources precons --decks "${filter}" --adversaires 3 --parties 3\` (le script complète tout seul avec 3 autres decks 100 % auto ; sans plantage, gel ni état impossible). Ne lance pas le benchmark complet : écris dans ta PR et ton message final la commande à relancer sur le PC du user après la fusion : \`npx tsx scripts/bots/benchmark.mts --sortie D:/benchmark-${deckSlug} --decks "${filter}" --adversaires 3 --parties 40\` (le deck importé est lu dans l'appli du user ; voir \`docs/benchmark-bots.md\`).`);
  const both = simple.length > 0 && delicate.length > 0;
  out.push(
    both
      ? `- Version et suivi : si tu travailles en parallèle d'un autre fil sur ce deck (un fil par modèle), seule la **dernière PR fusionnée** augmente \`ENGINE_VERSION\` (\`packages/core/src/engine-version.ts\`) de 1 et ajoute l'unique ligne de \`docs/connaissances/suivi-ajout-deck.md\` ; la première fusionnée n'y touche pas (avant de fusionner : \`git fetch\` et vérifie si l'autre PR est déjà dans \`main\`). Fusionner sa PR quand la CI est verte (mesure sans baisse comprise).`
      : `- Augmenter \`ENGINE_VERSION\` (\`packages/core/src/engine-version.ts\`) de 1 dans la PR si le comportement des règles change. Fusionner sa PR quand la CI est verte (mesure sans baisse comprise).`,
  );
  out.push(`- Cartes à lire avec méfiance : \`cardSupport\` peut dire « full » à tort quand le texte lu est entre guillemets (emblèmes, « gains "…" ») ; si une carte du deck en contient, vérifie par un test de comportement que le texte entre guillemets est bien appliqué.`);

  out.push(``);
  out.push(`## Liste du deck (pour le test de bots et le fichier Oracle)`);
  out.push("```");
  const cmdNames = commanderNames(input);
  const cmds = input.entries.filter((e) => cmdNames.has(e.card.name));
  const rest = input.entries.filter((e) => !cmdNames.has(e.card.name));
  if (cmds.length > 0) out.push(`Commander`, ...cmds.map((e) => `${e.quantity} ${e.card.name}`), ``, `Deck`);
  out.push(...rest.map((e) => `${e.quantity} ${e.card.name}`));
  out.push("```");

  const context = gaps.filter((g) => g.level === "partial" && handledText(g) !== "");
  if (context.length > 0) {
    out.push(``);
    out.push(`## Lignes déjà gérées des cartes partielles (le reste du texte Oracle est dans les sections ci-dessus)`);
    for (const c of context) {
      out.push(``);
      out.push(`${c.name}${c.quantity > 1 ? ` (×${c.quantity})` : ""}`);
      out.push(handledText(c));
    }
  }
  return out.join("\n") + "\n";
}
