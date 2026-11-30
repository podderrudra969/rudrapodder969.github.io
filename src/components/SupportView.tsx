import React from "react";
import { SupportExperience } from "./SupportExperience";
import { staticUrl } from "../lib/api";

interface SupportViewProps {
  onOpenOrders: () => void;
  onOpenEditor: () => void;
  onOpenVault: () => void;
  onOpenReviews?: () => void;
}

export const SupportView: React.FC<SupportViewProps> = ({
  onOpenOrders,
  onOpenEditor,
  onOpenVault,
  onOpenReviews,
}) => {
  const studioBackdrop = staticUrl(
    "/src/assets/images/hero_color_suite_1795585783818.jpg"
  );

  return (
    <main className="relative isolate overflow-x-clip min-h-[calc(100vh-3.5rem)] bg-[#e9eff6] dark:bg-[#05070a] text-slate-900 dark:text-[#f5f5f7] transition-colors duration-200">
      {/* Diffused studio backdrop refracted cleanly through dual-theme liquid glass sheets */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#e9eff6] dark:bg-[#05070a] transition-colors duration-200"
      >
        <img
          src={studioBackdrop}
          alt=""
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover scale-105 opacity-20 dark:opacity-36 blur-md brightness-125 dark:brightness-100 saturate-[0.95] dark:saturate-[1.35] transition-opacity duration-200"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#f5f8fc]/82 via-[#e9f0f7]/72 to-[#dde6f2]/92 dark:from-[#05070a]/72 dark:via-[#05070a]/55 dark:to-[#05070a]/92" />
      </div>

      <SupportExperience
        onOpenOrders={onOpenOrders}
        onOpenEditor={onOpenEditor}
        onOpenVault={onOpenVault}
        onOpenReviews={onOpenReviews}
        titleAs="h1"
      />
    </main>
  );
};
