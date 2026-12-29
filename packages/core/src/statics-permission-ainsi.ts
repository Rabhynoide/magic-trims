import type { AvecPermission, StaticAbility } from "./statics-types.js";

/**
 * « You may cast [sorts] from [the top of your library | your graveyard]. If you cast a spell this way, … » : une permission de lancer et ce qu'elle ajoute au
 * sort. Exécution : `topPlayOption` / `graveyardPlayOption` (permission), `usePlayPermission` (ce que gagne le sort).
 */
export function lirePermissionAinsi(l: string): StaticAbility | null {
  const m = /^(once during each of your turns, |during your turn, )?you may (play lands and )?cast (?:an? )?(.+?) from (the top of your library|your graveyard)( by paying \d+ life in addition to paying their other costs)?\. ((?:if|when) you cast (?:a|an) (?:(?:[A-Za-z]+) )?spell this way, .+?)\.?$/i.exec(l);
  if (!m) return null;
  const dessus = /^the top/i.test(m[4]!);
  const avec = lireAvec(m[6]!);
  const sorts = avec && lireSorts(m[3]!);
  if (!avec || !sorts) return null;
  if (m[5]) avec.vie = parseInt(/\d+/.exec(m[5])![0], 10);
  if (dessus) {
    if (m[1] || m[5] || sorts.maxForceOuEndurance !== undefined) return null;
    return { kind: "playFromTop", lands: !!m[2], ...sorts, avec };
  }
  if (m[2] || sorts.minPower !== undefined || sorts.sousTypes) return null;
  return {
    kind: "playFromGraveyard", historic: false, permanentOnly: false, exileIfLeaves: false,
    once: /^once/i.test(m[1] ?? "") ? "yourTurn" : "always", ...(/^during/i.test(m[1] ?? "") ? { tonTour: true } : {}), ...sorts, avec,
  };
}

type Sorts = { spellTypes?: string[]; sousTypes?: string[]; minPower?: number; maxForceOuEndurance?: number };

function lireSorts(texte: string): Sorts | null {
  let m: RegExpExecArray | null;
  const TYPES = "(?:noncreature|artifact|creature|enchantment)";
  // « artifact creature » : les deux types à la fois (du cimetière, `spellTypes` demande chacun d'eux).
  if ((m = new RegExp(`^(${TYPES}(?: creature)?) spells?$`, "i").exec(texte))) return { spellTypes: m[1]!.toLowerCase().split(" ") };
  if ((m = /^creature spells with power (\d+) or greater$/i.exec(texte))) return { spellTypes: ["creature"], minPower: parseInt(m[1]!, 10) };
  if ((m = /^creature spells with power or toughness (\d+) or less$/i.exec(texte))) return { spellTypes: ["creature"], maxForceOuEndurance: parseInt(m[1]!, 10) };
  if (/^[A-Z][a-z]+(?:, [A-Z][a-z]+)*,? (?:and|or) [A-Z][a-z]+ spells$/.test(texte)) return { sousTypes: texte.replace(/ spells$/, "").split(/,? (?:and|or) |, /) };
  return null;
}

function lireAvec(texte: string): AvecPermission | null {
  let m: RegExpExecArray | null;
  if (/^if you cast a spell this way, you may cast it as though it had flash$/i.test(texte)) return { flash: true };
  if (/^if you cast a creature spell this way, it gains haste until end of turn$/i.test(texte)) return { celerite: true };
  if (/^if you cast a spell this way, that artifact enters tapped$/i.test(texte)) return { engage: true };
  if (/^if you cast a creature spell this way, that creature enters with an additional \+1\/\+1 counter on it$/i.test(texte)) return { marqueur: "+1/+1" };
  if ((m = /^if you cast a spell this way, that (?:artifact creature|artifact|creature) enters with an? ([a-z]+) counter on it$/i.exec(texte))) return { marqueur: m[1]!.toLowerCase() };
  if ((m = /^when you cast an? ([A-Z][a-z]+) spell this way, it gains "(.+?)\.?"$/i.exec(texte))) return { capacite: { sousType: m[1]!, texte: `${m[2]!}.` } };
  return null;
}
