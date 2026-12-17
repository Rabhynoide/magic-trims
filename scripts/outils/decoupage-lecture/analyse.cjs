const ts = require("/home/user/magic-trims/node_modules/typescript");
const fs = require("fs");
const file = "/home/user/magic-trims/packages/core/src/effects.ts";
const src = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
const fn = src.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === "parseSpellEffects");
const body = fn.body.statements;
const loop = body.find((s) => ts.isForStatement(s) && s.getStart() > 0 && s.statement.statements?.length > 50);
const line = (p) => src.getLineAndCharacterOfPosition(p).line + 1;
console.log("loop", line(loop.getStart()), line(loop.end));
// closure decls before loop
const closure = [];
for (const s of body) { if (s === loop) break; if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) { if (ts.isIdentifier(d.name)) closure.push([d.name.text, s.declarationList.flags & ts.NodeFlags.Let ? "let" : "const"]); } else if (ts.isFunctionDeclaration(s)) closure.push([s.name.text,"fn"]); else if (ts.isTypeAliasDeclaration(s)) closure.push([s.name.text,"type"]); }
console.log("closure", closure.map(c=>c.join(":")).join(" "));
const stmts = loop.statement.statements;
console.log("loop stmts", stmts.length);
// control flow targeting main loop
let stats = { cont: 0, brk: 0, ret: 0, labeled: 0 };
function walk(n, depthLoop, fnDepth) {
  if (fnDepth) { ts.forEachChild(n, (c) => walk(c, depthLoop, fnDepth)); return; }
  if (ts.isFunctionLike(n)) { ts.forEachChild(n, (c) => walk(c, depthLoop, 1)); return; }
  if (ts.isContinueStatement(n)) { if (n.label) stats.labeled++; else if (depthLoop === 0) stats.cont++; }
  if (ts.isBreakStatement(n)) { if (n.label) stats.labeled++; else if (depthLoop === 0) { stats.brk++; console.log("break at", line(n.getStart())); } }
  if (ts.isReturnStatement(n)) { stats.ret++; console.log("return at", line(n.getStart())); }
  if (ts.isLabeledStatement(n)) console.log("label at", line(n.getStart()));
  const isLoop = ts.isIterationStatement(n, false) || ts.isSwitchStatement(n);
  ts.forEachChild(n, (c) => walk(c, depthLoop + (isLoop ? 1 : 0), 0));
}
for (const s of stmts) walk(s, 0, 0);
console.log(stats);
// top-level decls in loop body & cross refs
const declAt = new Map();
stmts.forEach((s, i) => { if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) { const names = []; (function g(b){ if (ts.isIdentifier(b)) names.push(b.text); else b.elements?.forEach(e=>e.name && g(e.name)); })(d.name); names.forEach(n=>declAt.set(n, i)); } });
console.log("loop-top decls", declAt.size, [...declAt.keys()].join(" "));
const crossRefs = new Map();
stmts.forEach((s, i) => { (function v(n){ if (ts.isIdentifier(n) && declAt.has(n.text) && declAt.get(n.text) !== i) { const k = n.text; if (!crossRefs.has(k)) crossRefs.set(k, new Set()); crossRefs.get(k).add(i);} ts.forEachChild(n, v); })(s); });
for (const [k, set] of crossRefs) console.log("cross", k, "decl", declAt.get(k), "line", line(stmts[declAt.get(k)].getStart()), "used in", set.size, "stmts, last line", line(stmts[Math.max(...set)].getStart()));
stmts.forEach((s,i)=>{const a=line(s.getStart()),b=line(s.end); if(b-a>60) console.log("big stmt",i,a,b);});
// s assignments
(function v(n){ if (ts.isBinaryExpression(n) && n.operatorToken.kind===ts.SyntaxKind.EqualsToken && ts.isIdentifier(n.left) && ["s","sentence","tapped","prev","pumpX","pumpSelfX","triggered","mb","reanimated","dig","picked","sacrificed"].includes(n.left.text)) console.log("assign", n.left.text, line(n.getStart())); ts.forEachChild(n,v);})(loop.statement);
// declaration kinds of cross vars
stmts.forEach((s,i)=>{ if (ts.isVariableStatement(s)) console.log("decl", i, line(s.getStart()), s.declarationList.flags & ts.NodeFlags.Let ? "let":"const", s.getText().slice(0,110).replace(/\n/g," "));});
