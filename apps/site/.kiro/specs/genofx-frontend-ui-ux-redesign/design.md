# Frontend UI/UX Redesign - Design Document
**Date:** April 2, 2026  
**Status:** Design Specification  
**Scope:** Complete frontend redesign with modern animations and improved styling

---

## DESIGN SYSTEM OVERVIEW

### Color Palette

**Primary Colors:**
```
Primary Blue:     #667eea (RGB: 102, 126, 234)
Secondary Purple: #764ba2 (RGB: 118, 75, 162)
Accent Cyan:      #06b6d4 (RGB: 6, 182, 212)
```

**Neutral Colors:**
```
Background:  #0f172a (RGB: 15, 23, 42)   - Dark navy
Surface:     #1e293b (RGB: 30, 41, 59)   - Dark gray
Text:        #f1f5f9 (RGB: 241, 245, 249) - Light
Border:      #334155 (RGB: 51, 65, 85)   - Gray
```

**Semantic Colors:**
```
Success: #10b981 (Green)
Warning: #f59e0b (Amber)
Error:   #ef4444 (Red)
Info:    #3b82f6 (Blue)
```

### Typography System

**Font Stack:**
- Primary: `Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`
- Monospace: `'Fira Code', 'Courier New', monospace`

**Type Scale:**
```
Display:  32px, 700 weight, 1.2 line-height
H1:       28px, 700 weight, 1.3 line-height
H2:       24px, 600 weight, 1.3 line-height
H3:       20px, 600 weight, 1.4 line-height
Body:     16px, 400 weight, 1.5 line-height
Small:    14px, 400 weight, 1.5 line-height
Tiny:     12px, 400 weight, 1.4 line-height
```

### Spacing System

**Spacing Scale:**
```
xs:   4px
sm:   8px
md:   16px
lg:   24px
xl:   32px
2xl:  48px
3xl:  64px
```

---

## LAYOUT SPECIFICATIONS

### Homepage Layout (Desktop)

```
┌─────────────────────────────────────────────────────────────────┐
│                         HEADER / NAV                             │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │  Greeting Section (Good Morning, [User]!)               │   │
│  │  [Animated fade-in on load]                             │   │
│  └──────────────────────────────────────────────────────────┘   │
│                                                                   │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │  Banner Carousel (CMS-managed)                           │   │
│  │  [Smooth fade transitions, gradient overlay]            │   │
│  │  ◄  [Banner Image]  ►                                   │   │
│  └──────────────────────────────────────────────────────────┘   │
│                                                                   │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │  Post Creator                                            │   │
│  │  [Avatar] [What's on your mind?] [📎] [😊] [Post]      │   │
│  └──────────────────────────────────────────────────────────┘   │
│                                                                   │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │  Suggested Accounts (Horizontal Scroll)                 │   │
│  │  [Card] [Card] [Card] [Card] ►                          │   │
│  │  [Hover: lift effect, follow button appears]            │   │
│  └──────────────────────────────────────────────────────────┘   │
│                                                                   │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │  Trending Carousel (Horizontal Scroll)                  │   │
│  │  [Post] [Post] [Post] [Post] ►                          │   │
│  │  [Hover: lift effect, like button appears]              │   │
│  └──────────────────────────────────────────────────────────┘   │
│                                                                   │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │  Top Apps Grid (3 columns)                               │   │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐               │   │
│  │  │ App Card │  │ App Card │  │ App Card │               │   │
│  │  │[Hover]   │  │[Hover]   │  │[Hover]   │               │   │
│  │  └──────────┘  └──────────┘  └──────────┘               │   │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐               │   │
│  │  │ App Card │  │ App Card │  │ App Card │               │   │
│  │  │[Hover]   │  │[Hover]   │  │[Hover]   │               │   │
│  │  └──────────┘  └──────────┘  └──────────┘               │   │
│  └──────────────────────────────────────────────────────────┘   │
│                                                                   │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │  Top Communities Grid (3 columns)                        │   │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐               │   │
│  │  │Community │  │Community │  │Community │               │   │
│  │  │[Hover]   │  │[Hover]   │  │[Hover]   │               │   │
│  │  └──────────┘  └──────────┘  └──────────┘               │   │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐               │   │
│  │  │Community │  │Community │  │Community │               │   │
│  │  │[Hover]   │  │[Hover]   │  │[Hover]   │               │   │
│  │  └──────────┘  └──────────┘  └──────────┘               │   │
│  └──────────────────────────────────────────────────────────┘   │
│                                                                   │
└─────────────────────────────────────────────────────────────────┘
```

### Homepage Layout (Mobile)

```
┌──────────────────────────┐
│      HEADER / NAV        │
├──────────────────────────┤
│                          │
│ ┌──────────────────────┐ │
│ │ Greeting Section     │ │
│ │ [Fade-in animation]  │ │
│ └──────────────────────┘ │
│                          │
│ ┌──────────────────────┐ │
│ │ Banner Carousel      │ │
│ │ [Smooth transitions] │ │
│ │ ◄  [Banner]  ►       │ │
│ └──────────────────────┘ │
│                          │
│ ┌──────────────────────┐ │
│ │ Post Creator         │ │
│ │ [What's on mind?]    │ │
│ │ [Post Button]        │ │
│ └──────────────────────┘ │
│                          │
│ ┌──────────────────────┐ │
│ │ Suggested Accounts   │ │
│ │ [Horizontal scroll]  │ │
│ │ [Card] [Card] ►      │ │
│ └──────────────────────┘ │
│                          │
│ ┌──────────────────────┐ │
│ │ Trending Carousel    │ │
│ │ [Horizontal scroll]  │ │
│ │ [Post] [Post] ►      │ │
│ └──────────────────────┘ │
│                          │
│ ┌──────────────────────┐ │
│ │ Top Apps (1 column)  │ │
│ │ ┌──────────────────┐ │ │
│ │ │ App Card         │ │ │
│ │ └──────────────────┘ │ │
│ │ ┌──────────────────┐ │ │
│ │ │ App Card         │ │ │
│ │ └──────────────────┘ │ │
│ │ ┌──────────────────┐ │ │
│ │ │ App Card         │ │ │
│ │ └──────────────────┘ │ │
│ └──────────────────────┘ │
│                          │
│ ┌──────────────────────┐ │
│ │ Top Communities      │ │
│ │ ┌──────────────────┐ │ │
│ │ │ Community Card   │ │ │
│ │ └──────────────────┘ │ │
│ │ ┌──────────────────┐ │ │
│ │ │ Community Card   │ │ │
│ │ └──────────────────┘ │ │
│ │ ┌──────────────────┐ │ │
│ │ │ Community Card   │ │ │
│ │ └──────────────────┘ │ │
│ └──────────────────────┘ │
│                          │
└──────────────────────────┘
```

### Lobby Tab Layout (Desktop)

```
┌─────────────────────────────────────────────────────────────────┐
│                         HEADER / NAV                             │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│  ┌──────────────────────────────┐  ┌──────────────────────────┐ │
│  │   MAIN FEED (Left)           │  │  SIDEBAR (Right/Sticky)  │ │
│  │                              │  │                          │ │
│  │ ┌────────────────────────┐   │  │ ┌──────────────────────┐ │ │
│  │ │ Trending Topics        │   │  │ │ Trending Topics      │ │ │
│  │ │ [Topic] [Topic] [More] │   │  │ │ [Topic] [Topic]      │ │ │
│  │ └────────────────────────┘   │  │ │ [Topic] [Topic]      │ │ │
│  │                              │  │ │ [Topic] [Topic]      │ │ │
│  │ ┌────────────────────────┐   │  │ │ [View More]          │ │ │
│  │ │ Post Card              │   │  │ └──────────────────────┘ │ │
│  │ │ [Author] [Time]        │   │  │                          │ │
│  │ │ [Content]              │   │  │ ┌──────────────────────┐ │ │
│  │ │ [Like] [Comment] [Share]   │  │ │ Featured Communities │ │ │
│  │ │ [Hover: lift effect]   │   │  │ │ [Community] [Join]   │ │ │
│  │ └────────────────────────┘   │  │ │ [Community] [Join]   │ │ │
│  │                              │  │ │ [Community] [Join]   │ │ │
│  │ ┌────────────────────────┐   │  │ │ [View More]          │ │ │
│  │ │ [AD PLACEMENT]         │   │  │ └──────────────────────┘ │ │
│  │ │ [Adsense Banner]       │   │  │                          │ │
│  │ └────────────────────────┘   │  │ ┌──────────────────────┐ │ │
│  │                              │  │ │ Suggested Users      │ │ │
│  │ ┌────────────────────────┐   │  │ │ [User] [Follow]      │ │ │
│  │ │ Post Card              │   │  │ │ [User] [Follow]      │ │ │
│  │ │ [Author] [Time]        │   │  │ │ [User] [Follow]      │ │ │
│  │ │ [Content]              │   │  │ │ [View More]          │ │ │
│  │ │ [Like] [Comment] [Share]   │  │ └──────────────────────┘ │ │
│  │ │ [Hover: lift effect]   │   │  │                          │ │
│  │ └────────────────────────┘   │  │                          │ │
│  │                              │  │                          │ │
│  │ [Infinite Scroll - Load More] │  │                          │ │
│  │                              │  │                          │ │
│  └──────────────────────────────┘  └──────────────────────────┘ │
│                                                                   │
└─────────────────────────────────────────────────────────────────┘
```

### Lobby Tab Layout (Mobile)

```
┌──────────────────────────┐
│      HEADER / NAV        │
├──────────────────────────┤
│                          │
│ ┌──────────────────────┐ │
│ │ Trending Topics      │ │
│ │ [Topic] [Topic]      │ │
│ │ [Topic] [Topic]      │ │
│ │ [View More]          │ │
│ └──────────────────────┘ │
│                          │
│ ┌──────────────────────┐ │
│ │ Post Card            │ │
│ │ [Author] [Time]      │ │
│ │ [Content]            │ │
│ │ [Like] [Comment]     │ │
│ │ [Hover: lift]        │ │
│ └──────────────────────┘ │
│                          │
│ ┌──────────────────────┐ │
│ │ [AD PLACEMENT]       │ │
│ │ [Adsense Banner]     │ │
│ └──────────────────────┘ │
│                          │
│ ┌──────────────────────┐ │
│ │ Post Card            │ │
│ │ [Author] [Time]      │ │
│ │ [Content]            │ │
│ │ [Like] [Comment]     │ │
│ │ [Hover: lift]        │ │
│ └──────────────────────┘ │
│                          │
│ [Infinite Scroll]        │
│                          │
└──────────────────────────┘
```

### AI Agent Layout (Desktop)

```
┌─────────────────────────────────────────────────────────────────┐
│                    SYNTH AI AGENT                                │
├─────────────────────────────────────────────────────────────────┤
│                                                                   │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │ Model: [Claude 3 Opus ▼]  Mode: [Chat ▼]               │   │
│  │ [Gradient background, premium feel]                      │   │
│  └──────────────────────────────────────────────────────────┘   │
│                                                                   │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │                                                          │   │
│  │  [Chat Messages Area - Infinite Scroll]                 │   │
│  │                                                          │   │
│  │  ┌────────────────────────────────────────────────────┐ │   │
│  │  │ User: What is machine learning?                   │ │   │
│  │  └────────────────────────────────────────────────────┘ │   │
│  │                                                          │   │
│  │  ┌────────────────────────────────────────────────────┐ │   │
│  │  │ AI: Machine learning is a subset of AI that...    │ │   │
│  │  │                                                    │ │   │
│  │  │ ```python                                         │ │   │
│  │  │ def train_model(data):                            │ │   │
│  │  │     return model.fit(data)                        │ │   │
│  │  │ ```                                               │ │   │
│  │  │                                                    │ │   │
│  │  │ [Copy] [Regenerate] [Share]                       │ │   │
│  │  └────────────────────────────────────────────────────┘ │   │
│  │                                                          │   │
│  └──────────────────────────────────────────────────────────┘   │
│                                                                   │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │ Quick Actions:                                           │   │
│  │ [Explain] [Summarize] [Code] [Analyze] [Create]        │   │
│  └──────────────────────────────────────────────────────────┘   │
│                                                                   │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │ [Input Area - AI Styled]                               │   │
│  │ ┌────────────────────────────────────────────────────┐  │   │
│  │ │ Ask me anything... [📎] [😊] [Send ➤]            │  │   │
│  │ └────────────────────────────────────────────────────┘  │   │
│  │ [Gradient border, premium feel]                         │   │
│  └──────────────────────────────────────────────────────────┘   │
│                                                                   │
└─────────────────────────────────────────────────────────────────┘
```

### AI Agent Layout (Mobile)

```
┌──────────────────────────┐
│    SYNTH AI AGENT        │
├──────────────────────────┤
│                          │
│ ┌──────────────────────┐ │
│ │ Model: [Claude ▼]    │ │
│ │ Mode: [Chat ▼]       │ │
│ │ [Gradient bg]        │ │
│ └──────────────────────┘ │
│                          │
│ ┌──────────────────────┐ │
│ │ Chat Messages        │ │
│ │                      │ │
│ │ User: Hello!         │ │
│ │                      │ │
│ │ AI: Hi there!        │ │
│ │ [Copy] [Regen]       │ │
│ │                      │ │
│ └──────────────────────┘ │
│                          │
│ ┌──────────────────────┐ │
│ │ Quick Actions:       │ │
│ │ [Explain] [Code]     │ │
│ │ [Summarize] [More]   │ │
│ └──────────────────────┘ │
│                          │
│ ┌──────────────────────┐ │
│ │ [Input Area]         │ │
│ │ [Ask me anything...] │ │
│ │ [📎] [Send ➤]        │ │
│ └──────────────────────┘ │
│                          │
└──────────────────────────┘
```

---

## COMPONENT SPECIFICATIONS

### App Card Component

```
┌─────────────────────────────┐
│  [Gradient Banner/Image]    │
│  ┌─────────────────────────┐│
│  │ [Icon] App Name         ││
│  │ Short description...    ││
│  │ ⭐ 4.8 (1.2K reviews)   ││
│  │ 50K+ installs           ││
│  │ [Install Button]        ││
│  └─────────────────────────┘│
│ [Hover: lift effect, shadow] │
└─────────────────────────────┘
```

### Post Card Component

```
┌──────────────────────────────┐
│ [Avatar] Author Name         │
│ @username · 2 hours ago      │
├──────────────────────────────┤
│ Post content goes here...    │
│ [Image if available]         │
├──────────────────────────────┤
│ ❤️ 234  💬 45  🔄 12  📤     │
│ [Hover: like button fills]   │
└──────────────────────────────┘
```

### Community Card Component

```
┌──────────────────────────────┐
│ [Community Banner]           │
│ [Icon] Community Name        │
│ Description...               │
│ 1.2K members                 │
│ [Join Button]                │
│ [Hover: lift effect]         │
└──────────────────────────────┘
```

---

## ANIMATION SPECIFICATIONS

### Fade-in on Scroll
- **Trigger:** Element enters viewport
- **Duration:** 500ms
- **Easing:** ease-out
- **Effect:** Opacity 0 → 1, Y position -20px → 0

### Hover-lift Effect
- **Trigger:** Mouse hover on card
- **Duration:** 150ms
- **Easing:** ease-out
- **Effect:** Y position 0 → -4px, shadow increase

### Smooth Transitions
- **Duration:** 300ms
- **Easing:** ease-in-out
- **Effect:** All state changes use smooth transitions

### Skeleton Loaders
- **Duration:** 1.5s infinite
- **Effect:** Shimmer animation from left to right
- **Color:** Gradient from surface to lighter surface

### Toast Notifications
- **Duration:** 300ms enter, 200ms exit
- **Position:** Top center
- **Effect:** Slide down on enter, slide up on exit

---

## RESPONSIVE BREAKPOINTS

### Mobile (< 640px)
- Single column layouts
- Full-width cards
- Simplified navigation
- Touch-friendly spacing (48px minimum)
- Horizontal scroll for carousels

### Tablet (640px - 1024px)
- Two column layouts
- Adjusted spacing
- Sidebar on right (if applicable)
- Optimized touch targets

### Desktop (> 1024px)
- Three+ column layouts
- Full spacing
- Sticky sidebars
- Optimized for mouse interaction

---

## ACCESSIBILITY SPECIFICATIONS

### Color Contrast
- Text on background: 4.5:1 minimum
- UI components: 3:1 minimum
- Focus indicators: Visible and clear

### Keyboard Navigation
- Tab order logical and intuitive
- Focus indicators visible
- All interactive elements keyboard accessible
- Escape key closes modals

### Screen Reader Support
- Semantic HTML
- ARIA labels where needed
- Form labels associated with inputs
- Image alt text

### Motion & Animation
- Respects prefers-reduced-motion
- No auto-playing animations
- Animations can be disabled

---

## PERFORMANCE SPECIFICATIONS

### Image Optimization
- WebP format with fallback
- Responsive images (srcset)
- Lazy loading for below-fold images
- Optimized file sizes

### Code Splitting
- Route-based code splitting
- Component lazy loading
- Vendor bundle optimization

### Caching Strategy
- Browser caching for static assets
- Service worker for offline support
- API response caching

---

*Status: Design Complete*  
*Ready for Implementation Tasks*
