/**
 * Docs Search Service
 * 
 * Simple keyword search over Lumina documentation.
 * Provides context for AI chat responses by returning
 * the top 3 most relevant doc sections via keyword matching.
 */

const path = require('path');
const { log } = require('../utils/logger');

let luminaDocs = [];

// Load docs on startup
try {
  luminaDocs = require('../data/lumina-docs.json');
} catch (e) {
  log.warn('lumina-docs.json not found, AI will operate without docs context');
  luminaDocs = [];
}

class DocsSearchService {
  /**
   * Search documentation for relevant sections
   * @param {string} query - User's search query
   * @param {number} topN - Number of top results to return (default: 3)
   * @returns {string} Concatenated relevant doc sections
   */
  searchDocs(query, topN = 3) {
    if (!query || !luminaDocs.length) {
      return '';
    }

    const queryTerms = this._tokenize(query);
    if (queryTerms.length === 0) return '';

    // Score each doc section by keyword overlap (simple TF-IDF-like scoring)
    const scored = luminaDocs.map((doc) => {
      const docTerms = this._tokenize(`${doc.title || ''} ${doc.content || ''}`);
      const score = this._calculateRelevance(queryTerms, docTerms);
      return { doc, score };
    });

    // Sort by score descending, take top N
    const topResults = scored
      .filter(s => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, topN);

    if (topResults.length === 0) return '';

    // Format as context string
    return topResults.map(r => {
      const title = r.doc.title || 'Untitled';
      const content = (r.doc.content || '').slice(0, 500);
      return `## ${title}\n${content}`;
    }).join('\n\n');
  }

  /**
   * Tokenize text into lowercase terms
   */
  _tokenize(text) {
    return (text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(t => t.length > 2); // Skip very short words
  }

  /**
   * Calculate relevance score between query terms and document terms
   * Uses term frequency with inverse document frequency approximation
   */
  _calculateRelevance(queryTerms, docTerms) {
    if (docTerms.length === 0) return 0;

    const docTermSet = new Set(docTerms);
    const docTermFreq = {};
    for (const term of docTerms) {
      docTermFreq[term] = (docTermFreq[term] || 0) + 1;
    }

    let score = 0;
    const matchedTerms = new Set();

    for (const queryTerm of queryTerms) {
      // Exact match
      if (docTermSet.has(queryTerm)) {
        score += (docTermFreq[queryTerm] || 1) * 2;
        matchedTerms.add(queryTerm);
      }

      // Partial match (starts-with)
      for (const docTerm of docTermSet) {
        if (docTerm.startsWith(queryTerm) || queryTerm.startsWith(docTerm)) {
          if (!matchedTerms.has(docTerm)) {
            score += 1;
            matchedTerms.add(docTerm);
          }
        }
      }
    }

    // Normalize by document length to avoid bias toward long docs
    return score / Math.sqrt(docTerms.length);
  }
}

module.exports = new DocsSearchService();
