import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const sourcePath = path.join(rootDir, 'projects.source.json');
const buildScript = path.join(__dirname, 'build-data.mjs');
const ALLOWED_CATEGORIES = ['웹앱', '웹페이지', '게임', '기타'];

function printHelp() {
  console.log(`Amy's Hobby Archive — Project Registration CLI

Usage:
  node scripts/add-project.mjs --id <slug> --title "<name>" --category <웹앱|웹페이지|게임|기타> [options]
  node scripts/add-project.mjs --remove <slug> [--publish]

Options:
  --id <slug>          Unique project identifier (required for add/update)
  --title <name>       Display title (required for add/update)
  --category <cat>     One of: 웹앱, 웹페이지, 게임, 기타 (required for add/update)
  --summary <text>     Short one-line description
  --url <url>          Live URL (https://...)
  --local-path <path>  Local file or folder path
  --note <text>        Private/extra note (encrypted when private)
  --tags <a,b,c>       Comma-separated tag list
  --date <YYYY-MM>     Project date (defaults to current YYYY-MM)
  --public             Mark project as public (default: private/encrypted)
  --private            Explicitly mark project as private (default)
  --remove <slug>      Remove a project by id
  --publish            Rebuild data/projects.json, commit only safe data file, and git push
  --help, -h           Show this help message

Examples:
  node scripts/add-project.mjs --id my-game --title "미니 게임" --category "게임" --summary "간단한 웹 게임" --url "https://example.com" --tags "게임,Canvas" --publish
  node scripts/add-project.mjs --id my-guide --title "공개 가이드" --category "웹페이지" --url "https://example.com" --public --publish
`);
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('-')) {
      args._.push(token);
      continue;
    }
    if (token === '--help' || token === '-h') {
      args.help = true;
      continue;
    }
    if (token === '--public') {
      args.public = true;
      continue;
    }
    if (token === '--private') {
      args.private = true;
      continue;
    }
    if (token === '--publish') {
      args.publish = true;
      continue;
    }
    const key = token.replace(/^--/, '');
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      throw new Error(`Missing value for flag --${key}`);
    }
    args[key] = next;
    i += 1;
  }
  return args;
}

function currentYearMonth() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function runGit(gitArgs) {
  execFileSync('git', gitArgs, { cwd: rootDir, stdio: 'inherit' });
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || Object.keys(args).length === 1 && args._.length === 0) {
    printHelp();
    return;
  }

  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Missing source file: ${sourcePath}`);
  }
  const items = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
  if (!Array.isArray(items)) {
    throw new Error('projects.source.json must contain a JSON array.');
  }

  let commitMessage = '';

  if (args.remove) {
    const targetId = String(args.remove).trim();
    const before = items.length;
    const filtered = items.filter((item) => item.id !== targetId);
    if (filtered.length === before) {
      throw new Error(`No project found with id "${targetId}".`);
    }
    fs.writeFileSync(sourcePath, `${JSON.stringify(filtered, null, 2)}\n`, 'utf8');
    console.log(`Removed project "${targetId}" from projects.source.json.`);
    commitMessage = `chore: remove project ${targetId}`;
  } else {
    const id = args.id ? String(args.id).trim() : '';
    const title = args.title ? String(args.title).trim() : '';
    const category = args.category ? String(args.category).trim() : '';

    if (!id || !title || !category) {
      throw new Error('Flags --id, --title, and --category are required. Run with --help for usage.');
    }
    if (!ALLOWED_CATEGORIES.includes(category)) {
      throw new Error(`Invalid --category "${category}". Use one of: ${ALLOWED_CATEGORIES.join(', ')}`);
    }
    if (args.public && args.private) {
      throw new Error('Specify only one of --public or --private.');
    }

    const existingIdx = items.findIndex((item) => item.id === id);
    const prev = existingIdx >= 0 ? items[existingIdx] : {};
    const isPrivate = args.public ? false : args.private ? true : existingIdx >= 0 ? Boolean(prev.isPrivate) : true;

    const entry = {
      id,
      title,
      category,
      summary: args.summary !== undefined ? String(args.summary).trim() : prev.summary || '',
      tags:
        args.tags !== undefined
          ? String(args.tags)
              .split(',')
              .map((t) => t.trim())
              .filter(Boolean)
          : Array.isArray(prev.tags)
            ? prev.tags
            : [],
      date: args.date !== undefined ? String(args.date).trim() : prev.date || currentYearMonth(),
      isPrivate,
    };

    const url = args.url !== undefined ? String(args.url).trim() : prev.url;
    const localPath = args['local-path'] !== undefined ? String(args['local-path']).trim() : prev.localPath;
    const note = args.note !== undefined ? String(args.note).trim() : prev.note;

    if (url) entry.url = url;
    if (localPath) entry.localPath = localPath;
    if (note) entry.note = note;

    if (existingIdx >= 0) {
      items[existingIdx] = entry;
      console.log(`Updated project "${id}" (${isPrivate ? 'private' : 'public'}).`);
      commitMessage = `chore: update project ${id}`;
    } else {
      items.unshift(entry);
      console.log(`Added project "${id}" (${isPrivate ? 'private' : 'public'}) to top of list.`);
      commitMessage = `feat: add project ${id}`;
    }

    fs.writeFileSync(sourcePath, `${JSON.stringify(items, null, 2)}\n`, 'utf8');
  }

  execFileSync(process.execPath, [buildScript], { cwd: rootDir, stdio: 'inherit' });

  if (args.publish) {
    runGit(['add', 'data/projects.json']);
    runGit(['commit', '-m', commitMessage]);
    runGit(['push']);
    console.log('Published updated encrypted data/projects.json to remote.');
  }
}

main();
