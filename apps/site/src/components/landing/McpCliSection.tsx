import { Section, SectionTitle, Card } from "@/components/ui/manixh";
import { CopyCommand } from "./CopyCommand";

export const CLI_INSTALL = "curl -sSL https://genofx.com/cli/install.sh | bash";
export const MCP_CONFIG = `{
  "mcpServers": {
    "genofx": {
      "url": "https://api.genofx.com/api/mcp"
    }
  }
}`;
export const CI_TOKEN = "genofx auth token create --name ci\n# then in CI: export GENOFX_API_TOKEN=<token>";

/** CLI and MCP: the two ways in. Every block is a command or config that exists today. */
export function McpCliSection() {
  return (
    <Section id="cli-mcp">
      <SectionTitle eyebrow="CLI and MCP" title="Use it from a terminal or from an agent." />
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="flex flex-col gap-4">
          <div>
            <h3 className="text-lg font-semibold">CLI</h3>
            <p className="mt-2 text-sm text-muted-foreground">Install, sign in, and deploy from your shell or CI.</p>
          </div>
          <CopyCommand label="install" code={CLI_INSTALL} />
          <CopyCommand label="sign in" code={"genofx auth login\ngenofx hosting create"} />
          <p className="text-xs text-muted-foreground">`genofx auth login` opens your browser and shows a code to approve. For CI: genofx auth token create, then set GENOFX_API_TOKEN.</p>
        </Card>
        <Card className="flex flex-col gap-4">
          <div>
            <h3 className="text-lg font-semibold">MCP</h3>
            <p className="mt-2 text-sm text-muted-foreground">Add the server to your client. The client opens a browser to sign in. No token to paste.</p>
          </div>
          <CopyCommand label="mcp config" code={MCP_CONFIG} />
        </Card>
      </div>
    </Section>
  );
}
