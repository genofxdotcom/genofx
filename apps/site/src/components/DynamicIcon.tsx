import { lazy, Suspense } from "react";
import dynamicIconImports from "lucide-react/dynamicIconImports";
import type { LucideProps } from "lucide-react";
import { cn } from "@/lib/utils";

interface DynamicIconProps {
  name?: string;
  customIcon?: string;
  className?: string;
  color?: string;
  size?: number;
  type?: "lucide" | "image" | "upload" | "svg" | string;
}

export const DynamicIcon = ({ name, customIcon, className, size = 24, color, type }: DynamicIconProps) => {
  // Extract icon data from customIcon (JSON, SVG, URL, name)
  const { svg, url, name: extractedName } = extractIconData(customIcon);

  // SVG code
  if (svg) {
    return (
      <div
        className={cn("flex items-center justify-center [&>svg]:w-full [&>svg]:h-full", className)}
        style={{ width: size, height: size }}
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    );
  }

  // Image URL
  if (url) {
    return (
      <div className={cn("flex items-center justify-center", className)} style={{ width: size, height: size }}>
        <img
          src={url}
          alt={name || extractedName || "icon"}
          className="w-full h-full object-contain"
        />
      </div>
    );
  }

  // Lucide icon (prefer extractedName, then name)
  const lucideName = extractedName || name;
  if (lucideName) {
    const importFn = resolveDynamicIconImport(lucideName);
    if (importFn) {
      const LucideDynamicIcon = lazy(importFn as unknown as () => Promise<{ default: (props: LucideProps) => JSX.Element }>);
      return (
        <Suspense fallback={<div className={cn("bg-muted rounded", className)} style={{ width: size, height: size }} />}>
          <LucideDynamicIcon className={className} size={size} color={color} />
        </Suspense>
      );
    }
  }


function normalizeLucideName(raw: string): string {
  return raw
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/[\s_]+/g, "-")
    .replace(/--+/g, "-")
    .toLowerCase()
    .trim();
}

function resolveDynamicIconImport(rawName: string) {
  const normalized = normalizeLucideName(rawName);
  const candidates = [
    rawName,
    rawName.toLowerCase(),
    normalized,
    normalized.replace(/-/g, ""),
  ] as string[];

  for (const candidate of candidates) {
    const loader = (dynamicIconImports as Record<string, unknown>)[candidate];
    if (loader) {
      return loader;
    }
  }

  return (dynamicIconImports as Record<string, unknown>)["sparkles"];
}
  // Fallback to a placeholder
  return (
    <div
      className={cn("bg-muted rounded flex items-center justify-center", className)}
      style={{ width: size, height: size }}
    >
      <span className="text-xs text-muted-foreground">?</span>
    </div>
  );
};

function extractIconData(raw?: string): { svg?: string; url?: string; name?: string } {
  if (!raw) return {};
  let trimmed = raw.trim();
  // JSON-wrapped icon
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed.icon_svg) return { svg: parsed.icon_svg };
      if (parsed.svg) return { svg: parsed.svg };
      if (parsed.icon_url) return { url: parsed.icon_url };
      if (parsed.value && parsed.type === "svg") return { svg: parsed.value };
      if (parsed.value && parsed.type === "url") return { url: parsed.value };
      if (parsed.name) return { name: parsed.name };
    } catch {}
  }
  // SVG code
  if (trimmed.startsWith("<svg")) return { svg: trimmed };
  // Image URL
  if (/^(https?:)?\/\//i.test(trimmed)) return { url: trimmed };
  // Lucide name fallback
  return { name: trimmed };
}
