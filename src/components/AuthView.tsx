import {useState, type FormEvent} from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import {Eye, EyeOff, Lock, Mail, User} from 'lucide-react';
import {auth, googleProvider, saveUserProfile} from '../lib/firebase';

interface AuthViewProps {
  onAuthenticated: () => void;
}

export function AuthView({onAuthenticated}: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [setupHint, setSetupHint] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSetupHint(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMessage('Enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setErrorMessage('Password must be at least 6 characters.');
      return;
    }

    if (mode === 'register') {
      if (fullName.trim().length < 2) {
        setErrorMessage('Enter your full name.');
        return;
      }
      const cleanUser = username.trim();
      if (!/^[a-zA-Z0-9_.-]{2,40}$/.test(cleanUser)) {
        setErrorMessage('Username must be 2–40 characters using letters, numbers, dots, underscores, or hyphens.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMessage('Password and confirm password do not match.');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      if (mode === 'register') {
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        await updateProfile(cred.user, {displayName: fullName.trim()});
        try {
          await sendEmailVerification(cred.user);
        } catch {
          // Non-fatal if verification email rate-limited
        }
        if (cred.user.emailVerified) {
          await saveUserProfile({
            uid: cred.user.uid,
            fullName: fullName.trim(),
            email: trimmedEmail,
            username: username.trim(),
            authProvider: 'password',
          });
        }
        onAuthenticated();
      } else {
        await signInWithEmailAndPassword(auth, trimmedEmail, password);
        onAuthenticated();
      }
    } catch (err: unknown) {
      const code = (err as {code?: string})?.code ?? '';
      if (code === 'auth/operation-not-allowed') {
        setErrorMessage('Email/password sign-in is not yet enabled in this Firebase project.');
        setSetupHint(
          'To enable Email/Password authentication: open Firebase Console -> Authentication -> Sign-in method -> Enable Email/Password. You can also sign in immediately with Google below.',
        );
      } else if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
        setErrorMessage('Invalid email or password. Please verify your credentials and try again.');
      } else if (code === 'auth/email-already-in-use') {
        setErrorMessage('An account with this email already exists. Switch to Sign In to access it.');
      } else if (code === 'auth/weak-password') {
        setErrorMessage('Choose a stronger password (minimum 6 characters).');
      } else {
        setErrorMessage(err instanceof Error ? err.message : 'Authentication failed.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleAuth = async () => {
    setErrorMessage(null);
    setSetupHint(null);
    setIsSubmitting(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const user = result.user;
      const derivedUsername =
        (user.email ? user.email.split('@')[0] : user.displayName ?? 'researcher')
          .replace(/[^a-zA-Z0-9_.-]/g, '_')
          .slice(0, 32) || `user_${user.uid.slice(0, 6)}`;

      await saveUserProfile({
        uid: user.uid,
        fullName: user.displayName || 'SatChange User',
        email: user.email || '',
        username: derivedUsername,
        authProvider: 'google',
      });
      onAuthenticated();
    } catch (err: unknown) {
      const code = (err as {code?: string})?.code ?? '';
      if (code !== 'auth/popup-closed-by-user') {
        setErrorMessage(err instanceof Error ? err.message : 'Google sign-in failed.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 grid lg:grid-cols-12">
      <div className="lg:col-span-7 relative hidden lg:flex flex-col justify-between overflow-hidden bg-slate-900">
        <img
          src="/src/assets/images/orbital_earth_observation_1797239260613.jpg"
          alt="Orbital satellite view of coastal river delta and expanding urban area"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/35" />

        <div className="relative z-10 p-10">
          <span className="text-xl font-bold tracking-tight text-white">SatChange</span>
        </div>

        <div className="relative z-10 p-10 max-w-2xl">
          <p className="text-xs font-mono uppercase tracking-wider text-sky-300">
            Bitemporal Earth Observation
          </p>
          <h1 className="mt-3 text-4xl font-semibold tracking-tight text-white leading-tight [text-wrap:balance]">
            Detect land-cover change across time with Siamese Transformer precision.
          </h1>
          <p className="mt-4 text-base text-slate-200 leading-relaxed">
            Acquire aligned bitemporal satellite imagery for any coordinate or GPS fix, run ResNet feature extraction and U-Net segmentation, classify change types, and export scientific PDF reports.
          </p>

          <div className="mt-8 pt-6 border-t border-white/15 grid grid-cols-3 gap-6 text-sm">
            <div>
              <div className="font-mono text-white font-semibold tabular-nums">4 Classes</div>
              <div className="mt-1 text-slate-300 text-xs">Urban, Forest, Water, Agriculture</div>
            </div>
            <div>
              <div className="font-mono text-white font-semibold tabular-nums">ResNet + U-Net</div>
              <div className="mt-1 text-slate-300 text-xs">Siamese Transformer attention</div>
            </div>
            <div>
              <div className="font-mono text-white font-semibold tabular-nums">PDF + Analytics</div>
              <div className="mt-1 text-slate-300 text-xs">Private user history & trends</div>
            </div>
          </div>
        </div>
      </div>

      <div className="lg:col-span-5 flex items-center justify-center p-6 sm:p-10 bg-white">
        <div className="w-full max-w-md">
          <div className="lg:hidden mb-8">
            <span className="text-2xl font-bold tracking-tight text-slate-900">SatChange</span>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg mb-8">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMessage(null);
                setSetupHint(null);
              }}
              className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setErrorMessage(null);
                setSetupHint(null);
              }}
              className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'register' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Create Account
            </button>
          </div>

          <h2 className="text-2xl font-semibold text-slate-900 tracking-tight">
            {mode === 'login' ? 'Sign in to your workspace' : 'Register for SatChange'}
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            {mode === 'login'
              ? 'Access your saved bitemporal satellite analyses and historical change trends.'
              : 'Create a private research account to store satellite analyses and generate reports.'}
          </p>

          {errorMessage && (
            <div role="alert" className="mt-5 p-3.5 rounded-lg border border-rose-200 bg-rose-50 text-sm text-rose-800">
              <p className="font-medium">{errorMessage}</p>
              {setupHint && <p className="mt-1.5 text-xs text-rose-700 leading-relaxed">{setupHint}</p>}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {mode === 'register' && (
              <>
                <div>
                  <label htmlFor="fullName" className="block text-xs font-medium text-slate-700 mb-1.5">
                    Full Name
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="fullName"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Dr. Ananya Rao"
                      className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600 focus:border-sky-600"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="username" className="block text-xs font-medium text-slate-700 mb-1.5">
                    Username
                  </label>
                  <input
                    id="username"
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="ananya.rao"
                    className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600 focus:border-sky-600"
                  />
                </div>
              </>
            )}

            <div>
              <label htmlFor="email" className="block text-xs font-medium text-slate-700 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="researcher@example.com"
                  className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600 focus:border-sky-600"
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="block text-xs font-medium text-slate-700 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full pl-9 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600 focus:border-sky-600"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {mode === 'register' && (
              <div>
                <label htmlFor="confirmPassword" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="confirmPassword"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600 focus:border-sky-600"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-2.5 px-4 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              {isSubmitting
                ? mode === 'login'
                  ? 'Signing in...'
                  : 'Creating account...'
                : mode === 'login'
                  ? 'Sign In'
                  : 'Create Account'}
            </button>
          </form>

          <div className="my-6 flex items-center gap-3">
            <div className="h-px flex-1 bg-slate-200" />
            <span className="text-xs text-slate-400">or</span>
            <div className="h-px flex-1 bg-slate-200" />
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => void handleGoogleAuth()}
            className="w-full py-2.5 px-4 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors flex items-center justify-center gap-2.5 cursor-pointer"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
              />
            </svg>
            <span>Continue with Google</span>
          </button>
        </div>
      </div>
    </div>
  );
}
