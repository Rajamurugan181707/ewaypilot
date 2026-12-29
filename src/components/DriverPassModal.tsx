import React from 'react';
import { X, Printer, ShieldCheck, CheckCircle2 } from 'lucide-react';
import type { DriverPass } from '../lib/api';

interface DriverPassModalProps {
  pass: DriverPass | null;
  onClose: () => void;
}

/**
 * Deterministic crisp 15x15 SVG QR-style verification matrix encoded from qrPayload.
 */
function buildQrGrid(seed: string): boolean[][] {
  const size = 15;
  const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  // Standard 3 corner finder patterns (5x5 outer, 3x3 white, 1x1 center)
  const drawFinder = (ox: number, oy: number) => {
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        const edge = r === 0 || r === 4 || c === 0 || c === 4;
        const center = r === 2 && c === 2;
        grid[oy + r][ox + c] = edge || center;
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(size - 5, 0);
  drawFinder(0, size - 5);

  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const inTopLeft = r < 6 && c < 6;
      const inTopRight = r < 6 && c >= size - 6;
      const inBotLeft = r >= size - 6 && c < 6;
      if (inTopLeft || inTopRight || inBotLeft) continue;
      hash = Math.imul(hash ^ (r * 31 + c * 17), 16777619);
      grid[r][c] = (hash & 1) === 1;
    }
  }
  return grid;
}

export const DriverPassModal: React.FC<DriverPassModalProps> = ({ pass, onClose }) => {
  if (!pass) return null;
  const qr = buildQrGrid(pass.qrPayload);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Driver Roadside Inspection Pass"
    >
      <div className="relative w-full max-w-[440px] overflow-hidden rounded-[28px] bg-white text-black shadow-2xl">
        {/* Top Dark Header */}
        <div className="flex items-center justify-between bg-[#111111] px-6 py-5 text-white">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#fbd5e5] text-[#1f0e17]">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div>
              <p className="font-mono-tabular text-[10px] uppercase tracking-[0.16em] text-[#fbd5e5]">
                GST ROADSIDE INSPECTION PASS
              </p>
              <p className="text-[15px] font-bold">{pass.passCode}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close driver pass"
            className="rounded-full bg-white/10 p-1.5 text-white/75 transition hover:bg-white/20 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body with QR Code & Live Part-B Metadata */}
        <div className="p-6">
          <div className="flex items-center justify-between rounded-2xl border border-black/10 bg-[#f6f6f6] p-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-black/50">
                Active Vehicle (Part-B)
              </p>
              <p className="font-mono-tabular mt-0.5 text-2xl font-bold text-black">
                {pass.bill.vehicle_number}
              </p>
              <p className="font-mono-tabular mt-1 text-[11px] text-black/60">
                EWB #{pass.bill.ewb_number}
              </p>
              <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-[#059669]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#065f46]">
                <CheckCircle2 className="h-3 w-3" />
                NIC ACK: {pass.latestAckRef}
              </span>
            </div>

            <div className="rounded-xl border border-black/10 bg-white p-2 shadow-sm">
              <svg viewBox="0 0 150 150" className="h-[108px] w-[108px]">
                <rect width="150" height="150" fill="#ffffff" />
                {qr.map((row, r) =>
                  row.map((on, c) =>
                    on ? <rect key={`${r}-${c}`} x={c * 10} y={r * 10} width="10" height="10" fill="#0d0d0d" /> : null
                  )
                )}
              </svg>
            </div>
          </div>

          <div className="mt-4 space-y-2 text-[13px]">
            <div className="flex justify-between border-b border-black/8 pb-2">
              <span className="text-black/55">Corridor Route</span>
              <span className="font-semibold text-black">
                {pass.bill.origin_city} → {pass.bill.destination_city}
              </span>
            </div>
            <div className="flex justify-between border-b border-black/8 pb-2">
              <span className="text-black/55">Supplier GSTIN</span>
              <span className="font-mono-tabular font-semibold">{pass.bill.supplier_gstin}</span>
            </div>
            <div className="flex justify-between border-b border-black/8 pb-2">
              <span className="text-black/55">SHA-256 Chain Proof</span>
              <span className="font-mono-tabular text-[12px] text-[#065f46]">
                {pass.chainValid ? `VERIFIED (${pass.chainHead || 'OK'})` : 'UNVERIFIED'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-black/55">Gateway Signature</span>
              <span className="font-mono-tabular text-[12px] text-black/75">{pass.verificationSig}</span>
            </div>
          </div>

          <div className="mt-6 flex gap-3">
            <button
              type="button"
              onClick={() => window.print()}
              className="flex flex-1 items-center justify-center gap-2 rounded-full bg-black px-5 py-3 text-[13px] font-semibold text-[#fbd5e5] transition hover:bg-[#4a1f33] cursor-pointer"
            >
              <Printer className="h-4 w-4" />
              Print / Save PDF Pass
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-black/20 px-5 py-3 text-[13px] font-semibold text-black transition hover:border-black cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
