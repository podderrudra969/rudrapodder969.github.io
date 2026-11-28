import React from "react";
import { cn } from "@/lib/utils";

interface LiquidGlassSurfaceProps {
  children: React.ReactNode;
  className?: string;
  innerClassName?: string;
  radiusClass?: string;
  innerRadiusClass?: string;
  interactive?: boolean;
  as?: "div" | "section" | "article";
}

/**
 * Apple iOS-style Dark Liquid Glass surface:
 * - Deep smoked obsidian translucency (`rgba(15, 16, 20, 0.62)`)
 * - High-radius optical blur + chromatic saturation (`blur(40px) saturate(185%)`)
 * - Borderless physical elevation with an imperceptible 0.5px top specular catchlight
 * - Zero gradient border wrappers, glowing streaks, or mouse-follow spotlights
 */
export const LiquidGlassSurface: React.FC<LiquidGlassSurfaceProps> = ({
  children,
  className,
  innerClassName,
  radiusClass = "rounded-[26px]",
  interactive = true,
  as: Component = "div",
}) => {
  return (
    <Component
      className={cn(
        "relative overflow-hidden [transform:translate3d(0,0,0)]",
        "bg-[rgba(15,16,20,0.62)] backdrop-blur-[40px] backdrop-saturate-[185%]",
        "text-[#f5f5f7] transition-[background-color,box-shadow] duration-200",
        "shadow-[0_24px_60px_-14px_rgba(0,0,0,0.68),0_4px_16px_-4px_rgba(0,0,0,0.45),inset_0_0.5px_0_rgba(255,255,255,0.1)]",
        interactive && "hover:bg-[rgba(19,20,25,0.68)]",
        radiusClass,
        innerClassName,
        className
      )}
    >
      {children}
    </Component>
  );
};
