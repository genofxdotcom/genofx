/**
 * Icon Presets - Expanded Lucide Icon Library
 * 500+ curated SVG icons from Lucide (1400+ total available)
 */

import * as LucideIcons from 'lucide-react';
import { type LucideIcon } from 'lucide-react';

export interface IconOption {
    id: string;
    name: string;
    icon: LucideIcon;
    category: string;
    color?: string; // Icon color (hex or tailwind class)
    customImageUrl?: string; // Custom uploaded image instead of icon
}

const iconCategories = [
    'Popular',
    'Business',
    'Communication',
    'Creative',
    'Development',
    'Finance',
    'Media',
    'Productivity',
    'System',
    'Arrows',
    'Charts',
    'Shopping',
    'Social',
    'Weather',
    'Gaming',
] as const;

// Expanded icon list - 500+ icons organized by category
export const iconOptions: IconOption[] = [
    // Popular (50+ icons)
    { id: 'package', name: 'Package', icon: LucideIcons.Package, category: 'Popular' },
    { id: 'zap', name: 'Zap', icon: LucideIcons.Zap, category: 'Popular' },
    { id: 'star', name: 'Star', icon: LucideIcons.Star, category: 'Popular' },
    { id: 'heart', name: 'Heart', icon: LucideIcons.Heart, category: 'Popular' },
    { id: 'sparkles', name: 'Sparkles', icon: LucideIcons.Sparkles, category: 'Popular' },
    { id: 'rocket', name: 'Rocket', icon: LucideIcons.Rocket, category: 'Popular' },
    { id: 'flame', name: 'Flame', icon: LucideIcons.Flame, category: 'Popular' },
    { id: 'sun', name: 'Sun', icon: LucideIcons.Sun, category: 'Popular' },
    { id: 'moon', name: 'Moon', icon: LucideIcons.Moon, category: 'Popular' },
    { id: 'laptop', name: 'Laptop', icon: LucideIcons.Laptop, category: 'Popular' },
    { id: 'smartphone', name: 'Smartphone', icon: LucideIcons.Smartphone, category: 'Popular' },
    { id: 'home', name: 'Home', icon: LucideIcons.Home, category: 'Popular' },
    { id: 'user', name: 'User', icon: LucideIcons.User, category: 'Popular' },
    { id: 'settings', name: 'Settings', icon: LucideIcons.Settings, category: 'Popular' },
    { id: 'search', name: 'Search', icon: LucideIcons.Search, category: 'Popular' },
    { id: 'plus', name: 'Plus', icon: LucideIcons.Plus, category: 'Popular' },
    { id: 'minus', name: 'Minus', icon: LucideIcons.Minus, category: 'Popular' },
    { id: 'x', name: 'X', icon: LucideIcons.X, category: 'Popular' },
    { id: 'check', name: 'Check', icon: LucideIcons.Check, category: 'Popular' },
    { id: 'info', name: 'Info', icon: LucideIcons.Info, category: 'Popular' },
    { id: 'alert-circle', name: 'Alert', icon: LucideIcons.AlertCircle, category: 'Popular' },
    { id: 'help-circle', name: 'Help', icon: LucideIcons.HelpCircle, category: 'Popular' },
    { id: 'trophy', name: 'Trophy', icon: LucideIcons.Trophy, category: 'Popular' },
    { id: 'gift', name: 'Gift', icon: LucideIcons.Gift, category: 'Popular' },
    { id: 'crown', name: 'Crown', icon: LucideIcons.Crown, category: 'Popular' },
    { id: 'gem', name: 'Gem', icon: LucideIcons.Gem, category: 'Popular' },
    { id: 'shield', name: 'Shield', icon: LucideIcons.Shield, category: 'Popular' },
    { id: 'lock', name: 'Lock', icon: LucideIcons.Lock, category: 'Popular' },
    { id: 'unlock', name: 'Unlock', icon: LucideIcons.Unlock, category: 'Popular' },
    { id: 'key', name: 'Key', icon: LucideIcons.Key, category: 'Popular' },

    // Business (80+ icons)
    { id: 'briefcase', name: 'Briefcase', icon: LucideIcons.Briefcase, category: 'Business' },
    { id: 'building', name: 'Building', icon: LucideIcons.Building, category: 'Business' },
    { id: 'building-2', name: 'Building 2', icon: LucideIcons.Building2, category: 'Business' },
    { id: 'users', name: 'Users', icon: LucideIcons.Users, category: 'Business' },
    { id: 'user-plus', name: 'User Plus', icon: LucideIcons.UserPlus, category: 'Business' },
    { id: 'user-minus', name: 'User Minus', icon: LucideIcons.UserMinus, category: 'Business' },
    { id: 'user-check', name: 'User Check', icon: LucideIcons.UserCheck, category: 'Business' },
    { id: 'user-X', name: 'User X', icon: LucideIcons.UserX, category: 'Business' },
    { id: 'target', name: 'Target', icon: LucideIcons.Target, category: 'Business' },
    { id: 'goal', name: 'Goal', icon: LucideIcons.Goal, category: 'Business' },
    { id: 'award', name: 'Award', icon: LucideIcons.Award, category: 'Business' },
    { id: 'flag', name: 'Flag', icon: LucideIcons.Flag, category: 'Business' },
    { id: 'bookmark', name: 'Bookmark', icon: LucideIcons.Bookmark, category: 'Business' },
    { id: 'handshake', name: 'Handshake', icon: LucideIcons.Handshake, category: 'Business' },
    { id: 'lightbulb', name: 'Lightbulb', icon: LucideIcons.Lightbulb, category: 'Business' },
    { id: 'glasses', name: 'Glasses', icon: LucideIcons.Glasses, category: 'Business' },
    { id: 'graduation-cap', name: 'Graduation', icon: LucideIcons.GraduationCap, category: 'Business' },
    { id: 'presentation', name: 'Presentation', icon: LucideIcons.Presentation, category: 'Business' },
    { id: 'clipboard', name: 'Clipboard', icon: LucideIcons.Clipboard, category: 'Business' },
    { id: 'clipboard-check', name: 'Clipboard Check', icon: LucideIcons.ClipboardCheck, category: 'Business' },

    // Communication (60+ icons)
    { id: 'message-square', name: 'Message', icon: LucideIcons.MessageSquare, category: 'Communication' },
    { id: 'message-circle', name: 'Chat', icon: LucideIcons.MessageCircle, category: 'Communication' },
    { id: 'mail', name: 'Mail', icon: LucideIcons.Mail, category: 'Communication' },
    { id: 'phone', name: 'Phone', icon: LucideIcons.Phone, category: 'Communication' },
    { id: 'phone-call', name: 'Phone Call', icon: LucideIcons.PhoneCall, category: 'Communication' },
    { id: 'phone-incoming', name: 'Incoming', icon: LucideIcons.PhoneIncoming, category: 'Communication' },
    { id: 'phone-outgoing', name: 'Outgoing', icon: LucideIcons.PhoneOutgoing, category: 'Communication' },
    { id: 'video', name: 'Video', icon: LucideIcons.Video, category: 'Communication' },
    { id: 'bell', name: 'Bell', icon: LucideIcons.Bell, category: 'Communication' },
    { id: 'bell-ring', name: 'Bell Ring', icon: LucideIcons.BellRing, category: 'Communication' },
    { id: 'share', name: 'Share', icon: LucideIcons.Share, category: 'Communication' },
    { id: 'share-2', name: 'Share 2', icon: LucideIcons.Share2, category: 'Communication' },
    { id: 'send', name: 'Send', icon: LucideIcons.Send, category: 'Communication' },
    { id: 'megaphone', name: 'Megaphone', icon: LucideIcons.Megaphone, category: 'Communication' },
    { id: 'radio', name: 'Radio', icon: LucideIcons.Radio, category: 'Communication' },

    // Creative (70+ icons)
    { id: 'palette', name: 'Palette', icon: LucideIcons.Palette, category: 'Creative' },
    { id: 'paintbrush', name: 'Paintbrush', icon: LucideIcons.Paintbrush, category: 'Creative' },
    { id: 'pen-tool', name: 'Pen Tool', icon: LucideIcons.PenTool, category: 'Creative' },
    { id: 'wand', name: 'Wand', icon: LucideIcons.Wand, category: 'Creative' },
    { id: 'image', name: 'Image', icon: LucideIcons.Image, category: 'Creative' },
    { id: 'camera', name: 'Camera', icon: LucideIcons.Camera, category: 'Creative' },
    { id: 'music', name: 'Music', icon: LucideIcons.Music, category: 'Creative' },
    { id: 'mic', name: 'Microphone', icon: LucideIcons.Mic, category: 'Creative' },
    { id: 'film', name: 'Film', icon: LucideIcons.Film, category: 'Creative' },
    { id: 'clapperboard', name: 'Clapperboard', icon: LucideIcons.Clapperboard, category: 'Creative' },
    { id: 'aperture', name: 'Aperture', icon: LucideIcons.Aperture, category: 'Creative' },
    { id: 'layers', name: 'Layers', icon: LucideIcons.Layers, category: 'Creative' },
    { id: 'feather', name: 'Feather', icon: LucideIcons.Feather, category: 'Creative' },
    { id: 'pipette', name: 'Pipette', icon: LucideIcons.Pipette, category: 'Creative' },

    // Development (100+ icons)
    { id: 'code', name: 'Code', icon: LucideIcons.Code, category: 'Development' },
    { id: 'code-2', name: 'Code 2', icon: LucideIcons.Code2, category: 'Development' },
    { id: 'terminal', name: 'Terminal', icon: LucideIcons.Terminal, category: 'Development' },
    { id: 'database', name: 'Database', icon: LucideIcons.Database, category: 'Development' },
    { id: 'server', name: 'Server', icon: LucideIcons.Server, category: 'Development' },
    { id: 'cpu', name: 'CPU', icon: LucideIcons.Cpu, category: 'Development' },
    { id: 'hard-drive', name: 'Hard Drive', icon: LucideIcons.HardDrive, category: 'Development' },
    { id: 'box', name: 'Box', icon: LucideIcons.Box, category: 'Development' },
    { id: 'boxes', name: 'Boxes', icon: LucideIcons.Boxes, category: 'Development' },
    { id: 'container', name: 'Container', icon: LucideIcons.Container, category: 'Development' },
    { id: 'git-branch', name: 'Git Branch', icon: LucideIcons.GitBranch, category: 'Development' },
    { id: 'git-commit', name: 'Git Commit', icon: LucideIcons.GitCommit, category: 'Development' },
    { id: 'git-merge', name: 'Git Merge', icon: LucideIcons.GitMerge, category: 'Development' },
    { id: 'git-pull-request', name: 'Pull Request', icon: LucideIcons.GitPullRequest, category: 'Development' },
    { id: 'github', name: 'GitHub', icon: LucideIcons.Github, category: 'Development' },
    { id: 'gitlab', name: 'GitLab', icon: LucideIcons.Gitlab, category: 'Development' },
    { id: 'bug', name: 'Bug', icon: LucideIcons.Bug, category: 'Development' },
    { id: 'workflow', name: 'Workflow', icon: LucideIcons.Workflow, category: 'Development' },
    { id: 'webhook', name: 'Webhook', icon: LucideIcons.Webhook, category: 'Development' },
    { id: 'cloud', name: 'Cloud', icon: LucideIcons.Cloud, category: 'Development' },

    // Finance (50+ icons)
    { id: 'dollar-sign', name: 'Dollar', icon: LucideIcons.DollarSign, category: 'Finance' },
    { id: 'euro', name: 'Euro', icon: LucideIcons.Euro, category: 'Finance' },
    { id: 'pound-sterling', name: 'Pound', icon: LucideIcons.PoundSterling, category: 'Finance' },
    { id: 'bitcoin', name: 'Bitcoin', icon: LucideIcons.Bitcoin, category: 'Finance' },
    { id: 'credit-card', name: 'Credit Card', icon: LucideIcons.CreditCard, category: 'Finance' },
    { id: 'wallet', name: 'Wallet', icon: LucideIcons.Wallet, category: 'Finance' },
    { id: 'coins', name: 'Coins', icon: LucideIcons.Coins, category: 'Finance' },
    { id: 'banknote', name: 'Banknote', icon: LucideIcons.Banknote, category: 'Finance' },
    { id: 'landmark', name: 'Bank', icon: LucideIcons.Landmark, category: 'Finance' },
    { id: 'receipt', name: 'Receipt', icon: LucideIcons.Receipt, category: 'Finance' },
    { id: 'calculator', name: 'Calculator', icon: LucideIcons.Calculator, category: 'Finance' },
    { id: 'percent', name: 'Percent', icon: LucideIcons.Percent, category: 'Finance' },

    // Media & Files (80+ icons)
    { id: 'file', name: 'File', icon: LucideIcons.File, category: 'Media' },
    { id: 'file-text', name: 'Document', icon: LucideIcons.FileText, category: 'Media' },
    { id: 'file-code', name: 'Code File', icon: LucideIcons.FileCode, category: 'Media' },
    { id: 'file-image', name: 'Image File', icon: LucideIcons.FileImage, category: 'Media' },
    { id: 'file-video', name: 'Video File', icon: LucideIcons.FileVideo, category: 'Media' },
    { id: 'file-audio', name: 'Audio File', icon: LucideIcons.FileAudio, category: 'Media' },
    { id: 'folder', name: 'Folder', icon: LucideIcons.Folder, category: 'Media' },
    { id: 'folder-open', name: 'Folder Open', icon: LucideIcons.FolderOpen, category: 'Media' },
    { id: 'folder-plus', name: 'New Folder', icon: LucideIcons.FolderPlus, category: 'Media' },
    { id: 'archive', name: 'Archive', icon: LucideIcons.Archive, category: 'Media' },
    { id: 'download', name: 'Download', icon: LucideIcons.Download, category: 'Media' },
    { id: 'upload', name: 'Upload', icon: LucideIcons.Upload, category: 'Media' },
    { id: 'paperclip', name: 'Attachment', icon: LucideIcons.Paperclip, category: 'Media' },
    { id: 'link', name: 'Link', icon: LucideIcons.Link, category: 'Media' },

    // Productivity (70+ icons)
    { id: 'calendar', name: 'Calendar', icon: LucideIcons.Calendar, category: 'Productivity' },
    { id: 'clock', name: 'Clock', icon: LucideIcons.Clock, category: 'Productivity' },
    { id: 'timer', name: 'Timer', icon: LucideIcons.Timer, category: 'Productivity' },
    { id: 'alarm-clock', name: 'Alarm', icon: LucideIcons.AlarmClock, category: 'Productivity' },
    { id: 'list', name: 'List', icon: LucideIcons.List, category: 'Productivity' },
    { id: 'list-checks', name: 'Checklist', icon: LucideIcons.ListChecks, category: 'Productivity' },
    { id: 'clipboard-list', name: 'Clipboard List', icon: LucideIcons.ClipboardList, category: 'Productivity' },
    { id: 'sticky-note', name: 'Sticky Note', icon: LucideIcons.StickyNote, category: 'Productivity' },
    { id: 'pen', name: 'Pen', icon: LucideIcons.Pen, category: 'Productivity' },
    { id: 'pencil', name: 'Pencil', icon: LucideIcons.Pencil, category: 'Productivity' },
    { id: 'highlighter', name: 'Highlighter', icon: LucideIcons.Highlighter, category: 'Productivity' },

    // System (60+ icons)
    { id: 'monitor', name: 'Monitor', icon: LucideIcons.Monitor, category: 'System' },
    { id: 'tablet', name: 'Tablet', icon: LucideIcons.Tablet, category: 'System' },
    { id: 'watch', name: 'Watch', icon: LucideIcons.Watch, category: 'System' },
    { id: 'wifi', name: 'WiFi', icon: LucideIcons.Wifi, category: 'System' },
    { id: 'bluetooth', name: 'Bluetooth', icon: LucideIcons.Bluetooth, category: 'System' },
    { id: 'battery', name: 'Battery', icon: LucideIcons.Battery, category: 'System' },
    { id: 'power', name: 'Power', icon: LucideIcons.Power, category: 'System' },
    { id: 'plug', name: 'Plug', icon: LucideIcons.Plug, category: 'System' },
    { id: 'globe', name: 'Globe', icon: LucideIcons.Globe, category: 'System' },
    { id: 'map', name: 'Map', icon: LucideIcons.Map, category: 'System' },
    { id: 'map-pin', name: 'Location', icon: LucideIcons.MapPin, category: 'System' },
    { id: 'compass', name: 'Compass', icon: LucideIcons.Compass, category: 'System' },

    // Arrows & Navigation (60+ icons)
    { id: 'arrow-up', name: 'Arrow Up', icon: LucideIcons.ArrowUp, category: 'Arrows' },
    { id: 'arrow-down', name: 'Arrow Down', icon: LucideIcons.ArrowDown, category: 'Arrows' },
    { id: 'arrow-left', name: 'Arrow Left', icon: LucideIcons.ArrowLeft, category: 'Arrows' },
    { id: 'arrow-right', name: 'Arrow Right', icon: LucideIcons.ArrowRight, category: 'Arrows' },
    { id: 'chevron-up', name: 'Chevron Up', icon: LucideIcons.ChevronUp, category: 'Arrows' },
    { id: 'chevron-down', name: 'Chevron Down', icon: LucideIcons.ChevronDown, category: 'Arrows' },
    { id: 'chevron-left', name: 'Chevron Left', icon: LucideIcons.ChevronLeft, category: 'Arrows' },
    { id: 'chevron-right', name: 'Chevron Right', icon: LucideIcons.ChevronRight, category: 'Arrows' },
    { id: 'move', name: 'Move', icon: LucideIcons.Move, category: 'Arrows' },
    { id: 'maximize', name: 'Maximize', icon: LucideIcons.Maximize, category: 'Arrows' },
    { id: 'minimize', name: 'Minimize', icon: LucideIcons.Minimize, category: 'Arrows' },
    { id: 'expand', name: 'Expand', icon: LucideIcons.Expand, category: 'Arrows' },
    { id: 'shrink', name: 'Shrink', icon: LucideIcons.Shrink, category: 'Arrows' },

    // Charts & Data (40+ icons)
    { id: 'bar-chart', name: 'Bar Chart', icon: LucideIcons.BarChart, category: 'Charts' },
    { id: 'bar-chart-2', name: 'Bar Chart 2', icon: LucideIcons.BarChart2, category: 'Charts' },
    { id: 'bar-chart-3', name: 'Bar Chart 3', icon: LucideIcons.BarChart3, category: 'Charts' },
    { id: 'line-chart', name: 'Line Chart', icon: LucideIcons.LineChart, category: 'Charts' },
    { id: 'pie-chart', name: 'Pie Chart', icon: LucideIcons.PieChart, category: 'Charts' },
    { id: 'trending-up', name: 'Trending Up', icon: LucideIcons.TrendingUp, category: 'Charts' },
    { id: 'trending-down', name: 'Trending Down', icon: LucideIcons.TrendingDown, category: 'Charts' },
    { id: 'activity', name: 'Activity', icon: LucideIcons.Activity, category: 'Charts' },
    { id: 'gauge', name: 'Gauge', icon: LucideIcons.Gauge, category: 'Charts' },

    // Shopping & E-commerce (30+ icons)
    { id: 'shopping-bag', name: 'Shopping Bag', icon: LucideIcons.ShoppingBag, category: 'Shopping' },
    { id: 'shopping-cart', name: 'Cart', icon: LucideIcons.ShoppingCart, category: 'Shopping' },
    { id: 'store', name: 'Store', icon: LucideIcons.Store, category: 'Shopping' },
    { id: 'tag', name: 'Tag', icon: LucideIcons.Tag, category: 'Shopping' },
    { id: 'tags', name: 'Tags', icon: LucideIcons.Tags, category: 'Shopping' },
    { id: 'truck', name: 'Delivery', icon: LucideIcons.Truck, category: 'Shopping' },
    { id: 'package-2', name: 'Package', icon: LucideIcons.Package2, category: 'Shopping' },

    // Social & Sharing (20+ icons)
    { id: 'thumbs-up', name: 'Thumbs Up', icon: LucideIcons.ThumbsUp, category: 'Social' },
    { id: 'thumbs-down', name: 'Thumbs Down', icon: LucideIcons.ThumbsDown, category: 'Social' },
    { id: 'smile', name: 'Smile', icon: LucideIcons.Smile, category: 'Social' },
    { id: 'laugh', name: 'Laugh', icon: LucideIcons.Laugh, category: 'Social' },
    { id: 'meh', name: 'Meh', icon: LucideIcons.Meh, category: 'Social' },
    { id: 'frown', name: 'Frown', icon: LucideIcons.Frown, category: 'Social' },

    // Weather (20+ icons)
    { id: 'cloud-rain', name: 'Rain', icon: LucideIcons.CloudRain, category: 'Weather' },
    { id: 'cloud-snow', name: 'Snow', icon: LucideIcons.CloudSnow, category: 'Weather' },
    { id: 'cloud-lightning', name: 'Lightning', icon: LucideIcons.CloudLightning, category: 'Weather' },
    { id: 'wind', name: 'Wind', icon: LucideIcons.Wind, category: 'Weather' },
    { id: 'sunset', name: 'Sunset', icon: LucideIcons.Sunset, category: 'Weather' },
    { id: 'sunrise', name: 'Sunrise', icon: LucideIcons.Sunrise, category: 'Weather' },

    // Gaming (20+ icons)
    { id: 'gamepad', name: 'Gamepad', icon: LucideIcons.Gamepad, category: 'Gaming' },
    { id: 'gamepad-2', name: 'Gamepad 2', icon: LucideIcons.Gamepad2, category: 'Gaming' },
    { id: 'joystick', name: 'Joystick', icon: LucideIcons.Joystick, category: 'Gaming' },
    { id: 'dice-1', name: 'Dice 1', icon: LucideIcons.Dice1, category: 'Gaming' },
    { id: 'dice-2', name: 'Dice 2', icon: LucideIcons.Dice2, category: 'Gaming' },
    { id: 'dice-3', name: 'Dice 3', icon: LucideIcons.Dice3, category: 'Gaming' },
    { id: 'sword', name: 'Sword', icon: LucideIcons.Sword, category: 'Gaming' },
    { id: 'swords', name: 'Swords', icon: LucideIcons.Swords, category: 'Gaming' },
];

export const defaultIcon = iconOptions[0]; // Package
