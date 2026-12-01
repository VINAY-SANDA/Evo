/* ── Types for EVO Application ── */

// ── Auth ──
export interface User {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string;
  timezone?: string;
  aiTone?: 'rigorous' | 'balanced' | 'empathetic';
  aiContextEnabled?: boolean;
  createdAt?: string;
}

export type Milestone = GoalMilestone;

export interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
}

// ── Goals ──
export type GoalCategory = 'career' | 'education' | 'finance' | 'health' | 'personal' | 'business' | 'project' | 'other';
export type GoalStatus = 'active' | 'completed' | 'paused' | 'cancelled';

export interface Goal {
  id: string;
  userId: string;
  title: string;
  description: string;
  category: GoalCategory;
  targetValue: number;
  currentValue: number;
  unit: string;
  deadline: string;
  priority: Priority;
  status: GoalStatus;
  progress: number;
  createdAt: string;
  updatedAt: string;
}

export interface GoalMilestone {
  id: string;
  goalId: string;
  title: string;
  description?: string;
  orderIndex: number;
  status: 'pending' | 'completed';
  dueDate?: string;
  completedAt?: string;
}

// ── Tasks ──
export type TaskStatus = 'todo' | 'in_progress' | 'completed' | 'skipped' | 'cancelled';
export type Priority = 'low' | 'medium' | 'high' | 'urgent';

export interface Task {
  id: string;
  userId: string;
  title: string;
  description?: string;
  dueDate?: string;
  dueTime?: string;
  priority: Priority;
  status: TaskStatus;
  goalId?: string;
  projectId?: string;
  category?: string;
  estimatedMinutes?: number;
  isRecurring: boolean;
  recurrenceFrequency?: 'daily' | 'weekly' | 'weekdays' | 'monthly' | null;
  isAiGenerated: boolean;
  createdAt: string;
  updatedAt: string;
}

// ── Habits ──
export type HabitFrequency = 'daily' | 'weekly' | 'custom';

export interface Habit {
  id: string;
  userId: string;
  name: string;
  description?: string;
  icon: string;
  color: string;
  frequency: HabitFrequency;
  scheduleDays?: number[] | null;
  target: number;
  unit: string;
  currentStreak: number;
  longestStreak: number;
  active: boolean;
  completedToday: boolean;
  createdAt: string;
}

export interface HabitLog {
  id: string;
  habitId: string;
  date: string;
  completed: boolean;
  value?: number;
}

// ── Reminders ──
export type ReminderType = 'one_time' | 'daily' | 'weekly' | 'custom';

export interface Reminder {
  id: string;
  userId: string;
  title: string;
  description?: string;
  type: ReminderType;
  time: string;
  daysOfWeek?: number[];
  scheduledDate?: string | null;
  active: boolean;
  goalId?: string;
  taskId?: string;
  createdAt: string;
}

// ── Finance ──
export type ExpenseCategory = 'food' | 'travel' | 'shopping' | 'education' | 'bills' | 'entertainment' | 'health' | 'other';

export interface Expense {
  id: string;
  userId: string;
  amount: number;
  category: ExpenseCategory;
  date: string;
  description: string;
  notes?: string;
}

export interface Income {
  id: string;
  userId: string;
  amount: number;
  source: string;
  date: string;
  category: string;
  notes?: string;
}

export interface SavingsGoal {
  id: string;
  userId: string;
  title: string;
  targetAmount: number;
  currentAmount: number;
  deadline: string;
  progress: number;
  createdAt: string;
}

export interface FinanceBudget {
  id: string;
  category: string;
  month: string;
  limitAmount: number;
  alertPercent: number;
  spent: number;
}

export interface SavingsContribution {
  id: string;
  savingsGoalId: string;
  amount: number;
  date: string;
  note?: string;
}

export interface StudySession {
  id: string;
  subjectId: string;
  topicId?: string | null;
  durationMinutes: number;
  note?: string;
  studiedAt: string;
  subjectName?: string;
  topicName?: string;
}

export interface DiaryEntry {
  id: string;
  title: string;
  body: string;
  date: string;
  createdAt: string;
  updatedAt: string;
}

export interface MovieReview {
  id: string;
  title: string;
  year: number | null;
  rating: number;
  review: string;
  watchedAt: string;
  createdAt: string;
}

// ── Learning ──
export interface LearningSubject {
  id: string;
  userId: string;
  name: string;
  icon: string;
  color: string;
  progress: number;
  totalTopics: number;
  completedTopics: number;
  totalTimeMinutes: number;
}

export interface LearningTopic {
  id: string;
  subjectId: string;
  name: string;
  status: 'not_started' | 'in_progress' | 'completed';
  difficulty: 'easy' | 'medium' | 'hard';
  timeSpentMinutes: number;
  notes?: string;
  resourceUrl?: string;
  nextReviewDate?: string | null;
  lastReviewedAt?: string | null;
  reviewIntervalDays: number;
}

// ── Projects ──
export interface Project {
  id: string;
  userId: string;
  name: string;
  description?: string;
  status: 'active' | 'completed' | 'paused' | 'cancelled';
  priority: Priority;
  deadline?: string;
  progress: number;
  createdAt: string;
}

export interface ProjectMilestone {
  id: string;
  projectId: string;
  title: string;
  status: 'pending' | 'completed';
  orderIndex: number;
  completedAt?: string;
}

// ── Progress ──
export interface ProgressScore {
  category: string;
  score: number;
  change: number;
  icon: string;
  color: string;
}

// ── Reviews ──
export interface DailyReview {
  id: string;
  userId: string;
  date: string;
  completedTasks: number;
  totalTasks: number;
  completedHabits: number;
  totalHabits: number;
  score: number;
  aiSummary: string;
  whatWentWell: string[];
  whatWentWrong: string[];
  suggestions: string[];
}

export interface WeeklyReview {
  id: string;
  userId: string;
  weekStart: string;
  weekEnd: string;
  overallScore: number;
  categoryScores: ProgressScore[];
  biggestAchievement: string;
  biggestProblem: string;
  nextWeekPriorities: string[];
}

// ── Notifications ──
export type NotificationType = 'task_reminder' | 'habit_reminder' | 'goal_deadline' | 'savings_alert' | 'daily_review' | 'weekly_review' | 'ai_recommendation' | 'missed_task';

export interface Notification {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  scheduledAt: string;
  sentAt?: string;
  readAt?: string;
  status: 'pending' | 'sent' | 'read';
}

// ── AI ──
export interface AiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  actions?: AiAction[];
}

export interface AiAction {
  id: string;
  label: string;
  type: 'primary' | 'secondary';
  action: string;
}

// ── Memory ──
export type MemoryType = 'preference' | 'fact' | 'goal' | 'decision' | 'experience' | 'routine' | 'lesson' | 'note';

export interface Memory {
  id: string;
  userId: string;
  text: string;
  memoryType: MemoryType;
  importance: number;
  createdAt: string;
  updatedAt: string;
}

// ── Autonomous Intelligence & Critic ──
export interface AgentApproval {
  id: string;
  runId: string;
  riskLevel: number;
  actionType: string;
  title: string;
  rationale: string;
  payload: Record<string, unknown>;
  status: string;
  createdAt: string;
}

export interface AgentRun {
  id: string;
  triggerSource: string;
  criticVerdict: 'approved' | 'revised' | 'rejected';
  criticScore: number;
  criticNotes: string;
  strategistPlan: Record<string, unknown>;
  finalPlan: Record<string, unknown>;
  modelUsed?: string;
  eventType?: string;
  agentName?: string;
  severity?: string;
  createdAt: string;
}

export interface AgentEvent {
  id: string;
  eventType: string;
  agentName: string;
  severity: string;
  payload: Record<string, unknown>;
  status: string;
  createdAt: string;
}

export interface AgentActionLog {
  id: string;
  actionType: string;
  riskLevel: number;
  status: string;
  verificationNote?: string;
  resultPayload?: Record<string, unknown>;
  createdAt: string;
}

export interface AgentConfig {
  agentName: 'planning' | 'learning' | 'finance' | 'career';
  enabled: boolean;
  autonomyMode: 'auto' | 'balanced' | 'approval_only';
  quietStartHour: number;
  quietEndHour: number;
  updatedAt: string;
}

export interface AgentOverview {
  agentConfigs?: AgentConfig[];
  pendingApprovals: AgentApproval[];
  recentRuns: AgentRun[];
  recentEvents: AgentEvent[];
  actionLogs: AgentActionLog[];
}

export interface IntelligenceCycleResult {
  skipped?: boolean;
  reason?: string;
  signalsDetected: number;
  runId?: string;
  criticVerdict?: 'approved' | 'revised' | 'rejected';
  criticScore?: number;
  criticNotes?: string;
  notificationsCreated: number;
  approvalsQueued: number;
  autoActionsExecuted: number;
}

export interface MonthlySpendArchive {
  id: string;
  month: string;
  totalSpent: number;
  totalIncome: number;
  expenseCount: number;
  categoryBreakdown: Record<string, number>;
  archivedAt: string;
}
