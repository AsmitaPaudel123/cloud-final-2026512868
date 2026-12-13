# SenseCloud S13: Telecom Street Cabinet

| | |
|---|---|
| **Name** | Paudel Asmita (Asmita Paudel) |
| **Student ID** | 2026512868 |
| **Scenario** | S13 |
| **Customer** | Telecom Street Cabinet: a telecom operator monitors an outdoor equipment cabinet that heats up in summer sun |
| **Device ID** | `s13-2026512868` |
| **Sending interval** | 20 seconds |
| **Derived metric** | Dew point (`dewPoint`, °C) |

**Demo video (max 5 min):** [Watch on Google Drive](https://drive.google.com/file/d/183LsxhGxhATuCEg6RIPIAEBT-vXX9mqu/view?usp=drive_link)

**Wokwi project:** the sketch and circuit are in `firmware/sketch.ino` and `firmware/diagram.json`

---

## 1. Architecture

```mermaid
flowchart LR
    W["Wokwi ESP32-S3 + DHT22<br/>MQTT, 20 s"] --> IH["IoT Hub asmitaiot"]
    IH -->|route to-archive| BS["Blob Storage<br/>raw-telemetry"]
    IH -->|route to-events| EV["Built-in events endpoint"]
    IH -->|route RouteToEventGrid| EG["Event Grid system topic<br/>iothub-events"]
    EV --> PT["Function processTelemetry"]
    PT --> CDB[("Cosmos DB<br/>iotdb / telemetry")]
    PT --> SR["Azure SignalR"]
    SR --> DASH["Dashboard (browser)"]
    GR["Function getReadings"] --> DASH
    GH["Function getHistory"] --> DASH
    CDB --> GR
    CDB --> GH
    EG -->|"filter temperature > 45"| LA["Logic App hot-temp-alertasmita"]
    LA --> MAIL["Email via Outlook.com"]
    IH -->|"metric: no messages in 5 min"| MON["Azure Monitor alert S13-Silent-Email"]
    MON --> AG["Action group s13silent"] --> MAIL2["Email"]
```

Data flow in words:

1. The Wokwi sketch sends `deviceId`, `scenario`, `temperature`, `humidity`, `msgCount` and `timestamp` as JSON over one MQTT connection (content type `application/json`, encoding `utf-8`).
2. IoT Hub routes each message to Blob Storage (archive), to the built-in events endpoint (Function) and to Event Grid (alerts).
3. `processTelemetry` calculates `dewPoint` and `status`, writes the reading to Cosmos DB and sends it to SignalR.
4. The dashboard loads recent readings from `getReadings`, then updates live through SignalR (`negotiate` gives the connection info).
5. Event Grid filters `temperature > 45` and calls the Logic App, which sends the alert email.
6. Azure Monitor sends an email when IoT Hub receives no telemetry for 5 minutes.

## 2. Resource inventory

All resources below have the tags `course = cloud-final` and `scenario = S13`.

| Resource name | Type | Tier / plan | Region | Tags |
|---|---|---|---|---|
| asmitaiot | IoT Hub | F1 (Free) | Korea Central | course=cloud-final, scenario=S13 |
| iothub-events | Event Grid System Topic | System topic | Korea Central | same |
| asmicloudcomputing07 | Storage account (StorageV2) | Standard, LRS | Korea Central | course=cloud-final, scenario=S13 |
| grisha2057 | Azure Cosmos DB account (Core SQL) | Serverless (pay per request, no fixed hourly cost, free tier not applied) | Korea Central | course=cloud-final, scenario=S13 |
| giruDht22Func | Function App (Node.js, Windows) | Consumption (Y1) | Korea Central | course=cloud-final, scenario=S13 |
| ASP-overbot-ae65 | App Service plan | Y1 (Consumption, pay per execution) | Korea Central | course=cloud-final, scenario=S13 |
| giruDht22Func | Application Insights | Workspace/standard | Korea Central | same |
| asmita12345-signalr | Azure SignalR Service | Free (F1), 1 unit | Korea Central | course=cloud-final, scenario=S13 |
| hot-temp-alertasmita | Logic App | Consumption | Korea Central | same |
| outlook-2 | API connection (Outlook.com) | n/a | Korea Central | same |
| S13-Silent-Email | Metric alert rule | n/a | Global | same |
| s13silent | Action group | n/a | Global | same |

Event subscription `hot-temp-to-logicapp` (inside the system topic) has the advanced filter `NumberGreaterThan: data.body.temperature, 45`. Event subscriptions cannot carry tags.

A budget alert `cloud-final-budget` exists in Cost Management (alerts at 80 % and 100 %). No Stream Analytics and no premium tiers are used.

## 3. Derived metric and status

Formula (T in °C, RH in %), rounded to 2 decimals in `processTelemetry`:

```
g        = ln(RH / 100) + (17.62 * T) / (243.12 + T)
dewPoint = (243.12 * g) / (17.62 - g)
```

Status is chosen from the **rounded** value:

| dewPoint | status |
|---|---|
| below 10 | DRY |
| 10 up to (not including) 20 | NORMAL |
| 20 or higher | CONDENSATION RISK |

Results for the two test vectors (checked in Cosmos DB Data Explorer):

| T (°C) | RH (%) | Expected dewPoint | My dewPoint | Expected status | My status | Alert email |
|---|---|---|---|---|---|---|
| 35 | 40 | 19.38 | **19.38** | NORMAL | **NORMAL** | No |
| 48 | 55 | 36.63 | **36.63** | CONDENSATION RISK | **CONDENSATION RISK** | Yes |

Other scenario items:

- **Alert rule:** Event Grid filter `NumberGreaterThan data.body.temperature 45` (strictly greater, so 45.0 sends no email).
- **Email subject:** `[S13] TelecomCab ALERT: <temperature> C, <humidity> %`, for example `[S13] TelecomCab ALERT: 48 C, 55 %`.
- **Silent-device alert:** Azure Monitor metric alert `S13-Silent-Email` on *Telemetry messages sent* (Total, less than or equal to 1), lookback (window) 5 minutes, checked every 1 minute. It sends an email through the action group `s13silent`, and it resolves automatically when the device sends again.
- **Widget:** trend arrow for `dewPoint` compared with the previous reading: ↑ if it rose by more than 0.4, ↓ if it fell by more than 0.4, → otherwise. The difference is rounded to 2 decimals first, because of floating-point errors.
- **Status colours:** DRY blue, NORMAL green, CONDENSATION RISK red.

## 4. Extension: C3, History API and chart

**What it does.** A second HTTP Function `getHistory?from=...&to=...` returns the readings of my device in a time range. The dashboard has two date-time pickers (From, To), the buttons *Last hour*, *Last 24 h* and *Load chart*, and draws a line chart of `dewPoint` for the chosen range.

**How it works.**

1. The user picks From and To in local time (KST). The browser converts them to UTC ISO strings.
2. The dashboard calls `getHistory?from=<UTC>&to=<UTC>`.
3. The Function has a Cosmos DB input binding with a parameterised query: `WHERE c.deviceId = 's13-2026512868' AND IS_DEFINED(c.dewPoint) AND c.receivedAt >= {from} AND c.receivedAt <= {to} ORDER BY c.receivedAt ASC`. `{from}` and `{to}` come from the URL as query parameters, so they cannot be used for SQL injection. `TOP 500` limits how much one request reads, so a very large range cannot cost many request units.
4. The response is `{from, to, count, readings:[...]}`. Chart.js draws the line chart, and the old chart is destroyed before a new one is drawn.

**Why I chose it.** It was covered in class, reuses my existing Cosmos DB container and dashboard, and fits the customer: an operator wants to see how the dew point develops over hours, not only the latest value, to judge condensation risk. It also needs no new container and no extra throughput, because my Cosmos DB account is serverless and the query reads from the existing container.
## 5. Problems I met and how I solved them

1. **Device reconnected after the first message.** The serial monitor showed a second `Connecting...` after `msgCount 1`. I checked that `setKeepAlive(60)` and the `millis()` timer were already correct, added a diagnostic line that prints `mqtt.state()` when the connection drops, and found it was a one-time network drop. The sketch reconnects only when `mqtt.connected()` is false.
2. **Wokwi kept sending old values.** After changing `attrs` in `diagram.json` the old values (35.6 °C) still arrived, because the old simulation was still running in another tab. Wokwi reads `diagram.json` only at start. I closed the extra tab, restarted, and set exact values (35/40 and 48/55) through `attrs`, because the sliders cannot hit exact numbers.
3. **Function key in the dashboard code.** `getReadings` was called with `?code=...`, which would count as an exposed secret. I changed the function to anonymous, removed the key from the dashboard, and renewed the old key. CORS now allows only `http://127.0.0.1:5500` and `http://localhost:5500` instead of `*`.
4. **Alert emails for every reading above 30 °C.** The Event Grid filter still had the lab value 30. I changed it to `NumberGreaterThan 45` as on my card.
5. **Outlook.com returned 403 and mails landed in spam.** The old filter sent dozens of emails, and Outlook.com blocked sending. I created a new `outlook-2` connection and re-pointed the email step. I also marked the alert as "not spam" and added a Gmail filter.
6. **Email subject did not match the card.** The subject was `High temperature on devices/...`. I read the workflow in code view, saw that Event Grid sends an array (`triggerBody()?[0]?...`), and used the same expression path in the subject. The subject now reads `[S13] TelecomCab ALERT: 48 C, 55 %`.
7. **Trend arrow floating-point error.** `19.78 - 19.38` is `0.40000000000000213` in JavaScript, which would show ↑ for a change of exactly 0.4. I round the difference to 2 decimals before comparing.
8. **Old documents without `dewPoint`.** Documents from before the S13 code would break the API and chart. The queries use `IS_DEFINED(c.dewPoint)`.

## 6. Repository structure

```
firmware/     Wokwi sketch (secret replaced by a placeholder), diagram.json
functions/    processTelemetry, getReadings, negotiate, getHistory (index.js + function.json)
dashboard/    index.html (live dashboard, status colours, trend arrow, history chart)
logicapp/     workflow.json (from the Logic App code view)
docs/evidence/ 10 screenshots
```

## 7. Evidence

| # | File | Shows |
|---|---|---|
| 1 | [01-wokwi-serial.png.png](docs/evidence/01-wokwi-serial.png.png) | Wokwi serial monitor, messages being sent |
| 2 | [02-iothub-metrics.png.png](docs/evidence/02-iothub-metrics.png.png) | IoT Hub metrics, telemetry messages sent |
| 3 | [03-blob-archive.png.png](docs/evidence/03-blob-archive.png.png) | Blob container with archived files |
| 4 | [04-cosmos-document.png.png](docs/evidence/04-cosmos-document.png.png) | Cosmos DB document with dewPoint and status |
| 5 | [05-function-logstream.png.png](docs/evidence/05-function-logstream.png.png) | Function log, processTelemetry running |
| 6 | [06-dashboard.png.png](docs/evidence/06-dashboard.png.png) | Dashboard with live data, status colour, trend arrow |
| 7 | [07-alert-email.png.png](docs/evidence/07-alert-email.png.png) | Logic App alert email with subject `[S13] TelecomCab ALERT: 48 C, 55 %` |
| 8 | [08-silent-alert-email.png.png](docs/evidence/08-silent-alert-email.png.png) | Azure Monitor silent-device alert email |
| 9 | [09-extension.png.png](docs/evidence/09-extension.png.png) | C3 history chart |
| 10 | [10-cost-management.png.png](docs/evidence/10-cost-management.png.png) | Remaining credit |

## 8. Security notes

- No keys, connection strings or tokens are committed. The device key in the sketch is replaced by `<DEVICE_KEY_HERE>`. Function settings use names only (`CosmosDbConnection`, `IoTHubConnection`, `AzureSignalRConnectionString`).
- `getReadings`, `getHistory` and `negotiate` are anonymous, so no function key is needed in the dashboard.
- `.gitignore` excludes `local.settings.json`, `node_modules/` and secret files.
