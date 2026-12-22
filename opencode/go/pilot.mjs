import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const runner = fileURLToPath(new URL('./go.mjs', import.meta.url));
const temp = process.env.OPENCODE_TMPDIR ??
  (process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Temp', 'opencode') : os.tmpdir());
const scenario = process.argv[2] ?? 'bug';
if (!['bug', 'feature'].includes(scenario)) throw new Error('Choose bug or feature');
if (process.env.GO_PILOT_APPROVED !== 'yes') throw new Error('Review the fixture below, then set GO_PILOT_APPROVED=yes');
const root = mkdtempSync(path.join(temp, 'go-live-pilot-'));
const exec = (program, args) => execFileSync(program, args, { cwd: root, encoding: 'utf8' }).trim();
const go = (...args) => JSON.parse(exec(process.execPath, [runner, ...args]));
const write = (file, text) => {
  const target = path.join(root, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, text);
};

const task = (id, description, holdout = []) => ({
  id, description, red: true,
  product: [`src/${id}.mjs`], tests: [`test/${id}.test.mjs`], holdout, context: [],
});
write('src/greet.mjs', 'export const greet = name => `Hello, ${name}!`;\n');
const tasks = [task('greet', 'Keep the greet(name) API. For empty or whitespace-only names, return "Hello, friend!". For a non-blank string keep the existing greeting unchanged.',
  ['test/private-greet.json'])];
write('test/greet-wire.mjs', `import { readFileSync } from 'node:fs';
import { greet } from '../src/greet.mjs';
console.log(JSON.stringify(greet(JSON.parse(readFileSync(0, 'utf8')))));
`);
if (scenario === 'feature') {
  write('src/count.mjs', 'export const countWords = () => 0;\n');
  write('src/limit.mjs', 'export const clamp = value => value;\n');
  tasks.push(
    task('count', 'Implement countWords(text): return the number of whitespace-delimited words in a string; empty or whitespace-only strings return zero.'),
    task('limit', 'Implement clamp(value, low, high): constrain a number to inclusive bounds and preserve values already inside the bounds.'));
}
exec('git', ['init', '-q']);
exec('git', ['add', 'src', 'test']);
exec('git', ['-c', 'user.name=Go Pilot', '-c', 'user.email=go-pilot@example.invalid', 'commit', '-qm', 'Fixture baseline']);
const { draft } = go('where');
writeFileSync(draft, JSON.stringify({
  title: `${scenario} pilot`, summary: 'A dependency-free Node.js example.', usage: 'Run `node --test`.',
  release: false, image: 'node:24-bookworm-slim', tasks,
  protected: ['test/greet-wire.mjs'],
  privateProtocol: 'Read one JSON string input representing the name; the command prints one JSON string containing the greeting.',
  checks: [
    ...tasks.map(({ id, tests }) => ({ id, task: id, phase: 'focus', argv: ['node', '--test', tests[0]] })),
    { id: 'private-greeting', task: 'greet', phase: 'holdout', argv: ['node', 'test/greet-wire.mjs'] },
    { id: 'suite', phase: 'full', argv: ['node', '--test', ...tasks.flatMap(task => task.tests)] },
  ],
}, null, 2));
const pending = go('author');
console.log(JSON.stringify({ root, pending }));
if (!pending.id || !pending.approval) throw new Error('Fixture acceptance author asked a question');
go('approve', pending.id, pending.approval);
const before = go('status', pending.id);
if (before.status !== 'approved') throw new Error('Approval did not persist across processes');
go('run', pending.id);
const published = go('publish', pending.id);
console.log(JSON.stringify(published));
console.log(readFileSync(path.join(root, published.report), 'utf8'));
