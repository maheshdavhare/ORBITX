
import {
  propagate,
  gstime,
  eciToEcf,
  ecfToLookAngles
} from 'satellite.js'

let satellites = []
let selectedSatellite = null

let searchInput
let searchResults
let selectedLabel
let statusElement
let resultsBody

const STEP_SECONDS = 30
const MAX_EXTRA_SEARCH_HOURS = 3

function formatDate(date) {
  if (!date) return 'Beyond search window'
  return date.toISOString().replace('T', ' ').slice(0, 19)
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return 'In progress'

  const minutes = Math.floor(seconds / 60)
  const remainingSeconds = seconds % 60

  return `${minutes} min ${remainingSeconds} sec`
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

// Observer is supplied in geodetic coordinates.
// ecfToLookAngles converts it internally to ECF.
function getElevation(satellite, date, observer) {
  const result = propagate(satellite.satrec, date)

  if (!result?.position) return null

  const gmst = gstime(date)
  const positionEcf = eciToEcf(result.position, gmst)

  const lookAngles = ecfToLookAngles(observer, positionEcf)

  return lookAngles.elevation * 180 / Math.PI
}

// Refine an elevation-threshold crossing using bisection.
function refineCrossing(
  satellite,
  observer,
  minimumElevation,
  firstDate,
  secondDate
) {
  let low = firstDate.getTime()
  let high = secondDate.getTime()

  const firstElevation = getElevation(
    satellite,
    new Date(low),
    observer
  )

  if (firstElevation === null) return new Date(high)

  const firstVisible = firstElevation >= minimumElevation

  for (let i = 0; i < 20; i++) {
    const middle = (low + high) / 2
    const elevation = getElevation(
      satellite,
      new Date(middle),
      observer
    )

    if (elevation === null) break

    const middleVisible = elevation >= minimumElevation

    if (middleVisible === firstVisible) {
      low = middle
    } else {
      high = middle
    }
  }

  return new Date((low + high) / 2)
}

function calculatePasses(
  satellite,
  latitude,
  longitude,
  height,
  hours,
  minimumElevation
) {
  const observer = {
    latitude: latitude * Math.PI / 180,
    longitude: longitude * Math.PI / 180,
    height
  }

  const now = new Date()
  const end = new Date(now.getTime() + hours * 3600000)

  const stepMilliseconds = STEP_SECONDS * 1000
  const extendedEnd = new Date(
    end.getTime() + MAX_EXTRA_SEARCH_HOURS * 3600000
  )

  const passes = []

  let previousDate = now
  let previousElevation = getElevation(satellite, now, observer)

  if (
    previousElevation === null ||
    !Number.isFinite(previousElevation)
  ) {
    throw new Error('Unable to calculate satellite position.')
  }

  let currentPass = null

  // Handle a satellite that is already visible at calculation start.
  if (previousElevation >= minimumElevation) {
    let searchDate = now
    let foundPreviousBelow = false

    for (
      let i = 0;
      i < (MAX_EXTRA_SEARCH_HOURS * 3600) / STEP_SECONDS;
      i++
    ) {
      const earlierDate = new Date(
        searchDate.getTime() - stepMilliseconds
      )

      const earlierElevation = getElevation(
        satellite,
        earlierDate,
        observer
      )

      if (earlierElevation === null) break

      if (earlierElevation < minimumElevation) {
        const aos = refineCrossing(
          satellite,
          observer,
          minimumElevation,
          earlierDate,
          searchDate
        )

        currentPass = {
          aos,
          maxElevation: previousElevation,
          maxTime: now,
          los: null,
          ongoingAtStart: true
        }

        foundPreviousBelow = true
        break
      }

      searchDate = earlierDate
      previousElevation = earlierElevation
    }

    if (!foundPreviousBelow) {
      currentPass = {
        aos: now,
        maxElevation: previousElevation,
        maxTime: now,
        los: null,
        ongoingAtStart: true
      }
    }

    previousElevation = getElevation(satellite, now, observer)
    previousDate = now
  }

  // Scan forward. Extra time is used only to find LOS for
  // passes that began within the requested prediction window.
  for (
    let time = now.getTime() + stepMilliseconds;
    time <= extendedEnd.getTime();
    time += stepMilliseconds
  ) {
    const date = new Date(time)
    const elevation = getElevation(satellite, date, observer)

    if (elevation === null || !Number.isFinite(elevation)) {
      previousDate = date
      continue
    }

    const visible = elevation >= minimumElevation

    if (visible && !currentPass) {
      const aos = refineCrossing(
        satellite,
        observer,
        minimumElevation,
        previousDate,
        date
      )

      // Do not include passes that begin after the requested window.
      if (aos <= end) {
        currentPass = {
          aos,
          maxElevation: elevation,
          maxTime: date,
          los: null,
          ongoingAtStart: false
        }
      }
    }

    if (visible && currentPass) {
      if (elevation > currentPass.maxElevation) {
        currentPass.maxElevation = elevation
        currentPass.maxTime = date
      }
    }

    if (!visible && currentPass) {
      currentPass.los = refineCrossing(
        satellite,
        observer,
        minimumElevation,
        previousDate,
        date
      )

      currentPass.durationSeconds = Math.round(
        (currentPass.los - currentPass.aos) / 1000
      )

      passes.push(currentPass)
      currentPass = null
    }

    previousDate = date
    previousElevation = elevation
  }

  // If no LOS was found within the extended search period,
  // retain the pass but identify its LOS as beyond the search.
  if (currentPass) {
    currentPass.los = null
    currentPass.durationSeconds = null

    passes.push(currentPass)
  }

  return passes
    .filter(pass => pass.aos <= end)
    .slice(0, 50)
}

function renderResults(passes) {
  resultsBody.innerHTML = ''

  if (!passes.length) {
    resultsBody.innerHTML = `
      <tr>
        <td colspan="5">
          No passes found in the selected prediction window.
        </td>
      </tr>
    `
    return
  }

  passes.forEach((pass, index) => {
    const row = document.createElement('tr')

    const aosText = pass.ongoingAtStart
      ? `Already visible (${formatDate(pass.aos)})`
      : formatDate(pass.aos)

    row.innerHTML = `
      <td>${index + 1}</td>
      <td>${escapeHTML(aosText)}</td>
      <td>${pass.maxElevation.toFixed(2)}°</td>
      <td>${escapeHTML(formatDate(pass.los))}</td>
      <td>${escapeHTML(formatDuration(pass.durationSeconds))}</td>
    `

    resultsBody.appendChild(row)
  })
}

function renderSearchResults() {
  const query = searchInput.value.trim().toLowerCase()
  searchResults.innerHTML = ''

  if (!query) return

  const matches = satellites.filter(satellite =>
    String(satellite.name ?? '').toLowerCase().includes(query) ||
    String(satellite.noradId).includes(query)
  ).slice(0, 12)

  matches.forEach(satellite => {
    const button = document.createElement('button')

    button.type = 'button'
    button.textContent =
      `${satellite.name} · NORAD ${satellite.noradId}`

    button.addEventListener('click', () => {
      selectedSatellite = satellite
      searchInput.value = satellite.name

      selectedLabel.textContent =
        `${satellite.name} | NORAD ${satellite.noradId}`

      searchResults.innerHTML = ''

      statusElement.textContent =
        'Satellite selected. Ready to calculate passes.'

      statusElement.className = 'pass-status'
    })

    searchResults.appendChild(button)
  })

  if (!matches.length) {
    searchResults.textContent = 'No matching satellite found.'
  }
}

function detectLocation() {
  if (!navigator.geolocation) {
    statusElement.textContent =
      'Geolocation is not supported by this browser.'

    statusElement.className = 'pass-status error'
    return
  }

  statusElement.textContent = 'Requesting location permission...'
  statusElement.className = 'pass-status'

  navigator.geolocation.getCurrentPosition(
    position => {
      document.getElementById('observer-latitude').value =
        position.coords.latitude.toFixed(6)

      document.getElementById('observer-longitude').value =
        position.coords.longitude.toFixed(6)

      document.getElementById('observer-city').value =
        'Detected location'

      statusElement.textContent = 'Observer location updated.'
      statusElement.className = 'pass-status success'
    },
    error => {
      statusElement.textContent =
        `Location unavailable: ${error.message}. Enter coordinates manually.`

      statusElement.className = 'pass-status error'
    },
    {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 60000
    }
  )
}

function runPrediction() {
  if (!selectedSatellite) {
    statusElement.textContent =
      'Please select a satellite first.'

    statusElement.className = 'pass-status error'
    return
  }

  const latitude = Number(
    document.getElementById('observer-latitude').value
  )

  const longitude = Number(
    document.getElementById('observer-longitude').value
  )

  const height = Number(
    document.getElementById('observer-height').value
  )

  const hours = Number(
    document.getElementById('pass-window').value
  )

  const minimumElevation = Number(
    document.getElementById('pass-min-elevation').value
  )

  if (
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180 ||
    !Number.isFinite(height) ||
    height < -0.5 ||
    height > 10 ||
    ![24, 48, 72].includes(hours) ||
    ![5, 10, 20, 30].includes(minimumElevation)
  ) {
    statusElement.textContent =
      'Please enter valid observer settings.'

    statusElement.className = 'pass-status error'
    return
  }

  statusElement.textContent =
    'Calculating satellite passes...'

  statusElement.className = 'pass-status'

  try {
    const passes = calculatePasses(
      selectedSatellite,
      latitude,
      longitude,
      height,
      hours,
      minimumElevation
    )

    renderResults(passes)

    statusElement.textContent =
      `${passes.length} passes found for ${selectedSatellite.name}. Times are UTC.`

    statusElement.className = 'pass-status success'

  } catch (error) {
    console.error('Pass prediction error:', error)

    statusElement.textContent =
      `Prediction failed: ${error.message}`

    statusElement.className = 'pass-status error'
  }
}

export function initializePassPredictions(catalogue) {
  searchInput = document.getElementById('pass-satellite-search')
  searchResults = document.getElementById('pass-search-results')
  selectedLabel = document.getElementById('pass-selected-satellite')
  statusElement = document.getElementById('pass-status')
  resultsBody = document.getElementById('pass-results-body')

  const detectButton = document.getElementById('detect-location')
  const calculateButton = document.getElementById('calculate-passes')

  if (
    !searchInput ||
    !searchResults ||
    !selectedLabel ||
    !statusElement ||
    !resultsBody ||
    !detectButton ||
    !calculateButton
  ) {
    console.error('Pass Predictions HTML elements are missing.')
    return
  }

  satellites = catalogue.filter(satellite =>
    satellite.satrec && !satellite.satrec.error
  )

  searchInput.addEventListener('input', renderSearchResults)
  detectButton.addEventListener('click', detectLocation)
  calculateButton.addEventListener('click', runPrediction)

  console.log('PASS PREDICTIONS READY:', satellites.length)
}
