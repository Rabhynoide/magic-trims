/**
 * Recherche par nom dans le cimetière, la main et la bibliothèque (701.23)
 *
 * Lecteur de `parseSpellEffects` (ordre fixé par `LECTEURS` dans `lecteurs/index.ts`, juste après `conditions.ts` : le mot « Delirium — If … » est déjà ôté).
 * Effet produit : `exileNamedAll` (Slaughter Games, Memoricide, Lost Legacy, Infinite Obliteration, Stain the Mind, Necromentia, Test of Talents, The End, Invasive Surgery, Deicide).
 */
import { escapeRe, playerTarget } from "../effects-filters.js";
import { parseToken } from "../effects-helpers.js";
import { NUMBER_WORDS } from "../text.js";
import type { Lecture } from "./contexte.js";

export function lireNomExil(c: Lecture): boolean {
  const { result, target, sentences, followUps } = c;
  let { s } = c;
  const { sentence } = c;
  let m: RegExpExecArray | null;
  // Deicide : « If the exiled card is a God card, search … » (type de la carte exilée, 608.2c).
  const mType = /^if the exiled card is an? (\w+) card, (.+)$/i.exec(s);
  if (mType) s = mType[2]!;
  const at = sentences.indexOf(sentence);
  const next = (k: number) => (sentences[at + k] ?? "").replace(/\.$/, "");
  // Slaughter Games, Memoricide, Lost Legacy, Infinite Obliteration, Stain the Mind, Necromentia : « Choose a nonland card name. Search target player's graveyard,
  // hand, and library for any number of cards with that name and exile them. That player shuffles[, then draws a card / creates a Zombie token for each card exiled from their hand this way]. »
  // « That player shuffles[, then draws a card / creates a Zombie for each card exiled from their hand this way] » : la virgule coupe la phrase en deux.
  const lireMelange = (from: number): { then?: "draw" | { token: NonNullable<ReturnType<typeof parseToken>> }; used: RegExp[] } | null => {
    const used: RegExp[] = [];
    let t = next(from);
    let mm = /^(?:then )?that player shuffles(?:, then (.+))?$/i.exec(t);
    if (!mm) return null;
    used.push(new RegExp(`^${escapeRe(t)}$`, "i"));
    let rest = mm[1] ?? (/^(?:draws a card|creates .+) for each card exiled from their hand this way$/i.test(next(from + 1)) ? next(from + 1) : undefined);
    if (rest && mm[1] === undefined) used.push(new RegExp(`^${escapeRe(rest)}$`, "i"));
    if (rest === undefined) return { used };
    const r = /^(draws a card|creates (?:an? )?(.+?)) for each card exiled from their hand this way$/i.exec(rest);
    if (!r) return null;
    if (/^draws/i.test(r[1]!)) return { then: "draw", used };
    const tk = parseToken(r[2]!);
    return tk ? { then: { token: tk }, used } : null;
  };
  let mName: RegExpExecArray | null;
  if ((mName = /^choose an? (nonland |creature |nonartifact, nonland |card )?(?:card )?name(?: other than a basic land card name)?$/i.exec(s))) {
    const search = /^search target (player|opponent)'s graveyard, hand, and library for (?:any number of|up to (\w+)) cards with that name and exile them$/i.exec(next(1));
    const max = search?.[2] ? NUMBER_WORDS[search[2].toLowerCase()] : undefined;
    const sh = search && (!search[2] || max !== undefined) ? lireMelange(2) : null;
    if (search && sh) {
      const kind = /other than a basic land/i.test(s) ? "notBasicLand" : /^creature/i.test(mName[1] ?? "") ? "creature" : /^nonartifact/i.test(mName[1] ?? "") ? "nonartifactNonland" : /^nonland/i.test(mName[1] ?? "") ? "nonland" : /^card/i.test(mName[1] ?? "card") ? "tous" : null;
      if (kind) {
        const t = target(playerTarget(`target ${search[1]!}`));
        result.effects.push({ type: "exileNamedAll", name: { choose: kind }, player: { target: t }, ...(sh.then ? { then: sh.then } : {}), ...(max !== undefined ? { max } : {}) });
        followUps.push(new RegExp(`^${escapeRe(next(1))}$`, "i"), ...sh.used);
        return true;
      }
    }
  }
  // Test of Talents, The End : « … Search its controller's graveyard, hand, and library for any number of cards with the same name as that spell / permanent and exile them. That player shuffles, then draws … »
  if (
    (m = /^search (?:(its owner's|its controller's|that spell's controller's) graveyard, hand, and library|the graveyard, hand, and library of (that spell's controller|that player)) for any number of cards with the same name as that (?:card|permanent|spell)(?: and exile them|, exile those cards)$/i.exec(s)) &&
    result.targets.length > 0 &&
    result.effects.some((e) => e.type === "counter" || e.type === "exile")
  ) {
    const sh = lireMelange(1);
    if (sh) {
      const t = result.targets.length - 1;
      result.effects.push({ type: "exileNamedAll", name: { ofTarget: t }, player: /owner/i.test(m[1] ?? "") ? { ownerOf: t } : { controllerOf: t }, ...(sh.then ? { then: sh.then } : {}), ...(mType ? { ifTargetIs: { target: t, cardType: mType[1]! } } : {}) });
      followUps.push(...sh.used);
      return true;
    }
  }
  return false;
}
