import { useEffect, useState } from 'react';
import Auth from './components/Auth';
import Dashboard from './components/Dashboard';
import Groups from './components/Groups';
import AddExpense from './components/AddExpense';
import { CURRENCIES } from './utils/currency';
import { ThemeProvider, useTheme } from './contexts/ThemeContext';
import {
  findUserByCredentials,
  loadDb,
  registerUser,
  sanitizeUser,
  saveDb,
  addExpense,
  updateExpense,
  deleteExpense,
  addSettlement,
  createGroup,
  addMemberToGroup,
  joinGroup,
  removeMemberFromGroup,
  signInWithGoogle,
  exportReport,
  markNotificationRead,
  updatePreferences,
  generateWeeklyPdfData,
  generateMonthlyPdfData,
} from './utils/db';

export default function App() {
  return (
    <ThemeProvider>
      <AppContent />
    </ThemeProvider>
  );
}

function AppContent() {
  const { theme, toggleTheme } = useTheme();
  const [db, setDb] = useState(null);
  const [user, setUser] = useState(null);
  const [currentView, setCurrentView] = useState('dashboard');
  const [loading, setLoading] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null);

  const refreshDb = async (userId) => {
    const data = await loadDb(userId);
    setDb(data);
  };

  const handleLogin = async ({ mode, name, email, password }) => {
    setLoading(true);
    try {
      if (mode === 'signup') {
        const result = await registerUser({ name, email, password });
        if (!result.ok) {
          return { ok: false, error: result.error };
        }

        setUser(sanitizeUser(result.user));
        await refreshDb(result.user.id);
        setCurrentView('dashboard');
        return { ok: true };
      }

      const existing = await findUserByCredentials(email, password);
      if (!existing) {
        return { ok: false, error: 'Invalid email or password.' };
      }

      setUser(sanitizeUser(existing));
      await refreshDb(existing.id);
      setCurrentView('dashboard');
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message };
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async (credential) => {
    setLoading(true);
    try {
      const result = await signInWithGoogle(credential);
      if (!result.ok) {
        return { ok: false, error: result.error || 'Google sign-in failed.' };
      }

      setUser(sanitizeUser(result.user));
      await refreshDb(result.user.id);
      setCurrentView('dashboard');
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message };
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = () => {
    setUser(null);
    setDb(null);
    setCurrentView('dashboard');
    setEditingExpense(null);
  };

  const handleAddExpense = async (expense) => {
    try {
      setLoading(true);
      if (expense.expenseId) {
        await updateExpense(expense.expenseId, {
          ...expense,
          createdAt: new Date().toISOString(),
        });
      } else {
        await addExpense({
          ...expense,
          createdAt: new Date().toISOString(),
        });
      }
      await refreshDb(user.id);
      setCurrentView('dashboard');
      setEditingExpense(null);
    } catch (error) {
      console.error('Error adding expense:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleStartEditExpense = (expense) => {
    setEditingExpense(expense);
    setCurrentView('add');
  };

  const handleDeleteExpense = async (expenseId) => {
    try {
      setLoading(true);
      await deleteExpense(expenseId);
      await refreshDb(user.id);
    } catch (error) {
      console.error('Error deleting expense:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSettleUp = async (personId, amount, direction) => {
    try {
      if (amount <= 0) return;

      setLoading(true);
      await addSettlement({
        from: direction === 'you-owe' ? user.id : personId,
        to: direction === 'you-owe' ? personId : user.id,
        amount,
        createdAt: new Date().toISOString(),
      });
      await refreshDb(user.id);
    } catch (error) {
      console.error('Error settling up:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleCreateGroup = async (newGroup) => {
    try {
      setLoading(true);
      await createGroup({
        ...newGroup,
        createdBy: user.id,
      });
      await refreshDb(user.id);
    } catch (error) {
      console.error('Error creating group:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleJoinGroup = async (groupId) => {
    try {
      setLoading(true);
      const result = await joinGroup(groupId, user.id);
      await refreshDb(user.id);
      return result;
    } catch (error) {
      console.error('Error joining group:', error);
      return { error: error.message };
    } finally {
      setLoading(false);
    }
  };

  const handleRemoveMemberFromGroup = async (groupId, memberId) => {
    try {
      setLoading(true);
      await removeMemberFromGroup(groupId, memberId);
      await refreshDb(user.id);
    } catch (error) {
      console.error('Error removing member:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleAddMemberToGroup = async (groupId, memberId, memberEmail) => {
    try {
      setLoading(true);
      const result = await addMemberToGroup(groupId, memberId, {
        memberEmail,
        addedBy: user.id,
      });
      await refreshDb(user.id);
      return result;
    } catch (error) {
      console.error('Error adding member:', error);
      return { error: error.message };
    } finally {
      setLoading(false);
    }
  };

  const handleCurrencyChange = async (currencyCode) => {
    try {
      await updatePreferences(user.id, { displayCurrency: currencyCode });
      setDb((prev) => ({
        ...prev,
        preferences: {
          ...prev.preferences,
          displayCurrency: currencyCode,
        },
      }));
    } catch (error) {
      console.error('Error updating preferences:', error);
    }
  };

  const handleExportReport = async () => {
    try {
      const csv = await exportReport(user.id);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'splittracker-report.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error('Error exporting report:', error);
    }
  };

  const generatePdfHtml = (reportData) => {
    const { title, summary, expenses, categoryBreakdown } = reportData;
    
    let html = `
      <html>
        <head>
          <title>${title}</title>
          <style>
            body { font-family: Arial, sans-serif; margin: 20px; background: white; }
            h1 { color: #0f172a; border-bottom: 2px solid #06b6d4; padding-bottom: 10px; }
            h2 { color: #1e293b; margin-top: 20px; margin-bottom: 10px; }
            .summary { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 15px; margin-bottom: 20px; }
            .summary-card { padding: 15px; background: #f0f8ff; border-left: 4px solid #06b6d4; border-radius: 5px; }
            .summary-card p { margin: 0; font-size: 12px; color: #64748b; }
            .summary-card .amount { font-size: 20px; font-weight: bold; color: #0f172a; margin-top: 5px; }
            table { width: 100%; border-collapse: collapse; margin-top: 10px; }
            th { background: #06b6d4; color: white; padding: 10px; text-align: left; font-size: 12px; font-weight: bold; }
            td { padding: 10px; border-bottom: 1px solid #e2e8f0; font-size: 12px; }
            tr:nth-child(even) { background: #f8fffe; }
            .category-section { margin-top: 20px; }
            @media print { body { margin: 0; } }
          </style>
        </head>
        <body>
          <h1>${title}</h1>
          <div class="summary">
            <div class="summary-card">
              <p>Total Spent</p>
              <div class="amount">₹${summary.totalSpent}</div>
            </div>
            <div class="summary-card">
              <p>Your Share</p>
              <div class="amount">₹${summary.yourShare}</div>
            </div>
            <div class="summary-card">
              <p>You Paid</p>
              <div class="amount">₹${summary.youPaid}</div>
            </div>
          </div>
          
          <h2>Expenses</h2>
          <table>
            <tr>
              <th>Date</th>
              <th>Description</th>
              <th>Category</th>
              <th>Amount</th>
              <th>Paid By</th>
              <th>Your Share</th>
            </tr>
            ${expenses.map((exp) => `
              <tr>
                <td>${exp.date}</td>
                <td>${exp.description}</td>
                <td>${exp.category}</td>
                <td>₹${exp.amount}</td>
                <td>${exp.paidBy}</td>
                <td>₹${exp.yourShare}</td>
              </tr>
            `).join('')}
          </table>
          
          ${categoryBreakdown ? `
            <div class="category-section">
              <h2>Category Breakdown</h2>
              <table>
                <tr>
                  <th>Category</th>
                  <th>Amount</th>
                </tr>
                ${Object.entries(categoryBreakdown).map(([category, amount]) => `
                  <tr>
                    <td>${category}</td>
                    <td>₹${Number(amount).toFixed(2)}</td>
                  </tr>
                `).join('')}
              </table>
            </div>
          ` : ''}
          
          <div style="margin-top: 30px; text-align: center; color: #94a3b8; font-size: 11px;">
            <p>Generated on ${new Date().toLocaleString('en-IN')}</p>
          </div>
        </body>
      </html>
    `;
    return html;
  };

  const handleExportWeeklyPdf = () => {
    try {
      const appData = db.appData;
      const membersById = Object.fromEntries(appData.members.map((member) => [member.id, member]));
      const reportData = generateWeeklyPdfData(user.id, appData.expenses, appData.settlements, membersById);
      const html = generatePdfHtml(reportData);
      
      const blob = new Blob([html], { type: 'text/html' });
      const url = URL.createObjectURL(blob);
      const printWindow = window.open(url, '_blank');
      printWindow.onload = () => {
        printWindow.print();
      };
    } catch (error) {
      console.error('Error generating weekly PDF:', error);
    }
  };

  const handleExportMonthlyPdf = () => {
    try {
      const appData = db.appData;
      const membersById = Object.fromEntries(appData.members.map((member) => [member.id, member]));
      const reportData = generateMonthlyPdfData(user.id, appData.expenses, appData.settlements, membersById);
      const html = generatePdfHtml(reportData);
      
      const blob = new Blob([html], { type: 'text/html' });
      const url = URL.createObjectURL(blob);
      const printWindow = window.open(url, '_blank');
      printWindow.onload = () => {
        printWindow.print();
      };
    } catch (error) {
      console.error('Error generating monthly PDF:', error);
    }
  };

  const handleMarkNotificationRead = async (notificationId) => {
    try {
      await markNotificationRead(notificationId);
      await refreshDb(user.id);
    } catch (error) {
      console.error('Error marking notification read:', error);
    }
  };

  useEffect(() => {
    if (!user || !db) return;
    const inviteGroupId = new URLSearchParams(window.location.search).get('inviteGroup');
    if (!inviteGroupId) return;

    const group = appData.groups.find((item) => item.id === inviteGroupId);
    if (group && !group.members.includes(user.id)) {
      handleJoinGroup(inviteGroupId);
    }

    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.delete('inviteGroup');
    window.history.replaceState({}, '', nextUrl.toString());
  }, [user, db]);

  if (!user) {
    return <Auth onLogin={handleLogin} onGoogleLogin={handleGoogleLogin} loading={loading} />;
  }

  if (!db) {
    return <div className="container" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh' }}>Loading...</div>;
  }

  const appData = db.appData;
  const membersById = Object.fromEntries(appData.members.map((member) => [member.id, member]));
  const displayCurrency = db.preferences?.displayCurrency || 'INR';
  const leaderboard = Object.entries(
    (appData.expenses || []).reduce((acc, expense) => {
      Object.entries(expense.splits || {}).forEach(([memberId, share]) => {
        acc[memberId] = (acc[memberId] || 0) + Number(share || 0);
      });
      return acc;
    }, {})
  )
    .map(([memberId, total]) => ({ memberId, total }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 5);
  const taxCategories = appData.taxCategories || [];
  const notifications = appData.notifications || [];

  return (
    <div className="app-wrapper">
      {/* Sidebar / Navigation */}
      <nav className="sidebar">
        <div className="nav-brand" style={{ marginBottom: '2rem', padding: '0 1rem' }}>
          <span style={{ fontSize: '1.5rem' }}>
            SplitTracker
          </span>
        </div>
        
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', flex: 1 }}>
          <button 
            className={`btn ${currentView === 'dashboard' ? 'btn-primary' : 'btn-secondary'}`}
            style={{ justifyContent: 'flex-start', border: 'none' }}
            onClick={() => setCurrentView('dashboard')}
          >
            Dashboard
          </button>
          <button 
            className={`btn ${currentView === 'groups' ? 'btn-primary' : 'btn-secondary'}`}
            style={{ justifyContent: 'flex-start', border: 'none' }}
            onClick={() => setCurrentView('groups')}
          >
            Groups
          </button>
          <button 
            className={`btn ${currentView === 'add' ? 'btn-primary' : 'btn-secondary'}`}
            style={{ justifyContent: 'flex-start', border: 'none' }}
            onClick={() => setCurrentView('add')}
          >
            + Add Expense
          </button>
        </div>

        <div style={{ marginTop: 'auto', borderTop: '1px solid var(--border)', paddingTop: '1rem' }}>
          <button
            className="btn btn-secondary"
            onClick={toggleTheme}
            style={{ 
              width: '100%', 
              justifyContent: 'center', 
              border: 'none',
              marginBottom: '1rem',
              fontWeight: '600'
            }}
            title="Toggle light/dark theme"
          >
            {theme === 'light' ? '🌙 Dark' : '☀️ Light'}
          </button>

          <div className="input-group" style={{ marginBottom: '0.8rem', padding: '0 0.35rem' }}>
            <label className="input-label" style={{ fontSize: '0.78rem' }}>Display Currency</label>
            <select
              className="input-field"
              value={displayCurrency}
              onChange={(event) => handleCurrencyChange(event.target.value)}
              style={{ padding: '0.55rem 0.75rem', fontSize: '0.9rem' }}
            >
              {CURRENCIES.map((currency) => (
                <option key={currency.code} value={currency.code}>
                  {currency.code}
                </option>
              ))}
            </select>
          </div>
          <div style={{ padding: '0.5rem 1rem', marginBottom: '0.5rem' }}>
            <p style={{ fontWeight: 600, fontSize: '0.9rem' }}>{user.name}</p>
            <p className="text-muted" style={{ fontSize: '0.8rem' }}>Logged in</p>
          </div>
          <button 
            className="btn btn-secondary" 
            style={{ width: '100%', justifyContent: 'flex-start', border: 'none', color: 'var(--danger)' }}
            onClick={handleSignOut}
          >
            Sign Out
          </button>
        </div>
      </nav>

      {/* Main Content Area */}
      <main className="main-content">
        <div className="container">
          {currentView === 'dashboard' && (
            <Dashboard
              currentUser={user}
              groups={appData.groups}
              expenses={appData.expenses}
              settlements={appData.settlements}
              membersById={membersById}
              onSettle={handleSettleUp}
              onAddExpense={() => setCurrentView('add')}
              onEditExpense={handleStartEditExpense}
              onDeleteExpense={handleDeleteExpense}
              onExportReport={handleExportReport}
              onExportWeeklyPdf={handleExportWeeklyPdf}
              onExportMonthlyPdf={handleExportMonthlyPdf}
              notifications={notifications}
              leaderboard={leaderboard}
              onMarkNotificationRead={handleMarkNotificationRead}
              displayCurrency={displayCurrency}
            />
          )}
          {currentView === 'groups' && (
            <Groups
              currentUser={user}
              groups={appData.groups}
              expenses={appData.expenses}
              allMembers={appData.members}
              membersById={membersById}
              onCreateGroup={handleCreateGroup}
              onAddMemberToGroup={handleAddMemberToGroup}
              onJoinGroup={handleJoinGroup}
              onRemoveMemberFromGroup={handleRemoveMemberFromGroup}
              displayCurrency={displayCurrency}
            />
          )}
          {currentView === 'add' && (
            <AddExpense
              currentUser={user}
              groups={appData.groups}
              membersById={membersById}
              onSubmitExpense={handleAddExpense}
              onCancel={() => {
                setEditingExpense(null);
                setCurrentView('dashboard');
              }}
              displayCurrency={displayCurrency}
              editingExpense={editingExpense}
              taxCategories={taxCategories}
            />
          )}
        </div>
      </main>
    </div>
  );
}
