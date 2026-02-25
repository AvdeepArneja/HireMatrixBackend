import { Router } from 'express';
import crypto from 'crypto';
import pool from '../db/client.js';
import { verifyOtp } from '../CsvAndMailService/services/inviteService.js';
import { execute, isDockerAvailable } from '../services/sandbox/index.js';
import { getPresetsForQuestionEditor } from '../services/sandbox/runnerPresets.js';
import { validateUserCode, inject } from '../services/sandbox/TemplateInjectionService.js';
import { isTemplateMetadata } from '../services/sandbox/templateInjectionTypes.js';
import type { TemplateMetadata } from '../services/sandbox/templateInjectionTypes.js';
import { persistDraftToPostgres } from '../services/draftSave.js';

const router = Router();

function normalizeOutput(s: string): string {
  return (s ?? '').trim().replace(/\r\n/g, '\n').toLowerCase().replace(/\s+/g, '');
}

function outputsMatch(actual: string, expected: string): boolean {
  return normalizeOutput(actual) === normalizeOutput(expected);
}

/** Apply org feature flags: candidate sees/enforces only what the org has enabled in Super Admin. */
function effectiveProctoring(row: Record<string, unknown>): { allowCopyPaste: boolean; proctoringTabSwitch: boolean; proctoringWebcam: boolean } {
  const testAllowCopyPaste = row.allow_copy_paste === true;
  const testTabSwitch = row.proctoring_tab_switch !== false;
  const testWebcam = row.proctoring_webcam === true;
  const orgDisableCopyPaste = row.feature_disable_copy_paste === true;
  const orgTabSwitch = row.feature_tab_switch === true;
  const orgFullscreen = row.feature_fullscreen === true;
  const orgWebcam = row.feature_webcam === true;
  return {
    allowCopyPaste: testAllowCopyPaste || !orgDisableCopyPaste,
    proctoringTabSwitch: testTabSwitch && orgTabSwitch && orgFullscreen,
    proctoringWebcam: testWebcam && orgWebcam,
  };
}

/** Public: list runner presets by topic (array, string, linked_list) for question editor */
router.get('/runner-presets', (_req, res) => {
  res.json(getPresetsForQuestionEditor());
});

/** Public: redeem magic link token — return invite + test (name/email read-only on test page) */
router.get('/redeem/:token', async (req, res) => {
  const { token } = req.params;
  if (!token) {
    res.status(400).json({ error: 'Token required' });
    return;
  }
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  let inviteResult: { rows: Record<string, unknown>[] };
  try {
    inviteResult = await pool.query(
      `SELECT i.id AS invite_id, i.candidate_email, i.candidate_name, i.status, i.expires_at,
              t.id AS test_id, t.name AS test_name, t.duration_minutes,
              t.allow_copy_paste, t.proctoring_tab_switch, t.proctoring_webcam,
              t.scheduled_start_at, t.scheduled_end_at,
              COALESCE(o.feature_fullscreen, true) AS feature_fullscreen,
              COALESCE(o.feature_tab_switch, true) AS feature_tab_switch,
              COALESCE(o.feature_webcam, false) AS feature_webcam,
              COALESCE(o.feature_disable_copy_paste, true) AS feature_disable_copy_paste
       FROM test_invites i
       JOIN tests t ON t.id = i.test_id
       JOIN organizations o ON o.id = t.org_id
       WHERE i.token_hash = $1`,
      [tokenHash]
    );
  } catch (colErr: unknown) {
    if ((colErr as { code?: string })?.code === '42703') {
      inviteResult = await pool.query(
        `SELECT i.id AS invite_id, i.candidate_email, i.candidate_name, i.status, i.expires_at,
                t.id AS test_id, t.name AS test_name, t.duration_minutes,
                t.allow_copy_paste, t.proctoring_tab_switch, t.proctoring_webcam
         FROM test_invites i
         JOIN tests t ON t.id = i.test_id
         WHERE i.token_hash = $1`,
        [tokenHash]
      );
      for (const r of inviteResult.rows) {
        const row = r as Record<string, unknown>;
        row.scheduled_start_at = null;
        row.scheduled_end_at = null;
      }
    } else {
      throw colErr;
    }
  }
  if (inviteResult.rows.length === 0) {
    res.status(404).json({ error: 'Invalid or expired link' });
    return;
  }
  const row = inviteResult.rows[0] as Record<string, unknown>;
  if (row.status === 'submitted') {
    res.status(410).json({ error: 'This test has already been submitted. The link can no longer be used.' });
    return;
  }
  if (new Date(row.expires_at as string) < new Date()) {
    res.status(410).json({ error: 'Link has expired' });
    return;
  }
  const now = new Date();
  const scheduledEnd = row.scheduled_end_at ? new Date(row.scheduled_end_at as string) : null;
  const scheduledStart = row.scheduled_start_at ? new Date(row.scheduled_start_at as string) : null;
  if (scheduledEnd && now > scheduledEnd) {
    res.status(410).json({ error: 'This test has ended. The link is no longer accessible.' });
    return;
  }
  const proctoring = effectiveProctoring(row);
  if (scheduledStart && now < scheduledStart) {
    return res.json({
      inviteId: row.invite_id,
      testId: row.test_id,
      testName: row.test_name,
      durationMinutes: row.duration_minutes,
      candidateEmail: row.candidate_email,
      candidateName: row.candidate_name,
      allowCopyPaste: proctoring.allowCopyPaste,
      proctoringTabSwitch: proctoring.proctoringTabSwitch,
      proctoringWebcam: proctoring.proctoringWebcam,
      access: 'scheduled',
      startsAt: row.scheduled_start_at,
    });
  }
  res.json({
    inviteId: row.invite_id,
    testId: row.test_id,
    testName: row.test_name,
    durationMinutes: row.duration_minutes,
    candidateEmail: row.candidate_email,
    candidateName: row.candidate_name,
    allowCopyPaste: proctoring.allowCopyPaste,
    proctoringTabSwitch: proctoring.proctoringTabSwitch,
    proctoringWebcam: proctoring.proctoringWebcam,
    access: 'ok',
  });
});

/** Public: verify OTP for invite token (called from test page) */
router.post('/verify-otp', async (req, res) => {
  const { token, otp } = req.body ?? {};
  if (!token || !otp) {
    res.status(400).json({ error: 'token and otp required' });
    return;
  }
  const valid = await verifyOtp(String(token), String(otp));
  res.json({ valid });
});

/** Public: run candidate code in sandbox (requires valid invite token) */
router.post('/run-code', async (req, res) => {
  const { token, code, language, inputs, questionId } = req.body ?? {};
  if (!token || typeof code !== 'string') {
    res.status(400).json({ error: 'token and code required' });
    return;
  }
  const tokenHash = crypto.createHash('sha256').update(String(token)).digest('hex');
  const inviteResult = await pool.query(
    'SELECT id, test_id, status FROM test_invites WHERE token_hash = $1 AND expires_at > now()',
    [tokenHash]
  );
  if (inviteResult.rows.length === 0) {
    res.status(404).json({ error: 'Invalid or expired link' });
    return;
  }
  if ((inviteResult.rows[0] as { status: string }).status === 'submitted') {
    res.status(410).json({ error: 'This test has already been submitted. The link can no longer be used.' });
    return;
  }
  const inviteId = inviteResult.rows[0].id as string;
  const lang = typeof language === 'string' ? language : 'javascript';
  const inputList = Array.isArray(inputs) ? inputs.map(String) : [];
  const rawRunner = req.body?.runnerConfig;
  let runnerConfig: { type: 'linked_list'; method: string } | { method: string; argTypes: string[]; returnType: string } | undefined;
  let templateMetadata: TemplateMetadata | undefined;
  if (rawRunner && typeof rawRunner === 'object') {
    const r = rawRunner as Record<string, unknown>;
    if (isTemplateMetadata(r)) {
      templateMetadata = r as TemplateMetadata;
    } else if (Array.isArray(r.argTypes) && typeof r.method === 'string' && typeof r.returnType === 'string') {
      runnerConfig = { method: r.method, argTypes: (r.argTypes as string[]).map(String), returnType: r.returnType };
    } else if (r.type === 'linked_list') {
      runnerConfig = { type: 'linked_list', method: String(r.method || 'mergeTwoLists') };
    }
  }
  if (!templateMetadata && !runnerConfig && questionId && typeof questionId === 'string') {
    try {
      const q = await pool.query('SELECT runner_config FROM questions WHERE id = $1', [questionId]);
      const rc = q.rows[0]?.runner_config;
      if (rc && typeof rc === 'object') {
        const r = rc as Record<string, unknown>;
        if (isTemplateMetadata(r)) {
          templateMetadata = r as TemplateMetadata;
        } else if (Array.isArray(r.argTypes) && typeof r.method === 'string' && typeof r.returnType === 'string') {
          runnerConfig = { method: r.method, argTypes: (r.argTypes as string[]).map(String), returnType: r.returnType };
        } else if (r.type === 'linked_list') {
          runnerConfig = { type: 'linked_list', method: String(r.method || 'mergeTwoLists') };
        }
      }
    } catch (_) {
      /* column may not exist (42703) */
    }
  }
  if (!templateMetadata && !runnerConfig && inputList.length > 0) {
    const stdinLines = inputList.join('\n').split('\n').filter((l) => l.trim() !== '');
    const firstLine = stdinLines[0]?.trim() ?? '';
    const lastEq = firstLine.lastIndexOf('=');
    const firstValue = lastEq >= 0 ? firstLine.slice(lastEq + 1).trim() : firstLine;
    const looksLikeArray = firstValue.startsWith('[');
    if (!looksLikeArray) {
      runnerConfig = { method: 'solution', argTypes: ['String'], returnType: 'String' };
    } else if (stdinLines.length >= 2) {
      runnerConfig = { method: 'solution', argTypes: ['int[]', 'int'], returnType: 'int[]' };
    } else {
      runnerConfig = { method: 'solution', argTypes: ['int[]'], returnType: 'int[]' };
    }
  }

  if (!(await isDockerAvailable())) {
    res.status(503).json({
      stdout: '',
      stderr: 'Docker is not running. Start Docker Desktop and try again.',
      executionTimeMs: 0,
      exitCode: -1,
      timedOut: false,
      error: 'Docker is not running. Start Docker Desktop and try again.',
    });
    return;
  }

  if (templateMetadata) {
    const validation = validateUserCode(code, lang);
    if (!validation.valid) {
      res.status(400).json({ error: validation.error, validationError: true });
      return;
    }
    const langNorm = lang.toLowerCase();
    if (langNorm === 'cpp' || langNorm === 'c++') {
      res.status(501).json({
        error: 'C++ execution is not yet supported. Use Java, Python, or JavaScript.',
        validationError: false,
      });
      return;
    }
    try {
      const injectedCode = inject(code, lang, templateMetadata);
      const result = await execute(injectedCode, lang, inputList, { injectedCode });
      if (questionId && typeof questionId === 'string') {
        await pool.query(
          `INSERT INTO execution_logs (invite_id, question_id, language, runtime_ms, sandbox_output, status)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            inviteId,
            questionId,
            lang,
            result.executionTimeMs,
            JSON.stringify({ stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode, timedOut: result.timedOut }),
            result.timedOut ? 'timeout' : result.exitCode === 0 ? 'success' : 'error',
          ]
        );
      }
      res.json(result);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      console.error('[run-code]', message);
      res.status(500).json({
        stdout: '',
        stderr: message,
        executionTimeMs: 0,
        exitCode: -1,
        timedOut: false,
        error: message,
      });
    }
    return;
  }

  try {
    const result = await execute(code, lang, inputList, runnerConfig ? { runnerConfig } : undefined);
    if (questionId && typeof questionId === 'string') {
      await pool.query(
        `INSERT INTO execution_logs (invite_id, question_id, language, runtime_ms, sandbox_output, status)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          inviteId,
          questionId,
          lang,
          result.executionTimeMs,
          JSON.stringify({ stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode, timedOut: result.timedOut }),
          result.timedOut ? 'timeout' : result.exitCode === 0 ? 'success' : 'error',
        ]
      );
    }
    res.json(result);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error('[run-code]', message);
    const isDocker = /docker|ECONNREFUSED|ENOENT|no such image/i.test(message);
    const friendly = isDocker
      ? 'Docker is not running or the image is missing. Start Docker Desktop and try again. If the error persists, run: docker pull node:20-alpine'
      : message;
    res.status(500).json({
      stdout: '',
      stderr: friendly,
      executionTimeMs: 0,
      exitCode: -1,
      timedOut: false,
      error: friendly,
    });
  }
});

/** Public: run code against hidden test cases for one question; returns passed/total and score. */
router.post('/run-hidden-tests', async (req, res) => {
  const { token, code, language, questionId } = req.body ?? {};
  if (!token || typeof code !== 'string' || !questionId || typeof questionId !== 'string') {
    res.status(400).json({ error: 'token, code, and questionId required' });
    return;
  }
  const tokenHash = crypto.createHash('sha256').update(String(token)).digest('hex');
  const inviteResult = await pool.query(
    'SELECT id, test_id, status FROM test_invites WHERE token_hash = $1 AND expires_at > now()',
    [tokenHash]
  );
  if (inviteResult.rows.length === 0) {
    res.status(404).json({ error: 'Invalid or expired link' });
    return;
  }
  if ((inviteResult.rows[0] as { status: string }).status === 'submitted') {
    res.status(410).json({ error: 'This test has already been submitted. The link can no longer be used.' });
    return;
  }
  const lang = (typeof language === 'string' ? language : 'javascript').toLowerCase();
  const languageNorm = lang === 'java' || lang === 'python' ? lang : 'javascript';

  const hiddenResult = await pool.query(
    `SELECT input_text, expected_output FROM test_cases WHERE question_id = $1::uuid AND is_hidden = true ORDER BY sort_order`,
    [questionId]
  );
  const hiddenCases = hiddenResult.rows as { input_text: string; expected_output: string }[];
  if (hiddenCases.length === 0) {
    return res.json({ passed: 0, total: 0, score: 0, maxScore: 0, message: 'No hidden tests for this question.' });
  }

  let questionType = 'CODING';
  let points = 10;
  let runnerConfigFromDb: unknown = null;
  try {
    const questionRow = await pool.query(
      `SELECT q.question_type, tq.points FROM questions q
       LEFT JOIN test_questions tq ON tq.question_id = q.id AND tq.test_id = $1::uuid
       WHERE q.id = $2::uuid`,
      [inviteResult.rows[0].test_id, questionId]
    );
    const row = questionRow.rows[0];
    if (row) {
      questionType = (row as { question_type?: string }).question_type ?? 'CODING';
      points = Number((row as { points?: number | null }).points) || 10;
    }
  } catch (_) {
    /* ignore */
  }
  if (questionType === 'MCQ') {
    return res.json({ passed: 0, total: 0, score: 0, maxScore: points, message: 'Hidden tests apply to coding questions only.' });
  }

  try {
    const rcRow = await pool.query('SELECT runner_config FROM questions WHERE id = $1::uuid', [questionId]);
    runnerConfigFromDb = rcRow.rows[0] ? (rcRow.rows[0] as { runner_config: unknown }).runner_config : null;
  } catch (err: unknown) {
    if ((err as { code?: string }).code !== '42703') throw err;
    /* column runner_config does not exist */
  }

  if (!(await isDockerAvailable())) {
    res.status(503).json({ error: 'Docker is not running. Cannot run hidden tests.' });
    return;
  }

  /* Same as run-code: prefer body runnerConfig, then DB, then infer from input shape */
  const rawRunner = req.body?.runnerConfig ?? runnerConfigFromDb;
  const rc = (rawRunner && typeof rawRunner === 'object' ? rawRunner : runnerConfigFromDb) as Record<string, unknown> | null | undefined;
  let templateMetadata: TemplateMetadata | undefined;
  let runnerConfig: { type: string; method?: string; argTypes?: string[]; returnType?: string } | undefined;
  if (rc && typeof rc === 'object') {
    if (isTemplateMetadata(rc)) templateMetadata = rc as TemplateMetadata;
    else if (Array.isArray(rc.argTypes) && typeof rc.method === 'string' && typeof rc.returnType === 'string') {
      runnerConfig = { method: rc.method, argTypes: rc.argTypes as string[], returnType: rc.returnType };
    } else if (rc.type === 'linked_list') {
      runnerConfig = { type: 'linked_list', method: String(rc.method || 'mergeTwoLists') };
    }
  }
  if (!templateMetadata && !runnerConfig && hiddenCases.length > 0) {
    const firstInput = hiddenCases[0].input_text;
    const stdinLines = (firstInput ?? '').trim().split('\n').filter((l) => l.trim() !== '');
    const firstLine = stdinLines[0]?.trim() ?? '';
    const lastEq = firstLine.lastIndexOf('=');
    const firstValue = lastEq >= 0 ? firstLine.slice(lastEq + 1).trim() : firstLine;
    const looksLikeArray = firstValue.startsWith('[');
    if (!looksLikeArray) {
      runnerConfig = { method: 'solution', argTypes: ['String'], returnType: 'String' };
    } else if (stdinLines.length >= 2) {
      runnerConfig = { method: 'solution', argTypes: ['int[]', 'int'], returnType: 'int[]' };
    } else {
      runnerConfig = { method: 'solution', argTypes: ['int[]'], returnType: 'int[]' };
    }
  }

  const results: Array<{
    input_text: string;
    expected_output: string;
    actual: string;
    stderr: string;
    passed: boolean;
    executionTimeMs: number;
    exitCode: number;
    timedOut: boolean;
  }> = [];
  let passed = 0;
  for (const tc of hiddenCases) {
    const inputs = [tc.input_text];
    let codeToRun = code;
    const options: { runnerConfig?: typeof runnerConfig; injectedCode?: string } = {};

    if (templateMetadata) {
      const validation = validateUserCode(code, languageNorm);
      if (!validation.valid) {
        results.push({
          input_text: tc.input_text,
          expected_output: tc.expected_output,
          actual: '',
          stderr: validation.error ?? 'Validation failed',
          passed: false,
          executionTimeMs: 0,
          exitCode: -1,
          timedOut: false,
        });
        continue;
      }
      if (languageNorm === 'cpp' || languageNorm === 'c++') {
        results.push({
          input_text: tc.input_text,
          expected_output: tc.expected_output,
          actual: '',
          stderr: 'C++ not supported',
          passed: false,
          executionTimeMs: 0,
          exitCode: -1,
          timedOut: false,
        });
        continue;
      }
      codeToRun = inject(code, languageNorm, templateMetadata);
      options.injectedCode = codeToRun;
    } else if (runnerConfig) {
      options.runnerConfig = runnerConfig;
    }

    try {
      const result = await execute(codeToRun, languageNorm, inputs, options);
      const actual = (result.stdout ?? '').trim();
      const stderr = result.stderr ?? '';
      const casePassed = !result.timedOut && result.exitCode === 0 && outputsMatch(actual, tc.expected_output);
      if (casePassed) passed += 1;
      results.push({
        input_text: tc.input_text,
        expected_output: tc.expected_output,
        actual,
        stderr,
        passed: casePassed,
        executionTimeMs: result.executionTimeMs ?? 0,
        exitCode: result.exitCode ?? -1,
        timedOut: result.timedOut ?? false,
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      results.push({
        input_text: tc.input_text,
        expected_output: tc.expected_output,
        actual: '',
        stderr: message,
        passed: false,
        executionTimeMs: 0,
        exitCode: -1,
        timedOut: false,
      });
    }
  }

  const score = hiddenCases.length > 0 ? Math.round((points * passed) / hiddenCases.length) : 0;
  res.json({ passed, total: hiddenCases.length, score, maxScore: points, results });
});

/** Public: get all questions for the test linked to this invite token (for candidate attempt page) */
router.get('/questions/:token', async (req, res) => {
  const { token } = req.params;
  if (!token) {
    res.status(400).json({ error: 'Token required' });
    return;
  }
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  let inviteResult: { rows: Record<string, unknown>[] };
  try {
    inviteResult = await pool.query(
      `SELECT i.id AS invite_id, i.test_id, i.status, i.started_at, i.expires_at,
              t.name AS test_name, t.duration_minutes,
              t.allow_copy_paste, t.proctoring_tab_switch, t.proctoring_webcam,
              t.per_question_timer_enabled, t.per_question_time_seconds,
              t.scheduled_start_at, t.scheduled_end_at,
              COALESCE(o.feature_fullscreen, true) AS feature_fullscreen,
              COALESCE(o.feature_tab_switch, true) AS feature_tab_switch,
              COALESCE(o.feature_webcam, false) AS feature_webcam,
              COALESCE(o.feature_disable_copy_paste, true) AS feature_disable_copy_paste
       FROM test_invites i
       JOIN tests t ON t.id = i.test_id
       JOIN organizations o ON o.id = t.org_id
       WHERE i.token_hash = $1`,
      [tokenHash]
    );
  } catch (invErr: unknown) {
    if ((invErr as { code?: string })?.code === '42703') {
      inviteResult = await pool.query(
        `SELECT i.id AS invite_id, i.test_id, i.status, i.started_at, i.expires_at,
                t.name AS test_name, t.duration_minutes,
                t.allow_copy_paste, t.proctoring_tab_switch, t.proctoring_webcam
         FROM test_invites i
         JOIN tests t ON t.id = i.test_id
         WHERE i.token_hash = $1`,
        [tokenHash]
      );
      for (const r of inviteResult.rows) {
        const row = r as Record<string, unknown>;
        row.per_question_timer_enabled = false;
        row.per_question_time_seconds = null;
        row.scheduled_start_at = null;
        row.scheduled_end_at = null;
      }
    } else {
      throw invErr;
    }
  }
  if (inviteResult.rows.length === 0) {
    res.status(404).json({ error: 'Invalid or expired link' });
    return;
  }
  const row = inviteResult.rows[0] as Record<string, unknown>;
  if (row.status === 'submitted') {
    res.status(410).json({ error: 'This test has already been submitted. The link can no longer be used.' });
    return;
  }
  if (new Date(row.expires_at as string) < new Date()) {
    res.status(410).json({ error: 'Link has expired' });
    return;
  }
  const now = new Date();
  const scheduledEnd = row.scheduled_end_at ? new Date(row.scheduled_end_at as string) : null;
  const scheduledStart = row.scheduled_start_at ? new Date(row.scheduled_start_at as string) : null;
  if (scheduledEnd && now > scheduledEnd) {
    res.status(410).json({ error: 'This test has ended. The link is no longer accessible.' });
    return;
  }
  if (scheduledStart && now < scheduledStart) {
    res.status(403).json({ error: 'This test has not started yet.', startsAt: row.scheduled_start_at });
    return;
  }
  const inviteId = row.invite_id as string;
  const updateStarted = await pool.query(
    `UPDATE test_invites SET started_at = COALESCE(started_at, now()), updated_at = now() WHERE id = $1::uuid RETURNING started_at`,
    [inviteId]
  );
  const startedAt = updateStarted.rows[0]?.started_at ?? row.started_at;

  const testId = row.test_id as string;
  const timerEnabled = row.per_question_timer_enabled === true;
  const defaultTimerSec = row.per_question_time_seconds != null ? Number(row.per_question_time_seconds) : null;
  let questionsResult: { rows: Record<string, unknown>[] };
  try {
    questionsResult = await pool.query(
      `SELECT tq.question_id AS id, tq.sort_order, tq.points, tq.time_limit_seconds,
              q.title, q.description, q.difficulty, q.question_type, q.boilerplate_code, q.runner_config, q.mcq_options
       FROM test_questions tq
       JOIN questions q ON q.id = tq.question_id
       WHERE tq.test_id = $1
       ORDER BY tq.sort_order ASC`,
      [testId]
    );
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code === '42703') {
      questionsResult = await pool.query(
        `SELECT tq.question_id AS id, tq.sort_order, tq.points,
                q.title, q.description, q.difficulty, q.question_type, q.boilerplate_code, q.mcq_options
         FROM test_questions tq
         JOIN questions q ON q.id = tq.question_id
         WHERE tq.test_id = $1
         ORDER BY tq.sort_order ASC`,
        [testId]
      );
      for (const r of questionsResult.rows) {
        (r as Record<string, unknown>).runner_config = null;
        (r as Record<string, unknown>).time_limit_seconds = null;
      }
    } else {
      throw err;
    }
  }
  const questionIds = questionsResult.rows.map((r: Record<string, unknown>) => r.id as string);
  const sampleCasesByQuestion: Record<string, Array<{ input_text: string; expected_output: string }>> = {};
  if (questionIds.length > 0) {
    const casesResult = await pool.query(
      `SELECT question_id, input_text, expected_output FROM test_cases
       WHERE question_id = ANY($1::uuid[]) AND is_hidden = false ORDER BY question_id, sort_order`,
      [questionIds]
    );
    for (const c of casesResult.rows) {
      const qid = c.question_id as string;
      if (!sampleCasesByQuestion[qid]) sampleCasesByQuestion[qid] = [];
      sampleCasesByQuestion[qid].push({
        input_text: c.input_text,
        expected_output: c.expected_output,
      });
    }
  }
  const questions = questionsResult.rows.map((r: Record<string, unknown>) => {
    const mcqOpts = r.mcq_options as { choices?: string[]; correct_indices?: number[] } | null;
    const qTimeSec = r.time_limit_seconds != null ? Number(r.time_limit_seconds) : null;
    const effectiveTimeSec = qTimeSec ?? (timerEnabled ? defaultTimerSec : null);
    return {
      id: r.id,
      sortOrder: r.sort_order,
      points: r.points,
      timeLimitSeconds: effectiveTimeSec != null && effectiveTimeSec > 0 ? effectiveTimeSec : null,
      title: r.title,
      description: r.description,
      difficulty: r.difficulty,
      questionType: r.question_type ?? 'CODING',
      boilerplateCode: r.boilerplate_code ?? { javascript: '// Write your code here\n' },
      sampleTestCases: sampleCasesByQuestion[(r.id as string)] ?? [],
      runnerConfig: r.runner_config ?? null,
      mcqOptions: mcqOpts && Array.isArray(mcqOpts.choices) ? { choices: mcqOpts.choices } : null,
    };
  });
  const allQuestionsTimed = timerEnabled && questions.length > 0 && questions.every((q: { timeLimitSeconds: number | null }) => q.timeLimitSeconds != null && q.timeLimitSeconds > 0);
  const proctoring = effectiveProctoring(row);
  res.json({
    testId,
    testName: row.test_name,
    durationMinutes: row.duration_minutes,
    startedAt: startedAt ? new Date(startedAt as string).toISOString() : null,
    allowCopyPaste: proctoring.allowCopyPaste,
    proctoringTabSwitch: proctoring.proctoringTabSwitch,
    proctoringWebcam: proctoring.proctoringWebcam,
    allQuestionsTimed: allQuestionsTimed === true,
    questions,
  });
});

// Candidate session: get test + questions for invite (after redeem)
router.get('/:inviteId/session', async (_req, res) => {
  res.json({ message: 'Get session (test + questions) for invite' });
});

// Candidate: submit final attempt — persist drafts, run hidden tests, store scores, set status submitted (revokes token)
router.post('/:inviteId/submit', async (req, res) => {
  const { inviteId } = req.params;
  if (!inviteId) {
    res.status(400).json({ error: 'Invite ID required' });
    return;
  }
  try {
    const inviteResult = await pool.query(
      `SELECT id, test_id, status FROM test_invites WHERE id = $1::uuid`,
      [inviteId]
    );
    if (inviteResult.rows.length === 0) {
      res.status(404).json({ error: 'Invite not found' });
      return;
    }
    const invite = inviteResult.rows[0] as { id: string; test_id: string; status: string };
    if (invite.status === 'submitted') {
      res.status(400).json({ error: 'Test already submitted' });
      return;
    }
    const testId = invite.test_id;

    try {
      await persistDraftToPostgres(inviteId);
    } catch {
      /* Redis may be unavailable; continue with draft_answers */
    }

    const tqResult = await pool.query(
      `SELECT question_id, points FROM test_questions WHERE test_id = $1::uuid ORDER BY sort_order`,
      [testId]
    );
    const testQuestions = tqResult.rows as { question_id: string; points: number }[];
    if (testQuestions.length === 0) {
      await pool.query(
        `UPDATE test_invites SET status = 'submitted', submitted_at = now(), updated_at = now() WHERE id = $1::uuid`,
        [inviteId]
      );
      return res.json({ message: 'Test submitted.', totalScore: 0, maxScore: 0 });
    }

    const questionIds = testQuestions.map((r) => r.question_id);
    const questionsResult = await pool.query(
      `SELECT id, question_type, runner_config FROM questions WHERE id = ANY($1::uuid[])`,
      [questionIds]
    );
    const questionsById = new Map(
      (questionsResult.rows as { id: string; question_type: string; runner_config: unknown }[]).map((r) => [r.id, r])
    );

    const draftResult = await pool.query(
      `SELECT question_id, code, language FROM draft_answers WHERE invite_id = $1::uuid`,
      [inviteId]
    );
    const draftByQuestion = new Map(
      (draftResult.rows as { question_id: string; code: string; language: string }[]).map((r) => [r.question_id, { code: r.code, language: r.language }])
    );

    const hiddenCasesResult = await pool.query(
      `SELECT question_id, input_text, expected_output FROM test_cases WHERE question_id = ANY($1::uuid[]) AND is_hidden = true ORDER BY question_id, sort_order`,
      [questionIds]
    );
    const hiddenByQuestion = new Map<string, Array<{ input_text: string; expected_output: string }>>();
    for (const row of hiddenCasesResult.rows as { question_id: string; input_text: string; expected_output: string }[]) {
      const list = hiddenByQuestion.get(row.question_id) ?? [];
      list.push({ input_text: row.input_text, expected_output: row.expected_output });
      hiddenByQuestion.set(row.question_id, list);
    }

    if (!(await isDockerAvailable())) {
      res.status(503).json({ error: 'Docker is not running. Cannot run hidden tests.' });
      return;
    }

    let totalScore = 0;
    let maxScore = 0;

    for (const tq of testQuestions) {
      const questionId = tq.question_id;
      const points = Number(tq.points) || 10;
      maxScore += points;
      const question = questionsById.get(questionId);
      const draft = draftByQuestion.get(questionId);
      const hiddenCases = hiddenByQuestion.get(questionId) ?? [];

      const isCoding = question?.question_type !== 'MCQ';
      const code = draft?.code ?? '';
      const lang = (draft?.language ?? 'javascript').toLowerCase();
      const languageNorm = lang === 'java' || lang === 'python' ? lang : 'javascript';

      if (!isCoding || hiddenCases.length === 0) {
        await pool.query(
          `INSERT INTO submissions (invite_id, question_id, final_code, language, total_score, max_score, updated_at)
           VALUES ($1::uuid, $2::uuid, $3, $4, 0, $5, now())
           ON CONFLICT (invite_id, question_id) DO UPDATE SET final_code = $3, language = $4, total_score = 0, max_score = $5, updated_at = now()`,
          [inviteId, questionId, isCoding ? code : null, languageNorm, points]
        );
        continue;
      }

      const rc = question?.runner_config as Record<string, unknown> | null | undefined;
      let templateMetadata: TemplateMetadata | undefined;
      let runnerConfig: { type: string; method?: string; argTypes?: string[]; returnType?: string } | undefined;
      if (rc && typeof rc === 'object') {
        if (isTemplateMetadata(rc)) templateMetadata = rc as TemplateMetadata;
        else if (Array.isArray(rc.argTypes) && typeof rc.method === 'string' && typeof rc.returnType === 'string') {
          runnerConfig = { method: rc.method, argTypes: rc.argTypes as string[], returnType: rc.returnType };
        } else if (rc.type === 'linked_list') {
          runnerConfig = { type: 'linked_list', method: String(rc.method || 'mergeTwoLists') };
        }
      }
      if (!templateMetadata && !runnerConfig && hiddenCases.length > 0) {
        const firstInput = hiddenCases[0].input_text;
        const stdinLines = (firstInput ?? '').trim().split('\n').filter((l) => l.trim() !== '');
        const firstLine = stdinLines[0]?.trim() ?? '';
        const lastEq = firstLine.lastIndexOf('=');
        const firstValue = lastEq >= 0 ? firstLine.slice(lastEq + 1).trim() : firstLine;
        const looksLikeArray = firstValue.startsWith('[');
        if (!looksLikeArray) runnerConfig = { method: 'solution', argTypes: ['String'], returnType: 'String' };
        else if (stdinLines.length >= 2) runnerConfig = { method: 'solution', argTypes: ['int[]', 'int'], returnType: 'int[]' };
        else runnerConfig = { method: 'solution', argTypes: ['int[]'], returnType: 'int[]' };
      }

      let passed = 0;
      for (const tc of hiddenCases) {
        const inputs = [tc.input_text];
        let codeToRun = code;
        const options: { runnerConfig?: typeof runnerConfig; injectedCode?: string } = {};

        if (templateMetadata) {
          const validation = validateUserCode(code, languageNorm);
          if (!validation.valid) break;
          if (languageNorm === 'cpp' || languageNorm === 'c++') break;
          codeToRun = inject(code, languageNorm, templateMetadata);
          options.injectedCode = codeToRun;
        } else if (runnerConfig) {
          options.runnerConfig = runnerConfig;
        }

        try {
          const result = await execute(codeToRun, languageNorm, inputs, options);
          const actual = (result.stdout ?? '').trim();
          if (!result.timedOut && result.exitCode === 0 && outputsMatch(actual, tc.expected_output)) passed += 1;
        } catch {
          /* count as failed */
        }
      }

      const score = hiddenCases.length > 0 ? Math.round((points * passed) / hiddenCases.length) : 0;
      totalScore += score;
      await pool.query(
        `INSERT INTO submissions (invite_id, question_id, final_code, language, total_score, max_score, updated_at)
         VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, now())
         ON CONFLICT (invite_id, question_id) DO UPDATE SET final_code = $3, language = $4, total_score = $5, max_score = $6, updated_at = now()`,
        [inviteId, questionId, code, languageNorm, score, points]
      );
    }

    await pool.query(
      `UPDATE test_invites SET status = 'submitted', submitted_at = now(), updated_at = now() WHERE id = $1::uuid`,
      [inviteId]
    );

    res.json({
      message: 'Test submitted. Your score has been saved and this link can no longer be used.',
      totalScore,
      maxScore,
    });
  } catch (e) {
    console.error('[submit]', e);
    res.status(500).json({
      error: e instanceof Error ? e.message : 'Submission failed',
    });
  }
});

export default router;
