package com.tesda.ciicc.banking.backend.auth;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.time.Duration;

/**
 * Everything tunable about emailed one-time codes. Defaults live here AND in
 * application.yml; the environment overrides the YAML values, and the YAML
 * values override these defaults.
 */
@Component
@ConfigurationProperties(prefix = "app.auth.otp")
public class OtpProperties {

    private int length = 6;
    private Duration ttlLogin = Duration.ofMinutes(5);
    private Duration ttlVerify = Duration.ofMinutes(5);
    private Duration ttlReset = Duration.ofMinutes(10);
    private Duration ttlAdmin = Duration.ofMinutes(5);
    private int maxAttempts = 5;
    private int maxAttemptsAdmin = 3;
    private Duration resendCooldown = Duration.ofSeconds(30);
    private int maxResends = 3;
    private int forgotPerEmailPerHour = 3;
    private int forgotPerIpPerHour = 20;
    private int verifyPerIpPerMinute = 10;

    public int getLength() { return length; }
    public void setLength(int length) { this.length = length; }

    public Duration getTtlLogin() { return ttlLogin; }
    public void setTtlLogin(Duration ttlLogin) { this.ttlLogin = ttlLogin; }

    public Duration getTtlVerify() { return ttlVerify; }
    public void setTtlVerify(Duration ttlVerify) { this.ttlVerify = ttlVerify; }

    public Duration getTtlReset() { return ttlReset; }
    public void setTtlReset(Duration ttlReset) { this.ttlReset = ttlReset; }

    public Duration getTtlAdmin() { return ttlAdmin; }
    public void setTtlAdmin(Duration ttlAdmin) { this.ttlAdmin = ttlAdmin; }

    public int getMaxAttempts() { return maxAttempts; }
    public void setMaxAttempts(int maxAttempts) { this.maxAttempts = maxAttempts; }

    public int getMaxAttemptsAdmin() { return maxAttemptsAdmin; }
    public void setMaxAttemptsAdmin(int maxAttemptsAdmin) { this.maxAttemptsAdmin = maxAttemptsAdmin; }

    public Duration getResendCooldown() { return resendCooldown; }
    public void setResendCooldown(Duration resendCooldown) { this.resendCooldown = resendCooldown; }

    public int getMaxResends() { return maxResends; }
    public void setMaxResends(int maxResends) { this.maxResends = maxResends; }

    public int getForgotPerEmailPerHour() { return forgotPerEmailPerHour; }
    public void setForgotPerEmailPerHour(int forgotPerEmailPerHour) {
        this.forgotPerEmailPerHour = forgotPerEmailPerHour;
    }

    public int getForgotPerIpPerHour() { return forgotPerIpPerHour; }
    public void setForgotPerIpPerHour(int forgotPerIpPerHour) {
        this.forgotPerIpPerHour = forgotPerIpPerHour;
    }

    public int getVerifyPerIpPerMinute() { return verifyPerIpPerMinute; }
    public void setVerifyPerIpPerMinute(int verifyPerIpPerMinute) {
        this.verifyPerIpPerMinute = verifyPerIpPerMinute;
    }
}
