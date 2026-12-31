import { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface PluginContainerProps {
  children: ReactNode;
  className?: string;
}

export function PluginContainer({ children, className }: PluginContainerProps) {
  return (
    <div className={cn("space-y-6 bg-background min-h-full p-6", className)}>
      {children}
    </div>
  );
}

interface PluginHeaderProps {
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export function PluginHeader({ title, description, action, className }: PluginHeaderProps) {
  return (
    <div className={cn("flex items-center justify-between", className)}>
      <div>
        <h1 className="pl-4 text-3xl font-semibold mb-2">{title}</h1>
      </div>
      {action && <div>{action}</div>}
    </div>
  );
}

interface PluginSectionProps {
  children: ReactNode;
  className?: string;
}

function PluginSection({ children, className }: PluginSectionProps) {
  const isDark = typeof document !== "undefined" && document.documentElement.classList.contains("dark");
  const fallbackBase = isDark
    ? "0 2px 6px rgba(0, 0, 0, 0.35), 0 10px 24px rgba(0, 0, 0, 0.45)"
    : "0 2px 6px rgba(0, 0, 0, 0.10), 0 10px 24px rgba(0, 0, 0, 0.16)";
  const fallbackHover = isDark
    ? "0 6px 18px rgba(0, 0, 0, 0.45), 0 16px 32px rgba(0, 0, 0, 0.55)"
    : "0 6px 18px rgba(0, 0, 0, 0.18), 0 16px 32px rgba(0, 0, 0, 0.22)";

  return (
    <div
      className={cn("bg-card/60 backdrop-blur-xl rounded-lg p-6", className)}
      style={{ boxShadow: `var(--shadow-card, ${fallbackBase})`, border: "1px solid hsl(var(--border))", transform: "translateY(0)", transition: "box-shadow 150ms ease, transform 150ms ease" }}
      onMouseEnter={(e) => {
        (e.currentTarget as HTMLDivElement).style.boxShadow = `var(--shadow-card-hover, ${fallbackHover})`;
        (e.currentTarget as HTMLDivElement).style.transform = "translateY(-2px)";
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLDivElement).style.boxShadow = `var(--shadow-card, ${fallbackBase})`;
        (e.currentTarget as HTMLDivElement).style.transform = "translateY(0)";
      }}
    >
      {children}
    </div>
  );
}

interface PluginGridProps {
  children: ReactNode;
  columns?: 1 | 2 | 3 | 4;
  className?: string;
}

export function PluginGrid({ children, columns = 3, className }: PluginGridProps) {
  const gridClass = {
    1: "grid-cols-1",
    2: "grid-cols-1 md:grid-cols-2",
    3: "grid-cols-1 md:grid-cols-3",
    4: "grid-cols-1 md:grid-cols-2 lg:grid-cols-4"
  }[columns];

  return (
    <div className={cn("grid gap-4", gridClass, className)}>
      {children}
    </div>
  );
}
