import { access } from 'node:fs/promises';

const required = [
  'public/index.html',
  'public/admin/index.html',
  'netlify/functions/api.mjs',
  'netlify.toml'
];

for (const file of required) {
  await access(new URL(`../${file}`, import.meta.url));
}

console.log('Samia\'s Baking House project is ready for Netlify.');
