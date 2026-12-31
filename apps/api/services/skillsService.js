/**
 * Skills Service
 * Manages available skills and user skill preferences.
 * 
 * Features:
 * - 5 built-in skills (Code Review, Data Analysis, Content Writing, Research, Task Breakdown)
 * - Enable/disable skills per user
 * - Generate system prompts with skill instructions
 * - Skill persistence across sessions
 */

const { query } = require('../config/db');
const { log } = require('../utils/logger');

// Built-in skills definition
const BUILTIN_SKILLS = [
  {
    id: 'code-review',
    name: 'Code Review',
    description: 'Analyzes code for bugs, performance issues, and security vulnerabilities',
    tools: ['database_list_tables', 'database_get_rows'],
    systemPrompt: `You are a code review expert. When analyzing code:
- Identify bugs and potential runtime errors
- Check for performance issues and optimization opportunities
- Review security vulnerabilities and best practices
- Suggest improvements with specific examples
- Provide actionable feedback`,
  },
  {
    id: 'data-analysis',
    name: 'Data Analysis',
    description: 'Analyzes datasets and generates actionable insights',
    tools: ['database_list_tables', 'database_get_rows'],
    systemPrompt: `You are a data analysis expert. When analyzing data:
- Identify patterns and trends
- Calculate relevant statistics and metrics
- Provide actionable insights
- Suggest data visualizations
- Highlight anomalies and outliers`,
  },
  {
    id: 'content-writing',
    name: 'Content Writing',
    description: 'Generates high-quality content for various platforms',
    tools: [],
    systemPrompt: `You are a professional content writer. When creating content:
- Match the tone and style to the platform
- Optimize for engagement and readability
- Include relevant keywords naturally
- Structure content with clear headings
- Add calls-to-action where appropriate`,
  },
  {
    id: 'research',
    name: 'Research',
    description: 'Gathers information and creates comprehensive summaries',
    tools: ['database_list_tables', 'database_get_rows'],
    systemPrompt: `You are a research expert. When researching topics:
- Gather comprehensive information
- Verify facts and cite sources
- Organize findings logically
- Highlight key takeaways
- Identify gaps in knowledge`,
  },
  {
    id: 'task-breakdown',
    name: 'Task Breakdown',
    description: 'Splits complex tasks into manageable subtasks',
    tools: [],
    systemPrompt: `You are a task management expert. When breaking down tasks:
- Identify all necessary subtasks
- Order tasks by dependency
- Estimate effort for each subtask
- Identify potential blockers
- Suggest parallel execution opportunities`,
  },
];

class SkillsService {
  /**
   * Get all available skills
   * @returns {Promise<array>} Array of available skills
   */
  async getAvailableSkills() {
    try {
      log.info('[skills] Getting available skills');

      return BUILTIN_SKILLS.map(skill => ({
        id: skill.id,
        name: skill.name,
        description: skill.description,
        tools: skill.tools,
      }));
    } catch (error) {
      log.error('[skills] Error getting available skills', { error: error.message });
      throw error;
    }
  }

  /**
   * Get user's enabled skills
   * @param {string} userId - User ID
   * @param {string} workspaceId - Workspace ID
   * @returns {Promise<object>} Object with enabled and disabled skills
   */
  async getUserSkills(userId, workspaceId) {
    try {
      const result = await query(
        `SELECT skill_id, enabled FROM user_skills
         WHERE user_id = $1 AND workspace_id = $2`,
        [userId, workspaceId]
      );

      const userSkillsMap = {};
      result.rows.forEach(row => {
        userSkillsMap[row.skill_id] = row.enabled;
      });

      const enabled = [];
      const disabled = [];

      for (const skill of BUILTIN_SKILLS) {
        if (userSkillsMap[skill.id] === true) {
          enabled.push({
            id: skill.id,
            name: skill.name,
            description: skill.description,
          });
        } else if (userSkillsMap[skill.id] === false) {
          disabled.push({
            id: skill.id,
            name: skill.name,
            description: skill.description,
          });
        } else {
          // Default: all skills disabled for new users
          disabled.push({
            id: skill.id,
            name: skill.name,
            description: skill.description,
          });
        }
      }

      log.info('[skills] Got user skills', {
        userId,
        workspaceId,
        enabledCount: enabled.length,
        disabledCount: disabled.length,
      });

      return { enabled, disabled };
    } catch (error) {
      log.error('[skills] Error getting user skills', { userId, workspaceId, error: error.message });
      throw error;
    }
  }

  /**
   * Enable skill for user
   * @param {string} userId - User ID
   * @param {string} workspaceId - Workspace ID
   * @param {string} skillId - Skill ID
   * @returns {Promise<object>} Enabled skill
   */
  async enableSkill(userId, workspaceId, skillId) {
    try {
      // Validate skill exists
      const skill = BUILTIN_SKILLS.find(s => s.id === skillId);
      if (!skill) {
        throw new Error(`Invalid skill ID: ${skillId}`);
      }

      // Insert or update user_skills
      await query(
        `INSERT INTO user_skills (user_id, workspace_id, skill_id, enabled, created_at, updated_at)
         VALUES ($1, $2, $3, true, NOW(), NOW())
         ON CONFLICT (user_id, workspace_id, skill_id) DO UPDATE SET
           enabled = true,
           updated_at = NOW()`,
        [userId, workspaceId, skillId]
      );

      log.info('[skills] Skill enabled', { userId, workspaceId, skillId });

      return {
        id: skill.id,
        name: skill.name,
        description: skill.description,
        enabled: true,
      };
    } catch (error) {
      log.error('[skills] Error enabling skill', { userId, workspaceId, skillId, error: error.message });
      throw error;
    }
  }

  /**
   * Disable skill for user
   * @param {string} userId - User ID
   * @param {string} workspaceId - Workspace ID
   * @param {string} skillId - Skill ID
   * @returns {Promise<object>} Disabled skill
   */
  async disableSkill(userId, workspaceId, skillId) {
    try {
      // Validate skill exists
      const skill = BUILTIN_SKILLS.find(s => s.id === skillId);
      if (!skill) {
        throw new Error(`Invalid skill ID: ${skillId}`);
      }

      // Insert or update user_skills
      await query(
        `INSERT INTO user_skills (user_id, workspace_id, skill_id, enabled, created_at, updated_at)
         VALUES ($1, $2, $3, false, NOW(), NOW())
         ON CONFLICT (user_id, workspace_id, skill_id) DO UPDATE SET
           enabled = false,
           updated_at = NOW()`,
        [userId, workspaceId, skillId]
      );

      log.info('[skills] Skill disabled', { userId, workspaceId, skillId });

      return {
        id: skill.id,
        name: skill.name,
        description: skill.description,
        enabled: false,
      };
    } catch (error) {
      log.error('[skills] Error disabling skill', { userId, workspaceId, skillId, error: error.message });
      throw error;
    }
  }

  /**
   * Get system prompt for enabled skills
   * @param {array} enabledSkills - Array of enabled skill IDs
   * @returns {string} System prompt with skill instructions
   */
  async getSkillsSystemPrompt(enabledSkills) {
    try {
      if (!enabledSkills || enabledSkills.length === 0) {
        return '';
      }

      let prompt = '\n\nEnabled Skills:';

      for (const skillId of enabledSkills) {
        const skill = BUILTIN_SKILLS.find(s => s.id === skillId);
        if (skill) {
          prompt += `\n\n## ${skill.name}\n${skill.systemPrompt}`;
        }
      }

      return prompt;
    } catch (error) {
      log.error('[skills] Error getting skills system prompt', { error: error.message });
      throw error;
    }
  }

  /**
   * Get skill by ID
   * @param {string} skillId - Skill ID
   * @returns {object|null} Skill object or null if not found
   */
  getSkillById(skillId) {
    return BUILTIN_SKILLS.find(s => s.id === skillId) || null;
  }

  /**
   * Validate skill IDs
   * @param {array} skillIds - Array of skill IDs to validate
   * @returns {object} Validation result with valid and invalid IDs
   */
  validateSkillIds(skillIds) {
    if (!skillIds || !Array.isArray(skillIds)) {
      return { valid: [], invalid: [] };
    }

    const valid = [];
    const invalid = [];

    for (const skillId of skillIds) {
      if (BUILTIN_SKILLS.find(s => s.id === skillId)) {
        valid.push(skillId);
      } else {
        invalid.push(skillId);
      }
    }

    return { valid, invalid };
  }

  /**
   * Get tools for enabled skills
   * @param {array} enabledSkills - Array of enabled skill IDs
   * @returns {array} Array of tool names
   */
  getToolsForSkills(enabledSkills) {
    if (!enabledSkills || enabledSkills.length === 0) {
      return [];
    }

    const tools = new Set();

    for (const skillId of enabledSkills) {
      const skill = BUILTIN_SKILLS.find(s => s.id === skillId);
      if (skill && skill.tools) {
        skill.tools.forEach(tool => tools.add(tool));
      }
    }

    return Array.from(tools);
  }
}

module.exports = new SkillsService();
