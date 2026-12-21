"use client";

import { ArrowRight, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useAuthSession } from "@/components/auth-session-provider";
import { isSmartResumePath, parseSmartResumeSnapshot } from "@/lib/smart-resume";

const STORAGE_KEY_PREFIX = "dantown-smart-resume:v1:";
const STORAGE_EVENT = "dantown-smart-resume-change";

function subscribeToStorage(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(STORAGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(STORAGE_EVENT, onChange);
  };
}

function getServerSnapshot() {
  return null;
}

export function SmartResumeNotice() {
  const pathname = usePathname();
  const router = useRouter();
  const { status, userId } = useAuthSession();
  const [initialPath] = useState(pathname);
  const [dismissedPath, setDismissedPath] = useState<string | null>(null);
  const key = `${STORAGE_KEY_PREFIX}${userId ?? "guest"}`;
  const getSnapshot = useCallback(() => {
    try {
      return window.localStorage.getItem(key);
    } catch (error) {
      console.warn("Smart resume could not be read from this browser.", error);
      return null;
    }
  }, [key]);
  const storedValue = useSyncExternalStore(subscribeToStorage, getSnapshot, getServerSnapshot);
  const snapshot = parseSmartResumeSnapshot(storedValue);

  useEffect(() => {
    if (status !== "ready") return;

    const saveCurrentPath = () => {
      if (!isSmartResumePath(pathname)) return;
      try {
        window.localStorage.setItem(key, JSON.stringify({ pathname, savedAt: Date.now() }));
        if (pathname !== initialPath) {
          window.dispatchEvent(new Event(STORAGE_EVENT));
        }
      } catch (error) {
        console.warn("Smart resume could not be saved in this browser.", error);
      }
    };

    const savedPage = parseSmartResumeSnapshot(getSnapshot());
    const shouldOfferPreviousPage =
      pathname === initialPath && savedPage !== null && savedPage.pathname !== pathname;
    if (!shouldOfferPreviousPage) saveCurrentPath();
    window.addEventListener("pagehide", saveCurrentPath);
    return () => window.removeEventListener("pagehide", saveCurrentPath);
  }, [getSnapshot, initialPath, key, pathname, status]);

  if (
    status !== "ready" ||
    !snapshot ||
    snapshot.pathname === pathname ||
    initialPath !== pathname ||
    dismissedPath === snapshot.pathname
  ) {
    return null;
  }

  return (
    <aside className="smart-resume-notice" aria-label="Continue browsing">
      <div>
        <p className="eyebrow">Pick up where you left off</p>
        <strong>Continue browsing your saved page?</strong>
      </div>
      <button type="button" className="button button-primary" onClick={() => router.push(snapshot.pathname)}>
        Continue <ArrowRight size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="smart-resume-dismiss"
        onClick={() => {
          setDismissedPath(snapshot.pathname);
          try {
            window.localStorage.setItem(key, JSON.stringify({ pathname, savedAt: Date.now() }));
            window.dispatchEvent(new Event(STORAGE_EVENT));
          } catch (error) {
            console.warn("Smart resume could not be saved in this browser.", error);
          }
        }}
        aria-label="Dismiss continue browsing prompt"
      >
        <X size={17} aria-hidden="true" />
      </button>
    </aside>
  );
}
