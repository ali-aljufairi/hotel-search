# hotel-search

Search for hotel offers near a station or place. The CLI performs four steps.

- geocode a place/station with Nominatim
- fetch nearby hotels from Amadeus Hotel List API
- fetch live offers from Amadeus Hotel Search API
- rank + print results with total/nightly price, room, cancellation, and distance

## Setup

1. Create an Amadeus developer account: https://developers.amadeus.com/
2. Copy `.env.example` to `.env`
3. Fill in `AMADEUS_CLIENT_ID` and `AMADEUS_CLIENT_SECRET`

## Usage

Run from the repository root with Node.js 20 or newer. Replace the example dates with future travel dates.

```bash
npm run search -- \
  --place "Katsuta Station, Ibaraki, Japan" \
  --check-in 2027-03-21 \
  --check-out 2027-03-22 \
  --adults 2 \
  --radius-km 5 \
  --max-price 12000 \
  --currency JPY
```

## Useful flags

- `--place "Mito Station, Ibaraki, Japan"`
- `--lat 36.3709 --lon 140.4768` to skip geocoding
- `--radius-km 3`
- `--adults 2`
- `--rooms 1`
- `--currency JPY`
- `--max-price 12000`
- `--limit 10`
- `--json`

## Coverage

The default endpoint is the Amadeus test environment. Its sample inventory and prices can differ from live offers. Other booking sites may show different hotels or rates.
