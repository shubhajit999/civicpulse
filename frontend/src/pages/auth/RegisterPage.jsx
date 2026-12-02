import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AuthSplitLayout, SecretInput } from '../../components/auth/AuthShowcasePanel.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { getRoleHomePath } from '../../utils/rbac.js';

export function RegisterPage() {
  const navigate = useNavigate();
  const { registerCitizen, login } = useAuth();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMessage('');

    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedPhone = phoneNumber.trim();

    if (trimmedName.length < 2) {
      setErrorMessage('Full name must be at least 2 characters long.');
      return;
    }
    if (!trimmedEmail) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }
    if (trimmedPhone.replace(/\D/g, '').length < 7) {
      setErrorMessage('Please enter a valid phone number (at least 7 digits).');
      return;
    }
    if (password.length < 8) {
      setErrorMessage('Password must be at least 8 characters long.');
      return;
    }

    setIsSubmitting(true);
    try {
      await registerCitizen({
        name: trimmedName,
        email: trimmedEmail,
        phone_number: trimmedPhone,
        password,
      });

      const session = await login({ email: trimmedEmail, password });
      if (session.activeMembership) {
        navigate(getRoleHomePath(session.activeMembership.role), { replace: true });
      } else {
        navigate('/login', {
          replace: true,
          state: {
            prefilledEmail: trimmedEmail,
            successNotice: 'Registration succeeded. Please sign in to continue.',
          },
        });
      }
    } catch (err) {
      setErrorMessage(err.userMessage || 'Unable to complete citizen registration.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthSplitLayout
      badge="Citizen Onboarding"
      title="Join CivicPulse for your neighborhood or campus"
      subtitle="Create a free citizen account to report infrastructure, sanitation, lighting, or facility problems and receive transparent progress updates."
      highlights={[
        'Exact contact details and coordinates remain private to authorized staff.',
        'Upload photo evidence and pin exact locations on the interactive map.',
        'Rate resolutions and submit reopen requests if an issue persists.',
      ]}
    >
      <div>
        <span className="inline-block text-xs font-bold uppercase tracking-wider text-[#087A50]">
          New Citizen Account
        </span>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#172B24]">
          Citizen Registration
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Create your citizen account to submit and track civic or campus issues.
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
            <label htmlFor="reg-name" className="block text-sm font-semibold text-[#172B24]">
              Full Name
            </label>
            <input
              id="reg-name"
              type="text"
              autoComplete="name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
              placeholder="Aarav Mehta"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="reg-email" className="block text-sm font-semibold text-[#172B24]">
                Email Address
              </label>
              <input
                id="reg-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                placeholder="citizen@example.com"
              />
            </div>

            <div>
              <label htmlFor="reg-phone" className="block text-sm font-semibold text-[#172B24]">
                Phone Number
              </label>
              <input
                id="reg-phone"
                type="tel"
                autoComplete="tel"
                required
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
                placeholder="+91 98765 43210"
              />
            </div>
          </div>

          <div>
            <label htmlFor="reg-password" className="block text-sm font-semibold text-[#172B24]">
              Password (minimum 8 characters)
            </label>
            <SecretInput
              id="reg-password"
              autoComplete="new-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Create a strong password"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-xl bg-[#FACC15] px-4 py-3 text-sm font-bold text-[#172B24] shadow-sm transition-colors hover:bg-yellow-300 focus:outline-none focus:ring-2 focus:ring-[#FACC15] focus:ring-offset-2 disabled:opacity-60"
          >
            {isSubmitting ? 'Creating account...' : 'Create Citizen Account'}
          </button>
        </form>

        <div className="mt-6 flex flex-col gap-2 border-t border-emerald-900/10 pt-4 text-xs text-slate-600 sm:flex-row sm:justify-between">
          <span>
            Already registered?{' '}
            <Link to="/login" className="font-semibold text-[#075B3D] hover:underline">
              Sign in
            </Link>
          </span>
          <Link to="/accept-invite" className="font-semibold text-[#075B3D] hover:underline">
            Activate Staff Invite
          </Link>
        </div>
      </div>
    </AuthSplitLayout>
  );
}
