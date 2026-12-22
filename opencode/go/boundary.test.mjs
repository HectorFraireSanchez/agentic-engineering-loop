import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { applyFiles, validatePath, runCheck } from './boundary.mjs';

async function fixture(t) {
  const openCodeTemp = process.env.LOCALAPPDATA
    ? join(process.env.LOCALAPPDATA, 'Temp', 'opencode')
    : join(tmpdir(), 'opencode');
  const directory = await mkdtemp(join(openCodeTemp, 'go-boundary-')).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return mkdtemp(join(tmpdir(), 'go-boundary-'));
  });
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

describe('validatePath', () => {
  it('returns a valid POSIX relative path unchanged', () => {
    assert.equal(validatePath('src/nested/read-me.txt'), 'src/nested/read-me.txt');
  });

  for (const path of [
    '',
    '/notes.txt',
    'C:/notes.txt',
    'src/../notes.txt',
    '.git/config',
    'src/.opencode/notes.txt',
    'src\\notes.txt',
    'src/NUL.txt',
    'src/notes.txt.',
  ]) {
    it(`rejects ${JSON.stringify(path)}`, () => {
      assert.throws(() => validatePath(path));
    });
  }
});

describe('applyFiles', () => {
  it('updates owned files and creates new nested owned files', async (t) => {
    const directory = await fixture(t);
    await writeFile(join(directory, 'existing.txt'), 'before');

    await applyFiles(directory, [
      { path: 'existing.txt', content: 'after' },
      { path: 'new/nested/file.txt', content: 'created' },
    ], ['existing.txt', 'new/nested/file.txt']);

    assert.equal(await readFile(join(directory, 'existing.txt'), 'utf8'), 'after');
    assert.equal(await readFile(join(directory, 'new', 'nested', 'file.txt'), 'utf8'), 'created');
  });

  it('deletes an owned file when its proposed content is null', async (t) => {
    const directory = await fixture(t);
    await writeFile(join(directory, 'obsolete.txt'), 'before');

    await applyFiles(directory, [{ path: 'obsolete.txt', content: null }], ['obsolete.txt']);

    await assert.rejects(readFile(join(directory, 'obsolete.txt')), { code: 'ENOENT' });
  });

  it('leaves all files unchanged when one edit is not exactly owned', async (t) => {
    const directory = await fixture(t);
    await mkdir(join(directory, 'notes'));
    await writeFile(join(directory, 'notes', 'owned.txt'), 'owned before');
    await writeFile(join(directory, 'notes', 'other.txt'), 'other before');

    await assert.rejects(applyFiles(directory, [
      { path: 'notes/owned.txt', content: 'owned after' },
      { path: 'notes/other.txt', content: null },
    ], ['notes/owned.txt', 'notes']));

    assert.equal(await readFile(join(directory, 'notes', 'owned.txt'), 'utf8'), 'owned before');
    assert.equal(await readFile(join(directory, 'notes', 'other.txt'), 'utf8'), 'other before');
  });

  it('denies edits through an existing linked directory component', async (t) => {
    const directory = await fixture(t);
    const target = join(directory, 'target');
    await mkdir(target);
    await writeFile(join(target, 'notes.txt'), 'before');
    await symlink(target, join(directory, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');

    await assert.rejects(applyFiles(directory, [
      { path: 'linked/notes.txt', content: 'after' },
    ], ['linked/notes.txt']));

    assert.equal(await readFile(join(target, 'notes.txt'), 'utf8'), 'before');
  });

  it('denies a differently cased spelling of an existing path on Windows', {
    skip: process.platform !== 'win32' && 'Windows path semantics',
  }, async (t) => {
    const directory = await fixture(t);
    await writeFile(join(directory, 'Notes.txt'), 'before');

    await assert.rejects(applyFiles(directory, [
      { path: 'notes.txt', content: 'after' },
    ], ['notes.txt']));

    assert.equal(await readFile(join(directory, 'Notes.txt'), 'utf8'), 'before');
  });
});

it('runCheck reports the command exit code and captures both streams', {
  skip: !process.env.GO_TEST_IMAGE && 'set GO_TEST_IMAGE to a trusted Linux image with /bin/sh',
}, async (t) => {
  const directory = await fixture(t);
  const result = await runCheck(directory, {
    image: process.env.GO_TEST_IMAGE,
    argv: ['/bin/sh', '-c', 'printf "check output\\n"; printf "check error\\n" >&2; exit 7'],
    timeoutMs: 30_000,
  });

  assert.equal(result.code, 7);
  assert.equal(result.stdout, 'check output\n');
  assert.equal(result.stderr, 'check error\n');
});
