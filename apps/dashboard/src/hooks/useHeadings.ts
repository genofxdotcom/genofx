import { useMemo } from "react";

function slugify(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9\s-]/g, "").trim().replace(/\s+/g, "-");
}

export const useHeadings = (content: string) => {
  const headings = useMemo(() => {
    const lines = content.split(/\n/);
    const acc: { text: string; level: number; id: string }[] = [];
    for (const line of lines) {
      const m = /^\s*(#{1,6})\s+(.+)$/.exec(line);
      if (m) {
        const text = m[2].trim();
        acc.push({ text, level: m[1].length, id: slugify(text) });
      }
    }
    return acc;
  }, [content]);

  return headings;
};
