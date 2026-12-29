import React, { useState } from 'react';
import {
  ShieldCheck,
  RefreshCw,
  Clock,
  Plus,
  Lock,
  CheckCircle2,
  AlertTriangle,
  Truck,
  Database,
  KeyRound,
  FileCheck2,
  Split,
  Radar,
  PackageCheck,
  Download,
  QrCode,
} from 'lucide-react';
import {
  submitPartBSwap,
  submitExtendValidity,
  createEwayBill,
  submitMultiVehicleSplit,
  submitFastagScan,
  triggerRejectionRadar,
  generateCewbManifest,
  fetchDefensePack,
  fetchDriverPass,
  type EwayBill,
  type PartBEvent,
  type MultiVehicleSplit,
  type CewbManifest,
  type SecurityPosture,
  type DefensePack,
  type DriverPass,
  type MapPin,
  type RetryJob,
  type AlertRule,
} from '../lib/api';
import { CorridorMap } from './CorridorMap';
import { DriverPassModal } from './DriverPassModal';
import { EnterpriseSuite } from './EnterpriseSuite';
import { EnterpriseGovernance } from './EnterpriseGovernance';

interface LiveConsoleProps {
  bills: EwayBill[];
  recentEvents: PartBEvent[];
  splits: MultiVehicleSplit[];
  cewbManifests: CewbManifest[];
  mapPins: MapPin[];
  retryQueue: RetryJob[];
  alertRules: AlertRule[];
  securityPosture: SecurityPosture | null;
  onDataChanged: () => Promise<void>;
}

type DeskTab = 'partb' | 'split' | 'radar' | 'cewb';

function formatCountdown(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const LiveConsole: React.FC<LiveConsoleProps> = ({
  bills,
  recentEvents,
  splits,
  cewbManifests,
  mapPins,
  retryQueue,
  alertRules,
  securityPosture,
  onDataChanged,
}) => {
  const [selectedId, setSelectedId] = useState<string>(bills[0]?.id || 'ewb_01');
  const [deskTab, setDeskTab] = useState<DeskTab>('partb');
  const [driverPass, setDriverPass] = useState<DriverPass | null>(null);

  // Part-B Swap state
  const [newVehicle, setNewVehicle] = useState('MH14KL9021');
  const [reasonCode, setReasonCode] = useState('TRANSHIPMENT_BREAKDOWN');
  const [placeOfChange, setPlaceOfChange] = useState('Khed Shivapur Hub, NH-48');

  // Multi-Vehicle Split state
  const [splitHub, setSplitHub] = useState('Bhiwandi Mother Hub, MH');
  const [splitVeh1, setSplitVeh1] = useState('MH04DK4412');
  const [splitQty1, setSplitQty1] = useState(24);
  const [splitVeh2, setSplitVeh2] = useState('MH04DK8891');
  const [splitQty2, setSplitQty2] = useState(18);

  // FASTag RFID Mismatch Scanner state
  const [scanPlate, setScanPlate] = useState('HR55AN7720');
  const [scanPlaza, setScanPlaza] = useState('Manesar NHAI Plaza (NH-48)');

  // CEWB Pre-Flight state
  const [cewbVehicle, setCewbVehicle] = useState('MH12TR8842');
  const [defensePack, setDefensePack] = useState<DefensePack | null>(null);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showVault, setShowVault] = useState(false);

  // Create form state
  const [formCargo, setFormCargo] = useState('Precision Lithium Battery Modules');
  const [formVehicle, setFormVehicle] = useState('KA01AG7741');
  const [formOrigin, setFormOrigin] = useState('Bengaluru, KA');
  const [formDest, setFormDest] = useState('Pune, MH');
  const [formDistance, setFormDistance] = useState(840);
  const [formValue, setFormValue] = useState(5400000);

  const activeBill = bills.find((b) => b.id === selectedId) || bills[0];
  const activeBillSplits = splits.filter((s) => s.eway_bill_id === activeBill?.id);

  async function handlePartBSwap(e: React.FormEvent) {
    e.preventDefault();
    if (!activeBill) return;
    setBusyAction('partb');
    setFeedback(null);
    try {
      const res = await submitPartBSwap(activeBill.id, {
        newVehicleNumber: newVehicle,
        reasonCode,
        placeOfChange,
      });
      setFeedback({
        type: 'ok',
        text: `Part-B vehicle swapped to ${res.bill.vehicle_number}. Server-signed NIC Ack: ${res.nicGateway.ackRef}`,
      });
      await onDataChanged();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Part-B update failed' });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleExtendValidity(hours: number) {
    if (!activeBill) return;
    setBusyAction('extend');
    setFeedback(null);
    try {
      const res = await submitExtendValidity(activeBill.id, {
        extendHours: hours,
        reasonCode: 'CONGESTION_ETA_DRIFT',
      });
      setFeedback({
        type: 'ok',
        text: `Validity extended +${hours}h before GST detention window. Ack: ${res.nicGateway.ackRef}`,
      });
      await onDataChanged();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Extension failed' });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleMultiVehicleSplit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeBill) return;
    setBusyAction('split');
    setFeedback(null);
    try {
      const res = await submitMultiVehicleSplit(activeBill.id, {
        hubLocation: splitHub,
        vehicles: [
          { vehicleNumber: splitVeh1, quantityUnits: Number(splitQty1) },
          { vehicleNumber: splitVeh2, quantityUnits: Number(splitQty2) },
        ],
      });
      setFeedback({
        type: 'ok',
        text: `Consignment split across ${res.splits.length} LCVs at ${splitHub} (Ack: ${res.nicGateway.ackRef}).`,
      });
      await onDataChanged();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Split failed' });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleFastagScan(autoReconcile: boolean) {
    if (!activeBill) return;
    setBusyAction('fastag');
    setFeedback(null);
    try {
      const res = await submitFastagScan(activeBill.id, {
        scannedVehicleNumber: scanPlate,
        tollPlaza: scanPlaza,
        autoReconcile,
      });
      if (res.reconciled) {
        setFeedback({
          type: 'ok',
          text: `FASTag RFID mismatch auto-reconciled to ${scanPlate}${res.extendedFirst ? ' (Catch-22 guard auto-extended +24h first!)' : ''}.`,
        });
      } else if (res.mismatchDetected) {
        setFeedback({
          type: 'err',
          text: `ALERT: NHAI FASTag read ${scanPlate} at ${scanPlaza}, but NIC Part-B lists ${activeBill.vehicle_number}! Click Auto-Reconcile now.`,
        });
      } else {
        setFeedback({ type: 'ok', text: `NHAI FASTag RFID verified: ${scanPlate} matches NIC Part-B.` });
      }
      await onDataChanged();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'FASTag scan failed' });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRejectionRadar(mode: 'SIMULATE_REJECTION' | 'RESOLVE_REPLACEMENT') {
    if (!activeBill) return;
    setBusyAction('reject');
    setFeedback(null);
    try {
      const res = await triggerRejectionRadar(activeBill.id, mode);
      if (res.rejected) {
        setFeedback({
          type: 'err',
          text: `COUNTERPARTY REJECTION (/rejewb): Recipient rejected EWB #${activeBill.ewb_number} mid-transit! Issue replacement immediately.`,
        });
      } else {
        setFeedback({
          type: 'ok',
          text: `Replacement EWB #${res.replacementEwb} issued & dispatched to driver. Detention risk cleared.`,
        });
      }
      await onDataChanged();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Rejection radar failed' });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleGenerateCewb() {
    setBusyAction('cewb');
    setFeedback(null);
    try {
      const allIds = bills.map((b) => b.id);
      const res = await generateCewbManifest(cewbVehicle, allIds);
      setFeedback({
        type: 'ok',
        text: `Generated ${res.manifest.cewb_number} with ${res.manifest.included_ewbs.length} valid bills (${res.manifest.quarantined_ewbs.length} risky bills safely quarantined instead of failing the batch).`,
      });
      await onDataChanged();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'CEWB generation failed' });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDownloadDefensePack() {
    if (!activeBill) return;
    setBusyAction('dossier');
    setFeedback(null);
    try {
      const pack = await fetchDefensePack(activeBill.id);
      setDefensePack(pack);
      const blob = new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sec129-defense-${pack.bill.ewb_number}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setFeedback({
        type: 'ok',
        text: `Section 129 Contemporaneous Defense Pack downloaded (${pack.ledgerIntegrity.checked} SHA-256 chain entries verified).`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Defense pack failed' });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCreateBill(e: React.FormEvent) {
    e.preventDefault();
    setBusyAction('create');
    setFeedback(null);
    try {
      const res = await createEwayBill({
        supplierGstin: '29AAACB1234F1Z5',
        recipientGstin: '27AADCP9087H1Z2',
        cargoDescription: formCargo,
        cargoValueInr: Number(formValue),
        originCity: formOrigin,
        destinationCity: formDest,
        corridor: 'NH-48 Mumbai–Bengaluru',
        distanceKm: Number(formDistance),
        vehicleNumber: formVehicle,
        transporterName: 'EWayPilot Autonomous Fleet',
      });
      setSelectedId(res.bill.id);
      setShowCreateForm(false);
      setFeedback({
        type: 'ok',
        text: `Created E-Way Bill #${res.bill.ewb_number} in SQLite (${res.nicGateway.ackRef})`,
      });
      await onDataChanged();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Could not create bill' });
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <section
      id="console"
      className="relative min-h-screen w-full bg-[#f6f6f6] px-6 py-20 text-black md:px-10 md:py-28"
    >
      <div className="mx-auto max-w-[1360px]">
        {/* Grail Chapter 04 Colontitles */}
        <div className="flex items-center justify-between text-black/70">
          <span className="colontitle">Live Command Console</span>
          <span className="colontitle">Chapter 04</span>
        </div>

        {/* Split Top-Corner Editorial Headlines */}
        <div className="mt-10 flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <h2
            className="font-editorial text-black"
            style={{ fontSize: 'clamp(40px, 5.4vw, 82px)' }}
          >
            DISPATCH IN REAL TIME
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={async () => {
                if (!activeBill) return;
                const pass = await fetchDriverPass(activeBill.id);
                setDriverPass(pass);
              }}
              className="inline-flex items-center gap-2 rounded-full border border-black/20 bg-white px-4 py-2.5 text-[13px] font-semibold text-black transition hover:border-black cursor-pointer"
            >
              <QrCode className="h-3.5 w-3.5" />
              Driver QR Pass
            </button>
            <button
              type="button"
              onClick={() => setShowVault((v) => !v)}
              className={`inline-flex items-center gap-2 rounded-full border px-4 py-2.5 text-[13px] font-semibold transition cursor-pointer ${
                showVault
                  ? 'border-black bg-black text-[#fbd5e5]'
                  : 'border-black/20 bg-white text-black hover:border-black'
              }`}
            >
              <Lock className="h-3.5 w-3.5" />
              {showVault ? 'Hide Security Vault' : 'Security Vault & Audit Log'}
            </button>
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="inline-flex items-center gap-2 rounded-full bg-black px-4 py-2.5 text-[13px] font-semibold text-white transition hover:bg-[#4a1f33] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              New E-Way Bill
            </button>
          </div>
        </div>

        <div className="hairline-light my-8" />

        {/* Status Feedback Banner */}
        {feedback && (
          <div
            className={`mb-6 flex items-center gap-3 rounded-2xl border px-5 py-3.5 text-[14px] font-medium ${
              feedback.type === 'ok'
                ? 'border-[#059669]/30 bg-[#059669]/10 text-[#065f46]'
                : 'border-[#dc2626]/30 bg-[#dc2626]/10 text-[#991b1b]'
            }`}
          >
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Security Vault & Audit Hash-Chain Inspector */}
        {showVault && securityPosture && (
          <div className="mb-8 rounded-3xl bg-[#0d0d0d] p-6 text-white shadow-xl md:p-8">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/15 pb-5">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#fbd5e5] text-[#22121b]">
                  <KeyRound className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-[16px] font-bold">Server-Side API Key Vault &amp; Tamper-Evident Audit Chain</h3>
                  <p className="text-[13px] text-white/60">
                    All NIC E-Way &amp; FASTag keys live strictly in backend `.env` — 0 secrets in client bundle.
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#059669]/20 px-3 py-1 font-mono-tabular text-[12px] text-[#34d399]">
                <ShieldCheck className="h-3.5 w-3.5" />
                CHAIN {securityPosture.auditChain.valid ? 'VERIFIED' : 'BROKEN'} ({securityPosture.auditChain.checked} entries)
              </span>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                <p className="text-[11px] uppercase tracking-wider text-white/50">NIC_EWAY_API_KEY (Backend Only)</p>
                <p className="font-mono-tabular mt-1.5 text-[13px] text-[#fbd5e5]">
                  {securityPosture.vault.nicEwayFingerprint}
                </p>
                <p className="mt-1 text-[12px] text-white/55">HMAC-SHA256 gateway proxy active</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                <p className="text-[11px] uppercase tracking-wider text-white/50">FASTAG_TELEMATICS_API_KEY</p>
                <p className="font-mono-tabular mt-1.5 text-[13px] text-[#fbd5e5]">
                  {securityPosture.vault.fastagFingerprint}
                </p>
                <p className="mt-1 text-[12px] text-white/55">Client bundle secrets exposed: 0</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                <p className="text-[11px] uppercase tracking-wider text-white/50">Database &amp; Runtime Guard</p>
                <p className="font-mono-tabular mt-1.5 text-[13px] text-white">SQLite WAL + Zod + Helmet</p>
                <p className="mt-1 text-[12px] text-white/55">{securityPosture.controls.rateLimiting}</p>
              </div>
            </div>

            <div className="mt-5">
              <p className="mb-2 text-[11px] uppercase tracking-wider text-white/50">Latest SHA-256 Chained Audit Entries</p>
              <div className="space-y-2">
                {securityPosture.recentAudits.slice(0, 4).map((a) => (
                  <div
                    key={a.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/[0.04] px-3.5 py-2 font-mono-tabular text-[12px]"
                  >
                    <span className="text-[#fbd5e5]">{a.action}</span>
                    <span className="text-white/75">{a.payload_summary}</span>
                    <span className="text-white/40">{a.entry_hash.slice(0, 14)}…</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Create E-Way Bill Form */}
        {showCreateForm && (
          <form
            onSubmit={handleCreateBill}
            className="mb-8 grid grid-cols-1 gap-4 rounded-3xl border border-black/15 bg-white p-6 shadow-sm md:grid-cols-3"
          >
            <div>
              <label className="text-[12px] font-semibold uppercase tracking-wider text-black/60">Cargo Description</label>
              <input
                value={formCargo}
                onChange={(e) => setFormCargo(e.target.value)}
                required
                className="mt-1.5 w-full rounded-xl border border-black/15 px-3.5 py-2.5 text-[14px] outline-none focus:border-black"
              />
            </div>
            <div>
              <label className="text-[12px] font-semibold uppercase tracking-wider text-black/60">Vehicle Reg (Indian Format)</label>
              <input
                value={formVehicle}
                onChange={(e) => setFormVehicle(e.target.value)}
                required
                className="font-mono-tabular mt-1.5 w-full rounded-xl border border-black/15 px-3.5 py-2.5 text-[14px] uppercase outline-none focus:border-black"
              />
            </div>
            <div>
              <label className="text-[12px] font-semibold uppercase tracking-wider text-black/60">Cargo Value (INR)</label>
              <input
                type="number"
                value={formValue}
                onChange={(e) => setFormValue(Number(e.target.value))}
                min={50000}
                required
                className="font-mono-tabular mt-1.5 w-full rounded-xl border border-black/15 px-3.5 py-2.5 text-[14px] outline-none focus:border-black"
              />
            </div>
            <div>
              <label className="text-[12px] font-semibold uppercase tracking-wider text-black/60">Origin City</label>
              <input
                value={formOrigin}
                onChange={(e) => setFormOrigin(e.target.value)}
                required
                className="mt-1.5 w-full rounded-xl border border-black/15 px-3.5 py-2.5 text-[14px] outline-none focus:border-black"
              />
            </div>
            <div>
              <label className="text-[12px] font-semibold uppercase tracking-wider text-black/60">Destination City</label>
              <input
                value={formDest}
                onChange={(e) => setFormDest(e.target.value)}
                required
                className="mt-1.5 w-full rounded-xl border border-black/15 px-3.5 py-2.5 text-[14px] outline-none focus:border-black"
              />
            </div>
            <div className="flex items-end gap-3">
              <div className="flex-1">
                <label className="text-[12px] font-semibold uppercase tracking-wider text-black/60">Distance (km)</label>
                <input
                  type="number"
                  value={formDistance}
                  onChange={(e) => setFormDistance(Number(e.target.value))}
                  min={20}
                  required
                  className="font-mono-tabular mt-1.5 w-full rounded-xl border border-black/15 px-3.5 py-2.5 text-[14px] outline-none focus:border-black"
                />
              </div>
              <button
                type="submit"
                disabled={busyAction === 'create'}
                className="rounded-xl bg-black px-5 py-2.5 text-[14px] font-semibold text-[#fbd5e5] transition hover:bg-[#4a1f33] disabled:opacity-50 cursor-pointer"
              >
                {busyAction === 'create' ? 'Saving…' : 'Save to DB'}
              </button>
            </div>
          </form>
        )}

        {/* Live India Highway Corridor Telemetry Map */}
        <CorridorMap
          pins={mapPins}
          selectedId={activeBill?.id || selectedId}
          onSelectPin={(id) => setSelectedId(id)}
        />

        {/* Operate Surface: Predictable 2-Column Console Grid */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left 7 cols: Active Corridor E-Way Bills */}
          <div className="space-y-3 lg:col-span-7">
            <div className="flex items-center justify-between text-[12px] font-semibold uppercase tracking-wider text-black/50">
              <span className="inline-flex items-center gap-1.5">
                <Database className="h-3.5 w-3.5" />
                Active SQLite Corridor Ledger ({bills.length})
              </span>
              <span>Select a consignment to run Autopilot tools</span>
            </div>

            {bills.map((bill) => {
              const isSelected = activeBill?.id === bill.id;
              const riskTone =
                bill.risk_level === 'CRITICAL'
                  ? 'border-[#dc2626]/35 bg-[#dc2626]/10 text-[#991b1b]'
                  : bill.risk_level === 'ELEVATED'
                  ? 'border-[#d97706]/35 bg-[#d97706]/10 text-[#92400e]'
                  : 'border-[#059669]/35 bg-[#059669]/10 text-[#065f46]';

              return (
                <button
                  key={bill.id}
                  type="button"
                  onClick={() => setSelectedId(bill.id)}
                  className={`w-full rounded-2xl border p-5 text-left transition cursor-pointer ${
                    isSelected
                      ? 'border-black bg-white shadow-md'
                      : 'border-black/10 bg-white/70 hover:border-black/30 hover:bg-white'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono-tabular text-[13px] font-bold text-black">
                        #{bill.ewb_number}
                      </span>
                      <span className="rounded-full bg-black/5 px-2.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-black/75">
                        {bill.vehicle_number}
                      </span>
                    </div>
                    <span className={`rounded-full border px-2.5 py-0.5 font-mono-tabular text-[11px] font-semibold ${riskTone}`}>
                      {bill.status.replace(/_/g, ' ')}
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <p className="text-[16px] font-bold text-black">
                        {bill.origin_city} → {bill.destination_city}
                      </p>
                      <p className="mt-0.5 text-[13px] text-black/60">
                        {bill.cargo_description} · {bill.last_fastag_plaza}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono-tabular text-[18px] font-bold text-black">
                        {formatCountdown(bill.remaining_seconds)}
                      </p>
                      <p className="text-[11px] text-black/50">
                        Sec-129 Exposure: ₹{(bill.potential_penalty_inr / 100000).toFixed(1)}L
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right 5 cols: Multi-Module Autopilot Action Desk */}
          <div className="lg:col-span-5">
            {activeBill && (
              <div className="sticky top-8 rounded-3xl bg-[#111111] p-6 text-white shadow-2xl md:p-7">
                <div className="flex items-center justify-between border-b border-white/15 pb-4">
                  <div>
                    <p className="font-mono-tabular text-[11px] uppercase tracking-[0.14em] text-[#fbd5e5]">
                      AUTOPILOT ACTION DESK
                    </p>
                    <h3 className="mt-1 text-[20px] font-bold">
                      EWB #{activeBill.ewb_number}
                    </h3>
                  </div>
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-[#fbd5e5]">
                    <Truck className="h-5 w-5" />
                  </span>
                </div>

                {/* 4 Gap-Closing Operational Tabs */}
                <div className="mt-4 grid grid-cols-4 gap-1.5 rounded-2xl bg-white/[0.06] p-1">
                  {[
                    { id: 'partb' as const, label: 'Part-B', icon: RefreshCw },
                    { id: 'split' as const, label: 'Split', icon: Split },
                    { id: 'radar' as const, label: 'Radar', icon: Radar },
                    { id: 'cewb' as const, label: 'CEWB', icon: PackageCheck },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const active = deskTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setDeskTab(tab.id)}
                        className={`flex items-center justify-center gap-1 rounded-xl py-2 text-[12px] font-semibold transition cursor-pointer ${
                          active ? 'bg-[#fbd5e5] text-[#1f0e17]' : 'text-white/65 hover:text-white'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {/* TAB 1: Part-B Swap & Pre-Expiry Extension */}
                {deskTab === 'partb' && (
                  <>
                    <div className="mt-5 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                      <div className="flex items-center justify-between">
                        <span className="text-[12px] uppercase tracking-wider text-white/60">
                          Expiry Countdown
                        </span>
                        <span className="font-mono-tabular text-[18px] font-bold text-[#fbd5e5]">
                          {formatCountdown(activeBill.remaining_seconds)}
                        </span>
                      </div>
                      <p className="mt-1 text-[12px] text-white/55">
                        Remaining {activeBill.remaining_km} km of {activeBill.distance_km} km · GSTIN {activeBill.supplier_gstin}
                      </p>
                      <div className="mt-3.5 flex gap-2.5">
                        <button
                          type="button"
                          disabled={busyAction === 'extend'}
                          onClick={() => handleExtendValidity(24)}
                          className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[#f2c9de] px-4 py-2.5 text-[13px] font-semibold text-[#1f0e17] transition hover:bg-[#fae0ed] disabled:opacity-50 cursor-pointer"
                        >
                          <Clock className="h-3.5 w-3.5" />
                          {busyAction === 'extend' ? 'Signing…' : 'Auto-Extend +24h'}
                        </button>
                        <button
                          type="button"
                          disabled={busyAction === 'extend'}
                          onClick={() => handleExtendValidity(48)}
                          className="rounded-full border border-white/20 px-4 py-2.5 text-[13px] font-semibold text-white transition hover:border-[#fbd5e5] hover:text-[#fbd5e5] disabled:opacity-50 cursor-pointer"
                        >
                          +48h
                        </button>
                      </div>
                    </div>

                    <form onSubmit={handlePartBSwap} className="mt-5 space-y-3.5">
                      <p className="text-[12px] font-semibold uppercase tracking-wider text-white/60">
                        Mid-Transit Part-B Vehicle Swap
                      </p>
                      <div>
                        <label className="text-[11px] uppercase tracking-wider text-white/45">Replacement Vehicle</label>
                        <input
                          value={newVehicle}
                          onChange={(e) => setNewVehicle(e.target.value)}
                          required
                          className="font-mono-tabular mt-1 w-full rounded-xl border border-white/15 bg-black/60 px-3.5 py-2.5 text-[14px] uppercase text-white outline-none focus:border-[#fbd5e5]"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] uppercase tracking-wider text-white/45">NIC Reason Code</label>
                        <select
                          value={reasonCode}
                          onChange={(e) => setReasonCode(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-white/15 bg-black/80 px-3.5 py-2.5 text-[13px] text-white outline-none focus:border-[#fbd5e5]"
                        >
                          <option value="TRANSHIPMENT_BREAKDOWN">Transhipment — Vehicle Breakdown</option>
                          <option value="HUB_CROSS_DOCK">Hub Cross-Docking Relay</option>
                          <option value="DRIVER_RELAY_SWAP">Scheduled Driver Relay Swap</option>
                          <option value="VEHICLE_ACCIDENT">Emergency Roadside Recovery</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[11px] uppercase tracking-wider text-white/45">Place of Transhipment</label>
                        <input
                          value={placeOfChange}
                          onChange={(e) => setPlaceOfChange(e.target.value)}
                          required
                          className="mt-1 w-full rounded-xl border border-white/15 bg-black/60 px-3.5 py-2.5 text-[13px] text-white outline-none focus:border-[#fbd5e5]"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={busyAction === 'partb'}
                        className="flex w-full items-center justify-center gap-2 rounded-full bg-white px-5 py-3 text-[14px] font-semibold text-black transition hover:bg-[#fbd5e5] disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw className={`h-4 w-4 ${busyAction === 'partb' ? 'animate-spin' : ''}`} />
                        {busyAction === 'partb' ? 'Signing via NIC Vault…' : 'Execute Part-B Swap'}
                      </button>
                    </form>
                  </>
                )}

                {/* TAB 2: Multi-Vehicle Consignment Split */}
                {deskTab === 'split' && (
                  <form onSubmit={handleMultiVehicleSplit} className="mt-5 space-y-3.5">
                    <p className="text-[12px] text-white/65">
                      Split a single Part-A consignment across multiple LCVs at a hub without manual nested NIC JSON payloads.
                    </p>
                    <div>
                      <label className="text-[11px] uppercase tracking-wider text-white/45">Transhipment Hub</label>
                      <input
                        value={splitHub}
                        onChange={(e) => setSplitHub(e.target.value)}
                        required
                        className="mt-1 w-full rounded-xl border border-white/15 bg-black/60 px-3.5 py-2.5 text-[13px] text-white outline-none focus:border-[#fbd5e5]"
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div className="col-span-2">
                        <label className="text-[11px] uppercase tracking-wider text-white/45">Sub-Vehicle 1</label>
                        <input
                          value={splitVeh1}
                          onChange={(e) => setSplitVeh1(e.target.value)}
                          required
                          className="font-mono-tabular mt-1 w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-[13px] uppercase text-white outline-none focus:border-[#fbd5e5]"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] uppercase tracking-wider text-white/45">Units</label>
                        <input
                          type="number"
                          min={1}
                          value={splitQty1}
                          onChange={(e) => setSplitQty1(Number(e.target.value))}
                          className="font-mono-tabular mt-1 w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-[13px] text-white outline-none focus:border-[#fbd5e5]"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div className="col-span-2">
                        <label className="text-[11px] uppercase tracking-wider text-white/45">Sub-Vehicle 2</label>
                        <input
                          value={splitVeh2}
                          onChange={(e) => setSplitVeh2(e.target.value)}
                          required
                          className="font-mono-tabular mt-1 w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-[13px] uppercase text-white outline-none focus:border-[#fbd5e5]"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] uppercase tracking-wider text-white/45">Units</label>
                        <input
                          type="number"
                          min={1}
                          value={splitQty2}
                          onChange={(e) => setSplitQty2(Number(e.target.value))}
                          className="font-mono-tabular mt-1 w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-[13px] text-white outline-none focus:border-[#fbd5e5]"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={busyAction === 'split'}
                      className="flex w-full items-center justify-center gap-2 rounded-full bg-[#f2c9de] px-5 py-3 text-[13px] font-semibold text-[#1f0e17] transition hover:bg-[#fae0ed] disabled:opacity-50 cursor-pointer"
                    >
                      <Split className="h-4 w-4" />
                      {busyAction === 'split' ? 'Syncing Split…' : 'Sync Multi-Vehicle Split'}
                    </button>

                    {activeBillSplits.length > 0 && (
                      <div className="mt-4 space-y-2 border-t border-white/15 pt-3">
                        <p className="text-[11px] uppercase tracking-wider text-white/50">Active Sub-Vehicles in SQLite</p>
                        {activeBillSplits.map((sp) => (
                          <div key={sp.id} className="flex items-center justify-between rounded-xl bg-white/[0.04] px-3 py-2 text-[12px]">
                            <span className="font-mono-tabular text-[#fbd5e5]">{sp.vehicle_number}</span>
                            <span className="text-white/75">{sp.quantity_units} units</span>
                            <span className="font-mono-tabular text-white/45">{sp.nic_sub_ack}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </form>
                )}

                {/* TAB 3: FASTag RFID Mismatch & Counterparty /rejewb Radar */}
                {deskTab === 'radar' && (
                  <div className="mt-5 space-y-5">
                    <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                      <p className="text-[12px] font-semibold uppercase tracking-wider text-[#fbd5e5]">
                        NHAI FASTag RFID vs. Part-B Scanner
                      </p>
                      <p className="mt-1 text-[12px] text-white/60">
                        Detects roadside plate mismatches before GST flying squads flag VAHAN/FASTag discrepancies.
                      </p>
                      <div className="mt-3 space-y-2.5">
                        <input
                          value={scanPlate}
                          onChange={(e) => setScanPlate(e.target.value)}
                          placeholder="HR55AN7720"
                          className="font-mono-tabular w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-[13px] uppercase text-white outline-none focus:border-[#fbd5e5]"
                        />
                        <input
                          value={scanPlaza}
                          onChange={(e) => setScanPlaza(e.target.value)}
                          className="w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-[12px] text-white outline-none focus:border-[#fbd5e5]"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={busyAction === 'fastag'}
                            onClick={() => handleFastagScan(false)}
                            className="flex-1 rounded-full border border-white/20 px-3 py-2 text-[12px] font-semibold text-white transition hover:border-[#fbd5e5] cursor-pointer"
                          >
                            Run RFID Check
                          </button>
                          <button
                            type="button"
                            disabled={busyAction === 'fastag'}
                            onClick={() => handleFastagScan(true)}
                            className="flex-1 rounded-full bg-[#f2c9de] px-3 py-2 text-[12px] font-semibold text-[#1f0e17] transition hover:bg-[#fae0ed] cursor-pointer"
                          >
                            Auto-Reconcile
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                      <p className="text-[12px] font-semibold uppercase tracking-wider text-[#fbd5e5]">
                        Counterparty Rejection Radar (/rejewb)
                      </p>
                      <p className="mt-1 text-[12px] text-white/60">
                        Eliminates the mid-transit blind spot when a buyer rejects an active EWB while the truck is rolling.
                      </p>
                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          disabled={busyAction === 'reject'}
                          onClick={() => handleRejectionRadar('SIMULATE_REJECTION')}
                          className="flex-1 rounded-full border border-[#dc2626]/50 bg-[#dc2626]/15 px-3 py-2 text-[12px] font-semibold text-[#fca5a5] transition hover:bg-[#dc2626]/25 cursor-pointer"
                        >
                          Simulate /rejewb
                        </button>
                        <button
                          type="button"
                          disabled={busyAction === 'reject'}
                          onClick={() => handleRejectionRadar('RESOLVE_REPLACEMENT')}
                          className="flex-1 rounded-full bg-white px-3 py-2 text-[12px] font-semibold text-black transition hover:bg-[#fbd5e5] cursor-pointer"
                        >
                          Issue Replacement
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 4: CEWB Pre-Flight Quarantine & Section 129 Defense Pack */}
                {deskTab === 'cewb' && (
                  <div className="mt-5 space-y-5">
                    <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                      <p className="text-[12px] font-semibold uppercase tracking-wider text-[#fbd5e5]">
                        CEWB Pre-Flight Quarantine Engine
                      </p>
                      <p className="mt-1 text-[12px] text-white/60">
                        Bundles all valid corridor EWBs into one Consolidated E-Way Bill while auto-quarantining expired or rejected bills so one bad bill never breaks the batch.
                      </p>
                      <div className="mt-3 flex gap-2">
                        <input
                          value={cewbVehicle}
                          onChange={(e) => setCewbVehicle(e.target.value)}
                          className="font-mono-tabular w-36 rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-[12px] uppercase text-white outline-none focus:border-[#fbd5e5]"
                        />
                        <button
                          type="button"
                          disabled={busyAction === 'cewb'}
                          onClick={handleGenerateCewb}
                          className="flex-1 rounded-full bg-[#f2c9de] px-3 py-2 text-[12px] font-semibold text-[#1f0e17] transition hover:bg-[#fae0ed] cursor-pointer"
                        >
                          {busyAction === 'cewb' ? 'Validating…' : 'Generate Safe CEWB'}
                        </button>
                      </div>

                      {cewbManifests.length > 0 && (
                        <div className="mt-3 space-y-1.5 border-t border-white/10 pt-3">
                          {cewbManifests.slice(0, 2).map((m) => (
                            <div key={m.id} className="flex items-center justify-between rounded-lg bg-black/50 px-2.5 py-1.5 text-[11px]">
                              <span className="font-mono-tabular text-[#fbd5e5]">{m.cewb_number}</span>
                              <span className="text-[#34d399]">{m.included_ewbs.length} valid</span>
                              <span className="text-[#fbbf24]">{m.quarantined_ewbs.length} quarantined</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                      <p className="text-[12px] font-semibold uppercase tracking-wider text-[#fbd5e5]">
                        Section 129 Tribunal Defense Dossier
                      </p>
                      <p className="mt-1 text-[12px] text-white/60">
                        Exports contemporaneous FASTag logs, NIC Part-B acknowledgements, and SHA-256 hash-chained proof of non-evasion for roadside inspection.
                      </p>
                      <button
                        type="button"
                        disabled={busyAction === 'dossier'}
                        onClick={handleDownloadDefensePack}
                        className="mt-3 flex w-full items-center justify-center gap-2 rounded-full bg-white px-4 py-2.5 text-[13px] font-semibold text-black transition hover:bg-[#fbd5e5] cursor-pointer"
                      >
                        <Download className="h-4 w-4" />
                        {busyAction === 'dossier' ? 'Compiling Proof…' : 'Download Sec-129 Dossier'}
                      </button>
                      {defensePack && (
                        <p className="font-mono-tabular mt-2 text-[11px] text-[#34d399]">
                          Verified head: {defensePack.ledgerIntegrity.headHash} ({defensePack.ledgerIntegrity.checked} logs)
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {/* Recent Synced NIC Acknowledgements */}
                {recentEvents.length > 0 && (
                  <div className="mt-6 border-t border-white/15 pt-4">
                    <p className="mb-2.5 flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-white/50">
                      <FileCheck2 className="h-3.5 w-3.5 text-[#fbd5e5]" />
                      Recent Server-Signed NIC Events
                    </p>
                    <div className="space-y-2">
                      {recentEvents.slice(0, 3).map((ev) => (
                        <div
                          key={ev.id}
                          className="flex items-center justify-between rounded-xl bg-white/[0.04] px-3 py-2 text-[12px]"
                        >
                          <span className="font-mono-tabular text-[#fbd5e5]">{ev.nic_ack_ref}</span>
                          <span className="text-white/70">
                            {ev.event_type === 'PART_B_SWAP'
                              ? `${ev.previous_vehicle} → ${ev.new_vehicle}`
                              : 'Validity Extended'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Enterprise Modules: Vernacular Driver Bot, IRN Gate Guard & NIC 504 Retry Queue */}
        <EnterpriseSuite
          activeBill={activeBill}
          queue={retryQueue}
          rules={alertRules}
          onDataChanged={onDataChanged}
        />

        {/* Enterprise Governance: RBAC Auth, Live SSE, Bulk CSV/ODC, Carrier Scorecards & ERP Webhooks */}
        <EnterpriseGovernance activeBill={activeBill} onDataChanged={onDataChanged} />
      </div>

      {/* Printable QR Driver Roadside Inspection Pass Modal */}
      <DriverPassModal pass={driverPass} onClose={() => setDriverPass(null)} />
    </section>
  );
};
