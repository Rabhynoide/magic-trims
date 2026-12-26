import { useEffect, useState, useSyncExternalStore } from "react";
import { canBeCommander, nomDansLigneDeDeck, type CardData } from "@magic-trims/core";
import { cardText, dataImage, supportOf } from "../cards";
import { localizer } from "../localization";
import type { InfosCarte } from "./logique";

/** Cartes d'une édition (Scryfall), par numéro de collection, chargées une fois par édition. */
const editions = new Map<string, Promise<Map<string, CardData>>>();

export function chargerEdition(code: string): Promise<Map<string, CardData>> {
  const code0 = code.toLowerCase();
  let p = editions.get(code0);
  if (!p) {
    p = (window.magic?.editionCards(code0) ?? Promise.resolve([])).then((cartes) => new Map(cartes.map((c) => [c.collectorNumber.toLowerCase(), c])));
    editions.set(code0, p);
    // Échec (pas d'Internet, Scryfall limité) : on pourra réessayer au lieu de garder l'erreur.
    p.catch(() => editions.delete(code0));
  }
  return p;
}

export interface EtatEdition {
  cartes: Map<string, CardData> | null;
  erreur: string | null;
}

/** Charge les éditions demandées ; `cartes` regroupe toutes les cartes reçues, clé « édition/numéro ». */
export function useEditions(codes: string[]): EtatEdition & { recharger(): void } {
  const [etat, setEtat] = useState<EtatEdition>({ cartes: null, erreur: null });
  const [essai, setEssai] = useState(0);
  const cle = codes.join(",");
  useEffect(() => {
    let vivant = true;
    setEtat((e) => (e.cartes ? { ...e, erreur: null } : { cartes: null, erreur: null }));
    void Promise.all(codes.map((c) => chargerEdition(c).then((m) => [c, m] as const))).then(
      (liste) => {
        if (!vivant) return;
        const tout = new Map<string, CardData>();
        for (const [c, m] of liste) for (const [n, d] of m) tout.set(`${c.toLowerCase()}/${n}`, d);
        setEtat({ cartes: tout, erreur: null });
      },
      (err: unknown) => vivant && setEtat({ cartes: null, erreur: err instanceof Error ? err.message : "Cartes indisponibles pour l'instant." }),
    );
    return () => {
      vivant = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cle, essai]);
  return { ...etat, recharger: () => setEssai((n) => n + 1) };
}

/** Re-rend le composant quand une traduction de carte arrive. */
export function useLangueCartes(): number {
  return useSyncExternalStore(localizer.subscribe, () => localizer.version);
}

/** Carte traduite dans la langue du joueur (anglais en repli). */
export function traduite(c: CardData): CardData {
  return localizer.card(c);
}

/** Nom affiché d'une carte : traduit si on le connaît, sinon le nom Oracle anglais. */
export function nomAffiche(c: CardData | undefined, repli: string): string {
  return c ? cardText(traduite(c)).name : repli;
}

export function imageCarte(c: CardData | undefined, taille: "small" | "normal" | "large" = "small"): string | null {
  return c ? dataImage(traduite(c), taille) : null;
}

export function infosDe(c: CardData): InfosCarte {
  return { typeLine: c.typeLine, peutEtreCommandant: canBeCommander(c), geree: supportOf(c).level === "full" };
}

/** Cartes (par nom) des commandants d'un préconstruit, pour les afficher traduites avec leur image. */
export function useCommandants(noms: string[]): Map<string, CardData> {
  const [m, setM] = useState<Map<string, CardData>>(new Map());
  const cle = noms.join("|");
  useEffect(() => {
    let vivant = true;
    if (noms.length === 0 || !window.magic) return;
    void window.magic.resolveCards(noms.map((n) => `1 ${nomDansLigneDeDeck(n)}`)).then(
      (r) => vivant && setM(new Map(r.flatMap((c, i) => (c ? [[noms[i]!, c] as const] : [])))),
      () => undefined,
    );
    return () => {
      vivant = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cle]);
  return m;
}
