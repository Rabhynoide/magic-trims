// Découpe packages/core/src/reducer.ts en modules (découpage pur). Usage : node gen.cjs <racine du dépôt>
const root = process.argv[2] || "/home/user/magic-trims";
const ts = require(root + "/node_modules/typescript");
const fs = require("fs");
const dir = root + "/packages/core/src/";
const file = dir + "reducer.ts";
const text = fs.readFileSync(file, "utf8");
const src = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);

// ---- configuration : un module commence à l'instruction de ce nom (jusqu'au début du suivant)
const MODULES = [
  ["reducer-zones", "getPlayer"], ["reducer-instances", "shuffleLibrary"], ["reducer-declencheurs", "flushTriggers"],
  ["reducer-cibles", "retargetSlotsToSelf"], ["reducer-degats", "routeDamage"], ["reducer-effets", "applySpellEffects"],
  ["reducer-choix-cartes", "startCardChoice"], ["reducer-sorts", "checkModes"], ["reducer-pile", "resolveTop"],
  ["reducer-permanents", "entersUntapped"], ["reducer-activation", "activateAbility"], ["reducer-mana", "manaTapSick"],
  ["reducer-tour", "goadViolationUnavoidable"], ["reducer-combat", "defendingSide"], ["reducer-joueurs", "offerRebound"],
  ["reducer-marqueurs", "checkStateBasedActionsInner"], ["reducer-verification", "scanStateBasedActions"],
  ["reducer-etapes", "startTurn"], ["reducer-divers", "handSizeDiscards"],
];
const HANDLER_GROUPS = [
  ["reducer-actions-partie", "draw", "tapForMana"],
  ["reducer-actions-combat", "declareAttackers", "declareBlockers"],
  ["reducer-actions-jeu", "playLand", "turnFaceUp"],
  ["reducer-actions-lancer", "castSpell", "castSpell"],
  ["reducer-actions-divers", "adjustMana", "concede"],
];
const TYPES_NAMES = new Set(["ActionResult", "ActionError", "Handler"]);
const LETS = ["dryState", "countersActor", "moveJournal", "paymentRecorder", "resolvingTriggerController", "treasureManaTapped"];

const stmts = src.statements;
const importDecls = stmts.filter(ts.isImportDeclaration);
const nameOf = (s) => ts.isVariableStatement(s) ? s.declarationList.declarations.map((d) => d.name.getText()) : s.name ? [s.name.text] : [];
const startOf = (s) => s.getFullStart();
const body = stmts.filter((s) => !ts.isImportDeclaration(s));
const firstName = (s) => nameOf(s)[0];
const isExported = (s) => (ts.getCombinedModifierFlags?.(s) ?? 0) & ts.ModifierFlags.Export || s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

// ---- affectation
const modOf = new Map(); // statement -> module
let cur = "core";
const order = ["core"];
const startNames = new Map(MODULES.map(([m, n]) => [n, m]));
for (const s of body) {
  const n = firstName(s);
  if (startNames.has(n)) { cur = startNames.get(n); order.push(cur); }
  modOf.set(s, cur);
}
for (const s of body) if (modOf.get(s) === "core" && TYPES_NAMES.has(firstName(s))) modOf.set(s, "reducer-types");
const handlersStmt = body.find((s) => firstName(s) === "handlers");
const handlerType = body.find((s) => firstName(s) === "Handler");
modOf.set(handlerType, "reducer-types");

// ---- instructions nommées (let → V)
const letStmts = new Set(body.filter((s) => ts.isVariableStatement(s) && LETS.includes(firstName(s))));
const letInfo = [...letStmts].map((s) => { const d = s.declarationList.declarations[0]; return { name: d.name.getText(), type: d.type?.getText(), init: d.initializer?.getText() }; });

// ---- carte des noms déclarés
const declared = new Map(); // name -> {mod, type}
const isTypeDecl = (s) => ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s);
for (const s of body) {
  if (s === handlersStmt || letStmts.has(s)) continue;
  for (const n of nameOf(s)) declared.set(n, { mod: modOf.get(s), type: isTypeDecl(s) });
}
declared.set("V", { mod: "reducer-variables" });
declared.set("handlers", { mod: "core" });

// ---- texte d'une instruction, avec réécriture des let en V.x et export
function stmtText(s) {
  let t0 = startOf(s), out = text.slice(t0, s.end);
  const reps = [];
  (function walk(n) {
    if (ts.isIdentifier(n) && LETS.includes(n.text)) {
      const p = n.parent;
      const isProp = (ts.isPropertyAccessExpression(p) && p.name === n) || (ts.isPropertyAssignment(p) && p.name === n) || (ts.isMethodDeclaration(p) && p.name === n) || (ts.isPropertySignature(p) && p.name === n);
      if (!isProp) {
        if ((ts.isParameter(p) || ts.isBindingElement(p) || ts.isVariableDeclaration(p)) && p.name === n) throw new Error("ombre locale de " + n + " ligne " + (src.getLineAndCharacterOfPosition(n.getStart()).line + 1));
        if (ts.isShorthandPropertyAssignment(p)) reps.push([n.getStart(), n.end, n.text + ": V." + n.text]);
        else reps.push([n.getStart(), n.end, "V." + n.text]);
      }
    }
    ts.forEachChild(n, walk);
  })(s);
  reps.sort((a, b) => b[0] - a[0]);
  for (const [a, b, r] of reps) out = out.slice(0, a - t0) + r + out.slice(b - t0);
  return out;
}
function exportize(s, t) {
  if (isExported(s)) return t;
  // insérer « export » avant le mot-clé de déclaration (après les commentaires de tête)
  const m = /(^|\n)(?=(async\s+function|function|const|let|class|interface|type|enum)\b)/.exec(t.slice(0));
  const rel = s.getStart() - startOf(s);
  return t.slice(0, rel) + "export " + t.slice(rel);
}

// ---- handlers
const hobj = handlersStmt.declarationList.declarations[0].initializer;
const props = hobj.properties;
const handlerTexts = HANDLER_GROUPS.map(([m, from, to]) => {
  const i = props.findIndex((p) => p.name.getText() === from), j = props.findIndex((p) => p.name.getText() === to);
  if (i < 0 || j < 0) throw new Error("groupe " + m);
  const ps = props.slice(i, j + 1);
  return { mod: m, names: ps.map((p) => p.name.getText()), props: ps };
});
if (handlerTexts.flatMap((h) => h.names).length !== props.length) throw new Error("handlers non couverts");
function propText(p) { // réécriture des let comme pour une instruction
  const t0 = p.getFullStart(); let out = text.slice(t0, p.end); const reps = [];
  (function walk(n) { if (ts.isIdentifier(n) && LETS.includes(n.text)) { const q = n.parent; const isProp = (ts.isPropertyAccessExpression(q) && q.name === n) || (ts.isPropertyAssignment(q) && q.name === n); if (!isProp) reps.push([n.getStart(), n.end, ts.isShorthandPropertyAssignment(q) ? n.text + ": V." + n.text : "V." + n.text]); } ts.forEachChild(n, walk); })(p);
  reps.sort((a, b) => b[0] - a[0]); for (const [a, b, r] of reps) out = out.slice(0, a - t0) + r + out.slice(b - t0);
  return out;
}

// ---- contenu par module
const content = new Map(); // mod -> {texts: [], nodes: []}
function add(mod, t, node) { if (!content.has(mod)) content.set(mod, { texts: [], nodes: [] }); const c = content.get(mod); c.texts.push(t); c.nodes.push(node); }
for (const s of body) {
  if (letStmts.has(s)) continue;
  const mod = modOf.get(s);
  if (s === handlersStmt) {
    for (const h of handlerTexts) {
      const union = h.names.map((n) => JSON.stringify(n)).join(" | ");
      add(h.mod, "export const " + h.mod.replace("reducer-actions-", "actions_").replace(/-/g, "_") + ": { [T in " + union + "]: Handler<T> } = {\n" + h.props.map(propText).join(",") + "\n};\n", hobj);
      declared.set(h.mod.replace("reducer-actions-", "actions_").replace(/-/g, "_"), { mod: h.mod });
    }
    continue;
  }
  const t = stmtText(s);
  add(mod, mod === "core" ? t : exportize(s, t), s);
}

// ---- imports externes d'origine
const ext = [];
for (const d of importDecls) {
  const from = d.moduleSpecifier.text;
  const el = d.importClause?.namedBindings?.elements ?? [];
  for (const e of el) ext.push({ from, name: e.name.text, prop: e.propertyName?.text, isType: e.isTypeOnly, whole: d.importClause.isTypeOnly });
}
function idsOf(nodes, texts) { // identifiants utilisés (sur le texte réécrit)
  const set = new Set();
  for (const t of texts) { const sf = ts.createSourceFile("x.ts", t, ts.ScriptTarget.Latest, true); (function w(n) { if (ts.isIdentifier(n)) set.add(n.text); ts.forEachChild(n, w); })(sf); }
  return set;
}
const files = new Map();
for (const [mod, c] of content) {
  const used = idsOf(c.nodes, c.texts);
  const lines = [];
  const byFrom = new Map();
  for (const e of ext) if (used.has(e.name)) { if (!byFrom.has(e.from)) byFrom.set(e.from, []); const a = byFrom.get(e.from); if (!a.some((x) => x.name === e.name)) a.push(e); }
  for (const [from, es] of byFrom) lines.push((es.every((e) => e.whole) ? "import type { " : "import { ") + es.map((e) => (e.isType && !e.whole ? "type " : "") + (e.prop ? e.prop + " as " : "") + e.name).join(", ") + " } from \"" + from + "\";");
  // imports internes
  const own = new Set(); for (const n of c.nodes) for (const nm of (n === hobj ? [] : nameOf(n))) own.add(nm);
  for (const h of handlerTexts) if (h.mod === mod) own.add(h.mod.replace("reducer-actions-", "actions_").replace(/-/g, "_"));
  const need = new Map();
  for (const u of used) { const d = declared.get(u); if (!d || own.has(u) || d.mod === mod) continue; if (!need.has(d.mod)) need.set(d.mod, []); need.get(d.mod).push(u); }
  for (const [m, names] of need) lines.push("import { " + names.sort().map((n) => (declared.get(n).type ? "type " : "") + n).join(", ") + " } from \"./" + (m === "core" ? "reducer" : m) + ".js\";");
  files.set(mod, lines.join("\n") + "\n\n" + c.texts.join("\n").trimStart() + "\n");
}
// variables
const vSrc = "import type { ManaSource } from \"./actions.js\";\nimport type { GameState, PlayerId } from \"./types.js\";\nimport type { MoveRecord } from \"./spell-exec/context.js\";\n\n/** État partagé du réducteur (variables de module d'origine) : réunies ici car modifiées depuis plusieurs modules. */\nexport const V: {\n" + letInfo.map((l) => "  " + l.name + ": " + (l.type ?? "number") + ";").join("\n") + "\n} = {\n" + letInfo.map((l) => "  " + l.name + ": " + (l.init ?? "undefined") + ",").join("\n") + "\n};\n";
files.set("reducer-variables", vSrc);

// ---- réexportations (noms exportés à l'origine)
const reexp = new Map();
for (const s of body) { if (!isExported(s) || s === handlersStmt) continue; const mod = modOf.get(s); if (mod === "core") continue; for (const n of nameOf(s)) { if (!reexp.has(mod)) reexp.set(mod, []); reexp.get(mod).push((isTypeDecl(s) ? "type " : "") + n); } }
let coreTxt = files.get("core");
const reLines = [...reexp].map(([m, ns]) => "export { " + ns.join(", ") + " } from \"./" + m + ".js\";");
const merge = "\nexport const handlers: { [T in GameAction[\"type\"]]: Handler<T> } = {\n" + handlerTexts.map((h) => "  ..." + h.mod.replace("reducer-actions-", "actions_").replace(/-/g, "_") + ",").join("\n") + "\n};\n";
// handlers importés dans le cœur
const hImports = "import type { Handler } from \"./reducer-types.js\";\n" + handlerTexts.map((h) => "import { " + h.mod.replace("reducer-actions-", "actions_").replace(/-/g, "_") + " } from \"./" + h.mod + ".js\";").join("\n");
// positionner la fusion à la place de l'ancien bloc : on l'ajoute en fin du cœur
coreTxt = coreTxt.replace(/\n(?=import )/, "\n") ;
const firstBodyIdx = coreTxt.indexOf("\n\n");
coreTxt = coreTxt.slice(0, firstBodyIdx) + "\n" + hImports + "\n" + reLines.join("\n") + coreTxt.slice(firstBodyIdx) + merge;
files.set("core", coreTxt);

for (const [m, t] of files) fs.writeFileSync(dir + (m === "core" ? "reducer" : m) + ".ts", t);
console.log([...files].map(([m, t]) => m + " " + t.split("\n").length).join("\n"));
