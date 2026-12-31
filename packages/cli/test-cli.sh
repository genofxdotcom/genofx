#!/bin/bash

# Test script for GenofX CLI with mock API

echo "🔧 Testing GenofX CLI with Mock API"
echo "====================================="

# Set mock mode
export GENOFX_CLI_MOCK=true

# Test 1: Show help
echo -e "\n1. Testing: genofx --help"
node bin/genofx.js --help

# Test 2: Auth status (no auth)
echo -e "\n2. Testing: genofx auth status (no auth)"
node bin/genofx.js auth status

# Test 3: List functions (mock data)
echo -e "\n3. Testing: genofx functions list"
node bin/genofx.js functions list --limit 5

# Test 4: List pages (mock data)
echo -e "\n4. Testing: genofx pages list"
node bin/genofx.js pages list --limit 5

# Test 5: List hosting apps (mock data)
echo -e "\n5. Testing: genofx hosting list"
node bin/genofx.js hosting list --limit 5

# Test 6: Get specific app details
echo -e "\n6. Testing: genofx hosting get app-1"
node bin/genofx.js hosting get app-1

# Test 7: Get app logs
echo -e "\n7. Testing: genofx hosting logs app-1 --lines 3"
node bin/genofx.js hosting logs app-1 --lines 3

echo -e "\n✅ All tests completed with mock API"