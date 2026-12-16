const { parseSpellEffects } = await import(process.cwd() + "/packages/core/src/effects.ts");
const [name, txt] = process.argv.slice(2);
console.log(JSON.stringify(parseSpellEffects(txt.replace(/\\n/g, "\n"), name), null, 1));
