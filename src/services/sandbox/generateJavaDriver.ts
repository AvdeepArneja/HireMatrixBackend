/**
 * Generates a generic Java Main driver that:
 * - Reads one line per argument (stdin), parses by type (int[], int, String, ListNode).
 * - Calls new Solution().methodName(args...).
 * - Prints the return value (int[], ListNode, boolean, String).
 * No reflection; the driver source is generated from method + argTypes + returnType.
 */

const SUPPORTED_ARG_TYPES = ['int[]', 'int', 'String', 'ListNode'] as const;
const SUPPORTED_RETURN_TYPES = ['int[]', 'int', 'String', 'boolean', 'ListNode', 'void'] as const;

export type ArgType = (typeof SUPPORTED_ARG_TYPES)[number];
export type ReturnType = (typeof SUPPORTED_RETURN_TYPES)[number];

function isArgType(s: string): s is ArgType {
  return (SUPPORTED_ARG_TYPES as readonly string[]).includes(s);
}

function isReturnType(s: string): s is ReturnType {
  return (SUPPORTED_RETURN_TYPES as readonly string[]).includes(s);
}

/** Generate Main.java source for the given method and types. */
export function generateGenericJavaDriver(
  methodName: string,
  argTypes: string[],
  returnType: string
): string {
  const args = argTypes.map((t, i) => ({ name: `arg${i}`, type: t }));
  for (const a of args) {
    if (!isArgType(a.type)) throw new Error(`Unsupported arg type: ${a.type}`);
  }
  if (!isReturnType(returnType)) throw new Error(`Unsupported return type: ${returnType}`);

  const lines: string[] = [];
  lines.push('import java.util.Scanner;');
  lines.push('');
  lines.push('/** Generated driver: reads stdin (one line per arg), calls Solution.' + methodName + ", prints result. */");
  lines.push('public class Main {');
  lines.push('    public static void main(String[] args) {');
  lines.push('        try {');
  lines.push('            Scanner sc = new Scanner(System.in);');
  lines.push('            Solution s = new Solution();');

  // Read and parse each argument
  args.forEach((a, i) => {
    lines.push(`            String line${i} = sc.hasNextLine() ? sc.nextLine() : "";`);
    lines.push(parseLineToVar(a.name, a.type, i));
  });
  if (args.length > 0) lines.push('            sc.close();');
  lines.push('');

  // Build method call
  const argList = args.map((a) => a.name).join(', ');
  if (returnType === 'void') {
    lines.push(`            s.${methodName}(${argList});`);
    lines.push('            System.out.println("ok");');
  } else {
    const retVar = 'result';
    // Use Object for boolean/String/int so driver works when actual return type differs from config
    const retTypeJava =
      returnType === 'int[]' ? 'int[]' : returnType === 'ListNode' ? 'ListNode' : 'Object';
    lines.push(`            ${retTypeJava} ${retVar} = s.${methodName}(${argList});`);
    lines.push(printResult('result', returnType));
  }

  lines.push('        } catch (Exception e) {');
  lines.push('            System.err.println(e.getClass().getSimpleName() + ": " + e.getMessage());');
  lines.push('        }');
  lines.push('    }');
  lines.push('');

  // Strip optional "label = value" (e.g. "nums = [1,2,3]", "Input: s = \"()\"" -> value after last '=')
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
  lines.push('}');

  return lines.join('\n');
}

function parseLineToVar(varName: string, type: string, lineIndex: number): string {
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
      throw new Error(`Unknown arg type: ${type}`);
  }
}

function printResult(varName: string, returnType: string): string {
  switch (returnType) {
    case 'int[]':
      return `            System.out.println(java.util.Arrays.toString(${varName}));`;
    case 'int':
    case 'String':
      return `            System.out.println(${varName});`;
    case 'boolean':
      return `            System.out.println(${varName});`;
    case 'ListNode':
      return `            System.out.println(listToJson(${varName}));`;
    case 'void':
      return '';
    default:
      throw new Error(`Unknown return type: ${returnType}`);
  }
}

/** Whether this config needs ListNode.java in the stitch. */
export function needsListNode(argTypes: string[], returnType: string): boolean {
  return [...argTypes, returnType].some((t) => t === 'ListNode');
}
