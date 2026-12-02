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
    return stats.countries;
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
        formatter: ({ name }) => countryCounts.has(name)
          ? `${name}\nVisits: ${countryCounts.get(name).toLocaleString()}`
          : name
      },
      series: [{
        id: 'visits',
        type: 'map',
        map: 'visitor-world',
        roam: true,
        itemStyle: { areaColor: '#e3e8f3', borderColor: '#8997b8' }
      }]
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

  const countries = await visits;
  if (!countries) return;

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

  if (data.length > 0) {
    chart.setOption({
      visualMap: {
        min: 0,
        max: Math.max(...data.map(({ value }) => value)),
        left: 0,
        bottom: 0,
        inRange: { color: ['#c9ddf8', '#2156ad'] },
        outOfRange: { color: '#e3e8f3' }
      },
      series: [{ id: 'visits', data }]
    });
  }
}

initWorldMap();
