
import { propagate } from 'satellite.js'

const EARTH_RADIUS = 6378.137
const EARTH_MU = 398600.4418

let satellites = []
let positionsMap = new Map()

let searchInput
let resultsContainer
let detailsContainer

function format(value, digits = 2) {
  return Number.isFinite(value) ? value.toFixed(digits) : '—'
}

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  })[char])
}

function getOrbitalData(satellite) {
  const satrec = satellite.satrec
  const meanMotion = satrec.no
  const eccentricity = satrec.ecco
  const inclination = satrec.inclo

  if (!meanMotion || !Number.isFinite(meanMotion)) {
    throw new Error('Orbital elements are unavailable.')
  }

  // satellite.js mean motion is radians per minute.
  const meanMotionRadPerSecond = meanMotion / 60
  const semiMajorAxis = Math.cbrt(
    EARTH_MU / (meanMotionRadPerSecond ** 2)
  )

  const periodMinutes = (2 * Math.PI) / meanMotion

  const perigeeAltitude =
    semiMajorAxis * (1 - eccentricity) - EARTH_RADIUS

  const apogeeAltitude =
    semiMajorAxis * (1 + eccentricity) - EARTH_RADIUS

  const now = new Date()
  const propagated = propagate(satrec, now)

  let velocity = null

  if (propagated?.velocity) {
    const v = propagated.velocity
    velocity = Math.sqrt(v.x ** 2 + v.y ** 2 + v.z ** 2)
  }

  const position = positionsMap.get(String(satellite.noradId))

  return {
    name: satellite.name,
    noradId: satellite.noradId,
    inclination: inclination * 180 / Math.PI,
    eccentricity,
    meanMotion: meanMotion * 1440 / (2 * Math.PI),
    periodMinutes,
    semiMajorAxis,
    perigeeAltitude,
    apogeeAltitude,
    altitude: position?.altitude,
    velocity
  }
}

function showDetails(satellite) {
  try {
    const data = getOrbitalData(satellite)

    detailsContainer.hidden = false

    detailsContainer.innerHTML = `
      <div class="orbital-selected-heading">
        <div>
          <span class="eyebrow">SELECTED SPACE OBJECT</span>
          <h2>${escapeHTML(data.name)}</h2>
          <p>NORAD ID: ${escapeHTML(data.noradId)}</p>
        </div>
        <span class="panel-tag">ORBITAL DATA</span>
      </div>

      <div class="orbital-metrics">

        <div class="detail-item">
          <span>CURRENT ALTITUDE</span>
          <strong>${format(data.altitude)} km</strong>
        </div>

        <div class="detail-item">
          <span>ORBITAL VELOCITY</span>
          <strong>${format(data.velocity, 3)} km/s</strong>
        </div>

        <div class="detail-item">
          <span>INCLINATION</span>
          <strong>${format(data.inclination)}°</strong>
        </div>

        <div class="detail-item">
          <span>ECCENTRICITY</span>
          <strong>${format(data.eccentricity, 5)}</strong>
        </div>

        <div class="detail-item">
          <span>ORBITAL PERIOD</span>
          <strong>${format(data.periodMinutes)} min</strong>
        </div>

        <div class="detail-item">
          <span>MEAN MOTION</span>
          <strong>${format(data.meanMotion, 3)} rev/day</strong>
        </div>

        <div class="detail-item">
          <span>SEMI-MAJOR AXIS</span>
          <strong>${format(data.semiMajorAxis)} km</strong>
        </div>

        <div class="detail-item">
          <span>PERIGEE ALTITUDE</span>
          <strong>${format(data.perigeeAltitude)} km</strong>
        </div>

        <div class="detail-item">
          <span>APOGEE ALTITUDE</span>
          <strong>${format(data.apogeeAltitude)} km</strong>
        </div>

      </div>

      <div class="orbital-visual">
        <h3>ORBITAL CHARACTERISTICS</h3>

        <div class="orbital-bar-row">
          <span>Inclination</span>
          <div class="orbital-bar">
            <div style="width:${Math.min(100, Math.max(0, data.inclination / 180 * 100))}%"></div>
          </div>
          <strong>${format(data.inclination)}°</strong>
        </div>

        <div class="orbital-bar-row">
          <span>Eccentricity</span>
          <div class="orbital-bar">
            <div style="width:${Math.min(100, Math.max(0, data.eccentricity * 100))}%"></div>
          </div>
          <strong>${format(data.eccentricity, 4)}</strong>
        </div>

        <div class="orbital-bar-row">
          <span>Mean Motion</span>
          <div class="orbital-bar">
            <div style="width:${Math.min(100, Math.max(0, data.meanMotion / 17 * 100))}%"></div>
          </div>
          <strong>${format(data.meanMotion, 2)}</strong>
        </div>

      </div>
    `

    detailsContainer.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest'
    })

  } catch (error) {
    detailsContainer.hidden = false
    detailsContainer.textContent =
      `Unable to calculate orbital information: ${error.message}`
  }
}

function renderSearchResults() {
  const query = searchInput.value.trim().toLowerCase()

  resultsContainer.innerHTML = ''

  if (!query) return

  const matches = satellites
    .filter(satellite =>
      satellite.name.toLowerCase().includes(query) ||
      String(satellite.noradId).includes(query)
    )
    .slice(0, 15)

  if (matches.length === 0) {
    resultsContainer.innerHTML =
      '<p class="orbital-no-results">No matching satellite found.</p>'
    return
  }

  matches.forEach(satellite => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'orbital-result'
    button.textContent =
      `${satellite.name} · NORAD ${satellite.noradId}`

    button.addEventListener('click', () => {
      searchInput.value = satellite.name
      resultsContainer.innerHTML = ''
      showDetails(satellite)
    })

    resultsContainer.appendChild(button)
  })
}

export function initializeOrbitalAnalysis(catalogue, positions) {
  searchInput = document.getElementById('orbital-search')
  resultsContainer = document.getElementById('orbital-search-results')
  detailsContainer = document.getElementById('orbital-details')

  if (!searchInput || !resultsContainer || !detailsContainer) {
    console.error('Orbital Analysis HTML elements are missing.')
    return
  }

  satellites = catalogue.filter(satellite =>
    satellite.satrec &&
    Number.isFinite(satellite.satrec.no)
  )

  positionsMap = new Map(
    positions.map(position => [
      String(position.noradId),
      position
    ])
  )

  searchInput.addEventListener('input', renderSearchResults)

  console.log(
    'ORBITAL ANALYSIS READY:',
    satellites.length
  )
}
