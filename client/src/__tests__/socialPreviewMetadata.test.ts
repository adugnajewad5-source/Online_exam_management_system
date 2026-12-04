import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const CLIENT_ROOT = path.resolve(__dirname, '../..');
const CANONICAL_URL = 'https://online-exam-management-system-ttfs.vercel.app';
const OG_IMAGE_URL = `${CANONICAL_URL}/og-preview.png`;

function readPngDimensions(buffer: Buffer): { width: number; height: number } {
  const pngSignature = '89504e470d0a1a0a';
  expect(buffer.subarray(0, 8).toString('hex')).toBe(pngSignature);
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  return { width, height };
}

describe('Static Open Graph & Telegram Link Preview Metadata', () => {
  it('defines complete Open Graph, Twitter Card, and canonical tags in index.html', () => {
    const html = fs.readFileSync(path.join(CLIENT_ROOT, 'index.html'), 'utf8');

    expect(html).toContain('<title>Online Exam Management System');
    expect(html).toContain(`href="${CANONICAL_URL}/"`);
    expect(html).not.toContain('localhost');

    expect(html).toContain('property="og:type" content="website"');
    expect(html).toContain(`property="og:url" content="${CANONICAL_URL}/"`);
    expect(html).toContain('property="og:title" content="Online Exam Management System"');
    expect(html).toContain('property="og:description"');
    expect(html).toContain(`property="og:image"\n      content="${OG_IMAGE_URL}"`);
    expect(html).toContain(`property="og:image:secure_url"\n      content="${OG_IMAGE_URL}"`);
    expect(html).toContain('property="og:image:width" content="1200"');
    expect(html).toContain('property="og:image:height" content="630"');

    expect(html).toContain('name="twitter:card" content="summary_large_image"');
    expect(html).toContain('name="twitter:title" content="Online Exam Management System"');
    expect(html).toContain('name="twitter:description"');
    expect(html).toContain(`name="twitter:image"\n      content="${OG_IMAGE_URL}"`);
  });

  it('ships a 1200x630 PNG preview image and crawler-accessible robots.txt', () => {
    const imagePath = path.join(CLIENT_ROOT, 'public/og-preview.png');
    expect(fs.existsSync(imagePath)).toBe(true);

    const pngBuffer = fs.readFileSync(imagePath);
    const { width, height } = readPngDimensions(pngBuffer);
    expect(width).toBe(1200);
    expect(height).toBe(630);
    expect(pngBuffer.length).toBeGreaterThan(10_000);

    const robotsPath = path.join(CLIENT_ROOT, 'public/robots.txt');
    expect(fs.existsSync(robotsPath)).toBe(true);
    const robots = fs.readFileSync(robotsPath, 'utf8');
    expect(robots).toContain('Allow: /og-preview.png');
  });
});
