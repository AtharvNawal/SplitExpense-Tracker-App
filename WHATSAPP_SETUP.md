# WhatsApp Integration Setup Guide

This document explains how to set up WhatsApp integration for Splitwise using Twilio.

## Overview

The WhatsApp integration allows you to:
- **Invite people to groups** via WhatsApp
- **Send payment reminders** when someone owes money

## Prerequisites

1. **Twilio Account** - Sign up at https://www.twilio.com
2. **WhatsApp Business API Access** - Enable WhatsApp in your Twilio account
3. **Verified Business Phone Number** - Get a Twilio phone number with WhatsApp enabled

## Setup Steps

### 1. Get Twilio Credentials

1. Go to https://console.twilio.com
2. Find your **Account SID** and **Auth Token** in the dashboard
3. Go to "Messaging" → "Try it Out" → "Send a WhatsApp Message"
4. Get your **Twilio WhatsApp Number** (e.g., `+7820909186`)

### 2. Update `.env` File

Add these environment variables to your `.env` file:

```
TWILIO_ACCOUNT_SID=your_account_sid_here
TWILIO_AUTH_TOKEN=your_auth_token_here
TWILIO_WHATSAPP_NUMBER=+1234567890
```

Replace the values with your Twilio credentials.

### 3. Update User Phone Number

Users can update their phone number in two ways:

#### Option A: Via API
```javascript
import { updateUserPhone } from './src/utils/db.js';

await updateUserPhone(userId, '+91xxxxxxxxxx');
```

#### Option B: Via Settings UI
Add a phone number field to user settings/profile page.

### 4. Send Invites Via WhatsApp

In the **Groups** component when adding members:

```javascript
import { sendGroupInviteWhatsApp } from './src/utils/db.js';

// Send group invite to member's phone
await sendGroupInviteWhatsApp(
  groupId,
  '+91xxxxxxxxxx',  // Member's phone number
  memberId,
  currentUserId
);
```

### 5. Send Payment Reminders

When settling a payment or sending reminder:

```javascript
import { sendPaymentReminderWhatsApp } from './src/utils/db.js';

// Send payment reminder
await sendPaymentReminderWhatsApp(
  '+91xxxxxxxxxx',   // Debtor's phone number
  'Aditya Kumar',     // Creditor name
  500.50,            // Amount
  'INR'              // Currency
);
```

## API Endpoints

### Update User Phone
```
PATCH /api/user/:userId/phone
Body: { phone: "+91xxxxxxxxxx" }
```

### Send Group Invite
```
POST /api/groups/:groupId/invite-whatsapp
Body: { 
  memberPhone: "+91xxxxxxxxxx",
  memberId: "user-id",
  addedBy: "current-user-id"
}
```

### Send Payment Reminder
```
POST /api/settlements/remind-whatsapp
Body: { 
  payerPhone: "+91xxxxxxxxxx",
  debtorName: "John Doe",
  amount: 500.50,
  currency: "INR"
}
```

## Message Templates

### Group Invite
```
🎉 Hey! {SenderName} invited you to the group "{GroupName}" on Splitwise. Join now to start splitting expenses!
```

### Payment Reminder
```
💰 Hi! A gentle reminder: You owe {CreditorName} {Currency} {Amount}. Let's settle up! 😊
```

## Troubleshooting

### Messages not sending?
1. **Check credentials** - Ensure `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_WHATSAPP_NUMBER` are correct
2. **Check phone format** - Phone numbers must be in E.164 format: `+{country_code}{number}`
   - Example: `+91xxxxxxxxxx` (India), `+1xxxxxxxxxx` (USA)
3. **Check balance** - Ensure your Twilio account has sufficient credits
4. **Verify recipient** - The recipient must have WhatsApp installed and be in supported countries

### Testing Without Real Phone Numbers

1. Add your personal phone to Twilio's sandbox
2. Use your phone number to test invites and reminders
3. Visit: https://www.twilio.com/console/sms/whatsapp/sandbox

## Cost Considerations

- Twilio WhatsApp messages are **not free**
- Typical cost: ~$0.05 - $0.10 per message (varies by country)
- Set up billing alerts in your Twilio dashboard

## Database Updates

The `User` model now includes:
- `phone` (String, optional) - User's WhatsApp-enabled phone number

## Next Steps

1. Install Twilio: `npm install` (already in package.json)
2. Configure `.env` with Twilio credentials
3. Test with your phone number
4. Integrate WhatsApp buttons in UI components

For more details, visit: https://www.twilio.com/docs/whatsapp
