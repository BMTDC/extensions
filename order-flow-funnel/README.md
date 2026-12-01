# Order Flow Funnel

Version 1.3.0 · Viz extension (worksheet) · Bleckmann house style

Shows how orders move through the warehouse stages of the BF Performance snapshots (Hold + Released + Allocated, Picked + Packed, Ready for shipment, Shipped) as an interactive funnel with KPI tiles, step conversion, the biggest bottleneck, an order-date strip, ageing per stage and a detail panel for the selected stage.

- Live URL (after you push the folder): https://bmtdc.github.io/extensions/order-flow-funnel/
- Manifest to import: `OrderFlowFunnel.trex`
- Built for the workbook **BF Performance all dates**, data source **WH - DWH - BEGRO - BF ORDER STATUS SNAPSHOTS**.

## Encodings (Marks card)

| Id | Tile | Type | Required | Field in BF Performance |
|---|---|---|---|---|
| `stage` | Stage | Discrete dimension | Yes | `Status group` |
| `orders` | Orders | Continuous measure (numeric) | Yes | `SUM(Order count)` (use `SUM(Order units)` for units) |
| `split` | Split (optional) | Discrete dimension | No | `Order type` (or `Carrier ID`) |
| `date` | Date (optional) | Discrete dimension (date) | No | `Order date`, as a discrete **exact date** (right-click the pill, Exact Date) |

## Interactions

| Interaction | How it works | Setting |
|---|---|---|
| Stage detail panel | Click a stage and the panel beside (or below) the funnel shows the orders currently in that stage: count, oldest order and its age, peak day, orders by order date (stacked by split) and the split mix. Clicking a coloured segment narrows the panel to that split. Ctrl/Cmd-click combines stages. Works with or without the dashboard filter | none |
| Date strip | Orders per order date. Drag across the bars, or use the presets (All, Last 7, Last 3, Latest), to filter the whole funnel to those dates. Click a single day again to clear. Needs the Date tile | none |
| Day filter from the panel | Click a day in the panel chart to filter the funnel to that day (click again to clear). Days outside the filter are dimmed | none |
| Ageing | Each stage shows its oldest order (date and age in days), also in the tooltip and on the bottleneck tile. The last stage is not aged | Ageing reference |
| Tooltip | Hover a bar or segment, or tab to a row. Shows reached / currently in stage, progress from the previous stage, share, and the split breakdown | none |
| Hover and focus highlight | The row under the pointer or keyboard focus is lifted, the others are dimmed | none |
| Click to filter | Clicking a stage also selects it in Tableau so other sheets on the dashboard react. Click a coloured segment to select stage + split. Ctrl/Cmd-click adds to the selection. Click again or use **Clear selection** to reset. Selections made on other sheets are highlighted here | Click a stage to filter the dashboard (on) |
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
| Ageing reference | Latest order date | Age of the oldest order is measured to the latest order date in the data, or to today |
| Decimals | 0 | 0 to 3 |
| Show step conversion | on | Conversion between consecutive stages (cumulative mode) |
| Click a stage to filter the dashboard | on | Turn off to keep the selection inside the extension (the detail panel still works) |

## How the numbers are calculated

- Orders are **summed** per stage (and per split segment). `Order count` in the snapshot table is a plain integer measure, so summing is correct as long as the worksheet shows one snapshot (see the filters below).
- Cumulative: reached(stage k) = total(k) + total(k+1) + ... + total(last).
- Step conversion = reached(k) / reached(k-1); the part that did not progress = 1 - conversion.
- KPI tiles: total orders, the last stage with its share, and the biggest bottleneck (cumulative) or the largest stage (current).
- Detail panel: always the orders **currently** in the selected stage(s), independent of the counting mode, and not affected by the date filter (days outside it are dimmed). The funnel, KPI tiles and ageing on the rows follow the date filter.
- Oldest order = the earliest order date with at least one order in that stage. Age = days from that date to the ageing reference.
- Rows with a blank stage or a non-numeric value are ignored; the footer shows how many.

## Tableau setup

1. In the workbook, duplicate the worksheet **Hold + Released + Allocated** and name the copy for example `Order flow funnel`.
2. In the copy, remove `Carrier ID` and `Measure Names` (keep `Order date` and move it to the Date tile in step 4; if you do not want dates, remove it too) from Rows and Columns, and remove the filter on `Status group`. **Keep** the other filters: `Selected Snapshot`, `Snapshot Order Date In Display Range` and `SelectedType`, otherwise several snapshots are added together.
3. Marks card: change the mark type to **Order Flow Funnel** (Add Extension, Access Local Extensions, select `OrderFlowFunnel.trex`).
4. Drag `Status group` to **Stage**, `SUM(Order count)` to **Orders**, and optionally `Order type` to **Split (optional)** and `Order date` (exact date) to **Date (optional)**. The date adds ~15 rows per stage, which is fine: the extension sums them. Without it the funnel still works, but the date strip, ageing and the by-date chart are hidden.
5. Place the worksheet on a dashboard that has the existing parameters (Display Start/End Date, Order Type, snapshot). For click-to-filter, use the selected marks as a filter on the other sheets (dashboard action "Use as filter" or a filter action on `Status group`).

## Deployment

1. The folder `order-flow-funnel/` sits next to the other extension folders and loads the shared `../tableau.extensions.1.latest.js` from the `extensions` folder.
2. Commit and push it yourself. The folder name must equal the last part of the URL in the `.trex`.
3. Code changes (JavaScript, CSS, HTML) are picked up when the dashboard is reloaded (hard refresh, GitHub Pages can cache for a few minutes). Changes to the manifest (encodings, name, URL) need the `.trex` to be re-imported and the extension re-added. Version 1.3.0 keeps the encodings of 1.1.0.

## Troubleshooting

- **Blank panel / 404**: check the folder name `order-flow-funnel` and that GitHub Pages has finished deploying.
- **"Assign your fields"**: Stage and Orders must both be on the Marks card.
- **"None of the stages match"**: the Stage order spelling must match the `Status group` values exactly (case does not matter).
- **Numbers too high**: the worksheet is missing the `Selected Snapshot` filter, so several snapshots are added together.
- **No date strip or ageing**: drag `Order date` onto the Date tile as a discrete exact date (not a month or year).
- **Dates look wrong by a day or are not read**: the extension prefers the ISO value from Tableau and falls back to the formatted text (dd/mm/yyyy). Use an exact date.
- **Clicking a stage does nothing**: check the setting "Click a stage to filter the dashboard", and that other sheets use the selection as a filter.

## Changelog

- 1.3.0: selecting a stage now has a purpose: detail panel (orders by order date, oldest order and age, peak day, split mix). New optional Date encoding with a date strip (drag or presets to filter the funnel), ageing per stage and in tooltips, ageing reference setting. Manifest changed: re-import the `.trex`.
- 1.2.0: interactive redesign. KPI tiles, custom tooltips with split breakdown, hover/focus highlight, click-to-filter with Clear selection, legend chips, counting-mode toggle, animation (reduced-motion aware), loading skeleton, empty state, compact narrow layout. Encodings unchanged.
- 1.1.0: cumulative counting mode (default) with bottleneck flag, default stage order from the BF Performance status groups, stage order split on lines or `;` only, field mapping and setup steps for BF Performance.
- 1.0.0: first version.
