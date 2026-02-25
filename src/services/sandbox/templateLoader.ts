import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { generateGenericJavaDriver, needsListNode } from './generateJavaDriver.js';
import { generateGenericPythonDriver } from './generatePythonDriver.js';
import { generateGenericJavaScriptDriver } from './generateJavaScriptDriver.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATES_DIR = path.join(__dirname, 'templates');

/** Legacy: linked_list runner only. */
export type RunnerConfigLegacy = {
  type: 'linked_list';
  method: string;
};

/** Generic LeetCode-style: any method + arg types + return type. */
export type RunnerConfigGeneric = {
  method: string;
  argTypes: string[];
  returnType: string;
};

export type RunnerConfig = RunnerConfigLegacy | RunnerConfigGeneric;

export function isGenericRunnerConfig(c: RunnerConfig): c is RunnerConfigGeneric {
  return 'argTypes' in c && Array.isArray((c as RunnerConfigGeneric).argTypes);
}

/**
 * Load a template file from templates/<lang>/<name>.
 * Returns null if file does not exist.
 */
export function loadTemplate(language: string, name: string): string | null {
  const filePath = path.join(TEMPLATES_DIR, language, name);
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

/**
 * Build stitched Java files for linked-list merge driver.
 * Part A: ListNode (header), Part B: candidate Solution, Part C: Main driver.
 * Input is one JSON line per run: [[1,2,4],[1,3,4]]
 */
export function buildStitchedJavaLinkedList(
  candidateCode: string,
  driverMethod: string
): { files: Record<string, string> } {
  const listNode = loadTemplate('java', 'ListNode.java');
  const driverTemplate = loadTemplate('java', `Driver_${driverMethod}.java`);
  if (!listNode || !driverTemplate) {
    throw new Error(`Missing template: ListNode.java or Driver_${driverMethod}.java`);
  }

  // Ensure candidate code defines class Solution (driver expects Solution.mergeTwoLists)
  const solutionCode = candidateCode.includes('class Solution') ? candidateCode : wrapCodeInSolutionClass(candidateCode);

  return {
    files: {
      'ListNode.java': listNode,
      'Solution.java': solutionCode,
      'Main.java': driverTemplate,
    },
  };
}

function wrapCodeInSolutionClass(code: string): string {
  return `public class Solution {\n${code}\n}\n`;
}

/**
 * Resolve which driver template to use for a given runner config.
 */
export function getDriverTemplateName(config: RunnerConfigLegacy): string {
  return `Driver_${config.method}.java`;
}

/**
 * Build stitched Java files using the generic driver (any method + argTypes + returnType).
 * Part A: ListNode.java if any arg/return is ListNode; Part B: Solution; Part C: generated Main.
 * Input: one line per argument (same order as argTypes).
 */
export function buildStitchedJavaGeneric(
  candidateCode: string,
  method: string,
  argTypes: string[],
  returnType: string
): { files: Record<string, string> } {
  const mainSource = generateGenericJavaDriver(method, argTypes, returnType);
  const solutionCode = candidateCode.includes('class Solution') ? candidateCode : wrapCodeInSolutionClass(candidateCode);
  const files: Record<string, string> = {
    'Solution.java': solutionCode,
    'Main.java': mainSource,
  };
  if (needsListNode(argTypes, returnType)) {
    const listNode = loadTemplate('java', 'ListNode.java');
    if (!listNode) throw new Error('Missing template: ListNode.java');
    files['ListNode.java'] = listNode;
  }
  return { files };
}

/**
 * Build stitched Python files: solution.py (candidate) + _runner.py (generated driver).
 * ListNode is inlined in the runner when needed.
 */
export function buildStitchedPythonGeneric(
  candidateCode: string,
  method: string,
  argTypes: string[],
  returnType: string
): { files: Record<string, string> } {
  const runnerSource = generateGenericPythonDriver(method, argTypes, returnType);
  const files: Record<string, string> = {
    'solution.py': candidateCode,
    '_runner.py': runnerSource,
  };
  return { files };
}

/**
 * Build stitched JavaScript files: solution.js (candidate) + _runner.js (generated driver).
 * ListNode is inlined in the runner when needed.
 */
export function buildStitchedJavaScriptGeneric(
  candidateCode: string,
  method: string,
  argTypes: string[],
  returnType: string
): { files: Record<string, string> } {
  const runnerSource = generateGenericJavaScriptDriver(method, argTypes, returnType);
  const files: Record<string, string> = {
    'solution.js': candidateCode,
    '_runner.js': runnerSource,
  };
  return { files };
}
