import { useState, useEffect, useRef, useCallback } from "react";
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowDown01Icon as ChevronDown, Cancel01Icon as X, Menu01Icon as Menu } from '@hugeicons/core-free-icons';
import { motion, AnimatePresence } from "framer-motion";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useSiteContent } from "@/hooks/useSiteContent";
import genofxLogo from "@/assets/genofx-logo.png";
import { useAnnouncement } from "@/contexts/AnnouncementContext";
import { SoundToggle } from "@/components/SoundToggle";

const menuItems = [
  {
    label: "Product",
    submenu: [
      { name: "How it works", href: "#how-it-works" },
      { name: "Features", href: "#features" },
      { name: "Mcp", href: "/mcp" },
      { name: "Cli", href: "/cli" },
    ],
  },
  {
    label: "Resources",
    submenu: [
      { name: "Documentation", href: "/docs" },
      { name: "Blog", href: "/blog" },
      { name: "Changelog", href: "/changelog" },
    ],
  },
  { label: "Pricing", submenu: null, href: "/pricing" },
  { label: "About", submenu: null, href: "/about" },
];

export const Navbar = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { isVisible: isAnnouncementVisible, setIsVisible: setAnnouncementVisible } = useAnnouncement();
  const { data: content } = useSiteContent();
  const [isScrolled, setIsScrolled] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [activeDropdown, setActiveDropdown] = useState<string | null>(null);
  const [activeMobileDropdown, setActiveMobileDropdown] = useState<string | null>(null);
  const dropdownTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [wasAnnouncementVisible, setWasAnnouncementVisible] = useState(isAnnouncementVisible);

  const getBrandSuffix = () => {
    const host = window.location.hostname;
    if (host === 'docs.genofx.com' || location.pathname.startsWith("/docs")) return "Docs";
    if (host === 'blog.genofx.com' || location.pathname.startsWith("/blog")) return "Blog";
    if (host === 'ads.genofx.com' || location.pathname.startsWith("/sponsor")) return "Sponsor";
    return "";
  };

  const brandSuffix = getBrandSuffix();

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 20);
    };
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  // Lock body scroll when mobile menu is open and hide announcement
  useEffect(() => {
    if (isMobileMenuOpen) {
      document.body.style.overflow = "hidden";
      setWasAnnouncementVisible(isAnnouncementVisible);
      setAnnouncementVisible(false);
    } else {
      document.body.style.overflow = "";
      if (wasAnnouncementVisible) {
        setAnnouncementVisible(true);
      }
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isMobileMenuOpen, isAnnouncementVisible, wasAnnouncementVisible, setAnnouncementVisible]);

  const handleMouseEnter = (label: string) => {
    if (dropdownTimeoutRef.current) {
      clearTimeout(dropdownTimeoutRef.current);
      dropdownTimeoutRef.current = null;
    }
    setActiveDropdown(label);
  };

  const handleMouseLeave = () => {
    if (dropdownTimeoutRef.current) {
      clearTimeout(dropdownTimeoutRef.current);
      dropdownTimeoutRef.current = null;
    }
    setActiveDropdown(null);
  };

  const handleNavClick = (href: string) => {
    setIsMobileMenuOpen(false);
    setActiveDropdown(null);

    if (href.startsWith("/#") || href.includes("genofx.com/#")) {
      const sectionId = href.split("#")[1];
      if (location.pathname === "/" && !href.startsWith("http")) {
        const element = document.getElementById(sectionId);
        if (element) {
          element.scrollIntoView({ behavior: "smooth" });
        }
      } else {
        // Navigate to genofx.com home with hash
        window.location.href = `https://genofx.com/#${sectionId}`;
      }
    } else if (href.startsWith('http')) {
      window.location.href = href;
    } else {
      navigate(href);
    }
  };

  const toggleMobileDropdown = (label: string) => {
    setActiveMobileDropdown(activeMobileDropdown === label ? null : label);
  };

  // Get all submenu items for mega menu
  const getMegaMenuItems = () => {
    return menuItems.filter(item => item.submenu);
  };

  // Keyboard navigation for mega menu
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (!activeDropdown) return;

    const megaMenuItems = getMegaMenuItems();
    const allLinks: { href: string; categoryIndex: number; itemIndex: number }[] = [];

    megaMenuItems.forEach((category, catIdx) => {
      category.submenu?.forEach((item, itemIdx) => {
        allLinks.push({ href: item.href, categoryIndex: catIdx, itemIndex: itemIdx });
      });
    });

    const focusedElement = document.activeElement;
    const currentIndex = allLinks.findIndex((_, idx) =>
      focusedElement === document.querySelector(`[data-mega-menu-item="${idx}"]`)
    );

    switch (e.key) {
      case "Escape":
        setActiveDropdown(null);
        break;
      case "ArrowDown":
        e.preventDefault();
        if (currentIndex < allLinks.length - 1) {
          const nextElement = document.querySelector(`[data-mega-menu-item="${currentIndex + 1}"]`) as HTMLElement;
          nextElement?.focus();
        } else if (currentIndex === -1 && allLinks.length > 0) {
          const firstElement = document.querySelector(`[data-mega-menu-item="0"]`) as HTMLElement;
          firstElement?.focus();
        }
        break;
      case "ArrowUp":
        e.preventDefault();
        if (currentIndex > 0) {
          const prevElement = document.querySelector(`[data-mega-menu-item="${currentIndex - 1}"]`) as HTMLElement;
          prevElement?.focus();
        }
        break;
      case "ArrowRight":
        e.preventDefault();
        // Move to next category
        if (currentIndex !== -1) {
          const currentLink = allLinks[currentIndex];
          const nextCategoryStart = allLinks.findIndex(
            (link, idx) => idx > currentIndex && link.categoryIndex !== currentLink.categoryIndex
          );
          if (nextCategoryStart !== -1) {
            const nextElement = document.querySelector(`[data-mega-menu-item="${nextCategoryStart}"]`) as HTMLElement;
            nextElement?.focus();
          }
        }
        break;
      case "ArrowLeft":
        e.preventDefault();
        // Move to previous category
        if (currentIndex !== -1) {
          const currentLink = allLinks[currentIndex];
          const prevCategoryLinks = allLinks.filter(
            (link, idx) => idx < currentIndex && link.categoryIndex !== currentLink.categoryIndex
          );
          if (prevCategoryLinks.length > 0) {
            const prevCategoryStart = allLinks.findIndex(
              link => link.categoryIndex === prevCategoryLinks[prevCategoryLinks.length - 1].categoryIndex
            );
            const prevElement = document.querySelector(`[data-mega-menu-item="${prevCategoryStart}"]`) as HTMLElement;
            prevElement?.focus();
          }
        }
        break;
    }
  }, [activeDropdown]);

  // Close mega menu on escape key globally
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && activeDropdown) {
        setActiveDropdown(null);
      }
    };
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [activeDropdown]);

  return (
    <motion.nav
      initial={{ y: -100 }}
      animate={{ y: 0 }}
      className={`fixed left-0 right-0 z-50 transition-all duration-500 ${isAnnouncementVisible && content?.announcement?.enabled ? "top-[52px]" : "top-0"
        } ${isScrolled ? "py-2" : "py-4"}`}
    >
      <div className="container mx-auto px-4">
        <div
          className={`ios-glass rounded-2xl transition-all duration-500 overflow-hidden ${activeDropdown ? "rounded-b-2xl" : ""
            }`}
        >
          {/* Main navbar row */}
          <div className="px-6 py-3 flex items-center justify-between">
            {/* Logo */}
            <svg width="0" height="0" style={{ position: 'absolute' }}>
              <defs>
                <filter id="logoOutline">
                  <feColorMatrix type="saturate" values="1.1" />
                  <feGaussianBlur in="SourceGraphic" stdDeviation="0.5" />
                  <feFlood floodColor="currentColor" floodOpacity="0.3" result="coloredBg" />
                  <feComposite in="coloredBg" in2="SourceGraphic" operator="in" result="outlineOnly" />
                  <feGaussianBlur in="outlineOnly" stdDeviation="1.5" result="blurred" />
                  <feComposite in="blurred" in2="SourceGraphic" operator="out" result="outline" />
                  <feComposite in="SourceGraphic" in2="outline" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" />
                </filter>
              </defs>
            </svg>
            <motion.div
              whileHover={{ scale: 1.05 }}
              className="flex items-center space-x-2"
            >
              <Link to="/" className="flex items-center gap-2">
                <img src={genofxLogo} alt="GenofX" className="h-8 w-auto" style={{ filter: 'drop-shadow(0 0 2px rgba(0, 0, 0, 0.5)) drop-shadow(1px 1px 2px rgba(0, 0, 0, 0.3))' }} />
                {brandSuffix && (
                  <span className="hidden sm:inline text-sm md:text-base font-semibold text-foreground/90">
                    {brandSuffix}
                  </span>
                )}
              </Link>
            </motion.div>

            {/* Desktop Menu */}
            <div className="hidden lg:flex items-center space-x-8">
              {menuItems.map((item) => (
                <div
                  key={item.label}
                  onMouseEnter={() => item.submenu && handleMouseEnter(item.label)}
                  onMouseLeave={handleMouseLeave}
                >
                  {item.submenu ? (
                    <button
                      className={`flex items-center space-x-1 font-medium transition-colors ${activeDropdown === item.label
                        ? "text-accent"
                        : "text-foreground hover:text-accent"
                        }`}
                    >
                      <span>{item.label}</span>
                      <HugeiconsIcon icon={ChevronDown}
                        className={`w-4 h-4 transition-transform duration-300 ${activeDropdown === item.label ? "rotate-180" : ""
                          }`}
                       />
                    </button>
                  ) : (
                    <a
                      href={item.href || "/"}
                      className="flex items-center space-x-1 text-foreground hover:text-accent transition-colors font-medium"
                    >
                      <span>{item.label}</span>
                    </a>
                  )}
                </div>
              ))}
            </div>

            {/* CTA Buttons */}
            <div className="hidden lg:flex items-center space-x-3">
              <SoundToggle />
              <a href="https://dash.genofx.com/auth/login" className="px-4 py-2 text-sm text-foreground/80 hover:text-foreground transition-colors">
                Sign in
              </a>
              <a href="https://dash.genofx.com/auth/signup" className="px-5 py-2 bg-white hover:bg-white/90 text-black font-medium rounded-xl text-sm transition-all hover:shadow-[0_0_28px_-4px_hsl(var(--cosmic)/0.75)]">
                Start Building Free
              </a>
            </div>

            {/* Mobile Menu Button */}
            <div className="lg:hidden flex items-center space-x-3">
              <button
                onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                className="text-foreground"
              >
                {isMobileMenuOpen ? <HugeiconsIcon icon={X} className="w-6 h-6"  /> : <HugeiconsIcon icon={Menu} className="w-6 h-6"  />}
              </button>
            </div>
          </div>

          {/* Desktop Mega Menu Dropdown */}
          <AnimatePresence>
            {activeDropdown && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.3, ease: "easeInOut" }}
                className="hidden lg:block overflow-hidden border-t border-border/30"
                onMouseEnter={() => handleMouseEnter(activeDropdown)}
                onMouseLeave={handleMouseLeave}
                onKeyDown={handleKeyDown}
                role="menu"
                aria-label="Navigation menu"
              >
                <div className="px-6 py-6">
                  <div className="grid grid-cols-4 gap-8">
                    {(() => {
                      let itemIndex = 0;
                      return getMegaMenuItems().map((item) => (
                        <div key={item.label} role="group" aria-label={item.label}>
                          <h4 className="text-sm font-semibold text-muted-foreground uppercase  mb-4">
                            {item.label}
                          </h4>
                          <div className="space-y-2">
                            {item.submenu?.map((subitem) => {
                              const currentIndex = itemIndex++;
                              return (
                                <motion.button
                                  key={subitem.name}
                                  data-mega-menu-item={currentIndex}
                                  onClick={() => handleNavClick(subitem.href)}
                                  whileHover={{ x: 4 }}
                                  className="block w-full text-left py-2 text-foreground hover:text-accent transition-colors focus:outline-none focus:text-accent focus:bg-muted/50 rounded px-2 -mx-2"
                                  role="menuitem"
                                  tabIndex={0}
                                >
                                  {subitem.name}
                                </motion.button>
                              );
                            })}
                          </div>
                        </div>
                      ));
                    })()}
                    {/* CTA Column */}
                    <div className="flex flex-col justify-center items-start pl-8 border-l border-border/30">
                      <h4 className="text-lg font-display font-semibold mb-2">Ready to start?</h4>
                      <p className="text-sm text-muted-foreground mb-4">
                        Join thousands of teams using GenofX.
                      </p>
                      {content?.launchEnabled === false ? (
                        <Button className="bg-white hover:bg-white/90 text-black" asChild>
                          <a href="https://dash.genofx.com/auth/signup">Get Started Free</a>
                        </Button>
                      ) : (
                        <Button className="bg-foreground hover:bg-foreground/80 text-background" asChild>
                          <a href={content?.navbar?.cta?.href || "https://dash.genofx.com/auth/signup"}>{content?.navbar?.cta?.label || "Get Started"}</a>
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Mobile Menu - Full Screen Overlay */}
        <AnimatePresence>
          {isMobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0, backdropFilter: "blur(0px)" }}
              animate={{ opacity: 1, backdropFilter: "blur(20px)" }}
              exit={{ opacity: 0, backdropFilter: "blur(0px)" }}
              className="lg:hidden fixed inset-0 z-50 bg-background/80 overflow-y-auto"
            >
              {/* Close button */}
              <div className="flex justify-end p-6">
                <button
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="p-2 rounded-full bg-muted/20 text-foreground hover:bg-muted/40 transition-colors"
                >
                  <HugeiconsIcon icon={X} className="w-6 h-6"  />
                </button>
              </div>

              <motion.div 
                className="px-6 pb-12 space-y-2"
                initial="hidden"
                animate="show"
                variants={{
                  hidden: { opacity: 0 },
                  show: {
                    opacity: 1,
                    transition: {
                      staggerChildren: 0.08,
                      delayChildren: 0.1
                    }
                  }
                }}
              >
                {menuItems.map((item) => (
                  <motion.div 
                    key={item.label} 
                    className="border-b border-border/10 last:border-0"
                    variants={{
                      hidden: { opacity: 0, y: 10 },
                      show: { opacity: 1, y: 0 }
                    }}
                  >
                    {item.submenu ? (
                      <div>
                        <button
                          onClick={() => toggleMobileDropdown(item.label)}
                          className="w-full flex items-center justify-between py-5 font-semibold text-foreground text-2xl "
                        >
                          <span>{item.label}</span>
                          <HugeiconsIcon icon={ChevronDown}
                            className={`w-5 h-5 transition-transform duration-300 opacity-60 ${activeMobileDropdown === item.label ? "rotate-180" : ""
                              }`}
                           />
                        </button>
                        <AnimatePresence>
                          {activeMobileDropdown === item.label && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.3, ease: "circOut" }}
                              className="overflow-hidden"
                            >
                              <div className="pl-2 pb-6 space-y-3">
                                {item.submenu.map((subitem) => (
                                  <motion.button
                                    key={subitem.name}
                                    initial={{ opacity: 0, x: -10 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    onClick={() => handleNavClick(subitem.href)}
                                    className="block w-full text-left py-2 text-lg text-muted-foreground hover:text-accent transition-colors pl-4 border-l-2 border-transparent hover:border-accent"
                                  >
                                    {subitem.name}
                                  </motion.button>
                                ))}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    ) : (
                      <button
                        onClick={() => handleNavClick(item.href || "/")}
                        className="w-full text-left py-5 font-semibold text-foreground text-2xl "
                      >
                        {item.label}
                      </button>
                    )}
                  </motion.div>
                ))}
                
                <motion.div 
                  className="flex flex-col space-y-4 pt-10"
                  variants={{
                    hidden: { opacity: 0, y: 20 },
                    show: { opacity: 1, y: 0, transition: { delay: 0.4 } }
                  }}
                >
                  <a href="https://dash.genofx.com/auth/login" className="w-full h-12 flex items-center justify-center text-lg text-foreground/80 hover:text-foreground border border-border/60 rounded-xl transition-colors">
                    Sign in
                  </a>
                  <a href="https://dash.genofx.com/auth/signup" className="w-full h-12 flex items-center justify-center text-lg bg-white hover:bg-white/90 text-black font-medium rounded-xl transition-all">
                    Start Building Free
                  </a>
                </motion.div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.nav>
  );
};
