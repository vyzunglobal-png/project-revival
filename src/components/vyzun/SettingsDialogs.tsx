import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ActionDialog } from "./ActionDialog";
import { supabase } from "@/integrations/supabase/client";
import { myBlocksKey, myRestrictionsKey } from "@/lib/safety-actions";

const field = "h-10 w-full rounded-xl border border-border bg-transparent px-3 text-sm outline-hidden focus:border-cyan/60";
const DARK = "vz-dark-scope";

/** "Are you sure?" step with a busy state for Log out, Reset and similar actions. */
export function ConfirmDialog({ title, body, confirmLabel, busyLabel, danger, busy, onConfirm, onClose }: { title: string | null; body: string; confirmLabel: string; busyLabel: string; danger?: boolean; busy: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <ActionDialog title={title} description={body} onClose={() => { if (!busy) onClose(); }} className={DARK}>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button variant={danger ? "destructive" : "default"} disabled={busy} onClick={onConfirm}>{busy ? busyLabel : confirmLabel}</Button>
      </div>
    </ActionDialog>
  );
}

/** Set a new password for the signed-in account. */
export function PasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (!open) { setNext(""); setAgain(""); setError(null); } }, [open]);
  async function save() {
    if (next.length < 8) { setError("Use at least 8 characters."); return; }
    if (next !== again) { setError("The two passwords don't match."); return; }
    setBusy(true); setError(null);
    const { error: failed } = await supabase.auth.updateUser({ password: next });
    setBusy(false);
    if (failed) { setError(failed.message || "Your password couldn't be changed. Try again."); return; }
    toast.success("Password changed.");
    onClose();
  }
  return (
    <ActionDialog title={open ? "Change password" : null} description="Choose a new password for signing in to VYZUN." onClose={onClose} className={DARK}>
      <form className="grid gap-3" onSubmit={event => { event.preventDefault(); void save(); }}>
        <label className="grid gap-1 text-xs font-semibold">New password<input type="password" autoComplete="new-password" value={next} onChange={event => setNext(event.target.value)} className={field} /></label>
        <label className="grid gap-1 text-xs font-semibold">Repeat new password<input type="password" autoComplete="new-password" value={again} onChange={event => setAgain(event.target.value)} className={field} /></label>
        {error && <p role="alert" className="text-xs font-semibold text-destructive">{error}</p>}
        <Button type="submit" disabled={busy || !next || !again}>{busy ? "Saving…" : "Save new password"}</Button>
      </form>
    </ActionDialog>
  );
}

function deviceName() {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const system = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "this device";
  return `${browser} on ${system}`;
}

/** This device's session, with a way to sign every other device out. */
export function SessionsDialog({ open, lastSignIn, onClose }: { open: boolean; lastSignIn: string | null | undefined; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  async function signOutOthers() {
    setBusy(true);
    const { error } = await supabase.auth.signOut({ scope: "others" });
    setBusy(false);
    if (error) { toast.error("Other devices couldn't be signed out. Try again."); return; }
    toast.success("Every other device was signed out.");
    onClose();
  }
  return (
    <ActionDialog title={open ? "Active sessions" : null} description="Devices signed in to your account." onClose={onClose} className={DARK}>
      <div className="rounded-xl border border-border px-3 py-2.5">
        <p className="text-sm font-semibold">{open ? deviceName() : ""} <span className="ml-1 rounded-full border border-border px-1.5 py-0.5 text-[10px] font-semibold text-cyan">This device</span></p>
        <p className="text-[11px] text-muted-foreground">{lastSignIn ? `Signed in ${new Date(lastSignIn).toLocaleString()}` : "Signed in now"}</p>
      </div>
      <Button variant="outline" disabled={busy} onClick={() => void signOutOthers()}>{busy ? "Signing out…" : "Sign out of all other devices"}</Button>
    </ActionDialog>
  );
}

type Factor = { id: string; status: string };

/** Authenticator-app codes as a second step at sign-in: turn on, confirm with a code, or turn off. */
export function TwoFactorDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [active, setActive] = useState<Factor | null>(null);
  const [setup, setSetup] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    const { data, error: failed } = await supabase.auth.mfa.listFactors();
    setLoading(false);
    if (failed) { setError("Two-factor status couldn't be loaded. Try again."); return; }
    setActive(data.totp.find(factor => factor.status === "verified") ?? null);
  }
  useEffect(() => { if (open) { setSetup(null); setCode(""); setError(null); void load(); } }, [open]);

  async function start() {
    setBusy(true); setError(null);
    // Unfinished earlier attempts are cleared first, so a new QR code can always be made.
    const { data: existing } = await supabase.auth.mfa.listFactors();
    for (const factor of existing?.all ?? []) if (factor.factor_type === "totp" && factor.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: factor.id });
    const { data, error: failed } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `VYZUN ${new Date().toISOString().slice(0, 19)}` });
    setBusy(false);
    if (failed || !data) { console.error("[settings] two-factor enroll failed", failed); setError(failed?.message || "Two-factor setup couldn't start. Try again."); return; }
    setSetup({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  }

  async function confirm() {
    if (!setup) return;
    setBusy(true); setError(null);
    const { error: failed } = await supabase.auth.mfa.challengeAndVerify({ factorId: setup.id, code: code.trim() });
    setBusy(false);
    if (failed) { setError("That code didn't match. Check your authenticator app and try again."); return; }
    toast.success("Two-factor authentication is on.");
    setSetup(null); setCode("");
    await load();
  }

  async function turnOff() {
    if (!active) return;
    setBusy(true); setError(null);
    const { error: failed } = await supabase.auth.mfa.unenroll({ factorId: active.id });
    setBusy(false);
    if (failed) { setError("Two-factor couldn't be turned off. Sign in again with your code, then retry."); return; }
    await supabase.auth.refreshSession().catch(() => undefined);
    toast.success("Two-factor authentication is off.");
    setActive(null);
  }

  async function cancel() {
    if (setup) await supabase.auth.mfa.unenroll({ factorId: setup.id }).then(() => undefined, () => undefined);
    onClose();
  }

  return (
    <ActionDialog title={open ? "Two-factor authentication" : null} description="A 6-digit code from an authenticator app is asked for each time you sign in." onClose={() => void cancel()} className={DARK}>
      {loading && <p role="status" className="text-sm text-muted-foreground">Checking…</p>}
      {!loading && active && <>
        <p className="rounded-xl border border-border px-3 py-2.5 text-sm font-semibold text-emerald">Two-factor is on for this account.</p>
        <Button variant="outline" disabled={busy} className="border-destructive/60 text-destructive" onClick={() => void turnOff()}>{busy ? "Turning off…" : "Turn off two-factor"}</Button>
      </>}
      {!loading && !active && !setup && <Button disabled={busy} onClick={() => void start()}>{busy ? "Preparing…" : "Set up with an authenticator app"}</Button>}
      {!loading && !active && setup && (
        <form className="grid gap-3" onSubmit={event => { event.preventDefault(); void confirm(); }}>
          <p className="text-xs text-muted-foreground">1. Scan this code with Google Authenticator, Authy or a similar app.</p>
          <img src={setup.qr} alt="Two-factor QR code" className="mx-auto h-44 w-44 rounded-xl bg-white p-2" />
          <p className="break-all rounded-xl border border-border px-3 py-2 text-center font-mono text-xs" aria-label="Setup key">{setup.secret}</p>
          <label className="grid gap-1 text-xs font-semibold">2. Enter the 6-digit code it shows
            <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, ""))} className={field} />
          </label>
          <Button type="submit" disabled={busy || code.length !== 6}>{busy ? "Checking…" : "Turn on two-factor"}</Button>
        </form>
      )}
      {error && <p role="alert" className="text-xs font-semibold text-destructive">{error}</p>}
    </ActionDialog>
  );
}

const KIND_LABEL: Record<string, string> = { block: "Blocked", mute: "Muted", restrict: "Restricted" };

/** Everyone I blocked, muted or restricted, with a way to undo each one. */
export function BlockedAccountsDialog({ open, userId, onClose }: { open: boolean; userId: string | undefined; onClose: () => void }) {
  const cache = useQueryClient();
  const key = ["restricted-accounts", userId] as const;
  const list = useQuery({
    queryKey: key, enabled: open && !!userId, staleTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("user_restrictions").select("id,target_id,kind").eq("user_id", userId ?? "").order("created_at", { ascending: false }).limit(200);
      if (error) throw error;
      const ids = [...new Set((data ?? []).map(row => row.target_id))];
      const { data: people } = ids.length ? await supabase.from("profiles").select("id,username").in("id", ids) : { data: [] };
      const names = new Map((people ?? []).map(person => [person.id, person.username]));
      return (data ?? []).map(row => ({ id: row.id, kind: row.kind, username: names.get(row.target_id) ?? null }));
    },
  });
  async function undo(id: string) {
    const { error } = await supabase.from("user_restrictions").delete().eq("id", id);
    if (error) { toast.error("That couldn't be undone. Try again."); return; }
    toast.success("Removed.");
    void cache.invalidateQueries({ queryKey: key });
    void cache.invalidateQueries({ queryKey: myBlocksKey(userId) });
    void cache.invalidateQueries({ queryKey: myRestrictionsKey(userId) });
    void cache.invalidateQueries({ queryKey: ["direct-chats", userId] });
  }
  return (
    <ActionDialog title={open ? "Blocked & muted accounts" : null} description="Nobody is told when you block, mute or restrict them." onClose={onClose} className={DARK}>
      {!userId && <p className="text-sm text-muted-foreground">Sign in to block or mute people.</p>}
      {list.isLoading && <p role="status" className="text-sm text-muted-foreground">Loading…</p>}
      {list.isError && <Button variant="outline" onClick={() => void list.refetch()}>Couldn't load · Retry</Button>}
      {list.isSuccess && list.data.length === 0 && <p className="text-sm text-muted-foreground">You haven't blocked, muted or restricted anyone.</p>}
      <ul className="grid gap-2">{list.data?.map(row => (
        <li key={row.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-border px-3 py-2">
          <span className="min-w-0"><span className="block truncate text-sm font-semibold">{row.username ? `@${row.username}` : "Account"}</span><span className="block text-[11px] text-muted-foreground">{KIND_LABEL[row.kind] ?? row.kind}</span></span>
          <Button size="sm" variant="outline" onClick={() => void undo(row.id)}>Undo</Button>
        </li>
      ))}</ul>
    </ActionDialog>
  );
}

const GUIDELINES = [
  "Be kind. Bullying, harassment, hate speech and threats are removed.",
  "No doxxing: never share someone's private details, photos or location without consent.",
  "No nudity, sexual content or content that sexualises minors. VYZUN is for ages 13 and up.",
  "Post only what you made or have the right to share.",
  "No scams, spam or pretending to be someone else.",
  "Anonymous does not mean unaccountable: every message is safety-checked and can be reported.",
];

export function GuidelinesDialog({ open, onClose, onReport }: { open: boolean; onClose: () => void; onReport: () => void }) {
  return (
    <ActionDialog title={open ? "Community guidelines & safety" : null} description="What keeps VYZUN safe for everyone." onClose={onClose} className={DARK}>
      <ul className="grid gap-2 text-sm">{GUIDELINES.map(rule => <li key={rule} className="rounded-xl border border-border px-3 py-2">{rule}</li>)}</ul>
      <p className="text-xs text-muted-foreground">To report something, open the ⋯ menu on any post, Reel, chat or profile. In an emergency, contact local emergency services first.</p>
      <Button variant="outline" onClick={onReport}>Report a problem to support</Button>
    </ActionDialog>
  );
}
