import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';

interface VantaStageProps {
  variant: 'hero-fog' | 'dark-net';
  className?: string;
}

/**
 * Reusable Vanta.js WebGL background stage.
 * Uses Three.js + Vanta FOG (hero atmosphere) or Vanta NET (corridor telemetry mesh)
 * with graceful fallback if WebGL is unavailable.
 */
export const VantaStage: React.FC<VantaStageProps> = ({ variant, className = '' }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let effect: { destroy?: () => void } | null = null;
    let cancelled = false;

    async function mountVanta() {
      if (!containerRef.current) return;
      try {
        if (variant === 'hero-fog') {
          const mod = await import('vanta/dist/vanta.fog.min');
          const FOG = mod.default || mod;
          if (cancelled || !containerRef.current) return;
          effect = FOG({
            el: containerRef.current,
            THREE,
            mouseControls: true,
            touchControls: true,
            gyroControls: false,
            minHeight: 200,
            minWidth: 200,
            highlightColor: 0xfbd5e5,
            midtoneColor: 0x3b172a,
            lowlightColor: 0x090407,
            baseColor: 0x000000,
            blurFactor: 0.72,
            speed: 1.05,
            zoom: 0.9,
          });
        } else {
          const mod = await import('vanta/dist/vanta.net.min');
          const NET = mod.default || mod;
          if (cancelled || !containerRef.current) return;
          effect = NET({
            el: containerRef.current,
            THREE,
            mouseControls: true,
            touchControls: true,
            gyroControls: false,
            minHeight: 200,
            minWidth: 200,
            scale: 1.0,
            scaleMobile: 1.0,
            color: 0xf2c9de,
            backgroundColor: 0x010101,
            points: 8.0,
            maxDistance: 21.0,
            spacing: 19.0,
            showDots: true,
          });
        }
      } catch {
        // Fallback radial atmosphere renders cleanly via CSS if WebGL context is unavailable
      }
    }

    mountVanta();
    return () => {
      cancelled = true;
      if (effect && typeof effect.destroy === 'function') {
        effect.destroy();
      }
    };
  }, [variant]);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}
      style={{
        background:
          variant === 'hero-fog'
            ? 'radial-gradient(ellipse 80% 60% at 50% 30%, rgba(251,213,229,0.14), rgba(0,0,0,0.98) 70%)'
            : 'radial-gradient(circle at 50% 50%, rgba(242,201,222,0.08), #010101 75%)',
      }}
    />
  );
};
