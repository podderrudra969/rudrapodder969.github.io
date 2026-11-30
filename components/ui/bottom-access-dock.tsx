import React from "react";
import { Compass, Film, FolderOpen, LifeBuoy, MessageSquareQuote, Send } from "lucide-react";
import type { StudioRoute } from "@/src/components/TopNav";

interface BottomAccessDockProps {
  activeRoute: StudioRoute;
  onNavigate: (route: StudioRoute) => void;
  scrollProgress?: number;
}

const ACCESS_ITEMS: {
  id: StudioRoute;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: "overview", label: "Overview", shortLabel: "Home", icon: Compass },
  { id: "editor", label: "Live Timeline", shortLabel: "Timeline", icon: Film },
  { id: "vault", label: "Cloud Vault", shortLabel: "Vault", icon: FolderOpen },
  { id: "orders", label: "Submit Task", shortLabel: "Order", icon: Send },
  { id: "reviews", label: "Reviews", shortLabel: "Reviews", icon: MessageSquareQuote },
  { id: "support", label: "Support", shortLabel: "Support", icon: LifeBuoy },
];

export const BottomAccessDock: React.FC<BottomAccessDockProps> = ({
  activeRoute,
  onNavigate,
  scrollProgress,
}) => {
  return (
    <div className="fixed bottom-2 sm:bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-0.75rem)] sm:w-auto max-w-[calc(100vw-0.75rem)] pointer-events-none">
      <nav
        aria-label="Studio workspace access bar"
        className="pointer-events-auto relative overflow-hidden rounded-[20px] sm:rounded-[22px] px-1 py-1 sm:px-2 sm:py-1.5 [transform:translate3d(0,0,0)] bg-white/[0.78] hover:bg-white/[0.86] dark:bg-[rgba(14,15,19,0.66)] dark:hover:bg-[rgba(18,19,24,0.72)] backdrop-blur-[40px] backdrop-saturate-[185%] transition-colors duration-200 shadow-[0_18px_44px_-12px_rgba(15,23,42,0.16),0_4px_14px_-4px_rgba(15,23,42,0.08),inset_0_0.5px_0_rgba(255,255,255,0.95)] dark:shadow-[0_20px_50px_-12px_rgba(0,0,0,0.72),0_4px_16px_-4px_rgba(0,0,0,0.45),inset_0_0.5px_0_rgba(255,255,255,0.11)]"
      >
        <div className="relative z-10 grid grid-cols-6 sm:flex sm:items-center sm:justify-center gap-0.5 sm:gap-1">
          {ACCESS_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`relative min-w-0 min-h-[42px] sm:min-h-0 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 rounded-[14px] sm:rounded-[16px] px-0.5 py-1.5 sm:px-2.5 sm:py-2 md:px-3.5 text-[10px] sm:text-xs font-medium whitespace-nowrap sm:shrink-0 transition-[background-color,color,box-shadow] duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                  isActive
                    ? "bg-[#e0231c]/90 text-white shadow-[0_4px_16px_-4px_rgba(224,35,28,0.5)]"
                    : "text-slate-700 hover:text-slate-950 hover:bg-slate-900/[0.06] dark:text-[#e5e5ea] dark:hover:text-white dark:hover:bg-white/[0.09]"
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${
                    isActive ? "text-white" : "text-[#e0231c]"
                  }`}
                />
                <span className="hidden md:inline">{item.label}</span>
                <span className="md:hidden leading-none tracking-tight truncate max-w-full">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
        </div>

        {typeof scrollProgress === "number" && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-4 bottom-0 h-[1.5px] rounded-full bg-slate-900/[0.08] dark:bg-white/[0.06] overflow-hidden"
          >
            <div
              className="h-full bg-[#e0231c]/80 transition-[width] duration-75"
              style={{ width: `${Math.max(4, scrollProgress * 100)}%` }}
            />
          </div>
        )}
      </nav>
    </div>
  );
};
