import { siGithub } from "simple-icons";
import { Section, ButtonPrimary, ButtonGhost, GITHUB_URL, CONTRIBUTE_URL } from "@/components/ui/manixh";

/** The public code as an open box: the lid lifts and source lines drift out. Static under reduced motion. */
function OpenBox() {
  return (
    <svg viewBox="0 0 260 200" className="h-auto w-full max-w-[300px]" aria-hidden="true">
      <style>{`
        .lid { transform-origin: 130px 118px; animation: lid 4.8s ease-in-out infinite; }
        .line { animation: drift 4.8s ease-out infinite; opacity: 0; }
        .line:nth-of-type(2) { animation-delay: .6s; }
        .line:nth-of-type(3) { animation-delay: 1.2s; }
        @keyframes lid { 0%,20% { transform: rotateX(0deg);} 45%,75% { transform: rotateX(-70deg);} 100% { transform: rotateX(0deg);} }
        @keyframes drift { 0%,35% { opacity: 0; transform: translateY(20px);} 55% { opacity: 1;} 85%,100% { opacity: 0; transform: translateY(-26px);} }
        @media (prefers-reduced-motion: reduce) { .lid, .line { animation: none; } .line { opacity: .8; } }
      `}</style>
      <polygon points="40,120 130,160 220,120 130,80" fill="#1c1c22" stroke="#3a3a42" />
      <polygon points="40,120 130,160 130,190 40,150" fill="#111114" stroke="#3a3a42" />
      <polygon points="130,160 220,120 220,150 130,190" fill="#17171b" stroke="#3a3a42" />
      <g className="lid">
        <polygon points="40,120 130,80 220,120 130,160" fill="#2a2a31" stroke="#6E1AF4" strokeOpacity="0.6" />
      </g>
      <rect className="line" x="96" y="96" width="70" height="4" rx="2" fill="#C3A7FF" />
      <rect className="line" x="92" y="108" width="54" height="4" rx="2" fill="#D93A48" />
      <rect className="line" x="104" y="120" width="62" height="4" rx="2" fill="#C3A7FF" />
    </svg>
  );
}

export function OpenSource() {
  return (
    <Section id="open-source">
      <div className="grid items-center gap-10 rounded-[6px] border border-border bg-[#0d0d10] p-8 md:grid-cols-2 md:p-12">
        <div>
          <p className="flex items-center gap-2 font-mono text-sm text-muted-foreground">
            <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true"><path d={siGithub.path} /></svg>
            Public code
          </p>
          <h2 className="mt-3 text-[26px] font-semibold leading-tight md:text-[34px]">Read it, report on it, contribute to it.</h2>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            The platform code is on GitHub. Contributions go through pull requests under the terms in LICENSE. Security reports go to SECURITY.md, not to a public issue.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <ButtonPrimary href={GITHUB_URL}>View on GitHub</ButtonPrimary>
            <ButtonGhost href={CONTRIBUTE_URL}>Contribution guide</ButtonGhost>
          </div>
        </div>
        <div className="flex justify-center">
          <OpenBox />
        </div>
      </div>
    </Section>
  );
}
