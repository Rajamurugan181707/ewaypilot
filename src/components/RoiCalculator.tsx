import React, { useState } from 'react';
import { Calculator, ShieldCheck } from 'lucide-react';

export const RoiCalculator: React.FC = () => {
  const [monthlyShipments, setMonthlyShipments] = useState(450);
  const [avgCargoLakhs, setAvgCargoLakhs] = useState(28);
  const [incidentRatePct, setIncidentRatePct] = useState(2.5);

  // Realistic CGST Sec-129 exposure: 18% GST x 200% penalty = 36% of cargo value,
  // plus average Rs 45,000 truck detention & demurrage delay cost per incident.
  const annualIncidents = Math.round((monthlyShipments * 12 * incidentRatePct) / 100);
  const penaltyPerIncidentLakhs = avgCargoLakhs * 0.36;
  const detentionDelayLakhs = 0.45;
  const annualSavingsLakhs = annualIncidents * (penaltyPerIncidentLakhs + detentionDelayLakhs);
  const annualSavingsCrores = (annualSavingsLakhs / 100).toFixed(2);

  return (
    <div className="mt-14 rounded-3xl border border-white/12 bg-[#0d0d0f] p-6 text-white md:p-9">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/12 pb-5">
        <div>
          <p className="font-mono-tabular inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#fbd5e5]">
            <Calculator className="h-3.5 w-3.5" />
            SECTION 129 ROI &amp; DETENTION SAVINGS CALCULATOR
          </p>
          <h3 className="mt-1 text-[22px] font-bold">
            Estimate Your Annual GST Detention Exposure
          </h3>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#fbd5e5]/15 px-3.5 py-1 font-mono-tabular text-[12px] text-[#fbd5e5]">
          <ShieldCheck className="h-3.5 w-3.5" />
          CGST Sec-129 (200% Tax Penalty Model)
        </span>
      </div>

      <div className="mt-6 grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-7">
          <div>
            <div className="flex justify-between text-[13px]">
              <span className="text-white/70">Monthly E-Way Bill Dispatches</span>
              <span className="font-mono-tabular font-bold text-[#fbd5e5]">{monthlyShipments} / mo</span>
            </div>
            <input
              type="range"
              min={50}
              max={3000}
              step={50}
              value={monthlyShipments}
              onChange={(e) => setMonthlyShipments(Number(e.target.value))}
              className="mt-2 w-full accent-[#fbd5e5]"
            />
          </div>

          <div>
            <div className="flex justify-between text-[13px]">
              <span className="text-white/70">Average Consignment Value</span>
              <span className="font-mono-tabular font-bold text-[#fbd5e5]">₹{avgCargoLakhs} Lakhs</span>
            </div>
            <input
              type="range"
              min={5}
              max={150}
              step={5}
              value={avgCargoLakhs}
              onChange={(e) => setAvgCargoLakhs(Number(e.target.value))}
              className="mt-2 w-full accent-[#fbd5e5]"
            />
          </div>

          <div>
            <div className="flex justify-between text-[13px]">
              <span className="text-white/70">Mid-Transit Breakdown / Expiry Rate</span>
              <span className="font-mono-tabular font-bold text-[#fbd5e5]">{incidentRatePct.toFixed(1)}%</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={8}
              step={0.5}
              value={incidentRatePct}
              onChange={(e) => setIncidentRatePct(Number(e.target.value))}
              className="mt-2 w-full accent-[#fbd5e5]"
            />
          </div>
        </div>

        <div className="rounded-2xl border border-[#fbd5e5]/25 bg-black p-6 lg:col-span-5">
          <p className="text-[12px] uppercase tracking-wider text-white/55">
            Projected Annual Detention Shield
          </p>
          <p className="font-editorial mt-2 text-5xl text-[#fbd5e5] md:text-6xl">
            ₹{annualSavingsCrores} CR
          </p>
          <p className="font-mono-tabular mt-2 text-[13px] text-white/75">
            ≈ ₹{Math.round(annualSavingsLakhs).toLocaleString('en-IN')} Lakhs / year across {annualIncidents} rescued transits
          </p>
          <p className="mt-3 text-[12px] leading-relaxed text-white/50">
            Includes CGST Section 129 statutory penalty avoidance (200% of 18% GST) plus ₹45k/incident highway detention &amp; demurrage savings.
          </p>
        </div>
      </div>
    </div>
  );
};
