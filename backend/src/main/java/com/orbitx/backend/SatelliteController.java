
package com.orbitx.backend;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.RestTemplate;

@RestController
@RequestMapping("/api/satellites")
@CrossOrigin(origins = {
    "http://localhost:5173",
    "https://orbitx-frontend.onrender.com"
})
public class SatelliteController {

    private final RestTemplate restTemplate;

    private static final String CATALOGUE_URL =
        "https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=CSV";

    private static final long CACHE_DURATION =
        2 * 60 * 60 * 1000L;

    private String cachedCatalogue;
    private long lastFetchTime = 0;

    public SatelliteController() {
        SimpleClientHttpRequestFactory factory =
            new SimpleClientHttpRequestFactory();

        factory.setConnectTimeout(15000);
        factory.setReadTimeout(60000);

        this.restTemplate = new RestTemplate(factory);
    }

    private synchronized void loadFallbackCatalogue()
            throws IOException {

        if (cachedCatalogue != null) {
            return;
        }

        try (InputStream input = getClass()
                .getClassLoader()
                .getResourceAsStream("satellite-catalogue.csv")) {

            if (input == null) {
                throw new IOException(
                    "Backup satellite-catalogue.csv is missing."
                );
            }

            cachedCatalogue = new String(
                input.readAllBytes(),
                StandardCharsets.UTF_8
            );

            if (cachedCatalogue.isBlank()) {
                cachedCatalogue = null;
                throw new IOException(
                    "Backup satellite catalogue is empty."
                );
            }

            // Do not request CelesTrak immediately after startup.
            lastFetchTime = System.currentTimeMillis();

            System.out.println(
                "Backup satellite catalogue loaded successfully."
            );
        }
    }

    @GetMapping("/catalogue")
    public synchronized ResponseEntity<String> getSatelliteCatalogue() {

        try {
            // Always load the packaged backup first.
            loadFallbackCatalogue();

        } catch (IOException error) {

            System.err.println(error.getMessage());

            return ResponseEntity
                .status(HttpStatus.SERVICE_UNAVAILABLE)
                .body("Satellite catalogue backup is unavailable.");
        }

        long currentTime = System.currentTimeMillis();

        // Serve cached data until the next refresh interval.
        if (currentTime - lastFetchTime < CACHE_DURATION) {
            return ResponseEntity.ok(cachedCatalogue);
        }

        // Record the attempt before contacting CelesTrak.
        // This prevents repeated requests after a 403 or timeout.
        lastFetchTime = currentTime;

        try {
            System.out.println(
                "Refreshing satellite catalogue from CelesTrak..."
            );

            String data = restTemplate.getForObject(
                CATALOGUE_URL,
                String.class
            );

            if (data == null || data.isBlank()) {
                throw new IllegalStateException(
                    "Empty catalogue received."
                );
            }

            cachedCatalogue = data;

            System.out.println(
                "Satellite catalogue refreshed successfully."
            );

        } catch (Exception error) {

            System.err.println(
                "CelesTrak refresh failed: " + error.getMessage()
            );

            System.out.println(
                "Keeping the previous satellite catalogue."
            );
        }

        // Return the last valid catalogue even if refresh failed.
        return ResponseEntity.ok(cachedCatalogue);
    }
}
