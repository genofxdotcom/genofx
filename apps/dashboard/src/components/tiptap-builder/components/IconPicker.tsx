/**
 * Icon Picker Component - With Color Picker and Custom Image Upload
 * Supports selecting Lucide icons, changing icon color, and uploading custom images
 */

import React, { useState, useRef } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { iconOptions, type IconOption } from '../utils/phosphorIconPresets';
import { MagnifyingGlass, X, Upload, Image as ImageIcon, Palette, Folder, MagnifyingGlass as Search, HardDrives as HardDrive } from 'phosphor-react';
import { toast } from 'sonner';
import { DriveMediaPicker, type DriveMediaFile } from '@/components/dialogs/DriveMediaPicker';

// Predefined color palette
const iconColors = [
    { name: 'Default', value: '' },
    { name: 'Slate', value: '#64748b' },
    { name: 'Red', value: '#ef4444' },
    { name: 'Orange', value: '#f97316' },
    { name: 'Amber', value: '#f59e0b' },
    { name: 'Yellow', value: '#eab308' },
    { name: 'Lime', value: '#84cc16' },
    { name: 'Green', value: '#22c55e' },
    { name: 'Emerald', value: '#10b981' },
    { name: 'Teal', value: '#14b8a6' },
    { name: 'Cyan', value: '#06b6d4' },
    { name: 'Sky', value: '#0ea5e9' },
    { name: 'Blue', value: '#3b82f6' },
    { name: 'Indigo', value: '#6366f1' },
    { name: 'Violet', value: '#8b5cf6' },
    { name: 'Purple', value: '#a855f7' },
    { name: 'Fuchsia', value: '#d946ef' },
    { name: 'Pink', value: '#ec4899' },
    { name: 'Rose', value: '#f43f5e' },
];

interface IconPickerProps {
    open: boolean;
    onClose: () => void;
    onSelect: (icon: IconOption) => void;
    currentIcon?: IconOption;
    children: React.ReactNode;
    frameName?: string; // For uploading custom images to Drive
}


export function IconPicker({ open, onClose, onSelect, currentIcon, children, frameName }: IconPickerProps) {
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedColor, setSelectedColor] = useState(currentIcon?.color || '');
    const [activeTab, setActiveTab] = useState<'icons' | 'color' | 'upload' | 'drive'>('icons');
    const [uploading, setUploading] = useState(false);
    const [drivePickerOpen, setDrivePickerOpen] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const workspaceId = localStorage.getItem('genofx:current_workspace_id') || '';

    const filteredIcons = iconOptions.filter(icon =>
        icon.name.toLowerCase().includes(searchQuery.toLowerCase())
    );

    const handleSelect = (icon: IconOption) => {
        // Apply selected color to icon
        const iconWithColor = { ...icon, color: selectedColor };
        onSelect(iconWithColor);
        onClose();
        setSearchQuery('');
    };

    const handleColorChange = (color: string) => {
        setSelectedColor(color);
        // If there's a current icon, update it with the new color
        if (currentIcon) {
            onSelect({ ...currentIcon, color });
        }
    };

    const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        // Validation
        if (file.size > 256 * 1024) { // 256KB limit for icons
            toast.error('Image too large. Maximum size is 256KB');
            return;
        }

        if (!file.type.startsWith('image/')) {
            toast.error('Only image files are allowed');
            return;
        }

        setUploading(true);

        try {
            const workspaceId = localStorage.getItem('genofx:current_workspace_id');
            const apiUrl = import.meta.env.VITE_API_BASE || '';
            const formData = new FormData();
            formData.append('file', file);
            formData.append('frameName', frameName || 'Untitled Frame');

            const response = await fetch(`${apiUrl}/api/drive/${workspaceId}/frames/upload`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${localStorage.getItem('genofx:token')}`
                },
                body: formData
            });

            if (!response.ok) throw new Error('Upload failed');

            const data = await response.json();
            const imageUrl = data.url;

            // Create a custom icon option with the uploaded image
            const customIcon: IconOption = {
                id: 'custom-' + Date.now(),
                name: 'Custom Image',
                icon: ImageIcon, // Fallback icon
                category: 'Custom',
                customImageUrl: imageUrl
            };

            onSelect(customIcon);
            onClose();
            toast.success('Custom icon uploaded!');
        } catch (error) {
            console.error('Upload error:', error);
            toast.error('Failed to upload image');
        } finally {
            setUploading(false);
        }
    };

    const handleDriveSelect = (file: DriveMediaFile) => {
        // Create a custom icon option from the Drive file
        const customIcon: IconOption = {
            id: 'drive-' + file.key,
            name: file.name,
            icon: ImageIcon, // Fallback icon
            category: 'Drive',
            customImageUrl: file.url
        };

        onSelect(customIcon);
        onClose();
        setDrivePickerOpen(false);
        toast.success('Icon selected from Drive!');
    };

    return (
        <Popover open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <PopoverTrigger asChild>
                {children}
            </PopoverTrigger>
            <PopoverContent
                className="w-[360px] p-0 border-border"
                align="start"
                side="bottom"
                sideOffset={5}
            >
                <div className="flex flex-col gap-2 p-3">
                    {/* Header */}
                    <div className="flex items-center justify-between pb-2 border-b border-border">
                        <h3 className="font-semibold text-sm">Choose Icon</h3>
                        <button
                            onClick={onClose}
                            className="h-6 w-6 rounded hover:bg-accent/10 flex items-center justify-center"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    </div>

                    {/* Tabs */}
                    <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as any)} className="w-full">
                        <TabsList className="w-full grid grid-cols-4 h-9">
                            <TabsTrigger value="icons" className="text-xs gap-1">
                                <Search className="h-3 w-3" /> Icons
                            </TabsTrigger>
                            <TabsTrigger value="color" className="text-xs gap-1">
                                <Palette className="h-3 w-3" /> Color
                            </TabsTrigger>
                            <TabsTrigger value="upload" className="text-xs gap-1">
                                <Upload className="h-3 w-3" /> Upload
                            </TabsTrigger>
                            <TabsTrigger value="drive" className="text-xs gap-1">
                                <Folder className="h-3 w-3" /> Drive
                            </TabsTrigger>
                        </TabsList>

                        {/* Icons Tab */}
                        <TabsContent value="icons" className="mt-2">
                            {/* Search */}
                            <div className="relative mb-2">
                                <MagnifyingGlass className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                                <Input
                                    placeholder="Search icons..."
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    className="h-8 pl-8 text-sm border-border"
                                    autoFocus
                                />
                            </div>

                            {/* Icon Grid */}
                            <ScrollArea className="h-[280px]">
                                <div className="grid grid-cols-8 gap-1 pr-3">
                                    {filteredIcons.slice(0, 200).map(icon => {
                                        const Icon = icon.icon;
                                        if (!Icon) return null;
                                        const isSelected = currentIcon?.id === icon.id;

                                        return (
                                            <button
                                                key={icon.id}
                                                onClick={() => handleSelect(icon)}
                                                className={`flex items-center justify-center p-2 rounded border transition-all hover:border-primary hover:bg-accent/50 ${isSelected ? 'border-primary bg-accent' : 'border-transparent'
                                                    }`}
                                                title={icon.name}
                                            >
                                                <Icon
                                                    className="w-4 h-4"
                                                    style={{ color: selectedColor || undefined }}
                                                />
                                            </button>
                                        );
                                    })}
                                </div>

                                {filteredIcons.length === 0 && (
                                    <div className="text-center text-muted-foreground text-sm py-8">
                                        No icons found
                                    </div>
                                )}
                            </ScrollArea>
                        </TabsContent>

                        {/* Color Tab */}
                        <TabsContent value="color" className="mt-2">
                            <div className="space-y-3">
                                <p className="text-xs text-muted-foreground">Choose a color for your icon</p>

                                {/* Current icon preview */}
                                {currentIcon && (
                                    <div className="flex items-center justify-center p-4 bg-accent/30 rounded-lg">
                                        {currentIcon.customImageUrl ? (
                                            <img
                                                src={currentIcon.customImageUrl}
                                                alt="Icon"
                                                className="w-12 h-12 rounded object-cover"
                                            />
                                        ) : (
                                            <currentIcon.icon
                                                className="w-12 h-12"
                                                style={{ color: selectedColor || undefined }}
                                            />
                                        )}
                                    </div>
                                )}

                                {/* Color grid */}
                                <div className="grid grid-cols-6 gap-2">
                                    {iconColors.map(color => (
                                        <button
                                            key={color.name}
                                            onClick={() => handleColorChange(color.value)}
                                            className={`h-8 w-8 rounded-lg border-2 transition-all hover:scale-110 ${selectedColor === color.value
                                                    ? 'border-primary ring-2 ring-primary/30'
                                                    : 'border-transparent'
                                                }`}
                                            style={{
                                                backgroundColor: color.value || 'var(--foreground)',
                                                opacity: color.value ? 1 : 0.3
                                            }}
                                            title={color.name}
                                        />
                                    ))}
                                </div>

                                {/* Custom color input */}
                                <div className="flex gap-2 items-center">
                                    <Input
                                        type="text"
                                        placeholder="#hex"
                                        value={selectedColor}
                                        onChange={(e) => handleColorChange(e.target.value)}
                                        className="h-8 text-sm font-mono"
                                    />
                                    <input
                                        type="color"
                                        value={selectedColor || '#000000'}
                                        onChange={(e) => handleColorChange(e.target.value)}
                                        className="h-8 w-12 rounded border cursor-pointer"
                                    />
                                </div>
                            </div>
                        </TabsContent>

                        {/* Upload Tab */}
                        <TabsContent value="upload" className="mt-2">
                            <div className="space-y-3">
                                <p className="text-xs text-muted-foreground">
                                    Upload a custom image (max 256KB, .png, .jpg, .svg)
                                </p>

                                {/* Current custom image preview */}
                                {currentIcon?.customImageUrl && (
                                    <div className="flex items-center justify-center p-4 bg-accent/30 rounded-lg">
                                        <img
                                            src={currentIcon.customImageUrl}
                                            alt="Custom Icon"
                                            className="w-16 h-16 rounded object-cover"
                                        />
                                    </div>
                                )}

                                {/* Upload area */}
                                <div
                                    className="border-2 border-dashed border-border rounded-lg p-6 text-center hover:border-primary/50 hover:bg-accent/30 transition-colors cursor-pointer"
                                    onClick={() => fileInputRef.current?.click()}
                                >
                                    <input
                                        ref={fileInputRef}
                                        type="file"
                                        accept="image/*"
                                        onChange={handleImageUpload}
                                        className="hidden"
                                    />
                                    {uploading ? (
                                        <div className="flex flex-col items-center gap-2">
                                            <div className="h-8 w-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                                            <span className="text-sm text-muted-foreground">Uploading...</span>
                                        </div>
                                    ) : (
                                        <div className="flex flex-col items-center gap-2">
                                            <ImageIcon className="h-8 w-8 text-muted-foreground" />
                                            <span className="text-sm font-medium">Click to upload</span>
                                            <span className="text-xs text-muted-foreground">or drag and drop</span>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </TabsContent>

                        {/* Drive Tab */}
                        <TabsContent value="drive" className="mt-2">
                            <div className="space-y-3">
                                <p className="text-xs text-muted-foreground">
                                    Choose an icon from your Drive storage
                                </p>
                                <Button
                                    onClick={() => setDrivePickerOpen(true)}
                                    variant="outline"
                                    className="w-full"
                                >
                                    <HardDrive className="h-4 w-4 mr-2" />
                                    Browse Drive Files
                                </Button>
                            </div>
                        </TabsContent>
                    </Tabs>

                    {/* Drive Media Picker Modal */}
                    <DriveMediaPicker
                        open={drivePickerOpen}
                        onOpenChange={setDrivePickerOpen}
                        onSelect={handleDriveSelect}
                        mediaType="icon"
                        workspaceId={workspaceId}
                    />
                </div>
            </PopoverContent>
        </Popover>
    );
}

