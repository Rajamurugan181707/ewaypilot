import React, { useState } from 'react';
import {
  MessageSquare,
  ShieldAlert,
  ServerCrash,
  Send,
  CheckCircle2,
  AlertTriangle,
  RotateCw,
  Bell,
} from 'lucide-react';
import {
  sendDriverBotMessage,
  verifyGateGuard,
  simulateNic504,
  replayNicQueue,
  toggleAlertRule,
  type EwayBill,
  type RetryJob,
  type AlertRule,
} from '../lib/api';

interface EnterpriseSuiteProps {
  activeBill: EwayBill | undefined;
  queue: RetryJob[];
  rules: AlertRule[];
  onDataChanged: () => Promise<void>;
}

const SAMPLE_DRIVER_MESSAGES = {
  ta: 'வண்டி பஞ்சர் ஆகிவிட்டது, புதிய லாரி TN09AB7742 கிருஷ்ணகிரி டோல் அருகில் மாற்றப்பட்டது',
  hi: 'गाड़ी खराब हो गई है, नई गाड़ी MH14KL8821 पुणे हाईवे पर लोड शिफ्ट हो गया',
  en: 'Axle breakdown near Manesar, cargo shifted to recovery truck HR55TR9921',
};

export const EnterpriseSuite: React.FC<EnterpriseSuiteProps> = ({
  activeBill,
  queue,
  rules,
  onDataChanged,
}) => {
  const [tab, setTab] = useState<'bot' | 'gate' | 'resilience'>('bot');

  // Vernacular Driver Bot state
  const [lang, setLang] = useState<'ta' | 'hi' | 'en'>('ta');
  const [botMsg, setBotMsg] = useState(SAMPLE_DRIVER_MESSAGES.ta);
  const [botReply, setBotReply] = useState<string | null>(null);
  const [botError, setBotError] = useState<string | null>(null);

  // IRN Gate Guard state
  const [irnHash, setIrnHash] = useState('a94f81c2e7b039d45f1182c0b7a44e91f02d6c88a1e7b490c3f5a21d9e80b4c1');
  const [hsnCode, setHsnCode] = useState('87089900');
  const [gateValue, setGateValue] = useState<number>(activeBill?.cargo_value_inr || 4850000);
  const [gateGstin, setGateGstin] = useState<string>(activeBill?.supplier_gstin || '27AAACR5055K1Z5');
  const [gateResult, setGateResult] = useState<{
    verdict: 'GATE_CLEARED' | 'GATE_BLOCKED';
    mismatches: string[];
  } | null>(null);

  const [busy, setBusy] = useState<string | null>(null);

  async function handleBotSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeBill) return;
    setBusy('bot');
    setBotError(null);
    setBotReply(null);
    try {
      const res = await sendDriverBotMessage({ billId: activeBill.id, language: lang, message: botMsg });
      setBotReply(res.replyText);
      await onDataChanged();
    } catch (err) {
      setBotError(err instanceof Error ? err.message : 'Could not parse driver message');
    } finally {
      setBusy(null);
    }
  }

  async function handleGateVerify(e: React.FormEvent) {
    e.preventDefault();
    if (!activeBill) return;
    setBusy('gate');
    try {
      const res = await verifyGateGuard({
        billId: activeBill.id,
        irnHash,
        invoiceValueInr: Number(gateValue),
        supplierGstin: gateGstin,
        hsnCode,
      });
      setGateResult({ verdict: res.verdict, mismatches: res.mismatches });
      await onDataChanged();
    } finally {
      setBusy(null);
    }
  }

  async function handleSimulate504() {
    if (!activeBill) return;
    setBusy('sim504');
    try {
      await simulateNic504(activeBill.id, 'PART_B_SWAP');
      await onDataChanged();
    } finally {
      setBusy(null);
    }
  }

  async function handleReplayQueue() {
    setBusy('replay');
    try {
      await replayNicQueue();
      await onDataChanged();
    } finally {
      setBusy(null);
    }
  }

  async function handleToggleRule(ruleId: string) {
    await toggleAlertRule(ruleId);
    await onDataChanged();
  }

  const queuedCount = queue.filter((j) => j.status === 'QUEUED').length;

  return (
    <div className="mt-10 rounded-3xl border border-black/12 bg-white p-6 shadow-sm md:p-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-black/10 pb-5">
        <div>
          <p className="font-mono-tabular text-[11px] font-semibold uppercase tracking-[0.14em] text-[#4a1f33]">
            ENTERPRISE AUTOMATION MODULES
          </p>
          <h3 className="mt-1 text-[21px] font-bold text-black">
            Driver WhatsApp Bot · IRN Gate Guard · NIC 504 Resilience Queue
          </h3>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            { id: 'bot' as const, label: 'Driver WhatsApp Bot', icon: MessageSquare },
            { id: 'gate' as const, label: 'IRN Gate Guard', icon: ShieldAlert },
            { id: 'resilience' as const, label: `NIC 504 Queue (${queuedCount})`, icon: ServerCrash },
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

      {/* MODULE 1: Vernacular Driver WhatsApp Bot (Tamil / Hindi / English) */}
      {tab === 'bot' && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form onSubmit={handleBotSubmit} className="space-y-4 lg:col-span-7">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12px] font-semibold uppercase tracking-wider text-black/55">
                Driver Language:
              </span>
              {([
                ['ta', 'தமிழ் (Tamil)'],
                ['hi', 'हिन्दी (Hindi)'],
                ['en', 'English'],
              ] as const).map(([code, label]) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => {
                    setLang(code);
                    setBotMsg(SAMPLE_DRIVER_MESSAGES[code]);
                  }}
                  className={`rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition cursor-pointer ${
                    lang === code ? 'bg-[#4a1f33] text-[#fbd5e5]' : 'bg-black/5 text-black/75 hover:bg-black/10'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div>
              <label className="text-[12px] font-semibold uppercase tracking-wider text-black/55">
                Incoming Driver WhatsApp / Voice Transcript (Target: #{activeBill?.ewb_number || 'Select Bill'})
              </label>
              <textarea
                rows={3}
                value={botMsg}
                onChange={(e) => setBotMsg(e.target.value)}
                required
                className="mt-1.5 w-full rounded-2xl border border-black/15 bg-[#f9f9f9] p-3.5 text-[14px] text-black outline-none focus:border-black"
              />
            </div>

            <button
              type="submit"
              disabled={busy === 'bot'}
              className="inline-flex items-center gap-2 rounded-full bg-black px-6 py-2.5 text-[13px] font-semibold text-[#fbd5e5] transition hover:bg-[#4a1f33] disabled:opacity-50 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              {busy === 'bot' ? 'Parsing Plate & Signing Part-B…' : 'Process Driver Message & Update Part-B'}
            </button>
          </form>

          <div className="rounded-2xl bg-[#111111] p-5 text-white lg:col-span-5">
            <p className="font-mono-tabular text-[11px] uppercase tracking-wider text-[#fbd5e5]">
              WHATSAPP BOT RESPONSE PREVIEW
            </p>
            <div className="mt-4 space-y-3">
              <div className="ml-auto max-w-[88%] rounded-2xl rounded-tr-sm bg-white/10 px-4 py-2.5 text-[13px] text-white/90">
                {botMsg}
              </div>
              {botReply && (
                <div className="max-w-[92%] rounded-2xl rounded-tl-sm bg-[#065f46] px-4 py-3 text-[13px] text-white">
                  {botReply}
                </div>
              )}
              {botError && (
                <div className="max-w-[92%] rounded-2xl rounded-tl-sm bg-[#991b1b] px-4 py-3 text-[13px] text-white">
                  {botError}
                </div>
              )}
              {!botReply && !botError && (
                <p className="text-[12px] text-white/50">
                  Send a Tamil, Hindi, or English driver message to auto-extract the Indian RTO truck number and sync NIC Part-B in SQLite.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODULE 2: IRN (e-Invoice) <-> EWB Pre-Dispatch Gate Guard */}
      {tab === 'gate' && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form onSubmit={handleGateVerify} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-7">
            <div className="sm:col-span-2">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-black/55">
                64-Char e-Invoice IRN Hash
              </label>
              <input
                value={irnHash}
                onChange={(e) => setIrnHash(e.target.value)}
                required
                className="font-mono-tabular mt-1 w-full rounded-xl border border-black/15 px-3.5 py-2 text-[12px] outline-none focus:border-black"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-black/55">
                e-Invoice Supplier GSTIN
              </label>
              <input
                value={gateGstin}
                onChange={(e) => setGateGstin(e.target.value)}
                required
                className="font-mono-tabular mt-1 w-full rounded-xl border border-black/15 px-3.5 py-2 text-[13px] uppercase outline-none focus:border-black"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-black/55">
                e-Invoice Value (INR)
              </label>
              <input
                type="number"
                value={gateValue}
                onChange={(e) => setGateValue(Number(e.target.value))}
                required
                className="font-mono-tabular mt-1 w-full rounded-xl border border-black/15 px-3.5 py-2 text-[13px] outline-none focus:border-black"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-black/55">HSN Code</label>
              <input
                value={hsnCode}
                onChange={(e) => setHsnCode(e.target.value)}
                required
                className="font-mono-tabular mt-1 w-full rounded-xl border border-black/15 px-3.5 py-2 text-[13px] outline-none focus:border-black"
              />
            </div>
            <div className="flex items-end gap-2">
              <button
                type="submit"
                disabled={busy === 'gate'}
                className="flex-1 rounded-full bg-black px-5 py-2.5 text-[13px] font-semibold text-[#fbd5e5] transition hover:bg-[#4a1f33] cursor-pointer"
              >
                Verify Gate Clearance
              </button>
              <button
                type="button"
                onClick={() => {
                  if (activeBill) {
                    setGateGstin(activeBill.supplier_gstin);
                    setGateValue(activeBill.cargo_value_inr);
                  }
                }}
                className="rounded-full border border-black/20 px-3.5 py-2.5 text-[12px] font-semibold text-black hover:border-black cursor-pointer"
              >
                Match Bill
              </button>
            </div>
          </form>

          <div className="flex flex-col justify-center rounded-2xl border border-black/10 bg-[#f6f6f6] p-5 lg:col-span-5">
            {gateResult ? (
              <div>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono-tabular text-[12px] font-bold ${
                    gateResult.verdict === 'GATE_CLEARED'
                      ? 'bg-[#059669]/15 text-[#065f46]'
                      : 'bg-[#dc2626]/15 text-[#991b1b]'
                  }`}
                >
                  {gateResult.verdict === 'GATE_CLEARED' ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : (
                    <AlertTriangle className="h-4 w-4" />
                  )}
                  {gateResult.verdict}
                </span>
                {gateResult.mismatches.length === 0 ? (
                  <p className="mt-3 text-[14px] text-black/75">
                    IRN GSTIN, taxable value, and Part-B status match SQLite EWB #{activeBill?.ewb_number}. Factory boom-barrier cleared for dispatch.
                  </p>
                ) : (
                  <ul className="mt-3 space-y-1.5 text-[13px] text-[#991b1b]">
                    {gateResult.mismatches.map((m) => (
                      <li key={m}>• {m}</li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <p className="text-[13px] text-black/60">
                Cross-checks Finance&apos;s e-Invoice IRN against Logistics&apos; E-Way Bill before the truck clears the factory dispatch gate. Try changing the value or GSTIN to test a gate block.
              </p>
            )}
          </div>
        </div>
      )}

      {/* MODULE 3: NIC Peak-Hour 504 Retry Queue & Escalation Alert Rules */}
      {tab === 'resilience' && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[12px] font-semibold uppercase tracking-wider text-black/55">
                Exponential-Backoff NIC Retry Queue
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy === 'sim504'}
                  onClick={handleSimulate504}
                  className="rounded-full border border-[#dc2626]/40 bg-[#dc2626]/10 px-3.5 py-1.5 text-[12px] font-semibold text-[#991b1b] hover:bg-[#dc2626]/20 cursor-pointer"
                >
                  Simulate NIC 504 Timeout
                </button>
                <button
                  type="button"
                  disabled={busy === 'replay' || queuedCount === 0}
                  onClick={handleReplayQueue}
                  className="inline-flex items-center gap-1.5 rounded-full bg-black px-3.5 py-1.5 text-[12px] font-semibold text-[#fbd5e5] disabled:opacity-40 cursor-pointer"
                >
                  <RotateCw className={`h-3.5 w-3.5 ${busy === 'replay' ? 'animate-spin' : ''}`} />
                  Flush &amp; Replay ({queuedCount})
                </button>
              </div>
            </div>

            {queue.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-black/15 p-6 text-center text-[13px] text-black/50">
                NIC gateway healthy — 0 pending retry jobs. Click &quot;Simulate NIC 504 Timeout&quot; to test month-end failover queueing.
              </div>
            ) : (
              <div className="space-y-2">
                {queue.slice(0, 5).map((job) => (
                  <div
                    key={job.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-black/10 bg-[#f9f9f9] px-4 py-3 text-[12px]"
                  >
                    <div>
                      <span className="font-mono-tabular font-bold text-black">{job.operation}</span>
                      <span className="ml-2 text-black/55">({job.last_error})</span>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-mono-tabular text-[11px] font-semibold ${
                        job.status === 'COMPLETED'
                          ? 'bg-[#059669]/15 text-[#065f46]'
                          : 'bg-[#d97706]/15 text-[#92400e]'
                      }`}
                    >
                      {job.status === 'COMPLETED' ? `SYNCED · ${job.nic_ack_ref}` : `QUEUED · ${job.backoff_seconds}s backoff`}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2.5 lg:col-span-5">
            <p className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider text-black/55">
              <Bell className="h-3.5 w-3.5" />
              Automated Escalation Rules (SQLite)
            </p>
            {rules.map((rule) => (
              <div
                key={rule.id}
                className="flex items-center justify-between rounded-2xl border border-black/10 bg-[#f6f6f6] px-4 py-3"
              >
                <div>
                  <p className="text-[13px] font-bold text-black">
                    {rule.threshold_hours}h Before Expiry · <span className="text-[#4a1f33]">{rule.channel}</span>
                  </p>
                  <p className="text-[12px] text-black/60">{rule.action_label}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleRule(rule.id)}
                  className={`rounded-full px-3 py-1 font-mono-tabular text-[11px] font-bold transition cursor-pointer ${
                    rule.enabled ? 'bg-black text-[#fbd5e5]' : 'bg-black/10 text-black/45'
                  }`}
                >
                  {rule.enabled ? 'ON' : 'OFF'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
