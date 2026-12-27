import { useEffect, useRef, useState } from "react";
import { nombreSaisi, ui, useUi, type MenuItem } from "../ui-store";
import { Modal } from "./Modal";

/** Menu contextuel et invites de saisie, affichés au-dessus de la table. */
export function Overlays() {
  const { menu, prompt } = useUi();
  return (
    <>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} />}
      {prompt && <Prompt key={prompt.title} />}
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
