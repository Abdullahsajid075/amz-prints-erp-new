import React from 'react';

export default function AppLoader({ compact = false, label = 'Loading ERP' }) {
  return (
    <div className={compact ? 'erp-app-loader erp-app-loader-compact' : 'erp-app-loader'} role="status" aria-label={label}>
      <img src="/amz-erp-icon.png" width={64} height={64} alt="" />
    </div>
  );
}
