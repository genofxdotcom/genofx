#!/usr/bin/env python3
"""Contrast check for the design tokens in src/index.css (DESIGN.md section 2.4).
Run: python3 scripts/contrast-check.py   Exit code 1 if any text pair falls below 4.5:1.
"""
import sys
import re, colorsys
css = open('src/index.css').read()
def block(sel):
    m = re.search(sel + r'\s*\{(.*?)\n\s*\}', css, re.S)
    return dict(re.findall(r'--([\w-]+):\s*([^;]+);', m.group(1)))
def hsl(v):
    h, s, l = re.findall(r'[-\d.]+', v)[:3]
    h = float(h) / 360; s = float(s) / 100; l = float(l) / 100
    r, g, b = colorsys.hls_to_rgb(h, l, s); return (r, g, b)
def lum(c):
    def f(x): return x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4
    r, g, b = c; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
def cr(a, b):
    la, lb = lum(a), lum(b); hi, lo = max(la, lb), min(la, lb); return (hi + 0.05) / (lo + 0.05)
modes = {'dark': block(r':root'), 'light': block(r'\.light')}
pairs = [('foreground','background'),('foreground','card'),('muted-foreground','background'),('muted-foreground','card'),
         ('muted-foreground','muted'),('foreground','popover'),('primary-foreground','primary'),('foreground','muted'),
         ('brand','background'),('destructive','background'),('border','background'),('border','card')]
fails = 0
for name, t in modes.items():
    print(f'== {name}  (L = HSL lightness, %)')
    for sel in ['background','card','popover','muted','secondary','accent','input','border']:
        if sel in t: print(f'  {sel:12} L={float(re.findall(r"[\d.]+",t[sel].split()[2])[0]):5.1f}  {t[sel]}')
    for a, b in pairs:
        if a in t and b in t:
            r = cr(hsl(t[a]), hsl(t[b]))
            flag = 'OK' if r >= 4.5 else ('UI 3:1 ok' if r >= 3 else 'FAIL')
            if a in ('foreground','muted-foreground','primary-foreground','brand-text') and r < 4.5: fails += 1
            print(f'  {a:18} on {b:12} {r:5.2f}:1  {flag}')



sys.exit(1 if fails else 0)
