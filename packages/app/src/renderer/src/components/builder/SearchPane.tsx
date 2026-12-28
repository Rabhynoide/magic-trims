import { texteErreur } from "../../erreurs";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildCardQuery,
  canBeCommander,
  estPossedee,
  CARD_ROLES,
  NO_SEARCH,
  SEARCH_ORDERS,
  type BuilderZone,
  type CardData,
  type CardRole,
  type CardSearchFilters,
  type SearchOrder,
} from "@magic-trims/core";
import { localizer } from "../../localization";
import { session } from "../../session";
import { ManaText } from "../ManaText";
import { CardImageTile, dragProps, nomConnu, SupportBadge, useLocalized, useSupports } from "./common";
import { chercherCollection, rechercheLocalePossible, useCartesCollection } from "./recherche-collection";

const TYPES = [
  ["Creature", "Créature"],
  ["Instant", "Éphémère"],
  ["Sorcery", "Rituel"],
  ["Artifact", "Artefact"],
  ["Enchantment", "Enchantement"],
  ["Planeswalker", "Planeswalker"],
  ["Land", "Terrain"],
] as const;
const COLOR_NAMES: Record<string, string> = { W: "Blanc", U: "Bleu", B: "Noir", R: "Rouge", G: "Vert", C: "Incolore" };
const RARITIES = [["", "Toutes les raretés"], ["common", "Commune"], ["uncommon", "Inhabituelle"], ["rare", "Rare"], ["mythic", "Mythique"]] as const;
/** Attente après la dernière frappe avant de chercher (Scryfall : 2 recherches par seconde au plus). */
const TYPING_MS = 450;
/** Cartes montrées à la fois : leurs traductions sont demandées au fil du défilement. */
const STEP = 30;

/** `query` : recherche qui a donné ces cartes. */
type Results = { query: string; cards: CardData[]; total: number; page: number; more: boolean };

/** Onglet « Ajouter des cartes » : filtres, résultats avec ce que le moteur gère, ajout au deck d'un clic ou en glissant. */
export function SearchPane(props: {
  identity: string[] | null;
  /** Exemplaires déjà dans le deck, par identifiant Oracle. */
  counts: Map<string, number>;
  onAdd: (card: CardData, zone: BuilderZone) => void;
  /** Deck de Campagne : noms (face avant, minuscules) des cartes de la collection ; `null` : toutes les cartes. */
  owned?: Set<string> | null;
  onlyFull: boolean;
  onOnlyFull: (on: boolean) => void;
  /** Recherche demandée par les suggestions (`id` change à chaque demande) : elle remplace les filtres. */
  preset?: ({ id: number } & Partial<CardSearchFilters>) | null;
}) {
  const langue = useLocalized();
  const needsCommander = props.identity === null;
  const [filters, setFilters] = useState<CardSearchFilters>({ ...NO_SEARCH, commander: needsCommander });
  const [inIdentity, setInIdentity] = useState(true);
  const [order, setOrder] = useState<SearchOrder>(props.owned ? "name" : "edhrec");
  const [advanced, setAdvanced] = useState(false);
  const [results, setResults] = useState<Results | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState(STEP);
  const [onlyOwned, setOnlyOwned] = useState(true);
  const asked = useRef(0);
  /** Pages enchaînées d'office pour trouver des cartes possédées (la collection est une petite partie du catalogue). */
  const chained = useRef(0);
  const owned = props.owned ?? null;
  const isOwned = (card: CardData) => owned === null || estPossedee(card.name, owned);
  const add = (card: CardData, zone: BuilderZone) => (isOwned(card) ? props.onAdd(card, zone) : session.toast("Cette carte n'est pas dans ta collection : obtiens-la à la boutique."));
  const set = (patch: Partial<CardSearchFilters>) => setFilters((f) => ({ ...f, ...patch }));

  // Un commandant vient d'être choisi (ou retiré) : on passe à la recherche des autres cartes (ou l'inverse).
  useEffect(() => set({ commander: needsCommander }), [needsCommander]);

  useEffect(() => {
    if (!props.preset) return;
    const { id: _id, ...filtersAsked } = props.preset;
    setFilters({ ...NO_SEARCH, ...filtersAsked });
    if (filtersAsked.role) setAdvanced(true);
    setInIdentity(true);
    setOrder(props.owned ? "name" : "edhrec");
  }, [props.preset]);

  const identityKey = inIdentity && !filters.commander ? (props.identity?.join("") ?? null) : null;
  const query = useMemo(() => buildCardQuery({ ...filters, identity: identityKey === null ? null : identityKey.split("") }), [filters, identityKey]);

  // Collection seulement : la recherche se fait sur ce PC, sans attendre Scryfall ni oublier de cartes.
  const collection = useCartesCollection(owned);
  const locale = owned !== null && onlyOwned && !collection.echec && rechercheLocalePossible(filters, order);
  const trouvees = useMemo(
    () => (locale && collection.cartes ? chercherCollection(collection.cartes, { ...filters, identity: identityKey === null ? null : identityKey.split("") }, order, nomConnu) : null),
    // `langue` : une traduction qui arrive peut faire correspondre un nom français.
    [locale, collection.cartes, filters, identityKey, order, langue],
  );

  // Nom tapé dans la langue du joueur : Scryfall complète, pour les cartes dont la traduction n'est pas encore sur ce PC.
  const complement = locale && filters.text.trim() !== "" && localizer.lang !== "en";

  const load = async (page: number) => {
    const api = window.magic;
    const id = ++asked.current;
    if (!api) return setError("La recherche n'est possible que dans l'appli.");
    setBusy(true);
    setError(null);
    try {
      const r = await api.searchCardsPage({ query, order, page, ...(filters.text.trim() ? { lang: localizer.lang } : {}) });
      if (id !== asked.current) return;
      setResults((old) => ({ query, cards: page > 1 && old ? [...old.cards, ...r.cards] : r.cards, total: page > 1 && old ? old.total : r.total, page, more: r.more }));
    } catch (err) {
      if (id === asked.current) setError(`Recherche impossible : ${texteErreur(err)}`);
    } finally {
      if (id === asked.current) setBusy(false);
    }
  };

  useEffect(() => {
    setShown(STEP);
    chained.current = 0;
    if (!query || (locale && !complement)) {
      asked.current++;
      setBusy(false);
      return setResults(null);
    }
    const timer = setTimeout(() => void load(1), TYPING_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, order, locale, complement]);

  /** Cartes possédées trouvées par Scryfall seulement (nom traduit) ; jamais celles de la recherche précédente. */
  const manquees = (deja: CardData[] | null, autres: CardData[] | undefined) => {
    if (!complement || !deja || !autres) return [];
    const vues = new Set(deja.map((c) => c.oracleId));
    return autres.filter((c) => isOwned(c) && !vues.has(c.oracleId));
  };
  const cards = useMemo(() => (locale ? (query ? [...(trouvees ?? []), ...manquees(trouvees, results?.query === query ? results.cards : undefined)] : []) : (results?.cards ?? [])), [locale, complement, query, trouvees, results]);
  const supportFor = useSupports(cards);
  const supported = props.onlyFull ? cards.filter((c) => (supportFor(c)?.level ?? "full") === "full") : cards;
  const kept = owned !== null && onlyOwned ? supported.filter(isOwned) : supported;
  const hidden = cards.length - supported.length;
  const notOwned = supported.length - kept.length;

  // Collection : tant qu'il manque des cartes possédées à montrer, on charge la page suivante (8 pages au plus par recherche).
  useEffect(() => {
    if (locale || owned === null || !onlyOwned || busy || !results?.more || kept.length >= shown || chained.current >= 8) return;
    chained.current++;
    void load(results.page + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale, owned, onlyOwned, busy, results, kept.length, shown]);
  const visible = kept.slice(0, shown);
  const more = kept.length > shown || (!locale && Boolean(results?.more));
  const total = locale ? (trouvees ? cards.length : null) : (results?.total ?? null);
  const showMore = () => {
    if (busy) return;
    if (!locale && kept.length <= shown + STEP && results?.more) void load(results.page + 1);
    setShown((n) => n + STEP);
  };

  const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  const number = (value: string) => (value === "" ? null : Math.max(0, Math.floor(Number(value)) || 0));

  /** Filtres du tiroir qui ne sont pas à leur valeur de départ (compté sur le bouton quand il est fermé). */
  const hiddenFilters = [filters.role, filters.rarity, filters.oracle, filters.subtype, filters.mvMin !== null, filters.mvMax !== null, !inIdentity, !props.onlyFull].filter(Boolean).length;
  const clear = () => {
    setFilters({ ...NO_SEARCH, commander: needsCommander });
    setInIdentity(true);
    props.onOnlyFull(true);
  };

  return (
    <div className="ed-recherche" data-testid="recherche-cartes">
      <div className="ed-filtres">
        <input
          type="search"
          className="ed-q"
          data-testid="recherche-texte"
          value={filters.text}
          onChange={(e) => set({ text: e.target.value })}
          placeholder="Nom de la carte"
          aria-label="Chercher une carte"
          title={"Français ou anglais. La syntaxe de Scryfall marche aussi : t:elf mv<=3 o:draw"}
          spellCheck={false}
          autoFocus
        />
        <div className="ed-couleurs" role="group" aria-label="Couleurs exactes de la carte">
          {["W", "U", "B", "R", "G", "C"].map((c) => (
            <button key={c} className="ed-pip" aria-pressed={filters.colors.includes(c)} aria-label={COLOR_NAMES[c]} title={COLOR_NAMES[c]} data-testid={`couleur-recherche-${c}`} onClick={() => set({ colors: toggle(filters.colors, c) })}>
              <ManaText text={`{${c}}`} />
            </button>
          ))}
        </div>
        {owned !== null && (
          <div className="ed-segments" role="group" aria-label="Cartes montrées" title="Seules les cartes que tu possèdes (dans n'importe quelle édition) peuvent entrer dans un deck de Campagne">
            <button aria-pressed={onlyOwned} data-testid="collection-mienne" onClick={() => setOnlyOwned(true)}>
              Ma collection
            </button>
            <button aria-pressed={!onlyOwned} data-testid="collection-toutes" onClick={() => setOnlyOwned(false)}>
              Toutes
            </button>
          </div>
        )}
        <button className="ed-b" aria-expanded={advanced} data-testid="plus-de-filtres" onClick={() => setAdvanced(!advanced)}>
          {advanced ? "Moins de filtres" : "Plus de filtres"}
          {!advanced && hiddenFilters > 0 ? ` (${hiddenFilters})` : ""}
        </button>
        <div className="ed-types" role="group" aria-label="Types">
          {TYPES.map(([id, label]) => (
            <button key={id} className="ed-puce" aria-pressed={filters.types.includes(id)} data-testid={`type-${id}`} onClick={() => set({ types: toggle(filters.types, id) })}>
              {label}
            </button>
          ))}
        </div>
        {advanced && (
          <div className="ed-tiroir">
            <select value={filters.role} onChange={(e) => set({ role: e.target.value as CardRole | "" })} aria-label="Rôle" data-testid="recherche-role">
              <option value="">Tous les rôles</option>
              {CARD_ROLES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
            <select value={filters.rarity} onChange={(e) => set({ rarity: e.target.value })} aria-label="Rareté">
              {RARITIES.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
            <select value={order} onChange={(e) => setOrder(e.target.value as SearchOrder)} aria-label="Trier les résultats">
              {SEARCH_ORDERS.map((o) => (
                <option key={o.id} value={o.id}>
                  Tri : {o.label}
                </option>
              ))}
            </select>
            <input value={filters.subtype} onChange={(e) => set({ subtype: e.target.value })} placeholder="Sous-type (Elf, Equipment…)" aria-label="Sous-type" spellCheck={false} />
            <input value={filters.oracle} onChange={(e) => set({ oracle: e.target.value })} placeholder="Texte de règles (anglais)" aria-label="Texte de règles" spellCheck={false} />
            <span className="ed-mana">
              Mana
              <input type="number" min={0} aria-label="Valeur de mana minimale" placeholder="min" value={filters.mvMin ?? ""} onChange={(e) => set({ mvMin: number(e.target.value) })} />
              <input type="number" min={0} aria-label="Valeur de mana maximale" placeholder="max" value={filters.mvMax ?? ""} onChange={(e) => set({ mvMax: number(e.target.value) })} />
            </span>
            {props.identity !== null && !filters.commander && (
              <label className="ed-coche">
                <input type="checkbox" data-testid="recherche-identite" checked={inIdentity} onChange={(e) => setInIdentity(e.target.checked)} /> Dans l'identité du deck
              </label>
            )}
            <label className="ed-coche" title="Seuls les decks gérés à 100 % par le moteur peuvent être joués">
              <input type="checkbox" data-testid="recherche-gerees" checked={props.onlyFull} onChange={(e) => props.onOnlyFull(e.target.checked)} /> Gérées à 100 %
            </label>
            <label className="ed-coche">
              <input type="checkbox" data-testid="recherche-commandant" checked={filters.commander} onChange={(e) => set({ commander: e.target.checked })} /> Commandants
            </label>
            <button className="ed-b" data-testid="effacer-filtres" onClick={clear}>
              Tout effacer
            </button>
          </div>
        )}
      </div>

      <div
        className="builder-results ed-defile"
        onScroll={(e) => {
          const el = e.currentTarget;
          if (more && el.scrollTop + el.clientHeight > el.scrollHeight - 400) showMore();
        }}
      >
        <p className="hint" role="status" data-testid="recherche-etat">
          {(locale ? null : error) ??
            (!query
              ? "Tape un nom ou choisis un filtre."
              : total === null
                ? locale
                  ? "Chargement de ta collection…"
                  : "Recherche…"
                : `${total.toLocaleString("fr-FR")} carte${total > 1 ? "s" : ""}${locale ? " de ta collection" : ""}${hidden > 0 ? ` · ${hidden} masquée${hidden > 1 ? "s" : ""} (pas encore gérée${hidden > 1 ? "s" : ""} à 100 %)` : ""}${notOwned > 0 ? ` · ${notOwned} hors collection masquée${notOwned > 1 ? "s" : ""}` : ""}${locale && collection.reste ? ` · chargement de ta collection (${collection.reste.recues} / ${collection.reste.total})…` : busy && !locale ? " · recherche…" : ""}`)}
        </p>
        {needsCommander && filters.commander && <p className="hint">Commence par choisir ton commandant : la recherche se limitera ensuite à ses couleurs.</p>}
        <div className="deck-cards-grid builder-results-grid">
          {visible.map((card) => {
            const count = props.counts.get(card.oracleId) ?? 0;
            const leader = canBeCommander(card);
            const main: BuilderZone = filters.commander && leader && needsCommander ? "commander" : "main";
            const mine = isOwned(card);
            return (
              <CardImageTile key={card.id} card={card} data-testid="resultat" title={main === "commander" ? "Clic : choisir comme commandant" : "Clic : ajouter au deck"} className={`clickable ${count > 0 ? "dans-le-deck" : ""} ${mine ? "" : "non-possedee"}`} onClick={() => add(card, main)} {...dragProps(() => ({ from: "search", card }))}>
                <SupportBadge support={supportFor(card)} onlyGaps={props.onlyFull} />
                {!mine && (
                  <span className="ed-note" title="Pas dans ta collection : elle ne peut pas entrer dans un deck de Campagne." data-testid="carte-absente">
                    Pas à toi
                  </span>
                )}
                {count > 0 && <span className="deck-card-qty">×{count}</span>}
                {mine && (
                  <div className="builder-card-actions" onClick={(e) => e.stopPropagation()}>
                    {main === "commander" && (
                      <button data-testid="ajouter" title="Ajouter au deck sans en faire le commandant" onClick={() => add(card, "main")}>
                        Deck
                      </button>
                    )}
                    <button data-testid="ajouter-reserve" title="Mettre dans la réserve" onClick={() => add(card, "maybe")}>
                      Réserve
                    </button>
                    {leader && (
                      <button data-testid="ajouter-commandant" title="Choisir comme commandant" onClick={() => add(card, "commander")}>
                        Commandant
                      </button>
                    )}
                  </div>
                )}
              </CardImageTile>
            );
          })}
        </div>
        {more && (
          <button className="builder-more" disabled={busy} onClick={showMore}>
            {busy ? "Recherche…" : "Afficher plus de cartes"}
          </button>
        )}
      </div>
    </div>
  );
}
