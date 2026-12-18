import React, { useEffect, useState } from 'react';
import {
  createStaffUserWithAdminCredentials,
  fetchAuthStatus,
  loginWithCredentials,
  sendAdminResetCode,
  setupAdminAccount,
  verifyAdminResetCode,
  type AuthSession,
  type AuthStatus
} from '../utils/clientAuth';
import { PasswordField } from './PasswordField';

interface LoginScreenProps {
  onAuthenticated: (session: AuthSession) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onAuthenticated }) => {
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const [roleChoice, setRoleChoice] = useState<'admin' | 'staff'>('admin');
  const [userAction, setUserAction] = useState<'signin' | 'create'>('signin');
  const [forgotStep, setForgotStep] = useState<'idle' | 'blocked' | 'verify'>('idle');

  // Admin setup + sign in fields
  const [adminUsername, setAdminUsername] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // 2-step email verification reset fields
  const [resetMaskedEmail, setResetMaskedEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetInfo, setResetInfo] = useState('');

  // Create Staff User fields (authorized by Admin)
  const [adminAuthId, setAdminAuthId] = useState('');
  const [adminAuthPassword, setAdminAuthPassword] = useState('');
  const [newUserUsername, setNewUserUsername] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const refreshStatus = async () => {
    setStatus(null);
    const s = await fetchAuthStatus();
    setStatus(s);
  };

  useEffect(() => {
    let active = true;
    fetchAuthStatus().then((s) => {
      if (active) setStatus(s);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!status) return;

    setError('');
    setResetInfo('');
    setSubmitting(true);
    try {
      if (roleChoice === 'admin') {
        if (status.needsSetup) {
          const session = await setupAdminAccount(status.mode, adminUsername, email, password);
          onAuthenticated(session);
        } else if (forgotStep === 'verify') {
          const session = await verifyAdminResetCode(status.mode, resetCode, resetNewPassword);
          onAuthenticated(session);
        } else {
          const session = await loginWithCredentials(status.mode, identifier, password, 'admin');
          onAuthenticated(session);
        }
      } else if (!canCreateStaffUser || userAction === 'signin') {
        const session = await loginWithCredentials(status.mode, identifier, password, 'staff');
        onAuthenticated(session);
      } else {
        const session = await createStaffUserWithAdminCredentials(
          status.mode,
          adminAuthId,
          adminAuthPassword,
          newUserUsername,
          newUserEmail,
          newUserPassword
        );
        onAuthenticated(session);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartForgotPassword = async () => {
    if (!status) return;
    setError('');
    setResetInfo('');
    if (status.mode !== 'server' || !status.emailConfigured) {
      setForgotStep('blocked');
      return;
    }

    setSubmitting(true);
    try {
      const res = await sendAdminResetCode(status.mode);
      setResetMaskedEmail(res.maskedEmail);
      setResetCode('');
      setResetNewPassword('');
      setResetInfo(
        `2-Step verification code sent directly to Admin email (${res.maskedEmail}). Enter it below within 10 minutes.`
      );
      setForgotStep('verify');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send verification email.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendCode = async () => {
    if (!status) return;
    setError('');
    setSubmitting(true);
    try {
      const res = await sendAdminResetCode(status.mode);
      setResetMaskedEmail(res.maskedEmail);
      setResetInfo(
        `New 2-step verification code sent directly to Admin email (${res.maskedEmail}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resend verification code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClear = () => {
    setAdminUsername('');
    setIdentifier('');
    setEmail('');
    setPassword('');
    setResetCode('');
    setResetNewPassword('');
    setResetInfo('');
    setAdminAuthId('');
    setAdminAuthPassword('');
    setNewUserUsername('');
    setNewUserEmail('');
    setNewUserPassword('');
    setError('');
  };

  const canCreateStaffUser = Boolean(status && status.staffCount < status.maxStaffUsers);
  const effectiveUserAction: 'signin' | 'create' = canCreateStaffUser ? userAction : 'signin';

  const submitLabel = (() => {
    if (submitting) return 'Please wait...';
    if (roleChoice === 'admin') {
      if (status?.needsSetup) return 'Create Admin & Enter';
      if (forgotStep === 'verify') return 'Verify & Reset Password';
      return 'Admin Sign In';
    }
    return effectiveUserAction === 'signin' ? 'User Sign In' : 'Create & Enter';
  })();

  return (
    <div className="min-h-screen flex items-center justify-center p-3">
      <div className="bevel-out w-full max-w-[375px] shadow-2xl">
        {/* Classic Title Bar */}
        <div className="saral-titlebar">
          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center justify-center w-3.5 h-3.5 bg-amber-300 text-[#0a246a] font-extrabold text-[9px] border border-white leading-none">
              AT
            </span>
            <span>
              Advance Tracker — {roleChoice === 'admin' ? 'Admin Login' : 'User Portal'}
            </span>
          </div>
          {status?.serverError && (
            <div className="flex items-center gap-1">
              <span className="text-[10.5px] px-1.5 font-semibold bg-[#ffcccc] text-[#800000]">
                MongoDB Error
              </span>
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="p-2.5 bg-[#d4d0c8] space-y-2">
          {!status ? (
            <div className="bevel-in bg-white p-3 text-center text-[11px]">
              Checking account configuration...
            </div>
          ) : status.serverError ? (
            <div className="space-y-2">
              <div className="bevel-in bg-[#ffe4e4] border border-[#b91c1c] p-2 text-[11px] text-[#7f1d1d] space-y-1.5">
                <div className="font-bold text-[11px]">MongoDB Connection / Permission Error</div>
                <div className="font-mono text-[10.5px] bg-white/80 border border-[#fca5a5] p-1 break-words">
                  {status.serverError}
                </div>
                <div className="text-[10.5px] leading-snug text-black">
                  In <strong>MongoDB Atlas → Database Access</strong>, edit your database user and
                  set Built-in Role to <strong>Read and write to any database</strong>, and in{' '}
                  <strong>Network Access</strong> allow <code>0.0.0.0/0</code>. Then click{' '}
                  <strong>Retry Connection</strong> below.
                </div>
              </div>
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => void refreshStatus()}
                  className="glossy-cyan-btn px-3"
                >
                  Retry Connection
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Select Admin or Staff User */}
              <fieldset className="saral-group">
                <legend>Select Account Type</legend>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setRoleChoice('admin');
                      setError('');
                      setResetInfo('');
                    }}
                    className={`glossy-cyan-btn py-1 ${
                      roleChoice === 'admin' ? 'active-mode ring-1 ring-[#0a246a]' : ''
                    }`}
                  >
                    Admin Login
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRoleChoice('staff');
                      setForgotStep('idle');
                      setError('');
                      setResetInfo('');
                    }}
                    className={`glossy-cyan-btn py-1 ${
                      roleChoice === 'staff' ? 'active-mode ring-1 ring-[#0a246a]' : ''
                    }`}
                  >
                    User (Staff)
                  </button>
                </div>
              </fieldset>

              {roleChoice === 'admin' ? (
                status.needsSetup ? (
                  <>
                    <div className="bevel-in bg-[#ffffe1] p-1.5 text-[10.5px] text-black leading-snug">
                      <strong>Create Admin Account:</strong> Choose your{' '}
                      <strong>Admin Username</strong>, <strong>Admin Email</strong> (used for 2-step
                      password recovery), and <strong>Password</strong>. Once created, you can add
                      up to 2 separate Staff Users under Admin.
                    </div>

                    <fieldset className="saral-group space-y-1.5">
                      <legend>First-Time Admin Setup</legend>

                      <div className="grid grid-cols-12 items-center gap-1.5">
                        <label
                          htmlFor="setupAdminUsername"
                          className="col-span-4 font-bold text-[11px] text-black"
                        >
                          Admin Username
                        </label>
                        <div className="col-span-8">
                          <input
                            id="setupAdminUsername"
                            type="text"
                            autoFocus
                            required
                            minLength={2}
                            value={adminUsername}
                            onChange={(e) => setAdminUsername(e.target.value)}
                            placeholder="e.g. Karthik / HR_Admin"
                            className="win-input w-full"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-12 items-center gap-1.5">
                        <label
                          htmlFor="setupAdminEmail"
                          className="col-span-4 font-bold text-[11px] text-black"
                        >
                          Admin Email
                        </label>
                        <div className="col-span-8">
                          <input
                            id="setupAdminEmail"
                            type="email"
                            required
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="e.g. admin@company.com"
                            className="win-input w-full"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-12 items-center gap-1.5">
                        <label
                          htmlFor="setupAdminPass"
                          className="col-span-4 font-bold text-[11px] text-black"
                        >
                          Password
                        </label>
                        <div className="col-span-8">
                          <PasswordField
                            id="setupAdminPass"
                            required
                            minLength={6}
                            autoComplete="new-password"
                            value={password}
                            onChange={setPassword}
                            placeholder="Min 6 characters"
                          />
                        </div>
                      </div>
                    </fieldset>
                  </>
                ) : forgotStep === 'blocked' ? (
                  <>
                    <div className="bevel-in bg-[#ffe8cc] border border-[#b45309] p-2.5 text-[11px] text-[#7c2d12] leading-relaxed space-y-2">
                      <div>
                        <strong>Protected Mode — No On-Screen Reset:</strong> For your security,
                        verification codes are <strong>never</strong> shown on screen. Real email
                        delivery requires MongoDB + Vercel Email (<code>RESEND_API_KEY</code> or
                        Gmail <code>SMTP_USER</code>/<code>SMTP_PASS</code>) while connected online.
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            setForgotStep('idle');
                            setError('');
                            setResetInfo('');
                          }}
                          className="text-[11px] font-semibold text-[#0a246a] underline hover:text-[#0000cc] cursor-pointer"
                        >
                          Back to Admin Sign In
                        </button>
                      </div>
                    </div>
                  </>
                ) : forgotStep === 'verify' ? (
                  <>
                    <div className="bevel-in bg-[#ffffe1] p-1.5 text-[10.5px] text-black leading-snug">
                      <strong>2-Step Verification (Step 2 of 2):</strong> Enter the 6-digit code sent
                      to <strong>{resetMaskedEmail || 'Admin email'}</strong> and choose a new
                      Admin password.
                    </div>

                    <fieldset className="saral-group space-y-1.5">
                      <legend>Verify Code &amp; Set Password</legend>

                      <div className="grid grid-cols-12 items-center gap-1.5">
                        <label
                          htmlFor="otpCodeInput"
                          className="col-span-4 font-bold text-[11px] text-black"
                        >
                          6-Digit Code
                        </label>
                        <div className="col-span-8">
                          <input
                            id="otpCodeInput"
                            type="text"
                            inputMode="numeric"
                            autoFocus
                            required
                            maxLength={6}
                            value={resetCode}
                            onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            placeholder="Enter 6-digit code"
                            className="win-input w-full tracking-widest font-bold"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-12 items-center gap-1.5">
                        <label
                          htmlFor="resetNewPass"
                          className="col-span-4 font-bold text-[11px] text-black"
                        >
                          New Password
                        </label>
                        <div className="col-span-8">
                          <PasswordField
                            id="resetNewPass"
                            required
                            minLength={6}
                            autoComplete="new-password"
                            value={resetNewPassword}
                            onChange={setResetNewPassword}
                            placeholder="New password (min 6 chars)"
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() => void handleResendCode()}
                          disabled={submitting}
                          className="text-[11px] font-semibold text-[#0a246a] underline hover:text-[#0000cc] cursor-pointer"
                        >
                          Resend Verification Code
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setForgotStep('idle');
                            setError('');
                            setResetInfo('');
                          }}
                          className="text-[11px] font-semibold text-[#0a246a] underline hover:text-[#0000cc] cursor-pointer"
                        >
                          Back to Sign In
                        </button>
                      </div>
                    </fieldset>
                  </>
                ) : (
                  <>
                    <fieldset className="saral-group space-y-1.5">
                      <legend>Admin Sign In</legend>

                      <div className="grid grid-cols-12 items-center gap-1.5">
                        <label
                          htmlFor="adminLoginId"
                          className="col-span-4 font-bold text-[11px] text-black"
                        >
                          Username / Email
                        </label>
                        <div className="col-span-8">
                          <input
                            id="adminLoginId"
                            type="text"
                            autoFocus
                            required
                            value={identifier}
                            onChange={(e) => setIdentifier(e.target.value)}
                            placeholder="Admin username or email"
                            className="win-input w-full"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-12 items-center gap-1.5">
                        <label
                          htmlFor="adminLoginPass"
                          className="col-span-4 font-bold text-[11px] text-black"
                        >
                          Password
                        </label>
                        <div className="col-span-8">
                          <PasswordField
                            id="adminLoginPass"
                            required
                            autoComplete="current-password"
                            value={password}
                            onChange={setPassword}
                            placeholder="Enter Admin password"
                          />
                        </div>
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleStartForgotPassword()}
                          className="text-[11px] font-semibold text-[#0a246a] underline hover:text-[#0000cc] cursor-pointer disabled:opacity-50"
                        >
                          {submitting ? 'Sending code to Admin email...' : 'Forgot password?'}
                        </button>
                      </div>
                    </fieldset>
                  </>
                )
              ) : (
                <>
                  {canCreateStaffUser && (
                    <>
                      <div className="bevel-in bg-[#ffffe1] p-1.5 text-[10.5px] text-black leading-snug">
                        <strong>
                          Staff Users ({status.staffCount}/{status.maxStaffUsers} Under Admin):
                        </strong>{' '}
                        Up to 2 separate Staff Users under Admin can create employees and enter
                        total advance amounts. Only Admin controls monthly salary deductions.
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setUserAction('signin');
                            setError('');
                          }}
                          className={`win-mini-btn py-0.5 text-[11px] font-bold ${
                            effectiveUserAction === 'signin'
                              ? 'bg-[#0a246a] text-white'
                              : 'text-black'
                          }`}
                        >
                          User Sign In
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setUserAction('create');
                            setError('');
                          }}
                          className={`win-mini-btn py-0.5 text-[11px] font-bold ${
                            effectiveUserAction === 'create'
                              ? 'bg-[#0a246a] text-white'
                              : 'text-black'
                          }`}
                        >
                          + Create New User
                        </button>
                      </div>
                    </>
                  )}

                  {effectiveUserAction === 'signin' ? (
                    <fieldset className="saral-group space-y-1.5">
                      <legend>User Sign In</legend>

                      <div className="grid grid-cols-12 items-center gap-1.5">
                        <label
                          htmlFor="userLoginId"
                          className="col-span-4 font-bold text-[11px] text-black"
                        >
                          Username / Email
                        </label>
                        <div className="col-span-8">
                          <input
                            id="userLoginId"
                            type="text"
                            autoFocus
                            required
                            value={identifier}
                            onChange={(e) => setIdentifier(e.target.value)}
                            placeholder="User username or email"
                            className="win-input w-full"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-12 items-center gap-1.5">
                        <label
                          htmlFor="userLoginPass"
                          className="col-span-4 font-bold text-[11px] text-black"
                        >
                          Password
                        </label>
                        <div className="col-span-8">
                          <PasswordField
                            id="userLoginPass"
                            required
                            autoComplete="current-password"
                            value={password}
                            onChange={setPassword}
                            placeholder="Enter User password"
                          />
                        </div>
                      </div>
                    </fieldset>
                  ) : (
                    <fieldset className="saral-group space-y-1.5">
                      <legend>Create Staff User Under Admin</legend>

                      <div className="grid grid-cols-12 items-center gap-1.5">
                        <label className="col-span-5 font-bold text-[11px] text-black">
                          Admin Username / Email
                        </label>
                        <div className="col-span-7">
                          <input
                            type="text"
                            required
                            value={adminAuthId}
                            onChange={(e) => setAdminAuthId(e.target.value)}
                            placeholder="Admin username or email"
                            className="win-input w-full"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-12 items-center gap-1.5">
                        <label className="col-span-5 font-bold text-[11px] text-black">
                          Admin Password
                        </label>
                        <div className="col-span-7">
                          <PasswordField
                            required
                            autoComplete="current-password"
                            value={adminAuthPassword}
                            onChange={setAdminAuthPassword}
                            placeholder="Verify Admin password"
                          />
                        </div>
                      </div>

                      <div className="border-t border-[#808080] my-0.5 pt-1 space-y-1.5">
                        <div className="grid grid-cols-12 items-center gap-1.5">
                          <label className="col-span-5 font-bold text-[11px] text-[#0a246a]">
                            New Username
                          </label>
                          <div className="col-span-7">
                            <input
                              type="text"
                              required
                              minLength={2}
                              value={newUserUsername}
                              onChange={(e) => setNewUserUsername(e.target.value)}
                              placeholder="e.g. SiteUser1"
                              className="win-input w-full"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-12 items-center gap-1.5">
                          <label className="col-span-5 font-bold text-[11px] text-[#0a246a]">
                            New User Email
                          </label>
                          <div className="col-span-7">
                            <input
                              type="email"
                              required
                              value={newUserEmail}
                              onChange={(e) => setNewUserEmail(e.target.value)}
                              placeholder="user1@company.com"
                              className="win-input w-full"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-12 items-center gap-1.5">
                          <label className="col-span-5 font-bold text-[11px] text-[#0a246a]">
                            New Password
                          </label>
                          <div className="col-span-7">
                            <PasswordField
                              required
                              minLength={6}
                              autoComplete="new-password"
                              value={newUserPassword}
                              onChange={setNewUserPassword}
                              placeholder="Min 6 characters"
                            />
                          </div>
                        </div>
                      </div>
                    </fieldset>
                  )}
                </>
              )}

              {resetInfo && (
                <div className="bevel-in bg-[#c8f5c8] text-[#004d00] font-bold text-[10.5px] px-2 py-1 leading-snug">
                  {resetInfo}
                </div>
              )}

              {error && (
                <div className="bevel-in bg-[#ff9999] text-[#660000] font-bold text-[10.5px] px-2 py-1">
                  {error}
                </div>
              )}

              <div className="flex items-center justify-end gap-1.5 pt-0.5">
                <div className="flex items-center gap-1.5">
                  <button type="button" onClick={handleClear} className="glossy-cyan-btn px-3">
                    Clear
                  </button>
                  <button
                    type="submit"
                    disabled={
                      submitting ||
                      (roleChoice === 'admin' && !status.needsSetup && forgotStep === 'blocked')
                    }
                    className="glossy-cyan-btn px-3 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {submitLabel}
                  </button>
                </div>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
};
