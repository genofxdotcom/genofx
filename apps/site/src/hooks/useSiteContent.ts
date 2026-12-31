import { useQuery } from "@tanstack/react-query";
import { getSiteContent, /* type SiteContent */ } from "@/lib/cms";

export function useSiteContent() {
  return useQuery<any | null>({ queryKey: ["siteContent"], queryFn: getSiteContent });
}





