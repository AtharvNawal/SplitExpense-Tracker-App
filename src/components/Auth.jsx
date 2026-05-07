import { useEffect, useRef, useState } from 'react';

export default function Auth({ onLogin, onGoogleLogin, loading = false }) {
  const [isLogin, setIsLogin] = useState(true);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const googleButtonRef = useRef(null);
  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;

  const handleSubmit = async (e) => {
    e.preventDefault();

    const displayName = name.trim();
    if (!password.trim()) {
      setError('Password is required.');
      return;
    }

    if (!isLogin && !displayName) {
      setError('Name is required for sign up.');
      return;
    }

    const result = await onLogin({
      mode: isLogin ? 'login' : 'signup',
      name: displayName,
      email,
      password,
    });

    if (!result.ok) {
      setError(result.error || 'Unable to log in.');
      return;
    }

    setError('');
    setInfo('');
  };

  useEffect(() => {
    const renderGoogleButton = () => {
      if (!googleButtonRef.current || !window.google?.accounts?.id || !googleClientId || !onGoogleLogin) {
        return;
      }

      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: async (response) => {
          const result = await onGoogleLogin(response.credential);
          if (!result.ok) {
            setError(result.error || 'Google sign-in failed.');
          }
        },
      });

      googleButtonRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(googleButtonRef.current, {
        theme: 'outline',
        size: 'large',
        shape: 'pill',
        text: 'signin_with',
        width: 320,
      });
    };

    const scriptExists = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (window.google?.accounts?.id) {
      renderGoogleButton();
      return;
    }

    const existingScript = scriptExists || document.createElement('script');
    if (!scriptExists) {
      existingScript.src = 'https://accounts.google.com/gsi/client';
      existingScript.async = true;
      existingScript.defer = true;
      existingScript.onload = renderGoogleButton;
      document.head.appendChild(existingScript);
    } else {
      existingScript.addEventListener('load', renderGoogleButton, { once: true });
    }

    return () => {
      if (googleButtonRef.current) {
        googleButtonRef.current.innerHTML = '';
      }
    };
  }, [googleClientId, onGoogleLogin, isLogin]);

  return (
    <div className="container" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '80vh' }}>
      <div className="card animate-fade-in" style={{ width: '100%', maxWidth: '400px' }}>
        <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
          <h2 className="gradient-text">Split Expense Tracker</h2>
          <p className="text-muted">{isLogin ? 'Welcome back!' : 'Create your account'}</p>
        </div>

        {info && <p className="text-muted" style={{ marginBottom: '1rem', fontSize: '0.82rem' }}>{info}</p>}
        {error && <p className="badge badge-danger" style={{ marginBottom: '1rem', textTransform: 'none', letterSpacing: 0 }}>{error}</p>}

        <form onSubmit={handleSubmit}>
          {!isLogin && (
            <div className="input-group">
              <label className="input-label">Full Name</label>
              <input
                type="text"
                className="input-field"
                placeholder="John Doe"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
              />
            </div>
          )}
          
          <div className="input-group">
            <label className="input-label">Email</label>
            <input
              type="email"
              className="input-field"
              placeholder="john@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </div>
          
          <div className="input-group">
            <label className="input-label">Password</label>
            <input
              type="password"
              className="input-field"
              placeholder="••••••••"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </div>

          <button type="submit" className="btn btn-primary" style={{ width: '100%', marginTop: '1rem' }} disabled={loading}>
            {loading ? 'Processing...' : (isLogin ? 'Sign In' : 'Sign Up')}
          </button>
        </form>

        {isLogin && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', margin: '1.2rem 0' }}>
              <div style={{ flex: 1, height: '1px', background: 'var(--border)' }} />
              <span className="text-muted" style={{ fontSize: '0.8rem' }}>OR</span>
              <div style={{ flex: 1, height: '1px', background: 'var(--border)' }} />
            </div>

            <div style={{ display: 'flex', justifyContent: 'center' }}>
              {googleClientId ? (
                <div ref={googleButtonRef} />
              ) : (
                <button type="button" className="btn btn-secondary" style={{ width: '100%' }} disabled>
                  Configure Google sign-in to enable this option
                </button>
              )}
            </div>
          </>
        )}

        <div style={{ textAlign: 'center', marginTop: '1.5rem' }}>
          <button 
            className="btn btn-secondary" 
            style={{ fontSize: '0.875rem', padding: '0.5rem 1rem' }}
            onClick={() => {
              setIsLogin(!isLogin);
              setError('');
            }}
          >
            {isLogin ? "Don't have an account? Sign Up" : 'Already have an account? Sign In'}
          </button>
        </div>
      </div>
    </div>
  );
}
