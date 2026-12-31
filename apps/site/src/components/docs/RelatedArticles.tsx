import { Link } from "react-router-dom";
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowRight01Icon as ArrowRight } from '@hugeicons/core-free-icons';
import { motion } from "framer-motion";
import { DynamicIcon } from "@/components/DynamicIcon";
import { type DocArticle } from "@/lib/cms";

interface RelatedArticlesProps {
  currentArticleId: string;
  articles: DocArticle[];
  maxItems?: number;
}

/**
 * Extract keywords from article content and title
 */
function extractKeywords(article: DocArticle): Set<string> {
  const text = `${article.title} ${article.excerpt} ${article.seoKeywords || ""}`.toLowerCase();
  const words = text.split(/\s+/).filter(w => w.length > 3);
  return new Set(words);
}

/**
 * Calculate relevance score between two articles
 */
function calculateRelevance(article1: DocArticle, article2: DocArticle): number {
  const keywords1 = extractKeywords(article1);
  const keywords2 = extractKeywords(article2);
  
  let matches = 0;
  keywords1.forEach(keyword => {
    if (keywords2.has(keyword)) matches++;
  });
  
  // Also consider same category
  const categoryBonus = article1.category === article2.category ? 2 : 0;
  
  return matches + categoryBonus;
}

export const RelatedArticles = ({ 
  currentArticleId, 
  articles, 
  maxItems = 3 
}: RelatedArticlesProps) => {
  // Find current article
  const currentArticle = articles.find(a => a.id === currentArticleId);
  if (!currentArticle) return null;

  // Calculate relevance for all other articles
  const relatedArticles = articles
    .filter(a => a.id !== currentArticleId)
    .map(article => ({
      article,
      relevance: calculateRelevance(currentArticle, article)
    }))
    .sort((a, b) => b.relevance - a.relevance)
    .slice(0, maxItems)
    .map(({ article }) => article);

  if (relatedArticles.length === 0) return null;

  return (
    <div className="mt-16 pt-8 border-t border-border">
      <h3 className="text-base font-semibold mb-6 text-foreground">Related Articles</h3>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {relatedArticles.map((article, index) => (
          <motion.div
            key={article.id}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.1 }}
          >
            <Link
              to={`/docs/${article.id}`}
              className="block p-4 rounded-lg border border-border/50 hover:border-accent/30 hover:bg-card/50 transition-all group h-full"
            >
              <div className="flex items-start gap-3 mb-3">
                <div className="w-8 h-8 rounded-md bg-accent/10 flex items-center justify-center flex-shrink-0">
                  <DynamicIcon
                    name={article.icon || "FileText"}
                    customIcon={article.customIcon || undefined}
                    size={16}
                    className="text-accent"
                  />
                </div>
                <HugeiconsIcon icon={ArrowRight} className="w-4 h-4 text-muted-foreground group-hover:text-accent  mt-1 flex-shrink-0"  />
              </div>
              <h4 className="font-medium text-sm mb-2 group-hover:text-accent  line-clamp-2">
                {article.title}
              </h4>
              <p className="text-xs text-muted-foreground line-clamp-2">
                {article.excerpt}
              </p>
            </Link>
          </motion.div>
        ))}
      </div>
    </div>
  );
};

