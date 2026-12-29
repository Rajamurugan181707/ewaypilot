import React, { useCallback, useEffect, useRef, useState } from 'react';
import Lenis from 'lenis';
import {
  ShieldCheck,
  ArrowRight,
  Radio,
  Truck,
  Clock,
  Layers,
  FileCheck2,
  MapPin,
  Lock,
  CheckCircle2,
  Compass,
  Activity,
} from 'lucide-react';
import { Preloader } from './components/Preloader';
import { HeroSection } from './components/HeroSection';
import { LiveConsole } from './components/LiveConsole';
import { VantaStage } from './components/VantaStage';
import { GlitterField } from './components/GlitterField';
import { Logo3D } from './components/Logo3D';
import { RoiCalculator } from './components/RoiCalculator';
import {
  fetchEwayBills,
  fetchMetrics,
  fetchSecurityPosture,
  fetchCorridorMap,
  fetchResilienceState,
  joinWaitlist,
  type EwayBill,
  type PartBEvent,
  type MultiVehicleSplit,
  type CewbManifest,
  type MapPin as CorridorMapPin,
  type RetryJob,
  type AlertRule,
  type SecurityPosture,
  type TelemetryMetrics,
} from './lib/api';

const WORKFLOW_STEPS = [
  {
    index: '01',
    eyebrow: 'Telemetry Drift',
    title: 'FASTag & GPS Breakdown Detection',
    desc: 'Continuously compares live toll-plaza timestamps against corridor ETA curves to catch unscheduled halts and transhipment yards within minutes.',
    metric: '140+ NH Plazas',
  },
  {
    index: '02',
    eyebrow: 'Zero-Touch Swap',
    title: 'Autonomous Part-B Vehicle Update',
    desc: 'The moment a relay truck or recovery vehicle is assigned, EWayPilot validates the registration plate and signs the NIC Part-B update server-side.',
    metric: '1.4s Avg Sync',
  },
  {
    index: '03',
    eyebrow: '8-Hour Legal Window',
    title: 'Pre-Expiry Validity Guard',
    desc: 'Calculates remaining kilometers against real-time highway congestion and fires NIC validity extensions automatically inside the statutory 8-hour window.',
    metric: 'Zero Late Filings',
  },
  {
    index: '04',
    eyebrow: 'Cross-Dock Sync',
    title: 'Consolidated Multi-Vehicle Splitting',
    desc: 'When a 32-ft container splits across three regional LCVs at a mother hub, every child E-Way Bill updates in one atomic transaction.',
    metric: 'Atomic Batching',
  },
  {
    index: '05',
    eyebrow: 'Detention Shield',
    title: 'Cryptographic GST Compliance Proof',
    desc: 'Every Part-B mutation and validity extension is chained with SHA-256 audit hashes and pushed straight to the driver for roadside GST inspection.',
    metric: 'Sec-129 Proof',
  },
];

const DETECTION_ENGINES = [
  {
    id: 'fastag',
    tab: 'FASTag Drift',
    headline: 'THE SENTINEL',
    oneliner: 'Detects silent roadside halts before dispatchers even get a phone call.',
    detail: 'Cross-correlates NHAI toll reads with historical lane speed to flag anomalies 4 hours early.',
    stat: '99.4% Recall',
  },
  {
    id: 'partb',
    tab: 'Part-B Swap',
    headline: 'THE RELAY',
    oneliner: 'Swaps broken-down vehicle numbers in NIC Part-B with zero portal logins.',
    detail: 'Validates Indian RTO plate schemas via Zod and signs NIC payloads from our backend key vault.',
    stat: '1.4s Latency',
  },
  {
    id: 'expiry',
    tab: 'Expiry Guard',
    headline: 'THE CLOCKWORK',
    oneliner: 'Never miss the narrow 8-hour pre-expiry extension window again.',
    detail: 'Monitors every active bill down to the second and extends validity before midnight cutoffs.',
    stat: '0% Penalties',
  },
  {
    id: 'crossdock',
    tab: 'Cross-Dock',
    headline: 'THE SPLITTER',
    oneliner: 'Synchronizes consolidated E-Way Bills across multi-vehicle hub transfers.',
    detail: 'Maintains parent-child consignment lineage across every regional transhipment dock.',
    stat: '3x Faster Ops',
  },
  {
    id: 'nicsync',
    tab: 'NIC Sync',
    headline: 'THE GATEWAY',
    oneliner: 'Server-side API key vault with zero credentials ever touching the browser.',
    detail: 'HMAC-signed dispatcher sessions proxy NIC & FASTag endpoints behind Helmet & rate limits.',
    stat: '0 Leaked Keys',
  },
  {
    id: 'audit',
    tab: 'Audit Vault',
    headline: 'THE LEDGER',
    oneliner: 'Tamper-evident SHA-256 hash chain stored in persistent SQLite WAL.',
    detail: 'Every compliance action produces an immutable forensic trail for GST tribunal defense.',
    stat: 'SHA-256 Chained',
  },
];

const CORRIDORS = [
  { code: 'NH-48', name: 'Delhi – Mumbai Industrial Spine', load: '42% Fleet Share' },
  { code: 'NH-44', name: 'Srinagar – Kanyakumari Corridor', load: '24% Fleet Share' },
  { code: 'NH-16', name: 'Kolkata – Chennai East Coast', load: '14% Fleet Share' },
  { code: 'NH-66', name: 'Mumbai – Kochi West Coast', load: '9% Fleet Share' },
  { code: 'NH-27', name: 'Porbandar – Silchar East-West', load: '6% Fleet Share' },
  { code: 'NH-52', name: 'Sangrur – Ankola Central Spine', load: '5% Fleet Share' },
];

export function App() {
  const [preloaderDone, setPreloaderDone] = useState(false);
  const [bills, setBills] = useState<EwayBill[]>([]);
  const [recentEvents, setRecentEvents] = useState<PartBEvent[]>([]);
  const [splits, setSplits] = useState<MultiVehicleSplit[]>([]);
  const [cewbManifests, setCewbManifests] = useState<CewbManifest[]>([]);
  const [mapPins, setMapPins] = useState<CorridorMapPin[]>([]);
  const [retryQueue, setRetryQueue] = useState<RetryJob[]>([]);
  const [alertRules, setAlertRules] = useState<AlertRule[]>([]);
  const [metrics, setMetrics] = useState<TelemetryMetrics | null>(null);
  const [securityPosture, setSecurityPosture] = useState<SecurityPosture | null>(null);
  const [activeEngineIdx, setActiveEngineIdx] = useState(0);
  const [activeCorridorIdx, setActiveCorridorIdx] = useState(0);
  const [waitlistEmail, setWaitlistEmail] = useState('');
  const [waitlistMsg, setWaitlistMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [waitlistBusy, setWaitlistBusy] = useState(false);

  // Scroll-driven Grail state synced via Lenis
  const [pillTheme, setPillTheme] = useState<'hidden' | 'dark' | 'blush' | 'light'>('hidden');
  const [pillAlign, setPillAlign] = useState<'left' | 'center' | 'right'>('left');
  const [ch3Tilt, setCh3Tilt] = useState({ rot: 0, scale: 1 });
  const [ch7Tilt, setCh7Tilt] = useState({ rot: 0, scale: 1 });
  const [inkScale, setInkScale] = useState(0.75);

  const lenisRef = useRef<Lenis | null>(null);
  const ch2Ref = useRef<HTMLElement | null>(null);
  const ch3Ref = useRef<HTMLDivElement | null>(null);
  const ch7Ref = useRef<HTMLDivElement | null>(null);

  const refreshAllData = useCallback(async () => {
    try {
      const [billData, metricData, postureData, mapData, resilienceData] = await Promise.all([
        fetchEwayBills(),
        fetchMetrics(),
        fetchSecurityPosture(),
        fetchCorridorMap(),
        fetchResilienceState(),
      ]);
      setBills(billData.bills);
      setRecentEvents(billData.recentEvents);
      setSplits(billData.splits || []);
      setCewbManifests(billData.cewbManifests || []);
      setMapPins(mapData.pins || []);
      setRetryQueue(resilienceData.queue || []);
      setAlertRules(resilienceData.rules || []);
      setMetrics(metricData);
      setSecurityPosture(postureData);
    } catch {
      // Backend might still be booting in dev
    }
  }, []);

  useEffect(() => {
    refreshAllData();
  }, [refreshAllData]);

  // Live 1-second countdown tick on active bills
  useEffect(() => {
    const id = window.setInterval(() => {
      setBills((prev) =>
        prev.map((b) => ({
          ...b,
          remaining_seconds: Math.max(0, b.remaining_seconds - 1),
        }))
      );
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Rotate active corridor highlight smoothly
  useEffect(() => {
    const id = window.setInterval(() => {
      setActiveCorridorIdx((i) => (i + 1) % CORRIDORS.length);
    }, 3400);
    return () => window.clearInterval(id);
  }, []);

  // Scroll-triggered editorial reveals (IntersectionObserver)
  useEffect(() => {
    const nodes = document.querySelectorAll('.reveal-up, .hairline-draw');
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
          }
        });
      },
      { threshold: 0.14 }
    );
    nodes.forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, []);

  // Lenis smooth scroll + Grail scroll-linked page transformations
  useEffect(() => {
    const lenis = new Lenis({
      duration: 1.25,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
    });
    lenisRef.current = lenis;

    const handleScroll = () => {
      const y = window.scrollY;
      const vh = window.innerHeight || 800;

      // Adaptive bottom floating pill theme & horizontal travel
      if (y < vh * 0.65) {
        setPillTheme('hidden');
      } else if (y < vh * 1.9) {
        setPillTheme('dark');
        setPillAlign('left');
      } else if (y < vh * 3.0) {
        setPillTheme('blush');
        setPillAlign('center');
      } else if (y < vh * 5.2) {
        setPillTheme('light');
        setPillAlign('right');
      } else {
        setPillTheme('dark');
        setPillAlign('center');
      }

      // Chapter 02 radial ink-bleed expansion
      if (ch2Ref.current) {
        const rect = ch2Ref.current.getBoundingClientRect();
        const p = Math.min(1, Math.max(0, (vh - rect.top) / (vh * 0.95)));
        setInkScale(0.62 + p * 0.48);
      }

      // Chapter 03 physical paper-card peel (rotates up to 5.5deg & scales to 0.90 on exit)
      if (ch3Ref.current) {
        const rect = ch3Ref.current.getBoundingClientRect();
        const exitProgress = Math.min(1, Math.max(0, (-rect.bottom + vh * 0.95) / (vh * 0.85)));
        setCh3Tilt({ rot: exitProgress * 4.5, scale: 1 - exitProgress * 0.08 });
      }

      // Chapter 07 physical paper-card peel into Chapter 08 footer
      if (ch7Ref.current) {
        const rect = ch7Ref.current.getBoundingClientRect();
        const exitProgress = Math.min(1, Math.max(0, (-rect.bottom + vh * 0.95) / (vh * 0.85)));
        setCh7Tilt({ rot: exitProgress * 5.0, scale: 1 - exitProgress * 0.09 });
      }
    };

    lenis.on('scroll', handleScroll);

    let rafId = 0;
    function raf(time: number) {
      lenis.raf(time);
      rafId = requestAnimationFrame(raf);
    }
    rafId = requestAnimationFrame(raf);
    handleScroll();

    return () => {
      cancelAnimationFrame(rafId);
      lenis.destroy();
    };
  }, []);

  const scrollToId = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (lenisRef.current) {
      lenisRef.current.scrollTo(el, { offset: 0, duration: 1.4 });
    } else {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  async function handleWaitlistSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!waitlistEmail.trim()) return;
    setWaitlistBusy(true);
    setWaitlistMsg(null);
    try {
      const res = await joinWaitlist(waitlistEmail);
      setWaitlistMsg({ type: 'ok', text: res.message });
      setWaitlistEmail('');
      refreshAllData();
    } catch (err) {
      setWaitlistMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to register right now',
      });
    } finally {
      setWaitlistBusy(false);
    }
  }

  // Shortest live countdown for Chapter 02 giant background timer
  const urgentBill = bills[0];
  const timerSec = urgentBill ? urgentBill.remaining_seconds : 6138;
  const hh = String(Math.floor(timerSec / 3600)).padStart(2, '0');
  const mm = String(Math.floor((timerSec % 3600) / 60)).padStart(2, '0');
  const ss = String(timerSec % 60).padStart(2, '0');

  const activeEngine = DETECTION_ENGINES[activeEngineIdx];
  const activeCorridor = CORRIDORS[activeCorridorIdx];

  return (
    <div className="relative bg-black text-white">
      {!preloaderDone && <Preloader onComplete={() => setPreloaderDone(true)} />}

      {/* ====================================================================
          HERO SECTION (Vanta.js FOG + 3D Orbiting E-Way Bill Cards)
         ==================================================================== */}
      <HeroSection
        bills={bills}
        onJumpConsole={() => scrollToId('console')}
        onJumpWaitlist={() => scrollToId('early-access')}
      />

      {/* ====================================================================
          CHAPTER 01 — ABOUT PROBLEM (Pure Obsidian + 42.4vw Indented Editorial Copy)
         ==================================================================== */}
      <section className="relative flex min-h-screen w-full flex-col justify-between overflow-hidden bg-black px-6 py-24 text-white md:px-10">
        <GlitterField density={160} className="opacity-65" />
        <div className="mx-auto flex w-full max-w-[1360px] items-center justify-between text-white/75">
          <span className="colontitle">About Problem</span>
          <span className="colontitle">Chapter 01</span>
        </div>

        <div className="mx-auto my-auto w-full max-w-[1360px] py-16">
          <p className="reveal-up mb-6 text-[13px] font-medium uppercase tracking-[0.08em] text-white/50">
            GST Section 129 · Roadside Detention Reality
          </p>
          <h2
            className="font-editorial reveal-up max-w-[1180px] text-white"
            style={{ fontSize: 'clamp(42px, 6.4vw, 96px)' }}
          >
            TRUCKS BREAK DOWN AT 2 AM.
            <br />
            YOUR E-WAY BILL EXPIRES AT DAWN.
          </h2>

          {/* Signature Grail 42.4vw indented editorial body paragraph */}
          <div className="reveal-up mt-12 md:ml-[42%]">
            <p className="max-w-[440px] text-[16px] leading-[1.45] text-[#b8b8b8]">
              When a highway rig swaps axles in a dark transhipment yard or stalls in monsoon traffic, nobody logs into the NIC portal in time. A single expired E-Way Bill or stale Part-B vehicle number triggers instant GST squad detention—and penalties up to 200% of tax payable.
            </p>
          </div>
        </div>

        <div className="mx-auto w-full max-w-[1360px]">
          <div className="hairline-dark hairline-draw" />
        </div>
      </section>

      {/* ====================================================================
          CHAPTER 02 — EXPIRY COUNTDOWN (Grail Radial Ink-Bleed Blush Transition)
         ==================================================================== */}
      <section
        ref={ch2Ref}
        className="relative flex min-h-screen w-full flex-col justify-between overflow-hidden px-6 py-20 text-[#4a1f33] md:px-10"
        style={{ backgroundColor: '#000000' }}
      >
        {/* Scroll-expanding radial ink-bleed flood */}
        <div
          aria-hidden="true"
          className="ink-bleed-surface pointer-events-none absolute inset-0 transition-transform duration-300"
          style={{
            transform: `scale(${inkScale})`,
            borderRadius: inkScale < 1.02 ? '36px' : '0px',
          }}
        />

        {/* Edge-to-edge 24vw Background Live Timer */}
        <div
          aria-hidden="true"
          className="font-editorial font-mono-tabular pointer-events-none absolute inset-0 flex items-center justify-center select-none text-[#e7a9c8]"
          style={{ fontSize: 'clamp(76px, 21vw, 310px)', lineHeight: 0.9 }}
        >
          {hh}:{mm}:{ss}
        </div>

        <div className="relative z-10 mx-auto flex w-full max-w-[1360px] items-center justify-between text-[#4a1f33]">
          <span className="colontitle">About Expiry Window</span>
          <span className="colontitle">Chapter 02</span>
        </div>

        <div className="relative z-10 mx-auto my-12 flex w-full max-w-[1360px] flex-col items-center text-center">
          <h2
            className="font-editorial text-[#4a1f33]"
            style={{ fontSize: 'clamp(42px, 6.2vw, 92px)' }}
          >
            DISPATCHED. CLOCK&apos;S RUNNING.
          </h2>

          {/* Centered 3D-Angled Live Mobile Monitor Card */}
          <div
            className="mt-10 w-full max-w-[360px] rounded-[36px] border-[6px] border-[#1f0e17] bg-[#f3f3f3] p-6 text-left text-black shadow-[0_40px_90px_rgba(74,31,51,0.35)]"
            style={{ transform: 'perspective(1100px) rotateX(6deg) rotateY(-4deg)' }}
          >
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-black/50">
              <span>EWayPilot Watchdog</span>
              <span className="inline-flex items-center gap-1 text-[#059669]">
                <Radio className="h-3 w-3 animate-pulse" />
                ARMED
              </span>
            </div>
            <p className="font-mono-tabular mt-4 text-[12px] text-black/55">
              EWB #{urgentBill?.ewb_number || '381492760412'}
            </p>
            <p className="mt-1 text-[20px] font-bold leading-tight">
              {urgentBill ? `${urgentBill.origin_city} → ${urgentBill.destination_city}` : 'Pune, MH → Gurugram, HR'}
            </p>
            <div className="mt-4 rounded-2xl bg-[#1a1018] p-4 text-white">
              <p className="text-[11px] uppercase tracking-wider text-[#fbd5e5]">
                Auto-Extend Triggers In
              </p>
              <p className="font-mono-tabular mt-1 text-3xl font-bold text-white">
                {hh}:{mm}:{ss}
              </p>
              <p className="mt-1.5 text-[12px] text-white/60">
                Vehicle {urgentBill?.vehicle_number || 'MH12TR8842'} · NIC 8-Hr Window
              </p>
            </div>
          </div>
        </div>

        <div className="relative z-10 mx-auto w-full max-w-[1360px]">
          <div className="hairline-plum mb-6" />
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <p className="text-[18px] font-bold leading-[1.2] text-[#4a1f33]">
              Statutory 8-hour extension windows never wait for morning shift handovers.
            </p>
            <p className="max-w-[440px] text-[16px] leading-[1.35] text-[#4a1f33]/85 md:justify-self-end">
              EWayPilot tracks live FASTag plaza clearances against remaining distance. When traffic drift threatens expiry, it signs and files the extension automatically—before the truck reaches the next GST checkpost.
            </p>
          </div>
        </div>
      </section>

      {/* ====================================================================
          CHAPTER 03 — AUTONOMOUS WORKFLOW (Tilting #f6f6f6 Paper Card + 01–05 Rows)
         ==================================================================== */}
      <div className="bg-black px-3 py-6 md:px-6">
        <div
          ref={ch3Ref}
          className="editorial-paper-card mx-auto max-w-[1400px] px-6 py-20 md:px-12 md:py-24"
          style={{
            transform: `rotate(${ch3Tilt.rot}deg) scale(${ch3Tilt.scale})`,
          }}
        >
          <div className="flex items-center justify-between text-black/65">
            <span className="colontitle">Autonomous Workflow</span>
            <span className="colontitle">Chapter 03</span>
          </div>

          <div className="mt-12 max-w-[960px]">
            <h2
              className="font-editorial text-black"
              style={{ fontSize: 'clamp(40px, 6vw, 88px)' }}
            >
              IT STARTS AS ONE DISPATCH.
              <br />
              HIGHWAYS NEVER STAY THAT SIMPLE.
            </h2>
            <p className="mt-6 max-w-[471px] text-[16px] leading-[1.38] text-black/65">
              Five deterministic compliance engines run continuously in software—zero hardware dongles, zero manual portal entry.
            </p>
          </div>

          {/* Grail 5-Row Editorial List (01–05) */}
          <div className="mt-16">
            {WORKFLOW_STEPS.map((step) => (
              <div key={step.index} className="group border-t border-black/12 py-8 transition-colors hover:bg-black/[0.02]">
                <div className="grid grid-cols-1 items-center gap-6 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
                  {/* Left column */}
                  <div className="flex items-baseline gap-5">
                    <span className="font-mono-tabular text-[13px] font-semibold text-black/40">
                      {step.index}
                    </span>
                    <div>
                      <p className="text-[12px] font-semibold uppercase tracking-wider text-black/45">
                        {step.eyebrow}
                      </p>
                      <h3 className="mt-1 text-[20px] font-bold leading-[1.15] text-black">
                        {step.title}
                      </h3>
                    </div>
                  </div>

                  {/* Center visual artifact pill (mirroring Grail's 201x133 photo slot) */}
                  <div className="flex h-[96px] w-full items-center justify-center rounded-2xl bg-[#111111] px-6 text-[#fbd5e5] transition-transform duration-500 group-hover:scale-[1.03] md:w-[210px]">
                    <div className="text-center">
                      <Layers className="mx-auto h-5 w-5 text-[#fbd5e5]" />
                      <p className="font-mono-tabular mt-2 text-[12px] font-semibold tracking-wider uppercase text-white">
                        {step.metric}
                      </p>
                    </div>
                  </div>

                  {/* Right column */}
                  <p className="text-[15px] leading-[1.45] text-black/65 md:pl-6">
                    {step.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
          {/* Market Gap Matrix — Why Existing Tools Leave Fleets Exposed */}
          <div className="mt-16 rounded-3xl border border-black/12 bg-white p-6 md:p-8">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-black/10 pb-5">
              <div>
                <p className="font-mono-tabular text-[11px] font-semibold uppercase tracking-[0.14em] text-[#4a1f33]">
                  COMPETITIVE GAP ANALYSIS
                </p>
                <h3 className="mt-1 text-[22px] font-bold tracking-tight text-black">
                  Why Tax Suites &amp; GPS Trackers Still Miss Roadside Detention
                </h3>
              </div>
              <span className="text-[12px] font-medium text-black/55">
                Bridging the ERP-to-Highway execution gap
              </span>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-[13px]">
                <thead>
                  <tr className="border-b border-black/10 text-[11px] uppercase tracking-wider text-black/50">
                    <th className="py-3 pr-4">Real-World Failure Point</th>
                    <th className="py-3 px-4">Legacy Tax Suites (ClearTax / Masters / IRIS)</th>
                    <th className="py-3 px-4">Fleet GPS Tools (WheelsEye / TMS)</th>
                    <th className="py-3 pl-4 text-[#4a1f33]">EWayPilot Autopilot</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/8">
                  {[
                    ['Catch-22 Extend + Part-B Sequencing', 'Manual retry on HTTP 400', 'No NIC extension logic', 'Atomic Extend → Part-B Sequencer'],
                    ['FASTag RFID vs. Part-B Mismatch', 'No live toll telematics', 'Tracks truck, not NIC Part-B', 'Live NHAI RFID Auto-Reconcile'],
                    ['Mid-Transit Counterparty /rejewb', 'Passive dashboard log only', 'No GST rejection visibility', 'Instant Radar + 1-Click Replacement'],
                    ['CEWB "One Invalid Destroys All"', 'Entire bulk upload fails', 'Not supported', 'Pre-Flight Quarantine + Safe CEWB'],
                    ['Multi-Vehicle Hub Transhipment', 'Complex nested JSON errors', 'No Part-A split lineage', 'SQLite Multi-LCV Split Sync'],
                    ['Section 129 Tribunal Proof', 'Static invoice PDF only', 'Unverified GPS pings', 'SHA-256 Chained Defense Dossier'],
                  ].map(([gap, tax, fleet, ewp]) => (
                    <tr key={gap}>
                      <td className="py-3.5 pr-4 font-semibold text-black">{gap}</td>
                      <td className="py-3.5 px-4 text-black/55">{tax}</td>
                      <td className="py-3.5 px-4 text-black/55">{fleet}</td>
                      <td className="py-3.5 pl-4 font-semibold text-[#065f46]">{ewp}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* ====================================================================
          CHAPTER 04 — LIVE COMMAND CONSOLE (Real SQLite DB + Secure API Vault)
         ==================================================================== */}
      <LiveConsole
        bills={bills}
        recentEvents={recentEvents}
        splits={splits}
        cewbManifests={cewbManifests}
        mapPins={mapPins}
        retryQueue={retryQueue}
        alertRules={alertRules}
        securityPosture={securityPosture}
        onDataChanged={refreshAllData}
      />

      {/* ====================================================================
          CHAPTER 05 — SIX DETECTION ENGINES (Grail Sticky Dark Stage + Vanta NET)
         ==================================================================== */}
      <section className="relative flex min-h-screen w-full flex-col justify-between overflow-hidden bg-[#010101] px-6 py-20 text-white md:px-10">
        <VantaStage variant="dark-net" className="opacity-55" />
        <GlitterField density={180} className="opacity-70" />

        <div className="relative z-10 mx-auto flex w-full max-w-[1360px] items-center justify-between text-white/75">
          <span className="colontitle">Six Engines</span>
          <span className="colontitle">Chapter 05</span>
        </div>

        {/* Top Bar: One-liner left | ( 1 ) counter right */}
        <div className="relative z-10 mx-auto mt-10 flex w-full max-w-[1360px] flex-wrap items-center justify-between gap-4">
          <p className="max-w-[440px] text-[18px] font-bold leading-[1.2] text-white">
            {activeEngine.oneliner}
          </p>
          <span className="font-editorial text-4xl text-[#fbd5e5] md:text-5xl">
            ( {activeEngineIdx + 1} )
          </span>
        </div>

        {/* Centerpiece Layered Editorial Title + Telemetry Artifact */}
        <div className="relative z-10 mx-auto my-12 flex w-full max-w-[1360px] flex-col items-center justify-center py-8 text-center">
          <p className="font-editorial select-none text-white/95" style={{ fontSize: 'clamp(52px, 12vw, 176px)' }}>
            {activeEngine.headline}
          </p>
          <div className="mt-6 max-w-[520px] rounded-2xl border border-[#fbd5e5]/25 bg-black/70 px-6 py-4 backdrop-blur-md">
            <p className="text-[15px] leading-relaxed text-white/80">{activeEngine.detail}</p>
            <p className="font-mono-tabular mt-2.5 text-[12px] font-semibold uppercase tracking-[0.14em] text-[#fbd5e5]">
              BENCHMARK · {activeEngine.stat}
            </p>
          </div>
        </div>

        {/* Bottom Bar: SIX ENGINES. ONE AUTOPILOT. + 6 Pill Tabs */}
        <div className="relative z-10 mx-auto w-full max-w-[1360px]">
          <div className="hairline-dark mb-6" />
          <div className="flex flex-wrap items-center justify-between gap-6">
            <p className="font-editorial text-2xl tracking-wide text-white/90 md:text-3xl">
              SIX ENGINES. ZERO DETENTION.
            </p>
            <div className="flex flex-wrap gap-2">
              {DETECTION_ENGINES.map((eng, idx) => {
                const active = idx === activeEngineIdx;
                return (
                  <button
                    key={eng.id}
                    type="button"
                    onClick={() => setActiveEngineIdx(idx)}
                    className={`rounded-full px-4 py-2 text-[13px] font-semibold transition cursor-pointer ${
                      active
                        ? 'bg-[#fbd5e5] text-black'
                        : 'border border-white/20 bg-white/5 text-white/80 hover:border-[#fbd5e5]/60 hover:text-white'
                    }`}
                  >
                    {eng.tab}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* ====================================================================
          CHAPTER 06 — LIVE TELEMETRY COLUMNS (Database-Driven Stats Stage)
         ==================================================================== */}
      <section className="relative flex min-h-[88vh] w-full flex-col justify-between bg-[#060606] px-6 py-24 text-white md:px-10">
        <div className="mx-auto flex w-full max-w-[1360px] items-center justify-between text-white/75">
          <span className="colontitle">Live Telemetry</span>
          <span className="colontitle">Chapter 06</span>
        </div>

        <div className="mx-auto mt-12 w-full max-w-[1360px]">
          <h2
            className="font-editorial text-white"
            style={{ fontSize: 'clamp(40px, 5.8vw, 86px)' }}
          >
            EVERY MILE LANDS COMPLIANT.
          </h2>
          <p className="mt-4 max-w-[440px] text-[14px] leading-relaxed text-white/55">
            Live aggregates computed directly from our SQLite ledger and SHA-256 compliance audit chain.
          </p>

          {/* 4 Vertical Column Blobs (mirroring Grail Chapter 06 stats columns) */}
          <div className="mt-14 grid grid-cols-2 gap-4 md:grid-cols-4 md:gap-6">
            {[
              {
                label: 'Penalties Shielded',
                value: `₹${metrics?.penaltiesShieldedLakhs ?? 95.0}L`,
                fillPct: 86,
                accent: '#fbd5e5',
                icon: ShieldCheck,
              },
              {
                label: 'Part-B Syncs',
                value: String(metrics?.partBUpdatesSynced ?? 11),
                fillPct: 72,
                accent: '#f5b800',
                icon: Truck,
              },
              {
                label: 'Avg NIC Response',
                value: `${metrics?.avgDispatchSeconds ?? 1.4}s`,
                fillPct: 64,
                accent: '#a8e4ff',
                icon: Activity,
              },
              {
                label: 'Audit Chain Logs',
                value: String(metrics?.auditEntries ?? 4),
                fillPct: 78,
                accent: '#34d399',
                icon: FileCheck2,
              },
            ].map((col) => {
              const Icon = col.icon;
              return (
                <div
                  key={col.label}
                  className="relative flex h-[320px] flex-col justify-between overflow-hidden rounded-3xl border border-white/12 bg-black p-5"
                >
                  <div className="relative z-10 flex items-center justify-between">
                    <span className="text-[13px] font-medium text-white/70">{col.label}</span>
                    <Icon className="h-4 w-4 text-white/50" />
                  </div>
                  <p className="font-mono-tabular relative z-10 text-3xl font-bold text-white md:text-4xl">
                    {col.value}
                  </p>

                  {/* Stacked graphic pill blobs */}
                  <div className="relative z-10 mt-auto flex flex-col gap-2 pt-6">
                    {[0.92, 0.78, 0.64].map((w, i) => (
                      <div
                        key={i}
                        className="h-7 rounded-full transition-all duration-700"
                        style={{
                          width: `${Math.min(100, col.fillPct * w)}%`,
                          backgroundColor: col.accent,
                          opacity: 0.25 + i * 0.28,
                        }}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Interactive Section 129 GST Penalty Savings & ROI Calculator */}
          <RoiCalculator />
        </div>
      </section>

      {/* ====================================================================
          CHAPTER 07 — CORRIDOR NETWORK (Tilting #f6f6f6 Card + Rotating Wheel)
         ==================================================================== */}
      <div className="bg-black px-3 py-6 md:px-6">
        <div
          ref={ch7Ref}
          className="editorial-paper-card relative mx-auto max-w-[1400px] overflow-hidden px-6 py-20 md:px-12 md:py-24"
          style={{
            transform: `rotate(${ch7Tilt.rot}deg) scale(${ch7Tilt.scale})`,
          }}
        >
          <div className="flex items-center justify-between text-black/65">
            <span className="colontitle">Corridor Network</span>
            <span className="colontitle">Chapter 07</span>
          </div>

          {/* Rotating Radial Corridor Crest Wheel */}
          <div className="relative mx-auto mt-10 flex h-[280px] max-w-[680px] items-center justify-center overflow-hidden">
            <div className="corridor-wheel-spin relative flex h-[420px] w-[420px] items-center justify-center rounded-full border border-dashed border-black/20">
              {CORRIDORS.map((c, idx) => {
                const angle = (idx / CORRIDORS.length) * 360;
                return (
                  <div
                    key={c.code}
                    className="absolute flex h-16 w-16 flex-col items-center justify-center rounded-2xl border border-black/15 bg-white shadow-sm"
                    style={{
                      transform: `rotate(${angle}deg) translate(185px) rotate(-${angle}deg)`,
                    }}
                  >
                    <Compass className="h-4 w-4 text-[#4a1f33]" />
                    <span className="font-mono-tabular mt-0.5 text-[11px] font-bold text-black">
                      {c.code}
                    </span>
                  </div>
                );
              })}
            </div>
            {/* Dual-blur horizon fade into #f6f6f6 (Grail signature) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-36"
              style={{
                background: 'linear-gradient(180deg, rgba(246,246,246,0) 0%, #f6f6f6 82%)',
              }}
            />
          </div>

          {/* Below Horizon Corridor Readout */}
          <div className="relative z-10 mx-auto max-w-[820px] text-center">
            <p className="font-mono-tabular inline-flex items-center gap-1.5 rounded-full bg-black/5 px-3.5 py-1 text-[12px] font-semibold text-[#4a1f33]">
              <MapPin className="h-3.5 w-3.5" />
              {activeCorridor.code} · {activeCorridor.name} ({activeCorridor.load})
            </p>
            <h2
              className="font-editorial mt-5 text-black"
              style={{ fontSize: 'clamp(38px, 5.4vw, 80px)' }}
            >
              PICK YOUR CORRIDORS.
              <br />
              WE GUARD EVERY CHECKPOST.
            </h2>
            <p className="mx-auto mt-5 max-w-[460px] text-[15px] leading-relaxed text-black/65">
              Connect your TMS or ERP in under ten minutes. EWayPilot maps every active GSTIN lane across India&apos;s Golden Quadrilateral and North-South freight spines.
            </p>
          </div>
        </div>
      </div>

      {/* ====================================================================
          CHAPTER 08 — GET IN EARLY / FOOTER (Oversized Serif Email Input + Waitlist DB)
         ==================================================================== */}
      <footer
        id="early-access"
        className="relative flex min-h-screen w-full flex-col justify-between overflow-hidden bg-black px-6 pt-24 pb-10 text-white md:px-10"
      >
        <VantaStage variant="hero-fog" className="opacity-40" />
        <GlitterField density={260} className="opacity-85" />

        <div className="relative z-10 mx-auto flex w-full max-w-[1360px] items-center justify-between text-white/75">
          <span className="colontitle">Get In Early</span>
          <span className="colontitle">Chapter 08</span>
        </div>

        <div className="relative z-10 mx-auto my-16 flex w-full max-w-[980px] flex-col items-center text-center">
          {/* Centerpiece 3D Metallic Shield Logo Tile */}
          <div className="flex h-28 w-28 items-center justify-center rounded-[30px] border border-[#fbd5e5]/30 bg-black/70 shadow-[0_20px_60px_rgba(251,213,229,0.28)] backdrop-blur-md md:h-32 md:w-32">
            <Logo3D size={112} />
          </div>

          <p className="mt-7 text-[20px] font-bold text-white">
            Stop firefighting checkposts. Automate Part-B.
          </p>
          <p className="mt-2 max-w-[360px] text-[15px] leading-relaxed text-[#b8b8b8]">
            Join fleets and 3PL operators running zero-detention E-Way Bill compliance on EWayPilot.
          </p>

          {/* Oversized Grail Editorial Serif Bottom-Bordered Input */}
          <form onSubmit={handleWaitlistSubmit} className="mt-12 w-full">
            <div className="relative flex items-center gap-4">
              <input
                type="email"
                required
                value={waitlistEmail}
                onChange={(e) => setWaitlistEmail(e.target.value)}
                placeholder="YOUR WORK EMAIL"
                aria-label="Work email for early access"
                className="editorial-input w-full py-3 text-center"
                style={{ fontSize: 'clamp(30px, 5.6vw, 78px)' }}
              />
              <button
                type="submit"
                disabled={waitlistBusy}
                aria-label="Submit early access email"
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#fbd5e5] text-[#22121b] transition hover:scale-105 hover:bg-white disabled:opacity-50 cursor-pointer"
              >
                <ArrowRight className="h-6 w-6" />
              </button>
            </div>
          </form>

          {waitlistMsg ? (
            <p
              className={`mt-5 inline-flex items-center gap-2 text-[14px] font-medium ${
                waitlistMsg.type === 'ok' ? 'text-[#34d399]' : 'text-[#f87171]'
              }`}
            >
              {waitlistMsg.type === 'ok' && <CheckCircle2 className="h-4 w-4" />}
              {waitlistMsg.text}
            </p>
          ) : (
            <p className="mt-5 text-[13px] text-white/50">
              Early access · Persisted in SQLite · Rate-limited &amp; zero spam
            </p>
          )}
        </div>

        {/* 3-Column Grail Footer */}
        <div className="relative z-10 mx-auto w-full max-w-[1360px] border-t border-white/15 pt-7">
          <div className="grid grid-cols-1 items-center gap-4 text-[13px] text-white/60 md:grid-cols-3">
            <div className="flex items-center gap-5">
              <span>© {new Date().getFullYear()} EWayPilot Inc.</span>
              <span className="inline-flex items-center gap-1 text-[#fbd5e5]">
                <Lock className="h-3.5 w-3.5" />
                Zero-Trust API Vault
              </span>
            </div>
            <div className="text-left md:text-center">
              <span className="font-editorial text-xl tracking-wider text-[#fbd5e5]">EWAYPILOT</span>
              <span className="ml-2 text-white/45">Freight Never Stops</span>
            </div>
            <div className="flex items-center gap-5 md:justify-end">
              <button
                type="button"
                onClick={() => scrollToId('console')}
                className="transition hover:text-[#fbd5e5] cursor-pointer"
              >
                Live Console
              </button>
              <button
                type="button"
                onClick={() => scrollToId('hero')}
                className="transition hover:text-[#fbd5e5] cursor-pointer"
              >
                Back to Top
              </button>
            </div>
          </div>
        </div>
      </footer>

      {/* ====================================================================
          ADAPTIVE FLOATING BOTTOM PILL (Grail _waitPill — slides & morphs theme)
         ==================================================================== */}
      <div
        className={`pointer-events-none fixed inset-x-6 bottom-6 z-40 flex transition-opacity duration-500 ${
          pillTheme === 'hidden' ? 'opacity-0' : 'opacity-100'
        } ${
          pillAlign === 'left'
            ? 'justify-start'
            : pillAlign === 'center'
            ? 'justify-center'
            : 'justify-end'
        }`}
      >
        <div
          className={`wait-pill pointer-events-auto flex items-center gap-3 border shadow-2xl ${
            pillTheme === 'blush'
              ? 'border-white/35 bg-[#4a1f33]/35 text-[#4a1f33]'
              : pillTheme === 'light'
              ? 'border-black/15 bg-white text-[#4a1f33]'
              : 'border-white/15 bg-[#181818]/80 text-white'
          }`}
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#fbd5e5] text-[#22121b]">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <button
            type="button"
            onClick={() => scrollToId('console')}
            className="text-[13px] font-semibold opacity-85 transition hover:opacity-100 cursor-pointer"
          >
            Console
          </button>
          <button
            type="button"
            onClick={() => scrollToId('early-access')}
            className={`rounded-full px-4 py-2 text-[13px] font-semibold transition cursor-pointer ${
              pillTheme === 'light'
                ? 'bg-[#f4f1ec] text-[#4a1f33] hover:bg-[#fbd5e5]'
                : 'bg-[#f2c9de] text-[#1f0e17] hover:bg-[#fae0ed]'
            }`}
          >
            Deploy Pilot
          </button>
        </div>
      </div>
    </div>
  );
}

export default App;
