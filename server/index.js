import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import twilio from 'twilio';
import dotenv from 'dotenv';
import { User, Member, Group, Expense, Settlement, Preferences, Notification, TaxCategory } from './models.js';
import { sendEmail, buildInviteEmail, buildExpenseEmail } from './email.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
const corsOptions = {
  origin: ['http://localhost:5173', 'http://localhost:3000', 'http://127.0.0.1:5173'],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
};

app.use(cors({ origin: true, credentials: true }));
app.use(express.json());

const APP_BASE_URL = process.env.FRONTEND_URL || 'http://localhost:5173';
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const MONGODB_URI = process.env.MONGODB_URI?.trim();

// Twilio WhatsApp Setup
const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
const TWILIO_WHATSAPP_NUMBER = process.env.TWILIO_WHATSAPP_NUMBER;
const twilioClient = TWILIO_ACCOUNT_SID && TWILIO_AUTH_TOKEN ? twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN) : null;

const DEFAULT_TAX_CATEGORIES = [
  { name: 'Restaurant GST 5%', rate: 5 },
  { name: 'Services GST 18%', rate: 18 },
  { name: 'Luxury GST 28%', rate: 28 },
];

function displayNameFromEmail(email) {
  return String(email || '').split('@')[0] || 'Member';
}

function maybeEmailFromMemberId(memberId) {
  if (typeof memberId === 'string' && memberId.startsWith('email:')) {
    return memberId.slice('email:'.length);
  }
  return null;
}

// WhatsApp utility functions
async function sendWhatsAppMessage(phoneNumber, message) {
  if (!twilioClient || !TWILIO_WHATSAPP_NUMBER) {
    console.warn('WhatsApp not configured. Message not sent:', message);
    return null;
  }
  
  try {
    const result = await twilioClient.messages.create({
      from: `whatsapp:${TWILIO_WHATSAPP_NUMBER}`,
      to: `whatsapp:${phoneNumber}`,
      body: message,
    });
    console.log('WhatsApp message sent:', result.sid);
    return result;
  } catch (error) {
    console.error('Failed to send WhatsApp message:', error);
    return null;
  }
}

async function sendGroupInviteViaWhatsApp(phoneNumber, senderName, groupName) {
  const message = `🎉 Hey! ${senderName} invited you to the group "${groupName}" on Splitwise. Join now to start splitting expenses!`;
  return sendWhatsAppMessage(phoneNumber, message);
}

async function sendPaymentReminderViaWhatsApp(phoneNumber, debtorName, amount, currency) {
  const message = `💰 Hi! A gentle reminder: You owe ${debtorName} ${currency} ${amount.toFixed(2)}. Let's settle up! 😊`;
  return sendWhatsAppMessage(phoneNumber, message);
}

function isBcryptHash(value) {
  return typeof value === 'string' && /^\$2[aby]?\$\d{2}\$/.test(value);
}

async function verifyPassword(password, storedPassword) {
  if (!storedPassword) {
    return false;
  }

  if (isBcryptHash(storedPassword)) {
    return bcrypt.compare(password, storedPassword);
  }

  return password === storedPassword;
}

async function reconcilePendingInvitesForUser(user) {
  if (!user?.email || !user?._id) {
    return;
  }

  const userId = user._id.toString();
  const emailAlias = `email:${user.email.toLowerCase().trim()}`;

  const [groups, expenses, settlements, members] = await Promise.all([
    Group.find({ members: emailAlias }).lean(),
    Expense.find({ $or: [{ [`splits.${emailAlias}`]: { $exists: true } }, { paidBy: emailAlias }] }).lean(),
    Settlement.find({ $or: [{ from: emailAlias }, { to: emailAlias }] }).lean(),
    Member.find({ $or: [{ userId: emailAlias }, { email: user.email.toLowerCase().trim() }] }).lean(),
  ]);

  await Promise.all([
    ...groups.map(async (group) => {
      group.members = Array.from(new Set((group.members || []).filter(Boolean).map((memberId) => (memberId === emailAlias ? userId : memberId))));
      await Group.updateOne({ _id: group._id }, { $set: { members: group.members } });
    }),
    ...expenses.map(async (expense) => {
      const nextSplits = { ...(expense.splits || {}) };

      if (nextSplits[emailAlias] !== undefined) {
        nextSplits[userId] = nextSplits[emailAlias];
        delete nextSplits[emailAlias];
      }

      const nextPaidBy = expense.paidBy === emailAlias ? userId : expense.paidBy;

      await Expense.updateOne(
        { _id: expense._id },
        {
          $set: {
            splits: nextSplits,
            paidBy: nextPaidBy,
          },
        }
      );
    }),
    ...settlements.map(async (settlement) => {
      await Settlement.updateOne(
        { _id: settlement._id },
        {
          $set: {
            from: settlement.from === emailAlias ? userId : settlement.from,
            to: settlement.to === emailAlias ? userId : settlement.to,
          },
        }
      );
    }),
    ...members.map(async (member) => {
      await Member.updateOne(
        { _id: member._id },
        {
          $set: {
            userId,
            name: member.name || user.name,
            email: user.email.toLowerCase().trim(),
          },
        }
      );
    }),
  ]);
}

async function createNotification({ userId, type, title, message, meta }) {
  if (!userId) return null;
  return Notification.create({ userId, type, title, message, meta });
}

async function ensureDefaultTaxCategories() {
  const count = await TaxCategory.countDocuments();
  if (count === 0) {
    await TaxCategory.insertMany(DEFAULT_TAX_CATEGORIES);
  }
}

async function verifyGoogleIdToken(idToken) {
  if (!GOOGLE_CLIENT_ID) {
    throw new Error('GOOGLE_CLIENT_ID is not configured on the server.');
  }

  const response = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
  if (!response.ok) {
    throw new Error('Invalid Google credential.');
  }

  const profile = await response.json();
  if (profile.aud !== GOOGLE_CLIENT_ID) {
    throw new Error('Google token audience mismatch.');
  }

  return profile;
}

// MongoDB Connection
async function connectMongo() {
  if (!MONGODB_URI) {
    console.warn('⚠️ MONGODB_URI is not set. Running in fallback mode.');
    return;
  }

  try {
    await mongoose.connect(MONGODB_URI, {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
      tls: true,
    });
    console.log('✅ MongoDB connected');
  } catch {
    console.warn('⚠️ MongoDB unavailable. Running in fallback mode.');
  }
}

connectMongo();

// Initialize default data if DB is empty
async function initializeDefaultData() {
  try {
    await ensureDefaultTaxCategories();
    const userCount = await User.countDocuments();
    if (userCount === 0) {
      const now = new Date();
      
      // Create default users
      const users = await User.insertMany([
        {
          name: 'Atharv',
          email: 'atharv@example.com',
          password: '123456',
        },
        {
          name: 'Krishna',
          email: 'krishna@example.com',
          password: '123456',
        },
      ]);

      // Create default members
      const members = await Member.insertMany([
        { userId: users[0]._id.toString(), name: 'Atharv' },
        { userId: users[1]._id.toString(), name: 'Krishna' },
        { userId: 'u-rahul', name: 'Rahul' },
        { userId: 'u-priya', name: 'Priya' },
      ]);

      // Create default group
      const group = await Group.create({
        name: 'Goa Trip 2026',
        icon: '🏖️',
        createdBy: users[0]._id.toString(),
        members: [users[0]._id.toString(), users[1]._id.toString(), 'u-rahul', 'u-priya'],
      });

      // Create default expense
      await Expense.create({
        groupId: group._id.toString(),
        description: 'Goa Hotel Booking',
        category: 'Travel',
        amount: 16000,
        paidBy: users[0]._id.toString(),
        splits: {
          [users[0]._id.toString()]: 4000,
          [users[1]._id.toString()]: 4000,
          'u-rahul': 4000,
          'u-priya': 4000,
        },
        originalAmount: 180,
        originalCurrency: 'EUR',
      });

      // Create default preferences
      await Preferences.create({
        userId: users[0]._id.toString(),
        displayCurrency: 'INR',
      });

      console.log('✅ Default data initialized');
    }
  } catch (error) {
    console.error('Error initializing default data:', error);
  }
}

// Auth Routes
app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email: email.toLowerCase().trim() });
    
    if (!user) {
      return res.status(401).json({ ok: false, error: 'Invalid email or password.' });
    }

    const passwordMatch = await verifyPassword(password, user.password);
    if (!passwordMatch) {
      return res.status(401).json({ ok: false, error: 'Invalid email or password.' });
    }

    if (!isBcryptHash(user.password)) {
      user.password = await bcrypt.hash(password, 10);
      await user.save();
    }

    await reconcilePendingInvitesForUser(user);

    const [notifications, taxCategories] = await Promise.all([
      Notification.find({ userId: user._id.toString() }).sort({ createdAt: -1 }).limit(20).lean(),
      TaxCategory.find({ active: true }).sort({ rate: 1 }).lean(),
    ]);

    res.json({ 
      ok: true, 
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
      },
      notifications,
      taxCategories,
    });
  } catch (error) {
    res.status(500).json({ ok: false, error: error.message });
  }
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    
    const existing = await User.findOne({ email: email.toLowerCase().trim() });
    if (existing) {
      return res.status(400).json({ ok: false, error: 'An account with this email already exists.' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await User.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      password: hashedPassword,
    });

    // Add member record
    await Member.create({
      userId: user._id.toString(),
      name: user.name,
    });

    // Create preferences
    await Preferences.create({
      userId: user._id.toString(),
      displayCurrency: 'INR',
    });

    await reconcilePendingInvitesForUser(user);

    const [notifications, taxCategories] = await Promise.all([
      Notification.find({ userId: user._id.toString() }).sort({ createdAt: -1 }).limit(20).lean(),
      TaxCategory.find({ active: true }).sort({ rate: 1 }).lean(),
    ]);

    res.json({ 
      ok: true, 
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
      },
      notifications,
      taxCategories,
    });
  } catch (error) {
    res.status(500).json({ ok: false, error: error.message });
  }
});

app.post('/api/auth/google', async (req, res) => {
  try {
    const { credential } = req.body || {};
    if (!credential) {
      return res.status(400).json({ ok: false, error: 'Google credential is required.' });
    }

    const profile = await verifyGoogleIdToken(credential);
    const email = String(profile.email || '').toLowerCase().trim();
    const googleId = profile.sub;
    const name = profile.name || displayNameFromEmail(email);

    let user = await User.findOne({ $or: [{ googleId }, { email }] });

    if (user) {
      user.googleId = googleId;
      user.authProvider = 'google';
      user.name = user.name || name;
      user.email = user.email || email;
      if (!user.password || user.password.startsWith('google:')) {
        user.password = await bcrypt.hash(`google:${googleId}`, 10);
      }
      await user.save();
    } else {
      const hashedPassword = await bcrypt.hash(`google:${googleId}`, 10);
      user = await User.create({
        name,
        email,
        password: hashedPassword,
        googleId,
        authProvider: 'google',
      });
    }

    const existingMember = await Member.findOne({ userId: user._id.toString() });
    if (!existingMember) {
      await Member.create({
        userId: user._id.toString(),
        name: user.name,
        email: user.email,
      });
    }

    const existingPrefs = await Preferences.findOne({ userId: user._id.toString() });
    if (!existingPrefs) {
      await Preferences.create({ userId: user._id.toString(), displayCurrency: 'INR' });
    }

    await reconcilePendingInvitesForUser(user);

    const [notifications, taxCategories] = await Promise.all([
      Notification.find({ userId: user._id.toString() }).sort({ createdAt: -1 }).limit(20).lean(),
      TaxCategory.find({ active: true }).sort({ rate: 1 }).lean(),
    ]);

    res.json({ 
      ok: true,
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
      },
      notifications,
      taxCategories,
    });
  } catch (error) {
    res.status(400).json({ ok: false, error: error.message });
  }
});

// Data Routes
app.get('/api/data/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    const user = await User.findById(userId).lean();
    const emailAlias = user?.email ? `email:${user.email.toLowerCase().trim()}` : null;

    // Groups relevant to the user (they are member or creator)
    const groupFilter = emailAlias
      ? { $or: [{ members: userId }, { members: emailAlias }, { createdBy: userId }] }
      : { $or: [{ members: userId }, { createdBy: userId }] };

    const groupsRaw = await Group.find(groupFilter).lean();
    const groups = groupsRaw.map((group) => ({
      ...group,
      members: Array.from(new Set((group.members || []).filter(Boolean).map((memberId) => (memberId === emailAlias ? userId : memberId)))),
    }));
    const groupIds = groups.map((g) => (g._id ? g._id.toString() : g.id));

    // Expenses relevant to the user: in their groups, paid by them, or include them in splits
    const splitConditions = [{ [`splits.${userId}`]: { $exists: true } }];
    if (emailAlias) {
      splitConditions.push({ [`splits.${emailAlias}`]: { $exists: true } });
    }

    const paidByConditions = [{ paidBy: userId }];
    if (emailAlias) {
      paidByConditions.push({ paidBy: emailAlias });
    }

    const expenseQuery = {
      $or: [
        { groupId: { $in: groupIds } },
        ...paidByConditions,
        ...splitConditions,
      ],
    };

    const [expenses, settlements, prefs, members, notifications, taxCategories] = await Promise.all([
      Expense.find(expenseQuery).lean(),
      Settlement.find(emailAlias ? { $or: [{ from: userId }, { to: userId }, { from: emailAlias }, { to: emailAlias }] } : { $or: [{ from: userId }, { to: userId }] }).lean(),
      Preferences.findOne({ userId }),
      // Members included in user's groups and any Member entries linked to the userId
      Member.find(emailAlias ? { $or: [{ userId }, { userId: emailAlias }, { email: user?.email?.toLowerCase().trim() }, { userId: { $in: groups.flatMap((g) => g.members) } }] } : { $or: [{ userId }, { userId: { $in: groups.flatMap((g) => g.members) } }] }).lean(),
      Notification.find({ userId }).sort({ createdAt: -1 }).limit(20).lean(),
      TaxCategory.find({ active: true }).sort({ rate: 1 }).lean(),
    ]);

    const normalizedExpenses = expenses.map((expense) => {
      const nextSplits = { ...(expense.splits || {}) };
      if (emailAlias && nextSplits[emailAlias] !== undefined) {
        nextSplits[userId] = nextSplits[emailAlias];
        delete nextSplits[emailAlias];
      }

      return {
        ...expense,
        paidBy: expense.paidBy === emailAlias ? userId : expense.paidBy,
        splits: nextSplits,
      };
    });

    res.json({
      members: members.map((m) => ({ id: m.userId, name: m.name })),
      groups,
      expenses: normalizedExpenses,
      settlements,
      preferences: { displayCurrency: prefs?.displayCurrency || 'INR' },
      notifications,
      taxCategories,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/expenses', async (req, res) => {
  try {
    const payload = req.body || {};

    const resolveAliasToUserId = async (value) => {
      if (!value || mongoose.Types.ObjectId.isValid(value)) {
        return value;
      }

      const email = maybeEmailFromMemberId(value);
      if (!email) {
        return value;
      }

      const user = await User.findOne({ email: email.toLowerCase().trim() }).lean();
      return user?._id?.toString() || value;
    };

    if (payload.paidBy) {
      payload.paidBy = await resolveAliasToUserId(payload.paidBy);
    }

    const normalizedSplits = {};
    for (const [memberId, share] of Object.entries(payload.splits || {})) {
      const nextMemberId = await resolveAliasToUserId(memberId);
      normalizedSplits[nextMemberId] = share;
    }

    payload.splits = normalizedSplits;

    // If paidBy is a user id, ensure a Member entry exists for that user
    if (payload.paidBy) {
      const paidByMember = await Member.findOne({ userId: payload.paidBy });
      if (!paidByMember) {
        const user = mongoose.Types.ObjectId.isValid(payload.paidBy)
          ? await User.findById(payload.paidBy)
          : await User.findOne({ email: maybeEmailFromMemberId(payload.paidBy) }).lean();
        if (user) {
          await Member.create({ userId: payload.paidBy, name: user.name, email: user.email });
        }
      }
    }

    const expense = await Expense.create(payload);

    await Promise.all([
      createNotification({
        userId: payload.paidBy,
        type: 'expense_created',
        title: 'Expense saved',
        message: `${payload.description} was added to your account.`,
        meta: { expenseId: expense._id.toString(), groupId: payload.groupId },
      }),
      ...Object.keys(payload.splits || {}).filter((memberId) => memberId !== payload.paidBy).map((memberId) => createNotification({
        userId: memberId,
        type: 'expense_split',
        title: 'New expense split',
        message: `${payload.description} was added in ${payload.groupId}.`,
        meta: { expenseId: expense._id.toString(), groupId: payload.groupId },
      })),
    ]);

    // Notify split members via email (best-effort, async)
    const splitMemberIds = Object.keys(payload.splits || {});
    if (splitMemberIds.length > 0) {
      const [group, payerUser, users, members] = await Promise.all([
        Group.findById(payload.groupId).lean(),
        payload.paidBy
          ? (mongoose.Types.ObjectId.isValid(payload.paidBy)
            ? User.findById(payload.paidBy).lean()
            : User.findOne({ email: maybeEmailFromMemberId(payload.paidBy) }).lean())
          : null,
        User.find({ _id: { $in: splitMemberIds.filter((id) => mongoose.Types.ObjectId.isValid(id)) } }).lean(),
        Member.find({ userId: { $in: splitMemberIds } }).lean(),
      ]);

      const usersById = Object.fromEntries(users.map((u) => [u._id.toString(), u]));
      const membersByUserId = Object.fromEntries(members.map((m) => [m.userId, m]));
      const payerName = payerUser?.name || membersByUserId[payload.paidBy]?.name || 'A member';

      const notifyTargets = splitMemberIds
        .filter((memberId) => memberId !== payload.paidBy)
        .map((memberId) => {
          const user = usersById[memberId];
          const member = membersByUserId[memberId];
          const emailFromMemberId = maybeEmailFromMemberId(memberId);

          return {
            email: user?.email || member?.email || emailFromMemberId,
            name: user?.name || member?.name || 'Member',
          };
        })
        .filter((target) => target.email);

      for (const target of notifyTargets) {
        const message = buildExpenseEmail({
          recipientName: target.name,
          groupName: group?.name,
          payerName,
          description: payload.description,
          amountInInr: payload.amount,
          appUrl: APP_BASE_URL,
        });

        void sendEmail({ to: target.email, ...message }).catch((err) => {
          console.error('Expense notification email failed:', err.message);
        });
      }
    }

    res.json(expense);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/settlements', async (req, res) => {
  try {
    const payload = req.body || {};
    // ensure members exist for from/to
    const ensureMember = async (userId) => {
      if (!userId) return;
      const m = await Member.findOne({ userId });
      if (!m) {
        const u = await User.findById(userId);
        if (u) await Member.create({ userId: userId, name: u.name });
      }
    };

    await ensureMember(payload.from);
    await ensureMember(payload.to);

    const settlement = await Settlement.create(payload);
    await Promise.all([
      createNotification({
        userId: payload.from,
        type: 'settlement_created',
        title: 'Settlement recorded',
        message: `You recorded a payment of ₹${payload.amount}.`,
        meta: { settlementId: settlement._id.toString() },
      }),
      createNotification({
        userId: payload.to,
        type: 'settlement_received',
        title: 'Payment received',
        message: `You received a payment of ₹${payload.amount}.`,
        meta: { settlementId: settlement._id.toString() },
      }),
    ]);
    res.json(settlement);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/groups', async (req, res) => {
  try {
    const payload = req.body || {};
    const group = await Group.create(payload);

    // Ensure Member records for any user IDs passed in members
    if (Array.isArray(payload.members)) {
      for (const memberId of payload.members) {
        const existing = await Member.findOne({ userId: memberId });
        if (!existing) {
          const u = await User.findById(memberId);
          if (u) await Member.create({ userId: memberId, name: u.name });
          else await Member.create({ userId: memberId, name: memberId });
        }
      }
    }

    res.json(group);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/groups/:groupId/members', async (req, res) => {
  try {
    const { groupId } = req.params;
    const { memberId, memberEmail, addedBy } = req.body || {};

    const group = await Group.findById(groupId);
    group.members = Array.from(new Set((group.members || []).filter(Boolean)));

    let resolvedMemberId = memberId;
    let recipientEmail;
    let recipientName;

    if (!resolvedMemberId && memberEmail) {
      const normalizedEmail = String(memberEmail).trim().toLowerCase();
      const existingUser = await User.findOne({ email: normalizedEmail }).lean();
      if (existingUser) {
        resolvedMemberId = existingUser._id.toString();
        recipientEmail = existingUser.email;
        recipientName = existingUser.name;
      } else {
        resolvedMemberId = `email:${normalizedEmail}`;
        recipientEmail = normalizedEmail;
        recipientName = displayNameFromEmail(normalizedEmail);

        const existingMember = await Member.findOne({ userId: resolvedMemberId });
        if (!existingMember) {
          await Member.create({
            userId: resolvedMemberId,
            name: recipientName,
            email: normalizedEmail,
          });
        }
      }
    }

    if (!resolvedMemberId) {
      return res.status(400).json({ error: 'memberId or memberEmail is required.' });
    }

    if (!recipientEmail && resolvedMemberId) {
      const [user, member] = await Promise.all([
        mongoose.Types.ObjectId.isValid(resolvedMemberId) ? User.findById(resolvedMemberId).lean() : Promise.resolve(null),
        Member.findOne({ userId: resolvedMemberId }).lean(),
      ]);
      recipientEmail = user?.email || member?.email || maybeEmailFromMemberId(resolvedMemberId);
      recipientName = user?.name || member?.name || recipientName || 'Member';
    }

    if (resolvedMemberId && !group.members.includes(resolvedMemberId)) {
      group.members.push(resolvedMemberId);
    }

    await group.save();

    let emailStatus = { sent: false, reason: 'no_recipient_email' };

    if (recipientEmail) {
      const inviter = addedBy && mongoose.Types.ObjectId.isValid(addedBy)
        ? await User.findById(addedBy).lean()
        : null;
      const inviteUrl = `${APP_BASE_URL}?inviteGroup=${group._id.toString()}`;
      const message = buildInviteEmail({
        recipientName,
        groupName: group.name,
        inviterName: inviter?.name || 'A group admin',
        inviteUrl,
      });

      emailStatus = await sendEmail({ to: recipientEmail, ...message }).catch((err) => {
        console.error('Group invite email failed:', err.message);
        return { sent: false, reason: 'send_failed', message: err.message };
      });
    }

    if (resolvedMemberId) {
      await createNotification({
        userId: resolvedMemberId,
        type: 'group_invite',
        title: 'Group invite',
        message: `You were added to ${group.name}.`,
        meta: { groupId: group._id.toString() },
      });
    }

    res.json({ group, emailStatus });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/groups/:groupId/join', async (req, res) => {
  try {
    const { groupId } = req.params;
    const { userId } = req.body || {};

    const group = await Group.findById(groupId);
    if (!group) {
      return res.status(404).json({ error: 'Group not found.' });
    }

    const normalizedMembers = Array.from(new Set((group.members || []).filter(Boolean)));
    if (!normalizedMembers.includes(userId)) {
      normalizedMembers.push(userId);
      group.members = normalizedMembers;
      await group.save();
    }

    if (userId) {
      const existingMember = await Member.findOne({ userId });
      if (!existingMember) {
        const user = mongoose.Types.ObjectId.isValid(userId)
          ? await User.findById(userId).lean()
          : await User.findOne({ email: maybeEmailFromMemberId(userId) }).lean();
        await Member.create({
          userId,
          name: user?.name || displayNameFromEmail(maybeEmailFromMemberId(userId) || userId),
          email: user?.email || maybeEmailFromMemberId(userId),
        });
      }
    }

    await createNotification({
      userId,
      type: 'group_joined',
      title: 'Joined a group',
      message: `You joined ${group.name}.`,
      meta: { groupId: group._id.toString() },
    });

    res.json(group);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/groups/:groupId/members/:memberId', async (req, res) => {
  try {
    const { groupId, memberId } = req.params;
    const group = await Group.findById(groupId);
    if (!group) {
      return res.status(404).json({ error: 'Group not found.' });
    }

    group.members = (group.members || []).filter((id) => id && id !== memberId);
    await group.save();

    await createNotification({
      userId: memberId,
      type: 'group_member_removed',
      title: 'Removed from group',
      message: `You were removed from ${group.name}.`,
      meta: { groupId: group._id.toString() },
    });

    res.json(group);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/expenses/:expenseId', async (req, res) => {
  try {
    const { expenseId } = req.params;
    const payload = req.body || {};
    const updated = await Expense.findByIdAndUpdate(expenseId, payload, { new: true });
    if (!updated) {
      return res.status(404).json({ error: 'Expense not found.' });
    }
    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/expenses/:expenseId', async (req, res) => {
  try {
    const { expenseId } = req.params;
    const deleted = await Expense.findByIdAndDelete(expenseId);
    if (!deleted) {
      return res.status(404).json({ error: 'Expense not found.' });
    }
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/reports/:userId/leaderboard', async (req, res) => {
  try {
    const { userId } = req.params;
    const data = await Expense.find({ $or: [{ paidBy: userId }, { [`splits.${userId}`]: { $exists: true } }] }).lean();
    const leaderboard = {};
    data.forEach((expense) => {
      Object.entries(expense.splits || {}).forEach(([memberId, share]) => {
        leaderboard[memberId] = (leaderboard[memberId] || 0) + Number(share || 0);
      });
    });
    const rows = Object.entries(leaderboard)
      .map(([memberId, total]) => ({ memberId, total }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 10);
    res.json({ rows });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/reports/:userId/export', async (req, res) => {
  try {
    const { userId } = req.params;
    const [expenses, settlements, notifications] = await Promise.all([
      Expense.find({ $or: [{ paidBy: userId }, { [`splits.${userId}`]: { $exists: true } }] }).lean(),
      Settlement.find({ $or: [{ from: userId }, { to: userId }] }).lean(),
      Notification.find({ userId }).sort({ createdAt: -1 }).limit(50).lean(),
    ]);

    const rows = [
      ['Section', 'Description', 'Amount', 'Date'],
      ...expenses.map((expense) => ['Expense', expense.description, expense.amount, expense.createdAt || '']),
      ...settlements.map((settlement) => ['Settlement', `${settlement.from} -> ${settlement.to}`, settlement.amount, settlement.createdAt || '']),
      ...notifications.map((notification) => ['Notification', notification.title, '', notification.createdAt || '']),
    ];

    const csv = rows.map((row) => row.map((value) => `"${String(value ?? '').replaceAll('"', '""')}"`).join(',')).join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="splittracker-report.csv"');
    res.send(csv);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/notifications/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    const notifications = await Notification.find({ userId }).sort({ createdAt: -1 }).limit(50).lean();
    res.json({ notifications });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.patch('/api/notifications/:notificationId/read', async (req, res) => {
  try {
    const { notificationId } = req.params;
    const notification = await Notification.findByIdAndUpdate(notificationId, { read: true }, { new: true });
    if (!notification) {
      return res.status(404).json({ error: 'Notification not found.' });
    }
    res.json(notification);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/admin/tax-categories', async (req, res) => {
  try {
    const taxCategories = await TaxCategory.find().sort({ rate: 1 }).lean();
    res.json({ taxCategories });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/admin/tax-categories', async (req, res) => {
  try {
    const { taxCategories = [] } = req.body || {};
    await TaxCategory.deleteMany({});
    const created = await TaxCategory.insertMany(taxCategories.map((item) => ({
      name: item.name,
      rate: Number(item.rate || 0),
      active: item.active !== false,
    })));
    res.json({ taxCategories: created });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.patch('/api/preferences/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    const { displayCurrency } = req.body;
    
    const prefs = await Preferences.findOneAndUpdate(
      { userId },
      { displayCurrency },
      { new: true, upsert: true }
    );
    
    res.json(prefs);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// WhatsApp Integration Routes

// Update user phone number for WhatsApp
app.patch('/api/user/:userId/phone', async (req, res) => {
  try {
    const { userId } = req.params;
    const { phone } = req.body;

    if (!phone || !/^\+?[1-9]\d{1,14}$/.test(phone.replace(/\D/g, ''))) {
      return res.status(400).json({ error: 'Invalid phone number format.' });
    }

    const user = await User.findByIdAndUpdate(userId, { phone }, { new: true });
    
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }

    res.json({ ok: true, phone: user.phone });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Send group invite via WhatsApp
app.post('/api/groups/:groupId/invite-whatsapp', async (req, res) => {
  try {
    const { groupId } = req.params;
    const { memberPhone, memberId, addedBy } = req.body;

    if (!memberPhone) {
      return res.status(400).json({ error: 'Phone number is required.' });
    }

    const group = await Group.findById(groupId);
    if (!group) {
      return res.status(404).json({ error: 'Group not found.' });
    }

    const sender = addedBy && mongoose.Types.ObjectId.isValid(addedBy)
      ? await User.findById(addedBy)
      : null;

    const senderName = sender?.name || 'A friend';
    
    const result = await sendGroupInviteViaWhatsApp(memberPhone, senderName, group.name);
    
    if (!result) {
      return res.status(500).json({ error: 'Failed to send WhatsApp message. Ensure Twilio is configured.' });
    }

    res.json({ ok: true, message: 'Group invite sent via WhatsApp', sid: result.sid });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Send payment reminder via WhatsApp
app.post('/api/settlements/remind-whatsapp', async (req, res) => {
  try {
    const { payerPhone, debtorName, amount, currency } = req.body;

    if (!payerPhone || !debtorName || !amount) {
      return res.status(400).json({ error: 'Phone number, debtor name, and amount are required.' });
    }

    const result = await sendPaymentReminderViaWhatsApp(
      payerPhone,
      debtorName,
      amount,
      currency || 'INR'
    );

    if (!result) {
      return res.status(500).json({ error: 'Failed to send WhatsApp message. Ensure Twilio is configured.' });
    }

    res.json({ ok: true, message: 'Payment reminder sent via WhatsApp', sid: result.sid });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
  // Only initialize default/demo data when explicitly enabled via env
  if (process.env.SEED_DEFAULTS === 'true') {
    initializeDefaultData();
  }
});
