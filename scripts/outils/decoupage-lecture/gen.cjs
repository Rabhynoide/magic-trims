// Générateur du découpage de parseSpellEffects (déplacement pur).
const ts = require("/home/user/magic-trims/node_modules/typescript");
const fs = require("fs");
const path = require("path");
const ROOT = "/home/user/magic-trims/packages/core";
const SRC = ROOT + "/src";
const FILE = SRC + "/effects.ts";
const OUTDIR = SRC + "/lecteurs";

const cfgPath = ROOT + "/tsconfig.json";
const cfg = ts.getParsedCommandLineOfConfigFile(cfgPath, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: (d) => { throw new Error(String(d.messageText)); } });
const program = ts.createProgram([FILE], cfg.options);
const checker = program.getTypeChecker();
const sf = program.getSourceFile(FILE);
const text = sf.text;
const line = (p) => sf.getLineAndCharacterOfPosition(p).line + 1;

const CHUNKS = require("./chunks.cjs");

// ---------- repérage ----------
const fn = sf.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === "parseSpellEffects");
const body = fn.body.statements;
const resultIdx = body.findIndex((s) => ts.isVariableStatement(s) && s.declarationList.declarations[0].name.getText() === "result");
const loopIdx = body.findIndex((s, i) => i > resultIdx && ts.isForStatement(s) && s.statement.statements?.length > 50);
const prelude = body.slice(0, resultIdx);
const preLoop = body.slice(resultIdx, loopIdx);
const loop = body[loopIdx];
const post = body.slice(loopIdx + 1);
const stmts = loop.statement.statements;
const DRIVER_END = 5; // stmts 0..5 restent dans la boucle de effects.ts
const CHAIN = stmts.length - 1;
// branches de la chaîne finale
const chain = [];
{
  let n = stmts[CHAIN];
  while (n && ts.isIfStatement(n)) { chain.push(n); n = n.elseStatement; }
  chain.elseBlock = n;
}

const sym = (id) => checker.getSymbolAtLocation(id);
const declSym = (d) => checker.getSymbolAtLocation(d.name);

// paramètres et constantes de fermeture
const params = fn.parameters.map((p) => ({ name: p.name.text, sym: declSym(p) }));
const closureLets = []; // {name, sym, type, init}
const closureConsts = []; // {name, sym}
const closureTypes = []; // TypeAliasDeclaration
for (const s of preLoop) {
  if (ts.isVariableStatement(s)) {
    const isLet = !!(s.declarationList.flags & ts.NodeFlags.Let);
    for (const d of s.declarationList.declarations) {
      if (!ts.isIdentifier(d.name)) throw new Error("décl. destructurée " + line(d.getStart()));
      if (isLet) closureLets.push({ name: d.name.text, sym: declSym(d), type: d.type?.getText(), init: d.initializer?.getText() });
      else closureConsts.push({ name: d.name.text, sym: declSym(d) });
    }
  } else if (ts.isTypeAliasDeclaration(s)) closureTypes.push(s);
}
const typeSyms = new Map(closureTypes.map((t) => [declSym(t), t.name.text]));

// déclarations de tête de boucle
const loopDecl = new Map(); // sym -> {name, stmt, kind, type, init, declNode}
stmts.forEach((s, i) => {
  if (!ts.isVariableStatement(s)) return;
  const isLet = !!(s.declarationList.flags & ts.NodeFlags.Let);
  for (const d of s.declarationList.declarations) loopDecl.set(declSym(d), { name: d.name.text, stmt: i, kind: isLet ? "let" : "const", type: d.type?.getText(), init: d.initializer?.getText(), decl: d, vstmt: s });
});
const symByName = (n) => [...loopDecl.entries()].find(([, v]) => v.name === n)[0];
const S_SYM = symByName("s");
const SENTENCE_SYM = symByName("sentence");
const INDEX_SYM = declSym(loop.initializer.declarations[0]);

// unité = stmt index (>= 6 et < CHAIN) ou {chain: i} ou {else: true}
function unitsOf(ch) {
  const u = [];
  if (ch.stmts) for (let i = ch.stmts[0]; i <= ch.stmts[1]; i++) u.push({ stmt: i, node: stmts[i] });
  if (ch.chain) for (let i = ch.chain[0]; i <= ch.chain[1]; i++) u.push({ chain: i, node: chain[i] });
  if (ch.else) u.push({ else: true, node: chain.elseBlock });
  return u;
}
// vérifie que les morceaux couvrent tout, dans l'ordre
{
  const seen = [];
  for (const ch of CHUNKS) for (const u of unitsOf(ch)) seen.push(u.stmt !== undefined ? `s${u.stmt}` : u.chain !== undefined ? `c${u.chain}` : "else");
  const want = [];
  for (let i = DRIVER_END + 1; i < CHAIN; i++) want.push(`s${i}`);
  for (let i = 0; i < chain.length; i++) want.push(`c${i}`);
  want.push("else");
  if (seen.join() !== want.join()) throw new Error("couverture incorrecte");
}

// Noeuds propres d'une unité (pour une branche de chaîne : condition + bloc, sans le else)
function ownNodes(u) {
  if (u.chain !== undefined) return [u.node.expression, u.node.thenStatement];
  return [u.node];
}
function visitOwn(u, f) {
  for (const n of ownNodes(u)) (function v(x) { f(x); ts.forEachChild(x, v); })(n);
}

// usages par morceau des déclarations de boucle
const chunkOfStmt = new Map();
CHUNKS.forEach((ch, ci) => unitsOf(ch).forEach((u) => { if (u.stmt !== undefined) chunkOfStmt.set(u.stmt, ci); }));
const usesByChunk = CHUNKS.map(() => new Set());
const assignsS = CHUNKS.map(() => false);
CHUNKS.forEach((ch, ci) => unitsOf(ch).forEach((u) => visitOwn(u, (x) => {
  if (ts.isIdentifier(x)) {
    const s = sym(x) ?? (ts.isShorthandPropertyAssignment(x.parent) ? checker.getShorthandAssignmentValueSymbol(x.parent) : undefined);
    if (s) usesByChunk[ci].add(s);
    if (ts.isShorthandPropertyAssignment(x.parent) && x.parent.name === x) { const v = checker.getShorthandAssignmentValueSymbol(x.parent); if (v) usesByChunk[ci].add(v); }
  }
  if (ts.isBinaryExpression(x) && ts.isIdentifier(x.left) && sym(x.left) === S_SYM) {
    if (x.operatorToken.kind !== ts.SyntaxKind.EqualsToken) throw new Error("affectation composée de s");
    assignsS[ci] = true;
  }
})));

// classement des déclarations de boucle franchissant un morceau
const ctxLoopFields = new Map(); // sym -> {name, mode: 'letField'|'constField', type}
const replicate = new Map(); // sym -> decl text
for (const [s, d] of loopDecl) {
  if (d.stmt <= DRIVER_END) continue; // sentence, s : traités à part
  const dc = chunkOfStmt.get(d.stmt);
  const users = CHUNKS.map((_, ci) => ci).filter((ci) => usesByChunk[ci].has(s));
  if (users.every((ci) => ci === dc)) continue;
  if (d.kind === "let" && !d.init) replicate.set(s, `let ${d.name}: ${d.type};`);
  else if (d.kind === "let") ctxLoopFields.set(s, { name: d.name, mode: "letField", type: d.type });
  else ctxLoopFields.set(s, { name: d.name, mode: "constField", type: checker.typeToString(checker.getTypeAtLocation(d.decl.name), d.decl, ts.TypeFormatFlags.NoTruncation) });
}
console.error("répliquées", [...replicate.values()].join(" "));
console.error("champs", [...ctxLoopFields.values()].map((f) => `${f.name}:${f.mode}:${f.type}`).join(" | "));

// ---------- réécriture ----------
const letSyms = new Map(closureLets.map((l) => [l.sym, l.name]));
/**
 * Réécrit le texte [start, end) : variables d'état → c.X, `continue` de la boucle principale → `return true`,
 * affectations de s → `s = c.s = …`, déclarations particulières.
 */
function rewrite(start, end, roots, opts) {
  const edits = [];
  const toCtx = new Map(letSyms);
  if (opts.loopFields) for (const [s, f] of ctxLoopFields) if (f.mode === "letField") toCtx.set(s, f.name);
  function v(x, depth) {
    if (ts.isIdentifier(x)) {
      const p = x.parent;
      if (ts.isShorthandPropertyAssignment(p) && p.name === x) {
        const vs = checker.getShorthandAssignmentValueSymbol(p);
        if (vs && toCtx.has(vs)) edits.push({ pos: x.getStart(), end: x.end, text: `${x.text}: c.${toCtx.get(vs)}` });
        return;
      }
      const s = sym(x);
      if (s && toCtx.has(s)) {
        const isDeclName = (ts.isVariableDeclaration(p) && p.name === x);
        if (!isDeclName) edits.push({ pos: x.getStart(), end: x.end, text: `c.${toCtx.get(s)}` });
      }
      return;
    }
    if (opts.sAlias && ts.isBinaryExpression(x) && ts.isIdentifier(x.left) && sym(x.left) === S_SYM && x.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      edits.push({ pos: x.left.getStart(), end: x.left.end, text: "s = c.s" });
      v(x.right, depth);
      return;
    }
    if (opts.continueToReturn && ts.isContinueStatement(x) && !x.label && depth === 0) {
      edits.push({ pos: x.getStart(), end: x.end, text: "return true;" });
      return;
    }
    if (ts.isVariableStatement(x)) {
      const decls = x.declarationList.declarations;
      if (decls.length === 1) {
        const d = decls[0];
        const s = declSym(d);
        const f = ctxLoopFields.get(s);
        if (opts.loopFields && f) {
          if (f.mode === "letField") {
            edits.push({ pos: x.getStart(), end: d.initializer.getStart(), text: `c.${f.name} = ` });
            const semi = x.end;
            v(d.initializer, depth);
            // garde le reste (";")
            return;
          } else {
            edits.push({ pos: d.initializer.getStart(), end: d.initializer.getStart(), text: `(c.${f.name} = ` });
            edits.push({ pos: d.initializer.end, end: d.initializer.end, text: `)` });
            v(d.initializer, depth);
            return;
          }
        }
      }
    }
    if (ts.isFunctionLike(x)) { ts.forEachChild(x, (c) => v(c, depth + 1000)); return; }
    const isLoop = ts.isIterationStatement(x, false);
    ts.forEachChild(x, (c) => v(c, depth + (isLoop ? 1 : 0)));
  }
  for (const r of roots) v(r, 0);
  edits.sort((a, b) => a.pos - b.pos || a.end - b.end);
  let out = "", at = start;
  for (const e of edits) {
    if (e.pos < at) throw new Error("chevauchement " + line(e.pos));
    out += text.slice(at, e.pos) + e.text;
    at = e.end;
  }
  return out + text.slice(at, end);
}
const dedent = (s, n) => s.split("\n").map((l) => (l.startsWith(" ".repeat(n)) ? l.slice(n) : l.trim() === "" ? "" : (() => { throw new Error("dedent: " + l); })())).join("\n");

// ---------- imports ----------
const importOf = new Map(); // sym -> {module, typeOnly, name}
for (const s of sf.statements) {
  if (!ts.isImportDeclaration(s)) continue;
  const mod = s.moduleSpecifier.text;
  for (const el of s.importClause?.namedBindings?.elements ?? []) importOf.set(declSym(el), { module: mod, typeOnly: el.isTypeOnly || !!s.importClause.isTypeOnly, name: el.name.text });
}
const moduleLevel = new Map(); // sym -> name (déclarations de niveau module de effects.ts, hors parseSpellEffects)
const movedTop = [];
for (const s of sf.statements) {
  if (ts.isImportDeclaration(s) || ts.isExportDeclaration(s) || s === fn) continue;
  movedTop.push(s);
  if (ts.isFunctionDeclaration(s)) moduleLevel.set(declSym(s), s.name.text);
  else if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) moduleLevel.set(declSym(d), d.name.text);
  else if (ts.isTypeAliasDeclaration(s) || ts.isInterfaceDeclaration(s)) moduleLevel.set(declSym(s), s.name.text);
  else throw new Error("niveau module inattendu " + line(s.getStart()));
}
const FN_SYM = declSym(fn);
function importsFor(roots, here, extra = {}) {
  const used = new Set();
  for (const r of roots) (function v(x) {
    if (ts.isIdentifier(x)) { const s = sym(x); if (s) used.add(s); if (ts.isShorthandPropertyAssignment(x.parent)) { const vs = checker.getShorthandAssignmentValueSymbol(x.parent); if (vs) used.add(vs); } }
    ts.forEachChild(x, v);
  })(r);
  const byMod = new Map();
  const add = (mod, spec) => { if (!byMod.has(mod)) byMod.set(mod, new Set()); byMod.get(mod).add(spec); };
  const rel = (m) => (here !== "effects" ? m.replace(/^\.\//, "../") : m);
  for (const s of used) {
    const imp = importOf.get(s);
    if (imp) add(rel(imp.module), (imp.typeOnly ? "type " : "") + imp.name);
    else if (moduleLevel.has(s) && here !== "outils") add(here !== "effects" ? "./outils.js" : "./lecteurs/outils.js", moduleLevel.get(s));
    else if (s === FN_SYM && here !== "effects") add("../effects.js", "parseSpellEffects");
    else if (typeSyms.has(s) && here === "lecteurs") add("./contexte.js", "type " + typeSyms.get(s));
  }
  for (const [m, names] of Object.entries(extra)) for (const n of names) add(m, n);
  const lines = [];
  for (const [m, set] of [...byMod.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const names = [...set].sort((a, b) => a.replace(/^type /, "").localeCompare(b.replace(/^type /, "")));
    lines.push(names.every((n) => n.startsWith("type ")) ? `import type { ${names.map((n) => n.slice(5)).join(", ")} } from "${m}";` : `import { ${names.join(", ")} } from "${m}";`);
  }
  return lines.join("\n");
}

// ---------- contexte.ts ----------
const constNames = [...params.map((p) => p.name), ...closureConsts.map((c) => c.name)];
const constSyms = new Map([...params.map((p) => [p.sym, p.name]), ...closureConsts.map((c) => [c.sym, c.name])]);
const TYPE_FIX = { "ReturnType<typeof roleHost>": 'Extract<Effect, { type: "roleToken" }>["host"] | null' };
const letType = (l) => TYPE_FIX[l.type] ?? l.type ?? (l.init === "false" || l.init === "true" ? "boolean" : /^\d+$/.test(l.init) ? "number" : (() => { throw new Error("type de " + l.name); })());
{
  const parts = [];
  // corps : préLoop sans les déclarations let ni les alias de type
  for (const s of preLoop) {
    if (ts.isTypeAliasDeclaration(s)) continue;
    if (ts.isVariableStatement(s) && s.declarationList.flags & ts.NodeFlags.Let) {
      // garder les commentaires qui précèdent
      const lead = text.slice(s.getFullStart(), s.getStart()).replace(/^\n+/, "");
      if (lead.trim()) parts.push(lead.trimEnd());
      continue;
    }
    parts.push(rewrite(s.getFullStart(), s.end, [s], { loopFields: false }).replace(/^\n+/, ""));
  }
  const bodyText = dedent(parts.join("\n"), 0);
  const typesText = closureTypes.map((t) => dedent(text.slice(t.getFullStart(), t.end).replace(/^\n+/, ""), 2).replace(/^type /m, "export type ")).join("\n");
  const fields = [
    ...closureLets.map((l) => `  ${l.name}: ${letType(l)};`),
    "  /** Phrase en cours (après retrait du point final et du mot de capacité), relue par les lecteurs ; un lecteur qui la réécrit met aussi à jour `c.s`. */",
    "  s: string;",
    "  /** Phrase en cours, telle que découpée (pour `result.unknown`). */",
    "  sentence: string;",
    "  /** Rang de la phrase en cours dans `sentences`. */",
    "  index: number;",
    ...[...ctxLoopFields.values()].map((f) => `  ${f.name}: ${f.mode === "letField" ? f.type : f.type};`),
  ];
  const init = [
    ...closureLets.map((l) => `${l.name}: ${l.init ?? "undefined"}`),
    `s: ""`, `sentence: ""`, `index: 0`,
    ...[...ctxLoopFields.values()].map((f) => `${f.name}: ${f.mode === "letField" ? "null" : f.type.includes("undefined") ? "undefined" : "null"}`),
  ];
  const fileBody = `/**
 * Contexte de lecture d'un sort (\`parseSpellEffects\`) : le résultat en cours, les aides qui créent des cibles,
 * et l'état porté d'une phrase à l'autre (conditions en attente « If you do, … », « If ~ was kicked, … », table de dé…).
 * Les lecteurs (\`lecteurs/*.ts\`) reçoivent ce contexte \`c\` et lisent la phrase \`c.s\`.
 * Déplacement pur du code de \`effects.ts\` (issue #465) : aucun changement de lecture.
 */
__IMPORTS__

${typesText}

/** État mutable de la lecture, partagé par tous les lecteurs. */
export interface EtatLecture {
${fields.join("\n")}
}

export type Lecture = ReturnType<typeof nouvelleLecture>;
/** Un lecteur : vrai si la phrase en cours est lue (ou signalée non reconnue) et que la suivante peut commencer. */
export type Lecteur = (c: Lecture) => boolean;

export function nouvelleLecture(oracleText: string, cardName: string, options: { alternative?: boolean }) {
  const c: EtatLecture = {
    ${init.join(",\n    ")},
  };
${bodyText.split("\n").map((l) => (l ? l : l)).join("\n")}
  return Object.assign(c, { ${constNames.join(", ")} });
}
`;
  const roots = [...preLoop];
  let out = fileBody.replace("__IMPORTS__", importsFor(roots, "contexte"));
  // body was at 2-space indent inside parseSpellEffects : already right for the factory
  fs.mkdirSync(OUTDIR, { recursive: true });
  fs.writeFileSync(OUTDIR + "/contexte.ts", out);
}

// ---------- lecteurs ----------
const fieldsUsed = (ci) => [...ctxLoopFields.entries()].filter(([s, f]) => f.mode === "constField" && usesByChunk[ci].has(s) && chunkOfStmt.get(loopDecl.get(s).stmt) !== ci).map(([, f]) => f.name);
const lecteurNames = [];
CHUNKS.forEach((ch, ci) => {
  const units = unitsOf(ch);
  const pieces = [];
  for (const u of units) {
    if (u.stmt !== undefined) {
      const s = u.node;
      // déclaration répliquée dans un autre morceau : on la garde ici (c'est sa place)
      pieces.push(dedent(rewrite(s.getFullStart(), s.end, [s], { loopFields: true, sAlias: true, continueToReturn: true }).replace(/^\n+/, ""), 2));
    } else if (u.chain !== undefined) {
      const n = u.node;
      const cond = rewrite(n.expression.getStart(), n.expression.end, [n.expression], { loopFields: true, sAlias: true, continueToReturn: true });
      const blk = n.thenStatement;
      if (!ts.isBlock(blk)) throw new Error("branche sans bloc " + line(blk.getStart()));
      let inner = rewrite(blk.getStart() + 1, blk.end - 1, blk.statements, { loopFields: true, sAlias: true, continueToReturn: true });
      const last = blk.statements.at(-1);
      const needsReturn = !(last && ts.isContinueStatement(last));
      inner = inner.replace(/\s*$/, "");
      // commentaires de tête de la branche (avant le `if`) : aucun dans la chaîne (ils sont dans le bloc précédent)
      pieces.push(dedent(`    if (${cond}) {${inner}${needsReturn ? "\n      return true;" : ""}\n    }`, 2));
    } else {
      const blk = u.node;
      let inner = rewrite(blk.getStart() + 1, blk.end - 1, blk.statements, { loopFields: true, sAlias: true, continueToReturn: true });
      inner = inner.replace(/\s*$/, "").replace(/^\n/, "");
      // le bloc else : son contenu au niveau de la fonction
      pieces.push(dedent(inner, 4) + "\n  return true;");
    }
  }
  const usedConsts = constNames.filter((n) => usesByChunk[ci].has([...constSyms.entries()].find(([, v]) => v === n)[0]));
  const head = [];
  if (usedConsts.length) head.push(`  const { ${usedConsts.join(", ")} } = c;`);
  const loopConsts = [];
  if (usesByChunk[ci].has(SENTENCE_SYM)) loopConsts.push("sentence");
  if (usesByChunk[ci].has(INDEX_SYM)) loopConsts.push("index");
  head.push(...[]);
  if (usesByChunk[ci].has(S_SYM)) head.push(assignsS[ci] ? "  let { s } = c;" : "  const { s } = c;");
  if (loopConsts.length || fieldsUsed(ci).length) head.push(`  const { ${[...loopConsts, ...fieldsUsed(ci)].join(", ")} } = c;`);
  for (const [s, decl] of replicate) if (usesByChunk[ci].has(s) && chunkOfStmt.get(loopDecl.get(s).stmt) !== ci) head.push("  " + decl);
  const tail = units.at(-1).else ? "" : "\n  return false;";
  const fnText = `/** ${ch.title} : ${ch.summary} */\nexport function ${ch.fn}(c: Lecture): boolean {\n${head.join("\n")}\n${pieces.map((p) => p.replace(/^(?!$)/gm, "")).join("\n")}${tail}\n}\n`;
  const roots = units.flatMap(ownNodes);
  const imports = importsFor(roots, "lecteurs", { "./contexte.js": ["type Lecture"] });
  const types = (rs) => [...new Set(rs.flatMap((r) => [...r.getText().matchAll(/type: "(\w+)"/g)].map((x) => `\`${x[1]}\``)))].join(", ");
  const header = `/**\n * ${ch.title}\n *\n * Lecteur de \`parseSpellEffects\` (ordre fixé par \`LECTEURS\` dans \`lecteurs/index.ts\`) : ${ch.summary}\n * Effets produits : ${types(roots)}.\n */\n`;
  fs.writeFileSync(`${OUTDIR}/${ch.file}`, `${header}${imports}\n\n${fnText}`);
  lecteurNames.push({ fn: ch.fn, file: ch.file });
});
// index : l'ordre
fs.writeFileSync(OUTDIR + "/index.ts", `/**
 * Ordre des lecteurs de phrase de \`parseSpellEffects\` : chaque phrase est proposée aux lecteurs dans cet ordre,
 * le premier qui renvoie \`true\` la consomme. Un motif plus spécifique doit rester AVANT un motif général :
 * ne pas réordonner sans mesure sur tout le bulk (\`node scripts/photo-moteur/mesure.mjs\`).
 */
import type { Lecteur } from "./contexte.js";
${lecteurNames.map((l) => `import { ${l.fn} } from "./${l.file.replace(/\.ts$/, ".js")}";`).join("\n")}

export const LECTEURS: Lecteur[] = [
${lecteurNames.map((l) => `  ${l.fn},`).join("\n")}
];
`);

// ---------- outils.ts ----------
{
  const parts = movedTop.map((s) => {
    let t = text.slice(s.getFullStart(), s.end).replace(/^\n+/, "");
    const kw = s.getStart();
    const hasExport = s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (!hasExport) {
      const lead = text.slice(s.getFullStart(), s.getStart()).replace(/^\n+/, "");
      t = lead + "export " + text.slice(s.getStart(), s.end);
    }
    return t;
  });
  const imports = importsFor(movedTop, "outils");
  fs.writeFileSync(OUTDIR + "/outils.ts", `/** Aides de lecture des sorts partagées par \`effects.ts\` et les lecteurs (déplacées de \`effects.ts\`, issue #465). */\n${imports}\n\n${parts.join("\n\n")}\n`);
}

// ---------- effects.ts ----------
{
  const head = text.slice(0, sf.statements[0].getStart());
  const exportsText = sf.statements.filter((s) => ts.isExportDeclaration(s)).map((s) => text.slice(s.getFullStart(), s.end).replace(/^\n+/, "")).join("\n");
  const fnHead = text.slice(fn.getFullStart(), fn.body.getStart() + 1).replace(/^\n+/, "");
  const preludeText = text.slice(prelude[0].getFullStart(), prelude.at(-1).end);
  // construction du contexte
  const usedInDriver = new Set();
  const driverRoots = [...stmts.slice(0, DRIVER_END + 1), ...post];
  for (const r of driverRoots) (function v(x) { if (ts.isIdentifier(x)) { const s = sym(x); if (s) usedInDriver.add(s); } ts.forEachChild(x, v); })(r);
  const driverConsts = closureConsts.filter((cc) => usedInDriver.has(cc.sym)).map((cc) => cc.name);
  // tête de boucle
  const loopHeadText = text.slice(loop.getStart(), loop.statement.getStart() + 1);
  const driverStmts = stmts.slice(0, DRIVER_END + 1).map((s) => {
    let t = rewrite(s.getFullStart(), s.end, [s], { loopFields: false });
    return t.replace(/^\n+/, "");
  }).join("\n")
    .replace("const sentence = sentences[index]!;", "const sentence = (c.sentence = sentences[index]!);\n    c.index = index;")
    .replace(/let s = (stripAbilityWord\(sentence\.replace\(\/\\\.\$\/, ""\)\));/, "c.s = $1;");
  const postText = post.map((s) => rewrite(s.getFullStart(), s.end, [s], { loopFields: false }).replace(/^\n+/, "")).join("\n");
  const newFn = `${fnHead}
${preludeText.replace(/^\n+/, "")}
  // Contexte de lecture (lecteurs/contexte.ts) : résultat, aides de cible, conditions en attente. Les phrases sont lues par les
  // lecteurs de lecteurs/*.ts, dans l'ordre de LECTEURS (lecteurs/index.ts) : le premier qui reconnaît la phrase la consomme.
  const c = nouvelleLecture(oracleText, cardName, options);
  const { ${driverConsts.join(", ")} } = c;
  ${loopHeadText}
${driverStmts}
    for (const lire of LECTEURS) if (lire(c)) break;
  }
${postText}
}
`;
  const roots = [...prelude, ...stmts.slice(0, DRIVER_END + 1), ...post, ...sf.statements.filter((s) => ts.isExportDeclaration(s))];
  const imports = importsFor(roots, "effects", { "./lecteurs/contexte.js": ["nouvelleLecture"], "./lecteurs/index.js": ["LECTEURS"], "./text.js": ["selfToTilde"] });
  fs.writeFileSync(FILE, `${head}${imports}\n\n${exportsText}\nexport { AWAKEN_RE } from "./lecteurs/outils.js";\n\n${newFn}`);
}
console.error("ok");
