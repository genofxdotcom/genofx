#!/bin/bash
# Generate wallpaper.png from wallpaper.svg
# Run this before building the Docker image if wallpaper.png doesn't exist
# Requires: ImageMagick (convert) or Inkscape

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SVG_FILE="${SCRIPT_DIR}/wallpaper.svg"
PNG_FILE="${SCRIPT_DIR}/wallpaper.png"

if [ -f "$PNG_FILE" ]; then
    echo "wallpaper.png already exists, skipping generation"
    exit 0
fi

echo "Generating wallpaper.png from SVG..."

# Try ImageMagick first
if command -v convert &>/dev/null; then
    convert -size 1920x1080 "$SVG_FILE" "$PNG_FILE"
    echo "Generated wallpaper.png using ImageMagick"
    exit 0
fi

# Try Inkscape
if command -v inkscape &>/dev/null; then
    inkscape "$SVG_FILE" -o "$PNG_FILE" -w 1920 -h 1080
    echo "Generated wallpaper.png using Inkscape"
    exit 0
fi

# Try rsvg-convert
if command -v rsvg-convert &>/dev/null; then
    rsvg-convert -w 1920 -h 1080 "$SVG_FILE" -o "$PNG_FILE"
    echo "Generated wallpaper.png using rsvg-convert"
    exit 0
fi

# Fallback: create a simple solid color PNG using Python
if command -v python3 &>/dev/null; then
    python3 -c "
from PIL import Image, ImageDraw, ImageFont
import sys

# Create dark gradient wallpaper
img = Image.new('RGB', (1920, 1080), '#1a1a2e')
draw = ImageDraw.Draw(img)

# Simple gradient effect
for y in range(1080):
    r = int(10 + (y / 1080) * 15)
    g = int(10 + (y / 1080) * 20)
    b = int(30 + (y / 1080) * 40)
    draw.line([(0, y), (1920, y)], fill=(r, g, b))

# Add GenofX text
try:
    font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 72)
    small_font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 20)
except:
    font = ImageFont.load_default()
    small_font = font

draw.text((960, 500), 'GenofX', fill='#ffffff', font=font, anchor='mm')
draw.text((960, 570), 'Cloud OS', fill='#e94560', font=small_font, anchor='mm')

img.save('$PNG_FILE')
print('Generated wallpaper.png using Python PIL')
" 2>/dev/null && exit 0
fi

# Last resort: create a minimal 1x1 PNG and note it needs replacement
echo "WARNING: No image tool available. Creating placeholder wallpaper."
echo "Install ImageMagick, Inkscape, or Python PIL to generate proper wallpaper."
# Create a minimal valid PNG (1x1 dark pixel, will be stretched)
printf '\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\x18\x05\x00\x00\x00\x02\x00\x01\xe2!\xbc3\x00\x00\x00\x00IEND\xaeB`\x82' > "$PNG_FILE"
