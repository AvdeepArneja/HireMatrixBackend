/**
 * Generates a generic Python _runner.py that:
 * - Reads one line per argument from stdin, strips optional "label = ", parses by type.
 * - Loads solution from solution.py and calls the given method.
 * - Prints the return value.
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

export function generateGenericPythonDriver(
  methodName: string,
  argTypes: string[],
  returnType: string
): string {
  checkTypes(argTypes, returnType);
  const needLL = needsListNode(argTypes, returnType);
  const lines: string[] = [];
  lines.push('import sys');
  lines.push('');
  lines.push('def strip_optional_label(s):');
  lines.push('    if not s or not (s := s.strip()): return s');
  lines.push("    i = s.find('=')");
  lines.push('    if i > 0 and s[:i].strip().replace("_", "a").isalnum():');
  lines.push("        return s[i+1:].strip()");
  lines.push("    j = s.rfind('=')");
  lines.push("    if j >= 0: return s[j+1:].strip()");
  lines.push('    return s');
  lines.push('');
  lines.push('def parse_int_array(s):');
  lines.push('    s = strip_optional_label(s)');
  lines.push('    if not s or (s := s.strip()) == "[]": return []');
  lines.push('    if not s.startswith("["):');
  lines.push(
    '        raise ValueError("Input does not look like an integer array (e.g. [1,2,3]). For a string parameter use runner_config with parameters: [\\"String s\\"].")'
  );
  lines.push('    s = s[1:-1] if s.endswith("]") else s[1:]');
  lines.push('    try:');
  lines.push('        return [int(x.strip()) for x in s.split(",") if x.strip()] if s else []');
  lines.push('    except ValueError as e:');
  lines.push('        raise ValueError("parse_int_array: input must be comma-separated integers. " + str(e))');
  lines.push('');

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

  lines.push('def main():');
  lines.push('    lines = sys.stdin.read().split("\\n")');
  lines.push('    while len(lines) < ' + argTypes.length + ': lines.append("")');
  for (let i = 0; i < argTypes.length; i++) {
    const t = argTypes[i];
    if (t === 'int[]') lines.push(`    arg${i} = parse_int_array(lines[${i}])`);
    else if (t === 'int') lines.push(`    arg${i} = int(strip_optional_label(lines[${i}]).strip() or 0)`);
    else if (t === 'String') lines.push(`    arg${i} = strip_optional_label(lines[${i}]).strip().strip('"').strip("'")`);
    else if (t === 'ListNode') lines.push(`    arg${i} = array_to_list(parse_int_array(lines[${i}]))`);
  }
  lines.push('    exec(open("/workspace/solution.py").read(), globals())');
  const argList = argTypes.map((_, i) => `arg${i}`).join(', ');
  lines.push('    fn = None');
  lines.push('    if "Solution" in dir() and hasattr(Solution(), "' + methodName + '"):');
  lines.push('        fn = getattr(Solution(), "' + methodName + '")');
  lines.push('    elif "' + methodName + '" in globals() and callable(globals()["' + methodName + '"]):');
  lines.push('        fn = globals()["' + methodName + '"]');
  lines.push("    else:");
  lines.push("        for name in ['solution', 'isValid', 'solve']:");
  lines.push('            if name in globals() and callable(globals()[name]):');
  lines.push('                fn = globals()[name]');
  lines.push('                break');
  lines.push('    if fn is None:');
  lines.push('        raise KeyError("Define a function named ' + methodName + ' (or solution, isValid, solve).")');
  if (returnType === 'void') {
    lines.push(`    fn(${argList})`);
    lines.push('    print("ok")');
  } else {
    lines.push(`    result = fn(${argList})`);
    if (returnType === 'ListNode') lines.push('    print(list_to_json(result))');
    else if (returnType === 'boolean') lines.push('    print(str(result).lower())');
    else lines.push('    print(result)');
  }
  lines.push('');
  lines.push('if __name__ == "__main__":');
  lines.push('    try:');
  lines.push('        main()');
  lines.push('    except Exception as e:');
  lines.push('        print(e, file=sys.stderr)');
  lines.push('        raise');

  return lines.join('\n');
}

export { needsListNode as needsListNodePython };
