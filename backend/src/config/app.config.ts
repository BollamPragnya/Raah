import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

/**
 * Single typed view over process.env. Secrets are expected to be injected into
 * process.env at task start by `loadSecrets()` (AWS Secrets Manager) and never
 * committed in env files.
 */
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().default(8000),
  REALTIME_PORT: z.coerce.number().default(8001),
  API_PREFIX: z.string().default('api/v1'),
  CORS_ORIGINS: z.string().default('http://localhost:3000,http://localhost:3001,http://localhost:3002'),
  LOG_LEVEL: z.string().default('info'),
  PUBLIC_WEB_URL: z.string().default('http://localhost:3000'),
  /** Where partners open their confirmation links (the partner portal). */
  PARTNER_WEB_URL: z.string().default('http://localhost:3002'),
  /** Where tenant owners sign in (admin portal); used in invitation links. */
  ADMIN_WEB_URL: z.string().default('http://localhost:3001'),
  /** Shared secret for the web app's on-demand ISR revalidation endpoint. */
  REVALIDATE_SECRET: z.string().optional(),

  DATABASE_URL: z.string().default('postgresql://postgres:postgres@localhost:5432/anytymfly?schema=public'),
  /** Unset = local mode: the cache, rate limits and queues live inside the API process (development only). */
  REDIS_URL: z
    .string()
    .optional()
    .transform((v) => v?.trim() || undefined),

  // Auth (RS256). In development a throw-away key pair is generated when unset.
  JWT_PRIVATE_KEY: z.string().optional(),
  JWT_PUBLIC_KEY: z.string().optional(),
  JWT_ISSUER: z.string().default('anytymfly'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().default(15 * 60),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().default(30),
  GOOGLE_CLIENT_IDS: z.string().default(''),
  APPLE_CLIENT_IDS: z.string().default(''),

  OTP_TTL_SECONDS: z.coerce.number().default(300),
  OTP_MAX_ATTEMPTS: z.coerce.number().default(3),
  OTP_LOCKOUT_MINUTES: z.coerce.number().default(30),
  OTP_DEV_ECHO: bool.default('false'), // returns the OTP in the response (non-prod only)
  /** Returns the OTP in the response even in production. Temporary, until an SMS/WhatsApp provider is wired up: anyone can sign in as any number while it is on. */
  OTP_DEMO_ECHO: bool.default('false'),

  // Crypto
  QUOTE_HMAC_SECRET: z.string().default('dev-quote-secret-change-me'),
  LINK_HMAC_SECRET: z.string().default('dev-link-secret-change-me'),
  FIELD_ENCRYPTION_KEY: z.string().optional(), // base64, 32 bytes (local KMS master key)
  /** AWS KMS key id, alias or ARN. When set, new field-encryption keys are wrapped by KMS instead of FIELD_ENCRYPTION_KEY. */
  KMS_KEY_ID: z.string().optional(),
  ADMIN_IP_ALLOWLIST_ENFORCED: bool.default('false'),
  QUOTE_TTL_SECONDS: z.coerce.number().default(15 * 60),
  /** Supplier (AnytymFly) details printed on every invoice. GSTIN is a placeholder until registered. */
  SUPPLIER_LEGAL_NAME: z.string().default('Truerize IQ Strategic Solutions Private Limited'),
  SUPPLIER_GSTIN: z.string().default('29AAMCT0994K1ZJ'),
  SUPPLIER_STATE_CODE: z.string().default('29'), // 29 = Karnataka
  SUPPLIER_ADDRESS: z.string().default('No. 40, 6th Sector, 12th Main, Near BDA Complex, HSR Layout, Bengaluru, Karnataka 560102'),
  INVOICE_PREFIX: z.string().default('AF'),
  REFERRAL_REWARD_PAISE: z.coerce.number().default(50_000),
  /** TCS on overseas packages: FY threshold (paise) and the rate above it (bps). Confirm with the tax adviser. */
  TCS_THRESHOLD_PAISE: z.coerce.number().default(1_000_000_00),
  TCS_HIGH_BPS: z.coerce.number().default(2000),
  /** Children are priced at this fraction of the adult price (bps). */
  CHILD_PRICE_BPS: z.coerce.number().default(7500),
  /** White-label: subdomains are <handle>.<TENANT_BASE_DOMAIN>. Unset = subdomains are not issued. */
  TENANT_BASE_DOMAIN: z.string().optional(),
  /** Hostnames the platform itself serves; a tenant can never claim these. */
  WEB_DOMAIN: z.string().optional(),
  ADMIN_DOMAIN: z.string().optional(),
  API_DOMAIN: z.string().optional(),
  /** Where a tenant's own domain must point (CNAME target) and/or the server IPs (A records). Unset = routing is not checked. */
  TENANT_CNAME_TARGET: z.string().optional(),
  TENANT_SERVER_IPS: z.string().optional(),
  /** Shared secret Caddy sends to the on-demand-TLS "ask" endpoint. Unset = the endpoint is off and no certificate is issued. */
  TLS_ASK_SECRET: z.string().min(16).optional(),
  /** Shared secret the tenant storefront sends so the API trusts the host it forwards. Unset = tenant enquiries are refused. */
  TENANT_SITE_SECRET: z.string().min(16).optional(),
  /** GST on tenant subscription invoices (bps). */
  TENANT_SUBSCRIPTION_GST_BPS: z.coerce.number().int().min(0).max(10_000).default(1800),
  /** Highest commission (bps of the platform price) staff may grant a tenant. */
  TENANT_MAX_COMMISSION_BPS: z.coerce.number().int().min(0).max(10_000).default(3000),
  /** Days an unpaid subscription stays usable before the business is suspended. */
  TENANT_PAST_DUE_GRACE_DAYS: z.coerce.number().int().min(0).max(90).default(7),

  // AWS
  AWS_REGION: z.string().default('ap-south-1'),
  AWS_SECRETS_ID: z.string().optional(),
  S3_BUCKET: z.string().default('anytymfly-dev'),
  S3_PRIVATE_BUCKET: z.string().default('anytymfly-private-dev'),
  S3_ENDPOINT: z.string().optional(),
  /**
   * Server-side encryption of the private bucket (KYC, visa). aws:kms in every real environment; a local MinIO without
   * a KMS cannot do it, so development against MinIO sets AES256 or none. Production refuses anything but aws:kms.
   */
  S3_PRIVATE_SSE: z.enum(['aws:kms', 'AES256', 'none']).default('aws:kms'),
  /** Development only: where LocalObjectStorage keeps files, and the API address its download links use. */
  LOCAL_STORAGE_DIR: z.string().default('.local-storage'),
  /** Defaults to this API's own address (http://localhost:PORT). */
  API_PUBLIC_URL: z.string().optional(),
  CDN_BASE_URL: z.string().optional(),
  FIREHOSE_STREAM: z.string().optional(),

  // Search
  OPENSEARCH_URL: z.string().optional(),
  OPENSEARCH_USER: z.string().optional(),
  OPENSEARCH_PASSWORD: z.string().optional(),

  // Payments
  PAYMENT_PRIMARY_GATEWAY: z.enum(['razorpay', 'cashfree', 'mock']).default('mock'),
  /** Tried if creating an order on the primary fails. */
  PAYMENT_SECONDARY_GATEWAY: z.enum(['razorpay', 'cashfree', 'mock', 'none']).default('none'),
  /** Largest single online payment the gateway accepts, in INR paise (Razorpay: Rs 5,00,000). Bigger bookings are told to pay a deposit, split the payment or contact us. */
  PAYMENT_MAX_ORDER_PAISE: z.coerce.number().default(50_000_000),
  /** Token payment: share paid upfront (bps) and how early the trip must be to allow it. */
  TOKEN_PAYMENT_BPS: z.coerce.number().default(2500),
  TOKEN_MIN_DAYS_BEFORE_TRIP: z.coerce.number().default(30),
  /** Balance is due this many days before the trip starts. */
  BALANCE_DUE_DAYS_BEFORE_TRIP: z.coerce.number().default(15),
  MOCK_GATEWAY_SECRET: z.string().default('dev-mock-gateway-secret'),
  /**
   * What the website may sell online (comma list of packages, experiences, cruises, flights, hotels, cruise-sailings).
   * Everything else is enquiry-only: no fares or prices, the search or product page leads to "Request a call back".
   * Flights, hotels and cruise sailings stay off until production supplier APIs are connected.
   */
  PAYMENT_ENABLED_CATEGORIES: z.string().default('packages,experiences,events'),
  /** Insurance is not sold or mentioned anywhere until there is an IRDAI tie-up. */
  INSURANCE_ENABLED: bool.default('false'),
  /** The old "turn points into wallet credit" button. Off: Fly Points are spent on a payment, within the 20% limit. */
  LOYALTY_WALLET_REDEEM_ENABLED: bool.default('false'),
  /** Consultant bookings: the advance a consultant may set (whole percent of the trip price). Default is TOKEN_PAYMENT_BPS. */
  ADVANCE_MIN_PERCENT: z.coerce.number().min(1).max(100).default(10),
  ADVANCE_MAX_PERCENT: z.coerce.number().min(1).max(100).default(50),
  /** A consultant price more than this percent below the catalogue price waits for a manager's approval. */
  MAX_DISCOUNT_PERCENT: z.coerce.number().min(0).max(100).default(10),
  /** Staff refunds above this (paise) need a second finance/admin to approve. */
  REFUND_APPROVAL_LIMIT_PAISE: z.coerce.number().default(5_000_000),
  /** How long a Razorpay Payment Link stays payable. */
  PAYMENT_LINK_EXPIRY_DAYS: z.coerce.number().min(1).max(30).default(7),
  /** Staff are alerted when a trip this many days away still has no documents sent. */
  DOCS_ALERT_DAYS: z.coerce.number().min(1).max(60).default(5),
  /** Emergency number printed on confirmations and sent in the pre-trip reminder. */
  SUPPORT_PHONE: z.string().default('+91 9742810053'),
  /** GST on a consultant price when finance has not set a rate for the product (bps, GST included in the price). Confirm with the tax adviser. */
  GST_PACKAGE_BPS: z.coerce.number().default(500),
  /** TCS on overseas packages below the FY threshold (bps); the rate above it is TCS_HIGH_BPS. Confirm with the tax adviser. */
  TCS_LOW_BPS: z.coerce.number().default(200),
  /** Currencies customers may pay in (comma separated). Anything beyond INR needs international payments enabled on the gateway account. */
  SUPPORTED_CURRENCIES: z.string().default('INR'),
  FX_RATES_URL: z.string().default('https://open.er-api.com/v6/latest/INR'),
  /** Added on top of the mid-market rate to cover gateway conversion cost and rate drift. */
  FX_MARGIN_BPS: z.coerce.number().default(200),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  CASHFREE_APP_ID: z.string().optional(),
  CASHFREE_SECRET_KEY: z.string().optional(),
  CASHFREE_ENV: z.enum(['sandbox', 'production']).default('sandbox'),

  // Messaging
  SMS_PROVIDER: z.enum(['log', 'http']).default('log'),
  SMS_HTTP_URL: z.string().optional(),
  SMS_API_KEY: z.string().optional(),
  EMAIL_PROVIDER: z.enum(['log', 'ses', 'smtp']).default('log'),
  /** EMAIL_PROVIDER=smtp (e.g. Gmail with an app password: host smtp.gmail.com, port 465). */
  SMTP_HOST: z.string().default('smtp.gmail.com'),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(465),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  PUSH_PROVIDER: z.enum(['log', 'fcm']).default('log'),
  WHATSAPP_PROVIDER: z.enum(['log', 'cloud', 'baileys']).default('log'),
  /** Baileys only: where the linked-device session is kept (a persistent volume in production). */
  WHATSAPP_AUTH_DIR: z.string().default('.local-storage/whatsapp-auth'),
  EMAIL_FROM: z.string().default('no-reply@anytymfly.local'),
  /** FCM HTTP v1: service-account JSON (as a string) and project id. */
  FCM_SERVICE_ACCOUNT_JSON: z.string().optional(),
  FCM_PROJECT_ID: z.string().optional(),
  /** Sandbox: FCM validates each push but delivers nothing. */
  FCM_VALIDATE_ONLY: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  SMS_SENDER_ID: z.string().default('ANYTYM'),
  SES_CONFIGURATION_SET: z.string().optional(),
  SNS_TOPIC_ARNS: z.string().default(''),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_API_TOKEN: z.string().optional(),
  /** Graph API version for WhatsApp Cloud calls. */
  WHATSAPP_GRAPH_VERSION: z.string().regex(/^v\d+\.\d+$/).default('v23.0'),
  WHATSAPP_VERIFY_TOKEN: z.string().default('dev-verify'),
  /** Meta app secret: signs every WhatsApp webhook delivery (X-Hub-Signature-256). */
  WHATSAPP_APP_SECRET: z.string().optional(),
  EXOTEL_WEBHOOK_TOKEN: z.string().default('dev-exotel'),

  // Misc integrations
  CLAMAV_HOST: z.string().optional(),
  CLAMAV_PORT: z.coerce.number().default(3310),
  CHROMIUM_EXECUTABLE_PATH: z.string().optional(),
  META_PIXEL_ID: z.string().optional(),
  META_CAPI_TOKEN: z.string().optional(),
  META_TEST_EVENT_CODE: z.string().optional(),
  GOOGLE_ADS_CUSTOMER_ID: z.string().optional(),
  GOOGLE_ADS_DEVELOPER_TOKEN: z.string().optional(),
  GOOGLE_ADS_CONVERSION_ACTION: z.string().optional(),
  GOOGLE_ADS_ACCESS_TOKEN: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  SENTRY_DSN: z.string().optional(),

  // Process roles
  ENABLE_OUTBOX_RELAY: bool.default('true'),
  ENABLE_WORKERS: bool.default('false'),
  /**
   * Row-Level Security. `enforce`: tenant requests use TENANT_DATABASE_URL (a role that cannot bypass RLS), and the process
   * refuses to start unless the database proves RLS is on. `off`: tenant requests share the main connection (development
   * and tests). Unset = enforce in staging and production, off elsewhere.
   */
  RLS_MODE: z.enum(['enforce', 'off']).optional(),
  /** The connection tenant requests use under RLS: the `anytymfly_app` role from deployment/db/create-app-role.sql. */
  TENANT_DATABASE_URL: z.string().optional().transform((v) => v?.trim() || undefined),
  SKIP_DB_CONNECT: bool.default('false'),
});

export type AppConfig = z.infer<typeof schema> & {
  isProduction: boolean;
  /** False when REDIS_URL is unset: everything Redis would hold runs in memory inside this process. */
  redisEnabled: boolean;
  corsOrigins: string[];
  /** Whether tenant requests run on the RLS-subject connection (RLS_MODE, defaulted by environment). */
  rlsEnforced: boolean;
};

export const APP_CONFIG = Symbol('APP_CONFIG');

let cached: AppConfig | undefined;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  if (cached && env === process.env) return cached;
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  const cfg: AppConfig = {
    ...parsed.data,
    isProduction: parsed.data.NODE_ENV === 'production',
    redisEnabled: Boolean(parsed.data.REDIS_URL),
    corsOrigins: parsed.data.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
    rlsEnforced: (parsed.data.RLS_MODE ?? (parsed.data.NODE_ENV === 'production' || parsed.data.NODE_ENV === 'staging' ? 'enforce' : 'off')) === 'enforce',
  };
  // Live Razorpay money must never be accepted on a webhook anyone holding the API secret could forge, or on none at all.
  if (cfg.RAZORPAY_KEY_ID?.startsWith('rzp_live_')) {
    if (!cfg.RAZORPAY_KEY_SECRET) throw new Error('RAZORPAY_KEY_SECRET is required with a live RAZORPAY_KEY_ID');
    if (!cfg.RAZORPAY_WEBHOOK_SECRET) throw new Error('RAZORPAY_WEBHOOK_SECRET is required with a live RAZORPAY_KEY_ID: set the secret you entered in the Razorpay dashboard webhook');
    if (cfg.RAZORPAY_WEBHOOK_SECRET === cfg.RAZORPAY_KEY_SECRET) throw new Error('RAZORPAY_WEBHOOK_SECRET must be its own secret, not the API key secret');
  }
  if (!cfg.redisEnabled) {
    if (cfg.NODE_ENV === 'staging' || cfg.NODE_ENV === 'production') {
      throw new Error(`REDIS_URL is required when NODE_ENV=${cfg.NODE_ENV}: the in-memory local mode is for development only`);
    }
    if (cfg.NODE_ENV === 'development') {
      // There is no separate worker process in local mode, so this one consumes its own queues,
      // and the sign-in code is echoed in the response (as well as logged) so logging in just works.
      cfg.ENABLE_WORKERS = true;
      if (env.OTP_DEV_ECHO === undefined) cfg.OTP_DEV_ECHO = true;
    }
  }
  if (cfg.isProduction) {
    if (cfg.S3_PRIVATE_SSE !== 'aws:kms') throw new Error('S3_PRIVATE_SSE must be aws:kms in production: KYC and visa files are encrypted with KMS');
    const missing = ['JWT_PRIVATE_KEY', 'JWT_PUBLIC_KEY'].filter((k) => !(cfg as unknown as Record<string, unknown>)[k]);
    if (!cfg.FIELD_ENCRYPTION_KEY && !cfg.KMS_KEY_ID) missing.push('FIELD_ENCRYPTION_KEY or KMS_KEY_ID');
    if (cfg.QUOTE_HMAC_SECRET.startsWith('dev-') || cfg.LINK_HMAC_SECRET.startsWith('dev-')) {
      missing.push('QUOTE_HMAC_SECRET/LINK_HMAC_SECRET');
    }
    // Uploads go to S3 only. The bucket names default to the development buckets, so production must name its own.
    if (env.STORAGE_DRIVER === 'local') throw new Error('STORAGE_DRIVER=local is not allowed in production: uploads must go to S3');
    if (!env.S3_BUCKET?.trim() || !env.S3_PRIVATE_BUCKET?.trim()) missing.push('S3_BUCKET/S3_PRIVATE_BUCKET');
    if (missing.length) throw new Error(`Missing production secrets: ${missing.join(', ')}`);
  }
  if (cfg.rlsEnforced && !cfg.TENANT_DATABASE_URL) throw new Error('TENANT_DATABASE_URL is required when Row-Level Security is enforced (staging and production by default): set the anytymfly_app connection, or RLS_MODE=off to opt out knowingly');
  if (cfg.TENANT_DATABASE_URL && cfg.TENANT_DATABASE_URL === cfg.DATABASE_URL) throw new Error('TENANT_DATABASE_URL must be a different login from DATABASE_URL: the tenant connection must not be able to bypass Row-Level Security');
  if (env === process.env) cached = cfg;
  return cfg;
}

export function resetConfigCache(): void {
  cached = undefined;
}
