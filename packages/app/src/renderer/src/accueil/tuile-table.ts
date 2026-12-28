import { de } from "../francais";
import type { TablesEnLigne } from "../components/OnlineTables";
import type { Community } from "../community";
import { session } from "../session";
import type { Tuile } from "./Heros";

/** Tuile de l'accueil : ma table, sinon la première table à rejoindre, sinon de quoi en créer une. */
export function tuileTable(props: { community: Community; tables: TablesEnLigne; campagne: boolean; creer(): void; reglages(): void }): Tuile {
  const { community, tables, campagne } = props;
  const testid = "tuile-table";
  if (!community.settings)
    return { testid, titre: "Jouer avec tes amis", texte: "Connecte-toi avec Discord", action: "Connexion", onClick: props.reglages };
  if (community.status === "error")
    return { testid, titre: "Serveur injoignable", texte: community.expired ? "Connexion expirée" : "Le solo reste disponible", action: "Voir", onClick: props.reglages };
  // Serveur tombé pendant que l'appli est ouverte : la dernière liste reçue ne vaut plus rien.
  if (tables.error)
    return { testid, titre: "Serveur injoignable", texte: "Le solo reste disponible", action: "Voir", onClick: props.creer };
  const ouvertes = (tables.data?.tables ?? []).filter((t) => !t.finished && (t.campagne === true) === campagne);
  const table = ouvertes.find((t) => t.seated) ?? ouvertes.find((t) => !t.started && t.players.length < t.maxPlayers);
  if (!table) return { testid, titre: "Table en ligne", texte: "Aucune table ouverte", action: "Créer", onClick: props.creer };
  const libres = table.maxPlayers - table.players.length;
  return {
    testid,
    titre: table.mine ? "Ma table" : `Table ${de(table.creatorName)}`,
    texte: table.started ? "Partie en cours" : libres > 1 ? `${libres} places libres` : `${libres} place libre`,
    action: table.seated ? "Reprendre ma place" : "Rejoindre",
    onClick: () => void session.joinOnlineTable(table.id),
  };
}
