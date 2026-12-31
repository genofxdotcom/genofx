import CONFIG from "@/config/env";

export interface CalendarEvent {
    id: string;
    title: string;
    start: Date;
    end: Date;
    allDay?: boolean;
    source: 'google' | 'outlook' | 'database' | 'local';
    sourceId?: string; // ID of the calendar/table it came from
    metadata?: any; // Original event object
    color?: string;
    description?: string;
    location?: string;
    attendees?: any[];
}

interface CalendarSource {
    id: string;
    name: string;
    type: 'google' | 'outlook' | 'database';
    color: string;
    enabled: boolean;
}

// Base API URL
const API_BASE = `${CONFIG.API_BASE}/api/calendar`;

class CalendarService {
    private authFetch: any;

    setAuthFetch(authFetch: any) {
        this.authFetch = authFetch;
    }

    /**
     * Fetch all events from backend
     */
    async getAllEvents(start: Date, end: Date, activeSources: string[], workspaceId: string): Promise<CalendarEvent[]> {
        try {
            const params = new URLSearchParams({
                workspaceId,
                start: start.toISOString(),
                end: end.toISOString()
            });

            if (activeSources && activeSources.length > 0) {
                params.append('source', activeSources.join(','));
            }

            const res = await fetch(`${API_BASE}/events?${params}`);
            if (!res.ok) {
                console.error('Failed to fetch events:', res.status);
                return [];
            }

            const data = await res.json();
            return (data.events || []).map((e: any) => ({
                ...e,
                start: new Date(e.start),
                end: new Date(e.end)
            }));
        } catch (error) {
            console.error('Error fetching calendar events:', error);
            return [];
        }
    }

    /**
     * Create a new local event
     */
    async createEvent(event: Omit<CalendarEvent, 'id'>, workspaceId: string): Promise<CalendarEvent> {
        const res = await fetch(`${API_BASE}/events`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ workspaceId, event })
        });

        if (!res.ok) {
            throw new Error('Failed to create event');
        }

        const data = await res.json();
        return {
            ...data.event,
            start: new Date(data.event.start),
            end: new Date(data.event.end)
        };
    }

    /**
     * Update an event
     */
    async updateEvent(event: CalendarEvent): Promise<CalendarEvent> {
        const res = await fetch(`${API_BASE}/events/${event.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ updates: event })
        });

        if (!res.ok) {
            throw new Error('Failed to update event');
        }

        return event;
    }

    /**
     * Delete an event
     */
    async deleteEvent(id: string, source: string = 'database'): Promise<void> {
        const res = await fetch(`${API_BASE}/events/${id}`, {
            method: 'DELETE'
        });

        if (!res.ok) {
            throw new Error('Failed to delete event');
        }
    }

    /**
     * Trigger manual sync for a connection
     */
    async syncConnection(connectionId: string, workspaceId: string, options: { start?: Date; end?: Date; fullSync?: boolean } = {}): Promise<any> {
        const res = await fetch(`${API_BASE}/sync/${connectionId}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                workspaceId,
                ...options
            })
        });

        if (!res.ok) {
            throw new Error('Failed to sync calendar');
        }

        return await res.json();
    }

    /**
     * Get sync status for a connection
     */
    async getSyncStatus(connectionId: string): Promise<any> {
        const res = await fetch(`${API_BASE}/sync/status/${connectionId}`);
        
        if (!res.ok) {
            throw new Error('Failed to fetch sync status');
        }

        return await res.json();
    }
}

export const calendarService = new CalendarService();
