/** RDS OAuth & App Credentials Service — replaces legacy data store */
const db = require('../config/db');
const axios = require('axios');
const SERVICE_URL = process.env.CMS_SERVICE_URL || 'https://service.genofx.com';
const CMS_ADMIN_SECRET = process.env.CMS_ADMIN_SECRET;

// In-memory temp credential store (BYOA OAuth flow, 15 min TTL)
const tempCredStore = new Map();

const DEFAULT_INSTALLED = new Set(['database','drive','calendar','email','ai','genofx-ai','pages','dashboard','templates','settings','automations','notifications','connectors','store','app-store']);

function normalizeRow(row) {
    const rawSvg = row.icon_svg || row.icon_svg_code || null;
    const rawUrl = row.icon_url || null;
    let iconType = row.icon_type || (rawSvg ? 'svg_code' : rawUrl ? 'url' : null);
    if (iconType === 'svg') iconType = 'svg_code';
    const settings = row.settings || {};
    // Connectors are always enabled regardless of is_published status
    const isConnectorType = !row.app_type || row.app_type === 'connector';
    return { id: row.id, app_id: row.id, app_name: row.name, name: row.name, description: row.description||'', category: row.category||'Other', icon_type: iconType, icon_svg: rawSvg, icon_url: rawUrl, icon: rawUrl, iconSvg: rawSvg, color: '#6366F1', enabled: isConnectorType ? true : (row.is_published !== false), authType: settings.auth_type||settings.authType||'oauth2', auth_type: settings.auth_type||settings.authType||'oauth2', auth_url: settings.auth_url||null, token_url: settings.token_url||null, scopes: settings.scopes||[], actions: settings.actions||[], triggers: settings.triggers||[], hasManagedCredentials: !!(settings.client_id), customInputs: settings.custom_inputs||[] };
}

  async function queryAppsWithOptionalSvgCode(baseWhereClause) {
    const sqlWithSvgCode = `
      SELECT id,name,description,category,icon_type,icon_svg,icon_url,icon_svg_code,settings,is_published,app_type
      FROM genofx_apps
      ${baseWhereClause}
      ORDER BY name
    `;

    try {
      return await db.query(sqlWithSvgCode);
    } catch (error) {
      if (!String(error.message || '').includes('icon_svg_code')) {
        throw error;
      }

      const sqlWithoutSvgCode = `
        SELECT id,name,description,category,icon_type,icon_svg,icon_url,settings,is_published,app_type
        FROM genofx_apps
        ${baseWhereClause}
        ORDER BY name
      `;
      return await db.query(sqlWithoutSvgCode);
    }
  }

exports.getAppCredentials = async (appId) => { try { const result = await db.query('SELECT id,name,settings,is_published FROM genofx_apps WHERE id = $1 AND deleted_at IS NULL',[appId]); if (result.rows.length > 0) { const row = result.rows[0]; if (row.is_published === false) return null; const s = row.settings||{}; if (s.client_id) return {app_id:row.id,...s}; } const {data} = await axios.get(SERVICE_URL+'/api/genofx-apps/'+appId,{headers:{'x-admin-secret':CMS_ADMIN_SECRET},timeout:4000}); if (!data||data.enabled===false) return null; return data; } catch(e) { console.warn('[OAuthService] getAppCredentials('+appId+'):',e.message); return null; } };
exports.hasCredentials = async (appId) => { const c = await exports.getAppCredentials(appId); return c !== null; };

exports.listAvailableApps = async () => {
  try {
    const r = await queryAppsWithOptionalSvgCode("WHERE is_published=true AND deleted_at IS NULL AND COALESCE(app_type, 'connector') <> 'genofx_app'");
    return r.rows.map(normalizeRow);
  } catch (e) {
    console.error('[OAuthService] listAvailableApps:', e.message);
    return [];
  }
};

exports.getSystemAppsFromCMS = async () => { try { const r = await db.query('SELECT id,name,description,category,icon_type,icon_svg,icon_url,icon_svg_code,settings,is_published,is_builtin,app_type FROM genofx_apps WHERE is_published=true AND deleted_at IS NULL ORDER BY name'); return r.rows.map(row => { const rawSvg=row.icon_svg||row.icon_svg_code||null; const rawUrl=row.icon_url||null; let iconType=row.icon_type||(rawSvg?'svg_code':rawUrl?'url':null); if(iconType==='svg')iconType='svg_code'; const slug=row.id.replace(/^genofx-/,''); return {id:row.id,app_id:row.id,slug,name:row.name,app_name:row.name,description:row.description||'',category:row.category||'Platform',icon_type:iconType,icon_svg:rawSvg,icon_url:rawUrl,color:'#6366F1',enabled:row.is_published!==false,is_published:row.is_published!==false,is_default_installed:DEFAULT_INSTALLED.has(slug)}; }); } catch(e) { console.error('[OAuthService] getSystemAppsFromCMS:',e.message); return []; } };

exports.getAllAppsFromCMS = async () => {
  try {
    // Show all connectors (not just published ones) — published filter only applies to genofx_apps
    const r = await queryAppsWithOptionalSvgCode("WHERE deleted_at IS NULL AND COALESCE(app_type, 'connector') <> 'genofx_app'");
    if (r.rows.length === 0) {
      console.warn('[OAuthService] genofx_apps connectors empty, using static fallback');
      return exports.SUPPORTED_APPS.map(a => ({ id: a.app_id, name: a.app_name, description: '', category: a.category || 'Other', authType: a.authType || 'oauth2', icon: null, iconSvg: null, icon_type: null, icon_svg: null, icon_url: null, actions: [], triggers: [], color: '#6366F1', hasManagedCredentials: false, enabled: true }));
    }
    return r.rows.map(normalizeRow);
  } catch (e) {
    console.error('[OAuthService] getAllAppsFromCMS:', e.message);
    return exports.SUPPORTED_APPS.map(a => ({ id: a.app_id, name: a.app_name, description: '', category: a.category || 'Other', authType: a.authType || 'oauth2', icon: null, iconSvg: null, icon_type: null, icon_svg: null, icon_url: null, actions: [], triggers: [], color: '#6366F1', hasManagedCredentials: false, enabled: true }));
  }
};

exports.generateAuthUrl = async (appId,state,redirectUri=null) => { const creds = await exports.getAppCredentials(appId); if(!creds)return null; const authUrl=creds.auth_url||creds.authUrl; if(!authUrl)return null; const params=new URLSearchParams({client_id:creds.client_id,redirect_uri:redirectUri||creds.redirect_uri||(process.env.API_BASE||'http://localhost:5000')+'/api/oauth/callback',response_type:'code',state,access_type:'offline',prompt:'consent'}); const scopes=creds.scopes||[]; if(scopes.length>0)params.append('scope',Array.isArray(scopes)?scopes.join(' '):scopes); return authUrl+'?'+params.toString(); };

exports.getCredentialsForTokenExchange = async (appId) => { const creds = await exports.getAppCredentials(appId); if(!creds)return null; return {client_id:creds.client_id,client_secret:creds.client_secret,token_url:creds.token_url||creds.tokenUrl,redirect_uri:creds.redirect_uri||(process.env.API_BASE||'http://localhost:5000')+'/api/oauth/callback'}; };

exports.storeTempCredentials = async (nonce,credentials) => { const now=Date.now(); for(const [k,v] of tempCredStore.entries()){if(now>v.expiresAt)tempCredStore.delete(k);} tempCredStore.set(nonce,{...credentials,expiresAt:now+15*60*1000}); };
exports.getTempCredentials = async (nonce) => { const item=tempCredStore.get(nonce); if(!item)return null; tempCredStore.delete(nonce); if(Date.now()>item.expiresAt)return null; const {expiresAt,...creds}=item; return creds; };

exports.SUPPORTED_APPS = [
  // Communication
  {app_id:'gmail',app_name:'Gmail',description:'Send and receive emails',category:'Communication',authType:'oauth2'},
  {app_id:'outlook',app_name:'Outlook',description:'Email and calendar',category:'Communication',authType:'oauth2'},
  {app_id:'slack',app_name:'Slack',description:'Team messaging',category:'Communication',authType:'oauth2'},
  {app_id:'discord',app_name:'Discord',description:'Community chat',category:'Communication',authType:'oauth2'},
  {app_id:'twilio',app_name:'Twilio',description:'SMS, Voice, WhatsApp messaging',category:'Communication',authType:'api_key'},
  {app_id:'sendgrid',app_name:'SendGrid',description:'Email delivery and marketing',category:'Communication',authType:'api_key'},
  {app_id:'mailchimp',app_name:'Mailchimp',description:'Email marketing automation',category:'Communication',authType:'api_key'},
  {app_id:'telegram',app_name:'Telegram',description:'Messaging bot integration',category:'Communication',authType:'api_key'},
  {app_id:'whatsapp',app_name:'WhatsApp Business',description:'WhatsApp messaging API',category:'Communication',authType:'api_key'},
  {app_id:'microsoft_teams',app_name:'Microsoft Teams',description:'Team collaboration and chat',category:'Communication',authType:'oauth2'},
  // Productivity
  {app_id:'google_drive',app_name:'Google Drive',description:'Cloud file storage',category:'Productivity',authType:'oauth2'},
  {app_id:'google_sheets',app_name:'Google Sheets',description:'Spreadsheet automation',category:'Productivity',authType:'oauth2'},
  {app_id:'google_calendar',app_name:'Google Calendar',description:'Event management',category:'Productivity',authType:'oauth2'},
  {app_id:'google_docs',app_name:'Google Docs',description:'Document collaboration',category:'Productivity',authType:'oauth2'},
  {app_id:'notion',app_name:'Notion',description:'Notes and databases',category:'Productivity',authType:'oauth2'},
  {app_id:'airtable',app_name:'Airtable',description:'Spreadsheet-database hybrid',category:'Productivity',authType:'api_key'},
  {app_id:'trello',app_name:'Trello',description:'Kanban boards and project management',category:'Productivity',authType:'api_key'},
  {app_id:'asana',app_name:'Asana',description:'Project and task management',category:'Productivity',authType:'oauth2'},
  {app_id:'monday',app_name:'Monday.com',description:'Work management platform',category:'Productivity',authType:'oauth2'},
  {app_id:'clickup',app_name:'ClickUp',description:'All-in-one project management',category:'Productivity',authType:'api_key'},
  {app_id:'todoist',app_name:'Todoist',description:'Task management',category:'Productivity',authType:'api_key'},
  {app_id:'jira',app_name:'Jira',description:'Issue tracking and project management',category:'Productivity',authType:'oauth2'},
  {app_id:'confluence',app_name:'Confluence',description:'Team wiki and documentation',category:'Productivity',authType:'oauth2'},
  // Developer
  {app_id:'github',app_name:'GitHub',description:'Code hosting and collaboration',category:'Developer',authType:'oauth2'},
  {app_id:'gitlab',app_name:'GitLab',description:'DevOps platform',category:'Developer',authType:'oauth2'},
  {app_id:'bitbucket',app_name:'Bitbucket',description:'Git code management',category:'Developer',authType:'oauth2'},
  {app_id:'vercel',app_name:'Vercel',description:'Frontend deployment platform',category:'Developer',authType:'api_key'},
  {app_id:'netlify',app_name:'Netlify',description:'Web deployment and hosting',category:'Developer',authType:'api_key'},
  {app_id:'docker_hub',app_name:'Docker Hub',description:'Container image registry',category:'Developer',authType:'api_key'},
  {app_id:'sentry',app_name:'Sentry',description:'Error tracking and monitoring',category:'Developer',authType:'api_key'},
  {app_id:'linear',app_name:'Linear',description:'Issue tracking for software teams',category:'Developer',authType:'api_key'},
  // AI
  {app_id:'openai',app_name:'OpenAI',description:'GPT, DALL-E, Whisper',category:'AI',authType:'api_key'},
  {app_id:'anthropic',app_name:'Anthropic',description:'Claude AI models',category:'AI',authType:'api_key'},
  {app_id:'google_ai',app_name:'Google AI',description:'Gemini, PaLM models',category:'AI',authType:'api_key'},
  {app_id:'huggingface',app_name:'Hugging Face',description:'Open-source ML models',category:'AI',authType:'api_key'},
  {app_id:'stability_ai',app_name:'Stability AI',description:'Stable Diffusion image generation',category:'AI',authType:'api_key'},
  {app_id:'replicate',app_name:'Replicate',description:'Run ML models in the cloud',category:'AI',authType:'api_key'},
  {app_id:'deepseek',app_name:'DeepSeek',description:'DeepSeek AI models',category:'AI',authType:'api_key'},
  {app_id:'groq',app_name:'Groq',description:'Fast LLM inference',category:'AI',authType:'api_key'},
  // Finance
  {app_id:'stripe',app_name:'Stripe',description:'Payment processing',category:'Finance',authType:'api_key'},
  {app_id:'paypal',app_name:'PayPal',description:'Online payments',category:'Finance',authType:'oauth2'},
  {app_id:'quickbooks',app_name:'QuickBooks',description:'Accounting and invoicing',category:'Finance',authType:'oauth2'},
  {app_id:'xero',app_name:'Xero',description:'Cloud accounting',category:'Finance',authType:'oauth2'},
  // E-Commerce
  {app_id:'shopify',app_name:'Shopify',description:'E-commerce platform',category:'E-Commerce',authType:'oauth2'},
  {app_id:'woocommerce',app_name:'WooCommerce',description:'WordPress e-commerce',category:'E-Commerce',authType:'api_key'},
  {app_id:'amazon_seller',app_name:'Amazon Seller',description:'Amazon marketplace',category:'E-Commerce',authType:'oauth2'},
  // Social Media
  {app_id:'twitter',app_name:'Twitter/X',description:'Social media platform',category:'Social Media',authType:'oauth2'},
  {app_id:'linkedin',app_name:'LinkedIn',description:'Professional networking',category:'Social Media',authType:'oauth2'},
  {app_id:'facebook',app_name:'Facebook',description:'Social media and ads',category:'Social Media',authType:'oauth2'},
  {app_id:'instagram',app_name:'Instagram',description:'Photo and video sharing',category:'Social Media',authType:'oauth2'},
  {app_id:'tiktok',app_name:'TikTok',description:'Short-form video platform',category:'Social Media',authType:'oauth2'},
  {app_id:'youtube',app_name:'YouTube',description:'Video platform',category:'Social Media',authType:'oauth2'},
  // Storage
  {app_id:'dropbox',app_name:'Dropbox',description:'Cloud storage and sync',category:'Storage',authType:'oauth2'},
  {app_id:'onedrive',app_name:'OneDrive',description:'Microsoft cloud storage',category:'Storage',authType:'oauth2'},
  {app_id:'box',app_name:'Box',description:'Enterprise cloud storage',category:'Storage',authType:'oauth2'},
  {app_id:'aws_s3',app_name:'AWS S3',description:'Object storage',category:'Storage',authType:'api_key'},
  // Video
  {app_id:'zoom',app_name:'Zoom',description:'Video meetings',category:'Video',authType:'oauth2'},
  {app_id:'google_meet',app_name:'Google Meet',description:'Video conferencing',category:'Video',authType:'oauth2'},
  // CRM
  {app_id:'hubspot',app_name:'HubSpot',description:'CRM and marketing',category:'CRM',authType:'oauth2'},
  {app_id:'salesforce',app_name:'Salesforce',description:'Enterprise CRM',category:'CRM',authType:'oauth2'},
  {app_id:'pipedrive',app_name:'Pipedrive',description:'Sales CRM',category:'CRM',authType:'api_key'},
  // Analytics
  {app_id:'google_analytics',app_name:'Google Analytics',description:'Web analytics',category:'Analytics',authType:'oauth2'},
  {app_id:'mixpanel',app_name:'Mixpanel',description:'Product analytics',category:'Analytics',authType:'api_key'},
  {app_id:'segment',app_name:'Segment',description:'Customer data platform',category:'Analytics',authType:'api_key'},
  // Automation
  {app_id:'zapier',app_name:'Zapier',description:'Workflow automation',category:'Automation',authType:'api_key'},
  {app_id:'make',app_name:'Make (Integromat)',description:'Visual automation',category:'Automation',authType:'api_key'},
  {app_id:'webhooks',app_name:'Webhooks',description:'Custom HTTP webhooks',category:'Automation',authType:'api_key'},
];
