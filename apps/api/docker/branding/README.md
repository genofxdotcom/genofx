# GenofX Cloud OS Branding

## Color Palette

| Token          | Hex       | Usage                        |
|----------------|-----------|------------------------------|
| Primary        | #6366f1   | Buttons, active states       |
| Secondary      | #8b5cf6   | Hover states, accents        |
| Background     | #0f0a1e   | Desktop wallpaper base       |
| Text           | #ffffff   | All foreground text          |
| Accent         | #a78bfa   | Links, highlights            |

## Assets Required

- `wallpaper.png` - 1920x1080 desktop wallpaper (dark gradient with GenofX logo)
- `logo.svg` - GenofX logo for start menu and splash screen
- `icon-theme/` - Custom icon set (inherits from Papirus-Dark)

## XFCE Customization

- Window manager theme: `genofx-dark` (based on Greybird-dark)
- Panel: Bottom position, 48px height, translucent dark background
- Start menu: GenofX logo as launcher icon
- Terminal: Transparent background with #0f0a1e tint

## Font Stack

- UI: Inter (system fallback: sans-serif)
- Terminal: JetBrains Mono (fallback: monospace)
