import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { EwayBill } from '../lib/api';

interface HeroCardRing3DProps {
  bills: EwayBill[];
  onCardClick?: () => void;
}

interface CardSpec {
  guild: string;
  headline: string;
  body: string;
  chips: string[];
  footer: string;
  badgeColor: string;
  backStyle: 'scallops' | 'key' | 'checker' | 'waves' | 'shield';
}

function formatShortTimer(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  startY: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number
): number {
  const words = text.split(' ');
  let line = '';
  let y = startY;
  let count = 0;

  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, y);
      count++;
      if (count >= maxLines) return y;
      line = words[i];
      y += lineHeight;
    } else {
      line = test;
    }
  }
  if (line && count < maxLines) {
    ctx.fillText(line, x, y);
  }
  return y;
}

/**
 * Renders a Grail-faithful crisp white editorial card front (512x716).
 */
function createFrontTexture(card: CardSpec): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 716;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 512, 716);

  // Subtle drop gradient card surface (#f7f7f7 -> #efefef)
  const bgGrad = ctx.createLinearGradient(0, 0, 0, 716);
  bgGrad.addColorStop(0, '#ffffff');
  bgGrad.addColorStop(1, '#ececec');
  drawRoundedRect(ctx, 10, 10, 492, 696, 30);
  ctx.fillStyle = bgGrad;
  ctx.fill();

  // Top-left square crest emblem (exact Grail card signature)
  drawRoundedRect(ctx, 42, 42, 62, 62, 14);
  ctx.fillStyle = card.badgeColor;
  ctx.fill();

  // Crisp geometric emblem inside badge
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(58, 73);
  ctx.lineTo(73, 56);
  ctx.lineTo(88, 73);
  ctx.lineTo(73, 90);
  ctx.closePath();
  ctx.stroke();

  // Corridor / Engine label
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
  ctx.font = '500 22px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(card.guild, 42, 124);

  // Bold punchy Grail-style 3-4 line sans headline
  ctx.fillStyle = '#090909';
  ctx.font = '700 41px "Plus Jakarta Sans", sans-serif';
  const afterHeadlineY = wrapText(ctx, card.headline, 42, 166, 428, 46, 4);

  // Clean editorial body paragraph
  ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
  ctx.font = '400 23px "Plus Jakarta Sans", sans-serif';
  wrapText(ctx, card.body, 42, afterHeadlineY + 72, 428, 32, 4);

  // Bottom pill chips row (echoing Grail's 0:18 / avatar chips)
  const chipY = 584;
  let chipX = 42;
  card.chips.forEach((chip, idx) => {
    const isLast = idx === card.chips.length - 1;
    const chipW = isLast ? 86 : 122;
    drawRoundedRect(ctx, chipX, chipY, chipW, 44, 22);
    ctx.fillStyle = isLast ? '#e4e4e4' : '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(0,0,0,0.08)';
    ctx.stroke();

    if (!isLast) {
      ctx.beginPath();
      ctx.arc(chipX + 22, chipY + 22, 11, 0, Math.PI * 2);
      ctx.fillStyle = idx === 0 ? '#181818' : card.badgeColor;
      ctx.fill();
    }

    ctx.fillStyle = '#141414';
    ctx.font = '600 17px "JetBrains Mono", monospace';
    ctx.textAlign = isLast ? 'center' : 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(chip, isLast ? chipX + chipW / 2 : chipX + 42, chipY + 23);

    chipX += chipW + 12;
  });

  // Bottom micro-caption footer
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.font = '500 17px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(card.footer, 256, 666);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Renders Grail-inspired bold, high-contrast folk-geometric card backs (512x716).
 */
function createBackTexture(style: CardSpec['backStyle']): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 716;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 512, 716);

  ctx.save();
  drawRoundedRect(ctx, 10, 10, 492, 696, 30);
  ctx.clip();

  if (style === 'scallops') {
    // Bold Amber-Gold & Olive-Charcoal Scallop Scales
    ctx.fillStyle = '#4c4333';
    ctx.fillRect(0, 0, 512, 716);
    const cols = 4;
    const rows = 7;
    const cellW = 512 / cols;
    const cellH = 716 / rows;
    for (let r = 0; r <= rows; r++) {
      for (let c = -1; c <= cols; c++) {
        const cx = c * cellW + (r % 2 === 0 ? cellW / 2 : 0);
        const cy = r * cellH;
        ctx.beginPath();
        ctx.arc(cx, cy, cellW * 0.56, 0, Math.PI * 2);
        ctx.fillStyle = r % 2 === 0 ? '#d8a618' : '#6e6047';
        ctx.fill();
      }
    }
  } else if (style === 'key') {
    // Bold Crimson & Gold Geometric Key / Highway Frame
    ctx.fillStyle = '#d4200c';
    ctx.fillRect(0, 0, 512, 716);

    ctx.fillStyle = '#e5b71e';
    // Outer frame blocks
    ctx.fillRect(52, 52, 408, 612);
    ctx.fillStyle = '#c41d0a';
    ctx.fillRect(108, 108, 296, 500);

    // Center bold key/route icon
    ctx.fillStyle = '#e5b71e';
    ctx.fillRect(230, 170, 52, 340);
    ctx.beginPath();
    ctx.arc(256, 470, 74, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c41d0a';
    ctx.beginPath();
    ctx.arc(256, 470, 32, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e5b71e';
    ctx.fillRect(278, 210, 68, 36);
    ctx.fillRect(278, 276, 52, 36);
  } else if (style === 'checker') {
    // High-Contrast Vermilion & Pitch-Black Interlocking Squares
    ctx.fillStyle = '#090909';
    ctx.fillRect(0, 0, 512, 716);
    ctx.fillStyle = '#df260c';
    const size = 86;
    for (let y = 0; y < 716; y += size) {
      for (let x = 0; x < 512; x += size) {
        if ((Math.floor(x / size) + Math.floor(y / size)) % 2 === 0) {
          ctx.fillRect(x + 8, y + 8, size - 16, size - 16);
        }
      }
    }
  } else if (style === 'waves') {
    // Ice-Blue & Deep Cobalt Freight Wave Crest
    ctx.fillStyle = '#a4e1ff';
    ctx.fillRect(0, 0, 512, 716);

    // Bold cobalt cargo silhouette
    ctx.fillStyle = '#0b4ee0';
    ctx.beginPath();
    ctx.moveTo(96, 420);
    ctx.lineTo(416, 420);
    ctx.lineTo(372, 496);
    ctx.lineTo(140, 496);
    ctx.closePath();
    ctx.fill();

    // Geometric containers / sails
    ctx.fillRect(140, 270, 74, 130);
    ctx.fillRect(228, 210, 84, 190);
    ctx.fillRect(326, 290, 54, 110);

    // Bold wavy highway / sea stripes
    ctx.strokeStyle = '#0b4ee0';
    ctx.lineWidth = 30;
    for (const wy of [550, 622]) {
      ctx.beginPath();
      for (let wx = -20; wx <= 540; wx += 20) {
        const dy = Math.sin(wx * 0.045) * 18;
        if (wx === -20) ctx.moveTo(wx, wy + dy);
        else ctx.lineTo(wx, wy + dy);
      }
      ctx.stroke();
    }
  } else {
    // Deep Orchid & Espresso Architectural Emblem
    ctx.fillStyle = '#906e90';
    ctx.fillRect(0, 0, 512, 716);

    ctx.fillStyle = '#3f3529';
    ctx.fillRect(0, 520, 512, 196);

    // Stylized geometric tree / corridor pillar
    ctx.fillRect(222, 320, 68, 220);
    for (const [cx, cy, r] of [
      [256, 210, 86],
      [168, 272, 68],
      [344, 272, 68],
      [204, 336, 56],
      [308, 336, 56],
    ]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export const HeroCardRing3D: React.FC<HeroCardRing3DProps> = ({ bills, onCardClick }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const live0 = bills[0];
    const live1 = bills[1];
    const live2 = bills[2];

    const deck: CardSpec[] = [
      {
        guild: 'Part-B Relay Engine',
        headline: 'Swap a broken truck in Part-B before it leaves the yard.',
        body: 'Validates RTO plate format and signs the NIC Part-B update from our backend vault in 1.4 seconds.',
        chips: [live0 ? formatShortTimer(live0.remaining_seconds) : '01:42', 'MH12', '+18'],
        footer: 'Zero portal logins · Zero GST detention',
        badgeColor: '#906e90',
        backStyle: 'shield',
      },
      {
        guild: 'Expiry Watchdog · NH-48',
        headline: 'Extend E-Way Bill validity inside the 8-hour window.',
        body: 'Tracks live FASTag toll clearances against remaining km and files legal NIC extensions automatically.',
        chips: [live1 ? formatShortTimer(live1.remaining_seconds) : '04:24', 'TN09', '+12'],
        footer: 'Built for 2 AM highway dispatch',
        badgeColor: '#d4a017',
        backStyle: 'scallops',
      },
      {
        guild: 'FASTag Drift Sentinel',
        headline: 'Catch silent roadside halts hours before checkposts.',
        body: 'Correlates NHAI toll reads with corridor speed curves to flag stalled trucks before expiry hits.',
        chips: [live2 ? formatShortTimer(live2.remaining_seconds) : '14:12', 'GJ06', '+24'],
        footer: '140+ national highway plazas synced',
        badgeColor: '#d9230f',
        backStyle: 'key',
      },
      {
        guild: 'Cross-Dock Splitter',
        headline: 'Update consolidated bills across three LCVs at once.',
        body: 'Atomic multi-vehicle Part-B syncing whenever a 32-ft container splits at a regional mother hub.',
        chips: ['09:48', 'UP16', '+09'],
        footer: 'Parent-child consignment lineage preserved',
        badgeColor: '#0b4ee0',
        backStyle: 'waves',
      },
      {
        guild: 'Audit Vault · Sec-129',
        headline: 'Hand drivers SHA-256 compliance proof on the road.',
        body: 'Every Part-B swap and validity extension is cryptographically chained in SQLite WAL.',
        chips: ['22:30', 'MH43', '+31'],
        footer: 'Zero client secrets · Full tribunal defense',
        badgeColor: '#df260c',
        backStyle: 'checker',
      },
      {
        guild: 'NH-44 Corridor Guard',
        headline: 'Keep cold-chain reefers moving through midnight cutoffs.',
        body: 'Autonomous pre-expiry rules keep high-value pharma and automotive freight penalty-free.',
        chips: ['02:54', 'KA01', '+16'],
        footer: 'Continuous 24/7 corridor telemetry',
        badgeColor: '#d4a017',
        backStyle: 'scallops',
      },
      {
        guild: 'NIC Gateway Proxy',
        headline: 'Sign every NIC API request strictly server-side.',
        body: 'API keys never enter the browser bundle. Every mutation runs behind Helmet, Zod, and rate limits.',
        chips: ['1.4s', 'HMAC', '+40'],
        footer: 'Enterprise-grade zero-trust architecture',
        badgeColor: '#d9230f',
        backStyle: 'key',
      },
      {
        guild: 'NH-16 East Coast',
        headline: 'Predict monsoon highway delays before validity lapses.',
        body: 'Dynamic ETA drift models trigger early alerts so dispatchers never scramble at dawn.',
        chips: ['11:15', 'WB11', '+11'],
        footer: 'Real-time corridor risk scoring',
        badgeColor: '#0b4ee0',
        backStyle: 'waves',
      },
      {
        guild: 'Relay Hub Sync',
        headline: 'Automate scheduled driver relay vehicle swaps.',
        body: 'Zero WhatsApp spreadsheets. Every relay handoff updates Part-B before wheels roll.',
        chips: ['18:05', 'RJ14', '+19'],
        footer: 'Seamless fleet TMS integration',
        badgeColor: '#df260c',
        backStyle: 'checker',
      },
      {
        guild: 'Golden Quadrilateral',
        headline: 'One autopilot across every Indian freight corridor.',
        body: 'Guard Delhi–Mumbai, Chennai–Bengaluru, and Kolkata–Pune lanes from a single console.',
        chips: ['06:40', 'HR55', '+27'],
        footer: 'Live SQLite ledger & instant alerts',
        badgeColor: '#906e90',
        backStyle: 'shield',
      },
    ];

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 0.2, 11.4);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const ambient = new THREE.AmbientLight(0xffffff, 1.45);
    scene.add(ambient);
    const keyLight = new THREE.DirectionalLight(0xfff5fa, 0.65);
    keyLight.position.set(3, 6, 10);
    scene.add(keyLight);

    // Two concentric staggered rings (10 cards total) — mirrors Grail's multi-depth floating constellation
    const constellation = new THREE.Group();
    scene.add(constellation);

    const cardW = 2.02;
    const cardH = 2.82;
    const geo = new THREE.PlaneGeometry(cardW, cardH);
    const disposables: Array<{ dispose: () => void }> = [geo];

    // Staggered vertical offsets so cards fill upper, mid, and lower viewport cleanly with ZERO clipping
    const yOffsets = [-0.25, 1.15, -0.75, 0.95, -0.1, -1.25, 1.2, -0.55, 0.85, -1.05];

    deck.forEach((card, i) => {
      const angle = (i / deck.length) * Math.PI * 2;
      const radius = i % 2 === 0 ? 5.15 : 5.65;
      const frontTex = createFrontTexture(card);
      const backTex = createBackTexture(card.backStyle);
      disposables.push(frontTex, backTex);

      const frontMat = new THREE.MeshStandardMaterial({
        map: frontTex,
        transparent: true,
        roughness: 0.3,
        metalness: 0.04,
        side: THREE.FrontSide,
      });
      const backMat = new THREE.MeshStandardMaterial({
        map: backTex,
        transparent: true,
        roughness: 0.42,
        metalness: 0.05,
        side: THREE.FrontSide,
      });
      disposables.push(frontMat, backMat);

      const holder = new THREE.Group();
      const frontMesh = new THREE.Mesh(geo, frontMat);
      const backMesh = new THREE.Mesh(geo, backMat);
      backMesh.rotation.y = Math.PI;
      backMesh.position.z = -0.012;

      holder.add(frontMesh);
      holder.add(backMesh);

      const baseY = yOffsets[i % yOffsets.length];
      holder.position.set(Math.sin(angle) * radius, baseY, Math.cos(angle) * radius);
      holder.rotation.y = angle;
      holder.userData = { baseY, phase: i * 0.7 };

      constellation.add(holder);
    });

    // Smooth pointer parallax, drag-to-spin, and scroll depth dispersion
    let targetRotY = 0.08;
    let currentRotY = 0.08;
    let pointerX = 0;
    let pointerY = 0;
    let isDragging = false;
    let lastDragX = 0;

    const onPointerDown = (e: PointerEvent) => {
      isDragging = true;
      lastDragX = e.clientX;
    };
    const onPointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      pointerX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      pointerY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
      if (isDragging) {
        const dx = e.clientX - lastDragX;
        lastDragX = e.clientX;
        targetRotY += dx * 0.0055;
      }
    };
    const onPointerUp = () => {
      isDragging = false;
    };

    container.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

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
      const scrollRatio = Math.min(1.4, window.scrollY / (window.innerHeight || 900));

      if (!isDragging) {
        targetRotY += 0.0022;
      }
      currentRotY += (targetRotY - currentRotY) * 0.07;

      constellation.rotation.y = currentRotY + scrollRatio * 0.75;
      constellation.rotation.x = 0.05 + pointerY * 0.07;
      constellation.rotation.z = -pointerX * 0.035;
      constellation.position.y = -0.35 + scrollRatio * 1.1;

      // Subtle individual levitation
      constellation.children.forEach((child) => {
        const { baseY, phase } = child.userData as { baseY: number; phase: number };
        child.position.y = baseY + Math.sin(t * 0.95 + phase) * 0.12;
      });

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(animate);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      container.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('resize', onResize);
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [bills.length]);

  return (
    <div
      ref={mountRef}
      onDoubleClick={onCardClick}
      title="Drag to spin 3D cards · Double-click to open Live Console"
      className="h-full w-full cursor-grab active:cursor-grabbing"
    />
  );
};
