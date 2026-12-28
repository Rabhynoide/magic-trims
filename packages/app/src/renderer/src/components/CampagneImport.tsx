import { texteErreur } from "../erreurs";
import { useEffect, useMemo, useState } from "react";
import { analyserImport, cartesAbsentes, clesPossedees, type AnalyseImport, type CarteCollection, type ResolvedDeck, type SourceDeCartes } from "@magic-trims/core";
import { traduireNoms } from "../localization";
import { useLocalized } from "./builder/common";
import { Modal } from "./Modal";
import { chargerDonnees, type DonneesCollection } from "../campagne/donnees";
import { session } from "../session";
import type { SavedDeck } from "../storage";
import type { DeckImportResult } from "../../../shared/api";

const PLACEHOLDER = `Commander
1 Atraxa, Praetors' Voice

Deck
1 Sol Ring
1 Command Tower
…`;

/** Combien de sources montrer avant « voir plus ». */
const TOP = 8;

/**
 * Importer une liste (Moxfield, deckstats, Archidekt, texte) pour un deck de Campagne : cartes possédées et manquantes,
 * et pour chaque manquante les éditions à boosters et préconstruits où la trouver. Le deck enregistré garde toute la
 * liste : les cartes manquantes y sont grisées et le deck ne se joue que lorsqu'elles sont toutes dans la collection.
 */
export function CampagneImport(props: {
  collection: CarteCollection[];
  onClose: () => void;
  /** Enregistre un deck (message d'erreur du serveur, ou `null`). */
  save: (deck: SavedDeck) => Promise<string | null>;
  /** Ouvre une autre section de la Campagne (Collection : achat à l'unité ; Boutique). */
  onSection: (section: "collection" | "boutique") => void;
}) {
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<DeckImportResult | null>(null);
  const [donnees, setDonnees] = useState<DonneesCollection | null>(null);
  const owned = useMemo(() => clesPossedees(props.collection), [props.collection]);
  useEffect(() => {
    void chargerDonnees().then(setDonnees, () => session.toast("Données des éditions indisponibles : les emplacements des cartes manquantes ne seront pas listés."));
  }, []);

  const analyse = useMemo(() => (result && donnees ? analyserImport(result.deck, owned, donnees.recherche) : null), [result, donnees, owned]);

  const run = async () => {
    if (!window.magic) return session.toast("L'import de deck n'est possible que dans l'appli Windows.");
    setBusy(true);
    try {
      const r = await window.magic.importDeck(text);
      setResult(r);
      if (!name) setName(r.name ?? r.deck.commanders.map((c) => c.name).join(" & "));
    } catch (err) {
      session.toast(`Import impossible : ${texteErreur(err)}`);
    } finally {
      setBusy(false);
    }
  };

  /** Cartes de la liste, commandants compris : un deck Commander en compte 100. */
  const total = result ? result.deck.commanders.length + result.deck.cards.reduce((n, e) => n + e.quantity, 0) : 0;

  const save = async () => {
    if (!result) return;
    const deck: SavedDeck = {
      id: crypto.randomUUID(),
      name: name.trim() || "Deck sans nom",
      text: result.text ?? text,
      deck: result.deck,
      importedAt: Date.now(),
      ...(result.sourceUrl ? { sourceUrl: result.sourceUrl } : {}),
    };
    const error = await props.save(deck);
    if (error) return session.toast(`Enregistrement impossible : ${error}`);
    const manque = cartesAbsentes(deck.deck, owned).length;
    const reste = [
      ...(manque > 0 ? [`à avoir ${manque > 1 ? `les ${manque} cartes manquantes` : "la carte manquante"}`] : []),
      ...(total !== 100 ? [`à le mettre à 100 cartes dans l'éditeur (${total} pour l'instant)`] : []),
    ];
    session.toast(`« ${deck.name} » est dans tes decks de Campagne${reste.length > 0 ? `. Pour le jouer, il te reste ${reste.join(" et ")}` : ""}.`, "info");
    props.onClose();
  };

  return (
    <Modal title="Importer une liste de deck" onClose={props.onClose} wide>
      <div className="import-aide">
        <div>
          <h3>Ta liste</h3>
          <p>Moxfield (Export → Copy for Moxfield) ou le lien d'un deck Archidekt ou deckstats. Le commandant doit être dans une section « Commander ».</p>
        </div>
        <div>
          <h3>Les cartes que tu n'as pas</h3>
          <p>Toute la liste entre dans le deck. Les manquantes sont grisées, avec l'endroit où les trouver : le deck se jouera quand tu les auras toutes.</p>
        </div>
      </div>
      <textarea
        className="deck-text"
        data-testid="import-campagne-texte"
        value={text}
        placeholder={PLACEHOLDER}
        onChange={(e) => {
          setText(e.target.value);
          setResult(null);
        }}
        spellCheck={false}
      />
      <div className="row">
        <button className="primary" data-testid="import-campagne-verifier" disabled={busy || !text.trim()} onClick={() => void run()}>
          {busy ? "Recherche des cartes sur Scryfall…" : "Vérifier la liste"}
        </button>
      </div>
      {result && (
        <div className="import-result" data-testid="import-campagne-resultat">
          {result.unresolved.length > 0 && <div className="issue issue-error">Introuvables sur Scryfall : {result.unresolved.map((e) => `${e.name} (ligne ${e.line})`).join(", ")}</div>}
          {result.parseErrors.length > 0 && (
            <div className="issue issue-warning">Lignes ignorées : {result.parseErrors.map((e) => `ligne ${e.line} « ${e.text.trim()} »`).join(", ")}</div>
          )}
          {!analyse ? (
            <p className="hint">Analyse de ta collection…</p>
          ) : (
            <>
              <p data-testid="import-campagne-bilan">
                <strong>{analyse.possedees}</strong> carte{analyse.possedees > 1 ? "s" : ""} possédée{analyse.possedees > 1 ? "s" : ""} sur {analyse.differentes} différentes ; <strong>{analyse.manquantes.length}</strong> manquante{analyse.manquantes.length > 1 ? "s" : ""} (terrains de base gratuits).
              </p>
              {total !== 100 && (
                <div className="issue issue-warning" data-testid="import-campagne-total">
                  Cette liste fait {total} carte{total > 1 ? "s" : ""}, commandant compris : il en faut 100 pour jouer. Tu pourras la compléter dans l'éditeur.
                </div>
              )}
              {analyse.manquantes.length > 0 && <Manquantes deck={result.deck} analyse={analyse} donnees={donnees} onSection={props.onSection} />}
            </>
          )}
          <label className="field">
            Nom du deck
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          </label>
          <div className="row">
            <button className="primary" data-testid="import-campagne-enregistrer" disabled={!analyse || analyse.differentes === 0} onClick={() => void save()}>
              Créer le deck
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function Manquantes(props: { deck: ResolvedDeck; analyse: AnalyseImport; donnees: DonneesCollection | null; onSection: (s: "collection" | "boutique") => void }) {
  const { analyse } = props;
  useLocalized();
  const traduire = (texte: string) => traduireNoms(props.deck, texte);
  const [tout, setTout] = useState(false);
  const nomPrecon = (s: SourceDeCartes) => s.nom;
  const liste = (sources: SourceDeCartes[]) => (tout ? sources : sources.slice(0, TOP));
  return (
    <div data-testid="import-campagne-manquantes">
      <h3>Cartes manquantes</h3>
      <ul className="import-missing">
        {analyse.manquantes.map((m) => (
          <li key={m.nom} data-testid="carte-manquante" data-nom={m.nom}>
            <strong>{m.quantite > 1 ? `${m.quantite} × ` : ""}{traduire(m.nom)}</strong>
            {" — "}
            {m.ou.editions.length > 0 && <>boosters : {m.ou.editions.slice(-3).map((e) => e.nom).join(", ")}{m.ou.editions.length > 3 ? ` et ${m.ou.editions.length - 3} autre${m.ou.editions.length > 4 ? "s" : ""}` : ""}. </>}
            {m.ou.precons.length > 0 && <>préconstruits : {m.ou.precons.slice(0, 3).map((p) => p.nom).join(", ")}{m.ou.precons.length > 3 ? ` et ${m.ou.precons.length - 3} autre${m.ou.precons.length > 4 ? "s" : ""}` : ""}. </>}
            {m.ou.exclusiveDe.length > 0 && <>exclusive de préconstruit (petite chance en booster). </>}
            {m.ou.editions.length === 0 && m.ou.precons.length === 0 && m.ou.exclusiveDe.length === 0 && <span className="hint">source inconnue.</span>}
          </li>
        ))}
      </ul>
      {analyse.editions.length > 0 && (
        <>
          <h3>Éditions à privilégier</h3>
          <p className="hint">Classées par nombre de cartes manquantes qu'elles contiennent : un booster de l'édition choisie coûte un peu plus cher qu'un booster au hasard.</p>
          <ol data-testid="import-campagne-editions">
            {liste(analyse.editions).map((e) => (
              <li key={e.id} title={traduire(e.cartes.join(", "))}>
                {e.nom} : <strong>{e.cartes.length}</strong> carte{e.cartes.length > 1 ? "s" : ""}
              </li>
            ))}
          </ol>
        </>
      )}
      {analyse.precons.length > 0 && (
        <>
          <h3>Préconstruits</h3>
          <ol data-testid="import-campagne-precons">
            {liste(analyse.precons).map((p) => (
              <li key={p.id} title={traduire(p.cartes.join(", "))}>
                {nomPrecon(p)} : <strong>{p.cartes.length}</strong> carte{p.cartes.length > 1 ? "s" : ""}
              </li>
            ))}
          </ol>
        </>
      )}
      {(analyse.editions.length > TOP || analyse.precons.length > TOP) && (
        <button className="link" onClick={() => setTout(!tout)}>
          {tout ? "Voir moins" : "Voir toutes les sources"}
        </button>
      )}
      <div className="row">
        <button onClick={() => props.onSection("boutique")}>Aller à la Boutique</button>
        <button onClick={() => props.onSection("collection")} title="Les cartes à l'unité s'achètent depuis la Collection">
          Acheter une carte à l'unité (Collection)
        </button>
      </div>
    </div>
  );
}
