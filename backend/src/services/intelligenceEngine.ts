import { query } from '../db/connection.js';
import { DEFAULT_USER_ID } from '../db/userHelper.js';

export type SignalSeverity = 'critical' | 'important' | 'info';
export type AgentName = 'planning' | 'learning' | 'finance' | 'career';
export type ProposedActionType = 'create_task' | 'create_reminder' | 'reschedule_task';

export interface ObservedSignal {
  id: string;
  eventKey: string;
  eventType: string;
  agentName: AgentName;
  severity: SignalSeverity;
  payload: Record<string, any>;
}

export interface ProposedAction {
  type: ProposedActionType;
  title: string;
  rationale: string;
  payload: Record<string, any>;
}

export interface StrategistPlan {
  summary: string;
  strategies: Array<{
    name: string;
    reasoning: string;
    actions: ProposedAction[];
  }>;
  recommendedIndex: number;
}

export interface CriticEvaluation {
  verdict: 'approved' | 'revised' | 'rejected';
  score: number;
  critique: string;
  alertTitle: string;
  alertBody: string;
  alertType: 'ai_recommendation' | 'habit_reminder' | 'savings_alert' | 'goal_deadline' | 'missed_task';
  approvedActions: ProposedAction[];
}

export interface CycleResult {
  skipped?: boolean;
  reason?: string;
  signalsDetected: number;
  runId?: string;
  criticVerdict?: CriticEvaluation['verdict'];
  criticScore?: number;
  criticNotes?: string;
  notificationsCreated: number;
  approvalsQueued: number;
  autoActionsExecuted: number;
}

const CYCLE_COOLDOWN_MINUTES = 30;
const MAX_LEVEL1_TASKS_PER_CYCLE = 1;

async function sendTelegramAlert(title: string, body: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chatId) return;

  try {
    await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        chat_id: chatId,
        text: `✦ ${title}\n\n${body}`,
      }),
    });
  } catch {
    // Non-fatal: in-app alert is already persisted.
  }
}

function todayIsoDate(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function currentHourIST(): number {
  const hourStr = new Date().toLocaleString('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    hour12: false,
  });
  return Number(hourStr) || 12;
}

async function callGeminiJson<T>(systemPrompt: string, userPrompt: string, modelName: string): Promise<T | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'your_gemini_api_key_here') return null;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents: [{ parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature: 0.3,
            maxOutputTokens: 1000,
            responseMimeType: 'application/json',
          },
        }),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as any;
    const text = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || '').join('').trim();
    if (!text) return null;
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

/**
 * Step 1: Observe — pure deterministic SQL checks with strict daily deduplication.
 * Zero LLM cost when nothing needs attention.
 */
export async function observeSignals(userId = DEFAULT_USER_ID): Promise<ObservedSignal[]> {
  const today = todayIsoDate();
  const hour = currentHourIST();
  const candidates: Array<Omit<ObservedSignal, 'id'>> = [];

  // 1. Habit streak at risk (active habits with streak >= 1 not completed today, checked afternoon/evening or anytime)
  const habitRes = await query(
    `SELECT h.id, h.name, h.current_streak
     FROM habits h
     WHERE h.user_id = $1 AND h.active = true AND h.current_streak >= 1
       AND NOT EXISTS (
         SELECT 1 FROM habit_logs hl
         WHERE hl.habit_id = h.id AND hl.log_date = $2::date AND hl.completed = true
       )
     ORDER BY h.current_streak DESC
     LIMIT 3`,
    [userId, today]
  );
  if (hour >= 16 || habitRes.rows.length > 0) {
    for (const h of habitRes.rows) {
      candidates.push({
        eventKey: `habit_streak_risk:${h.id}:${today}`,
        eventType: 'habit_streak_risk',
        agentName: 'planning',
        severity: Number(h.current_streak) >= 5 && hour >= 19 ? 'critical' : 'important',
        payload: { habitId: h.id, name: h.name, currentStreak: Number(h.current_streak), date: today },
      });
    }
  }

  // 2. Learning topics due for spaced-repetition review
  const learningRes = await query(
    `SELECT lt.id, lt.name, lt.next_review_date, ls.id AS subject_id, ls.name AS subject_name
     FROM learning_topics lt
     JOIN learning_subjects ls ON lt.subject_id = ls.id
     WHERE ls.user_id = $1
       AND lt.status != 'completed'
       AND lt.next_review_date IS NOT NULL
       AND lt.next_review_date <= $2::date
     ORDER BY lt.next_review_date ASC
     LIMIT 3`,
    [userId, today]
  );
  for (const t of learningRes.rows) {
    candidates.push({
      eventKey: `learning_review_due:${t.id}:${today}`,
      eventType: 'learning_review_due',
      agentName: 'learning',
      severity: 'important',
      payload: {
        topicId: t.id,
        topicName: t.name,
        subjectId: t.subject_id,
        subjectName: t.subject_name,
        nextReviewDate: t.next_review_date,
      },
    });
  }

  // 3. Finance budgets exceeding alert threshold this month
  const monthStart = `${today.slice(0, 7)}-01`;
  const budgetRes = await query(
    `SELECT fb.id, fb.category, fb.limit_amount, fb.alert_percent,
            COALESCE((
              SELECT SUM(e.amount) FROM expenses e
              WHERE e.user_id = fb.user_id
                AND LOWER(e.category) = LOWER(fb.category)
                AND date_trunc('month', e.date) = date_trunc('month', $2::date)
            ), 0) AS spent
     FROM finance_budgets fb
     WHERE fb.user_id = $1 AND date_trunc('month', fb.month) = date_trunc('month', $2::date)`,
    [userId, monthStart]
  );
  for (const b of budgetRes.rows) {
    const limit = Number(b.limit_amount) || 0;
    const spent = Number(b.spent) || 0;
    const pct = limit > 0 ? Math.round((spent / limit) * 100) : 0;
    if (pct >= Number(b.alert_percent || 80)) {
      candidates.push({
        eventKey: `budget_alert:${b.id}:${today.slice(0, 7)}:${pct >= 100 ? 'over' : 'warn'}`,
        eventType: 'budget_alert',
        agentName: 'finance',
        severity: pct >= 100 ? 'critical' : 'important',
        payload: { budgetId: b.id, category: b.category, limitAmount: limit, spentAmount: spent, percentUsed: pct },
      });
    }
  }

  // 4. Goals near deadline (<= 21 days) with < 75% progress
  const goalRes = await query(
    `SELECT id, title, category, progress, deadline
     FROM goals
     WHERE user_id = $1 AND status = 'active'
       AND deadline BETWEEN $2::date AND ($2::date + INTERVAL '21 days')
       AND progress < 75
     ORDER BY deadline ASC
     LIMIT 2`,
    [userId, today]
  );
  for (const g of goalRes.rows) {
    candidates.push({
      eventKey: `goal_behind_pace:${g.id}:${today}`,
      eventType: 'goal_behind_pace',
      agentName: 'career',
      severity: 'important',
      payload: { goalId: g.id, title: g.title, category: g.category, progress: Number(g.progress), deadline: g.deadline },
    });
  }

  // 5. Overdue urgent/high priority tasks
  const overdueRes = await query(
    `SELECT id, title, priority, due_date, estimated_minutes
     FROM tasks
     WHERE user_id = $1 AND status != 'completed'
       AND due_date < $2::date
       AND priority IN ('urgent', 'high')
     ORDER BY due_date ASC
     LIMIT 3`,
    [userId, today]
  );
  for (const task of overdueRes.rows) {
    candidates.push({
      eventKey: `overdue_task:${task.id}:${today}`,
      eventType: 'overdue_task',
      agentName: 'planning',
      severity: task.priority === 'urgent' ? 'critical' : 'important',
      payload: {
        taskId: task.id,
        title: task.title,
        priority: task.priority,
        dueDate: task.due_date,
        estimatedMinutes: Number(task.estimated_minutes) || 30,
      },
    });
  }

  const inserted: ObservedSignal[] = [];
  for (const item of candidates) {
    const res = await query(
      `INSERT INTO agent_events (user_id, event_key, event_type, agent_name, severity, payload, status)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'detected')
       ON CONFLICT (user_id, event_key) DO NOTHING
       RETURNING id`,
      [userId, item.eventKey, item.eventType, item.agentName, item.severity, JSON.stringify(item.payload)]
    );
    if (res.rows[0]?.id) {
      inserted.push({ id: res.rows[0].id, ...item });
    }
  }

  return inserted;
}

export function buildDeterministicPlan(signals: ObservedSignal[], today: string): StrategistPlan {
  const actions: ProposedAction[] = [];
  const primary = signals[0];

  for (const sig of signals.slice(0, 3)) {
    if (sig.eventType === 'learning_review_due') {
      actions.push({
        type: 'create_task',
        title: `Review ${sig.payload.topicName} (${sig.payload.subjectName})`,
        rationale: `Spaced-repetition review is due for ${sig.payload.topicName}.`,
        payload: {
          title: `Review ${sig.payload.topicName}`,
          priority: 'high',
          category: 'Education',
          dueDate: today,
          estimatedMinutes: 25,
        },
      });
    } else if (sig.eventType === 'habit_streak_risk') {
      actions.push({
        type: 'create_reminder',
        title: `Protect ${sig.payload.currentStreak}-day "${sig.payload.name}" streak`,
        rationale: `Habit "${sig.payload.name}" is still pending today with an active ${sig.payload.currentStreak}-day streak.`,
        payload: {
          title: `Complete habit: ${sig.payload.name}`,
          type: 'one_time',
          time: '20:30',
          scheduledDate: today,
        },
      });
    } else if (sig.eventType === 'overdue_task') {
      actions.push({
        type: 'reschedule_task',
        title: `Reschedule overdue task "${sig.payload.title}" to today`,
        rationale: `High-priority task missed its due date (${String(sig.payload.dueDate).slice(0, 10)}).`,
        payload: {
          taskId: sig.payload.taskId,
          dueDate: today,
        },
      });
    }
  }

  return {
    summary: `${signals.length} priority signal(s) detected, led by ${primary.eventType.replace(/_/g, ' ')}.`,
    strategies: [
      {
        name: 'Focused Recovery Plan',
        reasoning: 'Address the highest-leverage overdue/streak items with small, realistic time blocks today.',
        actions,
      },
    ],
    recommendedIndex: 0,
  };
}

export function buildDeterministicCritic(
  signals: ObservedSignal[],
  plan: StrategistPlan,
  pendingTasksToday: number,
  pendingMinutesToday: number
): CriticEvaluation {
  const chosen = plan.strategies[plan.recommendedIndex] || plan.strategies[0] || { actions: [] };
  const actions = (chosen.actions || []).slice(0, 3);

  // Guardrail: if today already has >= 6 pending tasks or >= 240 mins, cap new auto-tasks and mark revised
  const overloaded = pendingTasksToday >= 6 || pendingMinutesToday >= 240;
  const filteredActions = overloaded
    ? actions.filter(a => a.type !== 'create_task').slice(0, 2)
    : actions;

  const primary = signals[0];
  let alertType: CriticEvaluation['alertType'] = 'ai_recommendation';
  if (primary.eventType === 'habit_streak_risk') alertType = 'habit_reminder';
  else if (primary.eventType === 'budget_alert') alertType = 'savings_alert';
  else if (primary.eventType === 'goal_behind_pace') alertType = 'goal_deadline';
  else if (primary.eventType === 'overdue_task') alertType = 'missed_task';

  const summaryLines = signals.slice(0, 3).map(s => {
    if (s.eventType === 'habit_streak_risk') return `• "${s.payload.name}" (${s.payload.currentStreak}-day streak at risk)`;
    if (s.eventType === 'learning_review_due') return `• Review due: ${s.payload.topicName} (${s.payload.subjectName})`;
    if (s.eventType === 'budget_alert') return `• ${s.payload.category} budget at ${s.payload.percentUsed}% (₹${s.payload.spentAmount}/₹${s.payload.limitAmount})`;
    if (s.eventType === 'goal_behind_pace') return `• Goal "${s.payload.title}" at ${s.payload.progress}% before ${String(s.payload.deadline).slice(0, 10)}`;
    return `• Overdue ${s.payload.priority} task: "${s.payload.title}"`;
  });

  return {
    verdict: overloaded ? 'revised' : 'approved',
    score: overloaded ? 7 : 8,
    critique: overloaded
      ? `Today already has ${pendingTasksToday} pending tasks (${pendingMinutesToday} mins). Critic trimmed new task creation to prevent overload.`
      : `Plan is realistic against today's workload (${pendingTasksToday} pending tasks, ${pendingMinutesToday} mins).`,
    alertTitle: `EVO Intelligence: ${signals.length} priority signal${signals.length > 1 ? 's' : ''} detected`,
    alertBody: `${summaryLines.join('\n')}\n\nCritic: ${overloaded ? 'Workload high — queued light actions for your review.' : 'Ready for execution.'}`,
    alertType,
    approvedActions: filteredActions,
  };
}

/**
 * Step 2 & 3: Strategist proposes options → Critic evaluates feasibility against workload & memories.
 */
async function runStrategistAndCritic(
  userId: string,
  signals: ObservedSignal[]
): Promise<{ strategistPlan: StrategistPlan; critic: CriticEvaluation; modelUsed: string }> {
  const today = todayIsoDate();

  const [workloadRes, memoriesRes] = await Promise.all([
    query(
      `SELECT COUNT(*) AS count, COALESCE(SUM(estimated_minutes), 0) AS mins
       FROM tasks
       WHERE user_id = $1 AND due_date = $2::date AND status != 'completed'`,
      [userId, today]
    ),
    query(
      `SELECT text, memory_type, importance FROM memories WHERE user_id = $1 ORDER BY importance DESC, created_at DESC LIMIT 30`,
      [userId]
    ),
  ]);

  const pendingTasksToday = Number(workloadRes.rows[0]?.count) || 0;
  const pendingMinutesToday = Number(workloadRes.rows[0]?.mins) || 0;

  // Rank memories by relevance to current signals + importance
  const signalKeywords = new Set(
    signals
      .flatMap(s => [s.eventType, s.agentName, JSON.stringify(s.payload)])
      .join(' ')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(w => w.length >= 3)
  );
  const memories = memoriesRes.rows
    .map((m: any) => {
      const tokens = String(m.text || '').toLowerCase().split(/[^a-z0-9]+/);
      const overlap = tokens.filter(t => signalKeywords.has(t)).length;
      const score = overlap * 3 + (Number(m.importance) || 5) + (m.memory_type === 'lesson' ? 2 : 0);
      return { text: `[${m.memory_type}] ${m.text}`, score };
    })
    .sort((a: { score: number }, b: { score: number }) => b.score - a.score)
    .slice(0, 6)
    .map((m: { text: string }) => m.text);

  const strategistModel = process.env.GEMINI_MODEL?.trim() || 'gemini-3.8-flash';
  const criticModel = process.env.GEMINI_FALLBACK_MODEL?.trim() || 'gemini-3.5-flash-lite';

  const strategistPrompt = `You are EVO's Strategist Agent. Given observed user signals, current workload, and long-term memories, propose 2 concrete strategies with specific actions.
Only use action types: "create_task", "create_reminder", "reschedule_task".
Return JSON matching:
{
  "summary": "1-sentence overview",
  "strategies": [
    {
      "name": "short name",
      "reasoning": "why this works",
      "actions": [
        { "type": "create_task" | "create_reminder" | "reschedule_task", "title": "short label", "rationale": "why", "payload": {} }
      ]
    }
  ],
  "recommendedIndex": 0
}`;

  const strategistInput = JSON.stringify({
    today,
    pendingTasksToday,
    pendingMinutesToday,
    memories,
    signals: signals.map(s => ({ type: s.eventType, agent: s.agentName, severity: s.severity, payload: s.payload })),
  });

  const aiPlan = await callGeminiJson<StrategistPlan>(strategistPrompt, strategistInput, strategistModel);
  const strategistPlan = aiPlan?.strategies?.length ? aiPlan : buildDeterministicPlan(signals, today);

  const criticPrompt = `You are EVO's independent Critic & Verifier Agent.
Evaluate the Strategist's proposed plan against the user's real workload (${pendingTasksToday} pending tasks, ${pendingMinutesToday} planned minutes today) and memories.
Reject or revise unrealistic plans (e.g., adding too many tasks when workload is already heavy).
Return JSON matching:
{
  "verdict": "approved" | "revised" | "rejected",
  "score": 1-10,
  "critique": "2-sentence rigorous evaluation",
  "alertTitle": "concise notification title (<80 chars)",
  "alertBody": "clear actionable summary for the user (<300 chars)",
  "alertType": "ai_recommendation" | "habit_reminder" | "savings_alert" | "goal_deadline" | "missed_task",
  "approvedActions": [ ...only verified realistic actions from the plan, max 3... ]
}`;

  const aiCritic = await callGeminiJson<CriticEvaluation>(
    criticPrompt,
    JSON.stringify({ today, pendingTasksToday, pendingMinutesToday, memories, signals, strategistPlan }),
    criticModel
  );

  const critic = aiCritic?.verdict && Array.isArray(aiCritic.approvedActions)
    ? {
        ...aiCritic,
        score: Math.max(1, Math.min(10, Number(aiCritic.score) || 7)),
        approvedActions: aiCritic.approvedActions.slice(0, 3),
      }
    : buildDeterministicCritic(signals, strategistPlan, pendingTasksToday, pendingMinutesToday);

  return {
    strategistPlan,
    critic,
    modelUsed: aiPlan ? `${strategistModel} + ${criticModel}` : 'deterministic-fallback',
  };
}

export function classifyRiskLevel(action: ProposedAction): 1 | 2 | 3 {
  if (action.type === 'create_reminder') return 1;
  if (action.type === 'reschedule_task') return 2;
  // create_task is Level 1 when bounded (1 per cycle) or Level 2 for user approval
  return 2;
}

async function executeValidatedAction(
  userId: string,
  action: ProposedAction
): Promise<{ verified: boolean; note: string; result: Record<string, any> }> {
  const today = todayIsoDate();

  if (action.type === 'create_task') {
    const title = String(action.payload?.title || action.title || '').trim();
    if (!title) return { verified: false, note: 'Missing task title', result: {} };
    const priority = ['urgent', 'high', 'medium', 'low'].includes(action.payload?.priority)
      ? action.payload.priority
      : 'high';
    const dueDate = action.payload?.dueDate || today;
    const category = String(action.payload?.category || 'General');
    const estimatedMinutes = Math.max(10, Math.min(240, Number(action.payload?.estimatedMinutes) || 25));

    const inserted = await query(
      `INSERT INTO tasks (user_id, title, description, due_date, priority, status, category, estimated_minutes, is_ai_generated)
       VALUES ($1, $2, $3, $4::date, $5, 'todo', $6, $7, true)
       RETURNING id, title, due_date, priority`,
      [userId, title, action.rationale || 'Created by EVO Intelligence', dueDate, priority, category, estimatedMinutes]
    );
    const row = inserted.rows[0];
    if (!row?.id) return { verified: false, note: 'Insert returned no row', result: {} };
    return {
      verified: true,
      note: `Verified task "${row.title}" exists in DB (${row.id}).`,
      result: { taskId: row.id, title: row.title, dueDate: row.due_date },
    };
  }

  if (action.type === 'create_reminder') {
    const title = String(action.payload?.title || action.title || '').trim();
    if (!title) return { verified: false, note: 'Missing reminder title', result: {} };
    const time = /^\d{2}:\d{2}$/.test(String(action.payload?.time || '')) ? action.payload.time : '20:00';
    const scheduledDate = action.payload?.scheduledDate || today;

    const inserted = await query(
      `INSERT INTO reminders (user_id, title, type, time, scheduled_date, active)
       VALUES ($1, $2, 'custom', $3::time, $4::date, true)
       RETURNING id, title, time, scheduled_date`,
      [userId, title, time, scheduledDate]
    );
    const row = inserted.rows[0];
    if (!row?.id) return { verified: false, note: 'Reminder insert returned no row', result: {} };
    return {
      verified: true,
      note: `Verified reminder "${row.title}" scheduled at ${row.time}.`,
      result: { reminderId: row.id, title: row.title, time: row.time },
    };
  }

  if (action.type === 'reschedule_task') {
    const taskId = String(action.payload?.taskId || '').trim();
    const dueDate = String(action.payload?.dueDate || today);
    if (!taskId) return { verified: false, note: 'Missing taskId for reschedule', result: {} };

    const updated = await query(
      `UPDATE tasks SET due_date = $1::date, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2 AND user_id = $3
       RETURNING id, title, due_date`,
      [dueDate, taskId, userId]
    );
    const row = updated.rows[0];
    if (!row?.id) return { verified: false, note: `Task ${taskId} not found`, result: {} };
    return {
      verified: true,
      note: `Verified task "${row.title}" rescheduled to ${String(row.due_date).slice(0, 10)}.`,
      result: { taskId: row.id, title: row.title, dueDate: row.due_date },
    };
  }

  return { verified: false, note: `Unsupported action type: ${action.type}`, result: {} };
}

/**
 * Full Observe → Reason → Critique → Policy Gate → Notify/Execute → Verify cycle.
 */
export async function runIntelligenceCycle(
  userId = DEFAULT_USER_ID,
  options: { triggerSource?: 'manual' | 'app_open' | 'cron' | 'mcp'; force?: boolean } = {}
): Promise<CycleResult> {
  const triggerSource = options.triggerSource || 'manual';

  if (!options.force && triggerSource === 'app_open') {
    const recentRun = await query(
      `SELECT created_at FROM agent_runs
       WHERE user_id = $1 AND created_at > NOW() - ($2 * INTERVAL '1 minute')
       ORDER BY created_at DESC LIMIT 1`,
      [userId, CYCLE_COOLDOWN_MINUTES]
    );
    if (recentRun.rows.length > 0) {
      return {
        skipped: true,
        reason: `Cooldown active (${CYCLE_COOLDOWN_MINUTES}m between automatic checks).`,
        signalsDetected: 0,
        notificationsCreated: 0,
        approvalsQueued: 0,
        autoActionsExecuted: 0,
      };
    }
  }

  const rawSignals = await observeSignals(userId);
  const configs = await getAgentConfigs(userId);
  const configByAgent = new Map(configs.map(c => [c.agentName, c]));
  const signals = rawSignals.filter(s => configByAgent.get(s.agentName)?.enabled !== false);
  if (signals.length === 0) {
    return {
      signalsDetected: 0,
      notificationsCreated: 0,
      approvalsQueued: 0,
      autoActionsExecuted: 0,
      reason: 'All active agents nominal — no new priority signals detected.',
    };
  }

  const { strategistPlan, critic, modelUsed } = await runStrategistAndCritic(userId, signals);

  const runRes = await query(
    `INSERT INTO agent_runs (user_id, event_id, trigger_source, strategist_plan, critic_verdict, critic_score, critic_notes, final_plan, model_used)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8::jsonb, $9)
     RETURNING id`,
    [
      userId,
      signals[0].id,
      triggerSource,
      JSON.stringify(strategistPlan),
      critic.verdict,
      critic.score,
      critic.critique,
      JSON.stringify({ approvedActions: critic.approvedActions }),
      modelUsed,
    ]
  );
  const runId = runRes.rows[0].id as string;

  await query(
    `UPDATE agent_events SET status = 'processed' WHERE id = ANY($1::uuid[])`,
    [signals.map(s => s.id)]
  );

  // Always create 1 prioritized in-app notification summarizing the Critic-verified insight
  let notificationsCreated = 0;
  await query(
    `INSERT INTO notifications (user_id, type, title, body, scheduled_at, status)
     VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP, 'pending')`,
    [userId, critic.alertType, critic.alertTitle, critic.alertBody]
  );
  notificationsCreated = 1;

  let approvalsQueued = 0;
  let autoActionsExecuted = 0;
  let level1TasksExecuted = 0;

  if (critic.verdict !== 'rejected') {
    const primaryAgentMode = configByAgent.get(signals[0].agentName)?.autonomyMode || 'balanced';
    for (const action of critic.approvedActions) {
      const riskLevel = classifyRiskLevel(action);
      const canAutoExecute =
        primaryAgentMode !== 'approval_only' &&
        critic.score >= 7 &&
        (riskLevel === 1 ||
          primaryAgentMode === 'auto' ||
          (action.type === 'create_task' && level1TasksExecuted < MAX_LEVEL1_TASKS_PER_CYCLE));

      if (canAutoExecute) {
        const exec = await executeValidatedAction(userId, action);
        if (action.type === 'create_task' && exec.verified) level1TasksExecuted += 1;
        if (exec.verified) autoActionsExecuted += 1;

        await query(
          `INSERT INTO agent_action_logs (user_id, run_id, action_type, risk_level, status, verification_note, result_payload)
           VALUES ($1, $2, $3, 1, $4, $5, $6::jsonb)`,
          [userId, runId, action.type, exec.verified ? 'verified' : 'failed', exec.note, JSON.stringify(exec.result)]
        );
      } else {
        await query(
          `INSERT INTO agent_approvals (user_id, run_id, risk_level, action_type, title, rationale, action_payload, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 'pending')`,
          [userId, runId, riskLevel, action.type, action.title, action.rationale, JSON.stringify(action.payload || {})]
        );
        approvalsQueued += 1;
      }
    }
  }

  // Optional mobile push via Telegram Bot if configured
  await sendTelegramAlert(
    critic.alertTitle,
    `${critic.alertBody}\n\nCritic: ${critic.verdict} (${critic.score}/10)${approvalsQueued > 0 ? `\nPending approvals: ${approvalsQueued}` : ''}`
  );

  return {
    signalsDetected: signals.length,
    runId,
    criticVerdict: critic.verdict,
    criticScore: critic.score,
    criticNotes: critic.critique,
    notificationsCreated,
    approvalsQueued,
    autoActionsExecuted,
  };
}

export async function resolveApproval(
  userId: string,
  approvalId: string,
  decision: 'approve' | 'reject'
): Promise<{ status: string; verificationNote: string }> {
  const res = await query(
    `SELECT * FROM agent_approvals WHERE id = $1 AND user_id = $2`,
    [approvalId, userId]
  );
  const approval = res.rows[0];
  if (!approval) throw new Error('Approval request not found.');
  if (approval.status !== 'pending') {
    return { status: approval.status, verificationNote: `Already resolved as ${approval.status}.` };
  }

  if (decision === 'reject') {
    await query(
      `UPDATE agent_approvals
       SET status = 'rejected', outcome_status = 'ignored', resolved_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [approvalId]
    );
    return { status: 'rejected', verificationNote: 'Proposal dismissed by user.' };
  }

  const exec = await executeValidatedAction(userId, {
    type: approval.action_type,
    title: approval.title,
    rationale: approval.rationale,
    payload: approval.action_payload || {},
  });

  const nextStatus = exec.verified ? 'executed' : 'failed';
  await query(
    `UPDATE agent_approvals
     SET status = $1, outcome_status = $2, resolved_at = CURRENT_TIMESTAMP
     WHERE id = $3`,
    [nextStatus, exec.verified ? 'helpful' : 'failed', approvalId]
  );

  await query(
    `INSERT INTO agent_action_logs (user_id, run_id, approval_id, action_type, risk_level, status, verification_note, result_payload)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
    [
      userId,
      approval.run_id,
      approvalId,
      approval.action_type,
      approval.risk_level,
      exec.verified ? 'verified' : 'failed',
      exec.note,
      JSON.stringify(exec.result),
    ]
  );

  return { status: nextStatus, verificationNote: exec.note };
}

export interface AgentConfigRecord {
  agentName: AgentName;
  enabled: boolean;
  autonomyMode: 'auto' | 'balanced' | 'approval_only';
  quietStartHour: number;
  quietEndHour: number;
  updatedAt: string;
}

const DEFAULT_AGENTS: AgentName[] = ['planning', 'learning', 'finance', 'career'];

export async function getAgentConfigs(userId = DEFAULT_USER_ID): Promise<AgentConfigRecord[]> {
  for (const agentName of DEFAULT_AGENTS) {
    await query(
      `INSERT INTO agent_configs (user_id, agent_name) VALUES ($1, $2) ON CONFLICT (user_id, agent_name) DO NOTHING`,
      [userId, agentName]
    );
  }
  const res = await query(
    `SELECT agent_name, enabled, autonomy_mode, quiet_start_hour, quiet_end_hour, updated_at
     FROM agent_configs WHERE user_id = $1 ORDER BY agent_name ASC`,
    [userId]
  );
  return res.rows.map((r: any) => ({
    agentName: r.agent_name,
    enabled: r.enabled !== false,
    autonomyMode: r.autonomy_mode || 'balanced',
    quietStartHour: Number(r.quiet_start_hour ?? 23),
    quietEndHour: Number(r.quiet_end_hour ?? 7),
    updatedAt: r.updated_at,
  }));
}

export async function updateAgentConfig(
  userId: string,
  agentName: string,
  patch: { enabled?: boolean; autonomyMode?: 'auto' | 'balanced' | 'approval_only' }
): Promise<AgentConfigRecord> {
  await getAgentConfigs(userId);
  const res = await query(
    `UPDATE agent_configs
     SET enabled = COALESCE($1, enabled),
         autonomy_mode = COALESCE($2, autonomy_mode),
         updated_at = CURRENT_TIMESTAMP
     WHERE user_id = $3 AND agent_name = $4
     RETURNING agent_name, enabled, autonomy_mode, quiet_start_hour, quiet_end_hour, updated_at`,
    [typeof patch.enabled === 'boolean' ? patch.enabled : null, patch.autonomyMode || null, userId, agentName]
  );
  const r = res.rows[0];
  return {
    agentName: r.agent_name,
    enabled: r.enabled !== false,
    autonomyMode: r.autonomy_mode || 'balanced',
    quietStartHour: Number(r.quiet_start_hour ?? 23),
    quietEndHour: Number(r.quiet_end_hour ?? 7),
    updatedAt: r.updated_at,
  };
}

/**
 * Learning Loop: Distill acceptance/rejection + AI-task completion patterns into EVO memories.
 */
export async function learnFromOutcomes(userId = DEFAULT_USER_ID): Promise<{ learned: boolean; lesson?: string }> {
  const [statsRes, aiTasksRes] = await Promise.all([
    query(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'executed') AS approved_count,
         COUNT(*) FILTER (WHERE status = 'rejected') AS rejected_count
       FROM agent_approvals
       WHERE user_id = $1 AND created_at > NOW() - INTERVAL '14 days'`,
      [userId]
    ),
    query(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'completed') AS completed_count,
         COUNT(*) FILTER (WHERE status != 'completed') AS open_count
       FROM tasks
       WHERE user_id = $1 AND is_ai_generated = true AND created_at > NOW() - INTERVAL '14 days'`,
      [userId]
    ),
  ]);
  const approved = Number(statsRes.rows[0]?.approved_count) || 0;
  const rejected = Number(statsRes.rows[0]?.rejected_count) || 0;
  const aiCompleted = Number(aiTasksRes.rows[0]?.completed_count) || 0;
  const aiOpen = Number(aiTasksRes.rows[0]?.open_count) || 0;

  if (approved + rejected + aiCompleted + aiOpen < 2) {
    return { learned: false };
  }

  const parts: string[] = [];
  if (approved + rejected >= 2) {
    parts.push(
      rejected > approved
        ? `User dismissed ${rejected} of ${approved + rejected} recent proposals — keep suggestions lighter and fewer per day.`
        : `User approved ${approved} of ${approved + rejected} recent proposals — current proposal granularity works well.`
    );
  }
  if (aiCompleted + aiOpen >= 2) {
    parts.push(
      aiCompleted >= aiOpen
        ? `AI-suggested tasks have strong follow-through (${aiCompleted}/${aiCompleted + aiOpen} completed).`
        : `User leaves many AI-suggested tasks unfinished (${aiCompleted}/${aiCompleted + aiOpen} completed) — keep tasks under 25 minutes.`
    );
  }
  const lesson = `EVO Agent Learning: ${parts.join(' ')}`;

  const existing = await query(
    `SELECT id FROM memories WHERE user_id = $1 AND text = $2 LIMIT 1`,
    [userId, lesson]
  );
  if (existing.rows.length > 0) return { learned: false };

  await query(
    `INSERT INTO memories (user_id, text, memory_type, importance)
     VALUES ($1, $2, 'lesson', 8)`,
    [userId, lesson]
  );
  return { learned: true, lesson };
}

export async function getAgentOverview(userId = DEFAULT_USER_ID) {
  const [approvalsRes, runsRes, eventsRes, logsRes, agentConfigs] = await Promise.all([
    query(
      `SELECT id, run_id, risk_level, action_type, title, rationale, action_payload, status, created_at
       FROM agent_approvals
       WHERE user_id = $1 AND status = 'pending'
       ORDER BY created_at DESC
       LIMIT 20`,
      [userId]
    ),
    query(
      `SELECT r.id, r.trigger_source, r.critic_verdict, r.critic_score, r.critic_notes,
              r.strategist_plan, r.final_plan, r.model_used, r.created_at,
              e.event_type, e.agent_name, e.severity
       FROM agent_runs r
       LEFT JOIN agent_events e ON r.event_id = e.id
       WHERE r.user_id = $1
       ORDER BY r.created_at DESC
       LIMIT 15`,
      [userId]
    ),
    query(
      `SELECT id, event_type, agent_name, severity, payload, status, created_at
       FROM agent_events
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 20`,
      [userId]
    ),
    query(
      `SELECT id, action_type, risk_level, status, verification_note, result_payload, created_at
       FROM agent_action_logs
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 20`,
      [userId]
    ),
    getAgentConfigs(userId),
  ]);

  return {
    agentConfigs,
    pendingApprovals: approvalsRes.rows.map((a: any) => ({
      id: a.id,
      runId: a.run_id,
      riskLevel: Number(a.risk_level),
      actionType: a.action_type,
      title: a.title,
      rationale: a.rationale,
      payload: a.action_payload,
      status: a.status,
      createdAt: a.created_at,
    })),
    recentRuns: runsRes.rows.map((r: any) => ({
      id: r.id,
      triggerSource: r.trigger_source,
      criticVerdict: r.critic_verdict,
      criticScore: Number(r.critic_score),
      criticNotes: r.critic_notes,
      strategistPlan: r.strategist_plan,
      finalPlan: r.final_plan,
      modelUsed: r.model_used,
      eventType: r.event_type,
      agentName: r.agent_name,
      severity: r.severity,
      createdAt: r.created_at,
    })),
    recentEvents: eventsRes.rows.map((e: any) => ({
      id: e.id,
      eventType: e.event_type,
      agentName: e.agent_name,
      severity: e.severity,
      payload: e.payload,
      status: e.status,
      createdAt: e.created_at,
    })),
    actionLogs: logsRes.rows.map((l: any) => ({
      id: l.id,
      actionType: l.action_type,
      riskLevel: Number(l.risk_level),
      status: l.status,
      verificationNote: l.verification_note,
      resultPayload: l.result_payload,
      createdAt: l.created_at,
    })),
  };
}

