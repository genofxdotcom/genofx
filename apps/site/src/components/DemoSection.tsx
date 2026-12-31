/**
 * DemoSection — Cloud OS v4
 *
 * Grid layout with real screenshots:
 * - Left: ubuntu-desktop.jpg (1:2 tall aspect ratio)
 * - Right top: software-pool.jpg (1:1)
 * - Right bottom: file-manager.jpg (1:1)
 *
 * Each card has a glass overlay at the bottom with title + description.
 */
import { motion } from "framer-motion";
import { homePageData } from "@/data/homeData";

const IMAGES = [
  "/ubuntu-desktop.jpg",
  "/software-pool.jpg",
  "/file-manager.jpg",
];

const DemoSection = () => {
  const content = homePageData.demos;
  const { title, subtitle, description, items } = content;

  return (
    <section className="relative w-full py-16 md:py-24">
      <div className="container mx-auto px-4">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center mb-12"
        >
          <h2 className="text-4xl md:text-5xl font-display font-semibold mb-4 text-foreground">
            {title} <span className="text-accent">{subtitle}</span>
          </h2>
          <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
            {description}
          </p>
        </motion.div>

        {/* Image Grid: left tall (1:2) + right two squares (1:1 each) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-5xl mx-auto">
          {/* Left — tall image */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="relative rounded-2xl overflow-hidden group aspect-[1/2] md:row-span-2"
          >
            <img
              src={IMAGES[0]}
              alt={items[0]?.title || "Desktop in Browser"}
              className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
            <div className="absolute bottom-0 left-0 right-0 p-5 md:p-6">
              <h3 className="text-lg md:text-xl font-semibold text-white mb-1">{items[0]?.title}</h3>
              <p className="text-sm text-white/70 line-clamp-2">{items[0]?.description}</p>
            </div>
          </motion.div>

          {/* Right top — square */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.1 }}
            className="relative rounded-2xl overflow-hidden group aspect-square"
          >
            <img
              src={IMAGES[1]}
              alt={items[1]?.title || "App Library"}
              className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
            <div className="absolute bottom-0 left-0 right-0 p-5">
              <h3 className="text-base font-semibold text-white mb-1">{items[1]?.title}</h3>
              <p className="text-sm text-white/70 line-clamp-2">{items[1]?.description}</p>
            </div>
          </motion.div>

          {/* Right bottom — square */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.2 }}
            className="relative rounded-2xl overflow-hidden group aspect-square"
          >
            <img
              src={IMAGES[2]}
              alt={items[2]?.title || "File Manager"}
              className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
            <div className="absolute bottom-0 left-0 right-0 p-5">
              <h3 className="text-base font-semibold text-white mb-1">{items[2]?.title}</h3>
              <p className="text-sm text-white/70 line-clamp-2">{items[2]?.description}</p>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
};

export default DemoSection;
