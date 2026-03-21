#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';

function loadEnv(envPath = path.join(process.cwd(), '.env')) {
  if (!fs.existsSync(envPath)) return;
  const text = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf('=');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    let value = line.slice(idx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) out[key] = true;
    else {
      out[key] = next;
      i += 1;
    }
  }
  return out;
}

function usage() {
  console.log(`Usage:
  node hotel-search.mjs --place "Katsuta Station, Ibaraki, Japan" --check-in 2026-03-21 --check-out 2026-03-22 [options]

Options:
  --place        Place/station/address to geocode
  --lat          Latitude (skip geocoding)
  --lon          Longitude (skip geocoding)
  --check-in     YYYY-MM-DD
  --check-out    YYYY-MM-DD
  --adults       default: 2
  --rooms        default: 1
  --radius-km    default: 5
  --currency     default: JPY
  --max-price    Filter on total offer price in currency
  --limit        default: 10
  --json         Print raw-ish JSON output
`);
}

async function fetchJson(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let body;
  try { body = text ? JSON.parse(text) : null; } catch { body = { raw: text }; }
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status} for ${url}`);
    err.status = res.status;
    err.body = body;
    throw err;
  }
  return body;
}

async function geocode(place) {
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('q', place);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('limit', '1');
  const data = await fetchJson(url, {
    headers: {
      'User-Agent': 'openclaw-hotel-search/0.1 (+local script)'
    }
  });
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error(`Could not geocode place: ${place}`);
  }
  return {
    query: place,
    displayName: data[0].display_name,
    lat: Number(data[0].lat),
    lon: Number(data[0].lon)
  };
}

async function getAmadeusToken() {
  const clientId = process.env.AMADEUS_CLIENT_ID;
  const clientSecret = process.env.AMADEUS_CLIENT_SECRET;
  const baseUrl = process.env.AMADEUS_BASE_URL || 'https://test.api.amadeus.com';
  if (!clientId || !clientSecret) {
    throw new Error('Missing AMADEUS_CLIENT_ID / AMADEUS_CLIENT_SECRET. Copy .env.example to .env and fill it in.');
  }

  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: clientId,
    client_secret: clientSecret
  });

  const token = await fetchJson(`${baseUrl}/v1/security/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });

  return { accessToken: token.access_token, baseUrl };
}

async function fetchHotelsByGeocode({ baseUrl, accessToken, lat, lon, radiusKm = 5 }) {
  const url = new URL(`${baseUrl}/v1/reference-data/locations/hotels/by-geocode`);
  url.searchParams.set('latitude', String(lat));
  url.searchParams.set('longitude', String(lon));
  url.searchParams.set('radius', String(radiusKm));
  url.searchParams.set('radiusUnit', 'KM');
  url.searchParams.set('hotelSource', 'ALL');

  const data = await fetchJson(url, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });

  return Array.isArray(data.data) ? data.data : [];
}

async function fetchOffersChunk({ baseUrl, accessToken, hotelIds, checkIn, checkOut, adults, rooms, currency }) {
  const url = new URL(`${baseUrl}/v3/shopping/hotel-offers`);
  url.searchParams.set('hotelIds', hotelIds.join(','));
  url.searchParams.set('adults', String(adults));
  url.searchParams.set('roomQuantity', String(rooms));
  url.searchParams.set('checkInDate', checkIn);
  url.searchParams.set('checkOutDate', checkOut);
  url.searchParams.set('currency', currency);
  url.searchParams.set('bestRateOnly', 'false');
  url.searchParams.set('includeClosed', 'false');

  const data = await fetchJson(url, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });

  return Array.isArray(data.data) ? data.data : [];
}

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function normalizeOffers(hotels, offersByHotel, origin, maxPrice) {
  const rows = [];

  for (const hotel of hotels) {
    const hotelOffers = offersByHotel.get(hotel.hotelId) || [];
    for (const offerWrapper of hotelOffers) {
      const hotelData = offerWrapper.hotel || offerWrapper;
      const offers = hotelData.offers || [];
      for (const offer of offers) {
        const total = Number(offer?.price?.total ?? NaN);
        const currency = offer?.price?.currency || 'N/A';
        if (Number.isNaN(total)) continue;
        if (maxPrice != null && total > maxPrice) continue;

        const lat = Number(hotel.geoCode?.latitude ?? hotelData.latitude ?? NaN);
        const lon = Number(hotel.geoCode?.longitude ?? hotelData.longitude ?? NaN);
        const distanceKm = Number.isFinite(lat) && Number.isFinite(lon)
          ? haversineKm(origin.lat, origin.lon, lat, lon)
          : null;

        rows.push({
          hotelId: hotel.hotelId,
          name: hotel.name,
          chainCode: hotel.chainCode,
          total,
          currency,
          room: offer?.room?.typeEstimated?.category || offer?.room?.description?.text || 'N/A',
          bedType: offer?.room?.typeEstimated?.bedType || null,
          beds: offer?.room?.typeEstimated?.beds || null,
          boardType: offer?.boardType || null,
          cancellation: offer?.policies?.cancellations?.[0]?.description?.text || (offer?.policies?.paymentType ?? 'N/A'),
          paymentType: offer?.policies?.paymentType || null,
          checkInDate: offer?.checkInDate || null,
          checkOutDate: offer?.checkOutDate || null,
          distanceKm,
          latitude: lat,
          longitude: lon
        });
      }
    }
  }

  rows.sort((a, b) => a.total - b.total || (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999));
  return rows;
}

function printTable(rows, limit) {
  const shown = rows.slice(0, limit);
  if (shown.length === 0) {
    console.log('No offers found matching your filters.');
    return;
  }

  for (const [idx, row] of shown.entries()) {
    console.log(`${idx + 1}. ${row.name}`);
    console.log(`   Total: ${row.currency} ${row.total}`);
    if (row.distanceKm != null) console.log(`   Distance: ${row.distanceKm.toFixed(2)} km`);
    console.log(`   Room: ${row.room}`);
    if (row.bedType || row.beds) console.log(`   Bed: ${row.bedType || 'bed'}${row.beds ? ` x${row.beds}` : ''}`);
    if (row.boardType) console.log(`   Board: ${row.boardType}`);
    console.log(`   Cancellation/Payment: ${row.cancellation}`);
    console.log(`   Hotel ID: ${row.hotelId}`);
    console.log('');
  }
}

async function main() {
  loadEnv();
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    usage();
    return;
  }

  const checkIn = args['check-in'];
  const checkOut = args['check-out'];
  if (!checkIn || !checkOut) {
    usage();
    throw new Error('Missing --check-in and/or --check-out');
  }

  const adults = Number(args.adults || 2);
  const rooms = Number(args.rooms || 1);
  const radiusKm = Number(args['radius-km'] || 5);
  const currency = String(args.currency || 'JPY');
  const limit = Number(args.limit || 10);
  const maxPrice = args['max-price'] != null ? Number(args['max-price']) : null;

  let origin;
  if (args.lat && args.lon) {
    origin = { query: 'manual', displayName: 'manual coordinates', lat: Number(args.lat), lon: Number(args.lon) };
  } else if (args.place) {
    origin = await geocode(args.place);
  } else {
    usage();
    throw new Error('Provide either --place or --lat/--lon');
  }

  const { accessToken, baseUrl } = await getAmadeusToken();
  const hotels = await fetchHotelsByGeocode({ baseUrl, accessToken, lat: origin.lat, lon: origin.lon, radiusKm });

  if (hotels.length === 0) {
    console.log(`No hotels found near ${origin.displayName}.`);
    return;
  }

  const offersByHotel = new Map();
  for (const ids of chunk(hotels.map(h => h.hotelId), 40)) {
    try {
      const offerWrappers = await fetchOffersChunk({
        baseUrl,
        accessToken,
        hotelIds: ids,
        checkIn,
        checkOut,
        adults,
        rooms,
        currency
      });
      for (const wrapper of offerWrappers) {
        const hotelId = wrapper.hotel?.hotelId || wrapper.hotelId;
        if (!hotelId) continue;
        if (!offersByHotel.has(hotelId)) offersByHotel.set(hotelId, []);
        offersByHotel.get(hotelId).push(wrapper);
      }
    } catch (error) {
      console.error(`Skipping a chunk of hotel offers due to API error: ${error.message}`);
      if (error.body) console.error(JSON.stringify(error.body, null, 2));
    }
  }

  const rows = normalizeOffers(hotels, offersByHotel, origin, maxPrice);

  if (args.json) {
    console.log(JSON.stringify({ origin, count: rows.length, results: rows.slice(0, limit) }, null, 2));
    return;
  }

  console.log(`Search origin: ${origin.displayName} (${origin.lat}, ${origin.lon})`);
  console.log(`Dates: ${checkIn} → ${checkOut} | adults=${adults} rooms=${rooms} radius=${radiusKm}km currency=${currency}`);
  if (maxPrice != null) console.log(`Filter: total <= ${currency} ${maxPrice}`);
  console.log('');
  printTable(rows, limit);
}

main().catch((error) => {
  console.error(error.message);
  if (error.body) console.error(JSON.stringify(error.body, null, 2));
  process.exitCode = 1;
});
