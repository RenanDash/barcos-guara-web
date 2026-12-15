import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  authEmailTemplates,
  renderAuthEmailHtml,
  renderAuthEmailText,
} from '../src/data/authEmailTemplates.js';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outputDirectory = resolve(projectRoot, 'supabase/templates/auth');

mkdirSync(outputDirectory, { recursive: true });

for (const template of authEmailTemplates) {
  writeFileSync(
    resolve(outputDirectory, `${template.id}.html`),
    renderAuthEmailHtml(template),
    'utf8',
  );
  writeFileSync(
    resolve(outputDirectory, `${template.id}.txt`),
    renderAuthEmailText(template),
    'utf8',
  );
}

console.log(`Templates HTML e texto gerados: ${authEmailTemplates.length} tipos.`);
