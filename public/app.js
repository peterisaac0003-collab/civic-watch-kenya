document.addEventListener('change', (event) => {
  const input = event.target.closest('[data-upload-input]');
  if (!input) return;
  const output = document.querySelector('[data-file-list]');
  if (!output) return;
  const files = Array.from(input.files || []);
  output.textContent = files.length
    ? files.map((file) => `${file.name} · ${(file.size / (1024 * 1024)).toFixed(1)} MB`).join(' / ')
    : 'No files selected.';
});

async function initializeIncidentMap() {
  const mapElement = document.querySelector('#incident-map');
  if (!mapElement || !window.L) return;

  const map = L.map(mapElement, { scrollWheelZoom: false }).setView([-0.8, 37.8], 6);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
  }).addTo(map);

  const countyList = document.querySelector('[data-county-list]');
  const filter = document.querySelector('#map-severity-filter');
  const markersLayer = L.layerGroup().addTo(map);
  let markers = [];
  let counties = [];

  const formatNumber = (value) => new Intl.NumberFormat().format(value || 0);
  const violenceCategories = new Set(['Physical assault', 'Fighting', 'Mob violence', 'Armed attack']);
  const isViolenceCategory = (marker) => violenceCategories.has(marker.category);
  const setSummary = (summary) => {
    document.querySelector('[data-map-incidents]').textContent = formatNumber(summary.incidents);
    document.querySelector('[data-map-high]').textContent = formatNumber(summary.highSeverity);
    document.querySelector('[data-map-violence]').textContent = formatNumber(summary.violenceRelated);
    document.querySelector('[data-map-mapped]').textContent = formatNumber(summary.mapped);
  };

  const renderCountyList = () => {
    countyList.replaceChildren();
    if (!counties.length) {
      const empty = document.createElement('p');
      empty.className = 'map-loading';
      empty.textContent = 'No reviewed reports to show yet.';
      countyList.append(empty);
      return;
    }
    const max = Math.max(...counties.map((item) => item.incidents), 1);
    counties.forEach((county) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'county-row';
      row.setAttribute('aria-label', `${county.county}: ${formatNumber(county.incidents)} reviewed reports, ${formatNumber(county.highSeverity)} high or critical severity`);
      const top = document.createElement('span');
      top.className = 'county-row-top';
      const name = document.createElement('strong');
      name.textContent = county.county;
      const count = document.createElement('span');
      count.textContent = formatNumber(county.incidents);
      top.append(name, count);
      const track = document.createElement('span');
      track.className = 'county-bar-track';
      const bar = document.createElement('span');
      bar.className = 'county-bar-fill';
      bar.style.width = `${Math.max(5, (county.incidents / max) * 100)}%`;
      track.append(bar);
      const meta = document.createElement('small');
      meta.textContent = `${formatNumber(county.highSeverity)} high / critical · ${formatNumber(county.violenceRelated)} violence-related`;
      row.append(top, track, meta);
      row.addEventListener('click', () => {
        const points = markers.filter((marker) => marker.county === county.county && (filter.value === 'all' || (filter.value === 'high' && ['high', 'critical'].includes(marker.severity)) || (filter.value === 'violence' && isViolenceCategory(marker))));
        if (points.length) map.fitBounds(L.latLngBounds(points.map((point) => [point.latitude, point.longitude])).pad(0.35));
      });
      countyList.append(row);
    });
  };

  const renderMarkers = () => {
    markersLayer.clearLayers();
    const filtered = filter.value === 'high'
      ? markers.filter((marker) => marker.severity === 'high' || marker.severity === 'critical')
      : filter.value === 'violence' ? markers.filter(isViolenceCategory) : markers;
    const clusters = new Map();
    filtered.forEach((marker) => {
      const key = `${marker.latitude},${marker.longitude}`;
      const cluster = clusters.get(key) || { ...marker, count: 0, highSeverity: 0, reports: [] };
      cluster.count += 1;
      if (marker.severity === 'high' || marker.severity === 'critical') cluster.highSeverity += 1;
      cluster.reports.push(marker);
      clusters.set(key, cluster);
    });

    clusters.forEach((cluster) => {
      const violenceRelated = cluster.reports.filter(isViolenceCategory).length;
      const high = cluster.highSeverity > 0 || violenceRelated > 0;
      const circle = L.circleMarker([cluster.latitude, cluster.longitude], {
        radius: Math.min(22, 8 + Math.sqrt(cluster.count) * 3),
        color: high ? '#9e4b42' : '#276f79',
        weight: 2,
        fillColor: high ? '#d77a64' : '#5ca39a',
        fillOpacity: 0.78
      });
      const popup = document.createElement('div');
      popup.className = 'map-popup';
      const heading = document.createElement('strong');
      heading.textContent = `${cluster.count} reviewed ${cluster.count === 1 ? 'report' : 'reports'}`;
      const county = document.createElement('span');
      county.textContent = [cluster.neighborhood, cluster.county].filter(Boolean).join(', ');
      const severity = document.createElement('small');
      severity.textContent = `${cluster.highSeverity} marked high / critical by reporters`;
      const category = document.createElement('small');
      category.textContent = `${violenceRelated} in violence-related categories`;
      popup.append(heading, county, severity, category);
      circle.bindPopup(popup);
      circle.addTo(markersLayer);
    });
  };

  filter.addEventListener('change', renderMarkers);
  try {
    const response = await fetch('/api/v1/dashboard/map', { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error('Could not load reviewed incident data.');
    const data = await response.json();
    markers = data.markers || [];
    counties = data.counties || [];
    setSummary(data.summary || {});
    renderCountyList();
    renderMarkers();
    if (markers.length) {
      map.fitBounds(L.latLngBounds(markers.map((marker) => [marker.latitude, marker.longitude])).pad(0.2), { maxZoom: 8 });
    }
    window.setTimeout(() => map.invalidateSize(), 100);
  } catch {
    countyList.textContent = 'Map statistics are temporarily unavailable. Please refresh to try again.';
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeIncidentMap);
} else {
  initializeIncidentMap();
}
