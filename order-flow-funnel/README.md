# Order Flow Funnel

Version 1.1.0 · Viz extension (worksheet) · Bleckmann house style

Shows how orders move through the warehouse stages of the BF Performance snapshots (Hold + Released + Allocated, Picked + Packed, Ready for shipment, Shipped) as a funnel. Each step shows how many orders progressed to the next stage and which step is the biggest bottleneck.

- Live URL (after you push the folder): https://bmtdc.github.io/extensions/order-flow-funnel/
- Manifest to import: `OrderFlowFunnel.trex`
- Built for the workbook **BF Performance all dates**, data source **WH - DWH - BEGRO - BF ORDER STATUS SNAPSHOTS**.

## Encodings (Marks card)

| Id | Tile | Type | Required | Field in BF Performance |
|---|---|---|---|---|
| `stage` | Stage | Discrete dimension | Yes | `Status group` |
| `orders` | Orders | Continuous measure (numeric) | Yes | `SUM(Order count)` (use `SUM(Order units)` for units) |
| `split` | Split (optional) | Discrete dimension | No | `Order type` (or `Carrier ID`) |

## Counting mode

A snapshot counts every order in exactly one status, so the four stage totals are not a shrinking funnel on their own.

- **Cumulative (default):** each bar counts the orders that reached that stage or any later one. With the default stage order, the first bar is all orders, the last bar is shipped orders, and the step between two bars is the share that progressed. "Biggest bottleneck" marks the step with the largest share still in the previous stage.
- **Current:** each bar is the number of orders currently in that stage. There is no conversion in this mode, only the share of all orders.

## Settings (right-click the extension, Configure)

| Setting | Default | Description |
|---|---|---|
| Title | Order flow | Heading above the funnel |
| Unit | orders | Used in the bar tooltip |
| Counting mode | Cumulative | See above |
| Stage order | the four status groups, in process order | One stage per line (or separated by `;`), spelled as in the data. Cumulative mode ignores stages that are not listed |
| Decimals | 0 | 0 to 3 |
| Show step conversion | on | Conversion between consecutive stages (cumulative mode) |

## How the numbers are calculated

- Orders are **summed** per stage (and per split segment). `Order count` in the snapshot table is a plain integer measure, so summing is correct as long as the worksheet shows one snapshot (see the filters below).
- Cumulative: reached(stage k) = total(k) + total(k+1) + ... + total(last).
- Step conversion = reached(k) / reached(k-1); the part that did not progress = 1 - conversion.
- Rows with a blank stage or a non-numeric value are ignored; the footer shows how many.

## Tableau setup

1. In the workbook, duplicate the worksheet **Hold + Released + Allocated** and name the copy for example `Order flow funnel`.
2. In the copy, remove `Carrier ID`, `Order date` and `Measure Names` from Rows and Columns, and remove the filter on `Status group`. **Keep** the other filters: `Selected Snapshot`, `Snapshot Order Date In Display Range` and `SelectedType`, otherwise several snapshots are added together.
3. Marks card: change the mark type to **Order Flow Funnel** (Add Extension, Access Local Extensions, select `OrderFlowFunnel.trex`).
4. Drag `Status group` to **Stage**, `SUM(Order count)` to **Orders**, and optionally `Order type` to **Split (optional)**.
5. Place the worksheet on a dashboard that has the existing parameters (Display Start/End Date, Order Type, snapshot). Right-click the extension, Configure, and check the stage order.

## Deployment

1. The folder `order-flow-funnel/` sits next to the other extension folders and loads the shared `../tableau.extensions.1.latest.js` from the `extensions` folder.
2. Commit and push it yourself. The folder name must equal the last part of the URL in the `.trex`.
3. Re-import the `.trex` in Tableau after any manifest change (this version changed the manifest).

## Troubleshooting

- **Blank panel / 404**: check the folder name `order-flow-funnel` and that GitHub Pages has finished deploying.
- **"Assign your fields"**: Stage and Orders must both be on the Marks card.
- **"None of the stages match"**: the Stage order spelling must match the `Status group` values exactly (case does not matter).
- **Numbers too high**: the worksheet is missing the `Selected Snapshot` filter, so several snapshots are added together.

## Changelog

- 1.1.0: cumulative counting mode (default) with bottleneck flag, default stage order from the BF Performance status groups, stage order split on lines or `;` only (names may contain commas), field mapping and setup steps for BF Performance.
- 1.0.0: first version.
