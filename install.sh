#!/usr/bin/env bash
# ==============================================================================
# SLR-Magic v2.1+ - Automated Cross-Platform Dependency Installer (Linux & macOS)
# ==============================================================================
set -e

BOLD="\033[1m"
GREEN="\033[0;32m"
BLUE="\033[0;34m"
CYAN="\033[0;36m"
YELLOW="\033[1;33m"
RED="\033[0;31m"
NC="\033[0m"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

echo -e "${CYAN}${BOLD}"
echo "===================================================================="
echo "         SLR-Magic v2.1+ — Monorepo Setup Wizard (Node.js)          "
echo "===================================================================="
echo -e "${NC}"

PREREQ_FAILED=0
echo -e "${BLUE}${BOLD}[1/3] Checking System Prerequisites...${NC}"

if command -v node >/dev/null 2>&1; then
    NODE_VER=$(node -v)
    NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]")
    if [ "$NODE_MAJOR" -ge 22 ]; then
        echo -e "  ${GREEN}✔${NC} Node.js detected: ${BOLD}${NODE_VER}${NC}"
    else
        echo -e "  ${RED}✖ Node.js 22+ is required (found ${NODE_VER}).${NC}"
        PREREQ_FAILED=1
    fi
else
    echo -e "  ${RED}✖ Node.js 22+ is NOT installed or not in PATH.${NC}"
    PREREQ_FAILED=1
fi

if command -v npm >/dev/null 2>&1; then
    echo -e "  ${GREEN}✔${NC} npm detected:     ${BOLD}v$(npm -v)${NC}"
else
    echo -e "  ${RED}✖ npm is NOT installed.${NC}"
    PREREQ_FAILED=1
fi

if [ "$PREREQ_FAILED" -ne 0 ]; then
    echo -e "\n${RED}${BOLD}[ERROR] Install Node.js 22+ (https://nodejs.org/) and re-run ./install.sh.${NC}"
    exit 1
fi

echo -e "\n${BLUE}${BOLD}[2/3] Installing npm Workspaces...${NC}"
npm install

echo -e "\n${BLUE}${BOLD}[3/3] Building Shared Workspace Packages...${NC}"
npm run build:contracts
npm run build:visual

echo -e "\n${GREEN}${BOLD}Setup complete!${NC}"
echo -e "  Start SLR Workbench:  ${BOLD}npm run dev${NC}  (http://127.0.0.1:3000)"
echo -e "  Start Inter-Rater:    ${BOLD}npm run dev:inter-rater${NC}"
echo -e "  Start SLR Viewer:     ${BOLD}npm run dev:viewer${NC}"
echo -e "  Run full checks:      ${BOLD}npm run check${NC}"
