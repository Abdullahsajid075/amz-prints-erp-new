import React from 'react';
import BrandLockup from '@/components/layout/BrandLockup';

const COMPANY = { name: 'AMZ Prints', tagline: 'Enterprise Resource Planning', logo: '' };

/** The look of the sign-in page, for the pages around it that also open without a login. */
export default function SignInPage({ testId, children }) {
  return (
    <div className="erp-login" data-testid={testId}>
      <section className="erp-login-branding">
        <BrandLockup company={COMPANY} accent="#c84208" invert />
        <div className="erp-login-branding-copy">
          <h2>Print operations,<br />in one workspace.</h2>
          <p>Manage orders, production, inventory, and payments from AMZ Prints ERP.</p>
        </div>
        <p className="erp-login-branding-note">Authorized staff access</p>
      </section>
      <section className="erp-login-content">
        <div className="erp-login-card">
          <div className="erp-login-mobile-brand"><BrandLockup company={COMPANY} accent="#c84208" /></div>
          {children}
        </div>
      </section>
    </div>
  );
}
