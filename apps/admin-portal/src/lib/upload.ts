import { api } from "@/lib/api";

/** What a file is for; the API applies the matching rules (types, size, private or public storage). */
export type UploadPurpose = "CATALOGUE" | "CMS" | "PARTNER_PHOTO" | "PROFILE_PHOTO" | "KYC_DOCUMENT" | "BOOKING_DOCUMENT";

export interface UploadedAsset {
  assetId: string;
  status: "PENDING" | "READY" | "FAILED" | "REJECTED";
  publicUrl: string | null;
  width: number | null;
  height: number | null;
  mime: string;
  alt: string | null;
}

interface Slot {
  assetId: string;
  uploadUrl: string;
  fields: Record<string, string>;
}

/**
 * Uploads one file through the media pipeline (K13, K14): ask for a slot, send the file straight to storage with real
 * progress, then let the API check it (type from its bytes, size, virus scan). Throws with a message a person can act on.
 */
export async function uploadAsset(file: File, purpose: UploadPurpose, opts: { alt?: string; onProgress?: (percent: number) => void } = {}): Promise<UploadedAsset> {
  const slot = await api<Slot>("media/presign", { method: "POST", body: { purpose, fileName: file.name, contentType: file.type, sizeBytes: file.size, alt: opts.alt } });
  await postForm(slot.uploadUrl, slot.fields, file, opts.onProgress);
  return api<UploadedAsset>(`media/${slot.assetId}/confirm`, { method: "POST" });
}

/** A business uploads its own logo or favicon (same checks as every other upload). Resolves to the file's public address. */
export async function uploadBrandingImage(file: File, onProgress?: (percent: number) => void): Promise<string> {
  const slot = await api<Slot>("tenant/branding/upload/presign", { method: "POST", body: { fileName: file.name, contentType: file.type, sizeBytes: file.size } });
  await postForm(slot.uploadUrl, slot.fields, file, onProgress);
  const asset = await api<UploadedAsset>(`tenant/branding/upload/${slot.assetId}/confirm`, { method: "POST" });
  if (!asset.publicUrl) throw new Error("The file was saved but has no public address yet. Try again.");
  return asset.publicUrl;
}

/** Saves the description read out by screen readers (and used by search engines). */
export const saveAlt = (assetId: string, alt: string) => api<UploadedAsset>(`media/${assetId}/alt`, { method: "PUT", body: { alt } });

/** Posts the storage form with the file last (S3 requires it), reporting progress as it goes. */
function postForm(url: string, fields: Record<string, string>, file: File, onProgress?: (percent: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append("file", file);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve();
        return;
      }
      // S3 answers in XML (EntityTooLarge, AccessDenied...), local storage in JSON.
      const text = xhr.responseText ?? "";
      const tooBig = /EntityTooLarge|larger than/i.test(text);
      reject(new Error(tooBig ? "The file is larger than allowed here." : "Storage did not accept the file. Check its type and size, then try again."));
    };
    xhr.onerror = () => reject(new Error("The upload was interrupted. Check your connection and try again."));
    xhr.send(form);
  });
}
