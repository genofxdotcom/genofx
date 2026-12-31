/**
 * Community Bot Automation Service
 * 
 * Handles automated community posting for 10 bot accounts.
 * - Single daily run at 6:00 AM UTC generates all posts
 * - Posts are scheduled with random times across the day (7am-11pm UTC)
 * - A 5-minute interval publishes posts when their scheduled time arrives
 * - Self-cleaning logs (7 day retention)
 * 
 * Bot accounts: IDs 35-44
 */

const { BedrockRuntimeClient, InvokeModelCommand } = require('@aws-sdk/client-bedrock-runtime');
const db = require('../config/db');

// ─── Configuration ───────────────────────────────────────────────────────────

const BEDROCK_REGION = 'us-east-1';
const BEDROCK_MODEL_ID = 'us.amazon.nova-lite-v1:0';
const PEXELS_API_KEY = 'A4Zz3T8BCsogxhxUXZ5CjNZb1BY6E5XMsdZFQUZbmSGUhv0aY3czQt6R';
const PEXELS_BASE_URL = 'https://api.pexels.com/v1';

const bedrockClient = new BedrockRuntimeClient({ region: BEDROCK_REGION });

// ─── Bot Personas ────────────────────────────────────────────────────────────

const BOT_ACCOUNTS = [
  {
    id: 35,
    handle: 'clouddev_nova',
    topic: 'cloud computing',
    persona: 'A cloud architecture enthusiast who shares tips about AWS, Azure, GCP, serverless, and distributed systems.',
    pexelsQueries: ['cloud computing', 'server room', 'data center', 'cloud technology'],
    hashtags: ['cloudcomputing', 'aws', 'azure', 'serverless', 'devops', 'cloud', 'infrastructure'],
  },
  {
    id: 36,
    handle: 'pixel_drift',
    topic: 'coding/programming',
    persona: 'A passionate programmer who shares coding tips, clean code practices, and thoughts on software architecture.',
    pexelsQueries: ['coding', 'programming', 'laptop code', 'software development'],
    hashtags: ['coding', 'programming', 'javascript', 'python', 'cleancode', 'softwaredev', 'webdev'],
  },
  {
    id: 37,
    handle: 'terminal_sage',
    topic: 'terminal/CLI',
    persona: 'A terminal power user who shares CLI tricks, shell scripting tips, and loves making the command line beautiful.',
    pexelsQueries: ['terminal', 'command line', 'hacker setup', 'dark screen code'],
    hashtags: ['terminal', 'cli', 'linux', 'bash', 'shellscript', 'commandline', 'dotfiles'],
  },
  {
    id: 38,
    handle: 'render_farm',
    topic: '3D rendering',
    persona: 'A 3D artist and renderer who discusses Blender, rendering techniques, GPU optimization, and creative workflows.',
    pexelsQueries: ['3d rendering', '3d design', 'digital art', 'creative workspace'],
    hashtags: ['3drendering', 'blender', 'rendering', '3dart', 'gpu', 'digitalart', 'cgi'],
  },
  {
    id: 39,
    handle: 'code_nomad',
    topic: 'remote work/coding',
    persona: 'A digital nomad developer who shares tips on remote work, productivity, and coding from anywhere in the world.',
    pexelsQueries: ['remote work', 'digital nomad', 'laptop cafe', 'work travel'],
    hashtags: ['remotework', 'digitalnomad', 'workfromanywhere', 'coding', 'productivity', 'freelance'],
  },
  {
    id: 40,
    handle: 'open_source_life',
    topic: 'open source',
    persona: 'An open source advocate who discusses contributing to OSS projects, Linux, community-driven development, and FOSS philosophy.',
    pexelsQueries: ['open source', 'community', 'collaboration', 'linux'],
    hashtags: ['opensource', 'linux', 'foss', 'github', 'contributing', 'community', 'oss'],
  },
  {
    id: 41,
    handle: 'study_cloud',
    topic: 'studying/learning',
    persona: 'A lifelong learner sharing study tips, learning resources, online courses, and tech certifications journey.',
    pexelsQueries: ['studying', 'learning', 'student laptop', 'online course'],
    hashtags: ['learning', 'studying', 'techcerts', 'onlinecourses', 'selfimprovement', 'studytips'],
  },
  {
    id: 42,
    handle: 'devops_daily',
    topic: 'devops',
    persona: 'A DevOps engineer who shares CI/CD pipelines, Docker, Kubernetes, monitoring, and infrastructure-as-code tips.',
    pexelsQueries: ['devops', 'server', 'deployment', 'infrastructure'],
    hashtags: ['devops', 'docker', 'kubernetes', 'cicd', 'terraform', 'monitoring', 'sre'],
  },
  {
    id: 43,
    handle: 'creative_bytes',
    topic: 'creative work',
    persona: 'A creative technologist at the intersection of code and art — shares generative art, creative coding, and design systems.',
    pexelsQueries: ['creative coding', 'digital art', 'design workspace', 'creative technology'],
    hashtags: ['creativecoding', 'generativeart', 'design', 'uiux', 'creativecode', 'arttech'],
  },
  {
    id: 44,
    handle: 'data_wanderer',
    topic: 'data science',
    persona: 'A data scientist exploring ML, analytics, data visualization, and the stories data can tell.',
    pexelsQueries: ['data science', 'analytics', 'charts graphs', 'machine learning'],
    hashtags: ['datascience', 'machinelearning', 'analytics', 'python', 'datavis', 'ai', 'bigdata'],
  },
];

// ─── Helper Functions ────────────────────────────────────────────────────────

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pickRandom(arr, count) {
  const shuffled = [...arr].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, count);
}

function getRandomTimeToday(baseDate) {
  // Random time between 7:00 AM and 11:00 PM UTC
  const hour = randomInt(7, 22);
  const minute = randomInt(0, 59);
  const second = randomInt(0, 59);
  const date = new Date(baseDate);
  date.setUTCHours(hour, minute, second, 0);
  return date;
}

async function fetchPexelsImage(query) {
  const url = `${PEXELS_BASE_URL}/search?query=${encodeURIComponent(query)}&orientation=landscape&per_page=10`;

  try {
    const response = await fetch(url, {
      headers: { Authorization: PEXELS_API_KEY },
    });

    if (!response.ok) return null;

    const data = await response.json();
    if (data.photos && data.photos.length > 0) {
      const photo = data.photos[Math.floor(Math.random() * data.photos.length)];
      return {
        url: photo.src.large || photo.src.original,
        photographer: photo.photographer,
        alt: photo.alt || query,
      };
    }
    return null;
  } catch (error) {
    console.warn(`[BotService] Pexels error: ${error.message}`);
    return null;
  }
}

async function generatePostContent(bot) {
  const prompt = `You are ${bot.handle}, a community member on a tech platform. Your persona: ${bot.persona}

Write a single social media post about ${bot.topic}. Requirements:
- Length: 1-4 sentences (short, punchy, authentic)
- Tone: Casual, like a real person posting on a social feed
- Mix it up: sometimes share a tip, sometimes an opinion, sometimes a question, sometimes celebrate a win
- Do NOT use emojis excessively (max 1-2)
- Do NOT include hashtags in the text (they're added separately)
- Do NOT start with "Hey" or "Hi everyone"
- Sound like a real person, not a corporate account
- Occasionally reference GenofX Cloud OS naturally if it fits

Return ONLY the post text, nothing else.`;

  const command = new InvokeModelCommand({
    modelId: BEDROCK_MODEL_ID,
    contentType: 'application/json',
    accept: 'application/json',
    body: JSON.stringify({
      messages: [{ role: 'user', content: [{ text: prompt }] }],
      inferenceConfig: { maxTokens: 300, temperature: 0.9 },
    }),
  });

  const response = await bedrockClient.send(command);
  const result = JSON.parse(new TextDecoder().decode(response.body));
  const text = result.output.message.content[0].text.trim();

  // Clean up any quotes the model might wrap around the text
  return text.replace(/^["']|["']$/g, '').trim();
}

// ─── Core Service Functions ──────────────────────────────────────────────────

/**
 * Clean up automation run logs older than 7 days
 */
async function cleanupOldLogs() {
  try {
    const result = await db.query(
      `DELETE FROM bot_automation_runs WHERE run_date < CURRENT_DATE - INTERVAL '7 days'`
    );
    if (result.rowCount > 0) {
      console.log(`[BotService] Cleaned up ${result.rowCount} old run log(s)`);
    }
  } catch (error) {
    console.warn(`[BotService] Log cleanup error: ${error.message}`);
  }
}

/**
 * Check if today's run has already been completed
 */
async function hasRunToday() {
  try {
    const result = await db.query(
      `SELECT id FROM bot_automation_runs WHERE run_date = CURRENT_DATE`
    );
    return result.rows.length > 0;
  } catch (error) {
    // If table doesn't exist yet, it hasn't run
    return false;
  }
}

/**
 * Generate daily posts for randomly selected bots.
 * This is the main function called by the daily cron.
 */
async function generateDailyPosts() {
  console.log('[BotService] Starting daily post generation...');

  // Self-clean old logs first
  await cleanupOldLogs();

  // Check if already ran today
  if (await hasRunToday()) {
    console.log('[BotService] Already ran today, skipping.');
    return { skipped: true };
  }

  // Select 4-7 random bots to post today
  const botCount = randomInt(4, 7);
  const selectedBots = pickRandom(BOT_ACCOUNTS, botCount);
  const selectedIds = selectedBots.map(b => b.id);

  console.log(`[BotService] Selected ${botCount} bots: ${selectedBots.map(b => b.handle).join(', ')}`);

  // Create run record
  await db.query(
    `INSERT INTO bot_automation_runs (run_date, bots_selected, posts_generated, status)
     VALUES (CURRENT_DATE, $1, 0, 'running')`,
    [selectedIds]
  );

  let postsGenerated = 0;
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  // Decide if we batch for multiple days (20% chance to batch 2-3 days)
  const shouldBatch = Math.random() < 0.2;
  const daysToGenerate = shouldBatch ? randomInt(2, 3) : 1;

  for (let dayOffset = 0; dayOffset < daysToGenerate; dayOffset++) {
    const targetDate = new Date(today);
    targetDate.setDate(targetDate.getDate() + dayOffset);

    for (const bot of selectedBots) {
      try {
        // Generate post content
        const content = await generatePostContent(bot);
        if (!content || content.length < 10) {
          console.warn(`[BotService] Skipping empty content for ${bot.handle}`);
          continue;
        }

        // Determine if this post gets an image (~30% chance)
        let media = [];
        if (Math.random() < 0.3) {
          const query = bot.pexelsQueries[Math.floor(Math.random() * bot.pexelsQueries.length)];
          const image = await fetchPexelsImage(query);
          if (image) {
            media = [{ type: 'image', url: image.url, alt: image.alt }];
          }
        }

        // Pick 2-4 random hashtags from the bot's set
        const hashtagCount = randomInt(2, 4);
        const hashtags = pickRandom(bot.hashtags, hashtagCount);

        // Assign a random scheduled time for the target date
        const scheduledAt = getRandomTimeToday(targetDate);

        // Insert scheduled post
        await db.query(
          `INSERT INTO bot_scheduled_posts (author_id, content, media, hashtags, scheduled_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [bot.id, content, JSON.stringify(media), hashtags, scheduledAt.toISOString()]
        );

        postsGenerated++;
        console.log(`[BotService] Scheduled post for @${bot.handle} at ${scheduledAt.toISOString()}`);

        // Rate limit between Bedrock calls
        await sleep(1200);
      } catch (error) {
        console.error(`[BotService] Error generating for ${bot.handle}: ${error.message}`);
      }
    }
  }

  // Update run record
  await db.query(
    `UPDATE bot_automation_runs 
     SET posts_generated = $1, status = 'completed'
     WHERE run_date = CURRENT_DATE`,
    [postsGenerated]
  );

  console.log(`[BotService] Daily generation complete. ${postsGenerated} posts scheduled.`);
  return { postsGenerated, botsSelected: selectedIds, daysGenerated: daysToGenerate };
}

/**
 * Publish scheduled posts whose time has arrived.
 * Called every 5 minutes by a cron interval.
 */
async function publishScheduledPosts() {
  try {
    // Find posts ready to publish
    const pending = await db.query(
      `SELECT * FROM bot_scheduled_posts 
       WHERE scheduled_at <= NOW() AND is_published = FALSE
       ORDER BY scheduled_at ASC
       LIMIT 10`
    );

    if (pending.rows.length === 0) return { published: 0 };

    let publishedCount = 0;

    for (const post of pending.rows) {
      try {
        // Insert into community_posts (matching existing schema)
        const result = await db.query(
          `INSERT INTO community_posts
           (author_id, content, post_type, media, hashtags)
           VALUES ($1, $2, 'post', $3, $4)
           RETURNING id`,
          [post.author_id, post.content, JSON.stringify(JSON.parse(post.media || '[]')), post.hashtags || []]
        );

        const newPostId = result.rows[0].id;

        // Mark as published
        await db.query(
          `UPDATE bot_scheduled_posts 
           SET is_published = TRUE, published_post_id = $1
           WHERE id = $2`,
          [newPostId, post.id]
        );

        // Update user post_count
        await db.query(
          'UPDATE users SET post_count = COALESCE(post_count, 0) + 1 WHERE id = $1',
          [post.author_id]
        );

        // Update hashtag counts
        const hashtags = post.hashtags || [];
        for (const tag of hashtags) {
          await db.query(
            `INSERT INTO community_hashtags (tag, post_count, last_used)
             VALUES ($1, 1, NOW())
             ON CONFLICT (tag) DO UPDATE SET post_count = community_hashtags.post_count + 1, last_used = NOW()`,
            [tag]
          );
        }

        publishedCount++;
      } catch (error) {
        console.error(`[BotService] Failed to publish post ${post.id}: ${error.message}`);
      }
    }

    // Update today's run record with published count
    if (publishedCount > 0) {
      await db.query(
        `UPDATE bot_automation_runs 
         SET posts_published = posts_published + $1
         WHERE run_date = CURRENT_DATE`,
        [publishedCount]
      );
    }

    if (publishedCount > 0) {
      console.log(`[BotService] Published ${publishedCount} scheduled post(s)`);
    }

    return { published: publishedCount };
  } catch (error) {
    // Table might not exist yet
    if (error.message.includes('does not exist')) return { published: 0 };
    console.error(`[BotService] Publish error: ${error.message}`);
    return { published: 0, error: error.message };
  }
}

/**
 * Initialize the bot automation cron jobs.
 * Called from server.js during background init.
 */
function startCronJobs() {
  let cron;
  try {
    cron = require('node-cron');
  } catch (e) {
    console.warn('[BotService] node-cron not installed, skipping cron setup');
    return;
  }

  // Daily generation at 6:00 AM UTC
  cron.schedule('0 6 * * *', async () => {
    try {
      await generateDailyPosts();
    } catch (error) {
      console.error('[BotService] Daily generation cron error:', error.message);
    }
  }, { timezone: 'UTC' });

  // Publish check every 5 minutes
  cron.schedule('*/5 * * * *', async () => {
    try {
      await publishScheduledPosts();
    } catch (error) {
      console.error('[BotService] Publish cron error:', error.message);
    }
  }, { timezone: 'UTC' });

  console.log('[BotService] Cron jobs registered (daily@06:00 UTC, publish@every 5min)');
}

module.exports = {
  generateDailyPosts,
  publishScheduledPosts,
  cleanupOldLogs,
  startCronJobs,
  BOT_ACCOUNTS,
};
