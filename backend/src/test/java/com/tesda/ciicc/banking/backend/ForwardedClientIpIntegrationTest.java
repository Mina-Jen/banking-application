package com.tesda.ciicc.banking.backend;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.TestPropertySource;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * The backend sits behind nginx, so the socket peer of every request is the
 * proxy. Without forwarded-header support, {@code audit_log.ip_address} records
 * nginx's container address and every customer shares one per-IP limit bucket.
 *
 * <p>This needs a real servlet container: the fix is Tomcat's RemoteIpValve,
 * which MockMvc never touches. The test connects over loopback, a trusted
 * internal proxy, exactly like nginx on the compose network.</p>
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:forwardedip;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "spring.flyway.enabled=false",
        "JWT_SECRET=forwarded-ip-integration-test-secret-0123456789abcdef"
})
class ForwardedClientIpIntegrationTest {

    @Autowired
    private TestRestTemplate http;

    @Autowired
    private JdbcTemplate jdbc;

    @LocalServerPort
    private int port;

    @Test
    void auditRecordsTheClientAddressFromTheProxyHeader() {
        String username = "forwarded.client";

        ResponseEntity<String> response = login(username, "203.0.113.9");

        assertEquals(HttpStatus.UNAUTHORIZED, response.getStatusCode());
        assertEquals("203.0.113.9", lastAuditIp(username));
    }

    @Test
    void aRequestWithoutTheProxyHeaderKeepsTheSocketPeer() {
        String username = "forwarded.direct";

        ResponseEntity<String> response = login(username, null);

        assertEquals(HttpStatus.UNAUTHORIZED, response.getStatusCode());
        assertEquals("127.0.0.1", lastAuditIp(username));
    }

    private ResponseEntity<String> login(String username, String forwardedFor) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        if (forwardedFor != null) {
            headers.set("X-Forwarded-For", forwardedFor);
        }
        String body = "{\"username\":\"" + username + "\",\"password\":\"not-the-password-1\"}";
        return http.postForEntity("http://127.0.0.1:" + port + "/api/auth/login",
                new HttpEntity<>(body, headers), String.class);
    }

    private String lastAuditIp(String username) {
        return jdbc.queryForObject(
                "SELECT ip_address FROM audit_log WHERE username = ? ORDER BY id DESC LIMIT 1",
                String.class, username);
    }
}
