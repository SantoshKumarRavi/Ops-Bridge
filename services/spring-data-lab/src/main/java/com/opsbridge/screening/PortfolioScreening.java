package com.opsbridge.screening;

import java.util.List;
import java.util.Map;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** Read-only synthetic examples on the public host. No external tenant selection. */
@Profile("portfolio")
@RestController
public class PortfolioScreening {
    private static final String TENANT = "portfolio";
    private final ScreeningService service;

    public PortfolioScreening(ScreeningService service) {
        this.service = service;
    }

    @Bean
    ApplicationRunner seedExamples() {
        return args -> {
            if (service.list(TENANT).isEmpty()) {
                service.simulate(TENANT, "fixture-01", false, false);
                service.simulate(TENANT, "fixture-02", true, false);
                service.simulate(TENANT, "fixture-03", false, true);
            }
        };
    }

    @GetMapping("/health")
    public Map<String, String> health() {
        return Map.of("status", "ok", "service", "screening");
    }

    @GetMapping("/lab/v1/screenings")
    public List<ScreeningController.ScreeningView> examples() {
        return service.list(TENANT).stream().map(ScreeningController.ScreeningView::from).toList();
    }
}
