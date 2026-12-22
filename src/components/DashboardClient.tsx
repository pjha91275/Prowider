'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Search,
  Filter,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Radio,
  Users,
  Inbox,
  Clock,
  MailWarning,
  Send,
  AlertCircle,
} from 'lucide-react';
import { StatusBadge } from './StatusBadge';

interface LeadItem {
  assignmentId: string;
  leadId: string;
  customerName: string;
  mobile: string;
  city: string;
  serviceCode: string;
  serviceName: string;
  description: string;
  assignmentType: 'mandatory' | 'rotating';
  notificationStatus: 'pending' | 'sent' | 'failed';
  assignedAt: string;
}

interface ProviderDashboardItem {
  code: string;
  name: string;
  email: string;
  servicesOffered: string[];
  monthlyQuota: number;
  usedQuota: number;
  remainingQuota: number;
  totalLeadsReceived: number;
  matchingLeadsCount: number;
  isActive: boolean;
  subscriptionStatus: string;
  quotaResetAt: string;
  lastLeadAssignedAt: string | null;
  pagination: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
  leads: LeadItem[];
}

interface AllocationStateSummary {
  serviceCode: string;
  cursor: number;
  totalAllocations: number;
  lastAssignedPoolCodes: string[];
  poolProviderCodes: string[];
}

interface DashboardResponse {
  ok: boolean;
  unchanged?: boolean;
  version: number;
  lastEventType: string;
  lastEventAt: string;
  summary: {
    totalLeads: number;
    pendingLeads: number;
    failedNotifications: number;
    totalProviders: number;
    activeProviders: number;
  };
  allocationStates: AllocationStateSummary[];
  providers: ProviderDashboardItem[];
}

function formatDateTime(iso: string) {
  try {
    return new Date(iso).toLocaleString('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return iso;
  }
}

export function DashboardClient() {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [serviceFilter, setServiceFilter] = useState('');
  const [pageSize, setPageSize] = useState(5);
  const [providerPages, setProviderPages] = useState<Record<string, number>>({});
  const [liveStatus, setLiveStatus] = useState<'connecting' | 'sse' | 'polling'>('connecting');
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [flashVersion, setFlashVersion] = useState(false);

  const currentVersionRef = useRef<number | null>(null);
  const fetchDashboardRef = useRef<typeof fetchDashboard | null>(null);
  const liveStatusRef = useRef<'connecting' | 'sse' | 'polling'>('connecting');

  // Debounce search input
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setProviderPages({});
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchDashboard = useCallback(
    async (options?: { checkVersionOnly?: boolean; silent?: boolean }) => {
      if (!options?.silent) {
        setLoading(true);
      }
      try {
        const params = new URLSearchParams();
        if (search) params.set('search', search);
        if (serviceFilter) params.set('service', serviceFilter);
        params.set('pageSize', String(pageSize));

        if (options?.checkVersionOnly && currentVersionRef.current !== null) {
          params.set('version', String(currentVersionRef.current));
        }

        const res = await fetch(`/api/dashboard?${params.toString()}`, {
          cache: 'no-store',
        });
        const json = (await res.json()) as DashboardResponse & { message?: string };
        if (!res.ok || !json.ok) {
          throw new Error(json.message || 'Failed to load dashboard');
        }

        setError(null);
        setLastSyncedAt(new Date());

        if (json.unchanged) {
          return;
        }

        const prevVersion = currentVersionRef.current;
        currentVersionRef.current = json.version;
        setData(json);

        if (prevVersion !== null && prevVersion !== json.version) {
          setFlashVersion(true);
          setTimeout(() => setFlashVersion(false), 1200);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to connect to dashboard API');
      } finally {
        if (!options?.silent) {
          setLoading(false);
        }
      }
    },
    [search, serviceFilter, pageSize]
  );

  // Fetch single provider page without disturbing other providers
  const changeProviderPage = useCallback(
    async (providerCode: string, nextPage: number) => {
      setProviderPages((prev) => ({ ...prev, [providerCode]: nextPage }));
      try {
        const params = new URLSearchParams();
        if (search) params.set('search', search);
        if (serviceFilter) params.set('service', serviceFilter);
        params.set('page', String(nextPage));
        params.set('pageSize', String(pageSize));
        params.set('provider', providerCode);

        const res = await fetch(`/api/dashboard?${params.toString()}`, { cache: 'no-store' });
        const json = (await res.json()) as DashboardResponse;
        if (res.ok && json.ok && !json.unchanged) {
          setData((prev) => {
            if (!prev) return json;
            const updatedTarget = json.providers.find((p) => p.code === providerCode);
            if (!updatedTarget) return prev;
            return {
              ...prev,
              providers: prev.providers.map((p) =>
                p.code === providerCode ? updatedTarget : p
              ),
            };
          });
        }
      } catch {
        // Ignore transient pagination error
      }
    },
    [search, serviceFilter, pageSize]
  );

  // Keep latest callback/status in refs so SSE & polling do NOT reconnect when filters change
  useEffect(() => {
    fetchDashboardRef.current = fetchDashboard;
  }, [fetchDashboard]);

  useEffect(() => {
    liveStatusRef.current = liveStatus;
  }, [liveStatus]);

  // Initial + filter change fetch
  useEffect(() => {
    void fetchDashboard();
  }, [fetchDashboard]);

  // Real-time Server-Sent Events (SSE) + lightweight fallback version polling (mounted once)
  useEffect(() => {
    let es: EventSource | null = null;
    try {
      es = new EventSource('/api/events');
      es.addEventListener('connected', () => {
        setLiveStatus('sse');
      });
      es.addEventListener('update', () => {
        setLiveStatus('sse');
        void fetchDashboardRef.current?.({ silent: true });
      });
      es.onerror = () => {
        setLiveStatus('polling');
      };
    } catch {
      setLiveStatus('polling');
    }

    // Fallback version check: every 4s only when SSE is down, or 20s heartbeat when SSE is active
    let tick = 0;
    const poll = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      tick += 1;
      const shouldPoll = liveStatusRef.current !== 'sse' || tick % 5 === 0;
      if (shouldPoll) {
        void fetchDashboardRef.current?.({ checkVersionOnly: true, silent: true });
      }
    }, 4000);

    return () => {
      if (es) es.close();
      clearInterval(poll);
    };
  }, []);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Provider Dashboard
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset transition-colors ${
                flashVersion
                  ? 'bg-emerald-100 text-emerald-800 ring-emerald-300'
                  : liveStatus === 'sse'
                    ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                    : 'bg-sky-50 text-sky-700 ring-sky-200'
              }`}
            >
              <Radio className="h-3 w-3 live-dot" />
              {liveStatus === 'sse'
                ? 'Live · SSE Auto-Update'
                : liveStatus === 'polling'
                  ? 'Live · Smart Sync'
                  : 'Connecting...'}
            </span>
          </div>
          <p className="text-sm text-slate-600">
            All 8 providers displayed in real time from MongoDB. Open{' '}
            <Link href="/request-service" className="text-brand-600 font-medium hover:underline">
              /request-service
            </Link>{' '}
            in another tab and submit an enquiry — matching providers update automatically.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {lastSyncedAt && (
            <span className="text-xs text-slate-500 hidden sm:inline">
              Synced {lastSyncedAt.toLocaleTimeString()}
            </span>
          )}
          <button
            type="button"
            onClick={() => void fetchDashboard({ silent: true })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 shadow-sm"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <Link
            href="/request-service"
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm"
          >
            <Send className="h-3.5 w-3.5" />
            New Lead
          </Link>
        </div>
      </div>

      {/* Error banner */}
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 flex items-center gap-3 text-sm text-rose-800">
          <AlertCircle className="h-5 w-5 text-rose-600 shrink-0" />
          <div>
            <p className="font-semibold">Unable to load dashboard data</p>
            <p className="text-xs mt-0.5">{error}</p>
          </div>
        </div>
      )}

      {/* Summary Stats */}
      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl bg-white border border-slate-200 p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              Total Leads Saved
              <Inbox className="h-4 w-4 text-brand-500" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900">{data.summary.totalLeads}</div>
          </div>
          <div className="rounded-xl bg-white border border-slate-200 p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              Active Providers
              <Users className="h-4 w-4 text-emerald-500" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900">
              {data.summary.activeProviders}
              <span className="text-sm font-normal text-slate-400">
                {' '}
                / {data.summary.totalProviders}
              </span>
            </div>
          </div>
          <div className="rounded-xl bg-white border border-slate-200 p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              Pending Allocations
              <Clock className="h-4 w-4 text-amber-500" />
            </div>
            <div className="mt-2 text-2xl font-bold text-amber-700">
              {data.summary.pendingLeads}
            </div>
          </div>
          <div className="rounded-xl bg-white border border-slate-200 p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              Failed Notifications
              <MailWarning className="h-4 w-4 text-rose-500" />
            </div>
            <div className="mt-2 text-2xl font-bold text-rose-700">
              {data.summary.failedNotifications}
            </div>
          </div>
        </div>
      )}

      {/* Persistent Round-Robin State Bar */}
      {data && data.allocationStates.length > 0 && (
        <div className="rounded-xl bg-white border border-slate-200 p-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="text-xs font-semibold text-slate-700 uppercase tracking-wider shrink-0">
            Persistent Round-Robin Cursors (DB)
          </div>
          <div className="flex flex-wrap gap-2">
            {data.allocationStates.map((st) => {
              const nextPoolCode =
                st.poolProviderCodes.length > 0
                  ? st.poolProviderCodes[st.cursor % st.poolProviderCodes.length]
                  : '-';
              return (
                <div
                  key={st.serviceCode}
                  className="inline-flex items-center gap-2 rounded-lg bg-slate-50 border border-slate-200 px-3 py-1.5 text-xs"
                >
                  <span className="font-semibold text-slate-900">
                    {st.serviceCode.replace('service-', 'Service ')}:
                  </span>
                  <span className="text-slate-600">
                    allocated <strong>{st.totalAllocations}</strong>
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="text-brand-700 font-medium">
                    next {nextPoolCode.replace('provider-', 'P')}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Search, Service Filter & Page Size Controls */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 shadow-sm flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            id="dashboard-search"
            name="search"
            type="text"
            aria-label="Search leads"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search leads by customer name, mobile, city, or description..."
            className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
          />
        </div>
        <div className="flex flex-wrap sm:flex-nowrap gap-3">
          <div className="relative flex-1 sm:flex-none">
            <Filter className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              id="dashboard-service-filter"
              name="serviceFilter"
              aria-label="Filter by service"
              value={serviceFilter}
              onChange={(e) => {
                setServiceFilter(e.target.value);
                setProviderPages({});
              }}
              className="w-full sm:w-44 rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm outline-none focus:border-brand-500"
            >
              <option value="">All Services</option>
              <option value="service-1">Service 1</option>
              <option value="service-2">Service 2</option>
              <option value="service-3">Service 3</option>
            </select>
          </div>
          <select
            id="dashboard-page-size"
            name="pageSize"
            aria-label="Leads per provider page"
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setProviderPages({});
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-500"
          >
            <option value={5}>5 / provider</option>
            <option value={10}>10 / provider</option>
            <option value={20}>20 / provider</option>
          </select>
        </div>
      </div>

      {/* Loading skeleton */}
      {loading && !data && (
        <div className="grid grid-cols-1 gap-4">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="rounded-xl bg-white border border-slate-200 p-6 animate-pulse h-36"
            />
          ))}
        </div>
      )}

      {/* All 8 Providers */}
      {data && (
        <div className="space-y-5">
          {data.providers.map((provider) => {
            const pct =
              provider.monthlyQuota > 0
                ? Math.min(100, Math.round((provider.usedQuota / provider.monthlyQuota) * 100))
                : 100;
            const exhausted = provider.remainingQuota === 0;
            const currentPage = providerPages[provider.code] ?? provider.pagination.page;

            return (
              <section
                key={provider.code}
                className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden"
              >
                {/* Provider header */}
                <div className="p-5 border-b border-slate-100 bg-slate-50/50 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-bold text-slate-900">{provider.name}</h2>
                      <StatusBadge variant={provider.isActive ? 'emerald' : 'rose'}>
                        {provider.isActive ? 'Active' : 'Inactive'}
                      </StatusBadge>
                      <StatusBadge
                        variant={provider.subscriptionStatus === 'active' ? 'sky' : 'amber'}
                      >
                        Sub: {provider.subscriptionStatus}
                      </StatusBadge>
                      {exhausted && <StatusBadge variant="rose">Quota Exhausted</StatusBadge>}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                      <span>Services:</span>
                      {provider.servicesOffered.map((s) => (
                        <StatusBadge key={s} variant={s === 'service-3' ? 'indigo' : 'slate'}>
                          {s.replace('service-', 'Service ')}
                        </StatusBadge>
                      ))}
                      <span className="ml-2 text-slate-400">{provider.email}</span>
                    </div>
                  </div>

                  {/* Quota Counters */}
                  <div className="flex flex-wrap items-center gap-5">
                    <div className="text-center">
                      <div className="text-[11px] uppercase tracking-wider font-medium text-slate-500">
                        Monthly Quota
                      </div>
                      <div className="text-lg font-bold text-slate-900">
                        {provider.monthlyQuota}
                      </div>
                    </div>
                    <div className="text-center">
                      <div className="text-[11px] uppercase tracking-wider font-medium text-slate-500">
                        Total Received
                      </div>
                      <div className="text-lg font-bold text-brand-700">
                        {provider.totalLeadsReceived}
                      </div>
                    </div>
                    <div className="min-w-[140px]">
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-medium text-slate-600">Remaining</span>
                        <span
                          className={`font-bold ${
                            exhausted ? 'text-rose-600' : 'text-emerald-700'
                          }`}
                        >
                          {provider.remainingQuota} / {provider.monthlyQuota}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            exhausted
                              ? 'bg-rose-500'
                              : pct >= 70
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Received Leads Table */}
                {provider.leads.length === 0 ? (
                  <div className="px-5 py-6 text-sm text-slate-500 text-center">
                    {search || serviceFilter
                      ? 'No leads match the current search/service filter for this provider.'
                      : 'No leads received yet.'}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-slate-100 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                          <th className="py-2.5 px-5">Customer</th>
                          <th className="py-2.5 px-3">Mobile</th>
                          <th className="py-2.5 px-3">City</th>
                          <th className="py-2.5 px-3">Service</th>
                          <th className="py-2.5 px-3">Description</th>
                          <th className="py-2.5 px-3">Allocation / Email</th>
                          <th className="py-2.5 px-5 text-right">Received</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {provider.leads.map((lead) => (
                          <tr key={lead.assignmentId} className="hover:bg-slate-50/70 align-top">
                            <td className="py-3 px-5 font-medium text-slate-900 whitespace-nowrap">
                              {lead.customerName}
                            </td>
                            <td className="py-3 px-3 font-mono text-xs text-slate-700 whitespace-nowrap">
                              {lead.mobile}
                            </td>
                            <td className="py-3 px-3 text-slate-700 whitespace-nowrap">
                              {lead.city}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              <StatusBadge
                                variant={lead.serviceCode === 'service-3' ? 'sky' : 'indigo'}
                              >
                                {lead.serviceName}
                              </StatusBadge>
                            </td>
                            <td className="py-3 px-3 text-xs text-slate-600 max-w-xs">
                              <p className="line-clamp-2">{lead.description}</p>
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              <div className="flex flex-wrap gap-1">
                                <StatusBadge
                                  variant={
                                    lead.assignmentType === 'mandatory' ? 'indigo' : 'slate'
                                  }
                                >
                                  {lead.assignmentType}
                                </StatusBadge>
                                <StatusBadge
                                  variant={
                                    lead.notificationStatus === 'sent'
                                      ? 'emerald'
                                      : lead.notificationStatus === 'failed'
                                        ? 'rose'
                                        : 'amber'
                                  }
                                >
                                  email: {lead.notificationStatus}
                                </StatusBadge>
                              </div>
                            </td>
                            <td className="py-3 px-5 text-right text-xs text-slate-500 whitespace-nowrap">
                              {formatDateTime(lead.assignedAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Pagination */}
                {provider.pagination.totalPages > 1 && (
                  <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600 bg-slate-50/40">
                    <span>
                      Page {currentPage} of {provider.pagination.totalPages} (
                      {provider.pagination.totalItems} matching)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={currentPage <= 1}
                        onClick={() => void changeProviderPage(provider.code, currentPage - 1)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 hover:bg-slate-50 disabled:opacity-40"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                        Prev
                      </button>
                      <button
                        type="button"
                        disabled={currentPage >= provider.pagination.totalPages}
                        onClick={() => void changeProviderPage(provider.code, currentPage + 1)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 hover:bg-slate-50 disabled:opacity-40"
                      >
                        Next
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
