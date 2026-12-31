import { ReactNode } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { HugeiconsIcon } from '@hugeicons/react';
import type { IconSvgElement } from '@hugeicons/react';
import { cn } from "@/lib/utils";

interface PluginCardProps {
  title: string;
  description?: string;
  icon?: IconSvgElement;
  children: ReactNode;
  className?: string;
  headerClassName?: string;
}

export function PluginCard({ 
  title, 
  description, 
  icon, 
  children, 
  className,
  headerClassName 
}: PluginCardProps) {
  return (
    <Card className={cn("h-full", className)}>
      <CardHeader className={cn("pb-3", headerClassName)}>
        <CardTitle className={cn("text-sm font-medium break-words whitespace-normal", icon && "flex items-center gap-2")}> 
          {icon && <HugeiconsIcon icon={icon} className="h-4 w-4" />}
          {title}
        </CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className="break-words whitespace-normal">
        {children}
      </CardContent>
    </Card>
  );
}

interface PluginMetricCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon?: IconSvgElement;
  badge?: ReactNode;
  className?: string;
}

export function PluginMetricCard({ 
  title, 
  value, 
  subtitle, 
  icon, 
  badge,
  className 
}: PluginMetricCardProps) {
  return (
    <PluginCard 
      title={title} 
      icon={icon}
      className={className}
    >
      <div className="text-2xl font-semibold">{value}</div>
      {subtitle && <p className="text-xs text-muted-foreground mt-1">{subtitle}</p>}
      {badge && <div className="mt-2">{badge}</div>}
    </PluginCard>
  );
}
