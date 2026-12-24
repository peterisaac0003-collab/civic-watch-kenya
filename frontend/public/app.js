(() => {
  const toggle = document.querySelector('[data-menu-toggle]');
  const navigation = document.getElementById('primary-nav');
  if (!toggle || !navigation) return;

  const mobile = window.matchMedia('(max-width: 760px)');
  const closeMenu = () => {
    navigation.classList.remove('menu-open');
    navigation.classList.add('menu-collapsed');
    toggle.setAttribute('aria-expanded', 'false');
  };
  const syncMenu = () => {
    if (mobile.matches) {
      toggle.hidden = false;
      navigation.classList.add('menu-collapsed');
      if (!navigation.classList.contains('menu-open')) toggle.setAttribute('aria-expanded', 'false');
    } else {
      toggle.hidden = true;
      navigation.classList.remove('menu-collapsed', 'menu-open');
      toggle.setAttribute('aria-expanded', 'false');
    }
  };

  toggle.addEventListener('click', () => {
    const isOpen = toggle.getAttribute('aria-expanded') === 'true';
    navigation.classList.toggle('menu-open', !isOpen);
    toggle.setAttribute('aria-expanded', String(!isOpen));
  });
  navigation.addEventListener('click', (event) => {
    if (event.target.closest('a')) closeMenu();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
      closeMenu();
      toggle.focus();
    }
  });
  mobile.addEventListener('change', syncMenu);
  syncMenu();
})();

document.addEventListener('change', (event) => {
  const languageSelect = event.target.closest('[data-language-select]');
  if (languageSelect) {
    const form = languageSelect.form;
    if (form && typeof form.requestSubmit === 'function') form.requestSubmit();
    return;
  }

  const input = event.target.closest('[data-upload-input]');
  if (!input) return;
  const output = document.querySelector('[data-file-list]');
  if (!output) return;
  const files = Array.from(input.files || []);
  output.textContent = files.length
    ? files.map((file) => `${file.name} · ${(file.size / (1024 * 1024)).toFixed(1)} MB`).join(' / ')
    : (output.dataset.emptyMessage || 'No files selected.');
});

(() => {
  const form = document.querySelector('.report-form');
  const controls = document.querySelector('[data-draft-controls]');
  if (!form || !controls) return;

  const storageKey = 'civicwatch:report-draft:v1';
  const consentKey = 'civicwatch:report-draft-opt-in:v1';
  const optIn = controls.querySelector('[data-draft-opt-in]');
  const status = controls.querySelector('[data-draft-status]');
  const clearButton = controls.querySelector('[data-draft-clear]');
  let saveTimer;

  const setStatus = (key) => {
    status.textContent = status.dataset[key] || '';
  };
  const saveDraft = () => {
    if (!optIn.checked) return;
    const values = {};
    for (const field of form.elements) {
      if (!field.name || field.name === '_csrf' || field.type === 'file' || field.disabled) continue;
      values[field.name] = field.type === 'checkbox' ? field.checked : field.value;
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify(values));
      setStatus(navigator.onLine ? 'saved' : 'offline');
    } catch {
      setStatus('unavailable');
    }
  };
  const restoreDraft = () => {
    let values;
    try {
      values = JSON.parse(localStorage.getItem(storageKey) || 'null');
    } catch {
      values = null;
    }
    if (!values || typeof values !== 'object' || Array.isArray(values)) return false;
    for (const field of form.elements) {
      if (!field.name || field.name === '_csrf' || field.type === 'file' || !(field.name in values)) continue;
      if (field.type === 'checkbox') field.checked = Boolean(values[field.name]);
      else field.value = String(values[field.name]);
    }
    return true;
  };
  const clearDraft = () => {
    try {
      localStorage.removeItem(storageKey);
      localStorage.removeItem(consentKey);
    } catch { /* Storage may be disabled by the browser. */ }
    optIn.checked = false;
    setStatus('cleared');
  };

  try {
    optIn.checked = localStorage.getItem(consentKey) === 'yes';
    if (optIn.checked) {
      const restored = restoreDraft();
      setStatus(restored ? 'restored' : navigator.onLine ? 'enabled' : 'offline');
    }
  } catch {
    optIn.disabled = true;
    clearButton.disabled = true;
    setStatus('unavailable');
  }

  optIn.addEventListener('change', () => {
    if (optIn.checked) {
      try { localStorage.setItem(consentKey, 'yes'); } catch { setStatus('unavailable'); return; }
      if (restoreDraft()) setStatus('restored');
      else setStatus(navigator.onLine ? 'enabled' : 'offline');
      saveDraft();
      return;
    }
    clearDraft();
  });

  form.addEventListener('input', () => {
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(saveDraft, 250);
  });
  form.addEventListener('change', saveDraft);
  clearButton.addEventListener('click', clearDraft);
  window.addEventListener('offline', () => { if (optIn.checked) setStatus('offline'); });
  window.addEventListener('online', () => { if (optIn.checked) saveDraft(); });
  form.addEventListener('submit', () => {
    if (!navigator.onLine && optIn.checked) setStatus('offline');
    saveDraft();
  });
})();

const receivedReport = document.querySelector('[data-report-received]');
if (receivedReport) {
  try {
    localStorage.removeItem('civicwatch:report-draft:v1');
    localStorage.removeItem('civicwatch:report-draft-opt-in:v1');
  } catch { /* Storage may be disabled by the browser. */ }
}

(() => {
  const dateButton = document.querySelector('[data-use-current-time]');
  const dateField = document.querySelector('.report-form [name="incidentDate"]');
  const timeField = document.querySelector('.report-form [name="incidentTime"]');
  const certaintyField = document.querySelector('.report-form [name="timeCertainty"]');
  const timeStatus = document.querySelector('[data-time-helper-status]');
  if (dateButton && dateField && timeField && certaintyField) {
    dateButton.addEventListener('click', () => {
      const now = new Date();
      const dateParts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit'
      }).formatToParts(now).map((part) => [part.type, part.value]));
      const timeParts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
      }).formatToParts(now).map((part) => [part.type, part.value]));
      dateField.value = `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
      timeField.value = `${timeParts.hour}:${timeParts.minute}`;
      certaintyField.value = 'exact';
      if (timeStatus) timeStatus.textContent = timeStatus.dataset.readyMessage || 'Current Kenya date and time added. Use this only for an incident happening now.';
    });
  }

  const locationButton = document.querySelector('[data-use-device-location]');
  const latitudeField = document.querySelector('.report-form [name="latitude"]');
  const longitudeField = document.querySelector('.report-form [name="longitude"]');
  const locationStatus = document.querySelector('[data-location-helper-status]');
  if (locationButton && latitudeField && longitudeField) {
    locationButton.addEventListener('click', () => {
      if (!navigator.geolocation) {
        if (locationStatus) locationStatus.textContent = locationStatus.dataset.noSupportMessage || 'This browser does not support device location. Enter coordinates manually if available.';
        return;
      }
      locationButton.disabled = true;
      locationButton.setAttribute('aria-busy', 'true');
      if (locationStatus) locationStatus.textContent = locationStatus.dataset.loadingMessage || 'Waiting for your permission and device location…';
      navigator.geolocation.getCurrentPosition((position) => {
        latitudeField.value = position.coords.latitude.toFixed(4);
        longitudeField.value = position.coords.longitude.toFixed(4);
        if (locationStatus) locationStatus.textContent = locationStatus.dataset.successMessage || 'Device coordinates added. Confirm they match the incident location before submitting.';
        locationButton.disabled = false;
        locationButton.removeAttribute('aria-busy');
      }, (error) => {
        const messages = {
          1: locationStatus.dataset.deniedMessage || 'Location permission was not granted. You can enter coordinates manually or leave them blank.',
          2: locationStatus.dataset.unavailableMessage || 'Your device could not determine a location. Try again or enter coordinates manually.',
          3: locationStatus.dataset.timeoutMessage || 'Location took too long. Try again or enter coordinates manually.'
        };
        if (locationStatus) locationStatus.textContent = messages[error.code] || locationStatus.dataset.errorMessage || 'Location is unavailable. You can enter coordinates manually or leave them blank.';
        locationButton.disabled = false;
        locationButton.removeAttribute('aria-busy');
      }, { enableHighAccuracy: false, maximumAge: 60000, timeout: 10000 });
    });
  }
})();

document.addEventListener('click', async (event) => {
  const copyButton = event.target.closest('[data-copy-button]');
  if (copyButton) {
    const input = document.querySelector('[data-copy-value]');
    const status = document.querySelector('[data-copy-status]');
    if (!input) return;
    try {
      await navigator.clipboard.writeText(input.value);
      if (status) status.textContent = status.dataset.copiedMessage || 'Tracking key copied.';
    } catch {
      input.focus();
      input.select();
      if (status) status.textContent = status.dataset.fallbackMessage || 'Key selected. Copy it using your device controls.';
    }
    return;
  }
  if (event.target.closest('[data-print-report]')) window.print();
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
  const mapMessages = mapElement.closest('.incident-overview')?.dataset || {};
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
      empty.textContent = mapMessages.noReviewed || 'No reviewed reports to show yet.';
      countyList.append(empty);
      return;
    }
    const max = Math.max(...counties.map((item) => item.incidents), 1);
    counties.forEach((county) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'county-row';
      row.setAttribute('aria-label', `${county.county}: ${formatNumber(county.incidents)} ${county.incidents === 1 ? (mapMessages.reviewOne || 'reviewed report') : (mapMessages.reviewMany || 'reviewed reports')}, ${formatNumber(county.highSeverity)} ${mapMessages.highSeverity || 'high or critical severity'}`);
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
      meta.textContent = `${formatNumber(county.highSeverity)} ${mapMessages.highSeverity || 'high / critical severity'} · ${formatNumber(county.violenceRelated)} ${mapMessages.violenceRelated || 'violence-related'}`;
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
      heading.textContent = `${cluster.count} ${cluster.count === 1 ? (mapMessages.clusterOne || 'reviewed report') : (mapMessages.clusterMany || 'reviewed reports')}`;
      const county = document.createElement('span');
      county.textContent = [cluster.neighborhood, cluster.county].filter(Boolean).join(', ');
      const severity = document.createElement('small');
      severity.textContent = `${cluster.highSeverity} ${mapMessages.reporterHigh || 'marked high / critical by reporters'}`;
      const category = document.createElement('small');
      category.textContent = `${violenceRelated} ${mapMessages.violenceCategories || 'in violence-related categories'}`;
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
    countyList.textContent = mapMessages.mapError || 'Map statistics are temporarily unavailable. Please refresh to try again.';
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeIncidentMap);
} else {
  initializeIncidentMap();
}
