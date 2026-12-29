import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Lock, Mail, AlertCircle, Package, ArrowRight, UserRound } from 'lucide-react';
import { authAPI } from '@/services/api';
import { tokenStorage } from '@/services/tokenStorage';
import { clearGasCache } from '@/services/gasClient';
import BrandLockup from '@/components/layout/BrandLockup';

const BRAND_CACHE_KEY = 'amz_erp_brand_v2';

const DEFAULT_COMPANY = {
  name: 'AMZ Prints',
  tagline: 'Enterprise Resource Planning',
  logo: '',
};

/** Local cache only — no BrandProvider / no network on this page. */
function readFrozenBrand() {
  try {
    const raw = localStorage.getItem(BRAND_CACHE_KEY);
    if (!raw) return { company: DEFAULT_COMPANY };
    const parsed = JSON.parse(raw);
    const company = { ...DEFAULT_COMPANY, ...(parsed?.company || {}) };
    if (parsed?.companyLogo && !company.logo) company.logo = parsed.companyLogo;
    return { company };
  } catch {
    return { company: DEFAULT_COMPANY };
  }
}

/**
 * Standalone login page — NOT under BrandProvider / AuthProvider.
 * Customers can track orders without login via /track (linked below).
 */
const Login = () => {
  const { company } = useMemo(() => readFrozenBrand(), []);
  const [credentials, setCredentials] = useState({ email: '', password: '' });
  const [loginError, setLoginError] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    setLoginLoading(true);
    try {
      const response = await authAPI.login(credentials);
      const { token, user } = response.data || {};
      if (!token) {
        setLoginError('Login failed — no token returned.');
        return;
      }
      tokenStorage.setToken(token);
      tokenStorage.setUser(user || null);
      clearGasCache();
      window.location.assign('/overview');
    } catch (error) {
      setLoginError(
        error?.response?.data?.message
        || 'Login failed. Please check your credentials.'
      );
    } finally {
      setLoginLoading(false);
    }
  };

  return (
    <div className="erp-login" data-testid="login-page">
      <section className="erp-login-branding">
        <BrandLockup company={company} accent="#c84208" invert />
        <div className="erp-login-branding-copy">
          <h2>Print operations,<br />in one workspace.</h2>
          <p>Manage orders, production, inventory, and payments from AMZ Prints ERP.</p>
        </div>
        <p className="erp-login-branding-note">Authorized staff access</p>
      </section>

      <section className="erp-login-content">
        <div className="erp-login-card" data-testid="login-card">
          <div className="erp-login-mobile-brand">
            <BrandLockup company={company} accent="#c84208" />
          </div>
          <div className="mb-6">
            <h1 className="erp-login-title">Sign in</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Enter your staff email or username to open the ERP.
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-5" autoComplete="on" data-testid="admin-tab-content">
            {loginError && (
              <Alert variant="destructive" data-testid="login-error">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{loginError}</AlertDescription>
              </Alert>
            )}
            <div className="space-y-2">
              <Label htmlFor="email" className="text-sm font-semibold text-ink">
                Email / Username
              </Label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <Input
                  id="email"
                  name="username"
                  type="text"
                  autoComplete="username"
                  placeholder="Enter your email or username"
                  value={credentials.email}
                  onChange={(e) => setCredentials((prev) => ({ ...prev, email: e.target.value }))}
                  className="pl-10 h-11 rounded-xl"
                  required
                  data-testid="login-email-input"
                />
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="password" className="text-sm font-semibold text-ink">
                  Password
                </Label>
                <Link to="/forgot" className="text-sm font-semibold text-[#a73206] underline" data-testid="login-forgot-password-link">Forgot password?</Link>
              </div>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <Input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={credentials.password}
                  onChange={(e) => setCredentials((prev) => ({ ...prev, password: e.target.value }))}
                  className="pl-10 h-11 rounded-xl"
                  required
                  data-testid="login-password-input"
                />
              </div>
            </div>
            <Button
              type="submit"
              className="w-full h-11 text-sm font-bold rounded-lg justify-between"
              disabled={loginLoading}
              data-testid="login-submit-button"
            >
              {loginLoading ? 'Signing in…' : 'Sign In'} <ArrowRight aria-hidden="true" />
            </Button>
          </form>

          <nav className="erp-login-links" aria-label="Customer links">
            <Link to="/portal"><UserRound aria-hidden="true" /> Customer portal <ArrowRight aria-hidden="true" /></Link>
            <Link to="/track" data-testid="login-track-order-link">
              <Package aria-hidden="true" /> Track your order <ArrowRight aria-hidden="true" />
            </Link>
          </nav>
        </div>
      </section>
    </div>
  );
};

export default Login;
