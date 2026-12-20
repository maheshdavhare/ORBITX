
const PAGE_SIZE = 25

let allSatellites = []
let filteredSatellites = []
let currentPage = 1

let searchInput
let orbitFilter
let sortSelect
let tableBody
let pagination
let resultCount
let detailsPanel

function getOrbitType(satrec) {
  const meanMotion = satrec.no

  if (!meanMotion || meanMotion <= 0) return 'Unknown'

  const period = (2 * Math.PI / meanMotion)

  const eccentricity = satrec.ecco ?? 0

  if (eccentricity >= 0.25) return 'HEO'

  if (period < 128) return 'LEO'

  if (period >= 1400 && period <= 1470) return 'GEO'

  if (period >= 128 && period < 1400) return 'MEO'

  return 'Other'
}

function formatNumber(value, digits = 2) {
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

function updateFilteredSatellites() {
  const search = searchInput.value.trim().toLowerCase()
  const selectedOrbit = orbitFilter.value

  filteredSatellites = allSatellites.filter(satellite => {
    const matchesSearch =
      satellite.name.toLowerCase().includes(search) ||
      String(satellite.noradId).includes(search)

    const matchesOrbit =
      selectedOrbit === 'ALL' ||
      satellite.orbitType === selectedOrbit

    return matchesSearch && matchesOrbit
  })

  const sortValue = sortSelect.value

  filteredSatellites.sort((a, b) => {
    if (sortValue === 'NAME') {
      return a.name.localeCompare(b.name)
    }

    if (sortValue === 'ALTITUDE') {
      return (b.altitude ?? -Infinity) - (a.altitude ?? -Infinity)
    }

    if (sortValue === 'NORAD') {
      return Number(a.noradId) - Number(b.noradId)
    }

    return 0
  })

  currentPage = 1

  renderTable()
}

function renderTable() {
  const start = (currentPage - 1) * PAGE_SIZE
  const pageData = filteredSatellites.slice(start, start + PAGE_SIZE)

  tableBody.innerHTML = ''

  if (pageData.length === 0) {
    tableBody.innerHTML = `
      <tr>
        <td colspan="6" class="empty-result">
          No matching satellites found.
        </td>
      </tr>
    `
  } else {
    pageData.forEach(satellite => {
      const row = document.createElement('tr')

      row.innerHTML = `
        <td>${escapeHTML(satellite.name)}</td>
        <td>${escapeHTML(satellite.noradId)}</td>
        <td><span class="orbit-badge">${escapeHTML(satellite.orbitType)}</span></td>
        <td>${formatNumber(satellite.altitude)} km</td>
        <td>${formatNumber(satellite.latitude, 4)}°</td>
        <td>
          <button class="catalogue-select" type="button">
            View
          </button>
        </td>
      `

      row.querySelector('button').addEventListener('click', () => {
        showSatelliteDetails(satellite)
      })

      tableBody.appendChild(row)
    })
  }

  resultCount.textContent =
    `${filteredSatellites.length.toLocaleString()} satellites found`

  renderPagination()
}

function renderPagination() {
  const totalPages = Math.ceil(filteredSatellites.length / PAGE_SIZE)

  pagination.innerHTML = ''

  if (totalPages <= 1) return

  const previous = document.createElement('button')
  previous.textContent = 'Previous'
  previous.disabled = currentPage === 1

  previous.addEventListener('click', () => {
    currentPage--
    renderTable()
  })

  const pageLabel = document.createElement('span')
  pageLabel.textContent = `Page ${currentPage} of ${totalPages}`

  const next = document.createElement('button')
  next.textContent = 'Next'
  next.disabled = currentPage === totalPages

  next.addEventListener('click', () => {
    currentPage++
    renderTable()
  })

  pagination.append(previous, pageLabel, next)
}

function showSatelliteDetails(satellite) {
  detailsPanel.hidden = false

  document.getElementById('catalogue-detail-name').textContent =
    satellite.name

  document.getElementById('catalogue-detail-norad').textContent =
    satellite.noradId

  document.getElementById('catalogue-detail-orbit').textContent =
    satellite.orbitType

  document.getElementById('catalogue-detail-altitude').textContent =
    `${formatNumber(satellite.altitude)} km`

  document.getElementById('catalogue-detail-latitude').textContent =
    `${formatNumber(satellite.latitude, 4)}°`

  document.getElementById('catalogue-detail-longitude').textContent =
    `${formatNumber(satellite.longitude, 4)}°`

  detailsPanel.scrollIntoView({
    behavior: 'smooth',
    block: 'nearest'
  })

  // Also update the Overview satellite details.
  document.getElementById('detail-name').textContent = satellite.name
  document.getElementById('detail-norad').textContent = satellite.noradId
  document.getElementById('detail-latitude').textContent =
    `${formatNumber(satellite.latitude, 4)}°`
  document.getElementById('detail-longitude').textContent =
    `${formatNumber(satellite.longitude, 4)}°`
  document.getElementById('detail-altitude').textContent =
    `${formatNumber(satellite.altitude)} km`
}

export function initializeCatalogue(catalogue, positions) {
  searchInput = document.getElementById('catalogue-search')
  orbitFilter = document.getElementById('orbit-filter')
  sortSelect = document.getElementById('catalogue-sort')
  tableBody = document.getElementById('catalogue-table-body')
  pagination = document.getElementById('catalogue-pagination')
  resultCount = document.getElementById('catalogue-result-count')
  detailsPanel = document.getElementById('catalogue-details')

  if (
    !searchInput ||
    !orbitFilter ||
    !sortSelect ||
    !tableBody ||
    !pagination ||
    !resultCount ||
    !detailsPanel
  ) {
    console.error('Catalogue HTML elements are missing.')
    return
  }

  const positionMap = new Map(
    positions.map(position => [
      String(position.noradId),
      position
    ])
  )

  allSatellites = catalogue.map(satellite => {
    const position = positionMap.get(String(satellite.noradId))

    return {
      name: satellite.name || 'Unknown',
      noradId: satellite.noradId,
      altitude: position?.altitude,
      latitude: position?.latitude,
      longitude: position?.longitude,
      orbitType: getOrbitType(satellite.satrec)
    }
  })

  searchInput.addEventListener('input', updateFilteredSatellites)
  orbitFilter.addEventListener('change', updateFilteredSatellites)
  sortSelect.addEventListener('change', updateFilteredSatellites)

  updateFilteredSatellites()

  console.log('CATALOGUE INTERFACE READY:', allSatellites.length)
}
