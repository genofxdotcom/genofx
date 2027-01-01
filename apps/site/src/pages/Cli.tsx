import React from 'react';
import { PITCH, SITE_TITLE } from "@/lib/pitch";
import { Navbar } from '@/components/Navbar';
import { Footer } from '@/components/Footer';
import { SEO } from '@/components/SEO';
import { ScrollBlur } from '@/components/ScrollBlur';
import { 
  Terminal, 
  Download, 
  Key, 
  Users, 
  FileCode, 
  Globe, 
  Server,
  Clock,
  ChevronRight,
  CheckCircle2,
  Zap
} from 'lucide-react';
import { motion } from 'framer-motion';

export default function CliPage() {
  const commands = [
    {
      category: 'Authentication',
      items: [
        { command: 'genofx auth login', description: 'Authenticate with your GenofX account' },
        { command: 'genofx auth logout', description: 'Log out from current session' },
        { command: 'genofx auth status', description: 'Check authentication status' },
        { command: 'genofx auth switch', description: 'Switch between workspaces' },
      ]
    },
    {
      category: 'Functions',
      items: [
        { command: 'genofx functions list', description: 'List all serverless functions' },
        { command: 'genofx functions get <id>', description: 'Get details of a specific function' },
        { command: 'genofx functions create <name>', description: 'Create a new function' },
        { command: 'genofx functions invoke <id>', description: 'Invoke a function' },
        { command: 'genofx functions delete <id>', description: 'Delete a function' },
      ]
    },
    {
      category: 'Pages',
      items: [
        { command: 'genofx pages list', description: 'List all static sites' },
        { command: 'genofx pages get <id>', description: 'Get details of a specific site' },
        { command: 'genofx pages deploy <path>', description: 'Deploy a directory as a static site' },
        { command: 'genofx pages delete <id>', description: 'Delete a static site' },
      ]
    },
    {
      category: 'Hosting',
      items: [
        { command: 'genofx hosting list', description: 'List all hosted applications' },
        { command: 'genofx hosting get <id>', description: 'Get application details' },
        { command: 'genofx hosting create <name>', description: 'Create a new application' },
        { command: 'genofx hosting redeploy <id>', description: 'Redeploy an application' },
        { command: 'genofx hosting logs <id>', description: 'View application logs' },
        { command: 'genofx hosting sleep <id>', description: 'Put application to sleep' },
        { command: 'genofx hosting wake <id>', description: 'Wake up a sleeping application' },
      ]
    },
  ];

  const features = [
    {
      icon: <Zap className="w-5 h-5" />,
      title: 'Lightning Fast',
      description: 'Commands execute in milliseconds with real-time feedback'
    },
    {
      icon: <Key className="w-5 h-5" />,
      title: 'Secure Authentication',
      description: 'Sign in with your browser, no token to copy. For CI, create a token with genofx auth token create'
    },
    {
      icon: <Users className="w-5 h-5" />,
      title: 'Team Ready',
      description: 'Switch between workspaces and manage team resources'
    },
    {
      icon: <Clock className="w-5 h-5" />,
      title: 'Zero Latency',
      description: 'Install in seconds with single curl command'
    }
  ];

  return (
    <div className="min-h-screen bg-background text-foreground">
      <SEO
        title="GenofX CLI Documentation"
        description={PITCH}
        keywords={["genofx cli", "command line", "deploy cli", "serverless cli", "aws cli style", "mcp authentication"]}
        canonical="https://genofx.com/cli"
      />

      <Navbar />

      <ScrollBlur>
        {/* Hero */}
        <section className="pt-32 pb-20 px-6">
          <div className="glass-panel max-w-4xl mx-auto text-center">
            <div className="inline-flex items-center gap-3 px-4 py-2 rounded-full bg-accent/10 border border-accent/20 mb-6">
              <Terminal className="w-4 h-4" />
              <span className="text-sm font-medium">Command Line Interface</span>
            </div>
            <h1 className="text-4xl md:text-6xl font-display font-semibold mb-6">
              GenofX CLI
            </h1>
            <p className="text-xl text-muted-foreground mb-10 max-w-2xl mx-auto">
              AWS CLI-style interface for managing your GenofX resources. 
              Authenticate once, deploy everywhere.
            </p>
            
            {/* Install command */}
            <div className="max-w-2xl mx-auto mb-12">
              <div className="bg-card/50 border border-border rounded-xl p-4">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-sm font-mono text-muted-foreground">Install with:</span>
                  <button 
                    className="text-xs px-3 py-1 bg-accent/10 border border-accent/20 rounded-md hover:bg-accent/20"
                    onClick={() => navigator.clipboard.writeText('curl -sSL https://genofx.com/cli/install.sh | bash')}
                  >
                    Copy
                  </button>
                </div>
                <code className="block font-mono text-sm bg-background/50 rounded-lg px-4 py-3 overflow-x-auto whitespace-nowrap">
                  curl -sSL https://genofx.com/cli/install.sh | bash
                </code>
                <p className="text-xs text-muted-foreground mt-3">
                  Works on Linux, macOS, and Windows (WSL/Git Bash)
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-4 justify-center">
              <a 
                href="#commands" 
                className="px-6 py-3 bg-white text-black font-medium rounded-xl hover:bg-white/90 transition-colors"
              >
                View Commands
              </a>
              <a 
                href="/docs" 
                className="px-6 py-3 border border-border hover:border-accent/40 text-foreground/80 hover:text-foreground rounded-xl transition-colors"
              >
                Full Documentation
              </a>
            </div>
          </div>
        </section>
      </ScrollBlur>

      {/* Features */}
      <ScrollBlur>
        <section className="py-20 px-6 border-t border-border/30">
          <div className="max-w-6xl mx-auto">
            <h2 className="text-3xl font-display font-semibold text-center mb-12">
              Why use the CLI?
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              {features.map((feature, index) => (
                <motion.div
                  key={index}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: index * 0.1 }}
                  className="p-6 rounded-xl border border-border/30 bg-card/20 hover:bg-card/30 transition-colors"
                >
                  <div className="w-12 h-12 rounded-lg bg-accent/10 flex items-center justify-center mb-4">
                    {feature.icon}
                  </div>
                  <h3 className="text-base font-semibold mb-2">{feature.title}</h3>
                  <p className="text-sm text-muted-foreground">{feature.description}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </section>
      </ScrollBlur>

      {/* Quick Start */}
      <ScrollBlur>
        <section className="py-20 px-6 border-t border-border/30 bg-card/5">
          <div className="max-w-4xl mx-auto">
            <h2 className="text-3xl font-display font-semibold text-center mb-12">
              Get Started in 60 Seconds
            </h2>
            <div className="space-y-8">
              {[
                {
                  step: '1',
                  title: 'Install',
                  description: 'Run the install command',
                  code: 'curl -sSL https://genofx.com/cli/install.sh | bash'
                },
                {
                  step: '2',
                  title: 'Authenticate',
                  description: 'Log in with your GenofX account',
                  code: 'genofx auth login'
                },
                {
                  step: '3',
                  title: 'Deploy',
                  description: 'Create and deploy your first function',
                  code: 'genofx functions create hello-world\n# Or deploy a directory\n# genofx pages deploy ./dist'
                },
                {
                  step: '4',
                  title: 'Manage',
                  description: 'View and manage your resources',
                  code: 'genofx functions list\ngenofx hosting list\ngenofx pages list'
                }
              ].map((step, index) => (
                <motion.div
                  key={step.step}
                  initial={{ opacity: 0, x: -20 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: index * 0.1 }}
                  className="flex flex-col md:flex-row gap-6 items-start"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-full bg-accent/10 border border-accent/20 flex items-center justify-center flex-shrink-0">
                      <span className="text-accent font-semibold">{step.step}</span>
                    </div>
                    <div className="md:hidden">
                      <h3 className="text-base font-semibold">{step.title}</h3>
                      <p className="text-sm text-muted-foreground">{step.description}</p>
                    </div>
                  </div>
                  <div className="flex-1">
                    <div className="hidden md:block">
                      <h3 className="text-base font-semibold">{step.title}</h3>
                      <p className="text-sm text-muted-foreground mb-3">{step.description}</p>
                    </div>
                    <div className="bg-card/50 border border-border rounded-xl p-4">
                      <code className="block font-mono text-sm whitespace-pre overflow-x-auto">
                        {step.code}
                      </code>
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        </section>
      </ScrollBlur>

      {/* Command Reference */}
      <ScrollBlur>
        <section id="commands" className="py-20 px-6 border-t border-border/30">
          <div className="max-w-6xl mx-auto">
            <h2 className="text-3xl font-display font-semibold text-center mb-12">
              Command Reference
            </h2>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
              {commands.map((category, categoryIndex) => (
                <motion.div
                  key={category.category}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: categoryIndex * 0.1 }}
                  className="border border-border/30 rounded-xl overflow-hidden bg-card/20"
                >
                  <div className="p-6 border-b border-border/30 bg-card/30">
                    <h3 className="text-lg font-semibold flex items-center gap-2">
                      {category.category === 'Authentication' && <Key className="w-5 h-5" />}
                      {category.category === 'Functions' && <FileCode className="w-5 h-5" />}
                      {category.category === 'Pages' && <Globe className="w-5 h-5" />}
                      {category.category === 'Hosting' && <Server className="w-5 h-5" />}
                      {category.category}
                    </h3>
                  </div>
                  <div className="p-6 space-y-4">
                    {category.items.map((item, itemIndex) => (
                      <div key={itemIndex} className="flex items-start gap-3">
                        <ChevronRight className="w-4 h-4 text-accent mt-1 flex-shrink-0" />
                        <div className="flex-1">
                          <code className="block font-mono text-sm mb-1 bg-background/50 rounded px-3 py-2">
                            {item.command}
                          </code>
                          <p className="text-sm text-muted-foreground">{item.description}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        </section>
      </ScrollBlur>

      {/* CTA */}
      <ScrollBlur>
        <section className="py-20 px-6 border-t border-border/30">
          <div className="glass-panel max-w-4xl mx-auto text-center">
            <h2 className="text-3xl md:text-4xl font-display font-semibold mb-6">
              Ready to automate your deployments?
            </h2>
            <p className="text-muted-foreground text-lg mb-10 max-w-2xl mx-auto">
              Install the CLI and start managing your GenofX resources from the command line.
            </p>
            <div className="flex flex-col sm:flex-row gap-4 justify-center items-center">
              <a 
                href="https://dash.genofx.com/auth/signup" 
                className="px-8 py-3.5 bg-white hover:bg-white/90 text-black font-medium rounded-xl transition-colors"
              >
                Create Free Account
              </a>
              <div className="flex items-center gap-3">
                <div className="h-px w-8 bg-border" />
                <span className="text-sm text-muted-foreground">or</span>
                <div className="h-px w-8 bg-border" />
              </div>
              <a 
                href="/docs" 
                className="px-8 py-3.5 border border-border hover:border-accent/40 text-foreground/80 hover:text-foreground rounded-xl transition-colors"
              >
                Read Full Docs
              </a>
            </div>
          </div>
        </section>
      </ScrollBlur>

      <Footer />
    </div>
  );
}