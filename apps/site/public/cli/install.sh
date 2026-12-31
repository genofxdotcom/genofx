#!/bin/bash
# GenofX CLI Installer
# Single curl install: curl -sSL https://genofx.com/cli/install.sh | bash

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Hosted on genofx.com (Cloudflare Pages, lumina/public/cli). GENOFX_CLI_URL overrides it for testing.
PUBLIC_URL="${GENOFX_CLI_URL:-https://genofx.com/cli}"

echo -e "${BLUE}🚀 GenofX CLI Installer${NC}"
echo -e "${BLUE}======================${NC}"

# Detect platform
echo -e "${YELLOW}🔍 Detecting your system...${NC}"
case "$(uname -s)" in
  Linux*)
    PLATFORM="linux-x64"
    echo -e "  ${GREEN}✓${NC} Linux detected"
    ;;
  Darwin*)
    PLATFORM="darwin-x64"
    echo -e "  ${GREEN}✓${NC} macOS detected"
    ;;
  CYGWIN*|MINGW32*|MSYS*|MINGW*)
    PLATFORM="win32-x64"
    echo -e "  ${GREEN}✓${NC} Windows detected (requires Git Bash/WSL)"
    ;;
  *)
    echo -e "  ${RED}✗${NC} Unsupported platform: $(uname -s)"
    exit 1
    ;;
esac

# Check for Node.js (required for CLI)
echo -e "${YELLOW}🔍 Checking Node.js...${NC}"
if command -v node &> /dev/null; then
  NODE_VERSION=$(node --version | cut -d'v' -f2)
  NODE_MAJOR=$(echo $NODE_VERSION | cut -d'.' -f1)
  if [ "$NODE_MAJOR" -ge 18 ]; then
    echo -e "  ${GREEN}✓${NC} Node.js $NODE_VERSION (>= 18.x)"
  else
    echo -e "  ${RED}✗${NC} Node.js $NODE_VERSION is too old. Requires Node.js 18+"
    echo -e "  Please update Node.js: https://nodejs.org"
    exit 1
  fi
else
  echo -e "  ${RED}✗${NC} Node.js not found. Requires Node.js 18+"
  echo -e "  Please install Node.js: https://nodejs.org"
  exit 1
fi

# Check for npm
echo -e "${YELLOW}🔍 Checking npm...${NC}"
if command -v npm &> /dev/null; then
  echo -e "  ${GREEN}✓${NC} npm $(npm --version)"
else
  echo -e "  ${RED}✗${NC} npm not found. Please install npm."
  exit 1
fi

# Determine install directory
if [ "$EUID" -eq 0 ]; then
  INSTALL_DIR="/usr/local/lib/genofx"
  BIN_DIR="/usr/local/bin"
  echo -e "${YELLOW}📂 Installing system-wide (requires sudo)${NC}"
else
  INSTALL_DIR="$HOME/.genofx/cli"
  BIN_DIR="$HOME/.local/bin"
  echo -e "${YELLOW}📂 Installing for current user${NC}"
  mkdir -p "$BIN_DIR"
fi

# Download CLI package
echo -e "${YELLOW}📦 Downloading GenofX CLI...${NC}"
TEMP_DIR=$(mktemp -d)
cd "$TEMP_DIR"

PACKAGE_URL="$PUBLIC_URL/genofx-cli-latest-$PLATFORM.tgz"
echo -e "  Downloading from: $PACKAGE_URL"

if command -v curl &> /dev/null; then
  curl -sSL "$PACKAGE_URL" -o genofx-cli.tgz
elif command -v wget &> /dev/null; then
  wget -q "$PACKAGE_URL" -O genofx-cli.tgz
else
  echo -e "  ${RED}✗${NC} Neither curl nor wget found. Please install one."
  exit 1
fi

if [ ! -f "genofx-cli.tgz" ]; then
  echo -e "  ${RED}✗${NC} Download failed"
  exit 1
fi

echo -e "  ${GREEN}✓${NC} Download complete"

# Extract and install
echo -e "${YELLOW}📂 Installing to $INSTALL_DIR...${NC}"
mkdir -p "$INSTALL_DIR"
tar -xzf genofx-cli.tgz -C "$INSTALL_DIR"

# Install dependencies
echo -e "${YELLOW}📦 Installing dependencies...${NC}"
cd "$INSTALL_DIR"
npm ci --only=production --no-audit --no-fund

# Create symlink
echo -e "${YELLOW}🔗 Creating symlink...${NC}"
ln -sf "$INSTALL_DIR/bin/genofx.js" "$BIN_DIR/genofx"
chmod +x "$INSTALL_DIR/bin/genofx.js"

# Add to PATH if needed
if [[ ":$PATH:" != *":$BIN_DIR:"* ]] && [ "$EUID" -ne 0 ]; then
  echo -e "${YELLOW}⚠️  Note: $BIN_DIR is not in your PATH${NC}"
  echo -e "  Add this to your ~/.bashrc, ~/.zshrc, or ~/.profile:"
  echo -e "  export PATH=\"\$PATH:$BIN_DIR\""
fi

# Cleanup
rm -rf "$TEMP_DIR"

# Verify installation
echo -e "${YELLOW}✅ Verifying installation...${NC}"
if [ -x "$BIN_DIR/genofx" ]; then
  GENOFX_VERSION=$("$BIN_DIR/genofx" --version 2>/dev/null || echo "unknown")
  echo -e "${GREEN}🎉 GenofX CLI installed successfully!${NC}"
  echo -e "${BLUE}📝 Version: $GENOFX_VERSION${NC}"
  echo ""
  echo -e "${BLUE}📚 Getting Started:${NC}"
  echo -e "  Run 'genofx --help' to see available commands"
  echo -e "  Run 'genofx auth login' to authenticate"
  echo ""
  echo -e "${BLUE}🌐 Documentation:${NC}"
  echo -e "  https://genofx.com/cli"
else
  echo -e "${RED}❌ Installation failed. Please check the output above.${NC}"
  exit 1
fi