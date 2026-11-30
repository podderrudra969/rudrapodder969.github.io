import React from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Compass,
  Film,
  FolderOpen,
  LifeBuoy,
  MessageSquareQuote,
  Send,
} from "lucide-react";
import { LiquidGlassSurface } from "@/components/ui/liquid-glass-surface";
import { staticUrl } from "../lib/api";

interface NotFoundViewProps {
  attemptedPath: string;
  onGoHome: () => void;
  onGoBack: () => void;
  onOpenEditor: () => void;
  onOpenVault: () => void;
  onOpenOrders: () => void;
  onOpenSupport: () => void;
  onOpenReviews?: () => void;
}

export const NotFoundView: React.FC<NotFoundViewProps> = ({
  attemptedPath,
  onGoHome,
  onGoBack,
  onOpenEditor,
  onOpenVault,
  onOpenOrders,
  onOpenSupport,
  onOpenReviews,
}) => {
  const backdropImg = staticUrl(
    "/src/assets/images/hero_color_suite_1795585783818.jpg"
  );

  const destinations = [
    {
      label: "Live Timeline",
      sub: "Multi-track cut room & color",
      icon: Film,
      action: onOpenEditor,
    },
    {
      label: "Cloud Vault",
      sub: "5 high-res video masters",
      icon: FolderOpen,
      action: onOpenVault,
    },
    {
      label: "Order Desk",
      sub: "Submit footage & track ID",
      icon: Send,
      action: onOpenOrders,
    },
    {
      label: "Studio Support",
      sub: "Direct Instagram & Gmail",
      icon: LifeBuoy,
      action: onOpenSupport,
    },
    ...(onOpenReviews
      ? [
          {
            label: "Customer Reviews",
            sub: "Verified client quote boxes",
            icon: MessageSquareQuote,
            action: onOpenReviews,
          },
        ]
      : []),
  ];

  return (
    <div className="relative min-h-[calc(100vh-3.5rem)] flex items-center justify-center overflow-hidden bg-[#e9eff6] dark:bg-[#05070a] text-slate-900 dark:text-[#f5f5f7] transition-colors duration-200">
      {/* Diffused studio backdrop for dual-theme liquid glass refraction */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden bg-[#e9eff6] dark:bg-[#05070a] transition-colors duration-200" aria-hidden="true">
        <img
          src={backdropImg}
          alt=""
          className="h-full w-full object-cover opacity-20 dark:opacity-35 scale-105 blur-md brightness-125 dark:brightness-100 saturate-[0.95] dark:saturate-[1.35]"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#f5f8fc]/82 via-[#e9f0f7]/72 to-[#dde6f2]/92 dark:from-[#05070a]/72 dark:via-[#05070a]/55 dark:to-[#05070a]/92" />
      </div>

      <div className="relative z-10 mx-auto w-full max-w-4xl px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
        <LiquidGlassSurface
          radiusClass="rounded-[28px]"
          innerClassName="p-6 sm:p-10 lg:p-12"
        >
          <div className="space-y-8">
            {/* Editorial metadata strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-900/[0.08] dark:border-white/[0.08] pb-4 text-[11px] font-mono uppercase tracking-[0.2em] text-slate-600 dark:text-[#a1a1aa]">
              <span>HTTP 404 · Missing Reel</span>
              <span className="tabular-nums">00:00:00:00 · RUDRA EDITS</span>
            </div>

            {/* Hero 404 display block */}
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
              <div className="space-y-3">
                <div className="flex items-baseline gap-4">
                  <span className="font-display text-6xl sm:text-8xl font-bold tracking-tight text-slate-900 dark:text-[#f5f5f7] tabular-nums leading-none">
                    404
                  </span>
                  <span className="h-2.5 w-2.5 rounded-full bg-primary shrink-0 mb-2" aria-hidden="true" />
                </div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-[#f5f5f7]">
                  Frame Not Found
                </h1>
                <p className="text-sm sm:text-base text-slate-600 dark:text-[#a1a1aa] max-w-xl leading-relaxed">
                  The requested route or timeline session could not be located in the RUDRA EDITS workspace. Verify the URL or jump directly into an active suite below.
                </p>
              </div>
            </div>

            {/* Attempted path readout */}
            <div className="rounded-[18px] bg-slate-900/[0.05] dark:bg-white/[0.06] px-4 py-3 flex items-center justify-between gap-3 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.08)]">
              <span className="text-[11px] uppercase tracking-[0.16em] text-slate-500 dark:text-[#8e8e93] shrink-0">
                Requested Path
              </span>
              <code className="font-mono text-xs text-slate-900 dark:text-[#f5f5f7] truncate">
                {attemptedPath || "/"}
              </code>
            </div>

            {/* Primary recovery actions */}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onGoHome}
                className="inline-flex items-center gap-2 rounded-[16px] bg-primary px-5 py-3 text-xs sm:text-sm font-semibold text-primary-foreground shadow-[0_6px_18px_-4px_rgba(225,29,72,0.5)] hover:bg-primary/90 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <Compass className="h-4 w-4 shrink-0" />
                <span>Return to Studio Home</span>
              </button>

              <button
                type="button"
                onClick={onGoBack}
                className="inline-flex items-center gap-2 rounded-[16px] bg-slate-900/[0.06] hover:bg-slate-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] px-4 py-3 text-xs sm:text-sm font-medium text-slate-900 dark:text-[#f5f5f7] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <ArrowLeft className="h-4 w-4 shrink-0" />
                <span>Previous Frame</span>
              </button>
            </div>

            {/* Quick studio destinations */}
            <div className="pt-2 border-t border-slate-900/[0.08] dark:border-white/[0.08]">
              <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-slate-500 dark:text-[#8e8e93] mb-3">
                Active Studio Destinations
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {destinations.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={item.action}
                      className="group flex items-center justify-between gap-3 rounded-[18px] bg-slate-900/[0.05] hover:bg-slate-900/[0.09] dark:bg-white/[0.06] dark:hover:bg-white/[0.11] px-4 py-3 text-left transition-colors duration-200 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.85)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.09)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-white/80 dark:bg-white/[0.07] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.95),0_2px_6px_rgba(15,23,42,0.06)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.1)]">
                          <Icon className="h-4 w-4 text-primary" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-[#f5f5f7] truncate">
                            {item.label}
                          </p>
                          <p className="text-[11px] text-slate-600 dark:text-[#a1a1aa] truncate">
                            {item.sub}
                          </p>
                        </div>
                      </div>
                      <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-500 dark:text-[#8e8e93] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-slate-900 dark:group-hover:text-white" />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </LiquidGlassSurface>
      </div>
    </div>
  );
};
