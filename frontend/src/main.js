
import './style.css'
import * as THREE from 'three'

import { getISSPosition } from './issTracker.js'

import { initializeCatalogue } from './catalogue.js'

import { initializeOrbitalAnalysis } from './orbitalAnalysis.js'

import { initializePassPredictions } from './passPredictions.js'

import {
  getSatelliteCatalogue,
  calculateSatellitePositions
} from './satelliteCatalog.js'

import {
  propagate,
  gstime,
  eciToGeodetic,
  degreesLat,
  degreesLong
} from 'satellite.js'

// DYNAMIC SYSTEM STATUS

function updateSystemStatus(status) {
  const statusElement = document.getElementById('system-status')
  const statusText = document.getElementById('system-status-text')

  if (!statusElement || !statusText) return

  statusElement.classList.remove('online', 'connecting', 'offline')
  statusElement.classList.add(status)

  const labels = {
    online: 'SYSTEM ONLINE',
    connecting: 'CONNECTING',
    offline: 'SYSTEM OFFLINE'
  }

  statusText.textContent = labels[status]
}

updateSystemStatus('connecting')

// ==========================================
// 1. EARTH SCENE SETUP
// ==========================================

const container = document.querySelector('#earth-view')

if (!container) {
  throw new Error('Earth container #earth-view was not found.')
}

const scene = new THREE.Scene()

const camera = new THREE.PerspectiveCamera(
  42,
  container.clientWidth / container.clientHeight,
  0.1,
  100
)

camera.position.set(0, 0, 3.3)

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  alpha: true
})

renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))

renderer.setSize(
  container.clientWidth,
  container.clientHeight
)

renderer.outputColorSpace = THREE.SRGBColorSpace

container.appendChild(renderer.domElement)


// ==========================================
// 2. LIGHTING
// ==========================================

scene.add(new THREE.AmbientLight(0xffffff, 1.5))

const sunlight = new THREE.DirectionalLight(0xffffff, 2.0)

sunlight.position.set(4, 2, 5)

scene.add(sunlight)


// ==========================================
// 3. EARTH TEXTURES
// ==========================================

const loader = new THREE.TextureLoader()

const earthTexture = loader.load(
  '/textures/planets/earth.jpg'
)

earthTexture.colorSpace = THREE.SRGBColorSpace

const cloudTexture = loader.load(
  '/textures/planets/clouds.png'
)

cloudTexture.colorSpace = THREE.NoColorSpace


// ==========================================
// 4. EARTH MODEL
// ==========================================

const earth = new THREE.Mesh(
  new THREE.SphereGeometry(1, 96, 96),
  new THREE.MeshPhongMaterial({
    map: earthTexture,
    shininess: 5
  })
)

scene.add(earth)

earth.rotation.y = Math.PI


// ==========================================
// 5. CLOUD LAYER
// ==========================================

const clouds = new THREE.Mesh(
  new THREE.SphereGeometry(1.009, 96, 96),
  new THREE.MeshBasicMaterial({
    map: cloudTexture,
    transparent: true,
    opacity: 0.28,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.FrontSide
  })
)

clouds.rotation.y = earth.rotation.y

scene.add(clouds)


// ==========================================
// 6. BLUE ATMOSPHERE
// ==========================================

const atmosphere = new THREE.Mesh(
  new THREE.SphereGeometry(1.035, 96, 96),
  new THREE.MeshBasicMaterial({
    color: 0x268cff,
    transparent: true,
    opacity: 0.10,
    side: THREE.BackSide
  })
)

scene.add(atmosphere)


// ==========================================
// 7. REAL SATELLITE MARKERS
// ==========================================

let realSatelliteData = []
let orbitalCatalogue = []
let selectedOrbitLine = null

const satellites = new THREE.Group()

const realSatelliteGeometry = new THREE.BufferGeometry()

const realSatelliteMaterial = new THREE.PointsMaterial({
  color: 0x39ff62,
  size: 0.009,
  sizeAttenuation: true
})

const realSatelliteMarkers = new THREE.Points(
  realSatelliteGeometry,
  realSatelliteMaterial
)

satellites.add(realSatelliteMarkers)

scene.add(satellites)


// ==========================================
// 8. ISS MARKER
// ==========================================

const issMarker = new THREE.Mesh(
  new THREE.SphereGeometry(0.025, 20, 20),
  new THREE.MeshBasicMaterial({
    color: 0x00ffff
  })
)

satellites.add(issMarker)


// Convert ISS latitude and longitude into 3D position

function updateISSMarker(data) {

  const lat = THREE.MathUtils.degToRad(data.latitude)

  const lon = THREE.MathUtils.degToRad(data.longitude)

  const radius = 1 + data.altitude / 6371

  issMarker.position.set(
    -radius * Math.cos(lat) * Math.sin(lon),
    radius * Math.sin(lat),
    radius * Math.cos(lat) * Math.cos(lon)
  )

}


// ==========================================
// 9. GLOBE ROTATION SETTINGS
// ==========================================

let dragging = false

let autoRotate = true

let rotationSpeed = 0.0005

let previousX = 0

let previousY = 0

let pointerStartX = 0

let pointerStartY = 0

let pointerMoved = false


// Settings control reference

const autoRotationToggle = document.getElementById(
  'auto-rotation-toggle'
)


// Keep checkbox synchronized with rotation state

function updateAutoRotation(value) {

  autoRotate = value

  if (autoRotationToggle) {
    autoRotationToggle.checked = autoRotate
  }

}


// ==========================================
// 10. SATELLITE CLICK DETECTION
// ==========================================

const raycaster = new THREE.Raycaster()

const mouse = new THREE.Vector2()

raycaster.params.Points.threshold = 0.025


// ==========================================
// 11. MOUSE DRAG ROTATION
// ==========================================

renderer.domElement.addEventListener(
  'pointerdown',
  (event) => {

    dragging = true

    previousX = event.clientX

    previousY = event.clientY

    pointerStartX = event.clientX

    pointerStartY = event.clientY

    pointerMoved = false

    renderer.domElement.setPointerCapture(event.pointerId)

  }
)


renderer.domElement.addEventListener(
  'pointermove',
  (event) => {

    if (!dragging) return

    const totalMovement = Math.hypot(
      event.clientX - pointerStartX,
      event.clientY - pointerStartY
    )

    if (totalMovement < 6) return

    pointerMoved = true

    const deltaX = event.clientX - previousX

    const deltaY = event.clientY - previousY

    earth.rotation.y += deltaX * 0.005

    earth.rotation.x += deltaY * 0.005

    previousX = event.clientX

    previousY = event.clientY

  }
)

// ==========================================
// SELECTED SATELLITE ORBITAL TRAJECTORY
// ==========================================

function showSatelliteOrbit(positionData) {
  // Remove previous selected orbit
  if (selectedOrbitLine) {
    satellites.remove(selectedOrbitLine)
    selectedOrbitLine.geometry.dispose()
    selectedOrbitLine.material.dispose()
    selectedOrbitLine = null
  }

  const satellite = orbitalCatalogue.find(
    item => String(item.noradId) === String(positionData.noradId)
  )

  if (!satellite?.satrec || !satellite.satrec.no) {
    console.warn('Orbital elements unavailable:', positionData.name)
    return
  }

  // Orbital period in minutes
  const periodMinutes = (2 * Math.PI) / satellite.satrec.no

  const startTime = new Date()
  const points = []

  // Calculate one complete orbital revolution
  for (let i = 0; i <= 180; i++) {
    const date = new Date(
      startTime.getTime() +
      (periodMinutes * 60 * 1000 * i) / 180
    )

    const result = propagate(satellite.satrec, date)

    if (!result?.position) continue

    const gmst = gstime(date)

    const geo = eciToGeodetic(result.position, gmst)

    const lat = THREE.MathUtils.degToRad(
      degreesLat(geo.latitude)
    )

    const lon = THREE.MathUtils.degToRad(
      degreesLong(geo.longitude)
    )

    const radius = 1 + geo.height / 6371

    points.push(
      new THREE.Vector3(
        -radius * Math.cos(lat) * Math.sin(lon),
        radius * Math.sin(lat),
        radius * Math.cos(lat) * Math.cos(lon)
      )
    )
  }

  if (points.length < 2) return

  const geometry = new THREE.BufferGeometry().setFromPoints(points)

  const material = new THREE.LineBasicMaterial({
    color: 0x00eaff,
    transparent: true,
    opacity: 0.95,
    depthWrite: false
  })

  selectedOrbitLine = new THREE.Line(geometry, material)

  // Keep orbit attached to the rotating Earth group
  satellites.add(selectedOrbitLine)

  console.log('ORBIT TRAJECTORY DISPLAYED:', positionData.name)
}


// ==========================================
// 12. SATELLITE SELECTION
// ==========================================

renderer.domElement.addEventListener(
  'pointerup',
  (event) => {

    dragging = false

    if (!pointerMoved) {

      const rect = renderer.domElement.getBoundingClientRect()

      mouse.x =
        ((event.clientX - rect.left) / rect.width) * 2 - 1

      mouse.y =
        -((event.clientY - rect.top) / rect.height) * 2 + 1

      scene.updateMatrixWorld(true)

      raycaster.setFromCamera(mouse, camera)

      const markerHits = raycaster.intersectObject(
        realSatelliteMarkers
      )

      const earthHits = raycaster.intersectObject(earth)

      let satelliteSelected = false

      if (markerHits.length > 0) {

        const markerHit = markerHits[0]

        const earthDistance = earthHits.length > 0
          ? earthHits[0].distance
          : Infinity

        if (markerHit.distance < earthDistance) {

          const selectedSatellite =
            realSatelliteData[markerHit.index]

          if (selectedSatellite) {

            satelliteSelected = true
            showSatelliteOrbit(selectedSatellite)

            document.getElementById('detail-name').textContent =
              selectedSatellite.name || 'Unknown'

            document.getElementById('detail-norad').textContent =
              selectedSatellite.noradId || '—'

            document.getElementById('detail-latitude').textContent =
              selectedSatellite.latitude.toFixed(4) + '°'

            document.getElementById('detail-longitude').textContent =
              selectedSatellite.longitude.toFixed(4) + '°'

            document.getElementById('detail-altitude').textContent =
              selectedSatellite.altitude.toFixed(2) + ' km'

          }

        }

      }


      // Empty canvas click toggles auto rotation.
      // Satellite selection does not toggle rotation.

      if (!satelliteSelected) {

        updateAutoRotation(!autoRotate)

        console.log(
          autoRotate
            ? 'EARTH ROTATION RESUMED'
            : 'EARTH ROTATION PAUSED'
        )

      }

    }

  }
)


renderer.domElement.addEventListener(
  'pointercancel',
  () => {

    dragging = false

  }
)


// ==========================================
// 13. ZOOM CONTROL
// ==========================================

renderer.domElement.addEventListener(
  'wheel',
  (event) => {

    event.preventDefault()

    camera.position.z = THREE.MathUtils.clamp(
      camera.position.z + event.deltaY * 0.002,
      1.7,
      5
    )

  },
  { passive: false }
)


// ==========================================
// 14. RESET GLOBE FUNCTION
// ==========================================

function resetGlobeView() {

  earth.rotation.set(0, Math.PI, 0)

  camera.position.set(0, 0, 3.3)

  camera.lookAt(0, 0, 0)

}


// ==========================================
// 15. ANIMATION
// ==========================================

function animate() {

  requestAnimationFrame(animate)

  if (autoRotate && !dragging) {

    earth.rotation.y += rotationSpeed

  }

  clouds.rotation.copy(earth.rotation)

  satellites.rotation.copy(earth.rotation)

  renderer.render(scene, camera)

}

animate()


// ==========================================
// 16. RESPONSIVE CANVAS
// ==========================================

const resizeObserver = new ResizeObserver(() => {

  const width = container.clientWidth

  const height = container.clientHeight

  if (width === 0 || height === 0) return

  camera.aspect = width / height

  camera.updateProjectionMatrix()

  renderer.setSize(width, height)

})

resizeObserver.observe(container)


// ==========================================
// 17. SIDEBAR NAVIGATION
// ==========================================

const navigationButtons = {

  'overview-button': 'overview-view',

  'catalogue-button': 'catalogue-view',

  'analysis-button': 'analysis-view',

  'predictions-button': 'predictions-view'

}


Object.entries(navigationButtons).forEach(
  ([buttonId, viewId]) => {

    const button = document.getElementById(buttonId)

    const view = document.getElementById(viewId)

    if (!button || !view) return

    button.addEventListener('click', () => {

      // Hide all navigation views

      Object.values(navigationButtons).forEach((id) => {

        const section = document.getElementById(id)

        if (section) {
          section.hidden = true
        }

      })


      // Show selected view

      view.hidden = false


      // Update active sidebar button

      document.querySelectorAll('.nav-item').forEach((item) => {

        item.classList.remove('active')

      })

      button.classList.add('active')

    })

  }
)


// ==========================================
// 18. SETTINGS PANEL
// ==========================================

const settingsButton = document.getElementById('settings-button')

const settingsOverlay = document.getElementById('settings-overlay')

const closeSettings = document.getElementById('close-settings')

const rotationSpeedControl = document.getElementById('rotation-speed')

const cloudToggle = document.getElementById('cloud-toggle')

const atmosphereToggle = document.getElementById('atmosphere-toggle')

const markerSizeControl = document.getElementById('marker-size')

const resetGlobeButton = document.getElementById('reset-globe')

const resetSettingsButton = document.getElementById('reset-settings')


// Open settings

if (settingsButton && settingsOverlay) {

  settingsButton.addEventListener('click', () => {

    settingsOverlay.classList.add('open')

  })

}


// Close settings

if (closeSettings && settingsOverlay) {

  closeSettings.addEventListener('click', () => {

    settingsOverlay.classList.remove('open')

  })

}


// Close by clicking outside settings panel

if (settingsOverlay) {

  settingsOverlay.addEventListener('click', (event) => {

    if (event.target === settingsOverlay) {

      settingsOverlay.classList.remove('open')

    }

  })

}


// Close using Escape key

document.addEventListener('keydown', (event) => {

  if (event.key === 'Escape' && settingsOverlay) {

    settingsOverlay.classList.remove('open')

  }

})


// Auto rotation setting

if (autoRotationToggle) {

  autoRotationToggle.checked = autoRotate

  autoRotationToggle.addEventListener('change', () => {

    updateAutoRotation(autoRotationToggle.checked)

  })

}


// Rotation speed setting

if (rotationSpeedControl) {

  rotationSpeedControl.addEventListener('input', () => {

    rotationSpeed = Number(rotationSpeedControl.value)

  })

}


// Cloud layer setting

if (cloudToggle) {

  cloudToggle.addEventListener('change', () => {

    clouds.visible = cloudToggle.checked

  })

}


// Atmosphere setting

if (atmosphereToggle) {

  atmosphereToggle.addEventListener('change', () => {

    atmosphere.visible = atmosphereToggle.checked

  })

}


// Satellite marker size setting

if (markerSizeControl) {

  markerSizeControl.addEventListener('input', () => {

    realSatelliteMaterial.size = Number(markerSizeControl.value)

  })

}


// Reset globe button

if (resetGlobeButton) {

  resetGlobeButton.addEventListener('click', () => {

    resetGlobeView()

  })

}


// Reset all settings

if (resetSettingsButton) {

  resetSettingsButton.addEventListener('click', () => {

    updateAutoRotation(true)

    rotationSpeed = 0.0005

    if (rotationSpeedControl) {
      rotationSpeedControl.value = '0.0005'
    }

    clouds.visible = true

    if (cloudToggle) {
      cloudToggle.checked = true
    }

    atmosphere.visible = true

    if (atmosphereToggle) {
      atmosphereToggle.checked = true
    }

    realSatelliteMaterial.size = 0.009

    if (markerSizeControl) {
      markerSizeControl.value = '0.009'
    }

    resetGlobeView()

  })

}


// ==========================================
// 19. ISS POSITION UPDATE
// ==========================================

async function refreshISSPosition() {

  try {

    const data = await getISSPosition()

    console.log('UPDATED ISS POSITION:', data)

    updateISSMarker(data)

  } catch (error) {

    console.error('ISS TRACKING ERROR:', error)

  }

}


// ISS fetching is currently not started automatically.
// The current ISS tracker makes a direct browser request
// to CelesTrak, which may be blocked by browser CORS policy.


// ==========================================
// 20. REAL SATELLITE CATALOGUE
// ==========================================

async function testSatelliteCatalogue() {

  try {

    console.log('Fetching real satellite catalogue...')

    const catalogue = await getSatelliteCatalogue()

    const positions = calculateSatellitePositions(catalogue)

    realSatelliteData = positions
    orbitalCatalogue = catalogue
    // Update Overview dashboard statistics

const averageAltitudeElement =
  document.getElementById('average-altitude')

const dataSourceElement =
  document.getElementById('data-source')

const dataSourceDetailElement =
  document.getElementById('data-source-detail')

if (positions.length > 0 && averageAltitudeElement) {
  const totalAltitude = positions.reduce(
    (sum, satellite) => sum + satellite.altitude,
    0
  )

  const averageAltitude = totalAltitude / positions.length

  averageAltitudeElement.textContent =
    `${averageAltitude.toFixed(2)} km`
}

if (dataSourceElement) {
  dataSourceElement.textContent = 'CELESTRAK'
}

if (dataSourceDetailElement) {
  dataSourceDetailElement.textContent =
    'Orbital elements via backend API'
}


    // Convert satellite positions into 3D coordinates

    const markerPositions = new Float32Array(
      positions.length * 3
    )


    positions.forEach((satellite, i) => {

      const lat = THREE.MathUtils.degToRad(
        satellite.latitude
      )

      const lon = THREE.MathUtils.degToRad(
        satellite.longitude
      )

      const radius = 1 + satellite.altitude / 6371

      markerPositions[i * 3] =
        -radius * Math.cos(lat) * Math.sin(lon)

      markerPositions[i * 3 + 1] =
        radius * Math.sin(lat)

      markerPositions[i * 3 + 2] =
        radius * Math.cos(lat) * Math.cos(lon)

    })


    // Update real satellite marker geometry

    realSatelliteGeometry.setAttribute(
      'position',
      new THREE.BufferAttribute(markerPositions, 3)
    )

    realSatelliteGeometry.computeBoundingSphere()


    // Update dashboard satellite count

    const satelliteCount = document.getElementById(
      'satellite-count'
    )

    if (satelliteCount) {

      satelliteCount.textContent = positions.length

    }
// Initialize Satellite Catalogue
initializeCatalogue(catalogue, positions)

// Initialize Orbital Analysis
initializeOrbitalAnalysis(catalogue, positions)
initializePassPredictions(catalogue)
updateSystemStatus('online')

    console.log('REAL SATELLITE MARKERS:', positions.length)

    console.log('TOTAL SATELLITES:', catalogue.length)

    console.log('VALID POSITIONS:', positions.length)

    console.log('SAMPLE SATELLITES:', positions.slice(0, 5))


  } catch (error) {

    console.error('CATALOGUE ERROR:', error)
    updateSystemStatus('offline')

  }

}


// Start satellite catalogue loading

testSatelliteCatalogue()
