import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encryptJson, loadPasscode } from './crypto-util.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const sourcePath = path.join(rootDir, 'projects.source.json');
const outDir = path.join(rootDir, 'data');
const outPath = path.join(outDir, 'projects.json');

const CATEGORIES = ['전체', '웹앱', '웹페이지', '게임', '기타'];

function main() {
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Missing source file: ${sourcePath}`);
  }

  const passcode = loadPasscode(rootDir);
  const rawSource = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
  if (!Array.isArray(rawSource)) {
    throw new Error('projects.source.json must contain a JSON array.');
  }

  const seenIds = new Set();
  const projects = rawSource.map((item, idx) => {
    if (!item || !item.id || !item.title || !item.category) {
      throw new Error(`Invalid project entry at index ${idx}: id, title, and category are required.`);
    }
    if (seenIds.has(item.id)) {
      throw new Error(`Duplicate project id: ${item.id}`);
    }
    seenIds.add(item.id);
    if (!CATEGORIES.includes(item.category) || item.category === '전체') {
      throw new Error(`Invalid category "${item.category}" for project "${item.id}".`);
    }

    const base = {
      id: String(item.id),
      title: String(item.title),
      category: String(item.category),
      summary: item.summary ? String(item.summary) : '',
      tags: Array.isArray(item.tags) ? item.tags.map(String) : [],
      date: item.date ? String(item.date) : '',
      isPrivate: Boolean(item.isPrivate),
    };

    if (!base.isPrivate) {
      return {
        ...base,
        url: item.url ? String(item.url) : '',
      };
    }

    const secretPayload = {};
    if (item.url) secretPayload.url = String(item.url);
    if (item.localPath) secretPayload.localPath = String(item.localPath);
    if (item.note) secretPayload.note = String(item.note);

    return {
      ...base,
      hasLiveUrl: Boolean(item.url),
      encryptedPayload: encryptJson(secretPayload, passcode),
    };
  });

  const output = {
    siteTitle: "Amy's Hobby Archive",
    updatedAt: new Date().toISOString().slice(0, 10),
    categories: CATEGORIES,
    authCheck: encryptJson({ ok: true, archive: 'amy-hobby-archive' }, passcode),
    projects,
  };

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');

  const publicCount = projects.filter((p) => !p.isPrivate).length;
  const privateCount = projects.length - publicCount;
  console.log(
    `Built ${path.relative(rootDir, outPath)} (${projects.length} projects: ${publicCount} public, ${privateCount} private encrypted).`
  );
}

main();
