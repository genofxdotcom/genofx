import { useQuery } from "@tanstack/react-query";
import { getStaticPage } from "@/lib/cms";

type Fallback = Record<string, any>;

export function useStaticPage(slug: string, fallback: Fallback) {
  const q = useQuery({ queryKey: ["staticPage", slug], queryFn: () => getStaticPage(slug) });
  const data = (q.data ?? fallback) as Fallback;
  const hero = (data?.hero ?? fallback.hero) as any;
  const content = (data?.content ?? fallback.content) as string | undefined;
  const seo = data?.seo;
  return { data, hero, content, seo, isLoading: q.isLoading };
}
