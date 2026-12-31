/**
 * Outlook/Microsoft Graph Service
 * Fetches emails using Microsoft Graph API
 */

class OutlookService {
    /**
     * Fetch emails from Outlook/Microsoft 365
     * @param {string} accessToken - Valid Microsoft OAuth token
     * @param {object} options - Query options { folderId, maxResults, pageToken }
     * @returns {Promise<{ emails: Array, nextPageToken: string }>}
     */
    async fetchEmails(accessToken, options = {}) {
        const { folderId = 'inbox', maxResults = 50, skipToken } = options;
        
        // Map folder ID to Microsoft Graph folder name
        const folderMap = {
            'inbox': 'inbox',
            'sent': 'sentitems',
            'drafts': 'drafts',
            'starred': null, // Outlook doesn't have starred, we'll filter by importance
            'spam': 'junkemail',
            'trash': 'deleteditems'
        };
        
        const graphFolder = folderMap[folderId] || 'inbox';
        
        // Build URL
        let url = `https://graph.microsoft.com/v1.0/me/mailFolders/${graphFolder}/messages`;
        
        // Add query parameters
        const params = new URLSearchParams({
            '$top': maxResults.toString(),
            '$select': 'id,subject,bodyPreview,body,from,toRecipients,receivedDateTime,isRead,importance,hasAttachments,attachments',
            '$orderby': 'receivedDateTime DESC'
        });
        
        if (folderId === 'starred') {
            // For starred, get inbox messages with high importance
            url = 'https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages';
            params.set('$filter', "importance eq 'high'");
        }
        
        if (skipToken) {
            params.set('$skiptoken', skipToken);
        }
        
        const res = await fetch(`${url}?${params.toString()}`, {
            headers: { 
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            }
        });
        
        if (!res.ok) {
            const error = await res.json().catch(() => ({}));
            throw new Error(`Outlook API error: ${res.status} - ${error.error?.message || 'Unknown error'}`);
        }
        
        const data = await res.json();
        const messages = data.value || [];
        
        // Transform to our email format
        const emails = messages.map(msg => this.transformEmail(msg));
        
        return {
            emails,
            nextPageToken: data['@odata.nextLink'] ? this.extractSkipToken(data['@odata.nextLink']) : null
        };
    }
    
    /**
     * Extract skip token from nextLink URL
     */
    extractSkipToken(nextLink) {
        const url = new URL(nextLink);
        return url.searchParams.get('$skiptoken');
    }
    
    /**
     * Transform Microsoft Graph email to our format
     */
    transformEmail(msg) {
        return {
            id: msg.id,
            threadId: msg.conversationId,
            subject: msg.subject || '(No Subject)',
            snippet: msg.bodyPreview || '',
            content: msg.body?.content || '',
            from: {
                name: msg.from?.emailAddress?.name || '',
                email: msg.from?.emailAddress?.address || ''
            },
            to: (msg.toRecipients || []).map(r => ({
                name: r.emailAddress?.name || '',
                email: r.emailAddress?.address || ''
            })),
            date: new Date(msg.receivedDateTime),
            read: msg.isRead,
            starred: msg.importance === 'high',
            labelIds: [],
            attachments: (msg.attachments || []).map(att => ({
                id: att.id,
                name: att.name,
                mimeType: att.contentType,
                size: att.size || 0,
                sizeFormatted: this.formatFileSize(att.size || 0)
            }))
        };
    }
    
    /**
     * Fetch single email details
     */
    async fetchEmailDetails(accessToken, messageId) {
        const url = `https://graph.microsoft.com/v1.0/me/messages/${messageId}`;
        const params = new URLSearchParams({
            '$select': 'id,subject,bodyPreview,body,from,toRecipients,receivedDateTime,isRead,importance,hasAttachments,attachments,conversationId'
        });
        
        const res = await fetch(`${url}?${params.toString()}`, {
            headers: { 
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            }
        });
        
        if (!res.ok) {
            const error = await res.json().catch(() => ({}));
            throw new Error(`Outlook API error: ${res.status} - ${error.error?.message || 'Unknown error'}`);
        }
        
        const msg = await res.json();
        return this.transformEmail(msg);
    }
    
    /**
     * Format file size in human-readable format
     */
    formatFileSize(bytes) {
        if (bytes === 0) return '0 B';
        const k = 1024;
        const sizes = ['B', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i];
    }
    
    /**
     * Send email via Microsoft Graph API
     */
    async sendEmail(accessToken, { to, subject, content }) {
        const toRecipients = (Array.isArray(to) ? to : [to]).map(email => ({
            emailAddress: {
                address: email
            }
        }));
        
        const message = {
            subject,
            body: {
                contentType: 'HTML',
                content
            },
            toRecipients
        };
        
        const url = 'https://graph.microsoft.com/v1.0/me/sendMail';
        const res = await fetch(url, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ message })
        });
        
        if (!res.ok) {
            const error = await res.json().catch(() => ({}));
            throw new Error(`Outlook send error: ${res.status} - ${error.error?.message || 'Unknown error'}`);
        }
        
        // sendMail returns 202 Accepted with no body
        return { success: true };
    }
    
    /**
     * Mark email as read
     */
    async markAsRead(accessToken, messageId) {
        const url = `https://graph.microsoft.com/v1.0/me/messages/${messageId}`;
        const res = await fetch(url, {
            method: 'PATCH',
            headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                isRead: true
            })
        });
        
        if (!res.ok) {
            const error = await res.json().catch(() => ({}));
            throw new Error(`Outlook modify error: ${res.status} - ${error.error?.message || 'Unknown error'}`);
        }
        
        return await res.json();
    }
    
    /**
     * Toggle importance (Outlook's version of star)
     */
    async toggleStar(accessToken, messageId, starred) {
        const url = `https://graph.microsoft.com/v1.0/me/messages/${messageId}`;
        const res = await fetch(url, {
            method: 'PATCH',
            headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                importance: starred ? 'high' : 'normal'
            })
        });
        
        if (!res.ok) {
            const error = await res.json().catch(() => ({}));
            throw new Error(`Outlook modify error: ${res.status} - ${error.error?.message || 'Unknown error'}`);
        }
        
        return await res.json();
    }
    
    /**
     * Move to trash
     */
    async trash(accessToken, messageId) {
        const url = `https://graph.microsoft.com/v1.0/me/messages/${messageId}/move`;
        const res = await fetch(url, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                destinationId: 'deleteditems'
            })
        });
        
        if (!res.ok) {
            const error = await res.json().catch(() => ({}));
            throw new Error(`Outlook move error: ${res.status} - ${error.error?.message || 'Unknown error'}`);
        }
        
        return await res.json();
    }
    
    /**
     * Archive email (move to archive folder)
     */
    async archive(accessToken, messageId) {
        const url = `https://graph.microsoft.com/v1.0/me/messages/${messageId}/move`;
        const res = await fetch(url, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                destinationId: 'archive'
            })
        });
        
        if (!res.ok) {
            const error = await res.json().catch(() => ({}));
            throw new Error(`Outlook archive error: ${res.status} - ${error.error?.message || 'Unknown error'}`);
        }
        
        return await res.json();
    }
    
    /**
     * Get user profile
     */
    async getProfile(accessToken) {
        const url = 'https://graph.microsoft.com/v1.0/me';
        const res = await fetch(url, {
            headers: { 'Authorization': `Bearer ${accessToken}` }
        });
        
        if (!res.ok) {
            const error = await res.json().catch(() => ({}));
            throw new Error(`Outlook profile error: ${res.status} - ${error.error?.message || 'Unknown error'}`);
        }
        
        const data = await res.json();
        return {
            email: data.mail || data.userPrincipalName,
            displayName: data.displayName,
            id: data.id
        };
    }
}

module.exports = new OutlookService();
