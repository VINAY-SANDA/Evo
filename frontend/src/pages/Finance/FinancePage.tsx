import { useEffect, useState } from 'react';
import type { Expense, ExpenseCategory, Income, SavingsGoal, FinanceBudget, SavingsContribution, MonthlySpendArchive } from '../../types';
import { addExpense, addIncome, addSavingsGoal, addSavingsContribution, archiveAndResetMonth, getSavingsContributions, updateSavingsContribution, updateExpense, updateIncome, updateSavingsGoal, deleteExpense, deleteIncome, deleteSavingsGoal, deleteFinanceBudget, getFinanceBudgets, getFinanceSummary, saveFinanceBudget } from '../../services/api';
import './FinancePage.css';

type FinanceTab = 'overview' | 'expenses' | 'income' | 'savings' | 'budgets' | 'history';
type FinanceModal = 'expense' | 'income' | 'savings' | null;

const categoryEmojis: Record<ExpenseCategory, string> = {
  food: '🍔', travel: '🚗', shopping: '🛍️', education: '📚',
  bills: '📄', entertainment: '🎬', health: '💊', other: '📌',
};

const categoryColors: Record<ExpenseCategory, string> = {
  food: '#E53935', travel: '#4D94FF', shopping: '#0066FF', education: '#00C853',
  bills: '#808080', entertainment: '#0052CC', health: '#35D977', other: '#CCCCCC',
};

const today = () => new Date().toISOString().slice(0, 10);

export default function FinancePage() {
  const [tab, setTab] = useState<FinanceTab>('overview');
  const [modal, setModal] = useState<FinanceModal>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [incomes, setIncomes] = useState<Income[]>([]);
  const [savingsGoals, setSavingsGoals] = useState<SavingsGoal[]>([]);
  const [totalIncome, setTotalIncome] = useState(0);
  const [budgets, setBudgets] = useState<FinanceBudget[]>([]);
  const [budgetMonth, setBudgetMonth] = useState(today().slice(0, 7));
  const [budgetCategory, setBudgetCategory] = useState<ExpenseCategory>('food');
  const [budgetLimit, setBudgetLimit] = useState('');
  const [editingBudgetId, setEditingBudgetId] = useState<string | null>(null);
  const [quickEntry, setQuickEntry] = useState('');
  const [quickEntryType, setQuickEntryType] = useState<'expense' | 'income'>('expense');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [contributions, setContributions] = useState<Record<string, SavingsContribution[]>>({});
  const [monthlyArchives, setMonthlyArchives] = useState<MonthlySpendArchive[]>([]);
  const [resettingMonth, setResettingMonth] = useState(false);

  const [expenseForm, setExpenseForm] = useState({ amount: '', category: 'food' as ExpenseCategory, description: '', date: today() });
  const [incomeForm, setIncomeForm] = useState({ amount: '', source: '', category: 'General', date: today() });
  const [savingsForm, setSavingsForm] = useState({ title: '', targetAmount: '', currentAmount: '0', deadline: '' });

  useEffect(() => {
    getFinanceSummary().then(async result => {
      if (!result) return;
      setExpenses(result.expenses);
      setIncomes(result.income);
      setSavingsGoals(result.savingsGoals);
      setTotalIncome(result.totalIncome);
      setMonthlyArchives(result.monthlyArchives || []);
      const entries = await Promise.all(result.savingsGoals.map(async goal => [goal.id, await getSavingsContributions(goal.id)] as const));
      setContributions(Object.fromEntries(entries));
    });
  }, []);

  useEffect(() => { getFinanceBudgets(budgetMonth).then(setBudgets); }, [budgetMonth]);

  const showToast = (message: string) => {
    setToastMessage(message);
    window.setTimeout(() => setToastMessage(null), 3000);
  };

  const openCreateModal = (nextModal: Exclude<FinanceModal, null>) => {
    setEditingId(null);
    setModal(nextModal);
  };

  const editExpense = (expense: Expense) => {
    setEditingId(expense.id);
    setExpenseForm({ amount: String(expense.amount), category: expense.category, description: expense.description, date: expense.date.slice(0, 10) });
    setModal('expense');
  };

  const editIncome = (income: Income) => {
    setEditingId(income.id);
    setIncomeForm({ amount: String(income.amount), source: income.source, category: income.category || 'General', date: income.date.slice(0, 10) });
    setModal('income');
  };

  const editSavingsGoal = (goal: SavingsGoal) => {
    setEditingId(goal.id);
    setSavingsForm({ title: goal.title, targetAmount: String(goal.targetAmount), currentAmount: String(goal.currentAmount), deadline: goal.deadline.slice(0, 10) });
    setModal('savings');
  };

  const currentMonth = today().slice(0, 7);
  const nowDate = new Date();
  const dayOffset = (nowDate.getDay() + 6) % 7; // Monday = 0
  const weekStartDate = new Date(nowDate);
  weekStartDate.setDate(nowDate.getDate() - dayOffset);
  const weekStartKey = weekStartDate.toISOString().slice(0, 10);

  const weeklyExpenses = expenses.filter(e => e.date >= weekStartKey);
  const weeklySpend = weeklyExpenses.reduce((sum, e) => sum + Number(e.amount), 0);
  const monthlyExpensesList = expenses.filter(e => e.date?.startsWith(currentMonth));
  const monthlySpend = monthlyExpensesList.reduce((sum, e) => sum + Number(e.amount), 0);

  const totalExpenses = expenses.reduce((sum, expense) => sum + Number(expense.amount), 0);
  const netSavings = totalIncome - totalExpenses;
  const savingsRate = totalIncome > 0 ? Math.round((netSavings / totalIncome) * 100) : 0;
  const expenseByCategory = monthlyExpensesList.reduce((totals, expense) => {
    totals[expense.category] = (totals[expense.category] || 0) + Number(expense.amount);
    return totals;
  }, {} as Partial<Record<ExpenseCategory, number>>);

  const handleArchiveAndResetMonth = async (monthToReset = currentMonth) => {
    if (resettingMonth) return;
    if (!window.confirm(`Store ${monthToReset} spend data into Monthly History and reset active expenses for ${monthToReset} to ₹0?`)) return;
    setResettingMonth(true);
    const res = await archiveAndResetMonth(monthToReset, true);
    setResettingMonth(false);
    if (!res) {
      showToast('Could not archive and reset month. Please try again.');
      return;
    }
    setExpenses(current => current.filter(e => !e.date?.startsWith(monthToReset)));
    setMonthlyArchives(current => [res.archive, ...current.filter(a => a.month !== res.archive.month)]);
    showToast(`✓ Stored ${monthToReset} (₹${res.archive.totalSpent.toLocaleString()}) and reset active month.`);
  };

  const saveExpense = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const values = {
      amount: Number(expenseForm.amount),
      category: expenseForm.category,
      description: expenseForm.description.trim() || expenseForm.category,
      date: expenseForm.date,
    };
    const created = editingId ? await updateExpense(editingId, values) : await addExpense(values);
    setSaving(false);
    if (!created) {
      showToast('Expense was not saved. Please try again.');
      return;
    }
    setExpenses(current => editingId ? current.map(item => item.id === editingId ? created : item) : [created, ...current]);
    setModal(null);
    setEditingId(null);
    setExpenseForm({ amount: '', category: 'food', description: '', date: today() });
    showToast(`${editingId ? 'Expense updated' : 'Expense saved'}: ₹${Number(created.amount).toLocaleString()}.`);
  };

  const saveIncome = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const values = {
      amount: Number(incomeForm.amount),
      source: incomeForm.source.trim(),
      category: incomeForm.category.trim() || 'General',
      date: incomeForm.date,
    };
    const created = editingId ? await updateIncome(editingId, values) : await addIncome(values);
    setSaving(false);
    if (!created) {
      showToast('Income was not saved. Please try again.');
      return;
    }
    setIncomes(current => editingId ? current.map(item => item.id === editingId ? created : item) : [created, ...current]);
    setTotalIncome(current => current + Number(created.amount) - (editingId ? Number(incomes.find(item => item.id === editingId)?.amount || 0) : 0));
    setModal(null);
    setEditingId(null);
    setIncomeForm({ amount: '', source: '', category: 'General', date: today() });
    showToast(`${editingId ? 'Income updated' : 'Income saved'}: ₹${Number(created.amount).toLocaleString()}.`);
  };

  const saveSavingsGoal = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const values = {
      title: savingsForm.title.trim(),
      targetAmount: Number(savingsForm.targetAmount),
      currentAmount: Number(savingsForm.currentAmount) || 0,
      deadline: savingsForm.deadline,
    };
    const created = editingId ? await updateSavingsGoal(editingId, values) : await addSavingsGoal(values);
    setSaving(false);
    if (!created) {
      showToast('Savings goal was not saved. Please try again.');
      return;
    }
    setSavingsGoals(current => editingId ? current.map(item => item.id === editingId ? created : item) : [...current, created]);
    setModal(null);
    setEditingId(null);
    setSavingsForm({ title: '', targetAmount: '', currentAmount: '0', deadline: '' });
    showToast(editingId ? `Savings goal “${created.title}” updated.` : `Savings goal “${created.title}” added.`);
  };

  const removeExpense = async (expense: Expense) => {
    if (!window.confirm(`Delete the expense “${expense.description}” (₹${Number(expense.amount).toLocaleString()})?`)) return;
    const deleted = await deleteExpense(expense.id);
    if (!deleted) {
      showToast('Expense could not be deleted. Please try again.');
      return;
    }
    setExpenses(current => current.filter(item => item.id !== expense.id));
    showToast('Expense deleted.');
  };

  const removeIncome = async (income: Income) => {
    if (!window.confirm(`Delete the income entry “${income.source}” (₹${Number(income.amount).toLocaleString()})?`)) return;
    const deleted = await deleteIncome(income.id);
    if (!deleted) {
      showToast('Income could not be deleted. Please try again.');
      return;
    }
    setIncomes(current => current.filter(item => item.id !== income.id));
    setTotalIncome(current => Math.max(0, current - Number(income.amount)));
    showToast('Income deleted.');
  };

  const removeSavingsGoal = async (goal: SavingsGoal) => {
    if (!window.confirm(`Delete the savings goal “${goal.title}”?`)) return;
    const deleted = await deleteSavingsGoal(goal.id);
    if (!deleted) {
      showToast('Savings goal could not be deleted. Please try again.');
      return;
    }
    setSavingsGoals(current => current.filter(item => item.id !== goal.id));
    showToast('Savings goal deleted.');
  };

  const recordSavingsContribution = async (goal: SavingsGoal) => {
    const raw = window.prompt(`How much did you add to “${goal.title}”? (₹)`);
    if (raw === null) return;
    const amount = Number(raw);
    if (!Number.isFinite(amount) || amount <= 0) { showToast('Enter an amount greater than zero.'); return; }
    try {
      const saved = await addSavingsContribution(goal.id, { amount, date: today() });
      setSavingsGoals(current => current.map(item => item.id === goal.id ? { ...item, currentAmount: saved.currentAmount } : item));
      setContributions(current => ({ ...current, [goal.id]: [saved, ...(current[goal.id] || [])] }));
      showToast(`₹${amount.toLocaleString()} added to ${goal.title}.`);
    } catch (error) { showToast(error instanceof Error ? error.message : 'Contribution could not be saved.'); }
  };

  const editSavingsContribution = async (goal: SavingsGoal, contribution: SavingsContribution) => {
    const raw = window.prompt('Contribution amount (₹)', String(contribution.amount));
    if (raw === null) return;
    const amount = Number(raw);
    if (!Number.isFinite(amount) || amount <= 0) { showToast('Enter an amount greater than zero.'); return; }
    const note = window.prompt('Note', contribution.note || '');
    if (note === null) return;
    const saved = await updateSavingsContribution(goal.id, contribution.id, { amount, note });
    if (!saved) { showToast('Contribution could not be updated. Please try again.'); return; }
    setSavingsGoals(current => current.map(item => item.id === goal.id ? { ...item, currentAmount: saved.currentAmount } : item));
    setContributions(current => ({ ...current, [goal.id]: (current[goal.id] || []).map(item => item.id === contribution.id ? saved : item) }));
    showToast('Savings contribution updated.');
  };

  const submitBudget = async (event: React.FormEvent) => {
    event.preventDefault();
    const saved = await saveFinanceBudget({ category: budgetCategory, month: budgetMonth, limitAmount: Number(budgetLimit), alertPercent: 80 });
    if (!saved) { showToast('Budget could not be saved. Please try again.'); return; }
    setBudgets(current => [...current.filter(item => item.category !== saved.category), { ...saved, spent: current.find(item => item.category === saved.category)?.spent || 0 }]);
    setBudgetLimit('');
    setEditingBudgetId(null);
    showToast(`${saved.category} budget saved for ${budgetMonth}.`);
  };

  const captureQuickEntry = async (event: React.FormEvent) => {
    event.preventDefault();
    const match = quickEntry.match(/(?:₹|rs\.?\s*)?([\d,]+(?:\.\d{1,2})?)/i);
    if (!match) { showToast('Include an amount, for example “₹250 lunch”.'); return; }
    const amount = Number(match[1].replaceAll(',', ''));
    const description = quickEntry.replace(match[0], '').replace(/\b(spent|spend|paid|bought|expense|earned|income|received|from|on)\b/gi, '').trim() || (quickEntryType === 'expense' ? 'Quick expense' : 'Quick income');
    if (quickEntryType === 'expense') {
      const created = await addExpense({ amount, description, category: 'other', date: today() });
      if (!created) { showToast('Expense could not be recorded.'); return; }
      setExpenses(current => [created, ...current]);
      showToast(`Expense recorded: ₹${amount.toLocaleString()} for ${description}.`);
    } else {
      const created = await addIncome({ amount, source: description, category: 'General', date: today() });
      if (!created) { showToast('Income could not be recorded.'); return; }
      setIncomes(current => [created, ...current]);
      setTotalIncome(current => current + amount);
      showToast(`Income recorded: ₹${amount.toLocaleString()} from ${description}.`);
    }
    setQuickEntry('');
  };

  const removeBudget = async (budget: FinanceBudget) => {
    if (!window.confirm(`Delete the ${budget.category} budget for ${budget.month}?`)) return;
    if (!await deleteFinanceBudget(budget.id)) { showToast('Budget could not be deleted.'); return; }
    setBudgets(current => current.filter(item => item.id !== budget.id));
    showToast('Budget deleted.');
  };

  const primaryAction = tab === 'income'
    ? { label: '+ Add Income', action: 'income' as const }
    : tab === 'savings'
      ? { label: '+ Add Savings Goal', action: 'savings' as const }
      : { label: '+ Add Expense', action: 'expense' as const };

  return (
    <div className="finance-page">
      {toastMessage && <div className="toast-notification animate-fade-in-up" role="status">{toastMessage}</div>}

      <div className="page-header flex items-center justify-between">
        <div>
          <h1 className="page-title">Money & Savings</h1>
          <p className="page-subtitle">Track what comes in, what goes out, and what you’re building toward.</p>
        </div>
        <button className="btn btn-primary" onClick={() => openCreateModal(primaryAction.action)}>
          {primaryAction.label}
        </button>
      </div>

      <div className="finance-metrics-grid">
        <div className="card metric-card">
          <div className="metric-header"><span className="metric-icon red">📅</span><span className="metric-label">Weekly Spend</span></div>
          <div className="metric-value">₹{weeklySpend.toLocaleString()}</div>
          <span className="metric-change">{weeklyExpenses.length} entries this week</span>
        </div>
        <div className="card metric-card">
          <div className="metric-header"><span className="metric-icon purple">📆</span><span className="metric-label">Monthly Spend ({currentMonth})</span></div>
          <div className="metric-value">₹{monthlySpend.toLocaleString()}</div>
          <span className="metric-change">{monthlyExpensesList.length} entries this month</span>
        </div>
        <div className="card metric-card">
          <div className="metric-header" style={{ justifyContent: 'space-between', width: '100%' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
              <span className="metric-icon green">💵</span>
              <span className="metric-label">Total Income</span>
            </div>
            <button
              className="btn btn-secondary sm"
              onClick={() => incomes.length > 0 ? editIncome(incomes[0]) : openCreateModal('income')}
            >
              {incomes.length > 0 ? 'Edit' : '+ Add'}
            </button>
          </div>
          <div className="metric-value">₹{totalIncome.toLocaleString()}</div>
          <span className="metric-change positive" style={{ cursor: 'pointer' }} onClick={() => setTab('income')}>
            {incomes.length} income entries · Manage →
          </span>
        </div>
        <div className="card metric-card">
          <div className="metric-header"><span className="metric-icon green">🛡️</span><span className="metric-label">Net Savings</span></div>
          <div className="metric-value">₹{netSavings.toLocaleString()}</div>
          <span className={`metric-change ${netSavings >= 0 ? 'positive' : 'negative'}`}>{savingsRate}% savings rate</span>
        </div>
      </div>

      <form className="card finance-quick-capture" onSubmit={captureQuickEntry}>
        <div><strong>Quick capture</strong><p className="finance-empty">Write a short note such as “spent ₹250 on lunch”.</p></div>
        <select className="form-input" aria-label="Entry type" value={quickEntryType} onChange={event => setQuickEntryType(event.target.value as 'expense' | 'income')}><option value="expense">Expense</option><option value="income">Income</option></select>
        <input className="form-input" aria-label="Quick finance entry" placeholder="₹250 lunch" value={quickEntry} onChange={event => setQuickEntry(event.target.value)} />
        <button className="btn btn-secondary" type="submit">Add entry</button>
      </form>

      <div className="filter-pill-group finance-tabs" role="tablist" aria-label="Finance sections">
        {(['overview', 'expenses', 'income', 'savings', 'budgets', 'history'] as const).map(section => (
          <button
            key={section}
            className={`filter-pill ${tab === section ? 'active' : ''}`}
            role="tab"
            aria-selected={tab === section}
            onClick={() => setTab(section)}
          >
            {section === 'history' ? 'Monthly History' : section[0].toUpperCase() + section.slice(1)}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="finance-overview-grid">
          <div className="card">
            <div className="card-header"><h2 className="card-title">This Month by Category ({currentMonth})</h2></div>
            <div className="category-breakdown-list">
              {Object.entries(expenseByCategory).length === 0 ? (
                <p className="finance-empty">No expenses this month yet. Add one to start tracking.</p>
              ) : Object.entries(expenseByCategory).map(([category, amount]) => {
                const key = category as ExpenseCategory;
                const percent = monthlySpend > 0 ? Math.round(((amount || 0) / monthlySpend) * 100) : 0;
                return (
                  <div key={category} className="category-row">
                    <div className="category-row-header">
                      <span className="category-row-title">{categoryEmojis[key] || '📌'} {category}</span>
                      <span className="category-row-amount">₹{(amount || 0).toLocaleString()} · {percent}%</span>
                    </div>
                    <div className="progress-bar sm"><div className="progress-bar-fill animated" style={{ width: `${percent}%`, background: categoryColors[key] || 'var(--evo-primary)' }} /></div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="card">
            <div className="card-header">
              <h2 className="card-title">Recent Expenses</h2>
              <button className="btn btn-secondary sm" onClick={() => setTab('expenses')}>View all →</button>
            </div>
            <FinanceRows expenses={expenses.slice(0, 5)} onEdit={editExpense} onDelete={removeExpense} />
          </div>
          <div className="card" style={{ gridColumn: '1 / -1' }}>
            <div className="card-header">
              <h2 className="card-title">Recent Income</h2>
              <div className="flex items-center gap-2">
                <button className="btn btn-primary sm" onClick={() => openCreateModal('income')}>+ Add Income</button>
                <button className="btn btn-secondary sm" onClick={() => setTab('income')}>View all →</button>
              </div>
            </div>
            {incomes.length === 0 ? <p className="finance-empty">No income yet. Click &ldquo;+ Add Income&rdquo; to record one.</p> : (
              <div className="finance-table">
                {incomes.slice(0, 5).map(income => (
                  <div key={income.id} className="finance-row">
                    <span className="finance-row-icon income-icon">💵</span>
                    <div className="finance-row-info">
                      <span className="finance-row-desc">{income.source}</span>
                      <span className="finance-row-date">{new Date(income.date).toLocaleDateString('en-IN')} · {income.category}</span>
                    </div>
                    <span className="finance-row-amount income">+₹{Number(income.amount).toLocaleString()}</span>
                    <button className="btn btn-secondary sm" onClick={() => editIncome(income)}>Edit</button>
                    <button className="finance-delete-button" onClick={() => void removeIncome(income)} aria-label={`Delete income ${income.source}`} title="Delete income">Delete</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'expenses' && (
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Expenses</h2>
            <button className="btn btn-primary sm" onClick={() => openCreateModal('expense')}>+ Add Expense</button>
          </div>
          <FinanceRows expenses={expenses} onEdit={editExpense} onDelete={removeExpense} />
        </div>
      )}

      {tab === 'income' && (
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Income</h2>
            <button className="btn btn-primary sm" onClick={() => openCreateModal('income')}>+ Add Income</button>
          </div>
          {incomes.length === 0 ? <p className="finance-empty">No income yet. Add a source to see it here.</p> : (
            <div className="finance-table">
              {incomes.map(income => (
                <div key={income.id} className="finance-row">
                  <span className="finance-row-icon income-icon">💵</span>
                  <div className="finance-row-info">
                    <span className="finance-row-desc">{income.source}</span>
                    <span className="finance-row-date">{new Date(income.date).toLocaleDateString('en-IN')} · {income.category}</span>
                  </div>
                  <span className="finance-row-amount income">+₹{Number(income.amount).toLocaleString()}</span>
                  <button className="btn btn-secondary sm" onClick={() => editIncome(income)}>Edit</button>
                  <button className="finance-delete-button" onClick={() => void removeIncome(income)} aria-label={`Delete income ${income.source}`} title="Delete income">Delete</button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'savings' && (
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Savings Goals</h2>
            <button className="btn btn-primary sm" onClick={() => openCreateModal('savings')}>+ Add Savings Goal</button>
          </div>
          {savingsGoals.length === 0 ? <p className="finance-empty">No savings goals yet. Set a target to start building toward it.</p> : (
            <div className="savings-goals-list">
              {savingsGoals.map(goal => {
                const current = Number(goal.currentAmount) || 0;
                const target = Number(goal.targetAmount) || 0;
                const remaining = Math.max(0, target - current);
                const progress = target ? Math.min(100, Math.round((current / target) * 100)) : 0;
                const daysLeft = Math.max(0, Math.ceil((new Date(`${goal.deadline}T00:00:00`).getTime() - Date.now()) / 86400000));
                return (
                  <div key={goal.id} className="savings-detail-card card">
                    <div className="savings-goal-header">
                      <h3 className="savings-goal-name">{goal.title}</h3>
                      <div className="savings-goal-actions">
                        <span className="savings-goal-percent">{progress}%</span>
                        <button className="btn btn-secondary sm" onClick={() => void recordSavingsContribution(goal)}>+ Add contribution</button>
                        <button className="btn btn-secondary sm" onClick={() => editSavingsGoal(goal)}>Edit</button>
                        <button className="finance-delete-button" onClick={() => void removeSavingsGoal(goal)} aria-label={`Delete savings goal ${goal.title}`} title="Delete savings goal">Delete</button>
                      </div>
                    </div>
                    <div className="savings-detail-amounts">
                      <span className="savings-current">₹{current.toLocaleString()}</span>
                      <span className="savings-target">of ₹{target.toLocaleString()}</span>
                    </div>
                    <div className="progress-bar lg"><div className="progress-bar-fill green animated" style={{ width: `${progress}%` }} /></div>
                    <div className="savings-breakdown">
                      <div className="savings-breakdown-item"><span className="savings-breakdown-label">Left to save</span><span className="savings-breakdown-value">₹{remaining.toLocaleString()}</span></div>
                      <div className="savings-breakdown-item"><span className="savings-breakdown-label">Target date</span><span className="savings-breakdown-value">{new Date(`${goal.deadline}T00:00:00`).toLocaleDateString('en-IN')}</span></div>
                      <div className="savings-breakdown-item"><span className="savings-breakdown-label">Days left</span><span className="savings-breakdown-value">{daysLeft}</span></div>
                    </div>
                    {(contributions[goal.id] || []).length > 0 && <div className="savings-breakdown"><strong>Contributions</strong>{contributions[goal.id].slice(0, 5).map(contribution => <div key={contribution.id} className="budget-row-footer"><span>₹{Number(contribution.amount).toLocaleString()} · {contribution.date}{contribution.note ? ` · ${contribution.note}` : ''}</span><button className="btn btn-secondary sm" onClick={() => void editSavingsContribution(goal, contribution)}>Edit</button></div>)}</div>}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'budgets' && (
        <div className="finance-overview-grid">
          <section className="card">
            <div className="card-header"><div><h2 className="card-title">Monthly budgets</h2><p className="finance-empty">Set category limits and get a clear warning at 80%.</p></div>
              <label className="form-label">Month <input className="form-input" type="month" value={budgetMonth} onChange={event => setBudgetMonth(event.target.value)} /></label>
            </div>
            <form onSubmit={submitBudget} className="budget-create-row">
              <select className="form-input" aria-label="Budget category" value={budgetCategory} onChange={event => setBudgetCategory(event.target.value as ExpenseCategory)}>
                {Object.keys(categoryEmojis).map(category => <option key={category} value={category}>{categoryEmojis[category as ExpenseCategory]} {category}</option>)}
              </select>
              <input className="form-input" type="number" min="1" step="0.01" placeholder="Monthly limit (₹)" value={budgetLimit} onChange={event => setBudgetLimit(event.target.value)} required />
              <button className="btn btn-primary" type="submit">{editingBudgetId ? 'Update budget' : 'Save budget'}</button>
            </form>
            <div className="budget-list">
              {budgets.length === 0 ? <p className="finance-empty">No limits set for this month yet.</p> : budgets.map(budget => {
                const percent = Math.min(100, Math.round((Number(budget.spent) / Number(budget.limitAmount)) * 100));
                const reached = Number(budget.spent) >= Number(budget.limitAmount) * Number(budget.alertPercent) / 100;
                return <div className="budget-row" key={budget.id}>
                  <div className="category-row-header"><strong>{categoryEmojis[budget.category as ExpenseCategory] || '📌'} {budget.category}</strong><span>₹{Number(budget.spent).toLocaleString()} / ₹{Number(budget.limitAmount).toLocaleString()}</span></div>
                  <div className="progress-bar sm"><div className="progress-bar-fill animated" style={{ width: `${percent}%`, background: reached ? 'var(--evo-danger)' : 'var(--evo-primary)' }} /></div>
                  <div className="budget-row-footer"><span className={reached ? 'budget-alert' : ''}>{reached ? 'Budget alert: spending reached your warning threshold.' : `${Math.max(0, Number(budget.limitAmount) - Number(budget.spent)).toLocaleString()} left`}</span><button className="btn btn-secondary sm" onClick={() => { setEditingBudgetId(budget.id); setBudgetCategory(budget.category as ExpenseCategory); setBudgetMonth(budget.month); setBudgetLimit(String(budget.limitAmount)); }}>Edit</button><button className="finance-delete-button" onClick={() => void removeBudget(budget)}>Delete</button></div>
                </div>;
              })}
            </div>
          </section>
          <section className="card">
            <div className="card-header"><h2 className="card-title">Monthly report</h2></div>
            {(() => {
              const monthExpenses = expenses.filter(item => item.date?.startsWith(budgetMonth)).reduce((sum, item) => sum + Number(item.amount), 0);
              const monthIncome = incomes.filter(item => item.date?.startsWith(budgetMonth)).reduce((sum, item) => sum + Number(item.amount), 0);
              return <div className="monthly-report">
                <div><span>Income</span><strong>₹{monthIncome.toLocaleString()}</strong></div>
                <div><span>Expenses</span><strong>₹{monthExpenses.toLocaleString()}</strong></div>
                <div><span>Net</span><strong className={monthIncome - monthExpenses >= 0 ? 'positive' : 'negative'}>₹{(monthIncome - monthExpenses).toLocaleString()}</strong></div>
                <p className="finance-empty">Based on entries dated in {budgetMonth}. Add expenses and income as you go to keep this report current.</p>
              </div>;
            })()}
          </section>
        </div>
      )}

      {tab === 'history' && (
        <div className="card">
          <div className="card-header" style={{ flexWrap: 'wrap', gap: 'var(--space-3)' }}>
            <div>
              <h2 className="card-title">Stored Monthly Spends</h2>
              <p className="finance-empty">Archive &amp; reset {currentMonth} to store its snapshot and start fresh.</p>
            </div>
            <button
              className="btn btn-primary sm"
              disabled={resettingMonth}
              onClick={() => void handleArchiveAndResetMonth(currentMonth)}
            >
              {resettingMonth ? 'Archiving…' : `Archive & Reset ${currentMonth}`}
            </button>
          </div>
          {monthlyArchives.length === 0 ? (
            <p className="finance-empty">No archived months yet. Click &ldquo;Archive &amp; Reset {currentMonth}&rdquo; to store this month&apos;s spend summary.</p>
          ) : (
            <div className="finance-table">
              {monthlyArchives.map(archive => {
                const topCats = Object.entries(archive.categoryBreakdown || {})
                  .sort((a, b) => Number(b[1]) - Number(a[1]))
                  .slice(0, 3)
                  .map(([cat, amt]) => `${cat}: ₹${Number(amt).toLocaleString()}`)
                  .join(' · ');
                return (
                  <div key={archive.id} className="finance-row">
                    <span className="finance-row-icon">🗂️</span>
                    <div className="finance-row-info">
                      <span className="finance-row-desc">{archive.month} · {archive.expenseCount} expenses</span>
                      <span className="finance-row-date">
                        Income: ₹{Number(archive.totalIncome).toLocaleString()}{topCats ? ` · ${topCats}` : ''}
                      </span>
                    </div>
                    <span className="finance-row-amount">₹{Number(archive.totalSpent).toLocaleString()}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {modal && (
        <div className="modal-overlay" onClick={() => !saving && setModal(null)}>
          <div className="modal" onClick={event => event.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">{editingId ? 'Edit ' : 'Add '}{modal === 'expense' ? 'Expense' : modal === 'income' ? 'Income' : 'Savings Goal'}</h2>
              <button className="modal-close" onClick={() => { if (!saving) { setModal(null); setEditingId(null); } }} aria-label="Close">✕</button>
            </div>

            {modal === 'expense' && (
              <form onSubmit={saveExpense}>
                <div className="modal-body">
                  <div className="form-group"><label className="form-label" htmlFor="expense-amount">Amount (₹) *</label><input id="expense-amount" className="form-input" type="number" min="0.01" step="0.01" value={expenseForm.amount} onChange={event => setExpenseForm({ ...expenseForm, amount: event.target.value })} required /></div>
                  <div className="form-group"><label className="form-label" htmlFor="expense-category">Category</label><select id="expense-category" className="form-input" value={expenseForm.category} onChange={event => setExpenseForm({ ...expenseForm, category: event.target.value as ExpenseCategory })}>{Object.entries(categoryEmojis).map(([key, emoji]) => <option key={key} value={key}>{emoji} {key[0].toUpperCase() + key.slice(1)}</option>)}</select></div>
                  <div className="form-group"><label className="form-label" htmlFor="expense-description">Description</label><input id="expense-description" className="form-input" value={expenseForm.description} onChange={event => setExpenseForm({ ...expenseForm, description: event.target.value })} placeholder="What was it for?" /></div>
                  <div className="form-group"><label className="form-label" htmlFor="expense-date">Date</label><input id="expense-date" className="form-input" type="date" value={expenseForm.date} onChange={event => setExpenseForm({ ...expenseForm, date: event.target.value })} required /></div>
                </div>
                <div className="modal-footer"><button type="button" className="btn btn-secondary" onClick={() => { setModal(null); setEditingId(null); }}>Cancel</button><button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : editingId ? 'Save changes' : 'Save Expense'}</button></div>
              </form>
            )}

            {modal === 'income' && (
              <form onSubmit={saveIncome}>
                <div className="modal-body">
                  <div className="form-group"><label className="form-label" htmlFor="income-amount">Amount (₹) *</label><input id="income-amount" className="form-input" type="number" min="0.01" step="0.01" value={incomeForm.amount} onChange={event => setIncomeForm({ ...incomeForm, amount: event.target.value })} required /></div>
                  <div className="form-group"><label className="form-label" htmlFor="income-source">Source *</label><input id="income-source" className="form-input" value={incomeForm.source} onChange={event => setIncomeForm({ ...incomeForm, source: event.target.value })} placeholder="Salary, freelance, interest…" required /></div>
                  <div className="form-group"><label className="form-label" htmlFor="income-category">Category</label><input id="income-category" className="form-input" value={incomeForm.category} onChange={event => setIncomeForm({ ...incomeForm, category: event.target.value })} /></div>
                  <div className="form-group"><label className="form-label" htmlFor="income-date">Date</label><input id="income-date" className="form-input" type="date" value={incomeForm.date} onChange={event => setIncomeForm({ ...incomeForm, date: event.target.value })} required /></div>
                </div>
                <div className="modal-footer"><button type="button" className="btn btn-secondary" onClick={() => { setModal(null); setEditingId(null); }}>Cancel</button><button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : editingId ? 'Save changes' : 'Save Income'}</button></div>
              </form>
            )}

            {modal === 'savings' && (
              <form onSubmit={saveSavingsGoal}>
                <div className="modal-body">
                  <div className="form-group"><label className="form-label" htmlFor="savings-title">Goal name *</label><input id="savings-title" className="form-input" value={savingsForm.title} onChange={event => setSavingsForm({ ...savingsForm, title: event.target.value })} placeholder="Emergency fund, new laptop…" required /></div>
                  <div className="form-group"><label className="form-label" htmlFor="savings-target">Target amount (₹) *</label><input id="savings-target" className="form-input" type="number" min="0.01" step="0.01" value={savingsForm.targetAmount} onChange={event => setSavingsForm({ ...savingsForm, targetAmount: event.target.value })} required /></div>
                  <div className="form-group"><label className="form-label" htmlFor="savings-current">Already saved (₹)</label><input id="savings-current" className="form-input" type="number" min="0" step="0.01" value={savingsForm.currentAmount} onChange={event => setSavingsForm({ ...savingsForm, currentAmount: event.target.value })} /></div>
                  <div className="form-group"><label className="form-label" htmlFor="savings-deadline">Target date *</label><input id="savings-deadline" className="form-input" type="date" min={today()} value={savingsForm.deadline} onChange={event => setSavingsForm({ ...savingsForm, deadline: event.target.value })} required /></div>
                </div>
                <div className="modal-footer"><button type="button" className="btn btn-secondary" onClick={() => { setModal(null); setEditingId(null); }}>Cancel</button><button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : editingId ? 'Save changes' : 'Create Savings Goal'}</button></div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function FinanceRows({ expenses, onEdit, onDelete }: { expenses: Expense[]; onEdit: (expense: Expense) => void; onDelete: (expense: Expense) => void }) {
  if (expenses.length === 0) return <p className="finance-empty">No expenses yet.</p>;
  return (
    <div className="finance-table">
      {expenses.map(expense => (
        <div key={expense.id} className="finance-row">
          <span className="finance-row-icon" style={{ background: `${categoryColors[expense.category] || '#0066FF'}22` }}>{categoryEmojis[expense.category] || '📌'}</span>
          <div className="finance-row-info">
            <span className="finance-row-desc">{expense.description}</span>
            <span className="finance-row-date">{new Date(expense.date).toLocaleDateString('en-IN')} · {expense.category}</span>
          </div>
          <span className="finance-row-amount expense">−₹{Number(expense.amount).toLocaleString()}</span>
          <button className="btn btn-secondary sm" onClick={() => onEdit(expense)}>Edit</button>
          <button className="finance-delete-button" onClick={() => void onDelete(expense)} aria-label={`Delete expense ${expense.description}`} title="Delete expense">Delete</button>
        </div>
      ))}
    </div>
  );
}
