import { SpatialStage, DepthPlane, InterfaceFragment } from "./SpatialStage";
import { InfraMap } from "./InfraMap";
import { DeploySequence } from "./DeploySequence";

/**
 * The hero's product illustration: the real CLI commands in a terminal fragment, the deploy sequence, and the
 * infrastructure map, arranged on three depth planes. The terminal sits closest to the viewer.
 */
export function HeroComposition() {
  return (
    <SpatialStage className="mt-12 h-[560px] sm:h-[600px] md:h-[600px]">
      <DepthPlane z={-60} className="left-1/2 top-0 h-[360px] w-[min(600px,100%)] -translate-x-1/2">
        <InfraMap className="h-full w-full" />
      </DepthPlane>
      <DepthPlane z={90} className="bottom-0 left-[2%] w-[46%] max-w-[420px]">
        <InterfaceFragment title="terminal">
          <pre className="overflow-x-auto p-4 font-mono text-sm leading-relaxed text-[#a1a1aa]">
            <span className="text-[#6b6b74]">$ </span>genofx auth login{"\n"}
            <span className="text-[#6b6b74]">$ </span>genofx hosting create{"\n"}
            <span className="text-[#6b6b74]"># your app gets a live URL</span>
          </pre>
        </InterfaceFragment>
      </DepthPlane>
      <DepthPlane z={30} className="bottom-0 right-[2%] w-[40%] max-w-[360px]">
        <InterfaceFragment title="deploy">
          <DeploySequence />
        </InterfaceFragment>
      </DepthPlane>
    </SpatialStage>
  );
}
