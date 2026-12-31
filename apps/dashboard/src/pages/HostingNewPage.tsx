import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowLeft01Icon as ArrowLeft } from '@hugeicons/core-free-icons';
import { NewDeploymentForm } from '@/pages/HostingPage';

/** New app: a full page (was a popup). Back returns to the Hosting list; a created app opens its page. */
export default function HostingNewPage() {
  const navigate = useNavigate();
  return (
    <div>
      <div className="mx-auto w-full max-w-3xl px-6 pt-6">
        <Button variant="ghost" size="sm" onClick={() => navigate('/hosting')} className="gap-1.5">
          <HugeiconsIcon icon={ArrowLeft} className="h-4 w-4" /> Hosting
        </Button>
      </div>
      <NewDeploymentForm onCancel={() => navigate('/hosting')} onCreated={(id) => navigate(id ? `/hosting/${id}` : '/hosting')} />
    </div>
  );
}
