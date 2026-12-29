import React, { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';

interface PreloaderProps {
  onComplete: () => void;
}

/**
 * Grail-inspired 3D flipping dispatch card preloader (#f2f2f2 card with #837052 border & corner dots).
 */
export const Preloader: React.FC<PreloaderProps> = ({ onComplete }) => {
  const [progress, setProgress] = useState(14);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setProgress((prev) => {
        if (prev >= 100) {
          window.clearInterval(timer);
          setExiting(true);
          window.setTimeout(onComplete, 550);
          return 100;
        }
        return Math.min(100, prev + Math.floor(Math.random() * 24) + 12);
      });
    }, 110);
    return () => window.clearInterval(timer);
  }, [onComplete]);

  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center transition-all duration-700 ${
        exiting ? 'pointer-events-none opacity-0 scale-105' : 'opacity-100'
      }`}
      style={{
        background: 'radial-gradient(circle at 50% 45%, #fde2ee 0%, #f7cbe1 48%, #e3a7c8 100%)',
      }}
    >
      <div
        className="preloader-flip relative flex h-[280px] w-[205px] flex-col items-center justify-between rounded-[22px] bg-[#f2f2f2] p-5 text-[#4a1f33] shadow-2xl"
        style={{ border: '14px solid #837052' }}
      >
        <div className="flex w-full items-center justify-between">
          <span className="h-2.5 w-2.5 rounded-full bg-[#837052]" />
          <span className="font-mono-tabular text-[10px] font-semibold tracking-widest uppercase text-[#837052]">
            PART-B
          </span>
          <span className="h-2.5 w-2.5 rounded-full bg-[#837052]" />
        </div>

        <div className="flex flex-col items-center gap-3 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#4a1f33] text-[#fbd5e5]">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <p className="font-editorial text-2xl tracking-tight text-[#1f0e17]">EWayPilot</p>
          <p className="font-mono-tabular text-[11px] uppercase tracking-[0.18em] text-[#837052]">
            NIC SYNC READY
          </p>
        </div>

        <div className="flex w-full items-center justify-between">
          <span className="h-2.5 w-2.5 rounded-full bg-[#837052]" />
          <span className="font-mono-tabular text-[10px] text-[#837052]">NH-48</span>
          <span className="h-2.5 w-2.5 rounded-full bg-[#837052]" />
        </div>
      </div>

      <p className="font-editorial mt-8 text-3xl tracking-tight text-[#4a1f33] sm:text-4xl">
        LOADING <span className="font-mono-tabular text-2xl sm:text-3xl">{progress}%</span>
      </p>
    </div>
  );
};
