"use client";

import { KeyRound, Mail } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";

import { useAuth } from "@/contexts/AuthContext";
import { profileApi } from "@/lib/account";

/** The admin's own sign-in: login email and password. */
export default function AdminAccountPage() {
  const { user, refreshUser } = useAuth();
  return (
    <div className="p-6 max-w-2xl mx-auto">
      <h1 className="text-gray-900 text-2xl font-extrabold">Login &amp; password</h1>
      <p className="text-gray-500 text-sm mt-1">
        How you sign in to this admin account. Use an email you receive, so &ldquo;Forgot password&rdquo; can reach you.
      </p>
      <div className="mt-6 space-y-6">
        <EmailCard currentEmail={user?.email ?? ""} onChanged={refreshUser} />
        <PasswordCard />
      </div>
    </div>
  );
}

function EmailCard({ currentEmail, onChanged }: { currentEmail: string; onChanged: () => Promise<unknown> }) {
  const [newEmail, setNewEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const r = await profileApi.changeEmail({ newEmail: newEmail.trim(), currentPassword: password });
      setMsg({ ok: true, text: r.message });
      setNewEmail("");
      setPassword("");
      await onChanged();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Couldn't change the email" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card icon={<Mail className="w-4 h-4" />} title="Login email" note={<>Currently <b className="text-gray-800">{currentEmail}</b></>}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="New login email" type="email" value={newEmail} onChange={setNewEmail} autoComplete="email" />
        <Field label="Current password" type="password" value={password} onChange={setPassword} autoComplete="current-password" />
        <Footer busy={busy} disabled={!newEmail.trim() || !password} label="Change email" msg={msg} />
      </form>
    </Card>
  );
}

function PasswordCard() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const mismatch = !!confirm && next !== confirm;
  const tooShort = !!next && next.length < 8;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (mismatch || tooShort) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await profileApi.changePassword({ currentPassword: current, newPassword: next, confirmPassword: confirm });
      setMsg({ ok: true, text: r.message });
      setCurrent("");
      setNext("");
      setConfirm("");
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Couldn't change the password" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card icon={<KeyRound className="w-4 h-4" />} title="Password" note="At least 8 characters. You stay signed in here after changing it.">
      <form onSubmit={submit} className="space-y-3">
        <Field label="Current password" type="password" value={current} onChange={setCurrent} autoComplete="current-password" />
        <Field label="New password" type="password" value={next} onChange={setNext} autoComplete="new-password"
          hint={tooShort ? "At least 8 characters" : undefined} />
        <Field label="Confirm new password" type="password" value={confirm} onChange={setConfirm} autoComplete="new-password"
          hint={mismatch ? "Doesn't match the new password" : undefined} />
        <Footer busy={busy} disabled={!current || !next || !confirm || mismatch || tooShort} label="Change password" msg={msg} />
      </form>
    </Card>
  );
}

function Card({ icon, title, note, children }: { icon: ReactNode; title: string; note: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
      <div className="flex items-center gap-2 text-gray-900 font-bold">
        <span className="w-7 h-7 rounded-lg bg-violet-100 text-violet-700 flex items-center justify-center">{icon}</span>
        {title}
      </div>
      <p className="text-gray-500 text-sm mt-1 mb-4">{note}</p>
      {children}
    </section>
  );
}

function Field({ label, type, value, onChange, autoComplete, hint }: {
  label: string; type: string; value: string; onChange: (v: string) => void; autoComplete: string; hint?: string;
}) {
  return (
    <label className="block">
      <span className="text-xs font-semibold text-gray-700">{label}</span>
      <input type={type} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} required
        className="mt-1 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm text-gray-900 outline-none focus:border-violet-400 focus:bg-white" />
      {hint && <span className="mt-1 block text-xs text-rose-600">{hint}</span>}
    </label>
  );
}

function Footer({ busy, disabled, label, msg }: { busy: boolean; disabled: boolean; label: string; msg: { ok: boolean; text: string } | null }) {
  return (
    <div className="flex flex-wrap items-center gap-3 pt-1">
      <button type="submit" disabled={busy || disabled}
        className="rounded-full bg-violet-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-violet-700 disabled:opacity-50">
        {busy ? "Saving…" : label}
      </button>
      {msg && <span className={`text-sm ${msg.ok ? "text-emerald-600" : "text-rose-600"}`}>{msg.text}</span>}
    </div>
  );
}
