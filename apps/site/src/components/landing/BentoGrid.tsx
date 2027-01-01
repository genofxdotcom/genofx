import type { ReactNode } from "react";
import { InfraMap } from "./InfraMap";
import { HostingScene, FunctionsScene, PagesScene, DatabaseScene, StorageScene } from "./ServiceScenes";

/** A bento tile: the illustration lifts on hover with a 2.5D tilt, the text is the existing copy. */
function Tile({ title, body, scene, className = "" }: { title?: string; body?: string; scene?: ReactNode; className?: string }) {
  return (
    <div className={`group flex flex-col overflow-hidden rounded-[6px] border border-border bg-[#0d0d10] p-6 transition-colors duration-300 hover:border-[#888] ${className}`}>
      {scene && (
        <div className="relative mb-5 flex h-44 items-center justify-center [perspective:900px]">
          <div className="h-full w-full transition-transform duration-500 ease-out group-hover:[transform:rotateX(8deg)_rotateY(-10deg)_scale(1.03)] motion-reduce:transition-none">
            {scene}
          </div>
        </div>
      )}
      {title && <h3 className="text-lg font-semibold">{title}</h3>}
      {body && <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>}
    </div>
  );
}

const COPY = {
  hosting: "Run a Git repository or a Docker image as a live app. Pick a region and a memory size; pay by the hour.",
  functions: "Serverless code with its own HTTPS URL. Node and Python, cron schedules, and bindings for KV and databases.",
  pages: "Static sites and framework apps built from your repository. Redirects, headers, and edge functions on /api/*.",
  database: "SQLite databases you can query from your code, with migrations run at deploy time.",
  storage: "Object storage for files and snapshots. Priced per gigabyte-month, the same rate as everything else.",
};

export function BentoGrid() {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <div className="group flex flex-col justify-between overflow-hidden rounded-[6px] border border-border bg-[#0d0d10] p-6 md:col-span-2">
        <InfraMap className="mx-auto max-w-[520px]" />
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">One account, one bill, one dashboard. Each service is metered on its own, so you only pay for what runs.</p>
      </div>
      <Tile title="Hosting" body={COPY.hosting} scene={<HostingScene />} />
      <Tile title="Functions" body={COPY.functions} scene={<FunctionsScene />} />
      <Tile title="Pages" body={COPY.pages} scene={<PagesScene />} />
      <Tile title="Database" body={COPY.database} scene={<DatabaseScene />} />
      <Tile title="Storage" body={COPY.storage} scene={<StorageScene />} className="md:col-span-3" />
    </div>
  );
}
