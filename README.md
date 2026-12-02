# Service Usage Operations Console

A local full-stack dashboard for 30 days of service usage data. It includes a small Python standard-library API and a responsive browser UI with service/date filters, search, CSV export, daily trends, attention signals, and explicit data-quality handling.

## Run

```sh
python3 server.py
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000). Python 3.9+ is sufficient; there are no package dependencies or build step.

## Data handling

The API reads `service-usage.json` and normalizes service names to lowercase. Exact duplicate records are excluded from analytics. Missing/invalid latency is left out of latency calculations, and negative costs are excluded from spend totals. These adjustments and source row counts are shown in the dashboard. The original values remain in the bundled source JSON.

Metrics use request-weighted error rate (`errors / requests`), sum of valid daily costs, and mean of available daily p95 observations. Per-service p95 shows the 95th percentile of the available daily p95 observations in the selected window; it is not a reconstructed request-level percentile.

## API

`GET /api/usage` returns normalized rows and a data-quality issue summary.

Run the bundled data checks with `python3 -m unittest -v`.

On October 19 the input contains two distinct records labeled payments-api after case normalization, and no web-gateway record. Both records retain their supplied service assignment. Confirm attribution with the data owner before using that day's per-service figures for billing.
