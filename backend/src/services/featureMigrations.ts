import { query } from '../db/connection.js';

/** Apply additive feature migrations so existing hosted databases need no manual reset. */
export async function ensureFeatureTables(): Promise<void> {
  await query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS ai_context_enabled BOOLEAN NOT NULL DEFAULT TRUE;
    ALTER TABLE tasks ADD COLUMN IF NOT EXISTS recurrence_frequency VARCHAR(16);
    ALTER TABLE tasks ADD COLUMN IF NOT EXISTS recurrence_series_id UUID;
    ALTER TABLE habits ADD COLUMN IF NOT EXISTS schedule_days INT[];
    CREATE UNIQUE INDEX IF NOT EXISTS tasks_recurrence_series_date_uq
      ON tasks (recurrence_series_id, due_date) WHERE recurrence_series_id IS NOT NULL;

    CREATE TABLE IF NOT EXISTS goal_check_ins (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      goal_id UUID NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
      value NUMERIC NOT NULL,
      note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    ALTER TABLE learning_topics ADD COLUMN IF NOT EXISTS notes TEXT;
    ALTER TABLE learning_topics ADD COLUMN IF NOT EXISTS resource_url TEXT;
    ALTER TABLE learning_topics ADD COLUMN IF NOT EXISTS next_review_date DATE;
    ALTER TABLE learning_topics ADD COLUMN IF NOT EXISTS last_reviewed_at DATE;
    ALTER TABLE learning_topics ADD COLUMN IF NOT EXISTS review_interval_days INT NOT NULL DEFAULT 3;

    CREATE TABLE IF NOT EXISTS finance_budgets (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category VARCHAR(64) NOT NULL,
      month DATE NOT NULL,
      limit_amount NUMERIC(12, 2) NOT NULL CHECK (limit_amount > 0),
      alert_percent INT NOT NULL DEFAULT 80 CHECK (alert_percent BETWEEN 1 AND 100),
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (user_id, category, month)
    );

    CREATE TABLE IF NOT EXISTS savings_contributions (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      savings_goal_id UUID NOT NULL REFERENCES savings_goals(id) ON DELETE CASCADE,
      amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
      date DATE NOT NULL DEFAULT CURRENT_DATE,
      note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS learning_study_sessions (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject_id UUID NOT NULL REFERENCES learning_subjects(id) ON DELETE CASCADE,
      topic_id UUID REFERENCES learning_topics(id) ON DELETE SET NULL,
      duration_minutes INT NOT NULL CHECK (duration_minutes > 0),
      note TEXT,
      studied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS diary_entries (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title VARCHAR(160) NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS movie_reviews (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title VARCHAR(200) NOT NULL,
      release_year INT,
      rating INT NOT NULL CHECK (rating BETWEEN 1 AND 5),
      review TEXT NOT NULL DEFAULT '',
      watched_at DATE NOT NULL DEFAULT CURRENT_DATE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    ALTER TABLE reminders ADD COLUMN IF NOT EXISTS scheduled_date DATE;

    CREATE TABLE IF NOT EXISTS agent_events (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      event_key VARCHAR(160) NOT NULL,
      event_type VARCHAR(64) NOT NULL,
      agent_name VARCHAR(32) NOT NULL,
      severity VARCHAR(16) NOT NULL DEFAULT 'important',
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      status VARCHAR(24) NOT NULL DEFAULT 'detected',
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (user_id, event_key)
    );

    CREATE TABLE IF NOT EXISTS agent_runs (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      event_id UUID REFERENCES agent_events(id) ON DELETE SET NULL,
      trigger_source VARCHAR(32) NOT NULL DEFAULT 'manual',
      strategist_plan JSONB NOT NULL DEFAULT '{}'::jsonb,
      critic_verdict VARCHAR(24) NOT NULL DEFAULT 'approved',
      critic_score INT NOT NULL DEFAULT 7,
      critic_notes TEXT NOT NULL DEFAULT '',
      final_plan JSONB NOT NULL DEFAULT '{}'::jsonb,
      model_used VARCHAR(64),
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS agent_approvals (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      run_id UUID REFERENCES agent_runs(id) ON DELETE CASCADE,
      risk_level INT NOT NULL DEFAULT 2,
      action_type VARCHAR(64) NOT NULL,
      title VARCHAR(255) NOT NULL,
      rationale TEXT NOT NULL DEFAULT '',
      action_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      status VARCHAR(24) NOT NULL DEFAULT 'pending',
      outcome_status VARCHAR(24) NOT NULL DEFAULT 'pending',
      resolved_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS agent_action_logs (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      run_id UUID REFERENCES agent_runs(id) ON DELETE SET NULL,
      approval_id UUID REFERENCES agent_approvals(id) ON DELETE SET NULL,
      action_type VARCHAR(64) NOT NULL,
      risk_level INT NOT NULL DEFAULT 1,
      status VARCHAR(24) NOT NULL DEFAULT 'verified',
      verification_note TEXT,
      result_payload JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS agent_configs (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      agent_name VARCHAR(32) NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      autonomy_mode VARCHAR(24) NOT NULL DEFAULT 'balanced',
      quiet_start_hour INT NOT NULL DEFAULT 23,
      quiet_end_hour INT NOT NULL DEFAULT 7,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (user_id, agent_name)
    );

    CREATE TABLE IF NOT EXISTS monthly_spend_archives (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      month VARCHAR(7) NOT NULL,
      total_spent NUMERIC(12, 2) NOT NULL DEFAULT 0,
      total_income NUMERIC(12, 2) NOT NULL DEFAULT 0,
      expense_count INT NOT NULL DEFAULT 0,
      category_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
      archived_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (user_id, month)
    );
  `);
}
