import { RE_SEPARATEUR_LISTE } from "./motifs-phrases.js";
/** Outils de lecture du texte Oracle, sans dépendance au reste du moteur. */

/**
 * Remplace la carte elle-même par « ~ » : son nom (complet, d'une face, ou
 * court pour un légendaire comme « Vito ») et « this creature », « this
 * artifact »… du texte Oracle moderne. Retire aussi le texte de rappel.
 */
export function selfToTilde(oracleText: string, cardName: string): string {
  const text = namesToTilde(oracleText.replace(/\([^)]*\)/g, ""), cardName);
  return text.replace(/\bthis (creature|artifact|enchantment|permanent|land|card|planeswalker|spell|Equipment|Aura|Saga|Vehicle|Case|Spacecraft|Mount|Class|Siege|battle|emblem|scheme)\b/gi, "~")
    // « this Room » (709.5) : la Salle ; « this room » (309) reste la pièce du donjon.
    .replace(/\b[Tt]his Room\b/g, "~");
}

/**
 * 201.5 : une copie renommée (« except its name is … », « named Prisoner Zero ») parle d'elle-même sous son nouveau nom :
 * chaque mention de l'original (nom complet ou court, comme « Sisay » pour Sisay, Weatherlight Captain) prend le nouveau nom.
 */
export function renameSelf(oracleText: string, oldName: string, newName: string): string {
  return namesToTilde(oracleText, oldName).replace(/~/g, newName);
}

/** Les mentions du nom de la carte (complet, d'une face, ou court) remplacées par « ~ ». */
function namesToTilde(oracleText: string, cardName: string): string {
  // « Rhys the Exiled » s'appelle « Rhys » dans son texte (« Shang-Chi and the Ten Rings » : « Shang-Chi »), comme « Vito, Thorn of the Dusk Rose » s'appelle « Vito » (lettres accentuées comprises : « Círdan the Shipwright »).
  const shortThe = /^([A-ZÀ-Þ][A-Za-zÀ-ÿ'-]{2,}) (?:and )?the [A-Z]/.exec(cardName)?.[1];
  // « Kiora of Fire and Ashes » s'appelle « Kiora » (« Rosie Cotton of South Lane » : « Rosie Cotton ») : le nom avant « of », seulement pour une carte sans virgule.
  const shortOf = !cardName.includes(",") && !cardName.includes("//") ? /^([A-ZÀ-Þ][A-Za-zÀ-ÿ'-]{2,}(?: [A-Z][A-Za-zÀ-ÿ'-]+)?) of (?:the )?[A-Z]/.exec(cardName)?.[1] : undefined;
  // « Garruk Relentless » s'appelle « Garruk » dans son texte (planeswalkers à deux mots) : le premier mot, comme le nom court avant « of ».
  const front = cardName.split(" // ")[0]!;
  const shortTwo = /^([A-ZÀ-Þ][a-zß-ÿ'-]{2,}) [A-ZÀ-Þ][a-zß-ÿ'-]+(?:(?<=[-'])[A-Z][a-zß-ÿ'-]+)*$/.exec(front.split(",")[0]!)?.[1];
  // « Lieutenant Hikaru Sulu » s'appelle « Lieutenant Sulu » dans son texte : le titre et le nom de famille, sans le prénom.
  const titre = /^((?:Captain|Commander|Lieutenant|Ensign|Dr\.|Doctor|Admiral|Chief|Professor|Sergeant|Colonel|General|Agent) )(?:\S+ )+([A-ZÀ-Þ][A-Za-zÀ-ÿ'-]+)$/.exec(front.split(",")[0]!);
  // « King Darien XLVIII » s'appelle « King Darien » dans son texte.
  const sansNumero = /^(.+) [IVXL]{3,}$/.exec(cardName)?.[1];
  const names = [cardName, ...cardName.split(" // "), cardName.split(",")[0]!, ...(sansNumero ? [sansNumero] : []), ...(shortThe ? [shortThe] : []), ...(titre ? [titre[1]! + titre[2]!] : [])].filter(Boolean);
  let text = oracleText;
  // Kher Keep : « token named Kobolds of Kher Keep » : le nom de la carte dans un nom plus long n'est pas la carte.
  const kept: string[] = [];
  // Jeton « Squirrel » ou « Sliver » à qui une capacité est donnée : « target Squirrel » désigne le type, jamais l'objet lui-même.
  if (/^[A-Z][a-z]+$/.test(cardName)) text = text.replace(new RegExp(`\\b[Tt]arget (?:other )?${cardName}\\b`, "g"), (whole) => `\u0000${kept.push(whole) - 1}\u0000`);
  for (const n of names) {
    const esc = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    text = text.replace(new RegExp(`named (?:[A-Z][\\w'-]* (?:(?:of|the|and) )*)+${esc}`, "g"), (whole) => `\u0000${kept.push(whole) - 1}\u0000`);
    // Stangg, Echo Warrior : « create Stangg Twin, a legendary … token … attached to Stangg Twin » : le nom du jeton, partout dans le texte.
    const jeton = new RegExp(`\\bcreate (${esc} [A-Z][a-z]+), an? `, "i").exec(text)?.[1];
    if (jeton) text = text.split(jeton).join(`\u0000${kept.push(jeton) - 1}\u0000`);
    // Tuktuk the Explorer : « create Tuktuk the Returned, a legendary … token » : un autre nom qui commence pareil.
    text = text.replace(new RegExp(`(?<=\\bcreate )${esc} the [A-Z][\\w'-]*(?=, )`, "gi"), (whole) => `\u0000${kept.push(whole) - 1}\u0000`);
    // Galactus, Devourer of Worlds : « a creature named Silver Surfer, Galactus's Herald » : le nom de la carte dans la fin d'un autre nom.
    text = text.replace(new RegExp(`named [A-Z][\\w'-]*(?: [A-Z][\\w'-]*)*, ${esc}'s [A-Z][\\w'-]*`, "g"), (whole) => `\u0000${kept.push(whole) - 1}\u0000`);
    // Koma, Cosmos Serpent : « token named Koma's Coil » : le nom de la carte au début d'un nom plus long.
    text = text.replace(new RegExp(`(?:named|name is) ${esc}(?:'s)?(?: [A-Z][\\w'-]*)+`, "g"), (whole) => `\u0000${kept.push(whole) - 1}\u0000`);
  }
  // Un nom suivi d'une lettre fait partie d'un mot plus long (Ginger, Queen of Sweets : « Gingerbrute » n'est pas la carte).
  for (const n of names) text = text.replace(new RegExp(`${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z])`, "g"), "~");
  text = text.replace(/\u0000(\d+)\u0000/g, (_, i) => kept[+i]!);
  // Le nom court avant « of » (« Kiora » pour « Kiora of Fire and Ashes ») ne remplace que le nom propre : mot entier, suivi d'un verbe ou d'une ponctuation (pas « Plant Wall creature », « Heroic »).
  if (shortOf) text = text.replace(new RegExp(`(?<!\\b(?:an?|another|other|each|target|all|the|this|non-?[a-z]*|nontoken) )(?<![A-Za-zÀ-ÿ])${shortOf}\\b(?= (?:instead|enters|dies|attacks|blocks|deals|leaves|becomes|is|isn't|gets|has|can|can't|and|or|perpetually|then|remains|during)\\b|[,.:'])`, "g"), "~");
  // Nom court à deux mots : seulement en sujet d'un verbe (« Garruk deals », « When Garruk has ») ; pas « Create Mechtitan, … », « Sacrifice two Eldrazi: ».
  if (shortTwo) text = text.replace(new RegExp(`(?<=^|[.:—] |\\b(?:When|Whenever|If|if|As|then|until|and) )\\b${shortTwo}\\b(?= (?:enters|entered|dies|attacks|blocks|deals|leaves|becomes|is|isn't|gets|gains|has|can|can't|perpetually)\\b)`, "gm"), "~");
  // Ajani Resolute, Zurgo Helmsmasher : « put a … counter on Ajani » : l'objet d'un marqueur ou d'un verbe, jamais suivi d'un autre nom propre ni d'un type de permanent.
  if (shortTwo) text = text.replace(new RegExp(`(?<=\\bcounters? on )${shortTwo}(?=[.,]| (?:and|for|equal|unless|if)\\b)`, "g"), "~");
  // « Tor Wauki the Younger », « Vial Smasher the Fierce » : le nom avant « the », en deux mots, seulement en sujet d'un verbe.
  const shortDeux = /^([A-ZÀ-Þ][A-Za-zÀ-ÿ'-]+ [A-ZÀ-Þ][A-Za-zÀ-ÿ'-]+) the [A-Z][A-Za-zÀ-ÿ'-]+$/.exec(front)?.[1];
  if (shortDeux) text = text.replace(new RegExp(`(?<![A-Za-zÀ-ÿ])${shortDeux}(?= (?:enters|entered|dies|attacks|blocks|deals|leaves|becomes|is|isn't|gets|gains|has|can|can't|perpetually)\\b)`, "gm"), "~");
  // Ryan Sinclair : « less than or equal to Ryan's power » : la force ou l'endurance de la carte, sous son nom court.
  if (shortTwo) text = text.replace(new RegExp(`\\b${shortTwo}'s (power|toughness)\\b`, "g"), "~'s $1");
  return text;
}

/** Les lignes du texte, sans texte de rappel ni lignes vides. */
/** Les modes (« • … ») rejoignent la ligne « Choose one — » qui les annonce. */
export function joinModes(oracleText: string): string {
  // Tables de dé (706.2) : « 1—9 | … » se rattache à la ligne qui lance le dé ; « 15+ | … » aussi, après une ligne de table de dé
  // (pas les paliers de station « 9+ | », 702.184). Comet, Stellar Pup : « 1 or 2 — … » (lignes liées au dé, sans barre).
  // Those Old Scientists : un rappel coupé par un retour à la ligne au milieu de sa phrase.
  return oracleText.replace(/(\([^()\n]*[a-z,])\n(?=[a-z][^()\n]*\))/g, "$1 ").replace(/\n\s*•/g, " •").replace(/\n(?=\d+(?:\s*[—–-]\s*\d+| or less)? \| )/g, " ").replace(/\n(?=\d+(?: or \d+)? — )/g, " ").replace(/(\broll (?:a|an|one or more) d\d+[^\n]*? \d+(?:\s*[—–-]\s*\d+| or less)? \| [^\n]*)\n(?=\d+\+ \| )/gi, "$1 ");
}

export function oracleLines(oracleText: string): string[] {
  return joinModes(oracleText)
    .split("\n")
    .map((raw) => raw.replace(/\([^)]*\)/g, "").trim())
    .filter((l) => l && !RE_REGLE_DE_CONSTRUCTION.test(l));
}

/** Hare Apparent, Nazgûl : « A deck can have any number of (up to nine) cards named ~. » : règle de construction (100.2a), appliquée par `deck/validate.ts`, sans effet en jeu. */
export const RE_REGLE_DE_CONSTRUCTION = /^A deck can have (?:any number of|up to \w+) cards named [^."]+\.$/i;

/** Une carte de Classe : ses lignes « {1}{U}: Level 2 » séparent les niveaux. */
export function isClassText(oracleText: string): boolean {
  return /^(?:\{[^}]+\})+: Level \d+$/m.test(oracleText.replace(/\([^)]*\)/g, ""));
}

/**
 * Le texte d'une Classe à ce niveau : les capacités des niveaux atteints, et la ligne qui monte au niveau suivant
 * (les niveaux plus hauts sont cachés tant qu'on ne les a pas gagnés).
 */
export function classLevelText(oracleText: string, level: number): string {
  const out: string[] = [];
  let current = 1;
  for (const line of oracleLines(oracleText)) {
    const m = /^(?:\{[^}]+\})+: Level (\d+)$/.exec(line);
    if (m) {
      current = parseInt(m[1]!, 10);
      if (current === level + 1) out.push(line);
      continue;
    }
    if (current <= level) out.push(line);
  }
  return out.join("\n");
}

/** La face a une zone de texte qui dépend de ses marqueurs : vaisseau à station (702.184), carte à niveaux (711). */
export const RE_TEXTE_A_PALIERS = /^(?:Station|Level up)\b/m;
const RE_NIVEAU = /^LEVEL (\d+)(?:-(\d+)|\+)$/;

/** Carte à niveaux (711.2) : ses lignes « LEVEL 2-6 » et « 3/3 », qui bornent les capacités sans en être. */
export function estPalierDeNiveau(line: string): boolean {
  return RE_NIVEAU.test(line.trim()) || /^\d+\/\d+$/.test(line.trim());
}

/** Carte à niveaux (711.2a, b) : les capacités sans symbole de niveau, puis celles (et la force et l'endurance de base) du palier où est le nombre de marqueurs. */
function texteNiveaux(raw: string[], niveau: number): { lines: string[]; base?: { power: string; toughness: string } } {
  const lines: string[] = [];
  let base: { power: string; toughness: string } | undefined;
  let actif = true;
  for (const line of raw) {
    const palier = RE_NIVEAU.exec(line.trim());
    if (palier) {
      actif = niveau >= parseInt(palier[1]!, 10) && (palier[2] === undefined || niveau <= parseInt(palier[2], 10));
      continue;
    }
    if (!actif) continue;
    const pt = /^(\d+)\/(\d+)$/.exec(line.trim());
    if (pt) base = { power: pt[1]!, toughness: pt[2]! };
    else lines.push(line);
  }
  return { lines, ...(base ? { base } : {}) };
}

/**
 * Vaisseau (Station) : les lignes « N+ | capacités » ne comptent qu'à partir de N marqueurs de charge. Rend les lignes actives
 * (préfixe retiré) et le seuil où un vaisseau avec force et endurance est une créature-artefact (« It's an artifact creature at N+ »,
 * sinon le plus haut seuil), ou `null` si ce n'est pas un vaisseau à station.
 */
export function stationText(oracleText: string, compteurs: Record<string, number>, hasPT: boolean): { lines: string[]; creatureAt?: number; base?: { power: string; toughness: string } } | null {
  const raw = oracleText.split("\n");
  if (raw.some((l) => /^Level up\b/.test(l))) return texteNiveaux(raw, compteurs["level"] ?? 0);
  const charges = compteurs["charge"] ?? 0;
  if (!raw.some((l) => /^Station\b/.test(l))) return null;
  const lines: string[] = [];
  let top = 0;
  for (const line of raw) {
    const m = /^(\d+)\+ \| (.+)$/.exec(line);
    if (!m) {
      lines.push(line);
      continue;
    }
    const n = parseInt(m[1]!, 10);
    top = Math.max(top, n);
    if (charges >= n) lines.push(m[2]!);
  }
  const said = /It's an artifact creature at (\d+)\+/.exec(oracleText);
  const creatureAt = said ? parseInt(said[1]!, 10) : hasPT && top > 0 ? top : undefined;
  return { lines, ...(creatureAt !== undefined ? { creatureAt } : {}) };
}

export const NUMBER_WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

/** Mots-clés de capacités (noms anglais) en minuscules, séparés par « , » ou « and ». */
export function keywordList(text: string): string[] {
  return text
    .split(RE_SEPARATEUR_LISTE)
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Vines of Vastwood : « can't be the target of spells or abilities your opponents control this turn » (« your » : le lanceur).
 * Pseudo-mot-clé suivi du joueur dont les adversaires ne peuvent pas cibler (`OPPONENT_UNTARGETABLE + "p1"`).
 */
export const OPPONENT_UNTARGETABLE = "untargetable by opponents of ";

/**
 * Mother of Runes, Gods Willing : « gains protection from the color of your choice until end of turn ». Le moteur lit ce
 * mot-clé tel quel ; la couleur est choisie à la résolution (608.2d) et remplace ce texte par « protection from <couleur> ».
 */
export const PROTECTION_COLOR_OF_CHOICE = "protection from the color of your choice";
/** Skrelv, Defector Mite : « hexproof from that color » : même choix de couleur que la protection ci-dessus, remplacé par `hexproof from <couleur>`. */
export const HEXPROOF_COLOR_OF_CHOICE = "hexproof from the color of your choice";
/** Mondo Gecko, Bathe in Light : « … from the chosen color » : la couleur choisie par une phrase d'avant (`nommerCouleur`) ou en arrivant, gardée par la source. */
export const PROTECTION_CHOSEN_COLOR = "protection from the chosen color";
/** Earnest Fellowship : une protection par couleur de l'objet, dans l'état laissé par la couche 5 (`addKeywords`, layers.ts). */
export const PROTECTION_DE_SES_COULEURS = "protection from each of its colors";
/** Les types de terrain de base (305.6). */
export const TERRAINS_DE_BASE = ["Plains", "Island", "Swamp", "Mountain", "Forest"];
/** Leurs noms français (journal, choix proposés). */
export const TERRAINS_DE_BASE_FR: Record<string, string> = { Plains: "Plaine", Island: "Île", Swamp: "Marais", Mountain: "Montagne", Forest: "Forêt" };
export const HEXPROOF_CHOSEN_COLOR = "hexproof from the chosen color";
/** Skrelv, Defector Mite : « can't be blocked by creatures of that color this turn » : remplacé par `CANT_BE_BLOCKED_BY_COLOR_PREFIX + <couleur anglaise>`. */
export const CANT_BE_BLOCKED_BY_COLOR_OF_CHOICE = "can't be blocked by creatures of the color of your choice";
export const CANT_BE_BLOCKED_BY_COLOR_PREFIX = "can't be blocked by color #";

/** Pseudo-mot-clé donné par un équipement, une aura ou un effet : « can't be blocked ». */
export const CANT_BE_BLOCKED = "can't be blocked";
/** Détenir (701.35) : marque donnée jusqu'au prochain tour du joueur qui détient ; ne peut ni attaquer, ni bloquer, ni activer de capacité. */
export const DETAINED = "detained";
/** « Enchanted creature … is goaded » (Predatory Impetus) : lu comme ce mot-clé, remplacé par `GOADED_BY + joueur` (le contrôleur de la source) par les couches. */
export const GOADED = "goaded";
export const GOADED_BY = "goaded by ";
/** Vow of Duty : « Enchanted creature … can't attack you or planeswalkers you control » : remplacé par `CANT_ATTACK_PLAYER + joueur` (le contrôleur de la source) par les couches. */
export const CANT_ATTACK_SOURCE_CONTROLLER = "cant attack source controller";
export const CANT_ATTACK_PLAYER = "cant attack player ";
/** Fealty to the Realm : « Enchanted creature … can't attack you » (le joueur seul, pas ses planeswalkers) : remplacé par `CANT_ATTACK_ONLY_PLAYER + joueur` par les couches. */
export const CANT_ATTACK_SOURCE_CONTROLLER_ONLY = "cant attack source controller only";
export const CANT_ATTACK_ONLY_PLAYER = "cant attack only player ";
/** Assault Suit : « Equipped creature … can't be sacrificed » (701.17a) : ni comme coût, ni par un effet. */
export const CANT_BE_SACRIFICED = "cant be sacrificed";
/** « Enchanted creature … its activated abilities can't be activated » (Gelid Shackles) : aucune capacité activée, de mana comprises. */
export const CANT_ACTIVATE = "can't activate abilities";
/** « … unless they're mana abilities » (Faith's Fetters, Lawmage's Binding) : les capacités de mana restent possibles. */
export const CANT_ACTIVATE_NONMANA = "can't activate non-mana abilities";

/**
 * Pseudo-mots-clés d'obligation de blocage (509.1c), donnés par une aura, un équipement ou un effet jusqu'à la fin du tour :
 * « All creatures able to block ~ do so » (Lure), « ~ must be blocked if able », « ~ blocks each combat if able ».
 */
export const ALL_MUST_BLOCK = "all creatures able to block this creature do so";
export const MUST_BE_BLOCKED = "must be blocked if able";
/** Nacatl War-Pride : exactement un bloqueur, si c'est possible (509.1c). */
export const MUST_BE_BLOCKED_BY_ONE = "must be blocked by exactly one creature if able";
/** Ace's Baseball Bat : « must be blocked by a Dalek if able » (509.1c) : au moins un bloqueur de ce type de créature. */
export const mustBeBlockedBy = (subtype: string) => `must be blocked by ${subtype} if able`;
/** Le type de créature d'une obligation « must be blocked by a … if able », ou `null`. */
export const mustBeBlockedBySubtype = (k: string): string | null => /^must be blocked by ([A-Z][\w-]*) if able$/.exec(k)?.[1] ?? null;
export const BLOCKS_EACH_COMBAT = "blocks each combat if able";
/** Obligation d'attaque (508.1d) : « ~ attacks each combat if able ». */
export const ATTACKS_EACH_COMBAT = "attacks each combat if able";
/** Nahiri, the Unforgiving : attaquer un joueur, pas un planeswalker ni une bataille (508.1d). */
export const ATTACKS_A_PLAYER = "attacks a player each combat if able";
/** Silver Surfer : « attacks that player each combat if able » : suivi du joueur désigné (en minuscules dans les couches). */
export const ATTACKS_THAT_PLAYER = "attacks each combat if able player ";
/** Restrictions (508.1c, 509.1b) données par une aura ou un effet : « Enchanted creature can't attack or block », « Target creature can't block this turn ». */
export const CANT_ATTACK = "can't attack";
export const CANT_BLOCK = "can't block";
/**
 * « Target creature can't block this creature this turn » (Spin Engine) : lu `CANT_BLOCK_THIS`, donné à la résolution sous la forme
 * `CANT_BLOCK_PREFIX + identifiant de la source (minuscules)` : la créature ne peut pas bloquer cette source.
 */
export const CANT_BLOCK_THIS = "can't block this creature";
export const CANT_BLOCK_PREFIX = "can't block #";
/** « This creature can't be blocked by creatures with power 2 or less this turn » (Verdant Outrider). */
export const CANT_BE_BLOCKED_POWER_LE_2 = "can't be blocked by creatures with power 2 or less";
/** « This creature can't be blocked this turn except by creatures with haste / defender / flying or reach » (Gingerbrute). */
export const CANT_BE_BLOCKED_EXCEPT_HASTE = "can't be blocked except by creatures with haste";
export const CANT_BE_BLOCKED_EXCEPT_DEFENDER = "can't be blocked except by creatures with defender";
export const CANT_BE_BLOCKED_EXCEPT_FLYING_REACH = "can't be blocked except by creatures with flying or reach";
/** « … can't be blocked this turn except by Spirits » (Departed Deckhand) : préfixe + type de créature en minuscules (« spirit »). */
export const CANT_BE_BLOCKED_EXCEPT_TYPE_PREFIX = "can't be blocked except by type #";
/** Régénération (701.19) : « Target creature can't be regenerated this turn » (Furnace Brood) : les boucliers de régénération sont ignorés. */
export const CANT_BE_REGENERATED = "can't be regenerated";
/** « ~ can attack this turn as though it didn't have defender » (Krotiq Nestguard) : le défenseur (702.3) n'empêche plus d'attaquer. */
export const CAN_ATTACK_DESPITE_DEFENDER = "can attack as though it didn't have defender";
/** « ~ can block any number of creatures » (Palace Guard, Valor Made Real) : 509.1a, `blockLimit`. */
export const CAN_BLOCK_ANY = "can block any number of creatures";
/** « ~ can block an additional creature each combat » : N attaquants de plus (cumulatif : deux fois l'effet, deux de plus). */
export const canBlockExtra = (n: number): string => `can block ${n} additional creature${n > 1 ? "s" : ""}`;
/** Le nombre d'attaquants de plus que donne ce pseudo-mot-clé (0 si ce n'en est pas un). */
export const extraBlocksOf = (keyword: string): number => Number(/^can block (\d+) additional creatures?$/.exec(keyword)?.[1] ?? 0);
/** Blaze of Glory : « It blocks each attacking creature this turn if able » : une exigence de blocage par attaquant (509.1c). */
export const BLOCKS_EACH_ATTACKER = "blocks each attacking creature if able";
/** « can block an additional creature », « … an additional seven creatures », « … any number of creatures » → le pseudo-mot-clé. */
export function blockMoreKeyword(text: string): string | null {
  const m = /^can block (?:an additional (?:([a-z-]+) )?creatures?|(any number of creatures))$/i.exec(text.trim());
  if (!m) return null;
  if (m[2]) return CAN_BLOCK_ANY;
  const n = m[1] ? (m[1].toLowerCase() === "ninety-nine" ? 99 : NUMBER_WORDS[m[1].toLowerCase()]) : 1;
  return n ? canBlockExtra(n) : null;
}

/** Baldin, Bill the Pony : « ~ assigns combat damage equal to its toughness rather than its power » (510.1a : l'endurance remplace la force). */
export const ASSIGNS_TOUGHNESS = "assigns combat damage equal to its toughness rather than its power";
/** Master of Cruelties : « This creature assigns no combat damage this combat » (510.1a : elle n'assigne aucune blessure ; ce n'est pas une prévention). */
export const ASSIGNS_NO_DAMAGE = "assigns no combat damage this combat";
/** Bark of Doran : « As long as … toughness is greater than its power, it assigns combat damage equal to its toughness rather than its power ». */
export const ASSIGNS_TOUGHNESS_IF_GREATER = "assigns combat damage equal to its toughness rather than its power if its toughness is greater than its power";

/**
 * Mots-clés définis entièrement par leur texte de rappel (702) : la ligne est remplacée par ce texte, lu comme le reste
 * (Afterlife 702.135, Living weapon 702.92, Vanishing 702.63, Modular 702.43, Bloodthirst 702.54,
 * Outlast 702.107, Scavenge 702.97, Reinforce 702.77, Fading 702.32, Battle cry 702.91, Afflict 702.130, Dethrone 702.105,
 * Evolve 702.100, Training 702.149). Renvoie `null` si la ligne n'en est pas un.
 */
/** Disparition (702.63a-b) : capacité d'entretien avec sa condition d'intervention. */
const VANISHING_UPKEEP = "At the beginning of your upkeep, if this permanent has a time counter on it, remove a time counter from it.";

/** Hantise (702.55c) : « When this creature enters or the creature it haunts dies, … », « When the creature this card haunts dies, … » : la capacité de la carte exilée. */
export function texteDeHantise(line: string): string | null {
  const m = /^When (?:.+? enters or )?the creature (?:it|this card|~) haunts dies, (.+)$/i.exec(line.trim());
  return m ? `When the haunted creature dies, ${m[1]!}` : null;
}

export function keywordReminderLines(line: string): string[] | null {
  const l = line.replace(/\([^)]*\)/g, "").trim().replace(/\.$/, "");
  let m: RegExpExecArray | null;
  const n = (w: string) => NUMBER_WORDS[w.toLowerCase()] ?? parseInt(w, 10);
  const words = (k: number) => (k === 1 ? "a" : (Object.entries(NUMBER_WORDS).find(([, v]) => v === k)?.[0] ?? String(k)));
  const counters = (k: number, kind: string) => `${words(k)} ${kind} counter${k === 1 ? "" : "s"}`;
  // Leonin Arbiter : « Players can't search libraries. Any player may pay {2} for that player to ignore this effect until end of turn. » : l'interdiction, puis l'action spéciale (116.2c).
  if ((m = /^(Players can't search libraries)\. Any player may pay ((?:\{[^}]+\})+) for that player to ignore this effect until end of turn$/i.exec(l))) {
    return [`${m[1]!}.`, `${m[2]!}: Ignore this effect until end of turn.`];
  }
  if ((m = /^afterlife (\d+)$/i.exec(l))) {
    const k = n(m[1]!);
    return [`When this creature dies, create ${k === 1 ? "a" : words(k)} 1/1 white and black Spirit creature token${k === 1 ? "" : "s"} with flying.`];
  }
  // Transmutation (702.53a) : capacité activée depuis la main.
  if ((m = /^transmute ((?:\{[^}]+\})+)$/i.exec(l))) {
    return [`${m[1]!}, Discard this card: Search your library for a card with the same mana value as this card, reveal it, put it into your hand, then shuffle. Activate only as a sorcery.`];
  }
  // Reconfigurer (702.151a) : deux capacités activées.
  // Razorfield Ripper : « Reconfigure—Pay {2} or {E}{E}{E} » : chaque coût donne ses deux capacités (le joueur choisit lequel payer).
  if ((m = /^reconfigure ((?:\{[^}]+\})+)$/i.exec(l)) || (m = /^reconfigure\s*[—–-]\s*(pay (?:\{[^}]+\})+ or (?:\{[^}]+\})+)$/i.exec(l))) {
    const costs = /^pay /i.test(m[1]!) ? m[1]!.replace(/^pay /i, "").split(/ or /).map((c) => (/\{E\}/i.test(c) ? `Pay ${c}` : c)) : [m[1]!];
    return costs.flatMap((c) => [
      `${c}: Attach this permanent to another target creature you control. Activate only as a sorcery.`,
      `${c}: Unattach this permanent. Activate only if this permanent is attached to a creature and only as a sorcery.`,
    ]);
  }
  // Démonstration (702.144a).
  if (/^demonstrate$/i.test(l)) return ["When you cast this spell, you may copy it. If you do, choose an opponent to also copy it."];
  // Décomposition (702.147a) : une capacité statique (ne peut pas bloquer) et une capacité déclenchée (sacrifice en fin de combat).
  if (/^decayed$/i.test(l)) return ["This creature can't block.", "When this creature attacks, sacrifice it at end of combat."];
  if (/^living weapon$/i.test(l)) return ["When this Equipment enters, create a 0/0 black Phyrexian Germ creature token, then attach this Equipment to it."];
  if ((m = /^vanishing (\d+)$/i.exec(l))) {
    return [`This permanent enters with ${counters(n(m[1]!), "time")} on it.`, VANISHING_UPKEEP, "When the last time counter is removed from this permanent, sacrifice this permanent."];
  }
  // 702.63b : « Vanishing » sans nombre (Out of Time) : seulement les deux capacités déclenchées.
  if (/^vanishing$/i.test(l)) return [VANISHING_UPKEEP, "When the last time counter is removed from this permanent, sacrifice this permanent."];
  if ((m = /^fading (\d+)$/i.exec(l))) {
    return [`This permanent enters with ${counters(n(m[1]!), "fade")} on it.`, "At the beginning of your upkeep, remove a fade counter from this permanent. If you can't, sacrifice it."];
  }
  if ((m = /^modular (\d+)$/i.exec(l))) {
    return [`This creature enters with ${counters(n(m[1]!), "+1/+1")} on it.`, "When this creature dies, you may put its +1/+1 counters on target artifact creature."];
  }
  // Arcbound Wanderer : « Modular—Sunburst » (702.43a, 702.44a) : un marqueur +1/+1 par couleur de mana dépensée.
  if (/^modular\s*[—–-]\s*sunburst$/i.test(l)) {
    return ["This creature enters with a +1/+1 counter on it for each color of mana spent to cast it.", "When this creature dies, you may put its +1/+1 counters on target artifact creature."];
  }
  // Exhumation (702.84a).
  // Salvation Colossus : « Unearth—Pay eight {E} ».
  if ((m = /^unearth ((?:\{[^}]+\})+)$/i.exec(l)) || (m = /^unearth\s*[—–-]\s*(pay (?:\w+ \{E\}|(?:\{E\})+))$/i.exec(l))) {
    return [`${m[1]!.replace(/^pay/, "Pay")}: Return this card from your graveyard to the battlefield. It gains haste. Exile it at the beginning of the next end step. If it would leave the battlefield, exile it instead of putting it anywhere else. Activate only as a sorcery.`];
  }
  // Embaumement (702.128a), éternisation (702.129a).
  if ((m = /^embalm ((?:\{[^}]+\})+)$/i.exec(l))) {
    return [`${m[1]!}, Exile this card from your graveyard: Create a token that's a copy of this card, except it's white, it has no mana cost, and it's a Zombie in addition to its other types. Activate only as a sorcery.`];
  }
  // « Eternalize—{3}{U}{U}, Discard a card. » (Sinuous Striker) : un coût qui n'est pas seulement du mana.
  if ((m = /^eternalize (?:\s*[—–-]\s*)?((?:\{[^}]+\})+(?:, Discard a card)?)\.?$/i.exec(l)) || (m = /^eternalize\s*[—–-]\s*((?:\{[^}]+\})+, Discard a card)\.?$/i.exec(l))) {
    return [`${m[1]!}, Exile this card from your graveyard: Create a token that's a copy of this card, except it's a 4/4 black Zombie with no mana cost. Activate only as a sorcery.`];
  }
  // Vitesse maximale (702.179f) : un statique se lit « … as long as your speed is 4 », un déclencheur « …, if your speed is 4, … »
  // (une capacité activée garde son préfixe, lu par `parseActivatedLine`).
  if ((m = /^Max speed\s*[—–-]\s*(.+)$/i.exec(l))) {
    const inner = m[1]!;
    const trig = /^((?:When|Whenever|At) [^,]+), (.+)$/.exec(inner);
    if (trig) return [`${trig[1]!}, if your speed is 4, ${trig[2]!}.`];
    if (/^(?:\{[^}]+\}|[^:"]+:)/.test(inner)) return null;
    return [`${inner} as long as your speed is 4.`];
  }
  // Déchaîner (702.98a), émeute (702.136a) : un choix en arrivant.
  if (/^unleash$/i.test(l)) return ["You may have this creature enter with a +1/+1 counter on it.", "This creature can't block as long as it has a +1/+1 counter on it."];
  if (/^riot$/i.test(l)) return ["You may have this creature enter with a +1/+1 counter on it. If you don't, it gains haste."];
  // Mentor (702.134a), renommée (702.112a), rampage (702.23a), greffe (702.58a).
  if (/^mentor$/i.test(l)) return ["Whenever this creature attacks, put a +1/+1 counter on target attacking creature with lesser power."];
  if ((m = /^renown (\d+)$/i.exec(l))) return [`Whenever this creature deals combat damage to a player, if it isn't renowned, put ${counters(n(m[1]!), "+1/+1")} on it and it becomes renowned.`];
  if ((m = /^rampage (\d+)$/i.exec(l))) return [`Whenever this creature becomes blocked, it gets +${m[1]!}/+${m[1]!} until end of turn for each creature blocking it beyond the first.`];
  if ((m = /^graft (\d+)$/i.exec(l))) return [`This creature enters with ${counters(n(m[1]!), "+1/+1")} on it.`, "Whenever another creature enters, if this creature has one or more +1/+1 counters on it, you may move a +1/+1 counter from this creature onto that creature."];
  // Firebending N : du mana rouge à l'attaque, gardé jusqu'à la fin du combat.
  if ((m = /^firebending (\w+)$/i.exec(l)) && Number.isInteger(n(m[1]!)) && n(m[1]!) > 0) return [`Whenever this creature attacks, add ${"{R}".repeat(n(m[1]!))}. This mana lasts until end of combat.`];
  // « Firebending X, where X is this creature's power » : autant de mana rouge que la quantité, lue à la résolution (702.189a).
  if ((m = /^firebending X, where X is (.+)$/i.exec(l))) return [`Whenever this creature attacks, add an amount of {R} equal to ${m[1]!}. This mana lasts until end of combat.`];
  // Montée de niveau (702.87a) ; les paliers « LEVEL N1-N2 » sont lus par `stationText`.
  if ((m = /^level up ((?:\{[^}]+\})+)$/i.exec(l))) return [`${m[1]!}: Put a level counter on this permanent. Activate only as a sorcery.`];
  // Incrément (702.191a).
  if (/^increment$/i.test(l)) return ["Whenever you cast a spell, if the amount of mana spent to cast that spell is greater than this creature's power or toughness, put a +1/+1 counter on this creature."];
  // Intrépidité (702.125a) : réduction du coût du sort lui-même (lue par `selfCost`).
  if (/^undaunted$/i.test(l)) return ["This spell costs {1} less to cast for each opponent."];
  // Provocation (702.39a).
  if (/^provoke$/i.test(l)) return ["Whenever this creature attacks, you may have target creature defending player controls untap and block this creature this combat if able."];
  // Champion (702.72a) : exiler un autre permanent du type à l'arrivée (sinon sacrifier), rendu en quittant le champ de bataille.
  if ((m = /^champion an? (.+)$/i.exec(l))) {
    return [`When this creature enters, sacrifice it unless you exile another ${m[1]!} you control.`, "When this creature leaves the battlefield, return the exiled card to the battlefield under its owner's control."];
  }
  if (/^battle cry$/i.test(l)) return ["Whenever this creature attacks, each other attacking creature gets +1/+0 until end of turn."];
  if ((m = /^afflict (\d+)$/i.exec(l))) return [`Whenever this creature becomes blocked, defending player loses ${m[1]!} life.`];
  if (/^dethrone$/i.test(l)) return ["Whenever this creature attacks the player with the most life or tied for most life, put a +1/+1 counter on this creature."];
  if (/^evolve$/i.test(l)) return ["Whenever a creature you control enters, if that creature has greater power or toughness than this creature, put a +1/+1 counter on this creature."];
  if (/^training$/i.test(l)) return ["Whenever this creature attacks with another creature with greater power, put a +1/+1 counter on this creature."];
  if ((m = /^bloodthirst (\d+)$/i.exec(l))) return [`If an opponent was dealt damage this turn, this creature enters with ${counters(n(m[1]!), "+1/+1")} on it.`];
  // 702.54b : « Bloodthirst X » : autant de marqueurs que de blessures subies par vos adversaires ce tour.
  if (/^bloodthirst x$/i.test(l)) return ["This creature enters with X +1/+1 counters on it, where X is the total damage your opponents have been dealt this turn."];
  // Frénésie (702.68a), venimeux (702.70a), absorption (702.64a).
  if ((m = /^frenzy (\d+)$/i.exec(l))) return [`Whenever this creature attacks and isn't blocked, it gets +${m[1]!}/+0 until end of turn.`];
  if ((m = /^poisonous (\d+)$/i.exec(l))) return [`Whenever this creature deals combat damage to a player, that player gets ${counters(n(m[1]!), "poison")}.`];
  if ((m = /^absorb (\d+)$/i.exec(l))) return [`If a source would deal damage to this creature, prevent ${m[1]!} of that damage.`];
  if ((m = /^outlast ((?:\{[^}]+\})+)$/i.exec(l))) return [`${m[1]!}, {T}: Put a +1/+1 counter on this creature. Activate only as a sorcery.`];
  if ((m = /^scavenge ((?:\{[^}]+\})+)$/i.exec(l))) {
    return [`${m[1]!}, Exile this card from your graveyard: Put a number of +1/+1 counters equal to this card's power on target creature. Activate only as a sorcery.`];
  }
  // Mobilisation (702.181a) : jetons Guerrier 1/1 rouges engagés et attaquants, sacrifiés à l'étape de fin suivante.
  if ((m = /^mobilize (\w+)$/i.exec(l)) && Number.isInteger(n(m[1]!)) && n(m[1]!) > 0) {
    const k = n(m[1]!);
    return [k === 1 ? "Whenever this creature attacks, create a 1/1 red Warrior creature token that's tapped and attacking. Sacrifice it at the beginning of the next end step." : `Whenever this creature attacks, create ${words(k)} 1/1 red Warrior creature tokens that are tapped and attacking. Sacrifice them at the beginning of the next end step.`];
  }
  // Avenger of the Fallen : « Mobilize X, where X is … » (X lu à la résolution) ; Fumiko : « ~ has bushido X, where X is … » (702.45a) ; Kodama : « ~ has soulshift X, … » (702.46a).
  if ((m = /^(?:[A-Z][\w'’-]*(?: [\w'’-]+)* has )?(mobilize|bushido|soulshift) X, where X is ([^.,"]+)$/i.exec(l)) && !/^(?:enchanted|equipped|each|this) | you control has /i.test(l)) {
    const mot = m[1]!.toLowerCase();
    if (mot === "mobilize") return [`Whenever this creature attacks, create X 1/1 red Warrior creature tokens that are tapped and attacking, where X is ${m[2]!}. Sacrifice them at the beginning of the next end step.`];
    if (mot === "bushido") return [`Whenever this creature blocks or becomes blocked, it gets +X/+X until end of turn, where X is ${m[2]!}.`];
    return [`When this creature dies, you may return target Spirit card with mana value X or less from your graveyard to your hand, where X is ${m[2]!}.`];
  }
  // Infantry Shield : « Equipped creature has menace and mobilize X, where X is its power » : une capacité donnée entre guillemets.
  if ((m = /^((?:equipped|enchanted) creature has [\w ,]+?),? and mobilize X, where X is its power$/i.exec(l))) {
    return [`${m[1]!} and "Whenever this creature attacks, create X 1/1 red Warrior creature tokens that are tapped and attacking, where X is this creature's power. Sacrifice them at the beginning of the next end step."`];
  }
  // Renfort (702.165a) : les capacités qui suivent la ligne sont données à une autre créature ciblée (effet `backupGrant`).
  if ((m = /^backup (\w+)$/i.exec(l)) && Number.isInteger(n(m[1]!)) && n(m[1]!) > 0) {
    return [`When this creature enters, put ${counters(n(m[1]!), "+1/+1")} on target creature. If that's another creature, it gains the following abilities until end of turn.`];
  }
  // Ingestion (702.115a).
  if (/^ingest$/i.test(l)) return ["Whenever this creature deals combat damage to a player, that player exiles the top card of their library."];
  // Mêlée (702.121a).
  if (/^melee$/i.test(l)) return ["Whenever this creature attacks, it gets +1/+1 until end of turn for each opponent you attacked with a creature this combat."];
  // Pour Mirrodin ! (702.163a).
  if (/^job select$/i.test(l)) return ["When this Equipment enters, create a 1/1 colorless Hero creature token, then attach this Equipment to it."];
  if (/^for mirrodin!$/i.test(l)) return ["When this Equipment enters, create a 2/2 red Rebel creature token, then attach this Equipment to it."];
  if ((m = /^reinforce (\w+)\s*[—-]\s*((?:\{[^}]+\})+)$/i.exec(l))) {
    return [`${m[2]!}, Discard this card: Put ${/^x$/i.test(m[1]!) ? "X +1/+1 counters" : counters(n(m[1]!), "+1/+1")} on target creature.`];
  }
  // « Flying, firebending 2 », « Trample; rampage 1 » : dans une liste, seuls les mots-clés définis par leur rappel sont remplacés.
  // Un point-virgule (vieux textes : « Flying; flanking ») sépare comme une virgule.
  const parts = l.split(/[;,]\s*/);
  if (parts.length > 1 && parts.every((p) => /^[a-z]+(?: [a-z]+)?(?: \d+)?$|^protection from [a-z]+$/i.test(p))) {
    const lus = parts.map((p) => keywordReminderLines(p));
    if (lus.some((x) => x)) return [...(lus.every((x) => x) ? [] : [parts.filter((_, i) => !lus[i]).join(", ")]), ...lus.flatMap((x) => x ?? [])];
    if (/;/.test(l) && parts.some((p) => /^(?:flanking|bushido \d+|exalted|prowess)$/i.test(p))) return [parts.join(", ")];
  }
  return null;
}

/** Le texte d'une carte, chaque mot-clé défini par son rappel remplacé par ce rappel (voir `keywordReminderLines`). */
export function expandKeywordReminders(text: string): string {
  return text.split("\n").flatMap((l) => keywordReminderLines(l) ?? [l]).join("\n");
}

/**
 * Mot de capacité (« Venom Blast — », « Cosmic Awareness — », « Landfall — ») : un simple mot d'ambiance, sans effet de jeu.
 * Retire le préfixe quand ce qui suit est une capacité (déclencheur, statique, effet ou capacité activée : « Blind Betrayal — Sacrifice … : »).
 * Magnus the Red : « Blade of ~ — » : le nom de la carte peut être dans le mot d'ambiance.
 * Jamais « Revolt — » devant autre chose qu'une capacité déclenchée (Narnam Renegade, lu par statics.ts) ni « Choose one — », ni un mot-clé suivi d'un coût (Exhaust, Power-up, Boast, Forecast, Max speed).
 */
export function stripAbilityWord(line: string): string {
  // Converge (Prismatic Ending, Arcane Omens…) : mot de capacité devant n'importe quel effet (« Target … », « Return up to X … », « Gain control … »).
  const converge = /^\s*(?:Converge|Fathomless descent|Domain) — (?=\S)/.exec(line);
  if (converge) return line.slice(converge[0].length);
  const m = /^\s*(?!Revolt — (?!When|Whenever|At)\b)(?![IVX]+(?:, [IVX]+)* — )(?!(?:At|If|When|Whenever)\b[^—]*,)(?!(?:Exhaust|Power-up|Boast|Forecast|Max [Ss]peed) — (?:\{|Sacrifice|Exile|Discard|Pay|Tap|Remove))(?:[A-Z][A-Za-zÀ-ſ0-9'.!-]*|~|\d[\d,]*(?= [A-Z]))(?:,? (?:[A-Za-zÀ-ſ'.!?-]+|~))*(?: \d+)? — (?=(?:When|Whenever|At|If|As long as|Artifacts?|Creatures?|Other|Each|You may|Search your|Equipped creature|Enchanted creature|Whenever|The first time you flip)\b|~ |(?:\{[^}]+\}|Sacrifice|Exile|Discard|Pay|Tap|Remove)[^.:"—]{0,80}: )/.exec(line);
  return m ? line.slice(m[0].length) : line;
}

/** Les conditions d'un coût supplémentaire facultatif payé (`ifExtra`). */
export const COND_EXTRA = "(?:(?:this spell's|~'s|its|her|his) additional cost was paid|evidence was collected|an? [a-z]+ was beheld|you revealed an? [a-z]+ card or controlled an? [a-z]+ as you cast (?:this spell|~)|(?:this spell|~) was cast using teamwork)";

/**
 * Spare Dagger, Dire Blunderbuss : « Equipped creature gets +1/+0 and has "Whenever this creature attacks, you may sacrifice Spare Dagger. When you do, this creature deals …" » :
 * la capacité donnée nomme l'équipement (201.5a), elle se lit donc comme une capacité de l'équipement sur « equipped creature » (« it » : la créature).
 * Rend la ligne sans la capacité, puis la capacité ; `null` si elle ne parle que de la créature (elle lui est alors donnée telle quelle, 613.1f).
 * `meme` : même sans ce nom, quand la ligne entière n'est pas lue comme un don (« Equipped creature is a Shaman in addition to … and has "…" »).
 */
export function capaciteNommantLEquipement(ligne: string, cardName: string, meme = false): [string, string] | null {
  // Trickster's Talisman : « Invoke Duplicity — Equipped creature gets … » (207.2c : le mot de capacité n'a pas de sens de règle).
  const m = /^(?:[A-Z][A-Za-z' ]+ — )?(Equipped creature .+?)(?: and(?: has)?|,) "((?:When|Whenever|At) this creature .+?)\.?"\.?$/.exec(ligne.trim());
  if (!m || (!meme && (!cardName || !m[2]!.includes(cardName)))) return null;
  return [`${m[1]!}.`, `${m[2]!.replace(/ this creature/, " equipped creature").replace(/^(Whenever equipped creature attacks, .*)\bthis creature (?=deals )/i, "$1it ")}.`];
}

/** Un nombre écrit en lettres ou en chiffres (groupe capturant). Ici, dans un module sans dépendance : lu au chargement de plusieurs lecteurs. */
export const NUM = "(a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|x|\\d+)";

/** Un nom de joueur écrit dans le texte d'une capacité donnée : sans la ponctuation qui couperait la phrase. */
export const nomDansUnTexte = (nom: string): string => nom.replace(/[«».,;:"“”\n]/g, "").trim();
