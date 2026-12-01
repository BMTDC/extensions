# Order Flow Funnel

Version 1.0.0 · Viz extension (worksheet) · Bleckmann house style

Shows how many orders sit in each warehouse stage (for example Hold, Released, Allocated, Picked, Packed, Ready for shipment, Shipped) as a funnel. Each step shows the conversion from the previous stage and the drop-off, and the largest drop-off is flagged in text.

- Live URL: https://bmtdc.github.io/extensions/order-flow-funnel/
- Manifest to import: `OrderFlowFunnel.trex`

## Encodings (Marks card)

| Id | Tile | Type | Required | What to drop there |
|---|---|---|---|---|
| `stage` | Stage | Discrete dimension | Yes | The order status / process stage |
| `orders` | Orders | Continuous measure (numeric) | Yes | The number of orders per stage |
| `split` | Split (optional) | Discrete dimension | No | Optional split of each bar, e.g. Order Type (B2B / B2C) |

Keep the level of detail of the worksheet to Stage (and Split) only. Extra dimensions on the Marks card create extra rows per stage.

## Settings (right-click the extension, Configure)

| Setting | Default | Description |
|---|---|---|
| Title | Orders per stage | Heading above the funnel |
| Unit | orders | Used in the bar tooltip |
| Stage order | empty | One stage per line or comma separated, top to bottom. Empty = order of the data. Unlisted stages go to the end |
| Decimals | 0 | 0 to 3 |
| Show step conversion | on | Conversion and drop-off between consecutive stages |

## How the numbers are calculated

- Orders are **summed** per stage (and per split segment). If your measure is a distinct count, make sure the worksheet is at Stage (+ Split) level only, otherwise the sum can double count.
- Bar width is the stage total relative to the largest stage.
- "% of first stage" = stage total / total of the first stage in the chosen order.
- Step conversion = stage total / previous stage total. Drop-off = 1 - conversion. The largest drop-off is labelled "Largest drop-off".
- Rows with a blank stage or a non-numeric value are ignored; the footer shows how many.

## Tableau setup

1. Add a worksheet with the stage dimension and the order measure. Remove other detail.
2. Marks card: change the mark type to **Order Flow Funnel** (Add Extension, Access Local Extensions, select `OrderFlowFunnel.trex`).
3. Drag the stage dimension to **Stage** and the order count to **Orders**. Optionally drag Order Type to **Split (optional)**.
4. Right-click the extension, Configure, and enter the stage order if the data order is not the process order.
5. Place the worksheet on the dashboard. Dashboard filters (client, order type, date range) are respected.

## Deployment

1. Copy the folder `order-flow-funnel/` into the `extensions/` repo (`bmtdc/extensions`), next to the other extension folders. The folder name must equal the last part of the URL in the `.trex`.
2. Commit and push. GitHub Pages serves it at `https://bmtdc.github.io/extensions/order-flow-funnel/`.
3. Re-import the `.trex` in Tableau after any manifest change.

The page loads the shared `../tableau.extensions.1.latest.js` from the repo root.

## Troubleshooting

- **Blank panel / 404**: check that the folder name is `order-flow-funnel` and that GitHub Pages has finished deploying.
- **"Assign your fields"**: Stage and Orders must both be on the Marks card.
- **Wrong order of stages**: set Stage order in the configuration dialog.
- **Numbers differ from the workbook**: see "How the numbers are calculated"; check the level of detail.

## Changelog

- 1.0.0: first version.
