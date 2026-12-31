/**
 * Custom Confirm Dialog Component
 * A modern, custom confirmation popup (not using AlertDialog)
 */

import { HugeiconsIcon } from '@hugeicons/react';
import { Alert01Icon as AlertTriangle, Cancel01Icon as X, Delete01Icon as Trash2 } from '@hugeicons/core-free-icons';
import React, { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';

interface ConfirmDialogProps {
    open: boolean;
    onClose: () => void;
    onConfirm: () => void;
    title: string;
    description: string;
    confirmText?: string;
    cancelText?: string;
    variant?: 'danger' | 'warning' | 'default';
    loading?: boolean;
}

export function ConfirmDialog({
    open,
    onClose,
    onConfirm,
    title,
    description,
    confirmText = 'Confirm',
    cancelText = 'Cancel',
    variant = 'default',
    loading = false
}: ConfirmDialogProps) {
    const dialogRef = useRef<HTMLDivElement>(null);

    // Close on escape key
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && open) {
                onClose();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [open, onClose]);

    // Close on click outside
    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (dialogRef.current && !dialogRef.current.contains(e.target as Node)) {
                onClose();
            }
        };
        if (open) {
            document.addEventListener('mousedown', handleClickOutside);
        }
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [open, onClose]);

    if (!open) return null;

    const getIcon = () => {
        switch (variant) {
            case 'danger':
                return <HugeiconsIcon icon={Trash2} className="h-6 w-6 text-destructive"  />;
            case 'warning':
                return <HugeiconsIcon icon={AlertTriangle} className="h-6 w-6 text-yellow-500"  />;
            default:
                return <HugeiconsIcon icon={AlertTriangle} className="h-6 w-6 text-primary"  />;
        }
    };

    const getConfirmButtonClass = () => {
        switch (variant) {
            case 'danger':
                return 'bg-destructive hover:bg-destructive/90 text-destructive-foreground';
            case 'warning':
                return 'bg-yellow-500 hover:bg-yellow-600 text-white';
            default:
                return 'bg-primary hover:bg-primary/90 text-primary-foreground';
        }
    };

    return (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center">
            {/* Backdrop */}
            <div className="absolute inset-0 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200" />

            {/* Dialog */}
            <div
                ref={dialogRef}
                className="relative z-10 w-full max-w-md mx-4 bg-popover border border-border rounded-xl shadow-2xl animate-in zoom-in-95 fade-in duration-200"
            >
                {/* Header */}
                <div className="flex items-start gap-4 p-6 pb-4">
                    <div className="flex-shrink-0 p-2 rounded-full bg-muted">
                        {getIcon()}
                    </div>
                    <div className="flex-1 min-w-0">
                        <h3 className="text-lg font-semibold text-foreground">
                            {title}
                        </h3>
                        <p className="mt-1 text-sm text-muted-foreground">
                            {description}
                        </p>
                    </div>
                    <button
                        onClick={onClose}
                        className="flex-shrink-0 p-1 rounded-md hover:bg-accent/10 transition-colors"
                    >
                        <HugeiconsIcon icon={X} className="h-5 w-5 text-muted-foreground"  />
                    </button>
                </div>

                {/* Actions */}
                <div className="flex justify-end gap-3 px-6 pb-6 pointer-events-auto">
                    <Button
                        variant="outline"
                        onClick={(e) => { e.stopPropagation(); onClose(); }}
                        disabled={loading}
                        className="min-w-[100px]"
                    >
                        {cancelText}
                    </Button>
                    <Button
                        onClick={(e) => { e.stopPropagation(); onConfirm(); }}
                        disabled={loading}
                        className={`min-w-[100px] ${getConfirmButtonClass()}`}
                    >
                        {loading ? (
                            <span className="flex items-center gap-2">
                                <span className="h-4 w-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                                Processing...
                            </span>
                        ) : (
                            confirmText
                        )}
                    </Button>
                </div>
            </div>
        </div>
    );
}
