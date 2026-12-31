/**
 * Gmail Service
 * Fetches emails using Gmail API
 */

class GmailService {
    /**
     * Fetch emails from Gmail inbox
     * @param {string} accessToken - Valid Gmail OAuth token
     * @param {object} options - Query options { folderId, maxResults, pageToken }
     * @returns {Promise<{ emails: Array, nextPageToken: string }>}
     */
    async fetchEmails(accessToken, options = {}) {
        const { folderId = 'inbox', maxResults = 50, pageToken } = options;
        
        // Build query based on folder
        let query = '';
        switch (folderId) {
            case 'inbox': query = 'in:inbox'; break;
            case 'sent': query = 'in:sent'; break;
            case 'drafts': query = 'in:drafts'; break;
            case 'starred': query = 'is:starred'; break;
            case 'spam': query = 'in:spam'; break;
            case 'trash': query = 'in:trash'; break;
            default: query = 'in:inbox';
        }
        
        // List messages
        const listUrl = `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(query)}&maxResults=${maxResults}${pageToken ? `&pageToken=${pageToken}` : ''}`;
        const listRes = await fetch(listUrl, {
            headers: { 'Authorization': `Bearer ${accessToken}` }
        });
        
        if (!listRes.ok) {
            const error = await listRes.json().catch(() => ({}));
            throw new Error(`Gmail API error: ${listRes.status} - ${error.error?.message || 'Unknown error'}`);
        }
        
        const listData = await listRes.json();
        const messageIds = listData.messages || [];
        
        // Fetch full message details for each (in parallel)
        const emailPromises = messageIds.map(msg => this.fetchEmailDetails(accessToken, msg.id));
        const emails = await Promise.all(emailPromises);
        
        return {
            emails,
            nextPageToken: listData.nextPageToken
        };
    }
    
    /**
     * Fetch single email details
     */
    async fetchEmailDetails(accessToken, messageId) {
        const url = `https://gmail.googleapis.com/gmail/v1/users/me/messages/${messageId}?format=full`;
        const res = await fetch(url, {
            headers: { 'Authorization': `Bearer ${accessToken}` }
        });
        
        if (!res.ok) {
            const error = await res.json().catch(() => ({}));
            throw new Error(`Gmail API error: ${res.status} - ${error.error?.message || 'Unknown error'}`);
        }
        
        const data = await res.json();
        
        // Parse headers
        const headers = data.payload.headers || [];
        const getHeader = (name) => headers.find(h => h.name.toLowerCase() === name.toLowerCase())?.value || '';
        
        const subject = getHeader('Subject');
        const from = getHeader('From');
        const to = getHeader('To');
        const date = getHeader('Date');
        
        // Parse email body
        const body = this.parseBody(data.payload);
        const snippet = data.snippet || '';
        
        // Check if read
        const isRead = !data.labelIds?.includes('UNREAD');
        const isStarred = data.labelIds?.includes('STARRED');
        
        return {
            id: data.id,
            threadId: data.threadId,
            subject,
            snippet,
            content: body.html || body.text,
            from: this.parseEmailAddress(from),
            to: to.split(',').map(t => this.parseEmailAddress(t.trim())),
            date: new Date(parseInt(data.internalDate)),
            read: isRead,
            starred: isStarred,
            labelIds: data.labelIds || [],
            attachments: this.parseAttachments(data.payload)
        };
    }
    
    /**
     * Parse email body from payload
     */
    parseBody(payload) {
        let html = '';
        let text = '';
        
        const findPart = (part, mimeType) => {
            if (part.mimeType === mimeType && part.body?.data) {
                return Buffer.from(part.body.data, 'base64').toString('utf-8');
            }
            if (part.parts) {
                for (const subPart of part.parts) {
                    const found = findPart(subPart, mimeType);
                    if (found) return found;
                }
            }
            return null;
        };
        
        html = findPart(payload, 'text/html') || '';
        text = findPart(payload, 'text/plain') || '';
        
        return { html, text };
    }
    
    /**
     * Parse email address "Name <email@example.com>" -> { name, email }
     */
    parseEmailAddress(str) {
        if (!str) return { name: '', email: '' };
        const match = str.match(/^(.*?)\s*<([^>]+)>$/);
        if (match) {
            return { name: match[1].trim(), email: match[2].trim() };
        }
        return { name: str, email: str };
    }
    
    /**
     * Parse attachments from payload
     */
    parseAttachments(payload) {
        const attachments = [];
        
        const findAttachments = (part) => {
            if (part.filename && part.body?.attachmentId) {
                attachments.push({
                    id: part.body.attachmentId,
                    name: part.filename,
                    mimeType: part.mimeType,
                    size: part.body.size || 0,
                    sizeFormatted: this.formatFileSize(part.body.size || 0)
                });
            }
            if (part.parts) {
                part.parts.forEach(findAttachments);
            }
        };
        
        findAttachments(payload);
        return attachments;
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
     * Send email via Gmail API
     */
    async sendEmail(accessToken, { to, subject, content, threadId }) {
        // Create MIME message
        const toHeader = Array.isArray(to) ? to.join(', ') : to;
        const message = [
            `To: ${toHeader}`,
            `Subject: ${subject}`,
            'Content-Type: text/html; charset=utf-8',
            '',
            content
        ].join('\n');
        
        // Base64 encode (URL-safe)
        const encodedMessage = Buffer.from(message)
            .toString('base64')
            .replace(/\+/g, '-')
            .replace(/\//g, '_')
            .replace(/=+$/, '');
        
        const url = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
        const res = await fetch(url, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                raw: encodedMessage,
                threadId
            })
        });
        
        if (!res.ok) {
            const error = await res.json().catch(() => ({}));
            throw new Error(`Gmail send error: ${res.status} - ${error.error?.message || 'Unknown error'}`);
        }
        
        return await res.json();
    }
    
    /**
     * Mark email as read
     */
    async markAsRead(accessToken, messageId) {
        const url = `https://gmail.googleapis.com/gmail/v1/users/me/messages/${messageId}/modify`;
        const res = await fetch(url, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                removeLabelIds: ['UNREAD']
            })
        });
        
        if (!res.ok) {
            throw new Error(`Gmail modify error: ${res.status}`);
        }
        
        return await res.json();
    }
    
    /**
     * Toggle star
     */
    async toggleStar(accessToken, messageId, starred) {
        const url = `https://gmail.googleapis.com/gmail/v1/users/me/messages/${messageId}/modify`;
        const res = await fetch(url, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                [starred ? 'addLabelIds' : 'removeLabelIds']: ['STARRED']
            })
        });
        
        if (!res.ok) {
            throw new Error(`Gmail modify error: ${res.status}`);
        }
        
        return await res.json();
    }
    
    /**
     * Move to trash
     */
    async trash(accessToken, messageId) {
        const url = `https://gmail.googleapis.com/gmail/v1/users/me/messages/${messageId}/trash`;
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${accessToken}` }
        });
        
        if (!res.ok) {
            throw new Error(`Gmail trash error: ${res.status}`);
        }
        
        return await res.json();
    }
    
    /**
     * Archive email (remove from inbox)
     */
    async archive(accessToken, messageId) {
        const url = `https://gmail.googleapis.com/gmail/v1/users/me/messages/${messageId}/modify`;
        const res = await fetch(url, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                removeLabelIds: ['INBOX']
            })
        });
        
        if (!res.ok) {
            throw new Error(`Gmail archive error: ${res.status}`);
        }
        
        return await res.json();
    }
    
    /**
     * Get user profile
     */
    async getProfile(accessToken) {
        const url = 'https://gmail.googleapis.com/gmail/v1/users/me/profile';
        const res = await fetch(url, {
            headers: { 'Authorization': `Bearer ${accessToken}` }
        });
        
        if (!res.ok) {
            throw new Error(`Gmail profile error: ${res.status}`);
        }
        
        const data = await res.json();
        return {
            email: data.emailAddress,
            messagesTotal: data.messagesTotal,
            threadsTotal: data.threadsTotal
        };
    }
}

module.exports = new GmailService();
