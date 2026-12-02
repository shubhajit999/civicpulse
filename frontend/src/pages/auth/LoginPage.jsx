import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AuthSplitLayout, SecretInput } from '../../components/auth/AuthShowcasePanel.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { canMembershipAccessPath, getRoleHomePath } from '../../utils/rbac.js';

export function LoginPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { login, sessionNotice, clearSessionNotice } = useAuth();

  const prefilledEmail = location.state?.prefilledEmail || '';
  const successNotice = location.state?.successNotice || '';

  const [email, setEmail] = useState(prefilledEmail);
  const [password, setPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMessage('');
    clearSessionNotice();

    if (!email.trim() || !password) {
      setErrorMessage('Please enter both your email address and password.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await login({ email: email.trim(), password });
      if (result.activeMemberships.length > 1 && !result.activeMembership) {
        navigate('/select-workspace', { replace: true });
        return;
      }

      if (result.activeMembership) {
        const defaultHome = getRoleHomePath(result.activeMembership.role);
        const fromPath = location.state?.from?.pathname;
        const fromSearch = location.state?.from?.search || '';
        const targetPath =
          fromPath && canMembershipAccessPath(result.activeMembership, fromPath)
            ? `${fromPath}${fromSearch}`
            : defaultHome;
        navigate(targetPath, { replace: true });
        return;
      }

      navigate('/unauthorized', { replace: true });
    } catch (err) {
      setErrorMessage(err.userMessage || 'Invalid email or password.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthSplitLayout
      badge="CivicPulse Account Access"
      title="Welcome back to CivicPulse"
      subtitle="Sign in to submit civic reports, review live status timelines, or manage issues in your authorized organization or department workspace."
      highlights={[
        'Citizens can submit new reports, view private photos, and request reopens.',
        'Staff and admins access strictly scoped organization or department queues.',
        'Multi-role accounts can switch workspaces seamlessly after sign-in.',
      ]}
    >
      <div>
        <span className="inline-block text-xs font-bold uppercase tracking-wider text-[#087A50]">
          Secure Sign In
        </span>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#172B24]">
          Sign In to CivicPulse
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Access your citizen dashboard or scoped organization workspace.
        </p>

        {sessionNotice && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900"
          >
            {sessionNotice}
          </div>
        )}

        {successNotice && (
          <div
            role="status"
            className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-[#075B3D]"
          >
            {successNotice}
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800"
          >
            {errorMessage}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
          <div>
            <label htmlFor="login-email" className="block text-sm font-semibold text-[#172B24]">
              Email Address
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
              placeholder="you@example.com"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="block text-sm font-semibold text-[#172B24]">
              Password
            </label>
            <SecretInput
              id="login-password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-xl bg-[#FACC15] px-4 py-3 text-sm font-bold text-[#172B24] shadow-sm transition-colors hover:bg-yellow-300 focus:outline-none focus:ring-2 focus:ring-[#FACC15] focus:ring-offset-2 disabled:opacity-60"
          >
            {isSubmitting ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <div className="mt-6 flex flex-col gap-2 border-t border-emerald-900/10 pt-4 text-xs text-slate-600 sm:flex-row sm:justify-between">
          <Link to="/register" className="font-semibold text-[#075B3D] hover:underline">
            Create citizen account
          </Link>
          <Link to="/accept-invite" className="font-semibold text-[#075B3D] hover:underline">
            Have a staff invite? Activate here
          </Link>
        </div>
      </div>
    </AuthSplitLayout>
  );
}
