export type SocialPlatform = 'linkedin' | 'instagram' | 'facebook' | 'reddit';
export type ThemePreference = 'light' | 'dark' | 'midnight' | 'system';

export interface SocialLinksInput {
  linkedin: string;
  instagram: string;
  facebook: string;
  reddit: string;
}

export const ALLOWED_SOCIAL_HOSTNAMES: Record<SocialPlatform, readonly string[]> = {
  linkedin: ['linkedin.com', 'www.linkedin.com'],
  instagram: ['instagram.com', 'www.instagram.com'],
  facebook: ['facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.com', 'www.fb.com'],
  reddit: ['reddit.com', 'www.reddit.com', 'old.reddit.com'],
};

export const VALID_THEMES: readonly ThemePreference[] = [
  'light',
  'dark',
  'midnight',
  'system',
] as const;

export const VALID_SEMESTERS = ['Sem 1', 'Sem 2'] as const;

export const MAX_SOCIAL_URL_LENGTH = 200;

export function normalizeEmail(email: string | null | undefined): string {
  return (email ?? '').trim().toLowerCase();
}

export function isVerifiedStudentEmail(
  email: string | null | undefined,
  emailVerified: boolean | null | undefined,
): boolean {
  if (!emailVerified) return false;
  return /^[a-z0-9._%+-]+@tcetmumbai\.in$/.test(normalizeEmail(email));
}

export function isValidTheme(value: unknown): value is ThemePreference {
  return (
    typeof value === 'string' &&
    (VALID_THEMES as readonly string[]).includes(value)
  );
}

export function validateServerSocialUrl(
  platform: SocialPlatform,
  rawValue: unknown,
): { valid: boolean; normalized: string; error?: string } {
  if (rawValue === undefined || rawValue === null || rawValue === '') {
    return { valid: true, normalized: '' };
  }
  if (typeof rawValue !== 'string') {
    return { valid: false, normalized: '', error: `${platform} URL must be a string.` };
  }

  const trimmed = rawValue.trim();
  if (!trimmed) {
    return { valid: true, normalized: '' };
  }

  if (trimmed.length > MAX_SOCIAL_URL_LENGTH) {
    return {
      valid: false,
      normalized: trimmed,
      error: `${platform} URL exceeds ${MAX_SOCIAL_URL_LENGTH} characters.`,
    };
  }

  if (/\s/.test(trimmed)) {
    return {
      valid: false,
      normalized: trimmed,
      error: `${platform} URL cannot contain whitespace.`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      normalized: trimmed,
      error: `${platform} URL is malformed.`,
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      normalized: trimmed,
      error: `${platform} URL must use HTTPS.`,
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      normalized: trimmed,
      error: `${platform} URL cannot include credentials.`,
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_SOCIAL_HOSTNAMES[platform].includes(host)) {
    return {
      valid: false,
      normalized: trimmed,
      error: `${platform} hostname "${host}" is not on the allowlist.`,
    };
  }

  if (!parsed.pathname || parsed.pathname === '/') {
    return {
      valid: false,
      normalized: trimmed,
      error: `${platform} URL must point to a specific profile path.`,
    };
  }

  return { valid: true, normalized: parsed.toString() };
}

export function validateServerSocialLinks(
  raw: unknown,
): { valid: boolean; normalized: SocialLinksInput; error?: string } {
  const input =
    typeof raw === 'object' && raw !== null
      ? (raw as Record<string, unknown>)
      : {};
  const platforms: SocialPlatform[] = [
    'linkedin',
    'instagram',
    'facebook',
    'reddit',
  ];
  const normalized: SocialLinksInput = {
    linkedin: '',
    instagram: '',
    facebook: '',
    reddit: '',
  };

  for (const platform of platforms) {
    const res = validateServerSocialUrl(platform, input[platform]);
    if (!res.valid) {
      return { valid: false, normalized, error: res.error };
    }
    normalized[platform] = res.normalized;
  }

  return { valid: true, normalized };
}

export function clampText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, maxLen);
}
