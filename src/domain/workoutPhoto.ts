/**
 * A photo on a finished workout (migration 0054): one per workout, shown on
 * the friends feed to exactly who sees the workout there. The rules about who
 * sees it live in SQL; this is the arithmetic around it.
 */

/** The longest side a photo is sent at. Plenty for a phone, small to send. */
export const PHOTO_MAX_SIDE = 1600;
/** JPEG quality it's sent at. About 300 to 500 KB for a phone photo at 1600 px. */
export const PHOTO_QUALITY = 0.8;
/** The bucket's own limit (0054). A photo over it isn't sent at all. */
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
/** How long a link to a photo lasts. The feed refetches long before. */
export const PHOTO_LINK_SECONDS = 60 * 60;
/** Published photos, written only by the server. */
export const PHOTO_BUCKET = 'workout-photos';
/** Where the app uploads a photo for the server to check. */
export const PHOTO_UPLOAD_BUCKET = 'workout-photo-uploads';

/** A photo as a card shows it. */
export interface FeedPhoto {
  /** Where the file is in the bucket. Also the image cache key, since links change. */
  path: string;
  /** A signed link to it. */
  url: string;
  width: number;
  height: number;
}

/**
 * The size to shrink a photo to: its longest side at most `maxSide`, the
 * shape kept, never made bigger. Whole pixels, at least 1.
 */
export function resizeTarget(
  width: number,
  height: number,
  maxSide = PHOTO_MAX_SIDE,
): { width: number; height: number } {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const longest = Math.max(w, h);
  if (longest <= maxSide) return { width: w, height: h };
  const scale = maxSide / longest;
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/** Tallest and widest a photo is shown on a card; anything beyond is cropped to fit. */
const TALLEST = 4 / 5;
const WIDEST = 1.91;

/** Width over height for a card's photo, kept between portrait 4:5 and landscape 1.91:1. */
export function photoAspect(width: number, height: number): number {
  if (!(width > 0) || !(height > 0)) return 1;
  return Math.min(WIDEST, Math.max(TALLEST, width / height));
}

/**
 * The name for an upload: in your own folder of the uploads bucket, with a
 * random part so no two uploads share a name. The server picks the name the
 * photo is published under. Must match the upload policy in 0054.
 */
export function uploadPath(userId: string, random: string): string {
  const name = random.toLowerCase().replace(/[^0-9a-z]/g, '').slice(0, 40);
  if (name.length < 8) throw new Error('upload name needs at least 8 random characters');
  return `${userId}/${name}.jpg`;
}

interface HasSubject {
  subjectType: string;
  subjectId: string;
  photo?: FeedPhoto | null;
}

/** Puts each workout's photo on its post. Runs and activities have none. */
export function attachPhotos<T extends HasSubject>(posts: T[], photos: ReadonlyMap<string, FeedPhoto>): T[] {
  if (photos.size === 0) return posts;
  return posts.map((post) => {
    if (post.subjectType !== 'workout') return post;
    const photo = photos.get(post.subjectId);
    return photo ? { ...post, photo } : post;
  });
}

/** A post with its photo taken off, as after reporting it. */
export function withoutPhoto<T extends HasSubject>(posts: T[], workoutId: string): T[] {
  return posts.map((post) =>
    post.subjectType === 'workout' && post.subjectId === workoutId && post.photo ? { ...post, photo: null } : post,
  );
}

/** Base64 to bytes, for the upload. Hermes has atob. */
export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** The photo-check notice's version. Raise it, with the server's private.photo_check_notice() (0054), whenever PHOTO_CHECK_NOTICE's words change, so everyone agrees again. */
export const PHOTO_CHECK_NOTICE_VERSION = 1;
