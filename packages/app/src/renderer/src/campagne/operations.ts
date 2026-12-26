import type { CentralConnection, ResultatAchat } from "@magic-trims/core";
import type { CentralResult } from "../../../shared/api";

/**
 * Achats de la Campagne sans double débit. Chaque demande reçoit un identifiant avant d'être envoyée et
 * est gardée sur ce PC jusqu'à une vraie réponse du serveur : après une coupure (pas de réponse), on renvoie
 * la MÊME demande avec le MÊME identifiant, et le serveur rend le résultat déjà obtenu sans débiter une seconde fois.
 */

export type Demande =
  | { type: "depart"; preconId: string }
  | { type: "booster"; edition?: string }
  | { type: "carte"; nom: string; edition: string; numero: string }
  | { type: "precon"; preconId: string };

export interface Operation {
  opId: string;
  demande: Demande;
  /** Moment de la première tentative (ms). */
  depuis: number;
}

export interface Stockage {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

const CLE = "magic-trims.campagne.operation";

function stockageLocal(): Stockage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** Clé propre au compte : deux comptes sur le même PC ne se mélangent pas. */
const cleDe = (compte: string) => `${CLE}.${compte}`;

export function nouvelIdentifiant(): string {
  const c = globalThis.crypto;
  return typeof c?.randomUUID === "function" ? c.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/** Demande restée sans réponse, à renvoyer ou à abandonner. */
export function operationEnAttente(compte: string, stockage: Stockage | null = stockageLocal()): Operation | null {
  try {
    const brut = stockage?.getItem(cleDe(compte));
    if (!brut) return null;
    const op = JSON.parse(brut) as Operation;
    return typeof op?.opId === "string" && op.demande && typeof op.demande.type === "string" ? op : null;
  } catch {
    return null;
  }
}

export function garderOperation(compte: string, op: Operation, stockage: Stockage | null = stockageLocal()): void {
  try {
    stockage?.setItem(cleDe(compte), JSON.stringify(op));
  } catch {
    // Stockage plein : l'achat reste possible, seul le renvoi après redémarrage est perdu.
  }
}

export function oublierOperation(compte: string, stockage: Stockage | null = stockageLocal()): void {
  try {
    stockage?.removeItem(cleDe(compte));
  } catch {
    // Rien à oublier.
  }
}

/** Le serveur a-t-il répondu pour de bon ? Pas de réponse (coupure, délai) ou erreur du serveur : à renvoyer. */
export function reponseDefinitive(r: CentralResult<unknown>): boolean {
  return r.ok || (r.status >= 400 && r.status < 500);
}

export type Appel = (conn: CentralConnection, op: Operation) => Promise<CentralResult<ResultatAchat>>;

/**
 * Envoie une demande (nouvelle ou à renvoyer). La demande est gardée avant l'envoi et oubliée seulement
 * quand le serveur a répondu pour de bon ; sinon elle reste, et `envoyer` la renverra à l'identique.
 */
export async function envoyer(compte: string, conn: CentralConnection, op: Operation, appel: Appel, stockage: Stockage | null = stockageLocal()): Promise<CentralResult<ResultatAchat>> {
  garderOperation(compte, op, stockage);
  const r = await appel(conn, op);
  if (reponseDefinitive(r)) oublierOperation(compte, stockage);
  return r;
}

/** Appel réel au serveur pour une demande. */
export function appelerServeur(conn: CentralConnection, op: Operation): Promise<CentralResult<ResultatAchat>> {
  const api = window.magic?.central;
  if (!api) return Promise.resolve({ ok: false, error: "La Campagne n'est accessible que dans l'appli Windows.", status: 0 });
  const d = op.demande;
  switch (d.type) {
    case "depart": return api.campagneDepart(conn, op.opId, d.preconId);
    case "booster": return api.campagneAcheterBooster(conn, op.opId, d.edition);
    case "carte": return api.campagneAcheterCarte(conn, op.opId, d.nom, d.edition, d.numero);
    case "precon": return api.campagneAcheterPrecon(conn, op.opId, d.preconId);
  }
}
