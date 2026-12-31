// Input validation utilities for database fields
// Prevents invalid data entry and sanitizes user input

export interface ValidationResult {
    isValid: boolean;
    error?: string;
}

export const validators = {
    email: (value: string): ValidationResult => {
        if (!value) return { isValid: true }; // Empty is valid (optional fields)
        const regex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        return {
            isValid: regex.test(value),
            error: regex.test(value) ? undefined : 'Invalid email format'
        };
    },

    url: (value: string): ValidationResult => {
        if (!value) return { isValid: true };
        const regex = /^https?:\/\/.+\..+$/;
        return {
            isValid: regex.test(value),
            error: regex.test(value) ? undefined : 'URL must start with http:// or https://'
        };
    },

    phone: (value: string): ValidationResult => {
        if (!value) return { isValid: true };
        const regex = /^[0-9\s\-\(\)\+]+$/;
        const digitsOnly = value.replace(/[^0-9]/g, '');
        const hasEnoughDigits = digitsOnly.length >= 7;
        const hasValidChars = regex.test(value);

        return {
            isValid: hasValidChars && hasEnoughDigits,
            error: !hasValidChars ? 'Invalid characters in phone number' :
                !hasEnoughDigits ? 'Phone number too short (minimum 7 digits)' : undefined
        };
    },

    number: (value: string): ValidationResult => {
        if (!value) return { isValid: true };
        const regex = /^-?\d*\.?\d*$/;
        return {
            isValid: regex.test(value),
            error: regex.test(value) ? undefined : 'Must be a valid number'
        };
    },

    currency: (value: string): ValidationResult => {
        if (!value) return { isValid: true };
        const regex = /^\d*\.?\d{0,2}$/;
        return {
            isValid: regex.test(value),
            error: regex.test(value) ? undefined : 'Invalid currency format (max 2 decimals)'
        };
    },

    rating: (value: number): ValidationResult => {
        const isValid = Number.isInteger(value) && value >= 1 && value <= 5;
        return {
            isValid,
            error: isValid ? undefined : 'Rating must be between 1 and 5'
        };
    },

    date: (value: string): ValidationResult => {
        if (!value) return { isValid: true };
        const date = new Date(value);
        const isValid = !isNaN(date.getTime());
        return {
            isValid,
            error: isValid ? undefined : 'Invalid date'
        };
    },

    // New constraint validators
    required: (value: any): ValidationResult => {
        if (value === null || value === undefined || value === '') return { isValid: false, error: 'This field is required' };
        if (Array.isArray(value) && value.length === 0) return { isValid: false, error: 'This field is required' };
        return { isValid: true };
    },

    min: (value: any, min: number): ValidationResult => {
        if (value === undefined || value === '' || value === null) return { isValid: true };
        const num = parseFloat(value);
        if (isNaN(num)) return { isValid: true }; // Let number validator handle type
        return { isValid: num >= min, error: `Value must be at least ${min}` };
    },

    max: (value: any, max: number): ValidationResult => {
        if (value === undefined || value === '' || value === null) return { isValid: true };
        const num = parseFloat(value);
        if (isNaN(num)) return { isValid: true };
        return { isValid: num <= max, error: `Value must be at most ${max}` };
    },

    maxLength: (value: any, max: number): ValidationResult => {
        if (!value) return { isValid: true };
        return { isValid: String(value).length <= max, error: `Maximum ${max} characters allowed` };
    },

    fileSize: (value: any, maxBytes: number): ValidationResult => {
        if (!value || !Array.isArray(value)) return { isValid: true };
        // Assuming value is array of { size: number, name: string }
        const oversize = value.find((f: any) => f.size > maxBytes);
        const maxMB = Math.round(maxBytes / (1024 * 1024));
        return {
            isValid: !oversize,
            error: oversize ? `File "${oversize.name}" exceeds limit of ${maxMB}MB` : undefined
        };
    }
};

// Sanitize input by removing invalid characters
export const sanitizers = {
    phone: (value: string): string => {
        // Allow only digits, spaces, dashes, parentheses, and plus
        return value.replace(/[^0-9\s\-\(\)\+]/g, '');
    },

    number: (value: string): string => {
        // Allow only digits, decimal point, and minus sign
        return value.replace(/[^0-9\.\-]/g, '');
    },

    currency: (value: string): string => {
        // Allow only digits and decimal point
        let sanitized = value.replace(/[^0-9\.]/g, '');

        // Ensure only one decimal point
        const parts = sanitized.split('.');
        if (parts.length > 2) {
            sanitized = parts[0] + '.' + parts.slice(1).join('');
        }

        // Limit to 2 decimal places
        if (parts.length === 2 && parts[1].length > 2) {
            sanitized = parts[0] + '.' + parts[1].substring(0, 2);
        }

        return sanitized;
    },

    email: (value: string): string => {
        // Remove spaces
        return value.replace(/\s/g, '');
    },

    url: (value: string): string => {
        // Remove spaces
        return value.trim();
    }
};

// Format values for display
const formatters = {
    currency: (value: string | number): string => {
        if (!value) return '';
        const num = typeof value === 'string' ? parseFloat(value) : value;
        if (isNaN(num)) return '';
        return new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: 'USD',
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        }).format(num);
    },

    phone: (value: string, countryCode?: string): string => {
        if (!value) return '';
        const digitsOnly = value.replace(/[^0-9]/g, '');

        // US format: (555) 123-4567
        if (digitsOnly.length === 10) {
            return `(${digitsOnly.slice(0, 3)}) ${digitsOnly.slice(3, 6)}-${digitsOnly.slice(6)}`;
        }

        // International: show with country code
        return value;
    },

    date: (value: string | Date): string => {
        if (!value) return '';
        const date = typeof value === 'string' ? new Date(value) : value;
        if (isNaN(date.getTime())) return '';

        return new Intl.DateTimeFormat('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric'
        }).format(date);
    }
};
