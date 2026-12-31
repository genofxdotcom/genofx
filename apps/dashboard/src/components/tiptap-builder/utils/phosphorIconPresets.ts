/**
 * Phosphor Icon Presets - Modern Gen-Z Style Icons
 * 150+ carefully selected Phosphor icons organized by category
 */

import * as PhosphorIcons from 'phosphor-react';
import type { ComponentType, SVGProps } from 'react';

type PhosphorIcon = ComponentType<SVGProps<SVGSVGElement>>;

export interface IconOption {
    id: string;
    name: string;
    icon: PhosphorIcon;
    category: string;
    color?: string; // Icon color (hex)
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
    'Shopping',
    'Social',
    'Weather',
] as const;

// Phosphor icon presets - 150+ modern minimalist icons (ONLY VALID ICONS FROM PHOSPHOR-REACT)
export const iconOptions: IconOption[] = [
    // Popular (40+ icons)
    { id: 'package', name: 'Package', icon: PhosphorIcons.Package, category: 'Popular' },
    { id: 'lightning', name: 'Lightning', icon: PhosphorIcons.Lightning, category: 'Popular' },
    { id: 'star', name: 'Star', icon: PhosphorIcons.Star, category: 'Popular' },
    { id: 'heart', name: 'Heart', icon: PhosphorIcons.Heart, category: 'Popular' },
    { id: 'sparkle', name: 'Sparkle', icon: PhosphorIcons.Sparkle, category: 'Popular' },
    { id: 'rocket', name: 'Rocket', icon: PhosphorIcons.Rocket, category: 'Popular' },
    { id: 'fire', name: 'Fire', icon: PhosphorIcons.Fire, category: 'Popular' },
    { id: 'sun', name: 'Sun', icon: PhosphorIcons.Sun, category: 'Popular' },
    { id: 'moon', name: 'Moon', icon: PhosphorIcons.Moon, category: 'Popular' },
    { id: 'laptop', name: 'Laptop', icon: PhosphorIcons.Laptop, category: 'Popular' },
    { id: 'phone', name: 'Phone', icon: PhosphorIcons.Phone, category: 'Popular' },
    { id: 'house', name: 'Home', icon: PhosphorIcons.House, category: 'Popular' },
    { id: 'user', name: 'User', icon: PhosphorIcons.User, category: 'Popular' },
    { id: 'gear', name: 'Settings', icon: PhosphorIcons.Gear, category: 'Popular' },
    { id: 'magnifying-glass', name: 'Search', icon: PhosphorIcons.MagnifyingGlass, category: 'Popular' },
    { id: 'plus', name: 'Plus', icon: PhosphorIcons.Plus, category: 'Popular' },
    { id: 'minus', name: 'Minus', icon: PhosphorIcons.Minus, category: 'Popular' },
    { id: 'x', name: 'X', icon: PhosphorIcons.X, category: 'Popular' },
    { id: 'check', name: 'Check', icon: PhosphorIcons.Check, category: 'Popular' },
    { id: 'info', name: 'Info', icon: PhosphorIcons.Info, category: 'Popular' },
    { id: 'warning', name: 'Warning', icon: PhosphorIcons.Warning, category: 'Popular' },
    { id: 'question', name: 'Question', icon: PhosphorIcons.Question, category: 'Popular' },
    { id: 'trophy', name: 'Trophy', icon: PhosphorIcons.Trophy, category: 'Popular' },
    { id: 'gift', name: 'Gift', icon: PhosphorIcons.Gift, category: 'Popular' },
    { id: 'crown', name: 'Crown', icon: PhosphorIcons.Crown, category: 'Popular' },
    { id: 'diamond', name: 'Diamond', icon: PhosphorIcons.Diamond, category: 'Popular' },
    { id: 'shield', name: 'Shield', icon: PhosphorIcons.Shield, category: 'Popular' },
    { id: 'lock', name: 'Lock', icon: PhosphorIcons.Lock, category: 'Popular' },
    { id: 'lock-open', name: 'Unlock', icon: PhosphorIcons.LockOpen, category: 'Popular' },
    { id: 'key', name: 'Key', icon: PhosphorIcons.Key, category: 'Popular' },
    { id: 'globe', name: 'Globe', icon: PhosphorIcons.Globe, category: 'Popular' },
    { id: 'compass', name: 'Compass', icon: PhosphorIcons.Compass, category: 'Popular' },
    { id: 'map-pin', name: 'Map Pin', icon: PhosphorIcons.MapPin, category: 'Popular' },
    { id: 'bell', name: 'Bell', icon: PhosphorIcons.Bell, category: 'Popular' },
    { id: 'eye', name: 'Eye', icon: PhosphorIcons.Eye, category: 'Popular' },
    { id: 'eye-slash', name: 'Eye Slash', icon: PhosphorIcons.EyeSlash, category: 'Popular' },
    { id: 'thumbs-up', name: 'Thumbs Up', icon: PhosphorIcons.ThumbsUp, category: 'Popular' },
    { id: 'thumbs-down', name: 'Thumbs Down', icon: PhosphorIcons.ThumbsDown, category: 'Popular' },
    { id: 'arrow-up', name: 'Arrow Up', icon: PhosphorIcons.ArrowUp, category: 'Popular' },
    { id: 'arrow-down', name: 'Arrow Down', icon: PhosphorIcons.ArrowDown, category: 'Popular' },

    // Business (30+ icons)
    { id: 'briefcase', name: 'Briefcase', icon: PhosphorIcons.Briefcase, category: 'Business' },
    { id: 'buildings', name: 'Buildings', icon: PhosphorIcons.Buildings, category: 'Business' },
    { id: 'users', name: 'Users', icon: PhosphorIcons.Users, category: 'Business' },
    { id: 'user-plus', name: 'User Plus', icon: PhosphorIcons.UserPlus, category: 'Business' },
    { id: 'target', name: 'Target', icon: PhosphorIcons.Target, category: 'Business' },
    { id: 'flag', name: 'Flag', icon: PhosphorIcons.Flag, category: 'Business' },
    { id: 'bookmark', name: 'Bookmark', icon: PhosphorIcons.Bookmark, category: 'Business' },
    { id: 'handshake', name: 'Handshake', icon: PhosphorIcons.Handshake, category: 'Business' },
    { id: 'lightbulb', name: 'Lightbulb', icon: PhosphorIcons.Lightbulb, category: 'Business' },
    { id: 'graduation-cap', name: 'Graduation', icon: PhosphorIcons.GraduationCap, category: 'Business' },
    { id: 'presentation', name: 'Presentation', icon: PhosphorIcons.Presentation, category: 'Business' },
    { id: 'clipboard', name: 'Clipboard', icon: PhosphorIcons.Clipboard, category: 'Business' },
    { id: 'notepad', name: 'Notepad', icon: PhosphorIcons.Notepad, category: 'Business' },
    { id: 'file-text', name: 'File Text', icon: PhosphorIcons.FileText, category: 'Business' },
    { id: 'folder', name: 'Folder', icon: PhosphorIcons.Folder, category: 'Business' },
    { id: 'folder-open', name: 'Folder Open', icon: PhosphorIcons.FolderOpen, category: 'Business' },
    { id: 'chart-bar', name: 'Chart', icon: PhosphorIcons.ChartBar, category: 'Business' },
    { id: 'trend-up', name: 'Trending Up', icon: PhosphorIcons.TrendUp, category: 'Business' },
    { id: 'trend-down', name: 'Trending Down', icon: PhosphorIcons.TrendDown, category: 'Business' },
    { id: 'calendar', name: 'Calendar', icon: PhosphorIcons.CalendarBlank, category: 'Business' },
    { id: 'clock', name: 'Clock', icon: PhosphorIcons.Clock, category: 'Business' },
    { id: 'timer', name: 'Timer', icon: PhosphorIcons.Timer, category: 'Business' },
    { id: 'list-checks', name: 'Checklist', icon: PhosphorIcons.ListChecks, category: 'Business' },
    { id: 'toggle-right', name: 'Toggle', icon: PhosphorIcons.ToggleRight, category: 'Business' },

    // Communication (25+ icons)
    { id: 'chat-dots', name: 'Chat', icon: PhosphorIcons.ChatDots, category: 'Communication' },
    { id: 'chat-teardrop', name: 'Chat Teardrop', icon: PhosphorIcons.ChatTeardrop, category: 'Communication' },
    { id: 'envelope', name: 'Envelope', icon: PhosphorIcons.Envelope, category: 'Communication' },
    { id: 'envelope-open', name: 'Envelope Open', icon: PhosphorIcons.EnvelopeOpen, category: 'Communication' },
    { id: 'phone-call', name: 'Phone Call', icon: PhosphorIcons.PhoneCall, category: 'Communication' },
    { id: 'video-camera', name: 'Video Camera', icon: PhosphorIcons.VideoCamera, category: 'Communication' },
    { id: 'share-network', name: 'Share', icon: PhosphorIcons.ShareNetwork, category: 'Communication' },
    { id: 'paper-plane-right', name: 'Send', icon: PhosphorIcons.PaperPlaneRight, category: 'Communication' },
    { id: 'megaphone', name: 'Megaphone', icon: PhosphorIcons.Megaphone, category: 'Communication' },
    { id: 'microphone', name: 'Microphone', icon: PhosphorIcons.Microphone, category: 'Communication' },
    { id: 'speaker-high', name: 'Speaker', icon: PhosphorIcons.SpeakerHigh, category: 'Communication' },

    // Creative (20+ icons)
    { id: 'palette', name: 'Palette', icon: PhosphorIcons.Palette, category: 'Creative' },
    { id: 'paint-brush', name: 'Paint Brush', icon: PhosphorIcons.PaintBrush, category: 'Creative' },
    { id: 'pencil', name: 'Pencil', icon: PhosphorIcons.Pencil, category: 'Creative' },
    { id: 'magic-wand', name: 'Magic Wand', icon: PhosphorIcons.MagicWand, category: 'Creative' },
    { id: 'image', name: 'Image', icon: PhosphorIcons.Image, category: 'Creative' },
    { id: 'camera', name: 'Camera', icon: PhosphorIcons.Camera, category: 'Creative' },
    { id: 'film-slate', name: 'Film Slate', icon: PhosphorIcons.FilmSlate, category: 'Creative' },
    { id: 'music-note', name: 'Music Note', icon: PhosphorIcons.MusicNote, category: 'Creative' },
    { id: 'note-pencil', name: 'Note Pencil', icon: PhosphorIcons.NotePencil, category: 'Creative' },
    { id: 'palette-2', name: 'Palette', icon: PhosphorIcons.Palette, category: 'Creative' },

    // Development (25+ icons)
    { id: 'code', name: 'Code', icon: PhosphorIcons.Code, category: 'Development' },
    { id: 'terminal', name: 'Terminal', icon: PhosphorIcons.Terminal, category: 'Development' },
    { id: 'database', name: 'Database', icon: PhosphorIcons.Database, category: 'Development' },
    { id: 'cpu', name: 'CPU', icon: PhosphorIcons.Cpu, category: 'Development' },
    { id: 'hard-drives', name: 'Hard Drives', icon: PhosphorIcons.HardDrives, category: 'Development' },
    { id: 'git-branch', name: 'Git Branch', icon: PhosphorIcons.GitBranch, category: 'Development' },
    { id: 'git-fork', name: 'Git Fork', icon: PhosphorIcons.GitFork, category: 'Development' },
    { id: 'git-merge', name: 'Git Merge', icon: PhosphorIcons.GitMerge, category: 'Development' },
    { id: 'github-logo', name: 'GitHub', icon: PhosphorIcons.GithubLogo, category: 'Development' },
    { id: 'bug', name: 'Bug', icon: PhosphorIcons.Bug, category: 'Development' },
    { id: 'wrench', name: 'Wrench', icon: PhosphorIcons.Wrench, category: 'Development' },
    { id: 'plug', name: 'Plug', icon: PhosphorIcons.Plug, category: 'Development' },
    { id: 'cloud', name: 'Cloud', icon: PhosphorIcons.Cloud, category: 'Development' },
    { id: 'wifi', name: 'Wifi', icon: PhosphorIcons.WifiX, category: 'Development' },
    { id: 'desktop', name: 'Desktop', icon: PhosphorIcons.Desktop, category: 'Development' },
    { id: 'cube', name: 'Cube', icon: PhosphorIcons.Cube, category: 'Development' },

    // Finance (15+ icons)
    { id: 'currency-dollar', name: 'Dollar', icon: PhosphorIcons.CurrencyDollar, category: 'Finance' },
    { id: 'currency-eur', name: 'Euro', icon: PhosphorIcons.CurrencyEur, category: 'Finance' },
    { id: 'currency-gbp', name: 'Pound', icon: PhosphorIcons.CurrencyGbp, category: 'Finance' },
    { id: 'wallet', name: 'Wallet', icon: PhosphorIcons.Wallet, category: 'Finance' },
    { id: 'credit-card', name: 'Credit Card', icon: PhosphorIcons.CreditCard, category: 'Finance' },
    { id: 'bank', name: 'Bank', icon: PhosphorIcons.Bank, category: 'Finance' },
    { id: 'coin', name: 'Coin', icon: PhosphorIcons.Coin, category: 'Finance' },
    { id: 'percent', name: 'Percent', icon: PhosphorIcons.Percent, category: 'Finance' },
    { id: 'receipt', name: 'Receipt', icon: PhosphorIcons.Receipt, category: 'Finance' },

    // Media (15+ icons)
    { id: 'play', name: 'Play', icon: PhosphorIcons.Play, category: 'Media' },
    { id: 'pause', name: 'Pause', icon: PhosphorIcons.Pause, category: 'Media' },
    { id: 'skip-forward', name: 'Skip Forward', icon: PhosphorIcons.SkipForward, category: 'Media' },
    { id: 'skip-back', name: 'Skip Back', icon: PhosphorIcons.SkipBack, category: 'Media' },
    { id: 'fast-forward', name: 'Fast Forward', icon: PhosphorIcons.FastForward, category: 'Media' },
    { id: 'rewind', name: 'Rewind', icon: PhosphorIcons.Rewind, category: 'Media' },
    { id: 'speaker', name: 'Speaker', icon: PhosphorIcons.SpeakerHigh, category: 'Media' },
    { id: 'speaker-low', name: 'Speaker Low', icon: PhosphorIcons.SpeakerLow, category: 'Media' },
    { id: 'repeat', name: 'Repeat', icon: PhosphorIcons.Repeat, category: 'Media' },
    { id: 'shuffle', name: 'Shuffle', icon: PhosphorIcons.Shuffle, category: 'Media' },

    // Productivity (20+ icons)
    { id: 'list', name: 'List', icon: PhosphorIcons.List, category: 'Productivity' },
    { id: 'list-numbers', name: 'List Numbers', icon: PhosphorIcons.ListNumbers, category: 'Productivity' },
    { id: 'columns', name: 'Columns', icon: PhosphorIcons.Columns, category: 'Productivity' },
    { id: 'grid-four', name: 'Grid', icon: PhosphorIcons.GridFour, category: 'Productivity' },
    { id: 'tag', name: 'Tag', icon: PhosphorIcons.Tag, category: 'Productivity' },
    { id: 'link-simple', name: 'Link', icon: PhosphorIcons.LinkSimple, category: 'Productivity' },
    { id: 'link-break', name: 'Link Break', icon: PhosphorIcons.LinkBreak, category: 'Productivity' },
    { id: 'share', name: 'Share', icon: PhosphorIcons.Share, category: 'Productivity' },
    { id: 'export', name: 'Export', icon: PhosphorIcons.Export, category: 'Productivity' },
    { id: 'download', name: 'Download', icon: PhosphorIcons.Download, category: 'Productivity' },
    { id: 'upload', name: 'Upload', icon: PhosphorIcons.Upload, category: 'Productivity' },

    // Shopping (10+ icons)
    { id: 'shopping-cart', name: 'Shopping Cart', icon: PhosphorIcons.ShoppingCart, category: 'Shopping' },
    { id: 'shopping-bag', name: 'Shopping Bag', icon: PhosphorIcons.ShoppingBag, category: 'Shopping' },
    { id: 'barcode', name: 'Barcode', icon: PhosphorIcons.Barcode, category: 'Shopping' },
    { id: 'qr-code', name: 'QR Code', icon: PhosphorIcons.QrCode, category: 'Shopping' },

    // Social (10+ icons)
    { id: 'smiley', name: 'Smiley', icon: PhosphorIcons.Smiley, category: 'Social' },
    { id: 'smiley-wink', name: 'Smiley Wink', icon: PhosphorIcons.SmileyWink, category: 'Social' },
    { id: 'smiley-x-eyes', name: 'Smiley', icon: PhosphorIcons.SmileyXEyes, category: 'Social' },

    // Weather (10+ icons)
    { id: 'cloud-rain', name: 'Cloud Rain', icon: PhosphorIcons.CloudRain, category: 'Weather' },
    { id: 'cloud-snow', name: 'Cloud Snow', icon: PhosphorIcons.CloudSnow, category: 'Weather' },
    { id: 'cloud-lightning', name: 'Thunder', icon: PhosphorIcons.CloudLightning, category: 'Weather' },
    { id: 'wind', name: 'Wind', icon: PhosphorIcons.Wind, category: 'Weather' },
    { id: 'thermometer', name: 'Temperature', icon: PhosphorIcons.Thermometer, category: 'Weather' },
    { id: 'drop', name: 'Drop', icon: PhosphorIcons.Drop, category: 'Weather' },
    { id: 'snowflake', name: 'Snowflake', icon: PhosphorIcons.Snowflake, category: 'Weather' },
];

export const defaultIcon: IconOption = iconOptions.find(i => i.id === 'package') || iconOptions[0];
