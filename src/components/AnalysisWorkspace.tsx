import {useCallback, useEffect, useRef, useState, type FormEvent} from 'react';
import {useMapsLibrary} from '@vis.gl/react-google-maps';
import {
  Check,
  Crosshair,
  Download,
  Loader2,
  MapPin,
  Play,
  RefreshCw,
  Save,
  Search,
} from 'lucide-react';
import {useAutocompleteSuggestions} from '../hooks/useAutocompleteSuggestions';
import {compositeSatelliteCanvas, runSatChangePipeline} from '../lib/changeDetection';
import {downloadAnalysisPdfReport} from '../lib/pdfReport';
import type {
  ChangeAnalysisRecord,
  PipelineStage,
  SatellitePairResponse,
} from '../types/satchange';
import {InteractiveMapPanel} from './InteractiveMapPanel';

interface AnalysisWorkspaceProps {
  userId: string;
  emailVerified: boolean;
  activeRecord: ChangeAnalysisRecord | null;
  onSaveAnalysis: (record: Omit<ChangeAnalysisRecord, 'id' | 'createdAtIso'>) => Promise<string>;
  onRecordUpdated: (record: ChangeAnalysisRecord | null) => void;
}

const PRESET_LOCATIONS = [
  {name: 'Hyderabad, Telangana', lat: 17.385, lng: 78.4867, date1: '2018-03-15', date2: '2025-11-15'},
  {name: 'Bengaluru Outer Ring, Karnataka', lat: 12.9352, lng: 77.6945, date1: '2017-04-10', date2: '2025-10-20'},
  {name: 'Navi Mumbai Coastal Zone', lat: 19.033, lng: 73.0297, date1: '2017-02-15', date2: '2025-11-01'},
  {name: 'Rondonia Forest Corridor, Brazil', lat: -10.885, lng: -61.9517, date1: '2017-07-01', date2: '2025-09-15'},
];

const PIPELINE_STEPS: Array<{key: PipelineStage; label: string}> = [
  {key: 'collecting', label: 'Satellite Retrieval'},
  {key: 'preprocessing', label: 'Preprocessing & Alignment'},
  {key: 'resnet', label: 'ResNet Feature Extraction'},
  {key: 'siamese_transformer', label: 'Siamese Transformer'},
  {key: 'unet', label: 'U-Net Segmentation'},
];

function formatLat(lat: number): string {
  return `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? 'N' : 'S'}`;
}

function formatLng(lng: number): string {
  return `${Math.abs(lng).toFixed(4)}° ${lng >= 0 ? 'E' : 'W'}`;
}

export function AnalysisWorkspace({
  userId,
  emailVerified,
  activeRecord,
  onSaveAnalysis,
  onRecordUpdated,
}: AnalysisWorkspaceProps) {
  const placesLib = useMapsLibrary('places');

  const [locationInput, setLocationInput] = useState('Hyderabad, Telangana');
  const [locationName, setLocationName] = useState('Hyderabad, Telangana');
  const [latitude, setLatitude] = useState(17.385);
  const [longitude, setLongitude] = useState(78.4867);
  const [date1, setDate1] = useState('2018-03-15');
  const [date2, setDate2] = useState('2025-11-15');
  const [showSuggestions, setShowSuggestions] = useState(false);

  const [gpsLoading, setGpsLoading] = useState(false);
  const [geocodeLoading, setGeocodeLoading] = useState(false);
  const [pipelineStage, setPipelineStage] = useState<PipelineStage>('idle');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [pairData, setPairData] = useState<SatellitePairResponse | null>(null);
  const [earlierPreviewUrl, setEarlierPreviewUrl] = useState<string | null>(null);
  const [recentPreviewUrl, setRecentPreviewUrl] = useState<string | null>(null);
  const earlierCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const recentCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [analysisResult, setAnalysisResult] = useState<ChangeAnalysisRecord | null>(null);
  const lastLocalRecordIdRef = useRef<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [swipePosition, setSwipePosition] = useState(50);

  const {suggestions, resetSession} = useAutocompleteSuggestions(showSuggestions ? locationInput : '');

  // Sync when user loads an analysis from History/Analytics
  useEffect(() => {
    if (!activeRecord || activeRecord.id === lastLocalRecordIdRef.current) return;
    setLocationName(activeRecord.locationName);
    setLocationInput(activeRecord.locationName);
    setLatitude(activeRecord.latitude);
    setLongitude(activeRecord.longitude);
    setDate1(activeRecord.date1);
    setDate2(activeRecord.date2);
    setEarlierPreviewUrl(activeRecord.thumbnailEarlier);
    setRecentPreviewUrl(activeRecord.thumbnailRecent);
    setAnalysisResult(activeRecord);
    setPairData(null);
    setPipelineStage('complete');
    setSavedNotice('Loaded from saved history');
  }, [activeRecord]);

  const handleSelectSuggestion = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      if (!placesLib || !suggestion.placePrediction) return;
      setShowSuggestions(false);
      setGeocodeLoading(true);
      setErrorBanner(null);

      try {
        const place = suggestion.placePrediction.toPlace();
        await place.fetchFields({fields: ['displayName', 'formattedAddress', 'location']});
        const loc = place.location;
        if (loc) {
          const resolvedName = place.formattedAddress || place.displayName || locationInput;
          setLocationName(resolvedName);
          setLocationInput(resolvedName);
          setLatitude(Number(loc.lat().toFixed(6)));
          setLongitude(Number(loc.lng().toFixed(6)));
          setPairData(null);
          setEarlierPreviewUrl(null);
          setRecentPreviewUrl(null);
          setAnalysisResult(null);
          onRecordUpdated(null);
        }
        resetSession();
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setErrorBanner('Unable to fetch place details. Try searching via the Find button.');
      } finally {
        setGeocodeLoading(false);
      }
    },
    [placesLib, locationInput, resetSession, onRecordUpdated],
  );

  const handleManualGeocode = async (e: FormEvent) => {
    e.preventDefault();
    const q = locationInput.trim();
    if (!q) return;
    setShowSuggestions(false);
    setGeocodeLoading(true);
    setErrorBanner(null);

    try {
      const resp = await fetch(`/api/geocode?address=${encodeURIComponent(q)}`);
      if (resp.status === 429) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        setErrorBanner('Geocoding service quota reached. You can still enter Latitude and Longitude directly.');
        return;
      }
      const data = (await resp.json()) as {
        lat?: number;
        lng?: number;
        formattedAddress?: string;
        error?: string;
      };
      if (!resp.ok || typeof data.lat !== 'number' || typeof data.lng !== 'number') {
        setErrorBanner(data.error || 'Could not locate that address.');
        return;
      }
      setLatitude(Number(data.lat.toFixed(6)));
      setLongitude(Number(data.lng.toFixed(6)));
      setLocationName(data.formattedAddress || q);
      setLocationInput(data.formattedAddress || q);
      setPairData(null);
      setEarlierPreviewUrl(null);
      setRecentPreviewUrl(null);
      setAnalysisResult(null);
      onRecordUpdated(null);
    } catch {
      setErrorBanner('Network error while geocoding address.');
    } finally {
      setGeocodeLoading(false);
    }
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setErrorBanner('Browser GPS geolocation is not supported on this device.');
      return;
    }
    setGpsLoading(true);
    setErrorBanner(null);

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setLatitude(lat);
        setLongitude(lng);
        setPairData(null);
        setEarlierPreviewUrl(null);
        setRecentPreviewUrl(null);
        setAnalysisResult(null);
        onRecordUpdated(null);

        try {
          const resp = await fetch(`/api/reverse-geocode?lat=${lat}&lng=${lng}`);
          if (resp.status === 429) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          } else if (resp.ok) {
            const data = (await resp.json()) as {formattedAddress?: string};
            const label = data.formattedAddress || `GPS (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
            setLocationName(label);
            setLocationInput(label);
          }
        } catch {
          setLocationName(`GPS (${lat.toFixed(4)}, ${lng.toFixed(4)})`);
        } finally {
          setGpsLoading(false);
        }
      },
      (err) => {
        setGpsLoading(false);
        setErrorBanner(
          err.code === err.PERMISSION_DENIED
            ? 'GPS permission was denied. Allow location access or enter a city/address manually.'
            : 'Unable to acquire GPS fix. Enter a city or coordinates manually.',
        );
      },
      {enableHighAccuracy: true, timeout: 10000},
    );
  };

  const collectImagery = useCallback(async (): Promise<{
    pair: SatellitePairResponse;
    c1: HTMLCanvasElement;
    c2: HTMLCanvasElement;
  } | null> => {
    if (date1 >= date2) {
      setErrorBanner('Date 1 (Earlier) must be earlier than Date 2 (Recent).');
      return null;
    }

    setErrorBanner(null);
    setSavedNotice(null);
    setPipelineStage('collecting');

    try {
      const resp = await fetch(
        `/api/satellite-pair?lat=${latitude}&lng=${longitude}&date1=${encodeURIComponent(date1)}&date2=${encodeURIComponent(date2)}&zoom=14`,
      );
      const data = (await resp.json()) as SatellitePairResponse & {error?: string};
      if (!resp.ok) {
        throw new Error(data.error || 'Failed to retrieve bitemporal satellite imagery.');
      }

      const [c1, c2] = await Promise.all([
        compositeSatelliteCanvas(data.earlier.tiles, data.centerPxX, data.centerPxY, data.cropPixels, 320),
        compositeSatelliteCanvas(data.recent.tiles, data.centerPxX, data.centerPxY, data.cropPixels, 320),
      ]);

      earlierCanvasRef.current = c1;
      recentCanvasRef.current = c2;
      setPairData(data);
      setEarlierPreviewUrl(c1.toDataURL('image/jpeg', 0.85));
      setRecentPreviewUrl(c2.toDataURL('image/jpeg', 0.85));
      setAnalysisResult(null);
      return {pair: data, c1, c2};
    } catch (err) {
      setPipelineStage('idle');
      setErrorBanner(err instanceof Error ? err.message : 'Satellite image collection failed.');
      return null;
    }
  }, [latitude, longitude, date1, date2]);

  const handleRunAnalysis = async () => {
    setErrorBanner(null);
    setSavedNotice(null);

    let pair = pairData;
    let c1 = earlierCanvasRef.current;
    let c2 = recentCanvasRef.current;

    if (!pair || !c1 || !c2) {
      const collected = await collectImagery();
      if (!collected) return;
      pair = collected.pair;
      c1 = collected.c1;
      c2 = collected.c2;
    }

    try {
      const output = await runSatChangePipeline(c1, c2, pair.bounds, (stage) => {
        setPipelineStage(stage);
      });

      const record: ChangeAnalysisRecord = {
        id: `local_${Date.now()}`,
        ownerId: userId,
        locationName,
        latitude,
        longitude,
        date1,
        date2,
        release1Date: pair.earlier.releaseDate,
        release2Date: pair.recent.releaseDate,
        changePercentage: output.changePercentage,
        changeType: output.changeType,
        severity: output.severity,
        changedRegionsCount: output.changedRegionsCount,
        classBreakdown: output.classBreakdown,
        preprocessingSummary: output.preprocessingSummary,
        thumbnailEarlier: output.earlierDataUrl,
        thumbnailRecent: output.recentDataUrl,
        thumbnailChangeMap: output.changeMapDataUrl,
        changedPolygons: output.changedPolygons,
        createdAtIso: new Date().toISOString(),
      };

      lastLocalRecordIdRef.current = record.id;
      setAnalysisResult(record);
      onRecordUpdated(record);
    } catch (err) {
      setPipelineStage('idle');
      setErrorBanner(err instanceof Error ? err.message : 'Change detection pipeline failed.');
    }
  };

  const handleSave = async () => {
    if (!analysisResult) return;
    if (!emailVerified) {
      setErrorBanner('Verify your email address (or sign in with Google) to save analyses to cloud history.');
      return;
    }
    setIsSaving(true);
    setErrorBanner(null);
    try {
      const {id: _discardId, createdAtIso: _discardTs, ...payload} = analysisResult;
      const savedId = await onSaveAnalysis(payload);
      lastLocalRecordIdRef.current = savedId;
      setAnalysisResult((prev) => (prev ? {...prev, id: savedId} : prev));
      setSavedNotice('Analysis saved to your account');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not save analysis.');
    } finally {
      setIsSaving(false);
    }
  };

  const isRunning =
    pipelineStage !== 'idle' && pipelineStage !== 'complete';

  const currentStageIndex = PIPELINE_STEPS.findIndex((s) => s.key === pipelineStage);

  const severityColor =
    analysisResult?.severity === 'High'
      ? 'text-rose-700'
      : analysisResult?.severity === 'Medium'
        ? 'text-amber-700'
        : 'text-emerald-700';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Control Column */}
      <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Target Area & Dates</h2>
          <p className="text-xs text-slate-500 mt-1">
            Select coordinates via GPS, address search, or map click, then pick two capture dates.
          </p>
        </div>

        <form onSubmit={handleManualGeocode} className="space-y-3">
          <label htmlFor="locationSearch" className="block text-xs font-medium text-slate-700">
            City, Area, or Address
          </label>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              id="locationSearch"
              type="text"
              value={locationInput}
              onFocus={() => setShowSuggestions(true)}
              onChange={(e) => {
                setLocationInput(e.target.value);
                setShowSuggestions(true);
              }}
              placeholder="Search city or coordinates..."
              className="w-full pl-9 pr-20 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600 focus:border-sky-600"
            />
            <button
              type="submit"
              disabled={geocodeLoading}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
            >
              {geocodeLoading ? 'Finding...' : 'Find'}
            </button>

            {showSuggestions && suggestions.length > 0 && (
              <ul className="absolute z-30 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg max-h-56 overflow-y-auto divide-y divide-slate-100">
                {suggestions.map((s) => {
                  const pred = s.placePrediction;
                  if (!pred) return null;
                  return (
                    <li key={pred.placeId || pred.text.text}>
                      <button
                        type="button"
                        onClick={() => void handleSelectSuggestion(s)}
                        className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                      >
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{pred.text.text}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <button
            type="button"
            onClick={handleUseGps}
            disabled={gpsLoading}
            className="w-full py-2 px-3 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Crosshair className="w-3.5 h-3.5 text-sky-700" />
            <span>{gpsLoading ? 'Acquiring GPS coordinates...' : 'Use Current GPS Location'}</span>
          </button>
        </form>

        {/* Coordinate Inputs */}
        <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200">
          <div>
            <label htmlFor="latInput" className="block text-xs font-medium text-slate-600 mb-1">
              Latitude
            </label>
            <input
              id="latInput"
              type="number"
              step="0.0001"
              min={-85}
              max={85}
              value={latitude}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) {
                  setLatitude(v);
                  setPairData(null);
                  setAnalysisResult(null);
                }
              }}
              className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
            />
          </div>
          <div>
            <label htmlFor="lngInput" className="block text-xs font-medium text-slate-600 mb-1">
              Longitude
            </label>
            <input
              id="lngInput"
              type="number"
              step="0.0001"
              min={-180}
              max={180}
              value={longitude}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) {
                  setLongitude(v);
                  setPairData(null);
                  setAnalysisResult(null);
                }
              }}
              className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
            />
          </div>
        </div>

        {/* Date Selection */}
        <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200">
          <div>
            <label htmlFor="date1Input" className="block text-xs font-medium text-slate-600 mb-1">
              Date 1 (Earlier)
            </label>
            <input
              id="date1Input"
              type="date"
              value={date1}
              max={date2}
              onChange={(e) => {
                setDate1(e.target.value);
                setPairData(null);
                setAnalysisResult(null);
              }}
              className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
            />
          </div>
          <div>
            <label htmlFor="date2Input" className="block text-xs font-medium text-slate-600 mb-1">
              Date 2 (Recent)
            </label>
            <input
              id="date2Input"
              type="date"
              value={date2}
              min={date1}
              onChange={(e) => {
                setDate2(e.target.value);
                setPairData(null);
                setAnalysisResult(null);
              }}
              className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
            />
          </div>
        </div>

        {/* Preset Locations */}
        <div className="pt-2 border-t border-slate-200">
          <div className="text-xs font-medium text-slate-500 mb-2">Quick Study Regions</div>
          <div className="flex flex-wrap gap-1.5">
            {PRESET_LOCATIONS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => {
                  setLocationName(preset.name);
                  setLocationInput(preset.name);
                  setLatitude(preset.lat);
                  setLongitude(preset.lng);
                  setDate1(preset.date1);
                  setDate2(preset.date2);
                  setPairData(null);
                  setEarlierPreviewUrl(null);
                  setRecentPreviewUrl(null);
                  setAnalysisResult(null);
                  onRecordUpdated(null);
                }}
                className="px-2.5 py-1 text-xs text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
              >
                {preset.name.split(',')[0]}
              </button>
            ))}
          </div>
        </div>

        {/* Actions */}
        <div className="pt-2 border-t border-slate-200 space-y-2.5">
          <button
            type="button"
            disabled={isRunning}
            onClick={() => void collectImagery().then((res) => res && setPipelineStage('idle'))}
            className="w-full py-2 px-4 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-4 h-4 text-slate-600" />
            <span>Fetch Satellite Images</span>
          </button>

          <button
            type="button"
            disabled={isRunning}
            onClick={() => void handleRunAnalysis()}
            className="w-full py-2.5 px-4 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-50 rounded-lg flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            <span>{isRunning ? 'Processing Satellite Pair...' : 'Analyze Changes'}</span>
          </button>
        </div>

        {/* Model Pipeline Progress */}
        {(isRunning || pipelineStage === 'complete') && (
          <div className="pt-3 border-t border-slate-200 space-y-2">
            <div className="text-xs font-medium text-slate-700">Deep Learning Pipeline</div>
            <div className="space-y-1.5">
              {PIPELINE_STEPS.map((step, idx) => {
                const isDone =
                  pipelineStage === 'complete' || (currentStageIndex > idx && currentStageIndex !== -1);
                const isActive = pipelineStage === step.key;
                return (
                  <div key={step.key} className="flex items-center justify-between text-xs">
                    <span className={isDone ? 'text-slate-800 font-medium' : isActive ? 'text-sky-700 font-medium' : 'text-slate-400'}>
                      {idx + 1}. {step.label}
                    </span>
                    <span className="font-mono-tabular text-[11px]">
                      {isDone ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600 inline" />
                      ) : isActive ? (
                        <Loader2 className="w-3.5 h-3.5 text-sky-600 animate-spin inline" />
                      ) : (
                        '—'
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </aside>

      {/* Main Analysis Stage */}
      <div className="lg:col-span-8 space-y-6">
        {errorBanner && (
          <div role="alert" className="p-4 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-800">
            {errorBanner}
          </div>
        )}

        {/* Expected Output Header Summary */}
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-xs text-slate-500">SatChange Analysis Summary</div>
              <h1 className="mt-1 text-2xl font-semibold text-slate-900 tracking-tight">
                {locationName}
              </h1>
              <div className="mt-1.5 text-xs font-mono-tabular text-slate-600">
                Latitude: {formatLat(latitude)} · Longitude: {formatLng(longitude)} · Window: {date1} to {date2}
              </div>
            </div>

            {analysisResult && (
              <div className="flex items-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleSave()}
                  className="px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSaving ? 'Saving...' : 'Save Analysis'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadAnalysisPdfReport(analysisResult)}
                  className="px-3.5 py-2 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download PDF Report</span>
                </button>
              </div>
            )}
          </div>

          {savedNotice && (
            <div className="mt-3 text-xs font-medium text-emerald-700">{savedNotice}</div>
          )}

          {analysisResult ? (
            <div className="mt-6 pt-6 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-6">
              <div>
                <div className="text-xs text-slate-500">Change Percentage</div>
                <div className="mt-1 text-3xl font-semibold text-slate-900 font-mono-tabular">
                  {analysisResult.changePercentage.toFixed(1)}%
                </div>
                <div className="mt-1 text-xs text-slate-500 font-mono-tabular">
                  {analysisResult.changedRegionsCount} detected clusters
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-500">Change Classification</div>
                <div className="mt-1 text-xl font-semibold text-slate-900">
                  {analysisResult.changeType}
                </div>
                <div className="mt-1 text-xs text-slate-500">Dominant land-cover transition</div>
              </div>

              <div>
                <div className="text-xs text-slate-500">Severity Level</div>
                <div className={`mt-1 text-2xl font-semibold ${severityColor}`}>
                  {analysisResult.severity}
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  Validated area & cluster threshold
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-5 pt-5 border-t border-slate-200 text-xs text-slate-500">
              {earlierPreviewUrl && recentPreviewUrl
                ? 'Satellite imagery pair acquired. Click "Analyze Changes" to execute preprocessing, ResNet + Siamese Transformer + U-Net inference, classification, and severity scoring.'
                : 'Click "Fetch Satellite Images" to preview both dates first, or "Analyze Changes" to run the complete pipeline.'}
            </div>
          )}
        </div>

        {/* Satellite Image Comparison & Detected Change Map */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-base font-semibold text-slate-900">
              Bitemporal Satellite Image Comparison
            </h2>
            {pairData && (
              <span className="text-xs font-mono-tabular text-slate-500">
                Resolution ~{pairData.metersPerPixel} m/px · Aligned {pairData.cropPixels}×{pairData.cropPixels} px scene
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
              <div className="px-3 py-2 border-b border-slate-200 bg-white">
                <div className="text-xs font-semibold text-slate-800">Date 1 — Earlier Image</div>
                <div className="text-[11px] font-mono-tabular text-slate-500">
                  {date1}
                  {pairData?.earlier.releaseDate ? ` · Release ${pairData.earlier.releaseDate}` : ''}
                </div>
              </div>
              <div className="aspect-square flex items-center justify-center bg-slate-100">
                {earlierPreviewUrl ? (
                  <img
                    src={earlierPreviewUrl}
                    alt={`Earlier satellite capture for ${locationName}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="p-4 text-center text-xs text-slate-400">
                    Awaiting satellite capture
                  </div>
                )}
              </div>
              {pairData?.earlier.sentinelMeta && (
                <div className="px-3 py-1.5 border-t border-slate-200 text-[11px] font-mono-tabular text-slate-500 truncate">
                  {pairData.earlier.sentinelMeta.platform} · Cloud{' '}
                  {pairData.earlier.sentinelMeta.cloudCover ?? '—'}%
                </div>
              )}
            </div>

            <div className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
              <div className="px-3 py-2 border-b border-slate-200 bg-white">
                <div className="text-xs font-semibold text-slate-800">Date 2 — Recent Image</div>
                <div className="text-[11px] font-mono-tabular text-slate-500">
                  {date2}
                  {pairData?.recent.releaseDate ? ` · Release ${pairData.recent.releaseDate}` : ''}
                </div>
              </div>
              <div className="aspect-square flex items-center justify-center bg-slate-100">
                {recentPreviewUrl ? (
                  <img
                    src={recentPreviewUrl}
                    alt={`Recent satellite capture for ${locationName}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="p-4 text-center text-xs text-slate-400">
                    Awaiting satellite capture
                  </div>
                )}
              </div>
              {pairData?.recent.sentinelMeta && (
                <div className="px-3 py-1.5 border-t border-slate-200 text-[11px] font-mono-tabular text-slate-500 truncate">
                  {pairData.recent.sentinelMeta.platform} · Cloud{' '}
                  {pairData.recent.sentinelMeta.cloudCover ?? '—'}%
                </div>
              )}
            </div>

            <div className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
              <div className="px-3 py-2 border-b border-slate-200 bg-white">
                <div className="text-xs font-semibold text-slate-800">Detected Change Map</div>
                <div className="text-[11px] font-mono-tabular text-slate-500">
                  {analysisResult
                    ? `${analysisResult.changePercentage.toFixed(1)}% changed · ${analysisResult.severity}`
                    : 'Pending U-Net segmentation'}
                </div>
              </div>
              <div className="aspect-square flex items-center justify-center bg-slate-100">
                {analysisResult?.thumbnailChangeMap ? (
                  <img
                    src={analysisResult.thumbnailChangeMap}
                    alt={`Detected change mask for ${locationName}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="p-4 text-center text-xs text-slate-400">
                    Run analysis to generate change map
                  </div>
                )}
              </div>
              <div className="px-3 py-1.5 border-t border-slate-200 text-[11px] text-slate-500 truncate">
                Red: Urban · Amber: Forest · Blue: Water · Green: Agri
              </div>
            </div>
          </div>

          {/* Interactive Bitemporal Wipe Comparison when both images exist */}
          {earlierPreviewUrl && recentPreviewUrl && (
            <div className="pt-4 border-t border-slate-200">
              <div className="flex items-center justify-between text-xs text-slate-600 mb-2">
                <span className="font-medium text-slate-800">Bitemporal Swipe Inspection</span>
                <span className="font-mono-tabular">
                  {date1} ({swipePosition}%) / {date2} ({100 - swipePosition}%)
                </span>
              </div>
              <div className="relative h-64 w-full rounded-lg overflow-hidden border border-slate-200 bg-slate-900 select-none">
                <img
                  src={recentPreviewUrl}
                  alt="Recent layer"
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover"
                />
                <div
                  className="absolute inset-0 overflow-hidden"
                  style={{clipPath: `inset(0 ${100 - swipePosition}% 0 0)`}}
                >
                  <img
                    src={earlierPreviewUrl}
                    alt="Earlier layer"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-white shadow"
                  style={{left: `${swipePosition}%`}}
                />
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={swipePosition}
                onChange={(e) => setSwipePosition(Number(e.target.value))}
                aria-label="Swipe between earlier and recent satellite image"
                className="w-full mt-2 accent-sky-700 cursor-pointer"
              />
            </div>
          )}
        </div>

        {/* Classification Breakdown & Preprocessing Telemetry */}
        {analysisResult && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h3 className="text-sm font-semibold text-slate-900">Change Type Distribution</h3>
              <div className="mt-4 space-y-3">
                {[
                  {label: 'Urban expansion', val: analysisResult.classBreakdown.urban, color: 'bg-red-600'},
                  {label: 'Deforestation', val: analysisResult.classBreakdown.deforestation, color: 'bg-amber-600'},
                  {label: 'Waterbody variation', val: analysisResult.classBreakdown.waterbody, color: 'bg-sky-600'},
                  {
                    label: 'Agricultural transformation',
                    val: analysisResult.classBreakdown.agricultural,
                    color: 'bg-green-600',
                  },
                ].map((row) => (
                  <div key={row.label}>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-700 font-medium">{row.label}</span>
                      <span className="font-mono-tabular text-slate-600">{row.val.toFixed(1)}%</span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div className={`h-full ${row.color} rounded-full`} style={{width: `${row.val}%`}} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h3 className="text-sm font-semibold text-slate-900">Preprocessing & Alignment Metrics</h3>
              <dl className="mt-4 divide-y divide-slate-100 text-xs">
                <div className="py-2 flex justify-between">
                  <dt className="text-slate-500">Normalized Tensor Size</dt>
                  <dd className="font-mono-tabular text-slate-900 font-medium">
                    {analysisResult.preprocessingSummary.resolution}
                  </dd>
                </div>
                <div className="py-2 flex justify-between">
                  <dt className="text-slate-500">Normalization Method</dt>
                  <dd className="font-mono-tabular text-slate-900 font-medium">
                    {analysisResult.preprocessingSummary.normalizationMethod}
                  </dd>
                </div>
                <div className="py-2 flex justify-between">
                  <dt className="text-slate-500">Sub-Pixel Co-Registration Shift</dt>
                  <dd className="font-mono-tabular text-slate-900 font-medium">
                    {analysisResult.preprocessingSummary.alignmentShiftPx} px
                  </dd>
                </div>
                <div className="py-2 flex justify-between">
                  <dt className="text-slate-500">Gaussian Noise Reduction</dt>
                  <dd className="font-mono-tabular text-slate-900 font-medium">
                    +{analysisResult.preprocessingSummary.noiseReductionDb} dB
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        )}

        {/* Embedded Interactive Map */}
        <InteractiveMapPanel
          latitude={latitude}
          longitude={longitude}
          locationName={locationName}
          changedPolygons={analysisResult?.changedPolygons ?? []}
          bounds={pairData?.bounds ?? null}
          heightClass="h-[400px]"
          onSelectCoordinates={(lat, lng) => {
            setLatitude(Number(lat.toFixed(6)));
            setLongitude(Number(lng.toFixed(6)));
            setLocationName(`Selected (${lat.toFixed(4)}, ${lng.toFixed(4)})`);
            setLocationInput(`${lat.toFixed(4)}, ${lng.toFixed(4)}`);
            setPairData(null);
            setAnalysisResult(null);
          }}
        />
      </div>
    </div>
  );
}
