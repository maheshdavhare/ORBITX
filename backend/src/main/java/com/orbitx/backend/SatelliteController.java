
package com.orbitx.backend;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.client.RestTemplate;
import org.springframework.http.ResponseEntity;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.SimpleClientHttpRequestFactory;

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

        // Maximum time to establish connection
        factory.setConnectTimeout(15000);

        // Maximum time to receive response
        factory.setReadTimeout(60000);

        this.restTemplate = new RestTemplate(factory);
    }

    @GetMapping("/catalogue")
    public synchronized ResponseEntity<String> getSatelliteCatalogue() {

        long currentTime = System.currentTimeMillis();

        // Return cached data if it is still fresh
        if (cachedCatalogue != null &&
            currentTime - lastFetchTime < CACHE_DURATION) {

            return ResponseEntity.ok(cachedCatalogue);
        }

        try {

            System.out.println("Fetching satellite catalogue from CelesTrak...");

            String data = restTemplate.getForObject(
                CATALOGUE_URL,
                String.class
            );

            if (data == null || data.isBlank()) {
                throw new IllegalStateException(
                    "Empty catalogue received from CelesTrak"
                );
            }

            // Save successfully fetched data
            cachedCatalogue = data;
            lastFetchTime = System.currentTimeMillis();

            System.out.println("Satellite catalogue fetched successfully.");

            return ResponseEntity.ok(cachedCatalogue);

        } catch (Exception error) {

            System.err.println(
                "CelesTrak fetch failed: " + error.getMessage()
            );

            // Return older cached data if available
            if (cachedCatalogue != null) {

                System.out.println("Returning previously cached catalogue.");

                return ResponseEntity.ok(cachedCatalogue);
            }

            return ResponseEntity
                .status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(
                    "Satellite catalogue temporarily unavailable. "
                    + "External satellite data source did not respond. "
                    + "Please try again later."
                );
        }
    }
}
