import {
  PHOTO_MAX_SIDE,
  attachPhotos,
  base64ToBytes,
  photoAspect,
  photoPath,
  resizeTarget,
  withoutPhoto,
  type FeedPhoto,
} from '@/domain/workoutPhoto';

const user = '11111111-1111-4111-8111-111111111111';
const workout = '22222222-2222-4222-8222-222222222222';
// The pattern the bucket's upload policy and workout_photos check (0054).
const SERVER_PATTERN = new RegExp(`^${user}/${workout}_[0-9a-z]{8,40}\\.jpg$`);

describe('resizeTarget', () => {
  it('shrinks the longest side to 1600 and keeps the shape', () => {
    expect(resizeTarget(4032, 3024)).toEqual({ width: 1600, height: 1200 });
    expect(resizeTarget(3024, 4032)).toEqual({ width: 1200, height: 1600 });
  });

  it('never makes a small photo bigger', () => {
    expect(resizeTarget(800, 600)).toEqual({ width: 800, height: 600 });
    expect(resizeTarget(PHOTO_MAX_SIDE, 900)).toEqual({ width: PHOTO_MAX_SIDE, height: 900 });
  });

  it('keeps a very thin photo at least a pixel wide', () => {
    expect(resizeTarget(10000, 2)).toEqual({ width: 1600, height: 1 });
  });
});

describe('photoAspect', () => {
  it('shows a square as a square', () => {
    expect(photoAspect(1000, 1000)).toBe(1);
  });

  it('crops a tall phone photo to 4:5 and a panorama to 1.91:1', () => {
    expect(photoAspect(1200, 1600)).toBe(0.8);
    expect(photoAspect(4000, 1000)).toBe(1.91);
  });

  it('copes with a size it can’t use', () => {
    expect(photoAspect(0, 100)).toBe(1);
    expect(photoAspect(Number.NaN, 100)).toBe(1);
  });
});

describe('photoPath', () => {
  it('names the file the way the server accepts it', () => {
    const path = photoPath(user, workout, 'A1B2C3D4-E5F6-4789-ABCD-0123456789EF');
    expect(path).toMatch(SERVER_PATTERN);
    expect(path).toBe(`${user}/${workout}_a1b2c3d4e5f64789abcd0123456789ef.jpg`);
  });

  it('refuses too little randomness', () => {
    expect(() => photoPath(user, workout, 'abc')).toThrow();
  });
});

describe('attachPhotos and withoutPhoto', () => {
  const photo: FeedPhoto = { path: 'p', url: 'https://x/p', width: 10, height: 10 };
  const posts: { subjectType: string; subjectId: string; photo?: FeedPhoto | null }[] = [
    { subjectType: 'workout', subjectId: 'w1' },
    { subjectType: 'activity', subjectId: 'w1' },
    { subjectType: 'workout', subjectId: 'w2' },
  ];

  it('puts a photo on its workout only, never on an activity with the same id', () => {
    const out = attachPhotos(posts, new Map([['w1', photo]]));
    expect(out[0]).toMatchObject({ photo });
    expect(out[1]).not.toHaveProperty('photo');
    expect(out[2]).not.toHaveProperty('photo');
  });

  it('leaves the list alone when there are no photos', () => {
    expect(attachPhotos(posts, new Map())).toBe(posts);
  });

  it('takes a reported photo off its post', () => {
    const withPhoto = attachPhotos(posts, new Map([['w1', photo]]));
    const out = withoutPhoto(withPhoto, 'w1');
    expect(out[0].photo).toBeNull();
    expect(out[1]).toBe(withPhoto[1]);
  });
});

describe('base64ToBytes', () => {
  it('decodes what the image manipulator hands back', () => {
    expect(Array.from(base64ToBytes('/9j/'))).toEqual([0xff, 0xd8, 0xff]);
  });
});
