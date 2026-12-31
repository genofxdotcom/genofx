import { motion } from "framer-motion";
import { useSiteContent } from "@/hooks/useSiteContent";
import { DynamicIcon } from "@/components/DynamicIcon";

export const TrustedByMarquee = () => {
    const { data: content } = useSiteContent();

    const trustedCompanies = content?.enterprise?.trustedCompanies || [];

    if (trustedCompanies.length === 0) return null;

    // Duplicate list for seamless loop
    const duplicatedCompanies = [...trustedCompanies, ...trustedCompanies, ...trustedCompanies];

    return (
        <div className="w-full py-12 section-divider overflow-hidden">
            <div className="container mx-auto px-4 mb-6 text-center">
                <p className="text-sm font-medium text-muted-foreground uppercase ">
                    Trusted by teams at
                </p>
            </div>

            <div className="relative flex overflow-hidden mask-gradient-x">
                {/* Gradient Masks */}
                <div className="absolute left-0 top-0 bottom-0 w-20 z-10 bg-gradient-to-r from-background to-transparent pointer-events-none" />
                <div className="absolute right-0 top-0 bottom-0 w-20 z-10 bg-gradient-to-l from-background to-transparent pointer-events-none" />

                <motion.div
                    className="flex gap-12 items-center"
                    animate={{
                        x: ["0%", "-50%"],
                    }}
                    transition={{
                        x: {
                            repeat: Infinity,
                            repeatType: "loop",
                            duration: 80, // Slower animation
                            ease: "linear",
                        },
                    }}
                    style={{ width: "max-content" }}
                >
                    {[...duplicatedCompanies, ...duplicatedCompanies].map((company: any, idx: number) => (
                        <div
                            key={`${company.name}-${idx}`}
                            className="flex items-center justify-center transition-all duration-300 px-8"
                            style={{
                                width: '200px',
                                height: '80px',
                            }}
                            title={company.name}
                        >
                            <DynamicIcon
                                name={company.svg}
                                customIcon={company.svg}
                                type="svg"
                                className="w-full h-full text-foreground/80 hover:text-foreground transition-colors"
                                size={56} // Increased base size
                            />
                        </div>
                    ))}
                </motion.div>
            </div>
        </div>
    );
};
