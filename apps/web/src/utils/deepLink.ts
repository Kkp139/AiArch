export interface VaultDeepLinkTarget {
  nav: 'vault';
  projectCode: string;
  phase?: string;
  folder?: string;
  docId?: string;
}

const DEFAULT_FALLBACK_ORIGIN = 'https://app.local';

function getRuntimeOrigin(explicitOrigin?: string): string {
  if (explicitOrigin) return explicitOrigin.replace(/\/+$/, '');
  if (typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null') {
    return window.location.origin.replace(/\/+$/, '');
  }
  return DEFAULT_FALLBACK_ORIGIN;
}

/**
 * Builds a shareable full URL pointing to any level of a project vault:
 * Project Root -> Phase -> Folder -> Document/Drawing.
 */
export function buildVaultDeepLinkUrl(
  target: Omit<VaultDeepLinkTarget, 'nav'>,
  explicitOrigin?: string,
): string {
  const origin = getRuntimeOrigin(explicitOrigin);
  const params = new URLSearchParams();
  params.set('nav', 'vault');
  params.set('project', target.projectCode.trim());
  if (target.phase && target.phase.trim()) {
    params.set('phase', target.phase.trim());
  }
  if (target.folder && target.folder.trim()) {
    params.set('folder', target.folder.trim());
  }
  if (target.docId && target.docId.trim()) {
    params.set('doc', target.docId.trim());
  }
  return `${origin}/?${params.toString()}`;
}

/**
 * Parses and strictly validates an internal Vault deep-link URL.
 * Rejects external origins and dangerous schemes (javascript:, data:, etc.)
 * so only links belonging to our own app origin are clickable.
 */
export function parseVaultDeepLinkUrl(
  rawUrl: string,
  allowedOrigin?: string,
): VaultDeepLinkTarget | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;

  const expectedOrigin = getRuntimeOrigin(allowedOrigin);
  let parsed: URL;
  try {
    if (trimmed.startsWith('/?')) {
      parsed = new URL(trimmed, expectedOrigin);
    } else if (/^https?:\/\//i.test(trimmed)) {
      parsed = new URL(trimmed);
    } else {
      return null;
    }
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  // Strict same-origin check to prevent external phishing links from becoming clickable
  if (parsed.origin.toLowerCase() !== expectedOrigin.toLowerCase()) {
    return null;
  }

  const nav = (parsed.searchParams.get('nav') || '').trim().toLowerCase();
  const projectCode = (parsed.searchParams.get('project') || '').trim();
  if (nav !== 'vault' || !projectCode) {
    return null;
  }

  const phase = (parsed.searchParams.get('phase') || '').trim() || undefined;
  const folder = (parsed.searchParams.get('folder') || '').trim() || undefined;
  const docId = (parsed.searchParams.get('doc') || '').trim() || undefined;

  return {
    nav: 'vault',
    projectCode,
    phase,
    folder,
    docId,
  };
}

/**
 * Returns a concise human-readable label for a parsed Vault deep-link chip.
 */
export function describeVaultDeepLink(target: VaultDeepLinkTarget): string {
  const parts: string[] = [target.projectCode];
  if (target.phase) {
    const p = target.phase.toUpperCase();
    if (p === 'CONCEPT') parts.push('Concept Design');
    else if (p === 'CONSTRUCTION') parts.push('Construction Design');
    else if (p === 'OTHER') parts.push('Other');
    else if (p === 'SITE_PHOTOS') parts.push('Site Photos');
    else parts.push(target.phase);
  }
  if (target.folder) {
    parts.push(target.folder);
  }
  if (target.docId) {
    parts.push('Drawing');
  }
  return parts.join(' • ');
}

/**
 * Copies text to clipboard using Navigator Clipboard API with a safe textarea fallback.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export interface DeepLinkAccessProject {
  projectCode: string;
  status?: string;
}

export type DeepLinkAccessResult<T extends DeepLinkAccessProject> =
  | { allowed: true; project: T }
  | { allowed: false; reason: 'PENDING' }
  | { allowed: false; reason: 'DENIED'; message: string };

/**
 * Enforces project assignment, INACTIVE project, and Admin-only Site Photos
 * access rules before navigating to a Vault deep-link.
 */
export function validateVaultDeepLinkAccess<T extends DeepLinkAccessProject>(
  target: VaultDeepLinkTarget,
  opts: {
    userRole?: string;
    projects: T[];
    projectsLoaded: boolean;
  },
): DeepLinkAccessResult<T> {
  if (!opts.projectsLoaded) {
    return { allowed: false, reason: 'PENDING' };
  }

  const matchedProject = opts.projects.find(
    (p) => p.projectCode.toUpperCase() === target.projectCode.toUpperCase(),
  );
  if (!matchedProject) {
    return {
      allowed: false,
      reason: 'DENIED',
      message: 'You do not have access to this project or resource.',
    };
  }

  if (matchedProject.status === 'INACTIVE' && opts.userRole !== 'ADMIN') {
    return {
      allowed: false,
      reason: 'DENIED',
      message: 'You do not have access to this project or resource.',
    };
  }

  const targetPhaseUpper = (target.phase || '').toUpperCase();
  const targetFolderUpper = (target.folder || '').toUpperCase();
  if (
    (targetPhaseUpper === 'SITE_PHOTOS' || targetFolderUpper === '17_SITE_PHOTOS') &&
    opts.userRole !== 'ADMIN'
  ) {
    return {
      allowed: false,
      reason: 'DENIED',
      message: 'You do not have access to this project or resource.',
    };
  }

  return { allowed: true, project: matchedProject };
}

export interface TextSegment {
  type: 'text' | 'vault-link';
  value: string;
  target?: VaultDeepLinkTarget;
}

const URL_CANDIDATE_RE = /(https?:\/\/[^\s<>"']+|\/\?nav=vault[^\s<>"']*)/gi;

/**
 * Splits message/announcement text into plain text and validated same-origin Vault deep-links.
 * External URLs remain plain non-clickable text for security.
 */
export function splitTextWithVaultLinks(
  text: string,
  allowedOrigin?: string,
): TextSegment[] {
  if (!text) return [];
  const segments: TextSegment[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(URL_CANDIDATE_RE)) {
    const rawMatch = match[0];
    const startIdx = match.index ?? 0;

    // Strip trailing sentence punctuation like '.', ',', ')', '!'
    let cleanUrl = rawMatch;
    let trailing = '';
    while (cleanUrl.length > 0 && /[.,!?;:)\]]/.test(cleanUrl[cleanUrl.length - 1])) {
      trailing = cleanUrl[cleanUrl.length - 1] + trailing;
      cleanUrl = cleanUrl.slice(0, -1);
    }

    const parsed = parseVaultDeepLinkUrl(cleanUrl, allowedOrigin);
    if (!parsed) {
      // Not a valid same-origin vault deep link -> leave as plain text
      continue;
    }

    if (startIdx > lastIndex) {
      segments.push({ type: 'text', value: text.slice(lastIndex, startIdx) });
    }
    segments.push({ type: 'vault-link', value: cleanUrl, target: parsed });
    if (trailing) {
      segments.push({ type: 'text', value: trailing });
    }
    lastIndex = startIdx + rawMatch.length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return segments.length > 0 ? segments : [{ type: 'text', value: text }];
}
