import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { convertAmount, formatCurrency } from '../utils/currency';

const PIE_COLORS = ['#06b6d4', '#10b981', '#3b82f6', '#f97316', '#a855f7', '#ec4899'];

function monthKey(dateValue) {
  const d = new Date(dateValue);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

function monthLabel(key) {
  const [year, month] = key.split('-');
  const d = new Date(Number(year), Number(month) - 1, 1);
  return d.toLocaleString('en-IN', { month: 'short' });
}

function sumValues(map) {
  return Object.values(map).reduce((acc, value) => acc + value, 0);
}

export default function SpendingInsights({ currentUser, expenses, groups, membersById, displayCurrency }) {
  const groupNameById = Object.fromEntries(groups.map((g) => [g.id, g.name]));

  const monthlySpendMap = {};
  const categorySpendMap = {};
  const groupSpendMap = {};
  const spenderSpendMap = {};

  let yourTotalShare = 0;
  let youPaidTotal = 0;

  expenses.forEach((expense) => {
    const yourShareInInr = Number(expense.splits?.[currentUser.id] || 0);

    if (yourShareInInr > 0) {
      const mKey = monthKey(expense.createdAt || new Date().toISOString());
      monthlySpendMap[mKey] = (monthlySpendMap[mKey] || 0) + yourShareInInr;

      const category = expense.category || 'Other';
      categorySpendMap[category] = (categorySpendMap[category] || 0) + yourShareInInr;

      const groupName = groupNameById[expense.groupId] || 'Unassigned';
      groupSpendMap[groupName] = (groupSpendMap[groupName] || 0) + yourShareInInr;

      yourTotalShare += yourShareInInr;
    }

    const paidBy = expense.paidBy;
    if (paidBy) {
      spenderSpendMap[paidBy] = (spenderSpendMap[paidBy] || 0) + Number(expense.amount || 0);
    }

    if (expense.paidBy === currentUser.id) {
      youPaidTotal += Number(expense.amount || 0);
    }
  });

  const monthlyData = Object.keys(monthlySpendMap)
    .sort()
    .slice(-6)
    .map((key) => ({
      month: monthLabel(key),
      spend: Number(convertAmount(monthlySpendMap[key], 'INR', displayCurrency).toFixed(2)),
    }));

  const categoryData = Object.entries(categorySpendMap)
    .map(([name, value]) => ({
      name,
      value: Number(convertAmount(value, 'INR', displayCurrency).toFixed(2)),
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 6);

  const groupData = Object.entries(groupSpendMap)
    .map(([name, value]) => ({
      name,
      value: Number(convertAmount(value, 'INR', displayCurrency).toFixed(2)),
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 6);

  const spenderData = Object.entries(spenderSpendMap)
    .map(([memberId, value]) => ({
      memberId,
      name: memberId === currentUser.id ? 'You' : membersById[memberId]?.name || 'Unknown',
      value: Number(convertAmount(value, 'INR', displayCurrency).toFixed(2)),
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 6);

  const shareVsPaidData = [
    {
      label: 'Your Share',
      value: Number(convertAmount(yourTotalShare, 'INR', displayCurrency).toFixed(2)),
    },
    {
      label: 'You Paid',
      value: Number(convertAmount(youPaidTotal, 'INR', displayCurrency).toFixed(2)),
    },
  ];

  const hasData = monthlyData.length > 0 || categoryData.length > 0 || groupData.length > 0 || spenderData.length > 0;

  return (
    <section className="glass-panel insights-section">
      <div className="insights-header">
        <div>
          <h3 className="panel-title" style={{ marginBottom: '0.4rem', borderBottom: 'none', paddingBottom: 0 }}>
            Spending Insights
          </h3>
          <p className="text-muted" style={{ fontSize: '0.9rem' }}>
            Visual breakdown of your expenses and trends.
          </p>
        </div>
      </div>

      {!hasData && (
        <p className="empty-state" style={{ marginTop: '0.75rem' }}>
          No spending data yet. Add an expense to see charts and reports.
        </p>
      )}

      {hasData && (
        <>
          <div className="insights-summary-row">
            <div className="card insights-mini-card">
              <p className="summary-title">Your Share</p>
              <h4 className="summary-value" style={{ fontSize: '1.45rem' }}>
                {formatCurrency(shareVsPaidData[0].value, displayCurrency)}
              </h4>
            </div>
            <div className="card insights-mini-card">
              <p className="summary-title">You Paid</p>
              <h4 className="summary-value" style={{ fontSize: '1.45rem' }}>
                {formatCurrency(shareVsPaidData[1].value, displayCurrency)}
              </h4>
            </div>
          </div>

          <div className="insights-grid">
            <div className="card insights-card">
              <h4 className="insights-card-title">Monthly Spend Trend</h4>
              <div className="chart-wrap">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={monthlyData} margin={{ top: 10, right: 10, bottom: 10, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="month" stroke="var(--text-muted)" />
                    <YAxis stroke="var(--text-muted)" />
                    <Tooltip
                      formatter={(value) => formatCurrency(Number(value), displayCurrency)}
                      contentStyle={{
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border)',
                        borderRadius: '10px',
                      }}
                    />
                    <Line type="monotone" dataKey="spend" stroke="#06b6d4" strokeWidth={3} dot={{ r: 4 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card insights-card">
              <h4 className="insights-card-title">Category Breakdown</h4>
              <div className="chart-wrap">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Tooltip
                      formatter={(value) => formatCurrency(Number(value), displayCurrency)}
                      contentStyle={{
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border)',
                        borderRadius: '10px',
                      }}
                    />
                    <Legend />
                    <Pie data={categoryData} dataKey="value" nameKey="name" outerRadius={85} innerRadius={40}>
                      {categoryData.map((entry, index) => (
                        <Cell key={`${entry.name}-${index}`} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card insights-card insights-card-wide">
              <h4 className="insights-card-title">Top Groups by Spend</h4>
              <div className="chart-wrap">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={groupData} margin={{ top: 10, right: 10, bottom: 10, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="name" stroke="var(--text-muted)" />
                    <YAxis stroke="var(--text-muted)" />
                    <Tooltip
                      formatter={(value) => formatCurrency(Number(value), displayCurrency)}
                      contentStyle={{
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border)',
                        borderRadius: '10px',
                      }}
                    />
                    <Bar dataKey="value" fill="#3b82f6" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card insights-card insights-card-wide">
              <h4 className="insights-card-title">Top Spenders in Your Groups</h4>
              <div className="chart-wrap">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={spenderData} layout="vertical" margin={{ top: 10, right: 10, bottom: 10, left: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis type="number" stroke="var(--text-muted)" />
                    <YAxis dataKey="name" type="category" stroke="var(--text-muted)" width={110} />
                    <Tooltip
                      formatter={(value) => formatCurrency(Number(value), displayCurrency)}
                      contentStyle={{
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border)',
                        borderRadius: '10px',
                      }}
                    />
                    <Bar dataKey="value" fill="#10b981" radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="insights-report">
            <h4 className="insights-card-title">Quick Report</h4>
            <ul>
              <li>
                Highest spending category:{' '}
                <strong>{categoryData[0]?.name || 'N/A'}</strong>
              </li>
              <li>
                Most expensive group:{' '}
                <strong>{groupData[0]?.name || 'N/A'}</strong>
              </li>
              <li>
                Highest spender:{' '}
                <strong>{spenderData[0]?.name || 'N/A'}</strong>
              </li>
              <li>
                Category total:{' '}
                <strong>
                  {formatCurrency(sumValues(categorySpendMap) ? convertAmount(sumValues(categorySpendMap), 'INR', displayCurrency) : 0, displayCurrency)}
                </strong>
              </li>
            </ul>
          </div>
        </>
      )}
    </section>
  );
}
