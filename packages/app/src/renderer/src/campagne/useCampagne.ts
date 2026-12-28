import { useCallback, useEffect, useRef, useState } from "react";
import type { CarteCollection, CatalogueBoutique, EtatCampagne, ResultatAchat } from "@magic-trims/core";
import type { CentralResult } from "../../../shared/api";
import { storage, type CentralSettings } from "../storage";

const storageCentral = () => storage.getCentral();
import { appelerServeur, envoyer, nouvelIdentifiant, operationEnAttente, oublierOperation, type Demande, type Operation } from "./operations";

/** Message clair pour une erreur du serveur central. */
export function messageErreur(r: { error: string; status: number }): string {
  if (r.status === 401) return "Ta connexion au groupe a expiré : reconnecte-toi avec Discord dans « Compte et réglages ».";
  if (r.status === 0) return `Vérifie ta connexion puis réessaie. ${r.error}`;
  // Réponse d'un serveur à une adresse qu'il ne connaît pas encore (à distinguer de « Deck inconnu. », etc.).
  if (r.status === 404 && r.error === "Adresse inconnue.") return "Le serveur du groupe est trop ancien pour cette fonction : il doit être mis à jour.";
  return r.error;
}

export const compteDe = (c: CentralSettings) => `${c.url}|${c.member.id}`;

export interface DonneesCampagne {
  etat: EtatCampagne | null;
  collection: CarteCollection[] | null;
  erreur: string | null;
  chargement: boolean;
  recharger(): void;
  /** Applique le résultat d'un achat sans tout recharger : solde, cartes nouvelles. */
  appliquer(r: ResultatAchat): void;
}

/** Pièces, préconstruit de départ et collection du joueur (chargés ensemble à l'ouverture de la Campagne). */
export function useDonneesCampagne(conn: CentralSettings): DonneesCampagne {
  const [etat, setEtat] = useState<EtatCampagne | null>(null);
  const [collection, setCollection] = useState<CarteCollection[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [chargement, setChargement] = useState(true);
  const [essai, setEssai] = useState(0);
  useEffect(() => {
    let vivant = true;
    const api = window.magic?.central;
    if (!api) {
      setErreur("La Campagne n'est accessible que dans l'appli Windows.");
      setChargement(false);
      return;
    }
    setChargement(true);
    setErreur(null);
    void Promise.all([api.campagneEtat(conn), api.campagneCollection(conn)]).then(([e, c]) => {
      if (!vivant) return;
      if (!e.ok) setErreur(messageErreur(e));
      else if (!c.ok) setErreur(messageErreur(c));
      else {
        setEtat(e.value);
        setCollection(c.value);
      }
      setChargement(false);
    });
    return () => {
      vivant = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn.url, conn.token, essai]);
  const appliquer = useCallback((r: ResultatAchat) => {
    setEtat((e) => (e ? { ...e, pieces: r.pieces, commence: e.commence || r.type === "depart", departId: r.type === "depart" ? r.source : e.departId, cartesEnCollection: e.cartesEnCollection + r.cartes.filter((c) => c.nouvelle).length } : e));
    setCollection((l) => {
      if (!l) return l;
      const connues = new Set(l.map((c) => `${c.edition}/${c.numero}`));
      const nouvelles = r.cartes.filter((c) => c.nouvelle && !connues.has(`${c.edition.toLowerCase()}/${c.numero}`)).map((c) => ({ nom: c.nom, edition: c.edition.toLowerCase(), numero: c.numero, depuis: Date.now() }));
      return nouvelles.length > 0 ? [...l, ...nouvelles] : l;
    });
  }, []);
  return { etat, collection, erreur, chargement, recharger: () => setEssai((n) => n + 1), appliquer };
}

/** Pièces, Elo et niveaux de bot du joueur pour le salon d'une partie Campagne (rien tant que `actif` est faux). */
export function useEtatSalon(actif: boolean): EtatCampagne | null {
  const [etat, setEtat] = useState<EtatCampagne | null>(null);
  useEffect(() => {
    const conn = storageCentral();
    if (!actif || !conn) return;
    let vivant = true;
    void window.magic?.central.campagneEtat(conn).then((r) => {
      if (vivant && r.ok) setEtat(r.value);
    });
    return () => {
      vivant = false;
    };
  }, [actif]);
  return etat;
}

/** Catalogue de la boutique, chargé à la première ouverture de la Boutique. */
export function useBoutique(conn: CentralSettings, actif: boolean): { catalogue: CatalogueBoutique | null; erreur: string | null; recharger(): void } {
  const [catalogue, setCatalogue] = useState<CatalogueBoutique | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [essai, setEssai] = useState(0);
  useEffect(() => {
    if (!actif || catalogue) return;
    let vivant = true;
    void window.magic?.central.campagneBoutique(conn).then((r: CentralResult<CatalogueBoutique>) => {
      if (!vivant) return;
      if (r.ok) setCatalogue(r.value);
      else setErreur(messageErreur(r));
    });
    return () => {
      vivant = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actif, essai]);
  return { catalogue, erreur, recharger: () => (setErreur(null), setEssai((n) => n + 1)) };
}

export interface Achats {
  enCours: boolean;
  erreur: string | null;
  /** Demande restée sans réponse (coupure) : à renvoyer telle quelle, sans risque de double débit. */
  enAttente: Operation | null;
  lancer(demande: Demande): Promise<void>;
  renvoyer(): Promise<void>;
  abandonner(): void;
}

/**
 * Achats de la Campagne. Une seule demande à la fois ; après une coupure, la même demande (même identifiant)
 * peut être renvoyée, le serveur ne la débitant qu'une fois.
 */
export function useAchats(conn: CentralSettings, onResultat: (r: ResultatAchat, d: Demande) => void): Achats {
  const compte = compteDe(conn);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enAttente, setEnAttente] = useState<Operation | null>(() => operationEnAttente(compte));
  const occupe = useRef(false);

  const executer = useCallback(
    async (op: Operation) => {
      if (occupe.current) return;
      occupe.current = true;
      setEnCours(true);
      setErreur(null);
      try {
        const r = await envoyer(compte, conn, op, appelerServeur);
        if (r.ok) {
          setEnAttente(null);
          onResultat(r.value, op.demande);
        } else if (r.status >= 400 && r.status < 500) {
          setEnAttente(null);
          setErreur(messageErreur(r));
        } else {
          setEnAttente(op);
          setErreur(`${messageErreur(r)} Ton achat est gardé : tu peux le renvoyer, il ne sera débité qu'une seule fois.`);
        }
      } finally {
        occupe.current = false;
        setEnCours(false);
      }
    },
    [compte, conn, onResultat],
  );

  return {
    enCours,
    erreur,
    enAttente,
    lancer: async (demande) => {
      if (enAttente) return;
      await executer({ opId: nouvelIdentifiant(), demande, depuis: Date.now() });
    },
    renvoyer: async () => {
      if (enAttente) await executer(enAttente);
    },
    abandonner: () => {
      oublierOperation(compte);
      setEnAttente(null);
      setErreur(null);
    },
  };
}
