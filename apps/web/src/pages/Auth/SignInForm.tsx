import React, { useState } from 'react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';

interface SignInFormProps {
  initialUsername?: string;
  setupSuccessMessage?: string | null;
  heading?: string;
  description?: string;
  onSuccess: (data: {
    requireOtp?: boolean;
    requireDeviceApproval?: boolean;
    approvalChallengeToken?: string;
    userPreview?: any;
    token?: string;
    user?: any;
  }) => void;
}

export const SignInForm: React.FC<SignInFormProps> = ({
  initialUsername = '',
  setupSuccessMessage = null,
  heading = 'Sign In to Your Workspace',
  description = 'Access your projects and collaborate with your team.',
  onSuccess,
}) => {
  const [username, setUsername] = useState(initialUsername);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showForgotHelp, setShowForgotHelp] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isFilled = username.trim().length > 0 && password.trim().length > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    if (!username.trim() || !password.trim()) {
      setErrorMessage('Please enter both username and password.');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password: password.trim() }),
      });

      const data = await response.json();

      if (!response.ok) {
        setErrorMessage(data.error || 'Incorrect username or password.');
        return;
      }

      onSuccess(data);
    } catch {
      setErrorMessage('Unable to connect to the studio server. Please check your network.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="form-body-wrapper auth-sign-in">
      <h2 className="form-heading">{heading}</h2>
      <p className="form-description">{description}</p>

      {setupSuccessMessage && (
        <div className="form-alert-success">
          {setupSuccessMessage}
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate>
        <div className="form-group">
          <label className="form-label" htmlFor="auth-username">
            Username
          </label>
          <div className="form-input-container">
            <input
              id="auth-username"
              type="text"
              autoComplete="username"
              maxLength={40}
              className={`form-input ${username.trim() ? 'is-filled' : ''} ${errorMessage ? 'has-error' : ''}`}
              placeholder="Enter your username"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              disabled={isLoading}
              required
            />
          </div>
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="auth-password">
            Password
          </label>
          <div className="form-input-container">
            <input
              id="auth-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              maxLength={128}
              className={`form-input form-input-with-icon ${password.trim() ? 'is-filled' : ''} ${errorMessage ? 'has-error' : ''}`}
              placeholder="Enter your password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              disabled={isLoading}
              required
            />
            <button
              type="button"
              className="form-input-icon-btn"
              onClick={() => setShowPassword(!showPassword)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </div>

        <div className="form-meta-row">
          <div className="form-inline-error-wrap">
            {errorMessage && (
              <span className="form-inline-error" role="alert">
                {errorMessage}
              </span>
            )}
          </div>
          <button
            type="button"
            className={`form-text-link ${isFilled ? 'is-active' : 'is-subtle'}`}
            onClick={() => setShowForgotHelp((prev) => !prev)}
          >
            Forgot password?
          </button>
        </div>

        {showForgotHelp && (
          <div role="status" className="form-help-callout">
            Please contact your Studio Administrator to reset or change your password.
          </div>
        )}

        <button
          type="submit"
          className={`form-primary-btn ${isFilled ? 'is-ready' : 'is-empty'}`}
          disabled={isLoading}
        >
          {isLoading ? (
            <>
              <Loader2 size={18} className="animate-spin" />
              <span>Signing in...</span>
            </>
          ) : (
            <span>Sign in</span>
          )}
        </button>
      </form>
    </div>
  );
};
