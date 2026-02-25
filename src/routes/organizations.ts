import { Router } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { requireAuth } from '../middleware/auth.js';
import { requireOrgTenant } from '../middleware/tenant.js';
import pool from '../db/client.js';
import { config } from '../config.js';
import { RUNNER_PRESETS } from '../services/sandbox/runnerPresets.js';
import { boilerplateFromConfig } from '../services/sandbox/boilerplateFromConfig.js';
import { enqueueMagicLink } from '../queues/emailQueue.js';
import { candidateImportQueue } from '../CsvAndMailService/queues/candidateImportQueue.js';

const router = Router();

router.use(requireAuth, requireOrgTenant);

/** Current organization (name, slug) for the authenticated tenant. */
router.get('/me', async (_req, res) => {
  const orgId = res.locals.orgId as string;
  try {
    const { rows } = await pool.query(
      'SELECT name, slug FROM organizations WHERE id = $1',
      [orgId]
    );
    if (rows.length === 0) {
      res.status(404).json({ error: 'Organization not found' });
      return;
    }
    const r = rows[0] as { name: string; slug: string };
    res.json({ name: r.name, slug: r.slug });
  } catch {
    res.status(500).json({ error: 'Failed to load organization' });
  }
});

// Team management
router.get('/team', (_req, res) => {
  res.json({ message: 'List org users (HR, Interviewers)' });
});
router.post('/team/invite', (_req, res) => {
  res.json({ message: 'Invite team member' });
});

/** Runner presets for question editor (signature + boilerplate per language). */
router.get('/runner-presets', (_req, res) => {
  res.json(RUNNER_PRESETS);
});

/** Generate boilerplate from custom runner config (method, argTypes, returnType). */
router.post('/boilerplate-from-config', (req, res) => {
  const { method, argTypes, returnType } = req.body ?? {};
  if (!method || typeof method !== 'string' || !Array.isArray(argTypes) || typeof returnType !== 'string') {
    res.status(400).json({ error: 'method (string), argTypes (array), returnType (string) required' });
    return;
  }
  try {
    const result = boilerplateFromConfig({ method, argTypes, returnType });
    res.json(result);
  } catch (e) {
    res.status(400).json({ error: e instanceof Error ? e.message : 'Invalid config' });
  }
});

/** Feature flags for this tenant (set by Super Admin). Test Builder shows only options that are true. */
router.get('/feature-flags', async (req, res) => {
  const orgId = res.locals.orgId as string;
  const defaults = {
    fullscreen: true,
    tabSwitch: true,
    webcam: false,
    disableCopyPaste: true,
    disableExtensions: false,
    globalQuestionBank: true,
  };
  try {
    const { rows } = await pool.query(
      `SELECT COALESCE(feature_fullscreen, true) AS feature_fullscreen,
              COALESCE(feature_tab_switch, true) AS feature_tab_switch,
              COALESCE(feature_webcam, false) AS feature_webcam,
              COALESCE(feature_disable_copy_paste, true) AS feature_disable_copy_paste,
              COALESCE(feature_disable_extensions, false) AS feature_disable_extensions,
              COALESCE(feature_global_question_bank, true) AS feature_global_question_bank
       FROM organizations WHERE id = $1`,
      [orgId]
    );
    if (rows.length === 0) {
      res.status(404).json({ error: 'Organization not found' });
      return;
    }
    const r = rows[0] as Record<string, boolean | undefined>;
    res.json({
      fullscreen: r.feature_fullscreen !== false,
      tabSwitch: r.feature_tab_switch !== false,
      webcam: r.feature_webcam === true,
      disableCopyPaste: r.feature_disable_copy_paste !== false,
      disableExtensions: r.feature_disable_extensions === true,
      globalQuestionBank: r.feature_global_question_bank !== false,
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes('feature_fullscreen') || msg.includes('column')) {
      return res.json(defaults);
    }
    res.status(500).json({ error: 'Failed to load feature flags' });
  }
});

// Test builder
router.get('/tests', async (req, res) => {
  const orgId = res.locals.orgId as string;
  try {
    let rows: Record<string, unknown>[];
    try {
      const result = await pool.query(
        `SELECT id, name, description, duration_minutes, status, allow_copy_paste,
                proctoring_tab_switch, proctoring_webcam, per_question_timer_enabled, per_question_time_seconds, created_at, updated_at,
                COALESCE(passing_percentage, 75) AS passing_percentage,
                scheduled_start_at, scheduled_end_at
         FROM tests WHERE org_id = $1 ORDER BY created_at DESC`,
        [orgId]
      );
      rows = result.rows as Record<string, unknown>[];
    } catch (colErr: unknown) {
      if ((colErr as { code?: string })?.code === '42703') {
        const result = await pool.query(
          `SELECT id, name, description, duration_minutes, status, allow_copy_paste,
                  proctoring_tab_switch, proctoring_webcam, created_at, updated_at
           FROM tests WHERE org_id = $1 ORDER BY created_at DESC`,
          [orgId]
        );
        rows = (result.rows as Record<string, unknown>[]).map((r) => ({
          ...r,
          per_question_timer_enabled: false,
          per_question_time_seconds: null,
          passing_percentage: 75,
          scheduled_start_at: null,
          scheduled_end_at: null,
        }));
      } else {
        throw colErr;
      }
    }

    // Aggregate invited/done/pass/fail counts per test
    const testIds = rows.map((r) => r.id as string);
    if (testIds.length > 0) {
      let countsResult: { rows: { test_id: string; invited_count: string; done_count: string; pass_count: string }[] };
      try {
        countsResult = await pool.query(
          `SELECT t.id AS test_id,
            (SELECT COUNT(*)::int FROM test_invites WHERE test_id = t.id) AS invited_count,
            (SELECT COUNT(*)::int FROM test_invites WHERE test_id = t.id AND status = 'submitted') AS done_count,
            (SELECT COUNT(*)::int FROM test_invites i
             INNER JOIN (SELECT invite_id, SUM(total_score)::float AS ts, SUM(max_score)::float AS ms FROM submissions GROUP BY invite_id) s ON s.invite_id = i.id
             WHERE i.test_id = t.id AND i.status = 'submitted' AND s.ms > 0 AND (s.ts * 100.0 / s.ms) >= COALESCE(t.passing_percentage, 75)) AS pass_count
           FROM tests t WHERE t.org_id = $1 AND t.id = ANY($2::uuid[])`,
          [orgId, testIds]
        );
      } catch {
        countsResult = await pool.query(
          `SELECT t.id AS test_id,
            (SELECT COUNT(*)::int FROM test_invites WHERE test_id = t.id) AS invited_count,
            (SELECT COUNT(*)::int FROM test_invites WHERE test_id = t.id AND status = 'submitted') AS done_count,
            (SELECT COUNT(*)::int FROM test_invites i
             INNER JOIN (SELECT invite_id, SUM(total_score)::float AS ts, SUM(max_score)::float AS ms FROM submissions GROUP BY invite_id) s ON s.invite_id = i.id
             WHERE i.test_id = t.id AND i.status = 'submitted' AND s.ms > 0 AND (s.ts * 100.0 / s.ms) >= 75) AS pass_count
           FROM tests t WHERE t.org_id = $1 AND t.id = ANY($2::uuid[])`,
          [orgId, testIds]
        );
      }
      const countsByTestId = new Map(
        (countsResult.rows as { test_id: string; invited_count: string; done_count: string; pass_count: string }[]).map((r) => [
          r.test_id,
          {
            invited_count: parseInt(r.invited_count, 10) || 0,
            done_count: parseInt(r.done_count, 10) || 0,
            pass_count: parseInt(r.pass_count, 10) || 0,
          },
        ])
      );
      for (const r of rows) {
        const c = countsByTestId.get(r.id as string) ?? { invited_count: 0, done_count: 0, pass_count: 0 };
        r.invited_count = c.invited_count;
        r.done_count = c.done_count;
        r.pass_count = c.pass_count;
        r.fail_count = c.done_count - c.pass_count;
      }
    } else {
      for (const r of rows) {
        r.invited_count = 0;
        r.done_count = 0;
        r.pass_count = 0;
        r.fail_count = 0;
      }
    }

    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: 'Failed to list tests' });
  }
});

router.post('/tests', async (req, res) => {
  const orgId = res.locals.orgId as string;
  const { name, description, duration_minutes, allow_copy_paste, proctoring_tab_switch, proctoring_webcam, per_question_timer_enabled, per_question_time_seconds, passing_percentage, scheduled_start_at, scheduled_end_at } = req.body ?? {};
  if (!name || typeof name !== 'string' || name.trim() === '') {
    res.status(400).json({ error: 'name is required' });
    return;
  }
  const duration = Number(duration_minutes);
  if (!Number.isInteger(duration) || duration < 1 || duration > 480) {
    res.status(400).json({ error: 'duration_minutes must be 1–480' });
    return;
  }
  const passingPct = passing_percentage != null ? Math.max(0, Math.min(100, Number(passing_percentage) || 75)) : 75;
  const timerEnabled = Boolean(per_question_timer_enabled);
  const timerSec = per_question_time_seconds != null ? Math.max(1, Math.min(86400, Number(per_question_time_seconds) || 0)) : null;
  const schedStart = scheduled_start_at != null && scheduled_start_at !== '' ? new Date(scheduled_start_at as string).toISOString() : null;
  const schedEnd = scheduled_end_at != null && scheduled_end_at !== '' ? new Date(scheduled_end_at as string).toISOString() : null;
  try {
    const { rows } = await pool.query(
      `INSERT INTO tests (org_id, name, description, duration_minutes, allow_copy_paste, proctoring_tab_switch, proctoring_webcam, per_question_timer_enabled, per_question_time_seconds, passing_percentage, scheduled_start_at, scheduled_end_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::timestamptz, $12::timestamptz)
       RETURNING id, name, description, duration_minutes, status, allow_copy_paste, proctoring_tab_switch, proctoring_webcam, per_question_timer_enabled, per_question_time_seconds, passing_percentage, scheduled_start_at, scheduled_end_at, created_at, updated_at`,
      [orgId, name.trim(), description && typeof description === 'string' ? description.trim() || null : null, duration, Boolean(allow_copy_paste), proctoring_tab_switch !== false, Boolean(proctoring_webcam), timerEnabled, timerSec, passingPct, schedStart, schedEnd]
    );
    res.status(201).json(rows[0]);
  } catch (e) {
    if ((e as { code?: string })?.code === '42703') {
      const { rows } = await pool.query(
        `INSERT INTO tests (org_id, name, description, duration_minutes, allow_copy_paste, proctoring_tab_switch, proctoring_webcam, per_question_timer_enabled, per_question_time_seconds)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id, name, description, duration_minutes, status, allow_copy_paste, proctoring_tab_switch, proctoring_webcam, per_question_timer_enabled, per_question_time_seconds, created_at, updated_at`,
        [orgId, name.trim(), description && typeof description === 'string' ? description.trim() || null : null, duration, Boolean(allow_copy_paste), proctoring_tab_switch !== false, Boolean(proctoring_webcam), timerEnabled, timerSec]
      );
      const row = rows[0] as Record<string, unknown>;
      if (!row.per_question_timer_enabled) row.per_question_timer_enabled = false;
      if (row.per_question_time_seconds === undefined) row.per_question_time_seconds = null;
      row.passing_percentage = passingPct;
      row.scheduled_start_at = schedStart;
      row.scheduled_end_at = schedEnd;
      res.status(201).json(row);
      return;
    }
    res.status(500).json({ error: 'Failed to create test' });
  }
});

router.get('/tests/:id', async (req, res) => {
  const orgId = res.locals.orgId as string;
  const { id } = req.params;
  try {
    let testResult: { rows: Record<string, unknown>[] };
    try {
      testResult = await pool.query(
        `SELECT id, name, description, duration_minutes, status, allow_copy_paste,
                proctoring_tab_switch, proctoring_webcam, per_question_timer_enabled, per_question_time_seconds, COALESCE(passing_percentage, 75) AS passing_percentage, created_at, updated_at,
                scheduled_start_at, scheduled_end_at
         FROM tests WHERE id = $1 AND org_id = $2`,
        [id, orgId]
      );
    } catch (colErr: unknown) {
      if ((colErr as { code?: string })?.code === '42703') {
        testResult = await pool.query(
          `SELECT id, name, description, duration_minutes, status, allow_copy_paste,
                  proctoring_tab_switch, proctoring_webcam, created_at, updated_at
           FROM tests WHERE id = $1 AND org_id = $2`,
          [id, orgId]
        );
        for (const r of testResult.rows) {
          const row = r as Record<string, unknown>;
          row.per_question_timer_enabled = false;
          row.per_question_time_seconds = null;
          row.passing_percentage = 75;
          row.scheduled_start_at = null;
          row.scheduled_end_at = null;
        }
      } else {
        throw colErr;
      }
    }
    if (testResult.rows.length === 0) {
      res.status(404).json({ error: 'Test not found' });
      return;
    }
    const test = testResult.rows[0] as Record<string, unknown>;
    if (test.per_question_time_seconds === undefined) (test.per_question_time_seconds = null);
    if (test.passing_percentage === undefined) (test.passing_percentage = 75);
    if (test.scheduled_start_at === undefined) (test.scheduled_start_at = null);
    if (test.scheduled_end_at === undefined) (test.scheduled_end_at = null);
    const sectionsResult = await pool.query(
      `SELECT id, test_id, name, sort_order, duration_minutes, allow_return
       FROM test_sections WHERE test_id = $1 ORDER BY sort_order ASC`,
      [id]
    );
    let qResult: { rows: Record<string, unknown>[] };
    try {
      qResult = await pool.query(
        `SELECT tq.question_id, tq.sort_order, tq.points, tq.section_id, tq.time_limit_seconds, q.title, q.difficulty, q.question_type
         FROM test_questions tq
         JOIN questions q ON q.id = tq.question_id
         WHERE tq.test_id = $1 ORDER BY tq.sort_order ASC`,
        [id]
      );
    } catch (qErr: unknown) {
      if ((qErr as { code?: string })?.code === '42703') {
        qResult = await pool.query(
          `SELECT tq.question_id, tq.sort_order, tq.points, tq.section_id, q.title, q.difficulty, q.question_type
           FROM test_questions tq
           JOIN questions q ON q.id = tq.question_id
           WHERE tq.test_id = $1 ORDER BY tq.sort_order ASC`,
          [id]
        );
        for (const r of qResult.rows) (r as Record<string, unknown>).time_limit_seconds = null;
      } else {
        throw qErr;
      }
    }
    res.json({ ...test, sections: sectionsResult.rows, questions: qResult.rows });
  } catch (e) {
    res.status(500).json({ error: 'Failed to load test' });
  }
});

router.put('/tests/:id', async (req, res) => {
  const orgId = res.locals.orgId as string;
  const { id } = req.params;
  const { name, description, duration_minutes, allow_copy_paste, proctoring_tab_switch, proctoring_webcam, per_question_timer_enabled, per_question_time_seconds, passing_percentage, scheduled_start_at, scheduled_end_at } = req.body ?? {};
  const timerEnabled = per_question_timer_enabled !== undefined ? Boolean(per_question_timer_enabled) : undefined;
  const timerSec = per_question_time_seconds !== undefined ? (per_question_time_seconds == null ? null : Math.max(1, Math.min(86400, Number(per_question_time_seconds) || 0))) : undefined;
  const passingPct = passing_percentage !== undefined ? Math.max(0, Math.min(100, Number(passing_percentage) ?? 75)) : undefined;
  const schedStart = scheduled_start_at !== undefined ? (scheduled_start_at != null && scheduled_start_at !== '' ? new Date(scheduled_start_at as string).toISOString() : null) : undefined;
  const schedEnd = scheduled_end_at !== undefined ? (scheduled_end_at != null && scheduled_end_at !== '' ? new Date(scheduled_end_at as string).toISOString() : null) : undefined;
  try {
    let result: { rows: Record<string, unknown>[] };
    try {
      result = await pool.query(
        `UPDATE tests SET name = COALESCE($2, name), description = COALESCE($3, description),
                duration_minutes = COALESCE($4, duration_minutes), allow_copy_paste = COALESCE($5, allow_copy_paste),
                proctoring_tab_switch = COALESCE($6, proctoring_tab_switch), proctoring_webcam = COALESCE($7, proctoring_webcam),
                per_question_timer_enabled = COALESCE($8, per_question_timer_enabled), per_question_time_seconds = COALESCE($9, per_question_time_seconds),
                passing_percentage = COALESCE($10, passing_percentage),
                scheduled_start_at = $11::timestamptz, scheduled_end_at = $12::timestamptz,
                updated_at = now()
         WHERE id = $1 AND org_id = $13
         RETURNING id, name, description, duration_minutes, status, allow_copy_paste, proctoring_tab_switch, proctoring_webcam, per_question_timer_enabled, per_question_time_seconds, passing_percentage, scheduled_start_at, scheduled_end_at, created_at, updated_at`,
        [
          id,
          name != null ? String(name).trim() : null,
          description != null ? (description === '' ? null : String(description)) : null,
          duration_minutes != null ? Number(duration_minutes) : null,
          allow_copy_paste != null ? Boolean(allow_copy_paste) : null,
          proctoring_tab_switch != null ? Boolean(proctoring_tab_switch) : null,
          proctoring_webcam != null ? Boolean(proctoring_webcam) : null,
          timerEnabled ?? null,
          timerSec ?? null,
          passingPct ?? null,
          schedStart !== undefined ? schedStart : null,
          schedEnd !== undefined ? schedEnd : null,
          orgId,
        ]
      );
    } catch (upErr: unknown) {
      if ((upErr as { code?: string })?.code === '42703') {
        try {
          result = await pool.query(
            `UPDATE tests SET name = COALESCE($2, name), description = COALESCE($3, description),
                    duration_minutes = COALESCE($4, duration_minutes), allow_copy_paste = COALESCE($5, allow_copy_paste),
                    proctoring_tab_switch = COALESCE($6, proctoring_tab_switch), proctoring_webcam = COALESCE($7, proctoring_webcam),
                    per_question_timer_enabled = COALESCE($8, per_question_timer_enabled), per_question_time_seconds = COALESCE($9, per_question_time_seconds), updated_at = now()
             WHERE id = $1 AND org_id = $10
             RETURNING id, name, description, duration_minutes, status, allow_copy_paste, proctoring_tab_switch, proctoring_webcam, per_question_timer_enabled, per_question_time_seconds, created_at, updated_at`,
            [id, name != null ? String(name).trim() : null, description != null ? (description === '' ? null : String(description)) : null, duration_minutes != null ? Number(duration_minutes) : null, allow_copy_paste != null ? Boolean(allow_copy_paste) : null, proctoring_tab_switch != null ? Boolean(proctoring_tab_switch) : null, proctoring_webcam != null ? Boolean(proctoring_webcam) : null, timerEnabled ?? null, timerSec ?? null, orgId]
          );
          for (const r of result.rows) {
            const row = r as Record<string, unknown>;
            row.per_question_timer_enabled = row.per_question_timer_enabled ?? false;
            row.per_question_time_seconds = row.per_question_time_seconds ?? null;
            row.passing_percentage = passingPct ?? 75;
          }
        } catch {
          result = await pool.query(
            `UPDATE tests SET name = COALESCE($2, name), description = COALESCE($3, description),
                    duration_minutes = COALESCE($4, duration_minutes), allow_copy_paste = COALESCE($5, allow_copy_paste),
                    proctoring_tab_switch = COALESCE($6, proctoring_tab_switch), proctoring_webcam = COALESCE($7, proctoring_webcam), updated_at = now()
             WHERE id = $1 AND org_id = $8
             RETURNING id, name, description, duration_minutes, status, allow_copy_paste, proctoring_tab_switch, proctoring_webcam, created_at, updated_at`,
            [id, name != null ? String(name).trim() : null, description != null ? (description === '' ? null : String(description)) : null, duration_minutes != null ? Number(duration_minutes) : null, allow_copy_paste != null ? Boolean(allow_copy_paste) : null, proctoring_tab_switch != null ? Boolean(proctoring_tab_switch) : null, proctoring_webcam != null ? Boolean(proctoring_webcam) : null, orgId]
          );
          for (const r of result.rows) {
            const row = r as Record<string, unknown>;
            row.per_question_timer_enabled = false;
            row.per_question_time_seconds = null;
            row.passing_percentage = 75;
          }
        }
      } else {
        throw upErr;
      }
    }
    if (result.rows.length === 0) {
      res.status(404).json({ error: 'Test not found' });
      return;
    }
    res.json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: 'Failed to update test' });
  }
});

router.put('/tests/:id/questions', async (req, res) => {
  const orgId = res.locals.orgId as string;
  const { id } = req.params;
  const items = req.body;
  if (!Array.isArray(items)) {
    res.status(400).json({ error: 'Body must be an array of { question_id, points, sort_order, section_id, time_limit_seconds }' });
    return;
  }
  try {
    const testCheck = await pool.query('SELECT id FROM tests WHERE id = $1 AND org_id = $2', [id, orgId]);
    if (testCheck.rows.length === 0) {
      res.status(404).json({ error: 'Test not found' });
      return;
    }
    await pool.query('DELETE FROM test_questions WHERE test_id = $1', [id]);
    for (let i = 0; i < items.length; i++) {
      const row = items[i];
      const qid = row?.question_id;
      const points = Math.max(0, Number(row?.points) || 10);
      const sectionId = row?.section_id || null;
      const timeLimitSec = row?.time_limit_seconds != null ? Math.max(1, Math.min(86400, Number(row.time_limit_seconds) || 0)) : null;
      if (qid) {
        try {
          await pool.query(
            `INSERT INTO test_questions (test_id, question_id, sort_order, points, section_id, time_limit_seconds) VALUES ($1, $2, $3, $4, $5, $6)`,
            [id, qid, i, points, sectionId, timeLimitSec]
          );
        } catch (insErr: unknown) {
          if ((insErr as { code?: string })?.code === '42703') {
            await pool.query(
              `INSERT INTO test_questions (test_id, question_id, sort_order, points, section_id) VALUES ($1, $2, $3, $4, $5)`,
              [id, qid, i, points, sectionId]
            );
          } else {
            throw insErr;
          }
        }
      }
    }
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: 'Failed to save questions' });
  }
});

/** List sections for a test */
router.get('/tests/:id/sections', async (req, res) => {
  const orgId = res.locals.orgId as string;
  const { id } = req.params;
  try {
    const testCheck = await pool.query('SELECT id FROM tests WHERE id = $1 AND org_id = $2', [id, orgId]);
    if (testCheck.rows.length === 0) {
      res.status(404).json({ error: 'Test not found' });
      return;
    }
    const { rows } = await pool.query(
      `SELECT id, test_id, name, sort_order, duration_minutes, allow_return
       FROM test_sections WHERE test_id = $1 ORDER BY sort_order ASC`,
      [id]
    );
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: 'Failed to list sections' });
  }
});

/** Create a section */
router.post('/tests/:id/sections', async (req, res) => {
  const orgId = res.locals.orgId as string;
  const { id } = req.params;
  const { name, duration_minutes, allow_return } = req.body ?? {};
  try {
    const testCheck = await pool.query('SELECT id FROM tests WHERE id = $1 AND org_id = $2', [id, orgId]);
    if (testCheck.rows.length === 0) {
      res.status(404).json({ error: 'Test not found' });
      return;
    }
    const countResult = await pool.query('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM test_sections WHERE test_id = $1', [id]);
    const sortOrder = countResult.rows[0]?.next_order ?? 0;
    const { rows } = await pool.query(
      `INSERT INTO test_sections (test_id, name, sort_order, duration_minutes, allow_return)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, test_id, name, sort_order, duration_minutes, allow_return, created_at, updated_at`,
      [
        id,
        name && typeof name === 'string' ? name.trim() || 'Section' : 'Section',
        sortOrder,
        duration_minutes != null ? Math.max(1, Math.min(480, Number(duration_minutes))) : null,
        allow_return !== false,
      ]
    );
    res.status(201).json(rows[0]);
  } catch (e) {
    res.status(500).json({ error: 'Failed to create section' });
  }
});

/** Update a section */
router.put('/tests/:id/sections/:sectionId', async (req, res) => {
  const orgId = res.locals.orgId as string;
  const { id, sectionId } = req.params;
  const { name, sort_order, duration_minutes, allow_return } = req.body ?? {};
  try {
    const testCheck = await pool.query('SELECT id FROM tests WHERE id = $1 AND org_id = $2', [id, orgId]);
    if (testCheck.rows.length === 0) {
      res.status(404).json({ error: 'Test not found' });
      return;
    }
    const updates: string[] = [];
    const values: unknown[] = [];
    let pos = 1;
    if (name !== undefined) {
      updates.push(`name = $${pos++}`);
      values.push(typeof name === 'string' ? name.trim() || 'Section' : 'Section');
    }
    if (sort_order !== undefined) {
      updates.push(`sort_order = $${pos++}`);
      values.push(Number(sort_order));
    }
    if (duration_minutes !== undefined) {
      updates.push(`duration_minutes = $${pos++}`);
      values.push(duration_minutes == null ? null : Math.max(1, Math.min(480, Number(duration_minutes))));
    }
    if (allow_return !== undefined) {
      updates.push(`allow_return = $${pos++}`);
      values.push(Boolean(allow_return));
    }
    if (updates.length === 0) {
      const { rows } = await pool.query(
        'SELECT id, test_id, name, sort_order, duration_minutes, allow_return FROM test_sections WHERE id = $1 AND test_id = $2',
        [sectionId, id]
      );
      if (rows.length === 0) {
        res.status(404).json({ error: 'Section not found' });
        return;
      }
      return res.json(rows[0]);
    }
    values.push(sectionId, id);
    const { rows } = await pool.query(
      `UPDATE test_sections SET ${updates.join(', ')}, updated_at = now()
       WHERE id = $${pos} AND test_id = $${pos + 1}
       RETURNING id, test_id, name, sort_order, duration_minutes, allow_return, created_at, updated_at`,
      values
    );
    if (rows.length === 0) {
      res.status(404).json({ error: 'Section not found' });
      return;
    }
    res.json(rows[0]);
  } catch (e) {
    res.status(500).json({ error: 'Failed to update section' });
  }
});

/** Delete a section */
router.delete('/tests/:id/sections/:sectionId', async (req, res) => {
  const orgId = res.locals.orgId as string;
  const { id, sectionId } = req.params;
  try {
    const testCheck = await pool.query('SELECT id FROM tests WHERE id = $1 AND org_id = $2', [id, orgId]);
    if (testCheck.rows.length === 0) {
      res.status(404).json({ error: 'Test not found' });
      return;
    }
    await pool.query('UPDATE test_questions SET section_id = NULL WHERE section_id = $1', [sectionId]);
    const result = await pool.query('DELETE FROM test_sections WHERE id = $1 AND test_id = $2 RETURNING id', [sectionId, id]);
    if (result.rowCount === 0) {
      res.status(404).json({ error: 'Section not found' });
      return;
    }
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: 'Failed to delete section' });
  }
});

/** Publish test (set status to active) */
router.patch('/tests/:id/publish', async (req, res) => {
  const orgId = res.locals.orgId as string;
  const { id } = req.params;
  try {
    const testCheck = await pool.query(
      'SELECT id, name, status FROM tests WHERE id = $1 AND org_id = $2',
      [id, orgId]
    );
    if (testCheck.rows.length === 0) {
      res.status(404).json({ error: 'Test not found' });
      return;
    }
    const countResult = await pool.query(
      'SELECT COUNT(*)::int AS c FROM test_questions WHERE test_id = $1',
      [id]
    );
    if ((countResult.rows[0]?.c ?? 0) < 1) {
      res.status(400).json({ error: 'Add at least one question before publishing' });
      return;
    }
    const { rows } = await pool.query(
      `UPDATE tests SET status = 'active', updated_at = now()
       WHERE id = $1 AND org_id = $2
       RETURNING id, name, description, duration_minutes, status, allow_copy_paste, proctoring_tab_switch, proctoring_webcam, created_at, updated_at`,
      [id, orgId]
    );
    res.json(rows[0]);
  } catch (e) {
    res.status(500).json({ error: 'Failed to publish test' });
  }
});

/** List invited candidates for a test */
router.get('/tests/:id/invites', async (req, res) => {
  const orgId = res.locals.orgId as string;
  const { id: testId } = req.params;
  try {
    const testCheck = await pool.query('SELECT id FROM tests WHERE id = $1 AND org_id = $2', [testId, orgId]);
    if (testCheck.rows.length === 0) {
      res.status(404).json({ error: 'Test not found' });
      return;
    }
    const { rows } = await pool.query(
      `SELECT id, candidate_email, candidate_name, status, created_at, submitted_at, expires_at
       FROM test_invites WHERE test_id = $1 AND org_id = $2 ORDER BY created_at DESC`,
      [testId, orgId]
    );
    res.json(rows.map((r: { id: string; candidate_email: string; candidate_name: string | null; status: string; created_at: string; submitted_at: string | null; expires_at: string }) => ({
      id: r.id,
      candidateEmail: r.candidate_email,
      candidateName: r.candidate_name,
      status: r.status,
      createdAt: r.created_at,
      submittedAt: r.submitted_at,
      expiresAt: r.expires_at,
    })));
  } catch (e) {
    res.status(500).json({ error: 'Failed to list invites' });
  }
});

/** Create invites and send magic link emails */
router.post('/tests/:id/invites', async (req, res) => {
  const orgId = res.locals.orgId as string;
  const { id } = req.params;
  const { candidates, expires_in_days } = req.body ?? {};
  if (!Array.isArray(candidates) || candidates.length === 0) {
    res.status(400).json({ error: 'candidates array (email required) is required' });
    return;
  }
  const expiresDays = Math.min(90, Math.max(1, Number(expires_in_days) || 7));
  try {
    const testCheck = await pool.query(
      'SELECT id, name FROM tests WHERE id = $1 AND org_id = $2',
      [id, orgId]
    );
    if (testCheck.rows.length === 0) {
      res.status(404).json({ error: 'Test not found' });
      return;
    }
    const test = testCheck.rows[0];
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + expiresDays);

    let created = 0;
    for (const c of candidates) {
      const email = typeof c === 'string' ? c.trim() : (c?.email && String(c.email).trim());
      if (!email) continue;
      const name = typeof c === 'object' && c?.name != null ? String(c.name).trim() : null;
      const token = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

      try {
        await pool.query(
          `INSERT INTO test_invites (org_id, test_id, candidate_email, candidate_name, token_hash, status, expires_at)
           VALUES ($1, $2, $3, $4, $5, 'pending', $6)`,
          [orgId, id, email.toLowerCase(), name, tokenHash, expiresAt]
        );
        created += 1;
        await enqueueMagicLink(email, token, test.name);
      } catch (err: unknown) {
        if (err && typeof err === 'object' && 'code' in err && (err as { code: string }).code === '23505') {
          continue;
        }
        throw err;
      }
    }
    res.status(201).json({ created, message: `Created ${created} invite(s). Emails queued.` });
  } catch (e) {
    res.status(500).json({ error: 'Failed to create invites' });
  }
});

/** Upload CSV and enqueue candidate import job */
router.post('/tests/:id/import-csv', async (req, res) => {
  const orgId = res.locals.orgId as string;
  const { id: testId } = req.params;
  const { csv: csvContent, expires_in_days } = req.body ?? {};
  if (!csvContent || typeof csvContent !== 'string') {
    res.status(400).json({ error: 'Body must include csv (string content of the CSV file)' });
    return;
  }
  const expiresInDays = Math.min(90, Math.max(1, Number(expires_in_days) || 7));
  try {
    const testCheck = await pool.query(
      'SELECT id, name FROM tests WHERE id = $1 AND org_id = $2',
      [testId, orgId]
    );
    if (testCheck.rows.length === 0) {
      res.status(404).json({ error: 'Test not found' });
      return;
    }
    const test = testCheck.rows[0];
    const fileName = `import-${testId}-${Date.now()}.csv`;
    const csvFilePath = path.join(os.tmpdir(), fileName);
    fs.writeFileSync(csvFilePath, csvContent, 'utf8');

    const job = await candidateImportQueue.add('import-job', {
      csvFilePath,
      orgId,
      testId,
      testName: test.name,
      expiresInDays,
      baseUrl: config.frontendUrl,
    });

    await pool.query(
      `INSERT INTO import_job_logs (org_id, test_id, bullmq_job_id, file_name, status)
       VALUES ($1, $2, $3, $4, 'processing')`,
      [orgId, testId, String(job.id), fileName]
    );

    res.status(202).json({
      message: 'Import job queued',
      jobId: job.id,
    });
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : 'Failed to queue import' });
  }
});

/** List import jobs (including failed rows) for a test */
router.get('/tests/:id/import-jobs', async (req, res) => {
  const orgId = res.locals.orgId as string;
  const { id: testId } = req.params;
  try {
    const testCheck = await pool.query('SELECT id FROM tests WHERE id = $1 AND org_id = $2', [testId, orgId]);
    if (testCheck.rows.length === 0) {
      res.status(404).json({ error: 'Test not found' });
      return;
    }
    const { rows } = await pool.query(
      `SELECT id, org_id, test_id, bullmq_job_id, file_name, status, processed_count, failed_count, failed_rows, created_at, updated_at
       FROM import_job_logs WHERE test_id = $1 AND org_id = $2 ORDER BY created_at DESC LIMIT 50`,
      [testId, orgId]
    );
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: 'Failed to list import jobs' });
  }
});

/** List questions: global bank + org's private bank */
router.get('/questions', async (_req, res) => {
  const orgId = res.locals.orgId as string;
  try {
    const { rows } = await pool.query(
      `(SELECT id, title, description, difficulty, owner_type, question_type, created_at, updated_at FROM questions WHERE owner_type = 'SYSTEM')
       UNION ALL
       (SELECT id, title, description, difficulty, owner_type, question_type, created_at, updated_at FROM questions WHERE org_id = $1)
       ORDER BY created_at DESC`,
      [orgId]
    );
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: 'Failed to list questions' });
  }
});

/** Create org-owned (private) question */
router.post('/questions', async (req, res) => {
  const orgId = res.locals.orgId as string;
  const { title, description, difficulty, topic, est_time_mins, tags, boilerplate_code, test_cases, question_type, mcq_options, runner_config } = req.body ?? {};
  if (!title || typeof title !== 'string' || title.trim() === '') {
    res.status(400).json({ error: 'title is required' });
    return;
  }
  const diff = String(difficulty || 'medium').toLowerCase();
  if (!['easy', 'medium', 'hard'].includes(diff)) {
    res.status(400).json({ error: 'difficulty must be easy, medium, or hard' });
    return;
  }
  const qType = (question_type === 'MCQ' ? 'MCQ' : 'CODING') as string;
  if (qType === 'MCQ') {
    const opts = mcq_options && typeof mcq_options === 'object' && Array.isArray(mcq_options.choices) && mcq_options.choices.length >= 2;
    const correct = Array.isArray(mcq_options?.correct_indices) && mcq_options.correct_indices.length > 0;
    if (!opts || !correct) {
      res.status(400).json({ error: 'MCQ must have mcq_options.choices (array, min 2) and mcq_options.correct_indices (array of indices)' });
      return;
    }
  }
  const estMins = est_time_mins != null ? Math.max(1, Math.min(120, Number(est_time_mins))) : 30;
  const tagsJson = Array.isArray(tags) ? JSON.stringify(tags) : (typeof tags === 'string' ? tags : '[]');
  const mcqJson = mcq_options && typeof mcq_options === 'object' ? JSON.stringify(mcq_options) : null;
  const runnerConfigJson =
    runner_config && typeof runner_config === 'object' && runner_config.method && Array.isArray(runner_config.argTypes) && runner_config.returnType
      ? JSON.stringify(runner_config)
      : null;
  try {
    const { rows } = await pool.query(
      `INSERT INTO questions (org_id, owner_type, title, description, difficulty, topic, est_time_mins, tags, boilerplate_code, question_type, mcq_options, runner_config)
       VALUES ($1, 'ORG', $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10::jsonb, $11::jsonb)
       RETURNING id, title, description, difficulty, owner_type, topic, est_time_mins, tags, boilerplate_code, question_type, mcq_options, runner_config, created_at, updated_at`,
      [
        orgId,
        title.trim(),
        description && typeof description === 'string' ? description.trim() || null : null,
        diff,
        topic && typeof topic === 'string' ? topic.trim() || null : null,
        estMins,
        tagsJson,
        boilerplate_code && typeof boilerplate_code === 'object' ? JSON.stringify(boilerplate_code) : null,
        qType,
        mcqJson,
        runnerConfigJson,
      ]
    );
    const questionId = rows[0].id;
    if (qType === 'CODING' && Array.isArray(test_cases) && test_cases.length > 0) {
      for (let i = 0; i < test_cases.length; i++) {
        const tc = test_cases[i];
        const input = tc?.input_text != null ? String(tc.input_text) : '';
        const output = tc?.expected_output != null ? String(tc.expected_output) : '';
        const hidden = Boolean(tc?.is_hidden);
        await pool.query(
          `INSERT INTO test_cases (question_id, input_text, expected_output, is_hidden, sort_order) VALUES ($1, $2, $3, $4, $5)`,
          [questionId, input, output, hidden, i]
        );
      }
    }
    const casesResult = qType === 'CODING'
      ? await pool.query('SELECT id, input_text, expected_output, is_hidden, sort_order FROM test_cases WHERE question_id = $1 ORDER BY sort_order', [questionId])
      : { rows: [] };
    res.status(201).json({ ...rows[0], test_cases: casesResult.rows });
  } catch (e) {
    res.status(500).json({ error: 'Failed to create question' });
  }
});

/** Get single question (global or org-owned for this org) with test cases */
router.get('/questions/:id', async (req, res) => {
  const orgId = res.locals.orgId as string;
  const { id } = req.params;
  try {
    const { rows } = await pool.query(
      `SELECT id, title, description, difficulty, owner_type, topic, est_time_mins, tags, boilerplate_code, question_type, mcq_options, runner_config, created_at, updated_at
       FROM questions WHERE id = $1 AND (owner_type = 'SYSTEM' OR org_id = $2)`,
      [id, orgId]
    );
    if (rows.length === 0) {
      res.status(404).json({ error: 'Question not found' });
      return;
    }
    const question = rows[0];
    const casesResult = question.question_type === 'MCQ'
      ? { rows: [] }
      : await pool.query(
          'SELECT id, input_text, expected_output, is_hidden, sort_order FROM test_cases WHERE question_id = $1 ORDER BY sort_order',
          [id]
        );
    res.json({ ...question, test_cases: casesResult.rows });
  } catch (e) {
    res.status(500).json({ error: 'Failed to load question' });
  }
});

/** Update org-owned question only (and replace test cases if provided) */
router.put('/questions/:id', async (req, res) => {
  const orgId = res.locals.orgId as string;
  const { id } = req.params;
  const { title, description, difficulty, topic, est_time_mins, tags, boilerplate_code, test_cases, question_type, mcq_options, runner_config } = req.body ?? {};
  try {
    const qType = question_type === 'MCQ' ? 'MCQ' : null;
    if (qType === 'MCQ' && mcq_options != null) {
      const opts = mcq_options && typeof mcq_options === 'object' && Array.isArray(mcq_options.choices) && mcq_options.choices.length >= 2;
      const correct = Array.isArray(mcq_options?.correct_indices) && mcq_options.correct_indices.length > 0;
      if (!opts || !correct) {
        res.status(400).json({ error: 'MCQ must have mcq_options.choices (min 2) and mcq_options.correct_indices' });
        return;
      }
    }
    const mcqJson = mcq_options != null && typeof mcq_options === 'object' ? JSON.stringify(mcq_options) : null;
    const runnerConfigJson =
      runner_config !== undefined
        ? runner_config == null || (typeof runner_config === 'object' && runner_config.method && Array.isArray(runner_config.argTypes) && runner_config.returnType)
          ? (runner_config == null ? null : JSON.stringify(runner_config))
          : null
        : undefined;
    const updates: string[] = [
      'title = COALESCE($2, title)', 'description = COALESCE($3, description)', 'difficulty = COALESCE($4, difficulty)',
      'topic = COALESCE($5, topic)', 'est_time_mins = COALESCE($6, est_time_mins)', 'tags = COALESCE($7::jsonb, tags)',
      'boilerplate_code = COALESCE($8, boilerplate_code)', 'question_type = COALESCE($9, question_type)',
      'mcq_options = COALESCE($10::jsonb, mcq_options)', 'updated_at = now()',
    ];
    const values: unknown[] = [
      id,
      title != null ? String(title).trim() : null,
      description != null ? (description === '' ? null : String(description)) : null,
      difficulty != null ? String(difficulty).toLowerCase() : null,
      topic != null ? (topic === '' ? null : String(topic)) : null,
      est_time_mins != null ? Math.max(1, Math.min(120, Number(est_time_mins))) : null,
      Array.isArray(tags) ? JSON.stringify(tags) : (typeof tags === 'string' ? tags : null),
      boilerplate_code != null ? (typeof boilerplate_code === 'object' ? JSON.stringify(boilerplate_code) : null) : null,
      qType,
      mcqJson,
    ];
    if (runnerConfigJson !== undefined) {
      updates.push('runner_config = COALESCE($' + (values.length + 1) + '::jsonb, runner_config)');
      values.push(runnerConfigJson);
    }
    values.push(orgId);
    const { rows } = await pool.query(
      `UPDATE questions SET ${updates.join(', ')}
       WHERE id = $1 AND org_id = $${values.length} AND owner_type = 'ORG'
       RETURNING id, title, description, difficulty, owner_type, topic, est_time_mins, tags, boilerplate_code, question_type, mcq_options, runner_config, created_at, updated_at`,
      values
    );
    if (rows.length === 0) {
      res.status(404).json({ error: 'Question not found or not editable' });
      return;
    }
    if (rows[0].question_type === 'CODING' && Array.isArray(test_cases)) {
      await pool.query('DELETE FROM test_cases WHERE question_id = $1', [id]);
      for (let i = 0; i < test_cases.length; i++) {
        const tc = test_cases[i];
        const input = tc?.input_text != null ? String(tc.input_text) : '';
        const output = tc?.expected_output != null ? String(tc.expected_output) : '';
        const hidden = Boolean(tc?.is_hidden);
        await pool.query(
          `INSERT INTO test_cases (question_id, input_text, expected_output, is_hidden, sort_order) VALUES ($1, $2, $3, $4, $5)`,
          [id, input, output, hidden, i]
        );
      }
    }
    const casesResult = rows[0].question_type === 'MCQ'
      ? { rows: [] }
      : await pool.query('SELECT id, input_text, expected_output, is_hidden, sort_order FROM test_cases WHERE question_id = $1 ORDER BY sort_order', [id]);
    res.json({ ...rows[0], test_cases: casesResult.rows });
  } catch (e) {
    res.status(500).json({ error: 'Failed to update question' });
  }
});

/** Delete org-owned question only */
router.delete('/questions/:id', async (req, res) => {
  const orgId = res.locals.orgId as string;
  const { id } = req.params;
  try {
    const result = await pool.query(
      `DELETE FROM questions WHERE id = $1 AND org_id = $2 AND owner_type = 'ORG' RETURNING id`,
      [id, orgId]
    );
    if (result.rowCount === 0) {
      res.status(404).json({ error: 'Question not found or not deletable' });
      return;
    }
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: 'Failed to delete question' });
  }
});

// Bulk invitation (CSV → Magic Links)
router.post('/invites/bulk', (_req, res) => {
  res.json({ message: 'Upload CSV, enqueue magic link emails' });
});

// Proctoring settings
router.patch('/tests/:id/proctoring', (_req, res) => {
  res.json({ message: 'Toggle tab-switch, copy-paste, webcam' });
});

// Leaderboard: tests that have at least one submission (for org)
router.get('/leaderboard/tests', async (req, res) => {
  const orgId = res.locals.orgId as string;
  try {
    const { rows } = await pool.query(
      `SELECT t.id, t.name,
              COUNT(DISTINCT i.id) FILTER (WHERE i.status = 'submitted') AS submitted_count
       FROM tests t
       LEFT JOIN test_invites i ON i.test_id = t.id
       WHERE t.org_id = $1
       GROUP BY t.id, t.name
       HAVING COUNT(DISTINCT i.id) FILTER (WHERE i.status = 'submitted') > 0
       ORDER BY t.name`,
      [orgId]
    );
    res.json(rows.map((r: { id: string; name: string; submitted_count: string }) => ({
      id: r.id,
      name: r.name,
      submittedCount: Number(r.submitted_count) || 0,
    })));
  } catch (e) {
    res.status(500).json({ error: 'Failed to list tests for leaderboard' });
  }
});

// Leaderboard for a single test: candidates with total score, sorted descending
router.get('/leaderboard/tests/:testId', async (req, res) => {
  const orgId = res.locals.orgId as string;
  const { testId } = req.params;
  try {
    const testCheck = await pool.query('SELECT id, name FROM tests WHERE id = $1 AND org_id = $2', [testId, orgId]);
    if (testCheck.rows.length === 0) {
      res.status(404).json({ error: 'Test not found' });
      return;
    }
    const testName = (testCheck.rows[0] as { name: string }).name;
    const { rows } = await pool.query(
      `SELECT i.candidate_name, i.candidate_email,
              COALESCE(SUM(s.total_score), 0)::int AS total_score,
              COALESCE(SUM(s.max_score), 0)::int AS max_score
       FROM test_invites i
       LEFT JOIN submissions s ON s.invite_id = i.id
       WHERE i.test_id = $1 AND i.org_id = $2 AND i.status = 'submitted'
       GROUP BY i.id, i.candidate_name, i.candidate_email
       ORDER BY total_score DESC`,
      [testId, orgId]
    );
    res.json({
      testId,
      testName,
      leaderboard: rows.map((r: { candidate_name: string | null; candidate_email: string; total_score: number; max_score: number }, idx: number) => ({
        rank: idx + 1,
        candidateName: r.candidate_name || r.candidate_email || '—',
        candidateEmail: r.candidate_email,
        totalScore: Number(r.total_score) || 0,
        maxScore: Number(r.max_score) || 0,
      })),
    });
  } catch (e) {
    res.status(500).json({ error: 'Failed to load leaderboard' });
  }
});

// Analytics
router.get('/analytics/leaderboard', (_req, res) => {
  res.json({ message: 'Candidate leaderboards' });
});
router.get('/analytics/reports', (_req, res) => {
  res.json({ message: 'Pass/fail ratios, code reports' });
});

export default router;
