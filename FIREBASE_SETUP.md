# Firebase & Environment Setup Guide

## Required Environment Variables

Add these to your `.env.local` file:

### Firebase (Authentication & Database)
```bash
# Get from Firebase Console > Project Settings > General
NEXT_PUBLIC_FIREBASE_API_KEY=your_firebase_api_key
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=your-project-id
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=your-project.appspot.com
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=123456789
NEXT_PUBLIC_FIREBASE_APP_ID=1:123456789:web:abcdef

# Firebase Admin SDK (server-side). Required for ID-token checks, Stripe
# linking, and Kaia. Use one of these, not all of them:
#   FIREBASE_SERVICE_ACCOUNT_BASE64  (recommended for Vercel)
#   FIREBASE_SERVICE_ACCOUNT_KEY     (raw JSON, one line)
#   FIREBASE_ADMIN_PROJECT_ID + FIREBASE_ADMIN_CLIENT_EMAIL + FIREBASE_ADMIN_PRIVATE_KEY
FIREBASE_SERVICE_ACCOUNT_BASE64=
```

### Stripe (Payments)
```bash
# Get from Stripe Dashboard > Developers > API keys
STRIPE_SECRET_KEY=sk_live_your_stripe_secret_key
STRIPE_PUBLISHABLE_KEY=pk_live_your_stripe_publishable_key
STRIPE_WEBHOOK_SECRET=whsec_your_webhook_secret
```

### Security
```bash
CRON_SECRET=your_random_cron_secret_here
ADMIN_SECRET=your_random_admin_secret_here
```

---

## Firebase Setup Steps

### 1. Create Firebase Project
1. Go to [Firebase Console](https://console.firebase.google.com/)
2. Click "Add project"
3. Name it (e.g., "kahf-capital")
4. Disable Google Analytics (optional)
5. Click "Create project"

### 2. Enable Authentication
1. Go to **Authentication** > **Sign-in method**
2. Enable **Email/Password**
3. Enable **Google** (optional but recommended)
4. Add your domain to **Authorized domains**

### 3. Create Firestore Database
1. Go to **Firestore Database**
2. Click "Create database"
3. Start in **production mode**
4. Choose a location (e.g., `us-central`)

### 4. Firestore Security Rules
Deploy the rules in `firestore.rules`. Do not use a rule that lets a signed-in user write their whole `users/{uid}` document. That document stores `subscription.status`, which is what the site treats as Pro, and a browser could set it to `active`.

The checked-in rules let a user read and create only their own profile, force a new profile to `subscription.status == "free"`, and let them change `preferences` only. Stripe updates go through the Admin SDK, which bypasses rules. Every other collection (`pending_subscriptions`, `track_record`, `ai_usage`, `kimi_*`) is denied to the browser.

```bash
npx -y firebase-tools@latest deploy --only firestore:rules
```

### 5. Get Firebase Config
1. Go to **Project Settings** > **General**
2. Scroll to "Your apps" > Click web icon `</>`
3. Register app (nickname: "web")
4. Copy the `firebaseConfig` values to your `.env.local`

### 6. Generate Service Account Key (for Admin SDK)
1. Go to **Project Settings** > **Service accounts**
2. Click "Generate new private key"
3. Download the JSON file and do not commit it
4. Base64-encode that file and set `FIREBASE_SERVICE_ACCOUNT_BASE64` in `.env.local` and in Vercel

PowerShell:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\Downloads\your-service-account.json"))
```

---

## Stripe Webhook Setup

### 1. Create Webhook Endpoint
1. Go to [Stripe Dashboard](https://dashboard.stripe.com/) > **Developers** > **Webhooks**
2. Click "Add endpoint"
3. URL: `https://your-domain.com/api/stripe-webhook`
4. Select events:
   - `checkout.session.completed`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.payment_failed`
   - `invoice.payment_succeeded`
5. Copy the webhook signing secret to `STRIPE_WEBHOOK_SECRET`

### 2. Test with Stripe CLI (Local Development)
```bash
# Install Stripe CLI
stripe login

# Forward webhooks to local server
stripe listen --forward-to localhost:3000/api/stripe-webhook

# Copy the webhook secret from CLI output
```

---

## Testing Checklist

- [ ] Firebase Authentication works (signup/login)
- [ ] Firestore saves user data on signup
- [ ] Stripe checkout redirects correctly
- [ ] Stripe webhook updates subscription status
- [ ] Account page shows subscription status

---

## Troubleshooting

### "Firebase not initialized"
- Check all `NEXT_PUBLIC_FIREBASE_*` variables are set
- Restart dev server after changing env variables

### "Webhook signature verification failed"
- Make sure `STRIPE_WEBHOOK_SECRET` matches your webhook endpoint
- For local testing, use Stripe CLI's webhook secret

### "Permission denied" on Firestore
- Check security rules allow authenticated users
- Verify user is logged in before writing

