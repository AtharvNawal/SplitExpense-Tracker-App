import { convertAmount, formatCurrency } from '../utils/currency';
import SpendingInsights from './SpendingInsights';

function getNetBalances({ currentUser, expenses, settlements }) {
  const netByPerson = {};

  expenses.forEach((expense) => {
    const paidBy = expense.paidBy;
    Object.entries(expense.splits).forEach(([memberId, share]) => {
      if (memberId === paidBy) {
        return;
      }

      if (paidBy === currentUser.id) {
        netByPerson[memberId] = (netByPerson[memberId] || 0) + share;
      }

      if (memberId === currentUser.id) {
        netByPerson[paidBy] = (netByPerson[paidBy] || 0) - share;
      }
    });
  });

  settlements.forEach((settlement) => {
    if (settlement.from === currentUser.id) {
      netByPerson[settlement.to] = (netByPerson[settlement.to] || 0) + settlement.amount;
    }

    if (settlement.to === currentUser.id) {
      netByPerson[settlement.from] = (netByPerson[settlement.from] || 0) - settlement.amount;
    }
  });

  return netByPerson;
}

export default function Dashboard({
  currentUser,
  groups,
  expenses,
  settlements,
  membersById,
  onSettle,
  onAddExpense,
  onEditExpense,
  onDeleteExpense,
  onExportReport,
  onExportWeeklyPdf,
  onExportMonthlyPdf,
  notifications = [],
  leaderboard = [],
  onMarkNotificationRead,
  displayCurrency,
}) {
  const totalSpent = expenses
    .filter((expense) => expense.paidBy === currentUser.id)
    .reduce((sum, expense) => sum + expense.amount, 0);

  const netByPerson = getNetBalances({ currentUser, expenses, settlements });
  const pending = Object.entries(netByPerson)
    .filter(([, amount]) => Math.abs(amount) > 0.01)
    .map(([personId, amount]) => ({
      personId,
      personName: membersById[personId]?.name || 'Unknown',
      amount,
      direction: amount < 0 ? 'you-owe' : 'you-are-owed',
    }))
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));

  const youAreOwed = pending
    .filter((item) => item.amount > 0)
    .reduce((sum, item) => sum + item.amount, 0);

  const youOwe = pending
    .filter((item) => item.amount < 0)
    .reduce((sum, item) => sum + Math.abs(item.amount), 0);

  const recentExpenses = [...expenses]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 6);

  return (
    <div className="animate-fade-in">
      <div className="dashboard-hero">
        <div>
          <h2 style={{ marginBottom: '0.4rem' }}>Hi {currentUser.name}, here is your balance</h2>
          <p className="text-muted">Track who paid, who owes, and settle up quickly.</p>
        </div>
        <div style={{ display: 'flex', gap: '0.8rem', alignItems: 'center' }}>
          <span className="badge badge-primary">{groups.length} groups</span>
          <button className="btn btn-primary" onClick={onAddExpense}>
            + Add Expense
          </button>
        </div>
      </div>

      <div className="summary-grid">
        <div className="card summary-card summary-card-spent">
          <p className="summary-title">Total You Paid</p>
          <h3 className="summary-value">{formatCurrency(convertAmount(totalSpent, 'INR', displayCurrency), displayCurrency)}</h3>
        </div>

        <div className="card summary-card summary-card-owed">
          <p className="summary-title">You Are Owed</p>
          <h3 className="summary-value" style={{ color: 'var(--success)' }}>
            {formatCurrency(convertAmount(youAreOwed, 'INR', displayCurrency), displayCurrency)}
          </h3>
        </div>

        <div className="card summary-card summary-card-owe">
          <p className="summary-title">You Owe</p>
          <h3 className="summary-value" style={{ color: 'var(--danger)' }}>
            {formatCurrency(convertAmount(youOwe, 'INR', displayCurrency), displayCurrency)}
          </h3>
        </div>
      </div>

      <div className="dashboard-grid">
        <section className="glass-panel dashboard-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
            <h3 className="panel-title" style={{ marginBottom: 0, borderBottom: 'none' }}>Recent Expenses</h3>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button className="btn btn-secondary" onClick={onExportReport} type="button" style={{ fontSize: '0.8rem', padding: '0.5rem 0.8rem' }}>📊 CSV</button>
              <button className="btn btn-secondary" onClick={onExportWeeklyPdf} type="button" style={{ fontSize: '0.8rem', padding: '0.5rem 0.8rem' }}>📋 Weekly PDF</button>
              <button className="btn btn-secondary" onClick={onExportMonthlyPdf} type="button" style={{ fontSize: '0.8rem', padding: '0.5rem 0.8rem' }}>📅 Monthly PDF</button>
            </div>
          </div>
          <ul style={{ listStyle: 'none', padding: 0 }}>
            {recentExpenses.length === 0 && (
              <li className="empty-state">No expenses yet. Add your first expense.</li>
            )}
            {recentExpenses.map((expense) => (
              <li key={expense.id} className="expense-row" style={{ alignItems: 'flex-start' }}>
                <div>
                  <p style={{ fontWeight: 700 }}>{expense.description}</p>
                  <p className="text-muted" style={{ fontSize: '0.875rem' }}>{expense.category}</p>
                  {expense.receiptUrl && (
                    <a href={expense.receiptUrl} target="_blank" rel="noreferrer" className="text-muted" style={{ fontSize: '0.8rem' }}>
                      View receipt
                    </a>
                  )}
                </div>
                <div style={{ textAlign: 'right' }}>
                  <p style={{ fontWeight: 700 }}>
                    {formatCurrency(convertAmount(expense.amount, 'INR', displayCurrency), displayCurrency)}
                  </p>
                  {expense.originalCurrency && expense.originalCurrency !== 'INR' && (
                    <p className="text-muted" style={{ fontSize: '0.76rem' }}>
                      Added as {formatCurrency(expense.originalAmount || expense.amount, expense.originalCurrency)}
                    </p>
                  )}
                  <p className="text-muted" style={{ fontSize: '0.875rem' }}>
                    {expense.paidBy === currentUser.id ? 'You paid' : `${membersById[expense.paidBy]?.name || 'Someone'} paid`}
                  </p>
                  <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', marginTop: '0.35rem' }}>
                    <button className="btn btn-secondary" type="button" style={{ padding: '0.35rem 0.7rem', fontSize: '0.76rem' }} onClick={() => onEditExpense(expense)}>
                      Edit
                    </button>
                    <button className="btn btn-danger" type="button" style={{ padding: '0.35rem 0.7rem', fontSize: '0.76rem' }} onClick={() => onDeleteExpense(expense.id)}>
                      Delete
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="glass-panel dashboard-panel">
          <h3 className="panel-title">Pending Settlements</h3>
          <ul style={{ listStyle: 'none', padding: 0 }}>
            {pending.length === 0 && <li className="empty-state">You are all settled up.</li>}
            {pending.map((item) => (
              <li key={item.personId} className="settlement-row">
                <div>
                  <p style={{ fontWeight: 700 }}>
                    {item.direction === 'you-owe'
                      ? `You owe ${item.personName}`
                      : `${item.personName} owes you`}
                  </p>
                  <p style={{ color: item.direction === 'you-owe' ? 'var(--danger)' : 'var(--success)', fontWeight: 700 }}>
                    {formatCurrency(convertAmount(Math.abs(item.amount), 'INR', displayCurrency), displayCurrency)}
                  </p>
                </div>
                <button
                  className={item.direction === 'you-owe' ? 'btn btn-primary' : 'btn btn-secondary'}
                  style={{ padding: '0.5rem 0.8rem', fontSize: '0.8rem' }}
                  onClick={() => onSettle(item.personId, Math.abs(item.amount), item.direction)}
                >
                  {item.direction === 'you-owe' ? 'Settle Up' : 'Record Payment'}
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="dashboard-grid" style={{ marginTop: '1.2rem' }}>
        <section className="glass-panel dashboard-panel">
          <h3 className="panel-title">Notifications</h3>
          <ul style={{ listStyle: 'none', padding: 0 }}>
            {notifications.length === 0 && <li className="empty-state">No notifications yet.</li>}
            {notifications.map((notification) => (
              <li key={notification.id} className="expense-row">
                <div>
                  <p style={{ fontWeight: 700 }}>{notification.title}</p>
                  <p className="text-muted" style={{ fontSize: '0.85rem' }}>{notification.message}</p>
                </div>
                {!notification.read && (
                  <button className="btn btn-secondary" type="button" style={{ padding: '0.35rem 0.7rem', fontSize: '0.76rem' }} onClick={() => onMarkNotificationRead(notification.id)}>
                    Mark Read
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>

        <section className="glass-panel dashboard-panel">
          <h3 className="panel-title">Leaderboard</h3>
          <ul style={{ listStyle: 'none', padding: 0 }}>
            {leaderboard.length === 0 && <li className="empty-state">No leaderboard data yet.</li>}
            {leaderboard.map((row, index) => (
              <li key={row.memberId} className="expense-row">
                <div>
                  <p style={{ fontWeight: 700 }}>{index + 1}. {membersById[row.memberId]?.name || 'Unknown'}</p>
                  <p className="text-muted" style={{ fontSize: '0.85rem' }}>Total shared spend</p>
                </div>
                <p style={{ fontWeight: 700 }}>{formatCurrency(convertAmount(row.total, 'INR', displayCurrency), displayCurrency)}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <SpendingInsights
        currentUser={currentUser}
        expenses={expenses}
        groups={groups}
        membersById={membersById}
        displayCurrency={displayCurrency}
      />
    </div>
  );
}
