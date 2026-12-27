import { useEchap } from "../components/useEchap";
import { CardLanguageSelect, DeckTranslationsButton } from "../components/CardLanguage";
import { CentralPanel } from "../components/CentralPanel";
import { UpdateCheckButton } from "../components/UpdateCheckButton";
import { BugReportButton } from "../components/BugReport";
import type { Community } from "../community";
import type { SavedDeck } from "../storage";
import { Panneau } from "./Panneau";

/** « Compte et réglages » : nom, connexion au groupe, langue des cartes, mises à jour, signalement. */
export function PanneauReglages(props: {
  community: Community;
  nom: string;
  /** Nom du compte Discord, non modifiable (`null` : hors connexion). */
  nomDiscord: string | null;
  onNom(valeur: string): void;
  decks: SavedDeck[];
  version: string | null;
  onFermer(): void;
}) {
  const inApp = Boolean(window.magic);
  useEchap(props.onFermer);
  return (
    <Panneau titre="Compte et réglages" testid="panneau-reglages" onFermer={props.onFermer}>
      <ChampNom nom={props.nom} nomDiscord={props.nomDiscord} onNom={props.onNom} />
      {props.nomDiscord !== null && <p className="hint">Nom de ton compte Discord, repris automatiquement.</p>}
      <CentralPanel community={props.community} />
      <div className="row">
        <CardLanguageSelect label="Langue des cartes" />
        {inApp && <DeckTranslationsButton decks={props.decks.map((d) => d.deck)} />}
      </div>
      <p className="hint hp-bas">
        {props.version && <>Version {props.version}</>}
        {inApp && <UpdateCheckButton />}
        {inApp && <BugReportButton />}
      </p>
    </Panneau>
  );
}

export function ChampNom(props: { nom: string; nomDiscord: string | null; onNom(valeur: string): void }) {
  return (
    <label className="field">
      Ton nom
      <input
        data-testid="nom-joueur"
        value={props.nomDiscord ?? props.nom}
        onChange={(e) => props.onNom(e.target.value)}
        maxLength={24}
        placeholder="Pseudo"
        readOnly={props.nomDiscord !== null}
        {...(props.nomDiscord !== null ? { title: "Nom de ton compte Discord" } : {})}
      />
    </label>
  );
}
