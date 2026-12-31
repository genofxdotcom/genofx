// Dependency Vulnerability Scanner
// Scans npm packages for known vulnerabilities

const axios = require('axios');

const VULNERABILITY_DATABASES = {
  npm: 'https://registry.npmjs.org/-/npm/v1/security/advisories',
  ossindex: 'https://ossindex.sonatype.org/api/v3/component-report'
};

/**
 * Scan package dependencies for vulnerabilities
 */
async function scanDependencies(dependencies) {
  if (!dependencies || Object.keys(dependencies).length === 0) {
    return {
      vulnerabilities: [],
      score: 100,
      summary: 'No dependencies to scan'
    };
  }

  const vulnerabilities = [];
  let scoreDeduction = 0;

  for (const [packageName, version] of Object.entries(dependencies)) {
    try {
      const vulns = await checkNpmVulnerabilities(packageName, version);
      
      for (const vuln of vulns) {
        vulnerabilities.push({
          package: packageName,
          version,
          severity: vuln.severity,
          title: vuln.title,
          cve: vuln.cves?.join(', '),
          patchedVersions: vuln.patched_versions
        });

        // Deduct points based on severity
        switch (vuln.severity) {
          case 'critical':
            scoreDeduction += 25;
            break;
          case 'high':
            scoreDeduction += 15;
            break;
          case 'moderate':
            scoreDeduction += 8;
            break;
          case 'low':
            scoreDeduction += 3;
            break;
        }
      }
    } catch (error) {
      console.error(`Error scanning ${packageName}:`, error.message);
    }
  }

  const score = Math.max(0, 100 - scoreDeduction);

  return {
    vulnerabilities,
    score,
    summary: vulnerabilities.length === 0
      ? 'No known vulnerabilities detected'
      : `Found ${vulnerabilities.length} vulnerabilities`,
    criticalCount: vulnerabilities.filter(v => v.severity === 'critical').length,
    highCount: vulnerabilities.filter(v => v.severity === 'high').length
  };
}

/**
 * Check NPM registry for package vulnerabilities
 */
async function checkNpmVulnerabilities(packageName, version) {
  try {
    // Query npm audit API
    const response = await axios.post('https://registry.npmjs.org/-/npm/v1/security/audits', {
      name: packageName,
      version,
      requires: {}
    }, {
      timeout: 5000
    });

    const advisories = response.data?.advisories || {};
    return Object.values(advisories);
  } catch (error) {
    // Fallback: check package metadata
    try {
      const pkgResponse = await axios.get(`https://registry.npmjs.org/${packageName}`, {
        timeout: 5000
      });
      
      // Check if package is deprecated
      const versionData = pkgResponse.data?.versions?.[version];
      if (versionData?.deprecated) {
        return [{
          severity: 'moderate',
          title: 'Package deprecated',
          cves: [],
          patched_versions: 'Use alternative package'
        }];
      }
    } catch (err) {
      // Package not found or network error
    }
  }

  return [];
}

/**
 * Check for outdated dependencies
 */
async function checkOutdatedDependencies(dependencies) {
  const outdated = [];

  for (const [packageName, currentVersion] of Object.entries(dependencies)) {
    try {
      const response = await axios.get(`https://registry.npmjs.org/${packageName}/latest`, {
        timeout: 5000
      });

      const latestVersion = response.data?.version;
      if (latestVersion && latestVersion !== currentVersion) {
        outdated.push({
          package: packageName,
          current: currentVersion,
          latest: latestVersion
        });
      }
    } catch (error) {
      // Ignore errors for individual packages
    }
  }

  return outdated;
}

/**
 * Validate package integrity
 */
function validatePackageNames(dependencies) {
  const suspicious = [];
  
  // Common typosquatting patterns
  const suspiciousPatterns = [
    /[0O]{2,}/, // Multiple zeros/O's
    /[Il1]{2,}/, // Multiple I/l/1's
    /^@[^/]+\/[^/]+\//, // Invalid scoped package
    /\s/, // Whitespace in name
    /-{3,}/, // Multiple dashes
  ];

  for (const packageName of Object.keys(dependencies)) {
    for (const pattern of suspiciousPatterns) {
      if (pattern.test(packageName)) {
        suspicious.push({
          package: packageName,
          reason: 'Suspicious package name pattern',
          pattern: pattern.toString()
        });
        break;
      }
    }
  }

  return suspicious;
}

/**
 * Full dependency security scan
 */
async function fullDependencyScan(dependencies) {
  const [vulnerabilities, outdated, suspicious] = await Promise.all([
    scanDependencies(dependencies),
    checkOutdatedDependencies(dependencies),
    Promise.resolve(validatePackageNames(dependencies))
  ]);

  const totalScore = Math.min(
    vulnerabilities.score,
    suspicious.length > 0 ? 50 : 100
  );

  return {
    vulnerabilities: vulnerabilities.vulnerabilities,
    outdated,
    suspicious,
    score: totalScore,
    summary: [
      vulnerabilities.summary,
      outdated.length > 0 ? `${outdated.length} outdated packages` : null,
      suspicious.length > 0 ? `${suspicious.length} suspicious packages` : null
    ].filter(Boolean).join(', ') || 'All dependencies are secure',
    recommendations: [
      ...vulnerabilities.criticalCount > 0 ? ['Update packages with critical vulnerabilities immediately'] : [],
      ...vulnerabilities.highCount > 0 ? ['Review and update high-severity vulnerabilities'] : [],
      ...outdated.length > 5 ? ['Consider updating outdated dependencies'] : [],
      ...suspicious.length > 0 ? ['Review suspicious package names for typosquatting'] : []
    ]
  };
}

module.exports = {
  scanDependencies,
  checkNpmVulnerabilities,
  checkOutdatedDependencies,
  validatePackageNames,
  fullDependencyScan
};
