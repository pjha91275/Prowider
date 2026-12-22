'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Lock,
  Unlock,
  LogOut,
  Zap,
  Play,
  Copy,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  RefreshCw,
  RotateCcw,
  CreditCard,
  MailWarning,
  Clock,
  Loader2,
  Power,
  AlertTriangle,
} from 'lucide-react';
import { StatusBadge } from './StatusBadge';

interface ProviderRow {
  code: string;
  name: string;
  email: string;
  servicesOffered: string[];
  monthlyQuota: number;
  usedQuota: number;
  remainingQuota: number;
  isActive: boolean;
  subscriptionStatus: string;
  quotaResetAt: string;
}

interface PendingLeadRow {
  id: string;
  customerName: string;
  mobile: string;
  city: string;
  serviceCode: string;
  serviceName: string;
  description: string;
  pendingReason: string | null;
  allocationAttempts: number;
  createdAt: string;
}

interface FailedNotificationRow {
  id: string;
  leadId: string;
  providerCode: string;
  providerName: string;
  recipient: string;
  subject: string;
  status: string;
  attempts: number;
  lastError: string | null;
  lastAttemptAt: string | null;
}

interface PaymentRow {
  paymentId: string;
  orderId: string;
  providerCode: string;
  providerName: string;
  planName: string;
  amount: number;
  currency: string;
  status: 'pending' | 'succeeded' | 'failed';
  webhookEventId: string | null;
  failureReason: string | null;
  paidAt: string | null;
  createdAt: string;
}

interface WebhookLogRow {
  id: string;
  eventId: string | null;
  paymentId: string | null;
  providerCode: string | null;
  eventType: string;
  signatureValid: boolean;
  processingStatus: string;
  httpStatus: number;
  message: string;
  receivedAt: string;
}

interface AllocationStateRow {
  serviceCode: string;
  cursor: number;
  totalAllocations: number;
  poolProviderCodes: string[];
  lastAssignedPoolCodes: string[];
}

interface TestOverview {
  ok: boolean;
  systemVersion: number;
  stats: {
    totalLeads: number;
    allocatedLeads: number;
    pendingLeadsCount: number;
    failedNotificationsCount: number;
    sentNotifications: number;
  };
  providers: ProviderRow[];
  allocationStates: AllocationStateRow[];
  pendingLeads: PendingLeadRow[];
  failedNotifications: FailedNotificationRow[];
  payments: PaymentRow[];
  webhookLogs: WebhookLogRow[];
}

interface LogEntry {
  id: string;
  timestamp: string;
  action: string;
  tone: 'success' | 'warning' | 'error' | 'info';
  summary: string;
  details?: string;
}

const CITIES = ['Hyderabad', 'Bengaluru', 'Mumbai', 'Pune', 'Delhi', 'Chennai'];
const FIRST_NAMES = ['Aarav', 'Priya', 'Vikram', 'Ananya', 'Rohan', 'Sneha', 'Karthik', 'Neha'];

function randomMobile(): string {
  const suffix = String(Math.floor(100000000 + Math.random() * 899999999));
  return `9${suffix}`;
}

function buildTestLeadPayload(
  serviceChoice: string,
  index: number,
  options?: { fixedMobile?: string; simulateNotificationFailure?: boolean }
) {
  const services = ['service-1', 'service-2', 'service-3'];
  const svc =
    serviceChoice === 'random' ? services[index % services.length] : serviceChoice;
  const name = `${FIRST_NAMES[index % FIRST_NAMES.length]} Test ${Math.floor(Math.random() * 900 + 100)}`;
  const city = CITIES[index % CITIES.length];
  return {
    customerName: name,
    mobile: options?.fixedMobile || randomMobile(),
    city,
    serviceCode: svc,
    description: `Automated test enquiry #${index + 1} for ${svc.replace('service-', 'Service ')} from ${city}.`,
    simulateNotificationFailure: Boolean(options?.simulateNotificationFailure),
  };
}

export function TestToolsClient() {
  const [authLoading, setAuthLoading] = useState(true);
  const [authorized, setAuthorized] = useState(false);
  const [authConfigured, setAuthConfigured] = useState(true);
  const [secretInput, setSecretInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const [overview, setOverview] = useState<TestOverview | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);

  // Controls
  const [leadService, setLeadService] = useState<'service-1' | 'service-2' | 'service-3' | 'random'>('service-1');
  const [simNotifFail, setSimNotifFail] = useState(false);
  const [subProvider, setSubProvider] = useState('provider-1');
  const [selectedPaymentId, setSelectedPaymentId] = useState('');
  const [lastWebhookEventId, setLastWebhookEventId] = useState('');

  const addLog = useCallback(
    (entry: Omit<LogEntry, 'id' | 'timestamp'>) => {
      setLogs((prev) => [
        {
          ...entry,
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          timestamp: new Date().toLocaleTimeString(),
        },
        ...prev.slice(0, 29),
      ]);
    },
    []
  );

  const fetchOverview = useCallback(async () => {
    const res = await fetch('/api/test/overview', { cache: 'no-store' });
    if (res.status === 401) {
      setAuthorized(false);
      return;
    }
    const json = (await res.json()) as TestOverview & { message?: string };
    if (res.ok && json.ok) {
      setOverview(json);
      if (json.payments.length > 0 && !selectedPaymentId) {
        setSelectedPaymentId(json.payments[0].paymentId);
      }
    }
  }, [selectedPaymentId]);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/test/auth', { cache: 'no-store' });
        const json = await res.json();
        setAuthConfigured(Boolean(json.configured));
        setAuthorized(Boolean(json.authorized));
        if (json.authorized) {
          await fetchOverview();
        }
      } catch {
        // Ignore
      } finally {
        setAuthLoading(false);
      }
    })();
  }, [fetchOverview]);

  async function handleUnlock(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setUnlocking(true);
    try {
      const res = await fetch('/api/test/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret: secretInput }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setAuthError(json.message || 'Invalid passphrase.');
        return;
      }
      setAuthorized(true);
      setSecretInput('');
      addLog({
        action: 'AUTH',
        tone: 'success',
        summary: 'Testing panel unlocked with server-verified HttpOnly session cookie.',
      });
      await fetchOverview();
    } catch {
      setAuthError('Unable to verify passphrase.');
    } finally {
      setUnlocking(false);
    }
  }

  async function handleLock() {
    await fetch('/api/test/auth', { method: 'DELETE' });
    setAuthorized(false);
    setOverview(null);
  }

  async function runSingleLead() {
    setBusyAction('single');
    const started = performance.now();
    try {
      const payload = buildTestLeadPayload(leadService, Math.floor(Math.random() * 100), {
        simulateNotificationFailure: simNotifFail,
      });
      const res = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      const ms = Math.round(performance.now() - started);
      addLog({
        action: 'SINGLE LEAD',
        tone:
          json.code === 'ALLOCATED'
            ? simNotifFail
              ? 'warning'
              : 'success'
            : json.code === 'PENDING_ALLOCATION'
              ? 'warning'
              : 'error',
        summary: `[HTTP ${res.status} · ${ms}ms] ${json.message}`,
        details: JSON.stringify({ sent: payload, response: json }, null, 2),
      });
      await fetchOverview();
    } finally {
      setBusyAction(null);
    }
  }

  async function runBatchLeads(count: number, duplicateMode = false) {
    setBusyAction(duplicateMode ? 'dup-race' : `batch-${count}`);
    const started = performance.now();
    const sharedMobile = duplicateMode ? randomMobile() : undefined;

    try {
      const payloads = Array.from({ length: count }, (_, idx) =>
        buildTestLeadPayload(leadService, idx, {
          fixedMobile: sharedMobile,
          simulateNotificationFailure: simNotifFail,
        })
      );

      const results = await Promise.all(
        payloads.map(async (payload) => {
          try {
            const res = await fetch('/api/leads', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            });
            const json = await res.json();
            return { status: res.status, code: json.code, message: json.message };
          } catch (err) {
            return {
              status: 0,
              code: 'NETWORK_ERROR',
              message: err instanceof Error ? err.message : 'Request failed',
            };
          }
        })
      );

      const ms = Math.round(performance.now() - started);
      const allocated = results.filter((r) => r.code === 'ALLOCATED').length;
      const pending = results.filter((r) => r.code === 'PENDING_ALLOCATION').length;
      const duplicates = results.filter((r) => r.code === 'DUPLICATE_LEAD').length;
      const errors = results.filter(
        (r) => !['ALLOCATED', 'PENDING_ALLOCATION', 'DUPLICATE_LEAD'].includes(r.code)
      ).length;

      addLog({
        action: duplicateMode ? `DUPLICATE RACE (${count}x)` : `CONCURRENT BATCH (${count}x)`,
        tone: errors > 0 ? 'error' : duplicates > 0 || pending > 0 ? 'warning' : 'success',
        summary: `[${ms}ms] ${count} simultaneous requests -> Allocated: ${allocated}, Pending: ${pending}, Duplicates blocked (409): ${duplicates}, Errors: ${errors}`,
        details: JSON.stringify(
          duplicateMode
            ? { mobile: sharedMobile, service: leadService, results }
            : { allocated, pending, duplicates, errors, sample: results.slice(0, 8) },
          null,
          2
        ),
      });
      await fetchOverview();
    } finally {
      setBusyAction(null);
    }
  }

  async function toggleProviderActive(prov: ProviderRow) {
    setBusyAction(`toggle-${prov.code}`);
    try {
      const res = await fetch('/api/test/provider', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerCode: prov.code, isActive: !prov.isActive }),
      });
      const json = await res.json();
      addLog({
        action: 'PROVIDER TOGGLE',
        tone: res.ok ? 'info' : 'error',
        summary: `[HTTP ${res.status}] ${json.message}`,
      });
      await fetchOverview();
    } finally {
      setBusyAction(null);
    }
  }

  async function createSubscription(providerCode: string) {
    setBusyAction(`sub-${providerCode}`);
    try {
      const res = await fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerCode }),
      });
      const json = await res.json();
      if (res.ok && json.payment?.paymentId) {
        setSelectedPaymentId(json.payment.paymentId);
      }
      addLog({
        action: 'CREATE SUBSCRIPTION',
        tone: res.ok ? 'info' : 'error',
        summary: `[HTTP ${res.status}] ${json.message}`,
        details: JSON.stringify(json, null, 2),
      });
      await fetchOverview();
    } finally {
      setBusyAction(null);
    }
  }

  async function simulateWebhook(mode: 'success' | 'fail' | 'duplicate' | 'invalid_signature') {
    if (!selectedPaymentId) {
      addLog({
        action: 'WEBHOOK SIM',
        tone: 'warning',
        summary: 'Create or select a payment record first.',
      });
      return;
    }
    setBusyAction(`wh-${mode}`);
    try {
      const res = await fetch('/api/test/simulate-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          paymentId: selectedPaymentId,
          ...(mode === 'duplicate' && lastWebhookEventId ? { eventId: lastWebhookEventId } : {}),
        }),
      });
      const json = await res.json();
      if (mode !== 'duplicate' && json.eventId && json.webhookHttpStatus === 200) {
        setLastWebhookEventId(json.eventId);
      }
      const tone =
        mode === 'invalid_signature' || mode === 'duplicate'
          ? json.webhookHttpStatus >= 400
            ? 'warning'
            : 'error'
          : mode === 'fail'
            ? 'warning'
            : json.ok
              ? 'success'
              : 'error';
      addLog({
        action: `WEBHOOK: ${mode.toUpperCase()}`,
        tone,
        summary: `[Webhook HTTP ${json.webhookHttpStatus}] ${json.message}`,
        details: JSON.stringify(json, null, 2),
      });
      await fetchOverview();
    } finally {
      setBusyAction(null);
    }
  }

  async function retryPending(leadId?: string) {
    setBusyAction(leadId ? `retry-lead-${leadId}` : 'retry-all-pending');
    try {
      const url = leadId ? `/api/leads/${leadId}/retry` : '/api/test/retry-pending';
      const res = await fetch(url, { method: 'POST' });
      const json = await res.json();
      addLog({
        action: leadId ? 'RETRY LEAD' : 'RETRY ALL PENDING',
        tone: res.ok ? 'success' : 'error',
        summary: `[HTTP ${res.status}] ${json.message}`,
        details: JSON.stringify(json, null, 2),
      });
      await fetchOverview();
    } finally {
      setBusyAction(null);
    }
  }

  async function retryNotifications(notificationId?: string) {
    setBusyAction(notificationId ? `retry-notif-${notificationId}` : 'retry-all-notif');
    try {
      const res = await fetch('/api/notifications/retry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(notificationId ? { notificationId } : {}),
      });
      const json = await res.json();
      addLog({
        action: notificationId ? 'RETRY EMAIL' : 'RETRY ALL EMAILS',
        tone: res.ok ? 'success' : 'error',
        summary: `[HTTP ${res.status}] ${json.message}`,
        details: JSON.stringify(json, null, 2),
      });
      await fetchOverview();
    } finally {
      setBusyAction(null);
    }
  }

  async function resetAllData() {
    if (!window.confirm('Reset all leads, assignments, payments, logs, and restore all 8 providers to 0/10 quota?')) {
      return;
    }
    setBusyAction('reset');
    try {
      const res = await fetch('/api/test/reset', { method: 'POST' });
      const json = await res.json();
      setSelectedPaymentId('');
      setLastWebhookEventId('');
      addLog({
        action: 'RESET TEST DATA',
        tone: res.ok ? 'info' : 'error',
        summary: `[HTTP ${res.status}] ${json.message}`,
      });
      await fetchOverview();
    } finally {
      setBusyAction(null);
    }
  }

  if (authLoading) {
    return (
      <div className="py-16 flex items-center justify-center text-sm text-slate-500 gap-2">
        <Loader2 className="h-4 w-4 animate-spin" />
        Checking test-tools access...
      </div>
    );
  }

  if (!authorized) {
    return (
      <div className="max-w-md mx-auto mt-10 rounded-2xl bg-white border border-slate-200 p-8 shadow-sm space-y-5">
        <div className="h-12 w-12 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center mx-auto">
          <Lock className="h-6 w-6" />
        </div>
        <div className="text-center space-y-1.5">
          <h1 className="text-xl font-bold text-slate-900">Protected Test Tools</h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            Testing actions (concurrency stress tests, webhook simulation, quota resets, and
            provider toggles) are protected so ordinary visitors cannot activate subscriptions.
          </p>
        </div>

        {!authConfigured && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800">
            <strong>Server Notice:</strong> <code>TEST_TOOLS_SECRET</code> is not configured in
            environment variables yet. Set it in <code>.env.local</code> or Vercel project settings.
          </div>
        )}

        <form onSubmit={handleUnlock} className="space-y-4">
          <div>
            <label htmlFor="testSecret" className="block text-xs font-semibold text-slate-700 mb-1">
              Admin Testing Passphrase (<code>TEST_TOOLS_SECRET</code>)
            </label>
            <input
              id="testSecret"
              name="testSecret"
              type="password"
              autoComplete="current-password"
              value={secretInput}
              onChange={(e) => setSecretInput(e.target.value)}
              placeholder="Enter testing passphrase"
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
            />
          </div>
          {authError && (
            <p className="text-xs text-rose-600 flex items-center gap-1.5">
              <XCircle className="h-4 w-4 shrink-0" />
              {authError}
            </p>
          )}
          <button
            type="submit"
            disabled={unlocking || !secretInput.trim()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-brand-600 hover:bg-brand-700 disabled:opacity-60 px-4 py-2.5 text-sm font-semibold text-white"
          >
            {unlocking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Unlock className="h-4 w-4" />}
            Unlock Test Tools
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Test Tools &amp; Simulator
            </h1>
            <StatusBadge variant="emerald">Authenticated</StatusBadge>
          </div>
          <p className="text-sm text-slate-600">
            Test concurrency, round-robin fairness, duplicate prevention, pending allocations,
            notification retries, and HMAC-signed payment webhooks without Postman.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchOverview()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh State
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void resetAllData()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3 py-2 text-xs font-semibold text-rose-700"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Test Data
          </button>
          <button
            type="button"
            onClick={() => void handleLock()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600"
          >
            <LogOut className="h-3.5 w-3.5" />
            Lock
          </button>
        </div>
      </div>

      {/* Live Stats Strip */}
      {overview && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="rounded-xl bg-white border border-slate-200 p-3.5 shadow-sm">
            <div className="text-[11px] font-medium text-slate-500">Total Leads</div>
            <div className="text-xl font-bold text-slate-900 mt-0.5">{overview.stats.totalLeads}</div>
          </div>
          <div className="rounded-xl bg-white border border-slate-200 p-3.5 shadow-sm">
            <div className="text-[11px] font-medium text-slate-500">Allocated</div>
            <div className="text-xl font-bold text-emerald-700 mt-0.5">{overview.stats.allocatedLeads}</div>
          </div>
          <div className="rounded-xl bg-white border border-slate-200 p-3.5 shadow-sm">
            <div className="text-[11px] font-medium text-slate-500">Pending Allocation</div>
            <div className="text-xl font-bold text-amber-700 mt-0.5">{overview.stats.pendingLeadsCount}</div>
          </div>
          <div className="rounded-xl bg-white border border-slate-200 p-3.5 shadow-sm">
            <div className="text-[11px] font-medium text-slate-500">Emails Sent</div>
            <div className="text-xl font-bold text-sky-700 mt-0.5">{overview.stats.sentNotifications}</div>
          </div>
          <div className="rounded-xl bg-white border border-slate-200 p-3.5 shadow-sm">
            <div className="text-[11px] font-medium text-slate-500">Failed Emails</div>
            <div className="text-xl font-bold text-rose-700 mt-0.5">{overview.stats.failedNotificationsCount}</div>
          </div>
        </div>
      )}

      {/* Section 1: Lead Generation & Concurrency Stress Tests + Webhook Simulator */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Lead Generator */}
        <section className="rounded-2xl bg-white border border-slate-200 p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Zap className="h-4 w-4 text-brand-600" />
              Lead Generation &amp; Concurrency Tests
            </h2>
            <StatusBadge variant="indigo">ACID Transactions</StatusBadge>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Target Service</label>
              <select
                value={leadService}
                onChange={(e) => setLeadService(e.target.value as typeof leadService)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="service-1">Service 1 (P1 + P2/P3/P4)</option>
                <option value="service-2">Service 2 (P5 + P6/P7/P8)</option>
                <option value="service-3">Service 3 (P1, P4 + Pool)</option>
                <option value="random">Mix All 3 Services</option>
              </select>
            </div>
            <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 cursor-pointer self-end h-[38px]">
              <input
                type="checkbox"
                checked={simNotifFail}
                onChange={(e) => setSimNotifFail(e.target.checked)}
                className="h-4 w-4 accent-rose-600"
              />
              Simulate email notification failure
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runSingleLead()}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-brand-600 hover:bg-brand-700 disabled:opacity-50 px-4 py-2.5 text-sm font-semibold text-white"
            >
              {busyAction === 'single' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
              Generate 1 Test Lead
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runBatchLeads(5, true)}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 disabled:opacity-50 px-4 py-2.5 text-sm font-semibold"
            >
              {busyAction === 'dup-race' ? <Loader2 className="h-4 w-4 animate-spin" /> : <AlertTriangle className="h-4 w-4" />}
              Test 5x Duplicate Race
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runBatchLeads(10)}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 px-4 py-2.5 text-sm font-semibold text-white"
            >
              {busyAction === 'batch-10' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
              Generate 10 Simultaneously
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runBatchLeads(20)}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 px-4 py-2.5 text-sm font-semibold text-white"
            >
              {busyAction === 'batch-20' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
              Generate 20 Simultaneously
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            Running 20 simultaneous Service 1 leads proves quota enforcement: exactly 10 allocate
            (until Provider 1 hits 10/10) and the remaining 10 save as{' '}
            <code>pending_allocation</code> with zero partial assignments or duplicates.
          </p>
        </section>

        {/* Subscription & Webhook Simulator */}
        <section className="rounded-2xl bg-white border border-slate-200 p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-emerald-600" />
              Subscription &amp; Webhook Simulator
            </h2>
            <StatusBadge variant="emerald">HMAC-SHA256</StatusBadge>
          </div>

          <div className="flex gap-2">
            <select
              value={subProvider}
              onChange={(e) => setSubProvider(e.target.value)}
              className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {(overview?.providers ?? []).map((p) => (
                <option key={p.code} value={p.code}>
                  {p.name} (Used {p.usedQuota}/{p.monthlyQuota})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void createSubscription(subProvider)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap"
            >
              <CreditCard className="h-3.5 w-3.5" />
              POST /api/subscribe
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Target Payment Record
            </label>
            <select
              value={selectedPaymentId}
              onChange={(e) => setSelectedPaymentId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono"
            >
              <option value="">-- Create or select a payment record --</option>
              {(overview?.payments ?? []).map((pay) => (
                <option key={pay.paymentId} value={pay.paymentId}>
                  {pay.paymentId} · {pay.providerName} · {pay.status.toUpperCase()}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={busyAction !== null || !selectedPaymentId}
              onClick={() => void simulateWebhook('success')}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 px-3 py-2.5 text-xs font-semibold text-white"
            >
              <CheckCircle2 className="h-4 w-4" />
              Simulate Successful Payment
            </button>
            <button
              type="button"
              disabled={busyAction !== null || !selectedPaymentId}
              onClick={() => void simulateWebhook('fail')}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-40 px-3 py-2.5 text-xs font-semibold text-white"
            >
              <XCircle className="h-4 w-4" />
              Simulate Failed Payment
            </button>
            <button
              type="button"
              disabled={busyAction !== null || !selectedPaymentId}
              onClick={() => void simulateWebhook('duplicate')}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 px-3 py-2.5 text-xs font-semibold text-slate-800"
            >
              <Copy className="h-4 w-4" />
              Trigger Duplicate Webhook
            </button>
            <button
              type="button"
              disabled={busyAction !== null || !selectedPaymentId}
              onClick={() => void simulateWebhook('invalid_signature')}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 disabled:opacity-40 px-3 py-2.5 text-xs font-semibold text-rose-700"
            >
              <ShieldAlert className="h-4 w-4" />
              Test Invalid Signature
            </button>
          </div>
          {lastWebhookEventId && (
            <p className="text-[11px] text-slate-500 font-mono">
              Last eventId for duplicate replay: {lastWebhookEventId}
            </p>
          )}
        </section>
      </div>

      {/* Operation Results Log */}
      {logs.length > 0 && (
        <section className="rounded-2xl bg-slate-900 text-slate-100 p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Operation Results Log</h2>
            <button
              type="button"
              onClick={() => setLogs([])}
              className="text-xs text-slate-400 hover:text-white"
            >
              Clear
            </button>
          </div>
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {logs.map((entry) => (
              <details
                key={entry.id}
                className="rounded-lg bg-slate-800/80 border border-slate-700 px-3.5 py-2.5 text-xs"
              >
                <summary className="cursor-pointer flex flex-wrap items-center gap-2 list-none">
                  <span className="font-mono text-slate-400">{entry.timestamp}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-semibold text-[10px] ${
                      entry.tone === 'success'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : entry.tone === 'warning'
                          ? 'bg-amber-500/20 text-amber-300'
                          : entry.tone === 'error'
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-sky-500/20 text-sky-300'
                    }`}
                  >
                    {entry.action}
                  </span>
                  <span className="text-slate-100 flex-1">{entry.summary}</span>
                </summary>
                {entry.details && (
                  <pre className="mt-2 pt-2 border-t border-slate-700 text-[11px] text-slate-300 overflow-x-auto">
                    {entry.details}
                  </pre>
                )}
              </details>
            ))}
          </div>
        </section>
      )}

      {/* Provider Quotas & Active Toggles */}
      {overview && (
        <section className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">Provider Quotas &amp; Status</h2>
            <div className="flex flex-wrap gap-2 text-xs text-slate-500">
              {overview.allocationStates.map((st) => (
                <span key={st.serviceCode} className="font-mono bg-slate-100 rounded px-2 py-0.5">
                  {st.serviceCode}: cursor={st.cursor} (last:{' '}
                  {st.lastAssignedPoolCodes.map((c) => c.replace('provider-', 'P')).join(',') || '-'})
                </span>
              ))}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">
                  <th className="py-2.5 px-6">Provider</th>
                  <th className="py-2.5 px-3">Services</th>
                  <th className="py-2.5 px-3">Used / Quota</th>
                  <th className="py-2.5 px-3">Remaining</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {overview.providers.map((prov) => (
                  <tr key={prov.code} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-6 font-semibold text-slate-900">{prov.name}</td>
                    <td className="py-2.5 px-3">
                      <div className="flex flex-wrap gap-1">
                        {prov.servicesOffered.map((s) => (
                          <StatusBadge key={s} variant="slate">
                            {s.replace('service-', 'S')}
                          </StatusBadge>
                        ))}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-xs">
                      {prov.usedQuota} / {prov.monthlyQuota}
                    </td>
                    <td className="py-2.5 px-3 font-bold">
                      <span className={prov.remainingQuota === 0 ? 'text-rose-600' : 'text-emerald-700'}>
                        {prov.remainingQuota}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusBadge variant={prov.isActive ? 'emerald' : 'rose'}>
                        {prov.isActive ? 'Active' : 'Inactive'}
                      </StatusBadge>
                    </td>
                    <td className="py-2.5 px-6 text-right">
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void toggleProviderActive(prov)}
                        className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                          prov.isActive
                            ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                        }`}
                      >
                        <Power className="h-3 w-3" />
                        {prov.isActive ? 'Deactivate' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Pending Leads & Failed Notifications */}
      {overview && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Clock className="h-4 w-4 text-amber-600" />
                Pending Lead Allocations ({overview.pendingLeads.length})
              </h2>
              <button
                type="button"
                disabled={busyAction !== null || overview.pendingLeads.length === 0}
                onClick={() => void retryPending()}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-40 px-3 py-1.5 text-xs font-semibold text-white"
              >
                <RefreshCw className="h-3 w-3" />
                Retry All
              </button>
            </div>
            {overview.pendingLeads.length === 0 ? (
              <div className="p-6 text-xs text-slate-500 text-center">
                No pending leads. Deactivate a mandatory provider or exhaust quota to test.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                {overview.pendingLeads.map((l) => (
                  <div key={l.id} className="p-4 text-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {l.customerName} · {l.serviceName}
                      </span>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void retryPending(l.id)}
                        className="rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800"
                      >
                        Retry
                      </button>
                    </div>
                    <p className="text-amber-800 bg-amber-50 rounded px-2 py-1">
                      {l.pendingReason || 'Pending eligibility check'}
                    </p>
                    <p className="text-slate-500 font-mono">
                      {l.mobile} · {l.city} · attempts: {l.allocationAttempts}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <MailWarning className="h-4 w-4 text-rose-600" />
                Failed Notifications ({overview.failedNotifications.length})
              </h2>
              <button
                type="button"
                disabled={busyAction !== null || overview.failedNotifications.length === 0}
                onClick={() => void retryNotifications()}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-40 px-3 py-1.5 text-xs font-semibold text-white"
              >
                <RefreshCw className="h-3 w-3" />
                Retry All
              </button>
            </div>
            {overview.failedNotifications.length === 0 ? (
              <div className="p-6 text-xs text-slate-500 text-center">
                No failed email notifications. Check &quot;Simulate email notification failure&quot;
                above and generate a lead to test recovery.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                {overview.failedNotifications.map((n) => (
                  <div key={n.id} className="p-4 text-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {n.providerName} ({n.recipient})
                      </span>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void retryNotifications(n.id)}
                        className="rounded border border-rose-300 bg-rose-50 hover:bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700"
                      >
                        Retry
                      </button>
                    </div>
                    <p className="text-rose-700 bg-rose-50 rounded px-2 py-1">
                      {n.lastError || 'Notification delivery failed'}
                    </p>
                    <p className="text-slate-500">
                      attempts: {n.attempts} · {n.subject}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Payment & Webhook Audit History */}
      {overview && (
        <section className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100">
            <h2 className="text-base font-bold text-slate-900">
              Webhook Event &amp; Audit History ({overview.webhookLogs.length})
            </h2>
          </div>
          {overview.webhookLogs.length === 0 ? (
            <div className="p-6 text-xs text-slate-500 text-center">
              No webhook events received yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    <th className="py-2.5 px-6">Event / Payment ID</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3">Signature</th>
                    <th className="py-2.5 px-3">Result</th>
                    <th className="py-2.5 px-3">HTTP</th>
                    <th className="py-2.5 px-6">Message</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {overview.webhookLogs.map((w) => (
                    <tr key={w.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-6 font-mono text-[11px] text-slate-700">
                        <div>{w.eventId || '(none)'}</div>
                        <div className="text-slate-400">{w.paymentId || '(none)'}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono">{w.eventType}</td>
                      <td className="py-2.5 px-3">
                        <StatusBadge variant={w.signatureValid ? 'emerald' : 'rose'}>
                          {w.signatureValid ? 'Valid' : 'Invalid'}
                        </StatusBadge>
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusBadge
                          variant={
                            w.processingStatus === 'processed'
                              ? 'emerald'
                              : w.processingStatus === 'duplicate' ||
                                  w.processingStatus === 'failed_payment'
                                ? 'amber'
                                : 'rose'
                          }
                        >
                          {w.processingStatus}
                        </StatusBadge>
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold">{w.httpStatus}</td>
                      <td className="py-2.5 px-6 text-slate-600 max-w-md">{w.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
