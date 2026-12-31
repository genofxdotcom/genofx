/**
 * SoftwarePoolGrid — Cloud OS v4
 *
 * Shows a grid of available apps with an animated indicator
 * emphasizing zero setup time and instant access.
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { CodeIcon as Code, ColorsIcon as Palette, ElectricHomeIcon as Zap, File01Icon as FileText, Film01Icon as Film, GitBranchIcon as GitBranch, GlobalIcon as Globe, Image02Icon as Image, Mail01Icon as Mail, MusicNote01Icon as Music, PenTool01Icon as PenTool, PlayIcon as Play, ServerStack01Icon as Server, TerminalIcon as Terminal, UserMultipleIcon as Users, Video01Icon as Video } from '@hugeicons/core-free-icons';
import { motion } from "framer-motion";

const SOFTWARE = [
  { name: "Blender", icon: Palette, color: "#FF7043" },
  { name: "VS Code", icon: Code, color: "#007ACC" },
  { name: "Photoshop", icon: Image, color: "#31A8FF" },
  { name: "Premiere Pro", icon: Film, color: "#9999FF" },
  { name: "GIMP", icon: Brush, color: "#5C5C5C" },
  { name: "Inkscape", icon: PenTool, color: "#000000" },
  { name: "OBS", icon: Video, color: "#302E31" },
  { name: "LibreOffice", icon: FileText, color: "#18A303" },
  { name: "DaVinci", icon: Clapperboard, color: "#FF6B35" },
  { name: "Audacity", icon: Music, color: "#0000CC" },
];

const USERS = ["A", "B", "C", "D", "E"];

export function SoftwarePoolGrid() {
  return (
    <section className="py-24 relative overflow-hidden">
      <div className="container mx-auto px-4">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center mb-16"
        >
          <h2 className="text-4xl md:text-5xl font-display font-semibold mb-4">
            50+ apps.{" "}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#6e1af4] to-[#e1dfea]">
              Zero installs.
            </span>
          </h2>
          <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
            Every app is ready the moment you sign in. No downloading, no configuring, no waiting. Just open and start creating.
          </p>
        </motion.div>

        <div className="max-w-4xl mx-auto">
          {/* Software grid */}
          <div className="grid grid-cols-5 gap-3 mb-8">
            {SOFTWARE.map((sw, i) => (
              <motion.div
                key={sw.name}
                initial={{ opacity: 0, scale: 0.8 }}
                whileInView={{ opacity: 1, scale: 1 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.05 }}
                whileHover={{ scale: 1.08, y: -4 }}
                className="glass rounded-xl p-3 flex flex-col items-center gap-2 border border-border/50 hover:border-accent/30 transition-colors cursor-default"
              >
                <sw.icon className="w-6 h-6" style={{ color: sw.color }} />
                <span className="text-[10px] font-medium text-muted-foreground text-center leading-tight">{sw.name}</span>
              </motion.div>
            ))}
          </div>

          {/* Shared indicator */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.3 }}
            className="glass-intense rounded-2xl p-6 border border-accent/20 flex flex-col sm:flex-row items-center justify-between gap-6"
          >
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-accent/10 flex items-center justify-center">
                <HugeiconsIcon icon={Zap} className="w-6 h-6 text-accent"  />
              </div>
              <div>
                <p className="font-semibold text-foreground">Ready when you are</p>
                <p className="text-sm text-muted-foreground">Photoshop, VS Code, Blender — all ready to use instantly</p>
              </div>
            </div>

            {/* Animated user avatars */}
            <div className="flex items-center gap-1">
              {USERS.map((u, i) => (
                <motion.div
                  key={u}
                  initial={{ opacity: 0, x: 10 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: 0.4 + i * 0.08 }}
                  className="w-8 h-8 rounded-full bg-gradient-to-br from-accent/40 to-accent/10 border-2 border-background flex items-center justify-center text-xs font-semibold text-accent -ml-2 first:ml-0"
                >
                  {u}
                </motion.div>
              ))}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <HugeiconsIcon icon={Zap} className="w-5 h-5 text-accent"  />
              <div className="text-right">
                <p className="text-2xl font-semibold text-accent">0s</p>
                <p className="text-xs text-muted-foreground">setup time</p>
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
