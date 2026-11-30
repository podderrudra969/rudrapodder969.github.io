import React, { useState } from "react";
import { Check, Copy, Instagram, LifeBuoy, Mail, MessageSquareQuote } from "lucide-react";
import type { StudioUserProfile } from "../lib/firebase";
import { staticUrl } from "../lib/api";
import { copyToClipboard } from "../lib/clipboard";
import { LiquidGlassThemeSlider } from "@/components/ui/liquid-glass-theme-slider";

export type StudioRoute =
  | "overview"
  | "editor"
  | "vault"
  | "orders"
  | "reviews"
  | "support"
  | "not-found";

const INSTAGRAM_URL =
  "https://www.instagram.com/rudra_podder_?lqvp=bjRoNTlwb3NoMnE4";
const SUPPORT_EMAIL = "podderrudra969@gmail.com";

interface TopNavProps {
  activeRoute: StudioRoute;
  userProfile: StudioUserProfile | null;
  isDark: boolean;
  onThemeChange: (isDark: boolean) => void;
  onNavigate: (route: StudioRoute) => void;
  onAuthAction: () => void;
}

export const TopNav: React.FC<TopNavProps> = React.memo(({
  activeRoute,
  userProfile,
  isDark,
  onThemeChange,
  onNavigate,
  onAuthAction,
}) => {
  const [copiedEmail, setCopiedEmail] = useState(false);

  const handleCopyEmail = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    await copyToClipboard(SUPPORT_EMAIL);
    setCopiedEmail(true);
    setTimeout(() => setCopiedEmail(false), 2000);
  };

  return (
    <header className="sticky top-0 z-50 h-14 [transform:translate3d(0,0,0)] bg-white/[0.76] dark:bg-[rgba(14,15,19,0.56)] backdrop-blur-[40px] backdrop-saturate-[185%] text-slate-900 dark:text-[#f5f5f7] transition-colors duration-200 shadow-[0_10px_30px_-12px_rgba(15,23,42,0.12),inset_0_-0.5px_0_rgba(15,23,42,0.08)] dark:shadow-[0_12px_36px_-10px_rgba(0,0,0,0.52),inset_0_-0.5px_0_rgba(255,255,255,0.06)]">
      <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-2 sm:gap-6 px-2.5 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => onNavigate("overview")}
          className="flex items-center gap-2 sm:gap-2.5 font-display text-[13px] sm:text-base font-bold tracking-tight whitespace-nowrap shrink-0 text-slate-900 hover:text-slate-950 dark:text-[#f5f5f7] dark:hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded"
        >
          <img
            src={staticUrl("/assets/aistudio/IMG-20260708-WA0000_78ffaa86.jpg")}
            alt="RUDRA EDITS"
            referrerPolicy="no-referrer"
            className="h-6 w-6 rounded-full object-cover shrink-0"
          />
          <span>RUDRA EDITS</span>
        </button>

        {/* Top-Right Corner: Liquid Glass Theme Slider + Support Group + Sign In */}
        <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 shrink-0">
          <LiquidGlassThemeSlider
            isDark={isDark}
            onChange={onThemeChange}
          />

          <div className="flex items-center gap-0.5 sm:gap-1.5 rounded-[16px] px-1 py-1 sm:px-2 bg-slate-900/[0.05] hover:bg-slate-900/[0.08] dark:bg-white/[0.065] dark:hover:bg-white/[0.09] transition-colors duration-200 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85),0_2px_10px_-4px_rgba(15,23,42,0.08)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1),0_4px_16px_-4px_rgba(0,0,0,0.35)]">
            <a
              href={INSTAGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              title="Instagram Support (@rudra_podder_)"
              aria-label="Instagram Support"
              className="inline-flex items-center gap-1.5 rounded-xl px-1.5 sm:px-2 py-1 text-xs font-medium text-slate-700 hover:text-slate-950 hover:bg-white/75 dark:text-[#e5e5ea] dark:hover:text-white dark:hover:bg-white/[0.09] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <Instagram className="h-3.5 w-3.5 text-primary shrink-0" />
              <span className="hidden md:inline">@rudra_podder_</span>
            </a>

            <div className="hidden sm:block h-3.5 w-px shrink-0 bg-slate-900/[0.12] dark:bg-white/[0.1]" aria-hidden="true" />

            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              title={`Support Gmail: ${SUPPORT_EMAIL}`}
              aria-label="Support Gmail"
              className="inline-flex items-center gap-1.5 rounded-xl px-1.5 sm:px-2 py-1 text-xs font-medium text-slate-700 hover:text-slate-950 hover:bg-white/75 dark:text-[#e5e5ea] dark:hover:text-white dark:hover:bg-white/[0.09] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <Mail className="h-3.5 w-3.5 text-primary shrink-0" />
              <span className="hidden lg:inline font-mono text-[11px]">
                {SUPPORT_EMAIL}
              </span>
            </a>

            <button
              type="button"
              onClick={handleCopyEmail}
              title="Copy support email"
              aria-label="Copy support email"
              className="hidden md:inline-flex items-center justify-center rounded-lg p-1 text-slate-500 hover:text-slate-950 hover:bg-white/75 dark:text-[#98989d] dark:hover:text-white dark:hover:bg-white/[0.09] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              {copiedEmail ? (
                <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>

            <div className="hidden sm:block h-3.5 w-px shrink-0 bg-slate-900/[0.12] dark:bg-white/[0.1]" aria-hidden="true" />

            <button
              type="button"
              onClick={() => onNavigate("reviews")}
              title="Open Customer Reviews"
              aria-label="Customer Reviews"
              className={`hidden sm:inline-flex items-center gap-1.5 rounded-xl px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                activeRoute === "reviews"
                  ? "bg-primary text-primary-foreground shadow-[0_4px_14px_-4px_rgba(225,29,72,0.5)]"
                  : "text-slate-700 hover:text-slate-950 hover:bg-white/75 dark:text-[#e5e5ea] dark:hover:text-white dark:hover:bg-white/[0.09]"
              }`}
            >
              <MessageSquareQuote
                className={`h-3.5 w-3.5 shrink-0 ${
                  activeRoute === "reviews" ? "text-primary-foreground" : "text-primary"
                }`}
              />
              <span>Reviews</span>
            </button>

            <div className="hidden sm:block h-3.5 w-px shrink-0 bg-slate-900/[0.12] dark:bg-white/[0.1]" aria-hidden="true" />

            <button
              type="button"
              onClick={() => onNavigate("support")}
              title="Open Studio Support Page"
              aria-label="Studio Support"
              className={`inline-flex items-center gap-1.5 rounded-xl px-1.5 sm:px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                activeRoute === "support"
                  ? "bg-primary text-primary-foreground shadow-[0_4px_14px_-4px_rgba(225,29,72,0.5)]"
                  : "text-slate-700 hover:text-slate-950 hover:bg-white/75 dark:text-[#e5e5ea] dark:hover:text-white dark:hover:bg-white/[0.09]"
              }`}
            >
              <LifeBuoy
                className={`h-3.5 w-3.5 shrink-0 ${
                  activeRoute === "support" ? "text-primary-foreground" : "text-primary"
                }`}
              />
              <span className="hidden sm:inline">Support</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onAuthAction}
            className="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-1.5 sm:py-2 text-xs font-semibold rounded-xl bg-primary text-primary-foreground shadow-[0_4px_14px_-4px_rgba(225,29,72,0.48)] hover:bg-primary/90 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            {userProfile ? (
              <>
                {userProfile.photoURL && (
                  <img
                    src={userProfile.photoURL}
                    alt={userProfile.displayName}
                    referrerPolicy="no-referrer"
                    className="h-4 w-4 rounded-full object-cover shrink-0"
                  />
                )}
                <span className="max-w-[70px] sm:max-w-[120px] truncate">
                  {userProfile.displayName}
                </span>
              </>
            ) : (
              <span>Sign In</span>
            )}
          </button>
        </div>
      </div>
    </header>
  );
});
