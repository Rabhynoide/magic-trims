// Les changements essayés sur une ligne Oracle : [nom, texte changé]. Chacun change le sens de la carte, donc doit changer la lecture.
const COULEURS = ["white", "blue", "black", "red", "green"];
const TYPES = ["creature", "artifact", "enchantment", "land", "planeswalker"];
const MOTS_CLES = ["flying", "first strike", "double strike", "deathtouch", "haste", "hexproof", "indestructible", "lifelink", "menace", "reach", "trample", "vigilance"];
const NOMBRES = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
/** Paires échangées dans les deux sens. */
const PAIRES: [string, string][] = [
  ["you control", "an opponent controls"], ["an opponent controls", "you control"], ["opponents control", "you control"], ["you don't control", "you control"],
  ["your graveyard", "your hand"], ["your hand", "your graveyard"], ["top", "bottom"], ["bottom", "top"], ["power", "toughness"], ["toughness", "power"],
  ["or greater", "or less"], ["or less", "or greater"], ["or more", "or fewer"], ["or fewer", "or more"], ["greater than", "less than"], ["less than", "greater than"],
  ["greatest", "least"], ["tapped", "untapped"], ["untapped", "tapped"], ["attacking", "blocking"], ["blocking", "attacking"], ["attacks", "blocks"], ["enters", "dies"], ["dies", "enters"],
  ["your upkeep", "each upkeep"], ["your end step", "each end step"], ["each opponent", "each player"], ["each player", "each opponent"], ["target opponent", "target player"], ["target player", "target opponent"],
  ["instant", "sorcery"], ["owner's", "controller's"], ["double", "triple"], ["rounded up", "rounded down"], ["rounded down", "rounded up"], ["until end of turn", "until your next turn"], ["until your next turn", "until end of turn"],
  ["until the end of your next turn", "until end of turn"], ["at random", ""], ["in any order", "in a random order"], ["in a random order", "in any order"], ["each turn", "each game"], ["this turn", "this game"],
  ["next end step", "next upkeep"], ["highest", "lowest"], ["exile", "destroy"], ["discard", "exile"], ["hand", "library"], ["under your control", "under its owner's control"],
];
/** Mots ou morceaux retirés. */
const RETRAITS = ["another ", "other ", "nontoken ", "token ", "legendary ", "nonlegendary ", "basic ", "nonbasic ", "snow ", "historic ", "multicolored ", "monocolored ", "modified ", "enchanted ", "equipped ", "commander ",
  "combat ", "noncombat ", "face down", "face-down ", "goaded ", "suspected ", "up to ", "first ", "second ", "only ", " tapped", " instead", " you control", " you own", " an opponent controls", " your opponents control", " this turn", " this way", " until end of turn",
  " from your hand", " from your graveyard", " from a graveyard", " from exile", " with flying", " without flying", " you may", "you may ", " during your turn", " during combat", " for the first time each turn", " as a sorcery", " with a counter on it", " in addition to its other types", " if able", " and can't be regenerated"];
/** « this creature », « that land », « It's still a land » : un renvoi au permanent dont on parle, pas une condition sur son type. */
const RENVOI = /\b(?:this|that|those|these|enchanted|equipped|it's (?:still )?an?|they're still|choose an?)(?: \w+)? $/i;
/** Phrases de rappel ou de déroulement : les retirer ne change rien au jeu. */
const RAPPEL = /still (?:a |an )?(?:lands?|enchantment|artifact)|^Choose a creature type|then (?:those votes|the choices) are revealed|color identity|rest on the bottom|, then (?:shuffles?|that player shuffles)/i;
const echappe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const mot = (s: string) => (/^\w/.test(s) ? "\\b" : "") + echappe(s) + (/\w$/.test(s) ? "\\b" : "");

export function mutations(ligne: string, nom: string): [string, string][] {
  const out = new Map<string, string>();
  const textes = new Set<string>([ligne]);
  // Le nom de la carte n'est pas du texte de règle, ni le mot de capacité (« Landfall — »).
  const interdits: [number, number][] = [];
  for (const n of [nom, nom.split(",")[0]!]) for (let i = ligne.indexOf(n); i >= 0 && n; i = ligne.indexOf(n, i + 1)) interdits.push([i, i + n.length]);
  for (const m of ligne.matchAll(/(?:^|\n)(?:• )?[A-Z][^.—\n"]{0,40} — /g)) interdits.push([m.index!, m.index! + m[0].length]);
  const libre = (i: number, l: number) => !interdits.some(([a, b]) => i < b && i + l > a);
  const poser = (genre: string, i: number, vieux: string, neuf: string) => {
    if (!libre(i, vieux.length)) return;
    const t = (ligne.slice(0, i) + neuf + ligne.slice(i + vieux.length)).replace(/ {2,}/g, " ").replace(/ ([.,])/g, "$1").trim();
    if (textes.has(t)) return;
    textes.add(t);
    let nomMut = `${genre} : ${vieux.trim()}${neuf ? ` → ${neuf.trim()}` : ""}`;
    for (let k = 2; out.has(nomMut); k++) nomMut = `${genre} : ${vieux.trim()}${neuf ? ` → ${neuf.trim()}` : ""} (${k})`;
    out.set(nomMut, t);
  };
  const morceau = (genre: string, i: number, vieux: string) => { if (!RAPPEL.test(vieux) || (vieux.length > 90 && !/^Choose|bottom/.test(vieux))) poser(genre, i, vieux, ""); };
  const chercher = (genre: string, vieux: string, neuf: string) => { for (const m of ligne.matchAll(new RegExp(mot(vieux), "gi"))) poser(genre, m.index!, m[0], neuf); };
  for (const liste of [["couleur", COULEURS], ["mot-clé", MOTS_CLES]] as const) liste[1].forEach((v, k) => chercher(liste[0], v, liste[1].find((x, j) => j > k && !ligne.includes(x)) ?? liste[1].find((x) => !ligne.includes(x)) ?? liste[1][(k + 1) % liste[1].length]!));
  TYPES.forEach((v, k) => {
    const neuf = TYPES.find((x, j) => j !== k && !ligne.includes(x)) ?? TYPES[(k + 1) % TYPES.length]!;
    for (const m of ligne.matchAll(new RegExp(`\\b(non)?${v}(s)?\\b`, "gi"))) if (!RENVOI.test(ligne.slice(0, m.index!)) && !/^ (?:tokens?\b|type)/i.test(ligne.slice(m.index! + m[0].length))) poser("type", m.index!, m[0], (m[1] ?? "") + neuf + (m[2] ?? ""));
  });
  for (const m of ligne.matchAll(/\bnon-?(?=[A-Za-z])/g)) poser("négation", m.index!, m[0], "");
  // Nombres : en chiffres (hors symboles de mana et numéros de chapitre) et en lettres.
  for (const m of ligne.matchAll(/(?<![{\w])\d+(?![}\w])/g)) if (m[0] !== "0") poser("nombre", m.index!, m[0], String(+m[0] + 1));
  for (const m of ligne.matchAll(/\{(\d+)\}/g)) poser("mana", m.index!, m[0], `{${+m[1]! + 1}}`);
  NOMBRES.forEach((v, k) => { if (k > 0) chercher("nombre", v, NOMBRES[k + 1] ?? "eleven"); });
  // Sous-types : un mot à majuscule au milieu d'une phrase.
  for (const m of ligne.matchAll(/(?<=[a-z,] )(?:[A-Z][a-z]+)(?= (?:you|creature|card|spell|or|and|an|permanent|token|deals|dies|enters|attacks|in|on|gets?|gains?|have|has)\b|s\b|[.,])/g)) poser("sous-type", m.index!, m[0], m[0].startsWith("Goblin") ? "Elf" : "Goblin");
  for (const [a, b] of PAIRES) chercher(b ? "échange" : "retrait", a, b);
  for (const r of RETRAITS) for (const m of ligne.matchAll(new RegExp((/^\w/.test(r) ? "\\b" : "") + echappe(r) + (/\w$/.test(r) ? "\\b" : ""), "gi"))) poser("retrait", m.index!, m[0], r.startsWith(" ") && r.endsWith(" ") ? " " : "");
  // Morceaux entiers : une phrase, une précision en fin de phrase, un membre « and … ».
  for (const m of ligne.matchAll(/(?:, where X is|, (?:if|unless|as long as|except)|\b(?:if|unless|except|only if|as long as)) [^.,\n]+/g)) morceau("morceau", m.index!, m[0]);
  for (const m of ligne.matchAll(/(?:, then|,? and) (?!or\b)[^.,\n]+/g)) morceau("morceau", m.index!, m[0]);
  const phrases = [...ligne.matchAll(/[^.\n"]+\.(?: |$)/g)];
  if (phrases.length > 1) for (const m of phrases) morceau("phrase", m.index!, m[0]);
  return [...out];
}
