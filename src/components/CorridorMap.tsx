import React from 'react';
import { Radio, MapPin } from 'lucide-react';
import type { MapPin as CorridorMapPin } from '../lib/api';

interface CorridorMapProps {
  pins: CorridorMapPin[];
  selectedId: string;
  onSelectPin: (id: string) => void;
}

export const CorridorMap: React.FC<CorridorMapProps> = ({ pins, selectedId, onSelectPin }) => {
  const activePin = pins.find((p) => p.id === selectedId) || pins[0];

  return (
    <div className="mb-8 overflow-hidden rounded-3xl bg-[#0b0b0c] p-6 text-white shadow-xl md:p-7">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/12 pb-4">
        <div>
          <p className="font-mono-tabular inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#fbd5e5]">
            <Radio className="h-3.5 w-3.5 animate-pulse" />
            LIVE INDIA CORRIDOR TELEMETRY MAP
          </p>
          <h3 className="mt-1 text-[19px] font-bold">
            NH-48 · NH-44 · NH-16 · NH-66 Real-Time Fleet &amp; Expiry Radar
          </h3>
        </div>
        <div className="flex items-center gap-4 text-[11px] font-medium text-white/65">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#34d399]" /> Compliant
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#fbbf24]" /> Expiring (&lt;8h)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#f87171]" /> Critical / Part-B
          </span>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
        {/* Stylized Architectural India Corridor SVG Map */}
        <div className="relative rounded-2xl border border-white/10 bg-[#050506] p-4 lg:col-span-7">
          <svg viewBox="0 0 560 440" className="h-[300px] w-full md:h-[340px]">
            <defs>
              <radialGradient id="mapGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#fbd5e5" stopOpacity="0.14" />
                <stop offset="100%" stopColor="#000000" stopOpacity="0" />
              </radialGradient>
            </defs>

            <rect x="0" y="0" width="560" height="440" fill="url(#mapGlow)" />

            {/* Simplified stylized India silhouette polygon */}
            <path
              d="M250,36 L308,60 L338,112 L428,142 L478,162 L456,214 L416,258 L372,318 L314,386 L278,424 L244,382 L200,322 L174,254 L132,218 L156,162 L198,118 L224,70 Z"
              fill="#111114"
              stroke="rgba(255,255,255,0.18)"
              strokeWidth="1.5"
            />

            {/* Highway Corridor Spines */}
            {/* NH-48 Delhi -> Mumbai -> Bengaluru -> Chennai */}
            <path
              d="M262,126 L204,256 L246,348 L312,356"
              fill="none"
              stroke="#fbd5e5"
              strokeWidth="2.2"
              strokeDasharray="6 4"
              opacity="0.72"
            />
            {/* NH-44 Srinagar -> Delhi -> Hyderabad -> Kanyakumari */}
            <path
              d="M262,62 L262,126 L284,296 L278,412"
              fill="none"
              stroke="#a8e4ff"
              strokeWidth="2"
              strokeDasharray="5 4"
              opacity="0.55"
            />
            {/* NH-16 Kolkata -> Chennai East Coast */}
            <path
              d="M420,214 L380,290 L312,356"
              fill="none"
              stroke="#f5b800"
              strokeWidth="2"
              strokeDasharray="5 4"
              opacity="0.55"
            />
            {/* NH-66 Mumbai -> Kochi West Coast */}
            <path
              d="M204,256 L194,322 L238,396"
              fill="none"
              stroke="#34d399"
              strokeWidth="2"
              strokeDasharray="5 4"
              opacity="0.5"
            />

            {/* Major Hub Labels */}
            {[
              { name: 'Delhi NCR', x: 262, y: 120 },
              { name: 'Mumbai / Pune', x: 188, y: 256 },
              { name: 'Kolkata', x: 428, y: 210 },
              { name: 'Hyderabad', x: 294, y: 298 },
              { name: 'Bengaluru', x: 242, y: 356 },
              { name: 'Chennai', x: 324, y: 358 },
              { name: 'Kochi', x: 232, y: 404 },
            ].map((hub) => (
              <g key={hub.name}>
                <circle cx={hub.x} cy={hub.y} r="3" fill="rgba(255,255,255,0.45)" />
                <text
                  x={hub.x + 7}
                  y={hub.y + 3}
                  fill="rgba(255,255,255,0.52)"
                  fontSize="10"
                  fontFamily="Plus Jakarta Sans, sans-serif"
                >
                  {hub.name}
                </text>
              </g>
            ))}

            {/* Live SQLite Truck Pins */}
            {pins.map((pin) => {
              const isSelected = pin.id === selectedId;
              const fill =
                pin.risk_level === 'CRITICAL'
                  ? '#f87171'
                  : pin.risk_level === 'ELEVATED'
                  ? '#fbbf24'
                  : '#34d399';
              return (
                <g
                  key={pin.id}
                  onClick={() => onSelectPin(pin.id)}
                  style={{ cursor: 'pointer' }}
                >
                  {isSelected && (
                    <circle cx={pin.x} cy={pin.y} r="16" fill={fill} opacity="0.24" />
                  )}
                  <circle
                    cx={pin.x}
                    cy={pin.y}
                    r={isSelected ? 8 : 6}
                    fill={fill}
                    stroke="#000000"
                    strokeWidth="2"
                  />
                  <text
                    x={pin.x}
                    y={pin.y - 12}
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize="9.5"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {pin.vehicle_number}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Selected Pin Telemetry Readout */}
        <div className="space-y-3 lg:col-span-5">
          {activePin && (
            <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-5">
              <div className="flex items-center justify-between">
                <span className="font-mono-tabular text-[11px] uppercase tracking-wider text-[#fbd5e5]">
                  {activePin.corridor} · {activePin.progressPct}% COMPLETE
                </span>
                <span className="rounded-full bg-white/10 px-2.5 py-0.5 font-mono-tabular text-[11px] text-white">
                  {activePin.vehicle_number}
                </span>
              </div>
              <p className="mt-2.5 text-[18px] font-bold text-white">
                {activePin.origin_city} → {activePin.destination_city}
              </p>
              <p className="mt-1 flex items-center gap-1.5 text-[13px] text-white/65">
                <MapPin className="h-3.5 w-3.5 text-[#fbd5e5]" />
                {activePin.last_fastag_plaza}
              </p>
              <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-[#fbd5e5] transition-all duration-500"
                  style={{ width: `${activePin.progressPct}%` }}
                />
              </div>
              <p className="mt-2 font-mono-tabular text-[11px] text-white/50">
                EWB #{activePin.ewb_number} · Click any pin on the map to focus its Action Desk
              </p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            {pins.slice(0, 4).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectPin(p.id)}
                className={`rounded-xl border px-3 py-2.5 text-left transition cursor-pointer ${
                  p.id === selectedId
                    ? 'border-[#fbd5e5] bg-[#fbd5e5]/10 text-white'
                    : 'border-white/10 bg-white/[0.02] text-white/70 hover:border-white/25'
                }`}
              >
                <p className="font-mono-tabular text-[11px] font-bold text-[#fbd5e5]">{p.vehicle_number}</p>
                <p className="mt-0.5 truncate text-[12px]">{p.corridor} · {p.progressPct}%</p>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
