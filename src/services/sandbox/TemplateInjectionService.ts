/**
 * Template-based code injection: user submits only the function body;
 * we inject it into a language-specific template and produce a full compilable program.
 */

import type { TemplateMetadata, SupportedTemplateLanguage } from './templateInjectionTypes.js';
import { needsListNode } from './generateJavaDriver.js';

const SUPPORTED_ARG_TYPES = ['int[]', 'int', 'String', 'ListNode'] as const;
const SUPPORTED_RETURN_TYPES = ['int[]', 'int', 'String', 'boolean', 'ListNode', 'void'] as const;

function isArgType(s: string): boolean {
  return (SUPPORTED_ARG_TYPES as readonly string[]).includes(s);
}
function isReturnType(s: string): boolean {
  return (SUPPORTED_RETURN_TYPES as readonly string[]).includes(s);
}

/** Extract type from a parameter declaration like "int[] arr" or "ListNode l1". */
export function paramDeclToType(param: string): string {
  const t = param.trim().split(/\s+/)[0];
  return t ?? 'int';
}

/** Extract arg name from "int[] arr" -> "arr". */
function paramDeclToName(param: string): string {
  const parts = param.trim().split(/\s+/);
  return parts.length > 1 ? parts[parts.length - 1]! : `arg${parts.length}`;
}

export type ValidationResult = { valid: true } | { valid: false; error: string };

/**
 * Validate that user code does not contain forbidden constructs (e.g. class, main, import for Java).
 */
export function validateUserCode(userCode: string, language: string): ValidationResult {
  const code = userCode.trim();
  const lang = language.toLowerCase();

  if (lang === 'java') {
    if (/\bclass\s+\w+/.test(code)) return { valid: false, error: 'Do not submit class declarations. Write only the function body.' };
    if (/\bmain\s*\(/.test(code)) return { valid: false, error: 'Do not submit main method. Write only the function body.' };
    if (new RegExp('^\\s*import\\s+', 'm').test(code)) return { valid: false, error: 'Do not submit import statements. They are injected automatically.' };
  }

  if (lang === 'python') {
    if (new RegExp('^\\s*if\\s+__name__\\s*==\\s*[\'"]__main__[\'"]\\s*:', 'm').test(code)) return { valid: false, error: 'Do not submit __main__ block. Write only the function body.' };
  }

  if (lang === 'cpp' || lang === 'c++') {
    if (/\bint\s+main\s*\(/.test(code)) return { valid: false, error: 'Do not submit main(). Write only the function body.' };
  }

  return { valid: true };
}

function getArgTypes(metadata: TemplateMetadata): string[] {
  return metadata.parameters.map(paramDeclToType);
}

function getParamList(metadata: TemplateMetadata): string {
  return metadata.parameters.map((p) => p.trim()).join(', ');
}

function getParamNames(metadata: TemplateMetadata): string[] {
  return metadata.parameters.map(paramDeclToName);
}

// ---- Java: single Solution.java with static method + main ----
function javaParseLineToVar(varName: string, type: string, lineIndex: number): string {
  const line = `line${lineIndex}`;
  switch (type) {
    case 'int[]':
      return `            int[] ${varName} = parseIntArray(${line});`;
    case 'int':
      return `            int ${varName} = Integer.parseInt(stripOptionalLabel(${line}).trim());`;
    case 'String':
      return `            String ${varName} = stripQuotes(stripOptionalLabel(${line}).trim());`;
    case 'ListNode':
      return `            ListNode ${varName} = arrayToList(parseIntArray(${line}));`;
    default:
      return `            Object ${varName} = stripOptionalLabel(${line}).trim();`;
  }
}

function javaPrintResult(varName: string, returnType: string): string {
  switch (returnType) {
    case 'int[]':
      return `            System.out.println(java.util.Arrays.toString(${varName}));`;
    case 'int':
    case 'String':
    case 'boolean':
      return `            System.out.println(${varName});`;
    case 'ListNode':
      return `            System.out.println(listToJson(${varName}));`;
    case 'void':
      return '';
    default:
      return `            System.out.println(${varName});`;
  }
}

function buildJavaMainBody(metadata: TemplateMetadata): string {
  const argTypes = getArgTypes(metadata);
  for (const t of argTypes) {
    if (!isArgType(t)) throw new Error(`Unsupported Java arg type: ${t}`);
  }
  if (!isReturnType(metadata.returnType)) throw new Error(`Unsupported Java return type: ${metadata.returnType}`);

  const lines: string[] = [];
  lines.push('        try {');
  lines.push('            Scanner sc = new Scanner(System.in);');
  metadata.parameters.forEach((_p, i) => {
    lines.push(`            String line${i} = sc.hasNextLine() ? sc.nextLine() : "";`);
    lines.push(javaParseLineToVar(getParamNames(metadata)[i]!, argTypes[i]!, i));
  });
  if (metadata.parameters.length > 0) lines.push('            sc.close();');
  lines.push('');
  const argList = getParamNames(metadata).join(', ');
  const retType = metadata.returnType === 'ListNode' ? 'ListNode' : metadata.returnType;
  if (metadata.returnType === 'void') {
    lines.push(`            ${metadata.functionName}(${argList});`);
    lines.push('            System.out.println("ok");');
  } else {
    lines.push(`            ${retType} result = ${metadata.functionName}(${argList});`);
    lines.push(javaPrintResult('result', metadata.returnType));
  }
  lines.push('        } catch (Exception e) {');
  lines.push('            System.err.println(e.getClass().getSimpleName() + ": " + e.getMessage());');
  lines.push('        }');
  return lines.join('\n');
}

function buildJavaHelperMethods(argTypes: string[], returnType: string): string {
  const lines: string[] = [];
  lines.push('    private static String stripOptionalLabel(String s) {');
  lines.push('        if (s == null || (s = s.trim()).isEmpty()) return s;');
  lines.push('        int eq = s.indexOf(\'=\');');
  lines.push('        if (eq > 0) {');
  lines.push('            String before = s.substring(0, eq).trim();');
  lines.push('            if (before.matches("[a-zA-Z_][a-zA-Z0-9_]*")) return s.substring(eq + 1).trim();');
  lines.push('            int lastEq = s.lastIndexOf(\'=\');');
  lines.push('            if (lastEq >= 0) return s.substring(lastEq + 1).trim();');
  lines.push('        }');
  lines.push('        return s;');
  lines.push('    }');
  lines.push('    private static String stripQuotes(String s) {');
  lines.push('        if (s == null || s.isEmpty()) return s;');
  lines.push('        if (s.length() >= 2 && s.startsWith("\\"") && s.endsWith("\\"")) return s.substring(1, s.length() - 1);');
  lines.push("        if (s.length() >= 2 && s.startsWith(\"'\") && s.endsWith(\"'\")) return s.substring(1, s.length() - 1);");
  lines.push('        return s;');
  lines.push('    }');
  lines.push('    private static int[] parseIntArray(String s) {');
  lines.push('        s = stripOptionalLabel(s);');
  lines.push('        if (s == null || (s = s.trim()).isEmpty() || s.equals("[]")) return new int[0];');
  lines.push('        if (s.startsWith("[")) s = s.substring(1, s.endsWith("]") ? s.length() - 1 : s.length()).trim();');
  lines.push('        String[] parts = s.split("[,\\\\s]+");');
  lines.push('        int[] arr = new int[parts.length];');
  lines.push('        for (int i = 0; i < parts.length; i++) arr[i] = Integer.parseInt(parts[i].trim());');
  lines.push('        return arr;');
  lines.push('    }');
  if (needsListNode(argTypes, returnType)) {
    lines.push('    private static ListNode arrayToList(int[] arr) {');
    lines.push('        ListNode dummy = new ListNode(0), tail = dummy;');
    lines.push('        for (int v : arr) { tail.next = new ListNode(v); tail = tail.next; }');
    lines.push('        return dummy.next;');
    lines.push('    }');
    lines.push('    private static String listToJson(ListNode head) {');
    lines.push('        StringBuilder sb = new StringBuilder("[");');
    lines.push('        while (head != null) { if (sb.length() > 1) sb.append(","); sb.append(head.val); head = head.next; }');
    lines.push('        return sb.append("]").toString();');
    lines.push('    }');
  }
  return lines.join('\n');
}

const DEFAULT_JAVA_LISTNODE = `    static class ListNode {
        int val;
        ListNode next;
        ListNode() {}
        ListNode(int val) { this.val = val; }
        ListNode(int val, ListNode next) { this.val = val; this.next = next; }
    }`;

function buildJavaSolution(metadata: TemplateMetadata, userCode: string): string {
  const argTypes = getArgTypes(metadata);
  let helperClasses = metadata.helperClasses?.java ?? '';
  if (!helperClasses && needsListNode(argTypes, metadata.returnType)) {
    helperClasses = DEFAULT_JAVA_LISTNODE;
  }
  const helperMethods = buildJavaHelperMethods(argTypes, metadata.returnType);
  const mainBody = buildJavaMainBody(metadata);
  const params = getParamList(metadata);
  const returnType = metadata.returnType === 'ListNode' ? 'ListNode' : metadata.returnType;

  return `import java.util.*;

public class Solution {

${helperClasses ? helperClasses.split('\n').map((l) => '    ' + l).join('\n') + '\n' : ''}
    public static ${returnType} ${metadata.functionName}(${params}) {
${userCode.split('\n').map((l) => '        ' + l).join('\n')}
    }

    public static void main(String[] args) {
${mainBody}
    }

${helperMethods.split('\n').map((l) => '    ' + l).join('\n')}
}
`;
}

// ---- Python: single solution.py ----
function buildPythonMainBody(metadata: TemplateMetadata): string {
  const argTypes = getArgTypes(metadata);
  const needLL = needsListNode(argTypes, metadata.returnType);
  const lines: string[] = [];
  if (needLL) {
    lines.push('class ListNode:');
    lines.push('    def __init__(self, val=0, next=None):');
    lines.push('        self.val = val');
    lines.push('        self.next = next');
    lines.push('');
    lines.push('def array_to_list(arr):');
    lines.push('    dummy = ListNode(0)');
    lines.push('    tail = dummy');
    lines.push('    for v in arr:');
    lines.push('        tail.next = ListNode(v)');
    lines.push('        tail = tail.next');
    lines.push('    return dummy.next');
    lines.push('');
    lines.push('def list_to_json(head):');
    lines.push('    out = []');
    lines.push('    while head:');
    lines.push('        out.append(head.val)');
    lines.push('        head = head.next');
    lines.push("    return '[' + ','.join(map(str, out)) + ']'");
    lines.push('');
  }
  lines.push('def strip_optional_label(s):');
  lines.push('    if not s or not (s := s.strip()): return s');
  lines.push("    i = s.find('=')");
  lines.push('    if i > 0 and s[:i].strip().replace("_", "a").isalnum():');
  lines.push("        return s[i+1:].strip()");
  lines.push('    return s');
  lines.push('');
  lines.push('def parse_int_array(s):');
  lines.push('    s = strip_optional_label(s)');
  lines.push('    if not s or s.strip() == "[]": return []');
  lines.push('    s = s.strip()');
  lines.push('    if s.startswith("["): s = s[1:-1] if s.endswith("]") else s[1:]');
  lines.push('    return [int(x.strip()) for x in s.split(",") if x.strip()] if s else []');
  lines.push('');
  lines.push('def main():');
  lines.push('    lines = sys.stdin.read().split("\\n")');
  lines.push('    while len(lines) < ' + argTypes.length + ': lines.append("")');
  for (let i = 0; i < argTypes.length; i++) {
    const t = argTypes[i];
    const name = getParamNames(metadata)[i];
    if (t === 'int[]') lines.push(`    ${name} = parse_int_array(lines[${i}])`);
    else if (t === 'int') lines.push(`    ${name} = int(strip_optional_label(lines[${i}]).strip() or 0)`);
    else if (t === 'String') lines.push(`    ${name} = strip_optional_label(lines[${i}]).strip().strip('"').strip("'")`);
    else if (t === 'ListNode') lines.push(`    ${name} = array_to_list(parse_int_array(lines[${i}]))`);
  }
  const argList = getParamNames(metadata).join(', ');
  lines.push(`    result = ${metadata.functionName}(${argList})`);
  if (metadata.returnType === 'ListNode') lines.push('    print(list_to_json(result))');
  else if (metadata.returnType === 'boolean') lines.push('    print(str(result).lower())');
  else lines.push('    print(result)');
  lines.push('');
  lines.push('if __name__ == "__main__":');
  lines.push('    try:');
  lines.push('        main()');
  lines.push('    except Exception as e:');
  lines.push('        print(e, file=sys.stderr)');
  lines.push('        raise');
  return lines.join('\n');
}

function buildPythonSolution(metadata: TemplateMetadata, userCode: string): string {
  const helper = metadata.helperClasses?.python ?? '';
  const params = getParamList(metadata);
  const mainBlock = buildPythonMainBody(metadata);

  return `import sys
import threading

${helper ? helper + '\n\n' : ''}def ${metadata.functionName}(${params}):
${userCode.split('\n').map((l) => '    ' + l).join('\n')}

${mainBlock}
`;
}

// ---- JavaScript: single solution.js ----
function buildJavaScriptMainBody(metadata: TemplateMetadata): string {
  const argTypes = getArgTypes(metadata);
  const needLL = needsListNode(argTypes, metadata.returnType);
  const lines: string[] = [];
  lines.push("const fs = require('fs');");
  lines.push('const input = fs.readFileSync(0, \'utf-8\').trim();');
  lines.push('const allLines = input.split("\\n");');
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
  lines.push('  if (!s || (s = String(s).trim()) === "[]") return [];');
  lines.push('  if (s.startsWith("[")) s = s.slice(1, s.endsWith("]") ? -1 : undefined).trim();');
  lines.push('  return s ? s.split(/[,\\s]+/).map(x => parseInt(x.trim(), 10)) : [];');
  lines.push('}');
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
  }
  lines.push('');
  for (let i = 0; i < argTypes.length; i++) {
    const t = argTypes[i];
    const name = getParamNames(metadata)[i];
    if (t === 'int[]') lines.push(`const ${name} = parseIntArray(allLines[${i}] || "");`);
    else if (t === 'int') lines.push(`const ${name} = parseInt(stripOptionalLabel(allLines[${i}] || "").trim() || "0", 10);`);
    else if (t === 'String') lines.push(`const ${name} = stripOptionalLabel(allLines[${i}] || "").trim().replace(/^"|"$/g, "").replace(/^'|'$/g, "");`);
    else if (t === 'ListNode') lines.push(`const ${name} = arrayToList(parseIntArray(allLines[${i}] || ""));`);
  }
  const argList = getParamNames(metadata).join(', ');
  lines.push(`const result = ${metadata.functionName}(${argList});`);
  if (metadata.returnType === 'ListNode') lines.push('console.log(listToJson(result));');
  else if (metadata.returnType === 'boolean') lines.push('console.log(String(result));');
  else if (metadata.returnType === 'int[]') lines.push('console.log(JSON.stringify(result));');
  else lines.push('console.log(result);');
  return lines.join('\n');
}

function buildJavaScriptSolution(metadata: TemplateMetadata, userCode: string): string {
  const helper = metadata.helperClasses?.javascript ?? '';
  const params = getParamList(metadata);
  const mainBody = buildJavaScriptMainBody(metadata);

  return `'use strict';

${helper ? helper + '\n\n' : ''}function ${metadata.functionName}(${params}) {
${userCode.split('\n').map((l) => '  ' + l).join('\n')}
}

function main() {
  ${mainBody.split('\n').join('\n  ')}
}
main();
`;
}

// ---- C++ (template only; execution may need C++ image) ----
function buildCppSolution(metadata: TemplateMetadata, userCode: string): string {
  const helper = metadata.helperClasses?.cpp ?? '';
  const params = getParamList(metadata);
  const argList = getParamNames(metadata).join(', ');
  const retType = metadata.returnType === 'ListNode' ? 'ListNode*' : metadata.returnType;

  return `#include <bits/stdc++.h>
using namespace std;

${helper ? helper + '\n\n' : ''}${retType} ${metadata.functionName}(${params}) {
${userCode.split('\n').map((l) => '    ' + l).join('\n')}
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(NULL);

    // TODO: input parsing and call ${metadata.functionName}(${argList}); then print result
    auto result = ${metadata.functionName}(${argList});
    cout << result << endl;
    return 0;
}
`;
}

/**
 * Inject user code into the language-specific template and return the full source.
 * Throws if language or metadata types are unsupported.
 */
export function inject(
  userCode: string,
  language: string,
  metadata: TemplateMetadata
): string {
  const lang = language.toLowerCase();
  const normalized: SupportedTemplateLanguage =
    lang === 'java' ? 'java' : lang === 'python' ? 'python' : lang === 'cpp' || lang === 'c++' ? 'cpp' : 'javascript';

  if (metadata.languageTemplates?.[normalized]) {
    return metadata.languageTemplates[normalized]!
      .replace('<USER_CODE_INJECTED_HERE>', userCode)
      .replace('<RETURN_TYPE>', metadata.returnType)
      .replace('<FUNCTION_NAME>', metadata.functionName)
      .replace('<PARAMETERS>', getParamList(metadata));
  }

  switch (normalized) {
    case 'java':
      return buildJavaSolution(metadata, userCode);
    case 'python':
      return buildPythonSolution(metadata, userCode);
    case 'javascript':
      return buildJavaScriptSolution(metadata, userCode);
    case 'cpp':
      return buildCppSolution(metadata, userCode);
    default:
      return buildJavaScriptSolution(metadata, userCode);
  }
}

/**
 * Filename to use when writing injected code to workspace (for execution).
 */
export function getInjectedFilename(language: string): string {
  const lang = language.toLowerCase();
  if (lang === 'java') return 'Solution.java';
  if (lang === 'python') return 'solution.py';
  if (lang === 'cpp' || lang === 'c++') return 'solution.cpp';
  return 'solution.js';
}
