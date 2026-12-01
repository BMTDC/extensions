# Chart.js Mixed Chart

Version 1.1.0 · Tableau viz extension (worksheet)

Renders one measure as bars and every selected Measure Values item as its own Chart.js line.

- Live URL: https://bmtdc.github.io/extensions/sifo-chartjs-mixed-chart/
- Manifest to import: `SIFO-ChartJS-Mixed-Chart.trex`

## Encodings

| Id | Type | Required | Description |
|---|---|---|---|
| `date` | Continuous dimension | Yes | X axis |
| `primary` | Continuous measure | Yes | Bar series (left axis) |
| `measureNames` | Discrete dimension | Yes | Tableau's Measure Names; labels the lines |
| `measureValues` | Continuous measure | Yes | Tableau's Measure Values; values of the lines (right axis) |

## Settings (right-click the extension, Configure)

Accent colour, chart title, bar and line labels, right-axis format (automatic, percentage or number), maximum points, and toggles for legend, points and axis starting at zero.

## Behaviour

- Each distinct Measure Names value becomes a separate line and legend item.
- Duplicate date and Measure Names rows are averaged.
- All lines share one right axis; do not mix scales that are not comparable.
- The chart redraws after data changes and on debounced resize.

Chart.js 4.5.1 is loaded from the jsDelivr CDN.

## Deployment

The folder uses the shared `../tableau.extensions.1.latest.js`. The folder name must equal the last segment of the URL in the `.trex`. Re-import the `.trex` after any manifest change.

## Troubleshooting

- Only one line: check that several measures are on the Measure Values card and that no Measure Names filter restricts the view.
- Missing encoding message: assign all four encodings.
- Chart.js load error: allow `cdn.jsdelivr.net` or host the file internally.

## Changelog

- 1.1.0: native Measure Names and Measure Values support; every selected measure renders as a line.
- 1.0.0: first version.
