/**
 * Sandbox runner: HackerRank-style stdin → program → stdout.
 * We write candidate code to a file and inputs to inputs.txt, then run with stdin from that file.
 * No problem-specific parsing: the candidate must read stdin and print to stdout.
 * - Java: candidate must have public static void main(String[] args); we detect the public class name and run it.
 * - Python/JS: candidate reads from stdin (sys.stdin / process.stdin) and prints the result.
 */

export function getRunCommand(
  language: string,
  options?: { javaClassName?: string; entryScript?: string }
): string[] {
  const javaClass = options?.javaClassName ?? 'Main';
  const entry = options?.entryScript;
  switch (language) {
    case 'javascript':
      return ['sh', '-c', entry ? `node /workspace/${entry} < /workspace/inputs.txt` : 'node /workspace/solution.js < /workspace/inputs.txt'];
    case 'python':
      return ['sh', '-c', entry ? `python3 /workspace/${entry} < /workspace/inputs.txt` : 'python3 /workspace/solution.py < /workspace/inputs.txt'];
    case 'java':
      return ['sh', '-c', `javac /workspace/*.java -d /tmp && java -cp /tmp ${javaClass} < /workspace/inputs.txt`];
    default:
      return ['sh', '-c', 'node /workspace/solution.js < /workspace/inputs.txt'];
  }
}

/** Detect the Java public class name (file must be named accordingly). Falls back to first "class X" then "Main". */
export function getJavaClassName(code: string): string {
  const publicMatch = code.match(/public\s+class\s+(\w+)/);
  if (publicMatch) return publicMatch[1];
  const classMatch = code.match(/\bclass\s+(\w+)/);
  if (classMatch) return classMatch[1];
  return 'Main';
}

export function getImageForLanguage(language: string): string {
  switch (language) {
    case 'python':
      return 'python:3.12-alpine';
    case 'java':
      return 'eclipse-temurin:17-jdk'; // 17-jdk-alpine has no arm64; use multi-arch tag for Apple Silicon
    default:
      return 'node:20-alpine';
  }
}

export function getSolutionFilename(language: string): string {
  switch (language) {
    case 'python':
      return 'solution.py';
    case 'java':
      return 'Main.java';
    default:
      return 'solution.js';
  }
}
