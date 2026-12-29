import crypto from 'node:crypto';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from './config.mjs';

/**
 * Helmet security headers tuned for Vanta/Three.js + Google Fonts + strict framing.
 */
export const securityHeaders = helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:', 'blob:'],
      connectSrc: ["'self'", 'https://*.vercel.app', 'http://localhost:4000', 'http://localhost:5173'],
      frameAncestors: ["'none'"],
      objectSrc: ["'none'"],
    },
  },
  crossOriginEmbedderPolicy: false,
  referrerPolicy: { policy: 'no-referrer' },
});

/**
 * Strict CORS allowlist (allows configured local origins + deployed Vercel origin).
 */
export const corsMiddleware = cors({
  origin(origin, callback) {
    if (!origin || config.allowedOrigins.includes(origin) || /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin)) {
      return callback(null, true);
    }
    return callback(new Error('CORS policy blocked origin'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'X-EWP-Session'],
});

/**
 * Tiered rate limiting against abuse & brute force.
 */
export const generalApiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 240,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Rate limit exceeded. Please wait before retrying.' },
});

export const mutationLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many Part-B or compliance mutations. Slow down.' },
});

export const waitlistLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 12,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many waitlist requests from this IP.' },
});

/**
 * Issue a short-lived HMAC-SHA256 signed session token for the browser console.
 * This keeps backend NIC / FASTag API keys 100% server-side.
 */
export function issueSessionToken(role = 'dispatcher') {
  const issuedAt = Date.now();
  const expiresAt = issuedAt + 4 * 60 * 60 * 1000; // 4 hours
  const nonce = crypto.randomBytes(12).toString('hex');
  const payload = Buffer.from(JSON.stringify({ role, iat: issuedAt, exp: expiresAt, nonce })).toString('base64url');
  const sig = crypto
    .createHmac('sha256', config.secrets.sessionHmacSecret)
    .update(payload)
    .digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt };
}

export function verifySessionToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) {
    return null;
  }
  const [payload, sig] = token.split('.');
  const expectedSig = crypto
    .createHmac('sha256', config.secrets.sessionHmacSecret)
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!decoded.exp || Date.now() > decoded.exp) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function requireDispatcherSession(req, res, next) {
  const token = req.header('X-EWP-Session');
  const session = verifySessionToken(token);
  if (!session) {
    return res.status(401).json({
      error: 'Valid dispatcher session token required. Refresh console session.',
    });
  }
  if (String(session.role).toUpperCase() === 'AUDITOR') {
    return res.status(403).json({
      error: 'RBAC Policy: AUDITOR role is read-only. Switch to DISPATCHER or ADMIN to mutate records.',
    });
  }
  req.dispatcherSession = session;
  return next();
}

export function signErpWebhook(targetErp, eventType, payload) {
  const timestamp = new Date().toISOString();
  const signature = crypto
    .createHmac('sha256', config.secrets.dispatchWebhookSecret)
    .update(`${targetErp}|${eventType}|${timestamp}|${JSON.stringify(payload)}`)
    .digest('hex');
  return {
    header: `sha256=${signature}`,
    preview: `sha256:${signature.slice(0, 14)}…`,
    timestamp,
  };
}

/**
 * Server-side NIC E-Way Bill API request signing using backend-only API key.
 * The raw NIC_EWAY_API_KEY never leaves the Node.js process.
 */
export function signNicGatewayPayload(operation, payload) {
  const timestamp = new Date().toISOString();
  const bodyHash = crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  const signature = crypto
    .createHmac('sha256', config.secrets.nicEwayApiKey)
    .update(`${operation}|${timestamp}|${bodyHash}`)
    .digest('hex');

  return {
    ackRef: `NIC-${operation.slice(0, 3).toUpperCase()}-${signature.slice(0, 7).toUpperCase()}`,
    signedAt: timestamp,
    gatewaySignaturePreview: `hmac:${signature.slice(0, 12)}`,
  };
}

// ============================================================================
// Runtime Input Validation Schemas (Zod) — prevents SQLi & Mass Assignment
// ============================================================================

const INDIAN_VEHICLE_REGEX = /^[A-Z]{2}\d{2}[A-Z]{1,2}\d{4}$/;
const GSTIN_REGEX = /^\d{2}[A-Z]{5}\d{4}[A-Z]{1}[A-Z\d]{1}Z[A-Z\d]{1}$/;

export const PartBSwapSchema = z.object({
  newVehicleNumber: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase().replace(/[\s-]/g, ''))
    .refine((v) => INDIAN_VEHICLE_REGEX.test(v), {
      message: 'Vehicle number must match Indian registration format (e.g. MH12TR8842)',
    }),
  reasonCode: z.enum([
    'TRANSHIPMENT_BREAKDOWN',
    'HUB_CROSS_DOCK',
    'VEHICLE_ACCIDENT',
    'DRIVER_RELAY_SWAP',
  ]),
  placeOfChange: z.string().trim().min(2).max(80),
});

export const ExtendValiditySchema = z.object({
  extendHours: z.number().int().min(8).max(48).default(24),
  reasonCode: z.enum([
    'CONGESTION_ETA_DRIFT',
    'NATURAL_CALAMITY',
    'TRANSHIPMENT_DELAY',
    'LAW_AND_ORDER',
  ]),
  remainingKm: z.number().int().min(10).max(3000).optional(),
});

export const CreateEwayBillSchema = z.object({
  supplierGstin: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => GSTIN_REGEX.test(v), { message: 'Invalid 15-character supplier GSTIN' }),
  recipientGstin: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => GSTIN_REGEX.test(v), { message: 'Invalid 15-character recipient GSTIN' }),
  cargoDescription: z.string().trim().min(4).max(120),
  cargoValueInr: z.number().int().min(50000).max(500000000),
  originCity: z.string().trim().min(2).max(60),
  destinationCity: z.string().trim().min(2).max(60),
  corridor: z.string().trim().min(3).max(60),
  distanceKm: z.number().int().min(20).max(4000),
  vehicleNumber: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase().replace(/[\s-]/g, ''))
    .refine((v) => INDIAN_VEHICLE_REGEX.test(v), {
      message: 'Vehicle number must match Indian registration format (e.g. GJ06BT9104)',
    }),
  transporterName: z.string().trim().min(2).max(80),
  cargoType: z.enum(['REGULAR', 'ODC']).optional().default('REGULAR'),
});

export const WaitlistSchema = z.object({
  email: z.string().trim().toLowerCase().email('Please enter a valid work email address').max(140),
  fleetSize: z.enum(['under-25', '25-200', 'enterprise']).optional().default('enterprise'),
});

export const MultiVehicleSplitSchema = z.object({
  hubLocation: z.string().trim().min(2).max(80),
  vehicles: z
    .array(
      z.object({
        vehicleNumber: z
          .string()
          .trim()
          .transform((v) => v.toUpperCase().replace(/[\s-]/g, ''))
          .refine((v) => INDIAN_VEHICLE_REGEX.test(v), {
            message: 'Sub-vehicle must match Indian RTO registration format (e.g. MH14AB1234)',
          }),
        quantityUnits: z.number().int().min(1).max(10000),
      })
    )
    .min(2, 'Multi-vehicle split requires at least 2 vehicles')
    .max(6),
});

export const FastagScanSchema = z.object({
  scannedVehicleNumber: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase().replace(/[\s-]/g, ''))
    .refine((v) => INDIAN_VEHICLE_REGEX.test(v), {
      message: 'Scanned FASTag plate must match Indian RTO registration format',
    }),
  tollPlaza: z.string().trim().min(2).max(80),
  autoReconcile: z.boolean().optional().default(false),
});

export const RejectionRadarSchema = z.object({
  mode: z.enum(['SIMULATE_REJECTION', 'RESOLVE_REPLACEMENT']),
  reason: z.string().trim().min(3).max(120).optional(),
});

export const CewbGenerateSchema = z.object({
  vehicleNumber: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase().replace(/[\s-]/g, ''))
    .refine((v) => INDIAN_VEHICLE_REGEX.test(v), {
      message: 'CEWB vehicle must match Indian RTO registration format',
    }),
  billIds: z.array(z.string().min(3).max(40)).min(1).max(20),
});

export const DriverBotIngestSchema = z.object({
  billId: z.string().min(3).max(40),
  language: z.enum(['ta', 'hi', 'en']).default('ta'),
  message: z.string().trim().min(4).max(280),
});

export const GateGuardVerifySchema = z.object({
  billId: z.string().min(3).max(40),
  irnHash: z.string().trim().min(16).max(64),
  invoiceValueInr: z.number().int().min(1000).max(500000000),
  supplierGstin: z.string().trim().toUpperCase().min(15).max(15),
  hsnCode: z.string().trim().regex(/^\d{4,8}$/, 'HSN code must be 4–8 digits'),
});

export const Simulate504Schema = z.object({
  billId: z.string().min(3).max(40),
  operation: z.enum(['PART_B_SWAP', 'EXTEND_VALIDITY', 'GEN_CEWB']).default('PART_B_SWAP'),
});

export const RbacLoginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(6).max(64),
});

export const BulkCsvImportSchema = z.object({
  csvText: z.string().trim().min(10).max(25000),
});

export const WebhookDispatchSchema = z.object({
  targetErp: z.enum(['SAP_S4HANA', 'TALLY_PRIME', 'ZOHO_BOOKS']),
  eventType: z.enum(['PART_B_UPDATED', 'VALIDITY_EXTENDED', 'CEWB_GENERATED']),
  billId: z.string().min(3).max(40),
});
