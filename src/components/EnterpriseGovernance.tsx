import React, { useEffect, useState } from 'react';
import {
  UserCheck,
  Radio,
  Upload,
  Download,
  Award,
  Webhook,
  Ban,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import {
  loginRbac,
  importBulkCsv,
  cancelEwayBill24h,
  fetchComplianceAnalytics,
  fetchWebhooks,
  dispatchErpWebhook,
  type EwayBill,
  type RbacUser,
  type ComplianceAnalytics,
  type WebhookDelivery,
} from '../lib/api';

interface EnterpriseGovernanceProps {
  activeBill: EwayBill | undefined;
  onDataChanged: () => Promise<void>;
}

const SAMPLE_ERP_CSV = `cargo,vehicle,origin,destination,distance_km,value_inr,cargo_type
Wind Turbine Nacelle (ODC),MH12OD9910,Pune,Ahmedabad,660,14500000,ODC
Precision EV Stators,KA01EV4421,Bengaluru,Chennai,345,4200000,REGULAR`;

interface SseItem {
  type: string;
  message: string;
  timestamp: string;
}

export const EnterpriseGovernance: React.FC<EnterpriseGovernanceProps> = ({
  activeBill,
  onDataChanged,
}) => {
  const [tab, setTab] = useState<'rbac' | 'csv' | 'scorecards' | 'webhooks'>('rbac');
  const [currentUser, setCurrentUser] = useState<RbacUser | null>(null);
  const [sseEvents, setSseEvents] = useState<SseItem[]>([]);
  const [csvText, setCsvText] = useState(SAMPLE_ERP_CSV);
  const [analytics, setAnalytics] = useState<ComplianceAnalytics | null>(null);
  const [webhooks, setWebhooks] = useState<WebhookDelivery[]>([]);
  const [targetErp, setTargetErp] = useState<'SAP_S4HANA' | 'TALLY_PRIME' | 'ZOHO_BOOKS'>('SAP_S4HANA');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [password, setPassword] = useState('');

  // Real-time Server-Sent Events (SSE) subscription
  useEffect(() => {
    const es = new EventSource('/api/events/stream');
    es.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(ev.data) as SseItem;
        setSseEvents((prev) => [parsed, ...prev].slice(0, 6));
      } catch {
        // ignore malformed heartbeat
      }
    };
    return () => es.close();
  }, []);

  // Load compliance scorecards & webhooks
  useEffect(() => {
    Promise.all([fetchComplianceAnalytics(), fetchWebhooks()])
      .then(([a, w]) => {
        setAnalytics(a);
        setWebhooks(w.deliveries);
      })
      .catch(() => {});
  }, [activeBill?.id]);

  async function handleQuickLogin(email: string, password: string) {
    setBusy('login');
    setFeedback(null);
    try {
      const user = await loginRbac(email, password);
      setCurrentUser(user);
      setFeedback({
        type: 'ok',
        text: `Signed in as ${user.fullName} (${user.role}) via scrypt. ${
          user.role === 'AUDITOR' ? 'Mutations are now blocked by RBAC (HTTP 403).' : 'Full operational permissions active.'
        }`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Login failed' });
    } finally {
      setBusy(null);
    }
  }

  async function handleCsvImport() {
    setBusy('csv');
    setFeedback(null);
    try {
      const res = await importBulkCsv(csvText);
      setFeedback({
        type: 'ok',
        text: `ERP CSV imported: ${res.importedCount} bills saved (ODC 20 km/day & Regular 200 km/day rules applied; ${res.rejectedCount} rejected).`,
      });
      await onDataChanged();
      const a = await fetchComplianceAnalytics();
      setAnalytics(a);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'CSV import failed' });
    } finally {
      setBusy(null);
    }
  }

  async function handleCancel24h() {
    if (!activeBill) return;
    setBusy('cancel');
    setFeedback(null);
    try {
      await cancelEwayBill24h(activeBill.id);
      setFeedback({ type: 'ok', text: `EWB #${activeBill.ewb_number} legally cancelled within 24h CGST Rule 138(9) window.` });
      await onDataChanged();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Cancellation blocked by CGST Rule 138(9)' });
    } finally {
      setBusy(null);
    }
  }

  async function handleDispatchWebhook() {
    if (!activeBill) return;
    setBusy('webhook');
    setFeedback(null);
    try {
      const res = await dispatchErpWebhook({
        targetErp,
        eventType: 'PART_B_UPDATED',
        billId: activeBill.id,
      });
      setFeedback({
        type: 'ok',
        text: `Signed ${targetErp} webhook delivered. Header X-EWP-Signature: ${res.signatureHeader.slice(0, 26)}…`,
      });
      const w = await fetchWebhooks();
      setWebhooks(w.deliveries);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Webhook failed' });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mt-8 rounded-3xl border border-black/12 bg-white p-6 shadow-sm md:p-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-black/10 pb-5">
        <div>
          <p className="font-mono-tabular text-[11px] font-semibold uppercase tracking-[0.14em] text-[#4a1f33]">
            GOVERNANCE · REAL-TIME SSE · ERP INTEGRATIONS
          </p>
          <h3 className="mt-1 text-[21px] font-bold text-black">
            RBAC Auth · ODC &amp; 24h Guards · Carrier Scorecards · ERP Webhooks
          </h3>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            { id: 'rbac' as const, label: 'RBAC & Live SSE', icon: UserCheck },
            { id: 'csv' as const, label: 'ERP CSV & ODC/24h', icon: Upload },
            { id: 'scorecards' as const, label: 'Scorecards & Borders', icon: Award },
            { id: 'webhooks' as const, label: 'ERP Webhooks', icon: Webhook },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold transition cursor-pointer ${
                  active
                    ? 'bg-black text-[#fbd5e5]'
                    : 'border border-black/15 bg-[#f6f6f6] text-black/75 hover:border-black'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {feedback && (
        <div
          className={`mt-5 flex items-center gap-2.5 rounded-2xl border px-4 py-3 text-[13px] font-medium ${
            feedback.type === 'ok'
              ? 'border-[#059669]/30 bg-[#059669]/10 text-[#065f46]'
              : 'border-[#dc2626]/30 bg-[#dc2626]/10 text-[#991b1b]'
          }`}
        >
          {feedback.type === 'ok' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* TAB 1: RBAC scrypt Login + Live SSE Event Stream */}
      {tab === 'rbac' && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-6">
            <p className="text-[12px] font-semibold uppercase tracking-wider text-black/55">
              Switch Role (Real scrypt Auth in SQLite)
            </p>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password, then pick a role"
              aria-label="Password"
              autoComplete="current-password"
              className="w-full rounded-2xl border border-black/15 bg-white px-3.5 py-2.5 text-[13px] text-black"
            />
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {[
                { label: 'Admin', email: 'admin@ewaypilot.in', desc: 'Full Ops + Rules' },
                { label: 'Dispatcher', email: 'ops@ewaypilot.in', desc: 'Part-B + Splits' },
                { label: 'Auditor', email: 'audit@ewaypilot.in', desc: 'Read-Only (403)' },
              ].map((acct) => (
                <button
                  key={acct.email}
                  type="button"
                  disabled={busy === 'login'}
                  onClick={() => handleQuickLogin(acct.email, password)}
                  className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                    currentUser?.email === acct.email
                      ? 'border-black bg-black text-white'
                      : 'border-black/15 bg-[#f6f6f6] text-black hover:border-black'
                  }`}
                >
                  <p className="text-[14px] font-bold">{acct.label}</p>
                  <p className={`mt-0.5 text-[11px] ${currentUser?.email === acct.email ? 'text-[#fbd5e5]' : 'text-black/55'}`}>
                    {acct.desc}
                  </p>
                </button>
              ))}
            </div>
            <p className="text-[12px] text-black/55">
              Active Session: <span className="font-mono-tabular font-bold text-black">{currentUser ? `${currentUser.fullName} (${currentUser.role})` : 'Read-only (not signed in)'}</span>
            </p>
          </div>

          <div className="rounded-2xl bg-[#111111] p-5 text-white lg:col-span-6">
            <p className="font-mono-tabular inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-[#fbd5e5]">
              <Radio className="h-3.5 w-3.5 animate-pulse" />
              LIVE SERVER-SENT EVENTS (SSE) STREAM
            </p>
            <div className="mt-3 space-y-2">
              {sseEvents.map((ev, i) => (
                <div key={i} className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.05] px-3 py-2 text-[12px]">
                  <span className="font-mono-tabular text-[#fbd5e5]">{ev.type}</span>
                  <span className="truncate text-white/80">{ev.message}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Bulk ERP CSV Import/Export + ODC 20 km/day + 24-Hour Cancel Guard */}
      {tab === 'csv' && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-[12px] font-semibold uppercase tracking-wider text-black/55">
                Tally / SAP / Zoho Bulk CSV (Supports ODC 20 km/day &amp; Regular 200 km/day)
              </label>
              <a
                href="/api/eway-bills/export-csv"
                className="inline-flex items-center gap-1.5 rounded-full border border-black/20 px-3.5 py-1.5 text-[12px] font-semibold text-black hover:border-black"
              >
                <Download className="h-3.5 w-3.5" />
                Export Ledger CSV
              </a>
            </div>
            <textarea
              rows={4}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="font-mono-tabular w-full rounded-2xl border border-black/15 bg-[#f9f9f9] p-3.5 text-[12px] text-black outline-none focus:border-black"
            />
            <button
              type="button"
              disabled={busy === 'csv'}
              onClick={handleCsvImport}
              className="inline-flex items-center gap-2 rounded-full bg-black px-5 py-2.5 text-[13px] font-semibold text-[#fbd5e5] hover:bg-[#4a1f33] cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              {busy === 'csv' ? 'Validating & Importing…' : 'Import ERP CSV Batch to SQLite'}
            </button>
          </div>

          <div className="flex flex-col justify-between rounded-2xl border border-black/12 bg-[#f6f6f6] p-5 lg:col-span-4">
            <div>
              <p className="inline-flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wider text-[#4a1f33]">
                <Ban className="h-3.5 w-3.5" />
                CGST Rule 138(9) Cancel Guard
              </p>
              <p className="mt-2 text-[13px] text-black/65">
                Enforces NIC&apos;s strict 24-hour cancellation window and blocks illegal cancellations once verified or mutated in transit.
              </p>
            </div>
            <button
              type="button"
              disabled={busy === 'cancel'}
              onClick={handleCancel24h}
              className="mt-4 w-full rounded-full border border-[#dc2626]/40 bg-[#dc2626]/10 px-4 py-2.5 text-[13px] font-semibold text-[#991b1b] hover:bg-[#dc2626]/20 cursor-pointer"
            >
              Test 24h Cancel on #{activeBill?.ewb_number || 'Bill'}
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: Transporter Scorecards & State-Border Enforcement Surge */}
      {tab === 'scorecards' && analytics && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-2.5 lg:col-span-7">
            <p className="text-[12px] font-semibold uppercase tracking-wider text-black/55">
              3PL Carrier Compliance Reliability Leaderboard
            </p>
            {analytics.scorecards.map((c) => (
              <div key={c.transporter} className="flex items-center justify-between rounded-2xl border border-black/10 bg-[#f9f9f9] px-4 py-3">
                <div>
                  <p className="text-[14px] font-bold text-black">{c.transporter}</p>
                  <p className="text-[12px] text-black/55">
                    {c.shipments} active · {c.partBSwaps} Part-B updates · ₹{c.totalValueLakhs}L cargo
                  </p>
                </div>
                <span className="font-mono-tabular rounded-full bg-black px-3 py-1 text-[12px] font-bold text-[#fbd5e5]">
                  {c.reliabilityScore}/100
                </span>
              </div>
            ))}
          </div>

          <div className="space-y-2.5 lg:col-span-5">
            <div className="flex items-center justify-between">
              <p className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider text-black/55">
                <ShieldAlert className="h-3.5 w-3.5 text-[#dc2626]" />
                State-Border Surge Guard
              </p>
              <span className="rounded-full bg-[#dc2626]/15 px-2.5 py-0.5 font-mono-tabular text-[11px] font-bold text-[#991b1b]">
                {analytics.monthEndSurgeActive ? 'MONTH-END SURGE (12h BUFFER)' : 'STANDARD (8h BUFFER)'}
              </span>
            </div>
            {analytics.borderCheckposts.map((b) => (
              <div key={b.border} className="rounded-2xl border border-black/10 bg-[#f6f6f6] p-3.5">
                <div className="flex items-center justify-between">
                  <p className="text-[13px] font-bold text-black">{b.border}</p>
                  <span className="font-mono-tabular text-[11px] font-bold text-[#92400e]">
                    {b.bufferHours}h Buffer
                  </span>
                </div>
                <p className="mt-1 text-[12px] text-black/60">{b.note}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: Signed Outbound ERP Webhook Playground */}
      {tab === 'webhooks' && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-5">
            <p className="text-[12px] font-semibold uppercase tracking-wider text-black/55">
              Emit HMAC-Signed ERP Webhook (`X-EWP-Signature`)
            </p>
            <select
              value={targetErp}
              onChange={(e) => setTargetErp(e.target.value as 'SAP_S4HANA' | 'TALLY_PRIME' | 'ZOHO_BOOKS')}
              className="w-full rounded-xl border border-black/15 px-3.5 py-2.5 text-[13px] font-semibold outline-none focus:border-black"
            >
              <option value="SAP_S4HANA">SAP S/4HANA TMS Webhook</option>
              <option value="TALLY_PRIME">TallyPrime GST Sync Endpoint</option>
              <option value="ZOHO_BOOKS">Zoho Books Compliance Hook</option>
            </select>
            <button
              type="button"
              disabled={busy === 'webhook'}
              onClick={handleDispatchWebhook}
              className="w-full rounded-full bg-black px-5 py-2.5 text-[13px] font-semibold text-[#fbd5e5] hover:bg-[#4a1f33] cursor-pointer"
            >
              {busy === 'webhook' ? 'Signing & Dispatching…' : 'Dispatch Signed Webhook'}
            </button>
          </div>

          <div className="space-y-2 lg:col-span-7">
            <p className="text-[12px] font-semibold uppercase tracking-wider text-black/55">
              Recent Signed Deliveries (SQLite)
            </p>
            {webhooks.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-black/15 p-5 text-center text-[13px] text-black/50">
                No webhooks dispatched yet. Choose SAP, Tally, or Zoho and emit a signed payload.
              </p>
            ) : (
              webhooks.slice(0, 4).map((w) => (
                <div key={w.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-black/10 bg-[#f9f9f9] px-4 py-2.5 text-[12px]">
                  <span className="font-mono-tabular font-bold text-[#4a1f33]">{w.target_erp}</span>
                  <span className="text-black/75">{w.payload_summary}</span>
                  <span className="font-mono-tabular text-[#065f46]">{w.signature_preview}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
