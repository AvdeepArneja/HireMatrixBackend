import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { config } from './config.js';
import authRoutes from './routes/auth.js';
import superAdminRoutes from './routes/superAdmin.js';
import organizationRoutes from './routes/organizations.js';
import assessmentRoutes from './routes/assessments.js';
import inviteRoutes from './routes/invites.js';
import draftRoutes from './routes/drafts.js';
import registerOrgRoutes from './routes/registerOrg.js';

const app = express();
const httpServer = createServer(app);

const io = new Server(httpServer, {
  path: '/socket.io',
  cors: { origin: config.nodeEnv === 'development' ? '*' : undefined },
});

// Real-time: Live interview sync (Interviewer ↔ Candidate)
io.on('connection', (socket) => {
  socket.on('join:interview', (room: string) => {
    socket.join(room);
  });
  socket.on('editor:sync', (payload: { room: string; code: string; questionId: string }) => {
    socket.to(payload.room).emit('editor:update', payload);
  });
  socket.on('scorecard:submit', (payload: { room: string; data: unknown }) => {
    socket.to(payload.room).emit('scorecard:received', payload.data);
  });
});

app.use(cors({ origin: true, credentials: true }));
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'hirematrix-api' });
});

// API routes
app.use('/api/auth', authRoutes);
app.use('/api/super-admin', superAdminRoutes);
app.use('/api/org', organizationRoutes);
app.use('/api/register-org', registerOrgRoutes);
app.use('/api/assessments', assessmentRoutes);
app.use('/api/invites', inviteRoutes);
app.use('/api/invites', draftRoutes);

httpServer.listen(config.port, () => {
  console.log(`HireMatrix API listening on http://localhost:${config.port}`);
});
