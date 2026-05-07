import nodemailer from 'nodemailer';

let transporter;

function isEmailConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_PORT && process.env.SMTP_FROM);
}

function getTransporter() {
  if (!isEmailConfigured()) {
    return null;
  }

  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_SECURE || 'false') === 'true',
      auth: process.env.SMTP_USER && process.env.SMTP_PASS
        ? {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS,
          }
        : undefined,
    });
  }

  return transporter;
}

export async function sendEmail({ to, subject, text, html }) {
  const mailer = getTransporter();
  if (!mailer) {
    const reason = 'SMTP is not configured. Add SMTP_HOST, SMTP_PORT, SMTP_FROM, and optionally SMTP_USER/SMTP_PASS in .env.';
    console.warn(`⚠️ Email not sent: ${reason}`);
    return { sent: false, reason: 'smtp_not_configured', message: reason };
  }

  if (!to) {
    return { sent: false, reason: 'missing_recipient' };
  }

  if (!process.env.SMTP_FROM) {
    return { sent: false, reason: 'missing_smtp_from', message: 'SMTP_FROM is missing in .env.' };
  }

  await mailer.sendMail({
    from: process.env.SMTP_FROM,
    to,
    subject,
    text,
    html,
  });

  return { sent: true };
}

export function buildInviteEmail({ recipientName, groupName, inviterName, inviteUrl }) {
  const safeRecipientName = recipientName || 'there';
  const safeGroupName = groupName || 'your group';
  const safeInviterName = inviterName || 'A friend';

  return {
    subject: `You were added to ${safeGroupName} on SplitTracker`,
    text: `${safeInviterName} added you to the group "${safeGroupName}".\n\nJoin and view updates: ${inviteUrl}`,
    html: `
      <p>Hi ${safeRecipientName},</p>
      <p><strong>${safeInviterName}</strong> added you to the group <strong>${safeGroupName}</strong>.</p>
      <p><a href="${inviteUrl}">Join group and view updates</a></p>
    `,
  };
}

export function buildExpenseEmail({ recipientName, groupName, payerName, description, amountInInr, appUrl }) {
  const safeRecipientName = recipientName || 'there';
  const safeGroupName = groupName || 'your group';
  const safePayerName = payerName || 'A member';
  const safeDescription = description || 'New expense';

  return {
    subject: `Expense update in ${safeGroupName}`,
    text: `Hi ${safeRecipientName},\n\n${safePayerName} added a new expense in ${safeGroupName}.\nExpense: ${safeDescription}\nAmount (INR): ${amountInInr}\n\nOpen app: ${appUrl}`,
    html: `
      <p>Hi ${safeRecipientName},</p>
      <p><strong>${safePayerName}</strong> added a new expense in <strong>${safeGroupName}</strong>.</p>
      <p>Expense: <strong>${safeDescription}</strong><br/>Amount (INR): <strong>${amountInInr}</strong></p>
      <p><a href="${appUrl}">Open SplitTracker</a></p>
    `,
  };
}
