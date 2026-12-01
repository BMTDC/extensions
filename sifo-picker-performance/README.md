# Picker Performance

Version 1.0.1 · Tableau viz extension (worksheet)

Ranks people by average units per active day, with KPI cards, a configurable target comparison and optional units and distinct-container context.

- Live URL: https://bmtdc.github.io/extensions/sifo-picker-performance/
- Manifest to import: `SIFO-Picker-Performance.trex`

## Encodings

| Id | Type | Required | Description |
|---|---|---|---|
| Date | Continuous dimension | Yes | Activity date |
| Picker | Discrete dimension | Yes | The person or user to rank |
| Units | Continuous measure | Yes | Quantity, summed |
| Container | Discrete dimension | No | Adds distinct-count context |

## Settings (right-click the extension, Configure)

Accent colour, number of rows shown, target, minimum units and toggles for the target comparison and for units and containers.

## Calculation

Per person, the units are summed and divided by the number of distinct active dates in the data passed to the extension. Filters in the worksheet change the result.

## Deployment

The extension loads the shared `../tableau.extensions.1.latest.js` from the parent folder; do not copy it into this folder. The folder name must equal the last segment of the URL in the `.trex`. Paths on GitHub Pages are case-sensitive.

## Troubleshooting

- Extension does not load: check the folder name and that the page opens over HTTPS.
- Blank or field warning: assign all required encodings.
- Configure unavailable: check that `config.html` is deployed next to `index.html`.

## Changelog

- 1.0.1: fixed manifest structure and switched to the shared API library.
- 1.0.0: first version.
