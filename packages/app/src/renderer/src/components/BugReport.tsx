import { texteErreur } from "../erreurs";
import { useState } from "react";
import { createPortal } from "react-dom";
import {
  BUG_TEXT_MAX,
  BUG_TITLE_MAX,
  bugContextOf,
  bugDecksOf,
  ENGINE_VERSION,
  PROTOCOL_VERSION,
  type BugReportInput,
} from "@magic-trims/core";
import { session, useSession } from "../session";
import { storage } from "../storage";
import { useUi } from "../ui-store";
import { Modal } from "./Modal";

/**
 * Bouton « Signaler un bug » (accueil, salon, partie) : capture de la fenêtre au clic, puis formulaire. Le rapport
 * part au serveur du groupe, qui ouvre un post dans le forum Discord des bugs (aucun jeton dans l'appli) ; sans
 * serveur, il est enregistré dans un dossier de ce PC.
 */
export function BugReportButton(props: { className?: string }) {
  const s = useSession();
  const { preview } = useUi();
  const [form, setForm] = useState<{ thumbnail: string | null; base: Omit<BugReportInput, "titre" | "observe" | "attendu"> } | null>(null);

  if (!window.magic) return null;

  const open = async () => {
    // Capture d'abord : le formulaire ne doit pas cacher le plateau.
    const thumbnail = await window.magic!.bug.capture().catch(() => null);
    const raw = session.rawGameView;
    const ecran = s.screen === "game" ? "partie" : s.screen === "lobby" ? "salon" : "accueil";
    const carte = preview && !preview.hidden ? (raw?.cardData[preview.cardId]?.name ?? null) : null;
    const info = await window.magic!.appInfo().catch(() => undefined);
    const inGame = s.screen !== "home";
    const mode: BugReportInput["mode"] = !inGame ? "hors-partie" : s.onlineTableId ? "en-ligne" : s.host ? "solo" : "hors-partie";
    const decks = ecran === "partie" ? bugDecksOf(raw) : undefined;
    setForm({
      thumbnail,
      base: {
        mode,
        ...(mode === "en-ligne" && s.onlineTableId ? { tableId: s.onlineTableId } : {}),
        versions: {
          ...(info?.version ? { appli: info.version } : {}),
          ...(info?.commit ? { commit: info.commit } : {}),
          moteur: info?.engine ?? ENGINE_VERSION,
          protocole: PROTOCOL_VERSION,
        },
        contexte: bugContextOf(raw, ecran, carte),
        ...(decks ? { decks } : {}),
      },
    });
  };

  return (
    <>
      <button className={props.className ?? "link"} data-testid="signaler-bug" title="Signaler un bug (capture et journal de partie joints)" onClick={() => void open()}>
        🐞 Signaler un bug
      </button>
      {/* Hors du menu qui contient le bouton (réglages de la table) : il se referme sans emporter la fenêtre. */}
      {form && createPortal(<BugReportForm thumbnail={form.thumbnail} base={form.base} onClose={() => setForm(null)} />, document.body)}
    </>
  );
}

function BugReportForm(props: { thumbnail: string | null; base: Omit<BugReportInput, "titre" | "observe" | "attendu">; onClose: () => void }) {
  const [titre, setTitre] = useState("");
  const [observe, setObserve] = useState("");
  const [attendu, setAttendu] = useState("");
  const [withCapture, setWithCapture] = useState(props.thumbnail !== null);
  const [busy, setBusy] = useState(false);
  const central = storage.getCentral();
  const { base } = props;
  const c = base.contexte;
  const rapport: BugReportInput = { ...base, titre: titre.trim(), observe: observe.trim(), attendu: attendu.trim() };
  const complete = rapport.titre.length > 0 && rapport.observe.length > 0;

  const send = async () => {
    if (!central || !complete) return;
    setBusy(true);
    const r = await window.magic!.bug.send({ url: central.url, token: central.token }, rapport, withCapture);
    setBusy(false);
    if (!r.ok) return session.toast(`Rapport non envoyé : ${r.error}`);
    session.toast("Merci ! Ton rapport est dans le forum des bugs sur Discord.", "info");
    props.onClose();
  };

  const save = async () => {
    if (!complete) return;
    setBusy(true);
    try {
      const dir = await window.magic!.bug.save(rapport, withCapture);
      session.toast(`Rapport enregistré dans ${dir} : poste-le dans le forum des bugs sur Discord.`, "info");
      props.onClose();
    } catch (err) {
      session.toast(`Enregistrement impossible : ${texteErreur(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const moment =
    c.ecran === "partie"
      ? [c.tour !== undefined ? `tour ${c.tour}` : null, c.etape, c.joueurActif ? `joueur actif ${c.joueurActif}` : null].filter(Boolean).join(", ")
      : c.ecran === "salon"
        ? "salon de la partie"
        : "menus";

  return (
    <Modal title="Signaler un bug" onClose={props.onClose} wide>
      <div className="bug-report">
        <label>
          Titre
          <input
            data-testid="bug-titre"
            value={titre}
            maxLength={BUG_TITLE_MAX}
            placeholder="Ex. : Sol Ring ne donne qu'un seul mana"
            onChange={(e) => setTitre(e.target.value)}
            autoFocus
          />
        </label>
        <label>
          Ce qui s'est passé
          <textarea data-testid="bug-observe" rows={4} maxLength={BUG_TEXT_MAX} value={observe} onChange={(e) => setObserve(e.target.value)} />
        </label>
        <label>
          Ce que j'attendais que le jeu fasse
          <textarea data-testid="bug-attendu" rows={3} maxLength={BUG_TEXT_MAX} value={attendu} onChange={(e) => setAttendu(e.target.value)} />
        </label>
        <div className="bug-report-joint">
          {props.thumbnail && <img src={props.thumbnail} alt="Capture de la fenêtre au moment du clic" />}
          <div>
            {props.thumbnail ? (
              <label className="bug-report-check">
                <input type="checkbox" checked={withCapture} onChange={(e) => setWithCapture(e.target.checked)} />
                Joindre cette capture
              </label>
            ) : (
              <p className="hint">Capture impossible.</p>
            )}
            <p className="hint">
              Joint automatiquement : le moment ({moment}){c.carte ? `, la carte « ${c.carte} »` : ""}
              {base.mode !== "hors-partie" ? ", le journal complet de la partie (rejouable), les decks" : ""}, les versions de l'appli
              et du moteur.
            </p>
          </div>
        </div>
        <footer className="bug-report-actions">
          {!central && <span className="hint">Connecte-toi au serveur du groupe (accueil) pour l'envoyer directement sur Discord.</span>}
          <button onClick={() => void save()} disabled={busy || !complete}>
            Enregistrer sur ce PC
          </button>
          <button className="primary" data-testid="bug-envoyer" onClick={() => void send()} disabled={busy || !complete || !central}>
            {busy ? "Envoi…" : "Envoyer sur Discord"}
          </button>
        </footer>
      </div>
    </Modal>
  );
}
