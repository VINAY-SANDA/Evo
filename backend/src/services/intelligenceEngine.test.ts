import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDeterministicCritic,
  buildDeterministicPlan,
  classifyRiskLevel,
  type ObservedSignal,
} from './intelligenceEngine.js';

describe('EVO Intelligence Engine — Policy Gate & Critic Guardrails', () => {
  const sampleSignals: ObservedSignal[] = [
    {
      id: 'sig-1',
      eventKey: 'learning_review_due:top-1:2026-11-27',
      eventType: 'learning_review_due',
      agentName: 'learning',
      severity: 'important',
      payload: {
        topicId: 'top-1',
        topicName: 'Dynamic Programming',
        subjectId: 'sub-1',
        subjectName: 'DSA',
      },
    },
    {
      id: 'sig-2',
      eventKey: 'habit_streak_risk:hab-1:2026-11-27',
      eventType: 'habit_streak_risk',
      agentName: 'planning',
      severity: 'critical',
      payload: {
        habitId: 'hab-1',
        name: 'Java Practice',
        currentStreak: 9,
      },
    },
  ];

  it('classifies reminders as Level 1 and tasks/reschedules as Level 2', () => {
    assert.equal(classifyRiskLevel({ type: 'create_reminder', title: 'R', rationale: '', payload: {} }), 1);
    assert.equal(classifyRiskLevel({ type: 'create_task', title: 'T', rationale: '', payload: {} }), 2);
    assert.equal(classifyRiskLevel({ type: 'reschedule_task', title: 'M', rationale: '', payload: {} }), 2);
  });

  it('builds deterministic plan actions for learning and habit signals', () => {
    const plan = buildDeterministicPlan(sampleSignals, '2026-11-27');
    assert.equal(plan.strategies.length, 1);
    assert.equal(plan.strategies[0].actions.length, 2);
    assert.equal(plan.strategies[0].actions[0].type, 'create_task');
    assert.equal(plan.strategies[0].actions[1].type, 'create_reminder');
  });

  it('approves plan when daily workload is light', () => {
    const plan = buildDeterministicPlan(sampleSignals, '2026-11-27');
    const critic = buildDeterministicCritic(sampleSignals, plan, 2, 60);
    assert.equal(critic.verdict, 'approved');
    assert.equal(critic.score, 8);
    assert.equal(critic.approvedActions.length, 2);
  });

  it('revises plan and drops new tasks when today workload is overloaded', () => {
    const plan = buildDeterministicPlan(sampleSignals, '2026-11-27');
    const critic = buildDeterministicCritic(sampleSignals, plan, 7, 260);
    assert.equal(critic.verdict, 'revised');
    assert.equal(critic.score, 7);
    assert.ok(critic.approvedActions.every(a => a.type !== 'create_task'));
  });
});

