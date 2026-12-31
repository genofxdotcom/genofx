/**
 * Hook to get responsive ad heights based on screen size
 * Mobile: 50px, Tablet: 75px, Desktop: 100px
 */

import { useEffect, useState } from 'react';

export const useResponsiveAdHeight = () => {
  const [adHeight, setAdHeight] = useState({ min: 100, max: 120 });

  useEffect(() => {
    const updateHeight = () => {
      const width = window.innerWidth;
      
      if (width < 768) {
        // Mobile: < 768px
        setAdHeight({ min: 50, max: 60 });
      } else if (width < 1200) {
        // Tablet: 768px - 1199px
        setAdHeight({ min: 75, max: 90 });
      } else {
        // Desktop: >= 1200px
        setAdHeight({ min: 100, max: 120 });
      }
    };

    // Set initial height
    updateHeight();

    // Update on window resize
    window.addEventListener('resize', updateHeight);
    return () => window.removeEventListener('resize', updateHeight);
  }, []);

  return adHeight;
};
