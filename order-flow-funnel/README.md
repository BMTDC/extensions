# Order Flow Funnel

Version 1.2.0 · Viz extension (worksheet) · Bleckmann house style

Shows how orders move through the warehouse stages of the BF Performance snapshots (Hold + Released + Allocated, Picked + Packed, Ready for shipment, Shipped) as an interactive funnel with KPI tiles, step conversion and the biggest bottleneck.

- Live URL (after you push the folder): https://bmtdc.github.io/extensions/order-flow-funnel/
- Manifest to import: `OrderFlowFunnel.trex`
- Built for the workbook **BF Performance all dates**, data source **WH - DWH - BEGRO - BF ORDER STATUS SNAPSHOTS**.

## Encodings (Marks card)

| Id | Tile | Type | Required | Field in BF Performance |
|---|---|---|---|---|
| `stage` | Stage | Discrete dimension | Yes | `Status group` |
| `orders` | Orders | Continuous measure (numeric) | Yes | `SUM(Order count)` (use `SUM(Order units)` for units) |
| `split` | Split (optional) | Discrete dimension | No | `Order type` (or `Carrier ID`) |

## Interactions

| Interaction | How it works | Setting |
|---|---|---|
| Tooltip | Hover a bar or segment, or tab to a row. Shows reached / currently in stage, progress from the previous stage, share, and the split breakdown | none |
| Hover and focus highlight | The row under the pointer or keyboard focus is lifted, the others are dimmed | none |
| Click to filter | Click a stage to select it in Tableau so other sheets on the dashboard react. Click a coloured segment to select stage + split. Ctrl/Cmd-click adds to the selection. Click again or use **Clear selection** to reset. Selections made on other sheets are highlighted here | Click a stage to filter the dashboard (on) |
| Counting mode toggle | Cumulative / Current switch in the header (in memory, resets when settings change) | Counting mode (starting value) |
| Legend chips | Switch a split on or off; the funnel recalculates. At least one stays visible | none |
| Animation | Bars grow and numbers count up on first render; only changed bars re-animate. Switched off when the system asks for reduced motion | none |
| Keyboard | Tab to a stage, Enter or Space selects it | none |

Not included on purpose: a sort toggle (the order is the process order, set in Configure) and a measure toggle (one measure is encoded).

## Counting mode

A snapshot counts every order in exactly one status, so the four stage totals are not a shrinking funnel on their own.

- **Cumulative (default):** each bar counts the orders that reached that stage or any later one. With the default stage order, the first bar is all orders, the last bar is shipped orders, and the step between two bars is the share that progressed. "Biggest bottleneck" marks the step with the largest share still in the previous stage.
- **Current:** each bar is the number of orders currently in that stage, drawn as a plain distribution. There is no conversion in this mode, only the share of all orders.

## Settings (right-click the extension, Configure)

| Setting | Default | Description |
|---|---|---|
| Title | Order flow | Heading above the funnel |
| Unit | orders | Used in tooltips and KPI text |
| Counting mode | Cumulative | Starting mode, see above |
| Stage order | the four status groups, in process order | One stage per line (or separated by `;`), spelled as in the data. Cumulative mode ignores stages that are not listed |
| Decimals | 0 | 0 to 3 |
| Show step conversion | on | Conversion between consecutive stages (cumulative mode) |
| Click a stage to filter the dashboard | on | Turn off to make the extension display-only |

## How the numbers are calculated

- Orders are **summed** per stage (and per split segment). `Order count` in the snapshot table is a plain integer measure, so summing is correct as long as the worksheet shows one snapshot (see the filters below).
- Cumulative: reached(stage k) = total(k) + total(k+1) + ... + total(last).
- Step conversion = reached(k) / reached(k-1); the part that did not progress = 1 - conversion.
- KPI tiles: total orders, the last stage with its share, and the biggest bottleneck (cumulative) or the largest stage (current).
- Rows with a blank stage or a non-numeric value are ignored; the footer shows how many.

## Tableau setup

1. In the workbook, duplicate the worksheet **Hold + Released + Allocated** and name the copy for example `Order flow funnel`.
2. In the copy, remove `Carrier ID`, `Order date` and `Measure Names` from Rows and Columns, and remove the filter on `Status group`. **Keep** the other filters: `Selected Snapshot`, `Snapshot Order Date In Display Range` and `SelectedType`, otherwise several snapshots are added together.
3. Marks card: change the mark type to **Order Flow Funnel** (Add Extension, Access Local Extensions, select `OrderFlowFunnel.trex`).
4. Drag `Status group` to **Stage**, `SUM(Order count)` to **Orders**, and optionally `Order type` to **Split (optional)**.
5. Place the worksheet on a dashboard that has the existing parameters (Display Start/End Date, Order Type, snapshot). For click-to-filter, use the selected marks as a filter on the other sheets (dashboard action "Use as filter" or a filter action on `Status group`).

## Deployment

1. The folder `order-flow-funnel/` sits next to the other extension folders and loads the shared `../tableau.extensions.1.latest.js` from the `extensions` folder.
2. Commit and push it yourself. The folder name must equal the last part of the URL in the `.trex`.
3. Code changes (JavaScript, CSS, HTML) are picked up when the dashboard is reloaded (hard refresh, GitHub Pages can cache for a few minutes). Changes to the manifest (encodings, name, URL) need the `.trex` to be re-imported and the extension re-added. Version 1.2.0 keeps the encodings of 1.1.0.

## Troubleshooting

- **Blank panel / 404**: check the folder name `order-flow-funnel` and that GitHub Pages has finished deploying.
- **"Assign your fields"**: Stage and Orders must both be on the Marks card.
- **"None of the stages match"**: the Stage order spelling must match the `Status group` values exactly (case does not matter).
- **Numbers too high**: the worksheet is missing the `Selected Snapshot` filter, so several snapshots are added together.
- **Clicking a stage does nothing**: check the setting "Click a stage to filter the dashboard", and that other sheets use the selection as a filter.

## Changelog

- 1.2.0: interactive redesign. KPI tiles, custom tooltips with split breakdown, hover/focus highlight, click-to-filter with Clear selection, legend chips, counting-mode toggle, animation (reduced-motion aware), loading skeleton, empty state, compact narrow layout. Encodings unchanged.
- 1.1.0: cumulative counting mode (default) with bottleneck flag, default stage order from the BF Performance status groups, stage order split on lines or `;` only, field mapping and setup steps for BF Performance.
- 1.0.0: first version.
