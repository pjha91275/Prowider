# Prowider – Lead Generation & Automatic Distribution System

**Working live demo URL:** https://prowider-hub.vercel.app/

A full-stack Next.js (TypeScript) + MongoDB (Mongoose) application that collects customer service enquiries, enforces database-level deduplication, automatically distributes each lead to **exactly 3 eligible providers** using mandatory + persistent round-robin rules, updates all open provider dashboards in real time via Server-Sent Events (SSE), and processes HMAC-signed, idempotent subscription payment webhooks.

---

## Live Pages

| Route | Purpose |
| --- | --- |
| `/` | Architecture overview, allocation rules matrix, and provider setup summary |
| `/request-service` | Public customer enquiry form (validates uniqueness & auto-distributes leads) |
| `/dashboard` | Common real-time dashboard displaying all 8 providers, quotas, search, service filter & pagination |
| `/test-tools` | Protected testing panel for concurrency tests (10x/20x), duplicate race tests, webhook simulation, pending lead retries, notification retries & provider active/inactive toggles |

---

## Tech Stack

- **Frontend:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, Lucide Icons
- **Backend:** Next.js API Routes (Node.js runtime)
- **Database:** MongoDB + Mongoose 8 (ACID multi-document transactions + compound unique indexes)
- **Validation:** Zod
- **Real-Time Updates:** Server-Sent Events (`/api/events`) watching an atomic MongoDB `SystemState.version` counter, paired with smart version-checked fallback polling (works seamlessly on stateless Vercel serverless!)
- **Deployment Target:** Vercel + MongoDB Atlas (free M0 replica set or higher)

---

## Initial Setup & Rules Matrix

### 8 Providers (10 Monthly Leads Quota Each)

| Provider | Services Offered | Monthly Quota |
| --- | --- | --- |
| Provider 1 | Service 1, Service 3 | 10 |
| Provider 2 | Service 1, Service 3 | 10 |
| Provider 3 | Service 1, Service 3 | 10 |
| Provider 4 | Service 1, Service 3 | 10 |
| Provider 5 | Service 2, Service 3 | 10 |
| Provider 6 | Service 2, Service 3 | 10 |
| Provider 7 | Service 2, Service 3 | 10 |
| Provider 8 | Service 2, Service 3 | 10 |

### Automatic Distribution Rules

| Service | Mandatory Provider(s) | Rotating Pool | Total Assigned |
| --- | --- | --- | --- |
| **Service 1** | Provider 1 | Providers 2, 3, 4 (pick 2) | 3 |
| **Service 2** | Provider 5 | Providers 6, 7, 8 (pick 2) | 3 |
| **Service 3** | Providers 1, 4 | Providers 2, 3, 5, 6, 7, 8 (pick 1) | 3 |

> If any mandatory provider is **inactive** or has **exhausted its monthly quota (10/10)** — or if fewer than 3 eligible providers remain — the system **never violates the rules or creates partial assignments**. Instead, it persists the lead with `status: "pending_allocation"` and records the exact `pendingReason`.

---

## Local Installation & Running

### 1. Prerequisites
- Node.js 20+ (tested on Node 24)
- A MongoDB replica set URI (MongoDB Atlas free M0 tier works out of the box and supports multi-document ACID transactions)

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env.local` and fill in your values:

```bash
cp .env.example .env.local
```

| Variable | Description |
| --- | --- |
| `MONGODB_URI` | MongoDB connection string (MongoDB Atlas recommended) |
| `MONGODB_DB_NAME` | Database name (default: `prowider`) |
| `WEBHOOK_SECRET` | Shared HMAC-SHA256 secret used to sign & verify `/api/webhook/payment-success` |
| `TEST_TOOLS_SECRET` | Passphrase required to unlock `/test-tools` and call `/api/test/*` & `/api/subscribe` |
| `SESSION_SECRET` | Separate secret for signing the `/test-tools` HttpOnly session cookie |
| `SIMULATE_NOTIFICATION_FAILURE` | Set to `true` to simulate global email failures (optional) |
| `MONGODB_USE_TRANSACTIONS` | Keep `true` for MongoDB Atlas / replica sets (`false` only for standalone local `mongod`) |

### 4. Seed the Database (Idempotent)
```bash
npm run seed
```
*(API routes also run an idempotent `ensureSeeded()` check automatically on first request against a fresh database.)*

### 5. Start Development Server
```bash
npm run dev
```
Open:
- `http://localhost:3000/request-service`
- `http://localhost:3000/dashboard`
- `http://localhost:3000/test-tools`

### 6. Run Verification Commands
```bash
npm run typecheck
npm test
npm run lint
npm run build
```

---

## Database Setup & Vercel Deployment

1. **Create a MongoDB Atlas Cluster (Free M0):**
   - Create a database user and password.
   - Under *Network Access*, allow `0.0.0.0/0` so Vercel serverless functions can connect.
   - Copy the `mongodb+srv://...` connection string.
2. **Push Repository to GitHub.**
3. **Import into Vercel:**
   - Framework Preset: **Next.js**
   - Add all environment variables from `.env.example`:
     - `MONGODB_URI`
     - `MONGODB_DB_NAME=prowider`
     - `WEBHOOK_SECRET` (generate a strong random string)
     - `TEST_TOOLS_SECRET` (passphrase shared with reviewers for `/test-tools`)
     - `SESSION_SECRET` (strong random string)
     - `MONGODB_USE_TRANSACTIONS=true`
4. **Deploy.** After the first deploy, hit `GET /api/health` to confirm `"status": "healthy"` and `"database": "connected"`. The 3 services, 8 providers, persistent rotation cursors, and unique indexes initialize automatically on the first request (or run `npm run seed` locally against the Atlas URI).

---

## Database Design (MongoDB + Mongoose)

```mermaid
erDiagram
    SERVICE ||--o| ALLOCATION_STATE : "tracks rotation cursor"
    SERVICE ||--o{ LEAD : "categorizes"
    LEAD ||--o{ LEAD_ASSIGNMENT : "distributed to (exact 3)"
    PROVIDER ||--o{ LEAD_ASSIGNMENT : "receives"
    LEAD_ASSIGNMENT ||--|| NOTIFICATION_LOG : "tracks email delivery"
    PROVIDER ||--o{ PAYMENT : "requests subscription"
    PAYMENT ||--o{ WEBHOOK_EVENT : "idempotency ledger"
```

| Collection | Key Fields | Critical Unique Indexes |
| --- | --- | --- |
| `services` | `code`, `name`, `requiredProviders`, `mandatoryProviderCodes[]`, `poolProviderCodes[]`, `isActive` | `{ code: 1 }` |
| `providers` | `code`, `name`, `email`, `servicesOffered[]`, `monthlyQuota` (10), `usedQuota`, `isActive`, `subscriptionStatus`, `quotaResetAt` | `{ code: 1 }` |
| `leads` | `customerName`, `mobile`, `city`, `serviceCode`, `description`, `status` (`allocated` \| `pending_allocation`), `pendingReason`, `assignedProviderCodes[]` | **`{ mobile: 1, serviceCode: 1 }`** (prevents duplicate enquiries per service even under concurrency) |
| `lead_assignments` | `leadId`, `providerCode`, `serviceCode`, `assignmentType` (`mandatory` \| `rotating`), denormalized customer info, `assignedAt`, `notificationStatus` | **`{ leadId: 1, providerCode: 1 }`** (prevents duplicate provider assignment) |
| `allocation_states` | `serviceCode`, `poolProviderCodes[]`, `cursor`, `totalAllocations`, `lastAssignedPoolCodes[]` | `{ serviceCode: 1 }` (persists round-robin state across restarts) |
| `notification_logs` | `leadId`, `assignmentId`, `providerCode`, `channel`, `recipient`, `status` (`pending` \| `sent` \| `failed`), `attempts`, `lastError` | **`{ assignmentId: 1, channel: 1 }`** (safe retries without duplicate logs/assignments) |
| `payments` | `paymentId`, `orderId`, `providerCode`, `amount`, `currency`, `status` (`pending` \| `succeeded` \| `failed`), `webhookEventId`, `paidAt` | `{ paymentId: 1 }`, `{ orderId: 1 }` |
| `webhook_events` | `eventId`, `paymentId`, `providerCode`, `eventType`, `processedAt` | **`{ eventId: 1 }`** (atomic DB-level duplicate webhook lock) |
| `webhook_audit_logs` | `eventId`, `paymentId`, `eventType`, `signatureValid`, `processingStatus`, `httpStatus`, `message`, `receivedAt` | Audit history including rejected/duplicate calls |
| `system_states` | `key` (`"global"`), `version`, `lastEventType`, `lastEventAt` | `{ key: 1 }` (drives live SSE + polling updates) |

---

## How Lead Distribution & Concurrency Are Handled

1. **Mobile Normalization:** Inputs like `+91 99999-99999`, `09999999999`, and `9999999999` normalize to `9999999999` before validation and storage.
2. **Multi-Document ACID Transactions:** `submitAndDistributeLead()` runs inside MongoDB `withTransaction` (`readConcern: 'snapshot'`, `writeConcern: 'majority'`).
3. **Serialized Fair Round-Robin:** Inside the transaction, the engine performs an atomic touch on the service's `AllocationState` document. When 20 requests hit Service 1 simultaneously, MongoDB serializes concurrent transactions cleanly; losers receive a `TransientTransactionError` (`WriteConflict` 112) and retry automatically with jittered backoff against the freshly persisted `cursor`.
4. **Strict Quota Enforcement:** Each provider's quota is incremented with a conditional atomic filter:
   ```ts
   { code: providerCode, isActive: true, $expr: { $lt: ['$usedQuota', '$monthlyQuota'] } }
   ```
   A provider can **never** exceed 10 leads/month.
5. **No Partial Allocations:** Mandatory providers are verified first; pool providers are selected next. Only when **all 3** eligible providers are confirmed do quotas increment and all 3 `LeadAssignment` + `NotificationLog` documents commit together. Otherwise, the lead commits as `pending_allocation` with the reason recorded and zero quotas consumed.
6. **Database-Level Deduplication:** If 5 simultaneous requests arrive with the same `(mobile, serviceCode)`, MongoDB's unique index `uniq_mobile_service` throws `E11000` for 4 of them, returning HTTP `409 Conflict` with zero quota side effects.

---

## Webhook Security & Duplicate Prevention

- **Never activates from frontend:** `POST /api/subscribe` strictly creates a `pending` payment record and never modifies provider quotas or subscription status.
- **HMAC-SHA256 Signature Verification:** `POST /api/webhook/payment-success` reads the raw request body (`await req.text()`), computes `HMAC-SHA256(rawBody, WEBHOOK_SECRET)`, and compares it against the `x-webhook-signature` header using `crypto.timingSafeEqual`. Missing or invalid signatures fail closed with **HTTP 401** and are recorded in `webhook_audit_logs`.
- **Two-Layer Idempotency:**
  1. Unique index on `webhook_events.eventId` atomically rejects replayed or concurrent duplicate events with **HTTP 409**.
  2. Atomic transition guard on `payments` (`{ paymentId, status: 'pending' } -> 'succeeded'`) guarantees that even a different `eventId` targeting an already-paid `paymentId` can never reset a provider's quota twice.
- **Failed Payments:** `eventType: "payment.failed"` marks the payment `failed`, records the event in audit history, and leaves provider status and quota untouched.
- **Protected Testing Controls:** `/test-tools` and all `/api/test/*` & `/api/subscribe` routes require either a valid HMAC-signed HttpOnly session cookie (obtained via `POST /api/test/auth`) or the `x-test-secret` header matching `TEST_TOOLS_SECRET`. `WEBHOOK_SECRET` never leaves the server.

---

## Error Handling & Notification Recovery

Email notifications are **decoupled** from the core lead allocation transaction:
1. Inside the transaction, `Lead`, 3 `LeadAssignment` docs, and 3 `NotificationLog` docs (`status: "pending"`) commit atomically.
2. **After** the commit succeeds, `dispatchNotifications()` sends each email (or records a simulated failure if enabled).
3. If an email fails, the lead and its 3 assignments are **never lost** — only the `NotificationLog` is marked `failed` with `lastError` and `attempts` incremented.
4. Clicking **Retry** in `/test-tools` (or calling `POST /api/notifications/retry`) retries only failed `NotificationLog` documents without duplicating assignments or touching quotas.

---

## API Documentation

### Public Endpoints

#### `GET /api/health`
Returns database connectivity status and current `systemVersion`.

#### `GET /api/services`
Lists the 3 services, their mandatory/rotating rules, and persistent rotation cursor state.

#### `POST /api/leads`
Submits a customer enquiry and triggers atomic lead distribution.
- **Request Body:**
  ```json
  {
    "customerName": "Rahul Sharma",
    "mobile": "9999999999",
    "city": "Hyderabad",
    "serviceCode": "service-1",
    "description": "Need 2BHK home shifting next Monday."
  }
  ```
- **Responses:**
  - `201 Created` (`code: "ALLOCATED"`) — saved and assigned to 3 providers
  - `201 Created` (`code: "PENDING_ALLOCATION"`) — saved as pending with `pendingReason`
  - `409 Conflict` (`code: "DUPLICATE_LEAD"`) — same mobile + same service already exists
  - `400 Bad Request` (`code: "VALIDATION_ERROR"`) — invalid input fields

#### `GET /api/dashboard`
Returns all 8 providers, quotas, received leads, round-robin cursor state, and summary counts.
- **Query Params:** `search`, `service` (`service-1` | `service-2` | `service-3`), `page`, `pageSize`, `provider`, `version` (fast-path returns `{ unchanged: true }` if matched).

#### `GET /api/events`
Server-Sent Events (`text/event-stream`) emitting `connected` and `update` events whenever `SystemState.version` changes in MongoDB.

#### `POST /api/webhook/payment-success`
Payment gateway webhook callback.
- **Required Header:** `x-webhook-signature: <hex HMAC-SHA256 of raw body using WEBHOOK_SECRET>`
- **Request Body:**
  ```json
  {
    "eventId": "evt_unique_12345",
    "eventType": "payment.succeeded",
    "paymentId": "pay_...",
    "providerCode": "provider-1"
  }
  ```
- **Responses:** `200 OK` (processed or failed payment logged), `401 Unauthorized` (invalid/missing signature), `409 Conflict` (duplicate eventId or already-settled payment), `404 Not Found` (unknown paymentId).

### Protected Endpoints (require `/test-tools` cookie or `x-test-secret` header)

| Method & Path | Description |
| --- | --- |
| `GET / POST / DELETE /api/test/auth` | Check, unlock, or lock the `/test-tools` session cookie |
| `POST /api/subscribe` | Create a **pending** payment record for `{ providerCode }` |
| `POST /api/test/simulate-webhook` | Server-side signed simulation (`success`, `fail`, `duplicate`, `invalid_signature`) |
| `GET /api/test/overview` | Providers, cursors, pending leads, failed notifications, payments & webhook logs |
| `PATCH /api/test/provider` | Toggle a provider's `isActive` flag to test mandatory-inactive handling |
| `POST /api/leads/:id/retry` | Retry allocation for a single pending lead |
| `POST /api/test/retry-pending` | Retry allocation for all pending leads (FIFO) |
| `POST /api/notifications/retry` | Retry failed email notifications (single `notificationId` or all) |
| `POST /api/test/reset` | Reset test data and restore all 8 providers to `0/10` quota |
| `POST /api/test/seed` | Trigger idempotent seeding manually |
