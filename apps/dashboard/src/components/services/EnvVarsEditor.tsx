/**
 * EnvVarsEditor — Key-value pair editor for environment variables
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { Delete01Icon as Trash2, PlusSignIcon as Plus } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface EnvVarsEditorProps {
  value: Record<string, string>;
  onChange: (value: Record<string, string>) => void;
}

export function EnvVarsEditor({ value, onChange }: EnvVarsEditorProps) {
  const entries = Object.entries(value);

  const addEntry = () => {
    onChange({ ...value, '': '' });
  };

  const updateKey = (oldKey: string, newKey: string, idx: number) => {
    const newObj: Record<string, string> = {};
    entries.forEach(([k, v], i) => {
      newObj[i === idx ? newKey : k] = v;
    });
    onChange(newObj);
  };

  const updateValue = (key: string, newValue: string) => {
    onChange({ ...value, [key]: newValue });
  };

  const removeEntry = (key: string) => {
    const newObj = { ...value };
    delete newObj[key];
    onChange(newObj);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="text-xs font-medium text-muted-foreground uppercase ">Environment Variables</label>
        <Button variant="ghost" size="sm" onClick={addEntry} className="h-6 gap-1 text-xs">
          <HugeiconsIcon icon={Plus} className="h-3 w-3"  /> Add
        </Button>
      </div>
      {entries.length === 0 ? (
        <p className="text-xs text-muted-foreground/60 py-2">No environment variables set.</p>
      ) : (
        <div className="space-y-1.5">
          {entries.map(([key, val], idx) => (
            <div key={idx} className="flex items-center gap-2">
              <Input
                value={key}
                onChange={(e) => updateKey(key, e.target.value, idx)}
                placeholder="KEY"
                className="h-8 text-xs font-mono flex-1"
              />
              <Input
                value={val}
                onChange={(e) => updateValue(key, e.target.value)}
                placeholder="value"
                className="h-8 text-xs font-mono flex-[2]"
                type="password"
              />
              <Button variant="ghost" size="sm" onClick={() => removeEntry(key)} className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive">
                <HugeiconsIcon icon={Trash2} className="h-3.5 w-3.5"  />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
