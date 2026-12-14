package com.tesda.ciicc.banking.backend.auth;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;

class E2eProfileGuardTest {

    @Test
    void theE2eProfileAloneIsAllowed() {
        MockEnvironment environment = new MockEnvironment();
        environment.setActiveProfiles("e2e");
        assertDoesNotThrow(() -> new E2eProfileGuard(environment));
    }

    @Test
    void e2eTogetherWithProdRefusesToStart() {
        MockEnvironment environment = new MockEnvironment();
        environment.setActiveProfiles("e2e", "prod");
        assertThrows(IllegalStateException.class, () -> new E2eProfileGuard(environment));
    }

    @Test
    void productionWithoutE2eIsAllowed() {
        MockEnvironment environment = new MockEnvironment();
        environment.setActiveProfiles("prod");
        assertDoesNotThrow(() -> new E2eProfileGuard(environment));
    }
}
