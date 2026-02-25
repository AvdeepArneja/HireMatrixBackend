# CSV and Mail Service

Stream-based CSV import for assessment candidates: parse CSV → create `test_invites` → send test link email per row (OTP not included in email for now).

## Flow

1. **Upload CSV** (API): `POST /api/org/tests/:id/import-csv` with body `{ csv: "<raw CSV string>", expires_in_days?: 7 }`.
2. **Candidate import queue**: Job data includes `csvFilePath`, `orgId`, `testId`, `testName`, `expiresInDays`, `baseUrl`.
3. **Worker** (`candidate-import-queue`): Stream-parses CSV with `csv-parser`, validates rows (email required, name optional). For each valid row:
   - Inserts into `test_invites` (token + token_hash, candidate_email, candidate_name, expires_at).
   - Generates 6-digit OTP, stores in Redis `invite_otp:{token}` (TTL 10 min).
   - Pushes a job to `mail-delivery-queue` with `email`, `name`, `attemptUrl`, `testName`, `orgId`, `customFields`.
4. **Mail worker** (`mail-delivery-queue`): Sends email (Resend if `RESEND_API_KEY` set) with the test link only; otherwise logs to console.
5. **Failed rows**: Invalid rows are logged; on job completion, `import_job_logs` is updated with `processed_count`, `failed_count`, `failed_rows` (JSON) so recruiters can see failures via `GET /api/org/tests/:id/import-jobs`.

## Multi-tenancy

`org_id` is in every job and used for `test_invites` and for future org branding in emails.

## Running

- **Prerequisites**: Start **Redis** before running workers (otherwise you’ll see `ECONNREFUSED` on port 6379):
  - **Docker**: `docker compose up -d` (from project root)
  - **macOS**: `brew services start redis`
  - Or run `redis-server` in a terminal.
- **Workers**: `npm run worker:csv` (from `backend/`) — starts candidate-import and mail-delivery workers. Exits with a clear error if Redis is not running.
- **Test (mock CSV, 5 rows)**: Ensure Redis and Postgres are up, then `npm run test:csv`. Uses first test for default org, or set `TEST_ID`, `TEST_NAME`, `ORG_ID`, `FRONTEND_URL`.

## Env

- `REDIS_URL`, `DATABASE_URL` — required for workers.
- `RESEND_API_KEY`, `EMAIL_FROM` — for sending mail (optional; without, logs only).
- `FRONTEND_URL` / `APP_URL` — base URL for attempt links (e.g. `https://app.hirematrix.com`).

## Test page / OTP

- **Redeem link**: `GET /api/invites/redeem/:token` — returns invite + test + `candidateEmail`, `candidateName` (read-only on test page).
- **Verify OTP**: `POST /api/invites/verify-otp` body `{ token, otp }` — returns `{ valid }`. OTP is consumed on success.
