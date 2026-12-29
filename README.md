# EWayPilot — Autonomous Mid-Transit E-Way Bill Part-B & GST Detention Shield

Autonomous logistics compliance software for Indian freight corridors.

## Features
- **Grail-Inspired Editorial Architecture**: 8-chapter storytelling landing page alternating pure `#000000` obsidian, blush-pearl radial ink-bleed transitions, and tilting `#f6f6f6` physical paper cards.
- **Vanta.js + Lenis Smooth Motion**: Interactive WebGL `Vanta FOG` and `Vanta NET` stages paired with `Lenis` inertial scrolling and scroll-driven card peel, ink-bleed expansion, and adaptive floating pill choreography.
- **Live Operations Console (Chapter 04)**: Real-time SQLite-backed E-Way Bill ledger with mid-transit Part-B vehicle swaps, 8-hour pre-expiry auto-extensions, and new E-Way Bill creation.
- **Zero-Trust Backend Security**:
  - Backend-only API key vault (`.env` excluded via `.gitignore`; `NIC_EWAY_API_KEY`, `FASTAG_TELEMATICS_API_KEY`, `SESSION_HMAC_SECRET` never exposed to Vite client bundle).
  - Signed HMAC-SHA256 dispatcher sessions (`X-EWP-Session`) for all mutating endpoints.
  - `helmet` CSP headers, strict `cors`, tiered `express-rate-limit`, and strict `zod` runtime schemas.
  - Persistent **SQLite WAL** database (`server/data/ewaypilot.db`) with parameterized prepared statements and a tamper-evident **SHA-256 hash-chained `audit_logs` table**.

## Quick Start
```powershell
npm.cmd install
npm.cmd run build
npm.cmd start
```
Then open `http://localhost:4000` (or `npm.cmd run dev` for hot-reload development on `http://localhost:5173`).

## Security Audit
```powershell
npm.cmd run audit:security
```
