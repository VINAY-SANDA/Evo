import { useState, useEffect, useCallback } from 'react';
import type { Notification, AgentOverview } from '../../types';
import {
  getNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  deleteNotification,
  getAgentOverview,
  runIntelligenceCycle,
  resolveAgentApproval,
  learnFromAgentOutcomes,
  updateAgentConfig,
} from '../../services/api';
import './NotificationsPage.css';

const typeIcons: Record<Notification['type'], string> = {
  task_reminder: '✅',
  habit_reminder: '🔥',
  savings_alert: '💰',
  weekly_review: '📝',
  ai_recommendation: '✨',
  goal_deadline: '🎯',
  daily_review: '☀️',
  missed_task: '⚠️',
};

type ActiveTab = 'alerts' | 'approvals' | 'critic' | 'agents';

export default function NotificationsPage() {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [overview, setOverview] = useState<AgentOverview>({
    pendingApprovals: [],
    recentRuns: [],
    recentEvents: [],
    actionLogs: [],
  });
  const [activeTab, setActiveTab] = useState<ActiveTab>('alerts');
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [runningCycle, setRunningCycle] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  }, []);

  const loadAll = useCallback(async () => {
    const [notifs, agentData] = await Promise.all([
      getNotifications(),
      getAgentOverview(),
    ]);
    setNotifications(notifs);
    setOverview(agentData);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const filtered = notifications.filter(n => {
    if (filter === 'unread') return n.status !== 'read';
    return true;
  });

  const markAllRead = async () => {
    setNotifications(prev => prev.map(n => ({ ...n, status: 'read' as const, readAt: new Date().toISOString() })));
    await markAllNotificationsAsRead();
    showToast('✓ All alerts marked as read');
  };

  const markRead = async (id: string) => {
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, status: 'read' as const, readAt: new Date().toISOString() } : n));
    await markNotificationAsRead(id);
  };

  const removeNotification = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setNotifications(prev => prev.filter(n => n.id !== id));
    await deleteNotification(id);
    showToast('Alert removed');
  };

  const handleRunCycle = async () => {
    setRunningCycle(true);
    try {
      const result = await runIntelligenceCycle({ triggerSource: 'manual', force: true });
      await loadAll();
      if (!result) {
        showToast('Could not complete intelligence check');
      } else if (result.signalsDetected === 0) {
        showToast('✓ All systems nominal — no new signals');
      } else {
        showToast(`✦ ${result.signalsDetected} signal(s) · Critic: ${result.criticVerdict} (${result.criticScore}/10)`);
        if (result.approvalsQueued > 0) setActiveTab('approvals');
      }
    } finally {
      setRunningCycle(false);
    }
  };

  const handleResolve = async (id: string, decision: 'approve' | 'reject') => {
    setResolvingId(id);
    try {
      const res = await resolveAgentApproval(id, decision);
      await loadAll();
      if (res) {
        showToast(decision === 'approve' ? `✓ Executed & verified: ${res.verificationNote}` : 'Proposal dismissed');
      }
    } finally {
      setResolvingId(null);
    }
  };

  const handleLearn = async () => {
    const res = await learnFromAgentOutcomes();
    if (res?.learned) {
      showToast(`🧠 Learned: ${res.lesson}`);
    } else {
      showToast('Need at least 2 resolved proposals to distill a new lesson');
    }
  };

  const unreadCount = notifications.filter(n => n.status !== 'read').length;
  const pendingCount = overview.pendingApprovals.length;

  return (
    <div className="notifications-page">
      {toastMessage && (
        <div className="toast-notification animate-fade-in-up">
          {toastMessage}
        </div>
      )}

      <div className="page-header flex items-center justify-between" style={{ flexWrap: 'wrap', gap: 'var(--space-4)' }}>
        <div>
          <h1 className="page-title">Intelligence &amp; Alert Center</h1>
          <p className="page-subtitle">Proactive signals, Strategist proposals, Critic verdicts, and verified actions</p>
        </div>
        <div className="flex items-center gap-3" style={{ flexWrap: 'wrap' }}>
          <button
            className="btn btn-primary btn-sm"
            onClick={handleRunCycle}
            disabled={runningCycle}
          >
            {runningCycle ? 'Analyzing…' : '✦ Run Intelligence Check'}
          </button>
          <button className="btn btn-secondary btn-sm" onClick={handleLearn}>
            🧠 Distill Lessons
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between" style={{ flexWrap: 'wrap', gap: 'var(--space-3)' }}>
        <div className="tabs">
          <button
            className={`tab ${activeTab === 'alerts' ? 'active' : ''}`}
            onClick={() => setActiveTab('alerts')}
          >
            Alerts ({unreadCount > 0 ? `${unreadCount} unread` : notifications.length})
          </button>
          <button
            className={`tab ${activeTab === 'approvals' ? 'active' : ''}`}
            onClick={() => setActiveTab('approvals')}
          >
            Pending Approvals ({pendingCount})
          </button>
          <button
            className={`tab ${activeTab === 'critic' ? 'active' : ''}`}
            onClick={() => setActiveTab('critic')}
          >
            Critic &amp; Runs ({overview.recentRuns.length})
          </button>
          <button
            className={`tab ${activeTab === 'agents' ? 'active' : ''}`}
            onClick={() => setActiveTab('agents')}
          >
            Agents ({(overview.agentConfigs || []).filter(a => a.enabled).length}/{(overview.agentConfigs || []).length || 4})
          </button>
        </div>

        {activeTab === 'alerts' && (
          <div className="flex items-center gap-3">
            <div className="tabs sm">
              <button
                className={`tab ${filter === 'all' ? 'active' : ''}`}
                onClick={() => setFilter('all')}
              >
                All ({notifications.length})
              </button>
              <button
                className={`tab ${filter === 'unread' ? 'active' : ''}`}
                onClick={() => setFilter('unread')}
              >
                Unread ({unreadCount})
              </button>
            </div>
            <button className="btn btn-secondary btn-sm" onClick={markAllRead}>
              Mark All Read
            </button>
          </div>
        )}
      </div>

      {activeTab === 'alerts' && (
        <div className="card notifications-card animate-fade-in-up">
          {filtered.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon">🔔</div>
              <div className="empty-state-title">All caught up</div>
              <p className="empty-state-text">Click &ldquo;Run Intelligence Check&rdquo; above to scan habits, learning reviews, budgets, and goals.</p>
            </div>
          ) : (
            <div className="notifications-list">
              {filtered.map(notif => {
                const isUnread = notif.status !== 'read';
                return (
                  <div
                    key={notif.id}
                    className={`notification-item ${isUnread ? 'unread' : ''}`}
                    onClick={() => markRead(notif.id)}
                  >
                    <span className="notification-icon">
                      {typeIcons[notif.type] || '🔔'}
                    </span>
                    <div className="notification-body">
                      <div className="notification-title-row">
                        <h4 className="notification-title">{notif.title}</h4>
                        <div className="flex items-center gap-2">
                          {isUnread && <span className="notification-dot" />}
                          <button
                            className="btn btn-ghost btn-sm"
                            onClick={e => removeNotification(e, notif.id)}
                            aria-label="Delete alert"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                      <p className="notification-desc" style={{ whiteSpace: 'pre-line' }}>{notif.body}</p>
                      <span className="notification-time">
                        {new Date(notif.scheduledAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === 'approvals' && (
        <div className="card notifications-card animate-fade-in-up">
          {overview.pendingApprovals.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon">🛡️</div>
              <div className="empty-state-title">No pending approvals</div>
              <p className="empty-state-text">Level 2 &amp; Level 3 agent proposals will appear here for your authorization before execution.</p>
            </div>
          ) : (
            <div className="notifications-list">
              {overview.pendingApprovals.map(item => (
                <div key={item.id} className="approval-item">
                  <div className="approval-header">
                    <div>
                      <span className={`badge ${item.riskLevel >= 3 ? 'badge-danger' : 'badge-warning'}`}>
                        Level {item.riskLevel} · {item.actionType.replace(/_/g, ' ')}
                      </span>
                      <h4 className="notification-title" style={{ marginTop: '6px' }}>{item.title}</h4>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        className="btn btn-primary btn-sm"
                        disabled={resolvingId === item.id}
                        onClick={() => handleResolve(item.id, 'approve')}
                      >
                        {resolvingId === item.id ? 'Executing…' : '✓ Approve & Execute'}
                      </button>
                      <button
                        className="btn btn-secondary btn-sm"
                        disabled={resolvingId === item.id}
                        onClick={() => handleResolve(item.id, 'reject')}
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                  <p className="notification-desc">{item.rationale}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'critic' && (
        <div className="critic-grid animate-fade-in-up">
          <div className="card notifications-card">
            <div className="card-header" style={{ padding: 'var(--space-4) var(--space-4) 0' }}>
              <h3 className="card-title">Critic Evaluations &amp; Agent Runs</h3>
            </div>
            {overview.recentRuns.length === 0 ? (
              <div className="empty-state">
                <p className="empty-state-text">No intelligence runs recorded yet.</p>
              </div>
            ) : (
              <div className="notifications-list">
                {overview.recentRuns.map(run => (
                  <div key={run.id} className="critic-run-item">
                    <div className="approval-header">
                      <div className="flex items-center gap-2" style={{ flexWrap: 'wrap' }}>
                        <span className={`badge ${
                          run.criticVerdict === 'approved' ? 'badge-success' :
                          run.criticVerdict === 'revised' ? 'badge-warning' : 'badge-danger'
                        }`}>
                          Critic: {run.criticVerdict} ({run.criticScore}/10)
                        </span>
                        {run.eventType && <span className="badge badge-neutral">{run.eventType.replace(/_/g, ' ')}</span>}
                        {run.modelUsed && <span className="notification-time">{run.modelUsed}</span>}
                      </div>
                      <span className="notification-time">
                        {new Date(run.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="notification-desc" style={{ marginTop: '6px' }}>{run.criticNotes}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card notifications-card">
            <div className="card-header" style={{ padding: 'var(--space-4) var(--space-4) 0' }}>
              <h3 className="card-title">Verified Action Audit Log</h3>
            </div>
            {overview.actionLogs.length === 0 ? (
              <div className="empty-state">
                <p className="empty-state-text">No autonomous actions executed yet.</p>
              </div>
            ) : (
              <div className="notifications-list">
                {overview.actionLogs.map(log => (
                  <div key={log.id} className="critic-run-item">
                    <div className="approval-header">
                      <span className={`badge ${log.status === 'verified' ? 'badge-success' : 'badge-danger'}`}>
                        {log.status} · {log.actionType.replace(/_/g, ' ')}
                      </span>
                      <span className="notification-time">
                        {new Date(log.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="notification-desc" style={{ marginTop: '6px' }}>{log.verificationNote}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card notifications-card" style={{ gridColumn: '1 / -1' }}>
            <div className="card-header" style={{ padding: 'var(--space-4) var(--space-4) 0' }}>
              <h3 className="card-title">Observed Signals ({overview.recentEvents.length})</h3>
            </div>
            {overview.recentEvents.length === 0 ? (
              <div className="empty-state">
                <p className="empty-state-text">No priority signals observed yet.</p>
              </div>
            ) : (
              <div className="notifications-list">
                {overview.recentEvents.map(ev => (
                  <div key={ev.id} className="critic-run-item">
                    <div className="approval-header">
                      <div className="flex items-center gap-2" style={{ flexWrap: 'wrap' }}>
                        <span className={`badge ${
                          ev.severity === 'critical' ? 'badge-danger' :
                          ev.severity === 'important' ? 'badge-warning' : 'badge-info'
                        }`}>
                          {ev.severity} · {ev.agentName}
                        </span>
                        <span className="badge badge-neutral">{ev.eventType.replace(/_/g, ' ')}</span>
                        <span className="notification-time">status: {ev.status}</span>
                      </div>
                      <span className="notification-time">
                        {new Date(ev.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'agents' && (
        <div className="card notifications-card animate-fade-in-up">
          <div className="card-header" style={{ padding: 'var(--space-4) var(--space-4) 0' }}>
            <h3 className="card-title">Specialist Agent Controls</h3>
          </div>
          <div className="notifications-list">
            {(overview.agentConfigs || []).map(agent => (
              <div key={agent.agentName} className="approval-item">
                <div className="approval-header">
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="notification-title" style={{ textTransform: 'capitalize' }}>{agent.agentName} Agent</h4>
                      <span className={`badge ${agent.enabled ? 'badge-success' : 'badge-neutral'}`}>
                        {agent.enabled ? 'Active' : 'Paused'}
                      </span>
                    </div>
                    <p className="notification-desc" style={{ marginTop: '4px' }}>
                      {agent.agentName === 'planning' && 'Monitors habit streaks at risk and overdue high-priority tasks.'}
                      {agent.agentName === 'learning' && 'Tracks spaced-repetition review dates and incomplete study topics.'}
                      {agent.agentName === 'finance' && 'Watches monthly category budgets and spending alert thresholds.'}
                      {agent.agentName === 'career' && 'Monitors active goals approaching deadlines with lagging progress.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={agent.autonomyMode}
                      aria-label={`${agent.agentName} autonomy mode`}
                      onChange={async e => {
                        const mode = e.target.value as 'auto' | 'balanced' | 'approval_only';
                        await updateAgentConfig(agent.agentName, { autonomyMode: mode });
                        await loadAll();
                        showToast(`Updated ${agent.agentName} mode to ${mode}`);
                      }}
                      style={{ padding: '6px 10px', fontSize: 'var(--text-xs)' }}
                    >
                      <option value="balanced">Balanced (Level 1 Auto)</option>
                      <option value="auto">Auto (Execute Verified)</option>
                      <option value="approval_only">Approval Only</option>
                    </select>
                    <button
                      className={`btn btn-sm ${agent.enabled ? 'btn-secondary' : 'btn-primary'}`}
                      onClick={async () => {
                        await updateAgentConfig(agent.agentName, { enabled: !agent.enabled });
                        await loadAll();
                        showToast(`${agent.agentName} agent ${agent.enabled ? 'paused' : 'resumed'}`);
                      }}
                    >
                      {agent.enabled ? 'Pause' : 'Resume'}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
