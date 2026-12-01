# SaaS subscription billing and owner portal

The platform owner (role `PlatformOwner`) sells subscriptions to schools. This module covers plans, per-school subscriptions, invoices, payments, receipts, notifications, WhatsApp messages and enabling or disabling a school's logins.

Database: `database/modules/40_saas_billing.sql` (schema `billing`, applied by `apply-all.ps1` after module 39). Re-running it is safe.

## Who sees what

| Portal | URL | Who | What |
|--------|-----|-----|------|
| Owner portal | `/owner/login`, then `/owner` | `PlatformOwner` only (one account for owner and developer; development login `platform.owner`, created by the dev seeder) | Dashboard, schools, plans, invoices and payments, notifications and WhatsApp messages |
| School billing | `/billing` | School users with `billing.view` (SchoolAdmin; Principal and Accountant view only). `billing.pay` (SchoolAdmin) is needed to pay or edit the contact | Own plan, expiry, invoices, receipts, notifications, pay online, send payment details to WhatsApp |
| Public pay link | `/subscription-pay/:token` | Anyone holding the unguessable 64-character invoice link (sent on WhatsApp) | Pay one invoice and open its receipts |

The owner and school sign-ins are separate. The owner sign-in accepts only `PlatformOwner`; the school sign-in refuses `PlatformOwner`. There is one account for the project owner and developer: `platform.owner`. It cannot use the school sign-in. Developers should test changes on a local or staging database, or in a test school created from the owner portal, not on live schools.

## Plans (dynamic)

A plan has a billing cycle (`Monthly` or `Yearly`), a fixed price (`base_price`), a price per active student (`per_student_price`), trial days and grace days. Combine them freely:

| Plan type | base_price | per_student_price | Invoice amount |
|-----------|-----------|-------------------|----------------|
| Fixed price | > 0 | 0 | base_price |
| Per student | 0 | > 0 | per_student_price x active students at invoice time |
| Fixed + per student | > 0 | > 0 | both added |

When a plan is assigned, its prices are copied to the school's subscription. The owner can then override base price, per-student price, discount %, cycle, grace days and trial days for that school only. Changing a plan later never changes invoices already issued.

## Lifecycle

`current_period_end` is the last covered day. Dates use the Asia/Kolkata billing day.

1. A new subscription starts as `Trial` for `trial_days` (0 means the first invoice is due at once).
2. Seven days before `current_period_end` the engine issues the next invoice (due on the last covered day) and notifies the school (in-app and WhatsApp).
3. Reminders go out 3, 1 and 0 days before the due date.
4. After the due date the school is `Grace` for `grace_days` (the free cooling period). The owner and the school get an overdue notification, repeated every 3 days.
5. After the grace period the school is `Expired`. With `auto_restrict` on, every API except sign-in, billing and public pay links answers HTTP 402, and the app redirects to the Billing page. The owner is notified.
6. Paying the invoice in full extends `current_period_end` and the school is `Active` again. If it pays after the grace period, coverage restarts from the payment date.
7. A priced plan with no active students yet (a brand-new school) is extended one month at a time instead of getting a free cycle. A genuinely free plan (both prices 0) or a 100% discount covers the whole cycle.

The engine runs in `BillingScheduler` (every `Billing:RefreshMinutes`, default 30; turn off with `Billing:SchedulerEnabled=false`) and from the owner's "Run billing check now" button. Every notification is de-duplicated in the database, so repeated runs never repeat a message.

## Owner controls

- Onboard a school (school, first admin login, plan, contact).
- Change plan, prices, discount, grace days, auto-restrict, billing contact.
- Add free days (also moves any open invoice).
- Cancel or resume a subscription.
- Generate an invoice now, cancel an unpaid invoice.
- Record an offline payment (cash, bank transfer, UPI, cheque), full or part.
- Enable or disable all logins of a school. Disabling ends open sessions at once, blocks sign-in with a clear message and keeps the data.
- Enable, disable or reset the password of an individual school admin login.
- See overdue schools, expiring schools, collected amounts and outstanding amounts on the dashboard.

## Payments and receipts

- Online: the same gateway adapter as fee payments (`Payments:Provider` = `Mock` for development, `Razorpay` with `Payments:Razorpay:KeyId` and the secret). The server verifies the gateway signature before booking anything. The Mock gateway is refused in Production.
- Every successful payment gets a number (`SRC-YYYY-000001`) and a receipt shown on screen (print) and as a PDF. Invoices have PDFs too (`INV-YYYY-000001`).
- Online payments are always for the full balance. Part payments are offline only.

## WhatsApp

Messages go to the school's billing contact (or the school phone): invoice issued, expiring, overdue, expired and payment receipt. They are written to the shared outbox with category `Billing`.

- `WhatsApp:Provider = Cloud`: sent automatically (receipts include the PDF).
- `WhatsApp:Provider = Manual` (default): messages wait as `Pending`. The owner opens them from Notifications > WhatsApp messages (or the result popup), taps Open WhatsApp and the message is marked sent. A school admin can also press "Send details to WhatsApp" on the Billing page.

Real WhatsApp and Razorpay credentials still have to be supplied in configuration.

## API

Owner (`api/owner`, role `PlatformOwner`): `dashboard`, `refresh`, `plans`, `schools`, `schools/{id}` (+ `/subscription`, `/extend`, `/subscription/state`, `/access`, `/invoices/generate`), `users/{id}/active`, `users/{id}/password`, `invoices` (+ `/{id}`, `/pdf`, `/cancel`, `/remind`), `payments` (+ `/{id}`, `/pdf`, `/whatsapp`), `notifications`, `messages`.

School (`api/billing`): `summary`, `invoices`, `payments`, `invoices/{id}/order`, `invoices/{id}/verify`, `invoices/{id}/whatsapp`, `payments/{id}/whatsapp`, `contact`, `notifications`. Always scoped to the caller's own school.

Public (`api/public/subscription/{token}`): info, `order`, `verify`, `receipt/{paymentId}`, `receipt/{paymentId}/pdf`, `invoice/pdf`. Rate limited per IP.

## Known limits

- No automated tests were written for this module, as requested. It was exercised over HTTP against PostgreSQL 18. The Angular screens compile but were not clicked through in a browser.
- PDF layouts were checked for generation and size, not visually.
- Tax (GST) is not modelled.
- The access gate caches each school's state for 30 seconds, so a payment can take up to 30 seconds to lift the restriction on other API instances. The instance that took the payment clears its own cache at once.
- Schools that existed before this module have no subscription and are not restricted until the owner assigns one.
