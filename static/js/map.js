async function fetchMapJson(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function loadVisitStats(endpoint, count) {
  if (!endpoint) return null;

  count.textContent = 'Loading...';
  try {
    const stats = await fetchMapJson(endpoint, { method: 'POST', credentials: 'omit' });
    if (!Number.isSafeInteger(stats?.total) || stats.total < 0 ||
        !stats.countries || typeof stats.countries !== 'object' || Array.isArray(stats.countries)) {
      throw new Error('Invalid visit statistics');
    }
    count.textContent = stats.total.toLocaleString();
    return stats;
  } catch (error) {
    count.textContent = 'Unavailable';
    console.warn('Visitor statistics could not be loaded:', error);
    return null;
  }
}

async function initWorldMap() {
  const section = document.getElementById('map');
  const container = document.getElementById('world-map');
  const status = document.getElementById('map-status');
  const cityNote = document.getElementById('map-city-note');
  const count = document.getElementById('visit-count');
  const visits = loadVisitStats(section.dataset.visitsApi.trim(), count);

  let chart;
  let world;
  const countryCounts = new Map();
  try {
    if (!window.echarts) throw new Error('ECharts is unavailable');
    world = await fetchMapJson('static/assets/maps/world.geojson');
    window.echarts.registerMap('visitor-world', world);
    chart = window.echarts.init(container);
    chart.setOption({
      tooltip: {
        trigger: 'item',
        renderMode: 'richText',
        formatter: ({ name, seriesId }) => seriesId !== 'cities' && countryCounts.has(name)
          ? `${name}\nVisits: ${countryCounts.get(name).toLocaleString()}`
          : name
      },
      geo: {
        map: 'visitor-world',
        roam: true,
        tooltip: { show: true },
        itemStyle: { areaColor: '#e3e8f3', borderColor: '#8997b8' }
      },
      series: [
        { id: 'visits', type: 'map', geoIndex: 0 },
        {
          id: 'cities',
          type: 'scatter',
          coordinateSystem: 'geo',
          geoIndex: 0,
          symbolSize: 8,
          z: 3,
          itemStyle: { color: '#96204d', borderColor: '#fff', borderWidth: 1, opacity: 1 },
          data: []
        }
      ]
    });
    const resize = new ResizeObserver(() => chart.resize());
    resize.observe(container);
  } catch (error) {
    chart?.dispose();
    container.hidden = true;
    status.textContent = 'The visitor map could not be loaded.';
    status.hidden = false;
    console.warn('Visitor map could not be loaded:', error);
    return;
  }

  const stats = await visits;
  if (!stats) return;
  const { countries } = stats;

  const data = [];
  for (const { properties: { name, code, additionalVisitCodes = [] } } of world.features) {
    if (!code) continue;
    let value = 0;
    for (const visitCode of [code, ...additionalVisitCodes]) {
      const visitsFromCode = countries[visitCode];
      if (Number.isSafeInteger(visitsFromCode) && visitsFromCode > 0) value += visitsFromCode;
    }
    countryCounts.set(name, value);
    if (value > 0) data.push({ name, value });
  }

  const cities = [];
  for (const city of Array.isArray(stats.cities) ? stats.cities : []) {
    if (typeof city?.name !== 'string' || !city.name.trim() ||
        !Number.isFinite(city.longitude) || Math.abs(city.longitude) > 180 ||
        !Number.isFinite(city.latitude) || Math.abs(city.latitude) > 90) continue;
    const name = city.name.trim();
    const region = typeof city.region === 'string' ? city.region.trim() : '';
    const label = region && region.toLowerCase() !== name.toLowerCase() ? `${name}, ${region}` : name;
    cities.push({ name: label, value: [city.longitude, city.latitude] });
  }

  chart.setOption({
    ...(data.length > 0 && {
      visualMap: {
        seriesIndex: 0,
        min: 0,
        max: Math.max(...data.map(({ value }) => value)),
        left: 0,
        bottom: 0,
        inRange: { color: ['#c9ddf8', '#2156ad'] },
        outOfRange: { color: '#e3e8f3' }
      }
    }),
    series: [{ id: 'visits', data }, { id: 'cities', data: cities }]
  });
  if (cityNote) cityNote.hidden = cities.length === 0;
}

initWorldMap();
