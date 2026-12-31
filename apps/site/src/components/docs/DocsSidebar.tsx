import React, { useState, useMemo } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowDown01Icon as ChevronDown } from '@hugeicons/core-free-icons';
import { useLocation, useNavigate } from 'react-router-dom';
import { DocArticle, DocCategory } from '../../types/docs';
import { cn } from '@/lib/utils';

interface DocsSidebarProps {
  articles?: DocArticle[];
  categories?: DocCategory[];
  currentSlug?: string;
  onItemClick?: () => void;
}

export function DocsSidebar({ 
  articles = [], 
  categories = [],
  currentSlug,
  onItemClick 
}: DocsSidebarProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [expandedCategories, setExpandedCategories] = useState<string[]>([]);

  // Group articles by category
  const groupedArticles = useMemo(() => {
    const groups = new Map<string, DocArticle[]>();
    
    articles.forEach(article => {
      const category = article.category || 'other';
      if (!groups.has(category)) {
        groups.set(category, []);
      }
      groups.get(category)!.push(article);
    });

    // Sort articles within each category by order
    groups.forEach(items => {
      items.sort((a, b) => (a.order || 0) - (b.order || 0));
    });

    return groups;
  }, [articles]);

  // Get sorted categories
  const sortedCategories = useMemo(() => {
    const sorted = Array.from(groupedArticles.keys())
      .map(categoryId => {
        const category = categories.find(c => c.id === categoryId);
        return {
          id: categoryId,
          name: category?.name || categoryId.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' '),
          icon: category?.icon || 'FileText',
          order: category?.order ?? 999,
        };
      })
      .sort((a, b) => a.order - b.order);
    
    return sorted;
  }, [groupedArticles, categories]);

  const toggleCategory = (categoryId: string) => {
    setExpandedCategories((prev) =>
      prev.includes(categoryId)
        ? prev.filter((c) => c !== categoryId)
        : [...prev, categoryId]
    );
  };

  const handleItemClick = (slug: string) => {
    navigate(`/docs/${slug}`);
    onItemClick?.();
  };

  const isItemActive = (slug: string) => {
    return currentSlug === slug || location.pathname === `/docs/${slug}`;
  };

  return (
    <div className="flex flex-col h-full bg-background ring-1 ring-border/40 overflow-hidden">
      {/* Logo/Header */}
      <div className="border-b border-border px-4 py-4 flex-shrink-0">
        <h2 className="text-base font-semibold">Documentation</h2>
      </div>

      {/* Categories */}
      <nav className="flex-1 overflow-auto px-2 py-4">
        {sortedCategories.map((category) => {
          const categoryArticles = groupedArticles.get(category.id) || [];
          const isExpanded = expandedCategories.includes(category.id);

          return (
            <div key={category.id} className="mb-4">
              {/* Category Header */}
              <button
                onClick={() => toggleCategory(category.id)}
                className={cn(
                  "flex w-full items-center justify-between rounded px-2 py-2 text-sm font-semibold transition-colors",
                  "hover:bg-accent/10 hover:text-accent"
                )}
              >
                <span>{category.name}</span>
                <HugeiconsIcon icon={ChevronDown}
                  className={cn(
                    "h-4 w-4 transition-transform",
                    isExpanded && "rotate-180"
                  )}
                 />
              </button>

              {/* Category Items */}
              {isExpanded && (
                <div className="mt-2 space-y-1">
                  {categoryArticles.map((article) => (
                    <button
                      key={article.id}
                      onClick={() => handleItemClick(article.id)}
                      className={cn(
                        "block w-full rounded px-4 py-2 text-left text-sm transition-colors",
                        isItemActive(article.id)
                          ? "bg-accent text-accent-foreground font-medium"
                          : "text-muted-foreground hover:text-foreground hover:bg-accent/5"
                      )}
                    >
                      {article.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </nav>
    </div>
  );
}
