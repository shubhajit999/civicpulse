import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { formatStatusLabel } from '../common/StatusBadge.jsx';

const DEFAULT_MAP_CENTER = [28.6139, 77.209];

export function isValidCoordinate(lat, lng) {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function groupPublicIssuesByCell(items = []) {
  const groups = new Map();
  let skippedInvalidCount = 0;

  for (const item of items || []) {
    if (!item || !isValidCoordinate(item.approx_latitude, item.approx_longitude)) {
      skippedInvalidCount += 1;
      continue;
    }

    const key = `${item.approx_latitude}:${item.approx_longitude}`;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        approx_latitude: item.approx_latitude,
        approx_longitude: item.approx_longitude,
        items: [],
      });
    }
    groups.get(key).items.push(item);
  }

  const grouped = Array.from(groups.values()).map((entry) => ({
    ...entry,
    count: entry.items.length,
    organizations: [...new Set(entry.items.map((i) => i.organization_name))],
    categories: [...new Set(entry.items.map((i) => i.category_name))],
  }));

  return { grouped, skippedInvalidCount };
}

function createSafePopupElement(group) {
  const container = document.createElement('div');
  container.className = 'text-xs text-slate-800 space-y-1.5 min-w-[200px]';

  const heading = document.createElement('p');
  heading.className = 'font-bold text-[#075B3D]';
  heading.textContent = `${group.count} anonymized ${group.count === 1 ? 'report' : 'reports'}`;
  container.appendChild(heading);

  const areaNote = document.createElement('p');
  areaNote.className = 'text-[11px] text-slate-500';
  areaNote.textContent = `Approx. grid (${group.approx_latitude}, ${group.approx_longitude}) — not an exact location`;
  container.appendChild(areaNote);

  const list = document.createElement('ul');
  list.className = 'space-y-1 border-t border-slate-200 pt-1.5';

  const previewItems = group.items.slice(0, 4);
  for (const item of previewItems) {
    const li = document.createElement('li');
    li.className = 'text-[11px] text-slate-700';
    const resolvedPart = item.resolved_date ? ` · Resolved ${item.resolved_date}` : '';
    li.textContent = `${item.organization_name} · ${item.category_name} · ${formatStatusLabel(item.status)} (${item.created_date}${resolvedPart})`;
    list.appendChild(li);
  }

  if (group.items.length > 4) {
    const more = document.createElement('li');
    more.className = 'text-[11px] font-medium text-slate-500';
    more.textContent = `+ ${group.items.length - 4} more in this grid area`;
    list.appendChild(more);
  }

  container.appendChild(list);
  return container;
}

export function PublicIssueMap({
  items = [],
  centerLat = null,
  centerLng = null,
  loading = false,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerGroupRef = useRef(null);
  const [mapError, setMapError] = useState('');

  const { grouped, skippedInvalidCount } = useMemo(
    () => groupPublicIssuesByCell(items),
    [items],
  );

  useEffect(() => {
    if (!containerRef.current || mapRef.current) {
      return undefined;
    }

    const initialCenter = isValidCoordinate(centerLat, centerLng)
      ? [centerLat, centerLng]
      : DEFAULT_MAP_CENTER;

    try {
      const map = L.map(containerRef.current, {
        center: initialCenter,
        zoom: 12,
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(map);

      const markersLayer = L.layerGroup().addTo(map);
      mapRef.current = map;
      layerGroupRef.current = markersLayer;
      setMapError('');
    } catch {
      setMapError(
        'Interactive map view is unavailable in this environment. Use the anonymized report list below.',
      );
    }

    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        layerGroupRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const markersLayer = layerGroupRef.current;
    if (!map || !markersLayer) {
      return;
    }

    markersLayer.clearLayers();

    for (const group of grouped) {
      const marker = L.circleMarker([group.approx_latitude, group.approx_longitude], {
        radius: Math.min(20, 8 + group.count * 2),
        color: '#075B3D',
        fillColor: '#087A50',
        fillOpacity: 0.72,
        weight: 2,
      });
      marker.bindPopup(createSafePopupElement(group));
      marker.addTo(markersLayer);
    }

    if (grouped.length > 1 && typeof map.fitBounds === 'function') {
      const bounds = L.latLngBounds(
        grouped.map((g) => [g.approx_latitude, g.approx_longitude]),
      );
      map.fitBounds(bounds, { padding: [32, 32], maxZoom: 14 });
    } else if (grouped.length === 1) {
      map.setView([grouped[0].approx_latitude, grouped[0].approx_longitude], 14);
    } else if (isValidCoordinate(centerLat, centerLng)) {
      map.setView([centerLat, centerLng], 12);
    }
  }, [grouped, centerLat, centerLng]);

  return (
    <div className="space-y-3">
      {mapError ? (
        <div
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
        >
          {mapError}
        </div>
      ) : (
        <div className="relative">
          <div
            ref={containerRef}
            data-testid="public-issue-map"
            className="h-72 w-full rounded-xl border border-emerald-900/15 bg-slate-100 sm:h-96 lg:h-[460px]"
          />
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center rounded-xl bg-white/75 backdrop-blur-[1px]">
              <p className="rounded-full border border-emerald-900/10 bg-white px-4 py-2 text-sm font-semibold text-[#075B3D] shadow-sm" role="status">
                Updating map markers...
              </p>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F5F8F6] px-3.5 py-2.5 text-xs text-slate-600">
        <p>
          <span className="font-semibold text-[#075B3D]">Privacy note:</span> Markers show
          approximate ~110m grid areas ({grouped.length} map{' '}
          {grouped.length === 1 ? 'cluster' : 'clusters'}), never exact incident locations.
        </p>
        {skippedInvalidCount > 0 && (
          <p className="font-medium text-amber-800">
            {skippedInvalidCount} {skippedInvalidCount === 1 ? 'record' : 'records'} omitted due
            to invalid coordinates.
          </p>
        )}
      </div>
    </div>
  );
}
