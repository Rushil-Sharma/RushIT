// Rewrites the list in js/songs.js from the files in songs/. Keeps the order of songs already listed.
import fs from 'node:fs';
const list = new URL('../js/songs.js', import.meta.url), text = fs.readFileSync(list, 'utf8');
const files = fs.readdirSync(new URL('../songs/', import.meta.url)).filter((f) => /\.(mp3|ogg|wav|m4a|flac)$/i.test(f));
const known = [...text.matchAll(/^  '((?:[^'\\]|\\.)*)',$/gm)].map((m) => m[1].replace(/\\(.)/g, '$1'));
const all = [...known.filter((f) => files.includes(f)), ...files.filter((f) => !known.includes(f)).sort()];
const body = all.map((f) => `  '${f.replace(/['\\]/g, '\\$&')}',\n`).join('');
fs.writeFileSync(list, text.replace(/SONGS = \[[\s\S]*\];/, () => `SONGS = [\n${body}];`));
console.log(`${all.length} songs: ${all.join(', ')}`);
