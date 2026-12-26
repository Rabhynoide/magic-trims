import { useCallback, useEffect, useState } from "react";
import type { CarteCollection } from "@magic-trims/core";
import { storage, type SavedDeck } from "./storage";

/**
 * Collection et decks du mode Campagne. Tout vit sur le serveur du groupe (en ligne obligatoire) : rien n'est gardé
 * dans les decks de la Partie libre. Le serveur refuse l'enregistrement d'un deck qui contient une carte absente de la
 * collection ; l'appli le signale avant, pour que le joueur voie quoi retirer.
 */

export interface CampagneDecks {
  /** `null` tant que le serveur n'a pas répondu. */
  decks: SavedDeck[] | null;
  collection: CarteCollection[] | null;
  error: string | null;
  reload(): void;
  /** Enregistre un deck ; renvoie le message d'erreur du serveur, ou `null`. */
  save(deck: SavedDeck): Promise<string | null>;
  remove(deck: SavedDeck): Promise<string | null>;
}

/** Charge (et met à jour) les decks de Campagne et la collection du compte. */
export function useCampagneDecks(actif = true): CampagneDecks {
  const [decks, setDecks] = useState<SavedDeck[] | null>(null);
  const [collection, setCollection] = useState<CarteCollection[] | null>(null);
  const [error, setError] = useState<string | null>(null);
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
      const [infos, cartes] = await Promise.all([api.campagneListDecks(conn), api.campagneCollection(conn)]);
      if (!live) return;
      if (!infos.ok || !cartes.ok) return setError(!infos.ok ? infos.error : !cartes.ok ? cartes.error : null);
      const list = await Promise.all(infos.value.filter((d) => !d.deleted).map((d) => api.campagneGetDeck(conn, d.id)));
      if (!live) return;
      const failed = list.find((r) => !r.ok);
      if (failed && !failed.ok) return setError(failed.error);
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
    if (!r.ok) return r.error;
    if (!r.value.applied) return "Ce deck a été modifié ailleurs depuis : recharge-le avant de l'enregistrer.";
    setDecks((old) => (old ? [...old.filter((d) => d.id !== deck.id), { ...deck, updatedAt: r.value.updatedAt }].sort((a, b) => a.name.localeCompare(b.name, "fr")) : old));
    return null;
  }, []);

  const remove = useCallback(async (deck: SavedDeck): Promise<string | null> => {
    const conn = storage.getCentral();
    const api = window.magic?.central;
    if (!conn || !api) return "Connexion au serveur du groupe impossible.";
    const r = await api.campagneDeleteDeck(conn, deck.id, Date.now());
    if (!r.ok) return r.error;
    setDecks((old) => (old ? old.filter((d) => d.id !== deck.id) : old));
    return null;
  }, []);

  return { decks, collection, error, reload, save, remove };
}
