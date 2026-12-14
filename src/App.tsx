import {useCallback, useEffect, useState} from 'react';
import {APIProvider} from '@vis.gl/react-google-maps';
import {onAuthStateChanged, sendEmailVerification, signOut, type User} from 'firebase/auth';
import {LogOut} from 'lucide-react';
import {AnalyticsDashboard} from './components/AnalyticsDashboard';
import {AnalysisWorkspace} from './components/AnalysisWorkspace';
import {AuthView} from './components/AuthView';
import {ErrorBoundary} from './components/ErrorBoundary';
import {InteractiveMapPanel} from './components/InteractiveMapPanel';
import {
  auth,
  deleteUserAnalysis,
  getUserProfile,
  listUserAnalyses,
  saveUserAnalysis,
} from './lib/firebase';
import type {ChangeAnalysisRecord, UserProfile} from './types/satchange';

type NavTab = 'analysis' | 'map' | 'analytics';

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

function SatChangeShell() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('analysis');
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  const [analyses, setAnalyses] = useState<ChangeAnalysisRecord[]>([]);
  const [loadingAnalyses, setLoadingAnalyses] = useState(false);
  const [activeRecord, setActiveRecord] = useState<ChangeAnalysisRecord | null>(null);
  const [verificationMsg, setVerificationMsg] = useState<string | null>(null);

  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  const refreshUserData = useCallback(async (u: User) => {
    setLoadingAnalyses(true);
    try {
      const [prof, items] = await Promise.all([
        getUserProfile(u.uid).catch(() => null),
        listUserAnalyses(u.uid).catch(() => []),
      ]);
      setProfile(prof);
      setAnalyses(items);
    } finally {
      setLoadingAnalyses(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser) {
        void refreshUserData(currentUser);
      } else {
        setProfile(null);
        setAnalyses([]);
        setActiveRecord(null);
      }
    });
    return unsub;
  }, [refreshUserData]);

  const handleSaveAnalysis = async (
    record: Omit<ChangeAnalysisRecord, 'id' | 'createdAtIso'>,
  ): Promise<string> => {
    const savedId = await saveUserAnalysis(record);
    const created: ChangeAnalysisRecord = {
      ...record,
      id: savedId,
      createdAtIso: new Date().toISOString(),
    };
    setAnalyses((prev) => [created, ...prev]);
    return savedId;
  };

  const handleDeleteAnalysis = async (id: string) => {
    await deleteUserAnalysis(id);
    setAnalyses((prev) => prev.filter((item) => item.id !== id));
    if (activeRecord?.id === id) {
      setActiveRecord(null);
    }
  };

  const handleResendVerification = async () => {
    if (!user) return;
    try {
      await sendEmailVerification(user);
      setVerificationMsg('Verification email sent. Open the link in your inbox, then click Refresh Status.');
    } catch {
      setVerificationMsg('Verification email was sent recently. Please check your inbox.');
    }
  };

  const handleRefreshVerification = async () => {
    if (!user) return;
    await user.reload();
    if (auth.currentUser?.emailVerified) {
      setUser({...auth.currentUser} as User);
      setVerificationMsg(null);
      await refreshUserData(auth.currentUser);
    } else {
      setVerificationMsg('Email is still unverified. Check your inbox or spam folder.');
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-600">Initializing SatChange workspace...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthView
        onAuthenticated={() => {
          if (auth.currentUser) {
            void refreshUserData(auth.currentUser);
          }
        }}
      />
    );
  }

  const displayName = profile?.fullName || user.displayName || user.email || 'Researcher';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="bg-white border-b border-slate-200 px-6 py-3.5">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-8">
          <a
            href="#analysis"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('analysis');
            }}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            SatChange
          </a>

          <nav className="flex items-center gap-6 text-sm font-medium overflow-x-auto">
            {(
              [
                {id: 'analysis', label: 'Analysis'},
                {id: 'map', label: 'Interactive Map'},
                {id: 'analytics', label: 'Analytics & History'},
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === tab.id
                    ? 'border-sky-700 text-slate-900'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-4 shrink-0">
            <span className="hidden sm:inline text-xs text-slate-600 truncate max-w-[160px]">
              {displayName}
            </span>
            <button
              type="button"
              onClick={() => void signOut(auth)}
              className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {!user.emailVerified && (
        <div className="bg-amber-50 border-b border-amber-200 px-6 py-2.5 text-xs text-amber-900">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <span>
              {verificationMsg ||
                `Verify your email (${user.email}) to save analyses to your private cloud history.`}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleResendVerification()}
                className="px-2.5 py-1 bg-white border border-amber-300 rounded-md font-medium hover:bg-amber-100 cursor-pointer"
              >
                Resend Email
              </button>
              <button
                type="button"
                onClick={() => void handleRefreshVerification()}
                className="px-2.5 py-1 bg-amber-800 text-white rounded-md font-medium hover:bg-amber-900 cursor-pointer"
              >
                Refresh Status
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-8">
        {activeTab === 'analysis' && (
          <AnalysisWorkspace
            userId={user.uid}
            emailVerified={user.emailVerified}
            activeRecord={activeRecord}
            onSaveAnalysis={handleSaveAnalysis}
            onRecordUpdated={setActiveRecord}
          />
        )}

        {activeTab === 'map' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-xl font-semibold text-slate-900">Interactive Change Map</h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  Zoom, inspect coordinates, and toggle highlighted U-Net changed regions.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('analysis')}
                className="px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                Back to Analysis Controls
              </button>
            </div>
            <InteractiveMapPanel
              latitude={activeRecord?.latitude ?? 17.385}
              longitude={activeRecord?.longitude ?? 78.4867}
              locationName={activeRecord?.locationName ?? 'Hyderabad, Telangana'}
              changedPolygons={activeRecord?.changedPolygons ?? []}
              heightClass="h-[600px]"
            />
          </div>
        )}

        {activeTab === 'analytics' && (
          <AnalyticsDashboard
            analyses={analyses}
            isLoading={loadingAnalyses}
            onLoadAnalysis={(item) => {
              setActiveRecord(item);
              setActiveTab('analysis');
            }}
            onDeleteAnalysis={(id) => void handleDeleteAnalysis(id)}
            onGoToAnalyzer={() => setActiveTab('analysis')}
          />
        )}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <APIProvider apiKey={MAPS_API_KEY} language="en" region="US">
        <SatChangeShell />
      </APIProvider>
    </ErrorBoundary>
  );
}
