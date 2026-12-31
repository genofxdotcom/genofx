/**
 * Static Homepage Data — Cloud OS v4
 * Updated: 2026-05-30
 * Rewritten for consumer-friendly, outcome-focused language.
 */

export const homePageData = {
  hero: {
    headline: "GenofX",
    subheadline: ["Run Open Source Apps in Your Browser"],
    description:
      "Launch Photoshop, VS Code, Blender, and other open source apps instantly. No downloads, no installations. Just click to start creating.",
    buttons: [
      {
        variant: "primary" as const,
        label: "Launch Apps Now",
        href: "https://dash.genofx.com",
      },
      {
        variant: "outline" as const,
        label: "Start Free",
        href: "/pricing",
      },
    ],
    floatingPanels: [
      { icon: "Monitor", label: "Your Apps" },
      { icon: "Wifi", label: "Instant Access" },
      { icon: "HardDrive", label: "Auto-Save" },
    ],
  },

  features: {
    title: "Everything You Need",
    subtitle: "In Your Browser",
    description:
      "Run desktop apps in your browser with zero installs. Your workspace launches in seconds and saves automatically to the cloud.",
    items: [
      {
        title: "Run Desktop Apps in Your Browser",
        description:
          "Use Photoshop, VS Code, Blender, Premiere Pro, and more — all running smoothly in your browser. No downloads, no setup.",
        icon: "Monitor",
        iconType: "lucide",
      },
      {
        title: "Smooth, Responsive Streaming",
        description:
          "Your apps feel like they're running locally. Mouse, keyboard, and clipboard all work seamlessly. Works in Chrome, Firefox, and Safari.",
        icon: "Wifi",
        iconType: "lucide",
      },
      {
        title: "App Library",
        description:
          "unlimited apps ready to use the moment you sign in — Blender, VS Code, GIMP, Premiere Pro, and more. Install any software you need.",
        icon: "Layers",
        iconType: "lucide",
      },
      {
        title: "Cloud Storage That Just Works",
        description:
          "Your files save automatically to the cloud. Pick up where you left off, from any device. 2 GB included, pay-as-you-go on Enterprise.",
        icon: "HardDrive",
        iconType: "lucide",
      },
      {
        title: "Daily Compute for Free",
        description:
          "3 compute units per day free — that's 3 hours at 1GB or 6 hours at 0.5GB. Upgrade to Enterprise for 120 units/month and overage billing.",
        icon: "Timer",
        iconType: "lucide",
      },
      {
        title: "Simple, Flexible Billing",
        description:
          "Free to start, upgrade when you need more. Each workspace is a separate subscription — upgrade, downgrade, or cancel any time.",
        icon: "CreditCard",
        iconType: "lucide",
      },
    ],
  },

  builtInTools: {
    title: "Built-in",
    subtitle: "Everything you need, out of the box.",
    tools: [
      {
        title: "Full Desktop Experience",
        description: "A complete desktop environment, pre-configured and ready to use.",
        icon: "Monitor",
      },
      {
        title: "Instant Streaming",
        description: "Your apps stream live to your browser. Works in Chrome, Firefox, and Safari.",
        icon: "Wifi",
      },
      {
        title: "App Library",
        description: "unlimited apps ready to use instantly. No setup, no waiting.",
        icon: "Layers",
      },
      {
        title: "Automatic Cloud Storage",
        description: "Your files save automatically. Pick up where you left off, from any device.",
        icon: "HardDrive",
      },
      {
        title: "Team Collaboration",
        description: "Invite team members to your account. Share files and projects.",
        icon: "Users",
      },
      {
        title: "Account Settings",
        description: "Customize performance, storage, and preferences for your Cloud OS.",
        icon: "Settings",
      },
    ],
  },

  frameStudio: {
    title: "Creator Showcase",
    subtitle: "See what people are building.",
    description:
      "Designers, developers, and creators use Photoshop, VS Code, Blender, and more — all in their browser, from any device.",
    features: [
      "3D rendering with Blender",
      "Coding with VS Code",
      "Photo editing with Photoshop",
      "Video editing with Premiere Pro",
      "Documents and presentations",
    ],
    cta: {
      label: "Get Started Free",
      href: "https://dash.genofx.com",
    },
  },

  talentCommunity: {
    title: "Creator Community",
    subtitle: "Connect with people who build.",
    description:
      "Discover creators using GenofX for design, development, and content creation. Share your setup, get inspired, and collaborate.",
    features: [
      "Creator profiles",
      "Workspace showcases",
      "Project collaboration",
      "News and updates",
      "Community events",
    ],
    cta: {
      label: "Join the community",
      href: "/community",
    },
  },

  enterprise: {
    title: "Enterprise Trust",
    subtitle: "& Compliance",
    description: "Bank-level security with global compliance certifications.",
    certifications: [
      { name: "SOC 2 Type II", icon: "Shield" },
      { name: "ISO 27001", icon: "Award" },
      { name: "GDPR Compliant", icon: "Lock" },
      { name: "HIPAA Ready", icon: "Heart" },
    ],
    features: [
      "End-to-end encryption",
      "SSO & SAML",
      "Advanced audit logs",
      "Custom data retention",
      "Dedicated support",
      "99.99% uptime SLA",
    ],
  },

  community: {
    title: "Join the",
    subtitle: "Community",
    description: "Connect with thousands of creators, developers, and innovators.",
    resources: [
      {
        title: "Documentation",
        description: "Comprehensive guides for Cloud OS, billing, and the app library",
        icon: "BookOpen",
        link: "/docs",
      },
      {
        title: "Blog",
        description: "Latest updates, tutorials, and Cloud OS insights",
        icon: "Newspaper",
        link: "/blog",
      },
      {
        title: "Changelog",
        description: "Track new features and improvements",
        icon: "GitBranch",
        link: "/changelog",
      },
      {
        title: "Community",
        description: "Connect with creators and share your setup",
        icon: "Users",
        link: "/community",
      },
    ],
  },

  demos: {
    title: "See GenofX in",
    subtitle: "Action",
    description: "Real examples of powerful software running right in the browser.",
    timeline: ["Open", "Stream", "Run", "Save", "Scale"],
    items: [
      {
        title: "Your Desktop, In the Browser",
        description: "A full desktop experience streaming live to your browser tab",
        icon: "Monitor",
        iconType: "lucide",
        video: "https://genofx-lumina-cms-media-ap.s3.ap-south-1.amazonaws.com/images/1770894531307-qrc6hu.png",
      },
      {
        title: "App Library",
        description: "unlimited apps ready to use — Blender, VS Code, Photoshop, Premiere Pro, and more",
        icon: "Layers",
        iconType: "lucide",
        video: "https://genofx-lumina-cms-media-ap.s3.ap-south-1.amazonaws.com/images/1770894468097-4b8gle.png",
      },
      {
        title: "Automatic Cloud Storage",
        description: "Your files save automatically — pick up where you left off, from any device",
        icon: "HardDrive",
        iconType: "lucide",
        video: "https://genofx-lumina-cms-media-ap.s3.ap-south-1.amazonaws.com/images/1770894577544-3tfpd.png",
      },
    ],
  },

  finalCTA: {
    title: "Your creative workspace is one click away.",
    description:
      "Free to start, upgrade when you need more. No credit card required.",
    buttons: [
      {
        variant: "primary" as const,
        label: "Get Started Free →",
        href: "https://dash.genofx.com",
      },
    ],
  },

  seo: {
    title: "GenofX — Run n8n, Gitea, Grafana & 50+ Web Apps With One Click",
    description: "Install and run private web apps like n8n, Uptime Kuma, code-server, and Metabase in 30 seconds. No VPS, no Docker setup, no security config. Your private dashboard for self-hosted tools.",
    keywords: [
      "self-hosted apps without VPS",
      "run n8n without server",
      "one click install web apps",
      "private dashboard apps",
      "n8n hosting",
      "gitea hosting",
      "uptime kuma cloud",
      "grafana managed",
      "self-hosted alternative",
      "docker apps dashboard",
      "run web apps instantly",
      "private web app hosting",
    ],
    canonical: "/",
    noindex: false,
    ogImage: "/og-default.png",
  },
};
