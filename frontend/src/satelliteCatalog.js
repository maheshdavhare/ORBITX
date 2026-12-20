
import {
  json2satrec,
  propagate,
  gstime,
  eciToGeodetic,
  degreesLat,
  degreesLong
} from 'satellite.js'

const CATALOGUE_URL =
  'https://orbitx-backend-6159.onrender.com/api/satellites/catalogue'

// Parse CSV fields, including quoted values
function parseCSVLine(line) {
  const values = []
  let value = ''
  let insideQuotes = false

  for (let i = 0; i < line.length; i++) {
    const char = line[i]

    if (char === '"') {
      if (insideQuotes && line[i + 1] === '"') {
        value += '"'
        i++
      } else {
        insideQuotes = !insideQuotes
      }
    } else if (char === ',' && !insideQuotes) {
      values.push(value.trim())
      value = ''
    } else {
      value += char
    }
  }

  values.push(value.trim())
  return values
}

export async function getSatelliteCatalogue() {
  const response = await fetch(CATALOGUE_URL)
  console.log('CATALOGUE HTTP STATUS:', response.status)

  if (!response.ok) {
    throw new Error(`Catalogue request failed: ${response.status}`)
  }

  const csvText = await response.text()
  console.log('CATALOGUE RESPONSE PREVIEW:', csvText.slice(0, 300))

  const lines = csvText
    .split(/\r?\n/)
    .filter(line => line.trim().length > 0)

  if (lines.length < 2) {
    throw new Error('CSV catalogue is empty')
  }

  const headers = parseCSVLine(lines[0])

  const catalogue = []

  for (let i = 1; i < lines.length; i++) {
    try {
      const values = parseCSVLine(lines[i])

      if (values.length !== headers.length) continue

      const record = {}

      headers.forEach((header, index) => {
        record[header] = values[index]
      })

      const satrec = json2satrec(record)

      if (!satrec || satrec.error) continue

      catalogue.push({
        name: record.OBJECT_NAME,
        noradId: record.NORAD_CAT_ID,
        satrec
      })

    } catch (error) {
      console.warn('Skipping invalid OMM record:', error)
    }
  }

  console.log('CSV RECORDS:', lines.length - 1)
  console.log('VALID SATELLITE RECORDS:', catalogue.length)

  return catalogue
}

export function calculateSatellitePositions(
  catalogue,
  date = new Date()
) {
  const gmst = gstime(date)
  const positions = []

  for (const satellite of catalogue) {
    try {
      const result = propagate(satellite.satrec, date)

      if (!result || !result.position) continue

      const geodetic = eciToGeodetic(result.position, gmst)

      positions.push({
        name: satellite.name,
        noradId: satellite.noradId,
        latitude: degreesLat(geodetic.latitude),
        longitude: degreesLong(geodetic.longitude),
        altitude: geodetic.height
      })

    } catch (error) {
      console.warn(
        'Position calculation failed:',
        satellite.name
      )
    }
  }

  return positions
}
