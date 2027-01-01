import { useLocation, Link } from "react-router-dom";
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowLeft01Icon as ArrowLeft } from '@hugeicons/core-free-icons';
import { useEffect } from "react";
import { motion } from "framer-motion";
import { Navbar } from "@/components/Navbar";
import { Command } from "lucide-react";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navbar />
      <div className="min-h-screen flex flex-col items-center justify-center relative overflow-hidden font-sans text-foreground">
      
      {/* Background glow effects */}
      <div className="absolute top-1/3 left-1/4 w-[300px] h-[300px] bg-[#6e1af4]/20 rounded-full blur-[100px] opacity-60 mix-blend-screen pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/4 w-[400px] h-[400px] bg-purple-500/10 rounded-full blur-[120px] opacity-60 mix-blend-screen pointer-events-none" />

      {/* Decorative Grid Lines */}
      <div className="absolute inset-0 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:4rem_4rem] [mask-image:radial-gradient(ellipse_60%_60%_at_50%_50%,#000_70%,transparent_100%)] pointer-events-none"></div>

      <div className="relative z-10 w-full max-w-4xl px-4 flex flex-col items-center justify-center text-center">
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: "easeOut" }}
        >
          {/* Glitchy/Digital 404 Display */}
          <div className="relative inline-block mb-6">
            <h1 className="text-[12rem] md:text-[16rem] font-black leading-none er text-transparent bg-clip-text bg-gradient-to-b from-foreground to-foreground/20">
              404
            </h1>
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none mix-blend-overlay opacity-30">
               <h1 className="text-[12rem] md:text-[16rem] font-black leading-none er text-[#6e1af4] blur-sm translate-x-2 translate-y-1">
                404
              </h1>
            </div>
          </div>
          
          <h2 className="text-3xl md:text-5xl font-semibold mb-6  text-foreground">
            Process Terminated.
          </h2>
          
          <p className="text-lg md:text-xl text-muted-foreground max-w-xl mx-auto mb-10 leading-relaxed">
            The instance you're looking for (<span className="font-mono text-[#6e1af4] bg-[#6e1af4]/10 px-2 py-0.5 rounded">{location.pathname}</span>) could not be resolved or was unexpectedly dropped.
          </p>

          <div className="flex items-center justify-center">
            <Link
              to="/"
              className="group relative flex items-center justify-center gap-3 px-8 py-4 bg-foreground text-background font-semibold rounded-full overflow-hidden transition-all hover:scale-105 active:scale-95 shadow-[0_0_20px_rgba(110,26,244,0.15)] hover:shadow-[0_0_30px_rgba(110,26,244,0.3)]"
            >
              <div className="absolute inset-0 w-full h-full bg-gradient-to-r from-transparent via-background/20 to-transparent -translate-x-full group-hover:animate-[shimmer_1.5s_infinite]" />
              <HugeiconsIcon icon={ArrowLeft} className="w-5 h-5"  />
              <span>Go Home</span>
            </Link>
          </div>
        </motion.div>
        
        {/* Fake Terminal decorative element */}
        <motion.div 
          initial={{ opacity: 0, y: 50 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3, duration: 0.6 }}
          className="mt-20 w-full max-w-2xl bg-card/30 backdrop-blur-xl border border-border/50 rounded-xl overflow-hidden shadow-2xl"
        >
          <div className="flex items-center px-4 py-3 border-b border-border/50 bg-card/80">
            <div className="flex gap-2">
              <div className="w-3 h-3 rounded-full bg-red-500/80" />
              <div className="w-3 h-3 rounded-full bg-yellow-500/80" />
              <div className="w-3 h-3 rounded-full bg-green-500/80" />
            </div>
            <div className="mx-auto flex items-center gap-2 text-xs font-mono text-muted-foreground">
              <Command className="w-3 h-3" /> error.log
            </div>
          </div>
          <div className="p-6 text-left font-mono text-sm leading-relaxed">
            <div className="text-muted-foreground"># Diagnostic trace initiated</div>
            <div className="text-red-400 mt-2">&gt; ERR_NOT_FOUND: Exception caught at router.dispatch()</div>
            <div className="text-foreground mt-1 blur-[0.5px]">&gt; Searching indexing tables... false</div>
            <div className="text-[#6e1af4] mt-1">&gt; Suggestion: Check spelling or revert to safe state.</div>
            <div className="flex items-center mt-4 gap-2">
              <span className="text-green-400">root@genofx:~$</span>
              <span className="w-2 h-4 bg-foreground animate-pulse" />
            </div>
          </div>
        </motion.div>
      </div>
    </div>
    </div>
  );
};

export default NotFound;
