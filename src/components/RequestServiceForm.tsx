'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  Send,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  LayoutDashboard,
  Clock,
} from 'lucide-react';
import { StatusBadge } from './StatusBadge';

interface AssignedProvider {
  code: string;
  name: string;
  assignmentType: 'mandatory' | 'rotating';
}

interface SubmissionResult {
  ok: boolean;
  code: string;
  message: string;
  data?: {
    status: 'allocated' | 'pending_allocation';
    leadId: string;
    serviceCode: string;
    serviceName: string;
    assignedProviders: AssignedProvider[];
    pendingReason: string | null;
    notificationSummary?: {
      attempted: number;
      sent: number;
      failed: number;
    };
  };
}

const SERVICE_OPTIONS = [
  {
    code: 'service-1',
    name: 'Service 1',
    hint: 'Mandatory: Provider 1 · Rotating: Providers 2, 3, 4',
  },
  {
    code: 'service-2',
    name: 'Service 2',
    hint: 'Mandatory: Provider 5 · Rotating: Providers 6, 7, 8',
  },
  {
    code: 'service-3',
    name: 'Service 3',
    hint: 'Mandatory: Providers 1 & 4 · Rotating: Providers 2, 3, 5, 6, 7, 8',
  },
];

export function RequestServiceForm() {
  const [customerName, setCustomerName] = useState('');
  const [mobile, setMobile] = useState('');
  const [city, setCity] = useState('');
  const [serviceCode, setServiceCode] = useState('');
  const [description, setDescription] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<SubmissionResult | null>(null);

  function validateClient(): boolean {
    const errors: Record<string, string> = {};
    if (customerName.trim().length < 2) {
      errors.customerName = 'Please enter your full name (at least 2 characters).';
    }
    const digits = mobile.replace(/\D/g, '');
    const normalized =
      digits.length === 12 && digits.startsWith('91')
        ? digits.slice(2)
        : digits.length === 11 && digits.startsWith('0')
          ? digits.slice(1)
          : digits;
    if (!/^[0-9]{10,15}$/.test(normalized)) {
      errors.mobile = 'Enter a valid 10-digit mobile number.';
    }
    if (city.trim().length < 2) {
      errors.city = 'Please enter your city.';
    }
    if (!['service-1', 'service-2', 'service-3'].includes(serviceCode)) {
      errors.serviceCode = 'Please select a service type.';
    }
    if (description.trim().length < 5) {
      errors.description = 'Please describe your requirement (at least 5 characters).';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setResult(null);
    if (!validateClient()) return;

    setSubmitting(true);
    try {
      const res = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName,
          mobile,
          city,
          serviceCode,
          description,
        }),
      });
      const json = await res.json();
      if (res.status === 400 && json.errors) {
        setFieldErrors(json.errors);
      }
      setResult({
        ok: Boolean(json.ok),
        code: json.code || (res.ok ? 'ALLOCATED' : 'ERROR'),
        message: json.message || 'Unexpected response from server.',
        data: json.data,
      });
      if (res.ok) {
        // Keep mobile/name easy for quick testing across different services? Clear description only
        setDescription('');
        setFieldErrors({});
      }
    } catch {
      setResult({
        ok: false,
        code: 'NETWORK_ERROR',
        message: 'Could not reach the server. Please try again.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSubmit}
        noValidate
        className="rounded-2xl bg-white border border-slate-200 p-6 sm:p-8 shadow-sm space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div>
            <label htmlFor="customerName" className="block text-sm font-medium text-slate-700 mb-1.5">
              Customer Name <span className="text-rose-500">*</span>
            </label>
            <input
              id="customerName"
              type="text"
              value={customerName}
              onChange={(e) => {
                setCustomerName(e.target.value);
                if (fieldErrors.customerName) setFieldErrors((prev) => ({ ...prev, customerName: '' }));
              }}
              placeholder="e.g. Rahul Sharma"
              className={`w-full rounded-lg border px-3.5 py-2.5 text-sm outline-none transition focus:ring-2 focus:ring-brand-500/30 ${
                fieldErrors.customerName
                  ? 'border-rose-400 focus:border-rose-500'
                  : 'border-slate-300 focus:border-brand-500'
              }`}
            />
            {fieldErrors.customerName && (
              <p className="mt-1 text-xs text-rose-600">{fieldErrors.customerName}</p>
            )}
          </div>

          <div>
            <label htmlFor="mobile" className="block text-sm font-medium text-slate-700 mb-1.5">
              Mobile Number <span className="text-rose-500">*</span>
            </label>
            <input
              id="mobile"
              type="tel"
              inputMode="numeric"
              value={mobile}
              onChange={(e) => {
                setMobile(e.target.value);
                if (fieldErrors.mobile) setFieldErrors((prev) => ({ ...prev, mobile: '' }));
              }}
              placeholder="e.g. 9999999999"
              className={`w-full rounded-lg border px-3.5 py-2.5 text-sm outline-none transition focus:ring-2 focus:ring-brand-500/30 ${
                fieldErrors.mobile
                  ? 'border-rose-400 focus:border-rose-500'
                  : 'border-slate-300 focus:border-brand-500'
              }`}
            />
            <p className="mt-1 text-[11px] text-slate-500">
              One enquiry per mobile number per service. Different services are allowed.
            </p>
            {fieldErrors.mobile && (
              <p className="mt-0.5 text-xs text-rose-600">{fieldErrors.mobile}</p>
            )}
          </div>

          <div>
            <label htmlFor="city" className="block text-sm font-medium text-slate-700 mb-1.5">
              City <span className="text-rose-500">*</span>
            </label>
            <input
              id="city"
              type="text"
              value={city}
              onChange={(e) => {
                setCity(e.target.value);
                if (fieldErrors.city) setFieldErrors((prev) => ({ ...prev, city: '' }));
              }}
              placeholder="e.g. Hyderabad"
              className={`w-full rounded-lg border px-3.5 py-2.5 text-sm outline-none transition focus:ring-2 focus:ring-brand-500/30 ${
                fieldErrors.city
                  ? 'border-rose-400 focus:border-rose-500'
                  : 'border-slate-300 focus:border-brand-500'
              }`}
            />
            {fieldErrors.city && (
              <p className="mt-1 text-xs text-rose-600">{fieldErrors.city}</p>
            )}
          </div>

          <div>
            <label htmlFor="serviceCode" className="block text-sm font-medium text-slate-700 mb-1.5">
              Service Type <span className="text-rose-500">*</span>
            </label>
            <select
              id="serviceCode"
              value={serviceCode}
              onChange={(e) => {
                setServiceCode(e.target.value);
                if (fieldErrors.serviceCode) setFieldErrors((prev) => ({ ...prev, serviceCode: '' }));
              }}
              className={`w-full rounded-lg border px-3.5 py-2.5 text-sm bg-white outline-none transition focus:ring-2 focus:ring-brand-500/30 ${
                fieldErrors.serviceCode
                  ? 'border-rose-400 focus:border-rose-500'
                  : 'border-slate-300 focus:border-brand-500'
              }`}
            >
              <option value="">-- Select Service --</option>
              {SERVICE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.name}
                </option>
              ))}
            </select>
            {serviceCode && (
              <p className="mt-1 text-[11px] text-brand-700 font-medium">
                {SERVICE_OPTIONS.find((s) => s.code === serviceCode)?.hint}
              </p>
            )}
            {fieldErrors.serviceCode && (
              <p className="mt-0.5 text-xs text-rose-600">{fieldErrors.serviceCode}</p>
            )}
          </div>
        </div>

        <div>
          <label htmlFor="description" className="block text-sm font-medium text-slate-700 mb-1.5">
            Description of the Requirement <span className="text-rose-500">*</span>
          </label>
          <textarea
            id="description"
            rows={4}
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              if (fieldErrors.description) setFieldErrors((prev) => ({ ...prev, description: '' }));
            }}
            placeholder="Describe what you need shifted, approximate volume, preferred date, etc."
            className={`w-full rounded-lg border px-3.5 py-2.5 text-sm outline-none transition focus:ring-2 focus:ring-brand-500/30 ${
              fieldErrors.description
                ? 'border-rose-400 focus:border-rose-500'
                : 'border-slate-300 focus:border-brand-500'
            }`}
          />
          {fieldErrors.description && (
            <p className="mt-1 text-xs text-rose-600">{fieldErrors.description}</p>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
          <p className="text-xs text-slate-500">
            Your enquiry is saved atomically and automatically routed to 3 eligible providers.
          </p>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-brand-600 hover:bg-brand-700 disabled:opacity-60 px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Submitting &amp; Distributing...
              </>
            ) : (
              <>
                <Send className="h-4 w-4" />
                Submit Enquiry
              </>
            )}
          </button>
        </div>
      </form>

      {/* Result Banner */}
      {result && (
        <div
          className={`rounded-xl border p-5 space-y-3 ${
            result.code === 'ALLOCATED'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : result.code === 'PENDING_ALLOCATION'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-start gap-3">
            {result.code === 'ALLOCATED' ? (
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
            ) : result.code === 'PENDING_ALLOCATION' ? (
              <Clock className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            ) : result.code === 'DUPLICATE_LEAD' ? (
              <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
            )}
            <div className="space-y-2 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold text-sm">
                  {result.code === 'ALLOCATED'
                    ? 'Enquiry Submitted & Automatically Distributed'
                    : result.code === 'PENDING_ALLOCATION'
                      ? 'Enquiry Saved as Pending Allocation'
                      : result.code === 'DUPLICATE_LEAD'
                        ? 'Duplicate Enquiry Blocked (Database Rule)'
                        : 'Submission Failed'}
                </h3>
                <StatusBadge
                  variant={
                    result.code === 'ALLOCATED'
                      ? 'emerald'
                      : result.code === 'PENDING_ALLOCATION'
                        ? 'amber'
                        : 'rose'
                  }
                >
                  {result.code}
                </StatusBadge>
              </div>
              <p className="text-sm">{result.message}</p>

              {result.data?.assignedProviders && result.data.assignedProviders.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-xs font-medium opacity-80">Delivered to:</span>
                  {result.data.assignedProviders.map((p) => (
                    <StatusBadge
                      key={p.code}
                      variant={p.assignmentType === 'mandatory' ? 'indigo' : 'emerald'}
                    >
                      {p.name} ({p.assignmentType})
                    </StatusBadge>
                  ))}
                </div>
              )}

              {result.data?.notificationSummary && result.data.notificationSummary.attempted > 0 && (
                <p className="text-xs opacity-80">
                  Notifications dispatched: {result.data.notificationSummary.sent} sent,{' '}
                  {result.data.notificationSummary.failed} failed
                  {result.data.notificationSummary.failed > 0
                    ? ' (lead is safely saved; failed emails can be retried in /test-tools)'
                    : ''}
                  .
                </p>
              )}

              {result.ok && (
                <div className="pt-1">
                  <Link
                    href="/dashboard"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold underline hover:no-underline"
                  >
                    <LayoutDashboard className="h-3.5 w-3.5" />
                    Open Provider Dashboard to see it live
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
