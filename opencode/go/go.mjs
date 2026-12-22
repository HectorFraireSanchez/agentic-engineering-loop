import { copyFile, mkdir, readFile, realpath, rmdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { checkedPath, processResult, runCheck, validatePath } from './boundary.mjs';
import { digest, maybeSecret, validateContract } from './contract.mjs';
import { atomicJSON, context, publicEvidence, readJSON, reportText, runLoop, treeDigest } from './loop.mjs';
import { connectWorker } from './worker.mjs';

async function command(program, args, cwd = process.cwd()) {
  const result = await processResult(program, args, { cwd });
  if (result.code !== 0 || result.timedOut) throw new Error(`${program} ${args[0]} failed: ${result.stderr.trim()}`);
  if (result.stdout.length >= 128_000) throw new Error(`${program} ${args[0]} exceeded its output limit`);
  return result.stdout;
}

async function clean(root, base) {
  const status = await command('git', ['status', '--porcelain=v1', '--untracked-files=all'], root);
  if (status.trim()) throw new Error('The project has local changes. Save them separately before running /go.');
  const current = (await command('git', ['rev-parse', 'HEAD'], root)).trim();
  if (base && current !== base) throw new Error('The project has moved since approval. Start a new run.');
  return current;
}

async function snapshot(root, destination) {
  const stage = await command('git', ['ls-files', '--stage', '-z'], root);
  await mkdir(destination);
  for (const line of stage.split('\0').filter(Boolean)) {
    const match = /^100(?:644|755) [a-f0-9]+ 0\t(.+)$/.exec(line);
    if (!match) throw new Error('This runner requires ordinary tracked files; linked files and submodules are unsupported');
    const relative = validatePath(match[1]);
    if (maybeSecret.test(relative)) throw new Error(`Tracked secret-like file cannot be included: ${relative}`);
    const from = await checkedPath(root, relative);
    const to = await checkedPath(destination, relative);
    await mkdir(path.dirname(to), { recursive: true });
    await copyFile(from, to);
  }
}

const print = value => console.log(JSON.stringify(value, null, 2));
const [action, argument] = process.argv.slice(2);

async function main() {
  const root = await realpath((await command('git', ['rev-parse', '--show-toplevel'])).trim());
  const temp = process.env.OPENCODE_TMPDIR ||
    (process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Temp', 'opencode') : os.tmpdir());
  const workspace = path.join(temp, 'go-runs', digest(root).slice(0, 20));
  await mkdir(workspace, { recursive: true });
  if (action === 'where') {
    print({ root, workspace, draft: path.join(workspace, 'draft.json') });
    return;
  }
  if (action === 'author') {
    const draft = await readJSON(path.join(workspace, 'draft.json'));
    const base = await clean(root);
    // Validate file ownership and commands before presenting any files to a model.
    const checked = validateContract({ ...draft, tasks: draft.tasks.map(task => ({ ...task, criteria: ['draft'] })) });
    const files = await context(root, [...new Set(checked.tasks.flatMap(task => task.context))]);
    const worker = connectWorker(path.join(workspace, 'author-sessions'));
    const response = await worker('author',
      'Turn the described work into observable acceptance criteria. Return an object keyed by task ID with arrays of plain-English criteria. Keep the requested scope. If a material choice is missing, instead return {question:"one plain-English question with a useful default"}.',
      { title: checked.title, summary: checked.summary, tasks: checked.tasks.map(({ id, description }) => ({ id, description })), files });
    if (typeof response.value?.question === 'string') {
      print({ question: response.value.question });
      return;
    }
    const imageID = (await command('docker', ['image', 'inspect', '--format', '{{.Id}}', '--', checked.image])).trim();
    if (!/^sha256:[a-f0-9]{64}$/.test(imageID)) throw new Error('Install a local verification image before approving');
    const contract = validateContract({ ...checked, provider: response.evidence.model.providerID, imageID, base,
      tasks: checked.tasks.map(task => ({ ...task, criteria: response.value?.[task.id] })) });
    const approval = digest(JSON.stringify(contract));
    const id = `${new Date().toISOString().replace(/[-:.TZ]/g, '')}-${approval.slice(0, 12)}`;
    const directory = path.join(workspace, id);
    await mkdir(directory);
    const baseline = path.join(directory, 'baseline');
    await snapshot(root, baseline);
    await clean(root, base);
    for (const file of contract.tasks.flatMap(task => task.holdout)) {
      try {
        await readFile(await checkedPath(baseline, file));
        throw new Error(`Private test path already exists in the tracked source: ${file}`);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    const probe = await runCheck(baseline, { image: imageID, argv: ['/bin/true'], timeoutMs: 15_000 });
    if (probe.code !== 0) throw new Error(`Could not start the isolated checker: ${probe.stderr.trim()}`);
    const state = { id, base, imageID, contract, status: 'awaiting-approval', createdAt: new Date().toISOString(),
      baselineDigest: await treeDigest(baseline), snapshot: 'baseline', tasks: {}, checks: [], reviews: [],
      audits: [], agents: [{ ...response.evidence, stage: 'acceptance criteria' }] };
    await atomicJSON(path.join(directory, 'state.json'), state);
    print({ id, approval, contract, imageID });
    return;
  }

  if (!argument || !/^\d{17}-[a-f0-9]{12}$/.test(argument)) throw new Error('Specify the run ID returned by author');
  const directory = path.join(workspace, argument);
  const stateFile = path.join(directory, 'state.json');
  if (action === 'status') {
    const state = await readJSON(stateFile);
    print({ status: state.status, base: state.base, tasks: state.tasks, candidate: state.candidate, problem: state.problem,
      approval: digest(JSON.stringify(state.contract)), releaseNote: state.releaseNote, directory,
      attempts: state.runs ?? [], checkCount: state.checks.length, workerCount: state.agents.length,
      pendingAudits: (state.contract.audits ?? []).filter(id => !state.audits?.some(audit => audit.id === id && audit.verdict === 'pass')),
      ...(state.candidate ? { snapshot: path.join(directory, state.snapshot) } : {}) });
    return;
  }
  const lock = path.join(directory, 'lock');
  await mkdir(lock);
  try {
    const state = await readJSON(stateFile);
    await clean(root, state.base);
    const contract = validateContract(state.contract);
    const approval = digest(JSON.stringify(contract));
    if (!contract.provider || contract.base !== state.base || contract.imageID !== state.imageID ||
      await treeDigest(path.join(directory, 'baseline')) !== state.baselineDigest) {
      throw new Error('The stored starting snapshot, image or provider has changed; start a new run');
    }
    const auditsPass = () => (contract.audits ?? []).every(id => state.audits.some(audit => audit.id === id && audit.verdict === 'pass'));
    if (action === 'approve') {
      if (process.argv[4] !== approval || state.status !== 'awaiting-approval') throw new Error('Approval does not match the pending contract');
      state.approved = approval;
      state.approvedAt = new Date().toISOString();
      state.status = 'approved';
    } else if (action === 'run') {
      if (state.approved !== approval || !['approved', 'running', 'blocked'].includes(state.status)) {
        throw new Error('Run needs matching approval and a pending implementation');
      }
      state.status = 'running';
      state.runs ??= [];
      const attempt = { startedAt: new Date().toISOString(), result: 'interrupted' };
      state.runs.push(attempt);
      delete state.problem;
      await atomicJSON(stateFile, state);
      try {
        await runLoop(directory, state, connectWorker(path.join(directory, 'workers'), process.env, contract.provider));
      } catch (error) {
        attempt.result = 'blocked';
        attempt.endedAt = new Date().toISOString();
        state.status = 'blocked';
        state.problem = error.message;
        await atomicJSON(stateFile, state);
        throw error;
      }
    } else if (action === 'audit') {
      const value = JSON.parse(process.argv[4] ?? 'null');
      if (!['verified', 'awaiting-release'].includes(state.status) ||
        !(contract.audits ?? []).includes(value?.id) ||
        !['pass', 'blocked'].includes(value.verdict) ||
        !['reviewer', 'model', 'context', 'summary'].every(field =>
          typeof value[field] === 'string' && value[field].trim() && value[field].length <= 1000)) {
        throw new Error('Record a required audit with its reviewer, actual model, context, verdict and evidence summary');
      }
      if (await treeDigest(path.join(directory, state.snapshot)) !== state.candidate) throw new Error('The reviewed candidate has changed');
      const { id, reviewer, model, context, summary, verdict } = value;
      state.audits = [...state.audits.filter(audit => audit.id !== id),
        { id, reviewer, model, context, summary, verdict, recordedAt: new Date().toISOString(), snapshot: state.candidate }];
    } else if (action === 'release') {
      const note = process.argv[4]?.trim();
      if (state.status !== 'awaiting-release' || !note || !/^(GO|NO-GO):\s+.+/s.test(note)) {
        throw new Error('Provide the release checklist verdict and rollback summary for a verified candidate');
      }
      if (note.startsWith('GO:') && !auditsPass()) throw new Error('Required audits are not passing');
      state.releaseNote = note;
      state.status = note.startsWith('GO:') ? 'verified' : 'release-blocked';
    } else if (action === 'publish') {
      if (state.status !== 'verified' || state.approved !== approval || !auditsPass()) {
        throw new Error('Only a verified run with all required audits passing can publish');
      }
      const candidate = path.join(directory, state.snapshot);
      if (await treeDigest(candidate) !== state.candidate) throw new Error('The candidate no longer matches the tested snapshot');
      const report = `docs/verification/${state.id}.md`;
      const evidence = `docs/verification/${state.id}.json`;
      const published = { ...state, status: 'published', publishedAt: new Date().toISOString() };
      const records = new Map([[report, reportText(published)], [evidence, JSON.stringify(publicEvidence(published), null, 2) + '\n']]);
      const paths = [...contract.tasks.flatMap(task => [...task.product, ...task.tests]), 'README.md', ...records.keys()];
      const publication = path.join(directory, `publication-${randomUUID()}`);
      await mkdir(path.join(publication, 'before'), { recursive: true });
      await mkdir(path.join(publication, 'after'));
      for (const file of paths) {
        const read = async location => {
          try {
            return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
              await readFile(await checkedPath(location, file)));
          } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            return null;
          }
        };
        const before = await read(path.join(directory, 'baseline'));
        if (await read(root) !== before) throw new Error(`Publication would overwrite a local file: ${file}`);
        const content = records.has(file) ? records.get(file) : await read(candidate);
        if (content === before) continue;
        for (const [side, text] of [['before', before], ['after', content]]) {
          if (text === null) continue;
          const target = path.join(publication, side, file);
          await mkdir(path.dirname(target), { recursive: true });
          await writeFile(target, text);
        }
      }
      const patch = path.join(publication, 'changes.patch');
      const diff = await processResult('git', ['diff', '--no-index', '--binary', '--no-ext-diff',
        '--no-textconv', '--no-renames', '--src-prefix=a/', '--dst-prefix=b/', `--output=${patch}`, '--', 'before', 'after'],
      { cwd: publication });
      if (diff.code !== 1 || diff.timedOut) throw new Error(`Could not prepare the verified change: ${diff.stderr.trim()}`);
      await clean(root, state.base);
      await command('git', ['apply', '--check', '--whitespace=nowarn', '-p2', patch], root);
      await command('git', ['apply', '--whitespace=nowarn', '-p2', patch], root);
      state.status = 'published';
      state.publishedAt = published.publishedAt;
      state.report = report;
      state.evidence = evidence;
    } else {
      throw new Error('Use where, author, status, approve, run, audit, release, or publish');
    }
    await atomicJSON(stateFile, state);
    print({ id: state.id, status: state.status, report: state.report, evidence: state.evidence, candidate: state.candidate, directory });
  } finally {
    await rmdir(lock);
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
