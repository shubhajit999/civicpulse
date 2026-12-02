import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AuthSplitLayout, SecretInput } from '../../components/auth/AuthShowcasePanel.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { getRoleHomePath } from '../../utils/rbac.js';

export function AcceptInvitePage() {
  const navigate = useNavigate();
  const { acceptInvitation, login } = useAuth();

  const [inviteToken, setInviteToken] = useState('');
  const [name, setName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMessage('');

    const cleanedToken = inviteToken.trim();
    const cleanedName = name.trim();
    const cleanedPhone = phoneNumber.trim();

    if (cleanedToken.length < 16) {
      setErrorMessage('Please enter a valid invitation token.');
      return;
    }
    if (cleanedName.length < 2) {
      setErrorMessage('Full name must be at least 2 characters long.');
      return;
    }
    if (cleanedPhone.replace(/\D/g, '').length < 7) {
      setErrorMessage('Please enter a valid phone number.');
      return;
    }
    if (password.length < 10) {
      setErrorMessage('Staff account password must be at least 10 characters long.');
      return;
    }

    setIsSubmitting(true);
    try {
      const activatedUser = await acceptInvitation({
        token: cleanedToken,
        name: cleanedName,
        phone_number: cleanedPhone,
        password,
      });

      try {
        const session = await login({ email: activatedUser.email, password });
        if (session.activeMemberships.length > 1 && !session.activeMembership) {
          navigate('/select-workspace', { replace: true });
          return;
        }
        if (session.activeMembership) {
          navigate(getRoleHomePath(session.activeMembership.role), { replace: true });
          return;
        }
      } catch {
        // Fallback to manual login if immediate sign-in cannot run.
      }

      navigate('/login', {
        replace: true,
        state: {
          prefilledEmail: activatedUser.email,
          successNotice: 'Staff invitation accepted. Please sign in with your credentials.',
        },
      });
    } catch (err) {
      setErrorMessage(err.userMessage || 'Unable to accept invitation.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthSplitLayout
      badge="Staff & Admin Onboarding"
      title="Activate your organization or department workspace"
      subtitle="Organization Admins, Moderators, and Department Admins activate their scoped access using the single-use invitation token issued by an administrator."
      highlights={[
        'One-time tokens are hashed server-side and expire automatically.',
        'Role and organization or department scope are verified directly from your invite.',
        'Staff passwords require at least 10 characters for workspace security.',
      ]}
    >
      <div>
        <span className="inline-block text-xs font-bold uppercase tracking-wider text-[#087A50]">
          Invitation Activation
        </span>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#172B24]">
          Activate Staff Invitation
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Organization Admins, Department Admins, and Moderators activate accounts using their
          single-use invitation token.
        </p>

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
            <label htmlFor="invite-token" className="block text-sm font-semibold text-[#172B24]">
              Invitation Token
            </label>
            <SecretInput
              id="invite-token"
              autoComplete="off"
              required
              value={inviteToken}
              onChange={(e) => setInviteToken(e.target.value)}
              placeholder="Paste your one-time invitation token"
              className="font-mono"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="invite-name" className="block text-sm font-semibold text-[#172B24]">
                Full Name
              </label>
              <input
                id="invite-name"
                type="text"
                autoComplete="name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                placeholder="Priya Nair"
              />
            </div>

            <div>
              <label htmlFor="invite-phone" className="block text-sm font-semibold text-[#172B24]">
                Phone Number
              </label>
              <input
                id="invite-phone"
                type="tel"
                autoComplete="tel"
                required
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                placeholder="+91 98765 43211"
              />
            </div>
          </div>

          <div>
            <label htmlFor="invite-password" className="block text-sm font-semibold text-[#172B24]">
              Password (minimum 10 characters)
            </label>
            <SecretInput
              id="invite-password"
              autoComplete="new-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Choose a strong password"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-xl bg-[#087A50] px-4 py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#075B3D] focus:outline-none focus:ring-2 focus:ring-[#087A50] focus:ring-offset-2 disabled:opacity-60"
          >
            {isSubmitting ? 'Activating...' : 'Activate Account'}
          </button>
        </form>

        <div className="mt-6 border-t border-emerald-900/10 pt-4 text-center text-xs text-slate-600">
          Already activated?{' '}
          <Link to="/login" className="font-semibold text-[#075B3D] hover:underline">
            Sign in
          </Link>
        </div>
      </div>
    </AuthSplitLayout>
  );
}
