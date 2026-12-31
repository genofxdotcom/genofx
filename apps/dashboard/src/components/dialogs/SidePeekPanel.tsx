/**
 * Side Peek Panel - Preview page in overlay
 */

import { HugeiconsIcon } from '@hugeicons/react';
import { Cancel01Icon as X } from '@hugeicons/core-free-icons';
import { useEffect } from 'react';

interface SidePeekPanelProps {
    open: boolean;
    onClose: () => void;
    frameId: string;
    frameTitle: string;
}

export function SidePeekPanel({ open, onClose, frameId, frameTitle }: SidePeekPanelProps) {
    useEffect(() => {
        if (open) {
            document.body.style.overflow = 'hidden';
        } else {
            document.body.style.overflow = '';
        }
        return () => {
            document.body.style.overflow = '';
        };
    }, [open]);

    if (!open) return null;

    return (
        <>
            {/* Backdrop */}
            <div
                className="fixed inset-0 bg-black/50 z-40 animate-in fade-in"
                onClick={onClose}
            />

            {/* Panel */}
            <div className="fixed right-0 top-0 bottom-0 w-full md:w-[600px] bg-background border-l border-border z-50 shadow-2xl animate-in slide-in-from-right">
                <div className="flex flex-col h-full">
                    {/* Header */}
                    <div className="flex items-center justify-between p-4 border-b border-border">
                        <h2 className="font-semibold text-lg truncate pr-4">{frameTitle}</h2>
                        <button
                            onClick={onClose}
                            className="h-8 w-8 rounded hover:bg-accent/10 flex items-center justify-center flex-shrink-0"
                        >
                            <HugeiconsIcon icon={X} className="h-5 w-5"  />
                        </button>
                    </div>

                    {/* Content - iframe to page builder */}
                    <div className="flex-1 overflow-auto">
                        <iframe
                            src={`/page/builder?id=${frameId}&peek=true`}
                            className="w-full h-full border-0"
                            title={`Preview: ${frameTitle}`}
                        />
                    </div>
                </div>
            </div>
        </>
    );
}
