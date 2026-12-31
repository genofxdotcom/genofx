import { createRoot } from "react-dom/client";
import App from "./App";
import { sfxInit, installSfxListeners } from "@/lib/sfx";
import "./index.css";
import { initConfig } from "./lib/configLoader"; // Load runtime config from Lambda
import { initializeAmplify } from "./lib/auth"; // Initialize Amplify after config loads
import { initializeAnalytics } from "./lib/analytics"; // Initialize Analytics after config loads
import { initTheme } from "./hooks/useTheme";
import { initPostHog } from "./lib/posthog";
initPostHog(); // web analytics, errors, flags and the support chat (see src/lib/posthog.ts)

// Light/dark theme — local, default = system (prefers-color-scheme). Applied
// before render to avoid a flash of the wrong theme.
initTheme();

const root = document.getElementById("root")!;
const loader = document.getElementById("app-loader");

// Load runtime config from Lambda and render app
Promise.resolve()
  .then(() => {
    // Attempt to load runtime config (non-blocking)
    return initConfig().catch((err) => {
      console.warn("Could not load runtime config on init:", err);
    });
  })
  .then(() => {
    // Initialize Amplify and Analytics after config is loaded
    initializeAmplify();
    initializeAnalytics();
    
    // interface sounds: off until the visitor turns them on (the speaker in the navbar)
    sfxInit({ base: "/sfx", defaultOn: false });
    installSfxListeners();
    createRoot(root).render(<App />);
    
    // Smooth loader exit with fail-safe timeout
    const hideLoader = () => {
      if (loader && !loader.classList.contains("loader-hidden")) {
        loader.classList.add("loader-hidden");
        document.body.style.overflow = ""; // Re-enable scroll
      }
    };

    // Attempt smooth exit after first frame
    requestAnimationFrame(() => {
      setTimeout(hideLoader, 500); // Wait for initial render
    });

    // Forced fail-safe hide after 3 seconds even if stuff is slow
    setTimeout(hideLoader, 3000);
  });

