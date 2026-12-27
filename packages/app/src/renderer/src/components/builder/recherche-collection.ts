import { useEffect, useMemo, useState } from "react";
import { canBeCommander, cardRoles, estTerrainDeBase, isRawQuery, nomDansLigneDeDeck, type CardData, type CardSearchFilters, type SearchOrder } from "@magic-trims/core";
import { sansAccents } from "../../campagne/logique";

/**
 * Recherche dans la collection (deck de Campagne), sur ce PC : les cartes possédées sont peu nombreuses face aux
 * 30 000 du catalogue, les chercher page par page chez Scryfall serait long et en oublierait.
 */

const ORDRE_COULEURS = "WUBRG";
const TERRAINS = ["Plains", "Island", "Swamp", "Mountain", "Forest", "Wastes"];
const mots = (texte: string) => sansAccents(texte).split(/\s+/).filter((m) => /[\p{L}\p{N}]/u.test(m));

/** Ces critères demandent-ils Scryfall (syntaxe avancée, rareté, popularité, date) ? */
export function rechercheLocalePossible(f: CardSearchFilters, ordre: SearchOrder): boolean {
  return !isRawQuery(f.text.trim()) && !f.rarity && (ordre === "name" || ordre === "cmc" || ordre === "color");
}

const texteDe = (c: CardData) => sansAccents([c.oracleText, ...(c.faces ?? []).map((f) => f.oracleText)].join("\n"));

/** Mêmes critères que `buildCardQuery`, appliqués à une carte ; `nomTraduit` : nom dans la langue du joueur. */
export function carteCorrespond(c: CardData, f: CardSearchFilters, nomTraduit: string): boolean {
  if (c.commanderLegality !== "legal") return false;
  const demandes = mots(f.text);
  if (demandes.length > 0) {
    const noms = [sansAccents(c.name), sansAccents(nomTraduit)];
    if (!noms.some((n) => demandes.every((m) => n.includes(m)))) return false;
  }
  const oracle = mots(f.oracle);
  if (oracle.length > 0) {
    const texte = texteDe(c);
    if (!oracle.every((m) => texte.includes(m))) return false;
  }
  const types = sansAccents(c.typeLine);
  if (f.types.length > 0 && !f.types.some((t) => types.includes(t.toLowerCase()))) return false;
  if (!mots(f.subtype).every((m) => types.includes(m))) return false;
  if (f.colors.length > 0) {
    const voulues = f.colors.filter((x) => x !== "C");
    if (c.colors.length !== voulues.length || !voulues.every((x) => c.colors.includes(x))) return false;
  }
  if (f.mvMin !== null && c.manaValue < f.mvMin) return false;
  if (f.mvMax !== null && c.manaValue > f.mvMax) return false;
  if (f.role && !cardRoles(c).includes(f.role)) return false;
  if (f.commander && !canBeCommander(c)) return false;
  if (f.identity && !c.colorIdentity.every((x) => f.identity!.includes(x))) return false;
  // Sans aucun critère, les terrains de base (toujours disponibles) n'encombrent pas la liste.
  const sansCritere = !f.text.trim() && !f.oracle.trim() && !f.subtype.trim() && f.types.length + f.colors.length === 0 && f.mvMin === null && f.mvMax === null && !f.role && !f.commander;
  return !(sansCritere && estTerrainDeBase(c.name));
}

/** Cartes de la collection qui répondent aux critères, triées. */
export function chercherCollection(cartes: readonly CardData[], f: CardSearchFilters, ordre: SearchOrder, nomAffiche: (c: CardData) => string): CardData[] {
  const couleur = (c: CardData) => (c.colors.length === 0 ? 99 : c.colors.length > 1 ? 10 + c.colors.length : ORDRE_COULEURS.indexOf(c.colors[0]!));
  return cartes
    .map((c) => ({ c, nom: nomAffiche(c) }))
    .filter(({ c, nom }) => carteCorrespond(c, f, nom))
    .sort((a, b) => (ordre === "cmc" ? a.c.manaValue - b.c.manaValue : ordre === "color" ? couleur(a.c) - couleur(b.c) : 0) || a.nom.localeCompare(b.nom, "fr"))
    .map(({ c }) => c);
}

/** Cartes demandées à la fois : la première ouverture (rien en cache) montre les cartes au fil de leur arrivée. */
const PAQUET = 150;

export interface CartesCollection {
  /** `null` : rien reçu encore. */
  cartes: CardData[] | null;
  /** Avancement du chargement, `null` une fois fini. */
  reste: { recues: number; total: number } | null;
  /** Scryfall n'a pas répondu : la recherche ordinaire prend le relais. */
  echec: boolean;
}

/** Cartes de la collection et terrains de base (gardées sur ce PC après le premier chargement). */
export function useCartesCollection(owned: Set<string> | null): CartesCollection {
  const [etat, setEtat] = useState<CartesCollection>({ cartes: null, reste: null, echec: false });
  const noms = useMemo(() => (owned ? [...TERRAINS, ...owned] : null), [owned]);
  useEffect(() => {
    const api = window.magic;
    if (!noms || !api) return;
    let vivant = true;
    void (async () => {
      const parOracle = new Map<string, CardData>();
      try {
        for (let i = 0; i < noms.length; i += PAQUET) {
          const recues = await api.resolveCards(noms.slice(i, i + PAQUET).map((n) => `1 ${nomDansLigneDeDeck(n)}`));
          if (!vivant) return;
          for (const c of recues) if (c) parOracle.set(c.oracleId, c);
          const fait = i + PAQUET;
          setEtat({ cartes: [...parOracle.values()], reste: fait < noms.length ? { recues: fait, total: noms.length } : null, echec: false });
        }
      } catch {
        if (vivant) setEtat({ cartes: null, reste: null, echec: true });
      }
    })();
    return () => {
      vivant = false;
    };
  }, [noms]);
  return etat;
}
