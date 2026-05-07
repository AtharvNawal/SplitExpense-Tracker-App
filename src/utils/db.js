const API_BASE = import.meta.env.DEV
  ? 'http://localhost:5001/api'
  : '/api';

const FALLBACK_KEY = 'splitwise_fallback_db_v3';

function createFallbackDb() {
  return {
    users: [],
    appData: {
      members: [],
      groups: [],
      expenses: [],
      settlements: [],
      notifications: [],
      taxCategories: [
        { id: 'tax-5', name: 'Restaurant GST 5%', rate: 5, active: true },
        { id: 'tax-18', name: 'Services GST 18%', rate: 18, active: true },
        { id: 'tax-28', name: 'Luxury GST 28%', rate: 28, active: true },
      ],
    },
    preferences: { displayCurrency: 'INR' },
  };
}

function loadFallbackDb() {
  try {
    const raw = localStorage.getItem(FALLBACK_KEY);
    if (!raw) {
      const seed = createFallbackDb();
      localStorage.setItem(FALLBACK_KEY, JSON.stringify(seed));
      return seed;
    }

    const parsed = JSON.parse(raw);
    if (!parsed?.users || !parsed?.appData) {
      const seed = createFallbackDb();
      localStorage.setItem(FALLBACK_KEY, JSON.stringify(seed));
      return seed;
    }

    return parsed;
  } catch {
    const seed = createFallbackDb();
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(seed));
    return seed;
  }
}

function saveFallbackDb(nextDb) {
  localStorage.setItem(FALLBACK_KEY, JSON.stringify(nextDb));
}

function normalizeFallbackUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
  };
}

function buildFallbackView(db, userId) {
  const user = db.users.find((item) => item.id === userId);
  const emailAlias = user?.email ? `email:${user.email.toLowerCase().trim()}` : null;

  const groups = db.appData.groups
    .filter((group) => group.createdBy === userId || group.members.includes(userId) || (emailAlias && group.members.includes(emailAlias)))
    .map((group) => ({
      ...group,
      id: group.id,
      members: Array.from(new Set((group.members || []).filter(Boolean).map((memberId) => (memberId === emailAlias ? userId : memberId)))),
    }));

  const groupIds = groups.map((group) => group.id);
  const expenses = db.appData.expenses
    .filter((expense) => groupIds.includes(expense.groupId) || expense.paidBy === userId || expense.paidBy === emailAlias || expense.splits?.[userId] !== undefined || (emailAlias && expense.splits?.[emailAlias] !== undefined))
    .map((expense) => {
      const nextSplits = { ...(expense.splits || {}) };
      if (emailAlias && nextSplits[emailAlias] !== undefined) {
        nextSplits[userId] = nextSplits[emailAlias];
        delete nextSplits[emailAlias];
      }
      return {
        ...expense,
        id: expense.id,
        paidBy: expense.paidBy === emailAlias ? userId : expense.paidBy,
        splits: nextSplits,
      };
    });

  const settlements = db.appData.settlements.filter((settlement) => settlement.from === userId || settlement.to === userId || settlement.from === emailAlias || settlement.to === emailAlias);
  const members = db.appData.members.filter((member) => member.id === userId || (emailAlias && member.id === emailAlias) || groups.some((group) => group.members.includes(member.id)));
  const notifications = db.appData.notifications.filter((notification) => notification.userId === userId);

  return {
    appData: {
      members,
      groups,
      expenses,
      settlements,
      notifications,
      taxCategories: db.appData.taxCategories || [],
    },
    preferences: db.preferences || { displayCurrency: 'INR' },
  };
}

function ensureFallbackMember(db, id, name, email) {
  if (!id) return;
  if (!db.appData.members.some((member) => member.id === id)) {
    db.appData.members.unshift({ id, name: name || id, email });
  }
}

function pushFallbackNotification(db, notification) {
  db.appData.notifications.unshift({
    id: `n-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    read: false,
    createdAt: new Date().toISOString(),
    ...notification,
  });
}

function decodeJwtPayload(token) {
  const payload = token.split('.')[1] || '';
  const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
  return JSON.parse(atob(padded));
}

function normalizeEntity(item) {
  if (!item) return item;
  return {
    ...item,
    id: item.id || item._id,
  };
}

// Auth Functions
export async function findUserByCredentials(email, password) {
  try {
    const response = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await response.json();
    return data.ok ? data.user : null;
  } catch (error) {
    console.error('Login error:', error);
    const db = loadFallbackDb();
    const user = db.users.find((item) => item.email.toLowerCase() === email.trim().toLowerCase() && item.password === password);
    return user ? normalizeFallbackUser(user) : null;
  }
}

export async function registerUser({ name, email, password }) {
  try {
    const response = await fetch(`${API_BASE}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password }),
    });
    const data = await response.json();
    
    if (!data.ok) {
      return { ok: false, error: data.error };
    }

    return {
      ok: true,
      user: data.user,
      db: {
        appData: {
          members: [{ id: data.user.id, name: data.user.name }],
          groups: [],
          expenses: [],
          settlements: [],
        },
        preferences: {
          displayCurrency: 'INR',
        },
      },
    };
  } catch (error) {
    console.error('Register error:', error);
    const db = loadFallbackDb();
    if (db.users.some((item) => item.email.toLowerCase() === email.trim().toLowerCase())) {
      return { ok: false, error: 'An account with this email already exists.' };
    }

    const user = {
      id: `u-${Date.now()}`,
      name: name.trim(),
      email: email.trim().toLowerCase(),
      password,
      authProvider: 'password',
    };
    db.users.unshift(user);
    ensureFallbackMember(db, user.id, user.name, user.email);
    saveFallbackDb(db);

    return {
      ok: true,
      user: normalizeFallbackUser(user),
      db: buildFallbackView(db, user.id),
    };
  }
}

export async function signInWithGoogle(credential) {
  try {
    const response = await fetch(`${API_BASE}/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential }),
    });
    const data = await response.json();

    if (!data.ok) {
      return { ok: false, error: data.error };
    }

    return { ok: true, user: data.user };
  } catch (error) {
    console.error('Google sign-in error:', error);
    try {
      const profile = decodeJwtPayload(credential);
      const db = loadFallbackDb();
      let user = db.users.find((item) => item.email.toLowerCase() === String(profile.email || '').toLowerCase());
      if (!user) {
        user = {
          id: `u-${Date.now()}`,
          name: profile.name || profile.given_name || 'Google User',
          email: String(profile.email || '').toLowerCase(),
          googleId: profile.sub,
          authProvider: 'google',
          password: '',
        };
        db.users.unshift(user);
      } else {
        user.googleId = profile.sub;
        user.authProvider = 'google';
      }
      ensureFallbackMember(db, user.id, user.name, user.email);
      saveFallbackDb(db);
      return { ok: true, user: normalizeFallbackUser(user) };
    } catch (fallbackError) {
      return { ok: false, error: fallbackError.message };
    }
  }
}

export function sanitizeUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
  };
}

// Database loading and saving
export async function loadDb(userId) {
  try {
    const response = await fetch(`${API_BASE}/data/${userId}`);
    const data = await response.json();

    const members = (data.members || []).map((member) => normalizeEntity(member));
    const groups = (data.groups || []).map((group) => normalizeEntity(group));
    const expenses = (data.expenses || []).map((expense) => normalizeEntity(expense));
    const settlements = (data.settlements || []).map((settlement) => normalizeEntity(settlement));
    const notifications = (data.notifications || []).map((notification) => normalizeEntity(notification));
    const taxCategories = (data.taxCategories || []).map((category) => normalizeEntity(category));

    return {
      appData: {
        members,
        groups,
        expenses,
        settlements,
        notifications,
        taxCategories,
      },
      preferences: data.preferences,
    };
  } catch (error) {
    console.error('Load DB error:', error);
    return buildFallbackView(loadFallbackDb(), userId);
  }
}

export async function saveDb(userId, db) {
  // Database operations are auto-saved via individual API calls now
  try {
    if (db.preferences?.displayCurrency) {
      await fetch(`${API_BASE}/preferences/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayCurrency: db.preferences.displayCurrency }),
      });
    }
  } catch (error) {
    console.error('Save preferences error:', error);
    const db = loadFallbackDb();
    db.preferences = { ...(db.preferences || {}), ...preferences };
    saveFallbackDb(db);
  }
}

export async function addExpense(expense) {
  try {
    const response = await fetch(`${API_BASE}/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(expense),
    });
    return await response.json();
  } catch (error) {
    console.error('Add expense error:', error);
    const db = loadFallbackDb();
    const record = {
      id: `e-${Date.now()}`,
      ...expense,
      createdAt: expense.createdAt || new Date().toISOString(),
    };
    db.appData.expenses.unshift(record);
    ensureFallbackMember(db, expense.paidBy, expense.paidBy, expense.paidBy && expense.paidBy.includes('@') ? expense.paidBy : undefined);
    Object.keys(expense.splits || {}).forEach((memberId) => ensureFallbackMember(db, memberId, memberId.includes('@') ? memberId.split('@')[0] : memberId, memberId.includes('@') ? memberId : undefined));
    pushFallbackNotification(db, { userId: expense.paidBy, type: 'expense_created', title: 'Expense saved', message: `${expense.description} was added.` });
    saveFallbackDb(db);
    return record;
  }
}

export async function updateExpense(expenseId, expense) {
  try {
    const response = await fetch(`${API_BASE}/expenses/${expenseId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(expense),
    });
    return await response.json();
  } catch (error) {
    console.error('Update expense error:', error);
    const db = loadFallbackDb();
    const index = db.appData.expenses.findIndex((item) => item.id === expenseId);
    if (index === -1) throw error;
    db.appData.expenses[index] = { ...db.appData.expenses[index], ...expense, id: expenseId };
    saveFallbackDb(db);
    return db.appData.expenses[index];
  }
}

export async function deleteExpense(expenseId) {
  try {
    const response = await fetch(`${API_BASE}/expenses/${expenseId}`, {
      method: 'DELETE',
    });
    return await response.json();
  } catch (error) {
    console.error('Delete expense error:', error);
    const db = loadFallbackDb();
    db.appData.expenses = db.appData.expenses.filter((item) => item.id !== expenseId);
    saveFallbackDb(db);
    return { ok: true };
  }
}

export async function addSettlement(settlement) {
  try {
    const response = await fetch(`${API_BASE}/settlements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settlement),
    });
    return await response.json();
  } catch (error) {
    console.error('Add settlement error:', error);
    const db = loadFallbackDb();
    const record = { id: `s-${Date.now()}`, ...settlement, createdAt: settlement.createdAt || new Date().toISOString() };
    db.appData.settlements.unshift(record);
    pushFallbackNotification(db, { userId: settlement.from, type: 'settlement_created', title: 'Settlement recorded', message: `You recorded a payment of ₹${settlement.amount}.` });
    pushFallbackNotification(db, { userId: settlement.to, type: 'settlement_received', title: 'Payment received', message: `You received a payment of ₹${settlement.amount}.` });
    saveFallbackDb(db);
    return record;
  }
}

export async function joinGroup(groupId, userId) {
  try {
    const response = await fetch(`${API_BASE}/groups/${groupId}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    });
    return await response.json();
  } catch (error) {
    console.error('Join group error:', error);
    const db = loadFallbackDb();
    const group = db.appData.groups.find((item) => item.id === groupId);
    if (!group) throw error;
    if (!group.members.includes(userId)) group.members.push(userId);
    ensureFallbackMember(db, userId, userId.includes('@') ? userId.split('@')[0] : userId, userId.includes('@') ? userId : undefined);
    saveFallbackDb(db);
    return group;
  }
}

export async function removeMemberFromGroup(groupId, memberId) {
  try {
    const response = await fetch(`${API_BASE}/groups/${groupId}/members/${memberId}`, {
      method: 'DELETE',
    });
    return await response.json();
  } catch (error) {
    console.error('Remove member error:', error);
    const db = loadFallbackDb();
    const group = db.appData.groups.find((item) => item.id === groupId);
    if (!group) throw error;
    group.members = group.members.filter((item) => item !== memberId);
    saveFallbackDb(db);
    return group;
  }
}

export async function createGroup(group) {
  try {
    const response = await fetch(`${API_BASE}/groups`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(group),
    });
    return await response.json();
  } catch (error) {
    console.error('Create group error:', error);
    const db = loadFallbackDb();
    const record = { id: `g-${Date.now()}`, ...group, members: Array.from(new Set(group.members || [])), createdAt: new Date().toISOString() };
    db.appData.groups.unshift(record);
    saveFallbackDb(db);
    return record;
  }
}

export async function addMemberToGroup(groupId, memberId, options = {}) {
  try {
    const response = await fetch(`${API_BASE}/groups/${groupId}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        memberId,
        memberEmail: options.memberEmail,
        addedBy: options.addedBy,
      }),
    });
    return await response.json();
  } catch (error) {
    console.error('Add member to group error:', error);
    const db = loadFallbackDb();
    const group = db.appData.groups.find((item) => item.id === groupId);
    if (!group) throw error;
    const resolvedMemberId = memberId || `email:${String(options.memberEmail || '').trim().toLowerCase()}`;
    if (!group.members.includes(resolvedMemberId)) group.members.push(resolvedMemberId);
    ensureFallbackMember(db, resolvedMemberId, resolvedMemberId.includes('@') ? resolvedMemberId.split('@')[0] : resolvedMemberId, options.memberEmail);
    pushFallbackNotification(db, { userId: resolvedMemberId, type: 'group_invite', title: 'Group invite', message: `You were added to ${group.name}.` });
    saveFallbackDb(db);
    return { group, emailStatus: { sent: false, reason: 'fallback_local_store' } };
  }
}

export async function updatePreferences(userId, preferences) {
  try {
    const response = await fetch(`${API_BASE}/preferences/${userId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(preferences),
    });
    return await response.json();
  } catch (error) {
    console.error('Update preferences error:', error);
    const db = loadFallbackDb();
    db.preferences = { ...(db.preferences || {}), ...preferences };
    saveFallbackDb(db);
    return db.preferences;
  }
}

export async function getLeaderboard(userId) {
  try {
    const response = await fetch(`${API_BASE}/reports/${userId}/leaderboard`);
    return await response.json();
  } catch (error) {
    console.error('Leaderboard error:', error);
    const db = loadFallbackDb();
    const totals = {};
    db.appData.expenses.forEach((expense) => {
      Object.entries(expense.splits || {}).forEach(([memberId, share]) => {
        totals[memberId] = (totals[memberId] || 0) + Number(share || 0);
      });
    });
    return { rows: Object.entries(totals).map(([memberId, total]) => ({ memberId, total })).sort((a, b) => b.total - a.total).slice(0, 10) };
  }
}

function getWeekStartDate(date) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  return new Date(d.setDate(diff));
}

function getMonthStartDate(date) {
  const d = new Date(date);
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function formatPdfDate(dateString) {
  const d = new Date(dateString);
  return d.toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' });
}

export async function exportReport(userId) {
  try {
    const response = await fetch(`${API_BASE}/reports/${userId}/export`);
    return await response.text();
  } catch (error) {
    console.error('Export report error:', error);
    const db = loadFallbackDb();
    const rows = [
      ['Section', 'Description', 'Amount', 'Date'],
      ...db.appData.expenses.map((expense) => ['Expense', expense.description, expense.amount, expense.createdAt || '']),
      ...db.appData.settlements.map((settlement) => ['Settlement', `${settlement.from} -> ${settlement.to}`, settlement.amount, settlement.createdAt || '']),
      ...db.appData.notifications.map((notification) => ['Notification', notification.title, '', notification.createdAt || '']),
    ];
    return rows.map((row) => row.map((value) => `"${String(value ?? '').replaceAll('"', '""')}"`).join(',')).join('\n');
  }
}

export function generateWeeklyPdfData(userId, expenses, settlements, membersById) {
  const now = new Date();
  const weekStart = getWeekStartDate(now);
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekEnd.getDate() + 6);
  weekEnd.setHours(23, 59, 59, 999);

  const weekExpenses = expenses.filter((e) => {
    const expenseDate = new Date(e.createdAt);
    return expenseDate >= weekStart && expenseDate <= weekEnd;
  });

  const weekSettlements = settlements.filter((s) => {
    const settlementDate = new Date(s.createdAt);
    return settlementDate >= weekStart && settlementDate <= weekEnd;
  });

  const totalSpent = weekExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const yourShare = weekExpenses.reduce((sum, e) => sum + Number(e.splits?.[userId] || 0), 0);
  const youPaid = weekExpenses.filter((e) => e.paidBy === userId).reduce((sum, e) => sum + Number(e.amount || 0), 0);

  return {
    title: `Weekly Report (${formatPdfDate(weekStart)} to ${formatPdfDate(weekEnd)})`,
    summary: {
      totalSpent: totalSpent.toFixed(2),
      yourShare: yourShare.toFixed(2),
      youPaid: youPaid.toFixed(2),
    },
    expenses: weekExpenses.map((e) => ({
      date: formatPdfDate(e.createdAt),
      description: e.description,
      category: e.category,
      amount: Number(e.amount || 0).toFixed(2),
      paidBy: e.paidBy === userId ? 'You' : membersById[e.paidBy]?.name || 'Unknown',
      yourShare: Number(e.splits?.[userId] || 0).toFixed(2),
    })),
    settlements: weekSettlements,
  };
}

export function generateMonthlyPdfData(userId, expenses, settlements, membersById) {
  const now = new Date();
  const monthStart = getMonthStartDate(now);
  const monthEnd = new Date(monthStart);
  monthEnd.setMonth(monthEnd.getMonth() + 1);
  monthEnd.setDate(0);
  monthEnd.setHours(23, 59, 59, 999);

  const monthExpenses = expenses.filter((e) => {
    const expenseDate = new Date(e.createdAt);
    return expenseDate >= monthStart && expenseDate <= monthEnd;
  });

  const monthSettlements = settlements.filter((s) => {
    const settlementDate = new Date(s.createdAt);
    return settlementDate >= monthStart && settlementDate <= monthEnd;
  });

  const totalSpent = monthExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const yourShare = monthExpenses.reduce((sum, e) => sum + Number(e.splits?.[userId] || 0), 0);
  const youPaid = monthExpenses.filter((e) => e.paidBy === userId).reduce((sum, e) => sum + Number(e.amount || 0), 0);

  const categoryBreakdown = {};
  monthExpenses.forEach((e) => {
    const category = e.category || 'Other';
    categoryBreakdown[category] = (categoryBreakdown[category] || 0) + Number(e.splits?.[userId] || 0);
  });

  return {
    title: `Monthly Report (${monthStart.toLocaleString('en-IN', { month: 'long', year: 'numeric' })})`,
    summary: {
      totalSpent: totalSpent.toFixed(2),
      yourShare: yourShare.toFixed(2),
      youPaid: youPaid.toFixed(2),
    },
    expenses: monthExpenses.map((e) => ({
      date: formatPdfDate(e.createdAt),
      description: e.description,
      category: e.category,
      amount: Number(e.amount || 0).toFixed(2),
      paidBy: e.paidBy === userId ? 'You' : membersById[e.paidBy]?.name || 'Unknown',
      yourShare: Number(e.splits?.[userId] || 0).toFixed(2),
    })),
    categoryBreakdown,
    settlements: monthSettlements,
  };
}

export async function getNotifications(userId) {
  try {
    const response = await fetch(`${API_BASE}/notifications/${userId}`);
    return await response.json();
  } catch (error) {
    console.error('Get notifications error:', error);
    const db = loadFallbackDb();
    return { notifications: db.appData.notifications.filter((notification) => notification.userId === userId) };
  }
}

export async function markNotificationRead(notificationId) {
  try {
    const response = await fetch(`${API_BASE}/notifications/${notificationId}/read`, {
      method: 'PATCH',
    });
    return await response.json();
  } catch (error) {
    console.error('Mark notification read error:', error);
    const db = loadFallbackDb();
    const notification = db.appData.notifications.find((item) => item.id === notificationId);
    if (notification) notification.read = true;
    saveFallbackDb(db);
    return notification;
  }
}

export async function updateTaxCategories(taxCategories) {
  try {
    const response = await fetch(`${API_BASE}/admin/tax-categories`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ taxCategories }),
    });
    return await response.json();
  } catch (error) {
    console.error('Update tax categories error:', error);
    const db = loadFallbackDb();
    db.appData.taxCategories = taxCategories.map((item, index) => ({
      id: item.id || `tax-${index}`,
      name: item.name,
      rate: Number(item.rate || 0),
      active: item.active !== false,
    }));
    saveFallbackDb(db);
    return { taxCategories: db.appData.taxCategories };
  }
}

// WhatsApp Integration Functions

export async function updateUserPhone(userId, phone) {
  try {
    const response = await fetch(`${API_BASE}/user/${userId}/phone`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone }),
    });
    const data = await response.json();
    return data.ok ? data : { ok: false, error: data.error };
  } catch (error) {
    console.error('Update phone error:', error);
    return { ok: false, error: error.message };
  }
}

export async function sendGroupInviteWhatsApp(groupId, memberPhone, memberId, addedBy) {
  try {
    const response = await fetch(`${API_BASE}/groups/${groupId}/invite-whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ memberPhone, memberId, addedBy }),
    });
    const data = await response.json();
    return data.ok ? data : { ok: false, error: data.error };
  } catch (error) {
    console.error('Send group invite WhatsApp error:', error);
    return { ok: false, error: error.message };
  }
}

export async function sendPaymentReminderWhatsApp(payerPhone, debtorName, amount, currency = 'INR') {
  try {
    const response = await fetch(`${API_BASE}/settlements/remind-whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payerPhone, debtorName, amount, currency }),
    });
    const data = await response.json();
    return data.ok ? data : { ok: false, error: data.error };
  } catch (error) {
    console.error('Send payment reminder WhatsApp error:', error);
    return { ok: false, error: error.message };
  }
}
