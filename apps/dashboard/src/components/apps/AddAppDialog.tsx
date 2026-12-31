/**
 * AddAppDialog — Modal for deploying a custom Docker container
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { DockIcon as Container, GlobalIcon as Globe, Loading03Icon as Loader2, MonitorDotIcon as Monitor } from '@hugeicons/core-free-icons';
import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { useAuthFetch } from '@/hooks/useAuthFetch';

interface AddAppDialogProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export function AddAppDialog({ open, onClose, onSuccess }: AddAppDialogProps) {
  const authFetch = useAuthFetch();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);

  const [name, setName] = useState('');
  const [dockerImage, setDockerImage] = useState('');
  const [port, setPort] = useState('3000');
  const [appType, setAppType] = useState<'webapp' | 'software'>('webapp');
  const [description, setDescription] = useState('');

  const reset = () => {
    setStep(1);
    setName('');
    setDockerImage('');
    setPort('3000');
    setAppType('webapp');
    setDescription('');
  };

  const handleSubmit = async () => {
    if (!name.trim() || !dockerImage.trim() || !port) {
      toast.error('Please fill in all required fields');
      return;
    }

    setLoading(true);
    try {
      const res = await authFetch('/api/apps/custom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          dockerImage: dockerImage.trim(),
          port: parseInt(port),
          appType,
          description: description.trim(),
        }),
      });

      if (res.ok) {
        const data = await res.json();
        toast.success(`${name} added! You can now launch it.`);
        reset();
        onClose();
        onSuccess();
      } else {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error || 'Failed to add app');
      }
    } catch {
      toast.error('Failed to add app');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) { reset(); onClose(); } }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <HugeiconsIcon icon={Container} className="h-5 w-5"  />
            Add Custom App
          </DialogTitle>
          <DialogDescription>
            Deploy any Docker Hub image as your personal app.
          </DialogDescription>
        </DialogHeader>

        {step === 1 && (
          <div className="space-y-4 py-2">
            {/* App Type Selection */}
            <div className="space-y-2">
              <Label className="text-xs">App Type</Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => setAppType('webapp')}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    appType === 'webapp' ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/30'
                  }`}
                >
                  <HugeiconsIcon icon={Globe} className="h-4 w-4 mb-1"  />
                  <p className="text-xs font-medium">Web App</p>
                  <p className="text-[10px] text-muted-foreground">HTTP app in iframe</p>
                </button>
                <button
                  onClick={() => { setAppType('software'); setPort('6901'); }}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    appType === 'software' ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/30'
                  }`}
                >
                  <HugeiconsIcon icon={Monitor} className="h-4 w-4 mb-1"  />
                  <p className="text-xs font-medium">Software</p>
                  <p className="text-[10px] text-muted-foreground">Desktop via KasmVNC</p>
                </button>
              </div>
            </div>

            {/* Docker Image */}
            <div className="space-y-1.5">
              <Label className="text-xs">Docker Image *</Label>
              <Input
                placeholder="e.g. n8nio/n8n:latest"
                value={dockerImage}
                onChange={(e) => setDockerImage(e.target.value)}
                className="h-9 text-sm font-mono"
              />
              <p className="text-[10px] text-muted-foreground">From Docker Hub. Must be public.</p>
            </div>

            <Button className="w-full" onClick={() => setStep(2)} disabled={!dockerImage.trim()}>
              Next
            </Button>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4 py-2">
            {/* Name */}
            <div className="space-y-1.5">
              <Label className="text-xs">App Name *</Label>
              <Input
                placeholder="My App"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-9 text-sm"
              />
            </div>

            {/* Port */}
            <div className="space-y-1.5">
              <Label className="text-xs">Port *</Label>
              <Input
                placeholder="3000"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                className="h-9 text-sm font-mono"
                type="number"
              />
              <p className="text-[10px] text-muted-foreground">The port your app listens on inside the container.</p>
            </div>

            {/* Description */}
            <div className="space-y-1.5">
              <Label className="text-xs">Description (optional)</Label>
              <Input
                placeholder="What does this app do?"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="h-9 text-sm"
              />
            </div>

            {/* Summary */}
            <div className="p-3 rounded-lg bg-muted/30 border border-border/50 space-y-1">
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="text-[9px]">{appType}</Badge>
                <span className="text-xs font-medium">{name || 'Unnamed'}</span>
              </div>
              <p className="text-[10px] font-mono text-muted-foreground">{dockerImage} :{port}</p>
            </div>

            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setStep(1)}>Back</Button>
              <Button className="flex-1" onClick={handleSubmit} disabled={loading || !name.trim()}>
                {loading ? <HugeiconsIcon icon={Loader2} className="h-4 w-4 animate-spin"  /> : 'Deploy'}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
