# hotel-search

Small CLI for finding hotel prices and room offers the sane way:

- geocode a place/station with Nominatim
- fetch nearby hotels from Amadeus Hotel List API
- fetch live offers from Amadeus Hotel Search API
- rank + print results with total/nightly price, room, cancellation, and distance

## Setup

1. Create an Amadeus developer account: https://developers.amadeus.com/
2. Copy `.env.example` to `.env`
3. Fill in `AMADEUS_CLIENT_ID` and `AMADEUS_CLIENT_SECRET`

## Usage

```bash
cd hotel-search
cp .env.example .env
# edit .env
npm run search -- \
  --place "Katsuta Station, Ibaraki, Japan" \
  --check-in 2026-03-21 \
  --check-out 2026-03-22 \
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

## Notes

- Amadeus coverage is good, but not identical to Booking/Agoda consumer inventory.
- This is the right API-first foundation. If you want later, add a browser fallback for Booking/Google Hotels price verification.
