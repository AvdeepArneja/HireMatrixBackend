import Docker from 'dockerode';
import type { Container } from 'dockerode';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { Writable } from 'stream';
import type { ExecutionResult } from './types.js';
import { SANDBOX_CONFIG } from './types.js';
import {
  getRunCommand,
  getImageForLanguage,
  getSolutionFilename,
  getJavaClassName,
} from './runnerTemplates.js';
import {
  buildStitchedJavaLinkedList,
  buildStitchedJavaGeneric,
  buildStitchedPythonGeneric,
  buildStitchedJavaScriptGeneric,
  isGenericRunnerConfig,
} from './templateLoader.js';
import type { RunnerConfig } from './templateLoader.js';
import { getInjectedFilename } from './TemplateInjectionService.js';

const dockerSocket = process.env.DOCKER_SOCKET || '/var/run/docker.sock';
const docker = new Docker({ socketPath: dockerSocket });

/** Check if Docker daemon is reachable (e.g. Docker Desktop is running). */
export async function isDockerAvailable(): Promise<boolean> {
  try {
    await docker.info();
    return true;
  } catch {
    return false;
  }
}

function collectWritable(): { stream: Writable; chunks: Buffer[] } {
  const chunks: Buffer[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _enc, cb) {
      chunks.push(chunk);
      cb();
    },
  });
  return { stream, chunks };
}

/** Normalize language to supported sandbox language */
function normalizeLanguage(lang: string): 'javascript' | 'python' | 'java' {
  const l = lang.toLowerCase();
  if (l === 'python' || l === 'java') return l;
  return 'javascript';
}

/**
 * Execute untrusted code in an isolated Docker container.
 * - Writes code to a temp dir and mounts it read-only in the container.
 * - Network disabled, memory 128MB, 0.5 CPU, 5s timeout.
 * - No eval(); code runs as a file (node solution.js / python solution.py).
 * - If runnerConfig is provided (e.g. linked_list), stitches Header + Candidate + Driver and runs with JSON input.
 */
export async function execute(
  code: string,
  language: string,
  inputs: string[] = [],
  options?: { runnerConfig?: RunnerConfig; injectedCode?: string }
): Promise<ExecutionResult> {
  const lang = normalizeLanguage(language);
  const image = getImageForLanguage(lang);
  const startTime = Date.now();
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hirematrix-sandbox-'));
  const inputsPath = path.join(workDir, 'inputs.txt');
  const runnerConfig = options?.runnerConfig;
  const injectedCode = options?.injectedCode;

  let cmd: string[] = getRunCommand(lang);
  let usedDriver = false;

  if (injectedCode != null && (lang === 'java' || lang === 'python' || lang === 'javascript')) {
    const filename = getInjectedFilename(language);
    fs.writeFileSync(path.join(workDir, filename), injectedCode, 'utf8');
    fs.writeFileSync(inputsPath, inputs.join('\n'), 'utf8');
    cmd = lang === 'java' ? getRunCommand(lang, { javaClassName: 'Solution' }) : getRunCommand(lang);
    usedDriver = true;
  } else if (runnerConfig && isGenericRunnerConfig(runnerConfig)) {
    let files: Record<string, string> = {};
    if (lang === 'java') {
      files = buildStitchedJavaGeneric(
        code,
        runnerConfig.method,
        runnerConfig.argTypes,
        runnerConfig.returnType
      ).files;
      cmd = getRunCommand(lang, { javaClassName: 'Main' });
    } else if (lang === 'python') {
      files = buildStitchedPythonGeneric(
        code,
        runnerConfig.method,
        runnerConfig.argTypes,
        runnerConfig.returnType
      ).files;
      cmd = getRunCommand(lang, { entryScript: '_runner.py' });
    } else if (lang === 'javascript') {
      files = buildStitchedJavaScriptGeneric(
        code,
        runnerConfig.method,
        runnerConfig.argTypes,
        runnerConfig.returnType
      ).files;
      cmd = getRunCommand(lang, { entryScript: '_runner.js' });
    }
    if (Object.keys(files).length > 0) {
      for (const [name, content] of Object.entries(files)) {
        fs.writeFileSync(path.join(workDir, name), content, 'utf8');
      }
      fs.writeFileSync(inputsPath, inputs.join('\n'), 'utf8');
      usedDriver = true;
    }
  } else if (runnerConfig && lang === 'java' && runnerConfig.type === 'linked_list') {
    const files = buildStitchedJavaLinkedList(code, runnerConfig.method).files;
    for (const [name, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(workDir, name), content, 'utf8');
    }
    fs.writeFileSync(inputsPath, inputs.join('\n'), 'utf8');
    cmd = getRunCommand(lang, { javaClassName: 'Main' });
    usedDriver = true;
  }

  if (!usedDriver) {
    fs.writeFileSync(inputsPath, inputs.join('\n'), 'utf8');
    if (lang === 'java') {
      const javaClassName = getJavaClassName(code);
      fs.writeFileSync(path.join(workDir, `${javaClassName}.java`), code, 'utf8');
      cmd = getRunCommand(lang, { javaClassName });
    } else {
      const solutionFilename = getSolutionFilename(lang);
      fs.writeFileSync(path.join(workDir, solutionFilename), code, 'utf8');
      cmd = getRunCommand(lang);
    }
  }

  try {
    const container = (await docker.createContainer({
      Image: image,
      Cmd: cmd,
      AttachStdout: true,
      AttachStderr: true,
      OpenStdin: false,
      Tty: false,
      HostConfig: {
        NetworkMode: 'none',
        AutoRemove: true,
        ReadonlyRootfs: true,
        Memory: SANDBOX_CONFIG.memoryBytes,
        NanoCpus: SANDBOX_CONFIG.nanoCpus,
        Binds: [`${workDir}:/workspace:ro`],
        Tmpfs: { '/tmp': `size=${SANDBOX_CONFIG.tmpfsSize}` },
        ...({ StopTimeout: SANDBOX_CONFIG.stopTimeoutSec } as Record<string, number>),
      },
    })) as Container;

    const timeoutMs = SANDBOX_CONFIG.stopTimeoutSec * 1000;
    const timeoutId = setTimeout(() => {
      container.kill().catch(() => {});
    }, timeoutMs);

    try {
      const stream = await container.attach({
        stream: true,
        stdout: true,
        stderr: true,
      });
      const out = collectWritable();
      const err = collectWritable();
      (container as unknown as { modem: { demuxStream: (s: NodeJS.ReadableStream, a: Writable, b: Writable) => void } }).modem.demuxStream(stream, out.stream, err.stream);

      await container.start();

      const exit = await new Promise<{ StatusCode: number }>((resolve, reject) => {
        container.wait((err: unknown, data: unknown) => {
          if (err) reject(err);
          else resolve((data ?? { StatusCode: 0 }) as { StatusCode: number });
        });
      });

      clearTimeout(timeoutId);
      const executionTimeMs = Date.now() - startTime;

      const stdout = Buffer.concat(out.chunks).toString('utf8');
      const stderr = Buffer.concat(err.chunks).toString('utf8');
      const timedOut = exit.StatusCode === 137 || executionTimeMs >= timeoutMs;

      return {
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        executionTimeMs,
        exitCode: exit.StatusCode,
        timedOut,
      };
    } catch (err) {
      clearTimeout(timeoutId);
      try {
        await container.kill();
      } catch (_) {}
      const executionTimeMs = Date.now() - startTime;
      const message = err instanceof Error ? err.message : String(err);
      return {
        stdout: '',
        stderr: message,
        executionTimeMs,
        exitCode: -1,
        timedOut: message.includes('kill') || executionTimeMs >= timeoutMs,
        error: message,
      };
    }
  } finally {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch (_) {}
  }
}
