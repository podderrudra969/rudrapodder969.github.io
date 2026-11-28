import React from "react";
import { SupportExperience } from "./SupportExperience";
import { staticUrl } from "../lib/api";

interface SupportViewProps {
  onOpenOrders: () => void;
  onOpenEditor: () => void;
  onOpenVault: () => void;
}

export const SupportView: React.FC<SupportViewProps> = ({
  onOpenOrders,
  onOpenEditor,
  onOpenVault,
}) => {
  const studioBackdrop = staticUrl(
    "/src/assets/images/hero_color_suite_1795585783818.jpg"
  );

  return (
    <main className="relative isolate overflow-x-clip min-h-[calc(100vh-3.5rem)] bg-[#05070a] text-[#f5f5f7]">
      {/* Real diffused cinema studio backdrop refracted cleanly through the iOS dark liquid glass sheets */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#05070a]"
      >
        <img
          src={studioBackdrop}
          alt=""
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover scale-105 opacity-36 blur-md saturate-[1.35]"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#05070a]/72 via-[#05070a]/55 to-[#05070a]/92" />
      </div>

      <SupportExperience
        onOpenOrders={onOpenOrders}
        onOpenEditor={onOpenEditor}
        onOpenVault={onOpenVault}
        titleAs="h1"
      />
    </main>
  );
};
