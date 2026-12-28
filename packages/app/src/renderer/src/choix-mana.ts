import type { ManaSource } from "@magic-trims/core";
import type { ManaPick, ManaPickOption } from "./ui-store";

/** Fenêtre « Payer » : par permanent choisi, le rang de l'option prise. */
type Choix = Record<string, number>;

const memeOption = (o: ManaPickOption, s: ManaSource): boolean =>
  s.ability === undefined ? o.source.ability === undefined && (o.source.choice ?? 0) === (s.choice ?? 0) : o.source.ability === s.ability && [...o.mana].sort().join() === [...(s.mana ?? [])].sort().join();

/** La proposition du moteur, retrouvée parmi les options affichées. */
export function choixInitiaux(pick: Pick<ManaPick, "sources" | "initial">): Choix {
  return Object.fromEntries(
    pick.initial.flatMap((s) => {
      const i = pick.sources.find((x) => x.cardId === s.cardId)?.options.findIndex((o) => memeOption(o, s)) ?? -1;
      return i >= 0 ? [[s.cardId, i]] : [];
    }),
  );
}

/** Ce qu'il faut envoyer au moteur : la proposition telle quelle si elle n'a pas changé, sinon les sources ordinaires avant ce qui coûte du mana. */
export function sourcesChoisies(pick: Pick<ManaPick, "sources" | "initial">, picked: Choix): ManaSource[] {
  const depart = choixInitiaux(pick);
  const ids = Object.keys(picked);
  if (ids.length === pick.initial.length && ids.every((id) => depart[id] === picked[id])) return pick.initial;
  const choisies = ids.flatMap((id) => pick.sources.find((s) => s.cardId === id)?.options[picked[id]!]?.source ?? []);
  return [...choisies.filter((s) => s.ability === undefined), ...choisies.filter((s) => s.ability !== undefined)];
}

/** Le mana produit, et combien de ce mana sert à activer les Signets et terrains filtres choisis. */
export function bilanDuChoix(pick: Pick<ManaPick, "sources">, picked: Choix): { produced: string[]; aPayer: number } {
  const prises = pick.sources.flatMap((s) => (picked[s.cardId] === undefined ? [] : (s.options[picked[s.cardId]!] ?? [])));
  const cout = (c = "") => (c.match(/\{[^}]+\}/g) ?? []).reduce((n, s) => n + (/^\{\d+\}$/.test(s) ? Number(s.slice(1, -1)) : 1), 0);
  return { produced: prises.flatMap((o) => o.mana), aPayer: prises.reduce((n, o) => n + cout(o.cout), 0) };
}
