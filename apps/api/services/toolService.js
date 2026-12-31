/**
 * Tool Service
 * Registry and executor for AI Agent tools.
 */

const axios = require('axios'); // Assuming axios is available, otherwise use fetch

const TOOLS = {
    calculator: {
        name: 'calculator',
        description: 'Useful for performing mathematical calculations. Input should be a math expression string.',
        execute: async (input) => {
            const { log } = require('../utils/logger');
            try {
                // Strict validation - only allow numeric operations
                if (!/^[0-9+\-*/().\s]*$/.test(input)) {
                    log.warn('Calculator input rejected - invalid characters', { input });
                    throw new Error("Invalid characters in math expression");
                }
                
                // Use strict mode and limit to 100 chars
                if (input.length > 100) {
                    throw new Error("Expression too long (max 100 characters)");
                }
                
                // eslint-disable-next-line no-new-func
                const result = new Function(`'use strict'; return ${input}`)();
                log.debug('Calculator evaluation successful', { input, result });
                return result;
            } catch (e) {
                log.error('Calculator evaluation failed', { input, error: e.message });
                return `Error evaluating expression: ${e.message}`;
            }
        },
        schema: {
            type: "string",
            description: "Mathematical expression to evaluate (e.g., '2 + 2 * 5')"
        }
    },
    web_search: {
        name: 'web_search',
        description: 'Search the internet for current information.',
        execute: async (query) => {
            // Mock implementation if no API key
            console.log(`[Tool:WebSearch] Searching for: ${query}`);
            return `[Mock Results] Found 3 results for "${query}": 
             1. Genofx Documentation - Automation Builder V2 released.
             2. AI Agents Guide - How to build ReAct agents.
             3. Weather in San Francisco - Sunny, 22°C.`;
        },
        schema: { type: "string", description: "Search query" }
    },
    system_time: {
        name: 'system_time',
        description: 'Get the current server time.',
        execute: async () => new Date().toISOString(),
        schema: { type: "void" }
    }
};

/**
 * Get tool definitions formatted for LLM function calling (OpenAI format)
 * @param {string[]} toolNames - List of tools to include
 */
function getToolDefinitions(toolNames) {
    const definitions = [];

    // Always include requested tools
    (toolNames || []).forEach(name => {
        const tool = TOOLS[name];
        if (tool) {
            definitions.push({
                type: 'function',
                function: {
                    name: tool.name,
                    description: tool.description,
                    parameters: {
                        type: "object",
                        properties: {
                            input: tool.schema
                        },
                        required: ["input"]
                    }
                }
            });
        }
    });

    return definitions;
}

/**
 * Execute a tool by name
 */
async function executeTool(name, args) {
    const tool = TOOLS[name];
    if (!tool) {
        throw new Error(`Tool ${name} not found`);
    }

    // Extract input from args.input or usage might vary
    // Our schema defines single 'input' param usually
    const input = args.input !== undefined ? args.input : args;

    return await tool.execute(input);
}

module.exports = {
    getToolDefinitions,
    executeTool,
    availableTools: Object.keys(TOOLS)
};
