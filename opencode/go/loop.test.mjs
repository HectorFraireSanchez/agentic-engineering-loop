import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { processResult, runCheck } from './boundary.mjs';
import { digest, validateContract } from './contract.mjs';
import { atomicJSON, publicEvidence, readJSON, reportText, runLoop, treeDigest } from './loop.mjs';

const inputTask = id => ({
  id, description: `Fix ${id}`, criteria: ['Return OK for blank input'],
  product: [`src/${id}.mjs`], tests: [`test/${id}.test.mjs`], holdout: [], context: [], red: true,
});
const checks = tasks => [
  ...tasks.map(task => ({ id: task.id, phase: 'focus', task: task.id, argv: ['node', '--test', task.tests[0]] })),
  { id: 'suite', phase: 'full', argv: ['node', '--test'] },
];
const contractFor = tasks => ({
  title: 'Example', summary: 'A pilot project', usage: 'Run `node --test`.',
  image: 'node:24-bookworm-slim', release: false, tasks, checks: checks(tasks),
});

test('the contract rejects protected and shared ownership and requires a full suite', () => {
  const first = inputTask('first');
  const second = inputTask('second');
  assert.throws(() => validateContract(contractFor([{ ...first, product: ['package.json'] }])), /protected/);
  assert.throws(() => validateContract(contractFor([first, { ...second, product: first.product }])), /ownership/);
  const contract = contractFor([first]);
  assert.throws(() => validateContract({ ...contract, protected: first.product }), /protected/);
  assert.throws(() => validateContract({ ...contract, checks: [
    ...contract.checks, { id: 'unsafe-entry', phase: 'full', argv: ['node', './src/first.mjs'] },
  ] }), /product-owned path/);
  contract.checks.pop();
  assert.throws(() => validateContract(contract), /full verification/);
});

test('process output records overflow before returning a retained tail', async () => {
  const result = await processResult(process.execPath, ['-e', "process.stdout.write('x'.repeat(128001) + 'null')"]);
  assert.equal(result.code, 0);
  assert.equal(result.stdoutOverflow, true);
  assert.ok(result.stdout.endsWith('null'));
});

const image = process.env.GO_TEST_IMAGE;
test('two slices verify RED, keep private checks away from product workers, fix a review finding and record evidence', {
  skip: !image, timeout: 45_000,
}, async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'go-loop-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(path.join(directory, 'baseline', 'src'), { recursive: true });
  await mkdir(path.join(directory, 'baseline', 'scripts'));
  await writeFile(path.join(directory, 'baseline', 'scripts', 'wire.mjs'), [
    "import { readFileSync } from 'node:fs';",
    "import { greeting } from '../src/second.mjs';",
    "console.log(JSON.stringify(greeting(JSON.parse(readFileSync(0, 'utf8')))));",
  ].join('\n'));
  const first = inputTask('first');
  const second = { ...inputTask('second'), holdout: ['test/second.private.json'] };
  for (const file of [...first.product, ...second.product]) {
    await writeFile(path.join(directory, 'baseline', file), 'export const greeting = () => "BAD";\n');
  }
  const contract = contractFor([first, second]);
  contract.protected = ['scripts/wire.mjs'];
  contract.privateProtocol = 'Read a JSON string and print a JSON string';
  contract.checks.push({ id: 'second-private', task: 'second', phase: 'holdout', argv: ['node', 'scripts/wire.mjs'] });
  validateContract(contract);
  const state = {
    id: 'pilot', approved: digest(JSON.stringify(contract)), base: 'pilot-base', contract,
    imageID: image, snapshot: 'baseline', agents: [], tasks: {}, checks: [], reviews: [],
  };
  let reviewNumber = 0;
  let calls = 0;
  async function worker(role, _instructions, handoff) {
    const evidence = { role, session: `pilot-worker-${++calls}`, context: 'fresh fixture handoff' };
    if (role === 'author') {
      const checkFile = file => ({ path: file, content: [
        "import { test } from 'node:test';",
        "import assert from 'node:assert/strict';",
        `import { greeting } from '../${handoff.task.product[0]}';`,
        "test('blank input', () => assert.equal(greeting(''), 'OK', 'must use the default'));",
      ].join('\n') });
      return { evidence, value: {
        visible: handoff.task.tests.map(checkFile),
        private: handoff.task.holdout.map(file => ({ path: file, cases: [{ input: '', expected: 'OK' }] })),
        expectedFailure: 'must use the default',
      } };
    }
    assert.doesNotMatch(JSON.stringify(handoff), /second\.private\.json/);
    if (role === 'implementer') {
      return { evidence, value: [{ path: handoff.task.product[0], content: handoff.feedback.length
        ? 'export const greeting = name => name || "OK";\n'
        : 'export const greeting = () => "OK";\n' }] };
    }
    assert.equal(role, 'reviewer');
    return { evidence, value: { summary: 'Checked both slices.', findings: reviewNumber++ ? [] : [
      { severity: 'required', task: 'first', path: first.product[0], detail: 'Preserve supplied names.' },
    ] } };
  }
  await assert.rejects(runLoop(directory, state, worker, async (location, check) => {
    if (check.input !== undefined) throw new Error('private checker diagnostic');
    return runCheck(location, check);
  }), /Private verification could not run for second/);
  assert.equal((await readJSON(path.join(directory, 'state.json'))).checks.at(-1).code, null);
  state.runs = [{ startedAt: 'fixture', result: 'interrupted' }];
  const result = await runLoop(directory, state, worker);
  assert.equal(state.status, 'verified');
  assert.equal(state.tasks.first.attempts, 1);
  assert.equal(state.reviews.length, 2);
  assert.equal(state.checks.filter(check => check.stage.endsWith('baseline') && check.code === 1).length, 2);
  assert.equal(state.checks.at(-1).code, 0);
  const persisted = await readJSON(path.join(directory, 'state.json'));
  assert.equal(persisted.approved, state.approved);
  assert.equal(persisted.runs.at(-1).result, persisted.status);
  assert.doesNotMatch(reportText(state), /second\.private\.json/);
  const evidence = publicEvidence(state);
  const privateCheck = evidence.checks.find(check => check.private && check.code === 0);
  assert.deepEqual(Object.keys(privateCheck).sort(), ['code', 'count', 'ms', 'private', 'stage']);
  assert.equal(evidence.checks.find(check => check.private && check.code === null).error, 'Private checker did not complete');
  assert.doesNotMatch(JSON.stringify(evidence), /second\.private\.json|private checker diagnostic/);
  assert.equal(evidence.change.tasks[0].fixAttempts, 1);
  assert.match(evidence.change.files.find(file => file.path === first.product[0]).after, /^[a-f0-9]{64}$/);
  assert.match(await readFile(path.join(result.directory, 'README.md'), 'utf8'), /docs\/verification\/pilot\.md/);
  await assert.rejects(readFile(path.join(result.directory, second.holdout[0])), { code: 'ENOENT' });
});

test('a failing baseline must show the expected assertion before implementation can start', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'go-loop-blocked-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(path.join(directory, 'baseline'));
  const task = inputTask('blocked');
  const contract = contractFor([task]);
  const state = {
    id: 'blocked', approved: digest(JSON.stringify(contract)), base: 'pilot-base', contract,
    imageID: 'fixture', snapshot: 'baseline', agents: [], tasks: {}, checks: [], reviews: [],
  };
  const worker = async role => {
    assert.equal(role, 'author');
    return { evidence: { role }, value: {
      visible: [{ path: task.tests[0], content: 'test fixture' }], private: [], expectedFailure: 'behavior failed',
    } };
  };
  await assert.rejects(runLoop(directory, state, worker, async () => ({ code: 1, stdout: '', stderr: 'bad runtime' })),
    /did not show the expected failure/);
  assert.equal(state.candidate, undefined);
  assert.equal(state.tasks.blocked.implemented, undefined);
});

test('resuming the same approval uses saved tests and refuses altered criteria', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'go-loop-resume-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(path.join(directory, 'baseline'));
  const task = inputTask('resume');
  const contract = contractFor([task]);
  const state = {
    id: 'resume', approved: digest(JSON.stringify(contract)), base: 'fixture', contract,
    imageID: 'fixture', snapshot: 'baseline', agents: [], tasks: {}, checks: [], reviews: [],
  };
  const execute = async location => {
    try {
      await readFile(path.join(location, task.product[0]));
      return { code: 0, stdout: '', stderr: '' };
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return { code: 1, stdout: 'expected boundary failure', stderr: '' };
    }
  };
  await assert.rejects(runLoop(directory, state, async role => {
    if (role === 'implementer') throw new Error('simulated interruption');
    assert.equal(role, 'author');
    return { evidence: { role }, value: {
      visible: [{ path: task.tests[0], content: 'visible check fixture' }], private: [], expectedFailure: 'expected boundary failure',
    } };
  }, execute), /simulated interruption/);
  const saved = await readJSON(path.join(directory, 'state.json'));
  assert.equal(saved.tasks.resume.authored, true);
  assert.equal(saved.agents.at(-1).outcome, 'failed');
  const altered = structuredClone(saved);
  altered.contract.tasks[0].criteria = ['Change the approved behavior'];
  await assert.rejects(runLoop(directory, altered, () => assert.fail('workers must not run'), execute), /not been approved/);
  await runLoop(directory, saved, async role => {
    assert.notEqual(role, 'author');
    const value = role === 'implementer' ? [{ path: task.product[0], content: 'verified product fixture' }]
      : { summary: 'Approved fixture.', findings: [] };
    return { evidence: { role }, value };
  }, execute);
  assert.equal(saved.status, 'verified');
  assert.equal(saved.agents.filter(agent => agent.role === 'author').length, 1);
});

test('publication gates on audit results and preserves an ignored destination file', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'go-loop-publish-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = path.join(directory, 'repository');
  await mkdir(root);
  const git = async (...args) => {
    const result = await processResult('git', args, { cwd: root });
    assert.equal(result.code, 0, result.stderr);
    return result.stdout.trim();
  };
  await git('init', '-q');
  await writeFile(path.join(root, '.gitignore'), '/README.md\n');
  await git('add', '.gitignore');
  await git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Baseline');
  const base = await git('rev-parse', 'HEAD');
  const id = '20260101000000000-0123456789ab';
  const temp = path.join(directory, 'state');
  const run = path.join(temp, 'go-runs', digest(await realpath(root)).slice(0, 20), id);
  const baseline = path.join(run, 'baseline');
  const snapshot = path.join(run, 'candidate');
  await mkdir(baseline, { recursive: true });
  await mkdir(path.join(snapshot, 'src'), { recursive: true });
  await writeFile(path.join(snapshot, 'src', 'change.mjs'), 'export const value = 1;\n');
  await writeFile(path.join(snapshot, 'README.md'), '# Candidate\n');
  const contract = { ...contractFor([inputTask('change')]), audits: ['quality'], provider: 'fixture', base, imageID: 'fixture',
    deferred: [{ item: 'Browser check', reason: 'No browser UI changed', revisit: 'When a UI is added' }] };
  const stateFile = path.join(run, 'state.json');
  await atomicJSON(stateFile, {
    id, base, contract, approved: digest(JSON.stringify(contract)), imageID: contract.imageID,
    baselineDigest: await treeDigest(baseline), snapshot: 'candidate', candidate: await treeDigest(snapshot),
    status: 'verified', checks: [], reviews: [], agents: [], audits: [],
  });
  const runner = fileURLToPath(new URL('./go.mjs', import.meta.url));
  const prior = process.env.OPENCODE_TMPDIR;
  process.env.OPENCODE_TMPDIR = temp;
  t.after(() => {
    if (prior === undefined) delete process.env.OPENCODE_TMPDIR;
    else process.env.OPENCODE_TMPDIR = prior;
  });
  async function go(...args) {
    return processResult(process.execPath, [runner, ...args], { cwd: root });
  }
  assert.match((await go('publish', id)).stderr, /all required audits passing/);
  const audit = await go('audit', id, JSON.stringify({
    id: 'quality', verdict: 'pass', reviewer: 'fixture', model: 'fixture', context: 'fresh', summary: 'Reviewed candidate fixture',
    raw: 'not part of published evidence',
  }));
  assert.equal(audit.code, 0, audit.stderr);
  const legacy = await readJSON(stateFile);
  assert.equal(legacy.audits[0].raw, undefined);
  legacy.audits[0].raw = 'legacy audit text';
  legacy.reviews.push({ summary: 'Checked the candidate.', findings: [], raw: 'legacy review text' });
  await atomicJSON(stateFile, legacy);
  const readme = path.join(root, 'README.md');
  await writeFile(readme, 'Ignored local file\n');
  assert.match((await go('publish', id)).stderr, /would overwrite a local file: README.md/);
  assert.equal(await readFile(readme, 'utf8'), 'Ignored local file\n');
  await rm(readme);
  const publication = await go('publish', id);
  assert.equal(publication.code, 0, publication.stderr);
  const { report, evidence } = JSON.parse(publication.stdout);
  const markdown = await readFile(path.join(root, report), 'utf8');
  assert.match(markdown, /quality: pass/);
  assert.match(markdown, /Deferred: Browser check/);
  assert.ok(markdown.includes(`${id}.json`));
  const record = await readJSON(path.join(root, evidence));
  assert.equal(record.result, 'passed');
  assert.equal(record.audits[0].snapshot, record.revision.testedSnapshot);
  assert.equal(record.audits[0].raw, undefined);
  assert.equal(record.reviews[0].raw, undefined);
  assert.match(record.timing.publishedAt, /^\d{4}-/);
});
