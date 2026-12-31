/**
 * SEO Helpers
 * 
 * Utilities for managing SEO metadata, structured data, and optimization.
 */

export interface SEOMetadata {
  title: string;
  description: string;
  keywords?: string[];
  canonical?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  ogType?: string;
  ogUrl?: string;
  twitterCard?: string;
  twitterTitle?: string;
  twitterDescription?: string;
  twitterImage?: string;
  twitterCreator?: string;
  author?: string;
  publishedDate?: string;
  modifiedDate?: string;
  robots?: string;
  viewport?: string;
  charset?: string;
}

export interface StructuredData {
  '@context': string;
  '@type': string;
  [key: string]: any;
}

/**
 * Generate meta tags from SEO metadata
 */
function generateMetaTags(metadata: SEOMetadata): Record<string, string> {
  const tags: Record<string, string> = {};

  // Basic meta tags
  if (metadata.title) tags['title'] = metadata.title;
  if (metadata.description) tags['description'] = metadata.description;
  if (metadata.keywords) tags['keywords'] = metadata.keywords.join(', ');
  if (metadata.canonical) tags['canonical'] = metadata.canonical;
  if (metadata.robots) tags['robots'] = metadata.robots;
  if (metadata.viewport) tags['viewport'] = metadata.viewport;
  if (metadata.charset) tags['charset'] = metadata.charset;
  if (metadata.author) tags['author'] = metadata.author;

  // Open Graph tags
  if (metadata.ogTitle) tags['og:title'] = metadata.ogTitle;
  if (metadata.ogDescription) tags['og:description'] = metadata.ogDescription;
  if (metadata.ogImage) tags['og:image'] = metadata.ogImage;
  if (metadata.ogType) tags['og:type'] = metadata.ogType;
  if (metadata.ogUrl) tags['og:url'] = metadata.ogUrl;

  // Twitter Card tags
  if (metadata.twitterCard) tags['twitter:card'] = metadata.twitterCard;
  if (metadata.twitterTitle) tags['twitter:title'] = metadata.twitterTitle;
  if (metadata.twitterDescription) tags['twitter:description'] = metadata.twitterDescription;
  if (metadata.twitterImage) tags['twitter:image'] = metadata.twitterImage;
  if (metadata.twitterCreator) tags['twitter:creator'] = metadata.twitterCreator;

  // Article meta tags
  if (metadata.publishedDate) tags['article:published_time'] = metadata.publishedDate;
  if (metadata.modifiedDate) tags['article:modified_time'] = metadata.modifiedDate;

  return tags;
}

/**
 * Generate Organization structured data
 */
function generateOrganizationSchema(): StructuredData {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'GenOfX',
    url: 'https://genofx.com',
    logo: 'https://genofx.com/logo.png',
    description: 'GenOfX - Build, Deploy, and Monetize Apps',
    sameAs: [
      'https://twitter.com/genofx',
      'https://github.com/genofx',
      'https://linkedin.com/company/genofx'
    ],
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'Customer Support',
      email: 'support@genofx.com'
    }
  };
}

/**
 * Generate WebSite structured data
 */
function generateWebsiteSchema(): StructuredData {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'GenOfX',
    url: 'https://genofx.com',
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: 'https://genofx.com/search?q={search_term_string}'
      },
      'query-input': 'required name=search_term_string'
    }
  };
}

/**
 * Generate WebPage structured data
 */
function generateWebPageSchema(metadata: {
  title: string;
  description: string;
  url: string;
  image?: string;
  publishedDate?: string;
  modifiedDate?: string;
  author?: string;
}): StructuredData {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: metadata.title,
    description: metadata.description,
    url: metadata.url,
    image: metadata.image,
    datePublished: metadata.publishedDate,
    dateModified: metadata.modifiedDate,
    author: metadata.author ? {
      '@type': 'Person',
      name: metadata.author
    } : undefined
  };
}

/**
 * Generate Article structured data
 */
function generateArticleSchema(metadata: {
  title: string;
  description: string;
  url: string;
  image?: string;
  publishedDate: string;
  modifiedDate?: string;
  author: string;
  content?: string;
}): StructuredData {
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: metadata.title,
    description: metadata.description,
    url: metadata.url,
    image: metadata.image,
    datePublished: metadata.publishedDate,
    dateModified: metadata.modifiedDate || metadata.publishedDate,
    author: {
      '@type': 'Person',
      name: metadata.author
    },
    articleBody: metadata.content
  };
}

/**
 * Generate Product structured data
 */
function generateProductSchema(metadata: {
  name: string;
  description: string;
  image?: string;
  price?: number;
  currency?: string;
  rating?: number;
  reviewCount?: number;
  availability?: string;
}): StructuredData {
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: metadata.name,
    description: metadata.description,
    image: metadata.image,
    offers: {
      '@type': 'Offer',
      price: metadata.price,
      priceCurrency: metadata.currency || 'USD',
      availability: metadata.availability || 'https://schema.org/InStock'
    },
    aggregateRating: metadata.rating ? {
      '@type': 'AggregateRating',
      ratingValue: metadata.rating,
      reviewCount: metadata.reviewCount || 0
    } : undefined
  };
}

/**
 * Generate BreadcrumbList structured data
 */
function generateBreadcrumbSchema(items: Array<{
  name: string;
  url: string;
}>): StructuredData {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: item.url
    }))
  };
}

/**
 * Generate FAQPage structured data
 */
function generateFAQSchema(faqs: Array<{
  question: string;
  answer: string;
}>): StructuredData {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map(faq => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer
      }
    }))
  };
}

/**
 * Generate LocalBusiness structured data
 */
function generateLocalBusinessSchema(metadata: {
  name: string;
  description: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  image?: string;
}): StructuredData {
  return {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: metadata.name,
    description: metadata.description,
    address: {
      '@type': 'PostalAddress',
      streetAddress: metadata.address
    },
    telephone: metadata.phone,
    email: metadata.email,
    url: metadata.website,
    image: metadata.image
  };
}

/**
 * Sanitize URL for canonical tag
 */
function sanitizeUrl(url: string): string {
  try {
    const urlObj = new URL(url);
    // Remove query parameters and fragments
    return urlObj.origin + urlObj.pathname;
  } catch {
    return url;
  }
}

/**
 * Generate canonical URL
 */
function generateCanonicalUrl(path: string, baseUrl: string = 'https://genofx.com'): string {
  return `${baseUrl}${path}`;
}

/**
 * Generate Open Graph image URL
 */
function generateOGImageUrl(path: string, baseUrl: string = 'https://genofx.com'): string {
  return `${baseUrl}/og-images${path}`;
}

/**
 * Validate SEO metadata
 */
function validateSEOMetadata(metadata: SEOMetadata): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  // Title validation
  if (!metadata.title) {
    errors.push('Title is required');
  } else if (metadata.title.length < 30) {
    errors.push('Title should be at least 30 characters');
  } else if (metadata.title.length > 60) {
    errors.push('Title should not exceed 60 characters');
  }

  // Description validation
  if (!metadata.description) {
    errors.push('Description is required');
  } else if (metadata.description.length < 120) {
    errors.push('Description should be at least 120 characters');
  } else if (metadata.description.length > 160) {
    errors.push('Description should not exceed 160 characters');
  }

  // Keywords validation
  if (metadata.keywords && metadata.keywords.length > 10) {
    errors.push('Should not have more than 10 keywords');
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Get SEO score
 */
function getSEOScore(metadata: SEOMetadata): number {
  let score = 0;

  // Title (20 points)
  if (metadata.title && metadata.title.length >= 30 && metadata.title.length <= 60) {
    score += 20;
  } else if (metadata.title) {
    score += 10;
  }

  // Description (20 points)
  if (metadata.description && metadata.description.length >= 120 && metadata.description.length <= 160) {
    score += 20;
  } else if (metadata.description) {
    score += 10;
  }

  // Keywords (10 points)
  if (metadata.keywords && metadata.keywords.length > 0 && metadata.keywords.length <= 10) {
    score += 10;
  }

  // Canonical (10 points)
  if (metadata.canonical) {
    score += 10;
  }

  // Open Graph (15 points)
  if (metadata.ogTitle && metadata.ogDescription && metadata.ogImage) {
    score += 15;
  } else if (metadata.ogTitle || metadata.ogDescription || metadata.ogImage) {
    score += 7;
  }

  // Twitter Card (15 points)
  if (metadata.twitterCard && metadata.twitterTitle && metadata.twitterDescription) {
    score += 15;
  } else if (metadata.twitterCard || metadata.twitterTitle || metadata.twitterDescription) {
    score += 7;
  }

  return Math.min(100, score);
}

/**
 * Generate Legal Page Schema (for Privacy, Terms, Refund, Cookie policies)
 */
export function generateLegalPageSchema(metadata: {
  title: string;
  description: string;
  url: string;
  datePublished?: string;
  dateModified?: string;
}): StructuredData {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': metadata.url,
    name: metadata.title,
    description: metadata.description,
    url: metadata.url,
    publisher: {
      '@type': 'Organization',
      name: 'GenofX',
      logo: {
        '@type': 'ImageObject',
        url: 'https://genofx.com/logo.png',
        width: 250,
        height: 60
      }
    },
    datePublished: metadata.datePublished || new Date().toISOString(),
    dateModified: metadata.dateModified || new Date().toISOString(),
    inLanguage: 'en-US'
  };
}

/**
 * Export all SEO utilities
 */
const seoUtils = {
  generateMetaTags,
  generateOrganizationSchema,
  generateWebsiteSchema,
  generateWebPageSchema,
  generateArticleSchema,
  generateProductSchema,
  generateBreadcrumbSchema,
  generateFAQSchema,
  generateLocalBusinessSchema,
  generateLegalPageSchema,
  sanitizeUrl,
  generateCanonicalUrl,
  generateOGImageUrl,
  validateSEOMetadata,
  getSEOScore
};
