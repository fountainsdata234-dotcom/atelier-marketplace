import React from 'react';

interface LuminaMascotProps {
  className?: string;
}

export const LuminaMascot: React.FC<LuminaMascotProps> = ({ className = '' }) => (
  <span className={`lumina-mascot ${className}`} aria-hidden="true">
    <span className="lumina-mascot-antenna" />
    <span className="lumina-mascot-face">
      <span className="lumina-mascot-eyes"><span /><span /></span>
      <span className="lumina-mascot-mouth" />
    </span>
  </span>
);
