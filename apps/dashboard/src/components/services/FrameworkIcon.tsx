import { HugeiconsIcon } from '@hugeicons/react';
import { Globe02Icon, CodeIcon } from '@hugeicons/core-free-icons';
import { FRAMEWORK_ICONS } from './frameworkIcons';

/** Where the icon files are served. The video sets its own (its renderer serves the public folder elsewhere). */
export const iconBase = (): string => (globalThis as any).__GENOFX_ICON_BASE__ || '/framework-icons';

/** Icon keys with a file in public/framework-icons/<key>.svg. */
export const ICON_KEYS = new Set(Object.keys(FRAMEWORK_ICONS));

/** Normalise a framework, runtime or language name to an icon key: 'Next.js' -> 'next', 'nodejs20.x' -> 'nodejs'. */
export function iconKeyOf(name?: string | null): string | null {
  const k = String(name || '').toLowerCase().replace(/[\s._-]+/g, '');
  if (!k) return null;
  if (k.startsWith('nodejs') || k === 'node') return 'nodejs';
  if (k.startsWith('python')) return 'python';
  if (k.startsWith('rust')) return 'rust';
  if (k === 'nextjs' || k === 'next') return 'next';
  return ICON_KEYS.has(k) ? k : null;
}

/**
 * The icon for a site's framework (Pages) or a function's framework or language (Functions).
 * A brand icon when one exists; otherwise the fallback: a globe for static sites, or the '< >' code mark.
 * Brand marks sit on a white chip so their colours read on light and dark surfaces.
 */
export function FrameworkIcon({ framework, fallback, className = 'h-5 w-5' }: {
  framework?: string | null; fallback: 'static' | 'code'; className?: string;
}) {
  const key = iconKeyOf(framework);
  if (key) {
    return (
      <span className="inline-flex shrink-0 items-center justify-center rounded-md bg-white p-1 ring-1 ring-black/10">
        <img src={`${iconBase()}/${key}.svg`} alt={FRAMEWORK_ICONS[key].title} className={className} loading="lazy" />
      </span>
    );
  }
  return <HugeiconsIcon icon={fallback === 'code' ? CodeIcon : Globe02Icon} className={className} />;
}

/** Framework choices for the create form. The build and output presets fill the fields when the user picks one. */
export const FRAMEWORK_OPTIONS: { value: string; label: string; build: string; output: string }[] = [
  { value: 'static', label: 'Static site', build: '', output: '.' },
  { value: 'react', label: 'React (Vite)', build: 'npm run build', output: 'dist' },
  { value: 'next', label: 'Next.js (static export)', build: 'npm run build', output: 'out' },
  { value: 'vue', label: 'Vue (Vite)', build: 'npm run build', output: 'dist' },
  { value: 'nuxt', label: 'Nuxt (static)', build: 'npm run generate', output: 'dist' },
  { value: 'svelte', label: 'Svelte', build: 'npm run build', output: 'build' },
  { value: 'sveltekit', label: 'SvelteKit (static)', build: 'npm run build', output: 'build' },
  { value: 'angular', label: 'Angular', build: 'npm run build', output: 'dist' },
  { value: 'astro', label: 'Astro', build: 'npm run build', output: 'dist' },
  { value: 'vite', label: 'Vite', build: 'npm run build', output: 'dist' },
  { value: 'gatsby', label: 'Gatsby', build: 'npm run build', output: 'public' },
  { value: 'remix', label: 'Remix (static)', build: 'npm run build', output: 'build/client' },
  { value: 'solid', label: 'Solid', build: 'npm run build', output: 'dist' },
  { value: 'qwik', label: 'Qwik', build: 'npm run build', output: 'dist' },
  { value: 'preact', label: 'Preact', build: 'npm run build', output: 'build' },
  { value: 'hugo', label: 'Hugo', build: 'hugo', output: 'public' },
  { value: 'jekyll', label: 'Jekyll', build: 'bundle exec jekyll build', output: '_site' },
  { value: 'eleventy', label: 'Eleventy', build: 'npx @11ty/eleventy', output: '_site' },
];
