import { useEffect } from "react";

type SEOProps = {
  title?: string;
  description?: string;
  keywords?: string[] | string;
  canonical?: string;
  ogImage?: string;
  noindex?: boolean;
};

export const SEO = ({ title, description, keywords, canonical, ogImage, noindex }: SEOProps) => {
  useEffect(() => {
    if (title) document.title = title;
    const setMeta = (name: string, content: string | undefined) => {
      if (!content) return;
      let el = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
      if (!el) {
        el = document.createElement("meta");
        el.setAttribute("name", name);
        document.head.appendChild(el);
      }
      el.setAttribute("content", content);
    };
    setMeta("description", description);
    const kw = Array.isArray(keywords) ? keywords.join(",") : keywords;
    setMeta("keywords", kw || undefined);
    const robots = document.head.querySelector<HTMLMetaElement>("meta[name=robots]");
    if (noindex) {
      const r = robots || document.createElement("meta");
      r.setAttribute("name", "robots");
      r.setAttribute("content", "noindex, nofollow");
      if (!robots) document.head.appendChild(r);
    }
    const setProperty = (property: string, content: string | undefined) => {
      if (!content) return;
      let el = document.head.querySelector<HTMLMetaElement>(`meta[property="${property}"]`);
      if (!el) {
        el = document.createElement("meta");
        el.setAttribute("property", property);
        document.head.appendChild(el);
      }
      el.setAttribute("content", content);
    };
    setProperty("og:title", title);
    setProperty("og:description", description);
    setProperty("og:image", ogImage);
    if (canonical) {
      let link = document.head.querySelector<HTMLLinkElement>("link[rel=canonical]");
      if (!link) {
        link = document.createElement("link");
        link.setAttribute("rel", "canonical");
        document.head.appendChild(link);
      }
      link.setAttribute("href", canonical);
    }
  }, [title, description, keywords, canonical, ogImage, noindex]);
  return null;
};

