import React, { useEffect, useState } from "react";
import type { StudioRole, StudioUserProfile } from "../lib/firebase";
import { staticUrl } from "../lib/api";
import { Check, LogOut, ShieldCheck, X } from "lucide-react";

const ADMIN_EMAILS = new Set([
  "sungjinhu1977@gmail.com",
  "podderrudra969@gmail.com",
]);

interface AuthModalProps {
  open: boolean;
  userProfile: StudioUserProfile | null;
  authLoading: boolean;
  onClose: () => void;
  onGoogleSignIn: () => Promise<void>;
  onUpdateProfile: (displayName: string, studioRole: StudioRole) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  userProfile,
  authLoading,
  onClose,
  onGoogleSignIn,
  onUpdateProfile,
  onSignOut,
}) => {
  const [displayName, setDisplayName] = useState(userProfile?.displayName ?? "");
  const [studioRole, setStudioRole] = useState<StudioRole>(
    userProfile?.studioRole ?? "Lead Editor"
  );
  const [busy, setBusy] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (userProfile) {
      setDisplayName(userProfile.displayName);
      setStudioRole(userProfile.studioRole);
    }
  }, [userProfile]);

  if (!open) return null;

  const isStudioAdmin =
    Boolean(userProfile?.email && ADMIN_EMAILS.has(userProfile.email));

  const handleSignIn = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      await onGoogleSignIn();
      onClose();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Sign-in was cancelled or failed.";
      setErrorMsg(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBusy(true);
    try {
      await onUpdateProfile(displayName, studioRole);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2000);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to update profile.");
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    setBusy(true);
    try {
      await onSignOut();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md overflow-hidden rounded-[24px] border border-white/20 bg-white/85 dark:bg-zinc-950/85 backdrop-blur-2xl backdrop-saturate-150 p-6 sm:p-7 shadow-[inset_0_1px_1.5px_rgba(255,255,255,0.45),0_30px_90px_-20px_rgba(0,0,0,0.85)] space-y-6"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -right-16 h-56 w-56 rounded-full bg-rose-500/20 blur-3xl"
        />

        <div className="relative z-10 flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src={staticUrl("/assets/aistudio/IMG-20260708-WA0000_78ffaa86.jpg")}
              alt="RUDRA EDITS"
              referrerPolicy="no-referrer"
              className="h-10 w-10 rounded-full object-cover border border-border shrink-0"
            />
            <div>
              <h2 className="font-display text-lg font-bold text-foreground">
                {userProfile ? "Studio Account" : "Sign In to RUDRA EDITS"}
              </h2>
              <p className="text-xs text-muted-foreground">
                {userProfile
                  ? "Manage your creative role and live room identity"
                  : "Authenticate to sync timeline edits, assets, and tasks"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account modal"
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {authLoading ? (
          <div className="relative z-10 py-8 text-center text-xs text-muted-foreground">
            Checking session...
          </div>
        ) : !userProfile ? (
          <div className="relative z-10 space-y-5">
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              Sign in with your Google account to persist your editing profile, claim your collaborator badge in shared rooms, and link submitted tasks to your email.
            </p>

            <button
              type="button"
              disabled={busy}
              onClick={handleSignIn}
              className="w-full flex items-center justify-center gap-3 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white text-zinc-900 hover:bg-zinc-50 px-4 py-3 text-sm font-medium shadow-sm transition-colors cursor-pointer disabled:opacity-60"
            >
              <svg className="h-5 w-5 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
              <span>{busy ? "Signing in..." : "Sign in with Google"}</span>
            </button>

            {errorMsg && (
              <p className="text-xs text-destructive font-medium">{errorMsg}</p>
            )}
          </div>
        ) : (
          <form onSubmit={handleSaveProfile} className="relative z-10 space-y-4">
            <div className="flex items-center gap-3 rounded-xl border border-border bg-background/60 p-3">
              {userProfile.photoURL ? (
                <img
                  src={userProfile.photoURL}
                  alt={userProfile.displayName}
                  referrerPolicy="no-referrer"
                  className="h-10 w-10 rounded-full object-cover shrink-0"
                />
              ) : (
                <div className="h-10 w-10 rounded-full bg-primary/20 text-primary flex items-center justify-center font-bold text-sm shrink-0">
                  {userProfile.displayName.slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-semibold text-foreground truncate">
                    {userProfile.displayName}
                  </p>
                  {isStudioAdmin && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-primary">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>Admin</span>
                    </span>
                  )}
                </div>
                <p className="font-mono text-xs text-muted-foreground truncate">
                  {userProfile.email}
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">
                Studio Display Name
              </label>
              <input
                type="text"
                required
                maxLength={60}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full rounded-lg border border-border bg-background/80 px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">
                Studio Discipline
              </label>
              <select
                value={studioRole}
                onChange={(e) => setStudioRole(e.target.value as StudioRole)}
                className="w-full rounded-lg border border-border bg-background/80 px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              >
                <option value="Lead Editor">Lead Editor</option>
                <option value="Senior Colorist">Senior Colorist</option>
                <option value="VFX Supervisor">VFX Supervisor</option>
                <option value="Director">Director</option>
                <option value="Sound Designer">Sound Designer</option>
                <option value="Client">Client</option>
              </select>
            </div>

            {errorMsg && (
              <p className="text-xs text-destructive font-medium">{errorMsg}</p>
            )}

            <div className="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3.5 py-2 text-xs font-medium text-muted-foreground hover:text-destructive hover:border-destructive/40 transition-colors cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>

              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors cursor-pointer disabled:opacity-60"
              >
                {savedNotice ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>Profile Saved</span>
                  </>
                ) : (
                  <span>Save Profile</span>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
