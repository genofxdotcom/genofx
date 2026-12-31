#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const pkg = require('./package.json');

// Clean and prepare build directory
const buildDir = path.join(__dirname, 'dist');
if (fs.existsSync(buildDir)) {
  fs.rmSync(buildDir, { recursive: true });
}
fs.mkdirSync(buildDir, { recursive: true });

console.log('🚀 Building GenofX CLI...');
console.log(`📦 Version: ${pkg.version}`);

// Copy package.json with minimal dependencies
const buildPkg = {
  name: pkg.name,
  version: pkg.version,
  description: pkg.description,
  bin: pkg.bin,
  main: pkg.main,
  dependencies: {
    'commander': pkg.dependencies.commander,
    'chalk': pkg.dependencies.chalk,
    'configstore': pkg.dependencies.configstore,
    'inquirer': pkg.dependencies.inquirer,
    'axios': pkg.dependencies.axios
  },
  engines: pkg.engines,
  author: pkg.author,
  license: pkg.license,
  repository: pkg.repository,
  keywords: pkg.keywords
};

fs.writeFileSync(
  path.join(buildDir, 'package.json'),
  JSON.stringify(buildPkg, null, 2)
);

// Copy source files
function copyDir(src, dest) {
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(dest, { recursive: true });
  }
  
  const items = fs.readdirSync(src);
  for (const item of items) {
    const srcPath = path.join(src, item);
    const destPath = path.join(dest, item);
    
    const stat = fs.statSync(srcPath);
    if (stat.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

// Copy source directories
const srcDirs = ['bin', 'src'];
for (const dir of srcDirs) {
  const srcPath = path.join(__dirname, dir);
  const destPath = path.join(buildDir, dir);
  if (fs.existsSync(srcPath)) {
    console.log(`📁 Copying ${dir}/...`);
    copyDir(srcPath, destPath);
  }
}

// Copy README and LICENSE if they exist
const copyFiles = ['README.md', 'LICENSE'];
for (const file of copyFiles) {
  const srcPath = path.join(__dirname, file);
  if (fs.existsSync(srcPath)) {
    fs.copyFileSync(srcPath, path.join(buildDir, file));
    console.log(`📄 Copied ${file}`);
  }
}

console.log('✅ Build completed in dist/');

// Create tarball
console.log('\n📦 Creating distribution package...');
const tarName = `genofx-cli-v${pkg.version}.tgz`;
const tarPath = path.join(__dirname, tarName);

// Create tarball
try {
  execSync(`tar -czf ${tarPath} -C dist .`, { stdio: 'inherit' });
  console.log(`✅ Created ${tarName}`);
  
  // Also create platform-specific packages
  const platforms = ['linux-x64', 'darwin-x64', 'win32-x64'];
  for (const platform of platforms) {
    const platformTar = `genofx-cli-v${pkg.version}-${platform}.tgz`;
    const platformPath = path.join(__dirname, platformTar);
    fs.copyFileSync(tarPath, platformPath);
    console.log(`📦 Created ${platformTar}`);
  }
  
} catch (error) {
  console.error('❌ Failed to create tarball:', error.message);
  process.exit(1);
}