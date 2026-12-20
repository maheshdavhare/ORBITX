
package com.orbitx.backend;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.client.RestTemplate;
import org.springframework.http.ResponseEntity;
import org.springframework.http.HttpStatus;

@RestController
@RequestMapping("/api/satellites")
@CrossOrigin(origins = "http://localhost:5173")
public class SatelliteController {

    private final RestTemplate restTemplate = new RestTemplate();

    private static final String CATALOGUE_URL =
        "https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=CSV";

    private static final long CACHE_DURATION =
        2 * 60 * 60 * 1000L;

    private String cachedCatalogue;
    private long lastFetchTime = 0;

    @GetMapping("/catalogue")
    public synchronized ResponseEntity<String> getSatelliteCatalogue() {

        long currentTime = System.currentTimeMillis();

        // Return cached data if it is still fresh
        if (cachedCatalogue != null &&
            currentTime - lastFetchTime < CACHE_DURATION) {

            return ResponseEntity.ok(cachedCatalogue);
        }

        try {
            String data = restTemplate.getForObject(
                CATALOGUE_URL, String.class
            );

            if (data == null || data.isBlank()) {
                throw new IllegalStateException("Empty catalogue received");
            }

            cachedCatalogue = data;
            lastFetchTime = currentTime;

            return ResponseEntity.ok(cachedCatalogue);

        } catch (Exception error) {

            // Use older cached data if refresh fails
            if (cachedCatalogue != null) {
                return ResponseEntity.ok(cachedCatalogue);
            }

            return ResponseEntity
                .status(HttpStatus.SERVICE_UNAVAILABLE)
                .body("Satellite catalogue temporarily unavailable: "
                    + error.getMessage());
        }
    }
}
