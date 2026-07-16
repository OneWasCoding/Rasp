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

app.get('/', (req, res) => {
    // Determine status label/color based on current pH (only when numeric)
    const numericPH = parseFloat(currentPH);
    const hasReading = !isNaN(numericPH);
    let statusLabel = 'Awaiting Telemetry';
    let statusColor = '#9CA3AF';
    let gaugePercent = 0;

    if (hasReading) {
        gaugePercent = Math.min(100, Math.max(0, (numericPH / 14) * 100));
        if (numericPH < 6.0) {
            statusLabel = 'Acidic';
            statusColor = '#DC2626';
        } else if (numericPH > 8.0) {
            statusLabel = 'Alkaline';
            statusColor = '#D97706';
        } else {
            statusLabel = 'Safe Range';
            statusColor = '#16A34A';
        }
    }

    res.send(`
    <!DOCTYPE html>
    <html>
    <head>
        <meta http-equiv='refresh' content='5'>
        <meta name='viewport' content='width=device-width, initial-scale=1'>
        <title>Agri-Tech Telemetry Node</title>
        <style>
            * { box-sizing: border-box; }
            body {
                margin: 0;
                min-height: 100vh;
                display: flex;
                align-items: center;
                justify-content: center;
                background: linear-gradient(135deg, #EEF2FF 0%, #FDFBF7 50%, #ECFDF5 100%);
                color: #0A0A0A;
                font-family: 'Segoe UI', Roboto, -apple-system, sans-serif;
                padding: 24px;
            }
            .card {
                background: #FFFFFF;
                border-radius: 20px;
                padding: 40px 48px;
                width: 100%;
                max-width: 420px;
                box-shadow: 0 10px 30px rgba(65, 105, 225, 0.12), 0 2px 8px rgba(0,0,0,0.04);
                text-align: center;
            }
            .eyebrow {
                text-transform: uppercase;
                letter-spacing: 2px;
                font-size: 12px;
                font-weight: 700;
                color: #4169E1;
                margin: 0 0 6px;
            }
            h1 {
                color: #0A0A0A;
                font-size: 22px;
                margin: 0 0 28px;
                font-weight: 700;
            }
            .ph-display {
                font-size: 72px;
                font-weight: 800;
                margin: 0;
                line-height: 1;
                color: #1E1B4B;
                letter-spacing: -2px;
            }
            .ph-unit {
                font-size: 16px;
                font-weight: 600;
                color: #6B7280;
                margin: 6px 0 24px;
            }
            .badge {
                display: inline-block;
                padding: 6px 16px;
                border-radius: 999px;
                font-size: 13px;
                font-weight: 700;
                color: #FFFFFF;
                background: ${statusColor};
                margin-bottom: 24px;
            }
            .gauge-track {
                position: relative;
                height: 10px;
                border-radius: 999px;
                background: linear-gradient(90deg, #DC2626 0%, #16A34A 43%, #16A34A 57%, #D97706 100%);
                margin-bottom: 8px;
                overflow: visible;
            }
            .gauge-marker {
                position: absolute;
                top: -4px;
                width: 18px;
                height: 18px;
                border-radius: 50%;
                background: #FFFFFF;
                border: 3px solid #1E1B4B;
                left: calc(${gaugePercent}% - 9px);
                transition: left 0.4s ease;
                box-shadow: 0 2px 4px rgba(0,0,0,0.2);
            }
            .gauge-labels {
                display: flex;
                justify-content: space-between;
                font-size: 11px;
                color: #9CA3AF;
                font-weight: 600;
                margin-bottom: 28px;
            }
            .status {
                display: flex;
                align-items: center;
                justify-content: center;
                gap: 8px;
                font-size: 13px;
                color: #6B7280;
                font-weight: 600;
                border-top: 1px solid #F3F4F6;
                padding-top: 20px;
            }
            .pulse-dot {
                width: 8px;
                height: 8px;
                border-radius: 50%;
                background: #16A34A;
                box-shadow: 0 0 0 rgba(22, 163, 74, 0.5);
                animation: pulse 2s infinite;
            }
            @keyframes pulse {
                0% { box-shadow: 0 0 0 0 rgba(22, 163, 74, 0.5); }
                70% { box-shadow: 0 0 0 8px rgba(22, 163, 74, 0); }
                100% { box-shadow: 0 0 0 0 rgba(22, 163, 74, 0); }
            }
        </style>
    </head>
    <body>
        <div class="card">
            <p class="eyebrow">Agri-Tech Telemetry Node</p>
            <h1>Water Quality Monitor</h1>
            <p class="ph-display">${currentPH}</p>
            <p class="ph-unit">${hasReading ? 'pH LEVEL' : ''}</p>
            <span class="badge">${statusLabel}</span>
            <div class="gauge-track">
                <div class="gauge-marker"></div>
            </div>
            <div class="gauge-labels">
                <span>0</span>
                <span>7</span>
                <span>14</span>
            </div>
            <p class="status"><span class="pulse-dot"></span> Live Telemetry &middot; Logging to MariaDB</p>
        </div>
    </body>
    </html>
    `);
});

app.listen(3000, '0.0.0.0', () => {
    console.log('Ingestion server active on port 3000');
});