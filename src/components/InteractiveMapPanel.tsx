import {useCallback, useEffect, useRef, useState} from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
  type MapCameraChangedEvent,
} from '@vis.gl/react-google-maps';
import {Layers, Minus, Plus} from 'lucide-react';
import type {ChangeType, ChangedRegionPolygon} from '../types/satchange';

interface InteractiveMapPanelProps {
  latitude: number;
  longitude: number;
  locationName: string;
  changedPolygons: ChangedRegionPolygon[];
  bounds?: {south: number; north: number; west: number; east: number} | null;
  heightClass?: string;
  onSelectCoordinates?: (lat: number, lng: number) => void;
}

const REGION_COLOR_MAP: Record<ChangeType, string> = {
  'Urban expansion': '#dc2626',
  Deforestation: '#d97706',
  'Waterbody variation': '#0284c7',
  'Agricultural transformation': '#16a34a',
};

function ChangeRegionsOverlay({
  changedPolygons,
  bounds,
  showOverlay,
  onSelectRegion,
}: {
  changedPolygons: ChangedRegionPolygon[];
  bounds?: {south: number; north: number; west: number; east: number} | null;
  showOverlay: boolean;
  onSelectRegion: (region: ChangedRegionPolygon | null) => void;
}) {
  const map = useMap();
  const overlaysRef = useRef<google.maps.Rectangle[]>([]);
  const frameRef = useRef<google.maps.Rectangle | null>(null);

  useEffect(() => {
    overlaysRef.current.forEach((rect) => rect.setMap(null));
    overlaysRef.current = [];
    if (frameRef.current) {
      frameRef.current.setMap(null);
      frameRef.current = null;
    }

    if (!map || !showOverlay) return;

    if (bounds) {
      frameRef.current = new google.maps.Rectangle({
        map,
        bounds: {
          north: bounds.north,
          south: bounds.south,
          east: bounds.east,
          west: bounds.west,
        },
        strokeColor: '#0284c7',
        strokeOpacity: 0.9,
        strokeWeight: 1.5,
        fillOpacity: 0,
        clickable: false,
      });
    }

    const created: google.maps.Rectangle[] = [];
    for (const poly of changedPolygons) {
      const color = REGION_COLOR_MAP[poly.changeType] ?? '#dc2626';
      const rect = new google.maps.Rectangle({
        map,
        bounds: {
          north: poly.maxLat,
          south: poly.minLat,
          east: poly.maxLng,
          west: poly.minLng,
        },
        strokeColor: color,
        strokeOpacity: 0.95,
        strokeWeight: 1.5,
        fillColor: color,
        fillOpacity: 0.25 + poly.intensity * 0.25,
        clickable: true,
      });
      rect.addListener('click', () => {
        onSelectRegion(poly);
      });
      created.push(rect);
    }
    overlaysRef.current = created;

    return () => {
      created.forEach((r) => r.setMap(null));
      if (frameRef.current) {
        frameRef.current.setMap(null);
        frameRef.current = null;
      }
    };
  }, [map, changedPolygons, bounds, showOverlay, onSelectRegion]);

  return null;
}

function ZoomSyncControls({
  center,
  zoom,
  onZoomChange,
}: {
  center: {lat: number; lng: number};
  zoom: number;
  onZoomChange: (nextZoom: number) => void;
}) {
  const map = useMap();

  useEffect(() => {
    if (!map) return;
    map.panTo(center);
  }, [map, center.lat, center.lng]);

  return (
    <div className="flex flex-col bg-white border border-slate-200 rounded-lg overflow-hidden shadow-sm">
      <button
        type="button"
        onClick={() => {
          const next = Math.min(19, (map?.getZoom() ?? zoom) + 1);
          map?.setZoom(next);
          onZoomChange(next);
        }}
        aria-label="Zoom in"
        className="w-9 h-9 flex items-center justify-center text-slate-700 hover:bg-slate-100 border-b border-slate-200 transition-colors cursor-pointer"
      >
        <Plus className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={() => {
          const next = Math.max(3, (map?.getZoom() ?? zoom) - 1);
          map?.setZoom(next);
          onZoomChange(next);
        }}
        aria-label="Zoom out"
        className="w-9 h-9 flex items-center justify-center text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
      >
        <Minus className="w-4 h-4" />
      </button>
    </div>
  );
}

export function InteractiveMapPanel({
  latitude,
  longitude,
  locationName,
  changedPolygons,
  bounds,
  heightClass = 'h-[440px]',
  onSelectCoordinates,
}: InteractiveMapPanelProps) {
  const [mapTypeId, setMapTypeId] = useState<'hybrid' | 'satellite' | 'roadmap'>('hybrid');
  const [zoom, setZoom] = useState(14);
  const [showOverlay, setShowOverlay] = useState(true);
  const [infoOpen, setInfoOpen] = useState(false);
  const [selectedRegion, setSelectedRegion] = useState<ChangedRegionPolygon | null>(null);
  const [markerEl, setMarkerEl] = useState<google.maps.marker.AdvancedMarkerElement | null>(null);

  const handleCameraChange = useCallback((ev: MapCameraChangedEvent) => {
    setZoom(Math.round(ev.detail.zoom));
  }, []);

  const handleSelectRegion = useCallback((region: ChangedRegionPolygon | null) => {
    setSelectedRegion(region);
  }, []);

  const latLabel = `${Math.abs(latitude).toFixed(4)}° ${latitude >= 0 ? 'N' : 'S'}`;
  const lngLabel = `${Math.abs(longitude).toFixed(4)}° ${longitude >= 0 ? 'E' : 'W'}`;

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-900 truncate">{locationName}</div>
          <div className="text-xs font-mono text-slate-500 tabular-nums mt-0.5">
            {latLabel} · {lngLabel} · Zoom {zoom}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
            {(['hybrid', 'satellite', 'roadmap'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setMapTypeId(mode)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap cursor-pointer ${
                  mapTypeId === mode ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          {changedPolygons.length > 0 && (
            <button
              type="button"
              onClick={() => setShowOverlay((prev) => !prev)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                showOverlay
                  ? 'bg-sky-50 border-sky-200 text-sky-800'
                  : 'bg-white border-slate-200 text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>{showOverlay ? 'Hide Change Regions' : 'Show Change Regions'}</span>
            </button>
          )}
        </div>
      </div>

      <div className={`relative w-full ${heightClass}`}>
        <GoogleMap
          mapId="DEMO_MAP_ID"
          defaultCenter={{lat: latitude, lng: longitude}}
          defaultZoom={14}
          mapTypeId={mapTypeId}
          gestureHandling="greedy"
          disableDefaultUI={true}
          onCameraChanged={handleCameraChange}
          onClick={(e) => {
            if (onSelectCoordinates && e.detail.latLng) {
              onSelectCoordinates(e.detail.latLng.lat, e.detail.latLng.lng);
            }
          }}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          style={{width: '100%', height: '100%'}}
        >
          <AdvancedMarker
            ref={setMarkerEl}
            position={{lat: latitude, lng: longitude}}
            onClick={() => setInfoOpen(true)}
            title={locationName}
          >
            <Pin background="#0369a1" borderColor="#0c4a6e" glyphColor="#ffffff" />
          </AdvancedMarker>

          {infoOpen && markerEl && (
            <InfoWindow anchor={markerEl} onCloseClick={() => setInfoOpen(false)}>
              <div className="text-xs text-slate-800 max-w-[220px]">
                <div className="font-semibold">{locationName}</div>
                <div className="font-mono text-slate-600 mt-1">
                  {latLabel}, {lngLabel}
                </div>
                {changedPolygons.length > 0 && (
                  <div className="mt-1 text-slate-600">
                    {changedPolygons.length} detected change clusters highlighted
                  </div>
                )}
              </div>
            </InfoWindow>
          )}

          {selectedRegion && (
            <InfoWindow
              position={{
                lat: (selectedRegion.minLat + selectedRegion.maxLat) / 2,
                lng: (selectedRegion.minLng + selectedRegion.maxLng) / 2,
              }}
              onCloseClick={() => setSelectedRegion(null)}
            >
              <div className="text-xs text-slate-800">
                <div className="font-semibold">{selectedRegion.changeType}</div>
                <div className="text-slate-600 mt-1 font-mono tabular-nums">
                  Change intensity: {Math.round(selectedRegion.intensity * 100)}%
                </div>
              </div>
            </InfoWindow>
          )}

          <ChangeRegionsOverlay
            changedPolygons={changedPolygons}
            bounds={bounds}
            showOverlay={showOverlay}
            onSelectRegion={handleSelectRegion}
          />

          <div className="absolute right-3 bottom-3 z-10">
            <ZoomSyncControls
              center={{lat: latitude, lng: longitude}}
              zoom={zoom}
              onZoomChange={setZoom}
            />
          </div>
        </GoogleMap>
      </div>

      {changedPolygons.length > 0 && (
        <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center gap-4 text-xs text-slate-600">
          <span className="font-medium text-slate-700">Highlighted Regions:</span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-red-600 inline-block" /> Urban expansion
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-amber-600 inline-block" /> Deforestation
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-sky-600 inline-block" /> Waterbody variation
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-green-600 inline-block" /> Agricultural transformation
          </span>
        </div>
      )}
    </div>
  );
}
