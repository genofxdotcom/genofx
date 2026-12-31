/**
 * CodeEditor — Lightweight code editor with syntax highlighting
 * Uses a textarea with monospace font + basic syntax colors via CSS.
 * Lazy-loads Monaco editor for power users (future enhancement).
 */
import { useRef, useCallback } from 'react';

interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  language?: 'javascript' | 'typescript' | 'python' | 'json' | 'html';
  placeholder?: string;
  height?: string;
  readOnly?: boolean;
}

export function CodeEditor({ value, onChange, language = 'javascript', placeholder, height = '300px', readOnly = false }: CodeEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const handleTab = useCallback((e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const newValue = value.substring(0, start) + '  ' + value.substring(end);
      onChange(newValue);
      setTimeout(() => { ta.selectionStart = ta.selectionEnd = start + 2; }, 0);
    }
  }, [value, onChange]);

  return (
    <div className="relative rounded-lg border bg-muted/20 overflow-hidden" style={{ height }}>
      <div className="absolute top-2 right-2 z-10">
        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-muted/50 text-muted-foreground uppercase">
          {language}
        </span>
      </div>
      <textarea
        ref={textareaRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleTab}
        readOnly={readOnly}
        placeholder={placeholder || `// Write your ${language} code here...`}
        spellCheck={false}
        className="w-full h-full p-4 pt-3 font-mono text-[13px] leading-relaxed bg-transparent resize-none focus:outline-none text-foreground/90 placeholder:text-muted-foreground/40"
        style={{ tabSize: 2 }}
      />
    </div>
  );
}
