import React, { useEffect, useState } from "react";
import {
  AUTHORIZED_APP_URL,
  classifyFirebaseAuthError,
  FIREBASE_PROJECT_ID,
  isStudioAdminEmail,
  type ClassifiedAuthError,
  type StudioRole,
  type StudioUserProfile,
} from "../lib/firebase";
import { copyToClipboard } from "../lib/clipboard";
import { staticUrl } from "../lib/api";
import { Check, Copy, ExternalLink, Lock, LogOut, ShieldCheck, X } from "lucide-react";

interface AuthModalProps {
  open: boolean;
  userProfile: StudioUserProfile | null;
  authLoading: boolean;
  requiredServiceLabel?: string | null;
  onClose: () => void;
  onGoogleSignIn: () => Promise<void>;
  onUpdateProfile: (displayName: string, studioRole: StudioRole) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  userProfile,
  authLoading,
  requiredServiceLabel,
  onClose,
  onGoogleSignIn,
  onUpdateProfile,
  onSignOut,
}) => {
  const isStudioAdmin = isStudioAdminEmail(userProfile?.email);
  const [displayName, setDisplayName] = useState(userProfile?.displayName ?? "");
  const [studioRole, setStudioRole] = useState<StudioRole>(
    isStudioAdmin ? (userProfile?.studioRole ?? "Lead Editor") : "Client"
  );
  const [busy, setBusy] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [authError, setAuthError] = useState<ClassifiedAuthError | null>(null);

  useEffect(() => {
    if (userProfile) {
      setDisplayName(userProfile.displayName);
      setStudioRole(
        isStudioAdminEmail(userProfile.email) ? userProfile.studioRole : "Client"
      );
    }
  }, [userProfile]);

  useEffect(() => {
    if (!open) {
      setErrorMsg(null);
      setAuthError(null);
      setCopiedDomain(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isServiceGate = Boolean(requiredServiceLabel && !userProfile);
  const currentHost =
    typeof window !== "undefined" ? window.location.hostname : "";
  const firebaseAuthSettingsUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings`;

  const handleCopyDomain = async () => {
    if (!currentHost) return;
    await copyToClipboard(currentHost);
    setCopiedDomain(true);
    window.setTimeout(() => setCopiedDomain(false), 2000);
  };

  const handleSignIn = async () => {
    setErrorMsg(null);
    setAuthError(null);
    setBusy(true);
    try {
      await onGoogleSignIn();
      onClose();
    } catch (err) {
      const classified = classifyFirebaseAuthError(err);
      setAuthError(classified);
      setErrorMsg(classified.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBusy(true);
    try {
      await onUpdateProfile(displayName, isStudioAdmin ? studioRole : "Client");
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
      role="dialog"
      aria-modal="true"
      aria-labelledby="studio-auth-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 dark:bg-black/55 backdrop-blur-md p-4 transition-opacity duration-200"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[420px] rounded-[24px] [transform:translate3d(0,0,0)] bg-white/[0.78] dark:bg-[rgba(20,22,28,0.72)] backdrop-blur-[44px] backdrop-saturate-[180%] text-slate-900 dark:text-[#f5f5f7] p-6 sm:p-7 shadow-[0_24px_60px_-16px_rgba(15,23,42,0.18),0_2px_8px_-2px_rgba(15,23,42,0.06),inset_0_0.5px_0_rgba(255,255,255,0.98),inset_0_0_0_0.5px_rgba(15,23,42,0.08)] dark:shadow-[0_28px_70px_-16px_rgba(0,0,0,0.74),0_4px_14px_-4px_rgba(0,0,0,0.42),inset_0_0.5px_0_rgba(255,255,255,0.16),inset_0_0_0_0.5px_rgba(255,255,255,0.08)] space-y-5 transition-colors duration-200"
      >
        {/* Header Row */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {isServiceGate ? (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] bg-slate-900/[0.06] dark:bg-white/[0.08] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.12)]">
                <Lock className="h-[18px] w-[18px] text-slate-800 dark:text-[#f5f5f7]" />
              </div>
            ) : (
              <img
                src={staticUrl("/assets/aistudio/IMG-20260708-WA0000_78ffaa86.jpg")}
                alt="RUDRA EDITS"
                referrerPolicy="no-referrer"
                className="h-10 w-10 rounded-full object-cover shrink-0 shadow-[inset_0_0_0_0.5px_rgba(15,23,42,0.12)] dark:shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.16)]"
              />
            )}
            <div className="min-w-0">
              <h2
                id="studio-auth-dialog-title"
                className="font-display text-lg font-semibold tracking-tight text-slate-900 dark:text-[#f5f5f7] leading-snug"
              >
                {userProfile
                  ? "Studio Account"
                  : isServiceGate
                    ? "Sign in first"
                    : "Sign in to RUDRA EDITS"}
              </h2>
              <p className="text-xs text-slate-600 dark:text-[#a1a1aa] truncate mt-0.5">
                {userProfile
                  ? "Manage your creative role and room identity"
                  : isServiceGate
                    ? `Sign in to open ${requiredServiceLabel}`
                    : "Access all studio services and workspaces"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900/[0.05] hover:bg-slate-900/[0.1] dark:bg-white/[0.07] dark:hover:bg-white/[0.14] text-slate-600 hover:text-slate-950 dark:text-[#a1a1aa] dark:hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="h-px bg-slate-900/[0.07] dark:bg-white/[0.08]" aria-hidden="true" />

        {authLoading ? (
          <div className="py-6 text-center text-xs text-slate-600 dark:text-[#a1a1aa]">
            Checking session...
          </div>
        ) : !userProfile ? (
          <div className="space-y-4">
            <p className="text-[13px] sm:text-sm text-slate-700 dark:text-[#d4d4d8] leading-relaxed">
              {isServiceGate
                ? `Please sign in first before using ${requiredServiceLabel}. Once signed in, every tool on the site—including Live Timeline, Cloud Vault, Order Desk, and Customer Reviews—unlocks automatically.`
                : "Sign in once with your Google account to use the Live Timeline, Cloud Vault, Order Desk, and Customer Reviews."}
            </p>

            {authError?.isUnauthorizedDomain ? (
              <div className="rounded-[14px] bg-rose-500/[0.08] dark:bg-rose-500/[0.12] px-3.5 py-3 space-y-2.5 text-left shadow-[inset_0_0_0_0.5px_rgba(225,29,72,0.2)]">
                <p className="text-xs font-semibold text-rose-700 dark:text-rose-200">
                  Authorize {currentHost || "this domain"} for Google Sign-In
                </p>
                <p className="text-[11px] leading-relaxed text-slate-700 dark:text-zinc-300">
                  Add{" "}
                  <code className="rounded bg-black/10 dark:bg-white/10 px-1 py-0.5 font-mono text-[10px]">
                    {currentHost || "your domain"}
                  </code>{" "}
                  in Firebase Console → Authentication → Settings → Authorized domains, or sign in on the authorized studio app.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {currentHost && (
                    <button
                      type="button"
                      onClick={handleCopyDomain}
                      className="inline-flex items-center gap-1 rounded-[10px] bg-white/80 dark:bg-white/10 px-2.5 py-1.5 text-[11px] font-medium text-slate-800 dark:text-zinc-100 hover:bg-white dark:hover:bg-white/15 transition-colors cursor-pointer"
                    >
                      {copiedDomain ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copy domain</span>
                        </>
                      )}
                    </button>
                  )}
                  <a
                    href={firebaseAuthSettingsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-[10px] bg-white/80 dark:bg-white/10 px-2.5 py-1.5 text-[11px] font-medium text-slate-800 dark:text-zinc-100 hover:bg-white dark:hover:bg-white/15 transition-colors"
                  >
                    <span>Auth Settings</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  <a
                    href={AUTHORIZED_APP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-[10px] bg-slate-900 text-white dark:bg-white dark:text-slate-950 px-2.5 py-1.5 text-[11px] font-medium hover:opacity-90 transition-opacity"
                  >
                    <span>Open Hosted App</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            ) : (
              errorMsg && (
                <p className="rounded-[12px] bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300">
                  {errorMsg}
                </p>
              )
            )}

            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={handleSignIn}
                className="w-full flex items-center justify-center gap-2.5 rounded-[14px] bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-100 px-4 py-3 text-sm font-semibold shadow-[0_6px_18px_-6px_rgba(15,23,42,0.35)] dark:shadow-[0_6px_18px_-6px_rgba(0,0,0,0.45)] transition-colors cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <svg className="h-[18px] w-[18px] shrink-0" viewBox="0 0 48 48" aria-hidden="true">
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

              <button
                type="button"
                onClick={onClose}
                className="w-full rounded-[14px] bg-slate-900/[0.04] hover:bg-slate-900/[0.08] dark:bg-white/[0.05] dark:hover:bg-white/[0.1] px-4 py-2.5 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-[#a1a1aa] dark:hover:text-[#f5f5f7] transition-colors cursor-pointer"
              >
                Continue browsing overview
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="flex items-center gap-3 rounded-[14px] bg-slate-900/[0.04] dark:bg-white/[0.05] p-3 shadow-[inset_0_0_0_0.5px_rgba(15,23,42,0.06)] dark:shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.08)]">
              {userProfile.photoURL ? (
                <img
                  src={userProfile.photoURL}
                  alt={userProfile.displayName}
                  referrerPolicy="no-referrer"
                  className="h-10 w-10 rounded-full object-cover shrink-0"
                />
              ) : (
                <div className="h-10 w-10 rounded-full bg-slate-900/[0.08] dark:bg-white/[0.12] text-slate-900 dark:text-white flex items-center justify-center font-semibold text-sm shrink-0">
                  {userProfile.displayName.slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-semibold text-slate-900 dark:text-[#f5f5f7] truncate">
                    {userProfile.displayName}
                  </p>
                  {isStudioAdmin && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-primary shrink-0">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>Admin</span>
                    </span>
                  )}
                </div>
                <p className="font-mono text-xs text-slate-500 dark:text-[#8e8e93] truncate">
                  {userProfile.email}
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700 dark:text-[#d4d4d8]">
                Studio Display Name
              </label>
              <input
                type="text"
                required
                maxLength={60}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full rounded-[12px] border border-slate-900/[0.1] dark:border-white/[0.12] bg-white/75 dark:bg-white/[0.05] px-3 py-2 text-sm text-slate-900 dark:text-[#f5f5f7] focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700 dark:text-[#d4d4d8]">
                {isStudioAdmin ? "Studio Discipline" : "Account Role"}
              </label>
              {isStudioAdmin ? (
                <select
                  value={studioRole}
                  onChange={(e) => setStudioRole(e.target.value as StudioRole)}
                  className="w-full rounded-[12px] border border-slate-900/[0.1] dark:border-white/[0.12] bg-white/75 dark:bg-white/[0.05] [color-scheme:light] dark:[color-scheme:dark] px-3 py-2 text-sm text-slate-900 dark:text-[#f5f5f7] focus:outline-none focus:ring-2 focus:ring-primary/40"
                >
                  <option value="Lead Editor" className="bg-white text-slate-900 dark:bg-zinc-900 dark:text-zinc-100">Lead Editor</option>
                  <option value="Senior Colorist" className="bg-white text-slate-900 dark:bg-zinc-900 dark:text-zinc-100">Senior Colorist</option>
                  <option value="VFX Supervisor" className="bg-white text-slate-900 dark:bg-zinc-900 dark:text-zinc-100">VFX Supervisor</option>
                  <option value="Director" className="bg-white text-slate-900 dark:bg-zinc-900 dark:text-zinc-100">Director</option>
                  <option value="Sound Designer" className="bg-white text-slate-900 dark:bg-zinc-900 dark:text-zinc-100">Sound Designer</option>
                  <option value="Client" className="bg-white text-slate-900 dark:bg-zinc-900 dark:text-zinc-100">Client</option>
                </select>
              ) : (
                <div className="w-full rounded-[12px] border border-slate-900/[0.08] dark:border-white/[0.1] bg-slate-900/[0.04] dark:bg-white/[0.04] px-3 py-2 text-sm font-medium text-slate-800 dark:text-[#f5f5f7]">
                  Client
                </div>
              )}
            </div>

            {errorMsg && (
              <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">{errorMsg}</p>
            )}

            <div className="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-[12px] border border-slate-900/[0.1] dark:border-white/[0.12] px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-rose-600 hover:border-rose-500/40 dark:text-[#a1a1aa] dark:hover:text-rose-400 transition-colors cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>

              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-[12px] bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors cursor-pointer disabled:opacity-60"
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
