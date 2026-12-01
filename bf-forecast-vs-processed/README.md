# BF Forecast vs Processed

Version 1.0.0. Viz extension for the workbook **BF Performance all dates**, worksheet **Forecast vs Processed (all dates)** (dashboard `WH - BE GRO1 - FORECAST VS PROCESSED`).

Live URL after pushing: `https://bmtdc.github.io/extensions/bf-forecast-vs-processed/`
Manifest to import: `BfForecastVsProcessed.trex`

## What it shows

- KPI tiles: Forecast, Dropped, Picked, Shipped (totals for the displayed dates) and the latest Picked buffer.
  - Dropped shows the variance against forecast.
  - Picked shows its share of dropped.
  - Shipped shows a status chip with text: On track, Watch or Behind (shipped as % of dropped).
- Daily chart: grouped bars for dropped, picked and shipped (and packed or other metrics if present), a dashed forecast line with markers, and a separate strip for the picked buffer.

## Encodings (Marks card)

| Id | Type | Required | Drop here |
|---|---|---|---|
| date | discrete dimension | yes | The display date used on Columns (`Calculation_0802161766793216`, discrete) |
| metric | discrete dimension | yes | Measure Names |
| value | numeric measure | yes | Measure Values |

Keep the Measure Names filter of the worksheet (Forecast units, Units dropped, Units picked, Units shipped, Units picked buffer). Metrics are recognised by keyword in their name: forecast, drop, pick (buffer takes priority), ship, pack. Any other name becomes an extra bar series.

## Interactions

- Tooltip on every day (mouse, touch and keyboard focus): values, dropped vs forecast, shipped or picked share of dropped.
- Hover or focus a day to highlight it and dim the rest; each day is focusable (Tab) with a red focus ring.
- Click a day to select it in Tableau so other sheets react; click it again or press "Clear selection" to clear. Ctrl/Cmd-click adds or removes days. Selections made elsewhere are reflected. Turn off with "Click to filter the dashboard".
- Daily / Cumulative toggle. Cumulative accumulates forecast, dropped, picked, shipped and packed; the buffer is a level and is never accumulated.
- Legend chips switch series on or off.
- Entrance animation (bars grow, numbers count up) only when `prefers-reduced-motion` allows it. Later refreshes re-animate only bars whose value changed.

## Settings (right-click the extension, Configure)

| Setting | Default |
|---|---|
| Title | Forecast vs Processed |
| Default view | Daily |
| Decimals | 0 |
| On-track threshold (shipped % of dropped) | 95 |
| Watch threshold | 80 |
| Click to filter the dashboard | on |
| Show picked buffer strip | on |

## Aggregation

Values are summed per date and metric exactly as delivered by the worksheet (no averages, nothing weighted), so daily numbers match the workbook table. KPI totals are the sum of the displayed days; the buffer tile is the value of the latest date. The shipped status compares total shipped with total dropped, so it will read lower while orders are still in flight; adjust the thresholds in settings.

## Tableau setup

1. Open the workbook, go to the worksheet `Forecast vs Processed (all dates)`, or duplicate it.
2. On the Marks card choose the mark type Viz Extension and import `BfForecastVsProcessed.trex` (first time: Add Extension, Access Local Extensions).
3. Drag the date pill to **Date**, Measure Names to **Metric (Measure Names)**, Measure Values to **Value (Measure Values)**.
4. Replace the text table on the dashboard with this worksheet; the Order Type and Display Start/End Date parameters keep working.

## Deployment

Copy the folder `bf-forecast-vs-processed` next to the other extension folders (it uses the shared `../tableau.extensions.1.latest.js`), then commit and push. The folder name must equal the last segment of the URL in the `.trex`. Re-import the `.trex` after any manifest change.

## Troubleshooting

- Blank panel with the field message: one of the three encodings is empty.
- If Tableau does not accept Measure Names or Measure Values on an encoding tile, tell the maintainer; the fallback is one encoding per measure.
- 404 when loading: the folder is not pushed yet, or its name differs from the URL.
- Date not selectable: make sure the date pill is discrete and exists in the worksheet.

## Changelog

- 1.0.0: first version.
