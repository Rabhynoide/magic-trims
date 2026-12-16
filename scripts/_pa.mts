const { parsePermanentAbilities } = await import(process.cwd() + "/packages/core/src/triggers.ts");
const [name, tl, txt] = process.argv.slice(2);
console.log(JSON.stringify(parsePermanentAbilities(txt.replace(/\\n/g, "\n"), name, tl), null, 1).slice(0, 3000));
