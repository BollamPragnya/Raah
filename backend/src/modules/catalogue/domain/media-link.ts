/** Turns a pasted link (Google Drive, YouTube, Vimeo or a direct file URL) into something a page can show. */
export const EMBED_MIME = 'video/x-embed';

export interface ResolvedLink {
  /** What is stored in Media.key and used as the src. */
  url: string;
  mime: string;
}

const DRIVE = /^https:\/\/(?:drive|docs)\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:[^#]*&)?id=)([\w-]{10,})/i;
const YOUTUBE = /^https:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/i;
const VIMEO = /^https:\/\/(?:www\.)?vimeo\.com\/(?:video\/)?(\d{6,12})/i;

const imageMime = (url: string): string => {
  const path = url.split(/[?#]/)[0]!.toLowerCase();
  if (path.endsWith('.png')) return 'image/png';
  if (path.endsWith('.webp')) return 'image/webp';
  if (path.endsWith('.avif')) return 'image/avif';
  return 'image/jpeg';
};

const videoMime = (url: string): string => {
  const path = url.split(/[?#]/)[0]!.toLowerCase();
  if (path.endsWith('.webm')) return 'video/webm';
  if (path.endsWith('.mov')) return 'video/quicktime';
  return 'video/mp4';
};

/** Returns undefined when the link is not an https URL we can use. `kind` says what the editor believes it is. */
export function resolveLink(raw: string, kind: 'image' | 'video'): ResolvedLink | undefined {
  const url = raw.trim();
  if (!/^https:\/\/[^\s"'<>]+$/i.test(url)) return undefined;

  const drive = DRIVE.exec(url);
  if (drive) {
    // The file must be shared as "Anyone with the link" for visitors to see it.
    return kind === 'video'
      ? { url: `https://drive.google.com/file/d/${drive[1]}/preview`, mime: EMBED_MIME }
      : { url: `https://drive.google.com/thumbnail?id=${drive[1]}&sz=w1600`, mime: 'image/jpeg' };
  }
  const yt = YOUTUBE.exec(url);
  if (yt) return { url: `https://www.youtube-nocookie.com/embed/${yt[1]}`, mime: EMBED_MIME };
  const vimeo = VIMEO.exec(url);
  if (vimeo) return { url: `https://player.vimeo.com/video/${vimeo[1]}`, mime: EMBED_MIME };

  return kind === 'video' ? { url, mime: videoMime(url) } : { url, mime: imageMime(url) };
}
