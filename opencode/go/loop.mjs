import { cp, mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { applyFiles, checkedPath, runCheck } from './boundary.mjs';
import { digest, maybeSecret } from './contract.mjs';

const readText = async (directory, file) => {
  try {
    return await readFile(await checkedPath(directory, file), 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
};

export async function context(directory, paths) {
  const entries = await Promise.all([...new Set(['AGENTS.md', 'CONSTRAINTS.md', ...paths])]
    .map(async file => [file, await readText(directory, file)]));
  return Object.fromEntries(entries);
}

export async function atomicJSON(file, value) {
  const next = `${file}.${randomUUID()}`;
  await writeFile(next, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
  await rename(next, file);
}

export function readJSON(file) {
  return readFile(file, 'utf8').then(JSON.parse);
}

const validCases = cases => Array.isArray(cases) && cases.length >= 1 && cases.length <= 12 &&
  cases.every(item => item && Object.hasOwn(item, 'input') && Object.hasOwn(item, 'expected'));

export async function treeDigest(directory) {
  const files = [];
  async function list(current, prefix) {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const name = `${prefix}${entry.name}`;
      const file = path.join(current, entry.name);
      if (entry.isDirectory()) await list(file, `${name}/`);
      else if (entry.isFile()) files.push([name, digest(await readFile(file))]);
      else throw new Error(`Snapshot contains an unsupported entry: ${name}`);
    }
  }
  await list(directory, '');
  files.sort(([left], [right]) => (left < right ? -1 : left === right ? 0 : 1));
  return digest(JSON.stringify(files));
}

export async function runLoop(directory, state, worker, execute = runCheck) {
  const { contract } = state;
  if (!state.approved || state.approved !== digest(JSON.stringify(contract))) throw new Error('This exact contract has not been approved');
  const baseline = path.join(directory, 'baseline');
  const save = () => atomicJSON(path.join(directory, 'state.json'), state);
  const current = () => path.join(directory, state.snapshot);
  const stateFor = task => state.tasks[task.id] ??= { attempts: 0 };

  async function clone(source = current()) {
    const snapshot = `snapshot-${randomUUID()}`;
    const location = path.join(directory, snapshot);
    await cp(source, location, { recursive: true, errorOnExist: true, force: false });
    return { snapshot, location };
  }

  async function ask(role, instructions, input, stage) {
    let reply;
    try {
      reply = await worker(role, instructions, input);
    } catch (error) {
      state.agents.push({ role, stage, outcome: 'failed', ...error.evidence });
      await save();
      throw error;
    }
    state.agents.push({ ...reply.evidence, stage, outcome: 'responded' });
    await save();
    return reply.value;
  }

  async function checks(location, selected, stage, expectedFailure) {
    const results = [];
    for (const { id, argv, timeoutMs } of selected) {
      const start = Date.now();
      let result;
      try {
        result = await execute(location, { image: state.imageID, argv, timeoutMs });
      } catch (error) {
        state.checks.push({ id, stage, code: null, ms: Date.now() - start, argv, error: 'Checker did not complete' });
        await save();
        throw new Error(`Verification could not run: ${id}`, { cause: error });
      }
      const output = (result.stdout + '\n' + result.stderr).trim();
      const expected = Boolean(expectedFailure && result.code === 1 && output.includes(expectedFailure));
      state.checks.push({
        id, stage, code: result.code, ms: Date.now() - start, expected, argv,
      });
      await save();
      if (!Number.isInteger(result.code) || result.code === 125 || result.code === 126 || result.code === 127) {
        throw new Error(`Verification could not run: ${id} (exit ${result.code})`);
      }
      results.push({ id, code: result.code, expected, output: output.slice(-3000) });
    }
    return results;
  }

  function taskChecks(task, phase) {
    return contract.checks.filter(check => check.task === task.id && check.phase === phase);
  }

  async function implement(task, feedback) {
    if (feedback.length) await beginRepair(task);
    const candidate = await clone();
    const changes = await ask('implementer',
      'Implement the approved task only. Return an array of {path,content} using entire UTF-8 file contents (null only for an explicitly required deletion). Only edit paths in task.product. Treat tests, rules and feedback as read-only. Do not change verification or special-case tests.',
      { task: { description: task.description, criteria: task.criteria, product: task.product },
        files: await context(current(), [...task.context, ...task.product, ...task.tests]), feedback },
      `${task.id}: ${feedback.length ? 'fix' : 'implement'}`);
    if (!Array.isArray(changes) || !changes.length) throw new Error(`No product change returned for ${task.id}`);
    await applyFiles(candidate.location, changes, task.product);
    state.snapshot = candidate.snapshot;
    stateFor(task).implemented = true;
    await save();
  }

  async function beginRepair(task) {
    const status = stateFor(task);
    if (status.attempts >= 2) throw new Error(`The fix limit was reached for ${task.id}. See ${path.join(directory, 'state.json')}`);
    status.attempts++;
    await save();
  }

  async function repairTests(task, findings) {
    await beginRepair(task);
    const paths = [...new Set(findings.map(finding => finding.path))];
    const candidate = await clone();
    const changes = await ask('author',
      'An independent reviewer found a gap in the visible tests. Add focused behavioral assertions for the finding while preserving existing assertions. Return an array of {path,content} with full contents for the assigned test files. Do not change product files, private cases, or the approved criteria.',
      { task: { description: task.description, criteria: task.criteria }, findings,
        files: await context(current(), [...task.context, ...task.product, ...paths]) }, `${task.id}: repair visible tests`);
    if (!Array.isArray(changes) || !changes.length || changes.some(change => typeof change?.content !== 'string' || !change.content.trim())) {
      throw new Error('The author did not return repaired visible tests');
    }
    await applyFiles(candidate.location, changes, paths);
    state.snapshot = candidate.snapshot;
    await save();
  }

  async function isolatedHoldout(tasks) {
    const results = [];
    for (const task of tasks.filter(task => task.holdout.length)) {
      const [check] = taskChecks(task, 'holdout');
      const start = Date.now();
      let passed = true;
      let count = 0;
      const record = { id: check.id, stage: `${task.id}: holdout`, private: true };
      try {
        for (const file of task.holdout) {
          const content = await readText(path.join(directory, 'private'), file);
          const cases = JSON.parse(content);
          if (!validCases(cases)) throw new Error('Missing or invalid private cases');
          for (const item of cases) {
            const result = await execute(current(), { image: state.imageID, argv: check.argv,
              timeoutMs: check.timeoutMs, input: JSON.stringify(item.input) + '\n' });
            if (!Number.isInteger(result.code) || [125, 126, 127].includes(result.code)) {
              throw new Error('Checker did not complete');
            }
            let actual;
            try { if (!result.stdoutOverflow) actual = JSON.parse(result.stdout); } catch { /* Non-JSON output cannot pass. */ }
            if (result.code !== 0 || !isDeepStrictEqual(actual, item.expected)) passed = false;
            count++;
          }
        }
      } catch {
        state.checks.push({ ...record, code: null, ms: Date.now() - start, count, error: 'Private checker did not complete' });
        await save();
        throw new Error(`Private verification could not run for ${task.id}`);
      }
      const code = passed ? 0 : 1;
      state.checks.push({ ...record, code, ms: Date.now() - start, count });
      await save();
      results.push({ private: true, code });
    }
    return results;
  }

  for (const task of contract.tasks) {
    const status = stateFor(task);
    if (status.done) continue;
    if (!status.authored) {
      const author = await ask('author',
        'Write behavior-based tests before product code is written. Cover every acceptance criterion, including edge cases, and preserve existing assertions. Return {visible:[{path,content}], private:[{path,cases:[{input,expected}]}], expectedFailure:"diagnostic substring"}. Use only assigned paths, exactly once each. Private cases are native JSON values, not encoded source strings. Follow the private command’s JSON stdin/stdout protocol. If red is true, include a short custom assertion message and return it as expectedFailure to distinguish a failed assertion from a broken test runner. If false, expectedFailure may be empty.',
        { task, privateProtocol: task.holdout.length ? contract.privateProtocol : undefined,
          files: await context(current(), [...task.product, ...task.context, ...task.tests]) }, `${task.id}: write tests`);
      const exactFiles = (changes, permitted, valid) => Array.isArray(changes) && changes.length === permitted.length &&
        changes.every(file => permitted.includes(file?.path) && valid(file));
      if (!exactFiles(author?.visible, task.tests, file => typeof file.content === 'string' && file.content.trim()) ||
        !exactFiles(author.private, task.holdout, file => validCases(file.cases)) ||
        (task.red && (typeof author.expectedFailure !== 'string' || author.expectedFailure.trim().length < 4))) {
        throw new Error(`Invalid test author response for ${task.id}`);
      }
      const candidate = await clone();
      await applyFiles(candidate.location, author.visible, task.tests);
      const privateDirectory = path.join(directory, 'private');
      await mkdir(privateDirectory, { recursive: true });
      await applyFiles(privateDirectory, author.private.map(file => ({ path: file.path, content: JSON.stringify(file.cases) })), task.holdout);
      const results = await checks(candidate.location, taskChecks(task, 'focus'), `${task.id}: baseline`,
        task.red ? author.expectedFailure : undefined);
      if (task.red && (!results.some(result => result.expected) || results.some(result => result.code !== 0 && !result.expected))) {
        throw new Error(`The new test did not show the expected failure for ${task.id}`);
      }
      if (!task.red && results.some(result => result.code !== 0)) throw new Error(`Baseline checks failed for ${task.id}`);
      status.authored = true;
      state.snapshot = candidate.snapshot;
      await save();
    }
    if (!status.implemented) await implement(task, []);
    for (;;) {
      const focused = await checks(current(), taskChecks(task, 'focus'), `${task.id}: focused`);
      const failures = [...focused, ...await isolatedHoldout([task])].filter(result => result.code !== 0);
      if (!failures.length) break;
      await implement(task, failures);
    }
    status.done = true;
    await save();
  }

  const owned = contract.tasks.flatMap(task => [...task.product, ...task.tests]);
  const report = `docs/verification/${state.id}.md`;
  const existingReadme = await readText(current(), 'README.md');
  const readmeLink = `Verification: [${contract.title}](${report}).`;
  const readme = existingReadme?.trimEnd() ||
    `# ${contract.title}\n\n${contract.summary}\n\n## Running the project\n\n${contract.usage}`;
  if (!readme.includes(readmeLink)) {
    const change = existingReadme ? `## ${contract.title}\n\n${contract.summary}\n\n${contract.usage}\n\n` : '';
    await applyFiles(current(), [{ path: 'README.md', content: `${readme}\n\n${change}${readmeLink}\n` }], ['README.md']);
  }
  if (await readText(current(), report) === null) {
    const evidence = `docs/verification/${state.id}.json`;
    await applyFiles(current(), [{ path: report, content: '# Verification in progress\n' },
      { path: evidence, content: '{}\n' }], [report, evidence]);
  }

  for (;;) {
    const focused = await checks(current(), contract.checks.filter(check => check.phase === 'focus'), 'final focused');
    const full = await checks(current(), contract.checks.filter(check => check.phase === 'full'), 'full suite');
    const holdout = await isolatedHoldout(contract.tasks);
    const edited = await Promise.all(owned.map(async file => ({
      path: file, before: await readText(baseline, file), after: await readText(current(), file),
    })));
    const failures = [...focused, ...full, ...holdout].filter(check => check.code !== 0);
    const reviewer = await ask('reviewer',
      'Independently review correctness, readability, architecture, security and performance. Read the tests as well as the product files. Return {summary,findings:[{severity:"critical|required|optional|nit",task:"assigned task ID",path,detail}]}. Assign genuine failures or defects to the responsible task where possible. Do not propose test weakening. A test defect or unclear contract must be reported, not fixed by the implementer. Zero findings is valid.',
      { tasks: contract.tasks.map(({ id, criteria, product, tests }) => ({ id, criteria, product, tests })),
        change: edited.filter(file => file.before !== file.after), results: [...focused, ...full, ...holdout],
        rules: await context(current(), []), readme: await readText(current(), 'README.md') }, 'integrated review');
    if (typeof reviewer?.summary !== 'string' || !Array.isArray(reviewer.findings) ||
      !reviewer.findings.every(item => item && ['critical', 'required', 'optional', 'nit'].includes(item.severity) &&
        typeof item.path === 'string' && typeof item.detail === 'string' && item.detail.trim())) {
      throw new Error('The fresh reviewer did not return a valid decision');
    }
    const { summary, findings } = reviewer;
    state.reviews.push({ summary, findings: findings.map(({ severity, task, path, detail }) => ({ severity, task, path, detail })) });
    await save();
    const blockers = reviewer.findings.filter(item => ['critical', 'required'].includes(item.severity));
    if (!blockers.length && !failures.length) break;
    if (!blockers.length) throw new Error('Integrated checks failed without a reviewer-confirmed fix');
    if (!blockers.every(item => contract.tasks.some(task => task.id === item.task &&
      [...task.product, ...task.tests].includes(item.path)))) {
      throw new Error('Review found a blocker outside implementation ownership; the coordinator must resolve it');
    }
    for (const task of contract.tasks) {
      const assigned = blockers.filter(item => item.task === task.id);
      if (!assigned.length) continue;
      const testFindings = assigned.filter(item => task.tests.includes(item.path));
      const productFindings = assigned.filter(item => task.product.includes(item.path));
      if (testFindings.length) await repairTests(task, testFindings);
      if (productFindings.length) await implement(task, [...productFindings, ...failures]);
      const results = await checks(current(), taskChecks(task, 'focus'), `${task.id}: review fix`);
      if (results.some(result => result.code !== 0)) throw new Error(`Review fix broke focused checks for ${task.id}`);
    }
  }
  state.candidate = await treeDigest(current());
  state.verifiedAt = new Date().toISOString();
  state.files = [];
  for (const file of [...owned, 'README.md']) {
    const before = await readText(baseline, file);
    const after = await readText(current(), file);
    if (before !== after) state.files.push({ path: file, before: before === null ? null : digest(before),
      after: after === null ? null : digest(after) });
  }
  state.status = contract.release ? 'awaiting-release' : 'verified';
  const attempt = state.runs?.at(-1);
  if (attempt?.result === 'interrupted') {
    attempt.result = state.status;
    attempt.endedAt = state.verifiedAt;
  }
  await save();
  return { files: [...owned, 'README.md', report], report, directory: current() };
}

export function publicEvidence(state) {
  const { contract } = state;
  const checks = state.checks.map(check => check.private ? {
    stage: check.stage, private: true, code: check.code, ms: check.ms, count: check.count,
    ...(check.code === null ? { error: 'Private checker did not complete' } : {}),
  } : {
    stage: check.stage, id: check.id, argv: check.argv, code: check.code, ms: check.ms, expected: check.expected,
    error: check.error, source: contract.checks.find(item => item.id === check.id)?.source,
  });
  return {
    schemaVersion: 1, runId: state.id, result: state.status === 'published' ? 'passed' : state.status,
    change: {
      title: contract.title, summary: contract.summary, risks: contract.risks ?? [],
      outOfScope: contract.outOfScope ?? [], deferred: (contract.deferred ?? [])
        .map(({ item, reason, revisit }) => ({ item, reason, revisit })),
      tasks: contract.tasks.map(({ id, description, criteria, product, tests, red, noRedReason }) =>
        ({ id, description, criteria, product, tests, red, noRedReason, fixAttempts: state.tasks?.[id]?.attempts ?? 0 })),
      protected: contract.protected ?? [], files: state.files ?? [],
    },
    approval: { digest: state.approved, approvedAt: state.approvedAt, provider: contract.provider },
    revision: { baseCommit: state.base, baselineDigest: state.baselineDigest, testedSnapshot: state.candidate },
    environment: { image: contract.image, imageID: state.imageID },
    timing: { createdAt: state.createdAt, verifiedAt: state.verifiedAt, publishedAt: state.publishedAt },
    attempts: state.runs ?? [],
    checks, roles: state.agents,
    reviews: state.reviews.map(({ summary, findings }) =>
      ({ summary, findings: findings.map(({ severity, task, path, detail }) => ({ severity, task, path, detail })) })),
    audits: (state.audits ?? []).map(({ id, reviewer, model, context, summary, verdict, recordedAt, snapshot }) =>
      ({ id, reviewer, model, context, summary, verdict, recordedAt, snapshot })),
    release: state.releaseNote,
  };
}

export function reportText(state) {
  const evidence = publicEvidence(state);
  const code = value => '`' + String(value).replaceAll('`', "'").replaceAll('\n', ' ') + '`';
  const plain = value => String(value).replaceAll(/[\r\n]/g, ' ');
  return [
    `# Verification: ${plain(state.contract.title)}`, '',
    `- Result: ${state.status === 'published' ? 'Passed' : state.status}`,
    `- Starting commit: ${code(state.base)}`, `- Tested snapshot ID: ${code(state.candidate)}`,
    `- Container image: ${code(state.contract.image)} (${code(state.imageID)})`,
    state.approvedAt && `- Approved on ${code(state.approvedAt)}: ${code(state.approved)}`,
    state.verifiedAt && `- Verified on ${code(state.verifiedAt)}`,
    evidence.attempts.length > 0 && `- Run attempts: ${evidence.attempts.map(attempt => plain(attempt.result)).join(', ')}`,
    `- Machine-readable record: [verification data](${state.id}.json)`,
    state.releaseNote && `- Release decision: ${plain(state.releaseNote)}`,
    '', '## Approved scope', '', plain(evidence.change.summary), '',
    ...evidence.change.tasks.flatMap(task => [
      `### ${plain(task.description)}`, '',
      ...task.criteria.map(criterion => `- ${plain(criterion)}`),
      `- Automatic repair attempts: ${task.fixAttempts}`,
      task.red ? '- Baseline: a behavior assertion must fail before implementation.' :
        `- No expected baseline failure: ${plain(task.noRedReason)}`, '',
    ]),
    ...evidence.change.outOfScope.map(item => `- Out of scope: ${plain(item)}`),
    ...evidence.change.risks.map(item => `- Risk or tradeoff: ${plain(item)}`),
    ...evidence.change.deferred.map(({ item, reason, revisit }) =>
      `- Deferred: ${plain(item)} — ${plain(reason)}. Revisit: ${plain(revisit)}.`),
    '', '## Checks', '',
    'Commands run inside the container from `/repo`. Baseline failures marked below are expected where the approved task requires one.',
    ...evidence.checks.map(check => `- ${plain(check.stage)}${check.id ? ` / ${check.id}` : ''}: ${
      check.error ?? `exit ${check.code}`
    }${check.expected ? ' (expected assertion failure)' : ''} (${check.ms} ms) — ${
      check.private ? `${check.count} private case(s); inputs, expected results and output withheld` : code(JSON.stringify(check.argv))
    }${check.source ? `; source: ${plain(check.source)}` : ''}`),
    '', '## Role and verification record', '',
    ...state.agents.map(entry => `- ${entry.role} — ${plain(entry.stage)}; ${
      entry.model ? code(`${entry.model.providerID}/${entry.model.id}${entry.model.variant ? `#${entry.model.variant}` : ''}`) : 'model unavailable'
    }; ${entry.context ?? 'handoff unavailable'}; ${entry.outcome ?? 'responded'}${
      entry.session ? `; session ${code(entry.session)}` : ''}; ${entry.ms ?? '?'} ms${
      entry.tokens ? `; token usage ${code(JSON.stringify(entry.tokens))}` : '; token usage unavailable'}`),
    '', '## Independent review', '',
    ...state.reviews.flatMap((entry, index) => [
      `### Round ${index + 1}`, '', plain(entry.summary), '',
      ...entry.findings.map(item => `- ${item.severity}: ${code(item.path)} — ${plain(item.detail)}`), '',
    ]),
    ...(state.audits?.length ? ['## Specialist audits', '', ...state.audits.map(audit =>
      `- ${plain(audit.id)}: ${audit.verdict}; ${plain(audit.reviewer)}; ${code(audit.model)}; ${plain(audit.context)} — ${plain(audit.summary)}`), ''] :
      ['No specialist audit was required by the approved contract.', '']),
    'The snapshot ID identifies the files tested before this report was filled in.',
    '',
  ].filter(line => line !== undefined).join('\n');
}
