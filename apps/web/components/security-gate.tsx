"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { ArrowLeft, Fingerprint, LockKeyhole } from "lucide-react";
import Link from "next/link";
import { confirmWithBiometric, isBiometricAvailable, registerBiometric } from "@/lib/auth/passkey-client";

export function SecurityGate({ pinEnabled = true, hasBiometric = false }: { pinEnabled?: boolean; hasBiometric?: boolean }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [canUseBiometric, setCanUseBiometric] = useState(false);
  const [biometricSupported, setBiometricSupported] = useState(false);
  const [signInNext, setSignInNext] = useState("/admin");
  const automaticBiometricAttempted = useRef(false);

  useEffect(() => {
    setSignInNext(window.location.pathname);
    let active = true;
    void isBiometricAvailable().then(async (supported) => {
      if (!active) return;
      setBiometricSupported(supported);
      setCanUseBiometric(supported && hasBiometric);
      if (supported && hasBiometric && !automaticBiometricAttempted.current) {
        automaticBiometricAttempted.current = true;
        try {
          await confirmWithBiometric();
          if (active) window.location.reload();
        } catch {
          // Keep the alternative PIN and manual fingerprint control without showing an extra notification.
        }
      }
    });
    return () => { active = false; };
  }, [hasBiometric]);

  async function unlockWithBiometric() {
    setLoading(true);
    setError(null);
    try {
      await confirmWithBiometric();
      window.location.reload();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Biometric check failed.");
      setLoading(false);
    }
  }

  async function setupBiometric() {
    setLoading(true);
    setError(null);
    try {
      await registerBiometric(/Android/i.test(navigator.userAgent)
        ? "Android phone"
        : /iPhone|iPad/i.test(navigator.userAgent)
          ? "iPhone / iPad"
          : /Windows/i.test(navigator.userAgent)
            ? "Windows laptop"
            : /Mac/i.test(navigator.userAgent)
              ? "Mac"
              : "This device");
      window.location.reload();
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : "Could not link fingerprint or face unlock.";
      if (/sign in first/i.test(message)) {
        window.location.href = `/centre/login?next=${encodeURIComponent(window.location.pathname)}`;
        return;
      }
      setError(message);
      setLoading(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    const response = await fetch("/api/auth/quick-access", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin }) });
    const result = (await response.json()) as { ok: boolean; error: string; locked: boolean; signInRequired?: boolean };
    if (response.ok && result.ok) window.location.reload();
    else if (result.signInRequired) {
      window.location.href = `/centre/login?next=${encodeURIComponent(signInNext)}`;
      return;
    }
    else setError(result.locked ? "Too many attempts. Try again later." : result.error || "Unable to verify access.");
    setLoading(false);
  }

  return (
    <main className="security-gate">
      <section className="security-gate-panel">
        <div className="security-gate-brand"><span className="brand-mark">D</span><strong>DANTOWN ELECTRICAL</strong></div>
        <div className="security-gate-icon"><LockKeyhole size={24} /></div>
        <p className="eyebrow">Secure access</p>
        <h1>Confirm your workspace.</h1>
        {canUseBiometric && (
          <>
            <p>Use your fingerprint or face to continue to the protected business area.</p>
            <button className="button button-primary" type="button" onClick={unlockWithBiometric} disabled={loading}><Fingerprint size={17} /> {loading ? "Waiting..." : "Unlock with fingerprint / face"}</button>
          </>
        )}
        {!hasBiometric && biometricSupported && pinEnabled && (
          <>
            <button className="button button-secondary" type="button" onClick={setupBiometric} disabled={loading}>
              <Fingerprint size={17} /> {loading ? "Waiting for your fingerprint..." : "Set up fingerprint / face instead"}
            </button>
            <p>Or enter the workspace password below.</p>
          </>
        )}
        {pinEnabled && (
          <>
            <p>{canUseBiometric ? "Or enter" : "Enter"} the workspace password to continue to the protected business area.</p>
            <form onSubmit={submit}>
              <label htmlFor="quick-access-pin">Workspace password</label>
              <input id="quick-access-pin" type="password" maxLength={128} value={pin} onChange={(event) => setPin(event.target.value)} autoComplete="current-password" required />
              <button className="button button-primary" type="submit" disabled={loading || pin.length < 8}>{loading ? "Checking..." : "Continue"}</button>
            </form>
          </>
        )}
        <Link className="security-gate-back" href={`/centre/login?next=${encodeURIComponent(signInNext)}`}>Sign in to staff account first</Link>
        {!pinEnabled && !canUseBiometric && !biometricSupported && <p>Fingerprint or face unlock is not available in this browser. Use the configured workspace password or open this page in a supported browser over HTTPS or localhost.</p>}
        {error && <p className="security-gate-error" role="alert">{error}</p>}
        <Link className="security-gate-back" href="/"><ArrowLeft size={15} /> Back to Dantown</Link>
      </section>
    </main>
  );
}
