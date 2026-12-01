# Insight Matrix

Version 1.0.3 · Tableau viz extension (worksheet)

Shows a measure per group against a configurable target, with optional volume as context, ranking and automatic insights.

- Live URL: https://bmtdc.github.io/extensions/sifo-insight-matrix/
- Manifest to import: `SIFO-Insight-Matrix.trex`

## Encodings

| Id | Type | Required | Description |
|---|---|---|---|
| Date | Temporal, continuous dimension | No | Time context |
| Group | Discrete dimension | Yes | Rows to compare |
| Productivity | Continuous measure | Yes | The measure compared with the target |
| Volume | Continuous measure | No | Context and weighting |

## Settings (right-click the extension, Configure)

Target and the warning and good thresholds (percent of target).

## Deployment

The folder name must equal the last segment of the URL in the `.trex`. Re-import the `.trex` after any manifest change.

## Changelog

- 1.0.3: corrected package.
- 1.0.2: added the required author email to the manifest.
- 1.0.1: removed the invalid permission, limited to four encodings, target moved to settings, corrected data and role types and icon tokens.
