/**
 * useDocumentTitle Hook
 * Dynamically updates the browser tab title
 */
import { useEffect } from 'react';

export function useDocumentTitle(title: string, suffix: string = 'Genofx') {
    useEffect(() => {
        const previousTitle = document.title;

        if (title) {
            document.title = `${title} | ${suffix}`;
        } else {
            document.title = suffix;
        }

        // Cleanup: restore previous title on unmount
        return () => {
            document.title = previousTitle;
        };
    }, [title, suffix]);
}

/**
 * Set document title imperatively (for real-time updates)
 */
export function setDocumentTitle(title: string, suffix: string = 'Genofx') {
    if (title) {
        document.title = `${title} | ${suffix}`;
    } else {
        document.title = suffix;
    }
}
