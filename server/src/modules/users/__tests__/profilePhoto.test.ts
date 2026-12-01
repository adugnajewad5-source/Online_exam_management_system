import type { Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import sharp from 'sharp';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import {
  ApplicationStatus,
  AuditAction,
  AuditCategory,
  UserRole,
  UserStatus,
} from '@exam-system/shared';
import { env } from '../../../config/env';
import {
  MAX_PROFILE_PHOTO_SIZE_BYTES,
  validateAndNormalizeProfilePhoto,
  updateUserProfilePhoto,
  removeUserProfilePhoto,
} from '../profilePhoto.service';
import {
  CloudinaryCleanupJob,
  CloudinaryCleanupReason,
  CloudinaryCleanupStatus,
} from '../cloudinaryCleanup.model';
import {
  enqueueCloudinaryCleanup,
  runCloudinaryCleanupBootSweep,
  runCloudinaryCleanupSweepPass,
} from '../cloudinaryCleanup.service';

let memory: MongoMemoryReplSet | undefined;
let app: Express;
let User: typeof import('../../auth/user.model').User;
let AuthSession: typeof import('../../auth/session.model').AuthSession;
let AuditLog: typeof import('../../../models/auditLog.model').AuditLog;

// Genuine 1x1 PNG data URI
const SAMPLE_PNG_DATA_URI =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

// Genuine 2x2 JPEG data URI (with valid SOF0, SOS, and EOI FF D9)
const SAMPLE_JPEG_DATA_URI =
  'data:image/jpeg;base64,/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAACAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAwT/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCbAFAH/9k=';

// Genuine 1x1 WebP data URI
const SAMPLE_WEBP_DATA_URI =
  'data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==';

// SVG data URI (must be rejected)
const SAMPLE_SVG_DATA_URI =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMCIgaGVpZ2h0PSIxMCI+PGNpcmNsZSBjeD0iNSIgY3k9IjUiIHI9IjUiLz48L3N2Zz4=';

// GIF data URI (unsupported for profile photos)
const SAMPLE_GIF_DATA_URI =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

async function createUser(email: string, role: UserRole, name = 'Test User') {
  const bcrypt = await import('bcryptjs');
  return User.create({
    name,
    email,
    passwordHash: await bcrypt.hash('Password123!@#', 4),
    role,
    status: UserStatus.ACTIVE,
    ...(role === UserRole.STUDENT
      ? { applicationStatus: ApplicationStatus.APPROVED, studentFid: `STU-${Math.floor(Math.random() * 90000 + 10000)}` }
      : {}),
  });
}

async function getAccessToken(user: InstanceType<typeof User>): Promise<string> {
  const { randomUUID } = await import('crypto');
  const session = await AuthSession.create({
    userId: user._id,
    refreshTokenHash: randomUUID(),
    userAgent: 'test-agent',
    ipAddress: '127.0.0.1',
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  });

  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
      tokenVersion: user.tokenVersion ?? 0,
      sid: session._id.toString(),
    },
    env.JWT_SECRET,
    { expiresIn: '15m' },
  );
}

describe('Profile Photo Feature — Checkpoint 1E (Security, Concurrency & Durable Cleanup Hardening)', () => {
  let originalFetch: typeof globalThis.fetch;
  let adminUser: InstanceType<typeof User>;
  let teacherUser: InstanceType<typeof User>;
  let studentUser: InstanceType<typeof User>;
  let adminToken: string;
  let teacherToken: string;
  let studentToken: string;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'profile-photo-hardening-secret-at-least-32-chars';
    process.env.JWT_ACCESS_EXPIRES = '15m';
    process.env.JWT_REFRESH_EXPIRES = '7d';
    process.env.UNIVERSITY_EMAIL_DOMAIN = 'univ.edu';
    process.env.CLOUDINARY_CLOUD_NAME = 'test_cloud_name';
    process.env.CLOUDINARY_API_KEY = 'test_api_key_secret_marker';
    process.env.CLOUDINARY_API_SECRET = 'test_api_secret_sensitive_value';

    originalFetch = globalThis.fetch;

    memory = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    process.env.MONGODB_URI = memory.getUri('profile_photo_hardening_test');

    const database = await import('../../../config/database');
    const application = await import('../../../app');
    ({ User } = await import('../../auth/user.model'));
    ({ AuthSession } = await import('../../auth/session.model'));
    ({ AuditLog } = await import('../../../models/auditLog.model'));

    app = application.default;
    await database.connectDatabase(process.env.MONGODB_URI);
    await Promise.all([
      User.init(),
      AuthSession.init(),
      AuditLog.init(),
      CloudinaryCleanupJob.init(),
    ]);

    adminUser = await createUser('admin-hardened@univ.edu', UserRole.ADMIN, 'Admin Supervisor');
    teacherUser = await createUser('teacher-hardened@univ.edu', UserRole.TEACHER, 'Prof. Turing');
    studentUser = await createUser('student-hardened@univ.edu', UserRole.STUDENT, 'Student Curie');

    adminToken = await getAccessToken(adminUser);
    teacherToken = await getAccessToken(teacherUser);
    studentToken = await getAccessToken(studentUser);
  }, 60000);

  afterAll(async () => {
    globalThis.fetch = originalFetch;
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }
    if (memory) {
      await memory.stop();
    }
  });

  beforeEach(async () => {
    await CloudinaryCleanupJob.deleteMany({});
  });

  describe('1. Genuine Image Decoding, Malicious Input Rejection & Normalization', () => {
    it('genuinely decodes PNG, JPEG, and WebP images', async () => {
      const pngRes = await validateAndNormalizeProfilePhoto(SAMPLE_PNG_DATA_URI, 'avatar.png');
      expect(pngRes.format).toBe('png');
      expect(pngRes.width).toBe(1);
      expect(pngRes.height).toBe(1);

      const jpegRes = await validateAndNormalizeProfilePhoto(SAMPLE_JPEG_DATA_URI, 'avatar.jpg');
      expect(jpegRes.format).toBe('jpeg');
      expect(jpegRes.width).toBe(2);

      const webpRes = await validateAndNormalizeProfilePhoto(SAMPLE_WEBP_DATA_URI, 'avatar.webp');
      expect(webpRes.format).toBe('webp');
      expect(webpRes.width).toBe(1);
    });

    it('detects actual decoded format independently of misleading filename or MIME', async () => {
      // Valid JPEG bytes disguised inside a Data URI claiming image/png and filename evil.png
      const jpegBase64 = SAMPLE_JPEG_DATA_URI.split(',')[1]!;
      const misleadingUri = `data:image/png;base64,${jpegBase64}`;
      const result = await validateAndNormalizeProfilePhoto(misleadingUri, 'misleading.png');
      expect(result.format).toBe('jpeg');
      expect(result.mimeType).toBe('image/jpeg');
    });

    it('rejects SVG by MIME, extension, and padded XML comment bypass disguised as PNG', async () => {
      await expect(validateAndNormalizeProfilePhoto(SAMPLE_SVG_DATA_URI, 'a.svg')).rejects.toThrow(
        /SVG/i,
      );

      await expect(validateAndNormalizeProfilePhoto(SAMPLE_PNG_DATA_URI, 'a.svg')).rejects.toThrow(
        /SVG/i,
      );

      // Padded > 600 bytes of XML comments before <svg>, labeled as image/png
      const paddedSvg = `<!-- ${'A'.repeat(1200)} --><svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`;
      const paddedUri = `data:image/png;base64,${Buffer.from(paddedSvg).toString('base64')}`;
      await expect(validateAndNormalizeProfilePhoto(paddedUri, 'avatar.png')).rejects.toThrow(
        /SVG|signature/i,
      );
    });

    it('rejects misleading PNG magic bytes followed by SVG or non-image malformed body', async () => {
      const fakePngWithSvg = Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
      ]);
      const svgPolyglotUri = `data:image/png;base64,${fakePngWithSvg.toString('base64')}`;
      await expect(validateAndNormalizeProfilePhoto(svgPolyglotUri, 'polyglot.png')).rejects.toThrow(
        /SVG|decoded|corrupted|malformed|signature/i,
      );

      // PNG magic bytes followed by arbitrary non-image text (passes magic bytes, caught by sharp)
      const fakePngGarbage = Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        Buffer.from('NOT_A_VALID_PNG_IHDR_OR_IDAT_STREAM'),
      ]);
      const garbageUri = `data:image/png;base64,${fakePngGarbage.toString('base64')}`;
      await expect(validateAndNormalizeProfilePhoto(garbageUri, 'garbage.png')).rejects.toThrow(
        /decoded|corrupted|malformed/i,
      );
    });

    it('rejects truncated/corrupt JPEG payloads', async () => {
      const corruptJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01]);
      const uri = `data:image/jpeg;base64,${corruptJpeg.toString('base64')}`;
      await expect(validateAndNormalizeProfilePhoto(uri, 'truncated.jpg')).rejects.toThrow(
        /decoded|corrupted|malformed/i,
      );
    });

    it('blocks decompression bombs / oversized dimensions (> 4096px) even when compressed small', async () => {
      // A solid-color 4500x4500 PNG compresses to < 100 KB, simulating a pixel-flood bomb
      const bombBuffer = await sharp({
        create: {
          width: 4500,
          height: 4500,
          channels: 3,
          background: { r: 255, g: 0, b: 0 },
        },
      })
        .png()
        .toBuffer();

      expect(bombBuffer.length).toBeLessThan(MAX_PROFILE_PHOTO_SIZE_BYTES);
      const bombUri = `data:image/png;base64,${bombBuffer.toString('base64')}`;

      await expect(validateAndNormalizeProfilePhoto(bombUri, 'bomb.png')).rejects.toThrow(
        /pixel count|dimensions|limit/i,
      );
    });

    it('rejects unsupported formats (GIF) and payloads exceeding 5 MB', async () => {
      await expect(validateAndNormalizeProfilePhoto(SAMPLE_GIF_DATA_URI, 'anim.gif')).rejects.toThrow(
        /Unsupported image format/i,
      );

      const over5Mb = Buffer.alloc(MAX_PROFILE_PHOTO_SIZE_BYTES + 1024, 0x41);
      const bigUri = `data:image/jpeg;base64,${over5Mb.toString('base64')}`;
      await expect(validateAndNormalizeProfilePhoto(bigUri, 'huge.jpg')).rejects.toThrow(
        /exceeds the maximum allowed limit of 5 MB/i,
      );
    });

    it('resizes oversized valid avatars to <= 1024x1024 and strips EXIF metadata before Cloudinary upload', async () => {
      // Create a 1600x1200 JPEG with embedded EXIF metadata
      const rawBuf = await sharp({
        create: {
          width: 1600,
          height: 1200,
          channels: 3,
          background: { r: 40, g: 120, b: 200 },
        },
      })
        .withMetadata({ exif: { IFD0: { Copyright: 'Sensitive Camera Info' } } })
        .jpeg()
        .toBuffer();

      const uri = `data:image/jpeg;base64,${rawBuf.toString('base64')}`;
      const processed = await validateAndNormalizeProfilePhoto(uri, 'big-avatar.jpg');

      expect(processed.originalWidth).toBe(1600);
      expect(processed.originalHeight).toBe(1200);
      expect(processed.width).toBe(1024);
      expect(processed.height).toBe(768);

      // Verify EXIF was stripped in normalizedBuffer
      const normalizedMeta = await sharp(processed.normalizedBuffer).metadata();
      expect(normalizedMeta.exif).toBeUndefined();

      // Verify Cloudinary upload receives the normalized Data URI, not the raw 1600x1200 URI
      let sentFileDataUri = '';
      globalThis.fetch = jest.fn().mockImplementation(async (_url: string, opts: any) => {
        const form = opts.body as FormData;
        sentFileDataUri = form.get('file') as string;
        return {
          ok: true,
          json: async () => ({
            secure_url: 'https://res.cloudinary.com/test/normalized.jpg',
            public_id: `exam-system/profile-photos/${adminUser._id}/norm_1`,
            format: 'jpg',
            bytes: processed.sizeBytes,
            width: 1024,
            height: 768,
          }),
        };
      });

      const uploaded = await updateUserProfilePhoto(adminUser._id.toString(), {
        dataUri: uri,
        filename: 'big-avatar.jpg',
      });
      expect(sentFileDataUri).toBe(processed.normalizedDataUri);
      expect(sentFileDataUri).not.toBe(uri);
      expect(uploaded.width).toBe(1024);
      expect(uploaded.height).toBe(768);
    });

    it('accepts > 1 MB (up to 5 MB) valid profile photo JSON payload over HTTP without 413 body limit rejection', async () => {
      // Create a genuine ~1.3 MB noisy PNG (so decoded size > 1 MB, base64 JSON > 1.7 MB)
      const width = 900;
      const height = 900;
      const noise = Buffer.alloc(width * height * 3);
      for (let i = 0; i < noise.length; i++) {
        noise[i] = (i * 131 + (i >> 3)) & 0xff;
      }
      const largePng = await sharp(noise, { raw: { width, height, channels: 3 } })
        .png({ compressionLevel: 0 })
        .toBuffer();

      expect(largePng.length).toBeGreaterThan(1024 * 1024);
      expect(largePng.length).toBeLessThan(MAX_PROFILE_PHOTO_SIZE_BYTES);

      globalThis.fetch = jest.fn().mockImplementation(async (url: string) => {
        if (url.includes('/image/destroy')) {
          return { ok: true, json: async () => ({ result: 'ok' }) };
        }
        return {
          ok: true,
          json: async () => ({
            secure_url: 'https://res.cloudinary.com/test/large_valid.png',
            public_id: `exam-system/profile-photos/${adminUser._id}/large_ok`,
            format: 'png',
            bytes: 500000,
            width: 900,
            height: 900,
          }),
        };
      });

      const res = await request(app)
        .post('/api/auth/profile-photo')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ dataUri: `data:image/png;base64,${largePng.toString('base64')}` });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('accepts genuine JPEG containing embedded <?xml XMP metadata and strips it during normalization', async () => {
      const baseJpeg = await sharp({
        create: {
          width: 16,
          height: 16,
          channels: 3,
          background: { r: 20, g: 80, b: 140 },
        },
      })
        .jpeg()
        .toBuffer();

      const xmpPayload = Buffer.from(
        "http://ns.adobe.com/xap/1.0/\0<?xml version='1.0'?><x:xmpmeta xmlns:x='adobe:ns:meta/'></x:xmpmeta>",
        'utf8',
      );
      const lenBuf = Buffer.alloc(2);
      lenBuf.writeUInt16BE(xmpPayload.length + 2, 0);
      const app1Segment = Buffer.concat([Buffer.from([0xff, 0xe1]), lenBuf, xmpPayload]);
      const jpegWithXmp = Buffer.concat([baseJpeg.subarray(0, 2), app1Segment, baseJpeg.subarray(2)]);

      expect(jpegWithXmp.subarray(0, 4096).toString('utf8')).toContain('<?xml');

      const processed = await validateAndNormalizeProfilePhoto(
        `data:image/jpeg;base64,${jpegWithXmp.toString('base64')}`,
        'camera-xmp.jpg',
      );
      expect(processed.format).toBe('jpeg');
      expect(processed.width).toBe(16);

      const outMeta = await sharp(processed.normalizedBuffer).metadata();
      expect(outMeta.xmp).toBeUndefined();
    });
  });

  describe('2. Concurrent Upload & Removal Safety (OCC & Atomic Lifecycle)', () => {
    it('resolves simultaneous replacements cleanly via OCC and destroys superseded asset without leaving orphans', async () => {
      // Seed an initial photo P0
      let uploadSeq = 0;
      const destroyedIds: string[] = [];

      globalThis.fetch = jest.fn().mockImplementation(async (url: string, opts: any) => {
        if (url.includes('/image/upload')) {
          uploadSeq++;
          const form = opts.body as FormData;
          const publicId = `exam-system/profile-photos/${teacherUser._id}/${form.get('public_id') || uploadSeq}`;
          // Small staggered delay so both reads capture the same initial profilePhotoVersion
          await new Promise((r) => setTimeout(r, uploadSeq === 1 ? 60 : 25));
          return {
            ok: true,
            json: async () => ({
              secure_url: `https://res.cloudinary.com/test/${publicId}.png`,
              public_id: publicId,
              format: 'png',
              bytes: 128,
              width: 1,
              height: 1,
            }),
          };
        }
        if (url.includes('/image/destroy')) {
          const form = opts.body as FormData;
          destroyedIds.push(form.get('public_id') as string);
          return { ok: true, json: async () => ({ result: 'ok' }) };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      });

      const initial = await updateUserProfilePhoto(teacherUser._id.toString(), {
        dataUri: SAMPLE_PNG_DATA_URI,
      });
      const p0 = initial.publicId;

      // Launch two simultaneous replacements
      const [resA, resB] = await Promise.allSettled([
        updateUserProfilePhoto(teacherUser._id.toString(), { dataUri: SAMPLE_PNG_DATA_URI }),
        updateUserProfilePhoto(teacherUser._id.toString(), { dataUri: SAMPLE_JPEG_DATA_URI }),
      ]);

      const fulfilled = [resA, resB].filter((r) => r.status === 'fulfilled') as PromiseFulfilledResult<any>[];
      const rejected = [resA, resB].filter((r) => r.status === 'rejected') as PromiseRejectedResult[];

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0]!.reason as Error).message).toMatch(/concurrent/i);

      const winnerPublicId = fulfilled[0]!.value.publicId;
      const userInDb = await User.findById(teacherUser._id);
      expect(userInDb?.profilePhoto?.publicId).toBe(winnerPublicId);

      // Winning asset must NEVER have been destroyed
      expect(destroyedIds).not.toContain(winnerPublicId);
      // Initial P0 and the superseded upload must both have been destroyed
      expect(destroyedIds).toContain(p0);
      expect(destroyedIds.length).toBeGreaterThanOrEqual(2);
    });

    it('prevents an in-flight upload from resurrecting a deleted photo during simultaneous upload & removal', async () => {
      const destroyedIds: string[] = [];
      let releaseUpload!: () => void;
      const uploadStarted = new Promise<void>((res) => {
        // Triggered inside upload mock
        globalThis.fetch = jest.fn().mockImplementation(async (url: string, opts: any) => {
          if (url.includes('/image/upload')) {
            const form = opts.body as FormData;
            const publicId = `exam-system/profile-photos/${studentUser._id}/${form.get('public_id')}`;
            res();
            await new Promise<void>((resolveHold) => {
              releaseUpload = resolveHold;
            });
            return {
              ok: true,
              json: async () => ({
                secure_url: `https://res.cloudinary.com/test/${publicId}.png`,
                public_id: publicId,
                format: 'png',
                bytes: 100,
                width: 1,
                height: 1,
              }),
            };
          }
          if (url.includes('/image/destroy')) {
            const form = opts.body as FormData;
            destroyedIds.push(form.get('public_id') as string);
            return { ok: true, json: async () => ({ result: 'ok' }) };
          }
          return { ok: false, json: async () => ({}) };
        });
      });

      // Ensure student starts with an existing photo P_existing
      await User.findByIdAndUpdate(studentUser._id, {
        $set: {
          profilePhoto: {
            url: 'https://res.cloudinary.com/test/p_existing.png',
            publicId: 'p_existing',
            format: 'png',
            sizeBytes: 100,
            width: 1,
            height: 1,
            uploadedAt: new Date(),
          },
          profilePhotoVersion: 1,
        },
      });

      // Start replacement upload (pauses mid-Cloudinary transfer)
      const uploadPromise = updateUserProfilePhoto(studentUser._id.toString(), {
        dataUri: SAMPLE_PNG_DATA_URI,
      });
      await uploadStarted;

      // User performs removal while upload is in flight
      const removed = await removeUserProfilePhoto(studentUser._id.toString());
      expect(removed).toBe(true);
      expect(destroyedIds).toContain('p_existing');

      // Allow the in-flight upload to complete
      releaseUpload();
      await expect(uploadPromise).rejects.toThrow(/concurrent/i);

      // Final DB state must still have NO profilePhoto
      const finalUser = await User.findById(studentUser._id);
      expect(finalUser?.profilePhoto).toBeUndefined();
      // Both p_existing and the superseded upload were destroyed
      expect(destroyedIds.length).toBe(2);
    });

    it('proves an asset currently referenced by user.profilePhoto CANNOT be deleted by cleanup jobs', async () => {
      const activePublicId = `exam-system/profile-photos/${studentUser._id}/active_protected`;
      await User.findByIdAndUpdate(studentUser._id, {
        $set: {
          profilePhoto: {
            url: 'https://res.cloudinary.com/test/active.png',
            publicId: activePublicId,
            format: 'png',
            sizeBytes: 100,
            width: 1,
            height: 1,
            uploadedAt: new Date(),
          },
        },
      });

      const destroySpy = jest.fn();
      globalThis.fetch = destroySpy;

      // Suppose a stale/erroneous cleanup job exists for activePublicId
      await enqueueCloudinaryCleanup({
        publicId: activePublicId,
        userId: studentUser._id.toString(),
        reason: CloudinaryCleanupReason.REPLACED,
      });

      const stats = await runCloudinaryCleanupSweepPass();
      expect(stats.skippedReferenced).toBe(1);
      expect(destroySpy).not.toHaveBeenCalled();

      // Cleanup DB state
      await User.findByIdAndUpdate(studentUser._id, { $unset: { profilePhoto: 1 } });
    });

    it('handles concurrent DELETE calls idempotently without duplicate Cloudinary destroys', async () => {
      await User.findByIdAndUpdate(studentUser._id, {
        $set: {
          profilePhoto: {
            url: 'https://res.cloudinary.com/test/del_once.png',
            publicId: 'del_once_id',
            format: 'png',
            sizeBytes: 100,
            width: 1,
            height: 1,
            uploadedAt: new Date(),
          },
        },
      });

      const destroyedIds: string[] = [];
      globalThis.fetch = jest.fn().mockImplementation(async (url: string, opts: any) => {
        if (url.includes('/image/destroy')) {
          destroyedIds.push((opts.body as FormData).get('public_id') as string);
          return { ok: true, json: async () => ({ result: 'ok' }) };
        }
        return { ok: false };
      });

      const [r1, r2] = await Promise.all([
        removeUserProfilePhoto(studentUser._id.toString()),
        removeUserProfilePhoto(studentUser._id.toString()),
      ]);

      expect([r1, r2].filter(Boolean)).toHaveLength(1);
      expect(destroyedIds).toEqual(['del_once_id']);
    });

    it('supports legacy user documents missing profilePhotoVersion in OCC and rejects concurrent conflicts', async () => {
      const legacyUser = await createUser('legacy-occ@univ.edu', UserRole.TEACHER, 'Legacy Teacher');
      await User.collection.updateOne(
        { _id: legacyUser._id },
        { $unset: { profilePhotoVersion: '' } },
      );

      const rawBefore = await User.collection.findOne({ _id: legacyUser._id });
      expect(rawBefore?.profilePhotoVersion).toBeUndefined();

      let seq = 0;
      const destroyedIds: string[] = [];
      globalThis.fetch = jest.fn().mockImplementation(async (url: string, opts: any) => {
        if (url.includes('/image/upload')) {
          seq++;
          const publicId = `exam-system/profile-photos/${legacyUser._id}/legacy_${seq}`;
          await new Promise((r) => setTimeout(r, seq === 1 ? 50 : 20));
          return {
            ok: true,
            json: async () => ({
              secure_url: `https://res.cloudinary.com/test/${publicId}.png`,
              public_id: publicId,
              format: 'png',
              bytes: 100,
              width: 1,
              height: 1,
            }),
          };
        }
        if (url.includes('/image/destroy')) {
          destroyedIds.push((opts.body as FormData).get('public_id') as string);
          return { ok: true, json: async () => ({ result: 'ok' }) };
        }
        return { ok: false };
      });

      const [r1, r2] = await Promise.allSettled([
        updateUserProfilePhoto(legacyUser._id.toString(), { dataUri: SAMPLE_PNG_DATA_URI }),
        updateUserProfilePhoto(legacyUser._id.toString(), { dataUri: SAMPLE_JPEG_DATA_URI }),
      ]);

      const fulfilled = [r1, r2].filter((r) => r.status === 'fulfilled') as PromiseFulfilledResult<any>[];
      const rejected = [r1, r2].filter((r) => r.status === 'rejected') as PromiseRejectedResult[];

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0]!.reason as Error).message).toMatch(/concurrent/i);

      const updatedLegacy = await User.findById(legacyUser._id).lean();
      expect(updatedLegacy?.profilePhotoVersion).toBe(1);
      expect(updatedLegacy?.profilePhoto?.publicId).toBe(fulfilled[0]!.value.publicId);
      expect(destroyedIds).toHaveLength(1);
      expect(destroyedIds[0]).not.toBe(fulfilled[0]!.value.publicId);
    });
  });

  describe('3. Durable Cloudinary Cleanup, Bounded Retries & Crash Recovery', () => {
    it('records PENDING cleanup job with sanitized error when old-asset destroy fails transiently, then recovers on boot sweep', async () => {
      await User.findByIdAndUpdate(teacherUser._id, {
        $set: {
          profilePhoto: {
            url: 'https://res.cloudinary.com/test/transient_old.png',
            publicId: 'transient_old_id',
            format: 'png',
            sizeBytes: 100,
            width: 1,
            height: 1,
            uploadedAt: new Date(),
          },
          profilePhotoVersion: 1,
        },
      });

      // Upload succeeds, destroy fails with error message leaking sensitive env string
      globalThis.fetch = jest.fn().mockImplementation(async (url: string) => {
        if (url.includes('/image/upload')) {
          return {
            ok: true,
            json: async () => ({
              secure_url: 'https://res.cloudinary.com/test/transient_new.png',
              public_id: 'transient_new_id',
              format: 'png',
              bytes: 100,
              width: 1,
              height: 1,
            }),
          };
        }
        if (url.includes('/image/destroy')) {
          throw new Error(`503 Upstream failed with ${env.CLOUDINARY_API_SECRET}`);
        }
        return { ok: false };
      });

      // Profile update must STILL succeed despite destroy failure
      const res = await updateUserProfilePhoto(teacherUser._id.toString(), {
        dataUri: SAMPLE_PNG_DATA_URI,
      });
      expect(res.publicId).toBe('transient_new_id');

      // Durable job must be PENDING with attempts=1 and redacted secret
      const job = await CloudinaryCleanupJob.findOne({ publicId: 'transient_old_id' });
      expect(job).toBeDefined();
      expect(job?.status).toBe(CloudinaryCleanupStatus.PENDING);
      expect(job?.attempts).toBe(1);
      expect(job?.lastError).toContain('[REDACTED]');
      expect(job?.lastError).not.toContain(env.CLOUDINARY_API_SECRET!);

      // Fast-forward nextRetryAt and restore Cloudinary destroy -> simulate boot catch-up recovery
      await CloudinaryCleanupJob.updateOne(
        { _id: job!._id },
        { $set: { nextRetryAt: new Date(Date.now() - 1000) } },
      );
      globalThis.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ result: 'ok' }),
      } as any);

      const bootStats = await runCloudinaryCleanupBootSweep();
      expect(bootStats.completed).toBe(1);

      const completedJob = await CloudinaryCleanupJob.findById(job!._id);
      expect(completedJob?.status).toBe(CloudinaryCleanupStatus.COMPLETED);
    });

    it('stops retrying and transitions to DEAD_LETTER after reaching maxAttempts (bounded retry loop)', async () => {
      await enqueueCloudinaryCleanup({
        publicId: 'always_fail_asset',
        reason: CloudinaryCleanupReason.REMOVED,
        maxAttempts: 3,
      });

      globalThis.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 500,
        json: async () => ({ error: { message: 'Permanent failure' } }),
      } as any);

      for (let i = 0; i < 3; i++) {
        await CloudinaryCleanupJob.updateOne(
          { publicId: 'always_fail_asset' },
          { $set: { nextRetryAt: new Date(Date.now() - 1000) } },
        );
        await runCloudinaryCleanupSweepPass();
      }

      const deadJob = await CloudinaryCleanupJob.findOne({ publicId: 'always_fail_asset' });
      expect(deadJob?.status).toBe(CloudinaryCleanupStatus.DEAD_LETTER);
      expect(deadJob?.attempts).toBe(3);

      // Subsequent sweep does not pick up DEAD_LETTER job
      const fetchSpy = jest.fn();
      globalThis.fetch = fetchSpy;
      const statsAfter = await runCloudinaryCleanupSweepPass();
      expect(statsAfter.discovered).toBe(0);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('rolls back newly uploaded Cloudinary asset if MongoDB write fails', async () => {
      const destroyedIds: string[] = [];
      globalThis.fetch = jest.fn().mockImplementation(async (url: string, opts: any) => {
        if (url.includes('/image/upload')) {
          return {
            ok: true,
            json: async () => ({
              secure_url: 'https://res.cloudinary.com/test/rollback.png',
              public_id: 'rollback_asset_id',
              format: 'png',
              bytes: 100,
              width: 1,
              height: 1,
            }),
          };
        }
        if (url.includes('/image/destroy')) {
          destroyedIds.push((opts.body as FormData).get('public_id') as string);
          return { ok: true, json: async () => ({ result: 'ok' }) };
        }
        return { ok: false };
      });

      jest.spyOn(User, 'findOneAndUpdate').mockRejectedValueOnce(new Error('Simulated Mongo write failure'));

      await expect(
        updateUserProfilePhoto(adminUser._id.toString(), { dataUri: SAMPLE_PNG_DATA_URI }),
      ).rejects.toThrow('Simulated Mongo write failure');

      expect(destroyedIds).toContain('rollback_asset_id');
      const job = await CloudinaryCleanupJob.findOne({ publicId: 'rollback_asset_id' });
      expect(job?.reason).toBe(CloudinaryCleanupReason.DB_ROLLBACK);
      expect(job?.status).toBe(CloudinaryCleanupStatus.COMPLETED);
    });

    it('enforces TTL index strictly on COMPLETED jobs after 7 days while protecting PENDING, locked, and DEAD_LETTER jobs', async () => {
      const indexes = await CloudinaryCleanupJob.collection.indexes();
      const ttlIndex = indexes.find(
        (idx) => idx.key && (idx.key as Record<string, unknown>).completedAt === 1,
      );

      expect(ttlIndex).toBeDefined();
      expect(ttlIndex?.expireAfterSeconds).toBe(604800);
      expect(ttlIndex?.partialFilterExpression).toEqual({
        status: CloudinaryCleanupStatus.COMPLETED,
      });

      await CloudinaryCleanupJob.create([
        {
          publicId: 'ttl_pending_job',
          reason: CloudinaryCleanupReason.REMOVED,
          status: CloudinaryCleanupStatus.PENDING,
          lockedAt: null,
          completedAt: null,
        },
        {
          publicId: 'ttl_locked_job',
          reason: CloudinaryCleanupReason.REMOVED,
          status: CloudinaryCleanupStatus.PENDING,
          lockedAt: new Date(),
          completedAt: null,
        },
        {
          publicId: 'ttl_dead_letter_job',
          reason: CloudinaryCleanupReason.REMOVED,
          status: CloudinaryCleanupStatus.DEAD_LETTER,
          attempts: 5,
          lockedAt: null,
          completedAt: null,
        },
        {
          publicId: 'ttl_completed_job',
          reason: CloudinaryCleanupReason.REMOVED,
          status: CloudinaryCleanupStatus.COMPLETED,
          lockedAt: null,
          completedAt: new Date(),
        },
      ]);

      const docs = await CloudinaryCleanupJob.find({
        publicId: {
          $in: ['ttl_pending_job', 'ttl_locked_job', 'ttl_dead_letter_job', 'ttl_completed_job'],
        },
      }).lean();

      const byId = new Map(docs.map((d) => [d.publicId, d]));
      expect(byId.get('ttl_pending_job')?.completedAt).toBeNull();
      expect(byId.get('ttl_locked_job')?.completedAt).toBeNull();
      expect(byId.get('ttl_dead_letter_job')?.completedAt).toBeNull();
      expect(byId.get('ttl_completed_job')?.completedAt).toBeInstanceOf(Date);
    });
  });

  describe('4. Full Role HTTP Integration Tests & Cross-Account Isolation', () => {
    it('rejects unauthenticated POST and DELETE requests with 401', async () => {
      const postRes = await request(app)
        .post('/api/auth/profile-photo')
        .send({ dataUri: SAMPLE_PNG_DATA_URI });
      expect(postRes.status).toBe(401);

      const delRes = await request(app).delete('/api/auth/profile-photo');
      expect(delRes.status).toBe(401);
    });

    it('blocks body tampering (strict schema rejects target userId) ensuring cross-account isolation', async () => {
      const res = await request(app)
        .post('/api/auth/profile-photo')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          dataUri: SAMPLE_PNG_DATA_URI,
          userId: adminUser._id.toString(),
        });
      expect(res.status).toBe(422);
    });

    it.each([
      { roleName: 'Admin', getToken: () => adminToken, getUser: () => adminUser },
      { roleName: 'Teacher', getToken: () => teacherToken, getUser: () => teacherUser },
      { roleName: 'Student', getToken: () => studentToken, getUser: () => studentUser },
    ])('$roleName can upload via POST, fetch via GET /me, and remove via DELETE without affecting other accounts', async ({ getToken, getUser, roleName }) => {
      const token = getToken();
      const targetUser = getUser();
      const expectedPublicId = `exam-system/profile-photos/${targetUser._id}/${roleName.toLowerCase()}_http`;

      globalThis.fetch = jest.fn().mockImplementation(async (url: string) => {
        if (url.includes('/image/upload')) {
          return {
            ok: true,
            json: async () => ({
              secure_url: `https://res.cloudinary.com/test/${expectedPublicId}.png`,
              public_id: expectedPublicId,
              format: 'png',
              bytes: 200,
              width: 1,
              height: 1,
            }),
          };
        }
        if (url.includes('/image/destroy')) {
          return { ok: true, json: async () => ({ result: 'ok' }) };
        }
        return { ok: false };
      });

      const postRes = await request(app)
        .post('/api/auth/profile-photo')
        .set('Authorization', `Bearer ${token}`)
        .send({ dataUri: SAMPLE_PNG_DATA_URI, filename: `${roleName}.png` });

      expect(postRes.status).toBe(200);
      expect(postRes.body.data.profilePhoto.publicId).toBe(expectedPublicId);

      const meRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.data.user.profilePhoto.publicId).toBe(expectedPublicId);

      const delRes = await request(app)
        .delete('/api/auth/profile-photo')
        .set('Authorization', `Bearer ${token}`);
      expect(delRes.status).toBe(200);
      expect(delRes.body.data.removed).toBe(true);

      const meAfter = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);
      expect(meAfter.status).toBe(200);
      expect(meAfter.body.data.user.profilePhoto).toBeUndefined();
    });
  });

  describe('5. Audit Log Security & No Sensitive Data Leakage', () => {
    it('records PROFILE_PHOTO_UPDATED and PROFILE_PHOTO_REMOVED without logging base64, buffers, or secrets', async () => {
      const logs = await AuditLog.find({
        action: { $in: [AuditAction.PROFILE_PHOTO_UPDATED, AuditAction.PROFILE_PHOTO_REMOVED] },
      }).lean();

      expect(logs.length).toBeGreaterThanOrEqual(6); // 3 roles * (update + remove)

      const serialized = JSON.stringify(logs);
      expect(serialized).not.toContain('data:image/');
      expect(serialized).not.toContain('iVBORw0KGgo');
      expect(serialized).not.toContain(env.CLOUDINARY_API_SECRET!);
      expect(serialized).not.toContain(env.CLOUDINARY_API_KEY!);

      for (const log of logs) {
        expect(log.category).toBe(AuditCategory.USER);
        expect(Object.keys(log.details || {})).not.toContain('dataUri');
      }
    });
  });

  describe('6. Oversized HTTP Error Handling (413) & Admin Dead-Letter Cleanup Management', () => {
    it('returns HTTP 413 PAYLOAD_TOO_LARGE (not 500) when profile-photo JSON payload exceeds 8 MB', async () => {
      const oversizedPayload = JSON.stringify({
        dataUri: `data:image/png;base64,${'A'.repeat(8_600_000)}`,
      });

      const res = await request(app)
        .post('/api/auth/profile-photo')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('Content-Type', 'application/json')
        .send(oversizedPayload);

      expect(res.status).toBe(413);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
    });

    it('restricts dead-letter listing and reprocessing strictly to Admin users', async () => {
      const deadJob = await CloudinaryCleanupJob.create({
        publicId: 'dl_auth_check_asset',
        reason: CloudinaryCleanupReason.REMOVED,
        status: CloudinaryCleanupStatus.DEAD_LETTER,
        attempts: 5,
        maxAttempts: 5,
        lastError: 'Upstream failed',
      });

      // Unauthenticated -> 401
      const unauthList = await request(app).get('/api/users/profile-photo-cleanup/dead-letter');
      expect(unauthList.status).toBe(401);
      const unauthReprocess = await request(app).post(
        `/api/users/profile-photo-cleanup/dead-letter/${deadJob._id}/reprocess`,
      );
      expect(unauthReprocess.status).toBe(401);

      // Teacher & Student -> 403
      for (const nonAdminToken of [teacherToken, studentToken]) {
        const listRes = await request(app)
          .get('/api/users/profile-photo-cleanup/dead-letter')
          .set('Authorization', `Bearer ${nonAdminToken}`);
        expect(listRes.status).toBe(403);

        const repRes = await request(app)
          .post(`/api/users/profile-photo-cleanup/dead-letter/${deadJob._id}/reprocess`)
          .set('Authorization', `Bearer ${nonAdminToken}`);
        expect(repRes.status).toBe(403);
      }
    });

    it('lists DEAD_LETTER jobs with pagination and status counts without leaking secrets', async () => {
      await CloudinaryCleanupJob.create([
        {
          publicId: 'dl_list_1',
          userId: studentUser._id,
          reason: CloudinaryCleanupReason.REPLACED,
          status: CloudinaryCleanupStatus.DEAD_LETTER,
          attempts: 5,
          maxAttempts: 5,
          lastError: `Error leaking ${env.CLOUDINARY_API_SECRET} and ${env.CLOUDINARY_API_KEY}`,
        },
        {
          publicId: 'dl_list_2',
          reason: CloudinaryCleanupReason.REMOVED,
          status: CloudinaryCleanupStatus.DEAD_LETTER,
          attempts: 5,
          maxAttempts: 5,
          lastError: 'Gateway timeout',
        },
        {
          publicId: 'dl_pending_1',
          reason: CloudinaryCleanupReason.REMOVED,
          status: CloudinaryCleanupStatus.PENDING,
        },
        {
          publicId: 'dl_completed_1',
          reason: CloudinaryCleanupReason.REMOVED,
          status: CloudinaryCleanupStatus.COMPLETED,
          completedAt: new Date(),
        },
      ]);

      const page1 = await request(app)
        .get('/api/users/profile-photo-cleanup/dead-letter?page=1&limit=1')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(page1.status).toBe(200);
      expect(page1.body.success).toBe(true);
      expect(page1.body.data.items).toHaveLength(1);
      expect(page1.body.data.total).toBe(2);
      expect(page1.body.data.page).toBe(1);
      expect(page1.body.data.limit).toBe(1);
      expect(page1.body.data.totalPages).toBe(2);
      expect(page1.body.data.counts).toEqual({
        pending: 1,
        completed: 1,
        deadLetter: 2,
      });

      const serialized = JSON.stringify(page1.body);
      expect(serialized).not.toContain(env.CLOUDINARY_API_SECRET!);
      expect(serialized).not.toContain(env.CLOUDINARY_API_KEY!);
    });

    it('handles missing jobs, invalid states, active-reference protection, concurrent reprocessing, and safe retry', async () => {
      // 1. Missing / invalid ObjectId -> 404
      const invalidIdRes = await request(app)
        .post('/api/users/profile-photo-cleanup/dead-letter/not-an-id/reprocess')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(invalidIdRes.status).toBe(404);

      const missingIdRes = await request(app)
        .post(`/api/users/profile-photo-cleanup/dead-letter/${new mongoose.Types.ObjectId()}/reprocess`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(missingIdRes.status).toBe(404);

      // 2. Non-DEAD_LETTER job -> 409
      const pendingJob = await CloudinaryCleanupJob.create({
        publicId: 'dl_invalid_state_pending',
        reason: CloudinaryCleanupReason.REMOVED,
        status: CloudinaryCleanupStatus.PENDING,
      });
      const pendingReprocess = await request(app)
        .post(`/api/users/profile-photo-cleanup/dead-letter/${pendingJob._id}/reprocess`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(pendingReprocess.status).toBe(409);

      // 3. Asset currently referenced by an active user profile -> 409 & never destroyed
      const protectedPublicId = `exam-system/profile-photos/${studentUser._id}/dl_protected`;
      await User.findByIdAndUpdate(studentUser._id, {
        $set: {
          profilePhoto: {
            url: 'https://res.cloudinary.com/test/dl_protected.png',
            publicId: protectedPublicId,
            format: 'png',
            sizeBytes: 100,
            width: 1,
            height: 1,
            uploadedAt: new Date(),
          },
        },
      });
      const protectedDeadJob = await CloudinaryCleanupJob.create({
        publicId: protectedPublicId,
        userId: studentUser._id,
        reason: CloudinaryCleanupReason.REPLACED,
        status: CloudinaryCleanupStatus.DEAD_LETTER,
        attempts: 5,
      });

      const destroySpy = jest.fn();
      globalThis.fetch = destroySpy;

      const protectedRes = await request(app)
        .post(`/api/users/profile-photo-cleanup/dead-letter/${protectedDeadJob._id}/reprocess`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(protectedRes.status).toBe(409);
      expect(destroySpy).not.toHaveBeenCalled();
      const protectedAfter = await CloudinaryCleanupJob.findById(protectedDeadJob._id).lean();
      expect(protectedAfter?.status).toBe(CloudinaryCleanupStatus.COMPLETED);
      await User.findByIdAndUpdate(studentUser._id, { $unset: { profilePhoto: 1 } });

      // 4. Eligible DEAD_LETTER job + concurrent reprocessing -> 1 wins (200), 1 fails (409), then sweeper destroys
      const eligibleJob = await CloudinaryCleanupJob.create({
        publicId: 'dl_eligible_retry_asset',
        reason: CloudinaryCleanupReason.REMOVED,
        status: CloudinaryCleanupStatus.DEAD_LETTER,
        attempts: 5,
        maxAttempts: 5,
        lockedAt: new Date(Date.now() - 10_000),
        lastError: 'Previous transient timeout',
      });

      const [c1, c2] = await Promise.all([
        request(app)
          .post(`/api/users/profile-photo-cleanup/dead-letter/${eligibleJob._id}/reprocess`)
          .set('Authorization', `Bearer ${adminToken}`),
        request(app)
          .post(`/api/users/profile-photo-cleanup/dead-letter/${eligibleJob._id}/reprocess`)
          .set('Authorization', `Bearer ${adminToken}`),
      ]);

      const statuses = [c1.status, c2.status].sort();
      expect(statuses).toEqual([200, 409]);

      const requeued = await CloudinaryCleanupJob.findById(eligibleJob._id).lean();
      expect(requeued?.status).toBe(CloudinaryCleanupStatus.PENDING);
      expect(requeued?.attempts).toBe(0);
      expect(requeued?.lockedAt).toBeNull();
      expect(requeued?.lastError).toBeUndefined();
      expect(requeued?.nextRetryAt.getTime()).toBeLessThanOrEqual(Date.now());

      // Sweep immediately picks up requeued job and destroys it
      globalThis.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ result: 'ok' }),
      } as any);
      const sweepStats = await runCloudinaryCleanupSweepPass();
      expect(sweepStats.completed).toBeGreaterThanOrEqual(1);

      const finalJob = await CloudinaryCleanupJob.findById(eligibleJob._id).lean();
      expect(finalJob?.status).toBe(CloudinaryCleanupStatus.COMPLETED);
    });
  });

  describe('7. Complete Session Persistence Lifecycle (Upload -> Logout -> Login -> Refresh -> /auth/me)', () => {
    it.each([
      { role: UserRole.ADMIN, localPart: 'lifecycle-admin', name: 'Lifecycle Admin' },
      { role: UserRole.TEACHER, localPart: 'lifecycle-teacher', name: 'Lifecycle Teacher' },
      { role: UserRole.STUDENT, localPart: 'lifecycle-student', name: 'Lifecycle Student' },
    ])(
      'persists uploaded photo in MongoDB and restores it across logout, login, token refresh, and /auth/me for $role',
      async ({ role, localPart, name }) => {
        const email = `${localPart}@${env.UNIVERSITY_EMAIL_DOMAIN.toLowerCase()}`;
        const targetUser = await createUser(email, role, name);
        const expectedPublicId = `exam-system/profile-photos/${targetUser._id}/lifecycle`;

        globalThis.fetch = jest.fn().mockImplementation(async (url: string) => {
          if (url.includes('/image/upload')) {
            return {
              ok: true,
              json: async () => ({
                secure_url: `https://res.cloudinary.com/test/${expectedPublicId}.png`,
                public_id: expectedPublicId,
                format: 'png',
                bytes: 256,
                width: 1,
                height: 1,
              }),
            };
          }
          if (url.includes('/image/destroy')) {
            return { ok: true, json: async () => ({ result: 'ok' }) };
          }
          return { ok: false, status: 404, json: async () => ({}) };
        });

        const initialAgent = request.agent(app);

        // 1. Login before photo upload
        const initialLoginRes = await initialAgent
          .post('/api/auth/login')
          .send({ email, password: 'Password123!@#' });
        expect(initialLoginRes.status).toBe(200);
        expect(initialLoginRes.body.data.user.profilePhoto).toBeUndefined();
        const initialAccessToken = initialLoginRes.body.data.accessToken as string;

        // 2. Upload profile photo
        const uploadRes = await initialAgent
          .post('/api/auth/profile-photo')
          .set('Authorization', `Bearer ${initialAccessToken}`)
          .send({ dataUri: SAMPLE_PNG_DATA_URI, filename: 'avatar.png' });
        expect(uploadRes.status).toBe(200);
        const uploadedPhoto = uploadRes.body.data.profilePhoto;
        expect(uploadedPhoto).toEqual(
          expect.objectContaining({
            url: `https://res.cloudinary.com/test/${expectedPublicId}.png`,
            publicId: expectedPublicId,
            format: 'png',
          }),
        );

        // 3. Verify MongoDB stores permanent URL and version
        const storedUser = await User.findById(targetUser._id).lean();
        expect(storedUser?.profilePhoto?.url).toBe(uploadedPhoto.url);
        expect(storedUser?.profilePhoto?.publicId).toBe(expectedPublicId);
        expect(storedUser?.profilePhotoVersion).toBe(1);

        // 4. Logout and verify refresh session is invalidated
        const logoutRes = await initialAgent
          .post('/api/auth/logout')
          .set('Authorization', `Bearer ${initialAccessToken}`);
        expect(logoutRes.status).toBe(200);

        const revokedRefreshRes = await initialAgent.post('/api/auth/refresh');
        expect(revokedRefreshRes.status).toBe(401);

        // 5. Log in again in a fresh session and verify login returns saved photo
        const reloginAgent = request.agent(app);
        const reloginRes = await reloginAgent
          .post('/api/auth/login')
          .send({ email, password: 'Password123!@#' });
        expect(reloginRes.status).toBe(200);
        expect(reloginRes.body.data.user.profilePhoto).toEqual(
          expect.objectContaining({
            url: uploadedPhoto.url,
            publicId: expectedPublicId,
          }),
        );

        // 6. Refresh session and verify rotated session restores saved photo
        const refreshRes = await reloginAgent.post('/api/auth/refresh');
        expect(refreshRes.status).toBe(200);
        expect(refreshRes.body.data.user.profilePhoto).toEqual(
          expect.objectContaining({
            url: uploadedPhoto.url,
            publicId: expectedPublicId,
          }),
        );
        const refreshedAccessToken = refreshRes.body.data.accessToken as string;

        // 7. Fetch /api/auth/me with refreshed token and confirm saved photo is returned
        const meRes = await reloginAgent
          .get('/api/auth/me')
          .set('Authorization', `Bearer ${refreshedAccessToken}`);
        expect(meRes.status).toBe(200);
        expect(meRes.body.data.user.profilePhoto).toEqual(
          expect.objectContaining({
            url: uploadedPhoto.url,
            publicId: expectedPublicId,
          }),
        );
      },
    );
  });
});
