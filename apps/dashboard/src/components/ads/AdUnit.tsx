/**
 * AdUnit — Simple re-export of DisplayAd (upgrade pill)
 * No ad network, no sponsorship system. Just upgrade prompt for free users.
 */
import React from 'react';
import { DisplayAd } from './DisplayAd';

interface AdUnitProps {
  type?: 'display' | 'inFeed';
  className?: string;
  style?: React.CSSProperties;
}

const AdUnit: React.FC<AdUnitProps> = ({ className = '', style = {} }) => {
  return <DisplayAd className={className} style={style} />;
};

export default AdUnit;
