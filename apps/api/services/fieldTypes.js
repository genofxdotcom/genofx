/**
 * Field Type Registry
 * Centralized validation and formatting for all Data Store field types
 */

const fieldTypes = {
    text: {
        validate: (value) => typeof value === 'string',
        format: (value) => String(value).trim(),
        default: ''
    },

    number: {
        validate: (value) => !isNaN(parseFloat(value)),
        format: (value) => parseFloat(value),
        default: 0
    },

    boolean: {
        validate: (value) => typeof value === 'boolean',
        format: (value) => Boolean(value),
        default: false
    },

    date: {
        validate: (value) => {
            if (typeof value === 'string' || value instanceof Date) {
                return !isNaN(Date.parse(value));
            }
            return false;
        },
        format: (value) => new Date(value).toISOString(),
        default: () => new Date().toISOString()
    },

    email: {
        validate: (value) => {
            if (typeof value !== 'string') return false;
            return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
        },
        format: (value) => String(value).toLowerCase().trim(),
        default: ''
    },

    url: {
        validate: (value) => {
            if (typeof value !== 'string') return false;
            try {
                new URL(value);
                return true;
            } catch {
                return false;
            }
        },
        format: (value) => String(value).trim(),
        default: ''
    },

    select: {
        validate: (value, fieldDef) => {
            if (!fieldDef.options || !Array.isArray(fieldDef.options)) {
                throw new Error('Select field must have options array');
            }
            // Options can be strings or objects with value property
            const optionValues = fieldDef.options.map(opt =>
                typeof opt === 'string' ? opt : opt.value
            );
            return optionValues.includes(value);
        },
        format: (value) => String(value),
        default: (fieldDef) => {
            if (fieldDef.options && fieldDef.options.length > 0) {
                const firstOption = fieldDef.options[0];
                return typeof firstOption === 'string' ? firstOption : firstOption.value;
            }
            return null;
        }
    },

    multiselect: {
        validate: (value, fieldDef) => {
            if (!Array.isArray(value)) return false;
            if (!fieldDef.options || !Array.isArray(fieldDef.options)) {
                throw new Error('Multi-select field must have options array');
            }
            const optionValues = fieldDef.options.map(opt =>
                typeof opt === 'string' ? opt : opt.value
            );
            return value.every(v => optionValues.includes(v));
        },
        format: (value) => Array.isArray(value) ? value : [value],
        default: []
    },

    json: {
        validate: (value) => {
            if (typeof value === 'object') return true;
            if (typeof value === 'string') {
                try {
                    JSON.parse(value);
                    return true;
                } catch {
                    return false;
                }
            }
            return false;
        },
        format: (value) => {
            if (typeof value === 'string') {
                return JSON.parse(value);
            }
            return value;
        },
        default: {}
    }
};

/**
 * Validate a single field value
 * @param {any} value - The value to validate
 * @param {Object} field - Field definition with type, name, required, etc.
 * @returns {any} - Formatted value
 * @throws {Error} - If validation fails
 */
exports.validateField = (value, field) => {
    const typeHandler = fieldTypes[field.type];

    if (!typeHandler) {
        throw new Error(`Unknown field type: ${field.type}`);
    }

    // Handle null/undefined/empty values
    const isEmpty = value === null || value === undefined || value === '';

    // Required check
    if (field.required && isEmpty) {
        throw new Error(`Field "${field.name}" is required`);
    }

    // If empty and not required, return default
    if (isEmpty) {
        const defaultValue = typeHandler.default;
        return typeof defaultValue === 'function' ? defaultValue(field) : defaultValue;
    }

    // Type validation
    if (!typeHandler.validate(value, field)) {
        throw new Error(`Invalid value for field "${field.name}" (type: ${field.type})`);
    }

    // Format the value
    return typeHandler.format(value, field);
};

/**
 * Validate an entire row of data against a table schema
 * @param {Object} data - Row data
 * @param {Array} fields - Array of field definitions
 * @returns {Object} - Validated and formatted data
 */
exports.validateRow = (data, fields) => {
    const validatedData = {};
    const errors = [];

    for (const field of fields) {
        try {
            const value = data[field.name];
            validatedData[field.name] = exports.validateField(value, field);
        } catch (error) {
            errors.push({
                field: field.name,
                message: error.message
            });
        }
    }

    if (errors.length > 0) {
        const error = new Error('Validation failed');
        error.validationErrors = errors;
        throw error;
    }

    return validatedData;
};

/**
 * Get the default value for a field
 */
exports.getDefaultValue = (field) => {
    const typeHandler = fieldTypes[field.type];
    if (!typeHandler) return null;

    const defaultValue = typeHandler.default;
    return typeof defaultValue === 'function' ? defaultValue(field) : defaultValue;
};

module.exports.fieldTypes = fieldTypes;
