import { SpatialStage, DepthPlane, InterfaceFragment } from "./SpatialStage";
import { InfraMap } from "./InfraMap";
import { DeploySequence } from "./DeploySequence";

/**
 * The hero's product illustration: the real CLI commands in a terminal fragment, the deploy sequence, and the
 * infrastructure map, arranged on three depth planes. The terminal sits closest to the viewer.
 */
export function HeroComposition() {
  return (
    <SpatialStage className="mt-12 h-[380px] sm:h-[440px] md:h-[470px]">
      <DepthPlane z={-60} className="left-0 right-0 top-6">
        <div className="mx-auto w-[92%] max-w-[640px]">
          <InfraMap />
        </div>
      </DepthPlane>
      <DepthPlane z={30} className="bottom-0 right-0 w-[56%] max-w-[380px]">
        <InterfaceFragment title="deploy">
          <DeploySequence />
        </InterfaceFragment>
      </DepthPlane>
      <DepthPlane z={90} className="bottom-4 left-0 w-[70%] max-w-[460px]">
        <InterfaceFragment title="terminal">
          <pre className="overflow-x-auto p-4 font-mono text-sm leading-relaxed text-[#a1a1aa]">
            <span className="text-[#6b6b74]">$ </span>genofx auth login{"\n"}
            <span className="text-[#6b6b74]">$ </span>genofx hosting create{"\n"}
            <span className="text-[#6b6b74]"># your app gets a live URL</span>
          </pre>
        </InterfaceFragment>
      </DepthPlane>
    </SpatialStage>
  );
}
