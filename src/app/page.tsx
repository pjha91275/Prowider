import Link from 'next/link';
import {
  Send,
  LayoutDashboard,
  FlaskConical,
  ShieldCheck,
  RefreshCw,
  Database,
  Radio,
  ArrowRight,
  CheckCircle2,
} from 'lucide-react';
import { StatusBadge } from '@/components/StatusBadge';
import { PROVIDER_SEED_DATA, SERVICE_SEED_DATA } from '@/lib/config';

const HIGHLIGHTS = [
  {
    icon: Database,
    title: 'ACID Transactions & Unique Indexes',
    desc: 'Compound unique indexes on (mobile, serviceCode) and (leadId, providerCode) prevent duplicates even under 20 simultaneous requests.',
  },
  {
    icon: RefreshCw,
    title: 'Persistent Round-Robin Fairness',
    desc: 'Allocation rules and rotation cursors live in MongoDB, surviving server restarts with strict monthly quota caps (10/provider).',
  },
  {
    icon: Radio,
    title: 'Real-Time Live Dashboard (SSE)',
    desc: 'Server-Sent Events paired with atomic version tracking automatically update all open provider tabs with zero manual refresh.',
  },
  {
    icon: ShieldCheck,
    title: 'Signed & Idempotent Webhooks',
    desc: 'HMAC-SHA256 verification, atomic eventId deduplication, failed-payment handling, and full audit history protect subscriptions.',
  },
];

export default function HomePage() {
  return (
    <div className="space-y-10">
      {/* Hero */}
      <section className="rounded-2xl bg-gradient-to-br from-slate-900 via-brand-900 to-slate-900 text-white p-8 sm:p-10 shadow-sm border border-slate-800">
        <div className="max-w-3xl space-y-5">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-brand-100 ring-1 ring-inset ring-white/20">
            <span className="h-2 w-2 rounded-full bg-emerald-400 live-dot" />
            Prowider · Practical Full-Stack Assessment
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight leading-tight">
            Automated Lead Generation &amp; Fair Provider Distribution
          </h1>
          <p className="text-slate-300 text-base sm:text-lg leading-relaxed">
            Submit customer enquiries and watch them atomically validate, route to 3 eligible
            service providers using mandatory + persistent round-robin rules, update all live
            dashboards in real time, and manage subscriptions via signed payment webhooks.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              href="/request-service"
              className="inline-flex items-center gap-2 rounded-lg bg-brand-500 hover:bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors"
            >
              <Send className="h-4 w-4" />
              Submit Enquiry
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 rounded-lg bg-white/10 hover:bg-white/20 px-4 py-2.5 text-sm font-semibold text-white ring-1 ring-inset ring-white/25 transition-colors"
            >
              <LayoutDashboard className="h-4 w-4" />
              Live Provider Dashboard
            </Link>
            <Link
              href="/test-tools"
              className="inline-flex items-center gap-2 rounded-lg bg-white/5 hover:bg-white/15 px-4 py-2.5 text-sm font-semibold text-slate-200 ring-1 ring-inset ring-white/15 transition-colors"
            >
              <FlaskConical className="h-4 w-4" />
              Protected Test Tools
            </Link>
          </div>
        </div>
      </section>

      {/* Architecture Highlights */}
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {HIGHLIGHTS.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.title}
              className="rounded-xl bg-white border border-slate-200 p-5 shadow-sm flex flex-col gap-2.5"
            >
              <div className="h-9 w-9 rounded-lg bg-brand-50 text-brand-600 flex items-center justify-center">
                <Icon className="h-5 w-5" />
              </div>
              <h2 className="text-sm font-semibold text-slate-900">{item.title}</h2>
              <p className="text-xs text-slate-600 leading-relaxed">{item.desc}</p>
            </div>
          );
        })}
      </section>

      {/* Allocation Rules & Provider Matrix */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl bg-white border border-slate-200 p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Lead Allocation Rules</h2>
            <StatusBadge variant="indigo">Exactly 3 Providers / Lead</StatusBadge>
          </div>
          <div className="space-y-3">
            {SERVICE_SEED_DATA.map((svc) => (
              <div
                key={svc.code}
                className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm text-slate-900">{svc.name}</span>
                  <span className="text-xs font-mono text-slate-500">{svc.code}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-slate-500 font-medium mr-1">Mandatory:</span>
                  {svc.mandatoryProviderCodes.map((p) => (
                    <StatusBadge key={p} variant="indigo">
                      <CheckCircle2 className="h-3 w-3" />
                      {p.replace('provider-', 'Provider ')}
                    </StatusBadge>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-slate-500 font-medium mr-1">
                    Rotating ({svc.requiredProviders - svc.mandatoryProviderCodes.length}):
                  </span>
                  {svc.poolProviderCodes.map((p) => (
                    <StatusBadge key={p} variant="slate">
                      {p.replace('provider-', 'P')}
                    </StatusBadge>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-500">
            If a mandatory provider is inactive or has exhausted its 10/month quota, the lead is
            recorded as <code className="font-mono text-slate-700">pending_allocation</code> with
            the exact reason rather than silently violating the rule.
          </p>
        </div>

        <div className="rounded-xl bg-white border border-slate-200 p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Provider Setup (8 Providers)</h2>
            <StatusBadge variant="emerald">10 Leads / Month Each</StatusBadge>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">
                  <th className="py-2 pr-3">Provider</th>
                  <th className="py-2 pr-3">Services Offered</th>
                  <th className="py-2 text-right">Monthly Quota</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {PROVIDER_SEED_DATA.map((p) => (
                  <tr key={p.code} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-3 font-medium text-slate-900">{p.name}</td>
                    <td className="py-2.5 pr-3">
                      <div className="flex flex-wrap gap-1">
                        {p.servicesOffered.map((s) => (
                          <StatusBadge key={s} variant={s === 'service-3' ? 'sky' : 'slate'}>
                            {s.replace('service-', 'Service ')}
                          </StatusBadge>
                        ))}
                      </div>
                    </td>
                    <td className="py-2.5 text-right font-mono text-slate-700">
                      {p.monthlyQuota}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
