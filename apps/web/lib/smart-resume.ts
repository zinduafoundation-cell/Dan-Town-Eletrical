export const SMART_RESUME_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type SmartResumeSnapshot = {
  pathname: string;
  savedAt: number;
};

const RESUMABLE_PATH_PATTERN =
  /^\/(?:|shop(?:\/deals)?|categories(?:\/[a-z0-9][a-z0-9-]*)?|products\/[a-z0-9][a-z0-9-]*|brands(?:\/[a-z0-9][a-z0-9-]*)?|solar|electrical|deals|search|projects(?:\/[a-z0-9][a-z0-9-]*)?)\/?$/i;

export function isSmartResumePath(pathname: string): boolean {
  return RESUMABLE_PATH_PATTERN.test(pathname);
}

export function parseSmartResumeSnapshot(
  value: string | null,
  now = Date.now(),
): SmartResumeSnapshot | null {
  if (!value) return null;

  try {
    const parsed: unknown = JSON.parse(value);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("pathname" in parsed) ||
      !("savedAt" in parsed) ||
      typeof parsed.pathname !== "string" ||
      typeof parsed.savedAt !== "number" ||
      !Number.isFinite(parsed.savedAt) ||
      !isSmartResumePath(parsed.pathname) ||
      parsed.savedAt > now ||
      now - parsed.savedAt > SMART_RESUME_TTL_MS
    ) {
      return null;
    }

    return { pathname: parsed.pathname, savedAt: parsed.savedAt };
  } catch {
    return null;
  }
}
