import { describe, it, expect } from 'vitest';
import ReactDOMServer from 'react-dom/server';
import { UserAvatar, getAvatarInitials, resolveAvatarDisplay } from '../UserAvatar';

describe('UserAvatar component', () => {
  it('computes accurate 1-2 letter initials with fallback', () => {
    expect(getAvatarInitials('Ada Lovelace')).toBe('AL');
    expect(getAvatarInitials('Dr. Grace Murray Hopper')).toBe('DH');
    expect(getAvatarInitials('Administrator')).toBe('A');
    expect(getAvatarInitials('', 'S')).toBe('S');
    expect(getAvatarInitials(undefined)).toBe('U');
  });

  it('renders initials avatar when photoUrl is absent', () => {
    const html = ReactDOMServer.renderToString(
      <UserAvatar name="Alan Turing" size="md" />,
    );
    expect(html).toContain('AT');
    expect(html).not.toContain('<img');
    expect(html).toContain('Alan Turing&#x27;s profile photo');
  });

  it('renders image element when photoUrl is provided', () => {
    const url = 'https://res.cloudinary.com/demo/image/upload/v1/avatar.webp';
    const html = ReactDOMServer.renderToString(
      <UserAvatar name="Alan Turing" photoUrl={url} size="lg" />,
    );
    expect(html).toContain('<img');
    expect(html).toContain(url);
    expect(html).toContain('alt="Alan Turing&#x27;s profile photo"');
  });

  it('falls back to initials on broken image URL and recovers when photoUrl changes', () => {
    const brokenUrl = 'https://res.cloudinary.com/demo/image/upload/v1/broken.png';
    const freshUrl = 'https://res.cloudinary.com/demo/image/upload/v2/fresh.png';

    // Initially valid URL shows image
    expect(resolveAvatarDisplay(brokenUrl, null)).toEqual({
      normalizedUrl: brokenUrl,
      showImage: true,
    });

    // After onError sets failedUrl = brokenUrl, falls back to initials (showImage: false)
    expect(resolveAvatarDisplay(brokenUrl, brokenUrl)).toEqual({
      normalizedUrl: brokenUrl,
      showImage: false,
    });

    // When photoUrl updates to a new URL, automatically recovers without stale failedUrl blocking it
    expect(resolveAvatarDisplay(freshUrl, brokenUrl)).toEqual({
      normalizedUrl: freshUrl,
      showImage: true,
    });
  });

  it('marks avatar decorative with empty alt when adjacent to visible user name', () => {
    const url = 'https://res.cloudinary.com/demo/image/upload/v1/avatar.png';
    const html = ReactDOMServer.renderToString(
      <UserAvatar name="Alan Turing" photoUrl={url} decorative />,
    );
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('alt=""');
  });
});
