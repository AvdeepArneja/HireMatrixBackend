/**
 * Generates a generic Node.js _runner.js that:
 * - Reads stdin (one line per argument), strips optional "label = ", parses by type.
 * - Loads solution from solution.js and calls the given method.
 * - Prints the return value to stdout.
 */

function needsListNode(argTypes: string[], returnType: string): boolean {
  return [...argTypes, returnType].some((t) => t === 'ListNode');
}

const SUPPORTED_ARG_TYPES = ['int[]', 'int', 'String', 'ListNode'];
const SUPPORTED_RETURN_TYPES = ['int[]', 'int', 'String', 'boolean', 'ListNode', 'void'];

function checkTypes(argTypes: string[], returnType: string): void {
  for (const t of argTypes) {
    if (!SUPPORTED_ARG_TYPES.includes(t)) throw new Error(`Unsupported arg type: ${t}`);
  }
  if (!SUPPORTED_RETURN_TYPES.includes(returnType)) throw new Error(`Unsupported return type: ${returnType}`);
}

export function generateGenericJavaScriptDriver(
  methodName: string,
  argTypes: string[],
  returnType: string
): string {
  checkTypes(argTypes, returnType);
  const needLL = needsListNode(argTypes, returnType);
  const lines: string[] = [];
  lines.push("const fs = require('fs');");
  lines.push('const path = require("path");');
  lines.push('');
  lines.push('function stripOptionalLabel(s) {');
  lines.push('  if (!s || !(s = String(s).trim())) return s;');
  lines.push('  const i = s.indexOf("=");');
  lines.push('  if (i > 0 && /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s.slice(0, i).trim())) return s.slice(i + 1).trim();');
  lines.push('  const j = s.lastIndexOf("=");');
  lines.push('  if (j >= 0) return s.slice(j + 1).trim();');
  lines.push('  return s;');
  lines.push('}');
  lines.push('function parseIntArray(s) {');
  lines.push('  s = stripOptionalLabel(s);');
  lines.push('  if (!s || (s = s.trim()) === "[]") return [];');
  lines.push('  if (s.startsWith("[")) s = s.slice(1, s.endsWith("]") ? -1 : undefined).trim();');
  lines.push('  return s ? s.split(/[,\\s]+/).map(x => parseInt(x.trim(), 10)) : [];');
  lines.push('}');
  lines.push('');

  if (needLL) {
    lines.push('class ListNode { constructor(val = 0, next = null) { this.val = val; this.next = next; } }');
    lines.push('function arrayToList(arr) {');
    lines.push('  const dummy = new ListNode(0); let tail = dummy;');
    lines.push('  for (const v of arr) { tail.next = new ListNode(v); tail = tail.next; }');
    lines.push('  return dummy.next;');
    lines.push('}');
    lines.push('function listToJson(head) {');
    lines.push('  const out = []; while (head) { out.push(head.val); head = head.next; }');
    lines.push("  return '[' + out.join(',') + ']';");
    lines.push('}');
    lines.push('');
  }

  lines.push('async function main() {');
  lines.push('  const raw = fs.readFileSync("/workspace/inputs.txt", "utf8");');
  lines.push('  const allLines = raw.split("\\n");');
  for (let i = 0; i < argTypes.length; i++) {
    const t = argTypes[i];
    if (t === 'int[]') lines.push(`  const arg${i} = parseIntArray(allLines[${i}] || "");`);
    else if (t === 'int') lines.push(`  const arg${i} = parseInt(stripOptionalLabel(allLines[${i}] || "").trim() || "0", 10);`);
    else if (t === 'String') lines.push(`  const arg${i} = stripOptionalLabel(allLines[${i}] || "").trim().replace(/^"|"$/g, "").replace(/^'|'$/g, "");`);
    else if (t === 'ListNode') lines.push(`  const arg${i} = arrayToList(parseIntArray(allLines[${i}] || ""));`);
  }
  lines.push('  let solution = require("/workspace/solution.js");');
  lines.push('  if (typeof solution !== "object" || solution === null) solution = { solution };');
  lines.push('  let fn = solution["' + methodName + '"] || solution["default"] || (typeof solution === "function" ? solution : null);');
  lines.push("  if (!fn) { const names = ['solution', 'isValid', 'solve']; for (const n of names) { if (typeof solution[n] === 'function') { fn = solution[n]; break; } } }");
  lines.push("  if (!fn) { const code = fs.readFileSync('/workspace/solution.js', 'utf8'); const run = new Function(code + '; return { solution: typeof solution !== \"undefined\" ? solution : null, isValid: typeof isValid !== \"undefined\" ? isValid : null, solve: typeof solve !== \"undefined\" ? solve : null };'); const cap = run(); fn = cap.solution || cap.isValid || cap.solve; }");
  lines.push('  if (!fn) throw new Error("No function ' + methodName + ' (or solution, isValid, solve) in solution.js");');
  const argList = argTypes.map((_, i) => `arg${i}`).join(', ');
  if (returnType === 'void') {
    lines.push(`  fn(${argList});`);
    lines.push('  console.log("ok");');
  } else {
    lines.push(`  const result = fn(${argList});`);
    if (returnType === 'ListNode') lines.push('  console.log(listToJson(result));');
    else if (returnType === 'boolean') lines.push('  console.log(String(result));');
    else if (returnType === 'int[]') lines.push('  console.log(JSON.stringify(result));');
    else lines.push('  console.log(result);');
  }
  lines.push('}');
  lines.push('main().catch(e => { console.error(e); process.exit(1); });');

  return lines.join('\n');
}

export { needsListNode as needsListNodeJavaScript };
