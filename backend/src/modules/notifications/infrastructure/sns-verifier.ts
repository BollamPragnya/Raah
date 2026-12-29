import { createVerify } from 'node:crypto';

export interface SnsMessage {
  Type: 'Notification' | 'SubscriptionConfirmation' | 'UnsubscribeConfirmation';
  MessageId: string;
  TopicArn: string;
  Message: string;
  Timestamp: string;
  SignatureVersion: string;
  Signature: string;
  SigningCertURL: string;
  Subject?: string;
  SubscribeURL?: string;
  Token?: string;
}

const NOTIFICATION_FIELDS = ['Message', 'MessageId', 'Subject', 'Timestamp', 'TopicArn', 'Type'] as const;
const SUBSCRIPTION_FIELDS = ['Message', 'MessageId', 'SubscribeURL', 'Timestamp', 'Token', 'TopicArn', 'Type'] as const;

/** The exact string AWS signed: `Key\nValue\n` for the fields of this message type, in order. */
export function stringToSign(m: SnsMessage): string {
  const fields = m.Type === 'Notification' ? NOTIFICATION_FIELDS : SUBSCRIPTION_FIELDS;
  return fields
    .filter((f) => (m as unknown as Record<string, unknown>)[f] !== undefined)
    .map((f) => `${f}\n${(m as unknown as Record<string, string>)[f]}\n`)
    .join('');
}

/** SigningCertURL must be an https amazonaws.com host, or an attacker could point us at their own certificate. */
export function isTrustedCertUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && /^sns\.[a-z0-9-]+\.amazonaws\.com(\.cn)?$/.test(u.hostname) && u.pathname.endsWith('.pem');
  } catch {
    return false;
  }
}

const certCache = new Map<string, string>();

export async function verifySnsSignature(m: SnsMessage, fetchCert: (url: string) => Promise<string> = defaultFetchCert): Promise<boolean> {
  if (!isTrustedCertUrl(m.SigningCertURL)) return false;
  const algo = m.SignatureVersion === '2' ? 'RSA-SHA256' : m.SignatureVersion === '1' ? 'RSA-SHA1' : undefined;
  if (!algo) return false;
  let cert = certCache.get(m.SigningCertURL);
  if (!cert) {
    cert = await fetchCert(m.SigningCertURL);
    certCache.set(m.SigningCertURL, cert);
  }
  const verifier = createVerify(algo);
  verifier.update(stringToSign(m), 'utf8');
  return verifier.verify(cert, m.Signature, 'base64');
}

async function defaultFetchCert(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`cert fetch ${res.status}`);
  return res.text();
}
