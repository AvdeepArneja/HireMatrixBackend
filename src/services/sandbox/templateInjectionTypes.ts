/**
 * Metadata for template-based code injection.
 * Stored on the question (e.g. runner_config or submission_metadata).
 */

export type TemplateMetadata = {
  functionName: string;
  returnType: string;
  /** e.g. ["int[] arr", "int target"] or ["ListNode l1", "ListNode l2"] */
  parameters: string[];
  /** Optional per-language helper code (e.g. static class Node for Java) */
  helperClasses?: Partial<Record<'java' | 'python' | 'javascript' | 'cpp', string>>;
  /** Optional full template override per language (advanced) */
  languageTemplates?: Partial<Record<'java' | 'python' | 'javascript' | 'cpp', string>>;
};

export type SupportedTemplateLanguage = 'java' | 'python' | 'javascript' | 'cpp';

export function isTemplateMetadata(obj: unknown): obj is TemplateMetadata {
  return (
    typeof obj === 'object' &&
    obj !== null &&
    typeof (obj as TemplateMetadata).functionName === 'string' &&
    Array.isArray((obj as TemplateMetadata).parameters) &&
    typeof (obj as TemplateMetadata).returnType === 'string'
  );
}
