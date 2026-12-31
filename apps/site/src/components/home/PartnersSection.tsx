/**
 * Who is using GenofX: a grid of the teams that run on the platform.
 * Logos live in public/partners/<name>.png (square). The name under each logo is the display name.
 */
const PARTNERS: { name: string; file: string }[] = [
  { name: "Bluegrey", file: "bluegrey" },
  { name: "Botion", file: "botion" },
  { name: "Cloudbrain", file: "cloudbrain" },
  { name: "Conclave", file: "conclave" },
  { name: "Movo", file: "movo" },
  { name: "Postflare", file: "postflare" },
  { name: "Scotium", file: "scotium" },
  { name: "Tawazan", file: "tawazan" },
];

export function PartnersSection() {
  return (
    <section className="px-4 py-16 sm:px-6 md:py-24">
      <div className="mx-auto max-w-5xl">
        <p className="text-sm font-semibold text-foreground/80">Who runs on GenofX</p>
        <h2 className="mt-2 text-3xl font-semibold leading-tight md:text-4xl">Teams shipping on GenofX</h2>
        <div className="mt-10 grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-4">
          {PARTNERS.map((p) => (
            <div key={p.name} className="group flex flex-col items-center gap-3">
              <div className="aspect-square w-full max-w-[120px] overflow-hidden rounded-2xl bg-card ring-1 ring-border/60 transition duration-300 group-hover:ring-primary/50">
                <img
                  src={`/partners/${p.file}.png`}
                  alt={`${p.name} logo`}
                  width={120}
                  height={120}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
              </div>
              <span className="text-sm text-muted-foreground">{p.name}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
