import { Router } from 'express';
import bcrypt from 'bcryptjs';
import pool from '../db/client.js';
import { config } from '../config.js';
import { createSuperAdminToken } from '../auth/superAdminToken.js';

const router = Router();

/** Super Admin login: email + password → token */
router.post('/superadmin/login', async (req, res) => {
  const { email, password } = req.body ?? {};
  if (!email || typeof email !== 'string' || !password || typeof password !== 'string') {
    res.status(400).json({ error: 'Email and password are required' });
    return;
  }
  const emailNorm = email.trim().toLowerCase();
  if (!emailNorm) {
    res.status(400).json({ error: 'Email is required' });
    return;
  }
  try {
    const { rows } = await pool.query(
      'SELECT id, email, password_hash FROM super_admins WHERE email = $1',
      [emailNorm]
    );
    if (rows.length === 0) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }
    const admin = rows[0] as { id: string; email: string; password_hash: string };
    const valid = await bcrypt.compare(password, admin.password_hash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }
    const token = createSuperAdminToken(
      { id: admin.id, email: admin.email },
      config.authSecret
    );
    res.json({ token });
  } catch (e) {
    res.status(500).json({ error: 'Login failed' });
  }
});

export default router;
