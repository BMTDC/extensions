# Forecast vs Processed

Version 1.0.0 · Tableau viz extension (worksheet)

Compares a daily forecast with the volumes that move through later process steps, using KPI tiles, grouped daily bars, a forecast line and a buffer strip.

- Live URL: https://bmtdc.github.io/extensions/bf-forecast-vs-processed/
- Manifest to import: `BfForecastVsProcessed.trex`

## Encodings

| Id | Type | Required | Description |
|---|---|---|---|
| `date` | Discrete dimension | Yes | The date shown per bar |
| `metric` | Discrete dimension | Yes | Measure Names |
| `value` | Numeric measure | Yes | Measure Values |

Metrics are recognised by keyword in their name; any unrecognised name becomes an extra bar series.

## Interactions

- Tooltip on every day (mouse, touch and keyboard focus).
- Hover or focus highlights a day and dims the rest.
- Click selects a day in Tableau so other sheets react; click again or use "Clear selection" to clear. Ctrl/Cmd-click adds or removes days. Can be turned off in the settings.
- Daily / Cumulative toggle.
- Legend chips switch series on or off.
- Entrance animation, disabled when the system asks for reduced motion.

## Settings (right-click the extension, Configure)

Title, default view, decimals, status thresholds, click-to-filter on/off and the buffer strip on/off. Thresholds are set by the user in the dialog and stored in the workbook.

## Aggregation

Values are summed per date and metric as delivered by the worksheet. Nothing is averaged or weighted.

## Deployment

The folder uses the shared `../tableau.extensions.1.latest.js`. The folder name must equal the last segment of the URL in the `.trex`. Re-import the `.trex` after any manifest change.

## Troubleshooting

- Blank panel with a field message: one of the encodings is empty.
- 404 when loading: the folder is not deployed yet, or its name differs from the URL.

## Changelog

- 1.0.0: first version.
