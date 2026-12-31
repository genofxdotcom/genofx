import ReactMarkdown from "react-markdown";
import { HugeiconsIcon } from '@hugeicons/react';
import { CodeIcon as Code } from '@hugeicons/core-free-icons';
import remarkGfm from "remark-gfm";
import { Link } from "react-router-dom";

interface MarkdownWithTOCProps {
  content: string;
}

/**
 * Strip frontmatter from markdown content
 */
function stripFrontmatter(content: string): string {
  const frontmatterRegex = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/;
  return content.replace(frontmatterRegex, "").trim();
}

export const MarkdownWithTOC = ({ content }: MarkdownWithTOCProps) => {
  const cleanContent = stripFrontmatter(content);

  return (
    <div className="prose prose-invert max-w-none">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => {
            const text = String(children);
            const id = text.toLowerCase().replace(/[^a-z0-9\s-]/g, "").trim().replace(/\s+/g, "-");
            return (
              <h1 id={id} className="text-4xl font-semibold mb-8 mt-12 text-foreground scroll-mt-20">
                {children}
              </h1>
            );
          },
          h2: ({ children }) => {
            const text = String(children);
            const id = text.toLowerCase().replace(/[^a-z0-9\s-]/g, "").trim().replace(/\s+/g, "-");
            return (
              <h2 id={id} className="text-2xl font-semibold mb-6 mt-10 text-foreground scroll-mt-20">
                {children}
              </h2>
            );
          },
          h3: ({ children }) => {
            const text = String(children);
            const id = text.toLowerCase().replace(/[^a-z0-9\s-]/g, "").trim().replace(/\s+/g, "-");
            return (
              <h3 id={id} className="text-base font-semibold mb-4 mt-6 text-foreground scroll-mt-20 ml-4">
                {children}
              </h3>
            );
          },
          h4: ({ children }) => {
            const text = String(children);
            const id = text.toLowerCase().replace(/[^a-z0-9\s-]/g, "").trim().replace(/\s+/g, "-");
            return (
              <h4 id={id} className="text-base font-semibold mb-3 mt-4 text-foreground scroll-mt-20 ml-8">
                {children}
              </h4>
            );
          },
          p: ({ children }) => (
            <p className="text-sm leading-relaxed mb-4 text-muted-foreground">
              {children}
            </p>
          ),
          ul: ({ children }) => (
            <ul className="list-disc list-inside space-y-2 mb-4 ml-4">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal list-inside space-y-2 mb-4 ml-4">
              {children}
            </ol>
          ),
          li: ({ children }) => (
            <li className="text-sm text-muted-foreground ml-2">
              {children}
            </li>
          ),
          code: ({ children, ...props }) => {
            const isInline = !('data-language' in props);
            if (isInline) {
              return (
                <code className="bg-muted/50 text-accent px-2 py-1 rounded text-xs font-mono">
                  {children}
                </code>
              );
            }
            return (
              <code className="bg-muted/50 text-accent px-2 py-1 rounded text-xs font-mono">
                {children}
              </code>
            );
          },
          pre: ({ children }) => (
            <div className="bg-muted/30 border border-border rounded-lg p-4 mb-4 overflow-x-auto">
              <div className="flex items-center gap-2 mb-2 text-xs text-muted-foreground">
                <HugeiconsIcon icon={Code} className="w-4 h-4"  />
                <span>Code</span>
              </div>
              <pre className="text-xs font-mono text-foreground">
                {children}
              </pre>
            </div>
          ),
          blockquote: ({ children }) => (
            <blockquote className="border-l-4 border-accent pl-4 py-2 mb-4 italic text-muted-foreground bg-muted/20 rounded-r">
              {children}
            </blockquote>
          ),
          table: ({ children }) => (
            <div className="overflow-x-auto my-6 border border-border rounded-lg">
              <table className="w-full text-sm border-collapse">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-muted/50 border-b border-border">
              {children}
            </thead>
          ),
          th: ({ children }) => (
            <th className="border border-border p-3 text-left font-semibold text-foreground">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border border-border p-3 text-left align-top text-muted-foreground">
              {children}
            </td>
          ),
          a: ({ href, children }) => {
            // Handle internal links (relative paths or /docs/*)
            if (href && (href.startsWith('/') || href.startsWith('#'))) {
              return (
                <Link
                  to={href}
                  className="text-accent hover:text-accent/80 underline transition-colors"
                >
                  {children}
                </Link>
              );
            }
            // Handle external links
            return (
              <a
                href={href}
                className="text-accent hover:text-accent/80 underline transition-colors"
                target="_blank"
                rel="noopener noreferrer"
              >
                {children}
              </a>
            );
          },
          strong: ({ children }) => (
            <strong className="font-semibold text-foreground">
              {children}
            </strong>
          ),
          em: ({ children }) => (
            <em className="italic text-muted-foreground">
              {children}
            </em>
          ),
          hr: () => (
            <hr className="my-8 border-t border-border" />
          ),
        }}
      >
        {cleanContent}
      </ReactMarkdown>
    </div>
  );
};

