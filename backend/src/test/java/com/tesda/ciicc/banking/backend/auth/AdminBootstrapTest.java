package com.tesda.ciicc.banking.backend.auth;

import com.tesda.ciicc.banking.backend.model.Role;
import com.tesda.ciicc.banking.backend.model.User;
import com.tesda.ciicc.banking.backend.repository.UserRepository;
import com.tesda.ciicc.banking.backend.support.MutableClock;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.time.Instant;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AdminBootstrapTest {

    private static final Instant NOW = Instant.parse("2026-10-27T08:00:00Z");

    private final UserRepository users = mock(UserRepository.class);
    private final PasswordEncoder encoder = mock(PasswordEncoder.class);
    private final MutableClock clock = new MutableClock(NOW);

    @Test
    void createsAVerifiedAdminFromTheEnvironment() {
        when(encoder.encode("admin-password")).thenReturn("bcrypt-hash");
        when(users.findByUsername("admin")).thenReturn(Optional.empty());
        AdminBootstrap bootstrap = bootstrap("admin-password", "Admin@Sinag.Test");

        bootstrap.run(null);

        ArgumentCaptor<User> saved = ArgumentCaptor.forClass(User.class);
        verify(users).save(saved.capture());
        User admin = saved.getValue();
        assertEquals("admin", admin.getUsername());
        assertEquals("bcrypt-hash", admin.getPasswordHash());
        assertEquals(Role.ADMIN, admin.getRole());
        assertEquals("admin@sinag.test", admin.getEmail());
        assertNotNull(admin.getEmailVerifiedAt());
    }

    @Test
    void refusesToBootstrapAnAdminWithoutAnEmail() {
        AdminBootstrap bootstrap = bootstrap("admin-password", " ");
        IllegalStateException failure = assertThrows(IllegalStateException.class, () -> bootstrap.run(null));
        assertEquals(true, failure.getMessage().contains("ADMIN_EMAIL"));
        verify(users, never()).save(any(User.class));
    }

    @Test
    void doesNothingWhenThereIsNoAdminPassword() {
        bootstrap(" ", "admin@sinag.test").run(null);
        verify(users, never()).save(any(User.class));
    }

    @Test
    void fillsTheEmailOfAnExistingPreEmailAdminOnce() {
        User legacy = new User("admin", "old-hash", Role.ADMIN);
        when(users.findByUsername("admin")).thenReturn(Optional.of(legacy));
        bootstrap("admin-password", "admin@sinag.test").run(null);

        verify(users).save(legacy);
        assertEquals("admin@sinag.test", legacy.getEmail());
        assertNotNull(legacy.getEmailVerifiedAt());
    }

    private AdminBootstrap bootstrap(String password, String email) {
        return new AdminBootstrap(users, encoder, clock, "ADMIN", password, email);
    }
}
