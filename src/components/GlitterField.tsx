import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';

interface GlitterFieldProps {
  density?: number;
  className?: string;
}

/**
 * High-contrast Three.js WebGL glittering stardust & diamond-shimmer particle field.
 * Uses crisp additive-blended 4-point star flare sprites in blush-pearl, champagne gold,
 * and diamond white so the pure #000000 obsidian canvas stays razor-sharp.
 */
function createSparkleTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const cx = size / 2;
  const cy = size / 2;

  // Soft radial core glow
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, cx);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.22, 'rgba(251, 213, 229, 0.85)');
  grad.addColorStop(0.55, 'rgba(251, 213, 229, 0.16)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Crisp 4-point diamond star glint spikes
  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.beginPath();
  ctx.moveTo(cx, 6);
  ctx.quadraticCurveTo(cx + 3, cy - 3, size - 6, cy);
  ctx.quadraticCurveTo(cx + 3, cy + 3, cx, size - 6);
  ctx.quadraticCurveTo(cx - 3, cy + 3, 6, cy);
  ctx.quadraticCurveTo(cx - 3, cy - 3, cx, 6);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export const GlitterField: React.FC<GlitterFieldProps> = ({ density = 260, className = '' }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(55, width / height, 0.1, 100);
    camera.position.z = 16;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const sparkleTex = createSparkleTexture();

    const positions = new Float32Array(density * 3);
    const colors = new Float32Array(density * 3);
    const baseColors = new Float32Array(density * 3);
    const phases = new Float32Array(density);
    const speeds = new Float32Array(density);

    const palette = [
      new THREE.Color('#ffffff'),
      new THREE.Color('#fbd5e5'),
      new THREE.Color('#f7d58b'),
      new THREE.Color('#ffe8f2'),
    ];

    for (let i = 0; i < density; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 30;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 18;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 12;

      const c = palette[i % palette.length];
      baseColors[i * 3] = c.r;
      baseColors[i * 3 + 1] = c.g;
      baseColors[i * 3 + 2] = c.b;
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;

      phases[i] = Math.random() * Math.PI * 2;
      speeds[i] = 1.2 + Math.random() * 2.8;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const material = new THREE.PointsMaterial({
      size: 0.48,
      map: sparkleTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
      opacity: 0.92,
    });

    const points = new THREE.Points(geometry, material);
    scene.add(points);

    let mouseX = 0;
    let mouseY = 0;
    const onPointerMove = (e: PointerEvent) => {
      mouseX = (e.clientX / window.innerWidth - 0.5) * 1.4;
      mouseY = (e.clientY / window.innerHeight - 0.5) * 1.0;
    };
    window.addEventListener('pointermove', onPointerMove);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    let rafId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      const t = clock.getElapsedTime();
      const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
      const colAttr = geometry.getAttribute('color') as THREE.BufferAttribute;

      for (let i = 0; i < density; i++) {
        // Gentle upward stardust drift
        let y = posAttr.getY(i) + 0.0045;
        if (y > 9.5) y = -9.5;
        posAttr.setY(i, y);

        // Diamond glitter twinkle pulse
        const twinkle = 0.22 + 0.78 * Math.pow(0.5 + 0.5 * Math.sin(t * speeds[i] + phases[i]), 3);
        colAttr.setXYZ(
          i,
          baseColors[i * 3] * twinkle,
          baseColors[i * 3 + 1] * twinkle,
          baseColors[i * 3 + 2] * twinkle
        );
      }
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;

      points.rotation.y += (mouseX * 0.14 - points.rotation.y) * 0.03;
      points.rotation.x += (mouseY * 0.09 - points.rotation.x) * 0.03;

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(animate);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', onResize);
      geometry.dispose();
      material.dispose();
      sparkleTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [density]);

  return <div ref={mountRef} aria-hidden="true" className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`} />;
};
