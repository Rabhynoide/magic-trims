/**
 * Objets posés, puis ce qui leur arrive
 *
 * Lecture de dernier recours de `parseSpellEffects` (appelée par `effects.ts`, juste avant les suites de blocage : une lecture existante ne change jamais) :
 *   - « It gains menace, deathtouch, and haste », « The token created this way gains haste and "When this token dies, draw a card." »,
 *     « If it would leave the battlefield, exile it instead of putting it anywhere else », « Put three +1/+1 counters on that token » :
 *     l'objet est celui que l'effet précédent a posé ou créé (`origineDe`), quel que soit cet effet ;
 *   - « You may put a creature card with mana value 3 or less from your hand or graveyard onto the battlefield », « Put your commander into your hand
 *     from the command zone », « put a creature card exiled with ~ onto the battlefield » : une carte choisie sans cibler, à la résolution (608.2d).
 * Effets produits en propre : `gainPrecedents`, `deplacerCarte`, `retournerCible`.
 */
import { amount, parsePermanentFilter, permanentLabel, filtreDeCarteAuChoix } from "../effects-filters.js";
import { knownKeyword } from "../effects-support.js";
import type { Effect } from "../effects-types.js";
import { countOf } from "../effects-variable.js";
import { keywordList, NUM } from "../text.js";
import { parsePermanentAbilities } from "../triggers.js";
import type { Lecture } from "./contexte.js";
import { putHandFilter } from "./outils.js";
import { lireRetardesSuite, origineDe } from "./retardes-objet.js";

type Zones = Extract<Effect, { type: "deplacerCarte" }>["zones"];
const OBJET = "(?:it|they|(?:that|the|those) (?:tokens?|creatures?|cards?|permanents?)(?: created this way| put onto the battlefield this way)?)";

/** « flying, trample, and haste », « haste and "When this token dies, draw a card." » : les mots-clés et les capacités entre guillemets, ou `null` si l'un n'est pas compris. */
function lireGains(texte: string, cardName: string): { keywords: string[]; textes: string[] } | null {
  // « "When ~ leaves the battlefield, …," and "At the beginning of …" » : la virgule de la liste est dans les guillemets.
  const textes = [...texte.matchAll(/"([^"]+)"/g)].map((x) => x[1]!.replace(/,$/, ".").replace(/\bthis token\b/gi, "~"));
  const keywords = keywordList(texte.replace(/"[^"]+"/g, "").replace(/,?\s*(?:and\s*)?$/i, ""));
  if (keywords.length + textes.length === 0 || !keywords.every(knownKeyword)) return null;
  const compris = (t: string): boolean => {
    const lu = parsePermanentAbilities(t, cardName);
    return lu.unknown.length === 0 && lu.triggers.length + lu.activated.length + lu.statics.length > 0 && [...lu.triggers, ...lu.activated].every((a) => a.effects.unknown.length === 0);
  };
  return textes.every(compris) ? { keywords, textes } : null;
}

export function lireSuiteObjet(c: Lecture, phrase: string, avantPhrase: Effect[], cardName: string): boolean {
  const effets = c.result.effects;
  let m: RegExpExecArray | null;
  const avant = origineDe(avantPhrase);
  if (avant) {
    // Jaxis : « It gains haste and "When this token dies, draw a card." Sacrifice it at the beginning of the next end step » : la phrase d'après les guillemets n'est pas coupée.
    if ((m = /^([^"]+"[^"]+\.") ([A-Z][^"]+)$/.exec(phrase))) {
      const total = effets.length;
      if (!lireSuiteObjet(c, m[1]!, avantPhrase, cardName)) return false;
      const suite = lireRetardesSuite(m[2]!, effets, cardName, c.result.targets.length, []);
      if (suite) effets.push(...suite.effets);
      else effets.length = total;
      return !!suite;
    }
    if ((m = new RegExp(`^${OBJET} gains? (.+?)( until end of turn| until your next turn)?$`, "i").exec(phrase))) {
      const gains = lireGains(m[1]!, cardName);
      if (!gains) return false;
      effets.push({ type: "gainPrecedents", avant, ...(gains.keywords.length ? { keywords: gains.keywords } : {}), ...(gains.textes.length ? { textes: gains.textes } : {}), ...(m[2] ? (/next/i.test(m[2]) ? { duration: "untilYourNextTurn" as const } : {}) : { duration: "forever" as const }) });
      return true;
    }
    if (/^if (?:it|that (?:token|creature|permanent)) would leave the battlefield, exile it instead of putting it anywhere else$/i.test(phrase)) {
      effets.push({ type: "gainPrecedents", avant, exilSiPart: true });
      return true;
    }
    if ((m = new RegExp(`^put ${NUM} ([^ ]+) counters? on (?:it|that (?:token|creature|permanent))(?: for each (.+))?$`, "i").exec(phrase))) {
      // Alien Invasion : « Put a +1/+1 counter on it for each invasion counter on ~. » (compté à la résolution, 608.2h).
      const n = m[3] ? (amount(m[1]!) === 1 ? countOf(m[3]) : null) : amount(m[1]!);
      if (n === null || (!m[3] && typeof n !== "number")) return false;
      effets.push({ type: "gainPrecedents", avant, marqueurs: { kind: m[2]!.toLowerCase(), n } });
      return true;
    }
  }
  // Unwilling Recruit, Traitorous Instinct : « Gain control of target creature … . It gets +X/+0 and gains haste until end of turn. » ; Momo's Heist : « It gains haste. » (sans durée : pour toujours, 611.2a).
  const pris = [...avantPhrase].reverse().find((e) => e.type !== "delayedObject");
  if (pris?.type === "takeControl" && typeof pris.target === "number") {
    if ((m = /^(until end of turn, )?(?:it|that (?:creature|permanent)) gets \+(X|\d+)\/\+(X|\d+) and gains ([a-z ,]+?)( until end of turn)?$/i.exec(phrase)) && !!m[1] !== !!m[5]) {
      const gains = lireGains(m[4]!, cardName);
      if (!gains) return false;
      const [p, t] = [m[2]!, m[3]!];
      effets.push({ type: "pumpTarget", target: pris.target, power: Number(p) || 0, toughness: Number(t) || 0, keywords: gains.keywords, ...(p === "X" || t === "X" ? { x: { amount: "X" as const, power: p === "X", toughness: t === "X" } } : {}) });
      return true;
    }
    if (pris.duration === "forever" && (m = /^(?:it|that (?:creature|permanent)) gains ([a-z ,]+)$/i.exec(phrase)) && !/ until /i.test(phrase)) {
      const gains = lireGains(m[1]!, cardName);
      if (!gains) return false;
      effets.push({ type: "pumpTarget", target: pris.target, power: 0, toughness: 0, keywords: gains.keywords, duration: "forever" });
      return true;
    }
  }
  // --- Une carte choisie à la résolution, dans une ou deux zones ---
  if ((m = /^(you may )?put (an? )(.+? card(?: with mana value \d+ or less)?) (from your hand or graveyard|from your hand or from the command zone|from the command zone|exiled with ~) onto the battlefield( under your control)?( with a finality counter on it)?$/i.exec(phrase))) {
    const lieu = m[4]!.toLowerCase();
    const zones: Zones = lieu.startsWith("exiled") ? ["exiledWith"] : lieu.includes("graveyard") ? ["hand", "graveyard"] : lieu.includes("hand") ? ["hand", "command"] : ["command"];
    const [, tete, reste] = /^(.+?) cards?( with .+)?$/i.exec(m[3]!) ?? [];
    const filter = tete ? putHandFilter(tete, reste?.trim()) : null;
    if (!filter) return false;
    effets.push({ type: "deplacerCarte", zones, filter, to: "battlefield", ...(m[1] ? { facultatif: true as const } : {}), ...(m[6] ? { finalite: true as const } : {}) });
    // Yggdrasil : « It gains haste until end of turn » serait lu comme l'objet de l'événement : lu tout de suite, avec la carte posée.
    const suivante = c.sentences[c.sentences.indexOf(c.sentence) + 1]?.trim().replace(/\.$/, "");
    const gain = suivante ? /^(?:it|that creature) gains ([a-z ,]+?) until end of turn$/i.exec(suivante) : null;
    const gains = gain ? lireGains(gain[1]!, cardName) : null;
    if (gains) {
      effets.push({ type: "gainPrecedents", avant: [1], keywords: gains.keywords });
      c.followUps.push(/^(?:it|that creature) gains [a-z ,]+? until end of turn$/i);
    }
    return true;
  }
  // Ethereal Forager : « return an instant or sorcery card exiled with this creature to its owner's hand » (607.2a, 607.2q : les cartes de la fouille).
  if ((m = /^(you may )?return an? (.+?) card exiled with ~ to (?:its owner's|your) hand$/i.exec(phrase))) {
    const filter = filtreDeCarteAuChoix(m[2]!);
    if (!filter) return false;
    effets.push({ type: "deplacerCarte", zones: ["exiledWith"], filter, to: "hand", ...(m[1] ? { facultatif: true as const } : {}) });
    return true;
  }
  if ((m = /^(you may )?put a commander you own from the command zone onto the battlefield$/i.exec(phrase))) {
    effets.push({ type: "deplacerCarte", zones: ["command"], commandant: true, to: "battlefield", ...(m[1] ? { facultatif: true as const } : {}) });
    return true;
  }
  if (/^put your commander into your hand from the command zone$/i.test(phrase)) {
    effets.push({ type: "deplacerCarte", zones: ["command"], commandant: true, to: "hand" });
    return true;
  }
  if (/^put all commanders you own from the command zone and from your graveyard into your hand$/i.test(phrase)) {
    effets.push({ type: "deplacerCarte", zones: ["command", "graveyard"], commandant: true, toutes: true, to: "hand" });
    return true;
  }
  // Skirk Alarmist : « Turn target face-down creature you control face up ».
  if ((m = /^turn target face-down (attacking )?(creature|permanent)( you control)? face up$/i.exec(phrase))) {
    const filter = { ...parsePermanentFilter(`${m[1] ?? ""}${m[2]!}${m[3] ?? ""}`)!, faceDown: true };
    effets.push({ type: "retournerCible", target: c.target({ label: permanentLabel(filter), permanent: filter }) });
    return true;
  }
  return false;
}
