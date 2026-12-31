// OWASP Pattern Detector
// Detects OWASP Top 10 vulnerability patterns in code

/**
 * OWASP Top 10 2021 Pattern Database
 */
const OWASP_PATTERNS = {
  // A01:2021 – Broken Access Control
  brokenAccessControl: {
    patterns: [
      {
        regex: /req\.(params|query|body)\.\w+\s*===\s*['"]admin['"]/gi,
        severity: 'high',
        message: 'Hardcoded admin check (insecure access control)',
        cwe: 'CWE-284',
        recommendation: 'Use proper role-based access control (RBAC) instead'
      },
      {
        regex: /if\s*\(\s*user\.isAdmin\s*\)/gi,
        severity: 'medium',
        message: 'Client-controlled admin flag (potential privilege escalation)',
        cwe: 'CWE-639',
        recommendation: 'Verify admin status server-side using session data'
      },
      {
        regex: /\.skip\(.*req\.(params|query|body)/gi,
        severity: 'high',
        message: 'User-controlled pagination offset (IDOR risk)',
        cwe: 'CWE-639',
        recommendation: 'Validate and limit pagination parameters'
      }
    ]
  },

  // A02:2021 – Cryptographic Failures
  cryptographicFailures: {
    patterns: [
      {
        regex: /password\s*:\s*req\.(body|query|params)\.password(?!\s*\))/gi,
        severity: 'critical',
        message: 'Password stored without hashing',
        cwe: 'CWE-259',
        recommendation: 'Hash passwords using bcrypt, scrypt, or Argon2'
      },
      {
        regex: /crypto\.createCipher\(/gi,
        severity: 'high',
        message: 'Uses deprecated crypto.createCipher (weak encryption)',
        cwe: 'CWE-327',
        recommendation: 'Use crypto.createCipheriv with proper IV'
      },
      {
        regex: /md5|sha1/gi,
        severity: 'medium',
        message: 'Uses weak hashing algorithm (MD5/SHA1)',
        cwe: 'CWE-328',
        recommendation: 'Use SHA-256 or stronger algorithms'
      },
      {
        regex: /Math\.random\(\)/gi,
        severity: 'medium',
        message: 'Uses Math.random() for security (not cryptographically secure)',
        cwe: 'CWE-338',
        recommendation: 'Use crypto.randomBytes() for security-sensitive randomness'
      }
    ]
  },

  // A03:2021 – Injection
  injection: {
    patterns: [
      {
        regex: /exec\(.*\$\{.*\}\)/gi,
        severity: 'critical',
        message: 'Template literals in exec() (command injection)',
        cwe: 'CWE-78',
        recommendation: 'Never pass user input to exec(); use execFile with array args'
      },
      {
        regex: /eval\s*\(.*req\.(body|query|params)/gi,
        severity: 'critical',
        message: 'eval() with user input (code injection)',
        cwe: 'CWE-95',
        recommendation: 'Never use eval() with user input'
      },
      {
        regex: /\$where\s*:\s*.*req\./gi,
        severity: 'critical',
        message: 'MongoDB $where with user input (NoSQL injection)',
        cwe: 'CWE-943',
        recommendation: 'Use parameterized queries instead of $where'
      },
      {
        regex: /db\.query\(.*\+.*req\./gi,
        severity: 'critical',
        message: 'SQL query concatenation (SQL injection)',
        cwe: 'CWE-89',
        recommendation: 'Use parameterized queries/prepared statements'
      },
      {
        regex: /innerHTML\s*=.*req\./gi,
        severity: 'high',
        message: 'Setting innerHTML with user input (XSS)',
        cwe: 'CWE-79',
        recommendation: 'Use textContent or sanitize with DOMPurify'
      }
    ]
  },

  // A04:2021 – Insecure Design
  insecureDesign: {
    patterns: [
      {
        regex: /setTimeout\s*\(.*eval/gi,
        severity: 'high',
        message: 'Delayed eval execution (code injection risk)',
        cwe: 'CWE-95',
        recommendation: 'Avoid eval() entirely'
      },
      {
        regex: /new\s+Function\s*\(.*req\./gi,
        severity: 'critical',
        message: 'Function constructor with user input',
        cwe: 'CWE-95',
        recommendation: 'Never create functions from user input'
      }
    ]
  },

  // A05:2021 – Security Misconfiguration
  securityMisconfiguration: {
    patterns: [
      {
        regex: /cors\(\s*\{\s*origin\s*:\s*['"]\*['"]/gi,
        severity: 'high',
        message: 'CORS allows all origins (overly permissive)',
        cwe: 'CWE-942',
        recommendation: 'Restrict CORS to specific trusted origins'
      },
      {
        regex: /app\.use\s*\(\s*express\.static\s*\(\s*['"]\/['"]/gi,
        severity: 'high',
        message: 'Serving root directory as static (exposes all files)',
        cwe: 'CWE-552',
        recommendation: 'Serve only specific public directories'
      },
      {
        regex: /process\.env\.NODE_ENV\s*===\s*['"]production['"]\s*\?\s*false\s*:\s*true/gi,
        severity: 'medium',
        message: 'Debug mode enabled in production',
        cwe: 'CWE-489',
        recommendation: 'Disable debug mode in production'
      }
    ]
  },

  // A06:2021 – Vulnerable and Outdated Components
  // (Handled by dependency scanner)

  // A07:2021 – Identification and Authentication Failures
  authenticationFailures: {
    patterns: [
      {
        regex: /jwt\.sign\(.*\{\s*expiresIn\s*:\s*['"]999/gi,
        severity: 'high',
        message: 'JWT with extremely long expiration (session hijacking risk)',
        cwe: 'CWE-613',
        recommendation: 'Use short-lived tokens (minutes to hours)'
      },
      {
        regex: /session\s*\.\s*cookie\s*\.\s*secure\s*=\s*false/gi,
        severity: 'high',
        message: 'Session cookie not marked secure (transmission over HTTP)',
        cwe: 'CWE-614',
        recommendation: 'Set secure: true for cookies'
      },
      {
        regex: /password\.length\s*>=?\s*[1-5]/gi,
        severity: 'medium',
        message: 'Weak password length requirement',
        cwe: 'CWE-521',
        recommendation: 'Require minimum 8-character passwords'
      }
    ]
  },

  // A08:2021 – Software and Data Integrity Failures
  integrityFailures: {
    patterns: [
      {
        regex: /script\s+src=["']http:\/\//gi,
        severity: 'high',
        message: 'Loading scripts over HTTP (no integrity protection)',
        cwe: 'CWE-353',
        recommendation: 'Use HTTPS and Subresource Integrity (SRI)'
      },
      {
        regex: /yaml\.load\(/gi,
        severity: 'high',
        message: 'YAML.load() allows code execution (deserialization attack)',
        cwe: 'CWE-502',
        recommendation: 'Use yaml.safeLoad() instead'
      }
    ]
  },

  // A09:2021 – Security Logging and Monitoring Failures
  loggingFailures: {
    patterns: [
      {
        regex: /console\.log\(.*password.*\)/gi,
        severity: 'high',
        message: 'Logging sensitive data (password)',
        cwe: 'CWE-532',
        recommendation: 'Never log passwords or sensitive data'
      },
      {
        regex: /console\.log\(.*token.*\)/gi,
        severity: 'medium',
        message: 'Logging authentication tokens',
        cwe: 'CWE-532',
        recommendation: 'Avoid logging tokens; redact if necessary'
      }
    ]
  },

  // A10:2021 – Server-Side Request Forgery (SSRF)
  ssrf: {
    patterns: [
      {
        regex: /axios\.(get|post)\(.*req\.(body|query|params)/gi,
        severity: 'critical',
        message: 'HTTP request with user-controlled URL (SSRF)',
        cwe: 'CWE-918',
        recommendation: 'Validate and whitelist allowed URLs/domains'
      },
      {
        regex: /fetch\(.*req\./gi,
        severity: 'critical',
        message: 'Fetch with user input (SSRF)',
        cwe: 'CWE-918',
        recommendation: 'Validate URLs against whitelist before fetching'
      }
    ]
  },

  // Notification-Specific Threats
  notificationInjection: {
    patterns: [
      {
        regex: /\r\n(To|Cc|Bcc|Subject|From):/gi,
        severity: 'critical',
        message: 'Email header injection (CRLF in headers)',
        cwe: 'CWE-93',
        recommendation: 'Sanitize headers; use email library that prevents injection'
      },
      {
        regex: /<%|%>|#{|{[{%]/gi,
        severity: 'high',
        message: 'Template delimiter in notification (injection risk)',
        cwe: 'CWE-95',
        recommendation: 'Escape template delimiters or use safe templating'
      },
      {
        regex: /javascript:|data:text\/html|vbscript:/gi,
        severity: 'critical',
        message: 'Dangerous protocol in URL (XSS/SSRF)',
        cwe: 'CWE-79',
        recommendation: 'Only allow http/https protocols'
      },
      {
        regex: /\n\n(.|[\r\n])*<script|<iframe|<object/gi,
       severity: 'high',
        message: 'HTML embedding in email body (XSS in email)',
        cwe: 'CWE-79',
        recommendation: 'Sanitize HTML before sending; use text/plain when possible'
      },
      {
        regex: /localhost|127\.0\.0\.1|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])/gi,
        severity: 'high',
        message: 'Private IP address in URL (SSRF risk)',
        cwe: 'CWE-918',
        recommendation: 'Block requests to private networks'
      }
    ]
  },

  // Abuse/Spam Patterns
  abusePatterns: {
    patterns: [
      {
        regex: /(?:click|buy|win|free|limited|urgent|act\s+now|congratulations)[\s\!\?]*$/gi,
        severity: 'medium',
        message: 'Spam-like keywords detected',
        cwe: 'CWE-799',
        recommendation: 'Review notification content for legitimacy'
      },
      {
        regex: /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\s*,\s*([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi,
        severity: 'medium',
        message: 'Multiple email addresses in content (BCC/CC injection risk)',
        cwe: 'CWE-93',
        recommendation: 'Use proper email library for CC/BCC, not content'
      },
      {
        regex: /url\s*=|href\s*=|src\s*=/gi,
        severity: 'low',
        message: 'URL-like pattern in notification (potential phishing)',
        cwe: 'CWE-601',
        recommendation: 'Validate links and warn users about phishing'
      }
    ]
  }
};

/**
 * Scan code for OWASP vulnerability patterns
 */
function scanForOwaspPatterns(sourceCode) {
  const result = {
    vulnerabilities: [],
    score: 100,
    deduction: 0,
    categoryCounts: {}
  };

  if (!sourceCode || typeof sourceCode !== 'string') {
    return result;
  }

  for (const [category, config] of Object.entries(OWASP_PATTERNS)) {
    let categoryCount = 0;

    for (const pattern of config.patterns) {
      const matches = sourceCode.match(pattern.regex);
      
      if (matches && matches.length > 0) {
        categoryCount += matches.length;

        const deduction = {
          critical: 25,
          high: 15,
          medium: 8,
          low: 3
        }[pattern.severity] || 5;

        result.deduction += deduction * matches.length;

        result.vulnerabilities.push({
          category: category.replace(/([A-Z])/g, ' $1').trim(),
          severity: pattern.severity,
          message: pattern.message,
          cwe: pattern.cwe,
          matches: matches.length,
          recommendation: pattern.recommendation,
          exampleCode: matches[0].substring(0, 100)
        });
      }
    }

    if (categoryCount > 0) {
      result.categoryCounts[category] = categoryCount;
    }
  }

  result.score = Math.max(0, 100 - result.deduction);

  return result;
}

/**
 * Generate security report from OWASP scan
 */
function generateOwaspReport(scanResult) {
  const report = {
    overallScore: scanResult.score,
    totalVulnerabilities: scanResult.vulnerabilities.length,
    criticalCount: scanResult.vulnerabilities.filter(v => v.severity === 'critical').length,
    highCount: scanResult.vulnerabilities.filter(v => v.severity === 'high').length,
    mediumCount: scanResult.vulnerabilities.filter(v => v.severity === 'medium').length,
    lowCount: scanResult.vulnerabilities.filter(v => v.severity === 'low').length,
    byCategory: scanResult.categoryCounts,
    topIssues: scanResult.vulnerabilities
      .sort((a, b) => {
        const severityOrder = { critical: 0, high: 1, medium: 2, low: 3 };
        return severityOrder[a.severity] - severityOrder[b.severity];
      })
      .slice(0, 10),
    recommendation: scanResult.score >= 80 
      ? 'Code passes OWASP security checks' 
      : scanResult.score >= 50
      ? 'Code has security issues that need attention'
      : 'Code has critical security vulnerabilities - manual review required'
  };

  return report;
}

/**
 * Check if code passes minimum OWASP standards
 */
function passesOwaspStandards(sourceCode) {
  const scanResult = scanForOwaspPatterns(sourceCode);
  
  // Fail if any critical vulnerabilities
  if (scanResult.vulnerabilities.some(v => v.severity === 'critical')) {
    return false;
  }

  // Pass if score >= 70
  return scanResult.score >= 70;
}

module.exports = {
  scanForOwaspPatterns,
  generateOwaspReport,
  passesOwaspStandards,
  OWASP_PATTERNS
};
