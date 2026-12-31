import { useEffect } from 'react';
import { Helmet } from 'react-helmet-async';
import { SEOMetadata, StructuredData } from '@/utils/seoHelpers';

interface SEOHeadProps {
  metadata: SEOMetadata;
  structuredData?: StructuredData | StructuredData[];
}

/**
 * SEO Head Component
 * 
 * Manages all SEO-related head tags including:
 * - Meta tags (title, description, keywords)
 * - Open Graph tags
 * - Twitter Card tags
 * - Canonical URL
 * - Structured data (JSON-LD)
 */
export function SEOHead({ metadata, structuredData }: SEOHeadProps) {
  // Update document title
  useEffect(() => {
    if (metadata.title) {
      document.title = metadata.title;
    }
  }, [metadata.title]);

  // Generate structured data script
  const structuredDataScript = structuredData ? (
    Array.isArray(structuredData) ? structuredData : [structuredData]
  ).map((data, index) => (
    <script key={`structured-data-${index}`} type="application/ld+json">
      {JSON.stringify(data)}
    </script>
  )) : null;

  return (
    <Helmet>
      {/* Basic Meta Tags */}
      <title>{metadata.title}</title>
      <meta name="description" content={metadata.description} />
      {metadata.keywords && (
        <meta name="keywords" content={metadata.keywords.join(', ')} />
      )}
      {metadata.author && <meta name="author" content={metadata.author} />}
      {metadata.robots && <meta name="robots" content={metadata.robots} />}
      {metadata.viewport && <meta name="viewport" content={metadata.viewport} />}
      {metadata.charset && <meta charSet={metadata.charset} />}

      {/* Canonical URL */}
      {metadata.canonical && <link rel="canonical" href={metadata.canonical} />}

      {/* Open Graph Tags */}
      {metadata.ogTitle && <meta property="og:title" content={metadata.ogTitle} />}
      {metadata.ogDescription && (
        <meta property="og:description" content={metadata.ogDescription} />
      )}
      {metadata.ogImage && <meta property="og:image" content={metadata.ogImage} />}
      {metadata.ogType && <meta property="og:type" content={metadata.ogType} />}
      {metadata.ogUrl && <meta property="og:url" content={metadata.ogUrl} />}

      {/* Twitter Card Tags */}
      {metadata.twitterCard && (
        <meta name="twitter:card" content={metadata.twitterCard} />
      )}
      {metadata.twitterTitle && (
        <meta name="twitter:title" content={metadata.twitterTitle} />
      )}
      {metadata.twitterDescription && (
        <meta name="twitter:description" content={metadata.twitterDescription} />
      )}
      {metadata.twitterImage && (
        <meta name="twitter:image" content={metadata.twitterImage} />
      )}
      {metadata.twitterCreator && (
        <meta name="twitter:creator" content={metadata.twitterCreator} />
      )}

      {/* Article Meta Tags */}
      {metadata.publishedDate && (
        <meta property="article:published_time" content={metadata.publishedDate} />
      )}
      {metadata.modifiedDate && (
        <meta property="article:modified_time" content={metadata.modifiedDate} />
      )}

      {/* Structured Data */}
      {structuredDataScript}
    </Helmet>
  );
}


