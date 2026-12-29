import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';

interface Logo3DProps {
  size?: number;
  className?: string;
}

/**
 * Bespoke Three.js 3D EWayPilot Crest Logo:
 * Extruded beveled metallic shield + faceted champagne-gold diamond core + orbiting blush-chrome halo ring.
 */
export const Logo3D: React.FC<Logo3DProps> = ({ size = 40, className = '' }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 50);
    camera.position.set(0, 0.15, 5.2);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setSize(size, size);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    // Studio key + rim + fill lights for metallic chrome reflections
    scene.add(new THREE.AmbientLight(0xffffff, 0.9));
    const keyLight = new THREE.DirectionalLight(0xffdff0, 2.2);
    keyLight.position.set(4, 5, 6);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xf5d380, 1.8);
    rimLight.position.set(-5, -2, 4);
    scene.add(rimLight);

    const root = new THREE.Group();
    scene.add(root);

    // 1. Extruded beveled shield silhouette
    const shieldShape = new THREE.Shape();
    shieldShape.moveTo(0, 1.15);
    shieldShape.lineTo(0.88, 0.78);
    shieldShape.quadraticCurveTo(0.92, -0.35, 0, -1.18);
    shieldShape.quadraticCurveTo(-0.92, -0.35, -0.88, 0.78);
    shieldShape.closePath();

    const shieldGeo = new THREE.ExtrudeGeometry(shieldShape, {
      depth: 0.24,
      bevelEnabled: true,
      bevelThickness: 0.12,
      bevelSize: 0.08,
      bevelSegments: 4,
    });
    shieldGeo.center();

    const shieldMat = new THREE.MeshStandardMaterial({
      color: 0xfbd5e5,
      metalness: 0.78,
      roughness: 0.18,
    });
    const shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
    root.add(shieldMesh);

    // 2. Faceted champagne-gold inner crystal diamond (corridor compass core)
    const coreGeo = new THREE.OctahedronGeometry(0.46, 0);
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xf5d380,
      emissive: 0x5c3a10,
      emissiveIntensity: 0.4,
      metalness: 0.85,
      roughness: 0.12,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    coreMesh.position.z = 0.26;
    root.add(coreMesh);

    // 3. Tilted orbiting highway ring halo
    const ringGeo = new THREE.TorusGeometry(1.38, 0.055, 16, 64);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfbd5e5,
      emissiveIntensity: 0.35,
      metalness: 0.9,
      roughness: 0.1,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.x = Math.PI * 0.36;
    ringMesh.rotation.y = Math.PI * 0.14;
    root.add(ringMesh);

    let hovered = false;
    const onEnter = () => { hovered = true; };
    const onLeave = () => { hovered = false; };
    container.addEventListener('pointerenter', onEnter);
    container.addEventListener('pointerleave', onLeave);

    let rafId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      const t = clock.getElapsedTime();
      const spinSpeed = hovered ? 0.045 : 0.014;
      root.rotation.y += spinSpeed;
      root.rotation.x = Math.sin(t * 1.1) * 0.14;
      coreMesh.rotation.y = -t * 1.6;
      ringMesh.rotation.z = t * 0.9;

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(animate);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      container.removeEventListener('pointerenter', onEnter);
      container.removeEventListener('pointerleave', onLeave);
      shieldGeo.dispose();
      shieldMat.dispose();
      coreGeo.dispose();
      coreMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [size]);

  return (
    <div
      ref={mountRef}
      style={{ width: size, height: size }}
      className={`inline-flex shrink-0 items-center justify-center ${className}`}
      aria-label="EWayPilot 3D Emblem"
    />
  );
};
