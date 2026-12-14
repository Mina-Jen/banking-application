package com.tesda.ciicc.banking.backend.auth;

import com.tesda.ciicc.banking.backend.model.Role;
import com.tesda.ciicc.banking.backend.model.User;
import com.tesda.ciicc.banking.backend.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

import java.sql.Timestamp;
import java.time.Clock;
import java.util.Locale;
import java.util.Optional;

/**
 * Creates the first ADMIN at startup from environment variables, so no
 * password ever lives in code or migrations (project rule). Set
 * {@code ADMIN_PASSWORD} to create user {@code ADMIN_USERNAME} (default
 * "admin") with {@code ADMIN_EMAIL}. When an admin with that username already
 * exists, or the password is unset, this creates nothing. Registration always
 * creates CUSTOMERs; ADMIN is an operator role and can only be created this
 * way.
 *
 * <p>The admin address is trusted: it comes from the operator's environment,
 * not from a request, so it is marked verified immediately and no
 * verification code is required. Because every sign-in now needs a code,
 * {@code ADMIN_EMAIL} is mandatory whenever an admin is bootstrapped; without
 * it the application refuses to start rather than create a login that can
 * never sign in.</p>
 */
@Component
public class AdminBootstrap implements ApplicationRunner {

    private static final Logger LOG = LoggerFactory.getLogger(AdminBootstrap.class);

    private final UserRepository users;
    private final PasswordEncoder encoder;
    private final Clock clock;
    private final String username;
    private final String password;
    private final String email;

    public AdminBootstrap(UserRepository users,
                          PasswordEncoder encoder,
                          Clock clock,
                          @Value("${ADMIN_USERNAME:admin}") String username,
                          @Value("${ADMIN_PASSWORD:}") String password,
                          @Value("${ADMIN_EMAIL:}") String email) {
        this.users = users;
        this.encoder = encoder;
        this.clock = clock;
        this.username = username.trim().toLowerCase(Locale.ROOT);
        this.password = password;
        this.email = OtpHasher.normalizeEmail(email);
    }

    @Override
    public void run(ApplicationArguments args) {
        if (password.isBlank()) {
            LOG.info("ADMIN_PASSWORD is not set: no admin user created. Registrations still work (they "
                    + "always create CUSTOMER accounts).");
            return;
        }
        if (!Emails.isValid(email)) {
            throw new IllegalStateException(
                    "ADMIN_EMAIL is required and must be a valid address when ADMIN_PASSWORD is set: "
                            + "the admin signs in with a code sent to that inbox.");
        }

        Optional<User> existing = users.findByUsername(username);
        if (existing.isPresent()) {
            backfillEmail(existing.get());
            return;
        }
        User admin = new User(username, encoder.encode(password), Role.ADMIN, email);
        admin.markEmailVerified(Timestamp.from(clock.instant()));
        users.save(admin);
        LOG.info("Created admin user '{}' from ADMIN_USERNAME/ADMIN_PASSWORD/ADMIN_EMAIL.", username);
    }

    /**
     * An admin created before emailed codes has no address, so it could never
     * sign in. The operator's {@code ADMIN_EMAIL} fills that column once; a
     * later change to the variable does not overwrite an existing address.
     */
    private void backfillEmail(User admin) {
        if (admin.getEmail() != null && !admin.getEmail().isBlank()) {
            LOG.info("Admin user '{}' already exists: nothing to do.", username);
            return;
        }
        admin.setEmail(email);
        admin.markEmailVerified(Timestamp.from(clock.instant()));
        users.save(admin);
        LOG.info("Added ADMIN_EMAIL to the existing admin user '{}' and marked it verified.", username);
    }
}
