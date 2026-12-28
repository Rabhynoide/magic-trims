import { useEffect, useRef, useState } from "react";
import { nombreSaisi, ui, useUi, type MenuItem } from "../ui-store";
import { useEchap } from "./useEchap";
import { Modal } from "./Modal";
import { Question, RANG } from "../screens/table/dock";

/** Menu contextuel et invites de saisie. `dansLaColonne` : à la table, les invites s'affichent en bas à droite. */
export function Overlays(props: { dansLaColonne?: boolean }) {
  const { menu, prompt } = useUi();
  return (
    <>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} />}
      {prompt && (props.dansLaColonne ? <PromptColonne key={prompt.title} /> : <Prompt key={prompt.title} />)}
    </>
  );
}

function ContextMenu(props: { x: number; y: number; items: MenuItem[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: props.x, top: props.y });
  useEffect(() => {
    const el = ref.current;
    if (el) {
      const r = el.getBoundingClientRect();
      setPos({
        left: Math.min(props.x, window.innerWidth - r.width - 8),
        top: Math.min(props.y, window.innerHeight - r.height - 8),
      });
    }
    const close = () => ui.closeMenu();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", close);
    };
  }, [props.x, props.y]);
  return (
    <div className="context-menu" data-testid="menu-contextuel" ref={ref} style={pos} onMouseDown={(e) => e.stopPropagation()} role="menu">
      {props.items.map((item, i) =>
        item.separator ? (
          <div key={i} className="menu-separator" />
        ) : (
          <button
            key={i}
            role="menuitem"
            data-testid="menu-entree"
            disabled={item.disabled}
            onClick={() => {
              ui.closeMenu();
              item.onClick?.();
            }}
          >
            {item.label}
          </button>
        ),
      )}
    </div>
  );
}

function Prompt() {
  const { prompt } = useUi();
  const [value, setValue] = useState(prompt?.initial ?? "");
  const [filter, setFilter] = useState("");
  if (!prompt) return null;
  if (prompt.kind === "choice") {
    const all = prompt.options ?? [];
    const shown = all.filter((o) => o.label.toLowerCase().includes(filter.trim().toLowerCase()));
    const current = shown.some((o) => o.value === value) ? value : (shown[0]?.value ?? "");
    return (
      <Modal title={prompt.title} onClose={() => ui.closePrompt(null)}>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (current) ui.closePrompt(current);
          }}
        >
          {all.length > 12 && <input autoFocus value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filtrer…" />}
          <select autoFocus={all.length <= 12} value={current} onChange={(e) => setValue(e.target.value)}>
            {shown.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <button className="primary" type="submit" disabled={!current}>
            OK
          </button>
        </form>
      </Modal>
    );
  }
  const { min = 1, max } = prompt;
  const valide = prompt.kind !== "number" || nombreSaisi(value, min, max) !== null;
  return (
    <Modal title={prompt.title} onClose={() => ui.closePrompt(null)}>
      {/* `noValidate` : le refus du navigateur s'afficherait dans la langue du système. */}
      <form
        className="row"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (valide) ui.closePrompt(value);
        }}
      >
        <input
          autoFocus
          type={prompt.kind === "number" ? "number" : "text"}
          min={prompt.kind === "number" ? min : undefined}
          max={max}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onFocus={(e) => e.target.select()}
        />
        <button className="primary" type="submit" disabled={!valide}>
          OK
        </button>
      </form>
      {!valide && <p className="hint">{max === undefined ? `Un nombre entier, au moins ${min}.` : `Un nombre entier, de ${min} à ${max}.`}</p>}
    </Modal>
  );
}

/** Une invite de la partie (valeur de X, nom de carte, liste) dans la colonne de droite. */
function PromptColonne() {
  const { prompt } = useUi();
  const [value, setValue] = useState(prompt?.initial ?? "");
  const [filter, setFilter] = useState("");
  useEchap(() => ui.closePrompt(null));
  if (!prompt) return null;
  const annuler = { label: "Annuler", onClick: () => ui.closePrompt(null) };
  if (prompt.kind === "choice") {
    const all = prompt.options ?? [];
    const shown = all.filter((o) => o.label.toLowerCase().includes(filter.trim().toLowerCase()));
    const current = shown.some((o) => o.value === value) ? value : (shown[0]?.value ?? "");
    const valider = () => current && ui.closePrompt(current);
    return (
      <Question titre={prompt.title} testid="invite" pied={{ rang: RANG.invite, ok: { label: "OK", disabled: !current, onClick: valider }, annuler }}>
        <form
          className="dock-saisie"
          onSubmit={(e) => {
            e.preventDefault();
            valider();
          }}
        >
          {all.length > 12 && <input autoFocus value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filtrer…" />}
          <select
            autoFocus={all.length <= 12}
            size={Math.min(8, Math.max(2, shown.length))}
            value={current}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              valider();
            }}
          >
            {shown.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </form>
      </Question>
    );
  }
  const { min = 1, max } = prompt;
  const nombre = prompt.kind === "number";
  const n = nombre ? nombreSaisi(value, min, max) : null;
  const valide = !nombre || n !== null;
  const valider = () => valide && ui.closePrompt(value);
  const changer = (d: number) => setValue(String(Math.min(max ?? Infinity, Math.max(min, (n ?? min) + d))));
  return (
    <Question titre={prompt.title} testid="invite" pied={{ rang: RANG.invite, ok: { label: nombre && valide ? `OK : ${n}` : "OK", disabled: !valide, onClick: valider }, annuler }}>
      {/* `noValidate` : le refus du navigateur s'afficherait dans la langue du système. */}
      <form
        className="dock-saisie"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          valider();
        }}
      >
        {nombre && (
          <button type="button" aria-label="Moins" disabled={n !== null && n <= min} onClick={() => changer(-1)}>
            −
          </button>
        )}
        <input autoFocus type={nombre ? "number" : "text"} min={nombre ? min : undefined} max={max} value={value} onChange={(e) => setValue(e.target.value)} onFocus={(e) => e.target.select()} />
        {nombre && (
          <button type="button" aria-label="Plus" disabled={max !== undefined && n !== null && n >= max} onClick={() => changer(1)}>
            +
          </button>
        )}
      </form>
      {!valide && <p className="hint">{max === undefined ? `Un nombre entier, au moins ${min}.` : `Un nombre entier, de ${min} à ${max}.`}</p>}
    </Question>
  );
}
