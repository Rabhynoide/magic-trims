import { messageErreur } from "./campagne/useCampagne";
import { texteErreur } from "./erreurs";
import { useCallback, useEffect, useState } from "react";
import type { CarteCollection } from "@magic-trims/core";
import { loadPrecons, preconText } from "./precons";
import { storage, type CentralSettings, type SavedDeck } from "./storage";

/**
 * Collection et decks du mode Campagne. Tout vit sur le serveur du groupe (en ligne obligatoire) : rien n'est gardé
 * dans les decks de la Partie libre. Un deck peut contenir des cartes pas encore possédées : il est enregistré mais ne
 * se joue pas (refus de l'hôte de la table). Un serveur pas à jour refuse encore de l'enregistrer.
 */

export interface CampagneDecks {
  /** `null` tant que le serveur n'a pas répondu. */
  decks: SavedDeck[] | null;
  collection: CarteCollection[] | null;
  error: string | null;
  /** Problème qui n'empêche pas d'utiliser les autres decks (deck de départ non préparé). */
  avertissement: string | null;
  reload(): void;
  /** Enregistre un deck ; renvoie le message d'erreur du serveur, ou `null`. */
  save(deck: SavedDeck): Promise<string | null>;
  remove(deck: SavedDeck): Promise<string | null>;
}

/** Identifiant du deck créé d'office à partir du préconstruit de départ (fixe : supprimé par le joueur, il n'est pas recréé). */
export const idDeckDepart = (preconId: string) => `depart-${preconId.replace(/[^a-z0-9-]+/gi, "-")}`;

/**
 * Le préconstruit de départ est aussi un deck de Campagne, prêt à jouer : on l'enregistre sur le serveur s'il n'y a
 * jamais été (y compris pour un joueur qui a choisi son départ avec une version précédente). Renvoie son erreur, ou
 * `null` s'il n'y avait rien à faire ou si c'est fait.
 */
async function creerDeckDepart(conn: CentralSettings, connus: { id: string }[]): Promise<{ cree: boolean; erreur: string | null }> {
  const rien = { cree: false, erreur: null };
  const api = window.magic!;
  const etat = await api.central.campagneEtat(conn);
  if (!etat.ok) return { cree: false, erreur: etat.error };
  const { departId } = etat.value;
  if (!departId || connus.some((d) => d.id === idDeckDepart(departId))) return rien;
  const precon = (await loadPrecons()).decks.find((p) => p.id === departId);
  if (!precon) return { cree: false, erreur: "Ton préconstruit de départ n'est pas connu de cette version de l'appli : mets-la à jour." };
  const text = preconText(precon);
  const result = await api.importDeck(text);
  if (result.unresolved.length > 0) return { cree: false, erreur: `Cartes introuvables : ${result.unresolved.map((e) => e.name).join(", ")}` };
  const r = await api.central.campagnePutDeck(conn, { id: idDeckDepart(departId), name: precon.name, text, deck: result.deck, updatedAt: Date.now() });
  return r.ok ? { cree: true, erreur: null } : { cree: false, erreur: r.error };
}

/** Charge (et met à jour) les decks de Campagne et la collection du compte. */
export function useCampagneDecks(actif = true): CampagneDecks {
  const [decks, setDecks] = useState<SavedDeck[] | null>(null);
  const [collection, setCollection] = useState<CarteCollection[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [avertissement, setAvertissement] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    if (!actif) return;
    const conn = storage.getCentral();
    const api = window.magic?.central;
    if (!conn || !api) {
      setError("Connecte-toi au serveur du groupe pour utiliser les decks de Campagne.");
      return;
    }
    let live = true;
    void (async () => {
      let [infos, cartes] = await Promise.all([api.campagneListDecks(conn), api.campagneCollection(conn)]);
      if (!live) return;
      if (!infos.ok || !cartes.ok) return setError(!infos.ok ? messageErreur(infos) : !cartes.ok ? messageErreur(cartes) : null);
      const depart = await creerDeckDepart(conn, infos.value).catch((err: unknown) => ({ cree: false, erreur: texteErreur(err) }));
      if (depart.cree) infos = await api.campagneListDecks(conn);
      if (!live) return;
      if (!infos.ok) return setError(messageErreur(infos));
      const list = await Promise.all(infos.value.filter((d) => !d.deleted).map((d) => api.campagneGetDeck(conn, d.id)));
      if (!live) return;
      const failed = list.find((r) => !r.ok);
      if (failed && !failed.ok) return setError(messageErreur(failed));
      // Deck de départ impossible à préparer : les autres decks restent utilisables, l'erreur est affichée.
      setAvertissement(depart.erreur ? `Ton deck de départ n'a pas pu être préparé : ${depart.erreur}` : null);
      setError(null);
      setCollection(cartes.value);
      setDecks(
        list
          .flatMap((r) => (r.ok ? [r.value] : []))
          .map((d): SavedDeck => ({ id: d.id, name: d.name, text: d.text, deck: d.deck, importedAt: d.updatedAt, updatedAt: d.updatedAt }))
          .sort((a, b) => a.name.localeCompare(b.name, "fr")),
      );
    })();
    return () => {
      live = false;
    };
  }, [tick, actif]);

  const save = useCallback(async (deck: SavedDeck): Promise<string | null> => {
    const conn = storage.getCentral();
    const api = window.magic?.central;
    if (!conn || !api) return "Connexion au serveur du groupe impossible.";
    const r = await api.campagnePutDeck(conn, { id: deck.id, name: deck.name, text: deck.text, deck: deck.deck, updatedAt: Date.now() });
    if (!r.ok) {
      // Ancien serveur : il refusait tout deck contenant une carte hors collection.
      return r.error.includes("Cartes absentes de ta collection") ? `${r.error} (le serveur du groupe doit être mis à jour pour garder un deck incomplet)` : r.error;
    }
    if (!r.value.applied) return "Ce deck a été modifié ailleurs depuis : recharge-le avant de l'enregistrer.";
    setDecks((old) => (old ? [...old.filter((d) => d.id !== deck.id), { ...deck, updatedAt: r.value.updatedAt }].sort((a, b) => a.name.localeCompare(b.name, "fr")) : old));
    return null;
  }, []);

  const remove = useCallback(async (deck: SavedDeck): Promise<string | null> => {
    const conn = storage.getCentral();
    const api = window.magic?.central;
    if (!conn || !api) return "Connexion au serveur du groupe impossible.";
    const r = await api.campagneDeleteDeck(conn, deck.id, Date.now());
    if (!r.ok) return messageErreur(r);
    setDecks((old) => (old ? old.filter((d) => d.id !== deck.id) : old));
    return null;
  }, []);

  return { decks, collection, error, avertissement, reload, save, remove };
}
