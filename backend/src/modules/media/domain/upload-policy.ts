/**
 * Upload rules per purpose: which files are accepted, how big, where they are stored, who may upload them and what
 * happens after (virus scan, renditions). One table, so every screen that uploads behaves the same.
 */
export const PURPOSES = ['CATALOGUE', 'CMS', 'PARTNER_PHOTO', 'PROFILE_PHOTO', 'KYC_DOCUMENT', 'BOOKING_DOCUMENT', 'TENANT_BRANDING'] as const;
export type Purpose = (typeof PURPOSES)[number];

export type Uploader = 'staff' | 'partner' | 'tenant';

export interface PurposePolicy {
  bucket: 'public' | 'private';
  /** Accepted content type -> file extension used in the storage key. */
  types: Readonly<Record<string, string>>;
  maxImageBytes: number;
  maxOtherBytes: number;
  /** Image renditions (WebP and AVIF at several widths) for the storefront. */
  resize: boolean;
  uploader: Uploader;
  /** Staff roles allowed to upload for this purpose (SUPER_ADMIN always is). */
  staffRoles?: readonly string[];
}

const MB = 1024 * 1024;
const IMAGES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif' } as const;
const VIDEOS = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' } as const;

export const POLICIES: Readonly<Record<Purpose, PurposePolicy>> = {
  /** Photos and videos of packages, stays, rooms, experiences, cruises and destinations, uploaded by our team. */
  CATALOGUE: { bucket: 'public', types: { ...IMAGES, ...VIDEOS }, maxImageBytes: 12 * MB, maxOtherBytes: 100 * MB, resize: true, uploader: 'staff', staffRoles: ['ADMIN', 'CONTENT_EDITOR', 'OPS_MANAGER'] },
  /** Images used in CMS page blocks. */
  CMS: { bucket: 'public', types: IMAGES, maxImageBytes: 12 * MB, maxOtherBytes: 0, resize: true, uploader: 'staff', staffRoles: ['ADMIN', 'CONTENT_EDITOR'] },
  /**
   * A partner's photos of its hotel, rooms or activities. Stored in the public bucket under an unguessable key, but only
   * shown on the storefront once our team approves the photo set (or the listing) that uses them.
   */
  PARTNER_PHOTO: { bucket: 'public', types: IMAGES, maxImageBytes: 12 * MB, maxOtherBytes: 0, resize: true, uploader: 'partner' },
  /** A staff member's own profile photo. */
  PROFILE_PHOTO: { bucket: 'public', types: IMAGES, maxImageBytes: 5 * MB, maxOtherBytes: 0, resize: false, uploader: 'staff', staffRoles: ['ADMIN', 'OPS_MANAGER', 'CONSULTANT', 'SUPPORT_AGENT', 'FINANCE', 'CONTENT_EDITOR'] },
  /** Partner KYC documents (PAN, GST, licence, bank proof): private, opened only through short-lived links. */
  KYC_DOCUMENT: { bucket: 'private', types: { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }, maxImageBytes: 5 * MB, maxOtherBytes: 5 * MB, resize: false, uploader: 'partner' },
  /** Hotel, transfer and activity vouchers and tickets our team attaches to a booking: private, sent to the customer. */
  BOOKING_DOCUMENT: { bucket: 'private', types: { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }, maxImageBytes: 10 * MB, maxOtherBytes: 10 * MB, resize: false, uploader: 'staff', staffRoles: ['ADMIN', 'OPS_MANAGER', 'CONSULTANT'] },
  /** A white-label or lead-based business's own logo or favicon. Public and small; shown on its website and documents. */
  TENANT_BRANDING: { bucket: 'public', types: IMAGES, maxImageBytes: 3 * MB, maxOtherBytes: 0, resize: false, uploader: 'tenant' },
};

export const isImage = (mime: string): boolean => mime.startsWith('image/');
export const isVideo = (mime: string): boolean => mime.startsWith('video/');

export const maxBytesFor = (policy: PurposePolicy, mime: string): number => (isImage(mime) ? policy.maxImageBytes : policy.maxOtherBytes);

export type PolicyCheck = { ok: true; ext: string; maxBytes: number } | { ok: false; reason: string };

/** Checks what the browser says about a file before an upload slot is issued. */
export function checkRequest(purpose: Purpose, contentType: string, sizeBytes: number): PolicyCheck {
  const policy = POLICIES[purpose];
  const ext = policy.types[contentType];
  if (!ext) return { ok: false, reason: `${contentType || 'This file type'} is not accepted here. Use ${describeTypes(policy)}.` };
  const maxBytes = maxBytesFor(policy, contentType);
  if (!Number.isInteger(sizeBytes) || sizeBytes < 1) return { ok: false, reason: 'The file is empty' };
  if (sizeBytes > maxBytes) return { ok: false, reason: `The file is larger than ${Math.floor(maxBytes / MB)} MB` };
  return { ok: true, ext, maxBytes };
}

/** "JPG, PNG, WEBP or AVIF" for messages. */
/**
 * The accepted file types in words ("JPG, PNG or WEBP"). With `like`, only types of the same kind as that content type
 * are named, so a rejected photo is not answered with a list of video formats.
 */
export function describeTypes(policy: PurposePolicy, like?: string): string {
  // Only photos and videos are narrowed; a document rejection still lists everything the purpose takes.
  const kind = ['image', 'video'].includes(like?.split('/')[0] ?? '') ? like!.split('/')[0] : undefined;
  const sameKind = Object.entries(policy.types).filter(([mime]) => kind && mime.startsWith(`${kind}/`));
  const types = sameKind.length ? sameKind.map(([, e]) => e) : Object.values(policy.types);
  const names = [...new Set(types.map((e) => (e === 'jpg' ? 'JPG' : e.toUpperCase())))];
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}` : names[0]!;
}

/** media/2026/10/<id>/original.jpg (public) or uploads/<purpose>/<owner>/<id>.pdf (private). */
export function storageKey(purpose: Purpose, id: string, ext: string, ownerId: string | undefined, now: Date): string {
  if (POLICIES[purpose].bucket === 'private') return `uploads/${purpose.toLowerCase()}/${ownerId ?? 'staff'}/${id}.${ext}`;
  return `media/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${id}/original.${ext}`;
}

/** A display name that is safe to store and to put in a download header. */
export function safeFileName(name: string | undefined): string | undefined {
  if (!name) return undefined;
  const base = name.split(/[\\/]/).pop()!.replace(/[^\w.\- ()]+/g, '_').trim();
  return base ? base.slice(0, 120) : undefined;
}
