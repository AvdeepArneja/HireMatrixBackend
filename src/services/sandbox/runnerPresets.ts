/**
 * Topic/category presets for runner_config and boilerplate.
 * Use these when creating questions so the right driver and (optionally) boilerplate are used per topic.
 */

export type RunnerPreset = {
  category: string;
  label: string;
  runnerConfig: { method: string; argTypes: string[]; returnType: string };
  /** Optional boilerplate keys per language (for UI to show default code). */
  boilerplate?: Partial<Record<'java' | 'python' | 'javascript', string>>;
}

export const RUNNER_PRESETS: RunnerPreset[] = [
  {
    category: 'array',
    label: 'Array (e.g. Two Sum)',
    runnerConfig: { method: 'solution', argTypes: ['int[]', 'int'], returnType: 'int[]' },
    boilerplate: {
      java: 'class Solution {\n    public int[] solution(int[] nums, int target) {\n        // your code\n        return new int[] {};\n    }\n}',
      python: 'def solution(nums: list[int], target: int) -> list[int]:\n    # your code\n    return []',
      javascript: 'function solution(nums, target) {\n    // your code\n    return [];\n}',
    },
  },
  {
    category: 'string',
    label: 'String (generic: one string in, string out)',
    runnerConfig: { method: 'solution', argTypes: ['String'], returnType: 'String' },
    boilerplate: {
      java: 'class Solution {\n    public String solution(String s) {\n        // your code\n        return "";\n    }\n}',
      python: 'def solution(s: str) -> str:\n    # your code\n    return ""',
      javascript: 'function solution(s) {\n    // your code\n    return "";\n}',
    },
  },
  {
    category: 'two_strings',
    label: 'Two strings → string (e.g. multiply, concat)',
    runnerConfig: { method: 'solution', argTypes: ['String', 'String'], returnType: 'String' },
    boilerplate: {
      java: 'class Solution {\n    public String solution(String s1, String s2) {\n        // your code\n        return "";\n    }\n}',
      python: 'def solution(s1: str, s2: str) -> str:\n    # your code\n    return ""',
      javascript: 'function solution(s1, s2) {\n    // your code\n    return "";\n}',
    },
  },
  {
    category: 'linked_list',
    label: 'Linked List (e.g. Merge Two Lists)',
    runnerConfig: { method: 'mergeTwoLists', argTypes: ['ListNode', 'ListNode'], returnType: 'ListNode' },
    boilerplate: {
      java: 'class Solution {\n    public ListNode mergeTwoLists(ListNode l1, ListNode l2) {\n        // your code\n        return null;\n    }\n}',
      python: 'def mergeTwoLists(self, l1: ListNode, l2: ListNode) -> ListNode:\n    # your code\n    return None',
      javascript: 'function mergeTwoLists(l1, l2) {\n    // your code\n    return null;\n}',
    },
  },
];

export function getPresetByCategory(category: string): RunnerPreset | undefined {
  return RUNNER_PRESETS.find((p) => p.category === category);
}

export function getPresetsForQuestionEditor(): { category: string; label: string; runnerConfig: unknown }[] {
  return RUNNER_PRESETS.map(({ category, label, runnerConfig }) => ({ category, label, runnerConfig }));
}
