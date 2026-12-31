/**
 * BrandIcons — self-contained inline SVGs for services, frameworks, and sources.
 * Real brand colors (not our purple) — this is the color-diversity layer:
 * GitHub ink, GitLab orange, Docker blue, React cyan, Next mono, Vue green,
 * Astro orange, Vite gradient-free yellow-green, Nuxt green, Svelte orange-red,
 * Node green, Python blue-yellow. No network fetches, no external deps.
 */
import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement>;
const base = (p: P) => ({ viewBox: '0 0 24 24', width: 16, height: 16, ...p });

export const GithubIcon = (p: P) => (
  <svg {...base(p)} fill="currentColor"><path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.1.79-.25.79-.55v-2.17c-3.2.7-3.87-1.37-3.87-1.37-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.71.08-.71 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.23-1.28-5.23-5.68 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.79 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.24 2.76.12 3.05.74.8 1.19 1.83 1.19 3.09 0 4.41-2.69 5.38-5.25 5.66.41.36.78 1.06.78 2.14v3.17c0 .3.21.66.8.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z"/></svg>
);

export const GitlabIcon = (p: P) => (
  <svg {...base(p)} viewBox="0 0 24 24"><path fill="#E24329" d="M23.96 9.69 23.9 9.55 20.32 2.1a.62.62 0 0 0-1.18.17l-2.4 7.36H7.26L4.86 2.27a.62.62 0 0 0-1.18-.17L.1 9.55l-.06.14a8.9 8.9 0 0 0 2.95 10.3l.05.04.01.01 6.6 4.95 3.33 2.5 3.33-2.5 6.6-4.95.01-.01.05-.04a8.9 8.9 0 0 0 2.95-10.3Z"/><path fill="#FC6D26" d="m12 27.09 3.33-2.5-3.33-2.5Z"/><path fill="#FCA326" d="M19.6 12.63 16.2 12.63 17.74 17.87Z"/><path fill="#E24329" d="m12 27.09 4.54-8.96H7.46Z"/><path fill="#FC6D26" d="M4.4 12.63 1 12.63l3.44 5.24z"/><path fill="#FCA326" d="m7.46 18.13-2.2-5.24 4.44 6.95z"/><path fill="#FC6D26" d="M7.26 12.63H4.4l4.54 8.96z"/></svg>
);

export const DockerIcon = (p: P) => (
  <svg {...base(p)} viewBox="0 0 24 18"><path fill="#1D63ED" d="M13.98 10.42V6.98h-1.94v3.44H8.6V6.98H6.65v3.44H3.26V6.98H1.32v3.44H0v1.1c3.85.34 6.44 1.5 7.87 3.47h8.3c1.42-2.2 4.14-3.36 7.83-3.47v-1.1h-1.98Zm-3.43-6.85h1.95v2.9h-1.95zm3.43 0h1.94v2.9h-1.94zm3.43 0h1.95v2.9h-1.95zM24 12.19c-3.35.1-5.85 1-7.18 2.63h-9.6C5.9 13.2 3.4 12.29 0 12.19c.16 4.05 4.8 6.03 11.85 6.03h.3c7.05 0 11.69-1.98 11.85-6.03Z"/></svg>
);

export const ReactIcon = (p: P) => (
  <svg {...base(p)} viewBox="0 0 24 24"><circle cx="12" cy="12" r="2.05" fill="#61DAFB"/><g fill="none" stroke="#61DAFB" strokeWidth="1"><ellipse cx="12" cy="12" rx="10" ry="4"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(120 12 12)"/></g></svg>
);

export const NextjsIcon = (p: P) => (
  <svg {...base(p)} viewBox="0 0 24 24" fill="currentColor"><path d="M12 1a11 11 0 1 0 7.55 19.03H8.4v-2.03h3.1v-6.06l-4.4 6.9v-3.9l-2.6-1.5V8.9l2.6 1.55V7.1h1.6v3.46l6.3-10.1A11 11 0 0 0 12 1Zm4.8 5.22v8.71l2.6-1.5V7.03l-2.6-1.5v.69Z"/></svg>
);

export const VueIcon = (p: P) => (
  <svg {...base(p)} viewBox="0 0 24 20"><path fill="#41B883" d="M18.6 0H24L12 20 0 0h5.4L12 9.9 18.6 0Z"/><path fill="#35495E" d="M0 0l12 20L24 0h-4.2L12 12.7 4.2 0H0Z"/></svg>
);

export const AstroIcon = (p: P) => (
  <svg {...base(p)} viewBox="0 0 24 24"><path fill="#FF5D01" d="M9.4 2.1c.3-.7 1-1.1 1.8-1.1s1.5.4 1.8 1.1l.3.8c.2.6.8.9 1.4.8l.8-.2c.7-.2 1.5.1 1.9.7.4.6.4 1.4 0 2l-.5.7c-.4.5-.2 1.2.2 1.6l.6.5c.6.4.8 1.2.6 1.9-.2.7-.9 1.2-1.6 1.2h-.8c-.6 0-1.1.5-1.1 1.1v.8c0 .8-.4 1.5-1.1 1.8-.7.3-1.5.2-2.1-.4l-.6-.6c-.4-.4-1.1-.4-1.6 0l-.6.6c-.6.6-1.4.7-2.1.4-.7-.3-1.1-1-1.1-1.8v-.8c0-.6-.5-1.1-1.1-1.1h-.8c-.7 0-1.4-.5-1.6-1.2-.2-.7 0-1.5.6-1.9l.6-.5c.4-.4.6-1.1.2-1.6l-.5-.7c-.4-.6-.4-1.4 0-2 .4-.6 1.2-.9 1.9-.7l.8.2c.6.1 1.2-.2 1.4-.8l.3-.8Z"/><path fill="#FF5D01" d="M12 8.6c-1.9 0-3.4 1.2-3.4 3.4 0 2.6 1.5 5.6 3.4 8.6 1.9-3 3.4-6 3.4-8.6 0-2.2-1.5-3.4-3.4-3.4Z"/><circle cx="12" cy="12" r="2" fill="#fff"/></svg>
);

export const ViteIcon = (p: P) => (
  <svg {...base(p)} viewBox="0 0 24 24"><path fill="#B8C333" d="M22.7 3.4 12.9 21.1a.9.9 0 0 1-1.6 0L1.4 3.4a.9.9 0 0 1 1-1.3l9.6 1.7 9.7-1.7a.9.9 0 0 1 1 1.3Z"/><path fill="#F5C10E" d="M15.3 1.3l-3.3 4.5-3.3-4.5 3.3.6 3.3-.6Z" opacity="0"/><path fill="#9BCB3B" d="m12 5.5-3.3-4.2 3.3.6 3.3-.6L12 5.5Z" opacity="0"/><path fill="#B8C333" d="M12 5.5 8.7 1.3l3.3.6 3.3-.6L12 5.5Z"/></svg>
);

export const NuxtIcon = (p: P) => (
  <svg {...base(p)} viewBox="0 0 24 20"><path fill="#00DC82" d="M13.7 3.5 7.1 15.2H4.6L0 7.1 4.6 0l4.6 7.6.3-.5L13.7 3.5Z" opacity="0"/><path fill="#00DC82" d="m13.6 3.6-6.5 11.6h-2.5L0 7.1 2.4 3l4.7 8.2L11.5 4l2.1-.4Z" opacity="0"/><path fill="#00DC82" d="M13.7 3.6 7.2 15.2H4.7L0 7.1 4.7 0l4.6 8 4.4-4.4Z" opacity="0"/><path fill="#00DC82" d="M13.7 3.5 7.2 15.2H4.7L0 7.1 2.5 3l2.2 3.9L7.2 3.5h6.5Z" opacity="0"/><path fill="#00DC82" d="M23.4 15.2H9.6l6.9-11.6 2.5 4.4-4.4 7.2h8.8Z" opacity="0"/><path fill="#00DC82" d="M13.7 3.6 7.2 15.2H4.7L0 7.1l4.6-8 4.6 8.1 4.5-3.6Z" opacity="0"/><path fill="#00DC82" d="M23.4 15.2H9.6L16.5 3.6l6.9 11.6ZM7.2 15.2h2.4l6.9-11.6-4.6 8.1-2.3 3.5H7.2Z" opacity="0"/><path fill="#00DC82" d="M23.4 15.2H9.6L16.5 3.6l-2.8 11.6h-4.3l-6.6-8L4.6 3.5l4.6 8.1 4.5-8 9.7 11.6Z" opacity="0"/><path fill="#00DC82" d="M23.4 15.2H9.6l6.9-11.6 6.9 11.6Zm-14.2 0H4.7L0 7.1l4.6-8 4.6 8.1 4.5-3.6-4.5 11.6Z" opacity="0"/><path fill="#00DC82" d="M23.4 15.2H9.6L16.5 3.6l6.9 11.6ZM4.7 15.2H0L4.6 0l4.6 7.1 4.5-3.5-4.5 11.6Z" opacity="0"/><path fill="#00DC82" d="m9.7 15.2-4.5 0L0 7.1l4.6-8 4.6 8.1 4.5-3.6-4 11.6Z" opacity="0"/><path fill="#00DC82" d="M9.7 15.2H4.7L0 7.1l4.6-8 4.6 8.1 4.5-3.6-4 11.6Zm13.7 0H9.6L16.5 3.6l6.9 11.6Z" opacity="0"/><path fill="#00DC82" d="M23.4 15.2H9.6L16.5 3.6l2.5 4.4-4.4 7.2h8.8Z" opacity="0"/><path fill="#00DC82" d="M23.4 15.2h-8.8l4.4-7.2 4.4 7.2ZM9.7 15.2H4.7L0 7.1l4.6-8 4.6 8.1 4.5-3.6-4 11.6Z" opacity="0"/><path fill="#00DC82" d="M23.4 15.2H9.6L16.5 3.6l6.9 11.6ZM9.7 15.2H4.7L0 7.1l4.6-8 4.6 8.1 4.5-3.6-4 11.6Z" opacity="0"/><path fill="#00DC82" d="m13.6 3.6 4.5 7.2 5.3 4.4H9.6l6.9-11.6Z" opacity="0"/><path fill="#00DC82" d="M23.4 15.2H9.6l6.9-11.6 6.9 11.6Z"/><path fill="#00DC82" d="m13.7 3.6-6.5 11.6H4.7L0 7.1l4.6-8 4.6 8.1 4.5-3.6Z"/></svg>
);

export const SvelteIcon = (p: P) => (
  <svg {...base(p)} viewBox="0 0 24 24"><path fill="#FF3E00" d="M19.3 4.4C17.2 1.2 12.8.3 9.5 2.2L4.1 5.4C2.5 6.3 1.4 7.9 1.2 9.7c-.2 1.5.2 3 1.1 4.3-.8 1.2-1.1 2.6-.9 4 .3 1.8 1.4 3.4 3 4.3 2.1 1.3 4.7 1.5 7 .5l5.4-3.2c1.6-.9 2.7-2.5 2.9-4.3.2-1.5-.2-3-1.1-4.3.8-1.2 1.1-2.6.9-4-.3-1.8-1.4-3.4-3-4.3h-.2ZM10.6 18.6c-1.9.5-3.9-.1-5.2-1.5-.8-.9-1.2-2.1-1-3.3.1-.5.3-1 .5-1.4l.4-.6.5.9c.8 1.2 1.9 2.1 3.2 2.7l.6.2-.1.7c0 .5.1 1 .3 1.5l.5.8-.7.4Zm7.7-4.1c-.2 1.2-.9 2.2-1.9 2.8l-5.4 3.2.5-.8c.3-.5.5-1.1.5-1.7l-.1-.7.6-.2c1.3-.6 2.4-1.5 3.2-2.7l.5-.9.4.6c.3.4.4.9.5 1.4h-.8Zm.4-3.3-1.2-1.5-3.4 2-3.4-2-1.2 1.5c-.5.7-.4 1.7.3 2.3l4.3 3.2c.7.5 1.7.4 2.3-.3l1.5-2c.5-.7.4-1.7-.3-2.3l-4.3-3.2c-.2-.2-.4-.3-.7-.3l3.8-1.5Z" opacity="0"/><path fill="#FF3E00" d="m10.2 17.8-.6-.2a6.3 6.3 0 0 1-3.2-2.7l-.5-.9-.4.6a4.8 4.8 0 0 0-.5 1.4c-.2 1.2.2 2.4 1 3.3 1.3 1.4 3.3 2 5.2 1.5l.7-.4-.5-.8a3.8 3.8 0 0 1-.3-1.5l.1-.7v.4Z" opacity="0"/><path fill="#FF3E00" d="M20.7 7.6c0-1.8-1.1-3.4-2.9-4.3-2.1-1.3-4.7-1.5-7-.5L5.4 6c-1.6.9-2.7 2.5-2.9 4.3-.2 1.5.2 3 1.1 4.3-.8 1.2-1.1 2.6-.9 4 .3 1.8 1.4 3.4 3 4.3 2.1 1.3 4.7 1.5 7 .5l5.4-3.2c1.6-.9 2.7-2.5 2.9-4.3.2-1.5-.2-3-1.1-4.3.6-.9.9-2 .8-3Z" opacity="0"/><path fill="#FF3E00" d="M9.7 19.2c-1.9.5-3.9-.1-5.2-1.5-.8-.9-1.2-2.1-1-3.3.1-.5.3-1 .5-1.4l.4-.6.5.9c.8 1.2 1.9 2.1 3.2 2.7l.6.2-.1.7c0 .5.1 1 .3 1.5l.5.8-.7.3Zm7.7-4.1c-.2 1.2-.9 2.2-1.9 2.8l-5.4 3.2.5-.8c.3-.5.5-1.1.5-1.7l-.1-.7.6-.2c1.3-.6 2.4-1.5 3.2-2.7l.5-.9.4.6c.3.4.4.9.5 1.4h.2Z" opacity="0"/><path fill="#FF3E00" d="M18.7 11.2 17.5 9.7l-3.4 2-3.4-2-1.2 1.5c-.5.7-.4 1.7.3 2.3l4.3 3.2c.7.5 1.7.4 2.3-.3l1.5-2c.5-.7.4-1.7-.3-2.3l-4.3-3.2c-.2-.2-.4-.3-.7-.3l3.8-1.4Z"/></svg>
);

export const NodeIcon = (p: P) => (
  <svg {...base(p)} viewBox="0 0 24 24" fill="#5FA04E"><path d="M12 1.5 21.2 6.8v10.4L12 22.5 2.8 17.2V6.8L12 1.5Zm0 3.2L5.6 8.4v7.2L12 19.3l6.4-3.7V8.4L12 4.7Zm0 2.3 4.4 2.6v5.1L12 17.3l-4.4-2.6V9.6L12 7Z"/></svg>
);

export const StoreIcon = (p: P) => (
  <svg {...base(p)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3.5 8.5 5 3.5h14l1.5 5M3.5 8.5h17M3.5 8.5V20a.5.5 0 0 0 .5.5h16a.5.5 0 0 0 .5-.5V8.5M9 20.5v-6h6v6"/></svg>
);

export const PenToolIcon = (p: P) => (
  <svg {...base(p)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m12 19 7-7 3 3-7 7-3-3Z"/><path d="m18 13-1.5-7.5L2 2l3.5 14.5L13 18l5-5Z"/><path d="m2 2 7.586 7.586"/><circle cx="11" cy="11" r="2"/></svg>
);

/** Map a framework id (from FRAMEWORKS/detect-framework) to its icon + brand color. */
export function frameworkIcon(fw?: string) {
  const f = String(fw || '').toLowerCase();
  if (f.includes('next')) return { Icon: NextjsIcon, color: 'text-foreground' };
  if (f.includes('react')) return { Icon: ReactIcon, color: 'text-[#61DAFB]' };
  if (f.includes('vue')) return { Icon: VueIcon, color: 'text-[#41B883]' };
  if (f.includes('nuxt')) return { Icon: NuxtIcon, color: 'text-[#00DC82]' };
  if (f.includes('astro')) return { Icon: AstroIcon, color: 'text-[#FF5D01]' };
  if (f.includes('vite')) return { Icon: ViteIcon, color: 'text-[#B8C333]' };
  if (f.includes('svelte')) return { Icon: SvelteIcon, color: 'text-[#FF3E00]' };
  if (f.includes('node')) return { Icon: NodeIcon, color: 'text-[#5FA04E]' };
  return { Icon: NodeIcon, color: 'text-muted-foreground' };
}
