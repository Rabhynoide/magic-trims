/** Lecture des filtres de permanents et des listes de types (« creature or land you control »). */
import { KEYWORD_HELP } from "./effects-support.js";
import type { Amount, DigPick, PermanentFilter, TargetSpec } from "./effects-types.js";
import { libelleLien, lireLienDeBlocage } from "./face-a-face.js";
import { libelleSeuil } from "./effects-types-filtres.js";
import { TOUS_LES_TYPES } from "./motifs-phrases.js";
import { RE_EPHEMERE_RITUEL_MIN } from "./motifs-types.js";
import { isCreatureSubtype } from "./statics-couts.js";

const NUMBERS: Record<string, number> = {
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
  // Nombres en lettres jusqu'à vingt (« create twenty 1/1 … tokens », « mills thirteen cards »).
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
};

/** Les marqueurs qui se posent par « put N <marqueur> counters » : ±1/±1 et marqueurs de mot-clé (layers.ts). */
/** Tout nom de marqueur à un mot (« oil », « time », « depletion »…) ou un bonus ±N/±N ; les marqueurs de mot-clé à deux mots sont listés. */
export const COUNTER_KIND_WORDS = "\\+\\d+/\\+\\d+|-\\d+/-\\d+|first strike|double strike|[a-z]+";


const CARD_TYPE_WORD = "(?:legendary |nonland |basic |noncreature )?(?:artifact|creature|enchantment|land|instant|sorcery|planeswalker|permanent|battle|nonland)";

/** « artifact », « creature or land », « artifact, creature, or land » */
export const CARD_TYPE_LIST = `(${CARD_TYPE_WORD}(?:(?:,| or|, or) ${CARD_TYPE_WORD})*)`;

export const cardTypeList = (text: string) =>
  text
    .toLowerCase()
    .split(/,? or |, /)
    .map((t) => t.trim())
    .filter(Boolean);

/** La ligne de type correspond-elle à l'un des types (« permanent », « nonland », « legendary creature ») ? */
export function typeLineMatches(typeLine: string, types: string[]): boolean {
  const line = typeLine.toLowerCase();
  return (
    types.length === 0 ||
    types.some((t) =>
      t.split(" ").every((w) =>
        w === "permanent"
          ? !RE_EPHEMERE_RITUEL_MIN.test(line)
          : w.startsWith("non")
            ? !new RegExp(`\\b${w.replace(/^non-?/, "")}\\b`).test(line) && !(line.includes(TOUS_LES_TYPES) && isCreatureSubtype(w.replace(/^non-?/, "")))
            : new RegExp(`\\b${w}\\b`).test(line) || (line.includes(TOUS_LES_TYPES) && !/^(?:historic|token|card|spell)$/.test(w) && isCreatureSubtype(w)),
      ),
    )
  );
}

export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Les phrases qui suivent « look at the top N cards of your library » : des prises facultatives
 * (« You may reveal an artifact card from among them and put it into your hand »), puis « Put the rest … ».
 */
export function parseDigPicks(next: string[], oneOfAny = false): { picks: DigPick[]; rest: "bottom" | "graveyard" | "hand"; used: number; randomOrder?: boolean } | null {
  // Kinnan, Bonder Prodigy : « a non-Human creature card » (sous-type exclu).
  const WORD = "(?:legendary |nonland |basic |noncreature |non-[a-z]+ )?[a-z-]+";
  const LIST = `(${WORD}(?:(?:,| or|, or) ${WORD})*)`;
  // Sylvan Messenger : « Put all Elf cards revealed this way into your hand and the rest on the bottom of your library in any order. »
  // Animist's Awakening : « Put all land cards from among them onto the battlefield tapped and the rest on the bottom of your library in a random order. »
  const all = new RegExp(`^put all ${LIST} cards (?:revealed this way|from among them) (into your hand|onto the battlefield( tapped)?) and the rest (on the bottom of your library in (?:a random|any) order|into your graveyard|into your hand)\\.?$`, "i").exec(next[0] ?? "");
  // Your Fate Is Thrice Sealed : « Put all land cards revealed this way onto the battlefield and the rest into your hand. »
  if (all && !(/hand/i.test(all[2]!) && /hand/i.test(all[4]!))) return { picks: [{ types: cardTypeList(all[1]!), to: /hand/i.test(all[2]!) ? "hand" : "battlefield", ...(all[3] ? { tapped: true } : {}), all: true }], rest: /graveyard/i.test(all[4]!) ? "graveyard" : /hand/i.test(all[4]!) ? "hand" : "bottom", used: 1, ...(/random/i.test(all[4]!) ? { randomOrder: true } : {}) };
  // Gishath : « Put any number of Dinosaur creature cards from among them onto the battlefield and the rest on the bottom of your library in a random order. »
  const anyNumber = /^put any number of ([A-Z][a-z]+ )?creature cards from among them onto the battlefield and the rest on the bottom of your library in a random order\.?$/i.exec(next[0] ?? "");
  if (anyNumber) return { picks: [{ types: ["creature"], to: "battlefield", any: true, ...(anyNumber[1] ? { subtype: anyNumber[1].trim() } : {}) }], rest: "bottom", used: 1, randomOrder: true };
  // Fomori Vault : « Put one of those cards into your hand and the rest on the bottom of your library in a random order. »
  const oneOf = !oneOfAny ? null : /^put one of (?:them|those cards) into your hand and the rest on the bottom of your library in (a random|any) order\.?$/i.exec(next[0] ?? "");
  if (oneOf) return { picks: [{ types: [], to: "hand" }], rest: "bottom", used: 1, ...(/random/i.test(oneOf[1]!) ? { randomOrder: true } : {}) };
  const picks: DigPick[] = [];
  let i = 0;
  for (; i < next.length; i++) {
    const s = next[i]!.replace(/\.$/, "");
    if (/^you may cast a spell from among them without paying its mana cost$/i.test(s)) {
      picks.push({ types: [], to: "cast" });
      continue;
    }
    // Kaalia, Zenith Seeker : « You may reveal an Angel card, a Demon card, and/or a Dragon card from among them and put them into your hand » (au plus une carte de chaque sous-type) ;
    // Harper Recruiter : « a Cleric card, a Rogue card, a Warrior card, and/or a Wizard card … and put those cards into your hand ».
    const subtypeEach = /^[Yy]ou may reveal (an? [A-Z][a-z]+ card(?:, an? [A-Z][a-z]+ card)+,? and\/or an? [A-Z][a-z]+ card) from among them and put (?:them|those cards) into your hand$/.exec(s);
    if (subtypeEach) {
      for (const sub of subtypeEach[1]!.split(/,? and\/or |, /).map((x) => x.replace(/^an? | card$/g, ""))) picks.push({ types: [], subtype: sub, to: "hand" });
      continue;
    }
    // Tazri, Beacon of Unity : « You may reveal up to two Cleric, Rogue, Warrior, Wizard, and/or Ally cards from among them and put them into your hand » (chacune de l'un de ces sous-types).
    const upToSubs = /^[Yy]ou may reveal up to (two|three) ((?:[A-Z][a-z]+, )+(?:and\/or |or )[A-Z][a-z]+) cards from among them and put them into your hand$/.exec(s);
    if (upToSubs) {
      const subs = upToSubs[2]!.split(/, (?:and\/or |or )?/);
      for (let k = 0; k < (upToSubs[1] === "two" ? 2 : 3); k++) picks.push({ types: [], subtypes: subs, to: "hand" });
      continue;
    }
    // Acclaimed Contender : « You may reveal a Knight, Aura, Equipment, or legendary artifact card from among them and put it into your hand » (l'un ou l'autre : sous-types et types mêlés).
    const mixed = /^[Yy]ou may reveal an? ((?:(?:[A-Z][a-z]+|legendary [a-z]+|[a-z]+), )+or (?:[A-Z][a-z]+|legendary [a-z]+|[a-z]+)) card from among them and put it into your hand$/.exec(s);
    if (mixed) {
      const entries = mixed[1]!.split(/, (?:or )?/);
      if (entries.every((e) => /^[A-Z][a-z]+$/.test(e) || /^(?:legendary )?(?:artifact|creature|enchantment|land|instant|sorcery|planeswalker|battle)$/.test(e)) && entries.some((e) => /^[A-Z]/.test(e))) {
        picks.push({ types: [], anyOf: entries, to: "hand" });
        continue;
      }
    }
    // Deploy the Gatewatch : « Put up to two planeswalker cards from among them onto the battlefield. » (autant de prises « up to one »).
    // Kruphix's Insight : « Put up to three enchantment cards from among them into your hand and the rest of the revealed cards into your graveyard. »
    const several = new RegExp(`^(?:you may )?put up to (two|three) ${LIST} cards from among them (into your hand|onto the battlefield( tapped)?)(?: and the rest(?: of the revealed cards)? (into your graveyard|on the bottom of your library in (?:a random|any) order))?$`, "i").exec(s);
    if (several) {
      const n = several[1]!.toLowerCase() === "two" ? 2 : 3;
      for (let k = 0; k < n; k++) picks.push({ types: cardTypeList(several[2]!), to: /hand/i.test(several[3]!) ? "hand" : "battlefield", ...(several[4] ? { tapped: true } : {}) });
      if (several[5]) return { picks, rest: /graveyard/i.test(several[5]) ? "graveyard" : "bottom", used: i + 1, ...(/random/i.test(several[5]) ? { randomOrder: true } : {}) };
      continue;
    }
    // « You may put up to one land card from among them onto the battlefield tapped and up to one Elf card from among them into your hand » (Bounty of Skemfar)
    const clauses = s.split(/ and (?=up to one )/i);
    const found: DigPick[] = [];
    for (const [c, clause] of clauses.entries()) {
      // Ureni : « a Dragon creature card » ; The Sword of Kahless : « a Klingon or Warrior creature card » (sous-types, l'un ou l'autre) ;
      // Mayael the Anima : « with power 5 or greater » ; Arthur, Marigold Knight : « onto the battlefield tapped and attacking ».
      const clauseRe = (sub: string) => new RegExp(
        `^${c === 0 ? "you may (?:reveal|put) " : ""}(?:an?|up to one) (${sub})${LIST} card(?: with mana value (\\d+) or less| with power (\\d+) or greater)? from among them (?:and put (?:it|that card) )?(into your hand|onto the battlefield( tapped)?( and attacking)?)(?: with an? ([a-z+/0-9-]+) counter on it)?$`,
        "i",
      );
      // D'abord sans sous-type (« a nonland permanent card »), puis avec (« a Dragon creature card »).
      const m = clauseRe("").exec(clause) ?? clauseRe("(?:[A-Z][a-z]+)(?: or [A-Z][a-z]+)* ").exec(clause);
      const subs = m?.[1] ? m[1].trim().split(" or ") : undefined;
      if (!m || (subs && subs.some((w) => !/^[A-Z]/.test(w) || CARD_TYPES.includes(w.toLowerCase()) || /^(?:Legendary|Basic|Nonland|Noncreature)$/.test(w))) || (m[7] && !m[6])) {
        found.length = 0;
        break;
      }
      found.push({
        // Ancient Stirrings : « a colorless card » (une couleur, pas un type de carte).
        ...(/^colorless$/i.test(m[2]!) ? { types: [], colorless: true } : { types: cardTypeList(m[2]!) }),
        to: /hand/i.test(m[5]!) ? "hand" : "battlefield",
        ...(m[6] ? { tapped: true } : {}),
        ...(m[7] ? { attacking: true } : {}),
        ...(m[8] ? { counter: m[8].toLowerCase() } : {}),
        ...(m[3] ? { maxMv: parseInt(m[3], 10) } : {}),
        ...(m[4] ? { minPower: parseInt(m[4], 10) } : {}),
        ...(subs ? (subs.length === 1 ? { subtype: subs[0]! } : { subtypes: subs }) : {}),
      });
    }
    if (found.length === 0) break;
    picks.push(...found);
  }
  // Ancient Stirrings : « Then put the rest … » ; Loot, Exuberant Explorer : « Put the rest on the bottom in a random order ».
  const rest = /^(?:then )?put the rest (on the bottom(?: of your library)? in (?:a random|any) order|into your graveyard)\.?$/i.exec(next[i] ?? "");
  if (picks.length === 0 || !rest) return null;
  return { picks, rest: /graveyard/i.test(rest[1]!) ? "graveyard" : "bottom", used: i + 1, ...(/random/i.test(rest[1]!) ? { randomOrder: true } : {}) };
}

export function amount(word: string): Amount {
  const w = word.toLowerCase();
  if (w === "x") return "X";
  return NUMBERS[w] ?? parseInt(w, 10);
}

export const COLORS: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G" };

export const CARD_TYPES = ["artifact", "battle", "creature", "enchantment", "land", "planeswalker"];

/** Phrases sans effet de jeu à appliquer (rappels, précisions). */
export const HARMLESS = [/^[a-z]+ offering\.?$/i, /^dredge \d+\.?$/i, /^reinforce \w+\s*[—–-]\s*(?:\{[^}]+\})+\.?$/i, /^bargain\.?$/i, /^cipher\.?$/i, /^devoid\.?$/i, /^compleated\.?$/i, /^changeling\.?$/i, /^rebound\.?$/i, /^improvise\.?$/i, /^delve\.?$/i, /^retrace\.?$/i, /^casualty (?:\d+|X)\.?$/i, /^replicate (?:\{[^}]+\})+\.?$/i, /^replicate\s*[—–-]\s*tap an untapped [A-Za-z -]+?(?: you control)?\.?$/i, /^conspire\.?$/i, /^transmute (?:\{[^}]+\})+\.?$/i, /^jump-start\.?$/i, /^convoke\.?$/i, /^split second\.?$/i, /^flashback (?:\{[^}]+\})+\.?$/i, /^harmonize (?:\{[^}]+\})+\.?$/i, /^foretell (?:\{[^}]+\})+\.?$/i, /^plot (?:\{[^}]+\})+\.?$/i, /^aftermath\.?$/i, /^fuse\.?$/i, /^miracle (?:\{[^}]+\})+\.?$/i, /^assist\.?$/i, /^splice onto arcane (?:\{[^}]+\})+\.?$/i, /^cycling (?:\{[^}]+\})+\.?$/i, /^(?:basic land|[a-z]+)cycling (?:\{[^}]+\})+\.?$/i, /^kicker (?:\{[^}]+\})+\.?$/i, /^kicker (?:\{[^}]+\})+ and\/or (?:\{[^}]+\})+\.?$/i, /^multikicker (?:\{[^}]+\})+\.?$/i, /^buyback (?:\{[^}]+\})+\.?$/i, /^buyback\s*[—–-]\s*sacrifice (?:a|an) [A-Za-z -]+\.?$/i, /^buyback\s*[—–-]\s*(?:(?:discard (?:a|two|three) cards?(?: at random)?|pay \d+ life|sacrifice (?:two|three|four) [A-Za-z ]+?)(?:, )?)+\.?$/i, /^madness (?:\{[^}]+\})+\.?$/i, /^madness\s*[—–-]\s*(?:\{[^}]+\})+, pay \d+ life\.?$/i, /^blitz\s*[—–-]\s*(?:\{[^}]+\})+, discard a card\.?$/i, /^you may cast (?:~|this card) from your graveyard using its blitz ability\.?$/i, /^(?:dash|blitz|spectacle|surge|mutate|emerge|prowl|sneak|mayhem|freerunning|web-slinging) (?:\{[^}]+\})+\.?$/i, /^freerunning\s*[—–]\s*return an? \w+ creature you control to its owner's hand\.?$/i, /^escape\s*[—–-]\s*(?:\{[^}]+\})+, exile \w+ other cards from your graveyard\.?$/i, /^kicker\s*[—–-]\s*(?:sacrifice (?:a|an) [A-Za-z -]+|tap an untapped [A-Za-z -]+?(?: you control)?)\.?$/i, /^kicker\s*[—–-]\s*(?:(?:\{[^}]+\})+, )?(?:sacrifice (?:a|an|two|three|four) [A-Za-z -]+|pay \d+ life|return an? [a-z]+ you control to its owner's hand)\.?$/i, /^suspend \d+\s*[—–-]\s*(?:\{[^}]+\})+\.?$/i, /^suspend X\s*[—–-]\s*(?:\{[^}]+\})+\.? X can't be 0\.?$/i, /^cascade(?:, cascade)*\.?$/i, /^~ can't be countered\.?$/i, /^round up each time\.?$/i];

/**
 * « creature », « nonland permanent an opponent controls », « artifact or
 * enchantment », « attacking creature »… ; `null` si le texte n'est pas compris.
 */
const IRREGULAR_SUBTYPES: Record<string, string> = { Elves: "Elf", Dwarves: "Dwarf", Wolves: "Wolf", Werewolves: "Werewolf", Octopuses: "Octopus", Heroes: "Hero", Kavus: "Kavu", Caribous: "Caribou", Lammasus: "Lammasu", Mice: "Mouse", Oxen: "Ox", Fungi: "Fungus" };

/** Mots de liaison qui portent une majuscule en début de phrase : jamais un sous-type (205.3). */
const PAS_UN_SOUS_TYPE = /^(?:the|that|then|it|they|those|these|this|all|each|every|only|both|instead|if|when|until|non[a-z]+|multicolored|monocolored|snow)$/i;

/** « Elves » → « Elf », « Zombies » → « Zombie », « Sphinxes » → « Sphinx ». */
export function singularSubtypeName(word: string): string {
  if (IRREGULAR_SUBTYPES[word]) return IRREGULAR_SUBTYPES[word]!;
  // Locus, Octopus, Fungus : le « s » final n'est pas un pluriel.
  if (/us$/.test(word)) return word;
  // « Nautiluses », « Walruses ».
  if (/uses$/.test(word)) return word.slice(0, -2);
  // « Allies » → « Ally », « Harpies » → « Harpy » ; Zombie et Faerie sont les seuls sous-types en « -ie ».
  if (/ies$/.test(word) && !/^(?:Zombies|Faeries)$/i.test(word)) return `${word.slice(0, -3)}y`;
  if (/(x|ch|sh)es$/.test(word)) return word.slice(0, -2);
  return /s$/.test(word) && !/ss$/.test(word) ? word.slice(0, -1) : word;
}

/**
 * Sous-types qui ne sont pas des types de créature (205.3g à 205.3i) : « for each Shrine you control » compte des
 * enchantements, « Locus » des terrains, « Bobblehead » des artefacts (et non des créatures de ce type).
 */
const NONCREATURE_SUBTYPES: Record<string, "artifact" | "enchantment" | "land"> = {
  ...Object.fromEntries(["Equipment", "Treasure", "Food", "Clue", "Blood", "Gold", "Map", "Powerstone", "Junk", "Incubator", "Bobblehead", "Fortification", "Contraption", "Attraction", "Lander", "Spacecraft", "Mutagen", "Vibranium", "Book", "Infinity", "Stone"].map((s) => [s, "artifact" as const])),
  ...Object.fromEntries(["Aura", "Shrine", "Saga", "Class", "Case", "Curse", "Room", "Rune", "Background", "Role", "Cartouche", "Shard", "Plan"].map((s) => [s, "enchantment" as const])),
  ...Object.fromEntries(["Locus", "Gate", "Desert", "Lair", "Mine", "Tower", "Cave", "Sphere", "Town", "Planet"].map((s) => [s, "land" as const])),
};

function parsePermanentFilterCore(text: string): PermanentFilter | null {
  // Thelonite Druid : « Forests you control » (les types de créature au pluriel se lisent plus bas).
  text = text.replace(/^(Island|Swamp|Mountain|Forest)s(?= |$)/, "$1");
  // Hauntwoods Shrieker : « face-down permanent » ; Whisperwood Elemental : « face-up nontoken creatures you control » (708).
  const face = /^(face-down|face-up) (.+)$/i.exec(text.trim());
  if (face) {
    const inner = parsePermanentFilter(face[2]!);
    if (inner && inner.faceDown === undefined) return { ...inner, faceDown: face[1]!.toLowerCase() === "face-down" };
  }
  // Sheoldred's Edict : « nontoken creature », « creature token » (jeton ou carte, en plus du type).
  const tokenWord = /^(?:(nontoken) (.+)|((?:artifact |creature |enchantment |land )?(?:creature|artifact|enchantment|land)) token)$/i.exec(text.trim());
  if (tokenWord && !/\b(?:that|with|named|you control)\b/i.test(text)) {
    const inner = parsePermanentFilter(tokenWord[1] ? tokenWord[2]! : tokenWord[3]!);
    if (inner && !inner.nontoken && !inner.token) return { ...inner, ...(tokenWord[1] ? { nontoken: true } : { token: true }) };
  }
  // Valley Floodcaller : « Birds, Frogs, Otters, and Rats you control » (liste de types de créature au pluriel).
  const list = /^([A-Z][a-z]+s(?:, (?:and )?[A-Z][a-z]+s)+|[A-Z][a-z]+s,? and [A-Z][a-z]+s)( you control)?$/.exec(text.trim());
  // Boom Scholar : « Creatures and Vehicles you control » (un type de carte dans la liste n'est pas un sous-type).
  if (list && /\b(?:Artifact|Creature|Enchantment|Land|Planeswalker|Permanent)s\b/.test(list[1]!)) {
    const choix = list[1]!.split(/,\s*(?:and )?|\s+and\s+/).map((mot) => (CARD_TYPES.includes(mot.toLowerCase().slice(0, -1)) ? parsePermanentFilter(mot.toLowerCase()) : { types: [], notTypes: [], subtype: singularSubtypeName(mot) }));
    return choix.every((x) => x !== null) ? { types: [], notTypes: [], ...(list[2] ? { controller: "you" as const } : {}), anyOf: choix as PermanentFilter[] } : null;
  }
  if (list) {
    return { types: ["creature"], notTypes: [], ...(list[2] ? { controller: "you" as const } : {}), anySubtype: list[1]!.split(/,\s*(?:and )?|\s+and\s+/).map(singularSubtypeName) };
  }
  // Un type de créature (« Elemental you control », « Plant creatures you control », « Elves you control », « attacking Elf you control », « nontoken Elf »).
  const sub = /^((?:(?:attacking or blocking|attacking|blocking|tapped|untapped|nontoken|token) )*)(Time Lords?|Eldrazi Spawn|Eldrazi Scions?|Assembly-Workers?|[A-Z][a-z]+)( creatures?)?( you control| an opponent controls| your opponents control| you don't control)?$/.exec(text.trim());
  if (sub && !/^(Artifact|Battle|Creature|Enchantment|Land|Planeswalker|Permanent|Legendary|Basic|Plains|Island|Swamp|Mountain|Forest|Token|Nonland|Noncreature|Other|Attacking|Blocking|Tapped|Untapped|Vehicle|Enchanted|Equipped)s?$/.test(sub[2]!)) {
    const name = singularSubtypeName(sub[2]!);
    const kind = sub[3] ? undefined : NONCREATURE_SUBTYPES[name];
    const base = parsePermanentFilter(`${kind ?? "creature"}${sub[4] ?? ""}`);
    if (!base) return null;
    const out: PermanentFilter = { ...base, subtype: name };
    for (const w of sub[1]!.trim().replace(/attacking or blocking/, "attackingOrBlocking").split(/\s+/).filter(Boolean)) {
      if (w === "nontoken") out.nontoken = true;
      else if (w === "token") out.token = true;
      else out.state = w as PermanentFilter["state"];
    }
    return out;
  }
  // « non-Elf creature », « non-Elf creatures you control », « non-Aura enchantment » (Zur), « non-Equipment artifact » : un sous-type exclu ;
  // The Caves of Androzani, City of Death : « non-Saga permanent », « non-Saga token you control ».
  // Battle at the Helvault : « non-Saga, nonland permanent ».
  const nonSub = /^[Nn]on-?([A-Z][a-z]+),? ((?:non[a-z]+ )?(?:creatures?|enchantments?|artifacts?|lands?|permanents?|tokens?))( you control| an opponent controls| your opponents control| you don't control)?$/.exec(text.trim());
  if (nonSub && !/^(Artifact|Battle|Creature|Enchantment|Land|Planeswalker|Legendary|Basic|Token)$/.test(nonSub[1]!)) {
    const base = parsePermanentFilter(`${nonSub[2]!.replace(/s$/, "")}${nonSub[3] ?? ""}`);
    return base ? { ...base, notSubtype: nonSub[1]! } : null;
  }
  let t = text.trim().toLowerCase();
  // « creature you control with flying », « creatures you control with a +1/+1 counter on it » : le contrôleur passe en fin (« creature with flying you control »).
  t = t.replace(/^(.+?) (you control|an opponent controls|your opponents control|you don't control|each opponent controls) (with(?:out)? .+|of the chosen (?:creature )?type)$/, (all: string, a: string, ctrl: string, w: string) => (thresholdOf(text.trim().slice(a.length + ctrl.length + 2), w) ? all : `${a} ${w} ${ctrl}`));
  const filter: PermanentFilter = { types: [], notTypes: [] };
  // Scourglass : « permanents except for artifacts and lands ».
  const except = /^permanents except for ((?:artifact|creature|enchantment|land|planeswalker|battle)s)(?:,? and ((?:artifact|creature|enchantment|land|planeswalker|battle)s))?$/.exec(t);
  if (except) {
    filter.notTypes = [except[1]!.replace(/s$/, ""), ...(except[2] ? [except[2].replace(/s$/, "")] : [])];
    return filter;
  }
  const total = / with total power and toughness (\d+) or less$/.exec(t);
  if (total) {
    filter.maxTotalPT = parseInt(total[1]!, 10);
    t = t.slice(0, total.index);
  }
  // « nonland permanents that aren't legendary » (Urza's Ruinous Blast), « creatures that are legendary ».
  const quality = / that (are|aren't|are not) (legendary|tapped|untapped)$/.exec(t);
  if (quality) {
    t = t.slice(0, quality.index);
    const negated = quality[1] !== "are";
    if (quality[2] === "legendary") {
      if (negated) filter.notTypes.push("legendary");
      else filter.legendary = true;
    } else filter.state = (negated ? (quality[2] === "tapped" ? "untapped" : "tapped") : quality[2]) as PermanentFilter["state"];
  }
  if (/ you own but don't control$/.test(t)) {
    t = t.replace(/ you own but don't control$/, "");
    filter.owner = "you";
    filter.controller = "notYou";
  }
  // Kothophed, Soul Hoarder : « a permanent owned by another player », « a permanent an opponent owns », « a creature you don't own ».
  const proprietaire = / (owned by (?:another player|an opponent)|an opponent owns|you don't own)$/.exec(t);
  if (proprietaire) {
    t = t.slice(0, proprietaire.index);
    filter.owner = /opponent/.test(proprietaire[1]!) ? "opponent" : "notYou";
  }
  // Aminatou, the Fateshifter : « another target permanent you own » (qu'on le contrôle ou non).
  if (/ you own$/.test(t)) {
    t = t.replace(/ you own$/, "");
    filter.owner = "you";
  }
  if (/ defending player controls$/.test(t)) {
    t = t.replace(/ defending player controls$/, "");
    filter.controller = "notYou";
    filter.defendingPlayer = true;
  }
  const mvLands = / with mana value less than or equal to the number of lands you control$/.exec(t);
  if (mvLands) {
    filter.maxManaValueLands = true;
    t = t.slice(0, mvLands.index);
  }
  // Seuil variable (« with mana value less than or equal to that spell's mana value ») : la quantité est lue par la brique commune,
  // dans la casse d'origine (« the number of Islands you control » : sous-type).
  // The Trickster-God's Heist : « nonbasic, noncreature permanent ».
  if (/^nonbasic, /i.test(text.trim())) {
    const reste = parsePermanentFilter(text.trim().replace(/^nonbasic, /i, ""));
    return reste && { ...reste, notTypes: [...reste.notTypes, "basic"] };
  }
  // Skyfire Kirin : « creature with that spell's mana value » = « with mana value equal to that spell's mana value ».
  if (/ with that spell's mana value$/i.test(text.trim())) return parsePermanentFilter(text.trim().replace(/ with that spell's mana value$/i, " with mana value equal to that spell's mana value"));
  const seuil = / with (?:mana value|power|toughness) (?:less|greater|equal) .+$/.exec(t);
  const brut = text.trim();
  const seuilLu = seuil && brut.toLowerCase().startsWith(t) ? thresholdOf(brut.slice(seuil.index + 1), seuil[0].slice(1)) : null;
  if (seuil && seuilLu) {
    filter.threshold = seuilLu;
    t = t.slice(0, seuil.index);
  }
  const suffixes: [RegExp, PermanentFilter["controller"]][] = [
    [/ (an opponent controls|your opponents control|each opponent controls)$/, "opponent"],
    [/ you don't control$/, "notYou"],
    [/ you control$/, "you"],
  ];
  for (const [re, controller] of suffixes) {
    if (re.test(t)) {
      t = t.replace(re, "");
      filter.controller = controller;
    }
  }
  // « artifact you control with mana value 4 or greater ».
  // Kinetic Ooze : « with mana value X or less » ; Entrancing Melody : « with mana value X » (le X du sort ou de la capacité, 107.3m).
  const mvx = / with mana value x( or less)?$/.exec(t);
  if (mvx) {
    filter.manaValueX = mvx[1] ? "max" : "eq";
    t = t.slice(0, mvx.index);
  }
  // Killing Glare : « with power X or less » ; Ent-Draught Basin : « with power X » (le X du sort ou de la capacité) : seuil variable.
  const statX = / with (mana value|power|toughness) x(?: or (less|greater))?$/.exec(t);
  if (statX && !filter.threshold) {
    filter.threshold = { stat: statX[1] === "mana value" ? "manaValue" : (statX[1] as "power" | "toughness"), cmp: statX[2] === "less" ? "le" : statX[2] === "greater" ? "ge" : "eq", amount: "X" };
    t = t.slice(0, statX.index);
  }
  const mv = / with mana value (\d+) or (greater|less)$/.exec(t);
  if (mv) {
    if (mv[2] === "greater") filter.minManaValue = parseInt(mv[1]!, 10);
    else filter.maxManaValue = parseInt(mv[1]!, 10);
    t = t.slice(0, mv.index);
  }
  // Wave Goodbye : « creature without a +1/+1 counter on it » ; Damning Verdict : « creatures with no counters on them » ; « creature with a counter on it ».
  // Mutational Advantage : « permanents you control with counters on them » ; « creatures with +1/+1 counters on them ».
  const counterSuffix = / (?:without an? (\+1\/\+1|-1\/-1|[a-z]+) counter on (?:it|them)|with (no counters|an? counter|counters|one or more counters|an? (\+1\/\+1|-1\/-1|[a-z]+) counter|(\+1\/\+1|-1\/-1|(?!(?:no|one|two|three|four|five|six|seven|eight|nine|ten)\b)[a-z]+) counters|no (\+1\/\+1|-1\/-1|[a-z]+) counters) on (?:it|them))$/.exec(t);
  if (counterSuffix) {
    if (counterSuffix[1]) filter.withoutCounter = counterSuffix[1];
    else if (counterSuffix[3] ?? counterSuffix[4]) filter.withCounter = (counterSuffix[3] ?? counterSuffix[4])!;
    else if (counterSuffix[5]) filter.withoutCounter = counterSuffix[5];
    else filter.counters = counterSuffix[2] === "no counters" ? "none" : "any";
    t = t.slice(0, counterSuffix.index);
  }
  // Pentarch Paladin : « permanent of the chosen color ».
  if (/ of the chosen color$/.test(t)) {
    filter.couleurChoisie = true;
    t = t.replace(/ of the chosen color$/, "");
  }
  // Raise the Palisade : « creatures that aren't of the chosen type ».
  const ofChosen = / that (aren't|are|isn't|is) of the chosen type$/.exec(t) ?? / of the chosen (?:creature )?type()$/.exec(t);
  if (ofChosen) {
    filter.chosenType = ofChosen[1] === "aren't" || ofChosen[1] === "isn't" ? "isNot" : "is";
    t = t.slice(0, ofChosen.index);
  }
  // « creature without flying ».
  // Grand Master of Flowers : « creature without first strike, double strike, or vigilance ».
  const sansAucun = / without ((?:flying|reach|trample|haste|vigilance|deathtouch|lifelink|menace|first strike|double strike|defender)(?:, (?:flying|reach|trample|haste|vigilance|deathtouch|lifelink|menace|first strike|double strike|defender))*,? or (?:flying|reach|trample|haste|vigilance|deathtouch|lifelink|menace|first strike|double strike|defender))$/.exec(t);
  if (sansAucun) {
    filter.withoutAnyKeyword = sansAucun[1]!.split(/,? or |, /);
    t = t.slice(0, sansAucun.index);
  }
  const withoutKw = / without (flying|reach|trample|haste|vigilance|deathtouch|lifelink|menace|first strike|double strike|hexproof|indestructible|defender|infect|wither|shroud|fear|intimidate|skulk|shadow)$/.exec(t);
  if (withoutKw) {
    filter.withoutKeyword = withoutKw[1]!;
    t = t.slice(0, withoutKw.index);
  }
  // Midnight Arsonist (605.1).
  if (/ without mana abilities$/.test(t)) {
    filter.sansCapaciteDeMana = true;
    t = t.replace(/ without mana abilities$/, "");
  }
  // « creature with flying ».
  const withKw = / with (flying|reach|trample|haste|vigilance|deathtouch|lifelink|menace|first strike|double strike|hexproof|indestructible|defender|infect|wither|shroud|fear|intimidate|skulk|shadow|toxic|flash|prowess|annihilator|flanking)$/.exec(t);
  if (withKw) {
    filter.withKeyword = withKw[1]!;
    t = t.slice(0, withKw.index);
  }
  // Mentor : « attacking creature with lesser power ».
  if (/ with lesser power$/.test(t)) {
    filter.lesserPowerThanSource = true;
    t = t.replace(/ with lesser power$/, "");
  }
  // Auron, Venerated Guardian : « with power less than ~'s power » (force strictement inférieure à celle de la source).
  if (/ with power less than (?:~|this creature)'s power$/.test(t)) {
    filter.lesserPowerThanSource = true;
    t = t.replace(/ with power less than (?:~|this creature)'s power$/, "");
  }
  if (/ with power less than or equal to (?:~|this creature)'s power$/.test(t)) {
    filter.powerAtMostSource = true;
    t = t.replace(/ with power less than or equal to (?:~|this creature)'s power$/, "");
  }
  // « creature with power 4 or greater ».
  const pow = / with power (\d+) or (greater|less)$/.exec(t);
  if (pow) {
    if (pow[2] === "greater") filter.minPower = parseInt(pow[1]!, 10);
    else filter.maxPower = parseInt(pow[1]!, 10);
    t = t.slice(0, pow.index);
  }
  // « creature with toughness 4 or greater ».
  const tough = / with toughness (\d+) or (greater|less)$/.exec(t);
  if (tough) {
    if (tough[2] === "greater") filter.minToughness = parseInt(tough[1]!, 10);
    else filter.maxToughness = parseInt(tough[1]!, 10);
    t = t.slice(0, tough.index);
  }
  // « nonartifact, nonblack creature » : des adjectifs, pas une liste de choix.
  const adjectives = /^((?:non[a-z]+, )+non[a-z]+) (creature|permanent|artifact|enchantment|land)$/.exec(t);
  if (adjectives) {
    const noun = adjectives[2]!;
    const out: PermanentFilter = { ...filter, types: noun === "permanent" ? [] : [noun] };
    for (const w of adjectives[1]!.split(", ")) {
      const word = w.slice(3);
      if (COLORS[word]) (out.notColors ??= []).push(COLORS[word]!);
      else if (CARD_TYPES.includes(word)) out.notTypes.push(word);
      else return null;
    }
    return out;
  }
  // Rending Volley : « white or blue creature » : au moins une de ces couleurs (l'union, pas l'intersection).
  const colorList = /^((?:white|blue|black|red|green)(?:(?:, | or |,? and\/or )(?:white|blue|black|red|green))+) (creature|permanent|artifact|enchantment)s?$/.exec(t);
  if (colorList) {
    return { ...filter, types: colorList[2] === "permanent" ? [] : [colorList[2]!], colors: colorList[1]!.split(/, | or |,? and\/or /).map((c) => COLORS[c]!) };
  }
  // Pendelhaven : « target 1/1 creature » (force et endurance actuelles).
  const exactPT = /^(\d+)\/(\d+) (creatures?)$/.exec(t);
  if (exactPT) {
    const p = parseInt(exactPT[1]!, 10);
    const th = parseInt(exactPT[2]!, 10);
    return { ...filter, types: ["creature"], minPower: p, maxPower: p, minToughness: th, maxToughness: th };
  }
  const basic = /^(plains|island|swamp|mountain|forest)$/.exec(t);
  if (basic) return { ...filter, types: ["land"], subtype: basic[1]!.charAt(0).toUpperCase() + basic[1]!.slice(1) };
  // Tilonalli's Skinshifter : « nonlegendary attacking creature » = « attacking nonlegendary creature » (l'état se lit en tête).
  const adjEtat = /^(non[a-z]+|legendary) (attacking|blocking|tapped|untapped) (.+)$/.exec(t);
  if (adjEtat) t = `${adjEtat[2]} ${adjEtat[1]} ${adjEtat[3]}`;
  // Tegan Jovanka : « attacking historic creature » : l'adjectif après l'état est lu comme « historic attacking creature ».
  const stateAdj = /^(attacking|blocking|tapped|untapped) (nontoken|multicolored|monocolored|colorless|historic) (.+)$/.exec(t);
  if (stateAdj) {
    const inner = parsePermanentFilter(`${stateAdj[2]} ${stateAdj[1]} ${stateAdj[3]}`);
    if (!inner) return null;
    const own = Object.fromEntries(Object.entries(filter).filter(([, v]) => !(Array.isArray(v) && v.length === 0) && v !== undefined));
    return { ...inner, ...own, notTypes: [...(inner.notTypes ?? []), ...(filter.notTypes ?? [])] };
  }
  const state = /^(attacking or blocking|attacking|blocking|tapped|untapped) /.exec(t);
  if (state) {
    filter.state = (state[1] === "attacking or blocking" ? "attackingOrBlocking" : state[1]) as PermanentFilter["state"];
    t = t.slice(state[0].length);
  }
  if (/^modified [a-z]/.test(t)) {
    filter.modified = true;
    t = t.slice("modified ".length);
  }
  if (/^legendary [a-z]/.test(t)) {
    filter.legendary = true;
    t = t.slice("legendary ".length);
  }
  const words = t.replace(/,? or /g, ",").split(/,\s*/).map((w) => w.trim()).filter(Boolean);
  if (words.length === 0) return null;
  for (const raw of words) {
    // Pluriel des balayages (« creatures », « nonland permanents »).
    let w = raw.replace(/s$/, "");
    // « nonland permanent », « noncreature artifact », « permanent ».
    const parts = w.split(" ");
    if (parts.length > 2) return null;
    if (parts.length === 2) {
      const [mod, base] = parts as [string, string];
      // « artifact creature » : les deux types à la fois.
      if (CARD_TYPES.includes(mod) && CARD_TYPES.includes(base) && words.length === 1) {
        filter.types.push(mod);
        (filter.alsoTypes ??= []).push(base);
        continue;
      }
      // Natural Order : « green creature » (une couleur exigée).
      if (COLORS[mod] && (CARD_TYPES.includes(base) || base === "permanent")) {
        (filter.colors ??= []).push(COLORS[mod]!);
        w = base;
      } else if (mod.startsWith("non") && COLORS[mod.slice(3)] && (CARD_TYPES.includes(base) || base === "permanent")) {
        // Snuff Out : « nonblack creature » (une couleur exclue).
        (filter.notColors ??= []).push(COLORS[mod.slice(3)]!);
        w = base;
      } else {
        if (!mod.startsWith("non") || ![...CARD_TYPES, "legendary", "basic", "snow"].includes(mod.slice(3))) return null;
        filter.notTypes.push(mod.slice(3));
        w = base;
      }
    }
    if (w.startsWith("non") && CARD_TYPES.includes(w.slice(3))) {
      filter.notTypes.push(w.slice(3));
      continue;
    }
    if (w === "permanent") continue;
    // « target creature or Vehicle » (Nakia) : un sous-type d'artefact, lu dans la ligne de type comme un type.
    if (w === "vehicle") {
      filter.types.push(w);
      continue;
    }
    if (!CARD_TYPES.includes(w)) return null;
    filter.types.push(w);
  }
  return filter;
}

/** Mots-clés lisibles dans « with … » (en minuscules). */
const FILTER_KEYWORDS = "flying|reach|trample|haste|vigilance|deathtouch|lifelink|menace|first strike|double strike|hexproof|indestructible|defender|infect|wither|shroud|fear|intimidate|skulk|shadow|horsemanship|flash";

/**
 * Lecture d'un filtre de permanent. `parsePermanentFilterCore` lit les formes déjà connues ; ce qui lui échappe passe par
 * le vocabulaire en plus (mots d'avant le nom : « nontoken », « multicolored », « colorless », « historic », « basic » ;
 * « token » en fin ; « with X or Y », « with X and Y » ; un type de créature suivi de « with … »), sans changer une lecture existante.
 */
const NOM_DE_COULEUR = "(?:white|blue|black|red|green)";
/** Dernier recours : les descriptions des éphémères et des rituels, ajoutées au filtre du reste de la phrase. */
function parDescription(t: string): PermanentFilter | null {
  let m: RegExpExecArray | null;
  const avec = (reste: string, plus: Partial<PermanentFilter>): PermanentFilter | null => {
    const inner = parsePermanentFilter(reste);
    return inner && !Object.keys(plus).some((k) => k in inner) ? { ...inner, ...plus } : null;
  };
  const couleurs = (mots: string): string[] => mots.toLowerCase().split(/,? or |, /).map((mot) => COLORS[mot]!);
  // Devout Decree : « creature or planeswalker that's black or red » ; Terminal Criticism ; Fry.
  if ((m = new RegExp(`^(.+?) that(?:'s| is| are) (${NOM_DE_COULEUR}(?: or ${NOM_DE_COULEUR})?)( an opponent controls| you control| you don't control)?$`, "i").exec(t))) return avec(`${m[1]!}${m[3] ?? ""}`, { colors: couleurs(m[2]!) });
  // Flourishing Grapple : « creature or planeswalker an opponent controls that's red or white » : même forme, le contrôleur est dans le reste.
  // Essence Burn, Display of Dominance : « black or green creature or planeswalker », « blue or black noncreature permanent » (la couleur vaut pour toute la liste).
  if ((m = new RegExp(`^(${NOM_DE_COULEUR} or ${NOM_DE_COULEUR}) (?!${NOM_DE_COULEUR})(.+)$`, "i").exec(t))) return avec(m[2]!, { colors: couleurs(m[1]!) });
  // Avenging Arrow, Treacherous Greed, Inflame.
  if ((m = /^(.+?) that dealt damage this turn$/i.exec(t))) return avec(m[1]!, { aBlesseCeTour: true });
  if ((m = /^(.+?) dealt damage this turn$/i.exec(t)) && !/ that$/i.test(m[1]!)) return avec(m[1]!, { damagedThisTurn: true });
  // Shoot the Sheriff (700.12) ; Power Word Kill, Victim of Night.
  if ((m = /^non-outlaw (.+)$/i.exec(t))) return avec(m[1]!, { notSubtypes: ["Assassin", "Mercenary", "Pirate", "Rogue", "Warlock"] });
  if ((m = /^((?:non-[A-Z][a-z]+, )+non-[A-Z][a-z]+) (.+)$/.exec(t))) return avec(m[2]!, { notSubtypes: m[1]!.split(", ").map((mot) => mot.slice(4)) });
  // Isolate.
  if ((m = /^(.+?) with mana value (\d+)$/i.exec(t))) return avec(m[1]!, { minManaValue: parseInt(m[2]!, 10), maxManaValue: parseInt(m[2]!, 10) });
  // Savage Swipe : « if its power is 2 ».
  if ((m = /^(.+?) with (power|toughness) (\d+)$/i.exec(t))) return avec(m[1]!, /^p/i.test(m[2]!) ? { minPower: parseInt(m[3]!, 10), maxPower: parseInt(m[3]!, 10) } : { minToughness: parseInt(m[3]!, 10), maxToughness: parseInt(m[3]!, 10) });
  // Sonar Strike.
  if ((m = /^attacking, blocking, or tapped (.+)$/i.exec(t))) {
    const inner = parsePermanentFilter(m[1]!);
    return inner && !inner.anyOf && !inner.state ? { ...inner, anyOf: [{ types: [], notTypes: [], state: "attackingOrBlocking" }, { types: [], notTypes: [], state: "tapped" }] } : null;
  }
  // Let the Galaxy Burn, Iridian Maelstrom.
  if ((m = /^(.+?) that didn't enter this turn$/i.exec(t))) return avec(m[1]!, { pasCeTour: true });
  if ((m = /^(.+?) that isn't all colors$/i.exec(t))) return avec(m[1]!, { toutesCouleurs: false });
  if ((m = /^(.+?) with an (odd|even) (mana value|power)$/i.exec(t))) return avec(m[1]!, { parite: { quoi: /^p/i.test(m[3]!) ? "power" : "manaValue", impair: /^odd$/i.test(m[2]!) } });
  // Slash the Ranks ; Flame Sweep.
  if ((m = /^(.+?) except for commanders$/i.exec(t))) return avec(m[1]!, { commander: false });
  // Hour of Devastation : « non-Bolas planeswalker » ; Back in Town (700.12).
  if ((m = /^non-([A-Z][a-z]+) (planeswalkers?)$/.exec(t))) return avec(m[2]!, { notSubtype: m[1]! });
  if ((m = /^outlaw (creatures?(?: .+)?)$/i.exec(t))) return avec(m[1]!, { anySubtype: ["Assassin", "Mercenary", "Pirate", "Rogue", "Warlock"] });
  // Glistening Deluge.
  if ((m = new RegExp(`^(${NOM_DE_COULEUR}) and/or (${NOM_DE_COULEUR}) (.+)$`, "i").exec(t))) return avec(m[3]!, { colors: couleurs(`${m[1]!} or ${m[2]!}`) });
  // Radiant Purge, Thraben Exorcism : deux ou trois descriptions sans rapport.
  if (/ or /.test(t) && !/\b(?:with|that|controls?|among|other|than|equal|less|greater)\b/i.test(t) && (m = /^((?:multicolored|colorless|monocolored|nonland|tapped|untapped|attacking|blocking) [a-z]+) or ((?:multicolored|colorless|monocolored|nonland|tapped|untapped|attacking|blocking) [a-z]+)$/i.exec(t))) {
    const [a, b] = [m[1]!, m[2]!].map((x) => parsePermanentFilter(x));
    return a && b ? { types: [], notTypes: [], anyOf: [a, b] } : null;
  }
  // Alarum, Uneasy Partings.
  if ((m = /^nonattacking (.+)$/i.exec(t))) return avec(m[1]!, { state: "notAttacking" });
  return null;
}

export function parsePermanentFilter(text: string): PermanentFilter | null {
  // Tombstone Stairwell : « tokens created with this enchantment » (les jetons créés par la source).
  const creeAvec = / created with (?:this (?:creature|artifact|enchantment|permanent|land|planeswalker)|~)$/i.exec(text);
  if (creeAvec) {
    const inner = parsePermanentFilter(text.slice(0, creeAvec.index));
    return inner?.token ? { ...inner, createdWithSource: true } : null;
  }
  // Attentive Skywarden : « Incubator token you control » ; Voldaren Bloodcaster : « Blood token you control » (un sous-type et un jeton).
  const jeton = /^([A-Z][a-z]+) tokens? you control$/.exec(text);
  if (jeton) {
    const inner = parsePermanentFilter(`${jeton[1]!} you control`);
    if (inner && !inner.token && !inner.nontoken && (inner.subtype || inner.anySubtype)) return { ...inner, token: true };
  }
  // Drillworks Mole : « commander creature you control ».
  const creatureCommandant = /^commander (creatures?(?: you control)?)$/i.exec(text);
  if (creatureCommandant) return { ...parsePermanentFilter(creatureCommandant[1]!)!, commander: true };
  const partage = / that (?:doesn't )?shares? (?:a|at least one) creature type with (it|~|this creature|that creature|enchanted creature|equipped creature|the sacrificed creature)$/i.exec(text);
  if (partage && !/doesn't/i.test(partage[0])) {
    const inner = parsePermanentFilter(text.slice(0, partage.index));
    const avec = ({ it: "event", "that creature": "event", "~": "source", "this creature": "source", "enchanted creature": "hote", "equipped creature": "hote", "the sacrificed creature": "sacrifiee" } as const)[partage[1]!.toLowerCase() as "it"];
    return inner && !inner.partage && !inner.chosenType ? { ...inner, partage: { avec } } : null;
  }
  const lie = lireLienDeBlocage(text, parsePermanentFilter);
  if (lie) {
    const inner = parsePermanentFilter(lie.reste);
    return inner && !inner.face && !inner.anyOf && !inner.state && inner.types.includes("creature") ? { ...inner, face: lie.lien } : null;
  }
  // « that creature », « both creatures » d'un déclencheur, réécrits par `lecteurs/face-a-face.ts`.
  const enQuestion = /^(?:(.+) attached to )?(both )?creatures? in question$/i.exec(text.trim());
  if (enQuestion) {
    if (!enQuestion[1]) return { types: ["creature"], notTypes: [], objets: enQuestion[2] ? ["event", "source"] : ["event"] };
    const inner = enQuestion[2] ? null : parsePermanentFilter(enQuestion[1]);
    return inner && { ...inner, attacheA: "event" };
  }
  // « those creatures » d'une attaque, réécrit par `lecteurs/attaque.ts` ; « creature that saddled it this turn ».
  const duLot = /^(.+?) (in that attack|that (saddled|crewed) (?:it|~) this turn|attacking (?:that player|the same player or planeswalker|(your opponents and\/or planeswalkers they control)))$/i.exec(text.trim());
  if (duLot) {
    const inner = parsePermanentFilter(duLot[1]!);
    if (!inner || inner.objets || inner.anyOf) return null;
    if (duLot[3]) return { ...inner, objets: [/^s/i.test(duLot[3]) ? "selleurs" : "equipage"] };
    if (/^in/i.test(duLot[2]!)) return { ...inner, objets: ["lot"] };
    return { ...inner, attaque: duLot[4] ? "adversaires" : /that player$/i.test(duLot[2]!) ? "joueur" : "memeCible" };
  }
  // Ice Cream Kitty : « another creature or token ».
  if (/^creature or token$/i.test(text.trim())) return { types: [], notTypes: [], anyOf: [{ types: ["creature"], notTypes: [] }, { types: [], notTypes: [], token: true }] };
  // « the chosen creatures », réécrit par `lecteurs/permanents-choisis.ts`.
  if (/^chosen (?:creature|permanent)s in question$/i.test(text.trim())) return { types: /^chosen c/i.test(text.trim()) ? ["creature"] : [], notTypes: [], objets: ["choisis"] };
  // Brave the Elements : « White creatures you control gain … » : au début d'une phrase, le mot de couleur porte une majuscule (ce n'est pas un sous-type).
  text = text.replace(/^(White|Blue|Black|Red|Green|Colorless|Multicolored|Monocolored|Snow|Non(?:white|blue|black|red|green|artifact)) (?=(?:creatures?|permanents?|artifacts?|lands?|enchantments?|nontoken|nonland)\b)/, (w) => w.toLowerCase());
  const core = parsePermanentFilterCore(text);
  // « the creature gets … » (Slab Hammer), « that creature has … » : un objet déjà nommé, pas un type de créature « The ».
  // « Then creatures you control … », « it and Zombies you control … », « All creatures … » : un mot de liaison en début de phrase non plus.
  if (core?.subtype && PAS_UN_SOUS_TYPE.test(core.subtype)) return null;
  if (core) return core;
  const t = text.trim();
  // Mistford River Turtle : « attacking non-Human creature ».
  const avecEtat = /^(attacking|blocking|tapped|untapped) (non-[A-Z].+)$/.exec(t);
  if (avecEtat) {
    const inner = parsePermanentFilter(avecEtat[2]!);
    return inner && !inner.state ? { ...inner, state: avecEtat[1]! as "attacking" | "blocking" | "tapped" | "untapped" } : null;
  }
  // « nonland permanents you own and control » : propriétaire et contrôleur sont toi (Yorion).
  const possede = /^(.+?) you own and control$/.exec(t);
  if (possede) {
    const inner = parsePermanentFilter(`${possede[1]!} you control`);
    if (inner && inner.owner === undefined) return { ...inner, owner: "you" };
  }
  // « artifacts, enchantments, and/or tokens » : une liste de types qui finit par « tokens » (jeton de n'importe quel type).
  const etJetons = /^(.+?),? (?:and\/or|or|and) tokens$/.exec(t);
  if (etJetons) {
    const inner = parsePermanentFilter(etJetons[1]!);
    if (inner && !inner.anyOf && !inner.token && inner.types.length > 0 && Object.keys(inner).every((k) => k === "types" || k === "notTypes")) {
      return { types: [], notTypes: [], anyOf: [{ types: inner.types, notTypes: inner.notTypes }, { types: [], notTypes: [], token: true }] };
    }
  }
  // Rakdos, the Showstopper : « creature that isn't a Demon, Devil, or Imp » (aucun de ces sous-types, comme « except for … »).
  const notOf = /^(.+?) that (?:isn't|aren't|is not|are not) (?:an? )?([A-Z][a-z]+(?:(?:, | or | and |, or |, and )[A-Z][a-z]+s?)*)$/.exec(t);
  if (notOf) {
    const inner = parsePermanentFilter(notOf[1]!);
    const names = notOf[2]!.split(/, or |, and |, | or | and /).map(singularSubtypeName);
    if (inner && !inner.notSubtype && !inner.notSubtypes) return { ...inner, notSubtypes: names };
  }
  // Cloud, Ex-SOLDIER : « equipped attacking creature you control », « equipped creatures you control » (au moins un Équipement attaché).
  // « Equipped creature » seul est la créature équipée par la source (Équipement) : non lu ici.
  const equipped = /^equipped ((?:attacking |blocking |tapped |untapped )?creatures?(?: you control| your opponents control)|attacking creatures?)$/i.exec(t);
  if (equipped) {
    const inner = parsePermanentFilter(equipped[1]!);
    if (inner && inner.equipped === undefined) return { ...inner, equipped: true };
  }
  // Item Shopkeep : les mêmes mots dans l'autre ordre.
  const etatEquipee = /^(attacking|blocking|tapped|untapped) equipped (creatures?.*)$/i.exec(t);
  if (etatEquipee) return parsePermanentFilter(`equipped ${etatEquipee[1]!} ${etatEquipee[2]!}`);
  // Slurrk, All-Ingesting : « each creature you control that has a +1/+1 counter on it » (= « with a +1/+1 counter on it »).
  const thatHas = /^(.+?) that (?:has|have) (an? [a-z+\/0-9-]+ counters? on (?:it|them))$/i.exec(t);
  if (thatHas) {
    const f = parsePermanentFilter(`${thatHas[1]!} with ${thatHas[2]!}`);
    if (f) return f;
  }
  // You Will Know True Suffering : « each noncommander creature your opponents control » (`commander: false`).
  const noncommander = /^noncommander (.+)$/i.exec(t);
  if (noncommander) {
    const inner = parsePermanentFilter(noncommander[1]!);
    if (inner && inner.commander === undefined) return { ...inner, commander: false };
  }
  // Hors-la-loi (700.12) : Assassin, Mercenary, Pirate, Rogue ou Warlock.
  const horsLaLoi = /^((?:nontoken |legendary |attacking |tapped |untapped )?)outlaws?( you control| an opponent controls| your opponents control)?$/i.exec(t);
  if (horsLaLoi) {
    const inner = parsePermanentFilter(`${horsLaLoi[1]}permanent${horsLaLoi[2] ?? ""}`);
    return inner ? { ...inner, anySubtype: ["Assassin", "Mercenary", "Pirate", "Rogue", "Warlock"] } : null;
  }
  // Fecund Greenshell, Symmetry Matrix, Ms. Marvel, Rapid Augmenter : la force comparée à l'endurance ou à la force de base.
  const rapport = /^(.+?) with (power equal to (?:its|their) toughness|toughness greater than (?:its|their) power|power greater than (?:its|their) base power|base power (\d+)|base power and toughness (\d+)\/(\d+))$/i.exec(t);
  if (rapport) {
    const inner = parsePermanentFilter(rapport[1]!);
    if (!inner || inner.rapportForce || inner.basePower !== undefined) return null;
    if (rapport[3]) return { ...inner, basePower: parseInt(rapport[3], 10) };
    // Bess, Duskana.
    if (rapport[4]) return { ...inner, basePower: parseInt(rapport[4], 10), baseToughness: parseInt(rapport[5]!, 10) };
    return { ...inner, rapportForce: /^power equal/i.test(rapport[2]!) ? "egale" : /^toughness/i.test(rapport[2]!) ? "enduranceSup" : "plusQueBase" };
  }
  // Gilt-Leaf Winnower.
  const inegale = /^(.*?creature)( [^"]+?)? whose power and toughness aren't equal$/i.exec(t);
  if (inegale) {
    const inner = parsePermanentFilter(`${inegale[1]!}${inegale[2] ?? ""}`);
    return inner && !inner.rapportForce ? { ...inner, rapportForce: "inegale" } : null;
  }
  // Wasp, Shrinking Savior : « creature with power less than 0 » = « power -1 or less » ; « toughness greater than 3 » = « 4 or greater ».
  const strict = /^(.+?) with (power|toughness) (less|greater) than (\d+)$/i.exec(t);
  if (strict) {
    const inner = parsePermanentFilter(strict[1]!);
    const n = parseInt(strict[4]!, 10);
    const less = /less/i.test(strict[3]!);
    const cle = `${less ? "max" : "min"}${/power/i.test(strict[2]!) ? "Power" : "Toughness"}` as "maxPower" | "minPower" | "maxToughness" | "minToughness";
    return inner && !inner.anyOf && inner[cle] === undefined ? { ...inner, [cle]: less ? n - 1 : n + 1 } : null;
  }
  // Arnyn, Deathbloom Botanist : « creature you control with power or toughness 1 or less ».
  const ouEndurance = /^(.+?) with power or toughness (\d+) or (less|greater)$/i.exec(t);
  if (ouEndurance) {
    const inner = parsePermanentFilter(ouEndurance[1]!);
    if (!inner || inner.anyOf) return null;
    const n = parseInt(ouEndurance[2]!, 10);
    const borne = /less/i.test(ouEndurance[3]!) ? "max" : "min";
    return { ...inner, anyOf: (["Power", "Toughness"] as const).map((k) => ({ types: inner.types, notTypes: inner.notTypes, [`${borne}${k}`]: n })) };
  }
  // Keleth : « a commander you control » (903.3 : un commandant, de n'importe quel propriétaire).
  const commandant = /^commanders?( you control| an opponent controls)$/i.exec(t);
  if (commandant) return { types: [], notTypes: [], commander: true, controller: /you control/i.test(commandant[1]!) ? "you" : "opponent" };
  // Sanctum of Eternity : « target commander you own » (qui que ce soit qui le contrôle).
  if (/^commanders? you own$/i.test(t)) return { types: [], notTypes: [], commander: true, owner: "you" };
  // Tevesh Szat, Doom of Fools : « Gain control of all commanders » (903.3 : les commandants de tous les joueurs).
  if (/^commanders?$/i.test(t)) return { types: [], notTypes: [], commander: true };
  // Forge of Heroes : « commander that entered this turn ».
  if (/^commander that entered (?:the battlefield )?this turn$/i.test(t)) return { types: [], notTypes: [], commander: true, enteredThisTurn: true };
  // Oran-Rief, the Vastwood : « green creature that entered this turn ».
  // Shaile, Dean of Radiance : « creature that entered the battlefield under your control this turn » (contrôlée par toi maintenant).
  const entered = /^(.+?) that entered (?:the battlefield )?(under your control )?this turn$/i.exec(t);
  if (entered) {
    const inner = parsePermanentFilter(entered[2] ? `${entered[1]!} you control` : entered[1]!);
    return inner && !inner.enteredThisTurn ? { ...inner, enteredThisTurn: true, ...(entered[2] ? { enteredUnder: true } : {}) } : null;
  }
  // The Curse of Fenric : « creature named Fenric ».
  // Gary Clone : « creature you control named ~ » (le nom de la source, résolu à l'exécution).
  // Food Fight, Clever Conjurer : « permanents named X you control », « permanent not named X » (201.2).
  const placeDuNom = /^(.+?) ((?:not )?named) ([A-Z][\w' ,.-]*?|~) (you control|your opponents control|an opponent controls|on the battlefield)$/.exec(t);
  if (placeDuNom) return parsePermanentFilter(`${placeDuNom[1]!}${placeDuNom[4] === "on the battlefield" ? "" : ` ${placeDuNom[4]!}`} ${placeDuNom[2]!} ${placeDuNom[3]!}`);
  const pasNomme = /^(.+?) not named ([A-Z][\w' ,.-]*|~)$/.exec(t);
  if (pasNomme) {
    const inner = parsePermanentFilter(pasNomme[1]!);
    return inner && !inner.named && !inner.sansNom ? { ...inner, sansNom: pasNomme[2]! } : null;
  }
  const named = /^(.+?) named ([A-Z][\w' ,-]*|~)$/.exec(t);
  if (named) {
    const inner = parsePermanentFilter(named[1]!);
    return inner && !inner.named ? { ...inner, named: named[2]! } : null;
  }
  // The Fifth Doctor : « creature you control that didn't attack or enter this turn ».
  const quiet = /^(.+?) that didn't attack or enter this turn$/i.exec(t);
  if (quiet) {
    const inner = parsePermanentFilter(quiet[1]!);
    return inner && !inner.quietThisTurn ? { ...inner, quietThisTurn: true } : null;
  }
  // Kratos, Angel's Trumpet : « that didn't attack this turn ».
  const calme = /^(.+?) that didn't attack this turn$/i.exec(t);
  if (calme) {
    const inner = parsePermanentFilter(calme[1]!);
    return inner && !inner.pasAttaqueCeTour ? { ...inner, pasAttaqueCeTour: true } : null;
  }
  // Master of the Veil, Weaver of Lies : « creature with a morph ability » (702.37).
  const mue = /^(.+?) with (?:a morph ability|morph abilities)( .+)?$/i.exec(t);
  if (mue) {
    const inner = parsePermanentFilter(`${mue[1]!}${mue[2] ?? ""}`);
    return inner && !inner.mue ? { ...inner, mue: true } : null;
  }
  // Waves of Aggression, Own the Day : « creatures that attacked this turn » (déclarées attaquantes ce tour, 508.1).
  const attacked = /^(.+?) that attacked this turn$/i.exec(t);
  if (attacked) {
    const inner = parsePermanentFilter(attacked[1]!);
    return inner && !inner.attackedThisTurn ? { ...inner, attackedThisTurn: true } : null;
  }
  // Admiral Beckett Brass : « nonland permanent controlled by a player who was dealt combat damage by three or more Pirates this turn ».
  const hurtBy = /^(.+?) controlled by a player who was dealt combat damage by (\w+) or more ([A-Z][a-z]+) this turn$/.exec(t);
  if (hurtBy && NUMBERS[hurtBy[2]!.toLowerCase()]) {
    const inner = parsePermanentFilter(hurtBy[1]!);
    return inner && !inner.controller ? { ...inner, controllerCombatDamagedBy: { subtype: singularSubtypeName(hurtBy[3]!), min: NUMBERS[hurtBy[2]!.toLowerCase()]! } } : null;
  }
  // Fatal Blow : « creature (an opponent controls) that was dealt damage this turn ».
  const dmg = /^(.+?) that (?:was|has been) dealt damage this turn$/i.exec(t);
  if (dmg) {
    const inner = parsePermanentFilter(dmg[1]!);
    return inner && !inner.damagedThisTurn ? { ...inner, damagedThisTurn: true } : null;
  }
  // Nelly Borca : « all suspected creatures » ; Hot Pursuit : « all goaded and/or suspected creatures » ; « goaded creature ».
  const status = /^(goaded and\/or suspected|suspected|goaded) (.+)$/i.exec(t);
  if (status) {
    const inner = parsePermanentFilter(status[2]!);
    const st = status[1]!.toLowerCase();
    return inner && !inner.status ? { ...inner, status: st === "goaded" ? "goaded" : st === "suspected" ? "suspected" : "goadedOrSuspected" } : null;
  }
  // Forcefield, Smite : « unblocked creature », « blocked creature » (509.1h : l'état dure jusqu'à la fin du combat).
  const bloc = /^(unblocked|blocked) (creatures?(?: .+)?)$/i.exec(t);
  if (bloc) {
    const inner = parsePermanentFilter(bloc[2]!);
    return inner && !inner.state ? { ...inner, state: bloc[1]!.toLowerCase() as "unblocked" | "blocked" } : null;
  }
  // Repel the Abominable, Moonmist : « creatures other than Werewolves and Wolves ».
  const autres = /^(creatures?) other than ([A-Z][a-z]+) and ([A-Z][a-z]+)$/.exec(t);
  if (autres) return { types: ["creature"], notTypes: [], notSubtypes: [singularSubtypeName(autres[2]!), singularSubtypeName(autres[3]!)] };
  // Enchanted Being : « enchanted creatures » (au pluriel : toutes les créatures enchantées ; « enchanted creature » est l'hôte de l'Aura).
  if (/^enchanted creatures(?: (?:you|your opponents) control)?$/i.test(t)) {
    const inner = parsePermanentFilter(t.replace(/^enchanted /i, ""));
    return inner ? { ...inner, enchanted: true } : null;
  }
  // Surge of Righteousness : « black or red creature that's attacking or blocking » ; Trap Runner : « unblocked attacking creature » ; General Jarkeld : « blocked attacking creature ».
  const auCombat = /^(.+?) that(?:'s| is| are) (attacking or blocking|attacking|blocking)$/i.exec(t) ?? /^()(unblocked|blocked) attacking creatures?$/i.exec(t);
  if (auCombat) {
    const inner = parsePermanentFilter(auCombat[1] || "creature");
    const etat = auCombat[2]!.toLowerCase();
    return inner && !inner.state ? { ...inner, state: (etat === "attacking or blocking" ? "attackingOrBlocking" : etat) as PermanentFilter["state"] } : null;
  }
  // Throatseeker : « unblocked attacking Ninjas you control » (état + sous-type ou contrôleur).
  const blocAtk = /^(unblocked|blocked) attacking (.+)$/i.exec(t);
  if (blocAtk && !/^creatures?$/i.test(blocAtk[2]!)) {
    const inner = parsePermanentFilter(blocAtk[2]!);
    return inner && !inner.state ? { ...inner, state: blocAtk[1]!.toLowerCase() as "unblocked" | "blocked" } : null;
  }
  // Feast of Dreams, Kestia : « enchanted creature or enchantment creature [you control] ».
  const enchanteeOuEnchantement = /^enchanted creatures? or enchantment creatures?( you control)?$/i.exec(t);
  if (enchanteeOuEnchantement) {
    return { types: ["creature"], notTypes: [], anyOf: [{ types: ["creature"], notTypes: [], enchanted: true }, { types: ["enchantment"], notTypes: [], alsoTypes: ["creature"] }], ...(enchanteeOuEnchantement[1] ? { controller: "you" as const } : {}) };
  }
  // Kjeldoran Pride : « creature other than enchanted creature » (pas l'hôte de l'Aura).
  const saufHote = /^(.+?) other than enchanted (?:creature|permanent)$/i.exec(t);
  if (saufHote) {
    const inner = parsePermanentFilter(saufHote[1]!);
    return inner && !inner.anyOf ? { ...inner, saufHote: true } : null;
  }
  // Killian, Decisive Mentor : « creatures that are enchanted by an Aura you control ».
  const parVous = /^(.+?) that(?:'s| is| are) enchanted by an aura you control$/i.exec(t);
  if (parVous) {
    const inner = parsePermanentFilter(parVous[1]!);
    return inner && inner.enchanted === undefined ? { ...inner, enchanted: true, enchantedByYou: true } : null;
  }
  // Beastmaster's Magemark : « creature you control that's enchanted ».
  const enchantee = /^(.+?) that(?:'s| is| are) enchanted$/i.exec(t);
  if (enchantee) {
    const inner = parsePermanentFilter(enchantee[1]!);
    return inner && inner.enchanted === undefined ? { ...inner, enchanted: true } : null;
  }
  // Winds of Rath : « creatures that aren't enchanted ».
  const ench = /^(.+?) that (aren't|are not|isn't|is not) enchanted$/i.exec(t);
  if (ench) {
    const inner = parsePermanentFilter(ench[1]!);
    return inner && inner.enchanted === undefined ? { ...inner, enchanted: false } : null;
  }
  // Soul Snare : « creature that's attacking you or a planeswalker you control » ; Stalking Leonin : « creature that's attacking you ».
  // Martial Impetus : « creature that's attacking one of your opponents » (un joueur, pas un planeswalker).
  const atkOpp = /^(.+?) that's attacking one of your opponents$/i.exec(t);
  if (atkOpp) {
    const inner = parsePermanentFilter(atkOpp[1]!);
    return inner && !inner.attackingYou && !inner.state ? { ...inner, attackingYou: "opponent" } : null;
  }
  const atk = /^(.+?) (?:that's )?attacking you( or a planeswalker you control)?$/i.exec(t);
  if (atk) {
    const inner = parsePermanentFilter(atk[1]!);
    return inner && !inner.attackingYou && !inner.state ? { ...inner, attackingYou: atk[2] ? "youOrPlaneswalker" : "you" } : null;
  }
  // Hancock, Vault 12 : « creature you control that's a Zombie or Mutant » = « Zombie or Mutant creature you control » (sous-types, un ou plusieurs).
  const thatsA = /^(other |another )?(creatures?|permanents?) (you control|an opponent controls|you don't control)? ?that(?:'s| are) (?:an? )?([A-Z][a-z]+(?:(?:,| or)(?: or)? [A-Z][a-z]+)*?)s?$/.exec(t);
  if (thatsA && /^[A-Z]/.test(thatsA[4]!)) {
    const kinds = thatsA[4]!.split(/,? or |, /).map((w) => w.replace(/s$/, ""));
    if (kinds.every((w) => /^[A-Z][a-z]+$/.test(w))) {
      return parsePermanentFilter(`${thatsA[1] ?? ""}${kinds.join(" or ")} ${thatsA[2]!.replace(/s$/, "")}${thatsA[3] ? ` ${thatsA[3]}` : ""}`);
    }
  }
  // Kaust, Kassandra, Witch-king, Indulge, Aragorn : un état de la créature en plus du filtre.
  const etats: [RegExp, Partial<PermanentFilter>][] = [
    [/^(.+?) that was turned face up this turn$/i, { retourneeCeTour: true }],
    [/^(.+?) with a legendary equipment attached to it$/i, { equipementLegendaire: true }],
    [/^(.+?) that dealt combat damage to you this turn$/i, { blesseAuCombat: "toi" }],
    [/^(.+?) that dealt combat damage to a player this turn$/i, { blesseAuCombat: "joueur" }],
    [/^renowned (creatures?.*)$/i, { renommee: true }],
  ];
  for (const [re, etat] of etats) {
    const lu = re.exec(t);
    const inner = lu && parsePermanentFilter(lu[1]!);
    if (inner) return { ...inner, ...etat };
  }
  // Otherworldly Escort : « creature that dealt damage to you this turn ».
  const dealt = /^(.+?) that dealt damage to you this turn$/i.exec(t);
  if (dealt) {
    const inner = parsePermanentFilter(dealt[1]!);
    return inner && !inner.dealtDamageToYou ? { ...inner, dealtDamageToYou: true } : null;
  }
  // Callidus Assassin : « creature with the same name as ~ » (201.2).
  const memeNom = /^(.+?) with the same name as ~$/i.exec(t);
  if (memeNom) {
    const inner = parsePermanentFilter(memeNom[1]!);
    return inner && { ...inner, memeNom: { cible: "source" } };
  }
  // Triumph of Gerrard : « creature you control with the greatest power » (parmi celles de son contrôleur) ; The Apprentice's Folly.
  const enTete = /^(.+? you control)(?: (with the greatest power)| that doesn't have the same name as a token you control)$/i.exec(t);
  if (enTete) {
    const inner = parsePermanentFilter(enTete[1]!);
    return inner && { ...inner, ...(enTete[2] ? { plusForte: true as const } : { nomSansJeton: true as const }) };
  }
  // Desynchronization : « nonland permanent that's not historic » (700.6).
  const notHistTail = /^(.+?) that(?:'s| is| are) not historic$/i.exec(t);
  if (notHistTail) {
    const inner = parsePermanentFilter(notHistTail[1]!);
    return inner && !inner.notHistoric ? { ...inner, notHistoric: true } : null;
  }
  // Ugin : « permanent that's one or more colors » (au moins une couleur) ; « colored permanent ».
  const coloredTail = /^(.+?) that(?:'s| is| are) (?:one or more colors|colored)$/i.exec(t);
  if (coloredTail) {
    const inner = parsePermanentFilter(coloredTail[1]!);
    return inner && !inner.colored ? { ...inner, colored: true } : null;
  }
  // Skyclave Apparition : « nonland, nontoken permanent you don't control » : deux adjectifs séparés par une virgule.
  const twoAdj = /^(non[a-z]+), (nontoken|non[a-z]+|non-[A-Z][a-z]+) (.+)$/i.exec(t);
  if (twoAdj) return parsePermanentFilter(`${twoAdj[2]} ${twoAdj[1]} ${twoAdj[3]}`);
  // « nontoken creature you control », « multicolored permanent », « colorless creature », « historic permanent », « basic land you control ».
  // Sunstone : « snow land » ; Rime Tender : « snow permanent » (supertype Snow, 205.4a).
  const adj = /^(nontoken|multicolored|monocolored|colorless|colored|historic|basic|snow) (.+)$/i.exec(t);
  if (adj) {
    const inner = parsePermanentFilter(adj[2]!);
    const key = adj[1]!.toLowerCase() as "nontoken" | "multicolored" | "monocolored" | "colorless" | "colored" | "historic" | "basic" | "snow";
    if (inner && !inner[key]) return { ...inner, [key]: true };
    return null;
  }
  // Hardened Tactician : « Sacrifice a token », « a token you control » (n'importe quel permanent qui est un jeton).
  const bareToken = /^tokens?( you control| an opponent controls| your opponents control| you don't control)?$/i.exec(t);
  if (bareToken) {
    const inner = parsePermanentFilter(`permanent${bareToken[1] ?? ""}`);
    return inner && !inner.token ? { ...inner, token: true } : null;
  }
  // « creature token you control », « Elf creature tokens you control ».
  const tok = /^(.+?) tokens?( you control| an opponent controls| your opponents control| you don't control)?$/i.exec(t);
  // Les jetons non-créature (« Blood tokens », « Treasure tokens », « Clue tokens ») sont lus ailleurs : leur nom n'est pas un type de créature.
  if (tok && !/^(?:Treasure|Food|Clue|Blood|Gold|Map|Powerstone|Junk|Incubator|Shard|Role|Lander|Mutagen|Walker|Dungeon|Aura|Equipment|Vehicle|Saga|Case|Class|Curse|Room|Shrine|Rune|Contraption|Attraction|Fortification|Background|Siege|Trap|Lesson|Arcane|Adventure)s?$/.test(tok[1]!.trim())) {
    const inner = parsePermanentFilter(`${tok[1]}${tok[2] ?? ""}`);
    if (inner && !inner.token && !inner.nontoken) return { ...inner, token: true };
    return null;
  }
  // « creature with flying or reach », « creature you control with flying and haste ».
  const kwList = new RegExp(`^(.+?) with ((?:${FILTER_KEYWORDS})(?:,? (?:or|and)(?:/or)? (?:${FILTER_KEYWORDS}))+?)( you control| an opponent controls| your opponents control| you don't control)?$`, "i").exec(t);
  if (kwList) {
    const inner = parsePermanentFilter(`${kwList[1]}${kwList[3] ?? ""}`);
    const words = kwList[2]!.toLowerCase().split(/,? (?:or|and)(?:\/or)? /);
    if (inner && !inner.withKeyword && !inner.withAnyKeyword && !inner.withAllKeywords) return /\bor\b|and\/or/i.test(kwList[2]!) ? { ...inner, withAnyKeyword: words } : { ...inner, withAllKeywords: words };
    return null;
  }
  // « Elf with flying », « legendary Elf you control with power 3 or less » : le début est lu seul, la fin comme celle d'une créature.
  const withTail = /^(.+?) ((?:you control |an opponent controls |your opponents control )?with(?:out)? .+)$/.exec(t);
  if (withTail && !/^creatures?$/i.test(withTail[1]!)) {
    const head = parsePermanentFilter(withTail[1]!);
    const tail = parsePermanentFilter(`creature ${withTail[2]}`);
    if (head && tail && tail.types.length === 1 && head.types.every((x) => tail.types.includes(x))) {
      const { types: _t, notTypes: _n, ...rest } = tail;
      for (const k of Object.keys(rest)) if ((head as unknown as Record<string, unknown>)[k] !== undefined) return null;
      return { ...head, ...rest };
    }
  }
  // Nahiri, the Harbinger : « enchantment, tapped artifact, or tapped creature » ; Mobilized District : « legendary creature and planeswalker you control » :
  // des alternatives aux adjectifs différents, lues une à une (le contrôleur final vaut pour toutes).
  const union = /^(.+?)( you control| an opponent controls| your opponents control| you don't control)?$/i.exec(t)!;
  // Aang and Katara : « tapped artifacts and/or creatures you control » : l'état vaut pour les deux noms.
  const etat = /^(tapped|untapped|attacking|blocking) [a-z]+ and\/or [a-z]+$/i.exec(union[1]!)?.[1];
  const alts = (etat ? union[1]!.replace(/ and\/or /i, ` and/or ${etat} `) : union[1]!).split(/,? (?:and\/or|or|and) |, /i);
  if (alts.length >= 2 && alts.length <= 6) {
    const parts = alts.map((a) => parsePermanentFilterCore(`${a}${union[2] ?? ""}`) ?? parsePermanentFilterCore(`${a.replace(/s$/, "")}${union[2] ?? ""}`));
    if (parts.every((f): f is PermanentFilter => !!f && f.types.length > 0 && !f.anyOf)) {
      const ctl = parts[0]!.controller;
      if (parts.every((f) => f.controller === ctl)) {
        return { types: [...new Set(parts.flatMap((f) => f.types))], notTypes: [], ...(ctl ? { controller: ctl } : {}), anyOf: parts.map(({ controller: _c, ...f }) => f) };
      }
    }
  }
  // Capacités activées : Devout Harpist, Miracle Worker, Savaen Elves, Crown of the Ages : « Aura attached to a creature you control ».
  const surUn = /^(Aura|Equipment) attached to an? ((?:creature|land|artifact)(?: you control)?)$/i.exec(t);
  if (surUn) {
    const inner = parsePermanentFilter(cap1(surUn[1]!));
    const hote = parsePermanentFilter(surUn[2]!);
    if (inner && hote) return { ...inner, attacheAUn: hote };
  }
  // Gideon's Company, Jace's Projection : « Gideon planeswalker ».
  const walker = /^([A-Z][a-z]+) planeswalkers?( you control)?$/.exec(t);
  if (walker && !/^(?:Legendary|Another|Other|Target|Each|All)$/.test(walker[1]!)) return { types: ["planeswalker"], notTypes: [], subtype: walker[1]!, ...(walker[2] ? { controller: "you" as const } : {}) };
  // Accursed Duneyard : « Shade, Skeleton, Specter, …, or Zombie ».
  if (/^[A-Z][a-z]+(?:, [A-Z][a-z]+){2,}, or [A-Z][a-z]+$/.test(t)) return { types: ["creature"], notTypes: [], anySubtype: t.split(/, or |, /) };
  // Merfolk Assassin : « creature with islandwalk ».
  const traversee = /^(creatures?) with (plainswalk|islandwalk|swampwalk|mountainwalk|forestwalk)$/.exec(t);
  if (traversee) return { types: ["creature"], notTypes: [], withKeyword: traversee[2]! };
  return parDescription(t);
}

const cap1 = (mot: string): string => mot.charAt(0).toUpperCase() + mot.slice(1).toLowerCase();

/** Hakim, Loreweaver ; Faunsbane Troll : « Auras attached to ~ », les objets attachés à la source (un décompte se lit autrement : `kind: "attached"`). */
export function filtreAttacheASource(texte: string): PermanentFilter | null {
  const m = /^(.+) attached to ~$/i.exec(texte.trim());
  const filter = m && parsePermanentFilter(m[1]!);
  return filter && !filter.anyOf ? { ...filter, attacheA: "source" } : null;
}

/** « creature », « artifact or land »… ; `null` si le texte n'est pas compris. */
export function parsePermanentFilterText(text: string): PermanentFilter | null {
  return parsePermanentFilter(text);
}

export function permanentLabel(f: PermanentFilter): string {
  const labels: Record<string, string> = {
    artifact: "artefact",
    battle: "bataille",
    creature: "créature",
    enchantment: "enchantement",
    land: "terrain",
    planeswalker: "planeswalker",
    legendary: "légendaire",
    vehicle: "Véhicule",
    basic: "de base",
    snow: "neige",
    token: "jeton",
    instant: "éphémère",
    sorcery: "rituel",
  };
  const colorNames: Record<string, string> = { W: "blanche", U: "bleue", B: "noire", R: "rouge", G: "verte" };
  let label = f.subtype ? (f.types.includes("creature") ? `créature ${f.subtype}` : f.subtype) : f.types.length > 0 ? f.types.map((t) => labels[t]).join(" ou ") : f.anyOf?.length ? f.anyOf.map((x) => permanentLabel(x).replace(/^permanent /, "")).join(" ou ") : "permanent";
  if (f.alsoTypes?.length) label += ` ${f.alsoTypes.map((t) => labels[t]).join(" ")}`;
  if (f.colors?.length) label += ` ${f.colors.map((c) => colorNames[c] ?? c).join(" ou ")}`;
  if (f.anySubtype?.length) label += ` ${f.anySubtype.join(", ").replace(/, ([^,]+)$/, " ou $1")}`;
  if (f.legendary) label += " légendaire";
  if (f.notHistoric) label += " non historique";
  if (f.notSubtype) label += ` non-${f.notSubtype}`;
  if (f.named) label += ` nommé(e) ${f.named}`;
  if (f.sansNom) label += f.sansNom === "~" ? " d'un autre nom" : ` autre que ${f.sansNom}`;
  if (f.plusForte) label += " à la plus grande force";
  if (f.nomSansJeton) label += " dont aucun de tes jetons ne porte le nom";
  if (f.notTypes.length > 0) label += ` ${f.notTypes.map((t) => (t === "basic" ? "non de base" : `non-${labels[t] ?? t}`)).join(", ")}`;
  if (f.notColors?.length) label += ` non-${f.notColors.map((c) => ({ W: "blanche", U: "bleue", B: "noire", R: "rouge", G: "verte" })[c] ?? c).join(", non-")}`;
  if (f.state) label += { notAttacking: " non attaquant(e)", attacking: " attaquant(e)", blocking: " bloqueur(se)", attackingOrBlocking: " attaquant(e) ou bloqueur(se)", tapped: " engagé(e)", untapped: " dégagé(e)", unblocked: " attaquant(e) non bloqué(e)", blocked: " bloqué(e)" }[f.state];
  if (f.face) label += libelleLien(f.face);
  if (f.attacheAUn) label += ` attaché(e) à un(e) ${permanentLabel(f.attacheAUn)}`;
  if (f.damagedThisTurn) label += " blessé(e) ce tour";
  if (f.aBlesseCeTour) label += " qui a infligé des blessures ce tour";
  if (f.controllerCombatDamagedBy) label += ` d'un joueur blessé au combat par ${f.controllerCombatDamagedBy.min} ${f.controllerCombatDamagedBy.subtype} ou plus ce tour`;
  if (f.commander) label = `commandant${f.enteredThisTurn ? " arrivé ce tour" : ""}`;
  else if (f.enteredThisTurn) label += " arrivé(e) ce tour";
  if (f.commander === false) label += " non commandant";
  if (f.status) label += { goaded: " provoqué(e)", suspected: " suspecté(e)", goadedOrSuspected: " provoqué(e) ou suspecté(e)" }[f.status];
  if (f.enchanted !== undefined) label += f.enchanted ? " enchanté(e)" : " non enchanté(e)";
  if (f.attackingYou) label += f.attackingYou === "opponent" ? " qui attaque un adversaire" : " qui t'attaque";
  if (f.dealtDamageToYou) label += " qui t'a blessé ce tour";
  if (f.blesseAuCombat) label += f.blesseAuCombat === "toi" ? " qui t'a blessé au combat ce tour" : " qui a blessé un joueur au combat ce tour";
  if (f.renommee) label += " renommé(e)";
  if (f.retourneeCeTour) label += " retourné(e) face visible ce tour";
  if (f.equipementLegendaire) label += " qui porte un Équipement légendaire";
  if (f.withoutAnyKeyword) label += ` sans ${f.withoutAnyKeyword.map((k) => KEYWORD_HELP[k]?.name.toLowerCase() ?? k).join(", ni ")}`;
  if (f.sansCapaciteDeMana) label += " sans capacité de mana";
  if (f.withoutKeyword) label += ` sans ${KEYWORD_HELP[f.withoutKeyword]?.name.toLowerCase() ?? f.withoutKeyword}`;
  if (f.withKeyword) label += ` avec ${KEYWORD_HELP[f.withKeyword]?.name.toLowerCase() ?? f.withKeyword}`;
  if (f.controller === "you") label += " que tu contrôles";
  if (f.controller === "opponent") label += " d'un adversaire";
  if (f.controller === "notYou") label += f.defendingPlayer ? " du joueur attaqué" : f.owner === "you" ? "" : " que tu ne contrôles pas";
  if (f.owner === "you" && !f.controller) label += " que tu possèdes";
  if (f.maxTotalPT !== undefined) label += ` (force + endurance ≤ ${f.maxTotalPT})`;
  if (f.minManaValue !== undefined && f.minManaValue === f.maxManaValue) label += ` de valeur de mana ${f.minManaValue}`;
  else if (f.minManaValue !== undefined) label += ` de valeur de mana ${f.minManaValue} ou plus`;
  if (f.maxManaValue !== undefined && f.maxManaValue !== f.minManaValue) label += ` de valeur de mana ${f.maxManaValue} ou moins`;
  if (f.threshold) label += ` (${libelleSeuil(f.threshold)})`;
  if (f.chosenType) label += f.chosenType === "is" ? " du type choisi" : " qui n'est pas du type choisi";
  if (f.partage) label += " qui partage un type de créature";
  if (f.manaValueX) label += f.manaValueX === "max" ? " de valeur de mana X ou moins" : " de valeur de mana X";
  // Pendelhaven : « 1/1 creature ».
  if (f.minPower !== undefined && f.minPower === f.maxPower && f.minToughness !== undefined && f.minToughness === f.maxToughness) return `${label} ${f.minPower}/${f.minToughness}`;
  if (f.minPower !== undefined) label += ` de force ${f.minPower} ou plus`;
  if (f.maxPower !== undefined) label += ` de force ${f.maxPower} ou moins`;
  if (f.minToughness !== undefined) label += ` d'endurance ${f.minToughness} ou plus`;
  if (f.maxToughness !== undefined) label += ` d'endurance ${f.maxToughness} ou moins`;
  return label;
}

/** « target player », « target opponent ». */
export function playerTarget(text: string): TargetSpec {
  return /opponent/i.test(text) ? { label: "adversaire", player: true, opponent: true } : { label: "joueur", player: true };
}

/**
 * Lecteur des quantités (`quantityOf`), branché par `effects-variable.ts` (qui importe ce module : pas d'import circulaire).
 * `var` sans valeur initiale : le branchement peut arriver avant l'évaluation de cette ligne (cycle d'imports).
 */
// eslint-disable-next-line no-var
var thresholdQuantity: ((text: string) => Amount | null) | undefined;
export function setThresholdQuantityParser(f: (text: string) => Amount | null): void {
  thresholdQuantity = f;
}
/** « with power greater than the number of cards in your hand » (`brut` : casse d'origine, `lower` : le même texte en minuscules) → seuil, ou `null`. */
export function thresholdOf(brut: string, lower: string): PermanentFilter["threshold"] | null {
  const m = /^with (mana value|power|toughness) (less than or equal to|less than|greater than or equal to|greater than|equal to) (.+)$/.exec(lower);
  if (!m || !thresholdQuantity || brut.length !== lower.length) return null;
  // « the number of counters on that creature » (Puca's Covenant) : l'objet de l'événement, que `thresholdValue` ne sait pas lire.
  // Colfenor : la créature de l'événement telle qu'elle était, sous ce nom seulement (`lecteurs/morts.ts`) : ailleurs, « that creature » peut être une cible.
  const deLEvenement = /^event's (power|toughness)$/.exec(m[3]!)?.[1] as "power" | "toughness" | undefined;
  if (!deLEvenement && /\bthat (?:creature|permanent|card|artifact|player)\b/.test(m[3]!)) return null;
  const q: Amount | null = deLEvenement ? { q: { stat: deLEvenement, of: "event" } } : m[3] === "x" ? "X" : thresholdQuantity(brut.slice(brut.length - m[3]!.length));
  if (q === null || (!deLEvenement && !thresholdAmountSupported(q))) return null;
  const cmp = ({ "less than or equal to": "le", "less than": "lt", "greater than or equal to": "ge", "greater than": "gt", "equal to": "eq" } as const)[m[2] as "less than"];
  return { stat: m[1] === "mana value" ? "manaValue" : (m[1] as "power" | "toughness"), cmp, amount: q };
}

/** Quantités qu'un seuil sait évaluer au ciblage comme à la résolution (`thresholdValue` d'`effects-match.ts`). */
function thresholdAmountSupported(a: Amount): boolean {
  if (typeof a === "number" || a === "hand" || a === "X") return true;
  if (typeof a !== "object" || ("half" in a && a.half) || a.negative) return false;
  if ("perPermanent" in a) return a.ofPlayer === undefined;
  if (!("q" in a)) return false;
  if ("stat" in a.q) return a.q.of === "self";
  // Grishnákh : « the amassed Army's power » (cible d'une capacité réflexe, qui sait quelle Armée : `ability.reprise`).
  if ("objet" in a.q) return a.q.objet.ref === "army" && (a.q.objet.value === "power" || a.q.objet.value === "toughness");
  // Undergrowth : « the number of creature cards in your graveyard » (le cimetière du lanceur, sans cible).
  if ("graveyard" in a.q) return a.q.graveyard.of === undefined;
  return "count" in a.q || "kicks" in a.q || "timesMutated" in a.q || "opponentsCount" in a.q || "counters" in a.q || "greatest" in a.q || "colorsSpent" in a.q || "manaSpentOnSource" in a.q || "snowSpent" in a.q || "symbolsSpent" in a.q || "originSpent" in a.q || ("eventSpell" in a.q && a.q.eventSpell === "manaValue");
}

/** La même liste, plus la quantité de l'événement (« the number of cards looked at while scrying this way ») : `TargetSpec.maxOf`. */
export function quantiteDeSeuil(a: Amount): boolean {
  return thresholdAmountSupported(a) || a === "event" || (typeof a === "object" && "q" in a && "eventAmount" in a.q && !a.negative && !a.half);
}

export const neg = (a: Amount): Amount => (a === "X" ? "-X" : a === "event" ? "-event" : -(a as number));

/**
 * Une carte (en main, défaussée…) décrite par plusieurs qualités au choix : « Spirit or Arcane », « Island, Pirate, or Vehicle », « land card or Shrine »,
 * « Mountain card or a red », « Spirit card or a card with disturb » (le mot « card » final est déjà retiré). Un sous-type ne suppose aucun type : une carte
 * Arcane est un éphémère ou un rituel (205.3k), une carte tribale n'est pas une créature. `null` : une des qualités n'est pas comprise.
 */
export function filtreDeCarteAuChoix(texte: string): PermanentFilter | null {
  const morceaux = texte.trim().replace(/ cards?(?=,| or |$)/gi, "").split(/,? or (?:an? )?|, (?:an? )?/i);
  if (morceaux.length < 2) return null;
  const choix: PermanentFilter[] = [];
  for (const mot of morceaux) {
    const motCle = /^card with ([a-z]+)$/i.exec(mot);
    if (motCle) choix.push({ types: [], notTypes: [], withKeyword: motCle[1]!.toLowerCase() });
    else if (/^(?:artifact|creature|enchantment|instant|land|planeswalker|sorcery|battle)$/i.test(mot)) choix.push({ types: [mot.toLowerCase()], notTypes: [] });
    else if (/^(?:white|blue|black|red|green)$/i.test(mot)) choix.push({ types: [], notTypes: [], colors: [COLORS[mot.toLowerCase()]!] });
    else if (/^[A-Z][a-z]+$/.test(mot)) choix.push({ types: [], notTypes: [], subtype: mot });
    else return null;
  }
  // « an instant or sorcery card » : deux types, un seul filtre.
  if (choix.every((f) => f.types.length === 1)) return { types: choix.flatMap((f) => f.types), notTypes: [] };
  return { types: [], notTypes: [], anyOf: choix };
}
