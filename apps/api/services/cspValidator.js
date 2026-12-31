// Content Security Policy (CSP) Validator
// Validates and scores CSP headers for app security

/**
 * CSP Directive Security Weights
 * Higher weight = more critical for security
 */
const DIRECTIVE_WEIGHTS = {
  'default-src': 10,
  'script-src': 15,
  'object-src': 12,
  'base-uri': 8,
  'frame-ancestors': 10,
  'form-action': 8,
  'connect-src': 7,
  'img-src': 5,
  'style-src': 6,
  'font-src': 4,
  'media-src': 4,
  'worker-src': 7,
  'child-src': 7
};

/**
 * Unsafe CSP values that should be avoided
 */
const UNSAFE_VALUES = {
  'unsafe-inline': {
    weight: 20,
    message: 'Allows inline scripts/styles (major XSS risk)'
  },
  'unsafe-eval': {
    weight: 25,
    message: 'Allows eval() and similar functions (critical XSS risk)'
  },
  '*': {
    weight: 15,
    message: 'Allows resources from any origin (defeats CSP purpose)'
  },
  'data:': {
    weight: 10,
    message: 'Allows data: URIs (can bypass CSP)'
  },
  'unsafe-hashes': {
    weight: 8,
    message: 'Uses unsafe-hashes (may allow unintended code)'
  }
};

/**
 * Parse CSP header string into directive map
 */
function parseCSP(cspHeader) {
  if (!cspHeader || typeof cspHeader !== 'string') {
    return {};
  }

  const directives = {};
  const parts = cspHeader.split(';').map(p => p.trim()).filter(Boolean);

  for (const part of parts) {
    const [directive, ...values] = part.split(/\s+/);
    if (directive) {
      directives[directive.toLowerCase()] = values;
    }
  }

  return directives;
}

/**
 * Validate CSP configuration
 */
function validateCSP(cspHeader) {
  const result = {
    score: 100,
    deduction: 0,
    issues: [],
    warnings: [],
    recommendations: []
  };

  if (!cspHeader) {
    result.deduction = 30;
    result.score = 70;
    result.issues.push({
      severity: 'high',
      message: 'No Content-Security-Policy header defined',
      recommendation: 'Add CSP header to prevent XSS and data injection attacks'
    });
    return result;
  }

  const directives = parseCSP(cspHeader);

  // Check for critical missing directives
  const criticalDirectives = ['default-src', 'script-src', 'object-src'];
  for (const directive of criticalDirectives) {
    if (!directives[directive]) {
      result.deduction += 10;
      result.warnings.push({
        severity: 'medium',
        message: `Missing critical directive: ${directive}`,
        recommendation: `Add ${directive} directive to strengthen CSP`
      });
    }
  }

  // Check for unsafe values in each directive
  for (const [directive, values] of Object.entries(directives)) {
    for (const value of values) {
      const normalizedValue = value.toLowerCase();
      
      if (UNSAFE_VALUES[normalizedValue]) {
        const unsafeConfig = UNSAFE_VALUES[normalizedValue];
        const weight = DIRECTIVE_WEIGHTS[directive] || 5;
        const deduction = Math.ceil(unsafeConfig.weight * (weight / 10));
        
        result.deduction += deduction;
        result.issues.push({
          severity: deduction > 15 ? 'high' : 'medium',
          directive,
          value,
          message: `${directive}: ${unsafeConfig.message}`,
          recommendation: `Remove '${value}' from ${directive} or use nonces/hashes instead`
        });
      }
    }
  }

  // Check for overly permissive script-src
  if (directives['script-src']) {
    const scriptSrc = directives['script-src'];
    
    // Wildcard subdomains
    const wildcardDomains = scriptSrc.filter(v => v.startsWith('*.'));
    if (wildcardDomains.length > 0) {
      result.deduction += 8;
      result.warnings.push({
        severity: 'medium',
        message: `script-src uses wildcard subdomains: ${wildcardDomains.join(', ')}`,
        recommendation: 'Specify exact domains instead of wildcards'
      });
    }

    // HTTP (not HTTPS) sources
    const httpSources = scriptSrc.filter(v => v.startsWith('http://'));
    if (httpSources.length > 0) {
      result.deduction += 12;
      result.issues.push({
        severity: 'high',
        message: `script-src allows HTTP (not HTTPS) sources: ${httpSources.join(', ')}`,
        recommendation: 'Use HTTPS-only sources for scripts'
      });
    }
  }

  // Check for missing frame-ancestors (clickjacking protection)
  if (!directives['frame-ancestors']) {
    result.deduction += 8;
    result.warnings.push({
      severity: 'medium',
      message: 'Missing frame-ancestors directive',
      recommendation: "Add frame-ancestors 'none' or specify allowed parent frames"
    });
  }

  // Check for missing base-uri (prevents base tag injection)
  if (!directives['base-uri']) {
    result.deduction += 6;
    result.warnings.push({
      severity: 'low',
      message: 'Missing base-uri directive',
      recommendation: "Add base-uri 'self' to prevent base tag injection"
    });
  }

  // Bonus points for using nonces or hashes
  const hasNonces = Object.values(directives).some(vals => 
    vals.some(v => v.startsWith("'nonce-") || v.startsWith("'sha256-") || v.startsWith("'sha384-"))
  );
  if (hasNonces && directives['script-src']) {
    result.score += 5; // Bonus for using proper nonce/hash approach
    result.recommendations.push('Good: Uses nonces or hashes for inline scripts');
  }

  // Calculate final score
  result.score = Math.max(0, 100 - result.deduction);

  // Add overall recommendation
  if (result.score < 70) {
    result.recommendations.push('CSP needs significant improvements to protect against XSS');
  } else if (result.score < 85) {
    result.recommendations.push('CSP provides basic protection but can be strengthened');
  } else {
    result.recommendations.push('CSP configuration is strong');
  }

  return result;
}

/**
 * Generate recommended CSP header for an app
 */
function generateRecommendedCSP(appManifest) {
  const directives = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'", // unsafe-inline for styles is generally safer
    "img-src 'self' data: https:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'"
  ];

  // Add allowed external domains if specified in manifest
  if (appManifest.externalDomains && Array.isArray(appManifest.externalDomains)) {
    const domains = appManifest.externalDomains
      .filter(d => d && !d.includes('*')) // Filter out wildcards
      .map(d => `https://${d}`)
      .join(' ');
    
    if (domains) {
      directives[4] = `connect-src 'self' ${domains}`; // connect-src index
    }
  }

  return directives.join('; ');
}

/**
 * Check if CSP meets minimum security standards
 */
function meetsMinimumStandards(cspHeader) {
  const validation = validateCSP(cspHeader);
  return validation.score >= 70;
}

module.exports = {
  parseCSP,
  validateCSP,
  generateRecommendedCSP,
  meetsMinimumStandards,
  UNSAFE_VALUES,
  DIRECTIVE_WEIGHTS
};
