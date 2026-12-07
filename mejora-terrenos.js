(() => {
  'use strict';
  const styles = document.createElement('style');
  styles.textContent = '#map{height:540px;background:#e7efe9}.analysis-panels{display:grid;grid-template-columns:1fr 1.18fr;gap:16px;margin-top:16px}.analysis-panels section{min-width:0}.chart{height:320px;position:relative}.location-label{font-weight:750;color:#164f47;background:white;border:1px solid #9ebdb1;border-radius:14px;padding:3px 8px;box-shadow:0 2px 6px #173a3920}.leaflet-tooltip.location-label::before{display:none}@media(max-width:900px){.analysis-panels{grid-template-columns:1fr}#map{height:420px}}';
  document.head.append(styles);
  $('geo').closest('label').remove();
  $('extent').textContent = 'Ver todos los límites';
  const mapPanel = $('map').closest('section');
  mapPanel.querySelector('h2').textContent = 'Cuenca y Santa Isabel';
  $('map').setAttribute('aria-label', 'Parroquias de Cuenca y cabecera de Santa Isabel');
  mapPanel.querySelector('small').innerHTML = 'Límites: <a href="https://services7.arcgis.com/iFGeGXTAJXnjq0YN/ArcGIS/rest/services/Parroquias_del_Ecuador/FeatureServer/0">DPA del Ecuador (INEC)</a> y <a href="https://github.com/wf-farez/poblacion-cuenca">Población Cuenca</a>.';
  const panels = document.createElement('div');
  panels.className = 'analysis-panels';
  panels.innerHTML = '<section><h2>Inventario por ubicación</h2><p class="hint">Compara urbanos y rurales. Haz clic en una barra para filtrar esa ubicación.</p><div class="chart"><canvas id="inventoryBars" role="img" aria-label="Terrenos por ubicación y zona"></canvas></div><p id="barsMessage" class="hint" role="status"></p></section><section><h2>Precio frente a superficie</h2><p class="hint">Cada punto es un terreno. Pasa el cursor para consultar precio, superficie y servicios.</p><div class="chart"><canvas id="priceScatter" role="img" aria-label="Dispersión de precio en dólares frente a superficie en metros cuadrados"></canvas></div><p id="scatterMessage" class="hint" role="status"></p></section>';
  document.querySelector('.table-panel').before(panels);

  let bars;
  let scatter;
  let countsLayer;
  let coverageMessage = 'Cargando los límites de Cuenca y Santa Isabel…';
  let initialFit = false;
  const series = [
    { zone: 'Urbana', name: 'Urbanos', color: '#287fac' },
    { zone: 'Rural', name: 'Rurales', color: '#258774' },
    { zone: 'Sin dato', name: 'Zona sin dato', color: '#8896a2' }
  ];

  function chartData() {
    if (!window.Chart) return;
    const chartMessage = book ? 'No hay terrenos con estos filtros.' : 'Carga tu Excel para ver los gráficos.';
    const groups = new Map();
    for (const row of results) {
      if (!groups.has(row.key)) groups.set(row.key, new Map());
      const group = groups.get(row.key);
      group.set(row.zone, (group.get(row.zone) || 0) + 1);
    }
    const totalFor = key => [...groups.get(key).values()].reduce((sum, n) => sum + n, 0);
    const keys = [...groups.keys()].sort((a, b) => totalFor(b) - totalFor(a)
      || display(a).localeCompare(display(b), 'es'));
    const counts = {
      labels: keys.map(display),
      datasets: series.map(({zone, name, color}) => ({
        label: name, backgroundColor: color, borderRadius: 4,
        data: keys.map(key => groups.get(key).get(zone) || 0)
      }))
    };

    if (!bars) {
      bars = new Chart($('inventoryBars'), {
        type: 'bar', data: counts,
        options: {
          indexAxis: 'y', maintainAspectRatio: false,
          scales: { x: { stacked: true, beginAtZero: true, ticks: { precision: 0 } },
                    y: { stacked: true } }
        }
      });
    }
    bars.options.onClick = (_event, elements) => {
      if (!elements.length) return;
      const key = keys[elements[0].index];
      selectParish($('parish').value === key ? '' : key, true);
    };
    bars.data = counts;
    bars.update('none');

    const priced = results.filter(row => row.area !== null && row.price !== null);
    const points = series.map(({zone, name, color}) => ({
      label: name, backgroundColor: color + 'bb', pointRadius: 4, pointHoverRadius: 7,
      data: priced.filter(row => row.zone === zone).map(row => ({
        x: row.area, y: row.price, key: row.key, services: row.services
      }))
    }));
    if (!scatter) {
      scatter = new Chart($('priceScatter'), {
        type: 'scatter', data: { datasets: points },
        options: {
          maintainAspectRatio: false,
          scales: {
            x: { title: { display: true, text: 'Superficie (m²)' }, beginAtZero: true },
            y: { title: { display: true, text: 'Precio (USD)' }, beginAtZero: true }
          },
          plugins: { tooltip: { callbacks: {
            title: items => items.length ? display(items[0].raw.key) : '',
            label: item => nf.format(item.raw.x) + ' m² · ' + usd.format(item.raw.y),
            afterLabel: item => 'Servicios básicos: ' + item.raw.services
          } } }
        }
      });
    }
    scatter.data.datasets = points;
    scatter.update('none');
    $('barsMessage').textContent = keys.length ? '' : chartMessage;
    $('scatterMessage').textContent = results.length
      ? priced.length + ' terrenos representados. ' + (results.length - priced.length) + ' sin precio o superficie.'
      : chartMessage;
  }

  function mapLabels() {
    if (!map) return;
    const message = $('mapMessage');
    if (coverageMessage && !message.textContent.includes(coverageMessage)) {
      message.textContent = coverageMessage + (layer ? ' ' + message.textContent : '');
    }
    if (!layer) return;
    if (!countsLayer) countsLayer = L.layerGroup().addTo(map);
    countsLayer.clearLayers();
    if (!book) return;

    const selected = $('parish').value;
    const active = new Set(results.map(row => row.key));
    const seen = new Set();
    for (const shape of layer.getLayers()) {
      const key = shape.feature.properties.key;
      if (!active.has(key) || seen.has(key) || (selected && key !== selected)) continue;
      const tooltipText = shape.getTooltip().getContent().textContent;
      const count = tooltipText.match(/ · (\d+) terrenos/);
      if (!count) continue;
      seen.add(key);
      const label = document.createElement('span');
      label.textContent = display(key) + ' · ' + count[1];
      const center = shape.getCenter ? shape.getCenter() : shape.getBounds().getCenter();
      L.tooltip({ permanent: true, direction: 'center', className: 'location-label' })
        .setLatLng(center).setContent(label).addTo(countsLayer);
    }
  }

  const previousRenderTable = renderTable;
  renderTable = function () {
    previousRenderTable();
    chartData();
    mapLabels();
  };

  if (map) {
    // Evita que la solicitud anterior dibuje encima de la nueva cobertura.
    manual = true;
    const endpoint = 'https://services7.arcgis.com/iFGeGXTAJXnjq0YN/ArcGIS/rest/services/Parroquias_del_Ecuador/FeatureServer/0/query';
    const params = new URLSearchParams({
      where: "(DPA_CANTON = '0101' AND DPA_PARROQ <> '010150') OR DPA_PARROQ = '010850'",
      outFields: 'DPA_PARROQ,DPA_DESPAR', returnGeometry: 'true', outSR: '4326',
      geometryPrecision: '5', maxAllowableOffset: '0.00012', f: 'geojson'
    });
    const national = fetch(endpoint + '?' + params, {signal: AbortSignal.timeout(15000)})
      .then(response => {
        if (!response.ok) throw Error('Servicio cartográfico no disponible');
        return response.json();
      }).then(data => {
        if (data.error || data.exceededTransferLimit) throw Error('Respuesta cartográfica incompleta');
        return polygons({
          ...data,
          features: data.features.map(feature => ({
            ...feature,
            properties: {
              parroquia: feature.properties.DPA_PARROQ === '010850' ? 'Santa Isabel'
                : String(feature.properties.DPA_DESPAR || '').split('(')[0].trim()
            }
          }))
        });
      });
    const olderRural = fetchPolygons(etapa).catch(() => []);
    Promise.allSettled([national, fetchPolygons(urbanSource), olderRural])
      .then(([official, urban, alternate]) => {
        const shapes = [];
        if (official.status === 'fulfilled') shapes.push(...official.value);
        const primaryKeys = new Set(shapes.map(feature => feature.properties.key));
        if (urban.status === 'fulfilled') {
          shapes.push(...urban.value.filter(feature => !primaryKeys.has(feature.properties.key)));
        }
        const known = new Set(shapes.map(feature => feature.properties.key));
        if (alternate.status === 'fulfilled') {
          shapes.push(...alternate.value.filter(feature =>
            zones.get(feature.properties.key) === 'Rural' && !known.has(feature.properties.key)
          ));
        }
        if (!shapes.length) {
          $('mapMessage').textContent = 'Los servicios cartográficos no respondieron. Los gráficos y la tabla siguen disponibles.';
          return;
        }
        const available = new Set(shapes.map(feature => feature.properties.key));
        const missing = ['turi', 'santa isabel'].filter(key => !available.has(key));
        coverageMessage = missing.length
          ? 'No se cargaron los límites de ' + missing.map(key => key === 'turi' ? 'Turi' : 'Santa Isabel').join(' y ') + '.'
          : 'Santa Isabel se representa con el límite de su cabecera cantonal.';
        draw(shapes);
        if ($('parish').value) selectParish($('parish').value, true);
      }).catch(() => {
        $('mapMessage').textContent = 'No se pudieron dibujar los límites. Los gráficos y la tabla siguen disponibles.';
      });

    const previousMapLabels = mapLabels;
    mapLabels = function () {
      previousMapLabels();
      if (!initialFit && layer && book && results.length && !$('parish').value) {
        const active = new Set(results.map(row => row.key));
        const inventoryShapes = layer.getLayers().filter(shape => active.has(shape.feature.properties.key));
        if (inventoryShapes.length) {
          initialFit = true;
          map.fitBounds(L.featureGroup(inventoryShapes).getBounds(), { padding: [24, 24] });
        }
      }
    };
  }

  const chartScript = document.createElement('script');
  chartScript.src = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.8/dist/chart.umd.min.js';
  chartScript.onload = chartData;
  chartScript.onerror = () => {
    $('barsMessage').textContent = 'No se cargó Chart.js. Revisa tu conexión.';
    $('scatterMessage').textContent = 'No se cargó Chart.js. Revisa tu conexión.';
  };
  document.head.append(chartScript);
})();

