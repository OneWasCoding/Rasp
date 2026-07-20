const express = require('express');
const mysql = require('mysql2');
const app = express();
app.use(express.json());

const pool = mysql.createPool({
    host: 'localhost',
    user: 'root',
    password: '',
    database: 'tupt_agritech'
});

// Promise wrapper used only for the read-side (history/stats) queries below.
// The original callback-based pool.query() insert logic in /update is untouched.
const poolPromise = pool.promise();

let currentPH = "Awaiting Telemetry...";

app.post('/update', (req, res) => {
    if(req.body.ph !== undefined) {
        currentPH = req.body.ph;
        pool.query('INSERT INTO ph_logs (ph_value) VALUES (?)', [currentPH], (err, results) => {
            if (err) return console.error(err.message);
            console.log(`Ingested pH: ${currentPH} | DB Row ID: ${results.insertId}`);
        });
    }
    res.sendStatus(200);
});

// ---- Gauge math: maps a pH value (0-14) onto a 180deg (left) -> 0deg (right) semicircle ----
function valueToAngle(value) {
    const clamped = Math.min(14, Math.max(0, value));
    return 180 - (clamped / 14) * 180;
}
function polarPoint(cx, cy, r, angleDeg) {
    const rad = (angleDeg * Math.PI) / 180;
    return { x: cx + r * Math.cos(rad), y: cy - r * Math.sin(rad) };
}
function arcPath(cx, cy, r, startAngle, endAngle) {
    const start = polarPoint(cx, cy, r, startAngle);
    const end = polarPoint(cx, cy, r, endAngle);
    const largeArc = startAngle - endAngle > 180 ? 1 : 0;
    return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

app.get('/', async (req, res) => {
    const numericPH = parseFloat(currentPH);
    const hasReading = !isNaN(numericPH);

    let statusLabel = 'Awaiting Telemetry';
    let statusColorVar = 'var(--muted)';
    if (hasReading) {
        if (numericPH < 6.0) { statusLabel = 'Acidic'; statusColorVar = 'var(--acid)'; }
        else if (numericPH > 8.0) { statusLabel = 'Alkaline'; statusColorVar = 'var(--alkaline)'; }
        else { statusLabel = 'Safe Range'; statusColorVar = 'var(--safe)'; }
    }

    // Pull recent history for the trend chart + stats. Degrades gracefully if the DB/table isn't reachable.
    let rows = [];
    let dbError = null;
    try {
        const [result] = await poolPromise.query(
            'SELECT id, ph_value FROM ph_logs ORDER BY id DESC LIMIT 20'
        );
        rows = result.reverse();
    } catch (err) {
        dbError = err.message;
    }

    const readingValues = rows.map(r => parseFloat(r.ph_value)).filter(v => !isNaN(v));
    const readingCount = readingValues.length;
    const avgPH = readingCount ? (readingValues.reduce((a, b) => a + b, 0) / readingCount) : null;
    const minPH = readingCount ? Math.min(...readingValues) : null;
    const maxPH = readingCount ? Math.max(...readingValues) : null;

    const chartLabels = rows.map(r => `#${r.id}`);
    const chartData = readingValues;

    // ---- Analog gauge geometry ----
    const cx = 150, cy = 150, r = 118;
    const needleAngle = valueToAngle(hasReading ? numericPH : 7);
    const needleLen = r - 18;
    const needleTip = polarPoint(cx, cy, needleLen, needleAngle);
    const acidZoneEnd = valueToAngle(6);
    const safeZoneEnd = valueToAngle(8);

    res.send(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
        <meta http-equiv='refresh' content='5'>
        <meta name='viewport' content='width=device-width, initial-scale=1'>
        <meta charset="UTF-8">
        <title>Agri-Tech Telemetry Node // BSIT-NS-3A-T</title>
        <link rel="preconnect" href="https://fonts.googleapis.com">
        <link href="https://fonts.googleapis.com/css2?family=Space+Mono:wght@400;700&family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap" rel="stylesheet">
        <script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js"></script>
        <style>
            :root {
                --bg-deep: #0B1410;
                --surface: #12211A;
                --surface-2: #182C22;
                --hairline: rgba(234, 244, 238, 0.09);
                --text-primary: #EAF4EE;
                --text-muted: #7C9C8A;
                --leaf: #8FD14F;
                --water: #2FC7C2;
                --acid: #FF6B5E;
                --alkaline: #FFB648;
                --safe: #6FE08A;
                --muted: #7C9C8A;
            }
            * { box-sizing: border-box; }
            html, body {
                margin: 0;
                min-height: 100vh;
                background:
                    linear-gradient(var(--hairline) 1px, transparent 1px) 0 0 / 100% 28px,
                    linear-gradient(90deg, var(--hairline) 1px, transparent 1px) 0 0 / 28px 100%,
                    var(--bg-deep);
                color: var(--text-primary);
                font-family: 'IBM Plex Sans', -apple-system, sans-serif;
            }
            body {
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 28px;
            }
            .console {
                width: 100%;
                max-width: 720px;
                background: var(--surface);
                border: 1px solid var(--hairline);
                border-radius: 14px;
                box-shadow: 0 30px 60px rgba(0,0,0,0.45), 0 0 0 1px rgba(143, 209, 79, 0.04);
                overflow: hidden;
            }

            /* Header */
            .console-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 18px 26px;
                border-bottom: 1px solid var(--hairline);
                background: linear-gradient(180deg, var(--surface-2), var(--surface));
            }
            .node-id {
                font-family: 'IBM Plex Mono', monospace;
                font-size: 11px;
                letter-spacing: 2px;
                text-transform: uppercase;
                color: var(--leaf);
                margin: 0 0 4px;
                font-weight: 600;
            }
            .node-sub {
                font-family: 'IBM Plex Mono', monospace;
                font-size: 11px;
                color: var(--text-muted);
                margin: 0;
            }
            .operator {
                text-align: right;
                font-family: 'IBM Plex Mono', monospace;
            }
            .operator-name {
                font-size: 13px;
                font-weight: 600;
                color: var(--text-primary);
                margin: 0 0 4px;
            }
            .operator-section {
                font-size: 11px;
                color: var(--text-muted);
                margin: 0;
                letter-spacing: 0.5px;
            }
            .live-pill {
                display: inline-flex;
                align-items: center;
                gap: 6px;
                margin-top: 8px;
                font-size: 10px;
                letter-spacing: 1.5px;
                text-transform: uppercase;
                color: var(--safe);
                font-family: 'IBM Plex Mono', monospace;
            }
            .pulse-dot {
                width: 7px; height: 7px; border-radius: 50%;
                background: var(--safe);
                animation: pulse 2s infinite;
            }
            @keyframes pulse {
                0% { box-shadow: 0 0 0 0 rgba(111, 224, 138, 0.55); }
                70% { box-shadow: 0 0 0 7px rgba(111, 224, 138, 0); }
                100% { box-shadow: 0 0 0 0 rgba(111, 224, 138, 0); }
            }

            /* Reading + gauge row */
            .panel-row {
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 0;
                border-bottom: 1px solid var(--hairline);
            }
            .reading-block {
                padding: 30px 26px;
                border-right: 1px solid var(--hairline);
            }
            .eyebrow {
                font-family: 'IBM Plex Mono', monospace;
                font-size: 10px;
                letter-spacing: 2px;
                text-transform: uppercase;
                color: var(--text-muted);
                margin: 0 0 10px;
            }
            .ph-display {
                font-family: 'Space Mono', monospace;
                font-size: 58px;
                font-weight: 700;
                margin: 0;
                line-height: 1;
                letter-spacing: -1px;
            }
            .ph-unit {
                font-family: 'IBM Plex Mono', monospace;
                font-size: 11px;
                color: var(--text-muted);
                margin: 8px 0 18px;
                letter-spacing: 1px;
            }
            .badge {
                display: inline-block;
                padding: 5px 14px;
                border-radius: 999px;
                font-size: 11px;
                font-weight: 700;
                letter-spacing: 0.5px;
                color: #0B1410;
                background: ${statusColorVar};
            }
            .stat-grid {
                display: grid;
                grid-template-columns: repeat(3, 1fr);
                gap: 10px;
                margin-top: 22px;
            }
            .stat-chip {
                background: var(--surface-2);
                border: 1px solid var(--hairline);
                border-radius: 8px;
                padding: 8px 10px;
            }
            .stat-chip-label {
                font-family: 'IBM Plex Mono', monospace;
                font-size: 9px;
                letter-spacing: 1px;
                text-transform: uppercase;
                color: var(--text-muted);
                margin: 0 0 4px;
            }
            .stat-chip-value {
                font-family: 'Space Mono', monospace;
                font-size: 15px;
                font-weight: 700;
                margin: 0;
            }

            .gauge-block {
                padding: 20px 22px 12px;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
            }
            .gauge-block svg { width: 100%; max-width: 260px; }
            .gauge-scale {
                display: flex;
                justify-content: space-between;
                width: 100%;
                max-width: 220px;
                margin-top: -6px;
                font-family: 'IBM Plex Mono', monospace;
                font-size: 10px;
                color: var(--text-muted);
            }

            /* Trend chart */
            .trend-block {
                padding: 22px 26px 10px;
                border-bottom: 1px solid var(--hairline);
            }
            .trend-header {
                display: flex;
                justify-content: space-between;
                align-items: baseline;
                margin-bottom: 12px;
            }
            .trend-title {
                font-family: 'IBM Plex Mono', monospace;
                font-size: 10px;
                letter-spacing: 1.5px;
                text-transform: uppercase;
                color: var(--text-muted);
                margin: 0;
            }
            .trend-count {
                font-family: 'IBM Plex Mono', monospace;
                font-size: 10px;
                color: var(--water);
            }
            .chart-wrap { height: 140px; }
            .empty-note {
                font-family: 'IBM Plex Mono', monospace;
                font-size: 11px;
                color: var(--text-muted);
                padding: 20px 0;
                text-align: center;
            }

            /* Footer */
            .console-footer {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 14px 26px;
                font-family: 'IBM Plex Mono', monospace;
                font-size: 10px;
                color: var(--text-muted);
            }
            .console-footer .dberr { color: var(--acid); }

            @media (max-width: 560px) {
                .panel-row { grid-template-columns: 1fr; }
                .reading-block { border-right: none; border-bottom: 1px solid var(--hairline); }
                .console-header { flex-direction: column; align-items: flex-start; gap: 12px; }
                .operator { text-align: left; }
            }
        </style>
    </head>
    <body>
        <div class="console">
            <div class="console-header">
                <div>
                    <p class="node-id">Agri-Tech Node 01 &middot; Water Quality</p>
                    <p class="node-sub">TUP-Taguig &middot; Sensor Ingestion &amp; Telemetry</p>
                    <div class="live-pill"><span class="pulse-dot"></span> Live &middot; Logging to MariaDB</div>
                </div>
                <div class="operator">
                    <p class="operator-name">Allan Roi P. Monforte</p>
                    <p class="operator-section">BSIT-NS-3A-T</p>
                </div>
            </div>

            <div class="panel-row">
                <div class="reading-block">
                    <p class="eyebrow">Current Reading</p>
                    <p class="ph-display">${currentPH}</p>
                    <p class="ph-unit">${hasReading ? 'PH LEVEL' : 'NO DATA YET'}</p>
                    <span class="badge">${statusLabel}</span>

                    <div class="stat-grid">
                        <div class="stat-chip">
                            <p class="stat-chip-label">Average</p>
                            <p class="stat-chip-value">${avgPH !== null ? avgPH.toFixed(2) : '—'}</p>
                        </div>
                        <div class="stat-chip">
                            <p class="stat-chip-label">Min / Max</p>
                            <p class="stat-chip-value">${minPH !== null ? minPH.toFixed(1) : '—'}/${maxPH !== null ? maxPH.toFixed(1) : '—'}</p>
                        </div>
                        <div class="stat-chip">
                            <p class="stat-chip-label">Samples</p>
                            <p class="stat-chip-value">${readingCount}</p>
                        </div>
                    </div>
                </div>

                <div class="gauge-block">
                    <svg viewBox="0 0 300 170">
                        <path d="${arcPath(cx, cy, r, 180, acidZoneEnd)}" stroke="#FF6B5E" stroke-width="16" fill="none" stroke-linecap="round" opacity="0.85"/>
                        <path d="${arcPath(cx, cy, r, acidZoneEnd, safeZoneEnd)}" stroke="#6FE08A" stroke-width="16" fill="none" opacity="0.9"/>
                        <path d="${arcPath(cx, cy, r, safeZoneEnd, 0)}" stroke="#FFB648" stroke-width="16" fill="none" stroke-linecap="round" opacity="0.85"/>
                        <line x1="${cx}" y1="${cy}" x2="${needleTip.x.toFixed(2)}" y2="${needleTip.y.toFixed(2)}" stroke="#EAF4EE" stroke-width="3" stroke-linecap="round"/>
                        <circle cx="${cx}" cy="${cy}" r="7" fill="#EAF4EE"/>
                        <circle cx="${cx}" cy="${cy}" r="3" fill="#0B1410"/>
                    </svg>
                    <div class="gauge-scale">
                        <span>0</span><span>7</span><span>14</span>
                    </div>
                </div>
            </div>

            <div class="trend-block">
                <div class="trend-header">
                    <p class="trend-title">Trend &middot; Last ${readingCount} Readings</p>
                    <span class="trend-count">${dbError ? 'DB unavailable' : 'ph_logs table'}</span>
                </div>
                <div class="chart-wrap">
                    ${readingCount > 0
                        ? '<canvas id="trendChart"></canvas>'
                        : '<p class="empty-note">No historical readings yet &mdash; waiting on first ingest.</p>'}
                </div>
            </div>

            <div class="console-footer">
                <span>Endpoint: POST /update</span>
                <span>${dbError ? `<span class="dberr">DB error: ${dbError}</span>` : 'Refreshing every 5s'}</span>
            </div>
        </div>

        <script>
            const labels = ${JSON.stringify(chartLabels)};
            const data = ${JSON.stringify(chartData)};
            if (data.length > 0 && window.Chart) {
                const ctx = document.getElementById('trendChart').getContext('2d');
                new Chart(ctx, {
                    type: 'line',
                    data: {
                        labels: labels,
                        datasets: [{
                            label: 'pH',
                            data: data,
                            borderColor: '#2FC7C2',
                            backgroundColor: 'rgba(47, 199, 194, 0.12)',
                            borderWidth: 2,
                            pointRadius: 2,
                            pointBackgroundColor: '#2FC7C2',
                            tension: 0.35,
                            fill: true
                        }]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        animation: false,
                        scales: {
                            y: {
                                min: 0,
                                max: 14,
                                ticks: { color: '#7C9C8A', font: { family: 'IBM Plex Mono', size: 10 } },
                                grid: { color: 'rgba(234,244,238,0.06)' }
                            },
                            x: {
                                ticks: { color: '#7C9C8A', font: { family: 'IBM Plex Mono', size: 9 } },
                                grid: { display: false }
                            }
                        },
                        plugins: { legend: { display: false } }
                    }
                });
            }
        </script>
    </body>
    </html>
    `);
});

app.listen(3000, '0.0.0.0', () => {
    console.log('Ingestion server active on port 3000');
});
