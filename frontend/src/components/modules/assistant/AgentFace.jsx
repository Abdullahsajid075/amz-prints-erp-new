import React from 'react';

/** The robot of the website's chat button. */
export default function AgentFace({ className = '' }) {
  return (
    <span className={`erp-agent-orb ${className}`} aria-hidden="true">
      <svg viewBox="0 0 32 32">
        <path d="M16 8.5V5" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
        <circle cx="16" cy="4" r="2" fill="#fff" />
        <path d="M4.5 16v4M27.5 16v4" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
        <rect x="6.5" y="8.5" width="19" height="16" rx="6.5" fill="#fff" />
        <g fill="#8E2A00"><rect x="10.7" y="13" width="3" height="4.6" rx="1.5" /><rect x="18.3" y="13" width="3" height="4.6" rx="1.5" /></g>
        <path d="M13 20.4q3 2 6 0" fill="none" stroke="#8E2A00" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    </span>
  );
}
