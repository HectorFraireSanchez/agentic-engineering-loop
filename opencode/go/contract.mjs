import { createHash } from 'node:crypto';
import { validatePath } from './boundary.mjs';

const label = /^[a-z0-9][a-z0-9-]{0,59}$/;
const protectedPath = /(^|\/)(?:test(?:s|ing|data)?|__tests__|__mocks__|fixtures?|specs?|tasks|docs|scripts|ci|\.github|\.gitlab|\.circleci|\.agents|coverage|\.env[^/]*)(?:\/|$)|(?:^|\/)(?:readme|agents|constraints|spec)(?:[.-]|$)|(?:^|[./_-])(?:test|spec|config|lock)(?:[./_-]|$)|(?:^|\/)(?:package\.json|pyproject\.toml|requirements[^/]*\.txt|go\.(?:mod|sum)|cargo\.toml|makefile|dockerfile|tsconfig[^/]*\.json|conftest\.py|tox\.ini|build\.(?:gradle|xml)|pom\.xml)$/i;
export const maybeSecret = /(?:^|\/)(?:\.env(?:$|\.(?!example$|sample$|template$))|[^/]+\.(?:pem|pfx|p12|key)$|id_(?:rsa|ed25519)$)/i;
export const digest = value => createHash('sha256').update(value).digest('hex');

function need(condition, message) {
  if (!condition) throw new Error(message);
}

function nonempty(value, label) {
  need(typeof value === 'string' && value.trim() && value.length < 12_000, `Missing or oversized ${label}`);
}

function files(value) {
  need(Array.isArray(value) && value.length <= 60, 'Use a bounded array of exact repository paths');
  const paths = value.map(validatePath);
  need(paths.every(file => !maybeSecret.test(file)), 'Do not include secret paths');
  need(new Set(paths.map(file => file.toLowerCase())).size === paths.length, 'Duplicate or case-conflicting paths');
  return paths;
}

export function validateContract(contract) {
  need(contract && typeof contract === 'object', 'Missing run contract');
  const { title, summary, usage, tasks, checks, image, release } = contract;
  for (const [key, value] of Object.entries({ title, summary, usage, image })) nonempty(value, key);
  for (const key of ['risks', 'outOfScope']) {
    if (contract[key] === undefined) continue;
    need(Array.isArray(contract[key]) && contract[key].length <= 20, `Use a short list for ${key}`);
    contract[key].forEach(value => nonempty(value, key));
  }
  if (contract.deferred !== undefined) {
    need(Array.isArray(contract.deferred) && contract.deferred.length <= 20, 'Use a short list of deferred checks or work');
    for (const item of contract.deferred) {
      for (const key of ['item', 'reason', 'revisit']) nonempty(item?.[key], `deferred ${key}`);
    }
  }
  need(/^[a-zA-Z0-9][a-zA-Z0-9._/:@-]{0,255}$/.test(image), 'Invalid Docker image');
  need(typeof release === 'boolean', 'Set release to true or false');
  const audits = contract.audits ?? [];
  need(Array.isArray(audits) && audits.length <= 10 && new Set(audits).size === audits.length &&
    audits.every(audit => typeof audit === 'string' && label.test(audit)), 'Use unique IDs for required audits');
  need(Array.isArray(tasks) && tasks.length > 0 && tasks.length <= 20, 'Approve between 1 and 20 ordered tasks');
  need(Array.isArray(checks) && checks.length > 0 && checks.length <= 40, 'Approve an applicable verification suite');
  const protectedFiles = new Set(files(contract.protected ?? []).map(file => file.toLowerCase()));
  const owners = new Set();
  const ids = new Set();
  for (const task of tasks) {
    need(label.test(task.id ?? '') && !ids.has(task.id), 'Invalid or duplicate task ID');
    ids.add(task.id);
    nonempty(task.description, 'task description');
    need(Array.isArray(task.criteria) && task.criteria.length > 0, `Missing criteria for ${task.id}`);
    task.criteria.forEach(value => nonempty(value, 'acceptance criterion'));
    files(task.context);
    const product = files(task.product);
    const tests = files(task.tests);
    const holdout = files(task.holdout);
    need(product.length > 0 && product.every(file => !protectedPath.test(file) && !protectedFiles.has(file.toLowerCase())),
      `Product ownership overlaps protected files in ${task.id}`);
    const qualityPaths = [...tests, ...holdout];
    need(qualityPaths.every(file => /(?:^|[./_-])(?:tests?|testing|testdata|__tests__|__mocks__|fixtures?|spec)(?:[./_-]|$)/i.test(file)),
      `Test author must own only test files in ${task.id}`);
    for (const file of [...product, ...qualityPaths]) {
      const key = file.toLowerCase();
      need(!protectedFiles.has(key), `File overlaps protected verification ownership: ${file}`);
      need(!owners.has(key) && ![...owners].some(owner => owner.startsWith(`${key}/`) || key.startsWith(`${owner}/`)),
        `File has overlapping ownership: ${file}`);
      owners.add(key);
    }
    need(typeof task.red === 'boolean', `Specify expected baseline failure for ${task.id}`);
    if (!task.red) nonempty(task.noRedReason, 'reason a baseline failure is not expected');
    if (task.red) need(tests.length > 0, `Expected failure needs a visible test in ${task.id}`);
    need(holdout.every(file => file.endsWith('.json')), `Private checks need JSON input/expected cases: ${task.id}`);
  }
  const held = new Set(tasks.flatMap(task => task.holdout.map(file => file.toLowerCase())));
  if (held.size) nonempty(contract.privateProtocol, 'private JSON stdin/stdout protocol');
  need(tasks.every(task => task.context.every(file => !held.has(file.toLowerCase()))),
    'Private test paths cannot be listed in a worker context');
  const checkIDs = new Set();
  for (const check of checks) {
    need(label.test(check.id ?? '') && !checkIDs.has(check.id), 'Invalid or duplicate check ID');
    checkIDs.add(check.id);
    need(['focus', 'full', 'holdout'].includes(check.phase), `Invalid check phase for ${check.id}`);
    need(check.phase === 'full' ? check.task === undefined : ids.has(check.task), `Invalid check task: ${check.id}`);
    need(Array.isArray(check.argv) && check.argv.length > 0 && check.argv.length <= 30 &&
      check.argv.every(arg => typeof arg === 'string' && !arg.includes('\0') && arg.length <= 4000) &&
      check.argv[0] && !check.argv[0].startsWith('-'), `Use a command and argument array for ${check.id}`);
    for (const arg of check.argv) {
      const file = arg.replace(/^(?:\.\/|\/repo\/)/, '').toLowerCase();
      need(!tasks.some(task => task.product.some(product => product.toLowerCase() === file)),
        `Verification command directly executes or reads a product-owned path: ${arg}`);
    }
    if (check.timeoutMs !== undefined) need(Number.isSafeInteger(check.timeoutMs) && check.timeoutMs >= 1 &&
      check.timeoutMs <= 900_000, `Invalid timeout for ${check.id}`);
    if (check.source !== undefined) nonempty(check.source, `source for check ${check.id}`);
  }
  need(checks.some(check => check.phase === 'full'), 'Approve at least one full verification command');
  for (const task of tasks) {
    need(checks.some(check => check.phase === 'focus' && check.task === task.id), `No focused check for ${task.id}`);
    need(checks.filter(check => check.phase === 'holdout' && check.task === task.id).length === Number(task.holdout.length > 0),
      `Holdout files and checks must be paired for ${task.id}`);
  }
  return contract;
}
