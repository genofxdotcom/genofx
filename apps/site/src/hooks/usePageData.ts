import { useQuery } from "@tanstack/react-query";
import { getPageData } from "@/lib/cms";

export function usePageData<T = any>(slug: string, fallback: T) {
  const q = useQuery({ queryKey: ["pageData", slug], queryFn: () => getPageData(slug) });
  const data = (q.data ?? fallback) as T;
  return { data, isLoading: q.isLoading };
}
