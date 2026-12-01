import { timingSafeEqual } from 'node:crypto';
import express, { Request, Response, Router } from 'express';
import { DEFAULT_USER_ID } from '../db/userHelper.js';
import {
  getAgentOverview,
  learnFromOutcomes,
  resolveApproval,
  runIntelligenceCycle,
  updateAgentConfig,
} from '../services/intelligenceEngine.js';

const router: Router = express.Router();

function isValidCronSecret(req: Request): boolean {
  const expected = (process.env.EVO_CRON_SECRET || process.env.EVO_MCP_TOKEN || '').trim();
  if (!expected) return false;
  const headerSecret = typeof req.headers['x-cron-secret'] === 'string' ? req.headers['x-cron-secret'].trim() : '';
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
  const supplied = headerSecret || bearerMatch?.[1]?.trim() || '';
  if (!supplied) return false;
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Public-mounted cron endpoint protected by EVO_CRON_SECRET (or EVO_MCP_TOKEN). */
export async function agentsCronHandler(req: Request, res: Response) {
  if (!isValidCronSecret(req)) {
    return res.status(401).json({ error: 'Invalid or missing cron secret.' });
  }
  try {
    const cycle = await runIntelligenceCycle(DEFAULT_USER_ID, { triggerSource: 'cron', force: false });
    const learned = await learnFromOutcomes(DEFAULT_USER_ID);
    res.json({ ok: true, cycle, learned });
  } catch (error) {
    console.error('Error in scheduled intelligence cron:', error);
    res.status(500).json({ error: 'Scheduled intelligence cycle failed' });
  }
}

// GET /api/agents/overview
router.get('/overview', async (_req: Request, res: Response) => {
  try {
    const overview = await getAgentOverview(DEFAULT_USER_ID);
    res.json(overview);
  } catch (error) {
    console.error('Error fetching agent overview:', error);
    res.status(500).json({ error: 'Failed to load intelligence overview' });
  }
});

// POST /api/agents/run-cycle
router.post('/run-cycle', async (req: Request, res: Response) => {
  try {
    const triggerSource = req.body?.triggerSource === 'app_open'
      ? 'app_open'
      : req.body?.triggerSource === 'cron'
        ? 'cron'
        : req.body?.triggerSource === 'mcp'
          ? 'mcp'
          : 'manual';
    const force = Boolean(req.body?.force);
    const result = await runIntelligenceCycle(DEFAULT_USER_ID, { triggerSource, force });
    res.json(result);
  } catch (error) {
    console.error('Error running intelligence cycle:', error);
    res.status(500).json({ error: 'Failed to run intelligence cycle' });
  }
});

// POST /api/agents/approvals/:id/resolve
router.post('/approvals/:id/resolve', async (req: Request, res: Response) => {
  try {
    const decision = req.body?.decision;
    if (decision !== 'approve' && decision !== 'reject') {
      return res.status(400).json({ error: "decision must be 'approve' or 'reject'" });
    }
    const result = await resolveApproval(DEFAULT_USER_ID, String(req.params.id), decision);
    res.json(result);
  } catch (error: any) {
    if (error?.message === 'Approval request not found.') {
      return res.status(404).json({ error: error.message });
    }
    console.error('Error resolving approval:', error);
    res.status(500).json({ error: 'Failed to resolve approval' });
  }
});

// POST /api/agents/learn
router.post('/learn', async (_req: Request, res: Response) => {
  try {
    const result = await learnFromOutcomes(DEFAULT_USER_ID);
    res.json(result);
  } catch (error) {
    console.error('Error running learning loop:', error);
    res.status(500).json({ error: 'Failed to distill learning outcomes' });
  }
});

// PATCH /api/agents/configs/:agentName
router.patch('/configs/:agentName', async (req: Request, res: Response) => {
  try {
    const agentName = String(req.params.agentName || '').trim();
    if (!['planning', 'learning', 'finance', 'career'].includes(agentName)) {
      return res.status(400).json({ error: 'Invalid agentName' });
    }
    const updated = await updateAgentConfig(DEFAULT_USER_ID, agentName, {
      enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
      autonomyMode: ['auto', 'balanced', 'approval_only'].includes(req.body?.autonomyMode)
        ? req.body.autonomyMode
        : undefined,
    });
    res.json(updated);
  } catch (error) {
    console.error('Error updating agent config:', error);
    res.status(500).json({ error: 'Failed to update agent configuration' });
  }
});

export default router;

