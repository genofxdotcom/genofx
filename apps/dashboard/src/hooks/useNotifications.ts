/**
 * Desktop Push Notifications Hook
 * Requests permission and shows native desktop notifications.
 * Used for: new emails, deploy status, AI completion.
 */
import { useEffect, useCallback, useRef } from 'react';

export function useNotifications() {
  const permission = useRef(Notification?.permission || 'default');

  useEffect(() => {
    if (!('Notification' in window)) return;
    if (Notification.permission === 'default') {
      Notification.requestPermission().then(p => { permission.current = p; });
    }
  }, []);

  const notify = useCallback((title: string, options?: { body?: string; icon?: string; tag?: string; onClick?: () => void }) => {
    if (!('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;

    const n = new Notification(title, {
      body: options?.body,
      icon: options?.icon || '/genofx-icon.png',
      tag: options?.tag, // prevents duplicate notifications with same tag
      silent: false,
    });

    if (options?.onClick) {
      n.onclick = () => { window.focus(); options.onClick!(); n.close(); };
    }

    // Auto-close after 8 seconds
    setTimeout(() => n.close(), 8000);
  }, []);

  const notifyEmail = useCallback((from: string, subject: string) => {
    notify(`New email from ${from}`, { body: subject, tag: `email-${Date.now()}` });
  }, [notify]);

  const notifyDeploy = useCallback((siteName: string, status: 'success' | 'failure') => {
    notify(
      status === 'success' ? `${siteName} deployed` : `${siteName} deploy failed`,
      { body: status === 'success' ? 'Your site is live!' : 'Check the deploy logs for details.', tag: `deploy-${siteName}` }
    );
  }, [notify]);

  const notifyAI = useCallback((projectName: string) => {
    notify('AI agent chatbot complete', { body: `${projectName} — generation finished.`, tag: `ai-${projectName}` });
  }, [notify]);

  return { notify, notifyEmail, notifyDeploy, notifyAI, isSupported: 'Notification' in window };
}
