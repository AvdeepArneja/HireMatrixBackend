/**
 * Generate starter code (boilerplate) for Python, Java, and JavaScript
 * from runner_config: method name, arg types, return type.
 * Used by the question editor when author picks "custom" signature.
 */

const SUPPORTED_ARG_TYPES = ['int[]', 'int', 'String', 'ListNode'] as const;
const SUPPORTED_RETURN_TYPES = ['int[]', 'int', 'String', 'boolean', 'ListNode', 'void'] as const;

function isArgType(s: string): s is (typeof SUPPORTED_ARG_TYPES)[number] {
  return (SUPPORTED_ARG_TYPES as readonly string[]).includes(s);
}
function isReturnType(s: string): s is (typeof SUPPORTED_RETURN_TYPES)[number] {
  return (SUPPORTED_RETURN_TYPES as readonly string[]).includes(s);
}

/** Default param name for a type; second occurrence gets suffix 2, 3, ... */
function defaultParamName(type: string, occurrenceIndex: number): string {
  const base: Record<string, string> = {
    String: 's',
    int: 'n',
    'int[]': 'nums',
    ListNode: 'l',
    boolean: 'flag',
  };
  const baseName = base[type] ?? 'p';
  return occurrenceIndex === 0 ? baseName : baseName + (occurrenceIndex + 1);
}

/** Python type hint string for type */
function pyTypeHint(t: string): string {
  if (t === 'int[]') return 'list[int]';
  if (t === 'String') return 'str';
  if (t === 'ListNode') return 'ListNode';
  if (t === 'boolean') return 'bool';
  return t;
}

/** Python return type hint */
function pyReturnHint(t: string): string {
  if (t === 'void') return 'None';
  return pyTypeHint(t);
}

/** Java default value for return statement */
function javaDefaultValue(returnType: string): string {
  switch (returnType) {
    case 'int[]':
      return 'new int[] {}';
    case 'int':
      return '0';
    case 'String':
      return '""';
    case 'boolean':
      return 'false';
    case 'ListNode':
      return 'null';
    case 'void':
      return '';
    default:
      return 'null';
  }
}

export type BoilerplateFromConfigParams = {
  method: string;
  argTypes: string[];
  returnType: string;
  /** Optional param names (same length as argTypes). If not provided, derived from types. */
  paramNames?: string[];
};

export function boilerplateFromConfig(params: BoilerplateFromConfigParams): {
  python: string;
  java: string;
  javascript: string;
} {
  const { method, argTypes, returnType, paramNames: providedNames } = params;
  for (const t of argTypes) {
    if (!isArgType(t)) throw new Error(`Unsupported arg type: ${t}`);
  }
  if (!isReturnType(returnType)) throw new Error(`Unsupported return type: ${returnType}`);

  const countByType: Record<string, number> = {};
  const paramNames = providedNames ?? argTypes.map((t) => {
    const idx = countByType[t] ?? 0;
    countByType[t] = idx + 1;
    return defaultParamName(t, idx);
  });

  // Python
  const needsListNode = [...argTypes, returnType].includes('ListNode');
  const pyListNodeStub = needsListNode
    ? 'class ListNode:\n    def __init__(self, val=0, next=None):\n        self.val = val\n        self.next = next\n\n'
    : '';
  const pyParams = argTypes.map((t, i) => `${paramNames[i]}: ${pyTypeHint(t)}`).join(', ');
  const pyRet = returnType === 'void' ? '' : ` -> ${pyReturnHint(returnType)}`;
  const pyBody = returnType === 'void' ? '    pass' : `    # Write your solution here\n    return ${returnType === 'String' ? '""' : returnType === 'int[]' ? '[]' : returnType === 'boolean' ? 'False' : returnType === 'ListNode' ? 'None' : '0'}`;
  const python = pyListNodeStub + `def ${method}(${pyParams})${pyRet}:\n${pyBody}`;

  // Java: class Solution { public ReturnType method(Type p, ...) { return ...; } }
  const javaParams = argTypes.map((t, i) => `${t} ${paramNames[i]}`).join(', ');
  const javaRet = returnType === 'void' ? 'void' : returnType;
  const javaReturn = returnType === 'void' ? '' : `return ${javaDefaultValue(returnType)};`;
  const javaMethod = returnType === 'void'
    ? `    public void ${method}(${javaParams}) {\n        // Write your solution here\n    }`
    : `    public ${javaRet} ${method}(${javaParams}) {\n        // Write your solution here\n        ${javaReturn}\n    }`;
  const java = (needsListNode
    ? 'class ListNode { int val; ListNode next; ListNode() {} ListNode(int val) { this.val = val; } ListNode(int val, ListNode next) { this.val = val; this.next = next; } }\n\n'
    : ''
  ) + `public class Solution {\n${javaMethod}\n}`;

  // JavaScript
  const jsParams = paramNames.join(', ');
  const jsReturn = returnType === 'void' ? '' : returnType === 'String' ? 'return ""' : returnType === 'int[]' ? 'return []' : returnType === 'boolean' ? 'return false' : returnType === 'ListNode' ? 'return null' : 'return 0';
  const jsListNodeStub = needsListNode
    ? 'function ListNode(val, next) { this.val = val === undefined ? 0 : val; this.next = next === undefined ? null : next; }\n\n'
    : '';
  const javascript = jsListNodeStub + `function ${method}(${jsParams}) {\n  // Write your solution here\n  ${jsReturn}\n}`;

  return { python, java, javascript };
}
