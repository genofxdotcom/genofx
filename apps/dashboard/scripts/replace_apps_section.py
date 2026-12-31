"""
One-time surgical edit to AppSidebar.tsx:
- Replace the entire "Apps" SidebarGroup (lines ~1254-1465) with CosmosSidebarSection
- Add import for CosmosSidebarSection at the top

The Apps block is identified by its opening comment marker and the closing
SidebarGroup tag immediately followed by an empty spacer div + ScrollArea close.
"""
import re
from pathlib import Path

target = Path(__file__).parent.parent / "src" / "components" / "layout" / "AppSidebar.tsx"
src = target.read_text(encoding="utf-8")

# Anchor 1: opening comment marker for the Apps block
opening_marker = "{/* 2. Apps (Merged System + Installed) */}"
# Anchor 2: closing pattern — three nested closes, blank line, two divs, ScrollArea close
# This pattern is unique to the end of the Apps block
closing_pattern = re.compile(
    r"</SidebarMenu>\s*\n\s*</SidebarGroupContent>\s*\n\s*</SidebarGroup>\s*\n\s*\n\s*<div className=\"h-4 group-data-\[collapsible=icon\]:hidden\" />\s*\n\s*\n\s*<div className=\"h-4\" />\s*\n\s*</ScrollArea>",
)

# Locate opening
i_open = src.find(opening_marker)
if i_open == -1:
    raise SystemExit("Apps opening marker not found — file may already be edited")

# Locate closing (search forward from opening)
m_close = closing_pattern.search(src, i_open)
if not m_close:
    raise SystemExit("Apps closing pattern not found")

i_close = m_close.end()

# The replacement: just the new Cosmos sidebar section + the same closing scaffold
# We preserve the trailing ScrollArea close so structure is intact
replacement = (
    "{/* 2. Cosmos (replaces Apps section in v3) */}\n"
    "            <CosmosSidebarSection accountId={currentWorkspaceId || undefined} isExpanded={isExpanded} />\n"
    "\n"
    "            <div className=\"h-4 group-data-[collapsible=icon]:hidden\" />\n"
    "\n"
    "            <div className=\"h-4\" />\n"
    "          </ScrollArea>"
)

new_src = src[:i_open] + replacement + src[i_close:]

# Add import for CosmosSidebarSection — add it after the workspace imports
import_line = 'import { CosmosSidebarSection } from "@/components/cosmos/CosmosSidebarSection";\n'
import_anchor = 'import { useAppReorder } from "@/hooks/useAppReorder";\n'
if import_line.strip() not in new_src:
    if import_anchor in new_src:
        new_src = new_src.replace(import_anchor, import_anchor + import_line, 1)
    else:
        # Fallback: prepend
        new_src = import_line + new_src

target.write_text(new_src, encoding="utf-8")

# Report what changed
print(f"Removed {i_close - i_open} characters from Apps section")
print(f"Replaced with CosmosSidebarSection ({len(replacement)} chars)")
print(f"Added import: {import_line.strip()}")
