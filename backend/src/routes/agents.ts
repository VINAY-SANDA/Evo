import express, { Request, Response, Router } from 'express';
import { DEFAULT_USER_ID } from '../db/userHelper.js';
import {
  getAgentOverview,
  learnFromOutcomes,
  resolveApproval,
  runIntelligenceCycle,
} from '../services/intelligenceEngine.js';

const router: Router = express.Router();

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

export default router;

