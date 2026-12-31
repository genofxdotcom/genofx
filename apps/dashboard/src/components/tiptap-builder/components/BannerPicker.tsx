/**
 * Banner Picker Component - With Custom Upload & Position Adjuster
 * Popover for selecting CSS patterns or uploading custom images
 */

import { HugeiconsIcon } from '@hugeicons/react';
import { Cancel01Icon as X, CheckmarkSquare01Icon as Check, HardDriveIcon as HardDrive, ScrollVerticalIcon as MoveVertical, Search01Icon as Search, Upload01Icon as Upload } from '@hugeicons/core-free-icons';
import React, { useState, useRef } from 'react';
import { Loader2 } from "@/components/ui/loader2";
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Slider } from '@/components/ui/slider';
import { bannerPatterns, type BannerPattern } from '../utils/bannerPatterns';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { DriveMediaPicker, type DriveMediaFile } from '@/components/dialogs/DriveMediaPicker';

interface BannerPickerProps {
    open: boolean;
    onClose: () => void;
    onSelect: (pattern: BannerPattern) => void;
    currentPattern?: BannerPattern;
    children: React.ReactNode;
    frameName?: string; // For frame upload folder
    onPositionChange?: (position: number) => void; // Position adjuster callback
    currentPosition?: number; // Current position (0-100, default 50 = center)
}

const MAX_BANNER_SIZE = 2 * 1024 * 1024; // 2MB

export function BannerPicker({
    open,
    onClose,
    onSelect,
    currentPattern,
    children,
    frameName,
    onPositionChange,
    currentPosition = 50
}: BannerPickerProps) {
    const [searchQuery, setSearchQuery] = useState('');
    const [uploading, setUploading] = useState(false);
    const [position, setPosition] = useState(currentPosition);
    const [drivePickerOpen, setDrivePickerOpen] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const workspaceId = localStorage.getItem('genofx:current_workspace_id') || '';

    const filteredPatterns = bannerPatterns.filter(pattern =>
        pattern.name.toLowerCase().includes(searchQuery.toLowerCase())
    );

    const handleSelect = (pattern: BannerPattern) => {
        onSelect(pattern);
        onClose();
        setSearchQuery('');
    };

    const handlePositionChange = (value: number[]) => {
        const newPosition = value[0];
        setPosition(newPosition);
        onPositionChange?.(newPosition);
    };

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        // Check file type
        if (!file.type.startsWith('image/')) {
            toast.error('Please select an image file');
            return;
        }

        // Check file size (2MB limit)
        if (file.size > MAX_BANNER_SIZE) {
            toast.error('Image size must be less than 2MB');
            return;
        }

        setUploading(true);

        try {
            const workspaceId = localStorage.getItem('genofx:current_workspace_id');
            const token = localStorage.getItem('genofx:token');

            if (!workspaceId) {
                toast.error('No workspace selected');
                setUploading(false);
                return;
            }

            const formData = new FormData();
            formData.append('file', file);
            formData.append('frameName', frameName || 'Banners');

            const apiUrl = import.meta.env.VITE_API_BASE || 'https://api.genofx.com';
            const response = await fetch(`${apiUrl}/api/drive/${workspaceId}/frames/upload`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${token || ''}`,
                },
                body: formData
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.error || 'Upload failed');
            }

            const data = await response.json();

            // Create custom banner pattern
            const customPattern: BannerPattern = {
                id: `custom_${Date.now()}`,
                name: 'Custom Banner',
                css: '', // Not used for custom
                type: 'custom',
                imageUrl: data.url
            };

            onSelect(customPattern);
            onClose();
            toast.success('Banner uploaded!');
        } catch (error: any) {
            console.error('Banner upload error:', error);
            toast.error(error.message || 'Failed to upload banner');
        } finally {
            setUploading(false);
            if (fileInputRef.current) {
                fileInputRef.current.value = '';
            }
        }
    };

    const handleDriveSelect = (file: DriveMediaFile) => {
        // Create custom banner pattern from Drive file
        const customPattern: BannerPattern = {
            id: `drive_${file.key}`,
            name: file.name,
            css: '', // Not used for custom
            type: 'custom',
            imageUrl: file.url
        };

        onSelect(customPattern);
        onClose();
        setDrivePickerOpen(false);
        toast.success('Banner selected from Drive!');
    };

    const isCustomBanner = currentPattern?.type === 'custom';

    return (
        <Popover open={open} onOpenChange={(isOpen) => {
            if (!isOpen) onClose();
        }}>
            <PopoverTrigger asChild onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
                {children}
            </PopoverTrigger>
            <PopoverContent
                className="w-[420px] p-0 border-border"
                align="end"
                side="bottom"
                sideOffset={5}
            >
                <Tabs defaultValue="patterns" className="w-full">
                    <div className="flex flex-col gap-2 p-3">
                        {/* Header */}
                        <div className="flex items-center justify-between pb-2 border-b border-border">
                            <h3 className="font-semibold text-sm">Choose Banner</h3>
                            <button
                                onClick={onClose}
                                className="h-6 w-6 rounded hover:bg-accent/10 flex items-center justify-center"
                            >
                                <HugeiconsIcon icon={X} className="h-4 w-4"  />
                            </button>
                        </div>

                        {/* Tabs */}
                        <TabsList className="grid w-full grid-cols-4">
                            <TabsTrigger value="patterns">Patterns</TabsTrigger>
                            <TabsTrigger value="upload">Upload</TabsTrigger>
                            <TabsTrigger value="drive">Drive</TabsTrigger>
                            <TabsTrigger value="adjust" disabled={!isCustomBanner}>Adjust</TabsTrigger>
                        </TabsList>

                        {/* Patterns Tab */}
                        <TabsContent value="patterns" className="mt-2">
                            {/* Search */}
                            <div className="relative mb-2">
                                <HugeiconsIcon icon={Search} className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground"  />
                                <Input
                                    placeholder="Search patterns..."
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    className="h-8 pl-8 text-sm border-border"
                                />
                            </div>

                            {/* Patterns Grid */}
                            <ScrollArea className="h-[280px]">
                                <div className="grid grid-cols-3 gap-2 pr-3">
                                    {filteredPatterns.map(pattern => {
                                        const isSelected = currentPattern?.id === pattern.id;

                                        return (
                                            <button
                                                key={pattern.id}
                                                onClick={() => handleSelect(pattern)}
                                                className={`relative group rounded-md overflow-hidden border-2 transition-all hover:border-primary ${isSelected ? 'border-primary ring-1 ring-primary/30' : 'border-border'
                                                    }`}
                                            >
                                                {/* Pattern Preview */}
                                                <div className={`h-20 ${pattern.css}`}>
                                                    {isSelected && (
                                                        <div className="absolute inset-0 bg-black/20 flex items-center justify-center">
                                                            <div className="bg-white rounded-full p-1">
                                                                <HugeiconsIcon icon={Check} className="w-3 h-3 text-primary"  />
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Pattern Name */}
                                                <div className="px-1.5 py-1 bg-background border-t border-border">
                                                    <p className="text-[10px] font-medium text-center truncate">{pattern.name}</p>
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            </ScrollArea>
                        </TabsContent>

                        {/* Upload Tab */}
                        <TabsContent value="upload" className="mt-2">
                            <div className="flex flex-col items-center justify-center h-[300px] border-2 border-dashed border-border rounded-lg">
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept="image/*"
                                    onChange={handleFileChange}
                                    className="hidden"
                                    id="banner-upload"
                                />

                                {uploading ? (
                                    <div className="flex flex-col items-center gap-2">
                                        <Loader2 className="h-8 w-8 animate-spin text-primary" />
                                        <p className="text-sm text-muted-foreground">Uploading...</p>
                                    </div>
                                ) : (
                                    <>
                                        <HugeiconsIcon icon={Upload} className="h-10 w-10 text-muted-foreground mb-3"  />
                                        <p className="text-sm font-medium mb-1">Upload Custom Banner</p>
                                        <p className="text-xs text-muted-foreground mb-4">Max size: 2MB</p>
                                        <label
                                            htmlFor="banner-upload"
                                            className="px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm font-medium cursor-pointer hover:bg-primary/90 transition-colors"
                                        >
                                            Choose Image
                                        </label>
                                    </>
                                )}
                            </div>
                        </TabsContent>

                        {/* Drive Tab */}
                        <TabsContent value="drive" className="mt-2">
                            <div className="space-y-3 p-2">
                                <p className="text-xs text-muted-foreground">
                                    Choose a banner image from your Drive storage
                                </p>
                                <Button
                                    onClick={() => setDrivePickerOpen(true)}
                                    variant="outline"
                                    className="w-full"
                                >
                                    <HugeiconsIcon icon={HardDrive} className="h-4 w-4 mr-2"  />
                                    Browse Drive Files
                                </Button>
                            </div>
                        </TabsContent>

                        {/* Adjust Tab - Position Slider */}
                        <TabsContent value="adjust" className="mt-2">
                            <div className="flex flex-col h-[300px] p-4">
                                {isCustomBanner ? (
                                    <>
                                        {/* Preview */}
                                        <div
                                            className="w-full h-40 rounded-lg border border-border mb-4 overflow-hidden"
                                            style={{
                                                backgroundImage: `url(${currentPattern?.imageUrl})`,
                                                backgroundSize: 'cover',
                                                backgroundPosition: `center ${position}%`
                                            }}
                                        />

                                        {/* Position Slider */}
                                        <div className="flex items-center gap-3 mb-4">
                                            <HugeiconsIcon icon={MoveVertical} className="h-4 w-4 text-muted-foreground" />
                                            <div className="flex-1">
                                                <Slider
                                                    value={[position]}
                                                    onValueChange={handlePositionChange}
                                                    min={0}
                                                    max={100}
                                                    step={1}
                                                    className="w-full"
                                                />
                                            </div>
                                            <span className="text-xs text-muted-foreground w-8">{position}%</span>
                                        </div>

                                        <p className="text-xs text-muted-foreground text-center">
                                            Drag slider to adjust vertical position
                                        </p>
                                    </>
                                ) : (
                                    <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
                                        <HugeiconsIcon icon={MoveVertical} className="h-8 w-8 mb-2" />
                                        <p className="text-sm">Upload a custom image first</p>
                                    </div>
                                )}
                            </div>
                        </TabsContent>
                    </div>
                </Tabs>

                {/* Drive Media Picker Modal */}
                <DriveMediaPicker
                    open={drivePickerOpen}
                    onOpenChange={setDrivePickerOpen}
                    onSelect={handleDriveSelect}
                    mediaType="banner"
                    workspaceId={workspaceId}
                />
            </PopoverContent>
        </Popover>
    );
}

