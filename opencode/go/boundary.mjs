import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

export function validatePath(value) {
  if (typeof value !== 'string' || value.length > 240 || !value.split('/').every(part =>
    /^[\w.-]+$/.test(part) && !part.endsWith('.') &&
    !/^\.(?:git|opencode)(?:$|\.)/i.test(part) &&
    !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:$|\.)/i.test(part))) {
    throw new Error(`Invalid repository path: ${JSON.stringify(value)}`);
  }
  return value;
}

async function inspect(file) {
  try {
    return await lstat(file);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

export async function checkedPath(directory, relative) {
  const segments = validatePath(relative).split('/');
  let current = directory;
  for (const [index, segment] of segments.entries()) {
    const parent = current;
    current = path.join(current, segment);
    const stat = await inspect(current);
    if (stat && process.platform === 'win32' && !(await readdir(parent)).includes(segment)) {
      throw new Error(`Path spelling does not match the existing file: ${relative}`);
    }
    if (stat && (index === segments.length - 1 ? !stat.isFile() : !stat.isDirectory())) {
      throw new Error(`Expected an ordinary ${index === segments.length - 1 ? 'file' : 'directory'}: ${relative}`);
    }
    if (stat?.isFile() && stat.nlink !== 1) throw new Error(`Linked file: ${relative}`);
  }
  return current;
}

export async function applyFiles(directory, proposed, allowedPaths) {
  if (!Array.isArray(proposed) || proposed.length > allowedPaths.length) {
    throw new Error('Invalid proposed file list');
  }
  const allowed = new Set(allowedPaths.map(validatePath));
  const seen = new Set();
  const changes = [];
  for (const change of proposed) {
    const { path: relative, content } = change ?? {};
    const key = validatePath(relative).toLowerCase();
    if (!allowed.has(relative) || seen.has(key)) throw new Error(`Path is not assigned or is duplicated: ${relative}`);
    if (typeof content !== 'string' && content !== null) throw new Error(`Invalid file content: ${relative}`);
    if (typeof content === 'string' && Buffer.byteLength(content) > 256_000) {
      throw new Error(`File exceeds the text handoff limit: ${relative}`);
    }
    seen.add(key);
    changes.push({ file: await checkedPath(directory, relative), content });
  }
  for (const { file, content } of changes) {
    if (content === null) {
      await unlink(file);
    } else {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, content);
    }
  }
}

export function processResult(command, argv, { cwd, timeoutMs = 60_000, input } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, argv, { cwd, windowsHide: true, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let stdoutOverflow = false;
    let timedOut = false;
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', data => {
      if (stdout.length + data.length > 128_000) stdoutOverflow = true;
      stdout = (stdout + data).slice(-128_000);
    });
    child.stderr.on('data', data => { stderr = (stderr + data).slice(-128_000); });
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs);
    if (child.stdin) {
      child.stdin.on('error', error => { if (error.code !== 'EPIPE') reject(error); });
      child.stdin.end(input);
    }
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', code => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut, stdoutOverflow });
    });
  });
}

export async function runCheck(directory, { image, argv, timeoutMs, input }) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._/:@-]{0,255}$/.test(image ?? '') ||
    !Array.isArray(argv) || !argv.length || !argv.every(arg => typeof arg === 'string' && !arg.includes('\0')) ||
    (timeoutMs !== undefined && (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 900_000))) {
    throw new Error('Verification needs a local Docker image, argument array, and valid timeout');
  }
  const source = path.resolve(directory);
  if (/[,"]/u.test(source)) throw new Error('Docker source path contains an unsupported character');
  const name = `opencode-go-${randomUUID()}`;
  const result = await processResult('docker', [
    'run', '--rm', ...(input === undefined ? [] : ['--interactive']), '--name', name, '--pull=never', '--network=none', '--read-only',
    '--cap-drop=ALL', '--security-opt=no-new-privileges', '--user=65534:65534',
    '--pids-limit=128', '--memory=1g', '--cpus=2', '--tmpfs=/tmp:rw,nosuid,nodev,size=256m', '--env=HOME=/tmp',
    '--mount', `type=bind,source=${source},target=/repo,readonly`,
    '--workdir=/repo', '--entrypoint', '/usr/bin/env', image, ...argv,
  ], { timeoutMs, input });
  if (result.timedOut) {
    await processResult('docker', ['rm', '-f', name], { timeoutMs: 10_000 });
    throw new Error('Verification timed out');
  }
  return result;
}
