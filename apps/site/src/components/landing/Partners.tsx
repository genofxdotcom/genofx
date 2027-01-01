import { Section, SectionTitle } from "@/components/ui/manixh";

/** Partners building on GenofX. Logos are square app icons from /public/partners; names come from the files. */
const PARTNERS = [
  { name: "Bluegrey", file: "bluegrey.png" },
  { name: "Botion", file: "botion.png" },
  { name: "Cloudbrain", file: "cloudbrain.png" },
  { name: "Conclave", file: "conclave.png" },
  { name: "Movo", file: "movo.png" },
  { name: "Postflare", file: "postflare.png" },
  { name: "Scotium", file: "scotium.png" },
  { name: "Tawazan", file: "tawazan.png" },
];

export function Partners() {
  return (
    <Section id="partners">
      <SectionTitle eyebrow="Partners" title="Already building on GenofX." />
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
        {PARTNERS.map((p) => (
          <li key={p.name}>
            <div className="group flex aspect-square flex-col items-center justify-center gap-3 rounded-[6px] border border-border bg-[#0d0d10] transition-colors duration-300 hover:border-[#888]">
              <img
                src={`/partners/${p.file}`}
                alt={p.name}
                width={56}
                height={56}
                loading="lazy"
                className="h-14 w-14 rounded-[12px] object-contain grayscale opacity-80 transition duration-300 group-hover:grayscale-0 group-hover:opacity-100"
              />
              <span className="font-mono text-xs text-muted-foreground transition-colors group-hover:text-foreground">{p.name}</span>
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}
