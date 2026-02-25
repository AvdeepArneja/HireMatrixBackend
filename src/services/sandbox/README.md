# Code Execution Sandbox

Runs untrusted candidate code in isolated Docker containers via **dockerode**. No `eval()` — code runs as a file inside the container.

## Safety

- **Timeout**: Container is killed after 5 seconds (`StopTimeout` + client-side `setTimeout`).
- **Network**: `NetworkMode: 'none'` — no outbound traffic.
- **Filesystem**: Host directory with code is mounted **read-only** (`:ro`). Root filesystem is read-only; `/tmp` is a size-limited tmpfs (32MB).
- **Resources**: Memory 128MB, CPU 0.5 (nanoCPUs). No access to host paths like `/etc/passwd`.

## Flow (HackerRank-style)

1. Write candidate code and test input to a temp dir. Input is written to `inputs.txt` and fed as **stdin** to the process.
2. Run the candidate’s program with no problem-specific parsing: **stdin → program → stdout**. We compare stdout to the expected output.
3. **Java**: We detect the public class name from the code and run `javac *.java -d /tmp && java -cp /tmp <ClassName> < inputs.txt`. The candidate must provide `public static void main(String[] args)` and read from `System.in` / `Scanner(System.in)`.
4. **Python / JS**: We run `python3 solution.py < inputs.txt` or `node solution.js < inputs.txt`. The candidate must read from stdin (`sys.stdin` / `process.stdin`) and print the result.

No harness or format parsing: any question type (arrays, linked lists, strings, etc.) works as long as the candidate reads stdin and prints to stdout. Test case **input_text** is the exact stdin; **expected_output** is the exact stdout we compare against.

## Code injection & driver pattern (LeetCode-style)

For problems that use data structures (e.g. `ListNode`, `TreeNode`), the runner can **stitch** three parts before execution:

- **Part A (Header)**: Hidden data structure definitions from `templates/<lang>/` (e.g. `ListNode.java`).
- **Part B**: Candidate code from the editor (e.g. `class Solution { ... }`).
- **Part C (Driver)**: Hidden main/driver that reads JSON input, builds structures, calls the candidate’s solution, and prints the result as JSON.

**Workflow:** API receives `code`, `questionId`, and optional `runnerConfig`. If `runnerConfig.type === 'linked_list'`, the service loads `templates/java/ListNode.java` and `templates/java/Driver_mergeTwoLists.java`, writes `ListNode.java`, `Solution.java` (candidate), and `Main.java` (driver) into the workspace, and runs `Main` with stdin = one JSON line (e.g. `[[1,2,4],[1,3,4]]`). The driver parses that into two `ListNode` chains, calls `Solution.mergeTwoLists(l1, l2)`, and prints the result as a JSON array.

**Run-code body (optional):**  
`runnerConfig: { type: 'linked_list', method: 'mergeTwoLists' }`  
Test input for one case should be a single JSON line, e.g. `[[1,2,4],[1,3,4]]`. Expected output is the merged list as JSON, e.g. `[1,1,2,3,4,4]`.

**Templates:** `templates/java/ListNode.java`, `templates/java/Driver_mergeTwoLists.java`. Python and JavaScript use **generated** drivers (no template files); ListNode is inlined when needed.

**Topic/category presets:** `runnerPresets.ts` defines presets (array, string, linked_list) with `runnerConfig` and optional `boilerplate` per language. Use when creating questions. `GET /api/invites/runner-presets` returns the list for the question editor. The same driver pattern (strip label, parse by type, call solution, print) works for **Java, Python, and JavaScript**; each language has a generated runner when `runnerConfig` (method, argTypes, returnType) is present.

## Usage

```ts
import { execute } from './services/sandbox/CodeExecutionService.js';

const result = await execute('console.log(1+1)', 'javascript', ['']);
// { stdout: '2', stderr: '', executionTimeMs: 120, exitCode: 0, timedOut: false }
```

## API

- **POST /api/invites/run-code**  
  Body: `{ token, code, language, inputs?: string[], questionId?: string }`.  
  Requires valid invite token. Logs to `execution_logs` when `questionId` is provided.

## Images

- **JavaScript**: `node:20-alpine`
- **Python**: `python:3.12-alpine`
- **Java**: `eclipse-temurin:17-jdk` (use this tag; `17-jdk-alpine` has no ARM64/Apple Silicon image)

Optional custom images (with lodash/numpy) can be built from `Dockerfile.runner-js` and `Dockerfile.runner-py`; then point the service at those image names if desired.

## Docker socket

Defaults to `/var/run/docker.sock`. Override with `DOCKER_SOCKET`. Ensure the backend process can access the Docker socket (e.g. user in `docker` group or run backend in Docker with socket mounted).
