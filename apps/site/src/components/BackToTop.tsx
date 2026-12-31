import { useState, useEffect } from "react";
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowUp01Icon as ArrowUp } from '@hugeicons/core-free-icons';
import { motion, AnimatePresence } from "framer-motion";

export const BackToTop = () => {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const toggleVisibility = () => {
      if (window.scrollY > 300) {
        setIsVisible(true);
      } else {
        setIsVisible(false);
      }
    };

    window.addEventListener("scroll", toggleVisibility);
    return () => window.removeEventListener("scroll", toggleVisibility);
  }, []);

  const scrollToTop = () => {
    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  };

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.button
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.8 }}
          onClick={scrollToTop}
          className="fixed bottom-8 right-8 z-50 w-12 h-12 rounded-full glass-intense border border-border flex items-center justify-center hover:bg-foreground/10 transition-colors"
          aria-label="Back to top"
        >
          <HugeiconsIcon icon={ArrowUp} className="w-5 h-5"  />
        </motion.button>
      )}
    </AnimatePresence>
  );
};
