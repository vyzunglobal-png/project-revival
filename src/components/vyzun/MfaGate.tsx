import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

/** Second step at sign-in: accounts with two-factor on must enter their authenticator code before using the app. */
export function MfaGate({ userId }: { userId: string | undefined }) {
  const [needed, setNeeded] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    if (!userId) { setNeeded(false); return; }
    void supabase.auth.mfa.getAuthenticatorAssuranceLevel().then(({ data }) => {
      if (alive) setNeeded(data?.nextLevel === "aal2" && data.currentLevel !== "aal2");
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [userId]);

  if (!needed) return null;

  async function verify() {
    setBusy(true); setError(null);
    const { data } = await supabase.auth.mfa.listFactors();
    const factor = data?.totp.find(item => item.status === "verified");
    if (!factor) { setBusy(false); setNeeded(false); return; }
    const { error: failed } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() });
    setBusy(false);
    if (failed) { setError("That code didn't match. Check your authenticator app and try again."); return; }
    setNeeded(false); setCode("");
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="Two-factor code" className="vz-dark-scope fixed inset-0 z-[80] grid place-items-center bg-background p-5">
      <form className="w-full max-w-sm space-y-3 rounded-3xl border border-border bg-popover p-5" onSubmit={event => { event.preventDefault(); void verify(); }}>
        <h2 className="font-display text-lg font-semibold">Enter your 6-digit code</h2>
        <p className="text-sm text-muted-foreground">Two-factor authentication is on for this account. Open your authenticator app and enter the code for VYZUN.</p>
        <input autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, ""))} aria-label="6-digit code" className="h-11 w-full rounded-xl border border-border bg-transparent px-3 text-center font-mono text-lg tracking-[0.4em] outline-hidden focus:border-cyan/60" />
        {error && <p role="alert" className="text-xs font-semibold text-destructive">{error}</p>}
        <Button type="submit" disabled={busy || code.length !== 6} className="w-full">{busy ? "Checking…" : "Continue"}</Button>
        <Button type="button" variant="ghost" className="w-full" onClick={() => void supabase.auth.signOut()}>Log out instead</Button>
      </form>
    </div>
  );
}
