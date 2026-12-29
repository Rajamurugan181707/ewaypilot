import React from 'react';
import { VantaStage } from './VantaStage';
import { GlitterField } from './GlitterField';
import { Logo3D } from './Logo3D';
import { HeroCardRing3D } from './HeroCardRing3D';
import type { EwayBill } from '../lib/api';

interface HeroSectionProps {
  bills: EwayBill[];
  onJumpConsole: () => void;
  onJumpWaitlist: () => void;
}

export const HeroSection: React.FC<HeroSectionProps> = ({
  bills,
  onJumpConsole,
  onJumpWaitlist,
}) => {
  return (
    <section
      id="hero"
      className="relative h-screen min-h-[720px] w-full overflow-hidden bg-black text-white"
      style={{ isolation: 'isolate' }}
    >
      {/* Ultra-subtle Vanta.js obsidian depth layer (keeps Grail's pure #000 contrast) */}
      <VantaStage variant="hero-fog" className="opacity-22" />

      {/* WebGL Diamond Glitter & Shimmering Stardust Field */}
      <GlitterField density={320} className="z-[5] opacity-90" />

      {/* Full-Bleed 3D Orbiting Constellation spanning behind headline down to bottom edge */}
      <div className="absolute inset-x-0 top-[76px] bottom-0 z-10">
        <HeroCardRing3D bills={bills} onCardClick={onJumpConsole} />
      </div>

      {/* Grail Progressive Top Black Scrim + Blur Mask so headline & nav float over rising 3D cards */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[270px]"
        style={{
          background:
            'linear-gradient(180deg, #000000 0%, rgba(0,0,0,0.92) 48%, rgba(0,0,0,0.45) 78%, rgba(0,0,0,0) 100%)',
        }}
      />

      {/* Exact Grail 3-column Top Navigation with Bespoke 3D Metallic Logo */}
      <header className="relative z-30 mx-auto grid w-full max-w-[1440px] grid-cols-2 items-center gap-6 px-6 pt-6 pb-3 md:grid-cols-[1fr_auto_1fr] md:px-10">
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className="flex items-center gap-2 text-left text-[#ffcdff] transition-opacity hover:opacity-90 cursor-pointer"
        >
          <Logo3D size={42} />
          <span className="text-[20px] font-extrabold tracking-[0.04em] text-[#ffcdff]">
            EWAYPILOT
          </span>
        </button>

        <p className="hidden max-w-[440px] text-center text-[15px] leading-[1.35] text-white/75 md:block">
          Autonomous Part-B updates &amp; pre-expiry alerts.
          <br />
          Keeping every highway truck clear of GST detention.
        </p>

        <div className="flex items-center justify-end">
          <button type="button" onClick={onJumpWaitlist} className="grail-cta">
            Deploy Pilot
          </button>
        </div>
      </header>

      {/* Edge-to-Edge Grail Single-Line Editorial Serif H1 */}
      <div className="pointer-events-none relative z-30 mx-auto mt-5 flex w-full max-w-[1440px] flex-col items-center px-4 md:mt-6">
        <h1
          className="font-editorial stagger-rise text-center text-white md:whitespace-nowrap"
          style={{
            fontSize: 'clamp(44px, 8.1vw, 128px)',
            lineHeight: 0.86,
            letterSpacing: '-0.02em',
          }}
        >
          ZERO GST DETENTION
        </h1>
      </div>
    </section>
  );
};
