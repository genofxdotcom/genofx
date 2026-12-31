/// <reference types="vite/client" />

// Traks analytics tracker (loaded via snippet in index.html)
interface Window {
  traks?: (name: string, props?: Record<string, string | number | boolean>, value?: number) => void;
}
