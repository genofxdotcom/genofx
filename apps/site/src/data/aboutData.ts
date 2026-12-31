/**
 * Static About Page Data
 * Migrated from CMS database on 2026-02-12
 */

export const aboutPageData = {
    hero: {
        title: "About GenofX",
        subtitle: "Our Story",
        description: "Building the future of creative work, one tool at a time.",
    },
    mission: {
        title: "Our Mission",
        content: "We believe that creative work should be empowering, not frustrating. Our mission is to build tools that amplify human creativity and remove barriers to getting great work done.",
    },
    founderMessage: {
        title: "Why GenofX Exists",
        subtitle: "A MESSAGE FROM OUR FOUNDER",
        author: "Hannan Naveed",
        content: "To me, creative work is human work. And people shouldn't spend their money and energy on busywork. We built GenofX to give teams time and space to focus on what makes us real human: creative exploration, curiosity, imagination.",
        image: "/static-assets/about/founder-hannan.png",
        shape: "rounded" as const,
        borderColor: "hsl(var(--accent))",
        borderWidth: 2,
        bgColor: "hsl(var(--accent))",
        imageBg: {
            color: "hsl(var(--accent))",
            opacity: 0.8,
            blur: 32,
            inset: 6,
            insideGradient: "radial-gradient(closest-side, hsl(var(--accent)) 0%, transparent 70%)",
        },
    },
    values: [
        {
            icon: "Zap",
            title: "Speed",
            description: "We obsess over performance. Every millisecond matters.",
            customIcon: null,
        },
        {
            icon: "Shield",
            title: "Security",
            description: "Your data is your data. We take security seriously.",
            customIcon: null,
        },
        {
            icon: "Users",
            title: "Community",
            description: "We build in public and listen to our community.",
            customIcon: null,
        },
        {
            icon: "BadgeCheck",
            title: "Quality",
            description: "We'd rather do less, better. Quality over quantity.",
            customIcon: null,
        },
    ],
    seo: {
        title: "About | GenofX",
        description: "Learn about GenofX, our mission, and the team behind the product",
    },
};
