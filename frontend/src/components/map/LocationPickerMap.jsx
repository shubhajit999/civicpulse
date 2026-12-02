import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { isValidCoordinate } from './PublicIssueMap.jsx';

const DEFAULT_CENTER = [28.6139, 77.209];

function roundCoord(value) {
  return Number(Number(value).toFixed(6));
}

export function LocationPickerMap({
  latitude,
  longitude,
  centerLat = null,
  centerLng = null,
  onChange,
  disabled = false,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const [mapError, setMapError] = useState('');
  const [geoMessage, setGeoMessage] = useState('');
  const [locating, setLocating] = useState(false);

  const numericLat = latitude === '' || latitude === null ? NaN : Number(latitude);
  const numericLng = longitude === '' || longitude === null ? NaN : Number(longitude);
  const hasValidSelection = isValidCoordinate(numericLat, numericLng);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) {
      return undefined;
    }

    const initialCenter = hasValidSelection
      ? [numericLat, numericLng]
      : isValidCoordinate(centerLat, centerLng)
        ? [centerLat, centerLng]
        : DEFAULT_CENTER;

    try {
      const map = L.map(containerRef.current, {
        center: initialCenter,
        zoom: 14,
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(map);

      map.on('click', (event) => {
        if (!event?.latlng) return;
        const nextLat = roundCoord(event.latlng.lat);
        const nextLng = roundCoord(event.latlng.lng);
        if (isValidCoordinate(nextLat, nextLng)) {
          onChangeRef.current?.(String(nextLat), String(nextLng));
        }
      });

      mapRef.current = map;
      setMapError('');
    } catch {
      setMapError(
        'Interactive map picker could not be initialized. Enter coordinates manually below.',
      );
    }

    return () => {
      if (markerRef.current && typeof markerRef.current.remove === 'function') {
        markerRef.current.remove();
        markerRef.current = null;
      }
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!hasValidSelection) {
      if (markerRef.current && typeof markerRef.current.remove === 'function') {
        markerRef.current.remove();
        markerRef.current = null;
      }
      if (isValidCoordinate(centerLat, centerLng)) {
        map.setView([centerLat, centerLng], 14);
      }
      return;
    }

    const coords = [numericLat, numericLng];
    if (!markerRef.current) {
      const markerIcon =
        typeof L.divIcon === 'function'
          ? L.divIcon({
              className: 'civicpulse-location-pin',
              html: '<div style="width:18px;height:18px;border-radius:9999px;background:#087A50;border:3px solid #FACC15;box-shadow:0 2px 6px rgba(0,0,0,0.45);"></div>',
              iconSize: [18, 18],
              iconAnchor: [9, 9],
            })
          : undefined;

      const markerOptions = markerIcon
        ? { draggable: true, icon: markerIcon }
        : { draggable: true };

      const marker = L.marker(coords, markerOptions).addTo(map);
      if (typeof marker.on === 'function') {
        marker.on('dragend', (event) => {
          const pos = event?.target?.getLatLng?.();
          if (!pos) return;
          const draggedLat = roundCoord(pos.lat);
          const draggedLng = roundCoord(pos.lng);
          if (isValidCoordinate(draggedLat, draggedLng)) {
            onChangeRef.current?.(String(draggedLat), String(draggedLng));
          }
        });
      }
      markerRef.current = marker;
    } else if (typeof markerRef.current.setLatLng === 'function') {
      markerRef.current.setLatLng(coords);
    }

    map.setView(coords, map.getZoom?.() || 14);
  }, [hasValidSelection, numericLat, numericLng, centerLat, centerLng]);

  const handleUseMyLocation = () => {
    setGeoMessage('');
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoMessage('Browser geolocation is unavailable. Click the map or enter coordinates manually.');
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const nextLat = roundCoord(position.coords.latitude);
        const nextLng = roundCoord(position.coords.longitude);
        setLocating(false);
        if (isValidCoordinate(nextLat, nextLng)) {
          onChange?.(String(nextLat), String(nextLng));
          setGeoMessage('Marker moved to your current approximate browser location.');
        }
      },
      () => {
        setLocating(false);
        setGeoMessage(
          'Location permission denied or unavailable. You can click the map or enter coordinates manually.',
        );
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-600">
          Click on the map, drag the pin, or enter exact coordinates below.
        </p>
        <button
          type="button"
          onClick={handleUseMyLocation}
          disabled={disabled || locating}
          className="rounded-lg border border-[#087A50]/30 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-[#075B3D] transition-colors hover:bg-emerald-100 disabled:opacity-50"
        >
          {locating ? 'Locating...' : 'Use My Location (Optional)'}
        </button>
      </div>

      {geoMessage && <p className="text-xs font-medium text-[#075B3D]">{geoMessage}</p>}

      {mapError ? (
        <div
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
        >
          {mapError}
        </div>
      ) : (
        <div
          ref={containerRef}
          data-testid="location-picker-map"
          className="h-64 w-full rounded-xl border border-emerald-900/15 bg-slate-100 sm:h-72"
        />
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="report-latitude" className="block text-xs font-semibold text-[#172B24]">
            Latitude (-90 to 90)
          </label>
          <input
            id="report-latitude"
            type="number"
            step="any"
            required
            disabled={disabled}
            value={latitude}
            onChange={(e) => onChange?.(e.target.value, String(longitude ?? ''))}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
            placeholder="28.6139"
          />
        </div>
        <div>
          <label htmlFor="report-longitude" className="block text-xs font-semibold text-[#172B24]">
            Longitude (-180 to 180)
          </label>
          <input
            id="report-longitude"
            type="number"
            step="any"
            required
            disabled={disabled}
            value={longitude}
            onChange={(e) => onChange?.(String(latitude ?? ''), e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-[#172B24] focus:border-[#087A50] focus:outline-none focus:ring-2 focus:ring-[#087A50]/20"
            placeholder="77.2090"
          />
        </div>
      </div>

      <p className="rounded-lg bg-[#F5F8F6] px-3 py-2 text-xs text-slate-600">
        Privacy notice: Your exact selected location is stored only in your private complaint record
        for staff resolution and is never exposed through public pages.
      </p>
    </div>
  );
}
