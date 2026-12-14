package com.tesda.ciicc.banking.backend.auth;

import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.stereotype.Component;

/**
 * The e2e mailbox endpoint hands out live sign-in codes, so it must never be
 * reachable in a real deployment. Refuse to start when the e2e and prod
 * profiles are both active rather than trusting a config review.
 */
@Component
public class E2eProfileGuard {

    public E2eProfileGuard(Environment environment) {
        boolean e2e = environment.acceptsProfiles(Profiles.of("e2e"));
        boolean prod = environment.acceptsProfiles(Profiles.of("prod"));
        if (e2e && prod) {
            throw new IllegalStateException(
                    "The e2e profile exposes sign-in codes and must never run together with prod.");
        }
    }
}
