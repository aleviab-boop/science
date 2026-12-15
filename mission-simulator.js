(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const curve = [
    { f: 0, p: 1.03 }, { f: 5e13, p: 1.004 }, { f: 1e14, p: 0.994 },
    { f: 5e14, p: 0.939 }, { f: 1e15, p: 0.864 }, { f: 3e15, p: 0.745 }
  ];
  const paperUrl = 'https://doi.org/10.3389/fphy.2019.00169';
  const HISTORY_KEY = 'fieldnote-mission-runs-v1';
  let history = [];
  try { history = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); if (!Array.isArray(history)) history = []; } catch { history = []; }
  const fmt = (n, d = 3) => Number(n).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
  const sci = n => n === 0 ? '0' : n.toExponential(2).replace('e+', ' × 10^').replace('e-', ' × 10^−');
  const safe = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));

  const graphInfo = {
    solar: {
      title: 'Sun distance vs solar flux',
      intro: 'This graph shows how much sunlight reaches a solar array as its distance from the Sun changes. The green marker shows the Sun distance currently selected in Mission Study.',
      formula: 'Solar flux = 1361 W/m² ÷ distance² (AU). AU means the average Earth–Sun distance. For example, at 2 AU the model gives about 340 W/m².',
      reading: 'Read the horizontal axis as distance from the Sun and the vertical axis as incoming sunlight per square metre. Moving right means less sunlight; the curve follows an inverse-square relationship. The chart is about incoming sunlight, not electrical power by itself.',
      limits: 'It assumes a simple solar constant and does not account for panel angle, pointing, shadowing, degradation, conversion losses, or array temperature. The actual power estimate uses the other Mission Study inputs too.'
    },
    eclipse: {
      title: 'Eclipse vs average power',
      intro: 'This graph estimates how eclipse time reduces the average power available over an orbit. The marker reflects the currently selected eclipse fraction and sunlit screening power.',
      formula: 'Orbit-average screening power = sunlit screening power × (1 − eclipse fraction). For example, 10 W with 35% eclipse gives 6.5 W orbit-average.',
      reading: 'The horizontal axis is the percentage of an orbit spent in darkness; the vertical axis is the simple orbit-average power. More eclipse means less sunlight time and a lower average.',
      limits: 'This is a duty-cycle average. It does not calculate battery size, charging efficiency, peak loads, orbit timing, or whether stored energy can support the spacecraft during eclipse.'
    },
    temperature: {
      title: 'Cell temperature vs output',
      intro: 'This graph shows the prototype’s estimate of sunlit screening power at different cell temperatures. Its green marker uses the current temperature input. Radiation degradation is not applied.',
      formula: 'Efficiency(T) = efficiency at 25°C × [1 + (temperature coefficient ÷ 100) × (T − 25°C)]. Power is calculated from sunlight, cell area, and this adjusted efficiency; radiation retention is not applied.',
      reading: 'The horizontal axis is cell temperature in °C; the vertical axis is estimated sunlit watts. With a negative temperature coefficient, the line slopes down as the cell gets hotter.',
      limits: 'This is a linear correction around 25°C. It does not model thermal cycling, temperature gradients, detailed device physics, radiation damage, or lifetime degradation. Use a coefficient measured for the specific cell design.'
    },
    radiation: {
      title: 'Electron fluence vs retained power',
      intro: 'This graph is a research reference showing measured irradiation points for a CTJ30-80 triple-junction cell exposed to 1 MeV electrons. It is not connected to the mission calculator output.',
      formula: 'The measured paper points anchor the displayed curve. Between nonzero points, the visualization interpolates against log₁₀(fluence); from zero to the first point, it interpolates linearly. No radiation-retention factor is applied to the mission estimate.',
      reading: 'The horizontal axis is electron fluence on a logarithmic scale, so equal visual steps represent multiplicative changes. The vertical axis is the percentage of power retained relative to the paper’s unirradiated reference. This graph is informational; it does not alter the calculator result.',
      limits: 'This is not a radiation transport or orbit-dose simulator and it does not modify the mission output. The measurements apply only to the cited cell and 1 MeV electron test data; they do not establish mission lifetime performance for another cell technology.',
      source: paperUrl,
      sourceLabel: 'CTJ30-80 electron irradiation study (DOI)'
    }
  };

  function openGraphInfo(key) {
    const info = graphInfo[key];
    const dialog = $('mission-graph-dialog');
    if (!info || !dialog) return;
    $('mission-graph-title').textContent = info.title;
    $('mission-graph-intro').textContent = info.intro;
    $('mission-graph-formula').textContent = info.formula;
    $('mission-graph-reading').textContent = info.reading;
    $('mission-graph-limits').textContent = info.limits;
    const sourceWrap = $('mission-graph-source-wrap');
    const source = $('mission-graph-source');
    sourceWrap.hidden = !info.source;
    if (info.source) { source.href = info.source; source.textContent = info.sourceLabel; }
    if (!dialog.open) dialog.showModal();
  }

  document.querySelectorAll('.graph-info-button').forEach(button => button.addEventListener('click', () => openGraphInfo(button.dataset.graphInfo)));
  document.querySelector('[data-close-graph-dialog]')?.addEventListener('click', () => $('mission-graph-dialog')?.close());
  Object.entries({ 'ms-chart-solar': 'solar', 'ms-chart-eclipse': 'eclipse', 'ms-chart-temperature': 'temperature', 'ms-chart-radiation': 'radiation' }).forEach(([id, key]) => {
    const chart = $(id);
    if (!chart) return;
    chart.tabIndex = 0;
    chart.setAttribute('aria-haspopup', 'dialog');
    chart.setAttribute('aria-label', `${chart.getAttribute('aria-label')}. Activate to read more about this graph.`);
    chart.addEventListener('click', () => openGraphInfo(key));
    chart.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openGraphInfo(key); }
    });
  });

  function renderHistory() {
    const host = $('ms-history');
    if (!host) return;
    host.innerHTML = history.length ? `<div class="mission-history-list">${history.slice(0, 10).map(r => `<div class="mission-history-row"><div><b>${safe(r.orbit)} · ${fmt(r.years, 1)} years</b><small>${new Date(r.at).toLocaleString()} · ${fmt(r.au, 2)} AU · ${fmt(r.temp, 1)}°C · ${r.screeningPower == null ? 'legacy run with imported radiation assumption' : 'radiation excluded'}</small></div><strong>${fmt(r.screeningPower ?? r.eol, 4)} W</strong></div>`).join('')}</div>` : 'Mission runs will appear here after you calculate them. They are stored in this browser.';
  }

  function retentionAt(fluence) {
    if (fluence === 0) return { retention: 100, basis: 'measured unirradiated baseline', bracket: '0' };
    if (fluence < 0 || fluence > curve[curve.length - 1].f) return null;
    for (let i = 1; i < curve.length; i++) {
      const lo = curve[i - 1], hi = curve[i];
      if (fluence <= hi.f) {
        let p;
        if (lo.f === 0) p = lo.p + (hi.p - lo.p) * fluence / hi.f;
        else {
          const t = (Math.log10(fluence) - Math.log10(lo.f)) / (Math.log10(hi.f) - Math.log10(lo.f));
          p = lo.p + (hi.p - lo.p) * t;
        }
        return { retention: p / curve[0].p * 100, basis: 'interpolated between measured test points', bracket: `${sci(lo.f)} to ${sci(hi.f)} cm⁻²` };
      }
    }
    return null;
  }

  function nextIterationPlan({ coeff, temp, eclipse }) {
    const actions = [];
    if (Math.abs(coeff - (-0.05)) < 0.000001) actions.push('Confirm whether −0.05%/°C is still the illustrative starter. If it is not sourced for this exact cell, replace it with a datasheet or paper value and rerun the same case.');
    if (eclipse > 0) actions.push(`If orbit-average power matters to your requirement, verify the ${fmt(eclipse, 1)}% eclipse fraction with an orbit or power-system model before comparing runs.`);
    if (temp !== 25 && Math.abs(coeff - (-0.05)) >= 0.000001) actions.push('To measure temperature sensitivity, run a second case at a different sourced operating temperature while keeping all other inputs unchanged.');
    actions.push('Change one factor per run. Radiation degradation is excluded, so do not interpret these results as mission-end-of-life power.');
    return actions;
  }

  function read(id, fallback) {
    const value = Number($(id)?.value);
    return Number.isFinite(value) ? value : fallback;
  }

  function drawChart({ id, points, xMin, xMax, yMin, yMax, xTicks, yTicks, xLabel, yLabel, marker, logX = false, anchors = [] }) {
    const svg = $(id);
    if (!svg) return;
    const W = 360, H = 184, L = 48, R = 12, T = 12, B = 35;
    const plotW = W - L - R, plotH = H - T - B;
    const tx = x => logX ? (Math.log10(x) - Math.log10(xMin)) / (Math.log10(xMax) - Math.log10(xMin)) : (x - xMin) / (xMax - xMin);
    const X = x => L + tx(x) * plotW;
    const Y = y => T + (1 - (y - yMin) / (yMax - yMin)) * plotH;
    const fmtTick = n => Number(n).toLocaleString(undefined, { maximumFractionDigits: n < 10 ? 1 : 0 });
    const grid = yTicks.map(t => `<line class="chart-grid-line" x1="${L}" y1="${Y(t)}" x2="${W - R}" y2="${Y(t)}"/><text class="chart-axis-text" x="${L - 6}" y="${Y(t) + 3}" text-anchor="end">${fmtTick(t)}</text>`).join('');
    const ticks = xTicks.map(t => {
      const exponent = Math.floor(Math.log10(t));
      const coefficient = Number((t / (10 ** exponent)).toFixed(1));
      const label = logX ? `${coefficient}e${exponent}` : fmtTick(t);
      return `<line class="chart-tick-line" x1="${X(t)}" y1="${H - B}" x2="${X(t)}" y2="${H - B + 4}"/><text class="chart-axis-text" x="${X(t)}" y="${H - B + 15}" text-anchor="middle">${label}</text>`;
    }).join('');
    const line = points.map(p => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' ');
    const anchorDots = anchors.map(p => `<circle class="chart-anchor" cx="${X(p[0])}" cy="${Y(p[1])}" r="3.5"/>`).join('');
    const markerDot = marker && marker[0] >= xMin && marker[0] <= xMax && marker[1] >= yMin && marker[1] <= yMax
      ? `<line class="chart-marker-guide" x1="${X(marker[0])}" y1="${Y(marker[1])}" x2="${X(marker[0])}" y2="${H - B}"/><circle class="chart-marker" cx="${X(marker[0])}" cy="${Y(marker[1])}" r="5"/>` : '';
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = `<title>${safe(yLabel)} by ${safe(xLabel)}</title><g>${grid}</g><line class="chart-axis-line" x1="${L}" y1="${T}" x2="${L}" y2="${H - B}"/><line class="chart-axis-line" x1="${L}" y1="${H - B}" x2="${W - R}" y2="${H - B}"/>${ticks}<polyline class="chart-series" points="${line}"/>${anchorDots}${markerDot}<text class="chart-label" x="${L + plotW / 2}" y="${H - 2}" text-anchor="middle">${safe(xLabel)}</text><text class="chart-label" transform="translate(12 ${T + plotH / 2}) rotate(-90)" text-anchor="middle">${safe(yLabel)}</text>`;
  }

  function updateMissionCharts() {
    const au = Math.max(0.1, read('ms-au', 1));
    const eclipse = Math.max(0, Math.min(100, read('ms-eclipse', 0)));
    const temp = read('ms-temp', 25);
    const area = Math.max(0.0001, read('ms-area', 0.00265));
    const eff25 = Math.max(0, read('ms-eff', 28.6));
    const coeff = read('ms-coeff', -0.05);
    const baseFlux = 1361 / (au * au);
    const effAtTemp = Math.max(0, eff25 * (1 + coeff / 100 * (temp - 25)));
    const currentBol = baseFlux * area * effAtTemp / 100;
    const currentPower = currentBol;

    const auMax = Math.max(5, Math.ceil(au));
    const solarXs = [0.5, 1, 1.5, 2, 3, 5, auMax].filter((x, i, a) => x <= auMax && a.indexOf(x) === i).sort((a,b) => a-b);
    const solarPoints = solarXs.map(x => [x, 1361 / (x * x)]);
    drawChart({ id: 'ms-chart-solar', points: solarPoints, xMin: 0.5, xMax: auMax, yMin: 0, yMax: Math.max(1500, ...solarPoints.map(p => p[1])) * 1.08, xTicks: solarXs.filter((_,i) => i === 0 || i === solarXs.length - 1 || Number.isInteger(solarXs[i])), yTicks: [0, 0.33, 0.66, 1].map(v => Math.round(Math.max(1500, ...solarPoints.map(p => p[1])) * 1.08 * v)), xLabel: 'Sun distance (AU)', yLabel: 'Solar flux (W/m²)', marker: [au, baseFlux] });
    const solarCaption = $('ms-chart-solar-caption');
    if (solarCaption) solarCaption.textContent = `At ${au.toFixed(2)} AU: ${baseFlux.toLocaleString(undefined,{maximumFractionDigits:1})} W/m² incident sunlight.`;

    const eclipseXs = [0, 20, 40, 60, 80, 100];
    const eclipsePoints = eclipseXs.map(x => [x, currentPower * (1 - x / 100)]);
    drawChart({ id: 'ms-chart-eclipse', points: eclipsePoints, xMin: 0, xMax: 100, yMin: 0, yMax: Math.max(0.01, currentPower * 1.08), xTicks: [0, 25, 50, 75, 100], yTicks: [0, 0.33, 0.66, 1].map(v => currentPower * 1.08 * v), xLabel: 'Eclipse fraction (%)', yLabel: 'Average power (W)', marker: [eclipse, currentPower * (1 - eclipse / 100)] });
    const eclipseCaption = $('ms-chart-eclipse-caption');
    if (eclipseCaption) eclipseCaption.textContent = `At ${eclipse.toFixed(1)}% eclipse: ${(currentPower * (1 - eclipse / 100)).toFixed(4)} W orbit-average from ${currentPower.toFixed(4)} W sunlit screening power.`;

    const tMin = Math.min(-80, Math.floor((temp - 30) / 10) * 10), tMax = Math.max(120, Math.ceil((temp + 30) / 10) * 10);
    const tempXs = Array.from({ length: 41 }, (_, i) => tMin + (tMax - tMin) * i / 40);
    const tempPoints = tempXs.map(x => [x, Math.max(0, 1361 / (au * au) * area * eff25 / 100 * (1 + coeff / 100 * (x - 25)))]);
    const tempCurrent = Math.max(0, 1361 / (au * au) * area * eff25 / 100 * (1 + coeff / 100 * (temp - 25)));
    drawChart({ id: 'ms-chart-temperature', points: tempPoints, xMin: tMin, xMax: tMax, yMin: 0, yMax: Math.max(0.01, ...tempPoints.map(p => p[1])) * 1.08, xTicks: [tMin, (tMin + tMax) / 2, tMax], yTicks: [0, 0.33, 0.66, 1].map(v => Math.max(0.01, ...tempPoints.map(p => p[1])) * 1.08 * v), xLabel: 'Cell temperature (°C)', yLabel: 'Sunlit screening power (W)', marker: [temp, tempCurrent] });
    const tempCaption = $('ms-chart-temperature-caption');
    if (tempCaption) tempCaption.textContent = `${temp.toFixed(1)}°C and ${coeff.toFixed(3)}%/°C → ${tempCurrent.toFixed(4)} W sunlit screening power at ${au.toFixed(2)} AU (radiation excluded).`;

    const curvePoints = curve.filter(p => p.f > 0).map(p => [p.f, p.p / curve[0].p * 100]);
    const logPoints = [];
    for (let i = 0; i <= 60; i++) {
      const f = 1e13 * Math.pow(300, i / 60);
      const r = retentionAt(f);
      if (r) logPoints.push([f, r.retention]);
    }
    drawChart({ id: 'ms-chart-radiation', points: logPoints, xMin: 1e13, xMax: 3e15, yMin: 68, yMax: 102, xTicks: [1e13, 1e14, 1e15, 3e15], yTicks: [70, 80, 90, 100], xLabel: 'Fluence (e⁻/cm², log scale)', yLabel: 'Power retention (%)', marker: null, logX: true, anchors: curvePoints });
    const radCaption = $('ms-chart-radiation-caption');
    if (radCaption) radCaption.textContent = 'Published CTJ30-80 reference curve only; it is not used in the mission estimate.';
  }

  function run() {
    const years = Number($('ms-years').value);
    const au = Number($('ms-au').value);
    const eclipse = Number($('ms-eclipse').value);
    const temp = Number($('ms-temp').value);
    const area = Number($('ms-area').value);
    const eff25 = Number($('ms-eff').value);
    const coeff = Number($('ms-coeff').value);
    const mass = Number($('ms-mass').value);
    const box = $('ms-results');
    const title = $('ms-result-title');
    const required = [years, au, eclipse, temp, area, eff25, coeff, mass];
    if (required.some(v => !Number.isFinite(v)) || years <= 0 || au <= 0 || area <= 0 || eff25 <= 0 || eff25 > 80 || mass <= 0 || eclipse < 0 || eclipse >= 100) {
      title.textContent = 'Check the mission inputs';
      box.innerHTML = '<div class="mission-error">Enter valid positive values. Eclipse fraction must be from 0% up to (but not including) 100%.</div>';
      return;
    }

    const irradiance = 1361 / (au * au);
    const tempFactor = 1 + (coeff / 100) * (temp - 25);
    const eff = Math.max(0, Math.min(1, eff25 / 100 * tempFactor));
    const bol = irradiance * area * eff;
    const screeningPower = bol;
    const orbitAverage = screeningPower * (1 - eclipse / 100);
    const wkg = screeningPower / mass;
    const nextSteps = nextIterationPlan({ coeff, temp, eclipse });
    const record = { at: new Date().toISOString(), orbit: $('ms-orbit').value, years, au, eclipse, temp, area, eff25, coeff, mass, bol, screeningPower, average: orbitAverage, wkg, nextSteps };
    history.unshift(record); history = history.slice(0, 100);
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(history)); } catch {}
    renderHistory();
    title.textContent = 'Mission screening estimate calculated';
    box.innerHTML = `<div class="mission-result-grid"><div class="mission-kpi"><span>SUNLIT SCREENING POWER</span><b>${fmt(screeningPower, 4)} W</b><small>temperature adjusted; radiation excluded</small></div><div class="mission-kpi"><span>ORBIT-AVERAGE SCREENING POWER</span><b>${fmt(orbitAverage, 4)} W</b><small>simple eclipse-duty adjustment</small></div><div class="mission-kpi"><span>CELL SPECIFIC POWER</span><b>${fmt(wkg, 1)} W/kg</b><small>cell-only mass basis</small></div></div>
      <div class="mission-detail-list"><div><b>Scenario</b><span>${safe($('ms-orbit').value)} · ${fmt(years, 1)} years · ${fmt(au, 2)} AU · ${fmt(temp, 1)}°C</span></div><div><b>Radiation treatment</b><span>Excluded from this calculation; no mission-end-of-life degradation is estimated</span></div></div>
      <div class="mission-equations"><b>Calculation trace</b><code>Solar flux = 1361 / ${fmt(au, 3)}² = ${fmt(irradiance, 2)} W/m²</code><code>Efficiency at temperature = ${fmt(eff25, 2)}% × [1 + (${fmt(coeff, 4)}%/°C ÷ 100) × (${fmt(temp, 1)} − 25)] = ${fmt(eff * 100, 3)}%</code><code>Sunlit screening power = ${fmt(irradiance, 2)} × ${fmt(area, 4)} × ${fmt(eff, 5)} = ${fmt(screeningPower, 4)} W (no radiation factor applied)</code><code>Orbit-average screening power = ${fmt(screeningPower, 4)} × (1 − ${fmt(eclipse, 2)}% eclipse) = ${fmt(orbitAverage, 4)} W</code></div>
      <div class="mission-next-step"><div class="eyebrow">NEXT ITERATION · RULE-BASED PROMPTS</div><h4>What to do in the next run</h4><ol>${nextSteps.map(item => `<li>${safe(item)}</li>`).join('')}</ol><p>These prompts use the values and data-source fields in this run. They are not AI-generated discoveries or proof that a material change will improve performance.</p></div>
      <div class="mission-warning"><b>Interpretation limit:</b> this is an idealized cell-level screening estimate. Mission duration and orbit are saved as context but do not model radiation exposure or degradation. The temperature coefficient is a simple instantaneous correction, not a thermal-cycle lifetime model. The research curve elsewhere on this page is shown for context and does not affect these results.</div>`;
  }

  $('run-mission-study')?.addEventListener('click', run);
  document.querySelectorAll('#view-mission-study input, #view-mission-study select').forEach(input => input.addEventListener('input', updateMissionCharts));
  document.querySelectorAll('#view-mission-study select').forEach(input => input.addEventListener('change', updateMissionCharts));
  $('ms-export')?.addEventListener('click', () => {
    if (!history.length) return;
    const columns = ['at','orbit','years','au','eclipse','temp','area','eff25','coeff','mass','bol','screeningPower','average','wkg','nextSteps'];
    const csv = [columns.join(','), ...history.map(r => columns.map(k => `"${String(Array.isArray(r[k]) ? r[k].join(' | ') : r[k] ?? '').replaceAll('"','""')}"`).join(','))].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const link = document.createElement('a'); link.href = url; link.download = 'mission-study-runs.csv'; link.click(); URL.revokeObjectURL(url);
  });
  updateMissionCharts();
  renderHistory();
})();
