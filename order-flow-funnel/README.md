# Order Flow Funnel

Version 1.3.0 · Tableau viz extension (worksheet)

Interactive funnel that shows how items move through an ordered set of stages, with KPI tiles, step conversion, a bottleneck marker, a date strip, ageing per stage and a detail panel for the selected stage.

- Live URL: https://bmtdc.github.io/extensions/order-flow-funnel/
- Manifest to import: `OrderFlowFunnel.trex`

## Encodings

| Id | Type | Required | Description |
|---|---|---|---|
| `stage` | Discrete dimension | Yes | The stage of each row |
| `orders` | Continuous measure | Yes | The count to sum per stage |
| `split` | Discrete dimension | No | Splits each bar into segments |
| `date` | Discrete dimension (exact date) | No | Enables the date strip, ageing and the by-date chart |

## Interactions

- Detail panel for the selected stage(s): counts, oldest item and its age, peak day and split mix.
- Date strip: drag or use the presets to filter the funnel to a date range.
- Ageing per stage, also shown in tooltips.
- Tooltip on hover, touch and keyboard focus.
- Hover and focus highlight.
- Click selects a stage in Tableau so other sheets react; click again or use "Clear selection" to clear. Ctrl/Cmd-click combines. Can be turned off in the settings.
- Cumulative / Current counting-mode toggle.
- Legend chips switch split segments on or off.
- Entrance animation, disabled when the system asks for reduced motion.
- Keyboard: Tab to a stage, Enter or Space selects it.

## Settings (right-click the extension, Configure)

Title, unit, counting mode, stage order (one stage per line, spelled as in the data), ageing reference, decimals, step conversion on/off and click-to-filter on/off. The stage order is entered by the user in the dialog and stored in the workbook.

## Calculation

- Values are summed per stage and per split segment.
- Cumulative mode counts, for each stage, everything that reached that stage or a later one. Current mode shows the plain distribution per stage.
- Step conversion is the reached count of a stage divided by that of the previous stage.

## Deployment

The folder uses the shared `../tableau.extensions.1.latest.js`. The folder name must equal the last segment of the URL in the `.trex`. Code changes show after a hard refresh; manifest changes need the `.trex` re-imported.

## Troubleshooting

- Blank panel or 404: check the folder name and that GitHub Pages has finished deploying.
- "Assign your fields": Stage and Orders must both be on the Marks card.
- "None of the stages match": the configured stage order must match the data values (case does not matter).
- No date strip or ageing: add the optional Date encoding as a discrete exact date.

## Changelog

- 1.3.0: stage detail panel, optional Date encoding with date strip, ageing per stage, ageing reference setting. Manifest changed: re-import the `.trex`.
- 1.2.0: interactive redesign (KPI tiles, tooltips, highlight, click-to-filter, legend chips, counting-mode toggle, animation, loading and empty states).
- 1.1.0: cumulative counting mode with bottleneck marker.
- 1.0.0: first version.
