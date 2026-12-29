import { texteErreur } from "../erreurs";
import { useState } from "react";
import { Modal } from "../components/Modal";
import { useLocalized } from "../components/builder/common";
import { traduireNoms } from "../localization";
import { session } from "../session";
import { storage, type SavedDeck } from "../storage";
import type { DeckImportResult } from "../../../shared/api";

const PLACEHOLDER = `Commander
1 Atraxa, Praetors' Voice

Deck
1 Sol Ring
1 Command Tower
…`;

/** Importer un deck (Moxfield, deckstats, Archidekt…) : coller la liste ou un lien, vérifier, enregistrer. */
export function DeckImport(props: { onClose: () => void; onSaved: (deck: SavedDeck) => void }) {
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<DeckImportResult | null>(null);

  const run = async () => {
    const api = window.magic;
    if (!api) return session.toast("L'import de deck n'est possible que dans l'appli Windows.");
    setBusy(true);
    try {
      const r = await api.importDeck(text);
      setResult(r);
      if (!name && r.name) setName(r.name);
      else if (!name && r.deck.commanders[0]) setName(r.deck.commanders.map((c) => c.name).join(" & "));
    } catch (err) {
      session.toast(`Import impossible : ${texteErreur(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (!result) return;
    const deck: SavedDeck = {
      id: crypto.randomUUID(),
      name: name.trim() || "Deck sans nom",
      text: result.text ?? text,
      deck: result.deck,
      importedAt: Date.now(),
      ...(result.sourceUrl ? { sourceUrl: result.sourceUrl } : {}),
    };
    if (!storage.setDecks([...storage.getDecks(), deck])) return session.toast("Enregistrement impossible : l'espace de l'appli est plein. Supprime un deck dont tu ne te sers plus.");
    props.onSaved(deck);
  };

  useLocalized();
  const count = result ? result.deck.commanders.length + result.deck.cards.reduce((n, c) => n + c.quantity, 0) : 0;

  return (
    <Modal title="Importer un deck" onClose={props.onClose} wide>
      <div className="import-aide">
        <div>
          <h3>Archidekt, deckstats.net</h3>
          <p>Colle le lien du deck (il doit être public). Tu pourras le resynchroniser depuis « Modifier ».</p>
        </div>
        <div>
          <h3>Moxfield</h3>
          <p>
            Dans ton deck, <strong>Export</strong> → <strong>Copy for Moxfield</strong>, puis colle la liste ici.
          </p>
        </div>
        <div>
          <h3>Autre liste</h3>
          <p>Une carte par ligne, avec le commandant sous une ligne « Commander ».</p>
        </div>
      </div>
      <textarea
        className="deck-text"
        value={text}
        placeholder={PLACEHOLDER}
        onChange={(e) => {
          setText(e.target.value);
          setResult(null);
        }}
        spellCheck={false}
      />
      <div className="row">
        <button className="primary" disabled={busy || !text.trim()} onClick={() => void run()}>
          {busy ? "Recherche des cartes sur Scryfall…" : "Vérifier le deck"}
        </button>
      </div>
      {result?.sourceUrl && (
        <p className="hint">Lien gardé : le deck pourra être resynchronisé depuis « Modifier ».</p>
      )}
      {result && (
        <div className="import-result">
          <p>
            <strong>{count} cartes</strong>
            {result.deck.commanders.length > 0
              ? ` · commandant : ${result.deck.commanders.map((c) => c.name).join(" & ")}`
              : ""}
          </p>
          {result.unresolved.length > 0 && (
            <div className="issue issue-error">
              Introuvables sur Scryfall : {result.unresolved.map((e) => `${e.name} (ligne ${e.line})`).join(", ")}
            </div>
          )}
          {result.parseErrors.length > 0 && (
            <div className="issue issue-warning">
              Lignes ignorées : {result.parseErrors.map((e) => `ligne ${e.line} « ${e.text.trim()} »`).join(", ")}
            </div>
          )}
          {result.issues.map((i) => (
            <div key={i.message} className={`issue issue-${i.level}`}>
              {traduireNoms(result.deck, i.message)}
            </div>
          ))}
          {result.issues.length === 0 && result.unresolved.length === 0 && (
            <div className="issue issue-ok">Deck valide pour le Commander.</div>
          )}
          <label className="field">
            Nom du deck
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          </label>
          <div className="row">
            <button className="primary" onClick={save} disabled={result.deck.commanders.length === 0}>
              Enregistrer le deck
            </button>
            {result.deck.commanders.length === 0 && (
              <span className="hint">Ajoute une section « Commander » à la liste pour pouvoir l'enregistrer.</span>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
