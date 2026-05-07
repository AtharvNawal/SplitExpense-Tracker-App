import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true },
  phone: { type: String, sparse: true },
  googleId: { type: String, unique: true, sparse: true },
  authProvider: { type: String, default: 'password' },
  createdAt: { type: Date, default: Date.now },
}, { timestamps: true });

const memberSchema = new mongoose.Schema({
  userId: { type: String, required: true },
  name: { type: String, required: true },
  email: { type: String, lowercase: true, trim: true },
});

const groupSchema = new mongoose.Schema({
  name: { type: String, required: true },
  icon: { type: String },
  createdBy: { type: String, required: true },
  members: [String],
  createdAt: { type: Date, default: Date.now },
}, { timestamps: true });

const expenseSchema = new mongoose.Schema({
  groupId: { type: String, required: true },
  description: { type: String, required: true },
  category: { type: String },
  amount: { type: Number, required: true },
  paidBy: { type: String, required: true },
  splits: { type: mongoose.Schema.Types.Mixed, required: true },
  originalAmount: { type: Number },
  originalCurrency: { type: String },
  receiptUrl: { type: String },
  createdAt: { type: Date, default: Date.now },
}, { timestamps: true });

const settlementSchema = new mongoose.Schema({
  from: { type: String, required: true },
  to: { type: String, required: true },
  amount: { type: Number, required: true },
  createdAt: { type: Date, default: Date.now },
}, { timestamps: true });

const preferencesSchema = new mongoose.Schema({
  userId: { type: String, required: true, unique: true },
  displayCurrency: { type: String, default: 'INR' },
}, { timestamps: true });

const notificationSchema = new mongoose.Schema({
  userId: { type: String, required: true, index: true },
  type: { type: String, required: true },
  title: { type: String, required: true },
  message: { type: String, required: true },
  read: { type: Boolean, default: false },
  meta: { type: mongoose.Schema.Types.Mixed },
  createdAt: { type: Date, default: Date.now },
}, { timestamps: true });

const taxCategorySchema = new mongoose.Schema({
  name: { type: String, required: true },
  rate: { type: Number, required: true },
  active: { type: Boolean, default: true },
}, { timestamps: true });

export const User = mongoose.model('User', userSchema);
export const Member = mongoose.model('Member', memberSchema);
export const Group = mongoose.model('Group', groupSchema);
export const Expense = mongoose.model('Expense', expenseSchema);
export const Settlement = mongoose.model('Settlement', settlementSchema);
export const Preferences = mongoose.model('Preferences', preferencesSchema);
export const Notification = mongoose.model('Notification', notificationSchema);
export const TaxCategory = mongoose.model('TaxCategory', taxCategorySchema);
